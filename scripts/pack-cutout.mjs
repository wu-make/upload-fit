// Package the original model bytes for transport. Browser-side verification uses
// the upstream chunk hashes, so the decoded tensors are identical to FigClear's.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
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
async function verifiedModel(name) {
  const manifest = JSON.parse(await readFile(base + "compact/" + name + ".json", "utf8"));
  let offset = 0;
  const digest = createHash("sha256");
  for (const chunk of manifest.chunks) {
    const packedBytes = await readFile(base + "compact/" + chunk.packed);
    const raw = gunzipSync(packedBytes);
    if (hash(packedBytes) + ".bin" !== chunk.packed || hash(raw) !== chunk.hash ||
        chunk.offsets[0] !== offset || chunk.offsets[1] !== offset + raw.length)
      throw Error("Invalid model chunk: " + chunk.hash);
    offset += raw.length;
    digest.update(raw);
  }
  if (offset !== manifest.size || (manifest.sha256 && manifest.sha256 !== digest.digest("hex")))
    throw Error("Incomplete model: " + name);
  return manifest;
}
const models = {
  isnet: await verifiedModel("manifest"),
  encoder: await verifiedModel("encoder"),
  decoder: await verifiedModel("decoder"),
};
for (const name of ["modnet", "ultraface"]) {
  const manifest = JSON.parse(
    await readFile(base + "models/" + name + ".json", "utf8"),
  );
  for (const chunk of manifest.chunks) {
    const bytes = await readFile(base + "models/" + chunk.hash);
    if (hash(bytes) !== chunk.hash)
      throw Error("Model checksum mismatch: " + name);
    chunk.packed = await pack(bytes, true);
  }
  models[name] = manifest;
}
const wasm = await readFile(base + "vendor/ort-wasm-simd-threaded.wasm");
const binary = { packed: await pack(wasm, false), hash: hash(wasm) };
const shared = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  write: false,
  minify: true,
  define: {
    UPLOADFIT_MODEL_INDEX: JSON.stringify(models),
    UPLOADFIT_WASM: JSON.stringify(binary),
  },
};
// Keep the point worker next to its assets so all import.meta.url paths
// resolve identically on a project subpath and a self-hosted deployment.
const point = await build({
  ...shared,
  entryPoints: ["src/selection.worker.js"],
  external: ["./vendor/ort-wasm-simd-threaded.mjs"],
});
const script = point.outputFiles[0].contents;
const selectionPath = "selection.worker-" + hash(script).slice(0, 16) + ".mjs";
await writeFile(base + selectionPath, script);
// Only these fixed, public assets may be primed across the isolation reload.
const prime = [
  ["vendor/ort-" + binary.hash.slice(0,16) + ".bin", "packed/" + binary.packed],
  ...[models.encoder, models.decoder].flatMap(model =>
    model.chunks.map(c => ["compact/" + c.packed, "models/" + c.hash])),
  ["models/" + models.ultraface.sha256, "models/" + models.ultraface.sha256],
];
await build({
  entryPoints: ["src/isolate.worker.js"],
  outfile: "public/isolate.js",
  bundle: true,
  format: "iife",
  target: "es2022",
  minify: true,
  define: { POINT_WORKER: JSON.stringify(selectionPath), PRIME_WORKER: "true", POINT_ASSETS: JSON.stringify(prime), "import.meta.url": "self.location.href" },
});
const bundle = await build({
  ...shared,
  entryPoints: [base + "segment.js"],
  external: ["./vendor/ort.wasm.min.mjs"],
});
const code = bundle.outputFiles[0].contents;
const filename = "inference-" + hash(code).slice(0, 16) + ".mjs";
await writeFile(base + filename, code);
await writeFile(
  "src/generated/cutout-path.js",
  "export const selectionPath = " + JSON.stringify(selectionPath) + ";\n" +
  "export default " + JSON.stringify(filename) + ";\n",
);
