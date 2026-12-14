import { removeBackground } from "./engine.js";
import { hasUniformBorder } from "./routing.js";
import { hasTransparentBorder, foregroundFraction } from "./safety.js";
import { refineEdges } from "./refine.js";
export { attachDownloads } from "./ai.js";
export { warmSelection, prepareSelection, selectionAlpha } from "./selection.js";

async function photograph(data, alpha, width, height, mode, progress) {
  const ai = await import("./ai.js");
  const all = mode === "group" || mode === "multi";
  const args = [data, alpha, width, height, progress, 0.02, !all];
  if (mode === "portrait" || mode === "group") return ai.segmentPortrait(...args);
  if (mode !== "smart") return ai.segmentSubject(...args, mode === "detail");

  let face = null;
  try {
    face = await ai.detectPortrait(data, width, height, progress);
  } catch {
    progress("人脸检测暂不可用，正在识别主体…");
  }
  const portrait = () => ai.segmentPortrait(...args, face);
  const subject = () => ai.segmentSubject(...args);
  const primary = face && face.area < 0.03
    ? () => ai.segmentSceneWithPortrait(...args, face)
    : face ? portrait : subject;
  try {
    const result = await primary();
    const fraction = foregroundFraction(alpha, result.alpha);
    if (fraction >= 0.01 && fraction <= 0.995) return result;
  } catch {
    // An unavailable model or a uniform mask can be recovered by the other model.
  }
  progress("首次识别未得到可靠主体，正在换用另一种方式…");
  return face && face.area >= 0.03 ? subject() : portrait();
}

export async function segment(image, mode, progress) {
  const { data, width, height } = image;
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  if (!alpha.some(a => a > 0)) throw Error("这张图完全透明，请选择有可见内容的原图。");
  if (mode === "smart" && hasTransparentBorder(data, width, height))
    return image;
  let result;
  if (
    mode === "diagram" ||
    (mode === "smart" && hasUniformBorder(data, width, height))
  ) {
    result = removeBackground(data, alpha, width, height, {
      mode: "auto",
      tolerance: 24,
      feather: 0,
    });
  } else {
    result = await photograph(data, alpha, width, height, mode, progress);
    result.alpha = refineEdges(data, result.alpha, width, height);
    if (foregroundFraction(alpha, result.alpha) > 0.995)
      throw Error("几乎没有分离出背景，请切换识别方式或换一张照片。");
  }
  if (foregroundFraction(alpha, result.alpha) < 0.01)
    throw Error("保留的主体不足 1%，请切换识别方式或选择主体更清晰的图片。");
  for (let i = 0; i < alpha.length; i++) data[i * 4 + 3] = result.alpha[i];
  return image;
}
