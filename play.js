const $ = (id) => document.getElementById(id);
const directions = ["→", "↘", "↓", "↙", "←", "↖", "↑", "↗"];
const regularRows = [
  ["idle", "Покой", 5],
  ["pawLeft", "Левая лапа", 19],
  ["sleep", "Сон", 3],
  ["stretch", "Клубок", 10],
  ["roll", "Кувырок", 13],
  ["sit", "Сидит", 4],
  ["stretch", "Потягивается", 6],
  ["meow", "Мяукает", 8],
  ["purr360", "Мурлычет", 6],
  ["pawBoth", "Обе лапы", 16],
  ["lieDown", "Ложится", 8],
  ["wake", "Просыпается", 10],
  ["spinFall", "Кружится и падает", 8],
  ["pawRight", "Правая лапа", 19],
  ["loading", "Загрузка", 6],
];
const runRows = directions.map((arrow, direction) => ["run", "Бег " + arrow, 18, direction]);
const walkRows = directions.map((arrow, direction) => ["walk", "Шаг " + arrow, 11, direction]);
const pawRows = directions.flatMap((arrow, direction) =>
  [regularRows[1], regularRows[9], regularRows[13]].map(([clip, label, fps]) =>
    [clip, label + " " + arrow, fps, direction],
  ),
);
const frameRows = [...runRows, ...regularRows, ...walkRows, ...pawRows];
const tileSize = 64;
const frameCount = 8;
const atlasWidth = frameCount * tileSize;
const builtInAtlases = { cat: "cat", noir: "noir", black: "black" };
const legacyCoats = { orange: "cat", black: "noir", charcoal: "black" };
const pets = new Map(PetRuntime.pets.map((pet) => [legacyCoats[pet.id] ?? pet.id, pet]));
const dogVoiceNames = { meow: "Лает", purr360: "Довольно дышит" };
const voiceNames = {
  dog: dogVoiceNames,
  pug: dogVoiceNames,
  dachshund: dogVoiceNames,
  redpanda: { meow: "Попискивает", purr360: "Хрустит бамбуком" },
  fennec: { meow: "Тявкает", purr360: "Довольно дышит" },
  raccoon: { meow: "Урчит", purr360: "Хрустит яблоком" },
  otter: { meow: "Чирикает", purr360: "Хрустит" },
  hamster: { meow: "Пищит", purr360: "Грызёт" },
  rabbit: { meow: "Стучит лапой", purr360: "Жуёт" },
};
const animationReady = new Set(["idle", "sit", "walk", "run"]);
const reactions = {
  groom: "Умывается",
  yawn: "Зевает",
  scratch: "Чешется",
  chase: "Ловит хвост",
  peek: "Выглядывает",
  pounce: "Прыгает",
  sneak: "Крадётся",
  typing: "Реакция на печать",
  charging: "Реакция на зарядку",
  lowBattery: "Мало заряда",
  return: "Встречает",
  file: "Нюхает файл",
};
const reactionLabels = {
  ...reactions,
  sniff: "Принюхивается",
  nibble: "Грызёт",
  ears: "Шевелит ушами",
  dig: "Копает",
  pant: "Тяжело дышит",
};
const actions = [
  { id: "move", label: "Движение", clip: "walk", still: 0.3, states: ["walk", "run"] },
  { id: "left", label: "Левый клик", clip: "pawLeft", still: 0.27 },
  { id: "right", label: "Правый клик", clip: "pawRight", still: 0.27 },
  { id: "middle", label: "Средний клик", clip: "pawBoth", still: 0.27 },
  { id: "drag", label: "Потянуть за игрушку", clip: "stretch", still: 0.2 },
  { id: "load", label: "Загрузка", clip: "loading", still: 0 },
  { id: "scroll", label: "Прокрутка", clip: "roll", still: 0.86 },
  { id: "volume", label: "Громкость", clip: "meow", still: 0.4 },
  { id: "gentle", label: "Слегка тряхнуть", clip: "purr360", still: 0.18 },
  { id: "hard", label: "Резко тряхнуть", clip: "spinFall", still: 0.74 },
  { id: "rest", label: "Отдых", clip: "sleep", still: 0.4, states: ["sit", "lieDown", "sleep", "wake"] },
];

