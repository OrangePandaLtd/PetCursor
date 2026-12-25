"use strict";
(() => {
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (x) => {
    const t = clamp(x, 0, 1);
    return t * t * (3 - 2 * t);
  };
  const cycle = {
    idle: 3.7,
    walk: 0.78,
    run: 0.44,
    sit: 3.3,
    sleep: 4.7,
    loading: 1.15,
    carry: 1.1,
  };
  const durations = {
    pawLeft: 0.37,
    pawRight: 0.37,
    pawBoth: 0.44,
    roll: 0.69,
    meow: 0.81,
    purr360: 2.05,
    spinFall: 3.42,
    wake: 0.64,
  };
  const paws = { left: "pawLeft", right: "pawRight", both: "pawBoth" };
  const gestures = [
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
  const habits = {
    hunter: ["sneak", "scratch"],
    curious: ["peek", "scratch"],
    calm: ["groom", "yawn"],
    eager: ["pant", "peek"],
    sleepy: ["yawn", "pant"],
    sniffer: ["sniff", "dig"],
    nibbler: ["nibble", "groom"],
    jumper: ["ears", "sniff"],
    panda: ["groom", "ears"],
    fennec: ["ears", "dig"],
    raccoon: ["nibble", "peek"],
    otter: ["scratch", "sniff"],
  };

  // Build a path out of completed horizontal strokes. A turn by itself is
  // insufficient: compare time, width and vertical deviation before reacting.
  class PathHistory {
    clear() {
      this.start = null;
      this.runs = [];
      this.turn = 0;
      this.angle = undefined;
    }
    constructor() {
      this.clear();
    }
    sample(x, y, dx, dy, stamp, sensitivity) {
      if (
        !this.start ||
        stamp - this.last > 290 ||
        stamp < this.last ||
        Math.hypot(dx, dy) > 440
      ) {
        this.clear();
        this.start = { x, y, stamp };
        this.sign = 0;
        this.last = stamp;
        return;
      }
      const turn = Math.atan2(dy, dx);
      if (this.angle !== undefined && Math.hypot(dx, dy) > 1.25) {
        const bend = Math.atan2(
          Math.sin(turn - this.angle),
          Math.cos(turn - this.angle),
        );
        if (Math.abs(bend) > 1.2) this.turn = 0;
        else this.turn += bend;
      }
      this.angle = turn;
      const previous = this.last;
      this.last = stamp;
      if (Math.abs(this.turn) > 5.48) {
        this.turn = 0;
        return "chase";
      }
      if (Math.abs(dx) < 1.2) return;
      const sign = Math.sign(dx);
      if (sign !== this.sign && this.sign) {
        const length = Math.abs(x - dx - this.start.x);
        const seconds = Math.max(0.008, (previous - this.start.stamp) / 1000);
        if (
          length >= 13 / sensitivity &&
          Math.abs(y - dy - this.start.y) < length * 0.65 + 3
        ) {
          this.runs.push({ length, rate: length / seconds, stamp });
          this.runs = this.runs.filter((a) => stamp - a.stamp < 1150).slice(-5);
        } else this.runs = [];
        this.start = { x: x - dx, y: y - dy, stamp: previous };
      }
      this.sign = sign;
      const last = this.runs.slice(-4);
      const fast = last.filter(
        (a) => a.length >= 62 / sensitivity && a.rate >= 820 / sensitivity,
      );
      if (
        last.length === 4 &&
        fast.length >= 3 &&
        last.every((a) => a.length >= 55 / sensitivity)
      ) {
        this.clear();
        return "spinFall";
      }
      if (
        last.length >= 3 &&
        last
          .slice(-3)
          .every(
            (a) =>
              a.rate > 42 / sensitivity &&
              a.rate < 810 / sensitivity &&
              a.length < 145,
          )
      ) {
        this.clear();
        return "purr360";
      }
    }
  }
  class Companion {
    constructor(input = {}) {
      this.events = new Map();
      this.path = new PathHistory();
      this.x = input.x ?? 0;
      this.y = input.y ?? 0;
      this.zoom = input.scale || 1;
      this.body = new Float64Array([
        this.x,
        this.y,
        0,
        0,
        input.heading ?? -0.78,
        0,
      ]);
      this.time = 0;
      this.lastInput = 0;
      this.phase = 0;
      this.state = "idle";
      this.lastMotion = -10;

      this.gesture = null;
      this.pressQueue = [];
      this.springResult = {};
      this.poseOptions = {};

      this.typingAt = -10;
      this.pendingKey = -10;
      this.lastShake = -10;
      this.run = false;
      this.pendingWake = false;
      this.travelRate = 0;
      this.startState = 0;
      this.seat = 0;
      this.habit = 0;
      this.nextHabit = 7;
      this.configure(PetRenderer.coat, {
        reducedMotion: !!input.reducedMotion,
      });
      const reach = this.reach();
      this.body[0] -= Math.sin(this.body[4]) * reach;
      this.body[1] -= Math.cos(this.body[4]) * reach * 0.6;
    }
    configure(coat, prefs) {
      const ratio = (v) => (Number.isFinite(v) ? clamp(v, 0.5, 2) : 1);
      this.coat = coat;
      this.pet = PetRuntime.byId.get(coat);
      this.quiet = !!prefs.reducedMotion;
      this.personality = prefs.personality !== false;
      this.speed = ratio(prefs.speed) * (this.personality ? this.pet.speed : 1);
      this.distance = ratio(prefs.distance);
      this.sensitivity = ratio(prefs.sensitivity);
      this.sleepSeconds =
        prefs.sleepSeconds === 0
          ? Infinity
          : Math.max(5, prefs.sleepSeconds ?? 30);
      this.scaleModel = PetArt.models[coat];
      if (this.quiet) {
        this.cancelTyping();
        this.gesture = null;
      }
    }
    reach() {
      return (this.scaleModel.length * 0.5 + 14) * this.zoom * this.distance;
    }
    on(key, fn) {
      if (!this.events.has(key)) this.events.set(key, new Set());
      const handlers = this.events.get(key);
      handlers.add(fn);
      return () => handlers.delete(fn);
    }
    emit(key, payload) {
      this.events.get(key)?.forEach((fn) => fn(payload));
    }
    setScale(zoom) {
      if (zoom > 0) this.zoom = zoom;
    }
    setReducedMotion(value) {
      this.quiet = value;
    }
    setBounds(w, h) {
      if (this.width === w && this.height === h) return;
      this.width = w;
      this.height = h;
      if (this.x > w || this.y > h || this.x < 0 || this.y < 0) {
        this.x = w / 2;
        this.y = h * 0.55;
        this.body[0] = this.x;
        this.body[1] = this.y;
        this.body[2] = this.body[3] = 0;
      }
    }
    setEdge(x = 0, y = 0) {
      if (this.personality && !this.edge && (x || y) && !this.action)
        this.react("peek", x || y, true);
      this.edge = x || y;
    }
    activity() {
      this.lastInput = this.time;
      this.nextHabit = this.time + 7;
      if (this.state === "sleep" || this.state === "lieDown") {
        if (this.action?.name === "sleep" || this.action?.name === "lieDown")
          this.action = null;
        this.pendingWake = true;
      }
    }
    pointerMove(x, y, stamp = this.time * 1000) {
      if (!Number.isFinite(x + y)) return;
      const dx = x - this.x,
        dy = y - this.y,
        d = Math.hypot(dx, dy);
      if (d < 0.01) return;
      const seconds = clamp(
        (stamp - (this.stamp ?? stamp - 16)) / 1000,
        0.004,
        0.18,
      );
      this.x = x;
      this.y = y;
      this.stamp = stamp;
      if (this.width)
        this.setEdge(
          x < 6 ? -1 : x > this.width - 6 ? 1 : 0,
          y < 6 ? -1 : y > this.height - 6 ? 1 : 0,
        );
      if (
        d > 0.5 ||
        Math.hypot(x - (this.restX ?? x), y - (this.restY ?? y)) > 2
      ) {
        this.activity();
        this.lastMotion = this.time;
        const rate = d / seconds;
        if (
          this.personality &&
          !this.action &&
          !this.grabbed &&
          rate > 900 &&
          this.travelRate < 220 &&
          d < 180
        )
          this.react("pounce", 1, true);
        this.travelRate = rate;
        this.run = rate > (this.run ? 195 : 275) * this.zoom;
      }
      if (
        !this.grabbed &&
        this.time - this.lastShake > 1.25 &&
        this.action?.name !== "spinFall"
      ) {
        const event = this.path.sample(x, y, dx, dy, stamp, this.sensitivity);
        if (event === "chase" && this.personality)
          this.react(event, Math.sign(dx), true);
        if (event === "purr360" || event === "spinFall") {
          this.lastShake = this.time;
          this.start(event);
        }
      }
    }
    pointerLeave() {
      this.path.clear();
      this.edge = 0;
    }
    start(name, extra = {}) {
      if (this.action?.name === "spinFall" && name !== "idle") return;
      this.action =
        name === "idle"
          ? null
          : { name, age: 0, duration: durations[name] ?? 1.7, ...extra };
      this.gesture = null;
      this.pendingWake = false;
      this.lastInput = this.time;
      this.nextHabit = this.time + 7;
      if (!this.action?.side) this.pressQueue.length = 0;
      if (name === "spinFall") {
        this.body[2] = this.body[3] = this.body[5] = 0;
        this.path.clear();
      }
      if (name === "meow") this.emit("meow", { loud: extra.loud ?? 1 });
    }
    press(side = "left", x = this.x, y = this.y, stamp) {
      if (this.action?.name === "spinFall") return;
      // A press is a contact target, not an extra velocity sample.
      this.cancelTyping();
      const event = { side, x, y };
      if (this.action?.side) {
        this.pressQueue.push(event);
        if (this.pressQueue.length > 3) this.pressQueue.shift();
        this.action.duration = Math.max(0.2, this.action.age + 0.11);
      } else this.start(paws[side] ?? "pawLeft", event);
    }
    scroll(dx, dy) {
      if (this.action?.name === "roll" || !(dx || dy)) return;
      this.start("roll", {
        sign: Math.sign(dy || dx),
        heading: this.previous?.pose.yaw ?? this.body[4],
      });
    }
    meow(loud) {
      this.start("meow", { loud });
    }
    grab() {
      if (this.action?.name === "spinFall") return false;
      this.start("idle");
      this.grabbed = true;
      this.path.clear();
      return true;
    }
    drop() {
      this.grabbed = false;
      this.activity();
    }
    setLoading(active) {
      this.loading = active;
      if (active && this.action?.name !== "spinFall") this.start("idle");
      if (!active) this.activity();
    }
    trigger(name) {
      const side = Object.keys(paws).find((key) => paws[key] === name);
      if (side) this.press(side);
      else
        this.start(name, {
          duration: durations[name] ?? (name === "sleep" ? 3.5 : 1.9),
        });
    }
    cancelTyping() {
      this.keyQueued = false;
      this.typingAt = this.pendingKey = -10;
      this.keyStart = null;
    }
    react(name, sign = 1, auto = false) {
      if (this.quiet || this.action?.name === "spinFall") return false;
      if (!auto) this.activity();
      if (name === "typing") {
        this.pendingWake = false;
        if (this.action?.name === "sleep" || this.action?.name === "lieDown")
          this.start("idle");
        this.pendingKey = this.time;
        this.keyQueued = true;
      } else {
        this.gesture = {
          name,
          sign,
          start: this.time,
          length: name === "pounce" ? 0.48 : 1.56,
        };
      }
      return true;
    }
    // Desktop painting consumes the borrowed pose synchronously. Ordinary
    // callers keep their own independent snapshot even on a zero-time read.
    update(dt = 0, _now, reusePose = false) {
      if (!(dt > 0) && this.previous) {
        // Transfer ownership instead of cloning 28 joints on a public read.
        if (!reusePose) this.renderPose = undefined;
        return this.previous;
      }
      dt = Math.max(0, dt);
      if (this.previous) this.time += dt;
      if (this.keyQueued) {
        this.pendingKey = this.time;
        this.keyQueued = false;
      }
      if (this.pendingWake && !this.action) this.start("wake");
      if (this.action) {
        const act = this.action;
        act.age += act.age === 0 ? Math.min(dt, 0.05) : dt;
        if (act.side && !act.hit && act.age >= act.duration * 0.382) {
          act.hit = true;
          this.emit("hit", act);
        }
        if (act.age >= act.duration) {
          if (act.name === "spinFall") this.returning = true;
          this.action = null;
          this.activity();
          const next = this.pressQueue.shift();
          if (next) this.start(paws[next.side], next);
        }
      }
      if (this.loading || this.grabbed) this.lastInput = this.time;
      const active = this.action;
      const moving = this.returning || this.time - this.lastMotion < 0.115;
      const rest = this.time - this.lastInput + 1e-8;
      const lying = this.sleepSeconds - 1.6;
      const state =
        active?.name ??
        (this.grabbed
          ? "stretch"
          : this.loading
            ? "loading"
            : moving
              ? this.run
                ? "run"
                : "walk"
              : rest >= this.sleepSeconds
                ? "sleep"
                : rest >= lying
                  ? "lieDown"
                  : rest >= 3
                    ? "sit"
                    : "idle");
      if (state !== this.state) {
        const prev = this.state;
        this.state = state;
        this.startState = this.time;
        this.emit("state", { state, prev });
      }
      const stationary = state === "idle" || state === "sit";
      if (stationary && this.time - this.pendingKey < 0.92) {
        if (this.time - this.typingAt >= 1.4)
          this.keyStart = this.time - Math.min(dt, 0.033);
        this.typingAt = this.time;
        this.pendingKey = -10;
      }
      const keyTime = this.time - (this.keyStart ?? this.time);
      const typing =
        stationary && this.time - this.typingAt < 1.4 && !this.quiet;
      if (!stationary) this.typingAt = -10;
      if (!moving) {
        this.travelRate = 0;
        this.restX = this.x;
        this.restY = this.y;
      }
      const distance = this.reach();
      // The body always pursues the newest sample. The paw retains a nearby
      // click, but releases a distant target instead of stretching backwards.
      const travel = active?.side
        ? Math.hypot(this.x - active.x, this.y - active.y) / this.zoom
        : 0;
      const hold = 1 - smooth((travel - 5) / 23);
      const targetX = this.x + ((active?.x ?? this.x) - this.x) * hold;
      const targetY = this.y + ((active?.y ?? this.y) - this.y) * hold;
      if (state !== "spinFall") {
        const spring = PetRuntime.move(
          this.body,
          this.x,
          this.y,
          dt,
          this.speed,
          distance,
          this.zoom,
          this.returning,
          this.springResult,
        );
        if (spring.lag < distance * 1.3) this.returning = false;
        this.lag = spring.lag;
        if (moving)
          this.phase +=
            (Math.min(spring.travel / this.zoom, 24) * TAU) /
            (this.run ? 63 : 45);
        else if (state === "walk" || state === "run")
          this.phase += dt * (state === "run" ? 15 : 9);
      } else
        this.lag = Math.hypot(this.x - this.body[0], this.y - this.body[1]);
      if (
        this.personality &&
        stationary &&
        !typing &&
        this.time >= this.nextHabit
      ) {
        const options = habits[this.pet.temper] || habits.curious;
        this.react(options[this.habit++ % options.length], 1, true);
        this.nextHabit = this.time + 8.3;
      }
      if (this.gesture && this.time - this.gesture.start >= this.gesture.length)
        this.gesture = null;
      const effect =
        !this.quiet && !typing && !active && (stationary || moving)
          ? this.gesture
          : null;
      const stage = effect ? (this.time - effect.start) / effect.length : 0;
      const [x, y, , , heading] = this.body;
      const clip = this.grabbed && !active ? "carry" : state;
      const elapsed = this.time - this.startState;
      const t = active
        ? active.age / active.duration
        : state === "lieDown"
          ? (rest - lying) / 1.6
          : state === "sit"
            ? Math.min(1, elapsed / 1.8)
            : (elapsed % (cycle[clip] || 1)) / (cycle[clip] || 1);
      let yaw = active?.name === "walk" ? heading + Math.sin(t * TAU) : heading;
      if (active?.heading !== undefined) {
        const delta = heading - active.heading;
        yaw =
          active.heading +
          Math.atan2(Math.sin(delta), Math.cos(delta)) *
            smooth((t - 0.72) / 0.28);
      }
      const focusX = (targetX - x) / this.zoom,
        focusY = (targetY - y) / this.zoom;
      const reachLimit = Math.min(
        1,
        (this.scaleModel.length / 2 + 25) /
          Math.max(1, Math.hypot(focusX, focusY)),
      );
      // Carry a sitting pet through its stand-up instead of switching the
      // spine and both forelegs instantly on the first frame of a click.
      if (state === "sit") this.seat = smooth(t / 0.16);
      else if (state === "lieDown" || state === "sleep") this.seat = 0;
      else this.seat = Math.max(0, this.seat - dt / 0.16);
      const stride = moving && (active?.side || this.grabbed) ? 1 : 0;
      const opts = this.poseOptions;
      opts.seated = this.seat;
      opts.stride = stride;
      opts.running = this.run;
      opts.clock = this.time;
      opts.gait = this.phase;
      opts.sign = active?.sign || effect?.sign || 1;
      opts.personality = this.personality;
      opts.quiet = this.quiet;
      opts.reaction = effect?.name;
      opts.stage = stage;
      opts.targetX = focusX * reachLimit;
      opts.targetY = focusY * reachLimit;
      opts.typingTime = keyTime;
      opts.keyMix = typing
        ? smooth(keyTime / 0.2) *
          smooth((1.4 - this.time + this.typingAt) / 0.24)
        : 0;
      const pose = PetRuntime.pose(
        this.coat,
        clip,
        t,
        yaw,
        opts,
        reusePose ? (this.renderPose ??= {}) : undefined,
      );
      const grip = this.grabbed
        ? {
            x: x + (pose.legs.fl[2].x + pose.legs.fr[2].x) * this.zoom * 0.5,
            y: y + (pose.legs.fl[2].y + pose.legs.fr[2].y) * this.zoom * 0.5,
            g: 1,
          }
        : null;
      return (this.previous = {
        x,
        y,
        pose,
        grip,
        scale: this.zoom,
        hotspot: { x: this.x, y: this.y },
        away: this.lag,
        state,
        reaction: typing ? "typing" : effect?.name,
      });
    }
  }
  PetRuntime.configure = (c, coat, settings) => c.configure(coat, settings);
  globalThis.PetController = { create: (input) => new Companion(input) };
})();
