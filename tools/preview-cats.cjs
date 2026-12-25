const { chromium } = require("playwright-core");
const fs = require("node:fs/promises");
const path = require("node:path");

function drawSheet(ids) {
  const canvas = document.createElement("canvas");
  canvas.width = 1152;
  canvas.height = 668;
  const ctx = canvas.getContext("2d");
  const ink = "#302640";
  const mutedInk = "#486658";
  const cursorScale = 64 / 110;

  function label(value, x, y, font, color = ink) {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  ctx.fillStyle = "#f3f0f9";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  label("Коты PetCursor", 36, 61, "700 36px system-ui");

  for (const [index, id] of ids.entries()) {
    const x = 36 + (index % 3) * 368;
    const y = 88 + Math.floor(index / 3) * 282;
    ctx.beginPath();
    ctx.roundRect(x, y, 344, 260, 22);
    ctx.fillStyle = "#d5ebdf";
    ctx.fill();

    label(PetRuntime.byId.get(id).title, x + 22, y + 40, "650 22px system-ui");

    const pose = PetRuntime.pose(id, "idle", 0.36, -0.64);
    PetRenderer.draw(ctx, pose, { x: x + 117, y: y + 218, scale: 1.76 });

    ctx.beginPath();
    ctx.roundRect(x + 204, y + 120, 120, 120, 15);
    ctx.fillStyle = "#ecf6ee";
    ctx.fill();
    PetRenderer.draw(ctx, pose, { x: x + 264, y: y + 199, scale: cursorScale });
    ctx.textAlign = "center";
    label("Размер курсора", x + 264, y + 223, "500 13px system-ui", mutedInk);
    ctx.textAlign = "start";
  }
  return canvas.toDataURL("image/png").split(",")[1];
}

async function main() {
  const root = path.resolve(__dirname, "..");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ path: path.join(root, "engine.js") });
    const data = await page.evaluate(drawSheet, [
      "orange",
      "black",
      "snow",
      "charcoal",
      "silver",
      "cocoa",
    ]);
    const dist = path.join(root, "dist");
    await fs.mkdir(dist, { recursive: true });
    await fs.writeFile(
      path.join(dist, "PetCursor-cats.png"),
      Buffer.from(data, "base64"),
    );
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
