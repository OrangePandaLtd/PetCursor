const { loadImage, createCanvas } = require("@napi-rs/canvas");
const assert = require("node:assert/strict");
async function verify(name) {
  const img = await loadImage("assets/" + name + ".png");
  assert.equal(img.width, 512);
  assert.ok([31, 55].includes(img.height / 64));
  const c = createCanvas(512, img.height).getContext("2d");
  c.drawImage(img, 0, 0);
  for (let r = 0; r < img.height / 64; r++)
    for (let f = 0; f < 8; f++) {
      const d = c.getImageData(64 * f, r * 64, 64, 64).data;
      let solid = 0;
      for (let i = 0; i < 4096; i++) {
        if (d[i * 4 + 3] < 32) continue;
        solid++;
        if (i % 64 === 0 || i % 64 === 63 || i < 64 || i >= 4032)
          throw Error(name + " clipped " + [r, f, i % 64, i >> 6]);
      }
      assert(solid > 300);
    }
  console.log(name + " OK");
}
Promise.all(["cat", "black", "noir"].map(verify));