const playground = $("play");
const field = $("field");
const pet = $("pet");
const context = pet.getContext("2d");
const pointerCanvas = $("pointer");
const pointerContext = pointerCanvas.getContext("2d");
const playgroundStatus = $("status");
const diagnostic = $("diagnostic");
const sheet = $("sheet");
const rows = $("rows");
const preview = $("preview");
const count = $("count");
const save = $("save");
const coatSelect = $("coat");
const size = $("size");
const volume = $("volume");
const soundButton = $("sound");
const settings = $("settings");
const preferences = $("preferences");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const storageKey = "petcursor-preferences-v1";
const optionValues = {
  sleepSeconds: [0, 10, 15, 30, 60, 120],
  fps: [0, 60, 120, 144, 240],
  frameSpeed: [0.25, 0.5, 1, 2],
};
const ranges = {
  size: [24, 180],
  volume: [0, 100],
  sensitivity: [0.5, 2],
  speed: [0.5, 2],
  distance: [0.5, 2],
  opacity: [15, 100],
  clickVolume: [0, 100],
  motionVolume: [0, 100],
  voiceVolume: [0, 100],
  restVolume: [0, 100],
  shakeVolume: [0, 100],
};
const defaults = {
  coat: "noir",
  size: 96,
  sound: true,
  volume: 50,
  sleepSeconds: 30,
  sensitivity: 1,
  speed: 1,
  distance: 1,
  precise: false,
  opacity: 100,
  soundVoice: true,
  soundClick: true,
  clickVolume: 100,
  motionVolume: 100,
  voiceVolume: 100,
  restVolume: 100,
  shakeVolume: 100,
  soundShake: true,
  soundEffects: true,
  soundRest: true,
  night: false,
  energy: false,
  diagnostics: false,
  fps: 60,
  frameSpeed: 1,
  reducedMotion: false,
  personality: true,
};

function loadPrefs() {
  const result = { ...defaults };
  try {
    const oldSound = localStorage.getItem("lapka-sound");
    const oldVolume = localStorage.getItem("lapka-volume");
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? localStorage.getItem("lapka-preferences-v1"));
    if (oldSound === "off") result.sound = false;
    if (oldVolume !== null && Number.isFinite(Number(oldVolume))) {
      result.volume = Math.max(0, Math.min(100, Number(oldVolume)));
    }
    for (const [key, value] of Object.entries(stored ?? {})) {
      if (!Object.hasOwn(defaults, key)) continue;
      if (key === "coat" && pets.has(value)) result.coat = value;
      if (typeof defaults[key] === "boolean" && typeof value === "boolean") result[key] = value;
      if (optionValues[key]?.includes(value)) result[key] = value;
      if (ranges[key] && Number.isFinite(value)) {
        const [minimum, maximum] = ranges[key];
        result[key] = Math.max(minimum, Math.min(maximum, value));
      }
    }
  } catch {}
  return result;
}

let prefs = loadPrefs();
function savePrefs() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(prefs));
  } catch {}
}

const cats = document.createElement("optgroup");
const otherPets = document.createElement("optgroup");
cats.label = "Коты";
otherPets.label = "Другие питомцы";
for (const [value, { title, animal }] of pets) {
  const group = animal === "cat" ? cats : otherPets;
  group.append(new Option(title, value));
}
coatSelect.append(cats, otherPets);
const currentPet = () => pets.get(prefs.coat);
const animalScale = () => PetRenderer.species[PetClips.animal].scale;
const scale = () => prefs.size * 1.16 / 96 * animalScale();
const voiceName = (state) => voiceNames[PetClips.animal]?.[state];
const itemNames = { none: "Перетаскивание", yarn: "Клубок", ball: "Мяч", bone: "Косточка", stick: "Палочка", seed: "Семечко", carrot: "Морковь", bamboo: "Бамбук", apple: "Яблоко", shell: "Ракушка" };
const itemName = () => itemNames[currentPet().item];
const rowName = (row) => row === 11 ? itemName() : voiceName(frameRows[row][0]) ?? frameRows[row][1];
const drawMarker = createPointerMarker();
const elevationSine = Math.sin(Math.asin(0.38));
const elevationCosine = Math.cos(Math.asin(0.38));
let controller;
let held = null;
let keyboardPointer = null;
let surfacePointer = null;
let toyDemoUntil = 0;
let queuedReaction = null;
let hiddenAt = null;
let lastFileReaction = -Infinity;
let frame = 0;
let selected = 8;
let playing = true;
let stamp = 0;
let lastPaint;
let nextPaint;
let animationRequest;
let meterStart;
let meterFrames = 0;
let wasReducedMotion = false;

const sound = new Audio();
const sounds = { sleep: "sleep", roll: "roll", purr360: "purr", spinFall: "fall" };
const soundCategories = {
  meow: "soundVoice",
  sleep: "soundRest",
  purr: "soundShake",
  tap: "soundClick",
  "tap-right": "soundClick",
  "tap-both": "soundClick",
  roll: "soundEffects",
  fall: "soundShake",
};
const lastVoiceVariant = new Map();
let activeSound;
let lastSoundAt = -Infinity;
let lastSound;
let lastClickAt = -Infinity;
let clickDamping = 1;

