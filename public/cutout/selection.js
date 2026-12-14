import * as ort from "./vendor/ort.wasm.min.mjs";
import { configureSelection, modelSession, detectFaces, segmentPortrait, segmentSubject } from "./ai.js";
import { mainSubjectMask } from "./subject-mask.js";
import { prepareInput } from "./sampling.js";
import { objectCrop, placeObject, objectFit, interiorPrompt } from "./object-crop.js";
import { refineEdges } from "./refine.js";

const side = 1024;
const grid = 256;
const area = grid * grid;

function dimensions(width, height) {
  const ratio = side / Math.max(width, height);
  return [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))];
}

export async function warmSelection(progress, mode = "select") {
  configureSelection();
  if (mode === "box") return modelSession("isnet", progress);
  return Promise.all([
    modelSession("encoder", progress),
    modelSession("decoder", progress),
    modelSession("ultraface", progress).catch(() => null),
  ]);
}

export async function prepareSelection(image, progress) {
  const { data, width, height } = image;
  const [w, h] = dimensions(width, height);
  const [encoder, decoder, detector] = await warmSelection(progress);
  const faces = detector ? await detectFaces(data, width, height, progress).catch(() => []) : [];
  progress("正在分析图片，分析完成后可连续点选…");
  const rgb = prepareInput(data, width, height, w, h, 0);
  const values = new Float32Array(3 * side * side);
  const means = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  for (let c = 0; c < 3; c++) {
    for (let y = 0; y < h; y++) {
      const src = (c * h + y) * w, dst = (c * side + y) * side;
      for (let x = 0; x < w; x++) values[dst + x] = (rgb[src + x] - means[c]) / std[c];
    }
  }
  const input = new ort.Tensor("float32", values, [1, 3, side, side]);
  try {
    const features = await encoder.run({ pixel_values: input });
    return { features, decoder, w, h, faces, cache: new Map() };
  } finally {
    input.dispose();
  }
}

function indexAt(point, w, h) {
  return Math.min(255, Math.floor(point.y * h / 4)) * grid +
    Math.min(255, Math.floor(point.x * w / 4));
}

async function predict(state, point, negatives, anchor = null) {
  const { w, h, cache, decoder, features } = state;
  const positives = anchor ? [point, anchor] : [point];
  const prompts = [...positives, ...negatives];
  const key = JSON.stringify([positives.length, ...prompts.map(p => [p.x, p.y])]);
  if (cache.has(key)) return cache.get(key);
  const xy = Float32Array.from(prompts.flatMap(p => [p.x * w, p.y * h]));
  const labels = new BigInt64Array(prompts.length);
  labels.fill(1n, 0, positives.length);
  const points = new ort.Tensor("float32", xy, [1, 1, prompts.length, 2]);
  const types = new ort.Tensor("int64", labels, [1, 1, prompts.length]);
  let output;
  try {
    output = await decoder.run({ ...features, input_points: points, input_labels: types });
    const scores = output.iou_scores.data;
    const candidates = [];
    for (let i = 0; i < scores.length; i++) {
      const logits = output.pred_masks.data.slice(i * area, (i + 1) * area);
      if (!Number.isFinite(scores[i]) || !logits.every(Number.isFinite)) continue;
      if (positives.some(p => logits[indexAt(p, w, h)] <= 0)) continue;
      if (negatives.some(p => logits[indexAt(p, w, h)] >= 0)) continue;
      // Prefer the whole instance over a local part when confidence is close.
      candidates.push({ logits, score: scores[i] + [0.1, 0.08, 0][i] });
    }
    candidates.sort((a, b) => b.score - a.score);
    if (!candidates.length) throw Error("这个点难以区分，请撤销后点在主体内部，远离轮廓。");
    if (cache.size >= 20) cache.delete(cache.keys().next().value);
    cache.set(key, candidates);
    return candidates;
  } finally {
    points.dispose();
    types.dispose();
    if (output) for (const tensor of Object.values(output)) tensor.dispose();
  }
}

