const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
require("./engine.js");

function create(coat = "black", settings = {}) {
  PetRenderer.coat = coat;
  PetClips.animal = PetRenderer.animal;
  const controller = PetController.create({ x: 300, y: 300, scale: 0.65 });
  PetRuntime.configure(controller, coat, settings);
  return controller;
}
for (const hz of [5, 8, 10, 15, 24, 30, 60, 120]) {
  for (const seconds of [15, 30, 0]) {
    const c = create("black", { sleepSeconds: seconds });
    let i = 0;
    for (; i < hz * 61; i++)
      if (c.update(1 / hz, (1000 * i) / hz).state === "sleep") break;
    if (seconds)
      assert(Math.abs(i / hz - seconds) <= 1 / hz, "sleep timing at " + hz);
    else assert.equal(i, hz * 61, "sleep disabled");
  }
}
// Exercise the actual catalogue, including shorter-legged pets whose chin
// can otherwise displace a strike away from the pointer in rear views.
for (const { id } of PetRuntime.pets) {
  const { length, width, height } = PetArt.models[id];
  const reach = length / 2 + 14;
  for (let direction = 0; direction < 32; direction++) {
    const yaw = direction * Math.PI / 16;
    const targetX = reach * Math.sin(yaw);
    const targetY = 0.6 * reach * Math.cos(yaw);
    for (const [clip, limb] of [["pawLeft", "fl"], ["pawRight", "fr"]]) {
      for (const t of [0.1, 0.18, 0.27, 0.35, 0.4, 0.57, 0.72]) {
        const pose = PetRuntime.pose(id, clip, t, yaw, { targetX, targetY });
        const [root, , tip] = pose.legs[limb];
        const span = Math.hypot(tip.x - root.x, tip.y - root.y);
        assert(span < 0.65 * height + 1.22 * width, id + " overextended " + limb);
        if (t === 0.4)
          assert(Math.hypot(tip.x - targetX, tip.y - targetY) < 1e-6,
            id + " missed " + clip + " in direction " + direction);
      }
    }
  }
}
const slow = create("black", {
  speed: 0.5,
  distance: 1.8,
  sensitivity: 0.5,
  personality: false,
});
const fast = create("dog", { speed: 2, distance: 0.5, sensitivity: 2 });
assert(slow.speed < fast.speed);
assert(slow.sensitivity < fast.sensitivity);
assert.equal(slow.distance, 1.8);
assert.equal(create().sensitivity, 1);
for (const pet of PetRuntime.pets) {
  const c = create(pet.id),
    idle = new Set();
  assert.equal(PetRenderer.animal, pet.animal);
  for (let i = 0; i < 210; i++) {
    const f = c.update(0.05, i * 50);
    if (f.reaction) idle.add(f.reaction);
    assert(Number.isFinite(f.pose.head.y));
  }
  assert(idle.size > 0, pet.id + " no idle behavior");
}
for (const reaction of [
  "groom",
  "yawn",
  "scratch",
  "chase",
  "peek",
  "pounce",
  "sneak",
  "typing",
  "charging",
  "lowBattery",
  "return",
  "file",
  "dig",
  "ears",
  "pant",
  "nibble",
  "sniff",
]) {
  const c = create(),
    control = create();
  assert(c.react(reaction));
  let different = false;
  for (let i = 0; i < 20; i++) {
    const f = c.update(0.016, i * 16),
      baseline = control.update(0.016, i * 16);
    if (
      f.reaction === reaction &&
      JSON.stringify(f.pose) !== JSON.stringify(baseline.pose)
    )
      different = true;
  }
  assert(different, reaction + " must change pose");
}
// A sustained burst must alternate paws without restarting the entrance.
for (const { id } of PetRuntime.pets) {
  const c = create(id);
  const contacts = new Set();
  for (let i = 0; i < 200; i++) {
    if (i % 10 === 0) c.react("typing");
    const { pose } = c.update(1 / 60, (i * 1000) / 60);
    const board = pose.keyboard;
    assert(board, id);
    if (i > 15) assert.equal(board.mix, 1, id + " interrupted typing");
    if (board.mix === 1 && board.hit > 0.9) {
      const side = pose.legs.fl[2].y > pose.legs.fr[2].y ? "left" : "right";
      assert.equal(side === "left", board.key > 3);
      contacts.add(side);
    }
  }
  assert.equal(contacts.size, 2);
  c.press("left", 300, 300, 3400);
  assert.equal(c.update(0.016, 3400).pose.keyboard, undefined);
}
// A single key after a click, walk, sleep, or a stalled render must survive.
for (const before of ["click", "walk", "sleep", "gap"]) {
  const c = create("hamster");
  let t = 0;
  const tick = (ms = 16) => c.update(ms / 1000, (t += ms));
  tick();
  if (before === "walk") {
    for (let i = 1; i <= 15; i++) {
      c.pointerMove(300 + 6 * i, 300, t);
      tick();
    }
  }
  if (before === "click") {
    c.press("left", 300, 300, t);
    tick();
  }
  if (before === "sleep") {
    for (let i = 0; i < 330; i++) tick(100);
    assert.equal(c.state, "sleep");
  }
  c.react("typing");
  tick(before === "gap" ? 2000 : 16);
  const frames = Array.from(
    { length: 80 },
    () => tick().pose.keyboard?.mix || 0,
  );
  assert(
    frames.some((m) => m === 1),
    "typing lost after " + before,
  );
}
const brief = create();
brief.react("typing");
for (let i = 0; i < 100; i++) brief.update(1 / 60, (i * 1000) / 60);
assert.equal(brief.update(0.016, 1700).pose.keyboard, undefined);
const cancelled = create("hamster");
cancelled.press("left", 300, 300, 0);
cancelled.react("typing");
cancelled.update(0.016, 16);
cancelled.cancelTyping();
for (let i = 2; i < 70; i++)
  assert.equal(cancelled.update(0.016, 16 * i).pose.keyboard, undefined);
