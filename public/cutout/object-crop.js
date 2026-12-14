// A loose user rectangle limits the search area. Give the model context on
// all sides, then return the mask in the original photo's coordinate system.
export function objectCrop(image, box) {
  const { width, height, data } = image;
  const { left, top, right, bottom } = box;
  if (![left, top, right, bottom].every(v => Number.isFinite(v) && v >= 0 && v <= 1) ||
      (right - left) * width < 8 || (bottom - top) * height < 8)
    throw Error("范围太小，请把整个物体框进去。");
  const l = Math.floor(left * width), t = Math.floor(top * height);
  const r = Math.ceil(right * width), b = Math.ceil(bottom * height);
  const dx = Math.ceil((r - l) * .18), dy = Math.ceil((b - t) * .18);
  const x = Math.max(0, l - dx), y = Math.max(0, t - dy);
  const w = Math.min(width, r + dx) - x, h = Math.min(height, b + dy) - y;
  const pixels = new Uint8ClampedArray(w * h * 4);
  const opacity = new Uint8Array(w * h);
  for (let row = 0; row < h; row++) {
    const i = ((y + row) * width + x) * 4;
    pixels.set(data.subarray(i, i + w * 4), row * w * 4);
  }
  for (let i = 0; i < opacity.length; i++) opacity[i] = pixels[4 * i + 3];
  return { x, y, w, h, l, t, r, b, pixels, opacity };
}

export function placeObject(mask, crop, width, height) {
  const { x, y, w, l, t, r, b } = crop;
  const result = new Uint8Array(width * height);
  let visible = 0;
  for (let row = t; row < b; row++) {
    let j = (row - y) * w + l - x;
    for (let col = l; col < r; col++, j++) {
      const value = Math.min(mask[j], crop.opacity[j]);
      result[row * width + col] = value;
      if (value >= 128) visible++;
    }
  }
  if (!visible || visible > (r - l) * (b - t) * .995)
    throw Error("框内没有清晰轮廓，请给物体四周留一点空隙，或改用智能定位。");
  return result;
}

// Compare the predicted outline to a loose user box. A wheel, logo or sign
// often occupies only one corner. A background mask tends to spill outside.
export function objectFit(alpha, { l, t, r, b }, width) {
  let x0 = r, x1 = l, y0 = b, y1 = t, count = 0, outside = 0, border = 0;
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] < 128) continue;
    const x = i % width, y = Math.floor(i / width);
    if (x < l || x >= r || y < t || y >= b) { outside++; continue; }
    if (x === l || x === r - 1 || y === t || y === b - 1) border++;
    count++;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const w = r - l, h = b - t;
  const fill = count / (w * h);
  if (!count || fill > .995 || outside > count) return 0;
  const extent = (x1 - x0 + 1) * (y1 - y0 + 1) / (w * h);
  const contact = border / (2 * (w + h));
  return Math.max(0, extent * Math.min(1, fill / .2) * (count / (count + outside)) - contact * .65);
}

// A geometric centre can fall into the hole of a curved object. If two
// estimates are nearly disjoint, probe a solid interior row of the matte.
export function interiorPrompt(original, proposal, crop, width, height) {
  const { l,t,r,b } = crop;
  let area = 0, common = 0, best = 0, at = 0;
  for (let y = t; y < b; y++) {
    let run = 0;
    for (let x = l; x < r; x++) {
      const i = y * width + x;
      if (original[i] >= 128) {
        area++;
        if (proposal[i] >= 128) common++;
      }
      run = original[i] >= 220 ? run + 1 : 0;
      if (run > best) {
        best = run;
        at = i - Math.floor(run / 2);
      }
    }
  }
  if (best < 3 || area < (r-l)*(b-t)*.10 || common > area*.1) return null;
  return { x: (at % width + .5) / width, y: (Math.floor(at / width) + .5) / height };
}
