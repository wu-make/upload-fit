import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

async function download(page, selector) {
  const done = page.waitForEvent("download");
  await page.locator(selector).click();
  return readFile(await (await done).path());
}

test("修整后预览、单独下载和重新打包使用同一份透明图片", async ({page}, info) => {
  await page.goto("./");
  await page.locator(".format").selectOption("png");
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 420;
    canvas.height = 280;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 420, 280);
    ctx.fillStyle = "#326234";
    ctx.fillRect(105, 70, 210, 140);
    return canvas.toDataURL().split(",")[1];
  });
  await page.locator(".picker").setInputFiles({
    name: "shape.png", mimeType: "image/png", buffer: Buffer.from(data, "base64"),
  });
  await page.getByRole("button", {name:"整理并检查文件"}).click();
  await expect(page.locator(".action")).toBeVisible();
  const oldZip = unzipSync(await download(page, "#zip"));
  const edit = page.getByRole("button", {name:"修整边缘"});
  await edit.click();
  const canvas = page.locator("#retouch-canvas");
  await expect(canvas).toBeVisible();
  const bounds = await canvas.boundingBox();
  const mark = async (x, y) => {
    const position = { x: bounds.width * x, y: bounds.height * y };
    if (info.project.name === "desktop") await canvas.click({ position });
    else await canvas.tap({ position });
  };
  const alpha = x => canvas.evaluate((c, x) =>
    c.getContext("2d").getImageData(x * c.width, 140, 1, 1).data[3], x);
  expect(await alpha(0.1)).toBe(0);
  await mark(0.1, 0.5);
  expect(await alpha(0.1)).toBe(255);
  await page.locator("#erase").click();
  await mark(0.5, 0.5);
  expect(await alpha(0.5)).toBe(0);
  await page.locator("#undo").click();
  expect(await alpha(0.5)).toBe(255);
  await page.locator("#redo").click();
  await page.locator("#compare").click();
  expect(await alpha(0.5)).toBe(255);
  await page.locator("#compare").click();
  expect(await alpha(0.5)).toBe(0);
  await page.locator("#matte").selectOption("dark");
  await page.locator("#zoom").selectOption("2");
  await expect(page.locator("#retouch")).toBeInViewport();
  await page.locator("#apply-edit").click();
  await expect(page.locator("#retouch")).not.toBeVisible();
  const png = await download(page, ".action");
  expect(png.length).toBeLessThan(2000000);
  const savedAlpha = await page.evaluate(async encoded => {
    const image = new Image();
    image.src = "data:image/png;base64," + encoded;
    await image.decode();
    const output = document.createElement("canvas");
    output.width = image.width;
    output.height = image.height;
    const ctx = output.getContext("2d");
    ctx.drawImage(image, 0, 0);
    return [42, 210].map(x => ctx.getImageData(x, 140, 1, 1).data[3]);
  }, png.toString("base64"));
  expect(savedAlpha).toEqual([255, 0]);
  const newZip = unzipSync(await download(page, "#zip"));
  const [name] = Object.keys(oldZip);
  expect(Buffer.from(oldZip[name]).equals(png)).toBe(false);
  expect(Buffer.from(newZip[name]).equals(png)).toBe(true);
  await edit.click();
  await expect(canvas).toBeVisible();
  expect(await alpha(0.1)).toBe(255);
  expect(await alpha(0.5)).toBe(0);
  await page.locator("#discard").click();
});

test("合照、多物体和细节选项可以用链接还原", async ({page}) => {
  await page.goto("./");
  await page.locator(".format").selectOption("png");
  for (const mode of ["group", "multi", "detail", "box"]) {
    await page.locator(".background").selectOption(mode);
    await page.locator("#share").click();
    const url = await page.locator("#sharelink").inputValue();
    await page.locator(".background").selectOption("smart");
    await page.goto(url);
    await expect(page.locator(".background")).toHaveValue(mode);
  }
});

test("抠图切换 PNG、WebP 和白底 JPG 后，预览与 ZIP 保持一致", async ({page}) => {
  await page.goto("./");
  await page.locator(".format").selectOption("png");
  await page.locator(".background").selectOption("diagram");
  await page.locator(".limit").fill("0.1");
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 280;
    const g = c.getContext("2d");
    g.fillStyle = "white";
    g.fillRect(0,0,480,280);
    g.fillStyle = "#206344";
    g.fillRect(80,60,320,160);
    return c.toDataURL().split(",")[1];
  });
  await page.locator(".picker").setInputFiles({
    name: "car.png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  });
  await page.getByRole("button",{name:"整理并检查文件"}).click();
  const select = page.locator(".download-format");
  await expect(select).toHaveValue("png");
  const original = await download(page, ".action");
  await download(page, "#zip");
  for (const type of ["jpg","webp","png"]) {
    if (type === "webp" && await select.locator('[value="webp"]').isDisabled()) {
      await expect(select.locator('[value="webp"]')).toContainText("不支持");
      continue;
    }
    await select.selectOption(type);
    await expect(select).toBeEnabled();
    await expect(select).toHaveValue(type);
    const name = await page.locator(".action").getAttribute("download");
    expect(name.endsWith("." + type)).toBeTruthy();
    const data = await download(page, ".action");
    expect(data.length).toBeLessThan(100000);
    if (type === "jpg") expect(data.subarray(0,2).toString("hex")).toBe("ffd8");
    if (type === "webp") expect(data.subarray(8,12).toString()).toBe("WEBP");
    if (type === "png") expect(data.equals(original)).toBe(true);
    const pixels = await page.evaluate(async encoded => {
      const im = new Image();
      im.src = "data:image/"+encoded.mime+";base64,"+encoded.data;
      await im.decode();
      const c = document.createElement("canvas");
      c.width = im.width;
      c.height = im.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(im,0,0);
      return [4, im.width/2].map(x => [...ctx.getImageData(x,im.height/2,1,1).data]);
    },{mime:type === "jpg" ? "jpeg" : type,data:data.toString("base64")});
    if (type === "jpg") expect(Math.min(...pixels[0])).toBeGreaterThan(245);
    else expect(pixels[0][3]).toBe(0);
    expect(pixels[1][3]).toBe(255);
    expect(pixels[1][1]).toBeGreaterThan(pixels[1][0]);
    expect(await page.locator(".thumb").getAttribute("src")).toBe(await page.locator(".action").getAttribute("href"));
    const zip = unzipSync(await download(page, "#zip"));
    expect(Object.keys(zip)).toEqual([name]);
    expect(Buffer.from(zip[name]).equals(data)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});
