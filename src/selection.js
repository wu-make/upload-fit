import { selectionPath } from "./generated/cutout-path.js";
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
  const worker = new Worker(new URL("cutout/" + selectionPath, document.baseURI), { type: "module" });
  const connection = window.uploadFitDownloads;
  if (connection) {
    delete window.uploadFitDownloads;
    worker.postMessage({ connection }, [connection]);
  }
  return worker;
}

export function warmSelection(mode = "select") {
  if (idleWorker || dialog.open || navigator.connection?.saveData) return;
  idleWorker = newWorker();
  idleWorker.onerror = releaseModel;
  idleWorker.postMessage({ warm: true, mode });
  expiry = setTimeout(releaseModel, 90000);
}

export async function pickSubjects(file, previous, commit, current, initialMode = "auto") {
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
  mode.value = previous?.mode ?? initialMode;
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
  let activeMode = mode.value, otherPoints = [], drag = null, usedPointMask = false, checkOutline = false;
  const help = dialog.querySelector(".pick-help");
  const isBox = () => activeMode === "box";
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
    el("pick-keep").hidden = el("pick-drop").hidden = isBox();
    el("pick-drop").disabled = !count;
    stage.classList.toggle("boxing", isBox());
    help.textContent = isBox()
      ? "拖框包住一件物体，四周留空。选错时点一下框内的主体，或重新拖框。框外会变透明。"
      : "点主体内部，可连续多选。点标记可移除。小物件、车流中的单辆车可以试「框选物体」。";
    el("pick-clear").disabled = !points.length;
    el("pick-undo").disabled = !history.length;
    el("pick-variant").hidden = mode.value !== "auto";
    el("pick-variant").disabled = !mask || alternatives < 2;
    el("pick-view").disabled = !mask;
    el("pick-view").textContent = transparent ? "看原图" : "看透明底";
    el("pick-view").setAttribute("aria-pressed", String(transparent));
    el("pick-save").disabled = !mask || !!drag;
    stage.classList.toggle("selected", !!mask);
    stage.classList.toggle("transparent", transparent);
    message.textContent = !ready ? progress : isBox() ?
      (!count ? "拖动框选要保留的物体。" : !mask ? "正在分析框内物体…" :
        checkOutline ? "可能只选中了局部。请看透明底，必要时重新框选或改用智能定位。" : "已提取框内主体，请检查边缘。") :
      usedPointMask && mask ? "已按标记重新定位，请检查轮廓。可切换智能定位调整范围。" : !count ? "请点击要保留的主体。" :
      !mask ? "正在更新选区…" : "保留 " + count + " 个点，排除 " + (points.length - count) + " 个点。";
  }
  function drawBox({ left, top, right, bottom }) {
    const outline = document.createElement("div");
    outline.className = "pick-rectangle";
    Object.assign(outline.style, {
      left: left * 100 + "%", top: top * 100 + "%",
      width: (right - left) * 100 + "%", height: (bottom - top) * 100 + "%",
    });
    marks.replaceChildren(outline);
  }
  function drawMarks() {
    marks.replaceChildren();
    points.forEach((p, index) => {
      if (p.box) {
        drawBox(p.box);
        if (p.anchor) {
          const dot = document.createElement("span");
          dot.className = "pick-anchor";
          dot.style.left = p.anchor.x * 100 + "%";
          dot.style.top = p.anchor.y * 100 + "%";
          marks.append(dot);
        }
        return;
      }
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
    if (record) history.push({ points, mode: activeMode, otherPoints });
    if (history.length > 50) history.shift();
    if (record && isBox() !== (mode.value === "box")) {
      otherPoints = points;
    }
    activeMode = mode.value;
    usedPointMask = false;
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
      // A prewarmed box worker can accept the rectangle before the weights
      // arrive. Its download messages have no selection version yet.
      if (isBox() && busy && !mask && points.length) message.textContent = progress;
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
      usedPointMask = data.usedPointMask;
      checkOutline = data.checkOutline;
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
    otherPoints = last.otherPoints;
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
  on(mode, "change", () => {
    drag = null;
    stage.classList.remove("framing");
    update(isBox() === (mode.value === "box") ? points : otherPoints);
  });
  function position(event) {
    const r = source.getBoundingClientRect();
    const unit = v => Math.min(1, Math.max(0, v));
    return { x: unit((event.clientX - r.left) / r.width), y: unit((event.clientY - r.top) / r.height) };
  }
  function bounds(event) {
    const { x, y } = position(event);
    return {
      left: Math.min(drag.x, x), right: Math.max(drag.x, x),
      top: Math.min(drag.y, y), bottom: Math.max(drag.y, y),
    };
  }
  on(source, "pointerdown", event => {
    if (!isBox() || drag || event.button !== 0) return;
    drag = { id: event.pointerId, ...position(event) };
    source.setPointerCapture(event.pointerId);
    transparent = false;
    controls();
    stage.classList.add("framing");
    drawBox(bounds(event));
  });
  on(source, "pointermove", event => {
    if (drag?.id === event.pointerId) drawBox(bounds(event));
  });
  function finishBox(event) {
    if (drag?.id !== event.pointerId) return;
    const box = bounds(event);
    drag = null;
    stage.classList.remove("framing");
    controls();
    if (event.type !== "pointerup") return drawMarks();
    const previousBox = points[0]?.box;
    const hit = position(event);
    if (previousBox && (box.right - box.left) * source.clientWidth < 6 &&
        (box.bottom - box.top) * source.clientHeight < 6 &&
        hit.x >= previousBox.left && hit.x < previousBox.right &&
        hit.y >= previousBox.top && hit.y < previousBox.bottom) {
      update([{ keep: true, box: previousBox, anchor: hit }]);
      return;
    }
    if ((box.right - box.left) * width < 8 || (box.bottom - box.top) * height < 8) {
      drawMarks();
      message.textContent = "请拖出一个矩形，把整件物体框进去。";
      return;
    }
    update([{ keep: true, box }]);
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) on(source, type, finishBox);
  on(window, "resize", fit);
  on(source, "click", event => {
    if (isBox()) return;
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
    if (mask && !drag && current()) {
      confirmed = true;
      commit({ points, mask, mode: mode.value });
    }
    dialog.close();
  });
  on(dialog, "close", () => {
    listeners.abort();
    stage.classList.remove("framing");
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
  worker.postMessage({ image: pixels, mode: mode.value }, [pixels.data.buffer]);
}
