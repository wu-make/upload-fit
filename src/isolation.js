/* Install only in the project subdirectory, never across a hosting origin.
 * Reload only an untouched page, once. Browsers without isolation simply
 * keep the single-threaded path until a subsequent navigation. */
async function enableThreads() {
  if (!import.meta.env.PROD || location.hostname !== "wu-make.github.io" ||
      window !== top || !navigator.serviceWorker ||
      !/^\/upload-fit\/(index\.html)?$/.test(location.pathname) ||
      navigator.hardwareConcurrency < 3) return;
  const sw = navigator.serviceWorker;
  if (sw.controller || window.crossOriginIsolated) return;
  const events = new AbortController();
  const stop = () => events.abort();
  for (const type of ["pointerdown", "keydown", "click", "input", "change", "drop", "hashchange", "pagehide"])
    window.addEventListener(type, stop, { capture: true, signal: events.signal });
  const timer = setTimeout(stop, 3500);
  try {
    const registration = await sw.register("./isolate.js");
    const active = await sw.ready;
    if (active.scope !== registration.scope || events.signal.aborted ||
        sessionStorage.getItem("uploadfit-isolation-attempt")) return;
    sessionStorage.setItem("uploadfit-isolation-attempt", "1");
    // Do not let a file picker open in the interval between reload() and
    // the replacement document. Restore the form if navigation is cancelled.
    const main = document.querySelector("main");
    main.inert = true;
    const restore = () => { main.inert = false; };
    window.addEventListener("pageshow", restore, { once: true });
    setTimeout(restore, 5000);
    location.reload();
    return true;
  } finally {
    clearTimeout(timer);
    stop();
  }
}
// Do not start a second download on a page about to be replaced.
export const startup = Promise.race([
  enableThreads().catch(() => {}),
  new Promise(resolve => setTimeout(resolve, 3600)),
]);
