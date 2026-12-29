import {
  TYPES, convert, cover, crop, cutOut, cutSubject, draw, encode, findFace, findSubject, fitUnder, openPicture, productPhoto, readWords, sheet, withDpi,
} from "./image.js";
import { DOCS, behindProblem, firstCut, fitHair, headOf, keepInside, lookBehind } from "./idphoto.js";

const $ = (id) => document.getElementById(id);
const t = (k, v) => chrome.i18n.getMessage(k, v == null ? undefined : [String(v)]) || k;
const SITE = "https://toolt.sdxrnx.xyz/tools/";

const lang = t("save") && chrome.i18n.getMessage("@@ui_locale").slice(0, 2);
document.documentElement.lang = ["fr", "ar"].includes(lang) ? lang : "en";
document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
for (const el of document.querySelectorAll("[data-label]")) el.setAttribute("aria-label", t(el.dataset.label));
$("open").textContent = t("open");
$("tabs").setAttribute("aria-label", t("tools"));

// Each part keeps its own reading direction, so a number never drifts away from its unit in Arabic.
const part = (s) => `\u2068${s}\u2069`;
const list = (...a) => a.map(part).join(lang === "ar" ? "، " : ", ");
const num = (n) => (lang === "fr" ? n.replace(".", ",") : n);
const size = (n) =>
  part(n < 1000 ? `${n} ${t("b")}` : n < 999500 ? `${Math.round(n / 1000)} ${t("kb")}` : `${num((n / 1e6).toFixed(n < 1e7 ? 1 : 0))} ${t("mb")}`);

// ---------- what is open ----------
let file = null; // { kind, blob, name, type, pic | pdf, cut, face, boxes }
let op = "save";
let result = null; // { blob, name, view?, text? }
let turn = 0; // newer work cancels older work
let shown = null;
const opt = {
  format: "jpg", limit: "any", other: "300", behind: "none", colour: "#3ec25f",
  w: 0, h: 0, level: "light", pages: "", pagesAs: "jpg", doc: "dz", idAs: "one", idBehind: "keep",
};
chrome.storage.local.get("doc").then((s) => { if (DOCS[s.doc]) opt.doc = s.doc; });
let logo = null; // the shop's own logo, kept on this computer

const TABS = {
  image: [["save", "t_save"], ["bg", "t_bg"], ["id", "t_id"], ["text", "t_text"], ["hide", "t_hide"]],
  pdf: [["pdfsmall", "t_small"], ["pictures", "t_pictures"], ["pages", "t_pages"], ["text", "t_text"]],
};
const MORE = { save: "image-convert", bg: "remove-bg", pictures: "pdf-to-images", pages: "pdf-split" };

function screen(name) {
  for (const id of ["empty", "ask", "work"]) $(id).hidden = id !== name;
  $("foot").hidden = name !== "work";
}
function busy(text) {
  $("busy").hidden = !text;
  if (text) $("busy").lastElementChild.textContent = text;
  $("foot").setAttribute("aria-busy", String(!!text));
}
function note(text, bad = false, link) {
  $("note").hidden = !text;
  $("note").className = bad ? "bad" : "";
  $("note").textContent = text || "";
  if (link) {
    const a = Object.assign(document.createElement("a"), { href: link[1], target: "_blank", textContent: link[0] });
    $("note").append(a);
  }
}
/** Show only the layer a tool needs on top of the picture. */
function stageFor(what) {
  $("compare").hidden = what !== "compare";
  $("marks").toggleAttribute("hidden", what !== "words");
  $("boxes").hidden = what !== "hide";
  $("cut").hidden = what !== "id";
  $("view").hidden = what === "id";
}
function view(blobOrUrl) {
  if (shown) URL.revokeObjectURL(shown);
  shown = null;
  if (blobOrUrl instanceof Blob) blobOrUrl = shown = URL.createObjectURL(blobOrUrl);
  $("view").src = blobOrUrl;
}
const fail = (e) => {
  const k = `e_${e?.message}`;
  if (!chrome.i18n.getMessage(k)) console.error("[To_olT]", e);
  busy();
  note(chrome.i18n.getMessage(k) || t("e_any"), true);
};

// ---------- opening ----------
const base = (n) => n.replace(/\.[a-z0-9]{2,5}$/i, "");
function nameFrom(url, kind) {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() || "");
    const clean = base(last).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 80);
    if (clean && !/^(data|blob):/.test(url)) return clean;
  } catch { /* odd address */ }
  return kind === "pdf" ? "document" : "picture";
}