const reduced = create("black", { reducedMotion: true });
assert(!reduced.react("pounce"));
const double = create(),
  hits = [];
double.on("hit", ({ side }) => hits.push(side));
for (let i = 0; i < 60; i++) {
  if (i === 1 || i === 7) double.press("left", 300, 300, i * 16);
  double.update(0.016, i * 16);
}
assert.deepEqual(hits, ["left", "left"]);
// Click coordinates are a target for the paw only. Pointer velocity,
// body location and turning must be identical to an unclicked trajectory.
for (const hz of [60, 120]) {
  const a = create("orange"),
    b = create("orange");
  for (let i = 0; i < 100; i++) {
    const x = 300 + (700 * i) / hz,
      y = 300 + (450 * i) / hz,
      now = (1000 * i) / hz;
    if (i === 8 || i === 14) a.press("left", x - 5, y - 3, now);
    a.pointerMove(x, y, now);
    b.pointerMove(x, y, now);
    const f = a.update(1 / hz, now),
      g = b.update(1 / hz, now);
    assert(
      Math.hypot(f.x - g.x, f.y - g.y) < 1e-6,
      "clicked body drifted from unclicked path",
    );
    assert.equal(a.travelRate, b.travelRate);
  }
}
for (const direction of [-1, 1]) {
  const c = create();
  for (let i = 1; i <= 30; i++) {
    c.pointerMove(300 + direction * i * 9, 300, i * 16);
    c.update(0.016, i * 16);
  }
  const heading = c.previous.pose.yaw;
  c.scroll(0, 120);
  const roll = c.update(0.016, 496).pose;
  assert.equal(roll.yaw, heading);
  assert(roll.tumble > 0 && Math.sign(roll.yaw) === direction);
}
const circle = create();
let chased = false;
for (let i = 0; i < 96; i++) {
  circle.pointerMove(
    300 + 45 * Math.cos(i * 0.1),
    300 + 45 * Math.sin(i * 0.1),
    i * 16,
  );
  if (circle.update(0.016, i * 16).reaction === "chase") chased = true;
}
assert(chased, "circle gesture");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ offline: true, deviceScaleFactor: 2 });
    await page.goto(pathToFileURL(__dirname + "/live.html").href);
    const r = await page.evaluate(() => {
      const items = new Set();
      const demo = document.createElement("canvas");
      demo.width = demo.height = 100;
      const ctx = demo.getContext("2d");
      for (const pet of PetRuntime.pets) {
        ctx.clearRect(0, 0, 100, 100);
        PetRuntime.drawItem(ctx, pet.id, 45, 50, 20, 0.2);
        if (pet.id === "corgi" || pet.id === "pug") {
          const ink = ctx.getImageData(0, 0, 100, 100).data.some(Boolean);
          if (ink !== (pet.id === "pug")) throw Error("Unexpected toy for " + pet.id);
        }
        items.add(demo.toDataURL());
      }
      const canvas = document.querySelector("canvas");
      const data = {
        x: 500,
        y: 400,
        width: 288,
        height: 288,
        size: 48,
        marker: true,
        coat: "hamster",
        nativeAnchor: true,
        protocolVersion: 2,
        buttons: 1,
        settings: { precise: true, sleepSeconds: 15 },
      };
      let t = 0;
      performance.now = () => t;
      function tick(events = [], dt = 16) {
        t += dt;
        return renderPet({ ...data, events }).split("|");
      }
      const initial = tick(["reset"]);
      const clicks = [];
      for (let i = 0; i < 65; i++) clicks.push(tick()[0]);
      const hold = tick([], 550);
      data.x += 15;
      const drag = tick();
      data.buttons = 0;
      tick(["up"]);
      const taps = [];
      for (const action of ["right", "both"]) {
        tick(["reset"]);
        for (let i = 0; i < 45; i++) {
          const sound = tick(i === 0 ? [action, "up"] : [])[0];
          if (sound) taps.push(sound);
        }
      }
      const center = canvas.getContext("2d").getImageData(288, 288, 1, 1)
        .data[3];
      return {
        items: items.size,
        initial,
        clicks: clicks.filter(Boolean),
        hold,
        drag,
        taps,
        center,
      };
    });
    assert.equal(r.items, new Set(PetRuntime.pets.map((p) => p.item)).size);
    assert.equal(r.initial.length, 5);
    assert.deepEqual(r.clicks, [], "no phantom click on resume");
    assert.equal(r.hold[4], "loading");
    assert.equal(r.drag[4], "stretch");
    assert.deepEqual(r.taps, ["tapRight", "tapBoth"]);
    assert(r.center > 0);
    console.log(
      "Idle clock, settings, reactions, props, protocol v2 and resume OK",
    );
  } finally {
    await browser.close();
  }
})();
