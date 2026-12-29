import { PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFArray, PDFDict } from "pdf-lib";

let lib;
const viewer = () =>
  (lib ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((m) => {
    m.GlobalWorkerOptions.workerSrc = "pdfjs/pdf.worker.min.mjs";
    return m;
  }));

export async function openPdf(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const m = await viewer();
  let doc;
  try {
    doc = await m.getDocument({
      data: bytes.slice(), cMapUrl: "pdfjs/cmaps/", cMapPacked: true,
      standardFontDataUrl: "pdfjs/standard_fonts/", wasmUrl: "pdfjs/wasm/", iccUrl: "pdfjs/iccs/",
    }).promise;
  } catch (e) {
    throw new Error(e?.name === "PasswordException" ? "locked" : "notpdf");
  }
  return { bytes, doc, pages: doc.numPages };
}

export async function pageToCanvas(p, number, scale) {
  const page = await p.doc.getPage(number);
  let vp = page.getViewport({ scale });
  const big = Math.max(vp.width, vp.height);
  if (big > 6000) vp = page.getViewport({ scale: (scale * 6000) / big });
  const c = document.createElement("canvas");
  c.width = Math.ceil(vp.width);
  c.height = Math.ceil(vp.height);
  await page.render({ canvas: c, viewport: vp }).promise;
  page.cleanup();
  return c;
}

/** "1-3, 5" -> [1,2,3,5]; empty means every page; null means it cannot be read. */
export function parsePages(text, total) {
  // Arabic digits, Arabic comma and long dashes are all fine.
  const s = text.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/،|;/g, ",").replace(/[–—]/g, "-").trim();
  if (!s) return Array.from({ length: total }, (_, i) => i + 1);
  const out = [];
  for (const part of s.split(",").map((x) => x.trim()).filter(Boolean)) {
    const r = /^(\d+)\s*(?:-\s*(\d+))?$/.exec(part);
    if (!r) return null;
    const a = +r[1], b = +(r[2] ?? r[1]);
    if (a < 1 || b > total || a > b) return null;
    for (let i = a; i <= b; i++) if (!out.includes(i)) out.push(i);
  }
  return out.length ? out : null;
}

export async function keepPages(p, list) {
  const src = await PDFDocument.load(p.bytes, { updateMetadata: false });
  const out = await PDFDocument.create();
  for (const page of await out.copyPages(src, list.map((n) => n - 1))) out.addPage(page);
  return new Blob([await out.save()], { type: "application/pdf" });
}

export async function readText(p, list) {
  const parts = [];
  for (const n of list) {
    const page = await p.doc.getPage(n);
    const { items } = await page.getTextContent();
    parts.push(items.map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join("").trim());
  }
  return parts.join("\n\n").trim();
}

export async function isSigned(p) {
  return (await p.doc.getFieldObjects().catch(() => null)) &&
    Object.values(await p.doc.getFieldObjects()).flat().some((f) => f.type === "signature" && f.value !== undefined && f.value !== null && f.value !== "");
}

const LEVELS = { light: [2400, 0.85], medium: [1700, 0.75], strong: [1100, 0.6] };

async function inflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
}

