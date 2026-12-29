// Finds the subject, the face and the words in a picture. Every model ships inside the extension.
import * as ort from "onnxruntime-web/wasm";

const at = (p) => new URL(p, self.location.origin + "/").href;
ort.env.wasm.wasmPaths = { mjs: at("ort/ort-wasm-simd-threaded.mjs"), wasm: at("ort/ort-wasm-simd-threaded.wasm") };
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency || 1) : 1;
ort.env.logLevel = "error";

const models = {};
const load = (name) =>
  (models[name] ??= ort.InferenceSession.create(at(`model/${name}.onnx`), {
    executionProviders: ["wasm"],
    logSeverityLevel: 3,
    // Unpacks the cut-out model's small int8 weights to full precision once, at load time.
    ...(name === "cutout" && { extra: { session: { disable_quant_qdq: "1" } } }),
  }).catch((e) => { delete models[name]; throw e; }));

/** Draw a picture and hand back its pixels as the numbers a model wants. */
function pixels(source, w, h, put, { bgr = false, mean = [0, 0, 0], div = [1, 1, 1], paper = "#fff" } = {}) {
  const x = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
  x.imageSmoothingQuality = "high";
  x.fillStyle = paper;
  x.fillRect(0, 0, w, h);
  put(x, source);
  const px = x.getImageData(0, 0, w, h).data, n = w * h, out = new Float32Array(3 * n);
  for (let c = 0; c < 3; c++) {
    const from = bgr ? 2 - c : c;
    for (let i = 0; i < n; i++) out[c * n + i] = (px[i * 4 + from] - mean[c]) / div[c];
  }
  return new ort.Tensor("float32", out, [1, 3, h, w]);
}
const run = async (name, tensor) => {
  const s = await load(name);
  return { s, out: await s.run({ [s.inputNames[0]]: tensor }) };
};

// ---------- subject ----------
async function subject(bitmap) {
  const N = 1024;
  const { s, out } = await run("cutout", pixels(bitmap, N, N, (x, b) => x.drawImage(b, 0, 0, N, N), { mean: [128, 128, 128], div: [256, 256, 256] }));
  const m = out[s.outputNames[0]].data;
  const mask = new ImageData(N, N);
  let seen = 0;
  for (let i = 0; i < N * N; i++) {
    mask.data[i * 4 + 3] = Math.round(m[i] * 255);
    if (m[i] > 0.5) seen++;
  }
  const picture = await createImageBitmap(mask);
  return { data: { mask: picture, found: seen / (N * N) > 0.002 }, give: [picture] };
}

// ---------- face ----------
async function face(bitmap) {
  const N = 640, k = N / Math.max(bitmap.width, bitmap.height);
  const { out } = await run("face", pixels(bitmap, N, N, (x, b) => x.drawImage(b, 0, 0, b.width * k, b.height * k), { bgr: true, paper: "#000" }));
  let best = null;
  for (const stride of [8, 16, 32]) {
    const cols = N / stride;
    const [cls, obj, box, kps] = ["cls", "obj", "bbox", "kps"].map((n) => out[`${n}_${stride}`].data);
    for (let i = 0; i < cols * cols; i++) {
      const score = Math.sqrt(Math.max(0, cls[i]) * Math.max(0, obj[i]));
      if (score < 0.82) continue;
      const c = i % cols, r = (i / cols) | 0;
      const w = Math.exp(box[i * 4 + 2]) * stride, h = Math.exp(box[i * 4 + 3]) * stride;
      if (best && w * h * score <= best.rank) continue;
      const p = Array.from({ length: 5 }, (_, j) => [((c + kps[i * 10 + j * 2]) * stride) / k, ((r + kps[i * 10 + j * 2 + 1]) * stride) / k]);
      best = {
        rank: w * h * score, points: p, w: w / k, h: h / k,
        x: ((c + box[i * 4]) * stride - w / 2) / k, y: ((r + box[i * 4 + 1]) * stride - h / 2) / k,
      };
    }
  }
  return { data: { face: best } };
}

// ---------- words ----------
let letters;

/** The tightest turned rectangle around some points. */
function tightBox(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const h = [];
    for (const p of list) {
      while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  const hull = [...half(pts), ...half([...pts].reverse())];
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const [a, b] = [hull[i], hull[(i + 1) % hull.length]];
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), s = Math.sin(t);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const [x, y] of hull) {
      const u = x * c + y * s, v = y * c - x * s;
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (!best || w * h < best.w * best.h) best = { w, h, t, cx: ((x0 + x1) / 2) * c - ((y0 + y1) / 2) * s, cy: ((x0 + x1) / 2) * s + ((y0 + y1) / 2) * c };
  }
  if (!best) return null;
  // Keep the turn between -45 and 45 degrees, so lines are read the way they are seen.
  while (best.t > Math.PI / 4) { best.t -= Math.PI / 2; [best.w, best.h] = [best.h, best.w]; }
  while (best.t <= -Math.PI / 4) { best.t += Math.PI / 2; [best.w, best.h] = [best.h, best.w]; }
  return best;
}

