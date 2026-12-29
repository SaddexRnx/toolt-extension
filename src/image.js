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

export async function convert(p, ext) {
  if (ext !== "pdf") return encode(draw(p.img, p.w, p.h, p.w, p.h, ext === "jpg" ? "#fff" : null), ext);
  const { PDFDocument, degrees } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  let im, turn = 0;
  // Put the original file inside the PDF untouched whenever a PDF can hold it.
  try {
    if (!p.wide && p.blob.type === "image/jpeg") {
      turn = { 1: 0, 3: 180, 6: 90, 8: 270 }[await turned(p.blob)] ?? -1;
      if (turn >= 0) im = await doc.embedJpg(await p.blob.arrayBuffer());
    } else if (!p.wide && p.blob.type === "image/png") im = await doc.embedPng(await p.blob.arrayBuffer());
  } catch { /* an unusual file: draw it instead */ }
  if (!im) {
    turn = 0;
    space = "srgb";
    try {
      im = await doc.embedPng(await (await convert(p, "png")).arrayBuffer());
    } finally {
      space = p.wide ? "display-p3" : "srgb";
    }
  }
  const w = im.width * 0.75, h = im.height * 0.75; // 96 px to the inch
  const page = doc.addPage([w, h]);
  page.drawImage(im, { x: 0, y: 0, width: w, height: h });
  if (turn) page.setRotation(degrees(turn));
  return new Blob([await doc.save()], { type: "application/pdf" });
}

/** Best quality that fits under `limit` bytes; only makes the picture smaller in size when quality alone cannot do it. */
export async function fitUnder(p, limit, ext) {
  const fill = ext === "jpg" ? "#fff" : null;
  let scale = 1;
  for (let round = 0; round < 12; round++) {
    const c = draw(p.img, p.w, p.h, p.w * scale, p.h * scale, fill);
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
    if (Math.max(p.w, p.h) * scale < 48) break;
  }
  throw new Error("toosmall");
}

let worker, n = 0;
const waiting = new Map();
export function findSubject(p) {
  if (!worker) {
    worker = new Worker("cut.worker.js", { type: "module" });
    const failAll = (e) => {
      for (const w of waiting.values()) w.reject(new Error(e.message || "worker"));
      waiting.clear();
      worker = null;
    };
    worker.onerror = failAll;
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) w?.reject(new Error(data.error));
      else if (!data.found) w?.reject(new Error("nosubject"));
      else w?.resolve(data.mask);
    };
  }
  return new Promise(async (resolve, reject) => {
    const id = ++n;
    waiting.set(id, { resolve, reject });
    const bitmap = draw(p.img, p.w, p.h, 1024, 1024, "#fff").transferToImageBitmap();
    worker.postMessage({ id, bitmap }, [bitmap]);
  });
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
