import { defineConfig } from "vite";

export default defineConfig({
  worker: { format: "es" },
  build: { license: { fileName: "third-party-licenses.md" } },
});
