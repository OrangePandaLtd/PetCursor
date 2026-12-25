// Diagnostic only: synchronous JS + Canvas submission. This does not measure
// GPU completion, IPC overhead, CPU of the whole application, or battery use.
const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      deviceScaleFactor: 2,
      viewport: { width: 576, height: 576 },
      offline: true,
    });
    await page.goto(
      pathToFileURL(path.resolve(__dirname, "../live.html")).href,
    );
    const samples = await page.evaluate(() => {
      const clock = performance.now.bind(performance);
      let t = 0;
      performance.now = () => t;
      const frame = {
        x: 200,
        y: 300,
        size: 96,
        width: 576,
        height: 576,
        coat: "hamster",
        marker: true,
        buttons: 0,
        nativeAnchor: true,
        protocolVersion: 2,
        settings: { sleepSeconds: 30 },
      };
      const ctx = document.querySelector("canvas").getContext("2d");
      const clear = ctx.clearRect;
      let pixels = 0;
      ctx.clearRect = function (x, y, w, h) {
        pixels += w * h * devicePixelRatio ** 2;
        clear.call(ctx, x, y, w, h);
      };
      function sample(n, hz, moving) {
        const ms = [];
        pixels = 0;
        let state;
        for (let i = 0; i < n; i++) {
          t += 1000 / hz;
          if (moving) frame.x += 9;
          const a = clock(),
            result = renderPet(frame);
          ms.push(clock() - a);
          state = result.split("|")[4];
        }
        ms.sort((a, b) => a - b);
        return {
          state,
          hz,
          medianMs: +ms[Math.floor(n * 0.5)].toFixed(2),
          p95Ms: +ms[Math.floor(n * 0.95)].toFixed(2),
          clearMPixSec: +((pixels * hz) / n / 1e6).toFixed(2),
        };
      }
      sample(50, 60, true);
      const active = sample(200, 60, true);
      sample(65, 60, false);
      const idle = sample(36, 24, false);
      sample(35, 15, false);
      const sit = sample(140, 15, false);
      sample(200, 10, false);
      const sleep = sample(150, 10, false);
      return [active, idle, sit, sleep];
    });
    console.table(samples);
  } finally {
    await browser.close();
  }
})();
