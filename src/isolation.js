// Injected at the start of the production document. Never delay the file picker.
(() => {
  if (location.hostname !== "wu-make.github.io" || window !== top ||
      !/^\/upload-fit\/(index\.html)?$/.test(location.pathname)) return;
  let sw;
  try { sw = navigator.serviceWorker; } catch { return; }
  if (!sw || navigator.hardwareConcurrency < 3) return;
  const script = new URL("./isolate.js", location.href).href;
  function prime(active) {
    if (active?.scriptURL !== script || navigator.connection?.saveData ||
        !location.hash.startsWith("#t=") || location.hash.length > 26003) return;
    try {
      const spec = JSON.parse(decodeURIComponent(location.hash.slice(3)));
      if (!spec.slots.some(s => s.format === "png" && s.background === "select")) return;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({data}) => {
        if (data !== "ready") return;
        port1.onmessage = null;
        window.uploadFitDownloads = port1;
      };
      active.postMessage("point-start", [port2]);
    } catch { /* Invalid templates are handled by the editor. */ }
  }
  if (sw.controller) {
    try {
      if (window.crossOriginIsolated) sessionStorage.removeItem("uploadfit-isolation-attempt");
    } catch { /* Private browsing may disable storage. */ }
    prime(sw.controller);
    return;
  }
  if (window.crossOriginIsolated) return;
  const events = new AbortController();
  const stop = () => events.abort();
  for (const type of ["pointerdown", "keydown", "click", "input", "change", "drop", "hashchange", "pagehide"])
    window.addEventListener(type, stop, { capture: true, signal: events.signal });
  const interrupted = new Promise(resolve =>
    events.signal.addEventListener("abort", () => resolve(false), { once: true }));
  // A slow registration may finish well after the old 3.5 second cutoff.
  // A gesture takes precedence and immediately unlocks normal model loading.
  const timer = setTimeout(stop, 12000);
  async function install() {
    const registration = await sw.register(script);
    const active = await sw.ready;
    if (active.scope !== registration.scope || active.active?.scriptURL !== script ||
        events.signal.aborted || sessionStorage.getItem("uploadfit-isolation-attempt")) return;
    sessionStorage.setItem("uploadfit-isolation-attempt", "1");
    prime(active.active);
    // A user may start editing before registration completes. Only navigate
    // while the page is untouched, and block input during the navigation.
    document.documentElement.inert = true;
    const restore = () => { document.documentElement.inert = false; };
    window.addEventListener("pageshow", restore, { once: true });
    setTimeout(restore, 5000);
    location.reload();
    return true;
  }
  window.uploadFitStartup = Promise.race([install().catch(() => false), interrupted])
    .finally(() => { clearTimeout(timer); stop(); });
})();
