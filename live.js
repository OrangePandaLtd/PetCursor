// Native hosts move a transparent window with the pointer. Keep the simulation
// in desktop coordinates so moving the window never moves the cat's feet.
(() => {
  "use strict";
  const canvas = document.getElementById("cat");
  // The native overlay is small and fully repainted. A CPU-backed canvas
  // avoids retaining WebKit GPU resources for each animated vector path.
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const sounds = {
    roll: "roll",
    spinFall: "fall",
    sleep: "sleep",
    purr360: "purr",
  };
  // Signed desktop positions support monitors left of the primary display.
  const origin = 0;
  let controller, previous, press, sound, drawMarker;
  let anchor = null;
  let loading = false;
  let epoch = 0;
  let dirty = null;
  let config = null;
  let currentCoat;
  let protocol = 1;
  const reactionEvents = new Set([
    "typing",
    "charging",
    "lowBattery",
    "return",
    "file",
  ]);
  function applyPreferences(coat, settings) {
    if (
      config &&
      currentCoat === coat &&
      config.sleepSeconds === settings.sleepSeconds &&
      config.speed === settings.speed &&
      config.distance === settings.distance &&
      config.sensitivity === settings.sensitivity &&
      config.precise === settings.precise &&
      config.personality === settings.personality &&
      config.reducedMotion === settings.reducedMotion
    )
      return;
    PetRuntime.configure(controller, coat, settings);
    config = { ...settings };
    currentCoat = coat;
  }

  function reset(x, y, scale) {
    config = null;
    anchor = null;
    drawMarker = createPointerMarker();
    controller = PetController.create({ x, y, scale });
    controller.on("state", ({ state, prev }) => {
      if (sounds[state]) sound = sounds[state];
      else if (prev === "sleep" && !sound) sound = "wake";
      canvas.dataset.state = state;
    });
    controller.on("hit", ({ side }) => {
      sound =
        protocol === 1
          ? "tap"
          : side === "right"
            ? "tapRight"
            : side === "both"
              ? "tapBoth"
              : "tap";
    });
    controller.on("meow", () => {
      sound = "meow";
    });
    canvas.dataset.state = controller.state;
    loading = false;
    previous = press = null;
  }

  function release() {
    if (press?.drag) controller.drop();
    press = null;
  }

  window.renderPet = (input) => {
    const {
      width,
      height,
      size,
      coat,
      events = [],
      buttons,
      marker,
      busy,
    } = input;
    protocol = input.protocolVersion ?? 1;
    if (protocol !== 1 && protocol !== 2 && protocol !== 3)
      throw new Error("Unsupported PetCursor protocol");
    const timestamp = performance.now();
    const x = input.x + origin,
      y = input.y + origin;
    PetRenderer.coat = coat;
    const changedAnimal = PetClips.animal !== PetRenderer.animal;
    PetClips.animal = PetRenderer.animal;
    const scale =
      (size / 110) * (PetRenderer.species[PetRenderer.animal].scale || 1);
    sound = "";
    if (!controller || changedAnimal || events.includes("reset")) {
      // scroll() caps its event time relative to the controller's last tick.
      epoch = timestamp;
      reset(x, y, scale);
    }
    const now = timestamp - epoch;
    const dt = previous ? (now - previous.time) / 1000 : 1 / 60;
    controller.setScale(scale);
    applyPreferences(coat, input.settings || {});
    controller.setEdge(input.edgeX, input.edgeY);
    // A button can go down between two render ticks. Replay its own
    // coordinates before applying the newest pointer sample.
    const sample = previous;
    for (const event of events) {
      const side = event.press || event;
      if (side === "left" || side === "right" || side === "both") {
        release();
        const px = event.press ? event.x + origin : x;
        const py = event.press ? event.y + origin : y;
        controller.press(side, px, py, now);
        press = { x: px, y: py, time: now };
      } else if (event === "up") release();
      else if (event === "cancelTyping") controller.cancelTyping();
      else if (reactionEvents.has(event)) {
        if (event === "file" && press) press.file = true;
        controller.react(event);
      } else if (event === "volume") controller.meow(1);
      else if (event === "wheel" || event.wheel)
        controller.scroll(0, event.wheel || 100, now);
    }
    if (!sample || sample.x !== x || sample.y !== y)
      controller.pointerMove(x, y, now);
    previous = { x, y, time: now };
    if (!buttons) release();
    // The global mouse monitor may have missed a press during a pause or
    // WebView restart. Reconcile held state without replaying a tap.
    else if (!press) press = { x, y, time: now, file: events.includes("file") };
    if (press && !press.drag && Math.hypot(x - press.x, y - press.y) > 5)
      press.drag = controller.grab({ height: 24, dy: 6 * scale });
    const waiting = Boolean(
      busy || (press && !press.drag && now - press.time >= 800),
    );
    if (waiting !== loading) controller.setLoading((loading = waiting));

    const frame = controller.update(dt, now, true);
    const w = Math.round(width * devicePixelRatio);
    const h = Math.round(height * devicePixelRatio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      dirty = null;
    }
    ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
    // Clear last frame's drawing bounds. Keep a generous margin for tails,
    // speech bubbles and FX. Clipping is handled by the canvas itself.
    const trackBody = input.nativeAnchor && protocol === 3;
    const compact = trackBody && Math.min(width, height) < 3 * size;
    if (compact) ctx.clearRect(0, 0, width, height);
    else if (dirty) ctx.clearRect(dirty.x, dirty.y, dirty.side, dirty.side);
    const cx = width / 2,
      cy = height / 2;
    // Moving the native window and counter-scrolling a WebView are not atomic.
    // Leave both the window and the local drawing origin still during a fall.
    const units = input.unitsPerPoint || 1;
    const worldX = frame.x - origin,
      worldY = frame.y - origin;
    const limit = Math.min(cx, cy) - 1.5 * size;
    // Compact v3 windows follow the projected body directly. Offset both
    // coordinate spaces equally to leave more room for ears and bubbles.
    if (compact) {
      anchor ??= {};
      anchor.x = worldX;
      anchor.y = worldY - 0.3 * size * units;
    } else if (trackBody) {
      // A v3 host moves the window only on completion. Most motion is pure
      // translation of the window, not a race between two opposite offsets.
      if (!anchor) anchor = { x: input.x, y: input.y };
      else if (frame.state !== "spinFall") {
        anchor.x += worldX - anchor.lastX;
        anchor.y += worldY - anchor.lastY;
        // Recenter gently at rest. Limit the offset change even on slow frames.
        if (
          frame.state === "idle" ||
          frame.state === "sit" ||
          frame.state === "sleep"
        ) {
          const dx = input.x - anchor.x,
            dy = input.y - anchor.y;
          const amount = Math.min(
            1,
            (Math.min(2.5, dt * 130) * units) /
              Math.max(0.001, Math.hypot(dx, dy)),
          );
          anchor.x += dx * amount;
          anchor.y += dy * amount;
        }
      }
    } else if (input.nativeAnchor && frame.state === "spinFall") {
      if (!anchor) {
        const ax = input.centerX ?? input.x,
          ay = input.centerY ?? input.y;
        const fits = Math.hypot(worldX - ax, worldY - ay) <= limit * units;
        anchor = { x: fits ? ax : worldX, y: fits ? ay : worldY };
      }
    } else if (anchor) {
      // Move the window with the recovering pet first. Once in range,
      // transfer only a few points per frame back to the canvas. A single
      // large counter-movement can flash if the two layers present apart.
      anchor.x += worldX - anchor.lastX;
      anchor.y += worldY - anchor.lastY;
      if (Math.hypot(worldX - input.x, worldY - input.y) <= limit * units) {
        const shiftX = input.x - anchor.x,
          shiftY = input.y - anchor.y;
        const distance = Math.hypot(shiftX, shiftY);
        const step = Math.min(4, dt * 200) * units;
        if (distance <= step) {
          anchor = null;
        } else {
          anchor.x += (shiftX * step) / distance;
          anchor.y += (shiftY * step) / distance;
        }
      }
    }
    if (anchor) {
      anchor.lastX = worldX;
      anchor.lastY = worldY;
    }
    const dx = anchor ? (worldX - anchor.x) / units : (frame.x - x) / units;
    const dy = anchor ? (worldY - anchor.y) / units : (frame.y - y) / units;
    const follow = compact
      ? 1
      : Math.min(1, limit / Math.max(1, Math.hypot(dx, dy)));
    const bodyX = cx + dx * follow,
      bodyY = cy + dy * follow;
    const radius = Math.ceil(1.65 * size + 10);
    dirty = compact
      ? null
      : {
          x: Math.floor(bodyX - radius),
          y: Math.floor(bodyY - radius),
          side: 2 * radius + 2,
        };
    PetRenderer.draw(ctx, frame.pose, {
      x: bodyX,
      y: bodyY,
      scale: frame.scale,
    });
    if (press?.drag && frame.grip) {
      const r = 16 * scale;
      const itemX = bodyX + (frame.grip.x - frame.x) / units;
      const itemY = bodyY + (frame.grip.y - frame.y) / units;
      PetRuntime.drawItem(
        ctx,
        press.file ? "file" : coat,
        itemX,
        itemY,
        r,
        (frame.grip.x - origin) / r,
      );
      // The grip can extend beyond the silhouette during a jump.
      if (Math.hypot(itemX - bodyX, itemY - bodyY) + 3 * r > radius)
        dirty = { x: 0, y: 0, side: Math.max(width, height) };
    } else if (frame.reaction === "file") {
      PetRuntime.drawItem(ctx, "file", bodyX, bodyY - 9 * scale, 16 * scale, 0);
    }
    const opacity = drawMarker(
      anchor ? null : ctx,
      frame,
      dt,
      cx,
      cy,
      marker,
      scale / 1.16,
      config.precise,
    );
    if (input.nativeAnchor) {
      const result = anchor
        ? `${sound}|${anchor.x}|${anchor.y}|${opacity}`
        : `${sound}|||0`;
      // Keep the display at motion rate until the native window has
      // completed the handoff. The pet may already be in an idle pose.
      const state =
        !trackBody && anchor && frame.state !== "spinFall"
          ? "recover"
          : frame.reaction === "typing"
            ? "typing"
            : frame.state;
      return protocol >= 2 ? result + "|" + state : result;
    }
    return sound;
  };
})();
