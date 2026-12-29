// Phones and Macs save richer colours than plain sRGB. A canvas would flatten them, so those pictures use a wider one.
let space = "srgb";
const canvas = (w, h) => {
  const c = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  c.getContext("2d", { colorSpace: space });
  return c;
};

async function isWide(blob) {
  const b = new Uint8Array(await blob.slice(0, 300000).arrayBuffer());
  const has = (d) => new TextDecoder("latin1").decode(d).replace(/\0/g, "").includes("Display P3");
  if (has(b)) return true;
  // PNG keeps its colour profile compressed.
  const at = new TextDecoder("latin1").decode(b.subarray(0, 4096)).indexOf("iCCP");
  if (at < 4) return false;
  const size = new DataView(b.buffer).getUint32(at - 4);
  const name = b.indexOf(0, at + 4);
  try {
    const z = new Blob([b.subarray(name + 2, at + 4 + size)]).stream().pipeThrough(new DecompressionStream("deflate"));
    return has(new Uint8Array(await new Response(z).arrayBuffer()));
  } catch {
    return false;
  }
}
export const TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function openPicture(blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("notpicture");
  }
  // Some SVG files have no size of their own.
  const wide = await isWide(blob);
  space = wide ? "display-p3" : "srgb";
  const w = img.naturalWidth || 1024;
  const h = img.naturalHeight || 1024;
  return { img, url, blob, wide, w, h, alpha: hasAlpha(img, w, h) };
}

function hasAlpha(img, w, h) {
  const k = Math.min(1, 256 / Math.max(w, h));
  const c = canvas(w * k, h * k);
  const x = c.getContext("2d");
  x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

/** Draw at a given size; `fill` paints behind see-through areas. Shrinks in halves so small results stay sharp. */
export function draw(src, sw, sh, w, h, fill) {
  let cur = src, cw = sw, ch = sh;
  while (cw / 2 > w && ch / 2 > h) {
    const half = canvas(cw / 2, ch / 2);
    const x = half.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.drawImage(cur, 0, 0, half.width, half.height);
    cur = half; cw = half.width; ch = half.height;
  }
  const c = canvas(w, h);
  const x = c.getContext("2d");
  if (fill) { x.fillStyle = fill; x.fillRect(0, 0, c.width, c.height); }
  x.imageSmoothingQuality = "high";
  x.drawImage(cur, 0, 0, c.width, c.height);
  return c;
}

// At exactly 1, Chrome keeps full colour detail in JPG and makes WebP lossless. Anything lower blurs coloured edges.
export const encode = (c, ext, quality = 1) => c.convertToBlob({ type: TYPES[ext], quality });

/** How a JPG says it must be turned: 1 is upright. */
async function turned(blob) {
  const v = new DataView(await blob.slice(0, 200000).arrayBuffer());
  for (let i = 2; i + 12 < v.byteLength && v.getUint8(i) === 0xff; i += 2 + v.getUint16(i + 2)) {
    if (v.getUint8(i + 1) === 0xda) break;
    if (v.getUint8(i + 1) !== 0xe1 || v.getUint32(i + 4) !== 0x45786966) continue;
    const t = i + 10, le = v.getUint16(t) === 0x4949, d = t + v.getUint32(t + 4, le);
    for (let k = 0, n = v.getUint16(d, le); k < n; k++)
      if (v.getUint16(d + 2 + k * 12, le) === 0x0112) return v.getUint16(d + 10 + k * 12, le);
  }
  return 1;
}

export async function convert(p, ext, w = p.w, h = p.h) {
  const same = w === p.w && h === p.h;
  if (ext !== "pdf") return encode(draw(p.img, p.w, p.h, w, h, ext === "jpg" ? "#fff" : null), ext);
  const { PDFDocument, degrees } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  let im, turn = 0;
  // Put the original file inside the PDF untouched whenever a PDF can hold it.
  try {
    if (same && !p.wide && p.blob.type === "image/jpeg") {
      turn = { 1: 0, 3: 180, 6: 90, 8: 270 }[await turned(p.blob)] ?? -1;
      if (turn >= 0) im = await doc.embedJpg(await p.blob.arrayBuffer());
    } else if (same && !p.wide && p.blob.type === "image/png") im = await doc.embedPng(await p.blob.arrayBuffer());
  } catch { /* an unusual file: draw it instead */ }
  if (!im) {
    turn = 0;
    space = "srgb";
    try {
      im = await doc.embedPng(await (await convert(p, "png", w, h)).arrayBuffer());
    } finally {
      space = p.wide ? "display-p3" : "srgb";
    }
  }
  const pw = im.width * 0.75, ph = im.height * 0.75; // 96 px to the inch
  const page = doc.addPage([pw, ph]);
  page.drawImage(im, { x: 0, y: 0, width: pw, height: ph });
  if (turn) page.setRotation(degrees(turn));
  return new Blob([await doc.save()], { type: "application/pdf" });
}

/** Best quality that fits under `limit` bytes; only makes the picture smaller in size when quality alone cannot do it. */
export async function fitUnder(p, limit, ext, w = p.w, h = p.h) {
  const fill = ext === "jpg" ? "#fff" : null;
  let scale = 1;
  for (let round = 0; round < 12; round++) {
    const c = draw(p.img, p.w, p.h, w * scale, h * scale, fill);
    const top = await encode(c, ext);
    if (top.size <= limit) return { blob: top, w: c.width, h: c.height };
    // Below about 0.65 blocks start to show, so from there a slightly smaller picture looks better.
    let lo = 0.65, hi = 0.99, best = null;
    const low = await encode(c, ext, lo);
    if (low.size <= limit) {
      best = low;
      for (let i = 0; i < 6; i++) {
        const q = (lo + hi) / 2;
        const b = await encode(c, ext, q);
        if (b.size <= limit) { best = b; lo = q; } else hi = q;
      }
      return { blob: best, w: c.width, h: c.height };
    }
    scale *= Math.max(0.5, Math.min(0.9, Math.sqrt(limit / low.size)));
    if (Math.max(w, h) * scale < 48) break;
  }
  throw new Error("toosmall");
}

let worker, n = 0;
const waiting = new Map();
/** Hand a picture to the worker, which does the thinking without freezing the panel. */
function ask(job, bitmap) {
  if (!worker) {
    worker = new Worker("ai.worker.js", { type: "module" });
    worker.onerror = (e) => {
      for (const w of waiting.values()) w.reject(new Error(e.message || "worker"));
      waiting.clear();
      worker = null;
    };
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) w?.reject(new Error(data.error));
      else w?.resolve(data);
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++n;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, job, bitmap }, [bitmap]);
  });
}
const upTo = (p, max) => {
  const k = Math.min(1, max / Math.max(p.w, p.h));
  return draw(p.img, p.w, p.h, p.w * k, p.h * k, "#fff").transferToImageBitmap();
};

