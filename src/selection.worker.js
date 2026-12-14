import cutoutPath from "./generated/cutout-path.js";

let model, state, source;

self.onmessage = async ({ data }) => {
  const { version } = data;
  try {
    if (data.release) {
      for (const tensor of Object.values(state.features)) tensor.dispose();
      state = source = null;
      return;
    }
    if (data.warm) {
      model ??= await import(/* @vite-ignore */ data.assets + cutoutPath);
      await model.warmSelection(progress => self.postMessage({ progress }));
      return;
    }
    if (data.image) {
      source = data.image;
      model ??= await import(/* @vite-ignore */ data.assets + cutoutPath);
      state = await model.prepareSelection(source, progress => self.postMessage({ progress }));
      self.postMessage({ ready: true });
      return;
    }
    const { alpha, alternatives } = await model.selectionAlpha(
      state, source, data.points, data.mode,
      progress => self.postMessage({ progress, version }),
    );
    const copy = new ImageData(source.data.slice(), source.width, source.height);
    for (let i = 0; i < alpha.length; i++) copy.data[4 * i + 3] = alpha[i];
    const mask = { width: copy.width, height: copy.height, bytes: new Blob([alpha]) };
    self.postMessage({ version, image: copy, mask, alternatives }, [copy.data.buffer]);
  } catch (error) {
    if (data.warm) return; // A real request will retry and report any failure.
    self.postMessage({ version, error: error.message || "识别失败，请换一个点重试。" });
  }
};
