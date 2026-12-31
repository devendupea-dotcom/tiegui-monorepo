import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { createHash } from "node:crypto";
import ts from "typescript";
import sharp from "sharp";
import guard from "../../../scripts/photo-privacy/guard.cjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const cli = join(root, "scripts/photo-privacy/build.cjs");
const staged = join(root, "scripts/photo-privacy/staged.cjs");
const raw = Buffer.from(
  Array.from({ length: 11 * 7 * 3 }, (_, i) => (i * 23) % 251),
);
const image = () => sharp(raw, { raw: { width: 11, height: 7, channels: 3 } });
const tagged = (kind = "jpeg") =>
  image()
    [kind]()
    .withMetadata({ orientation: 6 })
    .withExifMerge({
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "1/1 2/1 3/1",
        GPSLongitudeRef: "E",
        GPSLongitude: "4/1 5/1 6/1",
      },
    })
    .withXmp(
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/" drone-dji:GPSLatitude="synthetic" drone-dji:RelativeAltitude="synthetic"/></rdf:RDF></x:xmpmeta>',
    )
    .toBuffer();
const pixels = (b) => sharp(b).autoOrient().raw().toBuffer();
const dataUrl = (b) => "data:image/jpeg;base64," + b.toString("base64");
const fromUrl = (url) => Buffer.from(url.split(",")[1], "base64");
const equalBytes = (a, b) => assert.ok(a.equals(b), "image bytes differ");
for (const kind of ["jpeg", "png", "webp"]) {
  test(
    kind +
      " removes embedded GPS and drone XMP, preserves displayed pixels and ICC, repeats safely",
    async () => {
      const b = await tagged(kind),
        original = Buffer.from(b);
      const before = await sharp(b).metadata();
      assert.ok(
        before.exif.includes(Buffer.from([0x25, 0x88])) ||
          before.exif.includes(Buffer.from([0x88, 0x25])),
      );
      assert.ok(before.xmp?.includes("drone-dji"));
      const safe = await guard.checked(b);
      const after = await sharp(safe).metadata();
      assert.equal(after.orientation, 6);
      assert.ok(after.exif.length <= 32);
      assert.ok(!after.exif.includes(Buffer.from([0x25, 0x88])));
      assert.equal(after.xmp, undefined);
      assert.equal(after.iptc, undefined);
      equalBytes(after.icc, before.icc);
      equalBytes(await pixels(safe), await pixels(b));
      equalBytes(await guard.checked(safe), safe);
      equalBytes(b, original);
      const clean = await image()[kind]().toBuffer();
      equalBytes(await guard.checked(clean), clean);
    },
  );
}

test("valid clean AVIF, bad trailers, corrupt containers and unsupported images", async () => {
  const avif = await image().avif().toBuffer();
  equalBytes(await guard.checked(avif), avif);
  const png = await tagged("png");
  png[42] ^= 1;
  for (const b of [
    png,
    Buffer.alloc(6),
    Buffer.from("II*\0unsupported TIFF"),
    Buffer.from("not an image"),
    (await tagged()).subarray(0, -4),
    (await tagged("webp")).subarray(0, -10),
    Buffer.concat([await tagged(), Buffer.from("trailer")]),
    Buffer.concat([avif, Buffer.from("trailer")]),
  ]) {
    await assert.rejects(guard.checked(b));
  }
});
function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "tg-photo-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function local(cwd, command, args, env = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...env },
  });
  if (result.status !== 0)
    throw Error(
      "Local test command failed: " +
        command +
        " " +
        result.stderr.toString().slice(0, 130),
    );
  return result.stdout;
}
test("both real build scripts guard before and after, including hidden/misnamed assets, without mutating local sources", async (t) => {
  for (const app of ["portal", "marketing"]) {
    const pkg = JSON.parse(
      readFileSync(join(root, "apps", app, "package.json")),
    );
    assert.match(
      pkg.scripts.build,
      /photo-privacy\/build\.cjs before .*next build.*photo-privacy\/build\.cjs after$/,
    );
  }
  const cwd = scratch(t),
    path = "public/.cache/photo.bin",
    b = await tagged();
  mkdirSync(join(cwd, "public/.cache"), { recursive: true });
  writeFileSync(join(cwd, path), b);
  const run = (phase, hosted) =>
    spawnSync(process.execPath, [cli, phase], {
      cwd,
      env: {
        ...process.env,
        VERCEL: hosted ? "1" : "0",
        GITHUB_ACTIONS: "false",
      },
    });
  assert.notEqual(run("before", false).status, 0);
  equalBytes(readFileSync(join(cwd, path)), b);
  assert.equal(run("before", true).status, 0);
  const expected = await guard.checked(b);
  equalBytes(readFileSync(join(cwd, path)), expected);
  const built = join(cwd, ".next/static/media");
  mkdirSync(built, { recursive: true });
  writeFileSync(join(built, "generated.jpg"), b);
  assert.equal(run("after", true).status, 0);
  equalBytes(readFileSync(join(built, "generated.jpg")), expected);
  assert.equal(run("after", true).status, 0);
  const malformed = join(cwd, "public/private-fixture-name.jpg");
  writeFileSync(malformed, Buffer.from("synthetic"));
  const failure = run("after", true);
  assert.notEqual(failure.status, 0);
  assert.doesNotMatch(
    failure.stderr.toString(),
    /private-fixture-name|synthetic/,
  );
  rmSync(malformed);
  symlinkSync(join(cwd, path), join(cwd, "public/alternate"));
  assert.notEqual(run("after", true).status, 0);
});

