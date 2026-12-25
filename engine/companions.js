(() => {
  "use strict";

  const { PI, cos, sin, hypot, sqrt } = Math;
  const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (n) => {
    const t = clamp(n);
    return t * t * (3 - 2 * t);
  };
  const specs = {
    dog: {
      model: { length: 28, height: 23, width: 13.5, radius: 20, tail: 29 },
      fur: ["#ae774a", "#986038", "#805033"],
      ear: ["#85512e", "#583726"],
      head: [0.94, 0.82],
      paw: 5.2,
      muzzle: ["#eac88f", "#d8a975"],
      eyeRim: "#e7bb83",
    },
    corgi: {
      model: { length: 34, height: 19, width: 17.5, radius: 20.4, tail: 9 },
      fur: ["#e4ab61", "#dda05c", "#c1844c"],
      ear: ["#ebaf69", "#ca8949"],
      head: [0.96, 0.86],
      paw: 5.6,
      muzzle: ["#fff6e4", "#f6e7d1"],
      bib: "#fff3dc",
      eyeRim: "#a56737",
    },
    pug: {
      model: { length: 23, height: 22, width: 15, radius: 20.2, tail: 19 },
      fur: ["#e4cba7", "#cfb291", "#b69c82"],
      ear: ["#64503d", "#453831"],
      head: [0.98, 0.83],
      paw: 5.3,
      muzzle: ["#6d5542", "#48382d"],
      eyeRim: "#ad8d70",
    },
    dachshund: {
      model: { length: 45, height: 18, width: 11.8, radius: 17.5, tail: 32 },
      fur: ["#493831", "#382923", "#2c231f"],
      ear: ["#503a2e", "#30251f"],
      head: [0.92, 0.83],
      paw: 4.7,
      muzzle: ["#d09859", "#ad733f"],
      eyeRim: "#a0734e",
    },
    hamster: {
      model: { length: 14, height: 18, width: 16.2, radius: 18.3, tail: 5 },
      fur: ["#f2c077", "#eab069", "#cb8f50"],
      ear: ["#e9ac68", "#c98550"],
      head: [1.0, 0.83],
      paw: 4.5,
      muzzle: ["#fff3d2", "#fae7c2"],
      bib: "#fae5b6",
      eyeRim: "#f7d79f",
    },
    rabbit: {
      model: { length: 19, height: 21, width: 14.5, radius: 17.2, tail: 11 },
      fur: ["#a1abb9", "#8e9ba9", "#778492"],
      ear: ["#a3adbc", "#798898"],
      head: [0.91, 0.83],
      paw: 4.6,
      muzzle: ["#f2f4f3", "#e2e5e7"],
      bib: "#e7e9e9",
      eyeRim: "#e6e9e9",
    },
  };

  function oval(x, y, w, h, angle = 0) {
    const path = new Path2D();
    path.ellipse(x, y, w, h, angle, 0, 2 * PI);
    return path;
  }

  function drawPath(ctx, path, color) {
    ctx.fillStyle = color;
    ctx.fill(path);
  }

  function shade(ctx, a, b, colors) {
    if (hypot(a.x - b.x, a.y - b.y) < 0.001) return colors.at(-1);
    const fill = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    for (let i = 0; i < colors.length; i++) {
      fill.addColorStop(i / (colors.length - 1), colors[i]);
    }
    return fill;
  }

  function contour(project, commands) {
    const path = new Path2D();
    path.moveTo(...project(...commands[0]));
    for (const [x, y, u, v, a, b] of commands.slice(1)) {
      path.bezierCurveTo(...project(x, y), ...project(u, v), ...project(a, b));
    }
    path.closePath();
    return path;
  }

  function trunk(a, b, back, front, arch = 1) {
    const span = hypot(b.x - a.x, b.y - a.y);
    const angle = span > 0.05 ? Math.atan2(b.y - a.y, b.x - a.x) : PI / 2;
    const x = cos(angle),
      y = sin(angle);
    return contour(
      (u, v) => [a.x + x * u - y * v, a.y + y * u + x * v],
      [
        [0, -back * arch],
        [span * 0.36, -back * arch, span * 0.75, -front, span, -front],
        [span + front * 1.18, -front, span + front * 1.19, front, span, front],
        [span * 0.61, front, span * 0.34, back, 0, back],
        [-back * 1.24, back, -back * 1.26, -back * arch, 0, -back * arch],
      ],
    );
  }

  // A single variable-width path follows the rig without exposing round joints.
  function ribbon(points, radius) {
    const normals = points.map((p, i) => {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      const d = hypot(b.x - a.x, b.y - a.y);
      return d > 0.001
        ? { x: (a.y - b.y) / d, y: (b.x - a.x) / d }
        : { x: 1, y: 0 };
    });
    const edge = (sign) =>
      points.map((p, i) => {
        const r = radius(i / (points.length - 1)) * sign;
        return { x: p.x + normals[i].x * r, y: p.y + normals[i].y * r };
      });
    const a = edge(1),
      b = edge(-1);
    const path = new Path2D();
    function trace(edge) {
      for (let i = 1; i + 1 < edge.length; i++) {
        const p = edge[i],
          q = edge[i + 1];
        path.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
      }
      const p = edge.at(-1);
      path.lineTo(p.x, p.y);
    }
    function cap(a, b, n, distance) {
      path.bezierCurveTo(
        a.x + n.y * distance,
        a.y - n.x * distance,
        b.x + n.y * distance,
        b.y - n.x * distance,
        b.x,
        b.y,
      );
    }
    path.moveTo(a[0].x, a[0].y);
    trace(a);
    cap(a.at(-1), b.at(-1), normals.at(-1), radius(1) * 1.27);
    trace(b.reverse());
    cap(b.at(-1), a[0], normals[0], -radius(0) * 1.27);
    path.closePath();
    return path;
  }

  function tail(ctx, id, spec, p, layer, depth, fur) {
    const root = p.tail[0];
    const tip = p.tail.at(-1);
    if (id === "hamster" || id === "rabbit") {
      const rabbit = id === "rabbit";
      layer(
        oval(tip.x, tip.y, rabbit ? 5.7 : 2.6, rabbit ? 5 : 2.4),
        rabbit ? "#d2d5d8" : fur,
        depth,
      );
      return;
    }

    const typing = p.keyboard?.mix ?? 0;
    const resting =
      p.clip === "sleep" || p.clip === "lieDown" || p.clip === "wake";
    const riseMix = resting ? p.open * (1 - typing) : 1 - typing;
    let points = p.tail;
    if (id === "corgi") {
      points = p.tail.map((point, i) => ({
        x: point.x,
        y: point.y - ((4 * i) / 12) * riseMix,
      }));
    } else if (id === "pug") {
      const stem = p.tail.slice(0, 6);
      const anchor = stem.at(-1);
      const twist = clamp((tip.x - root.x + 2) / 6, -1, 1);
      const reach = 4.8 + 1.6 * riseMix;
      points = stem.concat(
        Array.from({ length: 12 }, (_, i) => {
          const t = (i + 1) / 12;
          const a = PI * 1.67 * t;
          const r = reach * (1 - 0.36 * t);
          return {
            x: anchor.x + sin(a) * r * twist,
            y: anchor.y + (cos(a) - 1) * r,
          };
        }),
      );
    } else {
      // Carry the tail lower when it projects behind the ears.
      const frontal = clamp((cos(p.yaw) - 0.62) / 0.38) ** 2;
      const rise = (id === "dog" ? 10 : 12) * riseMix * (1 - frontal);
      const lowered = frontal * spec.model.tail * 0.48;
      points = points.map((p, i) => {
        const f = i / 12;
        return {
          x: p.x + typing * 0.77 * spec.model.tail * f,
          y: p.y - rise * f ** 1.6 + (lowered + typing * 23) * f,
        };
      });
    }
    const width =
      id === "corgi" ? 5.0 : id === "dog" ? 4.0 : id === "pug" ? 3.45 : 3.15;
    const path = ribbon(
      points,
      (t) => width * (1 - t * (id === "pug" ? 0.52 : 0.38)),
    );
    layer(
      path,
      fur,
      depth,
      id === "dog"
        ? () => {
            ctx.save();
            ctx.clip(path);
            drawPath(
              ctx,
              oval(points.at(-1).x, points.at(-1).y, 3.3, 3.3),
              "#e4be85",
            );
            ctx.restore();
          }
        : undefined,
    );
  }

  function limbs(ctx, id, spec, p, layer, bodyZ, fur) {
    for (const [name, [start, bend, foot]] of Object.entries(p.legs)) {
      const front = name[0] === "f";
      const depth = (start.z + bend.z + foot.z) / 3;
      const keyMix = front ? (p.keyboard?.mix ?? 0) : 0;
      const near = depth >= bodyZ - 0.1;
      const paw =
        (spec.paw + 1.15 * PetArt.strike(p, name)) *
        mix(1, 0.94, keyMix) *
        (front ? 1 : 1.06);
      const points = Array.from({ length: 9 }, (_, i) => {
        const t = i / 8,
          u = 1 - t;
        return {
          x: u * u * start.x + 2 * u * t * bend.x + t * t * foot.x,
          y: u * u * start.y + 2 * u * t * bend.y + t * t * foot.y,
        };
      });
      const shoulder = paw * (front ? 1.26 : id === "rabbit" ? 1.94 : 1.56);
      const path = ribbon(
        points,
        (t) => mix(shoulder, paw, t) - 0.75 * sin(PI * t),
      );
      const paws = id === "dachshund" || id === "hamster" || id === "corgi";
      const colors =
        id === "dachshund"
          ? [spec.fur[1], spec.fur[1], "#b47842"]
          : id === "corgi"
            ? [spec.fur[1], depth > bodyZ ? "#f7e7cd" : "#dda86f", "#fff3e0"]
            : [spec.fur[1], spec.fur[1], keyMix > 0.1 ? "#eda38c" : "#d39861"];
      const color = paws
        ? shade(ctx, start, foot, colors)
        : near
          ? fur
          : spec.fur[2];
      const z = bodyZ + (near ? 1 : -1) + depth * 0.025;
      layer(
        path,
        color,
        z,
        near && front && keyMix > 0
          ? () => {
              // A faint directional shadow separates the forepaw from the chest.
              const mark = ctx.createLinearGradient(
                start.x,
                start.y,
                foot.x,
                foot.y,
              );
              mark.addColorStop(0, "rgba(55,36,30,0)");
              mark.addColorStop(0.52, "rgba(55,36,30,.14)");
              mark.addColorStop(1, "rgba(55,36,30,0)");
              ctx.save();
              ctx.globalAlpha *= keyMix;
              drawPath(ctx, path, mark);
              ctx.restore();
            }
          : undefined,
      );
    }
  }

  function head(ctx, id, spec, p, layer, fur) {
    const r = spec.model.radius;
    const [width, height] = spec.head.map((n) => n * r);
    const yaw = p.headYaw,
      turn = sin(yaw),
      front = cos(yaw);
    const cp = cos(p.pitch),
      sp = sin(p.pitch);
    const cr = cos(p.tilt),
      sr = sin(p.tilt);
    const { x: cx, y: cy, z } = p.head;
    const [rump, chest] = p.body;
    const bodyDepth = (rump.z + chest.z) / 2;
    // Windup and contact can place a paw across the projected muzzle.
    // Keep its shoulder behind the face as the character looks down.
    const ahead = p.clip.startsWith("paw") || p.keyboard;
    const depth = ahead && front > 0 ? Math.max(z, bodyDepth + 5 * front) : z;
    const corgi = id === "corgi";
    function surface(x, y, protrusion) {
      const side = x * width * front + protrusion * r * turn;
      const out = protrusion * r * front - x * width * turn;
      const down = y * height * cp + out * sp;
      return [cx + side * cr - down * sr, cy + side * sr + down * cr];
    }
    function screen(x, y) {
      return [
        cx + x * width * cr - y * height * sr,
        cy + x * width * sr + y * height * cr,
      ];
    }

    const animalHead = contour(screen, [
      [0, -1],
      [0.66, -1, 0.98, -0.57, 0.99, -0.09],
      [1.02, 0.48, 0.72, 0.91, 0.14, 1],
      [-0.42, 1.1, -0.93, 0.68, -0.98, 0.13],
      [-1.07, -0.46, -0.69, -1, 0, -1],
    ]);
    layer(animalHead, fur, depth);

    function addEar(sign) {
      const rabbit = id === "rabbit";
      const hamster = id === "hamster";
      const folded = id === "pug";
      const long = id === "dachshund";
      const top = rabbit || hamster || corgi;
      const near = sign * turn <= 0;
      // The far ear remains visible on both diagonals. Only tuck it
      // behind the skull as the head approaches a true profile.
      const rear = smooth(-front / 0.55);
      const exposure = PetArt.earExposure(sign, turn);
      if (!exposure) return;
      const sway = p.ears * 0.17 + (p.keyboard?.mix ?? 0) * 0.06;
      const x = rabbit
        ? 0.4
        : hamster
          ? 0.64
          : corgi
            ? 0.69
            : folded
              ? 0.71
              : 0.75;
      const y = rabbit ? -0.7 : hamster ? -0.79 : corgi ? -0.68 : -0.54;
      const scaleX = corgi ? 0.55 : rabbit || hamster ? 0.29 : 0.36;
      const scaleY = rabbit
        ? sign === -1
          ? 1.62
          : 1.51
        : hamster
          ? 0.31
          : corgi
            ? 0.72
            : folded
              ? 0.58
              : long
                ? 1.17
                : 0.98;
      const angle = top
        ? sign * (sway + (corgi ? 0.39 : 0.12))
        : -sign * (sway + 0.18);
      const far = clamp(sign * turn);
      const shrink = top ? (corgi ? 0.06 : 0.39) : 0.17;
      const shortening = (1 - far * shrink) * exposure;
      const rimDepth = corgi
        ? near
          ? mix(0.83, 0.16, rear)
          : 0.24
        : 0.43 * (1 + (top ? 0 : 1.1) * smooth(-front / 0.47));
      const project = (u, v) => {
        const dx = u * scaleX * sign * (corgi ? 1 + 0.55 * far : 1),
          dy = (v * scaleY * shortening) / spec.head[1];
        return surface(
          sign * x * exposure + dx * cos(angle) - dy * sin(angle),
          y * exposure + dx * sin(angle) + dy * cos(angle),
          (top ? -0.12 : 0.06) - u * scaleX * rimDepth,
        );
      };
      const shape = rabbit
        ? [
            [-0.6, 0.25],
            [-0.89, 0.03, -0.98, -0.72, -0.5, -0.96],
            [0.04, -1.25, 0.97, -0.83, 0.82, -0.48],
            [0.7, -0.09, 0.65, 0.28, -0.6, 0.25],
          ]
        : corgi
          ? [
              [-0.53, 0.24],
              [-0.94, 0, -0.66, -0.57, -0.44, -0.83],
              [-0.19, -1.16, 0.14, -1.4, 0.35, -1.13],
              [0.84, -0.72, 1.05, -0.03, 0.55, 0.25],
              [0.3, 0.49, -0.22, 0.35, -0.53, 0.24],
            ]
          : hamster
            ? [
                [-0.82, 0.47],
                [-1.12, -0.11, -0.8, -0.98, -0.04, -0.96],
                [0.88, -0.96, 1.08, -0.2, 0.79, 0.48],
                [0.52, 0.81, -0.54, 0.76, -0.82, 0.47],
              ]
            : folded
              ? [
                  [-0.77, -0.27],
                  [-0.18, -0.77, 0.8, -0.46, 0.98, 0.03],
                  [1.19, 0.72, 0.71, 0.89, 0.29, 0.66],
                  [-0.12, 0.39, -0.61, 0.1, -0.77, -0.27],
                ]
              : [
                  [-0.77, -0.28],
                  [-0.16, -0.48, 0.83, -0.24, 1.0, 0.24],
                  [1.19, 0.63, 0.99, 1.04, 0.31, 1.03],
                  [-0.42, 1.02, -0.43, 0.61, -0.61, 0.3],
                  [-0.7, 0.07, -0.86, -0.14, -0.77, -0.28],
                ];
      const a = project(0, top ? -1 : -0.4),
        b = project(0, top ? 0.15 : 1.1);
      const fill = shade(
        ctx,
        { x: a[0], y: a[1] },
        { x: b[0], y: b[1] },
        spec.ear,
      );
      layer(
        contour(project, shape),
        fill,
        top
          ? depth - 2 - sign * turn * 0.4
          : near
            ? Math.max(
                depth - sign * turn * 4,
                bodyDepth + 0.6 - 30 * smooth((-front - 0.32) / 0.39),
              )
            : depth - sign * turn * 4,
        top && front > -0.45
          ? () => {
              ctx.save();
              ctx.globalAlpha *=
                clamp((front + 0.45) * 1.3) * (near ? 1 : 0.65);
              drawPath(
                ctx,
                contour(
                  (x, y) => project(x * (rabbit ? 0.48 : 0.63), y * 0.76 - 0.1),
                  shape,
                ),
                rabbit ? "#d9a4aa" : corgi ? "#eeb39e" : "#e2a091",
              );
              ctx.restore();
            }
          : undefined,
      );
    }
    addEar(-1);
    addEar(1);

    const pug = id === "pug";
    const dachshund = id === "dachshund";
    const dog = id === "dog" || dachshund || corgi;
    const rabbit = id === "rabbit";
    const noseZ = dog ? (dachshund ? 1.03 : corgi ? 1.23 : 0.88) : 0.72;
    // As the muzzle passes the profile, let the skull occlude its volume.
    // Opacity only fades markings inside the silhouette.
    const reveal = smooth((front + 0.48) / 0.46);
    const muzzleScale = dog ? mix(0.46, 1, reveal) : 1;
    const muzzleDepth = (noseZ - 0.08) * muzzleScale;
    const center = surface(0, 0.43, muzzleDepth);
    const visible = corgi
      ? smooth((front + 0.28) / 0.32)
      : dog
        ? reveal
        : smooth((front + 0.36) / 0.45);
    const muzzleW =
      width *
      (dog ? 0.46 : pug ? 0.59 : 0.68) *
      (dog ? mix(0.75, 1, reveal) : 1);
    const muzzleH = height * (rabbit ? 0.3 : pug ? 0.49 : corgi ? 0.46 : 0.35);
    // The centre of the nose travels farther than the jaw. In profile
    // the bridge tapers towards the nose and the cheek joins the chin.
    const profile = Math.abs(turn);
    const noseHeight = corgi ? 0.36 - 0.12 * profile : pug ? 0.31 : 0.37;
    const [nx, ny] = surface(0, noseHeight, noseZ * muzzleScale);
    function corgiMuzzle() {
      // Interpolate matching control points from the front and side views
      // in nose-local coordinates, then mirror the whole cheek for left turns.
      const side = turn < 0 ? -1 : 1;
      const blend = profile * profile;
      function point(x, y, u, v) {
        const a = side * width * mix(x, u, blend);
        const b = height * mix(y, v, blend);
        return [nx + a * cr - b * sr, ny + a * sr + b * cr];
      }
      const path = new Path2D();
      path.moveTo(...point(0, -0.19, -0.54, -0.12));
      path.bezierCurveTo(
        ...point(0.23, -0.18, -0.26, -0.14),
        ...point(0.59, -0.08, 0.1, -0.12),
        ...point(0.59, 0.13, 0.1, 0.04),
      );
      path.bezierCurveTo(
        ...point(0.59, 0.38, 0.1, 0.26),
        ...point(0.33, 0.56, -0.08, 0.42),
        ...point(0, 0.56, -0.4, 0.47),
      );
      path.bezierCurveTo(
        ...point(-0.33, 0.56, -0.68, 0.52),
        ...point(-0.59, 0.38, -1.14, 0.57),
        ...point(-0.59, 0.13, -1.14, 0.27),
      );
      path.bezierCurveTo(
        ...point(-0.59, -0.08, -1.14, 0.13),
        ...point(-0.23, -0.18, -0.89, -0.01),
        ...point(0, -0.19, -0.54, -0.12),
      );
      path.closePath();
      return path;
    }
    const muzzle = corgi
      ? corgiMuzzle()
      : contour(
          (x, y) => {
            const u = x * muzzleW,
              v = y * muzzleH;
            return [center[0] + u * cr - v * sr, center[1] + u * sr + v * cr];
          },
          [
            [0, -0.73],
            [0.31, -0.99, 0.91, -0.9, 0.98, -0.31],
            [1.22, 0.45, 0.64, 1.07, 0, 0.88],
            [-0.64, 1.07, -1.22, 0.45, -0.98, -0.31],
            [-0.91, -0.9, -0.31, -0.99, 0, -0.73],
          ],
        );

    const face = new Path2D(animalHead);
    if (dog) {
      if (!corgi) face.addPath(muzzle);
      if (corgi) {
        const tip = oval(nx, ny, r * 0.19, r * 0.19 * 0.76, p.tilt);
        layer(tip, fur, depth - 0.21);
      }
      layer(muzzle, fur, depth - 0.2);
    }
    layer(
      animalHead,
      null,
      depth + 0.5,
      () => {
        if (visible) {
          ctx.save();
          ctx.globalAlpha *= visible;
          if (!corgi) ctx.clip(face);
          if (corgi) {
            ctx.save();
            ctx.clip(animalHead);
            ctx.globalAlpha *= smooth((front - 0.04) / 0.48);
            drawPath(
              ctx,
              contour(
                (x, y) => surface(x, y, 0.71),
                [
                  [0, -0.97],
                  [0.18, -0.97, 0.05, -0.31, 0.26, -0.05],
                  [0.49, 0.17, 0.54, 0.6, 0.5, 0.95],
                  [0.2, 1.14, -0.2, 1.14, -0.5, 0.95],
                  [-0.54, 0.6, -0.49, 0.17, -0.26, -0.05],
                  [-0.05, -0.31, -0.09, -0.95, 0, -0.97],
                ],
              ),
              "#fff3df",
            );
            ctx.restore();
          }
          const [x, y] = center;
          drawPath(
            ctx,
            muzzle,
            shade(
              ctx,
              { x, y: y - muzzleH },
              { x, y: y + muzzleH },
              spec.muzzle,
            ),
          );
          ctx.restore();
        }
        for (const sign of [-1, 1]) {
          const visibility = smooth(
            (front * 0.88 - turn * sign * 0.57 - 0.04) / 0.36,
          );
          if (!visibility) continue;
          const [x, y] = surface(sign * (pug ? 0.41 : 0.43), 0.07, 0.66);
          const eye = r * (corgi ? 0.182 : id === "hamster" ? 0.139 : 0.129);
          ctx.save();
          ctx.clip(animalHead);
          ctx.translate(x, y);
          ctx.rotate(p.tilt);
          ctx.scale(0.34 + 0.66 * visibility, 1);
          ctx.globalAlpha *= visibility;
          if (dachshund) {
            drawPath(
              ctx,
              oval(0, -eye * 1.61, eye * 0.94, eye * 0.41, sign * 0.18),
              "#ca9056",
            );
          }
          if (p.open < 0.19 || p.happy > 0.58) {
            ctx.beginPath();
            ctx.moveTo(-eye, 0);
            ctx.quadraticCurveTo(
              0,
              eye * (p.happy > 0.58 ? -0.8 : 0.8),
              eye,
              0,
            );
            ctx.lineWidth = 1.2;
            ctx.strokeStyle = id === "dachshund" ? "#ab805d" : "#49352d";
            ctx.stroke();
          } else if (p.dizzy > 0.5) {
            ctx.beginPath();
            for (let i = 0; i <= 20; i++) {
              const t = i / 20,
                a = 3.8 * PI * t + p.phase * 3;
              ctx.lineTo(eye * t * cos(a), eye * t * sin(a));
            }
            ctx.lineWidth = 0.95;
            ctx.strokeStyle = "#d1aa78";
            ctx.stroke();
          } else {
            ctx.scale(1, Math.max(0.18, p.open));
            drawPath(ctx, oval(0, 0, eye * 1.13, eye * 1.24), spec.eyeRim);
            const dx = p.lookX * eye * 0.13,
              dy = p.lookY * eye * 0.11;
            drawPath(ctx, oval(dx, dy, eye * 0.95, eye * 1.08), "#211d1c");
            drawPath(
              ctx,
              oval(
                dx - eye * 0.28,
                dy - eye * 0.36,
                corgi ? 0.73 : 0.37,
                corgi ? 0.81 : 0.43,
              ),
              "#fff4db",
            );
          }
          ctx.restore();
        }
        if (!visible) return;
        ctx.save();
        if (!corgi) ctx.clip(face);
        ctx.globalAlpha *= visible;

        const nose = r * (corgi ? 0.19 : dog ? 0.135 : pug ? 0.157 : 0.068);
        drawPath(
          ctx,
          oval(nx, ny, nose, nose * 0.76, p.tilt),
          dog || pug ? "#2b211d" : "#92635e",
        );
        const opening = Math.max(
          p.mouth,
          corgi
            ? (0.58 - 0.2 * profile) * p.open * (0.94 + 0.06 * sin(p.phase * 6))
            : 0,
          dog || pug ? (p.keyboard?.mix ?? 0) * 0.23 : 0,
        );
        const [mx, my] = surface(
          0,
          0.6 + 0.05 * opening - (corgi ? 0.08 * profile : 0),
          (noseZ - (corgi ? 0.31 : 0.04)) * muzzleScale,
        );
        if (opening > 0.07) {
          drawPath(
            ctx,
            oval(mx, my, 1.35 + 2.5 * opening, 0.4 + 4.2 * opening, p.tilt),
            "#3d2824",
          );
          drawPath(
            ctx,
            oval(
              mx,
              my + opening * 2.1,
              0.85 + 1.3 * opening,
              0.2 + 2.6 * opening,
              p.tilt,
            ),
            "#dd8b83",
          );
        } else if (rabbit || id === "hamster") {
          ctx.beginPath();
          ctx.moveTo(nx, ny + 0.6);
          ctx.quadraticCurveTo(mx, my, mx - 1.6, my - 0.7);
          ctx.moveTo(nx, ny + 0.6);
          ctx.quadraticCurveTo(mx, my, mx + 1.6, my - 0.7);
          ctx.strokeStyle = "#aa7866";
          ctx.lineWidth = 0.65;
          ctx.stroke();
        }
        ctx.restore();
      },
      false,
    );
    return depth;
  }

  function draw(ctx, id, spec, p) {
    const layers = [];
    const layer = (path, fill, z, details, edge = true) =>
      layers.push({ path, fill, z, details, edge });
    const [hip, shoulders] = p.body;
    const typing = p.keyboard?.mix ?? 0;
    const rump = { ...hip, y: hip.y + 5.7 * typing };
    const chest = { ...shoulders, y: shoulders.y + 2.3 * typing };
    const top = Math.min(
      p.head.y - spec.model.radius,
      rump.y - spec.model.width,
    );
    const bottom = Math.max(
      chest.y + spec.model.width,
      ...Object.values(p.legs).map((leg) => leg[2].y + spec.paw),
    );
    const fur = shade(ctx, { x: 0, y: top }, { x: 0, y: bottom }, spec.fur);
    const bodyZ = (rump.z + chest.z) / 2;
    const width = spec.model.width;
    const rodent = id === "hamster" || id === "rabbit";
    const corgi = id === "corgi";
    const torso = trunk(
      rump,
      chest,
      width * (corgi ? 1.12 : rodent ? 1.15 : 1.01),
      width * 0.94,
      0.91,
    );
    const neck = trunk(
      chest,
      p.head,
      width * (corgi ? 0.94 : 0.83),
      spec.model.radius * 0.62,
    );
    layer(neck, fur, bodyZ - 0.2);
    layer(
      torso,
      fur,
      bodyZ,
      spec.bib
        ? () => {
            const front = clamp(cos(p.yaw)) ** 2.2;
            if (!front) return;
            const bib = contour(
              (x, y) => [
                chest.x + (x + 0.35 * sin(p.yaw)) * width,
                chest.y +
                  (y + 0.26 * typing + (id === "rabbit" ? 0.39 : 0)) * width,
              ],
              [
                [0, -0.55],
                [0.55, -0.65, 0.79, -0.29, 0.75, 0.15],
                [0.66, 0.68, 0.4, 0.93, 0, 0.94],
                [-0.44, 0.93, -0.73, 0.55, -0.76, 0.12],
                [-0.82, -0.36, -0.45, -0.65, 0, -0.55],
              ],
            );
            ctx.save();
            ctx.globalAlpha *= front;
            ctx.clip(torso);
            drawPath(ctx, bib, spec.bib);
            ctx.restore();
          }
        : undefined,
    );
    const headDepth = head(ctx, id, spec, p, layer, fur);
    if (corgi) {
      const front = smooth((cos(p.yaw) + 0.16) / 0.49);
      // Keep neck markings behind the skull and the muzzle at every heading.
      const neckDepth = Math.min(bodyZ + 0.8, headDepth - 0.4);
      const center = {
        x: chest.x + sin(p.yaw) * width * 0.47,
        y: chest.y + width * 0.21,
      };
      const cr = cos(p.tilt),
        sr = sin(p.tilt);
      const project = (u, v) => [
        center.x + u * cr - v * sr,
        center.y + u * sr + v * cr,
      ];
      const bib = contour(project, [
        [0, -20],
        [10, -18, 15, -5, 13, 2],
        [11, 8, 5, 13, 0, 15],
        [-8, 13, -13, 6, -14, 0],
        [-14, -9, -8, -18, 0, -20],
      ]);
      layer(
        neck,
        null,
        neckDepth,
        () => {
          ctx.save();
          ctx.globalAlpha *= front;
          const clips = new Path2D(neck);
          clips.addPath(torso);
          ctx.clip(clips);
          drawPath(ctx, bib, spec.bib);
          ctx.restore();
        },
        false,
      );
      layer(
        neck,
        null,
        Math.min(bodyZ + 2.5, headDepth - 0.3),
        () => {
          const [x, y] = project(0, -1.8);
          ctx.save();
          ctx.globalAlpha *= front;
          ctx.translate(x, y);
          ctx.rotate(p.tilt - sin(p.yaw) * 0.19);
          ctx.scale(0.48 + 0.52 * front, 1);
          for (const sign of [-1, 1]) {
            drawPath(
              ctx,
              contour(
                (u, v) => [sign * u, v],
                [
                  [0, 0],
                  [3, -1, 7, -5, 8, -3.7],
                  [9, -2, 9, 3, 7.7, 4],
                  [5, 4, 2, 2, 0, 0],
                ],
              ),
              "#28233b",
            );
          }
          drawPath(ctx, oval(0, 0.2, 2.2, 2.5), "#403952");
          ctx.restore();
        },
        false,
      );
    }
    const firstLimb = layers.length;
    limbs(ctx, id, spec, p, layer, bodyZ, fur);
    // The rump covers the tail in frontal views. From behind, the tail
    // sits even closer than the hind feet. Use rig depth during tumbles too.
    const rearView = smooth((rump.z - chest.z) / (0.64 * spec.model.length));
    const farDepth = Math.min(...layers.map(({ z }) => z)) - 1;
    const nearDepth =
      Math.max(bodyZ, ...layers.slice(firstLimb).map(({ z }) => z)) + 1;
    tail(ctx, id, spec, p, layer, mix(farDepth, nearDepth, rearView), fur);

    ctx.save();
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.fillStyle = ctx.strokeStyle = "#fffaf2";
    ctx.lineWidth = 3.7;
    for (const l of layers) {
      if (!l.edge) continue;
      ctx.fill(l.path);
      ctx.stroke(l.path);
    }
    layers.sort((a, b) => a.z - b.z);
    for (const { path, fill, details } of layers) {
      if (fill) drawPath(ctx, path, fill);
      details?.();
    }
    ctx.restore();
  }

  const specials = (globalThis.PetArt.specials ??= {});
  for (const [id, spec] of Object.entries(specs)) {
    specials[id] = {
      model: spec.model,
      draw: (ctx, pose) => draw(ctx, id, spec, pose),
    };
  }
})();