async function findLines(bitmap) {
  const long = Math.max(bitmap.width, bitmap.height);
  const k = Math.min(1920, Math.max(Math.min(long * 2, 960), long)) / long;
  const w = Math.max(32, Math.round((bitmap.width * k) / 32) * 32), h = Math.max(32, Math.round((bitmap.height * k) / 32) * 32);
  const m = [0.485, 0.456, 0.406].map((v) => v * 255), d = [0.229, 0.224, 0.225].map((v) => v * 255);
  const { s, out } = await run("lines", pixels(bitmap, w, h, (x, b) => x.drawImage(b, 0, 0, w, h), { bgr: true, mean: m, div: d }));
  const map = out[s.outputNames[0]].data;
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), lines = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || map[i] <= 0.3) continue;
    let top = 0, sum = 0, n = 0;
    const edge = [];
    stack[top++] = i;
    seen[i] = 1;
    while (top) {
      const p = stack[--top], x = p % w, y = (p / w) | 0;
      sum += map[p]; n++;
      let inside = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy, q = Y * w + X;
          if (X < 0 || Y < 0 || X >= w || Y >= h || map[q] <= 0.3) continue;
          inside++;
          if (!seen[q]) { seen[q] = 1; stack[top++] = q; }
        }
      if (inside < 9) edge.push([x, y]);
    }
    if (n < 12 || sum / n < 0.55 || edge.length < 4) continue;
    const b = tightBox(edge);
    if (!b || Math.min(b.w, b.h) < 3) continue;
    // The model marks the core of each line; grow it back to the full height of the letters.
    const grow = (b.w * b.h * 1.6) / (b.w + b.h);
    b.w += grow; b.h += grow;
    const sx = bitmap.width / w, sy = bitmap.height / h;
    lines.push({ cx: (b.cx + 0.5) * sx, cy: (b.cy + 0.5) * sy, w: b.w * sx, h: b.h * sy, t: b.t });
  }
  return lines;
}

/** Straighten one line of text and draw it `high` pixels tall. */
function strip(x, bitmap, l, high) {
  const tall = l.h > l.w * 1.6;
  const [len, tallness, turn] = tall ? [l.h, l.w, l.t - Math.PI / 2] : [l.w, l.h, l.t];
  const k = high / tallness;
  x.save();
  x.beginPath();
  x.rect(0, 0, Math.ceil(len * k), high);
  x.clip();
  x.scale(k, k);
  x.translate(len / 2, tallness / 2);
  x.rotate(-turn);
  x.translate(-l.cx, -l.cy);
  x.drawImage(bitmap, 0, 0);
  x.restore();
}
const lengthAt = (l, high) => Math.ceil((Math.max(l.w, l.h) * high) / Math.min(l.w, l.h));

async function readLatin(bitmap, l) {
  const len = Math.min(2400, l.h > l.w * 1.6 ? lengthAt(l, 48) : Math.ceil((l.w * 48) / l.h));
  const { s, out } = await run("latin", pixels(bitmap, Math.max(320, len), 48, (x, b) => {
    x.fillStyle = "rgb(127,127,127)";
    x.fillRect(len, 0, 320, 48);
    strip(x, b, l, 48);
  }, { bgr: true, mean: [127.5, 127.5, 127.5], div: [127.5, 127.5, 127.5] }));
  const { data, dims } = out[s.outputNames[0]];
  const [, steps, kinds] = dims;
  let text = "", sum = 0, n = 0, last = 0;
  for (let i = 0; i < steps; i++) {
    let best = 0, p = -1;
    for (let j = 0, o = i * kinds; j < kinds; j++) if (data[o + j] > p) { p = data[o + j]; best = j; }
    if (best && best !== last) { text += letters.latin[best - 1] ?? ""; sum += p; n++; }
    last = best;
  }
  return { text: text.replace(/\s+/g, " ").trim(), sure: n ? sum / n : 0 };
}

/** A clean picture of one line, dark on light with a margin, for the Arabic reader. */
function cutLine(bitmap, l) {
  const high = 64, w = Math.min(4000, l.h > l.w * 1.6 ? lengthAt(l, high) : Math.ceil((l.w * high) / l.h));
  const c = new OffscreenCanvas(w + 40, high + 32), x = c.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingQuality = "high";
  x.translate(20, 16);
  strip(x, bitmap, l, high);
  const im = x.getImageData(20, 16, w, high), d = im.data;
  let edge = 0, n = 0;
  for (let i = 0; i < w; i++) for (const y of [0, high - 1]) { const o = (y * w + i) * 4; edge += d[o] * 0.3 + d[o + 1] * 0.59 + d[o + 2] * 0.11; n++; }
  const paper = edge / n, dark = paper < 110;
  // Stretch to a white page, so shadows and coloured paper do not get in the way.
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    d[i] = d[i + 1] = d[i + 2] = Math.min(255, dark ? ((255 - v) / (255 - paper)) * 255 : (v / paper) * 255);
    d[i + 3] = 255;
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.fillStyle = "#fff";
  x.fillRect(0, 0, c.width, c.height);
  x.putImageData(im, 20, 16);
  return c.transferToImageBitmap();
}

/** Latin letters and numbers are read here. Lines this reader is unsure of go back as pictures for the Arabic one. */
async function words(bitmap) {
  letters ??= await (await fetch(at("model/letters.json"))).json();
  const lines = await findLines(bitmap), give = [];
  for (const l of lines) {
    Object.assign(l, await readLatin(bitmap, l));
    // Few letters on a long line means this reader skipped something, usually Arabic words beside a number.
    const sparse = Math.max(l.w, l.h) / Math.min(l.w, l.h) > (l.text.length + 1) * 0.58;
    if (l.sure < 0.93 || sparse) give.push((l.cut = cutLine(bitmap, l)));
  }
  return { data: { lines }, give };
}

const jobs = { subject, face, words };
self.onmessage = async ({ data: { id, job, bitmap } }) => {
  try {
    const { data, give = [] } = await jobs[job](bitmap);
    self.postMessage({ id, ...data }, give);
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  } finally {
    bitmap.close();
  }
};
