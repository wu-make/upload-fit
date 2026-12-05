import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("批量命名保持原字节并拦截超限，JPG 压缩复核真实下载体积", async ({
  page, baseURL,
}) => {
  const outbound = [];
  page.on("request", (r) => {
    if (
      r.url().startsWith("http") &&
      new URL(r.url()).origin !== new URL(baseURL).origin
    )
      outbound.push(r.url());
  });
  await page.goto("./");
  const data = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 400;
    const ctx = c.getContext("2d"),
      pixels = ctx.createImageData(640, 400);
    let n = 11;
    for (let i = 0; i < pixels.data.length; i += 4) {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      pixels.data[i] = n >>> 24;
      pixels.data[i + 1] = (n >>> 12) & 255;
      pixels.data[i + 2] = n & 255;
      pixels.data[i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    return c.toDataURL("image/png").split(",")[1];
  });
  const bytes = Buffer.from(data, "base64");
  await page.locator(".format").selectOption("original");
  await page
    .locator(".picker")
    .setInputFiles({
      name: "sample.png",
      mimeType: "image/png",
      buffer: bytes,
    });
  const run = () =>
    page.getByRole("button", { name: "整理并检查文件" }).click();
  await run();
  let wait = page.waitForEvent("download");
  await page.locator(".action").click();
  const original = await wait;
  expect(original.suggestedFilename()).toBe("申请材料.png");
  expect((await readFile(await original.path())).equals(bytes)).toBe(true);
  await page.locator(".limit").fill("0.05");
  await run();
  await expect(page.locator("#status")).toContainText("原文件超限");
  await page.locator(".format").selectOption("jpg");
  await run();
  wait = page.waitForEvent("download");
  await page.locator(".action").click();
  const compressed = await readFile(await (await wait).path());
  expect(compressed.length).toBeLessThan(50000);
  expect(compressed.subarray(0, 2).toString("hex")).toBe("ffd8");
  expect(outbound).toEqual([]);
});
