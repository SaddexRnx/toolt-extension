// Finds the subject of a picture. Everything it needs ships inside the extension.
import * as ort from "onnxruntime-web/wasm";

const at = (p) => new URL(p, self.location.origin + "/").href;
ort.env.wasm.wasmPaths = { mjs: at("ort/ort-wasm-simd-threaded.mjs"), wasm: at("ort/ort-wasm-simd-threaded.wasm") };
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency || 1) : 1;

let session;
const load = () =>
  (session ??= ort.InferenceSession.create(at("model/cutout.onnx"), {
    executionProviders: ["wasm"],
    // Unpacks the small int8 weights to full precision once, at load time.
    extra: { session: { disable_quant_qdq: "1" } },
  }).catch((e) => { session = undefined; throw e; }));

const N = 1024;
self.onmessage = async ({ data: { id, bitmap } }) => {
  try {
    const s = await load();
    const ctx = new OffscreenCanvas(N, N).getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, N, N);
    ctx.drawImage(bitmap, 0, 0, N, N);
    bitmap.close();
    const px = ctx.getImageData(0, 0, N, N).data;
    const x = new Float32Array(3 * N * N);
    for (let i = 0, n = N * N; i < n; i++)
      for (let c = 0; c < 3; c++) x[c * n + i] = (px[i * 4 + c] - 128) / 256;
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", x, [1, 3, N, N]) });
    const m = out[s.outputNames[0]].data;
    const mask = new ImageData(N, N);
    let seen = 0;
    for (let i = 0; i < N * N; i++) {
      mask.data[i * 4 + 3] = Math.round(m[i] * 255);
      if (m[i] > 0.5) seen++;
    }
    self.postMessage({ id, mask: await createImageBitmap(mask), found: seen / (N * N) > 0.002 });
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
