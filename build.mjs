import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const out = "dist";
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const common = { bundle: true, minify: true, format: "esm", target: "chrome118", outdir: out, legalComments: "eof" };
await build({ ...common, entryPoints: ["src/background.js"] });
await build({ ...common, entryPoints: ["src/panel.js"], splitting: true, chunkNames: "chunks/[name]-[hash]", external: ["module", "fs", "url", "path"] });
await build({ ...common, entryPoints: ["src/ai.worker.js"], external: ["module", "fs", "url", "path", "worker_threads"] });
await cp("manifest.json", `${out}/manifest.json`);
await cp("src/panel.html", `${out}/panel.html`);
await cp("src/panel.css", `${out}/panel.css`);
await cp("public/icons", `${out}/icons`, { recursive: true });
await cp("THIRD_PARTY.txt", `${out}/THIRD_PARTY.txt`);
await cp("LICENSE", `${out}/LICENSE`);
await mkdir(`${out}/model`);
for (const f of ["cutout.onnx", "face.onnx", "lines.onnx", "latin.onnx", "letters.json"]) await cp(`model/${f}`, `${out}/model/${f}`);
await mkdir(`${out}/reader`);
await cp("node_modules/tesseract.js/dist/worker.min.js", `${out}/reader/worker.min.js`);
await cp("node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", `${out}/reader/core.js`);
await cp("model/ara.traineddata.gz", `${out}/reader/ara.traineddata.gz`);
await mkdir(`${out}/ort`);
for (const f of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) await cp(`node_modules/onnxruntime-web/dist/${f}`, `${out}/ort/${f}`);
await mkdir(`${out}/pdfjs`);
await cp("node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs", `${out}/pdfjs/pdf.worker.min.mjs`);
for (const d of ["cmaps", "standard_fonts", "wasm", "iccs"]) await cp(`node_modules/pdfjs-dist/${d}`, `${out}/pdfjs/${d}`, { recursive: true });

const words = JSON.parse(await readFile("i18n.json", "utf8"));
for (const [i, lang] of ["en", "fr", "ar"].entries()) {
  await mkdir(`${out}/_locales/${lang}`, { recursive: true });
  const all = Object.fromEntries(Object.entries(words).map(([k, v]) => {
    const has = v[i].includes("$1");
    return [k, { message: has ? v[i].replace("$1", "$VALUE$") : v[i], ...(has && { placeholders: { value: { content: "$1" } } }) }];
  }));
  await writeFile(`${out}/_locales/${lang}/messages.json`, JSON.stringify(all));
}
