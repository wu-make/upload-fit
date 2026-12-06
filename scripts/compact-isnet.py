"""Build an ONNX weight-only IS-Net from the original FP16 ONNX file.

Usage: python scripts/compact-isnet.py original.onnx compact.onnx
Requires numpy and onnx. No photos or calibration data are used.
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper


def quantize(values):
    # Fit scalar centroids to the actual weights, including their tails.
    flat = values.astype(np.float32).ravel()
    counts, edges = np.histogram(flat, bins=8192)
    centers = (edges[:-1] + edges[1:]) / 2
    levels = np.linspace(flat.min(), flat.max(), 64)
    for _ in range(48):
        groups = np.searchsorted((levels[1:] + levels[:-1]) / 2, centers)
        totals = np.bincount(groups, weights=counts, minlength=64)
        sums = np.bincount(groups, weights=counts * centers, minlength=64)
        levels = np.divide(sums, totals, out=levels.copy(), where=totals > 0)
    codes = np.searchsorted((levels[1:] + levels[:-1]) / 2, flat)
    return levels.astype(np.float16), codes.astype(np.uint8).reshape(values.shape)


def convert(source, destination):
    model = onnx.load(source)
    weights, decode_nodes = [], []
    for tensor in model.graph.initializer:
        if tensor.data_type != TensorProto.FLOAT16 or len(tensor.dims) != 4:
            weights.append(tensor)
            continue
        name = tensor.name
        levels, codes = quantize(numpy_helper.to_array(tensor))
        weights.extend([numpy_helper.from_array(levels, name + ".levels"),
                        numpy_helper.from_array(codes, name + ".codes")])
        decode_nodes.extend([
            helper.make_node("Cast", [name + ".codes"], [name + ".indices"], to=TensorProto.INT32),
            helper.make_node("Gather", [name + ".levels", name + ".indices"], [name], axis=0),
        ])
    del model.graph.initializer[:]
    model.graph.initializer.extend(weights)
    nodes = list(model.graph.node)
    del model.graph.node[:]
    model.graph.node.extend(decode_nodes + nodes)
    onnx.checker.check_model(model)
    onnx.save(model, destination)


def package(model_path, directory):
    directory.mkdir(parents=True, exist_ok=True)
    data = Path(model_path).read_bytes()
    manifest = {"model": "IS-Net, 64 weight levels per convolution",
                "size": len(data), "encoding": "gzip", "chunks": []}
    block = 2 * 1024 * 1024
    for start in range(0, len(data), block):
        raw = data[start:start + block]
        packed = gzip.compress(raw, compresslevel=9, mtime=0)
        filename = hashlib.sha256(packed).hexdigest() + ".bin"
        (directory / filename).write_bytes(packed)
        manifest["chunks"].append({"offsets": [start, start + len(raw)],
                                   "hash": hashlib.sha256(raw).hexdigest(),
                                   "packed": filename})
    (directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("destination")
    parser.add_argument("--package", type=Path)
    args = parser.parse_args()
    convert(args.source, args.destination)
    if args.package:
        package(args.destination, args.package)
