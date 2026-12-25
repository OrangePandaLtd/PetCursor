"use strict";
(() => {
  const TAU = Math.PI * 2;
  const ELEVATION = 0.38;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const lerp = (a, b, t) => a + (b - a) * t;

  const raccoon = {
    model: { length: 34, height: 27, width: 16, radius: 20.2, tail: 48 },
    skull: [21.7, 17.3, 18.6],
    ear: { center: [15.1, 16.1, -3.7], radii: [5.5, 6.3, 4.3] },
    coat: {
      back: "#a5acbc",
      fur: "#8995a5",
      shade: "#748196",
      rim: "#505b70",
      chest: "#c7cdd0",
      ear: "#bfa6ad",
      muzzle: "#f3e5d4",
      chin: "#fff0da",
      mask: "#3a3c4c",
      pupil: "#191c28",
      nose: "#262734",
      glint: "#7c7281",
      mouth: "#582e40",
      paws: "#555d70",
      claws: "#9d9ead",
      tail: "#484b5b",
      spot: "#a99899",
    },
  };
  const otter = {
    model: { length: 36.5, height: 22, width: 17.2, radius: 19.5, tail: 44 },
    skull: [22.25, 17.2, 20.6],
    ear: { center: [16.9, 14.2, -4.6], radii: [4.9, 5.1, 4.2] },
    coat: {
      back: "#bc865b",
      fur: "#a47152",
      shade: "#9a6246",
      rim: "#663e36",
      chest: "#efc498",
      ear: "#d7987b",
      muzzle: "#f8d9ab",
      chin: "#fff0cd",
      pupil: "#251b25",
      nose: "#3f2630",
      glint: "#a17266",
      mouth: "#642e39",
      paws: "#885236",
      claws: "#c18a66",
      tail: "#865339",
      spot: "#9a614c",
    },
  };

  function oval(x, y, rx, ry, angle = 0) {
    const path = new Path2D();
    path.ellipse(x, y, rx, ry, angle, 0, TAU);
    return path;
  }

  function fill(ctx, path, color) {
    ctx.fillStyle = color;
    ctx.fill(path);
  }

  function stroke(ctx, path, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
  }

  function tube(samples) {
    const edges = samples.map(({ x, y, radius, dx, dy }) => {
      const length = Math.hypot(dx, dy) || 1;
      const u = (dx / length) * radius;
      const v = (dy / length) * radius;
      return { x, y, u, v };
    });
    const path = new Path2D();
    const start = edges[0];
    const end = edges.at(-1);
    path.moveTo(start.x - start.v, start.y + start.u);
    for (const { x, y, u, v } of edges.slice(1)) path.lineTo(x - v, y + u);
    path.bezierCurveTo(
      end.x - end.v + end.u * 1.33,
      end.y + end.u + end.v * 1.33,
      end.x + end.v + end.u * 1.33,
      end.y - end.u + end.v * 1.33,
      end.x + end.v,
      end.y - end.u,
    );
    for (let index = edges.length - 2; index >= 0; index--) {
      const { x, y, u, v } = edges[index];
      path.lineTo(x + v, y - u);
    }
    path.bezierCurveTo(
      start.x + start.v - start.u * 1.33,
      start.y - start.u - start.v * 1.33,
      start.x - start.v - start.u * 1.33,
      start.y + start.u - start.v * 1.33,
      start.x - start.v,
      start.y + start.u,
    );
    path.closePath();
    return path;
  }

  function spine(start, end, radii) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (Math.hypot(dx, dy) < 0.5) {
      return oval(start.x, start.y, radii[0], radii[0]);
    }
    return tube(
      radii.map((radius, index) => {
        const t = index / (radii.length - 1);
        return {
          x: lerp(start.x, end.x, t),
          y: lerp(start.y, end.y, t),
          radius,
          dx,
          dy,
        };
      }),
    );
  }

  // Reuse the kernel's orthographic view for the head volume and its markings.
  function headFrame(pose) {
    const cy = Math.cos(pose.headYaw),
      sy = Math.sin(pose.headYaw);
    const cp = Math.cos(pose.pitch),
      sp = Math.sin(pose.pitch);
    const cr = Math.cos(pose.tilt),
      sr = Math.sin(pose.tilt);
    return (x, y, z) => {
      const right = x * cy + z * sy;
      const forward = z * cy - x * sy;
      const down = -y * cp + forward * sp;
      const depth = forward * cp + y * sp;
      const vertical = down + ELEVATION * depth;
      return {
        x: right * cr - vertical * sr,
        y: right * sr + vertical * cr,
        facing: depth - ELEVATION * down,
      };
    };
  }

  function volume(origin, frame, [rx, ry, rz]) {
    const axes = [frame(rx, 0, 0), frame(0, ry, 0), frame(0, 0, rz)];
    const xx = axes.reduce((value, axis) => value + axis.x ** 2, 0);
    const xy = axes.reduce((value, axis) => value + axis.x * axis.y, 0);
    const yy = axes.reduce((value, axis) => value + axis.y ** 2, 0);
    const spread = Math.hypot(xx - yy, 2 * xy);
    const outline = oval(
      origin.x,
      origin.y,
      Math.sqrt((xx + yy + spread) / 2),
      Math.sqrt((xx + yy - spread) / 2),
      Math.atan2(2 * xy, xx - yy) / 2,
    );

    function decal(azimuth, elevation) {
      const cos = Math.cos(elevation);
      const direction = [
        Math.sin(azimuth) * cos,
        Math.sin(elevation),
        Math.cos(azimuth) * cos,
      ];
      const scale =
        1 / Math.hypot(direction[0] / rx, direction[1] / ry, direction[2] / rz);
      const [x, y, z] = direction.map((coordinate) => coordinate * scale);
      let nx = x / rx ** 2,
        ny = y / ry ** 2,
        nz = z / rz ** 2;
      const norm = Math.hypot(nx, ny, nz);
      nx /= norm;
      ny /= norm;
      nz /= norm;
      const sideLength = Math.hypot(nx, nz);
      const sx = nz / sideLength,
        sz = -nx / sideLength;
      return (u, v) => {
        const px = x + sx * u + ny * sz * v;
        const py = y + (nz * sx - nx * sz) * v;
        const pz = z + sz * u - ny * sx * v;
        const radius = 1 / Math.hypot(px / rx, py / ry, pz / rz);
        const point = frame(px * radius, py * radius, pz * radius);
        const normal = frame(px / rx ** 2, py / ry ** 2, pz / rz ** 2);
        return {
          x: origin.x + point.x,
          y: origin.y + point.y,
          facing: normal.facing,
        };
      };
    }

    return { outline, decal };
  }

  function decalEllipse(ctx, map, color, x, y, rx, ry, angle = 0, taper = 0) {
    const path = new Path2D();
    const cosine = Math.cos(angle),
      sine = Math.sin(angle);
    let visible = false;
    for (let index = 0; index < 36; index++) {
      const theta = (index * TAU) / 36;
      const height = Math.sin(theta);
      const u = rx * Math.cos(theta) * (1 + taper * height);
      const v = ry * height;
      const point = map(x + u * cosine - v * sine, y + u * sine + v * cosine);
      if (point.facing < 0) continue;
      if (visible) path.lineTo(point.x, point.y);
      else path.moveTo(point.x, point.y);
      visible = true;
    }
    if (visible) {
      path.closePath();
      fill(ctx, path, color);
    }
  }

  function decalLine(ctx, map, points, color, width) {
    const path = new Path2D();
    let visible = false;
    for (const [x, y] of points) {
      const point = map(x, y);
      if (point.facing >= 0) {
        if (visible) path.lineTo(point.x, point.y);
        else path.moveTo(point.x, point.y);
      }
      visible = point.facing >= 0;
    }
    stroke(ctx, path, color, width);
  }

  function face(ctx, pose, head, coat, isOtter) {
    const eyeAz = isOtter ? 0.58 : 0.48;
    const eyeEl = isOtter ? 0.21 : 0.14;
    for (const side of [-1, 1]) {
      if (!isOtter) {
        const cheek = head.decal(side * 0.65, 0.015);
        decalEllipse(
          ctx,
          cheek,
          coat.muzzle,
          side * 2.7,
          -0.65,
          14.8,
          9.8,
          side * 0.35,
        );
        const eye = head.decal(side * eyeAz, eyeEl);
        decalEllipse(
          ctx,
          eye,
          coat.mask,
          side * 2.1,
          -0.1,
          10.7,
          6.9,
          side * 0.34,
        );
      } else {
        const cheek = head.decal(side * 0.5, -0.36);
        decalEllipse(
          ctx,
          cheek,
          coat.muzzle,
          side * 1.8,
          -0.65,
          14.1,
          7.4,
          side * 0.24,
        );
      }
    }
    const muzzle = head.decal(0, -0.19);
    decalEllipse(ctx, muzzle, coat.muzzle, 0, -3.8, isOtter ? 12 : 9.5, 6.6);
    decalEllipse(ctx, muzzle, coat.chin, 0, -6.8, isOtter ? 9 : 7, 3.05);

    for (const side of [-1, 1]) {
      const eye = head.decal(side * eyeAz, eyeEl);
      const pupil = head.decal(
        side * eyeAz + pose.lookX * 0.075,
        eyeEl + pose.lookY * -0.065,
      );
      const radius = isOtter ? 4.6 : 4.25;
      if (pose.happy > 0.45 || pose.open < 0.15) {
        const curve = Array.from({ length: 11 }, (_, i) => {
          const t = i / 5 - 1;
          return [t * radius, (1 - t * t) * (pose.happy > 0.45 ? 1.7 : -1.2)];
        });
        decalLine(ctx, eye, curve, coat.pupil, 1.1);
      } else if (pose.dizzy > 0.5) {
        const spiral = Array.from({ length: 25 }, (_, i) => {
          const t = i / 24;
          const angle = t * TAU * 1.8 + pose.phase * 3;
          return [radius * t * Math.cos(angle), radius * t * Math.sin(angle)];
        });
        decalEllipse(ctx, eye, coat.chin, 0, 0, radius * 1.15, radius * 1.15);
        decalLine(ctx, eye, spiral, coat.pupil, 1.1);
      } else {
        const height = radius * pose.open * (isOtter ? 0.94 : 1);
        decalEllipse(ctx, eye, coat.chin, 0, 0, radius * 1.12, height * 1.11);
        decalEllipse(
          ctx,
          pupil,
          coat.pupil,
          0,
          0,
          radius * 0.78,
          height * 0.83,
        );
        if (pose.open > 0.62) {
          decalEllipse(
            ctx,
            pupil,
            "#fff8e8",
            -radius * 0.28,
            height * 0.32,
            radius * 0.27,
            height * 0.26,
          );
          decalEllipse(
            ctx,
            pupil,
            coat.glint,
            radius * 0.31,
            -height * 0.24,
            radius * 0.11,
            height * 0.12,
          );
        }
      }
    }

    const mouth = head.decal(0, -0.23);
    if (pose.mouth > 0.06) {
      const open = clamp(pose.mouth, 0, 1);
      decalEllipse(
        ctx,
        mouth,
        coat.mouth,
        0,
        -4.2 - 1.7 * open,
        2.8 + 2.6 * open,
        0.6 + 3.9 * open,
      );
      if (open > 0.32) {
        decalEllipse(
          ctx,
          mouth,
          "#ec9695",
          0,
          -5.3 - 2.7 * open,
          0.9 + 2.2 * open,
          1.4 * open,
        );
      }
    } else {
      for (const side of [-1, 1]) {
        decalLine(
          ctx,
          mouth,
          [
            [0, -1.3],
            [side * 1.5, -3],
            [side * 3, -3.9],
            [side * 4.4, -3.9],
            [side * 5.1, -3.4],
          ],
          coat.mouth,
          0.85,
        );
      }
    }
    for (const side of [-1, 1]) {
      for (const [x, y] of [
        [4.8, -0.8],
        [6.5, -2.15],
        [7.7, -0.1],
      ]) {
        decalEllipse(ctx, mouth, coat.spot, side * x, y, 0.63, 0.58);
      }
      if (isOtter) {
        decalLine(
          ctx,
          mouth,
          [
            [side * 7, -0.8],
            [side * 10.6, -0.15],
            [side * 13.5, 0.5],
          ],
          coat.spot,
          0.8,
        );
        decalLine(
          ctx,
          mouth,
          [
            [side * 8, -2.6],
            [side * 11.5, -2.1],
            [side * 13.2, -2.4],
          ],
          coat.spot,
          0.74,
        );
      }
    }
    decalEllipse(
      ctx,
      mouth,
      coat.nose,
      0,
      0.8,
      isOtter ? 4.4 : 3.5,
      2.15,
      0,
      0.34,
    );
    decalEllipse(ctx, mouth, coat.glint, -0.6, 1.9, 1.35, 0.39);
  }

  function tailShape(pose, isOtter, tailLength, headWidth) {
    const [rump, chest] = pose.body;
    const typing = pose.keyboard?.mix || 0;
    const tumble = Math.abs(Math.sin(pose.tumble / 2));
    const stand = (1 - typing) * (1 - clamp((rump.y - chest.y) / 17, 0, 1));
    const rise = stand * (1 - tumble) * (pose.clip === "sleep" ? 0 : 1);
    const facing = Math.cos(pose.yaw);
    const curl = clamp((facing - 0.7) / 0.3, 0, 1) ** 2 * (1 - tumble);
    const centers = pose.tail.map((point, index) => {
      const t = index / 12;
      const tip = isOtter ? 8 + 13 * Math.abs(Math.sin(pose.yaw)) : 13;
      // Carry the tail to the flank when the projected spine is foreshortened.
      const reach = tailLength * 0.51 * curl * t;
      const x = lerp(
        point.x + reach,
        rump.x + tailLength * 0.78 * t + (point.x - rump.x) * 0.2,
        typing,
      );
      const y =
        lerp(point.y, rump.y + (point.y - rump.y) * 0.11 - 3 * t, typing) -
        tip * rise * (1 - 0.8 * curl) * t ** 2.15;
      // In the head-on foreshortened view the tip passes down behind the
      // shoulder. Leave the ear silhouette clear while the animal turns.
      const nearHead =
        1 - clamp((Math.abs(x - pose.head.x) - headWidth) / 22, 0, 1);
      const headOn = clamp((facing - 0.87) / 0.13, 0, 1);
      const clearance = Math.max(headOn, nearHead * clamp(facing * 1.4, 0, 1));
      const drop = clearance * (1 - typing) * (1 - tumble);
      return { x, y: y + Math.max(0, pose.head.y + 21 - y) * t * drop };
    });
    // The depth axis can fold the points back on themselves as the tail
    // passes behind the rump. Keep the tip and root fixed and relax the
    // projected curve near end-on views before constructing its bands.
    const root = centers[0],
      tip = centers.at(-1),
      middle = centers[6];
    const dx = tip.x - root.x,
      dy = tip.y - root.y;
    const chordLength = Math.hypot(dx, dy);
    const nx = -dy / (chordLength || 1),
      ny = dx / (chordLength || 1);
    const bend = clamp(
      nx * (middle.x - root.x) + ny * (middle.y - root.y),
      -chordLength * 0.25,
      chordLength * 0.25,
    );
    const endOn = clamp((1 - chordLength / tailLength - 0.18) * 2.8, 0, 1);
    const rear = clamp((-facing - 0.25) / 0.35, 0, 1);
    const blend = Math.max(endOn, rear);
    const projected = centers.map(({ x, y }, index) => {
      const t = index / (centers.length - 1);
      const bow = 4 * t * (1 - t) * bend;
      return {
        x: lerp(x, root.x + dx * t + nx * bow, blend),
        y: lerp(y, root.y + dy * t + ny * bow, blend),
      };
    });
    const samples = projected.map((point, index) => {
      const previous = projected[Math.max(0, index - 1)];
      const next = projected[Math.min(12, index + 1)];
      const t = index / 12;
      return {
        ...point,
        dx: next.x - previous.x,
        dy: next.y - previous.y,
        radius: isOtter
          ? 1.55 + 8 * (1 - t) ** 1.12
          : 5 + 4.3 * (1 - t ** 1.38),
      };
    });
    const path = tube(samples);
    const band = new Path2D();
    const edge = (at, side) => {
      const index = Math.floor(at);
      const t = at - index;
      const a = samples[index],
        b = samples[index + 1];
      const dx = lerp(a.dx, b.dx, t),
        dy = lerp(a.dy, b.dy, t);
      const radius =
        ((lerp(a.radius, b.radius, t) + 1.2) * side) /
        (Math.hypot(dx, dy) || 1);
      return [lerp(a.x, b.x, t) - dy * radius, lerp(a.y, b.y, t) + dx * radius];
    };
    for (const start of isOtter ? [] : [2.9, 5.2, 7.55, 9.93]) {
      const end = start + 1.24;
      band.moveTo(...edge(start, -1));
      band.lineTo(...edge(end, -1));
      band.lineTo(...edge(end, 1));
      band.lineTo(...edge(start, 1));
      band.closePath();
    }
    // Query the original depth buffer at the nearest point of the drawn
    // tail, including the screen-space adjustments made above.
    function overlap(joints) {
      let opacity = 0;
      for (const joint of joints) {
        for (let i = 1; i < samples.length; i++) {
          const a = samples[i - 1],
            b = samples[i];
          const dx = b.x - a.x,
            dy = b.y - a.y;
          const t = clamp(
            ((joint.x - a.x) * dx + (joint.y - a.y) * dy) /
              Math.max(dx * dx + dy * dy, 0.01),
            0,
            1,
          );
          const distance = Math.hypot(
            joint.x - lerp(a.x, b.x, t),
            joint.y - lerp(a.y, b.y, t),
          );
          const radius = lerp(a.radius, b.radius, t);
          const depth = lerp(pose.tail[i - 1].z, pose.tail[i].z, t);
          opacity = Math.max(
            opacity,
            clamp((depth - joint.z) / 4, 0, 1) *
              clamp((radius + 8 - distance) / 5, 0, 1),
          );
        }
      }
      return opacity * clamp((-facing - 0.12) / 0.3, 0, 1) * (1 - tumble);
    }

    return {
      path,
      band,
      overlap,
      depth: Math.min(chest.z, rump.z, pose.tail[4].z, pose.head.z) - 1.2,
    };
  }

  function legShape(joints, isOtter, front, typing, strike) {
    const [start, knee, paw] = joints;
    const movement = Math.hypot(paw.x - start.x, paw.y - start.y);
    const radius = (isOtter ? 5.65 : front ? 4.75 : 5.3) + strike * 1.15;
    const cap = { x: paw.x, y: paw.y, radius };
    if (movement < 1)
      return {
        path: oval(paw.x, paw.y, radius, radius),
        cap,
        angle: Math.PI / 2,
      };
    const left = Math.hypot(knee.x - start.x, knee.y - start.y);
    const right = Math.hypot(paw.x - knee.x, paw.y - knee.y);
    const stable = movement < 3 || left / right > 3 || right / left > 3;
    const control = stable
      ? { x: (start.x + paw.x) / 2, y: (start.y + paw.y) / 2 }
      : knee;
    const samples = Array.from({ length: 13 }, (_, index) => {
      const t = index / 12,
        s = 1 - t;
      return {
        x: s * s * start.x + 2 * t * s * control.x + t * t * paw.x,
        y: s * s * start.y + 2 * t * s * control.y + t * t * paw.y,
        dx: s * (control.x - start.x) + t * (paw.x - control.x),
        dy: s * (control.y - start.y) + t * (paw.y - control.y),
        radius: lerp(front ? lerp(6.8, 5.1, typing) : 8.2, radius, t),
      };
    });
    const angle = Math.atan2(paw.y - control.y, paw.x - control.x);
    return { path: tube(samples), cap, angle };
  }

  function claws(ctx, foot, coat, darkPaw) {
    const { x, y, radius } = foot.cap;
    const alpha = ctx.globalAlpha;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(foot.angle);
    const pad = new Path2D();
    pad.ellipse(radius * 0.25, 0, radius * 0.7, radius * 0.87, 0, 0, TAU);
    ctx.globalAlpha *= darkPaw ? 0.68 : 0.44;
    fill(ctx, pad, coat.paws);
    ctx.globalAlpha = alpha * 0.84;
    const marks = new Path2D();
    for (const side of [-1, 0, 1]) {
      marks.moveTo(
        radius * (0.77 - 0.18 * Math.abs(side)),
        side * radius * 0.36,
      );
      marks.quadraticCurveTo(
        radius * 0.51,
        side * radius * 0.4,
        radius * 0.29,
        side * radius * 0.43,
      );
    }
    stroke(ctx, marks, coat.claws, 0.7);
    ctx.restore();
  }

  function render(ctx, pose, { model, skull, ear, coat }) {
    const isOtter = !coat.mask;
    const layers = [];
    const add = (depth, path, color, details) =>
      layers.push({ depth, path, color, details });
    const [rump, chest] = pose.body;
    const width = model.width;
    const typing = pose.keyboard?.mix || 0;
    const tumble = Math.abs(Math.sin(pose.tumble / 2));
    const bodyZ = (rump.z + chest.z) / 2;
    const bottom = Math.max(...Object.values(pose.legs).map((leg) => leg[2].y));
    const top = Math.min(pose.head.y - skull[1], bottom - 25);

    ctx.save();
    ctx.lineCap = ctx.lineJoin = "round";
    const fur = ctx.createLinearGradient(0, top, 0, bottom + 5);
    fur.addColorStop(0, coat.back);
    fur.addColorStop(0.47, coat.fur);
    fur.addColorStop(1, coat.shade);
    const bodyCoat = isOtter ? coat.fur : fur;
    const tail = tailShape(pose, isOtter, model.tail, skull[0]);
    const tailBands = () => {
      ctx.save();
      ctx.clip(tail.path);
      fill(ctx, tail.band, coat.tail);
      ctx.restore();
    };
    add(tail.depth, tail.path, bodyCoat, tailBands);

    const body = spine(rump, chest, [
      width * 1.07,
      width * 1.03,
      width * 0.93,
      width * 0.89,
    ]);
    add(bodyZ, body, bodyCoat);
    const neck = spine(chest, pose.head, [
      width * 0.89,
      width * 0.79,
      width * 0.78,
    ]);
    const neckDepth = Math.max(bodyZ + 0.1, chest.z - 0.15);
    add(neckDepth, neck, bodyCoat, () => {
      if (tumble > 0.7 || Math.cos(pose.yaw) < -0.04) return;
      const face = Math.max(0.12, (Math.cos(pose.yaw) + 0.12) ** 0.8);
      const side = Math.sin(pose.yaw);
      const x = chest.x + side * width * 0.52;
      const y = chest.y + width * (0.1 * Math.abs(side) - 0.15 * (1 - typing));
      const w = width * (isOtter ? 0.67 : 0.57) * face;
      const h = width * (isOtter ? 0.95 : 1.04) * (1 + 0.23 * typing);
      const bib = new Path2D();
      bib.moveTo(x - w, y - h * 0.35);
      bib.bezierCurveTo(
        x - w,
        y - h * 0.73,
        x + w * 0.86,
        y - h * 0.83,
        x + w,
        y - h * 0.35,
      );
      bib.quadraticCurveTo(
        x + w * 0.91,
        y + h * 0.13,
        x + w * 0.12,
        y + h * 0.68,
      );
      bib.quadraticCurveTo(x - w * 0.87, y + h * 0.07, x - w, y - h * 0.35);
      ctx.save();
      ctx.globalAlpha *= 1 - Math.min(1, tumble / 0.7);
      const torso = new Path2D(body);
      torso.addPath(neck);
      ctx.clip(torso);
      fill(ctx, bib, coat.chest);
      ctx.restore();
    });

    for (const [name, joints] of Object.entries(pose.legs)) {
      const [start, knee, paw] = joints;
      const front = name[0] === "f";
      const leg = legShape(
        joints,
        isOtter,
        front,
        typing,
        PetArt.strike(pose, name),
      );
      const poseDepth = (start.z + knee.z + paw.z) / 3;
      const sideView = clamp(Math.abs(Math.sin(pose.yaw)) * 1.3, 0, 1);
      const depthReference = lerp(
        bodyZ,
        front ? chest.z : rump.z,
        sideView * (1 - tumble),
      );
      const near = poseDepth >= depthReference - 0.1;
      const raisedFront =
        front && (pose.keyboard || pose.clip.startsWith("paw"));
      const depth = raisedFront
        ? neckDepth + 1 + poseDepth * 0.005
        : front && near
          ? Math.max(bodyZ + 0.5, neckDepth + 0.3) + poseDepth * 0.005
          : near
            ? bodyZ + 0.28 + poseDepth * 0.005
            : bodyZ - 0.5 + poseDepth * 0.005;
      add(depth, leg.path, bodyCoat, () => {
        ctx.save();
        ctx.clip(leg.path);
        const alpha = ctx.globalAlpha;
        ctx.globalAlpha *= raisedFront
          ? 0.62
          : near
            ? 0.26
            : isOtter
              ? 0.06
              : 0.19;
        stroke(ctx, leg.path, coat.rim, raisedFront ? 1.65 : 1.25);
        ctx.globalAlpha = alpha;
        if (!isOtter || near || raisedFront) claws(ctx, leg, coat, !isOtter);
        ctx.restore();
      });
    }

    const frame = headFrame(pose);
    const head = volume(pose.head, frame, skull);
    const front = frame(0, 0, 1).facing;
    const protectedHead = [head.outline];
    const headZ = pose.head.z + 6;
    for (const side of [-1, 1]) {
      const [x, y, z] = ear.center;
      const lift = 1 - PetArt.earExposure(-side, Math.sin(pose.headYaw));
      const anchor = frame(side * x, y, z);
      const away = clamp(-anchor.facing / x, 0, 1);
      const profile = 1 - clamp(Math.abs(front) * 1.4, 0, 1);
      const tuck = Math.max(
        away * profile,
        1 - PetArt.earExposure(side, Math.sin(pose.headYaw)),
      );
      const offset = frame(
        side * (x + pose.ears * 2.3) * (1 - 0.3 * tuck),
        y -
          Math.abs(pose.ears) * 1.6 -
          y * 0.52 * tuck +
          lift * (isOtter ? 10 : 8),
        z - lift * 5,
      );
      const e = volume(
        { x: pose.head.x + offset.x, y: pose.head.y + offset.y },
        frame,
        ear.radii,
      );
      protectedHead.push(e.outline);
      add(headZ - 1 + offset.facing * 0.03, e.outline, bodyCoat, () => {
        const map = e.decal(side * 0.16, 0.34);
        decalEllipse(
          ctx,
          map,
          coat.rim,
          0,
          0,
          ear.radii[0] * 0.89,
          ear.radii[1] * 0.73,
        );
        decalEllipse(
          ctx,
          map,
          coat.muzzle,
          0,
          -0.27,
          ear.radii[0] * 0.68,
          ear.radii[1] * 0.58,
        );
        decalEllipse(
          ctx,
          map,
          coat.ear,
          0,
          -0.6,
          ear.radii[0] * 0.55,
          ear.radii[1] * 0.41,
        );
      });
    }
    add(headZ, head.outline, bodyCoat, () => {
      ctx.save();
      ctx.clip(head.outline);
      ctx.globalAlpha *= isOtter ? 0.22 : 0.49;
      stroke(ctx, head.outline, coat.rim, 1.35);
      ctx.restore();
      face(ctx, pose, head, coat, isOtter);
    });

    // Draw the outline behind every layer so only the exterior edge is pale.
    ctx.fillStyle = ctx.strokeStyle = "#fffdfa";
    ctx.lineWidth = 5.2;
    for (const { path } of layers) {
      ctx.fill(path);
      ctx.stroke(path);
    }
    layers.sort((a, b) => a.depth - b.depth);
    for (const { path, color, details } of layers) {
      fill(ctx, path, color);
      details?.();
    }
    const back = Math.cos(pose.yaw) < -0.12;
    if (back) {
      const opacity = tail.overlap([rump, ...pose.legs.bl, ...pose.legs.br]);
      if (opacity > 0) {
        // Draw the continuous tail across the rump and rear paws, without
        // letting its depth order cover the protected head and ear paths.
        for (const path of protectedHead) {
          const outside = new Path2D();
          outside.rect(-256, -256, 512, 512);
          outside.addPath(path);
          ctx.clip(outside, "evenodd");
        }
        ctx.globalAlpha *= opacity;
        fill(ctx, tail.path, bodyCoat);
        tailBands();
      }
    }
    ctx.restore();
  }

  const specials = (globalThis.PetArt.specials ??= {});
  for (const [id, art] of Object.entries({ raccoon, otter })) {
    specials[id] = {
      model: art.model,
      draw: (ctx, pose) => render(ctx, pose, art),
    };
  }
})();
