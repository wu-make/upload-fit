import { mkdir, cp } from "node:fs/promises";
import "./pack-cutout.mjs";
const dest = "public/pdf-assets/";
await mkdir(dest, { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs", "LICENSE"])
  await cp("node_modules/pdfjs-dist/" + dir, dest + dir, { recursive: true });
await cp("node_modules/pdf-lib/LICENSE.md", dest + "PDF-LIB-LICENSE.md");
await cp("node_modules/fflate/LICENSE", dest + "FFLATE-LICENSE.txt");
