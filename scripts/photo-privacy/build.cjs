"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomBytes } = require("node:crypto");
const { checked, format, geo } = require("./guard.cjs");

const maximum = 64 * 1024 * 1024;
const digest = (data) => createHash("sha256").update(data).digest("hex");
const image =
  /\.(?:jpe?g|jfif|jpe|png|apng|webp|avif|heic|heif|hif|avifs|gif|tiff?|dng|bmp|jxl|jp2|cr2|cr3|arw|nef|raw|xmp|psd|svgz?|ico|jxr|raf|orf|rw2|mpo)$/i;
const staticPath =
  /^(?:public|assets|dist|out|\.next\/static|\.vercel\/output\/static)(?:\/|$)/;
const skip = new Set([
  "node_modules",
  ".git",
  ".next",
  ".vercel",
  ".turbo",
  ".cache",
  ".tmp",
  "coverage",
]);
const icon = "2b8ad2d33455a8f736fc3a8ebf8f0bdea8848ad4c0db48a2833bd0f9cd775932";

function candidate(file, head) {
  if (image.test(file) || format(head)) return true;
  // Uncommon images and sidecars must not pass by simply omitting the suffix.
  return /^(?:BM|\x00\x00\x01\x00|8BPS|II[\x2a\x2b]|MM\x00[\x2a\x2b]|\xff\x0a|Exif\x00)|^....(?:ftyp(?:jxl |jp2 |crx )|jP  )|^\s*(?:<\?xpacket|<x:xmpmeta|<svg\b|<\?xml[^>]*>\s*<svg\b)/i.test(
    head.toString("latin1"),
  );
}

async function clean(file, bytes) {
  if (bytes.length > maximum) throw Error("Oversized image");
  if (format(bytes)) return checked(bytes);
  if (/\.ico$/i.test(file) && digest(bytes) === icon) return bytes;
  if (/\.svg$/i.test(file)) {
    const t = bytes.toString();
    if (
      /<svg\b/i.test(t) &&
      !geo.test(t) &&
      !/<(?:[\w.-]+:)?(?:image|metadata|foreignObject)\b|<\?xpacket|data:image\/|<!ENTITY|\0/i.test(
        t,
      )
    )
      return bytes;
  }
  throw Error("Unsupported image");
}

// Only replace copies on disposable builders. Never rewrite local masters.
async function run(phase) {
  if (!["before", "after"].includes(phase)) throw Error("Invalid phase");
  const disposable =
    process.env.VERCEL === "1" || process.env.GITHUB_ACTIONS === "true";
  const localBaseline = disposable ? [] : require("./local-baseline.json");
  let scanned = 0,
    changed = 0;
  async function walk(dir) {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, d.name);
      const served = staticPath.test(f);
      if (d.isSymbolicLink()) {
        if (served || image.test(f)) throw Error("Linked asset");
        continue;
      }
      if (d.isDirectory()) {
        if (served || !skip.has(d.name)) await walk(f);
        continue;
      }
      if (!d.isFile() || (!served && !image.test(f))) continue;
      if (!image.test(f)) {
        const head = Buffer.alloc(512),
          fd = fs.openSync(f, "r");
        let read;
        try {
          read = fs.readSync(fd, head, 0, head.length, 0);
        } finally {
          fs.closeSync(fd);
        }
        if (!candidate(f, head.subarray(0, read))) continue;
      }
      const st = fs.lstatSync(f);
      try {
        if (st.size > maximum) throw Error();
        const b = fs.readFileSync(f);
        const safe = await clean(f, b);
        scanned++;
        if (safe.equals(b)) continue;
        if (!disposable) {
          // Audited GPS-free assets already present in the initial checkout.
          // Deployment ALWAYS cleans these too, irrespective of this list.
          if (localBaseline.includes(digest(b))) continue;
          throw Error();
        }
        const tmp = f + "." + randomBytes(8).toString("hex") + ".tmp";
        try {
          fs.writeFileSync(tmp, safe, { flag: "wx", mode: st.mode & 0o777 });
          if (!fs.readFileSync(tmp).equals(safe)) throw Error();
          fs.renameSync(tmp, f);
        } finally {
          fs.rmSync(tmp, { force: true });
        }
        changed++;
      } catch {
        console.error("Held image ID " + digest(f).slice(0, 12));
        throw Error();
      }
    }
  }
  await walk(".");
  if (phase === "after") {
    for (const dir of [".next/static", ".vercel/output/static"]) {
      if (fs.existsSync(dir)) {
        if (fs.lstatSync(dir).isSymbolicLink()) throw Error();
        await walk(dir);
      }
    }
  }
  console.log(
    "Photo guard " +
      phase +
      " OK. Checked " +
      scanned +
      ", sanitized " +
      changed +
      ".",
  );
}
module.exports = { clean, candidate, maximum };
if (require.main === module)
  run(process.argv[2]).catch(() => {
    console.error(
      "PHOTO PUBLICATION STOPPED. Check links, image formats and permissions. Use a clean JPEG, PNG or WebP.",
    );
    process.exitCode = 1;
  });