function soundAllowed(clip) {
  const category = soundCategories[clip];
  const loud = category === "soundEffects" || category === "soundClick" || clip === "fall";
  return category && prefs.sound && prefs[category] && (!prefs.night || !loud);
}

let fadeRequest;
function fadeSound() {
  if (sound.paused) return;
  const volume = sound.volume;
  const start = performance.now();
  cancelAnimationFrame(fadeRequest);
  function fade(now) {
    const remaining = Math.min(1, 1 - (now - start) / 115);
    if (remaining <= 0) return stopSound();
    sound.volume = volume * remaining;
    fadeRequest = requestAnimationFrame(fade);
  }
  fadeRequest = requestAnimationFrame(fade);
}

function stopSound() {
  cancelAnimationFrame(fadeRequest);
  sound.pause();
  sound.currentTime = 0;
  activeSound = undefined;
}

function playSound(clip) {
  if (!soundAllowed(clip) || document.hidden || playground.hidden) return;
  const prefix = currentPet().voice;
  const category = soundCategories[clip];
  const vocal = clip === "meow" || clip === "purr" || clip === "sleep";
  const name = prefix !== "cat" && vocal ? prefix + "-" + clip : clip;
  const now = performance.now();
  const clickInterval = now - lastClickAt;
  if (category === "soundClick") lastClickAt = now;
  if (name === lastSound && now - lastSoundAt < 120) return;
  if (category === "soundClick") clickDamping = Math.max(0.4, Math.min(1, clickInterval / 350));
  stopSound();
  lastSound = name;
  lastSoundAt = now;
  activeSound = clip;
  updateSoundVolume();
  let asset = name;
  if (clip === "meow") {
    const previous = lastVoiceVariant.get(name);
    const choices = [1, 2, 3].filter((variant) => variant !== previous);
    const variant = previous === undefined ? 1 : choices[Math.floor(Math.random() * choices.length)];
    if (variant > 1) asset += "-" + variant;
    lastVoiceVariant.set(name, variant);
  }
  const source = new URL(`assets/${asset}.wav`, location.href).href;
  if (sound.src !== source) sound.src = source;
  // Browsers allow playback after a user interaction.
  sound.play().catch(() => {});
}

function updateSoundVolume() {
  const category = soundCategories[activeSound];
  let ratio = 1;
  if (category === "soundClick") ratio = prefs.clickVolume / 100 * clickDamping;
  if (category === "soundEffects") ratio = prefs.motionVolume / 100;
  if (category === "soundVoice") ratio = prefs.voiceVolume / 100;
  if (category === "soundRest") ratio = prefs.restVolume / 100;
  if (category === "soundShake") ratio = prefs.shakeVolume / 100;
  sound.volume = prefs.volume / 100 * ratio * (prefs.night ? 0.25 : 1);
}

function updateSound() {
  soundButton.setAttribute("aria-pressed", String(prefs.sound));
  soundButton.title = prefs.sound ? "Выключить звук питомца" : "Включить звук питомца";
  updateSoundVolume();
  if (!soundAllowed(activeSound)) stopSound();
}

function setPref(key, value) {
  if (prefs[key] === value) return;
  prefs[key] = value;
  savePrefs();
  if (key === "coat") changeCoat();
  if (key === "size") controller.setScale(scale());
  if (["sleepSeconds", "sensitivity", "speed", "distance", "precise", "reducedMotion", "personality"].includes(key)) {
    configureController();
  }
  if (key === "frameSpeed") stamp = performance.now();
  if (key === "fps" || key === "energy" || key === "diagnostics") resetPaintClock();
  if (key.startsWith("sound") || key.toLowerCase().endsWith("volume") || key === "night") updateSound();
  if (key === "opacity") pet.style.opacity = prefs.opacity / 100;
  if (key === "precise") pointerCanvas.hidden = !prefs.precise;
  if (key === "diagnostics") diagnostic.hidden = !prefs.diagnostics;
}

const numericLabels = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
function updateSettingLabel(input) {
  const label = $(input.id + "Value");
  if (!label) return;
  label.value = numericLabels.format(input.value) + (input.max === "100" ? " %" : "×");
  input.setAttribute("aria-valuetext", label.value);
}
function syncControls() {
  coatSelect.value = prefs.coat;
  size.value = prefs.size;
  volume.value = prefs.volume;
  $("speed").value = prefs.frameSpeed;
  for (const input of preferences.querySelectorAll("[data-pref]")) {
    const value = prefs[input.dataset.pref];
    if (typeof value === "boolean") input.checked = value;
    else input.value = value;
    updateSettingLabel(input);
  }
  pet.style.opacity = prefs.opacity / 100;
  diagnostic.hidden = !prefs.diagnostics;
  pointerCanvas.hidden = !prefs.precise;
  updateSound();
}