export async function selectPoints(state, points) {
  const positives = points.filter(p => p.keep);
  const negatives = points.filter(p => !p.keep);
  const mask = new Float32Array(area).fill(-Infinity);
  let alternatives = 0;
  for (const point of positives) {
    const candidates = (await predict(state, point, negatives)).slice();
    if (state.faces.length > 1) {
      // A jacket and its wearer are both plausible masks. In a group, use
      // the nearest supported face as a second prompt, excluding nearby faces.
      const at = p => indexAt(p, state.w, state.h);
      const nearby = state.faces.filter(f =>
        Math.abs(point.x - f.x) < 2.5 * f.w && point.y > f.y - f.h &&
        point.y < f.y + 5 * f.h && candidates.some(c => c.logits[at(f)] > -0.8));
      const distance = f => Math.hypot(point.x - f.x, (point.y - f.y) * 0.4);
      const [face] = nearby.sort((a, b) => distance(a) - distance(b));
      const first = candidates[0].logits;
      const includesNeighbour = state.faces.some(f => f !== face && first[at(f)] > 0);
      if (face && (first[at(face)] < 2 || includesNeighbour)) {
        const others = state.faces.filter(f => f !== face).slice(0, 8);
        try {
          const [person] = await predict(state, point, [...negatives, ...others], face);
          candidates.unshift(person);
        } catch {
          // Keep the unassisted candidates if a face hint conflicts with the click.
        }
      }
    }
    const selected = candidates[point.variant % candidates.length];
    alternatives = candidates.length;
    for (let i = 0; i < area; i++) mask[i] = Math.max(mask[i], selected.logits[i]);
  }
  return { mask, alternatives };
}

// Remove bottom/right padding and interpolate logits before applying opacity.
function resizeSelection(image, mask) {
  const { width, height, data } = image;
  const [w, h] = dimensions(width, height);
  const alpha = new Uint8Array(width * height);
  let visible = 0;
  for (let y = 0; y < height; y++) {
    const sy = Math.max(0, (y + 0.5) * h / (4 * height) - 0.5);
    const top = Math.floor(sy), fy = sy - top, bottom = Math.min(top + 1, 255);
    for (let x = 0; x < width; x++) {
      const sx = Math.max(0, (x + 0.5) * w / (4 * width) - 0.5);
      const left = Math.floor(sx), fx = sx - left, right = Math.min(left + 1, 255);
      const a = mask[top * grid + left] * (1 - fx) + mask[top * grid + right] * fx;
      const b = mask[bottom * grid + left] * (1 - fx) + mask[bottom * grid + right] * fx;
      const value = a * (1 - fy) + b * fy;
      const p = y * width + x;
      alpha[p] = Math.round(data[4 * p + 3] * Math.max(0, Math.min(1, 0.5 + value / 3)));
      if (alpha[p] > 0) visible++;
    }
  }
  if (!visible) throw Error("所选位置没有可见主体，请换一个点。");
  return alpha;
}

