const canvas = (w, h) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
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
  const w = img.naturalWidth || 1024;
  const h = img.naturalHeight || 1024;
  return { img, url, w, h, alpha: hasAlpha(img, w, h) };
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

export const encode = (c, ext, quality = 0.92) => c.convertToBlob({ type: TYPES[ext], quality });

export async function convert(p, ext) {
  if (ext !== "pdf") return encode(draw(p.img, p.w, p.h, p.w, p.h, ext === "jpg" ? "#fff" : null), ext);
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const kind = p.alpha ? "png" : "jpg";
  const bytes = await (await convert(p, kind)).arrayBuffer();
  const im = kind === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const w = p.w * 0.75, h = p.h * 0.75; // 96 px to the inch
  doc.addPage([w, h]).drawImage(im, { x: 0, y: 0, width: w, height: h });
  return new Blob([await doc.save()], { type: "application/pdf" });
}

/** Best quality that fits under `limit` bytes; only makes the picture smaller in size when quality alone cannot do it. */
export async function fitUnder(p, limit, ext) {
  const fill = ext === "jpg" ? "#fff" : null;
  let scale = 1;
  for (let round = 0; round < 12; round++) {
    const c = draw(p.img, p.w, p.h, p.w * scale, p.h * scale, fill);
    let lo = 0.45, hi = 0.95, best = null;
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

export async function cutOut(p, mask, fill) {
  const c = draw(p.img, p.w, p.h, p.w, p.h);
  const x = c.getContext("2d");
  x.globalCompositeOperation = "destination-in";
  x.imageSmoothingQuality = "high";
  x.drawImage(mask, 0, 0, c.width, c.height);
  if (fill) {
    x.globalCompositeOperation = "destination-over";
    x.fillStyle = fill;
    x.fillRect(0, 0, c.width, c.height);
  }
  return encode(c, fill ? "jpg" : "png");
}