/** Clear the last file away and show that a new one is coming. */
function fresh(name) {
  clearTimeout(timer);
  screen("work");
  if (file?.pic) URL.revokeObjectURL(file.pic.url);
  file?.pdf?.doc.loadingTask?.destroy?.();
  file = result = null;
  paintResult();
  note();
  busy(t("loading"));
  stageFor("");
  $("stage").classList.remove("clear");
  $("tabs").replaceChildren();
  $("opts").replaceChildren();
  $("view").removeAttribute("src");
  $("view").alt = "";
  $("fname").textContent = name;
  $("fmeta").textContent = "";
}

async function show(blob, name, action, tabId) {
  const mine = ++turn;
  fresh(name);
  const head = new TextDecoder("latin1").decode(await blob.slice(0, 1024).arrayBuffer());
  const kind = head.includes("%PDF-") ? "pdf" : "image";
  try {
    if (kind === "pdf") {
      const m = await import("./pdf.js");
      const pdf = await m.openPdf(blob);
      const signed = await m.isSigned(pdf).catch(() => false);
      const cover = await m.pageToCanvas(pdf, 1, 1.4);
      if (mine !== turn) return;
      file = { kind, blob, name, tabId, m, pdf, signed, cover: await new Promise((r) => cover.toBlob(r)) };
      $("fmeta").textContent = list(pdf.pages === 1 ? t("page_1") : t("pages_n", pdf.pages), size(blob.size));
      op = TABS.pdf.some(([id]) => id === action) ? action : "pdfsmall";
      opt.pages = "";
    } else {
      if (action === "pdfsmall" || action === "pictures" || action === "pages") throw new Error("notpdf");
      const pic = await openPicture(blob);
      if (mine !== turn) return;
      const type = blob.type.replace("image/", "").replace("jpeg", "jpg").replace(/\+.*/, "");
      const moving = head.startsWith("GIF8") && (await blob.text()).includes("NETSCAPE") || /^RIFF.{4}WEBPVP8X/s.test(head) && head.includes("ANIM");
      file = { kind, blob, name, tabId, pic, type: type || "", moving };
      $("fmeta").textContent = list(`${(type || "").toUpperCase()} ${pic.w} × ${pic.h}`.trim(), size(blob.size));
      op = { bg: "bg", text: "text" }[action] || "save";
      const known = ["jpg", "png", "webp"].includes(type) ? type : pic.alpha ? "png" : "jpg";
      opt.format = action === "jpg" ? "jpg" : action === "small" ? (pic.alpha ? "webp" : type === "webp" ? "webp" : "jpg") : known;
      opt.limit = action === "small" ? "200" : "any";
      opt.w = pic.w; opt.h = pic.h;
      opt.idBehind = "keep";
      file.boxes = [];
      // The ID photo tab only shows up when there is somebody to photograph.
      const f = file;
      findFace(pic).then((face) => { if (face && file === f) { f.face = face; tabs(); } }).catch(() => {});
    }
  } catch (e) {
    if (mine === turn) fail(e);
    return;
  }
  document.body.className = kind;
  tabs();
  options();
  await run(action === "jpg" ? "save" : action === "text" ? "copy" : "");
}

const toBlob = async (dataUrl) => (await fetch(dataUrl)).blob();

/** Read the file from inside the page it is on. Works for pictures the page made itself and for its own files. */
async function fromPage(url, tabId) {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId },
    args: [url],
    func: async (u) => {
      const b = await (await fetch(u, { credentials: "include" })).blob();
      if (b.size > 4e7) return null;
      return new Promise((ok) => {
        const f = new FileReader();
        f.onload = () => ok(f.result);
        f.readAsDataURL(b);
      });
    },
  });
  return r?.result ? toBlob(r.result) : null;
}

async function get(job) {
  const mine = ++turn;
  const { url, tabId } = job;
  const name = nameFrom(url, job.kind);
  fresh(name);
  let blob = null, blocked = false;
  const right = (b) => b && b.size && !(job.kind === "image" && /^text\/html/.test(b.type));
  if (/^data:/.test(url)) blob = await toBlob(url).catch(() => null);
  else {
    if (!/^blob:/.test(url))
      blob = await fetch(url, { credentials: "include" }).then((r) => (r.ok ? r.blob() : null)).catch(() => ((blocked = true), null));
    if (!right(blob) && tabId) {
      const b = await fromPage(url, tabId).catch(() => null);
      if (right(b)) blob = b;
    }
  }
  if (mine !== turn) return;
  if (right(blob)) return show(blob, name, job.action, tabId);
  if (blocked && /^https?:/.test(url)) {
    const { origin, hostname } = new URL(url);
    if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) {
      busy();
      $("ask-h").textContent = t("allow_h", hostname);
      const ask = async (origins) => { if (await chrome.permissions.request({ origins })) get(job); };
      $("ask-one").onclick = () => ask([`${new URL(url).protocol}//${hostname}/*`]);
      $("ask-all").onclick = () => ask(["http://*/*", "https://*/*"]);
      return screen("ask");
    }
  }
  fail(new Error("get"));
}