export async function selectionAlpha(state, image, points, mode, progress) {
  const { width, height, data } = image;
  // Box-only sessions skip the full-frame encoder until a point prompt
  // or an ambiguous contour actually requires the second model.
  configureSelection();
  async function ensureFeatures() {
    if (!state.features) Object.assign(state, await prepareSelection(image, progress));
  }
  if (mode === "box") {
    const box = points[0]?.box;
    if (!box) throw Error("请先拖动框选一个物体。");
    const anchor = points[0].anchor;
    const key = JSON.stringify([box, anchor]);
    if (state.region?.key === key) return state.region.result;
    const crop = objectCrop(image, box);
    let main, score = 0, lastError;
    if (!anchor) {
      try {
        const matte = await segmentSubject(crop.pixels, crop.opacity, crop.w, crop.h, progress, 0.02, false);
        // Discard context before comparing components, so a larger neighbouring
        // car cannot win just because it was visible in the padding.
        const bounded = placeObject(matte.alpha, crop, width, height);
        main = mainSubjectMask(bounded, width, height, null, 128);
        score = objectFit(main, crop, width);
      } catch (error) {
        lastError = error;
      }
    }
    if (score < .48) {
      try { await ensureFeatures(); }
      catch (error) { if (!main || score < .06) throw error; }
    }
    if (score < .48 && state.features) {
      progress("正在对照框内轮廓，排除相邻物体…");
      const { left, right, top, bottom } = box;
      const at = (u, v) => ({ x: left + u * (right - left), y: top + v * (bottom - top) });
      const outside = [at(-.08, .5), at(1.08, .5), at(.5, -.08), at(.5, 1.08)]
        .filter(p => p.x >= 0 && p.y >= 0 && p.x < 1 && p.y < 1);
      const original = main;
      async function probe(point, exclude, bonus = 0) {
        let candidates;
        try { candidates = await predict(state, point, exclude); }
        catch (error) { lastError ??= error; return; }
        for (const { logits } of candidates) {
          const proposal = resizeSelection(image, logits);
          if (anchor && proposal[Math.floor(point.y * height) * width + Math.floor(point.x * width)] < 128)
            continue;
          const fit = objectFit(proposal, crop, width);
          if (!fit || fit + bonus <= score + .04) continue;
          for (let y = 0; y < height; y++) {
            const i = y * width;
            if (y < crop.t || y >= crop.b) proposal.fill(0, i, i + width);
            else {
              proposal.fill(0, i, i + crop.l);
              proposal.fill(0, i + crop.r, i + width);
            }
          }
          main = proposal;
          score = fit;
        }
      }
      if (anchor) {
        await probe(anchor, outside);
        if (score < .59) await probe(anchor, []);
      } else {
        for (const [point, exclude] of [[at(.5,.5), []], [at(.5,.5), outside],
            [at(.3,.5), outside], [at(.7,.5), outside]]) {
          await probe(point, exclude);
          if (score >= .59) break;
        }
        if (original && main !== original) {
          const extra = interiorPrompt(original, main, crop, width, height);
          if (extra) await probe(extra, outside, .10);
        }
      }
    }
    if (!main && lastError) throw lastError;
    if (!main || score < .06)
      throw Error("框内轮廓不明确，请缩小范围或改用智能定位补点。");
    const alpha = refineEdges(data, main, width, height);
    const result = { alpha, alternatives: 0, checkOutline: score < .48 };
    state.region = { key, result };
    return result;
  }
  const location = p => Math.floor(p.y * height) * width + Math.floor(p.x * width);
  let alpha, alternatives = 0;
  if (mode === "auto") {
    await ensureFeatures();
    const result = await selectPoints(state, points);
    alpha = resizeSelection(image, result.mask);
    alternatives = result.alternatives;
  } else {
    // For detached components use the high-resolution matte at the actual
    // click locations. Never silently substitute the largest component.
    const source = new Uint8Array(width * height);
    for (let i = 0; i < source.length; i++) source[i] = data[4 * i + 3];
    const infer = mode === "hair" ? segmentPortrait : segmentSubject;
    const matte = await infer(data, source, width, height, progress, 0.02, false);
    alpha = matte.alpha;
  }
  // Drop disconnected fragments, including background islands predicted by
  // an otherwise good mask. Each positive click gets its own component.
  const hints = points.filter(p => p.keep).map(location);
  const selected = mainSubjectMask(alpha, width, height, hints, 128);
  const refined = refineEdges(data, selected, width, height);
  // Saliency can miss a small car or merge touching objects. When the
  // requested points conflict, retry the instance model with the same hints.
  if (mode === "whole" && points.some(p => (refined[location(p)] >= 128) !== p.keep)) {
    progress("完整轮廓与标记不符，正在按点选位置重新定位…");
    const retry = await selectionAlpha(state, image, points, "auto", progress);
    return { ...retry, usedPointMask: true };
  }
  for (const point of points) {
    const index = location(point);
    if (!point.keep && refined[index] >= 128)
      throw Error("排除点和主体相连，请切换到「智能定位」或调整标记。");
    if (point.keep && !refined[index])
      throw Error("这个位置没有选中主体，请在主体内部补点或切换识别方式。");
  }
  return { alpha: refined, alternatives };
}
