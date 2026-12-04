import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.js",
  workers: 1,
  timeout: 60000,
  use: { baseURL: "http://127.0.0.1:4186/upload-fit/", acceptDownloads: true },
  projects: [
    {
      name: "desktop",
      use: {
        channel: process.env.CI ? undefined : "chrome",
        viewport: { width: 1280, height: 900 },
      },
    },
    {
      name: "mobile",
      use: {
        channel: process.env.CI
          ? undefined
          : process.platform === "win32"
            ? "msedge"
            : "chrome",
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "webkit-mobile",
      use: {
        browserName: "webkit",
        viewport: { width: 375, height: 812 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: "npm run preview:test",
    url: "http://127.0.0.1:4186/upload-fit/",
    reuseExistingServer: false,
  },
});