preferences.addEventListener("input", (event) => {
  const input = event.target;
  const key = input.dataset.pref;
  if (!key) return;
  setPref(key, input.type === "checkbox" ? input.checked : Number(input.value));
  updateSettingLabel(input);
});
preferences.addEventListener("submit", (event) => event.preventDefault());
$("settingsButton").onclick = () => settings.showModal();
$("settingsClose").onclick = () => settings.close();
settings.addEventListener("click", (event) => {
  if (event.target !== settings) return;
  const box = settings.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) {
    settings.close();
  }
});
$("resetSettings").onclick = () => {
  const oldCoat = prefs.coat;
  prefs = { ...defaults };
  savePrefs();
  syncControls();
  if (oldCoat !== prefs.coat) changeCoat();
  else {
    controller.setScale(scale());
    configureController();
  }
  stamp = performance.now();
  resetPaintClock();
};
coatSelect.onchange = () => setPref("coat", coatSelect.value);
size.oninput = () => setPref("size", Number(size.value));
volume.oninput = () => setPref("volume", Number(volume.value));
volume.onchange = () => {
  if (!playground.hidden) controller.meow(prefs.volume / 100);
};
soundButton.onclick = () => setPref("sound", !prefs.sound);
$("speed").onchange = () => setPref("frameSpeed", Number($("speed").value));
reducedMotion.addEventListener("change", configureController);

function configureController() {
  const config = { ...prefs, reducedMotion: prefs.reducedMotion || reducedMotion.matches };
  PetRuntime.configure(controller, currentPet().id, config);
  $("reactions").disabled = config.reducedMotion;
  $("motionHint").hidden = !config.reducedMotion;
  if (config.reducedMotion && !wasReducedMotion) {
    queuedReaction = null;
    play(false);
  }
  wasReducedMotion = config.reducedMotion;
}

function makeController(previous) {
  const box = field.getBoundingClientRect();
  const controller = PetController.create({
    x: previous?.hotspot.x ?? box.width / 2,
    y: previous?.hotspot.y ?? box.height * 0.54,
    ...(previous && { heading: previous.pose.yaw }),
    scale: scale(),
    reducedMotion: prefs.reducedMotion || reducedMotion.matches,
  });
  controller.on("state", ({ state, prev }) => {
    if (["sleep", "purr360", "roll"].includes(prev) && activeSound === sounds[prev]) fadeSound();
    playSound(sounds[state]);
    for (const { button, clip, states } of actions) {
      button.classList.toggle("active", states ? states.includes(state) : clip === state);
    }
  });
  controller.on("hit", (event) => playSound({ right: "tap-right", both: "tap-both" }[event?.side] ?? "tap"));
  controller.on("meow", () => playSound("meow"));
  for (const { button } of actions) button.classList.remove("active");
  return controller;
}

function changeCoat() {
  const selectedPet = currentPet();
  const previous = controller?.update(0, performance.now());
  if (controller) resetInput();
  PetRenderer.coat = selectedPet.id;
  if (!controller || PetClips.animal !== selectedPet.animal) {
    PetClips.animal = selectedPet.animal;
    controller = makeController(previous);
  }
  configureController();
  lastSound = undefined;
  $("petName").textContent = selectedPet.title;
  changeSheet();
  drawActionPreviews();
}

function drawClip(ctx, clip, time, yaw, x, y, spriteScale, selectedPet = currentPet()) {
  const pose = clip.pose(time, yaw, selectedPet.id);
  PetRenderer.draw(ctx, pose, {
    x, y,
    coat: selectedPet.id,
    scale: spriteScale * PetRenderer.species[selectedPet.animal].scale,
  });
}

function drawItem(ctx, x, y, radius, angle, selectedPet = currentPet()) {
  PetRuntime.drawItem(ctx, selectedPet.id, x, y, radius, angle);
}

function drawVectorFrame(ctx, row, frame, size, offsetX = 0, offsetY = 0, selectedPet = currentPet()) {
  const [name, , , direction = 2] = frameRows[row];
  const clip = PetClips.clips[row === 11 ? "carry" : name];
  if (row === 11) drawItem(ctx, offsetX + 23 * size, offsetY + 46 * size, 7 * size, frame / 4, selectedPet);
  drawClip(ctx, clip, frame / (clip.loop ? frameCount : frameCount - 1), (2 - direction) * Math.PI / 4,
    offsetX + 32 * size, offsetY + 46 * size, 0.35 * size, selectedPet);
}

