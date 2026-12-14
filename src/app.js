import { cutoutFile, downloadName, formatPicker } from "./cutout-download.js";
import { pickSubjects, warmSelection } from "./selection.js";
import {
  initial,
  validate,
  encodeTemplate,
  decodeTemplate,
  outputName,
} from "./rules.js";
import { accepts, isPdf, runJob } from "./process.js";

const interactive = value => value === "select" || value === "box";
const startup = window.uploadFitStartup ?? Promise.resolve();
const $ = (id) => document.getElementById(id);
const picks = new WeakMap(),
  selections = new WeakMap(),
  cards = () => Array.from($("slots").children);
let results = [],
  saved = [],
  working = false;
let converting = false;
const status = (message) => {
  $("status").textContent = message;
};
let controller, archiveURL;
function setBusy(busy) {
  working = busy;
  $("controls").disabled = busy;
  $("zip").disabled = busy;
  for (const select of $("outputs").querySelectorAll(".download-format")) select.disabled = busy;
  $("cancel-job").hidden = !busy;
  controller = busy ? new AbortController() : null;
}
$("cancel-job").onclick = () => controller?.abort();
function invalidateArchive() {
  if (archiveURL) URL.revokeObjectURL(archiveURL);
  archiveURL = null;
}
function resetOutput() {
  invalidateArchive();
  if ($("subjects").open) $("subjects").close();
  if ($("retouch").open) $("retouch").close();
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
  el(".background").value = rule.background ?? "smart";
  const selecting = () => el(".format").value === "png" && interactive(el(".background").value);
  async function choose(file) {
    const current = () => card.isConnected && files.includes(file) && selecting() && !working;
    try {
      if (!current()) return;
      await pickSubjects(file, selections.get(file), choice => {
        selections.set(file, choice);
        resetOutput();
        drawFiles();
        status("已保存选区。点「整理并检查文件」生成透明 PNG。");
      }, current, el(".background").value === "box" ? "box" : "auto");
    } catch (error) {
      status("无法打开图片。" + error.message);
    }
  }
  function drawFiles() {
    const list = el(".files");
    list.replaceChildren();
    files.forEach((file, i) => {
      const li = document.createElement("li");
      li.className = "row";
      const label = document.createElement("span");
      label.textContent = i + 1 + ". " + file.name;
      li.append(label);
      if (selecting()) {
        const saved = selections.has(file);
        const select = button(saved ? "修改选区" : el(".background").value === "box" ? "框选物体" : "点选主体", () => choose(file));
        select.className = "pick-button";
        li.append(select);
      }
      function reorder(step) {
        resetOutput();
        [files[i], files[i + step]] = [files[i + step], files[i]];
        drawFiles();
      }
      li.append(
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
  const initialHint = el(".mode-hint").textContent;
  function syncFormat() {
    const mode = el(".format").value,
      pdf = mode === "original" || mode === "pdf";
    el(".cutout-settings").hidden = mode !== "png";
    el(".mode-hint").textContent = selecting() && el(".background").value === "box"
      ? "沿对角线拖框选一件物品。首次下载约 24 MB 物体模型，轮廓不清时会加载点选模型。"
      : selecting()
      ? "逐张点击要保留的人或物体，可多选。首次下载约 11 MB 识别模型，另需运行库，图片留在本机。"
      : initialHint;
    if (selecting()) {
      startup.then(reloading => {
        if (reloading) return;
        if (card.isConnected && selecting() && !files.length && !working) warmSelection(el(".background").value);
      }).catch(() => {});
    }
    drawFiles();
    el(".picker").accept = ".jpg,.jpeg,.png,.webp" + (pdf ? ",.pdf" : "");
    el(".drop small").textContent =
      mode === "original"
        ? "JPG、PNG、WebP 或 PDF · 仅检查大小与命名"
        : pdf
          ? "JPG、PNG、WebP 或 PDF · 按清单顺序合并"
          : mode === "png"
            ? "JPG、PNG 或 WebP · 默认透明 PNG，可在结果中换格式"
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
        (["jpg", "png"].includes(el(".format").value) && isPdf(f)),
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
    if (selecting() && added.length === 1) choose(added[0]);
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
  el(".background").onchange = syncFormat;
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
      background: c.querySelector(".background").value,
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
  if (
    working || converting || $("subjects").open ||
    (cards().some((card) => picks.get(card).length) &&
      !confirm("切换分享模板会清空当前文件，继续吗？"))
  ) {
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
  if (working || converting) return;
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
    for (const [i, rule] of c.slots.entries()) {
      if (!interactive(rule.background)) continue;
      const missing = groups[i].findIndex(file => !selections.has(file));
      if (missing >= 0) {
        cards()[i].querySelectorAll(".pick-button")[missing].focus();
        const action = rule.background === "box" ? "框选物体" : "点选主体";
        throw Error("请先为「" + rule.name + "」第 " + (missing + 1) + " 张照片" + action + "。");
      }
    }
    setBusy(true);
    const used = new Set();
    for (let i = 0; i < c.slots.length; i++) {
      const rule = c.slots[i];
      current = rule.name;
      const blobs = await runJob(
        { files: groups[i], rule: rule.background === "box" ? { ...rule, background: "select" } : rule,
          flatten: $("flatten").checked,
          masks: interactive(rule.background) ? groups[i].map(f => selections.get(f).mask) : undefined },
        (name) => status("正在整理 " + current + " · " + name),
        controller.signal,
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
          source: rule.format === "png" ? groups[i][j] : null,
          mb: rule.mb,
        });
      }
    }
    results = pending.map((r) => ({ ...r, url: URL.createObjectURL(r.blob) }));
    $("format-note").hidden = !results.some(item => item.source);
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
      if (item.source) {
        const thumb = document.createElement("img");
        thumb.className = "thumb";
        thumb.loading = "lazy";
        thumb.src = item.url;
        thumb.alt = "";
        const originalName = item.name;
        let master = item.blob, format = "png";
        const picker = formatPicker(item.name);
        async function update(next, transparent) {
          if (working || converting || !results.includes(item)) return;
          converting = true;
          $("controls").disabled = true;
          $("zip").disabled = true;
          for (const other of $("outputs").querySelectorAll(".download-format")) other.disabled = true;
          a.removeAttribute("href");
          a.setAttribute("aria-disabled", "true");
          a.textContent = "转换中…";
          try {
            const blob = await cutoutFile(transparent, next, item.mb);
            if (!results.includes(item)) return;
            const name = downloadName(originalName, next, results, item);
            const url = URL.createObjectURL(blob);
            invalidateArchive();
            URL.revokeObjectURL(item.url);
            master = transparent;
            format = next;
            item.blob = blob;
            item.name = a.download = name;
            item.url = thumb.src = view.href = url;
            label.textContent = name + " · " + blob.size.toLocaleString() + " B / " + item.mb + " MB";
            status(next === "jpg" ? "JPG 不支持透明，已使用白底。切回 PNG 或 WebP 可恢复透明背景。" :
              "已更新 " + name + "，下载图片保留透明背景。");
          } finally {
            converting = false;
            $("controls").disabled = working;
            $("zip").disabled = working;
            for (const other of $("outputs").querySelectorAll(".download-format")) other.disabled = working;
            picker.value = format;
            a.href = item.url;
            a.removeAttribute("aria-disabled");
            a.textContent = "下载";
          }
        }
        picker.onchange = async () => {
          try { await update(picker.value, master); }
          catch (error) { status("转换失败，已保留原文件。" + error.message); }
        };
        const edit = button("修整边缘", async () => {
          if (working || converting || $("retouch").open) return;
          edit.disabled = true;
          try {
            const { retouch } = await import("./retouch.js");
            if (!results.includes(item) || working || converting || $("retouch").open) return;
            await retouch({ ...item, blob: master }, png => update(format, png),
              () => results.includes(item) && !working);
          } catch (error) {
            status("无法打开修整工具。" + error.message);
          } finally {
            edit.disabled = false;
          }
        });
        row.append(thumb, label, picker, edit);
      } else row.append(label);
      row.append(view, a);
      $("outputs").append(row);
    }
    $("results").hidden = false;
    status("已检查 " + results.length + " 份文件，全部小于所设上限。");
    $("results").scrollIntoView({ block: "nearest" });
  } catch (err) {
    status((current ? "「" + current + "」" : "") + err.message);
  } finally {
    setBusy(false);
  }
};
$("zip").onclick = async () => {
  if (working || converting) return;
  setBusy(true);
  try {
    if (!archiveURL) {
      status("正在准备 ZIP…");
      const items = results.map(({ name, blob }) => ({ name, blob }));
      archiveURL = URL.createObjectURL(
        await runJob({ items }, status, controller.signal),
      );
    }
    const a = document.createElement("a");
    a.href = archiveURL;
    a.download = outputName("", $("title").value, "zip", new Set());
    a.click();
    status("ZIP 已准备好，可再次下载。");
  } catch (err) {
    status("打包失败：" + err.message);
  } finally {
    setBusy(false);
  }
};
