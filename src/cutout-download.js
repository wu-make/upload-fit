import { generateOutput } from "./figclear/output.js";
import { outputName } from "./rules.js";
import { photo } from "./process.js";

// All conversions and edits start with the transparent master. Never feed
// an already flattened JPEG or a lossy preview back into the editor.
export async function cutoutFile(master, format, mb) {
  if (format === "png") return master;
  if (format !== "webp" && format !== "jpg") throw Error("不支持该图片格式。");
  const source = await photo(master, 2048);
  try {
    const targetBytes = Math.round(mb * 1e6);
    const { blob } = await generateOutput(source, {
      format: format === "jpg" ? "jpeg" : "webp",
      background: "#ffffff",
      targetBytes,
    });
    if (!blob.size || blob.size >= targetBytes) throw Error("文件超出大小限制。");
    return blob;
  } finally {
    source.width = source.height = 1;
  }
}

export function downloadName(pngName, format, items, current) {
  const used = new Set(items.filter(item => item !== current).map(item => item.name.toLowerCase()));
  return outputName("", pngName.slice(0, -4), format, used);
}

let supportsWebp;
export function formatPicker(name) {
  const select = document.createElement("select");
  select.className = "download-format";
  select.setAttribute("aria-label", name + " 下载格式");
  supportsWebp ??= document.createElement("canvas").toDataURL("image/webp").startsWith("data:image/webp");
  const webp = new Option(supportsWebp ? "WebP · 透明" : "WebP · 此浏览器不支持", "webp");
  webp.disabled = !supportsWebp;
  select.append(new Option("PNG · 透明", "png"), webp, new Option("JPG · 白底", "jpg"));
  return select;
}
