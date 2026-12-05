import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

test("批量去背景后逐像素检查透明区，ZIP 可重复下载", async ({ page }, info) => {
  await page.goto("./");
  await page.locator(".format").selectOption("png");
  const source = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1600;
    c.height = 1200;
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#174935";
    g.fillRect(400, 300, 800, 600);
    g.fillStyle = "#fff";
    g.fillRect(760, 560, 80, 80);
    return c.toDataURL().split(",")[1];
  });
  const buffer = Buffer.from(source, "base64");
  await page
    .locator(".picker")
    .setInputFiles(
      Array.from({ length: 4 }, (_, i) => ({
        name: i + ".png",
        mimeType: "image/png",
        buffer,
      })),
    );
  await page.locator(".limit").fill("0.2");
  await page.evaluate(() => {
    window.delays = [];
    let last = performance.now();
    window.interval = setInterval(() => {
      const now = performance.now();
      window.delays.push(now - last);
      last = now;
    }, 32);
  });
  await page.getByRole("button", { name: "整理并检查文件" }).click();
  await expect(page.locator(".action")).toHaveCount(4, { timeout: 30000 });
  const jobStats = await page.evaluate(() => ({
    ticks: delays.length,
    max: Math.max(...delays),
  }));
  expect(jobStats.ticks).toBeGreaterThan(2);
  console.log(
    info.project.name,
    "4 x 1600x1200 PNG 主线程 32ms 心跳最大间隔",
    Math.round(jobStats.max),
    "ms",
  );
  const next = page.waitForEvent("download");
  await page.locator(".action").first().click();
  const pixels = await readFile(await (await next).path());
  expect(pixels.length).toBeLessThan(200000);
  const samples = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    return [
      [0, 0],
      [0.3, 0.4],
      [0.5, 0.5],
    ].map(([x, y]) =>
      Array.from(g.getImageData(x * c.width, y * c.height, 1, 1).data),
    );
  }, pixels.toString("base64"));
  expect(samples[0][3]).toBe(0);
  expect(samples[1]).toEqual([23, 73, 53, 255]);
  expect(samples[2]).toEqual([255, 255, 255, 255]);
  for (let i = 0; i < 2; i++) {
    const done = page.waitForEvent("download");
    await page.locator("#zip").click();
    const files = unzipSync(await readFile(await (await done).path()));
    expect(Object.keys(files)).toHaveLength(4);
    expect(Buffer.from(Object.values(files)[0]).equals(pixels)).toBe(true);
  }
  await page.evaluate(() => clearInterval(window.interval));
});
