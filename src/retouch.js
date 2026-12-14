import { brushSegment } from "./figclear/engine.js";
import { transparentPng } from "./cutout-canvas.js";

const el = id => document.getElementById(id);
const dialog = el("retouch");

async function decode(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function getAlpha(image) {
  const alpha = new Uint8Array(image.width * image.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = image.data[4 * i + 3];
  return alpha;
}

export async function retouch(item, commit, current) {
  const [source, result] = await Promise.all([decode(item.source), decode(item.blob)]);
  if (!current() || dialog.open) return;
  const canvas = el("retouch-canvas");
  const frame = canvas.parentElement;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const w = canvas.width = result.naturalWidth;
  const h = canvas.height = result.naturalHeight;
  ctx.drawImage(source, 0, 0, w, h);
  const original = ctx.getImageData(0, 0, w, h);
  const originalAlpha = getAlpha(original);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(result, 0, 0);
  const image = ctx.getImageData(0, 0, w, h);
  let alpha = getAlpha(image);
  // Keep the original colours behind fully cleared pixels so undo and redo
  // only need to store the alpha channel.
  for (let p = 0; p < alpha.length; p++) {
    if (alpha[p]) continue;
    const i = p * 4;
    image.data[i] = original.data[i];
    image.data[i + 1] = original.data[i + 1];
    image.data[i + 2] = original.data[i + 2];
  }
  let restoring = true, comparing = false, saving = false, stroke;
  const undo = [], redo = [];
  const maxSteps = Math.min(24, Math.floor(32 * 1024 * 1024 / alpha.length));
  const listeners = new AbortController();
  function on(target, type, fn) {
    target.addEventListener(type, fn, { signal: listeners.signal });
  }
  function refresh() {
    el("undo").disabled = !undo.length || comparing || saving;
    el("redo").disabled = !redo.length || comparing || saving;
    el("apply-edit").disabled = comparing || saving || !undo.length;
    el("restore").setAttribute("aria-pressed", String(restoring));
    el("erase").setAttribute("aria-pressed", String(!restoring));
    el("compare").setAttribute("aria-pressed", String(comparing));
    el("compare").textContent = comparing ? "回到结果" : "看原图";
    canvas.classList.toggle("inspect", comparing);
    el("edit-message").textContent = comparing
      ? "正在查看原图。放大后可滑动定位，回到结果继续涂抹。"
      : restoring ? "沿误删的位置涂抹，恢复原图。预览底色不会写入 PNG。" : "在残留背景上涂抹，擦成透明。";
  }
  function fit() {
    const scale = Math.min(frame.clientWidth / w, frame.clientHeight / h) * Number(el("zoom").value);
    canvas.style.width = Math.max(1, Math.floor(w * scale)) + "px";
    canvas.style.height = Math.max(1, Math.floor(h * scale)) + "px";
  }
  function render(left = 0, top = 0, right = w, bottom = h) {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const p = y * w + x, i = p * 4;
        image.data[i + 3] = alpha[p];
      }
    }
    ctx.putImageData(image, 0, 0, left, top, right - left, bottom - top);
  }
  function paint(event) {
    if (!stroke || stroke.id !== event.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    const to = {
      x: Math.max(0, Math.min(w, (event.clientX - rect.left) * w / rect.width)),
      y: Math.max(0, Math.min(h, (event.clientY - rect.top) * h / rect.height)),
    };
    const from = stroke.last || to;
    const size = Math.max(2, Number(el("brush").value) * w / rect.width);
    const changed = brushSegment(original.data, originalAlpha, stroke.before, alpha,
      stroke.strengths, w, h, from, to, { size, feather: size * 0.12, restore: restoring });
    stroke.last = to;
    if (!changed) return;
    stroke.changed = true;
    const radius = size / 2 + 1;
    render(Math.max(0, Math.floor(Math.min(from.x, to.x) - radius)),
      Math.max(0, Math.floor(Math.min(from.y, to.y) - radius)),
      Math.min(w, Math.ceil(Math.max(from.x, to.x) + radius)),
      Math.min(h, Math.ceil(Math.max(from.y, to.y) + radius)));
  }
  function finish(event) {
    if (!stroke || stroke.id !== event.pointerId) return;
    if (event.type === "pointerup") paint(event);
    if (stroke.changed) {
      undo.push(stroke.before);
      if (undo.length > maxSteps) undo.shift();
      redo.length = 0;
    }
    stroke = null;
    refresh();
  }
  on(canvas, "pointerdown", event => {
    if (comparing || saving || stroke || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    stroke = { id: event.pointerId, before: alpha.slice(), strengths: new Uint8Array(alpha.length) };
    paint(event);
  });
  on(canvas, "pointermove", paint);
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) on(canvas, name, finish);
  for (const [name, stack, other] of [["undo", undo, redo], ["redo", redo, undo]]) {
    on(el(name), "click", () => {
      if (stroke || !stack.length) return;
      other.push(alpha);
      alpha = stack.pop();
      render();
      refresh();
    });
  }
  function chooseTool(restore, compare) {
    if (saving || stroke) return;
    restoring = restore;
    comparing = compare;
    ctx.putImageData(comparing ? original : image, 0, 0);
    refresh();
  }
  on(el("restore"), "click", () => chooseTool(true, false));
  on(el("erase"), "click", () => chooseTool(false, false));
  on(el("compare"), "click", () => chooseTool(restoring, !comparing));
  on(el("matte"), "change", () => { canvas.dataset.bg = el("matte").value; });
  on(el("zoom"), "change", fit);
  on(window, "resize", fit);
  on(el("discard"), "click", () => dialog.close());
  on(el("apply-edit"), "click", async () => {
    if (saving || stroke) return;
    if (!alpha.some(value => value > 0)) {
      el("edit-message").textContent = "当前图片已完全透明，请撤销或恢复主体。";
      return;
    }
    saving = true;
    refresh();
    el("edit-message").textContent = "正在检查文件大小…";
    try {
      const blob = await transparentPng(image, Math.round(item.mb * 1e6));
      if (listeners.signal.aborted) return;
      await commit(blob);
      dialog.close();
    } catch (error) {
      if (listeners.signal.aborted) return;
      saving = false;
      refresh();
      el("edit-message").textContent = error.message;
    }
  });
  on(dialog, "close", () => {
    listeners.abort();
    canvas.width = canvas.height = 1;
  });
  el("zoom").value = "1";
  el("matte").value = canvas.dataset.bg = "grid";
  refresh();
  dialog.showModal();
  fit();
}
