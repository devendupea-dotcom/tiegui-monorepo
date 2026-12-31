"use strict";
// Vendored TieGui photo guard v1. Copy image payloads without transcoding.
// Only orientation is reconstructed, never a pointer into the source IFD.
const sharp = require("sharp");
const { inflateSync } = require("node:zlib");
function need(v, why = "malformed photo") {
  if (!v) throw new Error(why);
}
const bad = "convert to JPEG, PNG or WebP and try again";
const pngMagic = Buffer.from("89504e470d0a1a0a", "hex");
const exif = Buffer.from("Exif\0\0");
const xml = Buffer.from("http://ns.adobe.com/xap/1.0/\0");
const ascii = (b, i, n) => b.toString("latin1", i, i + n);
const cat = (parts) => Buffer.concat(parts);
function u32(n, le = false) {
  const b = Buffer.alloc(4);
  le ? b.writeUInt32LE(n) : b.writeUInt32BE(n);
  return b;
}
function exifOrientation(buf) {
  const b = buf.subarray(buf.subarray(0, 6).equals(exif) ? 6 : 0);
  const endian = ascii(b, 0, 2);
  need(["II", "MM"].includes(endian));
  const u16 = (i) => (endian === "II" ? b.readUInt16LE(i) : b.readUInt16BE(i));
  const u32 = (i) => (endian === "II" ? b.readUInt32LE(i) : b.readUInt32BE(i));
  need(u16(2) === 42);
  const start = u32(4),
    count = u16(start);
  need(start >= 8 && start + 6 + 12 * count <= b.length);
  let o;
  for (let i = start + 2; i < start + 2 + count * 12; i += 12)
    if (u16(i) === 274) {
      need(!o && u16(i + 2) === 3 && u32(i + 4) === 1);
      o = u16(i + 8);
      need(o >= 1 && o <= 8);
    }
  return o;
}
function orientBytes(o) {
  const b = Buffer.from(
    "49492a0008000000010012010300010000000100000000000000",
    "hex",
  );
  b.writeUInt16LE(o, 18);
  return b;
}
function metadata() {
  let o;
  function set(n) {
    if (n) {
      need(!o || o === n, "conflicting image orientation");
      o = n;
    }
  }
  return {
    exif(b) {
      set(exifOrientation(b));
    },
    xmp(b) {
      const text = b.toString().replace(/\0/g, "");
      for (const m of text.matchAll(
        /(?:tiff:|exif:)?Orientation(?:\s*=\s*["']|>\s*)([1-8])/gi,
      ))
        set(+m[1]);
    },
    get() {
      return o;
    },
  };
}
function seg(m, b) {
  const h = Buffer.from([255, m, 0, 0]);
  h.writeUInt16BE(2 + b.length, 2);
  return cat([h, b]);
}
function jpeg(b) {
  const meta = metadata(),
    parts = [];
  let i = 2,
    frame = false,
    sos = false,
    ended = false,
    entropy = false,
    scans = 0;
  while (i < b.length) {
    if (entropy) {
      let j = i;
      for (;;) {
        j = b.indexOf(255, j);
        need(j >= 0 && j + 1 < b.length);
        if (b[j + 1] === 0 || (b[j + 1] >= 208 && b[j + 1] <= 215)) {
          j += 2;
          continue;
        }
        break;
      }
      need(j > i);
      parts.push(b.subarray(i, j));
      i = j;
      entropy = false;
    }
    need(b[i] === 255);
    while (b[i] === 255) i++;
    const mark = b[i++];
    need(mark > 0 && mark !== 216);
    if (mark === 217) {
      ended = true;
      parts.push(Buffer.from([255, 217]));
      break;
    }
    const len = b.readUInt16BE(i);
    need(len >= 2 && i + len <= b.length);
    const s = b.subarray(i + 2, i + len);
    i += len;
    if (mark === 225 && s.subarray(0, 6).equals(exif)) meta.exif(s);
    if (mark === 225 && s.subarray(0, xml.length).equals(xml)) meta.xmp(s);
    if ((mark >= 224 && mark <= 239) || mark === 254) {
      if (mark === 224 && ascii(s, 0, 5) === "JFIF\0" && s.length >= 14) {
        const h = Buffer.from(s.subarray(0, 14));
        h.fill(0, 12);
        parts.push(seg(mark, h));
      } else if (
        (mark === 226 && ascii(s, 0, 12) === "ICC_PROFILE\0") ||
        (mark === 238 && ascii(s, 0, 5) === "Adobe" && s.length === 12)
      )
        parts.push(seg(mark, s));
      else if (mark === 226 && ascii(s, 0, 4) === "MPF\0")
        throw Error("multi-picture JPEG needs review");
      continue;
    }
    if ([192, 193, 194].includes(mark)) {
      need(s.length >= 9 && s.readUInt16BE(1) && s.readUInt16BE(3));
      frame = true;
    } else if (mark === 218) {
      need(frame && s.length >= 6 && ++scans < 1024);
      sos = entropy = true;
    } else need([196, 219, 221].includes(mark), "unsupported JPEG structure");
    parts.push(seg(mark, s));
  }
  need(ended && frame && sos);
  need(
    i === b.length || b.subarray(i).every((x) => x === 0),
    "JPEG trailer needs review",
  );
  const o = meta.get();
  return cat([
    b.subarray(0, 2),
    ...(o ? [seg(225, cat([exif, orientBytes(o)]))] : []),
    ...parts,
  ]);
}
const table = Array.from({ length: 256 }, (_, i) => {
  for (let n = 0; n < 8; n++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
  return i;
});
function crc(b) {
  let n = -1;
  for (const v of b) n = table[(n ^ v) & 255] ^ (n >>> 8);
  return (n ^ -1) >>> 0;
}
function pngChunk(k, b) {
  const v = cat([Buffer.from(k), b]);
  return cat([u32(b.length), v, u32(crc(v))]);
}
// Strip text chunks entirely. Decode the XMP text only to recover orientation.
// PNG permits compressed zTXt and iTXt, including in common Sharp exports.
function pngXmp(kind, chunk) {
  const afterString = (offset) => {
    const end = chunk.indexOf(0, offset);
    need(end >= offset);
    return end + 1;
  };
  let offset = afterString(0);
  let compressed = kind === "zTXt";
  if (kind === "iTXt") {
    need(chunk[offset] === 0 || chunk[offset] === 1);
    compressed = chunk[offset++] === 1;
  }
  if (kind !== "tEXt") need(chunk[offset++] === 0);
  if (kind === "iTXt") offset = afterString(afterString(offset));
  const text = chunk.subarray(offset);
  return compressed ? inflateSync(text, { maxOutputLength: 1 << 20 }) : text;
}
function png(b) {
  const meta = metadata(),
    parts = [pngMagic];
  let seenXmp = false;
  let start = 8,
    end = false,
    data = false;
  while (start < b.length) {
    const size = b.readUInt32BE(start),
      k = ascii(b, start + 4, 4),
      limit = start + size + 12;
    need(
      limit <= b.length &&
        crc(b.subarray(start + 4, limit - 4)) === b.readUInt32BE(limit - 4),
      "invalid PNG checksum",
    );
    const value = b.subarray(start + 8, limit - 4);
    if (start === 8) need(k === "IHDR");
    if (k === "IHDR")
      need(
        start === 8 &&
          size === 13 &&
          value.readUInt32BE(0) &&
          value.readUInt32BE(4),
      );
    if (k === "eXIf") meta.exif(value);
    else if (k === "tEXt" || k === "iTXt" || k === "zTXt") {
      if (value.toString("latin1", 0, 32).includes("XML:com.adobe.xmp")) {
        need(!seenXmp);
        seenXmp = true;
        meta.xmp(pngXmp(k, value));
      }
    } else if (
      [
        "IHDR",
        "IDAT",
        "IEND",
        "PLTE",
        "tRNS",
        "bKGD",
        "cHRM",
        "gAMA",
        "iCCP",
        "sRGB",
        "sBIT",
        "pHYs",
        "acTL",
        "fcTL",
        "fdAT",
        "cICP",
        "mDCV",
        "cLLI",
      ].includes(k)
    ) {
      if (k === "IDAT") data = true;
      if (k === "IEND") {
        need(limit === b.length && size === 0);
        end = true;
      }
      parts.push(b.subarray(start, limit));
    } else need(/^[a-z][a-zA-Z]{3}$/.test(k), "unsupported PNG chunk");
    start = limit;
  }
  need(end && data);
  const o = meta.get();
  if (o) parts.splice(2, 0, pngChunk("eXIf", orientBytes(o)));
  return cat(parts);
}
function riff(k, v) {
  return cat([
    Buffer.from(k),
    u32(v.length, true),
    v,
    ...(v.length % 2 ? [Buffer.alloc(1)] : []),
  ]);
}
function webp(b) {
  need(b.readUInt32LE(4) + 8 === b.length);
  let p = 12,
    frame = false,
    x;
  const parts = [],
    meta = metadata();
  while (p < b.length) {
    const k = ascii(b, p, 4),
      n = b.readUInt32LE(p + 4),
      end = p + 8 + n;
    need(end + (n & 1) <= b.length);
    const v = b.subarray(p + 8, end);
    if (k === "EXIF") meta.exif(v);
    else if (k === "XMP ") meta.xmp(v);
    else {
      need(
        ["VP8X", "VP8 ", "VP8L", "ALPH", "ICCP", "ANIM", "ANMF"].includes(k),
        "unsupported WebP chunk",
      );
      if (k === "VP8X") {
        need(p === 12 && v.length === 10);
        x = Buffer.from(v);
        parts.push(null);
      } else {
        if (["VP8 ", "VP8L", "ANMF"].includes(k)) frame = true;
        if (k === "ANMF")
          need(!/EXIF|XMP /.test(v.toString("latin1")), "nested WebP metadata");
        parts.push(riff(k, v));
      }
    }
    p = end + (n & 1);
  }
  need(frame);
  const o = meta.get();
  if (o) {
    need(x, "WebP orientation needs review");
    parts.push(riff("EXIF", orientBytes(o)));
  }
  if (x) {
    x[0] = (x[0] & ~12) | (o ? 8 : 0);
    parts[0] = riff("VP8X", x);
  }
  const payload = cat([Buffer.from("WEBP"), ...parts]);
  return cat([Buffer.from("RIFF"), u32(payload.length, true), payload]);
}
const geo =
  /(?:GPS(?:Latitude|Longitude|Position|Coordinates|Altitude|Dest|HPosition|DateStamp)|drone-dji:|AbsoluteAltitude|RelativeAltitude|com\.apple\.quicktime\.location|location\.ISO6709|Iptc4xmpExt:Location|[\s<]geo:(?:lat|long))/i;
function format(b) {
  if (b[0] === 255 && b[1] === 216) return "jpeg";
  if (b.subarray(0, 8).equals(pngMagic)) return "png";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
  if (
    ascii(b, 4, 4) === "ftyp" &&
    /avif|avis|heic|heix|hevc|mif1|msf1/.test(ascii(b, 8, 32))
  )
    return "heif";
  if (/^GIF8[79]a/.test(ascii(b, 0, 6))) return "gif";
  if (["II*\0", "MM\0*"].includes(ascii(b, 0, 4))) return "tiff";
}
function sanitize(b) {
  const kind = format(b);
  need(b.length > 12 && b.length <= 64 * 1024 * 1024, "invalid photo size");
  if (kind === "jpeg") return jpeg(b);
  if (kind === "png") return png(b);
  if (kind === "webp") return webp(b);
  if (kind === "heif" || kind === "gif") {
    if (kind === "gif") need(b.at(-1) === 0x3b, bad);
    else {
      let offset = 0;
      while (offset < b.length) {
        const size = b.readUInt32BE(offset);
        need(size >= 8 && offset + size <= b.length, bad);
        need(
          ["ftyp", "meta", "mdat", "moov"].includes(ascii(b, offset + 4, 4)),
          bad,
        );
        offset += size;
      }
    }
    const t = b.toString("latin1");
    need(
      !geo.test(t) &&
        !/Exif|exif|XMP |<\?xpacket|rdf:RDF|application\/rdf|xml |\x21\xfe|\xA9xyz|loci|GPSLatitude/.test(
          t,
        ),
      bad,
    );
    return b;
  }
  throw Error(bad);
}
async function checked(b) {
  const out = sanitize(b);

  need(sanitize(out).equals(out), "non-repeatable metadata cleanup");
  {
    const options = { failOn: "warning", limitInputPixels: 80000000 };
    const info = await sharp(b, options).metadata();
    const after = await sharp(out, options).metadata();
    need(
      !info.orientation || info.orientation === after.orientation,
      "orientation mismatch",
    );
    need(
      info.width === after.width &&
        info.height === after.height &&
        (info.icc || Buffer.alloc(0)).equals(after.icc || Buffer.alloc(0)),
      "rendering mismatch",
    );
    need(!after.xmp && !after.iptc, "embedded location carrier remains");
    need(
      !after.icc || !geo.test(after.icc.toString("latin1").replace(/\0/g, "")),
      "unexpected profile metadata",
    );
    need(!geo.test(out.toString("latin1")), "unexpected location tags");
    if (["heif", "gif"].includes(format(b))) need(!after.exif, bad);
    await sharp(out, { ...options, animated: true })
      .resize(1, 1, { fit: "fill" })
      .raw()
      .toBuffer();
  }
  return out;
}
module.exports = { checked, format, geo };
