import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../src/isolation.js", import.meta.url), "utf8");
const scope = "https://wu-make.github.io/upload-fit/";

function visit({ point = true, saveData = false, controlled = false } = {}) {
  const page = new EventTarget();
  const reloads = [], starts = [], timers = new Map();
  const active = { scriptURL: scope + "isolate.js", postMessage: msg => starts.push(msg) };
  const registration = { scope, active };
  let ready;
  const serviceWorker = {
    register: async () => registration,
    ready: new Promise(resolve => { ready = () => resolve(registration); }),
    controller: controlled ? active : null,
  };
  const location = new URL(scope);
  if (point) location.hash = "t=" + encodeURIComponent(JSON.stringify({
    slots: [{ format: "png", background: "select" }],
  }));
  location.reload = () => reloads.push(1);
  runInNewContext(script, {
    window: page, top: page, location, URL, AbortController,
    navigator: { serviceWorker, hardwareConcurrency: 8, connection: { saveData } },
    sessionStorage: { getItem() {}, setItem() {}, removeItem() {} },
    document: { documentElement: {} }, MessageChannel: class { port1 = {}; port2 = {}; },
    setTimeout(fn, ms) { timers.set(ms, fn); return ms; },
    clearTimeout(ms) { timers.delete(ms); },
  });
  return { page, starts, reloads, ready, timers };
}

test("点选模板在注册延迟 4 秒时仍能启用隔离，刷新前就开始准备模型", async () => {
  const v = visit();
  for (const [ms, fn] of v.timers) if (ms <= 4000) fn();
  v.ready();
  assert.equal(await v.page.uploadFitStartup, true);
  assert.equal(v.reloads.length, 1);
  assert.deepEqual(v.starts, ["point-start"]);
});

test("已经选过文件或开始编辑时，后到的注册结果不会刷新页面", async () => {
  for (const type of ["pointerdown", "input", "change", "drop", "keydown"]) {
    const v = visit();
    v.page.dispatchEvent(new Event(type));
    v.ready();
    assert.equal(await v.page.uploadFitStartup, false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(v.reloads.length, 0);
    assert.equal(v.starts.length, 0);
  }
});

test("普通页面和省流量模式不提前请求模型，受控页面不反复刷新", () => {
  for (const opts of [{ point: false }, { saveData: true }, {}]) {
    const v = visit({ ...opts, controlled: true });
    assert.equal(v.reloads.length, 0);
    assert.equal(v.starts.length, opts.point === false || opts.saveData ? 0 : 1);
  }
});