let last = 0;
function take(job) {
  if (!job || job.at <= last) return;
  last = job.at;
  if (job.kind !== "none") get(job);
  chrome.storage.session.remove("job");
}

// ---------- options ----------
function tabs() {
  $("tabs").replaceChildren(
    ...TABS[file.kind].filter(([id]) => id !== "id" || file.face).map(([id, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.role = "tab";
      b.textContent = t(label);
      b.ariaSelected = String(id === op);
      b.tabIndex = id === op ? 0 : -1;
      b.onclick = () => { op = id; tabs(); options(); run(); };
      return b;
    }),
  );
}
$("tabs").onkeydown = (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step || !file) return;
  const list = [...$("tabs").children];
  const i = list.indexOf(document.activeElement) + (document.documentElement.dir === "rtl" ? -step : step);
  const next = (i + list.length) % list.length;
  list[next].click();
  $("tabs").children[next].focus();
};

let timer;
const later = () => { clearTimeout(timer); timer = setTimeout(run, 450); };

function choices(label, key, items, after = run) {
  const f = document.createElement("fieldset");
  const l = document.createElement("legend");
  l.textContent = label;
  const row = document.createElement("div");
  row.className = "row";
  for (const [value, text] of items) {
    const lab = document.createElement("label");
    const inp = Object.assign(document.createElement("input"), { type: "radio", name: key, value, checked: opt[key] === value });
    inp.onchange = () => { opt[key] = value; after(); };
    lab.append(inp, Object.assign(document.createElement("span"), { textContent: text }));
    row.append(lab);
  }
  f.append(l, row);
  return f;
}
function field(label, props, onInput) {
  const l = document.createElement("label");
  l.className = "field";
  const i = Object.assign(document.createElement("input"), props);
  i.oninput = () => onInput(i.value, i);
  l.append(Object.assign(document.createElement("span"), { textContent: label }), i);
  return l;
}

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const button = (text, onclick) => el("button", { type: "button", className: "plain", textContent: text, onclick });

