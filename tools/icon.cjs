// Artwork in 1024-unit space, with native padding for the Mac dock.
const { createCanvas, Path2D } = require("@napi-rs/canvas");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const assets = path.resolve(__dirname, "../assets");
function artwork(size, padding) {
  const c = createCanvas(size, size),
    g = c.getContext("2d");
  g.scale(size / 1024, size / 1024);
  g.translate(padding, padding);
  const scale = (1024 - padding * 2) / 1024;
  g.scale(scale, scale);
  function shape(d, fill, stroke, width = 10) {
    const p = new Path2D(d);
    g.fillStyle = fill;
    g.fill(p);
    if (stroke) {
      g.lineJoin = "round";
      g.lineWidth = width;
      g.strokeStyle = stroke;
      g.stroke(p);
    }
  }
  function oval(x, y, w, h, color, angle = 0) {
    g.beginPath();
    g.fillStyle = color;
    g.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
    g.fill();
  }
  const sky = g.createLinearGradient(150, 0, 740, 1024);
  sky.addColorStop(0, "#9c84ff");
  sky.addColorStop(1, "#4e36c6");
  const tile =
    "M512 0C937 0 1024 87 1024 512S937 1024 512 1024 0 937 0 512 87 0 512 0";
  if (padding) {
    g.shadowColor = "#38141f42";
    g.shadowBlur = size * 0.025;
    g.shadowOffsetY = size * 0.02;
  }
  shape(tile, sky);
  g.shadowColor = "transparent";
  // A paw and a cursor share the same diagonal. The large counters survive
  // downsampling to a 16 px menu icon.
  g.save();
  g.translate(456, 446);
  g.rotate(-0.24);
  g.shadowColor = "#210e6533";
  g.shadowBlur = size * 0.015;
  g.shadowOffsetY = size * 0.012;
  const cream = "#fff8e9";
  oval(-262, -78, 77, 103, cream, -0.38);
  oval(-95, -219, 83, 119, cream, -0.12);
  oval(95, -219, 83, 119, cream, 0.12);
  oval(262, -78, 77, 103, cream, 0.38);
  shape(
    "M0 -76 C-98 -76 -136 0 -192 60 C-298 170 -270 298 -147 294 C-70 290 -37 250 0 250 C53 250 78 294 152 294 C266 294 306 165 195 53 C135 -7 107 -76 0 -76Z",
    cream,
  );
  g.restore();
  g.shadowColor = "#27124f45";
  g.shadowBlur = size * 0.01;
  g.shadowOffsetY = size * 0.014;
  shape(
    "M476 468 L910 644 L748 695 L851 858 L741 927 L640 761 L525 883Z",
    "#80f2cc",
    "#302167",
    34,
  );
  return c.toBuffer("image/png");
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "petcursor-"));
try {
  const dir = path.join(tmp, "AppIcon.iconset");
  fs.mkdirSync(dir);
  for (const px of [16, 32, 128, 256, 512])
    for (const factor of [1, 2])
      fs.writeFileSync(
        path.join(
          dir,
          "icon_" + px + "x" + px + (factor === 2 ? "@2x" : "") + ".png",
        ),
        artwork(px * factor, 94),
      );
  if (process.platform === "darwin")
    execFileSync("iconutil", [
      "-c",
      "icns",
      dir,
      "-o",
      path.join(assets, "AppIcon.icns"),
    ]);
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  const parts = sizes.map((s, i) => {
    const png = artwork(s, 24),
      j = 6 + i * 16;
    header[j] = header[j + 1] = s % 256;
    header.writeUInt16LE(1, j + 4);
    header.writeUInt16LE(32, j + 6);
    header.writeUInt32LE(png.length, j + 8);
    header.writeUInt32LE(offset, j + 12);
    offset += png.length;
    return png;
  });
  fs.writeFileSync(
    path.join(assets, "AppIcon.ico"),
    Buffer.concat([header, ...parts]),
  );
  fs.writeFileSync(path.join(assets, "AppIcon.png"), artwork(256, 24));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