export async function findSubject(p) {
  const r = await ask("subject", draw(p.img, p.w, p.h, 1024, 1024, "#fff").transferToImageBitmap());
  if (!r.found) throw new Error("nosubject");
  return r.mask;
}

/** The biggest face, in the picture's own pixels, or null. */
export async function findFace(p) {
  const small = upTo(p, 1280), k = p.w / small.width;
  const { face: f } = await ask("face", small);
  return f && { x: f.x * k, y: f.y * k, w: f.w * k, h: f.h * k, points: f.points.map(([x, y]) => [x * k, y * k]) };
}

let arabic;
/** The Arabic reader, started the first time it is needed. */
const arabicReader = () =>
  (arabic ??= import("tesseract.js").then(async (m) => {
    const w = await (m.createWorker ?? m.default.createWorker)("ara", 1, {
      workerPath: chrome.runtime.getURL("reader/worker.min.js"), corePath: chrome.runtime.getURL("reader/core.js"),
      langPath: chrome.runtime.getURL("reader"), workerBlobURL: false, gzip: true, cacheMethod: "none",
    });
    await w.setParameters({ tessedit_pageseg_mode: "7" }); // one line at a time
    return w;
  }).catch((e) => { arabic = null; throw e; }));

/** Lines of text in reading order, with where each one sits. */
export async function readWords(p) {
  const small = upTo(p, 4000), k = p.w / small.width;
  let { lines } = await ask("words", small);
  for (const l of lines) {
    if (!l.cut) continue;
    const c = new OffscreenCanvas(l.cut.width, l.cut.height);
    c.getContext("bitmaprenderer").transferFromImageBitmap(l.cut);
    const { data } = await (await arabicReader()).recognize(await c.convertToBlob());
    const text = data.text.replace(/\s+/g, " ").replace(/(?<=[\u0621-\u064a]) ?,/g, "،").trim();
    if ((text.match(/[\u0600-\u06ff]/g) || []).length > 1 && data.confidence > 45) Object.assign(l, { text, arabic: true, sure: data.confidence / 100 });
  }
  lines = lines.filter((l) => l.text && (l.arabic || l.sure > 0.72));
  for (const l of lines) for (const key of ["cx", "cy", "w", "h"]) l[key] *= k;
  lines.sort((a, b) => a.cy - b.cy);
  const rows = [];
  for (const l of lines) {
    const row = rows.find((r) => Math.abs(r.cy - l.cy) < Math.min(r.h, l.h) * 0.5);
    if (row) row.items.push(l);
    else rows.push({ cy: l.cy, h: l.h, items: [l] });
  }
  const text = rows.map(({ items }) => {
    const rtl = items.filter((l) => l.arabic).length * 2 > items.length;
    items.sort((a, b) => (rtl ? b.cx - a.cx : a.cx - b.cx));
    return items.reduce((out, l, i) => out + (i ? (!l.arabic !== !items[i - 1].arabic && /\p{L}{3}/u.test(l.text) && /\p{L}{3}/u.test(items[i - 1].text) ? "\n" : "  ") : "") + l.text, "");
  }).join("\n");
  return { lines, text };
}

