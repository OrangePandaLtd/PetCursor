const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { version } = require("../package.json");

process.chdir(path.resolve(__dirname, ".."));
if (process.platform !== "darwin")
  throw Error("Run the complete packager on macOS");
const dist = path.resolve("dist");
const run = (exe, args, opts = {}) =>
  execFileSync(exe, args, { stdio: "inherit", ...opts });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "petcursor-package-"));
const packages = [];
function zip(directory, files, name) {
  const target = path.join(tmp, name);
  fs.mkdirSync(path.dirname(target), {recursive:true});
  run("zip", ["-q", "-X", target, ...files], { cwd: directory });
  run("unzip", ["-tq", target]);
  fs.copyFileSync(target, path.join(dist, name));
  packages.push(name);
}
function notarize(file) {
  if (!process.env.NOTARY_PROFILE) return;
  run("xcrun", [
    "notarytool",
    "submit",
    file,
    "--keychain-profile",
    process.env.NOTARY_PROFILE,
    "--wait",
  ]);
}
const docs = ["FIRST-RUN.txt", "THIRD-PARTY.md"];
try {
  if (process.env.NOTARY_PROFILE && !process.env.DEVELOPER_ID)
    throw Error(
      "NOTARY_PROFILE requires a Developer ID Application signing identity",
    );
  run(process.execPath, ["tools/build-engine.cjs", "--check"]);
  run(process.execPath, ["verify-release.cjs"]);
  const app = path.join(dist, "mac/PetCursor.app");
  const archive = path.join(dist, "mac/PetCursor.zip");
  const archiveApp = () =>
    run("ditto", ["-c", "-k", "--norsrc", "--keepParent", app, archive]);
  archiveApp();
  if (process.env.NOTARY_PROFILE) {
    run("codesign", ["--verify", "--strict", "-R=anchor apple generic", app]);
    notarize(archive);
    run("xcrun", ["stapler", "staple", app]);
    archiveApp();
  }
  run("unzip", ["-tq", archive]);
  packages.push("mac/PetCursor.zip");
  const staging = path.join(tmp, "image");
  fs.mkdirSync(staging);
  run("ditto", ["--norsrc", app, path.join(staging, "PetCursor.app")]);
  fs.symlinkSync("/Applications", path.join(staging, "Applications"));
  for (const doc of docs) fs.copyFileSync(doc, path.join(staging, doc));
  const dmg = path.join(dist, "mac/PetCursor.dmg");
  run("hdiutil", [
    "create",
    "-ov",
    "-format",
    "UDZO",
    "-volname",
    "PetCursor",
    "-fs",
    "HFS+",
    "-srcfolder",
    staging,
    dmg,
  ]);
  if (process.env.DEVELOPER_ID)
    run("codesign", ["--timestamp", "--sign", process.env.DEVELOPER_ID, dmg]);
  if (process.env.NOTARY_PROFILE) {
    notarize(dmg);
    run("xcrun", ["stapler", "staple", dmg]);
  }
  run("hdiutil", ["verify", dmg]);
  packages.push("mac/PetCursor.dmg");
  for (const doc of docs) fs.copyFileSync(doc, path.join(dist, "windows", doc));
  for (const arch of ["x64", "arm64"]) {
    const exe = "PetCursor-" + arch + ".exe";
    zip(
      "dist/windows",
      [exe, "WebView2-LICENSE.txt", ...docs],
      "windows/PetCursor-" + arch + ".zip",
    );
    packages.push("windows/" + exe);
  }
  const web = [
    "index.html",
    "engine.js",
    "play.js",
    "pets.json",
    "THIRD-PARTY.md",
    "play.css",
    ...fs
      .readdirSync("assets")
      .filter((f) => /\.(wav|png)$/.test(f) && !f.startsWith("."))
      .map((f) => "assets/" + f),
  ];
  zip(".", web, "Playground.zip");
  fs.writeFileSync(
    path.join(dist, "SHA256SUMS"),
    packages
      .map(
        (file) =>
          createHash("sha256")
            .update(fs.readFileSync(path.join(dist, file)))
            .digest("hex") +
          "  " +
          file +
          "\n",
      )
      .join(""),
  );
  const url = process.env.PETCURSOR_RELEASE_URL;
  if (url && new URL(url).protocol !== "https:")
    throw Error("Expected HTTPS release URL");
  const manifest = path.join(dist, "updates.json");
  if (!url && fs.existsSync(manifest))
    throw Error(
      "Set PETCURSOR_RELEASE_URL or move the previous updates.json away",
    );
  fs.writeFileSync(
    url ? manifest : path.join(dist, "updates.example.json"),
    JSON.stringify(
      { version, url: url || "https://example.invalid/petcursor/releases" },
      null,
      2,
    ) + "\n",
  );
  console.log("Local packages verified. No publication performed.");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