function undoPng(data, w, h, n) {
  const row = w * n, out = new Uint8Array(row * h);
  for (let y = 0, i = 0; y < h; y++) {
    const f = data[i++], o = y * row;
    for (let x = 0; x < row; x++, i++) {
      const a = x >= n ? out[o + x - n] : 0, b = y ? out[o + x - row] : 0, c = x >= n && y ? out[o + x - row - n] : 0;
      let v = 0;
      if (f === 1) v = a;
      else if (f === 2) v = b;
      else if (f === 3) v = (a + b) >> 1;
      else if (f === 4) {
        const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        v = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[o + x] = data[i] + v;
    }
  }
  return out;
}

/** Shrinks the pictures inside a PDF. Text, links and drawings are not touched, so text stays sharp and selectable. */
export async function shrink(p, level, onStep) {
  const [max, quality] = LEVELS[level];
  const doc = await PDFDocument.load(p.bytes, { updateMetadata: false });
  const ctx = doc.context;
  const N = PDFName.of;
  const channels = (cs) => {
    cs = ctx.lookup(cs);
    if (cs === N("DeviceRGB")) return 3;
    if (cs === N("DeviceGray")) return 1;
    if (cs instanceof PDFArray && ctx.lookup(cs.get(0)) === N("ICCBased"))
      return ctx.lookup(cs.get(1))?.dict?.lookup(N("N"))?.asNumber?.();
    if (cs instanceof PDFArray && ctx.lookup(cs.get(0)) === N("CalRGB")) return 3;
    return 0;
  };
  const pictures = ctx.enumerateIndirectObjects()
    .filter(([, o]) => o instanceof PDFRawStream && o.dict.lookup(N("Subtype")) === N("Image"));
  // Transparency masks have to stay grey, and a JPEG made here is always colour, so masks are left alone.
  const masks = new Set(pictures.flatMap(([, o]) => ["SMask", "Mask"].map((k) => o.dict.get(N(k))?.toString())));
  let done = 0;
  for (const [ref, obj] of pictures) {
    onStep?.(++done, pictures.length);
    const d = obj.dict;
    if (masks.has(ref.toString())) continue;
    try {
      let filter = d.lookup(N("Filter"));
      if (filter instanceof PDFArray) filter = filter.size() === 1 ? filter.lookup(0) : null;
      const n = channels(d.get(N("ColorSpace")));
      if (!filter || (n !== 1 && n !== 3) || d.has(N("Decode")) || d.lookup(N("Mask")) instanceof PDFArray) continue;
      const w = d.lookup(N("Width")).asNumber(), h = d.lookup(N("Height")).asNumber();
      if (obj.contents.length < 12000) continue;
      let bmp;
      if (filter === N("DCTDecode")) {
        bmp = await createImageBitmap(new Blob([obj.contents], { type: "image/jpeg" }), { colorSpaceConversion: "none", imageOrientation: "none" });
      } else if (filter === N("FlateDecode") && d.lookup(N("BitsPerComponent"))?.asNumber() === 8) {
        let parms = d.lookup(N("DecodeParms"));
        if (parms instanceof PDFArray) parms = parms.lookup(0);
        const pred = parms instanceof PDFDict ? (parms.lookup(N("Predictor"))?.asNumber() ?? 1) : 1;
        if (pred > 1 && pred < 10) continue;
        let raw = await inflate(obj.contents);
        if (pred >= 10) raw = undoPng(raw, w, h, n);
        if (raw.length < w * h * n) continue;
        const px = new ImageData(w, h);
        for (let i = 0; i < w * h; i++) {
          for (let c = 0; c < 3; c++) px.data[i * 4 + c] = raw[i * n + (n === 3 ? c : 0)];
          px.data[i * 4 + 3] = 255;
        }
        bmp = await createImageBitmap(px);
      } else continue;
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
      const x = c.getContext("2d");
      x.imageSmoothingQuality = "high";
      x.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      const jpg = new Uint8Array(await (await c.convertToBlob({ type: "image/jpeg", quality })).arrayBuffer());
      if (jpg.length > obj.contents.length * 0.92) continue;
      const nd = d.clone(ctx);
      nd.set(N("Filter"), N("DCTDecode"));
      nd.delete(N("DecodeParms"));
      nd.set(N("Width"), PDFNumber.of(c.width));
      nd.set(N("Height"), PDFNumber.of(c.height));
      nd.set(N("BitsPerComponent"), PDFNumber.of(8));
      nd.set(N("Length"), PDFNumber.of(jpg.length));
      if (n === 1) nd.set(N("ColorSpace"), N("DeviceRGB"));
      ctx.assign(ref, PDFRawStream.of(nd, jpg));
    } catch { /* leave a picture we cannot read exactly as it was */ }
  }
  return new Blob([await doc.save({ useObjectStreams: true })], { type: "application/pdf" });
}
