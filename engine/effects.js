"use strict";
(() => {
  const tau = Math.PI * 2;
  const words = {
    cat: "Mew!",
    dog: "Woof!",
    pug: "Boof!",
    dachshund: "Ruff!",
    hamster: "Pip!",
    rabbit: "Thup!",
    redpanda: "Prr!",
    fennec: "Yip!",
    raccoon: "Chrr!",
    otter: "Peep!",
  };
  function star(c, x, y, r) {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * tau) / 10 - Math.PI / 2,
        l = i % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    }
    c.closePath();
    c.fillStyle = "#ffbf3f";
    c.stroke();
    c.fill();
  }
  function heart(c, x, y, size) {
    c.save();
    c.translate(x, y);
    c.scale(size, size);
    c.beginPath();
    c.moveTo(0, 1);
    c.bezierCurveTo(-2, -0.45, -0.67, -1.4, 0, -0.43);
    c.bezierCurveTo(0.67, -1.4, 2, -0.45, 0, 1);
    c.fillStyle = "#ff577e";
    c.lineWidth = 0.34;
    c.stroke();
    c.fill();
    c.restore();
  }
  PetRuntime.effects = (ctx, p) => {
    const { clip, head, phase, progress: t } = p;
    const x = head.x,
      y = head.y - PetArt.models[p.coat].radius - 16;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#fffef9";
    ctx.lineWidth = 2.5;
    if (clip === "spinFall" && t > 0.34 && t < 0.95) {
      for (let i = 0; i < 3; i++) {
        const a = (i * tau) / 3 + phase * 5;
        star(ctx, x + 23 * Math.cos(a), y + 5 * Math.sin(a), 5 + Math.sin(a));
      }
    } else if (clip === "meow" && t > 0.05 && t < 0.96) {
      const label = words[PetRuntime.byId.get(p.coat).animal];
      ctx.translate(x, y - 6);
      const zoom = Math.min(1, t * 6, (1 - t) * 7);
      ctx.scale(zoom, zoom);
      ctx.font = "900 13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const r = ctx.measureText(label).width / 2 + 7;
      ctx.fillStyle = "#fffdf4";
      ctx.strokeStyle = "#443b59";
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, 12, 0, 0, tau);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#302c45";
      ctx.fillText(label, 0, 0);
    } else if (clip === "loading") {
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i === Math.floor(phase * 9) % 8 ? "#ffac42" : "#43536d";
        ctx.beginPath();
        ctx.arc(
          x + 10 * Math.cos((i * tau) / 8),
          y + 10 * Math.sin((i * tau) / 8),
          2.65,
          0,
          tau,
        );
        ctx.stroke();
        ctx.fill();
      }
    } else if (clip === "sleep") {
      ctx.fillStyle = "#53618b";
      ctx.lineWidth = 2.6;
      for (let i = 0; i < 3; i++) {
        const u = (phase * 0.46 + i / 3) % 1;
        ctx.globalAlpha = Math.sin(u * Math.PI);
        ctx.font = "bold " + (10 + u * 6) + "px system-ui";
        ctx.strokeText("z", x + 17 + u * 14, y + 11 - u * 25);
        ctx.fillText("z", x + 17 + u * 14, y + 11 - u * 25);
      }
    } else if (p.happy > 0.05) {
      heart(ctx, x + 12, y + 8 - 11 * p.happy, 8 * p.happy);
      if (p.happy > 0.4) heart(ctx, x - 9, y + 6, 5 * p.happy);
    } else if (clip.startsWith("paw") && t > 0.37 && t < 0.61) {
      // Fan the contact marks away from the face for either paw.
      const l = p.legs.fl[2],
        r = p.legs.fr[2];
      const f = clip === "pawRight" ? r : l;
      const both = clip === "pawBoth";
      const phase = (t - 0.37) / 0.24;
      const x = both ? (l.x + r.x) / 2 : f.x,
        y = both ? (l.y + r.y) / 2 : f.y;
      const angle = Math.atan2(y - head.y, x - head.x);
      ctx.globalAlpha *= 1 - phase;
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        const a = angle + i * 0.59;
        const radius = (both ? 15 : 10) + phase * 5;
        const end = radius + (i % 2 === 0 ? 5 : 3) * (1 - phase);
        ctx.moveTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
        ctx.lineTo(x + Math.cos(a) * end, y + Math.sin(a) * end);
      }
      ctx.lineWidth = 3.6;
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#453942";
      ctx.stroke();
    }
    ctx.restore();
  };
  globalThis.createPointerMarker = () => {
    let alpha = 0;
    return (ctx, frame, dt, x, y, enabled, scale = 1, precise = false) => {
      if (!enabled) {
        alpha = 0;
        return 0;
      }
      const threshold = ["purr360", "spinFall"].includes(frame.state)
        ? 12
        : 50 * scale;
      const target = frame.away > threshold ? 1 : 0;
      alpha = precise
        ? 1
        : target + (alpha - target) * Math.exp(-dt / (target ? 0.055 : 0.047));
      if (alpha < 0.017) alpha = 0;
      if (ctx && alpha > 0) {
        ctx.save();
        ctx.globalAlpha = alpha;
        if (!precise) {
          ctx.fillStyle = "rgba(45,33,68,.13)";
          ctx.beginPath();
          ctx.arc(x, y, 7.5, 0, tau);
          ctx.fill();
        }
        ctx.fillStyle = "#302440";
        ctx.strokeStyle = "white";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, precise ? 2.25 : 3, 0, tau);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      return alpha;
    };
  };
})();
