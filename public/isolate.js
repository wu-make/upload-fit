/* Pages cannot set isolation headers itself. Forward only the app shell and
 * its workers. Never cache responses or intercept photo/model requests. */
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