let atlas = null;
let atlasAttempt = null;
let sheetVersion = 0;
let exportInProgress = false;
const rendered = new WeakMap();
function hasRasterRow(row) {
  return atlas && (row + 1) * tileSize <= atlas.naturalHeight;
}
function paint() {
  const key = [sheetVersion, selected, frame].join("/");
  if (rendered.get(preview) !== key) {
    const ctx = preview.getContext("2d");
    const w = preview.width;
    ctx.clearRect(0, 0, w, w);
    if (hasRasterRow(selected)) {
      ctx.drawImage(atlas, tileSize * frame, tileSize * selected, tileSize, tileSize, 0, 0, w, w);
    } else drawVectorFrame(ctx, selected, frame, w / tileSize);
    rendered.set(preview, key);
  }
  const label = rowName(selected) + " · " + (frame + 1) + "/" + frameCount;
  if (count.value !== label) count.value = label;
}

function drawVectorRow(ctx, row, offsetY = 0, selectedPet = currentPet()) {
  for (let f = 0; f < frameCount; f++) {
    const x = f * tileSize;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, offsetY, tileSize, tileSize);
    ctx.clip();
    drawVectorFrame(ctx, row, f, 1, x, offsetY, selectedPet);
    ctx.restore();
  }
}

// Both kinds of rows are rasterized when they approach the visible area.
const rowObserver = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting || !target.isConnected || sheet.hidden) continue;
    rowObserver.unobserve(target);
    const ctx = target.getContext("2d");
    const row = Number(target.parentElement.value);
    ctx.clearRect(0, 0, atlasWidth, tileSize);
    if (hasRasterRow(row)) {
      ctx.drawImage(atlas, 0, row * tileSize, atlasWidth, tileSize, 0, 0, atlasWidth, tileSize);
    } else drawVectorRow(ctx, row);
    target.dataset.drawn = "";
  }
}, { rootMargin: "120px 0px" });

function observeRows() {
  rowObserver.disconnect();
  if (sheet.hidden) return;
  for (const canvas of rows.querySelectorAll("canvas:not([data-drawn])")) rowObserver.observe(canvas);
}

function select(row, firstFrame = 0) {
  selected = row;
  frame = firstFrame;
  stamp = performance.now();
  for (const button of rows.children) button.setAttribute("aria-pressed", String(Number(button.value) === row));
  paint();
}

function buildFrameRows() {
  const fragment = document.createDocumentFragment();
  for (const [row] of frameRows.entries()) {
    const button = document.createElement("button");
    const canvas = document.createElement("canvas");
    button.type = "button";
    button.value = row;
    button.textContent = rowName(row);
    button.setAttribute("aria-pressed", String(row === selected));
    canvas.width = atlasWidth;
    canvas.height = tileSize;
    canvas.setAttribute("aria-hidden", "true");
    button.append(canvas);
    button.onclick = (event) => {
      if (event.target === canvas) {
        const fraction = event.offsetX / canvas.clientWidth;
        select(row, Math.max(0, Math.min(frameCount - 1, Math.floor(fraction * frameCount))));
        play(false);
      } else select(row);
    };
    fragment.append(button);
  }
  rows.append(fragment);
}

function openSheet() {
  if (!rows.childElementCount) buildFrameRows();
  observeRows();
  paint();
  const asset = builtInAtlases[prefs.coat];
  if (!asset || atlasAttempt) return;
  const image = new Image();
  atlasAttempt = image;
  image.src = `assets/${asset}.png`;
  image.decode().then(() => {
    if (atlasAttempt !== image || image.naturalWidth !== atlasWidth ||
      ![31, frameRows.length].includes(image.naturalHeight / tileSize)) return;
    atlas = image;
    sheetVersion++;
    // Keep focus and scroll on the selected row when the PNG replaces vectors.
    preview.width = preview.width;
    for (const canvas of rows.querySelectorAll("[data-drawn]")) {
      if (hasRasterRow(Number(canvas.parentElement.value))) delete canvas.dataset.drawn;
    }
    observeRows();
    if (!sheet.hidden) paint();
  }).catch(() => {
    // The vector sheet stays usable if the bitmap cannot be decoded.
  });
}

function changeSheet() {
  rowObserver.disconnect();
  rows.replaceChildren();
  preview.width = preview.width;
  atlasAttempt = atlas = null;
  sheetVersion++;
  if (!exportInProgress) $("exportStatus").textContent = "";
  if (!sheet.hidden) openSheet();
}

async function createAtlas(selectedPet) {
  const canvas = document.createElement("canvas");
  canvas.width = atlasWidth;
  canvas.height = frameRows.length * tileSize;
  const ctx = canvas.getContext("2d");
  for (let row = 0; row < frameRows.length; row++) {
    // Yield to controls while keeping the chosen pet independent of later selection.
    if (row % 5 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    const activeAnimal = PetClips.animal;
    PetClips.animal = selectedPet.animal;
    try {
      drawVectorRow(ctx, row, row * tileSize, selectedPet);
    } finally {
      PetClips.animal = activeAnimal;
    }
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png");
  });
}

