import { removeBackground } from "./engine.js";
import { hasUniformBorder } from "./routing.js";
import { hasTransparentBorder, foregroundFraction } from "./safety.js";

export async function segment(image, mode, progress) {
  const { data, width, height } = image;
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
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
    const ai = await import("./ai.js");
    const face =
      mode === "smart"
        ? await ai.detectPortrait(data, width, height, progress)
        : null;
    const args = [data, alpha, width, height, progress, 0.02, true];
    if (face && face.area < 0.03)
      result = await ai.segmentSceneWithPortrait(...args, face);
    else if (face || mode === "portrait")
      result = await ai.segmentPortrait(...args, face);
    else result = await ai.segmentSubject(...args);
  }
  if (foregroundFraction(alpha, result.alpha) < 0.01)
    throw Error("保留的主体不足 1%，请切换识别方式或选择主体更清晰的图片。");
  for (let i = 0; i < alpha.length; i++) data[i * 4 + 3] = result.alpha[i];
  return image;
}
