import { TYPES, convert, cutOut, cutSubject, draw, encode, findSubject, fitUnder, openPicture } from "./image.js";

const $ = (id) => document.getElementById(id);
const t = (k, v) => chrome.i18n.getMessage(k, v == null ? undefined : [String(v)]) || k;
const SITE = "https://toolt.sdxrnx.xyz/tools/";

const lang = t("save") && chrome.i18n.getMessage("@@ui_locale").slice(0, 2);
document.documentElement.lang = ["fr", "ar"].includes(lang) ? lang : "en";
document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
$("open").textContent = t("open");
$("tabs").setAttribute("aria-label", t("tools"));

// Each part keeps its own reading direction, so a number never drifts away from its unit in Arabic.
const part = (s) => `\u2068${s}\u2069`;
const list = (...a) => a.map(part).join(lang === "ar" ? "، " : ", ");
const num = (n) => (lang === "fr" ? n.replace(".", ",") : n);
const size = (n) =>
  part(n < 1000 ? `${n} ${t("b")}` : n < 999500 ? `${Math.round(n / 1000)} ${t("kb")}` : `${num((n / 1e6).toFixed(n < 1e7 ? 1 : 0))} ${t("mb")}`);

// ---------- what is open ----------
let file = null; // { kind, blob, name, ext, pic | pdf, mask }
let op = "format";
let result = null; // { blob, name, view?, text? }
let turn = 0; // newer work cancels older work
let shown = null;
const opt = {
  format: "jpg", limit: "200", other: "300", smallAs: null, behind: "none", colour: "#3ec25f",
  w: 0, h: 0, level: "light", pages: "", pagesAs: "jpg",
};

const TABS = {
  image: [["format", "t_format"], ["small", "t_small"], ["bg", "t_bg"], ["size", "t_size"]],
  pdf: [["pdfsmall", "t_small"], ["pictures", "t_pictures"], ["pages", "t_pages"], ["text", "t_text"]],
};
const MORE = { format: "image-convert", small: "image-compress", bg: "remove-bg", size: "image-resize", pictures: "pdf-to-images", pages: "pdf-split", text: "pdf-to-text" };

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
  note(chrome.i18n.getMessage(k) || t("e_any"), true, e?.message === "notext" ? [t("readsite"), SITE + "ocr-pdf"] : null);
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
  $("compare").hidden = $("textview").hidden = true;
  $("stage").classList.remove("clear");
  $("tabs").replaceChildren();
  $("opts").replaceChildren();
  $("view").removeAttribute("src");
  $("view").alt = "";
  $("fname").textContent = name;
  $("fmeta").textContent = "";
}

