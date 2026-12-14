import { transparentPng } from "./cutout-canvas.js";
import { generateOutput } from "./figclear/output.js";

export const accepts = (file) => /\.(pdf|png|jpe?g|webp)$/i.test(file.name);
export const isPdf = (file) => /\.pdf$/i.test(file.name);

async function checkHeader(file) {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = String.fromCharCode(...b);
  const ext = file.name.split(".").pop().toLowerCase();
  const matches = {
    png: b[0] === 137 && ascii.slice(1, 4) === "PNG",
    jpg: b[0] === 255 && b[1] === 216,
    jpeg: b[0] === 255 && b[1] === 216,
    webp: ascii.startsWith("RIFF") && ascii.slice(8) === "WEBP",
    pdf: ascii.startsWith("%PDF-"),
  };
  if (!matches[ext])
    throw Error("文件损坏、扩展名不符或无法解码：" + file.name);
}

export async function photo(file, longest = 4096) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw Error("照片损坏或无法解码：" + file.name);
    });
    if (img.naturalWidth * img.naturalHeight > 24e6)
      throw Error("照片超过 2400 万像素：" + file.name);
    const scale = Math.min(
      1,
      longest / Math.max(img.naturalHeight, img.naturalWidth),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function jpg(canvas, budget) {
  try {
    return (
      await generateOutput(canvas, { format: "jpeg", targetBytes: budget })
    ).blob;
  } finally {
    canvas.width = canvas.height = 1;
  }
}

async function renderSource(bytes) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = (
    await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  ).default;
  const base = new URL("pdf-assets/", document.baseURI).href;
  return pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    cMapUrl: base + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: base + "standard_fonts/",
    wasmUrl: base + "wasm/",
    iccUrl: base + "iccs/",
  }).promise;
}

async function imageOperation(op, data, documents) {
  if (op === "png") return transparentPng(data.image, data.budget);
  if (op === "page") {
    if (!documents.has(data.index))
      documents.set(
        data.index,
        renderSource(new Uint8Array(await data.file.arrayBuffer())),
      );
    const doc = await documents.get(data.index);
    const page = await doc.getPage(data.number);
    const view = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(2, 2400 / Math.max(view.width, view.height)),
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    try {
      await page.render({ canvas, viewport }).promise;
      return {
        width: view.width,
        height: view.height,
        blob: await jpg(canvas, data.budget),
      };
    } finally {
      page.cleanup();
      canvas.width = canvas.height = 1;
    }
  }
  const canvas = await photo(data.file, op === "pixels" ? 2048 : 4096);
  try {
    if (op === "check") return true;
    if (op === "pixels")
      return canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height);
    return {
      width: canvas.width * 0.75,
      height: canvas.height * 0.75,
      blob: await jpg(canvas, data.budget),
    };
  } finally {
    canvas.width = canvas.height = 1;
  }
}

let idleCutout = null,
  idleTimer;
export function releaseIdle() {
  clearTimeout(idleTimer);
  idleCutout?.worker.terminate();
  idleCutout = null;
}
window.addEventListener("pagehide", releaseIdle);
export async function runJob(job, progress, signal) {
  if (job.files) {
    for (const file of job.files) {
      await checkHeader(file);
      if (isPdf(file) && ["jpg", "png"].includes(job.rule.format))
        throw Error("图片输出仅接受 JPG、PNG、WebP 照片。");
    }
  }
  if (signal.aborted) throw Error("已取消。");
  const mode =
    job.rule?.format === "png" ? (job.rule.background ?? "smart") : null;
  if (mode && mode !== "select") window.dispatchEvent(new Event("cutout-model-change"));
  const reusable = mode && idleCutout?.mode === mode ? idleCutout.worker : null;
  if (reusable) {
    clearTimeout(idleTimer);
    idleCutout = null;
  } else if (mode) releaseIdle();
  const worker =
    reusable ||
    new Worker(new URL("./material.worker.js", import.meta.url), {
      type: "module",
    });
  const documents = new Map();
  let cancel,
    successful = false;
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => reject(Error("已取消。"));
      signal.addEventListener("abort", cancel, { once: true });
      worker.onerror = () => reject(Error("处理线程中断，请重试或分批处理。"));
      worker.onmessageerror = () => reject(Error("浏览器无法传递文件数据。"));
      worker.onmessage = async ({ data }) => {
        if (data.progress) {
          progress(data.progress);
          return;
        }
        if (data.error) {
          reject(Error(data.error));
          return;
        }
        if (data.done) {
          successful = true;
          resolve(data.value);
          return;
        }
        try {
          const value = await imageOperation(data.op, data.data, documents);
          if (!signal.aborted)
            worker.postMessage(
              { reply: true, value },
              data.op === "pixels" ? [value.data.buffer] : [],
            );
        } catch (e) {
          if (!signal.aborted)
            worker.postMessage({ reply: true, error: e.message });
        }
      };
      worker.postMessage({
        ...job,
        assets: new URL("cutout/", document.baseURI).href,
      });
    });
  } finally {
    if (mode && mode !== "select" && successful && !signal.aborted) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      releaseIdle();
      idleCutout = { mode, worker };
      idleTimer = setTimeout(releaseIdle, 90000);
    } else worker.terminate();
    signal.removeEventListener("abort", cancel);
    for (const doc of documents.values())
      await doc.then((d) => d.destroy()).catch(() => {});
  }
}
