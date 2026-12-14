import { defineConfig } from "vite";
import { readFileSync } from "node:fs";

// Development and preview servers can provide isolation directly. Pages
// uses the scoped worker in public/isolate.js for the same two headers.
const headers = {
  // A revalidated worker script can lose COEP on a 304 in WebKit.
  "Cache-Control": "no-store",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [{
    name: "early-isolation",
    apply: "build",
    transformIndexHtml(html) {
      // Run ahead of the application bundle and stylesheet, including on a cold visit.
      const source = readFileSync(new URL("./src/isolation.js", import.meta.url), "utf8");
      return html.replace(/<meta charset="utf-8"\s*\/?>/, tag => tag + "\n    <script>" + source + "</script>");
    },
  }],
  server: { headers },
  preview: { headers },
  worker: { format: "es" },
  build: { license: { fileName: "third-party-licenses.md" } },
});
