"use strict";
// A single, softly joined silhouette with markings clipped to the coat.
// The only internal edges are short creases where two limbs touch.
(() => {
  const wasm = PetRuntime.kernel;
  const segments = new Float32Array(wasm.memory.buffer, wasm.bones(), 80 * 7);
  const contour = new Float32Array(wasm.memory.buffer, wasm.path(), 8192);
  let count;
  const clamp = (x) => Math.max(0, Math.min(1, x));

  function bone(a, b, r, s, k = 3) {
    const n = count++ * 7;
    segments[n] = a.x;
    segments[n + 1] = a.y;
    segments[n + 2] = r;
    segments[n + 3] = b.x;
    segments[n + 4] = b.y;
    segments[n + 5] = s;
    segments[n + 6] = k;
  }
  function outline() {
    const end = 2 * wasm.outline(count),
      path = new Path2D();
    let start = 0;
    for (let i = 0; i < end; i += 2) {
      if (!Number.isNaN(contour[i])) continue;
      if (i - start >= 6) {
        let px = contour[i - 2],
          py = contour[i - 1];
        path.moveTo(
          (px + contour[start]) * 0.5,
          (py + contour[start + 1]) * 0.5,
        );
        for (let t = start; t < i; t += 2) {
          const n = t + 2 === i ? start : t + 2;
          const x = contour[t],
            y = contour[t + 1];
          path.quadraticCurveTo(
            x,
            y,
            (x + contour[n]) * 0.5,
            (y + contour[n + 1]) * 0.5,
          );
        }
        path.closePath();
      }
      start = i + 2;
    }
    return path;
  }

  // Body dimensions drive the projected skeleton. Decorative features follow
  // its local head, tail and paw coordinates, including during rolls.
  const cream = "#fff3d9";
  const base = {
    length: 35,
    height: 27,
    width: 15,
    radius: 20,
    tail: 53,
    paw: 5.8,
    ear: 1.5,
    spread: 0.62,
    brush: 5,
    eyeSize: 5.8,
    nose: "#653322",
    pupil: "#291618",
  };
  const coats = {
    orange: {
      fur: "#fa8727",
      eye: "#ffca49",
      rings: "#bf501a",
      inner: "#ffbd78",
      bib: cream,
      socks: cream,
      fold: 1,
      tuft: 5,
      plume: 5,
      brush: 4,
      ear: 1.68,
      eyeSize: 6.6,
    },
    black: {
      fur: "#211f2b",
      eye: "#ffce49",
      pupil: "#0d0c14",
      nose: "#f59794",
      inner: "#85576c",
      length: 35,
      height: 28,
      width: 17,
      radius: 20.6,
      round: 1.6,
      tail: 57,
      brush: 4.2,
      ear: 1.54,
      spread: 0.74,
      paw: 6.25,
      eyeSize: 6.95,
    },
    snow: {
      fur: "#fffdfa",
      eye: "#71c6ef",
      pupil: "#193254",
      nose: "#e68685",
      inner: "#ffc3bd",
      length: 31,
      height: 26,
      width: 16,
      radius: 20.6,
      tail: 46,
      tuft: 6,
      ear: 1.38,
      brush: 6,
      plume: 6,
      eyeSize: 6.25,
      tip: "#d9e6f1",
    },
    charcoal: {
      fur: "#565669",
      eye: "#ffaf42",
      inner: "#38384c",
      nose: "#272131",
      length: 32,
      height: 24,
      width: 18.8,
      radius: 21.4,
      ear: 1.18,
      spread: 0.71,
      brush: 7.3,
      tail: 37,
      paw: 6.65,
      cheeks: "#9391a6",
      round: 4,
      eyeSize: 6.45,
      smile: true,
    },
    silver: {
      fur: "#a0afc2",
      eye: "#bbed85",
      inner: "#e3a6a6",
      stripe: "#53637b",
      rings: "#53637b",
      bib: "#edf3f6",
      cheeks: "#f6fafb",
      length: 38,
      width: 17.3,
      radius: 20.4,
      height: 25,
      tail: 49,
      brush: 7,
      ear: 1.41,
      paw: 6.25,
      round: 2,
      lid: 0.24,
    },
    cocoa: {
      fur: "#f1d2ad",
      eye: "#6bd5ff",
      inner: "#bb8074",
      mask: "#754337",
      nose: "#341d20",
      smile: true,
      socks: "#764336",
      bib: "#fff1dc",
      length: 33,
      height: 26,
      width: 18.1,
      radius: 21.2,
      spread: 0.65,
      ear: 1.32,
      tail: 44,
      brush: 6.4,
      paw: 6.5,
      round: 2,
      eyeSize: 6.65,
    },
  };
  const oval = (ctx, x, y, w, h, color, tilt = 0) => {
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, tilt, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  function cat(ctx, p, m) {
    const [back, chest] = p.body;
    const r = m.radius,
      h = p.head;
    const front = Math.cos(p.headYaw),
      side = Math.sin(p.headYaw),
      roll = p.tilt;
    const sc = Math.sin(roll),
      cc = Math.cos(roll);
    const local = (x, y, z = 0) => ({
      x: h.x + x * cc - y * sc,
      y: h.y + x * sc + y * cc,
      z: z,
    });
    const face = (a, b) =>
      local(
        r * Math.sin(p.headYaw + a) * Math.cos(b) * 0.84,
        r * Math.sin(b + p.pitch * 0.75) * 0.93,
        Math.cos(p.headYaw + a),
      );
    // A separate contour prevents markings on the tail from leaking into
    // ears, head or torso when the projected shapes overlap.
    count = 0;
    const tail = p.tail;
    const thickness = (i) =>
      m.brush +
      (m.plume || 0) * Math.sin((Math.PI * i) / (tail.length - 1)) -
      0.09 * i;
    for (let i = 1; i < tail.length; i++) {
      const a = tail[i - 1],
        b = tail[i];
      bone(a, b, thickness(i - 1), thickness(i), i < 4 ? 3 : 1.15);
      if (m.plume && (i === 6 || i === 9)) {
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        for (const sign of [-1, 1]) {
          const theta = angle + sign * 1.12;
          bone(
            a,
            {
              x: a.x + Math.cos(theta) * (thickness(i) + 4),
              y: a.y + Math.sin(theta) * (thickness(i) + 4),
            },
            5,
            0.65,
            1,
          );
        }
      }
    }
    const tailShape = outline();
    count = 0;
    bone(back, chest, m.width, m.width * 0.88, 2);
    bone(chest, h, m.width * 0.81, r * 0.75, 6);
    for (const [name, [a, k, b]] of Object.entries(p.legs)) {
      const arm = name[0] === "f",
        width = m.paw + (arm ? 0 : 0.35);
      const middle = {
        x: (a.x + 2 * k.x + b.x) / 4,
        y: (a.y + 2 * k.y + b.y) / 4,
      };
      bone(a, middle, arm ? 8.6 : 11.6, width + 0.4, 5.4);
      bone(middle, b, width + 0.55, width + 1.45 * PetArt.strike(p, name), 3);
    }
    bone(local(0, -2), local(0, 2.6), r * 0.96, r * 0.91, 3.5);
    const ears = [];
    // Paint the near ear last, including the folded tip on the tabby.
    const farSign = side >= 0 ? 1 : -1;
    for (const sign of [farSign, -farSign]) {
      const exposure = PetArt.earExposure(sign, side);
      if (exposure > 0) {
        const x =
          sign * r * (m.spread + sign * p.ears * 0.05) * front -
          r * 0.12 * side;
        const folded = m.fold === sign;
        const root = local(x * 0.91, -r * 0.47);
        const tip = local(
          x * 1.02 - r * 0.06 * side,
          -r *
            (0.47 +
              exposure *
                ((folded ? 1.26 : m.ear) + sign * p.ears * 0.1 - 0.47)),
        );
        bone(
          root,
          tip,
          r * (0.31 + 0.18 * Math.abs(front)) * exposure,
          (folded ? 4 : m.round === 4 ? 3.7 : 1.85) * exposure,
          4,
        );
        if (folded)
          bone(
            tip,
            local(
              x * 1.02 - r * 0.06 * side + 6 * front * exposure,
              -r * (0.47 + 0.49 * exposure),
            ),
            4 * exposure,
            1.7 * exposure,
            2,
          );
        ears.push({ tip, root, folded, sign });
      }
      if (m.round)
        bone(
          local(0, 3),
          local(sign * (r * 0.53 + m.round), 5),
          r * 0.77,
          r * 0.45,
          3,
        );
      if (m.tuft)
        for (const t of [0, 1])
          bone(
            local(sign * r * 0.62, 5),
            local(sign * (r + m.tuft - t * 2), 2 + t * 7),
            7,
            0.7,
            1,
          );
    }
    const shape = outline();
    ctx.save();
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = "#fdfbf5";
    ctx.lineWidth = 5.2;
    ctx.stroke(tailShape);
    ctx.stroke(shape);
    function paintTail() {
      ctx.save();
      ctx.fillStyle = m.mask || m.fur;
      ctx.fill(tailShape, "evenodd");
      ctx.clip(tailShape, "evenodd");
      if (m.rings || m.tip) {
        for (let i = 1; i < tail.length; i++) {
          if ((m.rings && ![4, 7, 10].includes(i)) || (m.tip && i < 11))
            continue;
          const a = tail[i - 1],
            b = tail[i];
          if (
            Math.hypot(b.x - back.x, b.y - back.y) < m.width + 1 &&
            b.z < back.z
          )
            continue;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = m.rings || m.tip;
          ctx.lineWidth = 2 * thickness(i) + 2;
          ctx.lineCap = m.rings ? "butt" : "round";
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    paintTail();
    ctx.fillStyle = m.fur;
    ctx.fill(shape, "evenodd");
    ctx.clip(shape, "evenodd");
    const coatInk = m.stripe;
    for (const { tip, root, folded, sign } of ears) {
      const x = tip.x - root.x,
        y = tip.y - root.y;
      const angle = Math.atan2(x, -y);
      ctx.save();
      ctx.translate(tip.x, tip.y);
      ctx.rotate(angle);
      const depth = Math.hypot(x, y);
      const width = r * (0.3 + 0.14 * Math.abs(front));
      // Confine pigment to this ear, including when the two tips coincide.
      ctx.beginPath();
      ctx.moveTo(-3, -3);
      ctx.lineTo(3, -3);
      ctx.lineTo(width, depth);
      ctx.lineTo(-width, depth);
      ctx.closePath();
      ctx.clip();
      if (m.mask || folded || sign !== farSign) {
        ctx.fillStyle = m.mask || (folded ? "#eb711b" : m.fur);
        ctx.fillRect(-width, -3, width * 2, depth + 4);
      }
      if (!folded) {
        const visible = clamp(front * 1.7 - sign * side * 0.24);
        ctx.globalAlpha = visible;
        oval(ctx, 0, depth * 0.42, 3.3 * visible, depth * 0.29, m.inner);
      }
      ctx.restore();
    }
    // Occlude ear roots from the back as well as the front. Otherwise
    // their local pigment polygons draw a flat stripe across the skull.
    oval(ctx, h.x, h.y, r * 0.97, r * 1.05, m.fur, roll);
    if (coatInk) {
      const dx = chest.x - back.x,
        dy = chest.y - back.y;
      const len = Math.hypot(dx, dy);
      ctx.save();
      ctx.translate(back.x, back.y);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.scale(1, dx < 0 ? -1 : 1);
      ctx.globalAlpha = 0.94 * clamp((len - 7) / 12);
      for (let j = 0; j < 4; j++) {
        const x = len * (0.22 * j - 0.1);
        const bottom = (j % 2 === 0 ? -0.03 : -0.27) * m.width;
        ctx.beginPath();
        ctx.moveTo(x - 3.2, -m.width - 2);
        ctx.bezierCurveTo(x - 2, -9, x + 2, bottom, x + 3, bottom);
        ctx.quadraticCurveTo(x + 4, -2, x + 1.7, -m.width - 2);
        ctx.fillStyle = coatInk;
        ctx.fill();
      }
      ctx.restore();
    }
    // Contour the weight-bearing paw only inside the shoulder. Fade the
    // seam towards the chest, so there is no ring at the joint.
    for (const [name, [a, k, b]] of Object.entries(p.legs)) {
      const strike = PetArt.strike(p, name);
      if (name[0] !== "f" || (!strike && b.z < back.z - 2)) continue;
      const alpha = p.keyboard ? 0.36 : 0.2 + 0.32 * strike;
      const fade = ctx.createLinearGradient(a.x, a.y, b.x, b.y + 1);
      fade.addColorStop(0, "rgba(44,20,14,0)");
      fade.addColorStop(0.6, "rgba(44,20,14," + alpha + ")");
      fade.addColorStop(1, "rgba(44,20,14,.05)");
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(k.x, k.y, b.x, b.y);
      ctx.lineCap = "round";
      ctx.strokeStyle = fade;
      ctx.lineWidth = m.paw * 2 + 1.2;
      ctx.stroke();
      ctx.strokeStyle = m.fur;
      ctx.lineWidth = m.paw * 2;
      ctx.stroke();
    }
    if (m.bib && front > 0) {
      const chin = local(0, r * 0.94);
      oval(ctx, chin.x, chin.y, r * 0.52 * front, r * 0.42, m.bib, roll);
    }
    if (m.socks) {
      for (const [name, [, k, foot]] of Object.entries(p.legs)) {
        ctx.save();
        // Fade distant feet behind the nearer pair when viewed end-on.
        const fore = name[0] === "f";
        const depth = (fore ? chest : back).z;
        ctx.globalAlpha =
          clamp(1 - (Math.max(0, -depth) - 5) / 9) *
          clamp(1 - Math.max(0, depth - foot.z - 1) / 4);

        for (const joint of p.body) {
          if (foot.z < joint.z)
            ctx.globalAlpha *= clamp(
              (Math.hypot(foot.x - joint.x, foot.y - joint.y) - m.width * 0.6) /
                m.paw,
            );
        }
        const angle = Math.atan2(foot.y - k.y, foot.x - k.x);
        ctx.translate(foot.x, foot.y);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.globalAlpha = Math.max(ctx.globalAlpha, PetArt.strike(p, name));
        const w = m.paw + 0.25 + 1.45 * PetArt.strike(p, name);
        ctx.arc(0, 0, w, -Math.PI / 2, Math.PI / 2);
        ctx.lineTo(-2, w);
        ctx.quadraticCurveTo(-5, 0, -2, -w);
        ctx.fillStyle = m.socks;
        ctx.fill();
        ctx.restore();
      }
    }
    // Rear views expose the tail in front of the haunches. Protect the
    // head even if the silhouette of the tail crosses it.
    if (tail[6].z > back.z && back.z > chest.z) {
      ctx.save();
      ctx.beginPath();
      ctx.globalAlpha *=
        clamp((back.z - chest.z) / 7) * clamp((tail[6].z - back.z) / 3);
      ctx.rect(-160, -160, 320, 320);
      ctx.moveTo(h.x + r * 1.09, h.y);
      ctx.arc(h.x, h.y, r * 1.09, 0, Math.PI * 2);
      ctx.clip("evenodd");
      paintTail();
      ctx.restore();
    }
    if (h.z > back.z || front > -0.56) {
      // Repaint the head above the forepaws. A moving click can be inside
      // the projected skull without the foreleg ever crossing the face.
      oval(ctx, h.x, h.y, r * 0.97, r * 1.05, m.fur, roll);
      ctx.save();
      // All facial markings share the same curved boundary. In profile
      // the far half of the muzzle passes behind the head.
      ctx.beginPath();
      ctx.ellipse(h.x, h.y, r * 0.98, r * 1.05, roll, 0, Math.PI * 2);
      ctx.clip();
      if (m.mask) {
        // Soft points follow the bridge and fade into the cheek. The far
        // cheek rolls out of sight instead of forming a disk in profile.
        for (const a of [-0.54, 0.54, 0]) {
          const bridge = a === 0;
          const pt = face(a, bridge ? 0.36 : 0.045);
          if (pt.z < -0.25) continue;
          ctx.save();
          ctx.translate(pt.x, pt.y);
          ctx.rotate(roll);
          ctx.globalAlpha *= clamp((pt.z + 0.25) * 2) * (bridge ? 0.84 : 1);
          ctx.scale(0.39 + 0.47 * clamp(pt.z), bridge ? 0.58 : 0.67);
          const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
          shade.addColorStop(0, bridge ? "#aa7357" : m.mask);
          shade.addColorStop(0.42, bridge ? "#a96f51" : m.mask);
          shade.addColorStop(1, "rgba(159,101,70,0)");
          ctx.fillStyle = shade;
          ctx.fillRect(-r, -r, 2 * r, 2 * r);
          ctx.restore();
        }
      }
      if (coatInk && front > 0.06) {
        for (const sign of [-1, 1]) {
          for (const y of [0.18, 0.37]) {
            const q = face(sign * 1.32, y);
            if (q.z > 0)
              oval(
                ctx,
                q.x,
                q.y,
                3.8 * q.z,
                0.89 * q.z,
                coatInk,
                roll - sign * 0.2,
              );
          }
        }
        for (let i = -1; i <= 1; i++) {
          const pos = face(i * 0.29, -0.42);
          if (pos.z > 0)
            oval(
              ctx,
              pos.x,
              pos.y,
              1.44 * pos.z + 0.34,
              i === 0 ? 5.5 : 4.5,
              coatInk,
              roll + i * 0.15,
            );
        }
      }
      if (front > -0.18) {
        const nose = m.mask
          ? local(side * r * 0.92, r * Math.sin(0.31 + p.pitch * 0.75) * 0.93)
          : face(0, 0.36);
        ctx.save();
        ctx.translate(nose.x, nose.y);
        ctx.rotate(roll);
        ctx.scale(
          (0.45 + 0.55 * front) * clamp((front + 0.18) * 4),
          clamp((front + 0.18) * 5),
        );
        if (m.cheeks)
          for (const sign of [-1, 1]) oval(ctx, sign * 4, 3, 5.4, 5, m.cheeks);
        if ((!m.cheeks || m.smile) && p.mouth < 0.12) {
          ctx.beginPath();
          ctx.moveTo(m.smile ? -4.1 : -3.8, m.smile ? 1.95 : 2.9);
          ctx.quadraticCurveTo(-2, 5, 0, 2.3);
          ctx.quadraticCurveTo(2, 5, m.smile ? 4.1 : 3.8, m.smile ? 1.95 : 2.9);
          ctx.lineWidth = m.smile ? 1.55 : 1.25;
          ctx.strokeStyle = m.nose;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(-2.4, -0.3);
        ctx.bezierCurveTo(-2.7, -2.4, 2.7, -2.4, 2.4, -0.3);
        ctx.quadraticCurveTo(0, 3.6, -2.4, -0.3);
        ctx.fillStyle = m.nose;
        ctx.fill();
        ctx.restore();
      }
      for (let sign of [-1, 1]) {
        const a = sign * 0.54,
          pos = face(a, 0.025);
        const visibility = clamp((pos.z + 0.025) * 3.8);
        if (visibility <= 0.015) continue;
        const width = m.eyeSize * (0.19 + 0.81 * clamp(pos.z)) * visibility;
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(roll);
        ctx.scale(1, Math.sqrt(visibility));
        const eyelid = m.mask || m.fur === coats.black.fur ? m.eye : m.pupil;
        if (p.dizzy > 0.5) {
          ctx.beginPath();
          for (let i = 0; i < 24; i++) {
            const angle = i * 0.55 + p.phase * 4,
              size = i * 0.18;
            ctx.lineTo(size * Math.cos(angle), size * Math.sin(angle));
          }
          ctx.lineWidth = 1.3;
          ctx.strokeStyle = eyelid;
          ctx.stroke();
        } else if (p.open < 0.15 || p.happy > 0.45) {
          ctx.beginPath();
          ctx.moveTo(-width, 0);
          ctx.quadraticCurveTo(0, p.happy > 0.45 ? -4 : 4, width, 0);
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = eyelid;
          ctx.stroke();
        } else {
          ctx.scale(1, Math.max(0.1, p.open));
          const size = m.eyeSize;
          if (m.lid) {
            ctx.beginPath();
            ctx.moveTo(-width * 1.2, -size * (1 - m.lid + sign * 0.18));
            ctx.lineTo(width * 1.2, -size * (1 - m.lid - sign * 0.18));
            ctx.lineTo(width * 1.2, size);
            ctx.lineTo(-width * 1.2, size);
            ctx.clip();
          }
          oval(ctx, 0, 0, width, size, m.eye);
          oval(
            ctx,
            p.lookX * 0.59,
            p.lookY * 0.67,
            width * (m.lid ? 0.61 : 0.74),
            size * 0.76,
            m.pupil,
          );
          oval(
            ctx,
            -width * 0.24,
            -size * 0.3,
            width * 0.17,
            size * 0.17,
            "#fffaf0",
          );
        }
        ctx.restore();
      }
      if (p.mouth > 0.12 && front > 0.14) {
        const pos = face(0, 0.53);
        oval(ctx, pos.x, pos.y, p.mouth * 4.5, p.mouth * 5, "#48191a", roll);
        oval(
          ctx,
          pos.x,
          pos.y + p.mouth * 2,
          p.mouth * 2.8,
          p.mouth * 2.2,
          "#ec7e80",
          roll,
        );
      }
      ctx.restore();
    }
    ctx.restore();
  }
  const special = (PetArt.specials ??= {});
  for (const [id, coat] of Object.entries(coats)) {
    const model = { ...base, ...coat };
    special[id] = { model, draw: (ctx, pose) => cat(ctx, pose, model) };
  }
})();
