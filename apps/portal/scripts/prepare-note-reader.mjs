import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";

// Serve the pinned reader and model from this app. No third-party script or CDN.
const require = createRequire(import.meta.url);
const dist = dirname(require.resolve("tesseract-wasm"));
const eng = dirname(require.resolve("@tesseract.js-data/eng"));
const out = new URL("../public/scan/engine/", import.meta.url);
mkdirSync(out, { recursive: true });
for (const file of [
  "lib.js",
  "tesseract-core.wasm",
  "tesseract-core-fallback.wasm",
]) {
  copyFileSync(join(dist, file), new URL(file, out));
}
writeFileSync(
  new URL("eng.traineddata", out),
  gunzipSync(readFileSync(join(eng, "4.0.0_best_int", "eng.traineddata.gz"))),
);
const comlink = createRequire(join(dist, "lib.js")).resolve(
  "comlink/package.json",
);
writeFileSync(
  new URL("licenses.txt", out),
  [
    readFileSync(join(dist, "../LICENSE.md"), "utf8"),
    "Tesseract OCR and English tessdata (Apache 2.0), Comlink (Apache 2.0)",
    readFileSync(join(dirname(comlink), "LICENSE"), "utf8"),
  ].join("\n"),
);
