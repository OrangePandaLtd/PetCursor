const { chromium } = require("playwright-core");
const fs = require("node:fs/promises");
const path = require("node:path");

async function exportCoat(coat) {
  const actions = [
    "idle",
    "pawLeft",
    "sleep",
    "carry",
    "roll",
    "sit",
    "stretch",
    "meow",
    "purr360",
    "pawBoth",
    "lieDown",
    "wake",
    "spinFall",
    "pawRight",
    "loading",
  ];
  const sheet = document.createElement("canvas");
  sheet.width = 512;
  sheet.height = 55 * 64;
  const out = sheet.getContext("2d");
  const tile = document.createElement("canvas");
  tile.width = tile.height = 320;
  const ctx = tile.getContext("2d", { willReadFrequently: true });
  PetClips.animal = "cat";
  for (let row = 0; row < 55; row++) {
    const tap = row >= 31;
    const dir = tap
      ? Math.floor((row - 31) / 3)
      : row >= 23
        ? row - 23
        : row < 8
          ? row
          : 2;
    const name = tap
      ? ["pawLeft", "pawBoth", "pawRight"][(row - 31) % 3]
      : row < 8
        ? "run"
        : row >= 23
          ? "walk"
          : actions[row - 8];

    const clip = PetClips.clips[name];
    let size = 222;
    const frames = [];
    const yaw = ((2 - dir) * Math.PI) / 4;
    for (let f = 0; f < 8; f++) {
      ctx.clearRect(0, 0, 320, 320);
      const pose = clip.pose(f / (clip.loop ? 8 : 7), yaw, coat);
      PetRenderer.draw(ctx, pose, {
        x: 160,
        y: 215,
        scale: 1.6,
        coat,
        shadow: false,
      });
      if (row === 11) PetRuntime.drawItem(ctx, coat, 160, 235, 22, f / 4);
      const data = ctx.getImageData(0, 0, 320, 320).data;
      let radius = 0;
      for (let i = 0; i < data.length / 4; i++) {
        if (data[i * 4 + 3] > 10)
          radius = Math.max(
            radius,
            Math.abs((i % 320) - 160),
            Math.abs(Math.floor(i / 320) - 160),
          );
      }
      size = Math.max(size, 2 * radius + 14);
      frames.push(await createImageBitmap(tile));
    }
    for (const [f, frame] of frames.entries()) {
      out.drawImage(
        frame,
        160 - size / 2,
        160 - size / 2,
        size,
        size,
        f * 64,
        row * 64,
        64,
        64,
      );
    }
  }
  return sheet.toDataURL().split(",")[1];
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ path: path.resolve(__dirname, "../engine.js") });
    for (const [coat, file] of [
      ["black", "noir"],
      ["orange", "cat"],
      ["charcoal", "black"],
    ]) {
      const data = await page.evaluate(exportCoat, coat);
      await fs.writeFile(
        path.resolve(__dirname, "../assets", file + ".png"),
        Buffer.from(data, "base64"),
      );
    }
  } finally {
    await browser.close();
  }
})();
