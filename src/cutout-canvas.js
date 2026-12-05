function surface(width, height) {
  if (typeof document === "undefined")
    return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
export function workerCanvasAvailable() {
  return (
    typeof OffscreenCanvas === "function" &&
    typeof createImageBitmap === "function" &&
    typeof OffscreenCanvas.prototype.convertToBlob === "function" &&
    !!new OffscreenCanvas(1, 1).getContext("2d")
  );
}
export async function readPixels(file) {
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 24e6)
      throw Error("照片超过 2400 万像素。");
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    const canvas = surface(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale)),
    );
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    try {
      return ctx.getImageData(0, 0, canvas.width, canvas.height);
    } finally {
      canvas.width = canvas.height = 1;
    }
  } finally {
    bitmap.close();
  }
}
export async function transparentPng(image, budget) {
  const original = surface(image.width, image.height);
  original.getContext("2d").putImageData(image, 0, 0);
  let canvas = original;
  try {
    for (let i = 0; i < 18; i++) {
      const blob = canvas.convertToBlob
        ? await canvas.convertToBlob({ type: "image/png" })
        : await new Promise((resolve, reject) =>
            canvas.toBlob(
              (b) => (b ? resolve(b) : reject(Error("PNG 编码失败。"))),
              "image/png",
            ),
          );
      if (blob.size < budget) return blob;
      const scale = Math.min(0.88, Math.sqrt(budget / blob.size) * 0.94);
      const w = Math.max(1, Math.floor(canvas.width * scale)),
        h = Math.max(1, Math.floor(canvas.height * scale));
      if (canvas !== original) canvas.width = canvas.height = 1;
      canvas = surface(w, h);
      canvas.getContext("2d").drawImage(original, 0, 0, w, h);
    }
    throw Error("PNG 超出限制，请提高上限。");
  } finally {
    canvas.width = canvas.height = original.width = original.height = 1;
  }
}
