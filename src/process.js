import { PDFDocument } from "pdf-lib";
import { generateOutput } from "./figclear/output.js";

const MAX_PAGES = 40;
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

async function photo(file) {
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
      4096 / Math.max(img.naturalHeight, img.naturalWidth),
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

async function addPhotoPage(out, canvas, width, height, budget) {
  const blob = await jpg(canvas, budget);
  const image = await out.embedJpg(await blob.arrayBuffer());
  out.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
}

export async function convert(files, rule, flatten, progress) {
  const cap = Math.round(rule.mb * 1e6);
  for (const file of files) await checkHeader(file);
  if (rule.format === "original") {
    const originals = [];
    for (const file of files) {
      if (file.size >= cap)
        throw Error(
          "原文件超限：" + file.name + "。请选择压缩输出或调高上限。",
        );
      const ext = file.name.split(".").pop().toLowerCase();
      const mime = {
        pdf: "application/pdf",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        png: "image/png",
        webp: "image/webp",
      }[ext];
      if (isPdf(file))
        await PDFDocument.load(await file.arrayBuffer()).catch(() => {
          throw Error("PDF 已加密或无法读取：" + file.name);
        });
      else {
        const canvas = await photo(file);
        canvas.width = canvas.height = 1;
      }
      originals.push(file.slice(0, file.size, mime));
    }
    return originals;
  }
  if (rule.format === "jpg") {
    const result = [];
    for (const file of files) {
      if (isPdf(file)) throw Error("JPG 材料项只接受照片。");
      progress(file.name);
      result.push(await jpg(await photo(file), cap));
    }
    return result;
  }

  const sources = [];
  let count = 0,
    hasPdf = false,
    forms = false;
  for (const file of files) {
    if (isPdf(file)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const doc = await PDFDocument.load(bytes).catch(() => {
        throw Error("PDF 已加密或无法读取：" + file.name);
      });
      if (!doc.getPageCount()) throw Error("PDF 没有可用页。");
      sources.push({ file, bytes, doc });
      count += doc.getPageCount();
      hasPdf = true;
      forms ||= !!doc.catalog.getAcroForm();
    } else {
      sources.push({ file });
      count++;
    }
    if (count > MAX_PAGES)
      throw Error("每份 PDF 最多 40 页。请拆成两个材料项。");
  }
  if (files.length === 1 && hasPdf && files[0].size < cap)
    return [files[0].slice(0, files[0].size, "application/pdf")];
  let raster = forms;
  if (forms && !flatten)
    throw Error("此 PDF 含表单或签名；合并或缩小时请先确认允许转为图片页。");
  let budget = Math.min(
    100e6,
    Math.max(10000, Math.floor((cap - 1500) / count)),
  );
  const loaded = new Map();
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      const out = await PDFDocument.create();
      for (const source of sources) {
        progress(source.file.name);
        if (!source.doc) {
          const canvas = await photo(source.file);
          await addPhotoPage(
            out,
            canvas,
            canvas.width * 0.75,
            canvas.height * 0.75,
            budget,
          );
        } else if (!raster) {
          const pages = await out.copyPages(
            source.doc,
            source.doc.getPageIndices(),
          );
          for (const page of pages) out.addPage(page);
        } else {
          if (!loaded.has(source))
            loaded.set(source, await renderSource(source.bytes));
          const doc = loaded.get(source);
          for (let i = 1; i <= doc.numPages; i++) {
            const page = await doc.getPage(i);
            const view = page.getViewport({ scale: 1 });
            const viewport = page.getViewport({
              scale: Math.min(2, 2400 / Math.max(view.width, view.height)),
            });
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.ceil(viewport.width));
            canvas.height = Math.max(1, Math.ceil(viewport.height));
            await page.render({ canvas, viewport }).promise;
            await addPhotoPage(out, canvas, view.width, view.height, budget);
            page.cleanup();
          }
        }
      }
      const blob = new Blob([await out.save()], { type: "application/pdf" });
      if (blob.size < cap) return [blob];
      if (hasPdf && !raster) {
        if (!flatten)
          throw Error(
            "保留原 PDF 页后仍超限。可提高上限，或勾选允许转为图片页。",
          );
        raster = true;
        continue;
      }
      const next = Math.max(
        10000,
        Math.floor(budget * Math.min(0.85, (0.93 * cap) / blob.size)),
      );
      if (next === budget) break;
      budget = next;
    }
    throw Error("这个大小无法容纳全部页面，请调高上限或拆分材料项。");
  } finally {
    for (const doc of loaded.values()) await doc.destroy();
  }
}
