const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");

(async () => {
  // Motion late in the idle period must restart the timer for every species.
  require("./engine.js");
  for (const animal of Object.keys(PetRenderer.species)) {
    PetRenderer.coat = PetRuntime.pets.find((p) => p.animal === animal).id;
    PetClips.animal = animal;
    const c = PetController.create({ x: 400, y: 300, scale: 0.65 });
    const sleepAt = [];
    for (let t = 0; t <= 58000; t += 50) {
      if (t === 25000 || t === 58000)
        c.pointerMove(t === 25000 ? 460 : 300, 300, t);
      const frame = c.update(0.05, t);
      if (frame.state === "sleep") sleepAt.push(t);
    }
    assert(sleepAt[0] >= 54900 && sleepAt[0] <= 55500, animal + " sleep delay");
    assert.equal(sleepAt.at(-1), 57950, animal + " did not wake on movement");
  }
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: 384, height: 384 },
      deviceScaleFactor: 2,
      offline: true,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(pathToFileURL(__dirname + "/live.html").href);
    const result = await page.evaluate(() => {
      let time = 0;
      performance.now = () => time;
      const canvas = document.querySelector("canvas");
      const states = new Set(),
        sounds = [],
        angles = new Set();
      const draw = PetRenderer.draw;
      PetRenderer.draw = function (ctx, pose, options) {
        if (canvas.dataset.state.startsWith("paw"))
          angles.add(pose.yaw.toFixed(3));
        return draw.call(this, ctx, pose, options);
      };
      const input = {
        width: 384,
        height: 384,
        size: 64,
        x: -1600,
        y: -100,
        buttons: 0,
        marker: true,
        coat: "black",
      };
      function tick(events = []) {
        time += 1000 / 60;
        const sound = renderPet({ ...input, events });
        if (sound) sounds.push(sound);
        states.add(canvas.dataset.state);
      }
      function wait(n) {
        for (let i = 0; i < n; i++) tick();
      }
      for (const [button, dx, dy, coat] of [
        ["left", 7, 1, "black"],
        ["right", -4, -2, "orange"],
        ["both", 2, 5, "charcoal"],
      ]) {
        input.coat = coat;
        for (let i = 0; i < 22; i++) {
          input.x += dx;
          input.y += dy;
          tick();
        }
        tick([button, "up"]);
        wait(55);
      }
      tick([{ wheel: -250 }]);
      wait(80);
      tick(["volume"]);
      wait(80);
      input.buttons = 1;
      const down = { press: "left", x: input.x, y: input.y };
      input.x += 20;
      tick([down]);
      wait(20);
      const pixels = canvas.getContext("2d").getImageData(0, 0, 768, 768).data;
      let ink = 0,
        yarn = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] > 128) ink++;
        if (pixels[i] === 236 && pixels[i + 1] === 102 && pixels[i + 2] === 118)
          yarn++;
      }
      input.buttons = 0;
      tick(["up"]);
      input.busy = true;
      wait(90);
      input.busy = false;
      wait(420);
      const earlySleep = states.has("sleep") || states.has("lieDown");
      // Drive the remaining idle time with the controller's maximum 50ms tick.
      for (let i = 0; i < 500; i++) {
        time += 1000 / 30;
        tick();
      }
      input.x += 1920;
      input.marker = false;
      tick();
      const jump = canvas.getContext("2d").getImageData(0, 0, 768, 768).data;
      tick(["reset", { wheel: 250 }]);
      return {
        earlySleep,
        visibleAfterJump: jump.some(
          (channel, i) => i % 4 === 3 && channel > 128,
        ),
        states: [...states],
        sounds,
        angles: angles.size,
        ink,
        yarn,
        width: canvas.width,
        corner: pixels[3],
      };
    });
    assert.deepEqual(errors, []);
    assert.equal(result.earlySleep, false);
    assert.equal(result.visibleAfterJump, true);
    assert.equal(result.width, 768);
    assert.equal(result.corner, 0);

    assert(result.ink > 3000 && result.yarn > 20, JSON.stringify(result));
    assert(result.angles > 8, JSON.stringify(result));
    for (const pose of [
      "run",
      "pawLeft",
      "pawRight",
      "pawBoth",
      "roll",
      "loading",
      "sleep",
    ])
      assert(result.states.includes(pose), JSON.stringify(result));
    assert.deepEqual(result.sounds, [
      "tap",
      "tap",
      "tap",
      "roll",
      "meow",
      "sleep",
      "wake",
      "roll",
    ]);
    const markers = await page.evaluate(() => {
      const canvas = document.querySelector("canvas");
      const ctx = canvas.getContext("2d");
      let now = 0;
      performance.now = () => now;
      const results = [];
      // Isolate the actual marker pixels from the paw and its shadow.
      const draw = PetRenderer.draw;
      PetRenderer.draw = () => {};
      for (const size of [48, 64, 96]) {
        const data = {
          x: 0,
          y: 0,
          size,
          width: 384,
          height: 384,
          marker: true,
          coat: "black",
        };
        function step(dx, events = []) {
          data.x += dx;
          now += 1000 / 60;
          renderPet({ ...data, events });
          return ctx.getImageData(384, 384, 1, 1).data[3];
        }
        const idle = step(0, ["reset"]);
        const slow = Array.from({ length: 30 }, () => step(2));
        const quick = Array.from({ length: 25 }, () => step(-45));
        const settled = Array.from({ length: 45 }, () => step(0));
        data.marker = false;
        const system = Array.from({ length: 20 }, () => step(45));
        results.push({
          size,
          idle,
          slow: Math.max(...slow),
          quick: Math.max(...quick),
          settled: settled.at(-1),
          system: Math.max(...system),
        });
      }
      PetRenderer.draw = draw;
      return results;
    });
    for (const m of markers) {
      assert(
        m.idle === 0 &&
          m.slow === 0 &&
          m.settled === 0 &&
          m.system === 0 &&
          m.quick > 0,
        JSON.stringify(m),
      );
    }
    // Reproduce the real shake, then move in fractional steps and across
    // the screen. Check the window AND the body inside it, not just their sum:
    // AppKit and WebKit can present those two updates on different frames.
    for (const units of [1, 1.5])
      for (const compact of [false, true]) {
        const fall = await page.evaluate(
          ({ unitsPerPoint, compact }) => {
            let now = 0,
              anchor = null,
              body;
            performance.now = () => now;
            const original = PetRenderer.draw;
            PetRenderer.draw = (ctx, pose, options) => {
              body = [options.x, options.y];
            };
            let maxTransfer = 0;
            const samples = [],
              sounds = [];
            function step(x, y, events = []) {
              now += 15;
              const previousBody = body;
              const response = renderPet({
                nativeAnchor: true,
                unitsPerPoint,
                x,
                y,
                size: 48,
                width: compact ? 108 : 288,
                height: compact ? 108 : 288,
                protocolVersion: compact ? 3 : 1,
                centerX: anchor?.[0] ?? Math.round(x),
                centerY: anchor?.[1] ?? Math.round(y),
                marker: true,
                coat: "orange",
                events,
              });
              const [sound, ax, ay, alpha] = response.split("|");
              if (sound) sounds.push(sound);
              if (anchor)
                maxTransfer = Math.max(
                  maxTransfer,
                  Math.hypot(
                    body[0] - previousBody[0],
                    body[1] - previousBody[1],
                  ),
                );
              anchor = ax && ay ? [+ax, +ay] : null;
              if (document.querySelector("canvas").dataset.state === "spinFall")
                samples.push({ anchor, body, alpha: Number(alpha) });
            }
            for (let i = 0; i < 28; i++) {
              const offset = (Math.floor(i / 5) % 2 ? 5 - (i % 5) : i % 5) * 24;
              step(-500 + offset, 200, i ? [] : ["reset"]);
            }
            for (let i = 0; i < 220; i++) {
              const d = Math.max(0, i - 125);
              step(-400 + d * 6.25, 200 + d * 2.375);
            }
            const end = samples.length;
            for (let i = 0; i < 160; i++) step(200, 425);
            PetRenderer.draw = original;
            return {
              sounds,
              end,
              maxTransfer,
              released: compact
                ? Math.hypot(
                    anchor[0] - 200,
                    anchor[1] - 425 + 14.4 * unitsPerPoint,
                  ) < 25
                : !anchor,
              stable: samples.every(
                (s) =>
                  s.anchor &&
                  s.anchor.every((v, i) => v === samples[0].anchor[i]) &&
                  s.body.every(
                    (v, i) => Math.abs(v - samples[0].body[i]) < 0.001,
                  ),
              ),
              marker: samples.some((s) => s.alpha > 0.9),
            };
          },
          { unitsPerPoint: units, compact },
        );
        assert(
          fall.end > 200 &&
            fall.stable &&
            fall.marker &&
            fall.released &&
            fall.maxTransfer <= 3.001,
          JSON.stringify(fall),
        );
        assert.deepEqual(fall.sounds, ["fall"]);
      }
    for (const extent of [144, 384]) {
      const alignment = await page.evaluate((extent) => {
        let t = 0,
          local,
          coord;
        performance.now = () => t;
        const saved = PetRenderer.draw;
        PetRenderer.draw = (_ctx, _pose, draw) => {
          local = draw.x;
        };
        const result = [];
        for (let i = 0; i < 75; i++) {
          t += 1000 / 60;
          const x = -490 + i * 11;
          const events =
            i === 0
              ? ["reset"]
              : i === 12
                ? [{ press: "left", x: x - 5, y: 150 }, "up"]
                : [];
          const response = renderPet({
            nativeAnchor: true,
            protocolVersion: 3,
            marker: true,
            size: 64,
            width: extent,
            height: extent,
            x,
            y: 150,
            coat: "black",
            events,
          });
          const [, ax, ay] = response.split("|");
          if (!ax || !ay) throw Error("missing body anchor");
          result.push({ x: Number(ax) + local - extent / 2, local });
        }
        PetRenderer.draw = saved;
        return result;
      }, extent);
      for (let i = 1; i < alignment.length; i++) {
        assert(
          alignment[i].x >= alignment[i - 1].x - 0.05,
          "pet jumped back during click",
        );
        assert(
          Math.abs(alignment[i].local - alignment[i - 1].local) < 0.01,
          "WebView counter-motion during movement",
        );
      }
    }
    const pets = await page.evaluate(() => {
      const ctx = document.querySelector("canvas").getContext("2d");
      const results = [];
      let now = 0;
      performance.now = () => now;
      for (const { id: coat } of PetRuntime.pets) {
        let tapped = false;
        for (let i = 0; i < 50; ++i) {
          now += 1000 / 60;
          const s = renderPet({
            coat,
            x: Math.min(i, 12) * 4,
            y: 90,
            size: 64,
            width: 384,
            height: 384,
            events: i === 0 ? ["reset"] : i === 12 ? ["left", "up"] : [],
          });
          if (s === "tap") tapped = true;
        }
        const pixels = ctx.getImageData(0, 0, 768, 768).data;
        const ink = pixels.some((v, i) => i % 4 === 3 && v > 200);
        results.push({
          coat,
          tapped,
          ink,
          correct:
            PetRenderer.coat === coat &&
            PetClips.animal === PetRuntime.byId.get(coat).animal,
        });
      }
      return results;
    });
    for (const pet of pets)
      assert(pet.tapped && pet.ink && pet.correct, JSON.stringify(pet));
    // Sample the eight compass directions and intermediate headings. Isolate
    // the artwork from the shadow and effects so neither can bridge a gap.
    const turns = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 144;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      const failures = [];
      for (const { id } of PetRuntime.pets) {
        for (let step = 0; step < 32; step++) {
          const yaw = (step * Math.PI) / 16;
          const pose = PetRuntime.pose(id, "idle", 0.36, yaw);
          ctx.clearRect(0, 0, 144, 144);
          ctx.save();
          ctx.translate(72, 98);
          ctx.scale(0.8, 0.8);
          PetArt.draw(ctx, id, pose);
          ctx.restore();
          const pixels = ctx.getImageData(0, 0, 144, 144).data;
          const start =
            Math.round(98 + pose.head.y * 0.8) * 144 +
            Math.round(72 + pose.head.x * 0.8);
          const stack = [start];
          while (stack.length) {
            const n = stack.pop();
            if (!(pixels[4 * n + 3] > 64)) continue;
            pixels[4 * n + 3] = 0;
            stack.push(n - 1, n + 1, n - 144, n + 144);
          }
          let detached = 0;
          for (let n = 3; n < pixels.length; n += 4)
            if (pixels[n] > 192) detached++;
          if (detached > 4) failures.push({ id, step, detached });
        }
      }
      return failures;
    });
    assert.deepEqual(turns, [], "detached body parts during turns");
    // Count the ear silhouettes just above the skull, in head-local space.
    const ears = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 180;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      return [-45, 45, -90, 90].map((degrees) => {
        const pose = PetRuntime.pose(
          "corgi",
          "idle",
          0.36,
          (degrees * Math.PI) / 180,
        );
        ctx.clearRect(0, 0, 180, 180);
        ctx.save();
        ctx.translate(90, 120);
        ctx.scale(3, 3);
        ctx.rotate(-pose.tilt);
        ctx.translate(-pose.head.x, -pose.head.y);
        PetArt.draw(ctx, "corgi", pose);
        ctx.restore();
        const row = ctx.getImageData(0, 120 - 22 * 3, 180, 1).data;
        let runs = 0,
          width = 0;
        for (let i = 3; i < row.length; i += 4) {
          width = row[i] > 128 ? width + 1 : 0;
          if (width === 6) runs++;
        }
        return runs;
      });
    });
    assert.deepEqual(ears, [2, 2, 1, 1], "corgi ears at 7, 9, 4 and 6");
    const cats = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 144;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      function silhouette(coat, yaw, options) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.save();
        ctx.translate(72, 100);
        ctx.scale(0.64, 0.64);
        PetArt.draw(
          ctx,
          coat,
          PetRuntime.pose(coat, "idle", 0.36, yaw, options),
        );
        ctx.restore();
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const mask = new Uint8Array(data.length / 4);
        for (let i = 0; i < mask.length; i++) mask[i] = data[4 * i + 3] > 192;
        return mask;
      }
      const models = PetRuntime.pets
        .filter((pet) => pet.animal === "cat")
        .map(({ id }) => ({
          id,
          idle: [-Math.PI / 4, -Math.PI / 2].map((yaw) => silhouette(id, yaw)),
          typing: [0.22, 0.48].map((typingTime) =>
            silhouette(id, 0, { keyMix: 1, typingTime }).reduce(
              (area, pixel) => area + pixel,
              0,
            ),
          ),
        }));
      function distance(a, b) {
        let different = 0,
          union = 0;
        for (let i = 0; i < a.length; i++) {
          different += a[i] ^ b[i];
          union += a[i] | b[i];
        }
        return union ? different / union : 0;
      }
      return {
        typing: models.map(({ id, typing }) => ({ id, typing })),
        pairs: models.flatMap((a, i) =>
          models.slice(i + 1).map((b) => ({
            coats: [a.id, b.id],
            distance: Math.max(
              ...a.idle.map((mask, view) => distance(mask, b.idle[view])),
            ),
          })),
        ),
      };
    });
    assert.equal(cats.typing.length, 6);
    for (const { id, typing } of cats.typing)
      assert(
        typing.every((area) => area > 300),
        `${id} invisible while typing`,
      );
    // Compare opaque body pixels at cursor scale. Small contour and pixel
    // rounding changes are fine, but a recolor alone cannot pass.
    assert.deepEqual(
      cats.pairs.filter(({ distance }) => distance < 0.07),
      [],
      "Cat silhouettes must differ by at least 7% in one of the two views",
    );
    assert.deepEqual(errors, []);
    console.log(
      "Live controller, Retina canvas, drag, audio, pointer, 16 pets, turns and cat silhouettes OK",
    );
  } finally {
    await browser.close();
  }
})();
