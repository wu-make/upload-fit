import { fromMirrors } from "../public/cutout/transport.js";

/* Pages cannot set isolation headers itself. Forward only the app shell and
 * its workers. Keep image data out of the service worker. */
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("fetch", event => {
  const { request } = event;
  const root = self.registration.scope;
  if (request.method !== "GET" || !request.url.startsWith(root)) return;
  const path = request.url.slice(root.length).split(/[?#]/, 1)[0];
  const app = request.mode === "navigate" && (path === "" || path === "index.html");
  if (!app && request.destination !== "worker") return;
  event.respondWith((async () => {
    const response = await fetch(request);
    if (!response.ok || response.redirected) return response;
    const headers = new Headers(response.headers);
    headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    if (app) headers.set("Cross-Origin-Opener-Policy", "same-origin");
    return new Response(response.body, { status: response.status, headers });
  })());
});

// Keep a short-lived set of in-flight requests across the one navigation
// required by Pages. No file, template or caller-provided URL is accepted.
const transfers = new Map();
const queue = [];
let running = 0;

function schedule(path, key) {
  // Leave room for the application shell and runtime on mobile connections.
  const start = async () => {
    running++;
    try {
      return await prime(path, key);
    } finally {
      running--;
      queue.shift()?.();
    }
  };
  if (running < 6) return start();
  return new Promise(resolve => queue.push(() => resolve(start())));
}

async function prime(path, cachePath) {
  const url = new URL("cutout/" + cachePath, self.registration.scope);
  const store = cachePath.startsWith("packed/") ? "uploadfit-runtime-v1" : "figclear-models-v2";
  const cached = await caches.match(url, { cacheName: store }).catch(() => null);
  if (cached) return null; // The inference worker verifies all cache reads.
  return fromMirrors(path, !path.startsWith("models/"));
}

self.addEventListener("message", event => {
  if (event.data !== "point-start" || !event.source?.url.startsWith(self.registration.scope) ||
      !event.ports[0] || !self.DecompressionStream) return;
  const port = event.ports[0];
  const now = Date.now();
  for (const [path, key] of POINT_ASSETS) {
    const previous = transfers.get(path);
    if (previous && now - previous.time < 30000) continue;
    const ticket = { time: now, result: schedule(path, key).catch(() => null) };
    transfers.set(path, ticket);
    setTimeout(() => {
      if (transfers.get(path) === ticket) transfers.delete(path);
    }, 30000);
  }
  event.waitUntil(Promise.all([...transfers.values()].map(t => t.result)));
  port.onmessage = async ({ data: path }) => {
    const task = transfers.get(path);
    // A live download may outlast the application startup on a slow link.
    // A worker that disappears, on the other hand, must not block selection.
    const ping = () => port.postMessage({ path, downloading: true });
    const pulse = setInterval(ping, 1500);
    try {
      const bytes = await task?.result;
      port.postMessage({ path, bytes });
    } finally {
      clearInterval(pulse);
    }
  };
  port.postMessage("ready");
});
