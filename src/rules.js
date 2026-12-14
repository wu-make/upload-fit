export const initial = () => ({
  v: 1,
  title: "我的材料清单",
  slots: [{ name: "申请材料", format: "pdf", mb: 2 }],
});
export function validate(value) {
  const string = (s, max) =>
    typeof s === "string" && s.trim().length > 0 && s.length <= max;
  if (
    value?.v !== 1 ||
    !string(value.title, 48) ||
    !Array.isArray(value.slots) ||
    !value.slots.length ||
    value.slots.length > 12
  )
    throw Error("模板无效，支持 1–12 个材料项。");
  const slots = value.slots.map((s) => {
    if (
      !s ||
      !string(s.name, 40) ||
      !["pdf", "jpg", "png", "original"].includes(s.format) ||
      (s.format === "png" &&
        !["smart", "select", "box", "portrait", "group", "photo", "multi", "detail", "diagram"].includes(
          s.background ?? "smart",
        )) ||
      !Number.isFinite(s.mb) ||
      s.mb < 0.01 ||
      s.mb > 100 ||
      Math.abs(s.mb * 100 - Math.round(s.mb * 100)) > 1e-8
    )
      throw Error("请检查材料名称、格式和上限（0.01–100 MB，最多两位小数）。");
    const slot = { name: s.name.trim(), format: s.format, mb: s.mb };
    if (s.format === "png") slot.background = s.background ?? "smart";
    return slot;
  });
  return { v: 1, title: value.title.trim(), slots };
}
export function encodeTemplate(config) {
  return encodeURIComponent(JSON.stringify(validate(config)));
}
export function decodeTemplate(hash) {
  if (hash.length > 26000) throw Error("模板链接过长。");
  return validate(JSON.parse(decodeURIComponent(hash)));
}
export function outputName(prefix, name, extension, used) {
  const clean = (s) =>
    s
      .normalize("NFC")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/[. ]+$/g, "")
      .trim();
  let base = [clean(prefix), clean(name)].filter(Boolean).join("_") || "材料";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base))
    base = "_" + base;
  let n = 1,
    file = base + "." + extension;
  while (used.has(file.toLowerCase()))
    file = base + "_" + String(++n).padStart(2, "0") + "." + extension;
  used.add(file.toLowerCase());
  return file;
}
