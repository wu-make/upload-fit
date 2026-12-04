import {
  initial,
  validate,
  encodeTemplate,
  decodeTemplate,
  outputName,
} from "./rules.js";
import { accepts, isPdf, convert } from "./process.js";
import { zipSync } from "fflate";

const $ = (id) => document.getElementById(id);
const picks = new WeakMap(),
  cards = () => Array.from($("slots").children);
let results = [],
  saved = [],
  working = false;
const status = (message) => {
  $("status").textContent = message;
};
function resetOutput() {
  for (const item of results) URL.revokeObjectURL(item.url);
  results = [];
  $("results").hidden = true;
  $("outputs").replaceChildren();
  $("link-wrap").hidden = true;
  status("");
}
function button(label, handler, disabled = false) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.onclick = handler;
  b.disabled = disabled;
  return b;
}
function syncCards() {
  cards().forEach((card, i) => {
    card.querySelector(".number").textContent = String(i + 1).padStart(2, "0");
    card.querySelector(".remove").disabled = cards().length === 1;
  });
  $("add").disabled = cards().length >= 12;
}
function addCard(rule) {
  const card = $("slot").content.firstElementChild.cloneNode(true);
  const el = (sel) => card.querySelector(sel);
  const files = [];
  picks.set(card, files);
  el(".slot-name").value = rule.name;
  el(".format").value = rule.format;
  el(".limit").value = rule.mb;
  function drawFiles() {
    const list = el(".files");
    list.replaceChildren();
    files.forEach((file, i) => {
      const li = document.createElement("li");
      li.className = "row";
      const label = document.createElement("span");
      label.textContent = i + 1 + ". " + file.name;
      function reorder(step) {
        resetOutput();
        [files[i], files[i + step]] = [files[i + step], files[i]];
        drawFiles();
      }
      li.append(
        label,
        button("上移", () => reorder(-1), !i),
        button("下移", () => reorder(1), i === files.length - 1),
        button("移除", () => {
          resetOutput();
          files.splice(i, 1);
          drawFiles();
        }),
      );
      list.append(li);
    });
  }
  function syncFormat() {
    const mode = el(".format").value,
      pdf = mode !== "jpg";
    el(".picker").accept = ".jpg,.jpeg,.png,.webp" + (pdf ? ",.pdf" : "");
    el(".drop small").textContent =
      mode === "original"
        ? "JPG、PNG、WebP 或 PDF · 仅检查大小与命名"
        : pdf
          ? "JPG、PNG、WebP 或 PDF · 按清单顺序合并"
          : "JPG、PNG 或 WebP · 每张单独导出";
  }
  function addFiles(incoming) {
    if (working) return;
    resetOutput();
    const added = Array.from(incoming);
    const invalid = added.find(
      (f) =>
        !accepts(f) ||
        f.size === 0 ||
        f.size > 40e6 ||
        (el(".format").value === "jpg" && isPdf(f)),
    );
    if (invalid) {
      status(
        "未添加 " + invalid.name + "。请检查格式、空文件或 40 MB 单文件上限。",
      );
      return;
    }
    if (files.length + added.length > 40) {
      status("每个材料项最多选择 40 个文件。");
      return;
    }
    files.push(...added);
    drawFiles();
  }
  el(".picker").onchange = (e) => {
    addFiles(e.target.files);
    e.target.value = "";
  };
  el(".drop").ondragover = (e) => e.preventDefault();
  el(".drop").ondrop = (e) => {
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  };
  el(".format").onchange = syncFormat;
  syncFormat();
  el(".remove").onclick = () => {
    resetOutput();
    card.remove();
    syncCards();
  };
  $("slots").append(card);
  syncCards();
}
function config() {
  return validate({
    v: 1,
    title: $("title").value,
    slots: cards().map((c) => ({
      name: c.querySelector(".slot-name").value,
      format: c.querySelector(".format").value,
      mb: Number(c.querySelector(".limit").value),
    })),
  });
}
function apply(config) {
  resetOutput();
  $("slots").replaceChildren();
  $("title").value = config.title;
  for (const slot of config.slots) addCard(slot);
}
function showSaved() {
  const sel = $("saved");
  sel.replaceChildren(new Option("选择模板…", ""));
  saved.forEach((c, i) => sel.add(new Option(c.title, String(i))));
  $("saved-wrap").hidden = !saved.length;
}
try {
  saved = JSON.parse(localStorage.getItem("uploadfit-v1") || "[]").map(
    validate,
  );
} catch {
  saved = [];
}
showSaved();
function openTemplate() {
  try {
    apply(
      location.hash.startsWith("#t=")
        ? decodeTemplate(location.hash.slice(3))
        : initial(),
    );
  } catch {
    apply(initial());
    status("分享链接无效，已打开空白清单。");
  }
}
openTemplate();
window.addEventListener("hashchange", (event) => {
  if (working || (cards().some((card) => picks.get(card).length) &&
      !confirm("切换分享模板会清空当前文件，继续吗？"))) {
    history.replaceState(null, "", event.oldURL);
    return;
  }
  openTemplate();
});
$("saved").onchange = (e) => {
  if (e.target.value === "") return;
  if (
    cards().some((c) => picks.get(c).length) &&
    !confirm("切换模板会清空当前文件，继续吗？")
  ) {
    e.target.value = "";
    return;
  }
  apply(saved[Number(e.target.value)]);
  e.target.value = "";
};
$("controls").addEventListener("input", (e) => {
  if (!["sharelink", "saved"].includes(e.target.id) && e.target.type !== "file")
    resetOutput();
});
$("add").onclick = () => {
  resetOutput();
  addCard({ name: "材料" + (cards().length + 1), format: "pdf", mb: 2 });
};
$("save").onclick = () => {
  try {
    const c = config();
    const next = [c, ...saved.filter((x) => x.title !== c.title)].slice(0, 40);
    localStorage.setItem("uploadfit-v1", JSON.stringify(next));
    saved = next;
    showSaved();
    status("已保存到此浏览器：" + c.title);
  } catch (e) {
    status("保存失败。" + e.message);
  }
};
$("share").onclick = async () => {
  try {
    const url = new URL(location.href);
    url.hash = "t=" + encodeTemplate(config());
    $("sharelink").value = url.href;
    $("link-wrap").hidden = false;
    try {
      await navigator.clipboard.writeText(url.href);
      status("模板链接已复制。");
    } catch {
      $("sharelink").select();
      status("模板链接已生成，请复制。");
    }
  } catch (e) {
    status(e.message);
  }
};
$("work").onsubmit = async (e) => {
  e.preventDefault();
  if (working) return;
  resetOutput();
  let current = "",
    pending = [];
  try {
    const c = config(),
      groups = cards().map((card) => picks.get(card).slice());
    const missing = groups.findIndex((group) => !group.length);
    if (missing >= 0)
      throw Error("请为「" + c.slots[missing].name + "」选择文件。");
    if (groups.flat().reduce((sum, f) => sum + f.size, 0) > 120e6)
      throw Error("单次整理最多 120 MB，请分批处理。");
    working = true;
    $("controls").disabled = true;
    const used = new Set();
    for (let i = 0; i < c.slots.length; i++) {
      const rule = c.slots[i];
      current = rule.name;
      const blobs = await convert(
        groups[i],
        rule,
        $("flatten").checked,
        (name) => status("正在整理 " + current + " · " + name),
      );
      for (const [j, blob] of blobs.entries()) {
        if (!blob.size || blob.size >= Math.round(rule.mb * 1e6))
          throw Error("成品未通过大小检查。");
        pending.push({
          name: outputName(
            $("prefix").value,
            rule.name,
            rule.format === "original"
              ? groups[i][j].name.split(".").pop().toLowerCase()
              : rule.format,
            used,
          ),
          blob,
          mb: rule.mb,
        });
      }
    }
    results = pending.map((r) => ({ ...r, url: URL.createObjectURL(r.blob) }));
    for (const item of results) {
      const row = document.createElement("div");
      row.className = "row";
      const label = document.createElement("span");
      label.textContent =
        item.name +
        " · " +
        item.blob.size.toLocaleString() +
        " B / " +
        item.mb +
        " MB";
      const view = document.createElement("a");
      view.href = item.url;
      view.target = "_blank";
      view.rel = "noopener";
      view.textContent = "预览";
      const a = document.createElement("a");
      a.className = "action";
      a.href = item.url;
      a.download = item.name;
      a.textContent = "下载";
      row.append(label, view, a);
      $("outputs").append(row);
    }
    $("results").hidden = false;
    status("已检查 " + results.length + " 份文件，全部小于所设上限。");
    $("results").scrollIntoView({ block: "nearest" });
  } catch (err) {
    status((current ? "「" + current + "」" : "") + err.message);
  } finally {
    working = false;
    $("controls").disabled = false;
  }
};
$("zip").onclick = async () => {
  if (working) return;
  working = true;
  $("zip").disabled = true;
  $("controls").disabled = true;
  try {
    const files = Object.create(null);
    for (const item of results)
      files[item.name] = new Uint8Array(await item.blob.arrayBuffer());
    const url = URL.createObjectURL(
      new Blob([zipSync(files, { level: 0 })], { type: "application/zip" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = outputName("", $("title").value, "zip", new Set());
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    status("打包失败：" + err.message);
  } finally {
    working = false;
    $("zip").disabled = false;
    $("controls").disabled = false;
  }
};