test("public Git hook cleans staged bytes only, rejects corrupt uploads and keeps other hooks intact", async (t) => {
  const cwd = scratch(t);
  const git = (...args) =>
    local(cwd, "git", args, {
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    });
  git("init", "-q");
  const env = {
    CI: "",
    VERCEL: "",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  local(cwd, process.execPath, [staged, "install"], env);
  const hook = join(cwd, ".git/hooks/pre-commit");
  assert.match(readFileSync(hook, "utf8"), /staged.cjs check/);
  writeFileSync(hook, "# custom hook");
  local(cwd, process.execPath, [staged, "install"], env);
  assert.equal(readFileSync(hook, "utf8"), "# custom hook");
  const file = "apps/marketing/public/space and [brackets].jpg";
  mkdirSync(join(cwd, "apps/marketing/public"), { recursive: true });
  const b = await tagged();
  writeFileSync(join(cwd, file), b);
  git("add", "--", file);
  const unstaged = await image().png().toBuffer();
  writeFileSync(join(cwd, file), unstaged);
  local(cwd, process.execPath, [staged, "check"], env);
  equalBytes(git("show", ":" + file), await guard.checked(b));
  equalBytes(readFileSync(join(cwd, file)), unstaged);
  writeFileSync(join(cwd, file), Buffer.from("bad"));
  git("add", "--", file);
  assert.throws(() => local(cwd, process.execPath, [staged, "check"], env));
});

function load(file, mocks) {
  const code = ts.transpileModule(
    readFileSync(new URL("../" + file, import.meta.url), "utf8"),
    {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const exports = {};
  runInNewContext(code, {
    exports,
    Buffer,
    AbortSignal,
    File,
    require: (name) => {
      if (!Object.hasOwn(mocks, name)) throw Error("Unexpected import " + name);
      return mocks[name];
    },
  });
  return exports;
}
function harness(b) {
  let source = b,
    version = 1,
    fail = false,
    mismatch = false;
  const originals = new Set(["org-a/job/a.jpg", "org-b/job/a.jpg"]);
  const copies = new Map(),
    signed = [],
    writes = [];
  class Head {
    constructor(input) {
      this.input = input;
    }
  }
  class Get {
    constructor(input) {
      this.input = input;
    }
  }
  class Put {
    constructor(input) {
      this.input = input;
    }
  }
  const sdk = {
    HeadObjectCommand: Head,
    GetObjectCommand: Get,
    PutObjectCommand: Put,
  };
  const r2 = {
    async send(cmd) {
      const { Key, IfMatch } = cmd.input;
      if (cmd instanceof Head) {
        if (originals.has(Key))
          return { ContentLength: source.length, ETag: String(version) };
        const copy = copies.get(Key);
        if (!copy) throw { $metadata: { httpStatusCode: 404 } };
        return { ContentLength: copy.Body.length, Metadata: copy.Metadata };
      }
      if (cmd instanceof Get) {
        assert.ok(originals.has(Key));
        if (mismatch || (IfMatch && IfMatch !== String(version)))
          throw Error("replaced");
        return {
          Body: { transformToByteArray: async () => source },
          ContentLength: source.length,
          ContentRange: "bytes 0-" + (source.length - 1) + "/" + source.length,
        };
      }
      assert.ok(cmd instanceof Put);
      if (fail) throw Error("private write failed");
      assert.ok(!originals.has(Key));
      writes.push(cmd.input);
      copies.set(Key, cmd.input);
    },
  };
  const storage = {
    isR2Configured: () => true,
    requireR2: () => ({ r2, bucket: "private" }),
  };
  const mocks = {
    "server-only": {},
    "node:crypto": { createHash },
    "@aws-sdk/client-s3": sdk,
    "@aws-sdk/s3-request-presigner": {
      getSignedUrl: async (_client, command, options) => {
        assert.equal(options.expiresIn, 60);
        assert.ok(copies.has(command.input.Key));
        signed.push(command.input.Key);
        return "signed:" + command.input.Key;
      },
    },
    sharp: { default: sharp },
    "../../../scripts/photo-privacy/guard.cjs": guard,
    "@/lib/r2": storage,
    "@/lib/photo-storage": {
      getPhotoStorageRecord: async () => ({ imageDataUrl: dataUrl(source) }),
    },
  };
  const api = load("lib/photo-publication.ts", mocks);
  return {
    api,
    signed,
    writes,
    mocks,
    setSource(value) {
      source = value;
      version++;
    },
    fail() {
      fail = true;
    },
    race() {
      mismatch = true;
    },
  };
}
test("private storage only signs checked derivatives, scopes keys and isolates replayed PUTs", async () => {
  const b = await tagged(),
    original = Buffer.from(b);
  const h = harness(b),
    key = "org-a/job/a.jpg";
  const first = await h.api.displayPhotoUrl({ key });
  assert.match(first, /^signed:photo-display-v1\//);
  equalBytes(h.writes[0].Body, await guard.checked(original));
  assert.equal(h.writes[0].ContentType, "image/jpeg");
  assert.equal(h.writes[0].CacheControl, "private, no-store");
  assert.equal(await h.api.displayPhotoUrl({ key }), first);
  assert.equal(h.writes.length, 1);
  assert.notEqual(
    await h.api.displayPhotoUrl({ key: "org-b/job/a.jpg" }),
    first,
  );
  h.setSource(await tagged("png"));
  assert.notEqual(await h.api.displayPhotoUrl({ key }), first);
  assert.equal(h.writes[2].ContentType, "image/png");
  equalBytes(b, original);
  assert.equal(h.signed.length, 4);
});
test("no signed original on corrupt data, failed write or concurrent replacement", async () => {
  for (const failure of ["corrupt", "write", "race", "oversize"]) {
    const h = harness(await tagged());
    if (failure === "corrupt") h.setSource(Buffer.from("invalid"));
    if (failure === "write") h.fail();
    if (failure === "race") h.race();
    if (failure === "oversize") h.setSource({ length: 13 * 1024 * 1024 });
    assert.equal(await h.api.displayPhotoUrl({ key: "org-a/job/a.jpg" }), null);
    assert.equal(h.signed.length, 0);
    assert.equal(h.writes.length, 0);
  }
});
test("inline replies, gallery records and PDF logos never include raw originals or object keys", async () => {
  const b = await tagged(),
    h = harness(b),
    imageDataUrl = dataUrl(b);
  const expected = await guard.checked(b);
  equalBytes(fromUrl(await h.api.displayPhotoUrl({ imageDataUrl })), expected);
  assert.equal(
    await h.api.displayPhotoUrl({
      imageDataUrl: "data:image/jpeg;base64,YQ==",
    }),
    null,
  );
  const gallery = load("lib/lead-photos.ts", {
    ...h.mocks,
    "@prisma/client": {},
    "@/lib/prisma": {},
    "@/lib/app-api-permissions": {},
    "@/lib/inline-images": {},
    "@/lib/photo-publication": h.api,
  });
  const [row] = await gallery.resolveLeadPhotoUrls([
    { id: "a", imageDataUrl, photo: { key: "private" } },
  ]);
  assert.equal("photo" in row, false);
  assert.equal("imageDataUrl" in row, false);
  equalBytes(fromUrl(row.resolvedUrl), expected);
  const pdf = await h.api.invoiceLogo({ orgId: "org-a", logoPhotoId: "one" });
  assert.equal(pdf.format, "png");
  equalBytes(await pixels(pdf.data), await pixels(b));
  const info = await sharp(pdf.data).metadata();
  assert.ok(!info.exif && !info.xmp);
  assert.equal(info.width, 7);
  h.setSource(Buffer.from("bad"));
  assert.equal(
    await h.api.invoiceLogo({ orgId: "org-a", logoPhotoId: "one" }),
    null,
  );
});
