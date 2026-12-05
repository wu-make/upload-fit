import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

test("取消后原文件可重试，分块 ZIP 中每份大文件与原图一致", async ({
  page,
}, info) => {
  await page.goto("./");
  const encoded = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 900;
    c.height = 800;
    const g = c.getContext("2d"),
      p = g.createImageData(c.width, c.height);
    let n = 187;
    for (let i = 0; i < p.data.length; i += 4) {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      p.data[i] = n >>> 24;
      p.data[i + 1] = (n >>> 16) & 255;
      p.data[i + 2] = (n >>> 8) & 255;
      p.data[i + 3] = 255;
    }
    g.putImageData(p, 0, 0);
    return c.toDataURL("image/png").split(",")[1];
  });
  const buffer = Buffer.from(encoded, "base64");
  expect(buffer.length).toBeGreaterThan(1048576);
  await page.locator(".format").selectOption("original");
  await page.locator(".limit").fill("5");
  await page
    .locator(".picker")
    .setInputFiles(
      Array.from({ length: 4 }, (_, i) => ({
        name: i + ".png",
        mimeType: "image/png",
        buffer,
      })),
    );
  await page.evaluate(() => {
    document.querySelector("#work").requestSubmit();
    document.querySelector("#cancel-job").click();
  });
  await expect(page.locator("#status")).toContainText("取消");
  await expect(page.locator(".files li")).toHaveCount(4);
  await page.getByRole("button", { name: "整理并检查文件" }).click();
  await expect(page.locator(".action")).toHaveCount(4);
  await page.evaluate(() => {
    const btn = document.querySelector("#zip");
    btn.addEventListener(
      "click",
      () => {
        const start = performance.now();
        let last = start,
          max = 0;
        const id = setInterval(() => {
          const t = performance.now();
          max = Math.max(max, t - last);
          last = t;
        }, 16);
        new MutationObserver((_, o) => {
          if (!btn.disabled) {
            clearInterval(id);
            o.disconnect();
            const now = performance.now();
            window.zipStats = {
              elapsed: Math.round(now - start),
              max: Math.round(Math.max(max, now - last)),
            };
          }
        }).observe(btn, { attributes: true, attributeFilter: ["disabled"] });
      },
      { once: true, capture: true },
    );
  });
  const event = page.waitForEvent("download");
  await page.locator("#zip").click();
  const zip = await readFile(await (await event).path());
  const files = Object.values(unzipSync(zip));
  expect(files).toHaveLength(4);
  for (const bytes of files)
    expect(buffer.equals(Buffer.from(bytes))).toBe(true);
  console.log(
    info.project.name,
    "ZIP bytes",
    zip.length,
    "timing ms",
    await page.evaluate(() => window.zipStats),
  );
});
