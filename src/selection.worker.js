import { attachDownloads, prepareSelection, warmSelection, selectionAlpha } from "../public/cutout/segment.js";

// Load the runtime factory while reading weights. The ONNX adapter and
// inference code already travel together in this dedicated worker.
import("./vendor/ort-wasm-simd-threaded.mjs").catch(() => {});
let state, source;

self.onmessage = async ({ data }) => {
  const { version } = data;
  try {
    if (data.connection) {
      attachDownloads(data.connection);
      return;
    }
    if (data.release) {
      for (const tensor of Object.values(state.features ?? {})) tensor.dispose();
      state = source = null;
      return;
    }
    if (data.warm) {
      await warmSelection(progress => self.postMessage({ progress }), data.mode);
      return;
    }
    if (data.image) {
      source = data.image;
      state = data.mode === "box" ? {} :
        await prepareSelection(source, progress => self.postMessage({ progress }));
      self.postMessage({ ready: true });
      return;
    }
    const { alpha, alternatives, usedPointMask, checkOutline } = await selectionAlpha(
      state, source, data.points, data.mode,
      progress => self.postMessage({ progress, version }),
    );
    const copy = new ImageData(source.data.slice(), source.width, source.height);
    for (let i = 0; i < alpha.length; i++) copy.data[4 * i + 3] = alpha[i];
    const mask = { width: copy.width, height: copy.height, bytes: new Blob([alpha]) };
    self.postMessage({ version, image: copy, mask, alternatives, usedPointMask, checkOutline }, [copy.data.buffer]);
  } catch (error) {
    if (data.warm) return; // A real request will retry and report any failure.
    self.postMessage({ version, error: error.message || "识别失败，请换一个点重试。" });
  }
};
