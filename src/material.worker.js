import cutoutPath from "./generated/cutout-path.js";
import {
  workerCanvasAvailable,
  readPixels,
  transparentPng,
} from "./cutout-canvas.js";

const progress = (message) => self.postMessage({ progress: message });
let pending;
function browser(op, data, transfer = []) {
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    self.postMessage({ op, data }, transfer);
  });
}
async function archive(items) {
  const { Zip, ZipPassThrough } = await import("fflate");
  const parts = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    parts.push(chunk);
  });
  for (const { name, blob } of items) {
    progress("正在打包 " + name);
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    for (let start = 0; start < blob.size; start += 1024 * 1024) {
      const part = blob.slice(start, start + 1024 * 1024);
      entry.push(
        new Uint8Array(await part.arrayBuffer()),
        start + part.size === blob.size,
      );
    }
  }
  zip.end();
  return new Blob(parts, { type: "application/zip" });
}
async function parse(file) {
  const { PDFDocument } = await import("pdf-lib");
  try {
    return await PDFDocument.load(await file.arrayBuffer());
  } catch {
    throw Error("PDF 已加密或无法读取：" + file.name);
  }
}
async function buildPdf(files, cap, flatten) {
  const { PDFDocument } = await import("pdf-lib");
  let count = 0,
    hasPdf = false,
    forms = false;
  const sources = [];
  for (const file of files) {
    const doc = /\.pdf$/i.test(file.name) ? await parse(file) : null;
    if (doc && !doc.getPageCount()) throw Error("PDF 没有可用页。");
    sources.push({ file, doc });
    count += doc ? doc.getPageCount() : 1;
    if (count > 40) throw Error("每份 PDF 最多 40 页，请拆分材料项。");
    hasPdf ||= !!doc;
    forms ||= !!doc?.catalog.getAcroForm();
  }
  if (sources.length === 1 && hasPdf && files[0].size < cap)
    return [files[0].slice(0, files[0].size, "application/pdf")];
  if (forms && !flatten)
    throw Error("此 PDF 含表单或签名，合并时请先确认允许转为图片页。");
  let raster = forms,
    budget = Math.max(10000, Math.floor((cap - 1500) / count));
  for (let attempt = 0; attempt < 8; attempt++) {
    const out = await PDFDocument.create();
    for (const [index, { file, doc }] of sources.entries()) {
      progress(file.name);
      if (doc && !raster) {
        for (const page of await out.copyPages(doc, doc.getPageIndices()))
          out.addPage(page);
        continue;
      }
      for (let number = 1; number <= (doc?.getPageCount() ?? 1); number++) {
        const { blob, width, height } = await browser(doc ? "page" : "photo", {
          file,
          index,
          number,
          budget,
        });
        const image = await out.embedJpg(await blob.arrayBuffer());
        out
          .addPage([width, height])
          .drawImage(image, { x: 0, y: 0, width, height });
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
}
async function convert({ files, rule, flatten, assets, masks }) {
  const cap = Math.round(rule.mb * 1e6);
  if (rule.format === "pdf") return buildPdf(files, cap, flatten);
  const outputs = [];
  for (const file of files) {
    progress(file.name);
    if (rule.format === "original") {
      if (file.size >= cap)
        throw Error(
          "原文件超限：" + file.name + "。请选择压缩输出或调高上限。",
        );
      const ext = file.name.split(".").pop().toLowerCase();
      const mime = {
        pdf: "application/pdf",
        jpeg: "image/jpeg",
        jpg: "image/jpeg",
        png: "image/png",
        webp: "image/webp",
      }[ext];
      if (ext === "pdf") await parse(file);
      else await browser("check", { file });
      outputs.push(file.slice(0, file.size, mime));
    } else if (rule.format === "png") {
      const offscreen = workerCanvasAvailable();
      const image = offscreen
        ? await readPixels(file)
        : await browser("pixels", { file });
      let result = image;
      if (rule.background === "select") {
        const mask = masks[outputs.length];
        if (mask.width !== image.width || mask.height !== image.height)
          throw Error("图片尺寸发生变化，请重新点选主体。");
        const alpha = new Uint8Array(await mask.bytes.arrayBuffer());
        for (let i = 0; i < alpha.length; i++) image.data[4 * i + 3] = alpha[i];
      } else {
        const { segment } = await import(/* @vite-ignore */ assets + cutoutPath);
        result = await segment(image, rule.background ?? "smart", progress);
      }
      outputs.push(
        offscreen
          ? await transparentPng(result, cap)
          : await browser("png", { image: result, budget: cap }, [
              result.data.buffer,
            ]),
      );
    } else {
      outputs.push((await browser("photo", { file, budget: cap })).blob);
    }
  }
  return outputs;
}
self.onmessage = async ({ data }) => {
  if (data.reply) {
    const callback = pending;
    pending = null;
    if (data.error) callback.reject(Error(data.error));
    else callback.resolve(data.value);
    return;
  }
  try {
    const value = data.items ? await archive(data.items) : await convert(data);
    self.postMessage({ done: true, value });
  } catch (e) {
    self.postMessage({ error: e.message || "文件处理失败。" });
  }
};
