// Local release pipeline. Code signing / notary are opt-in. No auto-publish.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
process.chdir(path.resolve(__dirname, ".."));
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: "inherit" });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "petcursor-release-"));
try {
  run("npm", "run", "test:core");
  run("npm", "run", "draw");
  run("npm", "test");
  const tests = path.join(tmp, "animation");
  run(
    "clang++",
    "-std=c++17",
    "-Wall",
    "-Wextra",
    "-Werror",
    "windows/animation-test.cpp",
    "-o",
    tests,
  );
  run(tests);
  run("./mac/build.sh", "--universal");
  run("dist/mac/PetCursor.app/Contents/MacOS/PetCursor", "--self-test");
  if (process.env.PETCURSOR_LLVM_MINGW && process.env.PETCURSOR_WEBVIEW2_SDK)
    run("./windows/build-cross.sh");
  else if (!process.argv.includes("--existing-windows"))
    throw Error(
      "Set PETCURSOR_LLVM_MINGW and PETCURSOR_WEBVIEW2_SDK or pass --existing-windows with prebuilt EXEs",
    );
  run("npm", "run", "package");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
