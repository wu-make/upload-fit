"""Package Xenova/SlimSAM-77-uniform ONNX files for the browser (onnx, numpy).

Run from the project root with the directory holding both quantized ONNX files.
The encoder is specialized for one photo. Global attention is evaluated in
strips of four query rows. Each strip still attends to all 4096 key positions.
"""
import gzip
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
import onnx
from onnx import helper, numpy_helper

SOURCE = "https://huggingface.co/Xenova/slimsam-77-uniform/resolve/5850ab45f587c112167512ffef949107115e26a0/onnx/"
OUTPUT = Path("public/cutout/compact")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def attention_strips(data):
    model = onnx.load_from_string(data)
    graph = model.graph
    nodes = {n.name: n for n in graph.node}
    remove, replacements = set(), {}
    pieces = 16
    for name, shape in [("strip5", [-1, 4, 64, 64, 64]), ("strip3", [-1, 256, 4096])]:
        graph.initializer.append(numpy_helper.from_array(np.array(shape, dtype=np.int64), name))
    for layer in (2, 5, 8, 11):
        prefix = f"/vision_encoder/layers.{layer}/attn/"
        query, key = nodes[prefix + "MatMul"].input
        output = nodes[prefix + "MatMul_1"]
        values = output.input[1]
        height_bias = nodes[prefix + "Unsqueeze_17"].output[0]
        width_bias = nodes[prefix + "Unsqueeze_18"].output[0]
        remove.update(prefix + name for name in (
            "MatMul", "Reshape_5", "Add_2", "Add_3", "Reshape_6", "Softmax", "Cast_14", "Cast_15"))
        ops = []
        for source, name in [(query, "q"), (height_bias, "h"), (width_bias, "w")]:
            outputs = [prefix + name + str(i) for i in range(pieces)]
            ops.append(helper.make_node("Split", [source], outputs, axis=1))
        strips = []
        for i in range(pieces):
            tag = prefix + f"strip{i}/"
            def step(op, *inputs, **attrs):
                result = tag + str(len(ops))
                ops.append(helper.make_node(op, list(inputs), [result], **attrs))
                return result

            scores = step("MatMul", prefix + f"q{i}", key)
            scores = step("Reshape", scores, "strip5")
            scores = step("Add", scores, prefix + f"h{i}")
            scores = step("Add", scores, prefix + f"w{i}")
            scores = step("Reshape", scores, "strip3")
            probs = step("Softmax", scores, axis=-1)
            strips.append(step("MatMul", probs, values))
        ops.append(helper.make_node("Concat", strips, list(output.output), axis=1))
        replacements[output.name] = ops
    new_nodes = []
    for node in graph.node:
        if node.name not in remove:
            new_nodes.extend(replacements.get(node.name, [node]))
    del graph.node[:]
    graph.node.extend(new_nodes)
    onnx.checker.check_model(model)
    return model.SerializeToString()


def package(name, filename, sha):
    data = (Path(sys.argv[1]) / filename).read_bytes()
    if digest(data) != sha:
        raise ValueError("Unexpected source bytes for " + filename)
    if name == "encoder":
        data = attention_strips(data)
    manifest = dict(model="SlimSAM-77-uniform " + name, source=SOURCE + filename,
                    upstreamHash=sha, sha256=digest(data), size=len(data), encoding="gzip", chunks=[])
    for start in range(0, len(data), 2097152):
        raw = data[start:start + 2097152]
        compressed = gzip.compress(raw, compresslevel=9, mtime=0)
        packed = digest(compressed) + ".bin"
        (OUTPUT / packed).write_bytes(compressed)
        manifest["chunks"].append(dict(hash=digest(raw), packed=packed, offsets=[start, start + len(raw)]))
    (OUTPUT / (name + ".json")).write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf8", newline="\n")


if __name__ == "__main__":
    package("encoder", "vision_encoder_quantized.onnx",
            "cce23c7b2e5d4f330932738fb67ba518e04b0d99ccdd1cccd22a7da4e01f2971")
    package("decoder", "prompt_encoder_mask_decoder_quantized.onnx",
            "cb90b279f549d2cab7fd6e20c38522438c65d84bdcca3d2a764cff7d857fdce2")
