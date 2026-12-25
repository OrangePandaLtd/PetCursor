"use strict";
// Flat, synchronous ABI: the same WASM instance serves arbitrary independent
// controllers. Rust retains no controller state and calls no browser APIs.
(() => {
  const core = PetRuntime.kernel;
  for (const { id } of PetRuntime.pets) {
    const entry = PetArt.specials[id];
    if (!entry) throw new Error(`Missing pet model: ${id}`);
    PetArt.models[id] = entry.model;
  }
  const scratch = new Float64Array(core.memory.buffer, core.buffer(), 144);
  const profiles = new Map(PetRuntime.pets.map((p) => [p.id, p]));
  const scales = {
    pug: 0.95,
    hamster: 0.94,
    fennec: 0.94,
    raccoon: 0.96,
    otter: 0.98,
  };
  const species = Object.fromEntries(
    PetRuntime.pets.map((p) => [p.animal, { scale: scales[p.animal] || 1 }]),
  );
  const clipNames = [
    "idle",
    "walk",
    "run",
    "sit",
    "lieDown",
    "sleep",
    "wake",
    "pawLeft",
    "pawRight",
    "pawBoth",
    "stretch",
    "roll",
    "meow",
    "purr360",
    "spinFall",
    "loading",
    "carry",
  ];
  const reactions = [
    "",
    "groom",
    "yawn",
    "scratch",
    "chase",
    "peek",
    "pounce",
    "sneak",
    "lowBattery",
    "charging",
    "file",
    "return",
    "sniff",
    "ears",
    "dig",
    "nibble",
    "pant",
  ];
  const kinds = [
    "cat",
    "dog",
    "pug",
    "dachshund",
    "hamster",
    "rabbit",
    "redpanda",
    "fennec",
    "raccoon",
    "otter",
  ];
  function readJoint(out, index) {
    const offset = 48 + 3 * index;
    out.x = scratch[offset];
    out.y = scratch[offset + 1];
    out.z = scratch[offset + 2];
  }

  const zeroJoint = () => ({ x: 0, y: 0, z: 0 });
  const emptyJoints = (length) => Array.from({ length }, zeroJoint);
  const motionState = scratch.subarray(0, 6);
  const emptyOptions = {};
  function project(coat, clip, progress, yaw, opts = emptyOptions, out) {
    const geometry = PetArt.models[coat];
    if (!geometry) throw Error("Unknown pet: " + coat);
    const animal = profiles.get(coat).animal;
    const keyMix = opts.keyMix || 0;
    scratch[0] = geometry.length;
    scratch[1] = geometry.height;
    scratch[2] = geometry.width;
    scratch[3] = geometry.radius;
    scratch[4] = geometry.tail;
    scratch[5] = yaw;
    scratch[6] = progress;
    scratch[7] = opts.clock ?? progress * 3.6;
    scratch[8] = opts.gait ?? progress * Math.PI * 2;
    scratch[9] = clipNames.indexOf(clip);
    scratch[10] = reactions.indexOf(opts.reaction);
    scratch[11] = opts.stage || 0;
    scratch[12] = opts.targetX ?? 36 * Math.sin(yaw);
    scratch[13] = opts.targetY ?? 21.6 * Math.cos(yaw);
    scratch[14] = kinds.indexOf(animal);
    scratch[15] = Number(!!opts.quiet);
    scratch[16] = keyMix;
    scratch[17] = Number(opts.personality !== false);
    scratch[18] = opts.sign || 1;
    scratch[19] = opts.typingTime || 0;
    scratch[20] = opts.seated || 0;
    scratch[21] = opts.stride || 0;
    scratch[22] = Number(!!opts.running);
    core.project();
    const pose = out ?? {};
    pose.yaw = scratch[24];
    pose.headYaw = scratch[25];
    pose.tilt = scratch[26];
    pose.pitch = scratch[27];
    pose.open = scratch[28];
    pose.happy = scratch[29];
    pose.dizzy = scratch[30];
    pose.mouth = scratch[31];
    pose.lookX = scratch[32];
    pose.lookY = scratch[33];
    pose.ears = scratch[34];
    pose.phase = scratch[35];
    pose.tumble = scratch[36];
    pose.lift = scratch[37];
    pose.clip = clip;
    pose.progress = progress;
    pose.coat = coat;
    pose.body ??= emptyJoints(2);
    pose.head ??= zeroJoint();
    pose.legs ??= {
      fl: emptyJoints(3),
      fr: emptyJoints(3),
      bl: emptyJoints(3),
      br: emptyJoints(3),
    };
    pose.tail ??= emptyJoints(13);
    readJoint(pose.body[0], 0);
    readJoint(pose.body[1], 1);
    readJoint(pose.head, 2);
    for (let i = 0; i < 3; i++) {
      readJoint(pose.legs.fl[i], 3 + i);
      readJoint(pose.legs.fr[i], 6 + i);
      readJoint(pose.legs.bl[i], 9 + i);
      readJoint(pose.legs.br[i], 12 + i);
    }
    for (let i = 0; i < pose.tail.length; i++) readJoint(pose.tail[i], 15 + i);
    if (keyMix) {
      const keyboard = (pose.keyboard ??= {});
      keyboard.mix = keyMix;
      keyboard.key = scratch[38];
      keyboard.hit = scratch[39];
    } else pose.keyboard = undefined;
    return pose;
  }
  function move(state, x, y, dt, speed, reach, scale, returning, out = {}) {
    scratch.set(state);
    scratch[6] = x;
    scratch[7] = y;
    scratch[8] = dt;
    scratch[9] = speed;
    scratch[10] = reach;
    scratch[11] = scale;
    scratch[12] = Number(returning);
    core.advance();
    state.set(motionState);
    out.travel = scratch[13];
    out.lag = scratch[14];
    return out;
  }
  PetRuntime.move = move;
  PetRuntime.pose = project;
  PetRuntime.byId = profiles;
  globalThis.PetRenderer = {
    coat: "black",
    species,
    get animal() {
      return profiles.get(this.coat).animal;
    },
    draw(
      ctx,
      pose,
      { x = 0, y = 0, scale = 1, coat = pose.coat, shadow = true } = {},
    ) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      if (shadow) {
        const [rear, front] = pose.body;
        const span = Math.hypot(rear.x - front.x, rear.y - front.y);
        const width = PetArt.models[coat].width;
        ctx.save();
        ctx.translate(0, 2);
        ctx.scale(width * 1.9 + Math.min(span, 34) * 0.65, width * 0.58 + 5);
        const shade = ctx.createRadialGradient(0, 0, 0.12, 0, 0, 1);
        shade.addColorStop(0, "rgba(38,31,47,.20)");
        shade.addColorStop(0.55, "rgba(38,31,47,.10)");
        shade.addColorStop(1, "rgba(38,31,47,0)");
        ctx.fillStyle = shade;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      }
      if (pose.keyboard) PetRuntime.drawKeyboard(ctx, pose.keyboard);
      PetArt.draw(ctx, coat, pose);
      PetRuntime.effects(ctx, pose);
      ctx.restore();
    },
  };
  const cycles = new Set([
    "idle",
    "walk",
    "run",
    "sleep",
    "sit",
    "loading",
    "carry",
  ]);
  globalThis.PetClips = {
    animal: "cat",
    clips: Object.fromEntries(
      clipNames.map((id) => [
        id,
        {
          loop: cycles.has(id),
          pose: (t, yaw, coat = PetRenderer.coat) => project(coat, id, t, yaw),
        },
      ]),
    ),
  };
})();
