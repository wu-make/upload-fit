// Package the original model bytes for transport. Browser-side verification uses
// the upstream chunk hashes, so the decoded tensors are identical to FigClear's.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
const base = "public/cutout/";
const packed = base + "packed/";
await mkdir(packed, { recursive: true });
await mkdir("src/generated/", { recursive: true });
const hash = (b) => createHash("sha256").update(b).digest("hex");
async function pack(bytes, shuffle) {
  let input = bytes;
  if (shuffle) {
    input = Buffer.allocUnsafe(bytes.length);
    const mid = Math.ceil(bytes.length / 2);
    for (let i = 0; i < bytes.length; i++)
      input[(i >> 1) + (i % 2 ? mid : 0)] = bytes[i];
  }
  const compressed = gzipSync(input, { level: 9 });
  const filename = hash(compressed) + ".bin";
  await writeFile(packed + filename, compressed);
  return filename;
}
const models = {};
for (const name of ["isnet", "modnet", "ultraface"]) {
  const manifest = JSON.parse(
    await readFile(base + "models/" + name + ".json", "utf8"),
  );
  const packets = [];
  for (const chunk of manifest.chunks) {
    const bytes = await readFile(base + "models/" + chunk.hash);
    if (hash(bytes) !== chunk.hash)
      throw Error("Model checksum mismatch: " + name);
    chunk.packed = await pack(bytes, true);
    const packet = await readFile(packed + chunk.packed);
    chunk.packedSize = packet.length;
    packets.push(packet);
  }
  if (packets.length > 1) {
    const stream = Buffer.concat(packets);
    manifest.bundle = hash(stream) + ".bin";
    await writeFile(packed + manifest.bundle, stream);
  }
  models[name] = manifest;
}
const wasm = await readFile(base + "vendor/ort-wasm-simd-threaded.wasm");
const binary = { packed: await pack(wasm, false), hash: hash(wasm) };
const bundle = await build({
  entryPoints: [base + "segment.js"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  write: false,
  minify: true,
  external: ["./vendor/ort.wasm.min.mjs"],
  define: {
    UPLOADFIT_MODEL_INDEX: JSON.stringify(models),
    UPLOADFIT_WASM: JSON.stringify(binary),
  },
});
const code = bundle.outputFiles[0].contents;
const filename = "inference-" + hash(code).slice(0, 16) + ".mjs";
await writeFile(base + filename, code);
await writeFile(
  "src/generated/cutout-path.js",
  "export default " + JSON.stringify(filename) + ";\n",
);
