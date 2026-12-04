import { mkdir, cp } from "node:fs/promises";
const dest = "public/pdf-assets/";
await mkdir(dest, { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs", "LICENSE"])
  await cp("node_modules/pdfjs-dist/" + dir, dest + dir, { recursive: true });
