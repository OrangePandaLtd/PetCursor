// Rebuild the two alternate calls from each PetCursor voice's base clip.
const fs = require("node:fs");
const path = require("node:path");
const { assets, encodeWav, readWav } = require("./audio-wav.cjs");

function remix(source, rate, bend) {
  const count = Math.ceil(source.length / rate);
  return Float64Array.from({ length: count }, (_, index) => {
    const position = index / (count - 1);
    const sample = (index + Math.sin(position * 2 * Math.PI) * bend * count) * rate;
    const start = Math.floor(sample);
    const first = source[start] ?? 0;
    const second = source[start + 1] ?? 0;
    return first + (second - first) * (sample - start);
  });
}

const outputs = new Map();
for (const voice of new Set(require("../pets.json").map((pet) => pet.voice))) {
  const base = (voice === "cat" ? "" : voice + "-") + "meow";
  const source = readWav(path.join(assets, base + ".wav"));
  outputs.set(base + "-2", encodeWav(remix(source, 1.12, 0.012)));
  outputs.set(base + "-3", encodeWav(remix(source, 0.89, -0.009)));
}
for (const [name, data] of outputs)
  fs.writeFileSync(path.join(assets, name + ".wav"), data);
