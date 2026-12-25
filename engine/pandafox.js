(() => {
  "use strict";

  const PI = Math.PI;
  const TAU = PI * 2;
  const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const between = (a, b, t) => ({
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    z: mix(a.z, b.z, t),
  });
  const light = "#fffdf7";

  const coats = {
    redpanda: {
      model: { length: 35, height: 25, width: 18.5, radius: 22, tail: 61 },
      skull: [24.5, 20.7, 20],
      muzzle: [11.4, 7.6, 6.2, -6.0, 15.8],
      ear: [12.8, 12.3, -5.0, 13.7, 8.6, 3.4, 0.52],
      fur: "#CC663D",
      shade: "#913923",
      mask: "#A54432",
      cream: "#FFF0D8",
      panel: "#B96E57",
      bib: "#663925",
      paw: "#49313B",
      tail: "#B95034",
      band: "#DF8C53",
      ink: "#302026",
      iris: "#FFBB57",
      tongue: "#BD7172",
    },
    fennec: {
      model: { length: 32, height: 26, width: 14.3, radius: 19, tail: 52 },
      skull: [20.5, 18.2, 16.7],
      muzzle: [8.1, 6.3, 8.2, -5.8, 15.5],
      ear: [8.4, 9.8, -5, 31.2, 11.2, 3.4, 0.32],
      fur: "#EEAD5F",
      shade: "#C6864F",
      mask: "#D39961",
      cream: "#FFF2D3",
      panel: "#EC9A81",
      bib: "#FFF2D3",
      paw: "#FFF2D3",
      tail: "#DDA25E",
      band: "#755143",
      ink: "#352325",
      iris: "#E8AC42",
      tongue: "#D9917C",
    },
  };

  function gradient(ctx, from, to, stops) {
    if (Math.hypot(to.x - from.x, to.y - from.y) < 0.1) return stops.at(-1)[1];
    const paint = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
    for (const [at, color] of stops) paint.addColorStop(at, color);
    return paint;
  }

  function fill(ctx, path, paint) {
    path(ctx);
    ctx.fillStyle = paint;
    ctx.fill();
  }

  function polygon(points) {
    return (ctx) => {
      ctx.beginPath();
      if (points.length < 3) return;
      ctx.moveTo(points[0].x, points[0].y);
      for (const { x, y } of points.slice(1)) ctx.lineTo(x, y);
      ctx.closePath();
    };
  }

  function oval(count, sample) {
    return Array.from({ length: count }, (_, i) => sample((i * TAU) / count));
  }

  function ellipse(center, rx, ry, angle = 0) {
    return (ctx) => {
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, rx, ry, angle, 0, TAU);
    };
  }

  // A tapered shape with rounded ends following the projected skeleton.
  function tube(
    points,
    radii,
    startCap = true,
    endCap = true,
    from = 0,
    to = points.length - 1,
  ) {
    const normals = points.map((_, i) => {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(i + 1, points.length - 1)];
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const norm = Math.hypot(dx, dy);
      return norm > 0.001 ? { x: -dy / norm, y: dx / norm } : { x: 1, y: 0 };
    });
    const sides = [1, -1].map((side) =>
      points.map((point, i) => ({
        x: point.x + side * normals[i].x * radii[i],
        y: point.y + side * normals[i].y * radii[i],
      })),
    );
    return (ctx) => {
      const last = to;
      ctx.beginPath();
      ctx.moveTo(sides[0][from].x, sides[0][from].y);
      for (let i = from + 1; i <= last; i++)
        ctx.lineTo(sides[0][i].x, sides[0][i].y);
      const tip = points[last],
        base = points[from];
      if (endCap) {
        const n = normals[last];
        ctx.arc(
          tip.x,
          tip.y,
          radii[last],
          Math.atan2(n.y, n.x),
          Math.atan2(-n.y, -n.x),
          true,
        );
      } else ctx.lineTo(sides[1][last].x, sides[1][last].y);
      for (let i = last - 1; i >= from; i--)
        ctx.lineTo(sides[1][i].x, sides[1][i].y);
      if (startCap) {
        const n = normals[from];
        ctx.arc(
          base.x,
          base.y,
          radii[from],
          Math.atan2(-n.y, -n.x),
          Math.atan2(n.y, n.x),
          true,
        );
      }
      ctx.closePath();
    };
  }

  function headAxes(pose) {
    const yaw = pose.headYaw;
    const pitch = pose.pitch * 0.82;
    const sy = Math.sin(yaw),
      cy = Math.cos(yaw);
    const sp = Math.sin(pitch),
      cp = Math.cos(pitch);
    const sr = Math.sin(pose.tilt),
      cr = Math.cos(pose.tilt);
    return (x, y, z) => {
      const up = y * cp - z * sp;
      const forward = y * sp + z * cp;
      const across = x * cy + forward * sy;
      const depth = forward * cy - x * sy;
      const down = 0.34 * depth - 0.94 * up;
      return {
        x: across * cr - down * sr,
        y: across * sr + down * cr,
        z: 0.94 * depth + 0.34 * up,
      };
    };
  }

  function ellipsoid(axes, center, rx, ry, rz) {
    const vectors = [axes(rx, 0, 0), axes(0, ry, 0), axes(0, 0, rz)];
    let xx = 0,
      yy = 0,
      xy = 0;
    for (const { x, y } of vectors) {
      xx += x * x;
      yy += y * y;
      xy += x * y;
    }
    const spread = Math.hypot(xx - yy, 2 * xy);
    return ellipse(
      center,
      Math.sqrt((xx + yy + spread) / 2),
      Math.sqrt((xx + yy - spread) / 2),
      Math.atan2(2 * xy, xx - yy) / 2,
    );
  }

  function ears(ctx, coat, pose, panda, point, axes, depth, add) {
    const [x, y, z, length, width, thickness, flare] = coat.ear;
    for (const side of [-1, 1]) {
      const exposure = PetArt.earExposure(side, Math.sin(pose.headYaw));
      if (!exposure) continue;
      const lift = 1 - PetArt.earExposure(-side, Math.sin(pose.headYaw));
      const splay =
        flare + (panda ? 0 : side * 0.055) + clamp(pose.ears, -1, 1) * 0.12;
      const earLength = length * exposure * (!panda && side === -1 ? 0.9 : 1);
      const bend = 0.08 + clamp(pose.ears, -1, 1) * 0.09;
      const earTurn = panda ? 0.24 : 0.42;
      const across = axes(
        side * Math.cos(splay),
        -Math.sin(splay),
        -earTurn * Math.cos(splay),
      );
      const forward = axes(side * earTurn, 0, 1);
      const up = axes(side * Math.sin(splay), Math.cos(splay), -bend);
      const length2d = Math.hypot(up.x, up.y) || 1;
      const normal = { x: -up.y / length2d, y: up.x / length2d };
      const center = (t) => {
        const angle = splay + 0.19 * t;
        return point(
          side * (x * exposure + Math.sin(angle) * t * earLength),
          y * exposure +
            Math.cos(angle) * t * earLength +
            lift * (panda ? 10 : 6) * t,
          z - (bend + 0.12 * t) * t * earLength - lift * 4 * t,
        );
      };
      const taper = (t) =>
        panda
          ? 0.13 + 0.87 * Math.sin(PI * t ** 0.81) ** 0.63
          : (1 - t) ** 0.82 * (0.72 + 1.2 * t) + 0.12;
      const curve = (margin, scale, inner) => {
        const sides = [1, -1].map((sign) =>
          Array.from({ length: 17 }, (_, i) => {
            const q = i / 16;
            const t = mix(margin, 1 - margin, q);
            const c = center(t);
            const f = taper(t);
            const edge =
              width * f * scale * (inner ? Math.sin(PI * q) ** 0.6 : 1);
            const thick = thickness * (0.2 + f * 0.8);
            const lateral = edge * (across.x * normal.x + across.y * normal.y);
            const frontal =
              thick * (forward.x * normal.x + forward.y * normal.y);
            const extent = Math.hypot(lateral, frontal) || 1;
            const a = inner ? sign * edge : (sign * edge * lateral) / extent;
            const b = inner ? thick * 0.86 : (sign * thick * frontal) / extent;
            return {
              x: c.x + across.x * a + forward.x * b,
              y: c.y + across.y * a + forward.y * b,
            };
          }),
        );
        return polygon(sides[0].concat(sides[1].reverse()));
      };
      const outer = curve(0, 1, false);
      add(depth - 0.55 + clamp(center(0.5).z * 0.02, -0.4, 0.4), outer, () => {
        fill(ctx, outer, coat.fur);
        if (forward.z < 0.04) return;
        ctx.save();
        outer(ctx);
        ctx.clip();
        ctx.globalAlpha *= clamp((forward.z - 0.04) * 3.5, 0, 1);
        fill(ctx, curve(0.09, 0.89, true), coat.cream);
        fill(ctx, curve(0.13, panda ? 0.65 : 0.79, true), coat.panel);
        ctx.restore();
      });
    }
  }

  function face(ctx, coat, pose, panda, origin, axes, skull, add, depth) {
    const point = (x, y, z) => {
      const q = axes(x, y, z);
      return { x: origin.x + q.x, y: origin.y + q.y, z: q.z };
    };
    const [rx, ry, rz] = coat.skull;
    const surface = (az, el) => {
      const x = Math.sin(az) * Math.cos(el),
        y = Math.sin(el),
        z = Math.cos(az) * Math.cos(el);
      return {
        ...point(rx * x, ry * y, rz * z),
        facing: axes(x / rx, y / ry, z / rz).z,
      };
    };
    const decal = (color, az, el, w, h, slant = 0) => {
      const coordinates = oval(32, (angle) => {
        const x = Math.cos(angle);
        return [az + w * x, el + h * Math.sin(angle) + slant * x];
      });
      const samples = coordinates.map(([a, b]) => surface(a, b));
      const visible = [];
      for (const [i, a] of samples.entries()) {
        const next = (i + 1) % samples.length;
        const b = samples[next];
        if (a.facing >= 0) visible.push(a);
        if (a.facing >= 0 !== b.facing >= 0) {
          const weight = a.facing / (a.facing - b.facing);
          visible.push(
            surface(
              mix(coordinates[i][0], coordinates[next][0], weight),
              mix(coordinates[i][1], coordinates[next][1], weight),
            ),
          );
        }
      }
      fill(ctx, polygon(visible), color);
    };
    const front = axes(0, 0, 1).z;
    const [mx, my, mz, y, z] = coat.muzzle;
    const snout = ellipsoid(axes, point(0, y, z), mx, my, mz);
    if (!panda) {
      // Cheek tufts grow from the skull. Seen edge-on, they merge into
      // its outline instead of widening the back of the head.
      for (const side of [-1, 1]) {
        const cheek = polygon([
          point(side * rx * 0.82, 0.8, 6),
          point(side * rx * 1.1, -1.3, 4),
          point(side * rx, -5.1, 6),
          point(side * rx * 1.08, -5.8, 4),
          point(side * rx * 0.74, -10.2, 7),
          point(side * rx * 0.55, -7.8, 10),
        ]);
        add(depth - 0.2, cheek, () => fill(ctx, cheek, coat.fur));
      }
    }
    ears(ctx, coat, pose, panda, point, axes, depth, add);
    if (front > -0.48) {
      add(depth - 0.15, snout, () =>
        fill(ctx, snout, front > 0 ? coat.cream : coat.fur),
      );
    }
    add(depth, skull, () => {
      fill(ctx, skull, coat.fur);
      for (const side of [-1, 1]) {
        if (panda) {
          decal(coat.cream, side * 1.03, -0.42, 0.8, 0.31);
          decal(coat.cream, side * 0.53, 0.39, 0.31, 0.18, side * -0.04);
          decal(coat.mask, side * 0.6, 0.035, 0.39, 0.34, side * -0.11);
        } else {
          decal(coat.cream, side * 0.96, -0.42, 0.9, 0.35, side * 0.16);
          decal(coat.cream, side * 0.55, 0.52, 0.18, 0.073, side * -0.04);
          decal(coat.mask, side * 0.64, 0.1, 0.26, 0.18, side * 0.03);
        }
      }
      if (front > -0.1) {
        ctx.save();
        ctx.globalAlpha *= clamp((front + 0.1) / 0.21, 0, 1);
        fill(ctx, snout, coat.cream);
        ctx.restore();
      }
      for (const side of [-1, 1]) {
        const az = side * (panda ? 0.52 : 0.57),
          el = 0.15;
        const center = surface(az, el);
        if (center.facing <= 0) continue;
        const eye = (x, y) => surface(az + x / rx, el + y / ry);
        const open = clamp(pose.open, 0, 1.2) * (1 - 0.85 * pose.happy);
        if (pose.dizzy > 0.5 || open < 0.21) {
          ctx.beginPath();
          if (pose.dizzy > 0.5) {
            for (let i = 0; i < 28; i++) {
              const a = i * 0.43 + pose.phase * 3;
              const r = 0.3 + i * 0.15;
              const p = eye(r * Math.cos(a), r * Math.sin(a));
              if (i) ctx.lineTo(p.x, p.y);
              else ctx.moveTo(p.x, p.y);
            }
          } else {
            const a = eye(-4.2, 0),
              b = eye(0, pose.happy > 0.4 ? 4 : -3),
              c = eye(4.2, 0);
            ctx.moveTo(a.x, a.y);
            ctx.quadraticCurveTo(b.x, b.y, c.x, c.y);
          }
          ctx.strokeStyle = coat.ink;
          ctx.lineWidth = 1.7;
          ctx.stroke();
          continue;
        }
        const dx = (pose.lookX * 0.72) / rx,
          dy = -pose.lookY * 1.05;
        const h = open / ry;
        const eyeWidth = panda ? 4.8 : 5.9;
        const eyeHeight = panda ? 5.0 : 6.4;
        decal(coat.ink, az, el, eyeWidth / rx, eyeHeight * h);
        decal(
          coat.iris,
          az + dx,
          el + (dy - 0.45) * h,
          (eyeWidth * 0.84) / rx,
          eyeHeight * 0.85 * h,
        );
        decal(
          coat.ink,
          az + dx,
          el + (dy + 0.35) * h,
          (eyeWidth * 0.62) / rx,
          eyeHeight * 0.67 * h,
        );
        decal(
          light,
          az + dx - 1.2 / rx,
          el + (dy + 2.05) * h,
          1.22 / rx,
          1.35 * h,
        );
      }
      if (front < -0.05) return;
      ctx.save();
      ctx.globalAlpha *= clamp((front + 0.05) / 0.23, 0, 1);
      const nose = (x, dy, dz = 0) => point(x, y + dy, z + mz + dz);
      const open = clamp(pose.mouth, 0, 1);
      if (open > 0.06) {
        fill(
          ctx,
          polygon(
            oval(24, (a) =>
              nose(
                Math.cos(a) * (2.6 + 2.7 * open),
                -3.9 + (Math.sin(a) - 0.6) * 4.3 * open,
                -1.8,
              ),
            ),
          ),
          "#622C38",
        );
        fill(
          ctx,
          polygon(
            oval(18, (a) =>
              nose(
                Math.cos(a) * 1.9 * open,
                -4.1 + (Math.sin(a) - 1.85) * 2.2 * open,
                -1.7,
              ),
            ),
          ),
          coat.tongue,
        );
      }
      const tip = nose(0, 0.7),
        dip = nose(0, -4.0, -1.9);
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(dip.x, dip.y);
      for (const side of [-1, 1]) {
        const a = nose(side * 1.9, -4.3, -1.8),
          b = nose(side * 3.1, -2.45, -1.3);
        ctx.moveTo(dip.x, dip.y);
        ctx.quadraticCurveTo(a.x, a.y, b.x, b.y);
      }
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = coat.ink;
      ctx.stroke();
      fill(
        ctx,
        polygon(
          oval(24, (a) =>
            nose(
              Math.cos(a) * (panda ? 3.1 : 2.75) * (1 + 0.43 * Math.sin(a)),
              0.6 + 1.95 * Math.sin(a),
            ),
          ),
        ),
        coat.ink,
      );
      fill(
        ctx,
        polygon(
          oval(16, (a) =>
            nose(-0.52 + Math.cos(a) * 1.25, 1.55 + Math.sin(a) * 0.45, 0.05),
          ),
        ),
        coat.iris,
      );
      ctx.restore();
    });
  }

  function tail(ctx, coat, pose, panda, layers, protectedLayers, add) {
    const side = Math.abs(Math.sin(pose.yaw));
    const front = Math.max(0, Math.cos(pose.yaw)) ** 3;
    const upright = Math.cos(pose.tumble);
    // A lifted tail reads better beside the flank in a foreshortened view.
    // The rig still supplies the bend, wag and tumble along its length.
    const points = pose.tail.map((p, i) => {
      const t = i / 12;
      return {
        x: p.x + front * coat.model.tail * 0.46 * t ** 1.35 * upright,
        y:
          p.y +
          (side * (panda ? 24 : 22) + front * (panda ? 39 : 31)) * t * upright,
        z: p.z,
      };
    });
    const radius = (t) =>
      (panda ? 10.8 : 8.5) * (1 - (panda ? 0.41 : 0.61) * t ** 1.8);
    const radii = points.map((_, i) => radius(i / 12));
    const silhouette = tube(points, radii);
    const bands = panda
      ? [
          [0.19, 0.28],
          [0.39, 0.49],
          [0.6, 0.7],
          [0.8, 0.9],
        ]
      : [[0.78, 1]];
    const markings = bands.map(([from, to]) => {
      const band = Array.from({ length: 9 }, (_, j) => mix(from, to, j / 8));
      const sample = (t) => {
        const i = Math.min(11, Math.floor(t * 12));
        return between(points[i], points[i + 1], t * 12 - i);
      };
      return tube(
        band.map(sample),
        band.map((t) => radius(t) + 1.4),
        false,
        to === 1,
      );
    });
    const paint = (section) => {
      fill(ctx, section, coat.tail);
      ctx.save();
      section(ctx);
      ctx.clip();
      for (const marking of markings) fill(ctx, marking, coat.band);
      ctx.restore();
    };
    // Split where the tail crosses the depth of another body part. The
    // padded white outline and a coat layer underneath hide raster seams.
    const depths = layers.map((layer) => layer.z).sort((a, b) => a - b);
    add(depths[0] - 1, silhouette, () => paint(silhouette));
    const rear = clamp(
      (pose.body[0].z - pose.body[1].z) / coat.model.width,
      0,
      1,
    );
    const slots = points.slice(1).map((point, i) => {
      // The rump conceals the base in side views. At rear angles the
      // near surface of the thick tail projects past the hind leg.
      const root = 1 - Math.min(1, i / 5);
      const z =
        (points[i].z + point.z) / 2 +
        radii[i] * (0.46 + rear * 0.8) -
        coat.model.width * root * (1 - rear);
      const cut = depths.findIndex((depth) => depth > z);
      return cut < 0 ? depths.length : cut;
    });
    for (let start = 0, end = 1; end <= slots.length; end++) {
      const slot = slots[start];
      if (slots[end] === slot) continue;
      if (slot > 0) {
        const section = tube(
          points,
          radii,
          start === 0,
          end === slots.length,
          start,
          end,
        );
        const z =
          slot === depths.length
            ? depths.at(-1) + 1
            : (depths[slot - 1] + depths[slot]) / 2;
        add(z, null, () => {
          ctx.save();
          // Let the tail cover a farther paw without painting its root
          // over the face or ears during a turn.
          for (const layer of protectedLayers) {
            if (!layer.path || layer.z > z) continue;
            layer.path(ctx);
            ctx.rect(-512, -512, 1024, 1024);
            ctx.clip("evenodd");
          }
          paint(section);
          ctx.restore();
        });
      }
      start = end;
    }
  }

  function draw(ctx, pose, coat, panda) {
    const layers = [];
    const add = (z, path, paint) => layers.push({ z, path, paint });
    const [rump, chest] = pose.body;
    const width = coat.model.width;
    const axes = headAxes(pose);
    const head = pose.head;
    const side = Math.abs(Math.sin(pose.yaw));
    const bodyZ = (rump.z + chest.z) / 2;
    const bodyRadius = width * (panda ? 1.1 : 1.01);
    const body = tube([rump, chest], [bodyRadius, bodyRadius * 0.86]);
    const throat = between(chest, head, 0.83);
    const neck = tube([chest, throat], [bodyRadius * 0.82, width * 0.68]);
    add(chest.z - 0.3, neck, () => fill(ctx, neck, coat.fur));
    add(bodyZ, body, () => fill(ctx, body, coat.fur));

    const facing = Math.cos(pose.yaw);
    if (facing > -0.32) {
      const bib = ellipse(
        { x: chest.x + 4 * Math.sin(pose.yaw), y: chest.y + 3 },
        width * (0.74 - 0.22 * side),
        width * (panda ? 0.81 : 1.0),
        Math.atan2(head.x - chest.x, chest.y - head.y) * 0.72,
      );
      add(Math.max(bodyZ, chest.z) + 0.3, null, () => {
        ctx.save();
        body(ctx);
        ctx.clip();
        ctx.globalAlpha *= clamp((facing + 0.32) * 2.75, 0, 1);
        fill(ctx, bib, coat.bib);
        ctx.restore();
      });
    }
    for (const [name, [start, knee, paw]] of Object.entries(pose.legs)) {
      const front = name[0] === "f";
      const radius =
        (panda ? (front ? 6.2 : 6.8) : front ? 5.0 : 5.7) +
        PetArt.strike(pose, name) * 1.15;
      const points = Array.from({ length: 13 }, (_, i) => {
        const t = i / 12;
        return between(between(start, knee, t), between(knee, paw, t), t);
      });
      const path = tube(
        points,
        points.map(
          (_, i) => radius * (1 - 0.29 * Math.sin(PI * (i / 12) ** 0.57)),
        ),
      );
      const depth = (start.z + knee.z + paw.z) / 3;
      const near = depth > bodyZ;
      const paint = gradient(ctx, start, paw, [
        [0, "#0000"],
        [0.47, near ? "#0000" : coat.shade],
        [panda ? 0.79 : 0.86, coat.paw],
        [1, coat.paw],
      ]);
      add(depth, path, () => {
        fill(ctx, path, coat.fur);
        fill(ctx, path, paint);
      });
    }
    const skull = ellipsoid(axes, head, ...coat.skull);
    const depth = pose.tumble
      ? head.z
      : head.z + (axes(0, 0, 1).z > -0.32 ? coat.skull[2] : 1);
    const headStart = layers.length;
    face(ctx, coat, pose, panda, head, axes, skull, add, depth);
    tail(ctx, coat, pose, panda, layers, layers.slice(headStart), add);
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle = light;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.lineWidth = 5.1;
    for (const { path } of layers) {
      if (!path) continue;
      path(ctx);
      ctx.fill();
      ctx.stroke();
    }
    layers.sort((a, b) => a.z - b.z);
    for (const { paint } of layers) paint();
    ctx.restore();
  }

  globalThis.PetArt.specials ??= {};
  for (const [id, coat] of Object.entries(coats)) {
    PetArt.specials[id] = {
      model: coat.model,
      draw: (ctx, pose) => draw(ctx, pose, coat, id === "redpanda"),
    };
  }
})();
