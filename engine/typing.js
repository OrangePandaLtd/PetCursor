"use strict";
(() => {
  const keyX = (i) => (i - 3) * 7.6;
  PetRuntime.drawKeyboard = (ctx, { mix, key, hit }) => {
    ctx.save();
    ctx.globalAlpha *= mix;
    ctx.translate(0, 15 + 7 * (1 - mix));
    ctx.scale(0.84 + 0.16 * mix, 0.84 + 0.16 * mix);
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#fffaf2";
    ctx.fillStyle = "#39344c";
    ctx.beginPath();
    ctx.moveTo(-29, -8);
    ctx.lineTo(29, -8);
    ctx.lineTo(33, 9);
    ctx.quadraticCurveTo(33, 12, 29, 12);
    ctx.lineTo(-29, 12);
    ctx.quadraticCurveTo(-33, 12, -33, 9);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 7; col++) {
        const active = col === key && row === 1;
        const x = keyX(col) * (1 + row * 0.04);
        const y = row * 5.2 - 6 + (active ? hit * 1.6 : 0);
        if (row === 2 && col > 1 && col < 5) continue;
        ctx.fillStyle =
          active && hit > 0.25 ? "#ffb542" : row === 0 ? "#b9a7dd" : "#faf2ff";
        ctx.fillRect(x - 3.1, y, 6.2, 3.6);
      }
    }
    ctx.fillStyle = "#83dbcc";
    ctx.fillRect(-11, 4.4, 22, 3.6);
    if (hit > 0.54) {
      ctx.translate(keyX(key), 6);
      ctx.globalAlpha *= (hit - 0.54) / 0.46;
      ctx.strokeStyle = "#fff9d6";
      ctx.lineWidth = 1.9;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (const dx of [-1, 0, 1]) {
        ctx.moveTo(dx * 4, 7);
        ctx.lineTo(dx * 7, dx ? 10 : 12);
      }
      ctx.stroke();
    }
    ctx.restore();
  };
})();