save.onclick = async () => {
  if (exportInProgress) return;
  const activeAtlas = atlas;
  const filename = prefs.coat + ".png";
  const selectedPet = currentPet();
  const link = document.createElement("a");
  const message = $("exportStatus");
  link.download = filename;
  exportInProgress = true;
  save.disabled = true;
  try {
    if (location.protocol !== "file:" && activeAtlas?.naturalHeight === frameRows.length * tileSize) {
      link.href = activeAtlas.src;
    }
    else {
      message.textContent = "Готовим PNG…";
      link.href = URL.createObjectURL(await createAtlas(selectedPet));
    }
    document.body.append(link);
    link.click();
    message.textContent = "PNG готов.";
  } catch {
    message.textContent = "Не удалось создать PNG. Попробуй ещё раз.";
  } finally {
    if (link.protocol === "blob:") setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    link.remove();
    exportInProgress = false;
    save.disabled = false;
  }
};

function tab() {
  const showedSheet = !sheet.hidden;
  const showSheet = location.hash === "#sheet";
  playground.hidden = showSheet;
  sheet.hidden = !showSheet;
  if (showSheet) {
    resetInput();
    stamp = performance.now();
    openSheet();
  } else {
    rowObserver.disconnect();
    resetPaintClock();
  }
  for (const [button, active] of [[$("playTab"), !showSheet], [$("sheetTab"), showSheet]]) {
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  if (showedSheet !== showSheet) window.scrollTo(0, 0);
}
window.addEventListener("hashchange", tab);

function play(value) {
  playing = value;
  stamp = performance.now();
  $("pause").textContent = value ? "Пауза" : "Пуск";
}
function stepFrame(step) {
  play(false);
  frame = (frame + step + frameCount) % frameCount;
  paint();
}
$("pause").onclick = () => play(!playing);
$("prev").onclick = () => stepFrame(-1);
$("next").onclick = () => stepFrame(1);

for (const action of actions) {
  const button = document.createElement("button");
  const canvas = document.createElement("canvas");
  const text = document.createElement("span");
  button.id = `demo-${action.id}`;
  button.type = "button";
  canvas.setAttribute("aria-hidden", "true");
  text.textContent = action.label;
  button.append(canvas, text);
  button.onclick = () => {
    queuedReaction = null;
    if (action.id !== "drag") {
      stopToyDemo();
      controller.trigger(action.clip);
      return;
    }
    if (grabToy()) toyDemoUntil = performance.now() + 2400;
  };
  $("actions").append(button);
  action.button = button;
  action.canvas = canvas;
}
$("demo-load").setAttribute("aria-keyshortcuts", "L");
for (const [action, label] of Object.entries(reactions)) {
  const button = document.createElement("button");
  button.type = "button";
  button.id = `demo-${action}`;
  button.textContent = label;
  button.onclick = () => showReaction(action);
  $("reactionButtons").append(button);
}

function showReaction(action) {
  if (prefs.reducedMotion || reducedMotion.matches) return;
  stopToyDemo();
  queuedReaction = null;
  if (animationReady.has(controller.state)) {
    controller.react(action);
  } else {
    // A short voice or paw animation can still be finishing as the pet returns to idle.
    queuedReaction = action;
    controller.trigger("idle");
  }
}

document.addEventListener("keydown", (event) => {
  if (event.repeat || playground.hidden || settings.open || event.target.matches?.("input, select, textarea, [contenteditable]")) return;
  const volumeKeyPressed = /Volume(Up|Down|Mute)$/.exec(event.key) ||
    /Volume(Up|Down|Mute)$/.exec(event.code);
  if (volumeKeyPressed) controller.meow(Number(volumeKeyPressed[1] === "Up"));
  if (event.key.toLowerCase() === "l" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    controller.trigger("loading");
  }
});
field.addEventListener("keydown", (event) => {
  const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!delta && event.key !== " ") return;
  event.preventDefault();
  const position = keyboardPointer ?? controller.update(0).hotspot;
  const time = performance.now();
  if (delta) {
    const [x, y] = delta;
    const step = event.shiftKey ? 35 : 15;
    keyboardPointer = {
      x: Math.max(0, Math.min(field.clientWidth, position.x + x * step)),
      y: Math.max(0, Math.min(field.clientHeight, position.y + y * step)),
    };
    controller.pointerMove(keyboardPointer.x, keyboardPointer.y, time);
  } else if (!event.repeat) {
    keyboardPointer = position;
    controller.press("left", position.x, position.y, time);
  }
});
field.addEventListener("blur", () => {
  if (keyboardPointer) controller.pointerLeave();
  keyboardPointer = null;
});