function options() {
  const o = $("opts");
  const redo = () => { options(); run(); };
  const pages = () => field(t("whichpages"), { type: "text", value: opt.pages, placeholder: t("pagehint"), inputMode: "text" }, (v) => { opt.pages = v; later(); });
  const parts = {
    save: () => {
      const out = [choices(t("format"), "format", [["jpg", "JPG"], ["png", "PNG"], ["webp", "WebP"], ["pdf", "PDF"]], redo)];
      if (["jpg", "webp"].includes(opt.format)) {
        const a = choices(t("target"), "limit", [["any", t("any")], ["100", `100 ${t("kb")}`], ["200", `200 ${t("kb")}`], ["500", `500 ${t("kb")}`], ["other", t("other")]], redo);
        if (opt.limit === "other")
          a.append(el("label", { className: "other" }, el("input", { type: "number", min: 5, max: 50000, value: opt.other, oninput: (e) => { opt.other = e.target.value; later(); } }), t("kb")));
        out.push(a);
      }
      const { w, h } = file.pic, max = 10000, num = (v) => Math.min(max, Math.max(1, Math.round(+v) || 0));
      const wf = field(t("width"), { type: "number", min: 1, max, value: opt.w }, (v) => { opt.w = num(v); opt.h = num((opt.w * h) / w); hf.lastChild.value = opt.h; later(); });
      const hf = field(t("height"), { type: "number", min: 1, max, value: opt.h }, (v) => { opt.h = num(v); opt.w = num((opt.h * w) / h); wf.lastChild.value = opt.w; later(); });
      out.push(el("div", { className: "pair" }, wf, hf));
      return out;
    },
    bg: () => {
      const a = choices(t("behind"), "behind", [["none", t("nothing")], ["white", t("white")], ["colour", t("colour")], ["product", t("product")]], redo);
      if (opt.behind === "colour")
        a.append(el("div", { className: "other" }, el("input", { type: "color", value: opt.colour, ariaLabel: t("colour"), oninput: (e) => { opt.colour = e.target.value; later(); } })));
      if (opt.behind === "product") {
        const pick = el("input", { type: "file", accept: "image/*", hidden: true, onchange: async () => { if (pick.files[0]) { await keepLogo(pick.files[0]); redo(); } } });
        a.append(el("p", { className: "soft hint", textContent: t("producthint") }), el("div", { className: "row acts2" }, pick, button(t(logo ? "logochange" : "logoadd"), () => pick.click()),
          ...(logo ? [button(t("logoremove"), () => { logo = null; chrome.storage.local.remove("logo"); redo(); })] : [])));
      }
      return [a];
    },
    id: () => {
      const s = el("select", { onchange: () => { opt.doc = s.value; chrome.storage.local.set({ doc: s.value }); file.r = null; opt.idBehind = "keep"; if (!DOCS[s.value].px || opt.idAs === "one") redo(); else { opt.idAs = "one"; redo(); } } },
        ...Object.keys(DOCS).map((k) => el("option", { value: k, textContent: t(`doc_${k}`), selected: k === opt.doc })));
      const zoom = el("input", { type: "range", min: 0, max: 100, id: "zoom", oninput: () => zoomTo(zoom.value / 100) });
      const out = [
        el("label", { className: "field" }, el("span", { textContent: t("photofor") }), s),
        el("label", { className: "field zoom" }, el("span", { textContent: t("zoom") }), zoom),
      ];
      if (opt.doc === "other") out.push(choices(t("behind"), "idBehind", [["keep", t("asitis")], ["#ffffff", t("white")], ["#d9dde3", t("grey")], ["#cfe3f5", t("blue")]], run));
      if (!DOCS[opt.doc].px) out.push(choices(t("t_save"), "idAs", [["one", t("onephoto")], ["sheet", t("sheet")]], run));
      out.push(el("ul", { id: "checks" }));
      return out;
    },
    hide: () => [
      el("div", {}, el("h2", { textContent: t("hide_h") }), el("p", { className: "soft", textContent: t("hide_p") })),
      el("div", { className: "row acts2" }, button(t("undo"), () => { file.boxes.pop(); paintBoxes(); run(); }), button(t("clear"), () => { file.boxes = []; paintBoxes(); run(); })),
    ],
    pdfsmall: () => [choices(t("strength"), "level", [["light", t("light")], ["medium", t("medium")], ["strong", t("strong")]])],
    pictures: () => [choices(t("saveas"), "pagesAs", [["jpg", "JPG"], ["png", "PNG"]]), pages()],
    pages: () => [pages()],
    text: () => {
      const box = el("textarea", { id: "words", rows: 7, spellcheck: false, disabled: true, oninput: () => { if (result) { result.text = box.value; result.blob = textBlob(box.value); paintResult(); } } });
      const area = el("label", { className: "field" }, el("span", { textContent: t("fixtext") }), box);
      return file.kind === "pdf" && file.pdf.pages > 1 ? [pages(), area] : [area];
    },
  };
  o.replaceChildren(...parts[op]());
  $("more").href = MORE[op] ? SITE + MORE[op] : "https://toolt.sdxrnx.xyz/";
}

// ---------- logo ----------
async function keepLogo(blob) {
  try {
    const p = await openPicture(blob);
    const k = Math.min(1, 1200 / Math.max(p.w, p.h));
    const small = await encode(draw(p.img, p.w, p.h, p.w * k, p.h * k), "png");
    URL.revokeObjectURL(p.url);
    logo = await createImageBitmap(small);
    const reader = new FileReader();
    reader.onload = () => chrome.storage.local.set({ logo: reader.result }).catch(() => {});
    reader.readAsDataURL(small);
  } catch (e) { fail(e); }
}
chrome.storage.local.get("logo").then(async (s) => { if (s.logo) logo = await createImageBitmap(await toBlob(s.logo)); }).catch(() => {});

