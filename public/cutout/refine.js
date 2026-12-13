// Estimate opacity from nearby confident foreground/background colours.
// Only adjust soft pixels that fit the local colour mixture. Use a rolling
// window so a 2048 px photo needs one small column buffer, not eight images.
export function refineEdges(rgba, alpha, width, height) {
  const radius = 8;
  const columns = new Int32Array(width * 8);
  const sums = new Int32Array(8);
  const result = alpha.slice();
  function addRow(y, sign) {
    if (y < 0 || y >= height) return;
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (rgba[p * 4 + 3] !== 255) continue;
      const a = alpha[p];
      if (a > 10 && a < 245) continue;
      const start = x * 8 + (a >= 245 ? 4 : 0);
      columns[start] += sign;
      for (let c = 0; c < 3; c++)
        columns[start + c + 1] += sign * rgba[p * 4 + c];
    }
  }
  function addColumn(x, sign) {
    if (x < 0 || x >= width) return;
    for (let i = 0; i < 8; i++) sums[i] += sign * columns[x * 8 + i];
  }
  for (let y = 0; y < radius; y++) addRow(y, 1);
  for (let y = 0; y < height; y++) {
    addRow(y - radius - 1, -1);
    addRow(y + radius, 1);
    sums.fill(0);
    for (let x = 0; x < radius; x++) addColumn(x, 1);
    for (let x = 0; x < width; x++) {
      addColumn(x - radius - 1, -1);
      addColumn(x + radius, 1);
      const p = y * width + x;
      const a = alpha[p];
      if (!a || a === 255 || rgba[p * 4 + 3] !== 255) continue;
      // At least 8% of the 17 x 17 patch must support each colour.
      if (sums[0] < 24 || sums[4] < 24) continue;
      let dot = 0, contrast = 0, norm = 0;
      for (let c = 0; c < 3; c++) {
        const back = sums[c + 1] / sums[0];
        const delta = sums[c + 5] / sums[4] - back;
        const pixel = rgba[4 * p + c] - back;
        dot += delta * pixel;
        contrast += delta * delta;
        norm += pixel * pixel;
      }
      if (contrast < 2000) continue;
      const opacity = Math.max(0, Math.min(1, dot / contrast));
      const error = norm - 2 * opacity * dot + opacity * opacity * contrast;
      if (error > 1500) continue;
      const correction = Math.max(-89, Math.min(89, opacity * 255 - a));
      result[p] = Math.round(a + 0.7 * correction);
    }
  }
  return result;
}
