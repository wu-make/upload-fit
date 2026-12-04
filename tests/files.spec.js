import { test, expect } from "@playwright/test";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { unzipSync } from "fflate";

async function picture(page, name, color, noise = false) {
  const data = await page.evaluate(
    ({ color, noise }) => {
      const c = document.createElement("canvas");
      c.width = 720;
      c.height = 960;
      const ctx = c.getContext("2d");
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, c.width, c.height);
      if (noise) {
        const p = ctx.getImageData(0, 0, c.width, c.height);
        let n = 314;
        for (let i = 0; i < p.data.length; i += 4) {
          n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
          p.data[i] = n & 255;
          p.data[i + 1] = (n >>> 8) & 255;
          p.data[i + 2] = n >>> 16;
        }
        ctx.putImageData(p, 0, 0);
      }
      return c.toDataURL("image/png").split(",")[1];
    },
    { color, noise },
  );
  return { name, mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}
async function download(page, selector) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    selector.click(),
  ]);
  return {
    bytes: await readFile(await file.path()),
    name: file.suggestedFilename(),
  };
}
const go = (page) =>
  page.getByRole("button", { name: "整理并检查文件" }).click();
test("照片合并、页序、尺寸、同名 ZIP 和链接往返", async ({ page }, info) => {
  await page.goto("./");
  const a = await picture(page, "申请表正面.png", "#ff0000"),
    b = await picture(page, "申请表背面.png", "#0000ff");
  await page.locator(".picker").setInputFiles([a, b]);
  await page.getByText("下移", { exact: true }).first().click();
  await page.getByRole("button", { name: "添加材料项" }).click();
  await page.locator(".slot-name").nth(1).fill("证明照片");
  await page.locator(".format").nth(1).selectOption("jpg");
  await page.locator(".picker").nth(1).setInputFiles([a, b]);
  await page.locator("#prefix").fill("李明");
  await page.locator("#title").fill("入职材料");
  await page.locator("#save").click();
  await page.locator("#share").click();
  const url = await page.locator("#sharelink").inputValue();
  expect(decodeURIComponent(url)).not.toContain("李明");
  expect(decodeURIComponent(url)).not.toContain("正面");
  const tab = await page.context().newPage();
  await tab.goto("./");
  await expect(tab.locator(".slot-name")).toHaveCount(1);
  await tab.goto(url);
  await expect(tab.locator(".slot-name")).toHaveCount(2);
  await expect(tab.locator("#prefix")).toHaveValue("");
  await expect(tab.locator(".files li")).toHaveCount(0);
  await tab.close();
  await go(page);
  await expect(page.locator("#outputs .row")).toHaveCount(3);
  const { bytes, name } = await download(page, page.locator(".action").first());
  expect(name).toBe("李明_申请材料.pdf");
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(2);
  await writeFile(info.outputPath("sorted.pdf"), bytes);
  await info.attach("sorted.pdf", {
    body: bytes,
    contentType: "application/pdf",
  });
  const { bytes: zip } = await download(page, page.locator("#zip"));
  const files = unzipSync(zip);
  expect(Object.keys(files)).toEqual([
    "李明_申请材料.pdf",
    "李明_证明照片.jpg",
    "李明_证明照片_02.jpg",
  ]);
  expect(Buffer.from(files[name]).equals(bytes)).toBe(true);
  expect(files["李明_证明照片.jpg"][0]).toBe(255);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  if (process.env.README_SHOTS && info.project.name !== "webkit-mobile") {
    await mkdir("docs", { recursive: true });
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({
      path: "docs/" + info.project.name + ".png",
      fullPage: true,
    });
  }
  await page.locator(".limit").first().fill("3");
  await expect(page.locator("#results")).toBeHidden();
  await page.reload();
  await page.locator("#saved").selectOption("0");
  await expect(page.locator("#title")).toHaveValue("入职材料");
});
test("超限扫描 PDF 转为图片页，实际字节低于限制", async ({ page }, info) => {
  await page.goto("./");
  const pic = await picture(page, "scan.png", "#fff", true);
  const pdf = await PDFDocument.create();
  const img = await pdf.embedPng(pic.buffer);
  const p = pdf.addPage([400, 500]);
  p.drawImage(img, { x: 0, y: 0, width: 400, height: 500 });
  const bytes = Buffer.from(await pdf.save());
  await page
    .locator(".picker")
    .setInputFiles({
      name: "scan.pdf",
      mimeType: "application/pdf",
      buffer: bytes,
    });
  await page.locator(".limit").fill("0.08");
  await go(page);
  await expect(page.locator("#status")).toContainText("仍超限");
  await page.locator("#flatten").check();
  await go(page);
  await expect(page.locator("#outputs .row")).toHaveCount(1);
  const out = await download(page, page.locator(".action"));
  expect(out.bytes.length).toBeLessThan(80000);
  expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(1);
  await writeFile(info.outputPath("compressed.pdf"), out.bytes);
  await info.attach("compressed.pdf", {
    body: out.bytes,
    contentType: "application/pdf",
  });
});
test("PDF 原样保留、缺文件、坏文件、模板错误", async ({ page }) => {
  await page.goto("./#t=%ZZ");
  await expect(page.locator("#status")).toContainText("链接无效");
  await go(page);
  await expect(page.locator("#status")).toContainText("选择文件");
  const d = await PDFDocument.create(),
    p = d.addPage();
  p.drawText("UploadFit", {
    font: await d.embedFont(StandardFonts.Helvetica),
    color: rgb(0, 0, 0),
  });
  const bytes = Buffer.from(await d.save());
  await page
    .locator(".picker")
    .setInputFiles({
      name: "text.pdf",
      mimeType: "application/pdf",
      buffer: bytes,
    });
  await go(page);
  expect(
    (await download(page, page.locator(".action"))).bytes.equals(bytes),
  ).toBe(true);
  await page.getByRole("button", { name: "移除", exact: true }).click();
  await page
    .locator(".picker")
    .setInputFiles({
      name: "bad.png",
      mimeType: "image/png",
      buffer: Buffer.from("bad"),
    });
  await go(page);
  await expect(page.locator("#status")).toContainText("无法解码");
  await expect(page.locator("#results")).toBeHidden();
});