// ---------- ID photo ----------
const doc = () => DOCS[opt.doc];
const idFree = () => opt.idBehind !== "keep"; // only then may the frame leave the picture
const biggest = () => {
  const { w, h } = file.pic, [a, b] = doc().mm;
  return idFree() ? h * 1.3 : Math.min(h, (w * b) / a);
};
const smallest = () => Math.min(biggest(), (headOf(file.face).size / 42) * doc().mm[1]);
function zoomTo(z) {
  const r = file.r, h = biggest() * (smallest() / biggest()) ** z;
  const head = headOf(file.face), k = h / r.h;
  // Grow and shrink around the head, so it stays where it was put.
  file.r = keepInside(file.pic, doc(), idFree(), { h, cx: r.x + r.w / 2, top: head.crown - (head.crown - r.y) * k });
  paintCut();
  later();
}
function paintCut() {
  const r = file.r, c = $("cut"), d = doc(), k = devicePixelRatio || 1;
  const H = $("stage").clientHeight - 24, W = (H * d.mm[0]) / d.mm[1];
  c.style.width = `${W}px`;
  c.style.height = `${H}px`;
  c.width = Math.round(W * k);
  c.height = Math.round(H * k);
  const x = c.getContext("2d");
  x.fillStyle = idFree() ? opt.idBehind : "#fff";
  x.fillRect(0, 0, c.width, c.height);
  const s = c.width / r.w;
  x.imageSmoothingQuality = "high";
  x.drawImage(idFree() && file.cut ? file.cut : file.pic.img, -r.x * s, -r.y * s, file.pic.w * s, file.pic.h * s);
  const z = $("zoom");
  if (z && document.activeElement !== z) z.value = 100 * (Math.log(r.h / biggest()) / Math.log(smallest() / biggest()) || 0);
}
{
  const c = $("cut");
  let from = null;
  const move = (dx, dy) => {
    const r = file.r, k = r.w / c.clientWidth;
    file.r = keepInside(file.pic, doc(), idFree(), { h: r.h, cx: r.x + r.w / 2 - dx * k, top: r.y - dy * k });
    paintCut();
    later();
  };
  c.onpointerdown = (e) => { from = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); };
  c.onpointermove = (e) => { if (from && file?.r) { move(e.clientX - from[0], e.clientY - from[1]); from = [e.clientX, e.clientY]; } };
  c.onpointerup = c.onpointercancel = () => { from = null; };
  c.onkeydown = (e) => {
    const d = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, -3], ArrowDown: [0, 3] }[e.key];
    if (d && file?.r) { e.preventDefault(); move(...d); }
  };
}
/** Say what is right and what is not, in the order a clerk would look. */
function idChecks(photo) {
  const d = doc(), r = file.r, head = headOf(file.face), mm = d.mm[1] / r.h, size = head.size * mm;
  const list = [["ok", t(d.px ? "c_px" : "c_size", d.px ? `${photo.width} × ${photo.height}` : `${d.mm[0]} × ${d.mm[1]}`)]];
  if (d.head) {
    const range = `${d.head[0]}–${d.head[1]}`;
    if (size < d.head[0] - 0.5) list.push(["bad", t("c_headsmall", range)]);
    else if (size > d.head[1] + 0.5) list.push(["bad", t(r.h >= biggest() - 1 ? "c_headclose" : "c_headbig", range)]);
    else list.push(["ok", t("c_head", Math.round(size))]);
  }
  if ((head.crown - r.y) * mm < 1.2) list.push(["bad", t("c_top")]);
  if (head.side > 0.16 && d.head) list.push(["bad", t("c_side")]);
  if (Math.abs(head.tilt) > 6) list.push(["bad", t("c_tilt")]);
  if (r.w / d.mm[0] * 25.4 < 240 && !d.px) list.push(["bad", t("c_small")]);
  if (d.px && r.w < d.px[0] - 1) list.push(["bad", t("c_small")]);
  if (d.ground) {
    const why = behindProblem(d, lookBehind(crop(file.pic, r), file.mask, r, file.pic));
    list.push(why ? ["bad", `${t(`b_${why}`)} ${t("b_fix")}`] : ["ok", t(d.ground === "white" ? "b_white" : "b_light")]);
    list.push(["see", t("c_you")]);
  }
  $("checks").replaceChildren(...list.map(([kind, text]) => el("li", { className: kind, textContent: text })));
}

// ---------- hiding ----------
function paintBoxes(now) {
  const all = now ? [...file.boxes, now] : file.boxes;
  $("boxes").replaceChildren(...all.map((b) => {
    const d = el("i");
    d.style.cssText = `left:${b.x * 100}%;top:${b.y * 100}%;width:${b.w * 100}%;height:${b.h * 100}%`;
    return d;
  }));
}
{
  const layer = $("boxes");
  let from = null, now = null;
  const at = (e) => {
    const r = layer.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  layer.onpointerdown = (e) => { e.preventDefault(); from = at(e); layer.setPointerCapture(e.pointerId); };
  layer.onpointermove = (e) => {
    if (!from) return;
    const [x, y] = at(e);
    now = { x: Math.min(x, from[0]), y: Math.min(y, from[1]), w: Math.abs(x - from[0]), h: Math.abs(y - from[1]) };
    paintBoxes(now);
  };
  layer.onpointerup = () => {
    if (now && now.w > 0.004 && now.h > 0.004) file.boxes.push(now);
    from = now = null;
    paintBoxes();
    run();
  };
  layer.onpointercancel = () => { from = now = null; paintBoxes(); };
  // Without a mouse: Enter adds a box, arrows move it, Shift with arrows changes its size.
  layer.onkeydown = (e) => {
    if (e.key === "Enter") file.boxes.push({ x: 0.35, y: 0.45, w: 0.3, h: 0.1 });
    else if (["Backspace", "Delete"].includes(e.key)) file.boxes.pop();
    else {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], b = file.boxes.at(-1);
      if (!d || !b) return;
      if (e.shiftKey) { b.w = Math.min(1 - b.x, Math.max(0.01, b.w + d[0] * 0.01)); b.h = Math.min(1 - b.y, Math.max(0.01, b.h + d[1] * 0.01)); }
      else { b.x = Math.min(1 - b.w, Math.max(0, b.x + d[0] * 0.01)); b.y = Math.min(1 - b.h, Math.max(0, b.y + d[1] * 0.01)); }
    }
    e.preventDefault();
    paintBoxes();
    later();
  };
}

