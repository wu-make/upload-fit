import test from "node:test";
import assert from "node:assert/strict";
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
