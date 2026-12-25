// Usage: node tools/import-voices.cjs [sound-source-directory] (requires ffmpeg)
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { assets, encodeWav, sampleRate } = require("./audio-wav.cjs");
const cues = require("./audio-cues.json");
const voices = new Set(require("../pets.json").map((pet) => pet.voice));

const sourceDir = process.argv[2] || path.join(__dirname, "../.sound/petcursor");
const eventLevels = {
  meow: { rms: 2100, peak: 11000, attack: 0.003, release: 0.035 },
  purr: { rms: 1050, peak: 6500, attack: 0.035, release: 0.12 },
  sleep: { rms: 650, peak: 5000, attack: 0.05, release: 0.18 },
  tap: { rms: 1250, peak: 6000, attack: 0.001, release: 0.025 },
  roll: { rms: 1250, peak: 7500, attack: 0.005, release: 0.045 },
  fall: { rms: 1550, peak: 8000, attack: 0.002, release: 0.05 },
};

function loadRecording(name) {
  const source = path.join(sourceDir, name, name + ".wav");
  if (!fs.existsSync(source)) throw new Error("Missing Sound recording " + source);
  const data = execFileSync("ffmpeg", [
    "-nostdin", "-v", "error", "-i", source, "-map", "0:a:0", "-ac", "1",
    "-ar", String(sampleRate), "-af", "highpass=f=55", "-f", "s16le", "pipe:1",
  ], { maxBuffer: 16 * 1024 * 1024 });
  return Int16Array.from({ length: data.length / 2 }, (_, index) =>
    data.readInt16LE(index * 2),
  );
}

function cutClip(recording, start, end, event, name) {
  const { rms, peak: ceiling, attack, release } = eventLevels[event];
  const from = Math.round(start * sampleRate);
  const to = Math.round(end * sampleRate);
  if (from < 0 || to > recording.length || to - from < sampleRate * 0.06)
    throw new Error("Invalid cue range for " + name);
  const cue = recording.subarray(from, to);
  let peak = 0;
  let power = 0;
  const faded = Float64Array.from(cue, (value, index) => {
    const fade = Math.min(1, index / (attack * sampleRate),
      (cue.length - 1 - index) / (release * sampleRate));
    const sample = fade * value;
    peak = Math.max(peak, Math.abs(sample));
    power += sample * sample;
    return sample;
  });
  if (peak < 32) throw new Error("Silent recording for " + name);
  const gain = rms / Math.sqrt(power / cue.length);
  const knee = ceiling * 0.7;
  const headroom = ceiling - knee;
  return encodeWav(Float64Array.from(faded, (sample) => {
    const scaled = sample * gain;
    const magnitude = Math.abs(scaled);
    if (magnitude <= knee) return scaled;
    return Math.sign(scaled) *
      (knee + headroom * Math.tanh((magnitude - knee) / headroom));
  }));
}

const outputs = new Map();
const recordings = new Map();
function addClips(source, events, prefix = "") {
  for (const [name, event = name] of events) {
    const filename = prefix + name;
    const range = cues[source]?.[name];
    if (!range) throw new Error("Missing cue range for " + filename);
    const [start, end, recordingName = source] = range;
    if (!recordings.has(recordingName))
      recordings.set(recordingName, loadRecording(recordingName));
    outputs.set(filename,
      cutClip(recordings.get(recordingName), start, end, event, filename));
  }
}
for (const voice of voices) {
  addClips(voice, [["meow"], ["purr"], ["sleep"]], voice === "cat" ? "" : voice + "-");
}
addClips("foley", [
  ["tap"], ["tap-right", "tap"], ["tap-both", "tap"], ["roll"], ["fall"],
]);
for (const [name, data] of outputs)
  fs.writeFileSync(path.join(assets, name + ".wav"), data);