// ---------- words ----------
const textBlob = (s) => new Blob(["\ufeff" + s], { type: "text/plain;charset=utf-8" });
function paintMarks(lines, w, h) {
  const svg = $("marks");
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.replaceChildren(...lines.map((l) => {
    const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    for (const [k, v] of Object.entries({ x: l.cx - l.w / 2, y: l.cy - l.h / 2, width: l.w, height: l.h, transform: `rotate(${(l.t * 180) / Math.PI} ${l.cx} ${l.cy})` })) r.setAttribute(k, v);
    return r;
  }));
}
async function copyText(text, tabId) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* the page still has the keyboard, so ask it instead */ }
  if (!tabId) return false;
  return chrome.scripting.executeScript({
    target: { tabId }, args: [text],
    func: async (s) => { try { await navigator.clipboard.writeText(s); return true; } catch { return false; } },
  }).then(([r]) => !!r?.result).catch(() => false);
}

// ---------- doing the work ----------
const subjectOf = async (f) => {
  if (!f.cut) {
    busy(t("cutting"));
    f.mask ??= await findSubject(f.pic);
    f.cut = cutSubject(f.pic, f.mask);
  }
  return f.cut;
};
const canvasBlob = (c, type, q) => new Promise((ok) => c.toBlob(ok, type, q));

