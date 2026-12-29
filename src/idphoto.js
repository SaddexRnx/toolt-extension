// Photo rules, each checked on an official page (December 2026). Sizes are in millimetres.
export const DOCS = {
  // Algerian ministry of foreign affairs: 35 x 45, face about 75%, plain white, no retouching
  // cglondon.mfa.gov.dz/consular-services/passport-photo-requirements
  dz: { mm: [35, 45], head: [32, 36], aim: 34, top: 4, ground: "white" },
  // france-visas.gouv.fr and service-public.gouv.fr/particuliers/vosdroits/F10619: white is refused
  fr: { mm: [35, 45], head: [32, 36], aim: 34, top: 4, ground: "light" },
  // travel.state.gov: 51 x 51, head 25 to 35, white or off-white, no edits
  us: { mm: [51, 51], head: [25, 35], aim: 31, top: 5.5, ground: "white" },
  // travel.state.gov digital image requirements: square, 600 to 1200 px, JPEG, 240 kB
  usweb: { mm: [51, 51], head: [25, 35], aim: 31, top: 5.5, ground: "white", px: [600, 1200], limit: 240000 },
  // Not an official document: a CV, a school or a work card. Here the background may be changed.
  other: { mm: [35, 45], head: null, aim: 31, top: 5, ground: null },
};

/** Where the head begins and ends. Hair does not count, so the crown is worked out from the eyes and mouth. */
export function headOf(face) {
  const [a, b, , c, d] = face.points;
  const eye = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], mouth = [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2];
  const gap = Math.hypot(mouth[0] - eye[0], mouth[1] - eye[1]);
  // The box ends at the chin, and the eyes sit about half way up the head. Two guesses are steadier than one.
  const chin = (face.y + face.h + (eye[1] + gap * 1.72)) / 2;
  const crown = eye[1] - (chin - eye[1]) * 1.02;
  const wide = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  // How far the nose sits from the middle of the eyes tells whether the face looks at the camera.
  const side = Math.abs(((face.points[2][0] - eye[0]) * (b[0] - a[0]) + (face.points[2][1] - eye[1]) * (b[1] - a[1])) / (wide * wide));
  return { side, wide, x: (eye[0] * 2 + mouth[0]) / 3, crown, chin, size: chin - crown, tilt: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI };
}

/** The first cut: head at the size and height the document wants, kept inside the picture. */
export function firstCut(p, head, doc, free) {
  return keepInside(p, doc, free, { h: (head.size / doc.aim) * doc.mm[1], cx: head.x, top: head.crown - (head.size / doc.aim) * doc.top });
}

/** Big hair rises above the crown. Move the frame up so none of it is cut off, while the chin still has room. */
export function fitHair(p, r, head, doc, mask, free) {
  const N = 512, x = new OffscreenCanvas(N, N).getContext("2d", { willReadFrequently: true });
  x.drawImage(mask, 0, 0, N, N);
  const from = Math.max(0, Math.floor(((head.x - head.wide * 1.3) / p.w) * N)), to = Math.min(N, Math.ceil(((head.x + head.wide * 1.3) / p.w) * N));
  if (to <= from) return r;
  const w = to - from, d = x.getImageData(from, 0, w, N).data;
  let row = 0;
  while (row < N) {
    let n = 0;
    for (let i = 0; i < w; i++) if (d[(row * w + i) * 4 + 3] > 128) n++;
    if (n > w * 0.12) break;
    row++;
  }
  const mm = r.h / doc.mm[1], hair = (row / N) * p.h;
  if (hair > head.crown || hair - r.y >= mm * 1.5) return r;
  const y = Math.max(hair - mm * 1.5, head.chin + mm * 3 - r.h);
  return keepInside(p, doc, free, { h: r.h, cx: r.x + r.w / 2, top: y });
}

export function keepInside(p, doc, free, { h, cx, top }) {
  const ratio = doc.mm[0] / doc.mm[1];
  if (!free) h = Math.min(h, p.h, p.w / ratio);
  h = Math.max(h, 60);
  const w = h * ratio;
  let x = cx - w / 2, y = top;
  if (!free) {
    x = Math.min(Math.max(0, x), p.w - w);
    y = Math.min(Math.max(0, y), p.h - h);
  } else y = Math.min(y, p.h - h); // never show a gap under the shoulders
  return { x, y, w, h };
}

/** Look at the background as it is: how bright, how colourful and how even. */
export function lookBehind(photo, mask, r, p) {
  const N = 160, H = Math.round((N * r.h) / r.w);
  const small = new OffscreenCanvas(N, H).getContext("2d", { willReadFrequently: true });
  small.drawImage(photo, 0, 0, N, H);
  const m = new OffscreenCanvas(N, H).getContext("2d", { willReadFrequently: true });
  m.drawImage(mask, (-r.x * N) / r.w, (-r.y * N) / r.w, (p.w * N) / r.w, (p.h * N) / r.w);
  const a = small.getImageData(0, 0, N, H).data, b = m.getImageData(0, 0, N, H).data;
  const v = [[], [], []];
  for (let i = 0; i < a.length; i += 4) if (b[i + 3] < 8) for (let c = 0; c < 3; c++) v[c].push(a[i + c]);
  const n = v[0].length;
  if (n < N * H * 0.04) return null;
  const mean = v.map((k) => k.reduce((x, y) => x + y, 0) / n);
  const light = mean[0] * 0.3 + mean[1] * 0.59 + mean[2] * 0.11;
  let spread = 0;
  for (let i = 0; i < n; i++) spread += (v[0][i] * 0.3 + v[1][i] * 0.59 + v[2][i] * 0.11 - light) ** 2;
  return { light, colour: Math.max(...mean) - Math.min(...mean), spread: Math.sqrt(spread / n) };
}

/** What is wrong with the background for this document, or "" when it looks right. */
export function behindProblem(doc, b) {
  if (!doc.ground || !b) return "";
  if (b.spread > 13) return "uneven";
  if (doc.ground === "white") return b.light < 222 || b.colour > 16 ? "notwhite" : "";
  if (b.light < 150) return "dark";
  return b.light > 238 && b.colour < 10 ? "iswhite" : "";
}
