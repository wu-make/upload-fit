import test from "node:test";
import assert from "node:assert/strict";
import { refineEdges } from "../public/cutout/refine.js";
import { segment } from "../public/cutout/segment.js";
import {
  initial,
  validate,
  outputName,
  encodeTemplate,
  decodeTemplate,
} from "../src/rules.js";
test("模板只携带规则，中文和特殊字符可往返", () => {
  const c = initial();
  c.title = "甲 & % # 📁";
  c.secret = "private";
  c.slots[0].filename = "secret.pdf";
  const v = decodeTemplate(encodeTemplate(c));
  assert.equal(v.title, c.title);
  assert.equal(v.secret, undefined);
  assert.equal(v.slots[0].filename, undefined);
});
test("拒绝越界、畸形或超长模板", () => {
  for (const mb of [NaN, 0, -1, 0.005, 100.01, Infinity, 2.011])
    assert.throws(() =>
      validate({ ...initial(), slots: [{ name: "A", format: "pdf", mb }] }),
    );
  for (const t of [
    null,
    {},
    [],
    { ...initial(), v: 2 },
    { ...initial(), slots: [] },
    { ...initial(), slots: Array(13).fill(null) },
  ])
    assert.throws(() => validate(t));
  assert.throws(() => decodeTemplate("%ZZ"));
  assert.throws(() => decodeTemplate("x".repeat(26001)));
});
test("重名、保留设备名和路径字符", () => {
  const used = new Set();
  assert.equal(outputName("李明", "申请", "pdf", used), "李明_申请.pdf");
  assert.equal(outputName("李明", "申请", "pdf", used), "李明_申请_02.pdf");
  assert.equal(outputName("", "CON", "jpg", used), "_CON.jpg");
  assert.equal(outputName("", "a/b", "jpg", used), "a_b.jpg");
});

test("边缘校正只调整颜色可信的过渡像素，保护已有透明度", () => {
  const w = 21, h = 17;
  const data = new Uint8ClampedArray(w * h * 4);
  const alpha = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const x = p % w;
    const value = x < 10 ? 0 : x === 10 ? 200 : 255;
    data.set([value, value, value, 255], p * 4);
    alpha[p] = x < 10 ? 0 : x === 10 ? 128 : 255;
  }
  data[4 * 10 + 3] = 128;
  const refined = refineEdges(data, alpha, w, h);
  assert.equal(refined[10], 128);
  assert.ok(refined[8 * w + 10] > 128);
  for (let p = 0; p < alpha.length; p++)
    if (alpha[p] !== 128) assert.equal(refined[p], alpha[p]);
});

test("透明空图不生成空白成品，已有透明边框的图保留原像素", async () => {
  const image = {width: 3, height: 3, data: new Uint8ClampedArray(36)};
  await assert.rejects(segment(image, "smart"), /完全透明/);
  image.data[19] = 153;
  const before = image.data.slice();
  await segment(image, "smart");
  assert.deepEqual(image.data, before);
});