function grabToy() {
  return controller.grab({ height: 17 * 1.45, dy: toyRadius() * elevationCosine });
}
function toyRadius() {
  return 17 * scale();
}
function releasePointer() {
  if (!held) return;
  const { id, drag, loading } = held;
  held = null;
  if (drag) controller.drop();
  if (loading) controller.setLoading(false);
  if (field.hasPointerCapture(id)) field.releasePointerCapture(id);
}
function stopToyDemo() {
  if (toyDemoUntil) {
    toyDemoUntil = 0;
    controller.drop();
  }
}
function resetInput() {
  releasePointer();
  stopToyDemo();
  queuedReaction = null;
  keyboardPointer = surfacePointer = null;
  controller.pointerLeave();
  drawMarker(context, null, 0, 0, 0, false);
  stopSound();
}
window.addEventListener("blur", resetInput);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    hiddenAt = performance.now();
    cancelAnimationFrame(animationRequest);
    resetInput();
    return;
  }
  if (hiddenAt !== null && performance.now() - hiddenAt > 30000 && !playground.hidden) showReaction("return");
  hiddenAt = null;
  resetPaintClock();
  stamp = performance.now();
  animationRequest = requestAnimationFrame(tick);
});

function point(event, box = field.getBoundingClientRect()) {
  return {
    x: event.clientX - box.left - field.clientLeft,
    y: event.clientY - box.top - field.clientTop,
  };
}
function eventTime(event) {
  return event.timeStamp || performance.now();
}
field.onpointerenter = (event) => {
  if (!event.isPrimary) return;
  surfacePointer = point(event);
  if (!keyboardPointer) controller.pointerMove(surfacePointer.x, surfacePointer.y, eventTime(event));
};
field.onpointerleave = () => {
  surfacePointer = null;
  if (!keyboardPointer) controller.pointerLeave();
};
field.onpointermove = (event) => {
  if (!event.isPrimary) return;
  const box = field.getBoundingClientRect();
  const position = point(event, box);
  if (keyboardPointer && event.pointerType === "mouse" && !event.movementX && !event.movementY &&
      surfacePointer?.x === position.x && surfacePointer.y === position.y) return;
  keyboardPointer = null;
  surfacePointer = position;
  const samples = event.getCoalescedEvents?.();
  for (const sample of samples?.length ? samples : [event]) {
    const { x, y } = point(sample, box);
    if (held && !held.drag && Math.hypot(x - held.x, y - held.y) > 5) {
      if (held.loading) controller.setLoading(false);
      held.drag = grabToy();
      held.loading = false;
    }
    controller.pointerMove(x, y, eventTime(sample));
  }
};
field.onpointerdown = (event) => {
  if (!event.isPrimary || held || event.button > 2) return;
  stopToyDemo();
  queuedReaction = null;
  keyboardPointer = null;
  surfacePointer = point(event);
  const { x, y } = surfacePointer;
  const time = eventTime(event);
  held = { id: event.pointerId, x, y, time };
  field.setPointerCapture(event.pointerId);
  const side = event.button === 0 && event.ctrlKey ? "right" : ["left", "both", "right"][event.button];
  controller.press(side, x, y, time);
};
function finishPointer(event) {
  if (event.pointerId === held?.id) releasePointer();
}
field.onlostpointercapture = field.onpointerup = field.onpointercancel = finishPointer;
field.oncontextmenu = (event) => event.preventDefault();
field.onmousedown = (event) => {
  if (event.button === 1) event.preventDefault();
};
field.onwheel = (event) => {
  if (event.ctrlKey) return;
  event.preventDefault();
  const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1;
  if (!held) controller.scroll(event.deltaX * multiplier, event.deltaY * multiplier, eventTime(event));
};
field.ondragover = (event) => {
  if (!event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  const now = performance.now();
  if (now - lastFileReaction < 3000) return;
  lastFileReaction = now;
  showReaction("file");
};
field.ondrop = (event) => {
  if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
};

function prepareCanvas(ctx, width, height, ratio = devicePixelRatio || 1) {
  const canvas = ctx.canvas;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
}
function drawActionPreviews() {
  for (const { id, canvas, clip, still, label } of actions) {
    if (id === "drag") canvas.nextElementSibling.textContent =
      currentPet().item === "none" ? "Перетащить" : label;
    const ctx = canvas.getContext("2d");
    prepareCanvas(ctx, 61, 61);
    if (clip === "stretch") drawItem(ctx, 17, 39, 7, 0.4);
    drawClip(ctx, PetClips.clips[clip], still, -Math.PI / 4, 31,
      clip === "meow" ? 49 : 44, clip === "meow" ? 0.4 : 0.49);
  }
}
window.addEventListener("resize", drawActionPreviews);

const stateNames = Object.fromEntries(regularRows.map(([name, label]) => [name, label]));
const resizeObserver = new ResizeObserver((entries) => {
  for (const { target, borderBoxSize } of entries) {
    if (!borderBoxSize[0].blockSize) continue;
    if (target.classList.contains("topbar")) {
      document.documentElement.style.setProperty("--header-height", borderBoxSize[0].blockSize + "px");
    } else sheet.style.setProperty("--sheet-toolbar-height", borderBoxSize[0].blockSize + "px");
  }
});
resizeObserver.observe(document.querySelector(".topbar"));
resizeObserver.observe(document.querySelector(".sheet-toolbar"));

function drawField(t, dt) {
  const width = field.clientWidth;
  const height = field.clientHeight;
  if (!width || !height) return;
  controller.setBounds(width, height);
  if (held && !held.drag && !held.loading && t - held.time >= 800) {
    held.loading = true;
    controller.setLoading(true);
  }
  if (toyDemoUntil && t >= toyDemoUntil) stopToyDemo();
  const cat = controller.update(dt, t);
  if (queuedReaction && animationReady.has(cat.state)) {
    controller.react(queuedReaction);
    queuedReaction = null;
  }
  const ratio = prefs.energy ? 1 : devicePixelRatio || 1;
  prepareCanvas(context, width, height, ratio);
  if (held?.drag || toyDemoUntil) {
    const { hotspot, grip } = cat;
    const radius = toyRadius();
    const x = grip?.x ?? hotspot.x;
    const y = grip?.y ?? hotspot.y;
    drawItem(context, x, y, radius, x / radius);
  }
  if (cat.reaction === "file") {
    PetRuntime.drawItem(context, "file", cat.x, cat.y - 9 * cat.scale, 16 * cat.scale, 0);
  }
  PetRenderer.draw(context, cat.pose, { x: cat.x, y: cat.y, scale: cat.scale, view: [0, 0, width, height] });
  if (prefs.precise) {
    // Keep the precise pointer readable regardless of the pet's opacity.
    prepareCanvas(pointerContext, width, height, ratio);
    const point = keyboardPointer ?? surfacePointer;
    drawMarker(pointerContext, cat, dt, point?.x, point?.y, Boolean(point), prefs.distance, true);
  } else {
    drawMarker(context, cat, dt, cat.hotspot.x, cat.hotspot.y, Boolean(keyboardPointer) || field.matches(":hover"), prefs.distance);
  }
  let label = reactionLabels[cat.reaction] ?? voiceName(cat.state) ?? stateNames[cat.state] ?? "Покой";
  if (cat.state === "stretch") label = itemName();
  if (!cat.reaction && (cat.state === "walk" || cat.state === "run")) {
    const direction = (Math.round(2 - cat.pose.yaw * 4 / Math.PI) + 8) % 8;
    label = (cat.state === "walk" ? walkRows : runRows)[direction][1];
  }
  if (playgroundStatus.textContent !== label) playgroundStatus.textContent = label;
  if (prefs.diagnostics) {
    meterStart ??= t;
    meterFrames++;
    if (t - meterStart >= 500) {
      const fps = Math.round((meterFrames - 1) * 1000 / (t - meterStart));
      diagnostic.value = fps + " FPS · " + Math.round(cat.away) + " пкс";
      meterStart = t;
      meterFrames = 1;
    }
  }
}

function resetPaintClock() {
  lastPaint = nextPaint = meterStart = undefined;
  meterFrames = 0;
  diagnostic.value = "";
}

function tick(t) {
  animationRequest = requestAnimationFrame(tick);
  if (playground.hidden) {
    const duration = 1000 / (frameRows[selected][2] * prefs.frameSpeed);
    const steps = Math.floor((t - stamp + 0.00001) / duration);
    if (playing && steps > 0) {
      frame = (frame + steps) % frameCount;
      stamp += steps * duration;
      paint();
    }
    return;
  }
  const fpsLimit = prefs.energy ? 30 : prefs.fps;
  if (fpsLimit) {
    if (nextPaint !== undefined && t + 0.4 < nextPaint) return;
    const period = 1000 / fpsLimit;
    nextPaint = nextPaint === undefined || t - nextPaint > period * 2
      ? t + period
      : nextPaint + period * Math.max(1, Math.floor((t - nextPaint) / period) + 1);
  }
  const dt = lastPaint === undefined ? 1 / (fpsLimit || 60) : (t - lastPaint) / 1000;
  lastPaint = t;
  drawField(t, dt);
}

syncControls();
changeCoat();
tab();
if (!document.hidden) animationRequest = requestAnimationFrame(tick);
