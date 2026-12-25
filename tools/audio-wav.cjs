const fs = require("node:fs");
const path = require("node:path");

const sampleRate = 44100;
const assets = path.join(__dirname, "../assets");

function readWav(file) {
  const wav = fs.readFileSync(file);
  if (wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE")
    throw new Error("Expected a WAV file: " + file);
  let pcm;
  let validFormat = false;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const chunk = wav.toString("ascii", offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end > wav.length) break;
    if (chunk === "fmt " && size >= 16) {
      validFormat = wav.readUInt16LE(start) === 1 &&
        wav.readUInt16LE(start + 2) === 1 &&
        wav.readUInt32LE(start + 4) === sampleRate &&
        wav.readUInt16LE(start + 14) === 16;
    }
    if (chunk === "data") pcm = wav.subarray(start, end);
    offset = end + (size % 2);
  }
  if (!validFormat || !pcm?.length || pcm.length % 2)
    throw new Error("Expected mono 44.1 kHz 16-bit PCM: " + file);
  return Int16Array.from({ length: pcm.length / 2 }, (_, index) =>
    pcm.readInt16LE(index * 2),
  );
}

function encodeWav(samples) {
  const pcmSize = samples.length * 2;
  const wav = Buffer.alloc(44 + pcmSize);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(pcmSize, 40);
  for (const [index, sample] of samples.entries())
    wav.writeInt16LE(Math.round(Math.max(-32767, Math.min(32767, sample))), 44 + index * 2);
  return wav;
}

module.exports = { assets, encodeWav, readWav, sampleRate };