const jobs = {
  async save() {
    const { pic } = file, ext = opt.format, name = `${file.name}.${ext}`;
    const whole = opt.w === pic.w && opt.h === pic.h;
    const limit = ["jpg", "webp"].includes(ext) && opt.limit !== "any" ? (opt.limit === "other" ? Math.max(5, +opt.other || 0) : +opt.limit) * 1000 : 0;
    if (whole && file.type === ext && (!limit || file.blob.size <= limit)) return { blob: file.blob, name, view: file.blob, note: t(limit ? "already" : "same") };
    const moving = file.moving && t("moving");
    if (limit) {
      const r = await fitUnder(pic, limit, ext, opt.w, opt.h);
      return { blob: r.blob, view: r.blob, name: `${file.name}-small.${ext}`, note: r.w < opt.w ? t("shrunk", `${r.w} × ${r.h}`) : moving };
    }
    const blob = await convert(pic, ext, opt.w, opt.h);
    return { blob, view: ext === "pdf" ? null : blob, name: whole ? name : `${file.name}-${opt.w}x${opt.h}.${ext}`, note: moving };
  },
  async bg() {
    const f = file, cut = await subjectOf(f);
    if (opt.behind === "product") {
      const blob = await productPhoto(cut, logo);
      return { blob, view: blob, layer: "compare", name: `${f.name}-product.jpg` };
    }
    const fill = { none: null, white: "#fff", colour: opt.colour }[opt.behind];
    const blob = await cutOut(cut, fill);
    return { blob, view: blob, clear: !fill, layer: "compare", name: `${f.name}-no-background.${fill ? "jpg" : "png"}` };
  },
  async id(_, stop) {
    const f = file, d = doc();
    stageFor("id");
    const head = headOf(f.face), fresh = !f.r;
    f.r = fresh ? firstCut(f.pic, head, d, idFree()) : keepInside(f.pic, d, idFree(), { h: f.r.h, cx: f.r.x + f.r.w / 2, top: f.r.y });
    paintCut();
    if (!f.mask) busy(t("checking"));
    f.mask ??= await findSubject(f.pic);
    if (idFree()) await subjectOf(f);
    if (stop()) return;
    if (fresh) f.r = fitHair(f.pic, f.r, head, d, f.mask, idFree());
    paintCut();
    const side = d.px && (f.r.w > d.px[1] ? d.px[1] : f.r.w < d.px[0] ? d.px[0] : Math.floor(f.r.w));
    const photo = crop(f.pic, f.r, idFree() ? opt.idBehind : null, idFree() ? f.cut : f.pic.img, side);
    idChecks(photo);
    const dpi = (photo.width / d.mm[0]) * 25.4;
    if (d.limit) {
      const r = await fitUnder({ img: photo, w: photo.width, h: photo.height }, d.limit, "jpg");
      return { blob: r.blob, layer: "id", name: `${f.name}-photo.jpg` };
    }
    if (opt.idAs === "sheet") {
      const at = Math.min(600, Math.max(300, dpi)), s = sheet(photo, d.mm, at);
      return { blob: await withDpi(await encode(s.canvas, "jpg"), at), layer: "id", name: `${f.name}-print-10x15.jpg`, note: t("sheetnote", s.count) };
    }
    return { blob: await withDpi(await encode(photo, "jpg"), dpi), layer: "id", name: `${f.name}-photo.jpg` };
  },
  async hide() {
    stageFor("hide");
    paintBoxes();
    if (!file.boxes.length) return { none: true, layer: "hide", view: file.blob };
    const ext = file.type === "png" || file.type === "webp" ? file.type : file.pic.alpha ? "png" : "jpg";
    return { blob: await cover(file.pic, file.boxes, ext), view: file.blob, layer: "hide", name: `${file.name}-hidden.${ext}` };
  },
  async text(list, stop) {
    let text = "", lines = [];
    if (file.kind === "image") {
      busy(t("reading"));
      ({ text, lines } = await readWords(file.pic));
      paintMarks(lines, file.pic.w, file.pic.h);
    } else {
      const parts = [];
      for (const n of list) {
        if (stop()) return;
        let s = await file.m.readText(file.pdf, [n]);
        if (s.replace(/\s/g, "").length < 2) {
          // A scanned page: read it like a picture.
          busy(list.length > 1 ? `${t("reading")} ${parts.length + 1}/${list.length}` : t("reading"));
          const c = await file.m.pageToCanvas(file.pdf, n, 200 / 72);
          s = (await readWords({ img: c, w: c.width, h: c.height })).text;
        }
        parts.push(s);
      }
      text = parts.join("\n\n").trim();
    }
    if (text.replace(/\s/g, "").length < 2) throw new Error("notext");
    return { blob: textBlob(text), text, layer: "words", view: file.kind === "image" ? file.blob : null, name: `${file.name}.txt` };
  },
  async pdfsmall() {
    const blob = await file.m.shrink(file.pdf, opt.level);
    if (blob.size >= file.blob.size * 0.98) return { blob: file.blob, name: `${file.name}.pdf`, note: t("nogain") };
    return { blob, name: `${file.name}-small.pdf`, note: file.signed && t("signed") };
  },
  async pages(list) {
    const blob = await file.m.keepPages(file.pdf, list);
    return { blob, page: list[0], name: `${file.name}-pages.pdf`, note: file.signed && t("signed") };
  },
  async pictures(list, stop) {
    const made = [];
    for (const n of list) {
      if (stop()) return;
      busy(`${t("working")} ${made.length + 1}/${list.length}`);
      const c = await file.m.pageToCanvas(file.pdf, n, 200 / 72);
      made.push([n, await canvasBlob(c, TYPES[opt.pagesAs], list.length > 40 ? 0.95 : 1)]);
    }
    if (made.length === 1) return { blob: made[0][1], page: list[0], name: `${file.name}-${made[0][0]}.${opt.pagesAs}` };
    const { zipSync } = await import("fflate");
    const pad = String(file.pdf.pages).length;
    const all = {};
    for (const [n, b] of made) all[`${file.name}-${String(n).padStart(pad, "0")}.${opt.pagesAs}`] = [new Uint8Array(await b.arrayBuffer()), { level: 0 }];
    return { blob: new Blob([zipSync(all)], { type: "application/zip" }), page: list[0], name: `${file.name}.zip` };
  },
};

