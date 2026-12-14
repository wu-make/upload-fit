import { defineConfig } from "vite";

// Development and preview servers can provide isolation directly. Pages
// uses the scoped worker in public/isolate.js for the same two headers.
const headers = {
  // A revalidated worker script can lose COEP on a 304 in WebKit.
  "Cache-Control": "no-store",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: { headers },
  preview: { headers },
  worker: { format: "es" },
  build: { license: { fileName: "third-party-licenses.md" } },
});
