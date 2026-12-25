const { readFile, writeFile, rename, mkdir, mkdtemp, rm } = require("node:fs/promises");
const path = require("node:path");

const cell = 64;
const columns = 8;
const rows = 31;
const width = cell * columns;
const height = cell * rows;
const assets = path.resolve(__dirname, "../assets");

async function writeTemplate(output) {
  const directions = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];
  const labels = [
    ...directions.map((direction) => "Run " + direction),
    "Idle", "Left paw", "Sleep", "Yarn", "Roll", "Sit", "Stretch",
    "Meow", "Purr", "Both paws", "Lie down", "Wake", "Fall", "Right paw",
    "Busy", ...directions.map((direction) => "Walk " + direction),
  ];
  const rowLabels = labels.map((label, i) =>
    `<text x="4" y="${i * cell + 12}">${i} ${label}</text>`,
  );
  const guide = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    '<title>PetCursor sprite guide</title>',
    `<pattern id="cell" width="${cell}" height="${cell}" patternUnits="userSpaceOnUse">`,
    '<path d="M0 0H64V64H0Z" fill="none" stroke="#678091"/>',
    '<path d="M28 32h8m-4 -4v8" fill="none" stroke="#cd4661"/>',
    '</pattern>',
    `<rect width="${width}" height="${height}" fill="url(#cell)"/>`,
    '<g font-family="sans-serif" font-size="9" fill="#325169">',
    ...rowLabels,
    '</g>',
    '</svg>',
  ].join("\n");
  await writeFile(output, guide, { flag: "wx" });
  console.log(path.resolve(output));
}

async function validateAtlas(bytes) {
  const signature = Buffer.from("89504e470d0a1a0a", "hex");
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(signature) ||
      bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("Нужен файл PNG.");
  }
  if (bytes.readUInt32BE(16) !== width || ![height, 55 * cell].includes(bytes.readUInt32BE(20))) {
    throw new Error(`Размер PNG должен быть ${width} × ${height} или ${width} × ${55 * cell} пикселей.`);
  }
  const { createCanvas, loadImage } = require("@napi-rs/canvas");
  const image = await loadImage(bytes);
  const context = createCanvas(width, image.height).getContext("2d");
  context.drawImage(image, 0, 0);
  for (let row = 0; row < image.height / cell; row++) {
    for (let frame = 0; frame < columns; frame++) {
      const { data } = context.getImageData(frame * cell, row * cell, cell, cell);
      let visiblePixels = 0;
      for (let i = 0; i < cell * cell; i++) {
        if (data[i * 4 + 3] < 32) continue;
        visiblePixels++;
        const x = i % cell;
        const y = Math.floor(i / cell);
        if (x === 0 || y === 0 || x === cell - 1 || y === cell - 1) {
          throw new Error(`Ряд ${row}, кадр ${frame} касается границы ячейки. Оставь прозрачный край.`);
        }
      }
      if (visiblePixels <= 300) {
        throw new Error(`Ряд ${row}, кадр ${frame} пустой или слишком маленький.`);
      }
    }
  }
}

async function importAtlas(coat, input) {
  const bytes = await readFile(input);
  await validateAtlas(bytes);

  const name = coat + ".png";
  const target = path.join(assets, name);
  const previous = await readFile(target).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (previous && bytes.equals(previous)) {
    console.log(`${target} уже содержит этот PNG.`);
    return;
  }

  if (previous) {
    const backupRoot = path.join(assets, "sprite-backups");
    await mkdir(backupRoot, { recursive: true });
    const backup = path.join(await mkdtemp(path.join(backupRoot, "atlas-")), name);
    await writeFile(backup, previous);
    console.log(`Резервная копия сохранена в ${backup}`);
  }

  // Replace the atlas atomically. The staging directory shares its volume.
  const staging = await mkdtemp(path.join(assets, ".atlas-"));
  try {
    const staged = path.join(staging, name);
    await writeFile(staged, bytes);
    await rename(staged, target);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  console.log(`Атлас обновлён в ${target}`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 2 && args[0] === "--template") {
    await writeTemplate(args[1]);
  } else if (args.length === 2 && ["cat", "black", "noir"].includes(args[0])) {
    await importAtlas(args[0], args[1]);
  } else {
    const usage = [
      "node tools/import-sprites.cjs --template <выход.svg>",
      "node tools/import-sprites.cjs <cat|black|noir> <атлас.png>",
    ].join("\n");
    throw new Error(usage);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
