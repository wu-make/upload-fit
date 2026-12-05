// Run with two local sample photos. Each cold case gets a fresh browser process.
import { chromium, webkit } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const [site, destination, portrait, object] = process.argv.slice(2);
if (!object)
  throw Error(
    "Usage: node scripts/benchmark-cutout.mjs URL OUTPUT_DIR PORTRAIT PHOTO",
  );
await mkdir(destination, { recursive: true });
const rows = [];
for (const device of ["desktop", "mobile"]) {
  for (const [mode, file] of [
    ["portrait", portrait],
    ["photo", object],
  ]) {
    const browser =
      device === "desktop"
        ? await chromium.launch({ channel: "chrome" })
        : await webkit.launch();
    try {
      const page = await browser.newPage(
        device === "desktop"
          ? { viewport: { width: 1280, height: 900 } }
          : {
              viewport: { width: 390, height: 844 },
              isMobile: true,
              hasTouch: true,
              deviceScaleFactor: 2,
            },
      );
      await page.goto(site, { waitUntil: "domcontentloaded" });
      const entry = await page.locator('script[type="module"][src]').first().getAttribute('src');
      await page.locator(".format").selectOption("png");
      await page.locator(".background").selectOption(mode);
      await page.locator(".picker").setInputFiles(file);
      for (const run of ["cold", "repeat"]) {
        await page.evaluate(() => {
          window.benchEvents = [];
          window.benchStart = 0;
          window.benchDone = 0;
          document.querySelector("#work").addEventListener(
            "submit",
            () => {
              window.benchStart = performance.now();
            },
            { capture: true, once: true },
          );
          const observer = new MutationObserver(() => {
            const now = performance.now(),
              msg = document.querySelector("#status").textContent;
            if (window.benchStart && window.benchEvents.at(-1)?.message !== msg)
              window.benchEvents.push({
                ms: Math.round(now - window.benchStart),
                message: msg,
              });
            if (
              window.benchStart &&
              !document.querySelector("#controls").disabled
            ) {
              window.benchDone = now;
              observer.disconnect();
            }
          });
          observer.observe(document.querySelector("main"), {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["disabled", "hidden"],
          });
        });
        await page.getByRole("button", { name: "整理并检查文件" }).click();
        await page.waitForFunction(
          () => window.benchDone > window.benchStart,
          null,
          { timeout: 900000 },
        );
        if (!(await page.locator(".action").count()))
          throw Error(await page.locator("#status").textContent());
        const timing = await page.evaluate(() => ({
          processMs: Math.round(benchDone - benchStart),
          events: benchEvents,
        }));
        // Anchor dispatch is in-page. saveAs resolves after the download has finished on disk.
        const done = page.waitForEvent("download");
        const start = performance.now();
        await page
          .locator(".action")
          .first()
          .evaluate((a) => a.click());
        const download = await done;
        await download.saveAs(
          path.join(destination, device + "-" + mode + "-" + run + ".png"),
        );
        const row = {
          device,
          mode,
          run,
          entry,
          browserVersion: browser.version(),
          ...timing,
          downloadMs: Math.round(performance.now() - start),
        };
        rows.push(row);
        await writeFile(
          path.join(destination, "timings.json"),
          JSON.stringify(rows, null, 2),
        );
        console.log(device, mode, run, row.processMs, row.downloadMs);
      }
    } finally {
      await browser.close();
    }
  }
}
