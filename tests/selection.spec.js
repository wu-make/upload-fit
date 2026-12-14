import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

test("点选多目标，撤销、取消重选、导出与打包", async ({ page }, info) => {
  test.setTimeout(180000);
  await page.goto("./");
  await page.locator(".format").selectOption("png");
  await page.locator(".background").selectOption("select");
  const source = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 400;
    const g = c.getContext("2d");
    g.fillStyle = "#eee";
    g.fillRect(0, 0, c.width, c.height);
    for (const [x, color] of [[160, "#2244bb"], [480, "#ab3424"]]) {
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, 200, 108, 0, Math.PI * 2);
      g.fill();
    }
    return c.toDataURL().split(",")[1];
  });
  await page.locator(".picker").setInputFiles({
    name: "targets.png", mimeType: "image/png", buffer: Buffer.from(source, "base64"),
  });
  const canvas = page.locator("#pick-source");
  const save = page.locator("#pick-save");
  const sample = () => page.locator("#pick-preview").evaluate(c =>
    [160, 480, 320].map(x => c.getContext("2d").getImageData(x, 200, 1, 1).data[3]));
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  async function mark(x) {
    const position = { x: x * box.width, y: box.height / 2 };
    if (info.project.name === "desktop") await canvas.click({position});
    else await canvas.tap({position});
  }
  await mark(0.25);
  await mark(0.75);
  await expect(save).toBeEnabled({timeout: 130000});
  await expect.poll(sample).toEqual([255, 255, 0]);
  await page.locator("#pick-undo").click();
  await expect(save).toBeEnabled();
  await expect.poll(sample).toEqual([255, 0, 0]);
  await mark(0.75);
  await expect(save).toBeEnabled();
  await page.locator("#pick-mode").selectOption("box");
  await expect(save).toBeDisabled();
  await expect(page.locator("#pick-drop")).toBeHidden();
  await page.locator("#pick-undo").click();
  await expect(page.locator("#pick-mode")).toHaveValue("auto");
  await expect.poll(sample).toEqual([255, 255, 0]);
  await save.click();
  await page.locator(".pick-button").click();
  await page.locator("#pick-clear").click();
  await expect(save).toBeDisabled();
  await page.locator("#pick-cancel").click();
  await page.getByRole("button", {name: "整理并检查文件"}).click();
  await expect(page.locator(".action")).toBeVisible();
  const download = async target => {
    const event = page.waitForEvent("download");
    await page.locator(target).click();
    return readFile(await (await event).path());
  };
  const png = await download(".action");
  const zip = unzipSync(await download("#zip"));
  expect(Buffer.from(Object.values(zip)[0]).equals(png)).toBe(true);
  const pixels = await page.evaluate(async data => {
    const im = new Image();
    im.src = "data:image/png;base64," + data;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = im.width;
    c.height = im.height;
    const g = c.getContext("2d");
    g.drawImage(im, 0, 0);
    return [160, 480, 320].map(x => g.getImageData(x, 200, 1, 1).data[3]);
  }, png.toString("base64"));
  expect(pixels).toEqual([255, 255, 0]);
});

test("点选模板保留模式，未完成选择时定位到对应文件", async ({page}) => {
  await page.goto("./");
  await page.locator(".format").selectOption("png");
  await page.locator(".background").selectOption("select");
  await page.locator("#share").click();
  const link = await page.locator("#sharelink").inputValue();
  await page.goto(link);
  await expect(page.locator(".background")).toHaveValue("select");
  await page.locator(".picker").setInputFiles(["a", "b"].map(name => ({
    name: name + ".png", mimeType: "image/png", buffer: Buffer.from([1]),
  })));
  await page.getByRole("button", { name: "整理并检查文件" }).click();
  await expect(page.locator("#status")).toContainText("第 1 张照片点选主体");
  await expect(page.locator(".pick-button").first()).toBeFocused();
});

test("仅进入点选模式后预热模型，支持共享内存时启用并行推理", async ({page}) => {
  await page.goto("./");
  const workers = page.workers();
  expect(workers.some(w => w.url().includes("selection.worker"))).toBe(false);
  const warm = page.waitForEvent("worker", w => w.url().includes("selection.worker"));
  await page.locator(".format").selectOption("png");
  await page.locator(".background").selectOption("select");
  const worker = await warm;
  const isolated = await page.evaluate(() => self.crossOriginIsolated);
  expect(await worker.evaluate(() => self.crossOriginIsolated)).toBe(isolated);
  if (isolated) expect(await worker.evaluate(() => typeof SharedArrayBuffer)).toBe("function");
  await expect(page.locator("#subjects")).not.toBeVisible();
  await expect(page.locator(".files li")).toHaveCount(0);
});