async function show(blob, name, action) {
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
      file = { kind, blob, name, m, pdf, signed, cover: await new Promise((r) => cover.toBlob(r)) };
      $("fmeta").textContent = list(pdf.pages === 1 ? t("page_1") : t("pages_n", pdf.pages), size(blob.size));
      op = TABS.pdf.some(([id]) => id === action) ? action : "pdfsmall";
      opt.pages = "";
    } else {
      if (action?.startsWith("pdfs") || action === "pictures" || action === "pages" || action === "text") throw new Error("notpdf");
      const pic = await openPicture(blob);
      if (mine !== turn) return;
      const type = blob.type.replace("image/", "").replace("jpeg", "jpg").replace(/\+.*/, "");
      const moving = head.startsWith("GIF8") && (await blob.text()).includes("NETSCAPE") || /^RIFF.{4}WEBPVP8X/s.test(head) && head.includes("ANIM");
      file = { kind, blob, name, pic, type: type || "", moving };
      $("fmeta").textContent = list(`${(type || "").toUpperCase()} ${pic.w} × ${pic.h}`.trim(), size(blob.size));
      op = { bg: "bg", small: "small", size: "size" }[action] || "format";
      if (["jpg", "png", "webp", "pdf"].includes(action)) opt.format = action;
      else opt.format = type === "jpg" ? "png" : pic.alpha ? "png" : "jpg";
      opt.smallAs = pic.alpha ? "webp" : "jpg";
      opt.w = pic.w; opt.h = pic.h;
    }
  } catch (e) {
    if (mine === turn) fail(e);
    return;
  }
  document.body.className = kind;
  tabs();
  options();
  await run(["jpg", "png", "webp", "pdf"].includes(action));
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
  if (right(blob)) return show(blob, name, job.action);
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
    ...TABS[file.kind].map(([id, label]) => {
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

function options() {
  const o = $("opts");
  const redo = () => { options(); run(); };
  const formats = [["jpg", "JPG"], ["png", "PNG"], ["webp", "WebP"], ["pdf", "PDF"]];
  const pages = () => field(t("whichpages"), { type: "text", value: opt.pages, placeholder: t("pagehint"), inputMode: "text" }, (v) => { opt.pages = v; later(); });
  const parts = {
    format: () => [choices(t("saveas"), "format", formats)],
    small: () => {
      const a = choices(t("target"), "limit", [["100", `100 ${t("kb")}`], ["200", `200 ${t("kb")}`], ["500", `500 ${t("kb")}`], ["1000", `1 ${t("mb")}`], ["other", t("other")]], redo);
      if (opt.limit === "other") {
        const d = document.createElement("label");
        d.className = "other";
        const i = Object.assign(document.createElement("input"), { type: "number", min: 5, max: 50000, value: opt.other });
        i.oninput = () => { opt.other = i.value; later(); };
        d.append(i, t("kb"));
        a.append(d);
      }
      return [a, choices(t("saveas"), "smallAs", [["jpg", "JPG"], ["webp", "WebP"]])];
    },
    bg: () => {
      const a = choices(t("behind"), "behind", [["none", t("nothing")], ["white", t("white")], ["colour", t("colour")]], redo);
      if (opt.behind === "colour") {
        const i = Object.assign(document.createElement("input"), { type: "color", value: opt.colour, ariaLabel: t("colour") });
        i.oninput = () => { opt.colour = i.value; later(); };
        const d = document.createElement("div");
        d.className = "other";
        d.append(i);
        a.append(d);
      }
      return [a];
    },
    size: () => {
      const { w, h } = file.pic;
      const d = document.createElement("div");
      d.className = "pair";
      const max = 10000, num = (v) => Math.min(max, Math.max(1, Math.round(+v) || 0));
      const wf = field(t("width"), { type: "number", min: 1, max, value: opt.w }, (v) => { opt.w = num(v); opt.h = num((opt.w * h) / w); hf.lastChild.value = opt.h; later(); });
      const hf = field(t("height"), { type: "number", min: 1, max, value: opt.h }, (v) => { opt.h = num(v); opt.w = num((opt.h * w) / h); wf.lastChild.value = opt.w; later(); });
      d.append(wf, hf);
      return [d];
    },
    pdfsmall: () => [choices(t("strength"), "level", [["light", t("light")], ["medium", t("medium")], ["strong", t("strong")]])],
    pictures: () => [choices(t("saveas"), "pagesAs", [["jpg", "JPG"], ["png", "PNG"]]), pages()],
    pages: () => [pages()],
    text: () => [pages()],
  };
  o.replaceChildren(...parts[op]());
  $("more").href = MORE[op] ? SITE + MORE[op] : "https://toolt.sdxrnx.xyz/";
}

// ---------- doing the work ----------
const jobs = {
  async format() {
    if (file.type === opt.format) return { blob: file.blob, name: `${file.name}.${opt.format}`, view: file.blob, note: t("same") };
    const blob = await convert(file.pic, opt.format);
    return { blob, name: `${file.name}.${opt.format}`, view: opt.format === "pdf" ? null : blob, note: file.moving && t("moving") };
  },
  async small() {
    const kb = opt.limit === "other" ? Math.max(5, +opt.other || 0) : +opt.limit;
    const limit = kb * 1000;
    if (file.blob.size <= limit && file.type === opt.smallAs) return { blob: file.blob, name: `${file.name}.${opt.smallAs}`, note: t("already") };
    const r = await fitUnder(file.pic, limit, opt.smallAs);
    return { blob: r.blob, view: r.blob, name: `${file.name}-small.${opt.smallAs}`, note: r.w < file.pic.w ? t("shrunk", `${r.w} × ${r.h}`) : file.moving && t("moving") };
  },
  async bg() {
    if (!file.cut) busy(t("cutting"));
    const f = file;
    f.cut ??= cutSubject(f.pic, await findSubject(f.pic));
    const fill = { none: null, white: "#fff", colour: opt.colour }[opt.behind];
    const blob = await cutOut(f.cut, fill);
    return { blob, view: blob, clear: !fill, compare: true, name: `${f.name}-no-background.${fill ? "jpg" : "png"}` };
  },
  async size() {
    const ext = file.type === "png" || file.type === "webp" ? file.type : file.pic.alpha ? "png" : "jpg";
    if (opt.w === file.pic.w && opt.h === file.pic.h && ext === file.type) return { blob: file.blob, view: file.blob, name: `${file.name}.${ext}`, note: t("same") };
    const blob = await encode(draw(file.pic.img, file.pic.w, file.pic.h, opt.w, opt.h, ext === "jpg" ? "#fff" : null), ext);
    return { blob, view: blob, name: `${file.name}-${opt.w}x${opt.h}.${ext}` };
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
      made.push([n, await new Promise((r) => c.toBlob(r, TYPES[opt.pagesAs], list.length > 40 ? 0.95 : 1))]);
    }
    if (made.length === 1) return { blob: made[0][1], page: list[0], name: `${file.name}-${made[0][0]}.${opt.pagesAs}` };
    const { zipSync } = await import("fflate");
    const pad = String(file.pdf.pages).length;
    const all = {};
    for (const [n, b] of made) all[`${file.name}-${String(n).padStart(pad, "0")}.${opt.pagesAs}`] = [new Uint8Array(await b.arrayBuffer()), { level: 0 }];
    return { blob: new Blob([zipSync(all)], { type: "application/zip" }), page: list[0], name: `${file.name}.zip` };
  },
  async text(list) {
    const text = await file.m.readText(file.pdf, list);
    if (text.replace(/\s/g, "").length < 2) throw new Error("notext");
    return { blob: new Blob(["\ufeff" + text], { type: "text/plain;charset=utf-8" }), text, name: `${file.name}.txt` };
  },
};

async function run(saveNow = false) {
  clearTimeout(timer);
  if (!file) return;
  const mine = ++turn;
  const f = file;
  result = null;
  $("save").disabled = $("copy").disabled = true;
  note();
  let chosen;
  if (["pictures", "pages", "text"].includes(op)) {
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
    result = r;
    $("textview").hidden = r.text == null;
    if (r.text != null) $("textview").textContent = r.text.slice(0, 20000);
    $("stage").classList.toggle("clear", !!r.clear || (f.kind === "image" && f.pic.alpha && !/jpg$/.test(r.name)));
    $("compare").hidden = !r.compare;
    if (f.kind === "pdf") {
      const page = r.page && r.page !== 1 ? await f.m.pageToCanvas(f.pdf, r.page, 1.4).then((c) => new Promise((ok) => c.toBlob(ok))) : f.cover;
      if (mine !== turn) return;
      view(page);
    } else view(r.view || f.blob);
    paintResult();
    if (r.note) note(r.note);
    if (saveNow === true) save();
  } catch (e) {
    if (mine !== turn) return;
    view(f.cover || f.blob);
    $("stage").classList.toggle("clear", !!f.pic?.alpha);
    $("compare").hidden = $("textview").hidden = true;
    paintResult();
    fail(e);
  } finally {
    clearTimeout(slow);
  }
}

function paintResult() {
  const r = result;
  $("save").disabled = $("copy").disabled = !r;
  $("foot").hidden = !r && !file;
  $("save").textContent = t("save", r ? r.name.split(".").pop().toUpperCase() : "").trim();
  $("copy").textContent = t("copy");
  $("copy").hidden = !r || !(r.text != null || r.blob.type.startsWith("image/"));
  const before = file?.blob.size || 1;
  const fair = r && r.text == null && r.blob.type !== "application/zip";
  $("bar").hidden = !fair || op === "bg";
  $("bar").firstElementChild.style.width = fair ? `${Math.max(1, Math.min(100, (r.blob.size / before) * 100))}%` : "100%";
  $("newsize").textContent = r ? size(r.blob.size) : "";
  $("oldsize").textContent = fair && r.blob !== file.blob ? t("was", size(before)) : "";
  const pct = fair ? Math.round((1 - r.blob.size / before) * 100) : 0;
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
  if (!result?.compare) return;
  $("view").src = on ? file.pic.url : shown;
  $("stage").classList.toggle("clear", !on && !!result.clear);
};
$("compare").onpointerdown = hold(true);
for (const e of ["pointerup", "pointerleave", "pointercancel", "blur"]) $("compare").addEventListener(e, hold(false));
$("compare").onkeydown = (e) => [" ", "Enter"].includes(e.key) && hold(true)();
$("compare").onkeyup = hold(false);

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