function boxBlur(src, n, r) {
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
  const pass = (from, to) => {
    for (let y = 0; y < n; y++) {
      const o = y * n;
      let sum = 0;
      for (let x = -r; x <= r; x++) sum += from[o + Math.min(n - 1, Math.max(0, x))];
      for (let x = 0; x < n; x++) {
        to[x * n + y] = sum / (2 * r + 1);
        sum += from[o + Math.min(n - 1, x + r + 1)] - from[o + Math.max(0, x - r)];
      }
    }
  };
  pass(src, tmp);
  pass(tmp, out);
  return out;
}

const clean = (a) => Math.min(1, Math.max(0, (a / 255 - 0.05) / 0.9));

/**
 * The subject at the picture's own size. Half-covered edge pixels still hold some of the old background's colour,
 * so the likely colour on each side is worked out nearby and the old background is taken back out.
 */
export function cutSubject(p, mask) {
  const N = 1024;
  const small = draw(p.img, p.w, p.h, N, N).getContext("2d").getImageData(0, 0, N, N).data;
  const mc = canvas(N, N).getContext("2d");
  mc.drawImage(mask, 0, 0);
  const md = mc.getImageData(0, 0, N, N).data;
  const a = Float32Array.from({ length: N * N }, (_, i) => clean(md[i * 4 + 3]));
  const inv = a.map((v) => 1 - v);
  const sides = [new ImageData(N, N), new ImageData(N, N)];
  const near = [a, inv].map((k) => [40, 5].map((r) => boxBlur(k, N, r)));
  for (let c = 0; c < 3; c++) {
    [a, inv].forEach((k, side) => {
      const v = new Float32Array(N * N);
      for (let i = 0; i < v.length; i++) v[i] = small[i * 4 + c] * k[i];
      const far = boxBlur(v, N, 40), close = boxBlur(v, N, 5);
      const d = sides[side].data, [wFar, wClose] = near[side];
      for (let i = 0; i < v.length; i++) {
        const f = wFar[i] > 1e-4 ? far[i] / wFar[i] : small[i * 4 + c];
        const t = Math.min(1, wClose[i] * 8);
        d[i * 4 + c] = t > 0.01 ? (close[i] / Math.max(wClose[i], 1e-4)) * t + f * (1 - t) : f;
        d[i * 4 + 3] = 255;
      }
    });
  }
  const read = (src) => {
    const x = canvas(p.w, p.h).getContext("2d", { willReadFrequently: true });
    x.imageSmoothingQuality = "high";
    x.drawImage(src, 0, 0, p.w, p.h);
    return x;
  };
  const plain = (im) => {
    const c = new OffscreenCanvas(N, N);
    c.getContext("2d", { colorSpace: space }).putImageData(im, 0, 0);
    return c;
  };
  const out = read(p.img), m = read(mask), f = read(plain(sides[0])), b = read(plain(sides[1]));
  // In strips, so a very large photo does not need several copies of itself in memory.
  for (let y = 0; y < p.h; y += 256) {
    const h = Math.min(256, p.h - y);
    const [io, im, jf, jb] = [out, m, f, b].map((x) => x.getImageData(0, y, p.w, h));
    const o = io.data, ma = im.data, fd = jf.data, bd = jb.data;
    for (let i = 0; i < o.length; i += 4) {
      const k = clean(ma[i + 3]);
      if (k > 0 && k < 1)
        for (let c = 0; c < 3; c++) {
          const F = fd[i + c];
          o[i + c] = F + k * (o[i + c] - k * F - (1 - k) * bd[i + c]);
        }
      o[i + 3] = Math.round(o[i + 3] * k);
    }
    out.putImageData(io, 0, y);
  }
  return out.canvas;
}

export async function cutOut(subject, fill) {
  if (!fill) return encode(subject, "png");
  const c = canvas(subject.width, subject.height);
  const x = c.getContext("2d");
  x.fillStyle = fill;
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(subject, 0, 0);
  return encode(c, "jpg");
}

