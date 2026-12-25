// Run after building both native apps. The Windows resources are embedded verbatim.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { header, readResources } = require("./tools/pe.cjs");
const version = require("./package.json").version;
const only = process.argv[2];
assert([undefined, "--mac", "--windows"].includes(only));
const mac = only !== "--windows";
const bundle = "dist/mac/PetCursor.app/Contents/";
const targets = only === "--mac" ? [] : ["x64", "arm64"];
const ids = Object.fromEntries(
  Array.from(
    fs
      .readFileSync("windows/resource.h", "utf8")
      .matchAll(/^#define (ID_\w+)\s+(\d+)/gm),
    ([, key, value]) => [key, Number(value)],
  ),
);
const binaries = targets.map((arch) => {
  const bytes = fs.readFileSync("dist/windows/PetCursor-" + arch + ".exe");
  const { machine, resources } = readResources(bytes, arch);
  const loader = resources.get("10/" + ids.ID_WEBVIEW_LOADER);
  assert(loader, arch + " missing WebView2Loader.dll");
  assert.equal(
    header(loader).machine,
    machine,
    arch + " wrong WebView2 loader architecture",
  );
  assert(resources.has("14/" + ids.ID_APP_ICON), arch + " icon not linked");
  assert(
    resources.get("16/1")?.includes(Buffer.from(version, "utf16le")),
    arch + " wrong version",
  );
  assert.throws(
    () => readResources(bytes, arch === "x64" ? "arm64" : "x64"),
    /Incorrect PE machine/,
  );
  return resources;
});
if (mac) {
  const bytes = fs.readFileSync(bundle + "MacOS/PetCursor");
  assert.equal(bytes.readUInt32BE(0), 0xcafebabe, "Expected universal binary");
  const cpus = new Set();
  for (let i = 0; i < bytes.readUInt32BE(4); i++)
    cpus.add(bytes.readUInt32BE(8 + 20 * i));
  assert(
    cpus.has(0x1000007) && cpus.has(0x100000c),
    "Both macOS architectures required",
  );
  assert(
    fs
      .readFileSync(bundle + "Info.plist", "utf8")
      .includes("<string>" + version + "</string>"),
  );
  for (const [source, name] of [
    ["assets/AppIcon.icns", "AppIcon.icns"],
    ["pets.json", "pets.json"],
  ])
    assert(
      fs
        .readFileSync(source)
        .equals(fs.readFileSync(bundle + "Resources/" + name)),
      name + " stale",
    );
  if (process.platform === "darwin")
    execFileSync("codesign", [
      "--verify",
      "--strict",
      "dist/mac/PetCursor.app",
    ]);
}
const clips = ["tap", "tap-right", "tap-both", "fall", "roll"];
for (const voice of new Set(require("./pets.json").map((p) => p.voice))) {
  for (const action of ["meow", "meow-2", "meow-3", "sleep", "purr"]) {
    const clip = (voice === "cat" ? "" : voice + "-") + action;
    if (voice !== "cat")
      assert(
        !fs
          .readFileSync("assets/" + clip + ".wav")
          .equals(fs.readFileSync("assets/" + action + ".wav")),
        clip + " uses cat audio",
      );
    clips.push(clip);
  }
}
const names = {
  "live.html": "LIVE_HTML",
  "engine.js": "LIVE_ENGINE",
  "live.js": "LIVE_SCRIPT",
  "cat.png": "TABBY",
  "noir.png": "NOIR",
  "black.png": "BLACK",
};
function checkAudio(bytes, name) {
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WAVE");
  assert.equal(bytes.readUInt32LE(4) + 8, bytes.length);
  let data;
  for (let pos = 12; pos + 8 <= bytes.length; ) {
    const type = bytes.toString("ascii", pos, pos + 4);
    const n = bytes.readUInt32LE(pos + 4);
    pos += 8;
    if (type === "fmt ") {
      assert.equal(bytes.readUInt16LE(pos), 1, "PCM");
      assert.equal(bytes.readUInt16LE(pos + 2), 1, "mono");
      assert.equal(bytes.readUInt32LE(pos + 4), 44100);
      assert.equal(bytes.readUInt16LE(pos + 14), 16);
    }
    if (type === "data") data = bytes.subarray(pos, pos + n);
    pos += n + (n % 2);
  }
  assert(data && data.length > 4410, name + " missing samples");
  let peak = 0;
  for (let i = 0; i < data.length; i += 2)
    peak = Math.max(peak, Math.abs(data.readInt16LE(i)));
  assert(peak > 500 && peak < 32767, name + " silent or clipped");
}
for (const name of [
  "live.html",
  "engine.js",
  "live.js",
  "black.png",
  "cat.png",
  "noir.png",
  ...clips.map((c) => c + ".wav"),
]) {
  const bytes = fs.readFileSync(
    /\.(png|wav)$/.test(name) ? "assets/" + name : name,
  );
  if (name.endsWith(".wav")) checkAudio(bytes, name);
  if (mac)
    assert(
      bytes.equals(fs.readFileSync(bundle + "Resources/" + name)),
      name + " stale in Mac app",
    );
  const key =
    names[name] || name.slice(0, -4).replaceAll("-", "_").toUpperCase();
  const id = ids["ID_" + key];
  assert(id, "No resource id for " + name);
  const type = name.endsWith(".wav") ? "WAVE" : "10";
  binaries.forEach((resources, i) =>
    assert(
      bytes.equals(resources.get(type + "/" + id) || Buffer.alloc(0)),
      name + " stale or wrong resource ID in " + targets[i],
    ),
  );
}
console.log(
  "Verified " +
    [...(mac ? ["macOS universal"] : []), ...targets].join(", ") +
    " including the runtime, atlases and " +
    clips.length +
    " effects.",
);
