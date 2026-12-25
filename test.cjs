const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { readFile } = require("node:fs/promises");
const { createHash } = require("node:crypto");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const playgroundURL = pathToFileURL(__dirname + "/index.html").href;

async function verifyDownload(page, coat) {
  const pending = page.waitForEvent("download");
  await page.click("#save");
  const download = await pending;
  assert.equal(download.suggestedFilename(), coat + ".png");
  const buffer = await readFile(await download.path());
  const image = await loadImage(buffer);
  assert.equal(image.width, 512);
  assert.equal(image.height, 55 * 64);
  const canvas = createCanvas(512, 64);
  const ctx = canvas.getContext("2d");
  for (const row of [8, 11, 54]) {
    ctx.clearRect(0, 0, 512, 64);
    ctx.drawImage(image, 0, row * 64, 512, 64, 0, 0, 512, 64);
    const pixels = ctx.getImageData(0, 0, 512, 64).data;
    assert(pixels.some((value, index) => index % 4 === 3 && value > 0), `${coat} row ${row} is blank`);
  }
  return createHash("sha256").update(buffer).digest("hex");
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.install();
    await page.goto(playgroundURL);
    const vectors = [
      ["snow", "cat", 1],
      ["silver", "cat", 1],
      ["cocoa", "cat", 1],
      ["dog", "dog", 1],
      ["pug", "pug", 0.95],
      ["dachshund", "dachshund", 1],
      ["hamster", "hamster", 0.94],
      ["rabbit", "rabbit", 1],
      ["redpanda", "redpanda", 1],
      ["fennec", "fennec", 0.94],
      ["raccoon", "raccoon", 0.96],
      ["otter", "otter", 0.98],
      ["corgi", "dog", 1],
    ];
    const status = () => page.locator("#status").textContent();
    async function verifyCoat(coat) {
      assert.equal(await page.locator("#coat").inputValue(), coat);
      await page.waitForFunction(
        (file) =>
          atlas?.complete &&
          atlas.naturalWidth === 512 &&
          [1984, 3520].includes(atlas.naturalHeight) &&
          atlas.currentSrc.endsWith(file),
        `/assets/${coat}.png`,
      );
      assert.equal(await page.locator("#save").isVisible(), true);
    }
    assert.equal(await page.locator("#coat").inputValue(), "noir");
    assert.equal(await page.locator("#rows button").count(), 0);
    assert.equal(await page.evaluate(() => atlasAttempt), null);
    await page.click("#settingsButton");
    assert.equal(await page.locator("#personality").isChecked(), true);
    await page.uncheck("#personality");
    await page.keyboard.press("Escape");
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(new Date(now + 500));
    async function stroke(fromX, toX, y, steps, stepMs) {
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(fromX + (toX - fromX) * i / steps, y);
        await page.clock.runFor(stepMs);
      }
    }
    await page.mouse.move(430, 300);
    await page.clock.runFor(450);
    await stroke(430, 660, 300, 12, 15);
    assert.match(await status(), /^(Шаг|Бег) /);
    await page.mouse.down();
    const angles = [];
    for (let i = 0; i < 5; i++) {
      await page.clock.runFor(20);
      assert.equal(await status(), "Левая лапа");
      angles.push(await page.evaluate(() => controller.update(0).pose.yaw));
    }
    const angleStep = (from, to) => Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from)));
    assert(angleStep(angles[0], angles.at(-1)) > 0.15, "pet stopped turning during the hit");
    assert(angles.slice(1).every((angle, i) => angleStep(angles[i], angle) < 0.45), "turn snapped");
    assert.equal(await page.locator("#demo-left.active").count(), 1);

    await page.mouse.move(680, 320);
    await page.clock.runFor(90);
    assert.equal(await status(), "Клубок");
    await page.mouse.up();
    await page.clock.runFor(480);
    await page.mouse.click(680, 320, { button: "right" });
    await page.clock.runFor(100);
    assert.equal(await status(), "Правая лапа");
    await page.clock.runFor(500);
    await page.mouse.click(680, 320, { button: "middle" });
    await page.clock.runFor(100);
    assert.equal(await status(), "Обе лапы");

    await page.clock.runFor(550);
    await page.mouse.down();
    await page.clock.runFor(910);
    assert.equal(await status(), "Загрузка");
    await page.mouse.up();
    await page.mouse.wheel(0, 90);
    await page.clock.runFor(100);
    assert.equal(await status(), "Кувырок");

    async function shake(left, right, steps, stepMs) {
      await page.mouse.move(660, 40);
      await page.clock.runFor(100);
      await page.mouse.move(left, 320);
      await page.clock.runFor(80);
      for (let i = 0; i < 5; i++) {
        const from = i % 2 === 0 ? left : right;
        await stroke(from, left + right - from, 320, steps, stepMs);
      }
    }
    await page.clock.runFor(900);
    await shake(560, 596, 6, 26);
    assert.equal(await status(), "Мурлычет");
    await page.clock.runFor(3400);
    await shake(530, 620, 5, 11);
    assert.equal(await status(), "Кружится и падает");

    await page.clock.runFor(6000);
    assert.equal(await status(), "Покой");
    await page.clock.runFor(1200);
    assert.equal(await status(), "Сидит");
    await page.clock.runFor(24000);
    assert.equal(await status(), "Сидит");
    await page.clock.runFor(1100);
    assert.equal(await status(), "Ложится");
    await page.clock.runFor(1800);
    assert.equal(await status(), "Сон");
    await page.mouse.move(620, 332);
    await page.clock.runFor(60);
    assert.equal(await status(), "Просыпается");

    await page.keyboard.press("l");
    await page.clock.runFor(30);
    assert.equal(await status(), "Загрузка");
    await page.locator("#volume").focus();
    await page.keyboard.press("ArrowRight");
    await page.clock.runFor(30);
    assert.equal(await status(), "Мяукает");

    await page.clock.resume();
    const fieldActions = page.locator("#actions button");
    assert.equal(await fieldActions.count(), 11);
    const soundButton = page.locator("#sound");
    assert.equal(await soundButton.getAttribute("aria-pressed"), "true");
    await page.click("#demo-gentle");
    await page.waitForFunction(
      () => sound.currentSrc.endsWith("/purr.wav") && !sound.paused,
    );
    await soundButton.click();
    assert.equal(await soundButton.getAttribute("aria-pressed"), "false");
    assert(await page.evaluate(() => sound.paused && sound.currentTime === 0));
    await page.reload();
    assert.equal(await soundButton.getAttribute("aria-pressed"), "false");
    await page.click("#demo-volume");
    await page.waitForFunction(() => $("status").textContent === "Мяукает");
    assert(await page.evaluate(() => sound.paused && sound.src === ""));
    await soundButton.click();
    await page.click("#demo-volume");
    await page.waitForFunction(
      () => /\/meow(?:-[23])?\.wav$/.test(sound.currentSrc) && !sound.paused,
    );

    await page.click("#sheetTab");
    await fieldActions.first().waitFor({ state: "hidden" });
    assert(await page.evaluate(() => sound.paused));
    const downloads = new Set();
    for (const coat of ["cat", "black", "noir"]) {
      await page.selectOption("#coat", coat);
      await verifyCoat(coat);
      downloads.add(await verifyDownload(page, coat));
    }
    assert.equal(await page.locator("#rows canvas").count(), 55);
    await page
      .locator("#rows canvas")
      .nth(9)
      .click({ position: { x: 3, y: 12 } });
    await page.click("#next");
    await page.waitForFunction(() =>
      document.getElementById("count").value.includes("2/8"),
    );
    assert.match(
      await page.locator("#count").textContent(),
      /Левая лапа · 2\/8/,
    );
    await page.click("#playTab");
    await fieldActions.first().waitFor({ state: "visible" });

    await page.click("#sheetTab");
    await page.locator("#sheet").waitFor({ state: "visible" });
    const vectorPreviews = new Set();
    for (const [coat] of vectors) {
      await page.selectOption("#coat", coat);
      assert.equal(await page.locator("#save").isVisible(), true);
      assert.equal(await page.locator("#rows canvas").count(), 55);
      assert.equal(await page.evaluate(() => atlasAttempt), null);
      const idleRow = page.locator('#rows button[value="8"] canvas');
      await idleRow.click({ position: { x: 3, y: 12 } });
      await page.waitForFunction(() => {
        const idle = document.querySelector('#rows button[value="8"] canvas');
        const { data } = idle.getContext("2d").getImageData(0, 0, 64, 64);
        return data.some((value, i) => i % 4 === 3 && value > 0) &&
          $("count").value === "Покой · 1/8";
      });
      const firstFrame = await page.locator("#preview").evaluate((canvas) => canvas.toDataURL());
      vectorPreviews.add(firstFrame);
      await page.click("#next");
      await page.waitForFunction((firstFrame) => $("count").value === "Покой · 2/8" &&
        $("preview").toDataURL() !== firstFrame, firstFrame);
      downloads.add(await verifyDownload(page, coat));
    }
    assert.equal(vectorPreviews.size, vectors.length);
    assert.equal(downloads.size, 16);
    await page.selectOption("#coat", "noir");
    await verifyCoat("noir");
    assert.equal(await page.locator("#save").isVisible(), true);
    assert.equal(await page.locator("#rows canvas").count(), 55);

    await page.click("#playTab");
    await fieldActions.first().waitFor({ state: "visible" });
    async function verifyAudio(action, asset, label) {
      await page.click(`#demo-${action}`);
      await page.waitForFunction(({ asset, label }) =>
        new RegExp(`/${asset}(?:-[23])?\\.wav$`).test(sound.currentSrc) && !sound.paused &&
        sound.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        $("status").textContent === label, { asset, label }, { timeout: 5000 });
    }
    for (const [animal, voice, soft, audio = animal] of [
      ["dog", "Лает", "Довольно дышит"],
      ["corgi", "Лает", "Довольно дышит", "dog"],
      ["pug", "Лает", "Довольно дышит"],
      ["dachshund", "Лает", "Довольно дышит"],
      ["hamster", "Пищит", "Грызёт"],
      ["redpanda", "Попискивает", "Хрустит бамбуком"],
      ["fennec", "Тявкает", "Довольно дышит"],
      ["raccoon", "Урчит", "Хрустит яблоком"],
      ["otter", "Чирикает", "Хрустит"],
      ["rabbit", "Стучит лапой", "Жуёт"],
    ]) {
      await page.selectOption("#coat", animal);
      assert(await page.evaluate(() => sound.paused && sound.currentTime === 0));
      await verifyAudio("volume", `${audio}-meow`, voice);
      await verifyAudio("gentle", `${audio}-purr`, soft);
      await verifyAudio("rest", `${audio}-sleep`, "Сон");
    }
    await page.mouse.move(440, 270);
    await page.waitForFunction(() =>
      $("status").textContent === "Просыпается" && sound.paused && sound.currentTime === 0);
    await verifyAudio("left", "tap", "Левая лапа");
    await verifyAudio("right", "tap-right", "Правая лапа");
    await verifyAudio("middle", "tap-both", "Обе лапы");
    await verifyAudio("scroll", "roll", "Кувырок");
    await verifyAudio("hard", "fall", "Кружится и падает");
    await page.click("#sheetTab");
    await page.locator("#sheet").waitFor({ state: "visible" });
    await page.locator('#rows button[value="15"]').click();
    await page.waitForFunction(() => $("count").value.startsWith("Стучит лапой · "));
    assert.equal(await page.locator('#rows button[value="16"]').textContent(), "Жуёт");

    const marker = await browser.newPage();
    marker.on("pageerror", (e) => errors.push(e.message));
    await marker.clock.install();
    await marker.goto(playgroundURL);
    await marker.clock.pauseAt(new Date(await marker.evaluate(() => Date.now()) + 150));
    const fieldBox = await marker.locator("#field").boundingBox();
    const y = fieldBox.y + fieldBox.height / 2;
    await marker.mouse.move(fieldBox.x + fieldBox.width / 2, y);
    await marker.clock.runFor(400);
    await marker.evaluate(() => {
      const arc = context.arc;
      window.markerPoints = [];
      context.arc = function (x, y, radius, ...args) {
        if (radius === 7.5 && this.getTransform().a === 1) markerPoints.push([x, y]);
        arc.call(this, x, y, radius, ...args);
      };
    });
    await marker.clock.runFor(100);
    assert.deepEqual(await marker.evaluate(() => markerPoints), []);
    const farX = Math.ceil(fieldBox.x + fieldBox.width - 70);
    await marker.mouse.move(farX, y);
    await marker.clock.runFor(100);
    assert(await marker.evaluate(([x, y]) => markerPoints.some(([mx, my]) =>
      Math.hypot(mx - x, my - y) < 1), [farX - fieldBox.x - 1, y - fieldBox.y - 1]));
    await marker.mouse.move(farX, fieldBox.y - 10);
    await marker.evaluate(() => (markerPoints.length = 0));
    await marker.clock.runFor(100);
    assert.deepEqual(await marker.evaluate(() => markerPoints), []);
    await marker.close();

    const retina = await browser.newPage({ deviceScaleFactor: 2 });
    retina.on("pageerror", (e) => errors.push(e.message));
    await retina.route("**/assets/noir.png", (route) => route.fulfill({
      status: 200, contentType: "image/png", body: "bad png",
    }));
    await retina.goto(playgroundURL);
    await retina.click("#sheetTab");
    await retina.waitForFunction(() => atlasAttempt?.complete && !atlasAttempt.naturalWidth);
    await retina.waitForFunction(() => $("count").value.startsWith("Покой · "));
    assert.equal(await retina.evaluate(() => atlas), null);
    await verifyDownload(retina, "noir");
    await retina.click("#playTab");
    await retina.click("#settingsButton");
    await retina.uncheck("#personality");
    await retina.keyboard.press("Escape");
    await retina.mouse.move(5, 5);
    await retina.waitForFunction(() => $("status").textContent.length > 0);
    for (const [option, coat, animal, animalScale] of [
      ["noir", "black", "cat", 1],
      ["cat", "orange", "cat", 1],
      ["black", "charcoal", "cat", 1],
      ...vectors.map(([coat, animal, scale]) => [coat, coat, animal, scale]),
      ["cat", "orange", "cat", 1],
    ]) {
      await retina.selectOption("#coat", option);
      await retina.waitForFunction(
        ({ coat, animal }) => PetRenderer.coat === coat && PetClips.animal === animal &&
          pet.width === field.clientWidth * 2,
        { coat, animal },
      );
      await retina.evaluate(() => new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }));
      const result = await retina.evaluate((coat) => {
        const reference = document.createElement("canvas");
        const width = field.clientWidth;
        const height = field.clientHeight;
        reference.width = width * 2;
        reference.height = height * 2;
        const ctx = reference.getContext("2d");
        ctx.scale(2, 2);
        const cat = controller.update(0);
        const blank = reference.toDataURL();
        PetRenderer.draw(ctx, cat.pose, {
          x: cat.x, y: cat.y, scale: cat.scale, coat, view: [0, 0, width, height],
        });
        return {
          exact: pet.toDataURL() === reference.toDataURL(),
          nonempty: reference.toDataURL() !== blank,
          scale: cat.scale,
        };
      }, coat);
      assert(result.exact && result.nonempty, `wrong vector render for ${coat} at 2×`);
      assert.equal(result.scale, 1.16 * animalScale);
    }
    await retina.locator("#size").focus();
    await retina.keyboard.press("ArrowRight");
    await retina.waitForFunction(() => controller.update(0).scale === 97 * 1.16 / 96);
    await retina.close();

    const mobile = await browser.newPage({ viewport: { width: 320, height: 660 }, deviceScaleFactor: 2 });
    mobile.on("pageerror", (error) => errors.push(error.message));
    await mobile.goto(playgroundURL);
    await mobile.click("#settingsButton");
    assert(await mobile.locator("#settings").isVisible());
    await mobile.selectOption("#sleepSeconds", "15");
    await mobile.locator("#pace").fill("1.4");
    await mobile.locator("#distance").fill("1.5");
    await mobile.locator("#sensitivity").fill("1.5");
    await mobile.locator("#opacity").fill("55");
    await mobile.check("#precise");
    await mobile.check("#diagnostics");
    await mobile.check("#energy");
    await mobile.selectOption("#fpsLimit", "144");
    await mobile.locator("#clickVolume").fill("35");
    await mobile.locator("#motionVolume").fill("70");
    await mobile.keyboard.press("Escape");
    assert.equal(await mobile.locator("#settingsButton").evaluate((node) => node === document.activeElement), true);
    await mobile.selectOption("#coat", "dachshund");
    await mobile.locator("#size").fill("24");
    await mobile.locator("#volume").fill("72");
    await mobile.reload();
    assert.equal(await mobile.locator("#coat").inputValue(), "dachshund");
    assert.equal(await mobile.locator("#size").inputValue(), "24");
    assert.equal(await mobile.locator("#volume").inputValue(), "72");
    assert.equal(await mobile.locator("#pet").evaluate((canvas) => canvas.style.opacity), "0.55");
    await mobile.locator("#diagnostic").waitFor();
    await mobile.waitForFunction(() => /^(29|30|31) FPS/.test(diagnostic.value));
    assert(await mobile.evaluate(() =>
      pet.width === field.clientWidth && !pointerCanvas.hidden &&
      controller.distance === 1.5 && controller.sleepSeconds === 15 &&
      controller.sensitivity === 1.5
    ));
    assert(await mobile.evaluate(() => document.documentElement.scrollWidth === innerWidth));

    await mobile.click("#demo-right");
    await mobile.waitForFunction(() => sound.currentSrc.endsWith("/tap-right.wav") && !sound.paused);
    assert.equal(await mobile.evaluate(() => sound.volume), 0.72 * 0.35);
    await mobile.click("#demo-scroll");
    await mobile.waitForFunction(() => sound.currentSrc.endsWith("/roll.wav") && !sound.paused);
    assert.equal(await mobile.evaluate(() => sound.volume), 0.72 * 0.7);

    await mobile.click("#settingsButton");
    assert.equal(await mobile.locator("#fpsLimit").inputValue(), "144");
    await mobile.check("#night");
    await mobile.keyboard.press("Escape");
    assert(await mobile.evaluate(() => sound.paused));
    await mobile.click("#demo-volume");
    await mobile.waitForFunction(() => !sound.paused && sound.volume === 0.72 * 0.25);

    await mobile.locator("#field").focus();
    await mobile.keyboard.press("ArrowRight");
    await mobile.waitForFunction(() => {
      if (!keyboardPointer) return false;
      const { x, y } = keyboardPointer;
      const width = pointerCanvas.width;
      const height = pointerCanvas.height;
      return pointerContext.getImageData(
        Math.max(0, Math.min(width - 1, Math.round(x))),
        Math.max(0, Math.min(height - 1, Math.round(y))), 1, 1,
      ).data[3] > 0;
    });
    await mobile.keyboard.press("Space");
    await mobile.waitForFunction(() => $("status").textContent === "Левая лапа");
    await mobile.locator(".reaction-details summary").click();
    await mobile.click("#demo-file");
    await mobile.waitForFunction(() => $("status").textContent === "Нюхает файл");

    await mobile.click("#sheetTab");
    await mobile.locator("#sheet").waitFor();
    assert.equal(await mobile.locator("#rows canvas").count(), 55);
    await mobile.waitForFunction(() => rows.firstElementChild.lastElementChild.hasAttribute("data-drawn"));
    assert.equal(await mobile.locator("#rows canvas").last().getAttribute("data-drawn"), null);
    await mobile.evaluate(() => window.scrollTo(0, 1100));
    await mobile.waitForFunction(() => {
      const header = document.querySelector(".topbar").getBoundingClientRect();
      const toolbar = document.querySelector(".sheet-toolbar").getBoundingClientRect();
      return header.top === 0 && Math.abs(header.bottom - toolbar.top) < 1;
    });
    assert(await mobile.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    await mobile.close();

    const timing = await browser.newPage();
    timing.on("pageerror", (error) => errors.push(error.message));
    await timing.clock.install();
    await timing.goto(playgroundURL + "#sheet");
    await timing.clock.pauseAt(new Date(await timing.evaluate(() => Date.now()) + 200));
    await timing.selectOption("#speed", "2");
    await timing.evaluate(() => { select(9); play(true); });
    await timing.clock.runFor(1020);
    assert.equal(await timing.locator("#count").textContent(), "Левая лапа · 7/8");
    await timing.close();
    assert.deepEqual(errors, []);
    console.log("playground OK");
  } finally {
    await browser.close();
  }
})();