/** A square white picture with the product in the middle, at its own size, and a logo if there is one. */
export async function productPhoto(subject, logo) {
  const { width: w, height: h } = subject;
  const x = subject.getContext("2d");
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y += 256) {
    const n = Math.min(256, h - y), d = x.getImageData(0, y, w, n).data;
    for (let i = 3, k = 0; i < d.length; i += 4, k++) {
      if (d[i] < 40) continue;
      const X = k % w, Y = y + ((k / w) | 0);
      if (X < x0) x0 = X;
      if (X > x1) x1 = X;
      if (Y < y0) y0 = Y;
      if (Y > y1) y1 = Y;
    }
  }
  const sw = x1 - x0 + 1, sh = y1 - y0 + 1, side = Math.ceil(Math.max(sw, sh) / 0.84);
  const c = canvas(side, side), o = c.getContext("2d");
  o.fillStyle = "#fff";
  o.fillRect(0, 0, side, side);
  o.drawImage(subject, x0, y0, sw, sh, Math.round((side - sw) / 2), Math.round((side - sh) / 2), sw, sh);
  if (logo) {
    const k = Math.min((side * 0.24) / logo.width, (side * 0.12) / logo.height), gap = side * 0.035;
    o.imageSmoothingQuality = "high";
    o.drawImage(logo, side - gap - logo.width * k, side - gap - logo.height * k, logo.width * k, logo.height * k);
  }
  return encode(c, "jpg");
}

/** Solid boxes over parts of a picture. The covered pixels are gone from the new file, and so are its hidden details. */
export async function cover(p, boxes, ext) {
  const c = draw(p.img, p.w, p.h, p.w, p.h, ext === "jpg" ? "#fff" : null), x = c.getContext("2d");
  x.fillStyle = "#000";
  for (const b of boxes) {
    const l = Math.floor(b.x * p.w), t = Math.floor(b.y * p.h);
    x.fillRect(l, t, Math.ceil((b.x + b.w) * p.w) - l, Math.ceil((b.y + b.h) * p.h) - t);
  }
  return encode(c, ext);
}

/** Cut a rectangle out without resizing it. `size` is only given where a form asks for a set number of pixels. */
export function crop(p, r, fill, from = p.img, size) {
  const keep = space;
  space = "srgb"; // what forms and photo shops expect
  try {
    const w = Math.round(r.w), h = Math.round(r.h);
    const c = canvas(w, h), x = c.getContext("2d");
    x.fillStyle = fill || "#fff";
    x.fillRect(0, 0, w, h);
    x.drawImage(from, -Math.round(r.x), -Math.round(r.y), p.w, p.h);
    return size ? draw(c, w, h, size, size) : c;
  } finally {
    space = keep;
  }
}

/** Write the print size into a JPG, so it comes out in the right millimetres. */
export async function withDpi(blob, dpi) {
  const b = new Uint8Array(await blob.arrayBuffer()), v = new DataView(b.buffer);
  if (v.getUint32(2) >>> 16 === 0xffe0 && b[6] === 0x4a && b[7] === 0x46) {
    b[13] = 1;
    v.setUint16(14, Math.round(dpi));
    v.setUint16(16, Math.round(dpi));
  }
  return new Blob([b], { type: "image/jpeg" });
}

/** As many copies as fit on a 10 x 15 cm print, with thin lines to cut along. */
export function sheet(photo, mm, dpi) {
  const px = dpi / 25.4, W = Math.round(152.4 * px), H = Math.round(101.6 * px), gap = 2 * px;
  const w = mm[0] * px, h = mm[1] * px;
  const cols = Math.floor((W + gap) / (w + gap)), rows = Math.floor((H + gap) / (h + gap));
  const c = canvas(W, H), x = c.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, W, H);
  x.imageSmoothingQuality = "high";
  x.strokeStyle = "#b8b8b8";
  x.lineWidth = Math.max(1, px * 0.1);
  const left = (W - cols * w - (cols - 1) * gap) / 2, top = (H - rows * h - (rows - 1) * gap) / 2;
  for (let r = 0; r < rows; r++)
    for (let k = 0; k < cols; k++) {
      const X = Math.round(left + k * (w + gap)), Y = Math.round(top + r * (h + gap));
      x.strokeRect(X - x.lineWidth / 2, Y - x.lineWidth / 2, Math.round(w) + x.lineWidth, Math.round(h) + x.lineWidth);
      x.drawImage(photo, X, Y, Math.round(w), Math.round(h));
    }
  return { canvas: c, count: cols * rows };
}
