"use strict";
// A public Git remote exposes blobs before the host builds. Sanitize the index
// only, even for partial staging. Never follow links or overwrite the worktree.
const fs = require("node:fs");
const { execFileSync, spawnSync } = require("node:child_process");
function git(args, input) {
  return execFileSync("git", args, {
    input,
    maxBuffer: 65 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
  });
}
function install() {
  if (process.env.CI || process.env.VERCEL || !fs.existsSync(".git")) return;
  const hook = ".git/hooks/pre-commit";
  const script =
    "#!/bin/sh\nif test -f scripts/photo-privacy/staged.cjs; then\n  exec node scripts/photo-privacy/staged.cjs check\nfi\n";
  const skip = () =>
    console.warn(
      "Photo guard: existing hooks or shared checkout. Chain 'node scripts/photo-privacy/staged.cjs check' from your pre-commit hook.",
    );
  if (
    !fs.lstatSync(".git").isDirectory() ||
    spawnSync("git", ["config", "--get", "core.hooksPath"]).status !== 1 ||
    !fs.lstatSync(".git/hooks", { throwIfNoEntry: false })?.isDirectory()
  )
    return skip();
  if (fs.lstatSync(hook, { throwIfNoEntry: false })) {
    if (
      !fs.lstatSync(hook).isFile() ||
      fs.readFileSync(hook, "utf8") !== script
    )
      skip();
    return;
  }
  fs.writeFileSync(hook, script, { flag: "wx", mode: 0o755 });
}
async function check() {
  const changes = git([
    "diff",
    "--cached",
    "--name-only",
    "--no-renames",
    "--diff-filter=ACMT",
    "-z",
    "--",
    "apps/marketing",
    "apps/portal",
  ])
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  if (!changes.length) return;
  const { candidate, clean, maximum } = require("./build.cjs");
  const entries = [];
  for (const file of changes) {
    const line = git([
      "--literal-pathspecs",
      "ls-files",
      "--stage",
      "-z",
      "--",
      file,
    ]).toString("utf8");
    const entry = /^(100644|100755) ([a-f0-9]+) 0\t/.exec(line);
    if (!entry) throw Error();
    const [, mode, id] = entry;
    if (
      !candidate(file, Buffer.alloc(0)) &&
      !/^apps\/(portal|marketing)\/(public|assets)\//.test(file)
    )
      continue;
    const size = Number(git(["cat-file", "-s", id]).toString());
    if (size > maximum) throw Error();
    const original = git(["cat-file", "blob", id]);
    if (!candidate(file, original.subarray(0, 512))) continue;
    const safe = await clean(file, original);
    if (!original.equals(safe)) {
      const oid = git(["hash-object", "-w", "--stdin"], safe).toString().trim();
      entries.push(mode + " " + oid + "\t" + file + "\0");
    }
  }
  if (entries.length) {
    git(["update-index", "-z", "--index-info"], entries.join(""));
    console.log(
      "Cleaned " +
        entries.length +
        " staged photo(s). Original working files remain local and may appear modified.",
    );
  }
}
const action = process.argv[2];
Promise.resolve()
  .then(() => {
    if (action === "install") return install();
    if (action === "check") return check();
    throw Error();
  })
  .catch(() => {
    console.error(
      "Photo privacy check failed. Install dependencies and stage only supported, readable media.",
    );
    process.exitCode = 1;
  });