async function run(then = "") {
  clearTimeout(timer);
  if (!file) return;
  const mine = ++turn;
  const f = file;
  result = null;
  $("save").disabled = $("copy").disabled = true;
  note();
  let chosen;
  if (f.kind === "pdf" && ["pictures", "pages", "text"].includes(op)) {
    chosen = f.m.parsePages(opt.pages, f.pdf.pages);
    if (!chosen) {
      busy();
      paintResult();
      return note(t("e_pages", f.pdf.pages), true);
    }
  }
  const slow = setTimeout(() => mine === turn && $("busy").hidden && busy(t("working")), 250);
  try {
    const r = await jobs[op](chosen, () => mine !== turn);
    if (mine !== turn || !r) return;
    busy();
    result = r.none ? null : r;
    const words = $("words");
    if (r.text != null && words) { words.value = r.text; words.disabled = false; }
    $("stage").classList.toggle("clear", !!r.clear || (f.kind === "image" && f.pic.alpha && !/jpg$/.test(r.name || "")));
    if (f.kind === "pdf") {
      const page = r.page && r.page !== 1 ? await f.m.pageToCanvas(f.pdf, r.page, 1.4).then((c) => canvasBlob(c)) : f.cover;
      if (mine !== turn) return;
      view(page);
      stageFor("");
    } else {
      view(r.view || f.blob);
      stageFor(r.layer || "");
    }
    paintResult();
    if (r.note) note(r.note);
    if (then === "save") save();
    if (then === "copy" && (await copyText(r.text, f.tabId)) && mine === turn) note(t("textcopied"));
  } catch (e) {
    if (mine !== turn) return;
    view(f.cover || f.blob);
    $("stage").classList.toggle("clear", !!f.pic?.alpha);
    stageFor(op === "id" ? "id" : "");
    paintResult();
    fail(e);
  } finally {
    clearTimeout(slow);
  }
}

function paintResult() {
  const r = result, words = op === "text";
  $("save").disabled = $("copy").disabled = !r;
  $("foot").hidden = !r && !file;
  $("save").textContent = t("save", r ? r.name.split(".").pop().toUpperCase() : "").trim();
  $("copy").textContent = t("copy");
  $("copy").hidden = !r || !(words || r.blob.type.startsWith("image/")) || op === "id";
  // Copying is what people came for with text, so that button leads there.
  $("copy").className = words ? "go" : "plain";
  $("save").className = words ? "plain" : "go";
  document.querySelector(".acts").classList.toggle("swap", words);
  const before = file?.blob.size || 1;
  const fair = r && !words && op !== "id" && op !== "hide" && r.blob.type !== "application/zip";
  $("bar").hidden = !fair || op === "bg";
  $("bar").firstElementChild.style.width = fair ? `${Math.max(1, Math.min(100, (r.blob.size / before) * 100))}%` : "100%";
  $("sizes").hidden = words || !r || op === "id";
  $("newsize").textContent = r ? size(r.blob.size) : "";
  $("oldsize").textContent = fair && r.blob !== file.blob ? t("was", size(before)) : "";
  const pct = fair && op !== "bg" ? Math.round((1 - r.blob.size / before) * 100) : 0;
  $("gain").textContent = pct >= 1 ? `\u2066−${pct}%\u2069` : "";
}

function save() {
  if (!result) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(result.blob);
  a.download = result.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  note(t("saved"));
}
$("save").onclick = save;
$("copy").onclick = async () => {
  const r = result;
  try {
    if (r.text != null) await navigator.clipboard.writeText(r.text);
    else {
      const bmp = await createImageBitmap(r.blob);
      const png = r.blob.type === "image/png" ? r.blob : await encode(draw(bmp, bmp.width, bmp.height, bmp.width, bmp.height), "png");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    }
    $("copy").textContent = t("copied");
    setTimeout(() => ($("copy").textContent = t("copy")), 1600);
  } catch (e) { fail(e); }
};

// ---------- original on hold ----------
const hold = (on) => () => {
  if (result?.layer !== "compare") return;
  $("view").src = on ? file.pic.url : shown;
  $("stage").classList.toggle("clear", !on && !!result.clear);
};
$("compare").onpointerdown = hold(true);
for (const e of ["pointerup", "pointerleave", "pointercancel", "blur"]) $("compare").addEventListener(e, hold(false));
$("compare").onkeydown = (e) => [" ", "Enter"].includes(e.key) && hold(true)();
$("compare").onkeyup = hold(false);
addEventListener("resize", () => { if (op === "id" && file?.r) paintCut(); });

// ---------- your own files ----------
const own = (f) => f && show(f, base(f.name || "picture"));
$("open").onclick = () => $("picker").click();
$("picker").onchange = () => { own($("picker").files[0]); $("picker").value = ""; };
addEventListener("paste", (e) => own([...e.clipboardData.files][0]));
addEventListener("dragover", (e) => { e.preventDefault(); $("dropping").hidden = false; });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) $("dropping").hidden = true; });
addEventListener("drop", async (e) => {
  e.preventDefault();
  $("dropping").hidden = true;
  if (e.dataTransfer.files[0]) return own(e.dataTransfer.files[0]);
  const url = e.dataTransfer.getData("text/uri-list").split("\n")[0];
  if (/^https?:/.test(url)) get({ url, kind: /\.pdf($|[?#])/i.test(url) ? "pdf" : "image" });
});

screen("empty");
$("foot").hidden = true;
chrome.storage.session.onChanged.addListener((c) => take(c.job?.newValue));
chrome.storage.session.get("job").then(({ job }) => take(job));
