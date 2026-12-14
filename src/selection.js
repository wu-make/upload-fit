import { photo, releaseIdle } from "./process.js";

const el = id => document.getElementById(id);
const dialog = el("subjects");
let idleWorker, expiry;

function releaseModel() {
  clearTimeout(expiry);
  idleWorker?.terminate();
  idleWorker = null;
}
window.addEventListener("pagehide", releaseModel);
window.addEventListener("cutout-model-change", releaseModel);

function newWorker() {
  const worker = new Worker(new URL("./selection.worker.js", import.meta.url), { type: "module" });
  const connection = window.uploadFitDownloads;
  if (connection) {
    delete window.uploadFitDownloads;
    worker.postMessage({ connection }, [connection]);
  }
  return worker;
}

export function warmSelection() {
  if (idleWorker || dialog.open || navigator.connection?.saveData) return;
  idleWorker = newWorker();
  idleWorker.onerror = releaseModel;
  idleWorker.postMessage({ warm: true, assets: new URL("cutout/", document.baseURI).href });
  expiry = setTimeout(releaseModel, 90000);
}

export async function pickSubjects(file, previous, commit, current) {
  const original = await photo(file, 2048);
  if (!current() || dialog.open) return;
  releaseIdle();
  const { width, height } = original;
  const frame = dialog.querySelector(".canvas-frame");
  const stage = el("pick-image");
  const source = el("pick-source"), preview = el("pick-preview");
  const marks = el("pick-marks");
  const zoom = el("pick-zoom");
  const mode = el("pick-mode");
  mode.value = previous?.mode ?? "auto";
  const message = el("pick-status");
  const worker = idleWorker || newWorker();
  clearTimeout(expiry);
  idleWorker = null;
  let confirmed = false;
  const listeners = new AbortController();
  function on(target, type, fn) {
    target.addEventListener(type, fn, { signal: listeners.signal });
  }
  let points = previous?.points.slice() ?? [];
  let ready = false, busy = false, keep = true, version = 0;
  let mask = null, alternatives = 0, transparent = false;
  let progress = "正在加载点选模型，可先点击图片…";
  const history = [];

  source.width = preview.width = width;
  source.height = preview.height = height;
  source.getContext("2d").drawImage(original, 0, 0);
  const pixels = original.getContext("2d").getImageData(0, 0, width, height);
  original.width = original.height = 1;
  const ctx = preview.getContext("2d");

  function fit() {
    const scale = Math.min(frame.clientWidth / width, frame.clientHeight / height) * Number(zoom.value);
    stage.style.width = Math.max(1, Math.floor(width * scale)) + "px";
    stage.style.height = Math.max(1, Math.floor(height * scale)) + "px";
  }
  function controls() {
    const count = points.filter(p => p.keep).length;
    if (!count) keep = true;
    el("pick-keep").setAttribute("aria-pressed", String(keep));
    el("pick-drop").setAttribute("aria-pressed", String(!keep));
    el("pick-drop").disabled = !count;
    el("pick-clear").disabled = !points.length;
    el("pick-undo").disabled = !history.length;
    el("pick-variant").hidden = mode.value !== "auto";
    el("pick-variant").disabled = !mask || alternatives < 2;
    el("pick-view").disabled = !mask;
    el("pick-view").textContent = transparent ? "看原图" : "看透明底";
    el("pick-view").setAttribute("aria-pressed", String(transparent));
    el("pick-save").disabled = !mask;
    stage.classList.toggle("selected", !!mask);
    stage.classList.toggle("transparent", transparent);
    message.textContent = !ready ? progress : !count ? "请点击要保留的主体。" :
      !mask ? "正在更新选区…" : "保留 " + count + " 个点，排除 " + (points.length - count) + " 个点。";
  }
  function drawMarks() {
    marks.replaceChildren();
    points.forEach((p, index) => {
      const mark = document.createElement("button");
      mark.className = p.keep ? "positive" : "negative";
      mark.textContent = p.keep ? "+" : "−";
      mark.setAttribute("aria-label", "移除第 " + (index + 1) + " 个点");
      mark.style.left = p.x * 100 + "%";
      mark.style.top = p.y * 100 + "%";
      mark.onclick = () => {
        const next = points.filter((_, i) => i !== index);
        update(next.some(p => p.keep) ? next : []);
      };
      marks.append(mark);
    });
  }
  // At most one decode runs at a time. Fast taps replace the queued request.
  function request() {
    if (!ready || busy || !points.length) return;
    busy = true;
    worker.postMessage({ version, points, mode: mode.value });
  }
  function update(next, record = true) {
    if (record) history.push({ points, mode: mode.value });
    if (history.length > 50) history.shift();
    points = next;
    version++;
    mask = null;
    transparent = false;
    drawMarks();
    controls();
    request();
  }
  function fail(text) {
    mask = null;
    controls();
    message.textContent = text;
  }
  worker.onmessage = ({ data }) => {
    if (data.progress) {
      if (data.version !== undefined) {
        if (data.version === version) message.textContent = data.progress;
        return;
      }
      progress = data.progress;
      controls();
    } else if (data.ready) {
      ready = true;
      controls();
      request();
    } else if (data.version === undefined) {
      progress = "模型加载失败，请取消后重新打开。";
      fail(progress);
    } else {
      busy = false;
      if (data.version !== version) return request();
      if (data.error) return fail(data.error);
      mask = data.mask;
      alternatives = data.alternatives;
      ctx.putImageData(data.image, 0, 0);
      controls();
    }
  };
  worker.onerror = () => {
    ready = false;
    progress = "处理线程中断，请关闭窗口后重试。";
    fail(progress);
  };
  on(el("pick-cancel"), "click", () => dialog.close());
  on(el("pick-keep"), "click", () => { keep = true; controls(); });
  on(el("pick-drop"), "click", () => { keep = false; controls(); });
  on(el("pick-undo"), "click", () => {
    const last = history.pop();
    mode.value = last.mode;
    update(last.points, false);
  });
  on(el("pick-clear"), "click", () => update([]));
  on(el("pick-variant"), "click", () => {
    const i = points.map(point => point.keep).lastIndexOf(true);
    const next = points.slice();
    next[i] = { ...next[i], variant: (next[i].variant + 1) % alternatives };
    update(next);
  });
  on(el("pick-view"), "click", () => { transparent = !transparent; controls(); });
  on(zoom, "change", fit);
  on(mode, "change", () => update(points, false));
  on(window, "resize", fit);
  on(source, "click", event => {
    if (points.length >= 32) {
      message.textContent = "每张图可标记 32 个点，请移除不需要的标记。";
      return;
    }
    const rect = source.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (x < 0 || y < 0 || x >= 1 || y >= 1) return;
    update([...points, { x, y, keep, variant: 0 }]);
  });
  on(el("pick-save"), "click", () => {
    if (mask && current()) {
      confirmed = true;
      commit({ points, mask, mode: mode.value });
    }
    dialog.close();
  });
  on(dialog, "close", () => {
    listeners.abort();
    if (confirmed && !busy) {
      // Keep only initialized model sessions, never the last photo or its features.
      worker.onmessage = worker.onerror = null;
      worker.postMessage({ release: true });
      releaseModel();
      idleWorker = worker;
      expiry = setTimeout(releaseModel, 90000);
    } else {
      worker.terminate();
    }
    marks.replaceChildren();
    source.width = source.height = preview.width = preview.height = 1;
  });
  zoom.value = "1";
  drawMarks();
  controls();
  dialog.showModal();
  fit();
  worker.postMessage({ image: pixels, assets: new URL("cutout/", document.baseURI).href }, [pixels.data.buffer]);
}
