import cutoutPath from "./generated/cutout-path.js";

let model, state, source, connection;

self.onmessage = async ({ data }) => {
  const { version } = data;
  try {
    if (data.connection) {
      connection = data.connection;
      return;
    }
    if (data.release) {
      for (const tensor of Object.values(state.features)) tensor.dispose();
      state = source = null;
      return;
    }
    if ((data.warm || data.image) && !model) {
      // Start the runtime modules alongside the model adapter. Otherwise
      // each import waits for another round trip to the static host.
      for (const file of ["ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs"])
        import(/* @vite-ignore */ data.assets + "vendor/" + file).catch(() => {});
      model = await import(/* @vite-ignore */ data.assets + cutoutPath);
      if (connection) {
        model.attachDownloads(connection);
        connection = null;
      }
    }
    if (data.warm) {
      await model.warmSelection(progress => self.postMessage({ progress }));
      return;
    }
    if (data.image) {
      source = data.image;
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
