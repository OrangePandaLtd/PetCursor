//! Procedural rig, independent of the display scale. Local-space coordinates
//! are rotated about the spine, then projected into a shallow orthographic view.
use super::Buffer;
use std::f64::consts::{PI, TAU};

#[derive(Clone, Copy)]
struct Point {
    x: f64,
    y: f64,
    z: f64,
}
impl Point {
    fn blend(self, other: Point, w: f64) -> Self {
        point(
            lerp(self.x, other.x, w),
            lerp(self.y, other.y, w),
            lerp(self.z, other.z, w),
        )
    }
    fn offset(self, x: f64, y: f64, z: f64) -> Self {
        point(self.x + x, self.y + y, self.z + z)
    }
}
fn point(x: f64, y: f64, z: f64) -> Point {
    Point { x, y, z }
}
fn lerp(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}
fn ramp(x: f64) -> f64 {
    let u = x.clamp(0., 1.);
    u * u * (3. - 2. * u)
}
fn window(t: f64, start: f64, end: f64) -> f64 {
    ramp((t - start) / (end - start))
}
fn store(b: &mut Buffer, index: usize, p: Point) {
    let start = 48 + index * 3;
    b[start..start + 3].copy_from_slice(&[p.x, p.y, p.z]);
}

// Input fields 0..21 are written by engine/bridge.js. The resulting joint
// coordinates, expression weights and keyboard contacts fit in one page.
pub fn project(b: &mut Buffer) {
    let (length, height, width, radius, tail) = (b[0], b[1], b[2], b[3], b[4]);
    let (original, time, clock, gait) = (b[5], b[6].clamp(0., 1.), b[7], b[8]);
    let clip = b[9] as u32;
    let gesture = b[10] as u32;
    let u = b[11].clamp(0., 1.);
    let (focus_x, focus_y) = (b[12], b[13]);
    let kind = b[14] as u32;
    let quiet = b[15] > 0.;
    let mix = if quiet { 0. } else { b[16] };
    let lively = if quiet { 0. } else { b[17] };
    let wave = (PI * u).sin().powi(2);
    let rhythm = (TAU * u * 4.).sin();
    let hop = rhythm.abs();
    let deep = match clip {
        4 => window(time, 0., 1.),
        5 => 1.,
        6 => 1. - window(time, 0., 0.8),
        _ => 0.,
    };
    let sit = match clip {
        3 => window(time, 0., 0.16),
        4 => 1. - deep,
        5 => 0.,
        _ => 0.,
    }
    .max(mix)
    .max(b[20]);
    let running = clip == 2;
    let moving = clip == 1 || running;
    let stride_factor = if moving { 1. } else { b[21] };
    let striding = stride_factor > 0. && !quiet;
    let pace = stride_factor
        * if running || (!moving && b[22] > 0.) {
            1.
        } else {
            0.55
        };
    let stretch = if clip == 10 {
        (PI * time).sin().abs()
    } else {
        0.
    };
    let carry = if clip == 16 { 1. } else { 0. };
    let left = clip == 7 || clip == 9;
    let right = clip == 8 || clip == 9;
    // A brief pause at the top makes the strike read separately from the
    // windup. Keep the impact in sync with the controller hit event.
    let windup = window(time, 0., 0.18) * (1. - window(time, 0.21, 0.385));
    let hit = window(time, 0.21, 0.385) * (1. - window(time, 0.46, 0.92));
    let settle = window(time, 0.46, 0.67) * (1. - window(time, 0.67, 0.97));
    let turn = if quiet {
        0.
    } else {
        match clip {
            13 => TAU * window(time, 0.07, 0.88),
            14 => TAU * 2. * window(time, 0., 0.46),
            _ if gesture == 4 => TAU * ramp(u) * b[18],
            _ => 0.,
        }
    };
    let crash = if clip == 14 {
        window(time, 0.35, 0.52) * (1. - window(time, 0.81, 0.98))
    } else {
        0.
    };
    let tuck = if clip == 11 && !quiet {
        (time * PI).sin().powi(2)
    } else {
        0.
    };
    let crouch = deep.max(crash).max(tuck * 0.55);
    let forward = if clip == 14 {
        window(time, 0.23, 0.44) * (1. - window(time, 0.82, 1.))
    } else {
        0.
    };
    let typing_turn = window(mix, 0., 0.7);
    let posture = if clip == 11 {
        0.
    } else {
        (sit + deep).min(1.) * 0.76
    };
    let yaw = original * (1. - typing_turn.max(forward).max(posture)) + turn;
    let (s, c) = yaw.sin_cos();
    let gait_wave = if striding {
        (gait * 2.).cos() * pace
    } else {
        0.
    };
    let breathing = if quiet {
        0.
    } else {
        (clock * 3.3).sin() * (1.1 + crouch * 0.6)
    };
    let lift = if !quiet && (gesture == 6 || gesture == 9 || gesture == 11) {
        wave * 14.
    } else {
        0.
    } + if striding && kind == 5 {
        lively * 7. * (gait * 2.).sin().abs()
    } else {
        0.
    } + if clip == 13 && !quiet {
        6. * (time * PI).sin()
    } else {
        0.
    };
    let low = if gesture == 7 { wave * 6. } else { 0. };
    let sway = if striding {
        gait.sin() * pace * 2.6
    } else {
        0.
    };
    let spine = length * 0.5 * (1. - 0.54 * sit - 0.55 * tuck);
    let base = lerp(height - low - 2.5, width * 0.83, crouch);
    let hip = point(
        -sway,
        lerp(base + gait_wave * 2.6, width * 0.96, sit),
        -spine,
    );
    let chest = point(
        sway,
        base + sit * 3. + breathing + gait_wave * 3. - stretch * 10.,
        spine,
    );
    let mut head = chest.offset(0., radius * 0.86 + sit * 4. - carry * 3., radius * 0.33);
    head.y = lerp(head.y, radius * 0.89 + breathing * 0.35, crouch);
    if kind == 0 {
        head.y += (1. - crouch) * (1. - sit) * 1.8;
    }
    let mut tilt = 0.045 * (clock * 2.1).sin() * (1. - crouch);
    let mut pitch = 0.09 + stretch * 0.27;
    let mut look = 0.0;
    let mut mouth = if clip == 12 {
        (PI * time).sin().powi(2)
    } else {
        0.
    };
    let mut happy = if clip == 13 { (PI * time).sin() } else { 0. };
    let mut ears = if quiet {
        0.
    } else {
        ((clock * 2.6).sin().max(0.)).powi(12) * 0.34
    };
    let blink = if quiet {
        0.
    } else {
        ((clock * 1.97).sin().max(0.)).powi(180)
    };
    let mut open = (1. - deep) * (1. - blink);
    let mut tail_hook = 0.;
    let mut stretch_paw = 0.;
    match gesture {
        1 | 15 => {
            pitch += wave * (0.32 + 0.09 * rhythm);
            head.y -= wave * 5.;
            mouth = wave * (0.36 + 0.22 * rhythm);
            open *= 1. - 0.6 * wave;
            stretch_paw = wave;
        }
        2 => {
            pitch -= wave * 0.48;
            open *= 1. - wave;
            mouth = wave;
            head.y += 4. * wave;
        }
        3 => {
            tilt += 0.35 * wave;
            head.y -= wave * (6. + 2. * hop);
            ears += rhythm * wave * 0.5;
            open *= 1. - 0.9 * wave;
        }
        4 => {
            tail_hook = wave * b[18];
            look = tail_hook * 0.8;
        }
        5 => {
            look = wave * b[18] * 0.62;
            tilt += look * 0.36;
            head.y += 6. * wave;
        }
        8 => {
            head.y -= wave * 11.;
            pitch += wave * 0.23;
            open *= 1. - wave * 0.72;
        }
        9 | 11 => happy = wave,
        10 => {
            pitch += wave * 0.24;
            stretch_paw = wave * 0.45;
        }
        12 => {
            head.y -= wave * (11. + 2. * rhythm);
            pitch += wave * 0.52;
            look = 0.36 * wave * (u * TAU).sin();
        }
        13 => {
            ears += wave * 0.65 * rhythm;
            tilt += 0.17 * wave;
        }
        14 => {
            head.y -= wave * 6.;
            pitch += wave * 0.33;
        }
        16 => {
            mouth = wave * (0.52 + 0.18 * rhythm);
            head.y += wave * 2. * hop;
        }
        _ => {}
    }
    if kind == 3 && moving {
        pitch += 0.14 * lively;
    }
    if kind == 2 && moving {
        mouth += lively * 0.24;
    }
    if kind == 4 && moving {
        ears += lively * 0.23 * (gait * 2.).sin();
    }
    if clip == 12 {
        pitch -= 0.35 * mouth;
        head.y += 3. * mouth;
    }
    if clip == 6 {
        head.y += window(time, 0.3, 0.65) * (1. - window(time, 0.65, 1.)) * 5.;
    }
    let press_phase = (b[19] - 0.12).max(0.) * 7.1;
    let pattern = [1, 5, 2, 6, 1, 4, 0, 5, 2, 4, 1, 6];
    let stroke = press_phase.floor() as usize % pattern.len();
    let key = pattern[stroke];
    let impact = (press_phase.fract() * PI).sin().powi(2);
    let side = if stroke % 2 == 0 { -1. } else { 1. };
    pitch += 0.23 * mix;
    tilt += mix * side * impact * 0.065 + crash * 0.34;
    head.y -= mix * impact * 1.7;
    // A somersault is a pitch about the animal's own right axis. Perform
    // it before heading and projection, so a head-on roll reveals its back.
    let tumble = if clip == 11 && !quiet {
        TAU * ramp(time) * b[18]
    } else {
        0.
    };
    let (sn, cs) = tumble.sin_cos();
    let project = |p: Point| {
        let pivot = height * 0.84;
        let up = p.y - pivot;
        let forward = p.z * cs + up * sn;
        let y = pivot + up * cs - p.z * sn;
        let depth = forward * c - p.x * s;
        point(
            p.x * c + forward * s,
            0.38 * depth - y - lift,
            depth + sn * 0.38 * up,
        )
    };
    store(b, 0, project(hip));
    let projected_chest = project(chest);
    // Bring the chest toward the contact so the planted body can follow
    // through without extending the arm to cover the entire distance.
    let lean = if left || right {
        let dx = focus_x - projected_chest.x;
        let dy = focus_y - projected_chest.y;
        let weight = (width * 0.58 / dx.hypot(dy).max(1.)).min(0.34) * hit;
        point(dx * weight, dy * weight, 0.)
    } else {
        point(0., 0., 0.)
    };
    store(b, 1, projected_chest.offset(lean.x, lean.y, 0.));
    let head_at_rest = project(head);
    let span = if left && right { width * 0.44 } else { 0. };
    let clearance = radius * 1.29;
    let head_follow = if left || right {
        let dx = (focus_x - head_at_rest.x).abs() - span;
        let distance = dx.hypot(focus_y - head_at_rest.y);
        // A lean must not bring an otherwise reachable target into the mask.
        window(distance, clearance, clearance + width * 0.34)
    } else {
        0.
    };
    // Short-legged pets lift the chin slightly for a strike away from
    // the viewer. The paw can then land at the hotspot without crossing it.
    let chin_lift = if left || right {
        let dx = (focus_x - head_at_rest.x).abs() - span;
        let required = (clearance * clearance - dx * dx).max(0.).sqrt();
        (required - (focus_y - head_at_rest.y)).clamp(0., radius * 0.28) * hit
    } else {
        0.
    };
    let face = head_at_rest.offset(
        lean.x * 0.32 * head_follow,
        lean.y * 0.20 * head_follow - chin_lift,
        0.,
    );
    store(b, 2, face);
    for index in 0..4 {
        let sign = if index % 2 == 0 { 1. } else { -1. };
        let front = index < 2;
        let root = if front { chest } else { hip };
        let shoulder = root.offset(
            sign * width * 0.52,
            -width * if front { 0.24 } else { 0.18 },
            0.,
        );
        let at = if front { 1. } else { -1. };
        let phase =
            gait + if index == 1 || index == 2 { PI } else { 0. } + if front { 0. } else { 0.33 };
        let stride = if striding {
            pace * (length * 0.25 + 5.)
        } else {
            0.
        };
        let mut paw = point(
            sign * width * 0.66,
            4. + stride * (-phase.sin()).max(0.) * 0.72 + 9. * tuck,
            at * spine
                + stride * phase.cos()
                + if front {
                    5. + 10. * stretch + 4. * sit
                } else {
                    2. + 9. * sit
                },
        );
        paw.x += sign * crouch * 4.;
        if front {
            paw.z += crouch * 8. + carry * 14.;
            paw.y += carry * 6.;
            if (index == 0 || gesture == 15) && stretch_paw > 0. {
                paw.y += stretch_paw * (18. + rhythm * 3.);
                paw.z += stretch_paw * 10.;
                paw.x *= 1. - stretch_paw * 0.65;
            }
            if gesture == 14 {
                paw.z += sign * wave * rhythm * 9.;
                paw.y += wave * (1. + sign * rhythm) * 5.;
            }
            if gesture == 6 {
                paw.z += wave * 7.;
            }
        } else {
            if index == 2 && gesture == 3 {
                paw.y += wave * (16. + rhythm * 5.);
                paw.z += wave * 13.;
            }
            paw.x *= 1. - mix * 0.53;
            paw.y += mix * width * 0.65;
        }
        let mut joint = project(shoulder);
        if front {
            joint = joint.offset(lean.x, lean.y, 0.);
        }
        let mut foot = project(paw);
        if front && mix > 0. {
            let active = sign == side;
            let next = (stroke + if active { 0 } else { 1 }) % pattern.len();
            let prev = (next + pattern.len() - 2) % pattern.len();
            let col = lerp(
                pattern[prev] as f64,
                pattern[next] as f64,
                if active {
                    1.
                } else {
                    ramp(press_phase.fract())
                },
            );
            // The tips sit just above row 1. The key cap itself moves
            // down by 1.6 drawing units at full impact.
            let key_x = (col - 3.) * 7.6 * 1.04;
            let key_y = 15.8 - width * 0.13;
            let travel = if active { key_y + 1. } else { -2.5 };
            let key_z = joint.z + width * 1.15;
            foot = foot.blend(point(key_x, -1. + travel * impact, key_z), mix);
        }
        let striking = (index == 0 && left) || (index == 1 && right);
        if striking {
            let contact = point(focus_x + sign * span, focus_y, foot.z + width * 0.62);
            // Swing out around the cheek before bringing the paw down at
            // the pointer. Foreshorten the sideways swing in profile.
            let reach = if quiet { 0.23 } else { 0.72 };
            let lateral = sign * c * (width * 0.93 + radius * 0.58) * (1. - s.abs() * 0.42);
            let forward = s * (1. - c.abs()) * (radius * 1.3 + width * 0.33) * (1. - (-c).max(0.));
            let outside = (lateral + forward) * reach;
            let raised = foot.offset(
                outside,
                -(height * 0.61 + width * 0.53) * reach,
                width * 0.62 * reach,
            );
            let sweep = window(time, 0.21, 0.385);
            let rise = 4. * sweep * (1. - sweep) * width * 0.58 * reach;
            foot = foot.blend(raised, windup).blend(contact, hit).offset(
                outside * 0.20 * settle,
                width * 0.18 * settle - rise,
                0.,
            );
            // If the pointer passes through the projected face, glance below
            // the chin. Fade the detour out before the edge of the circle.
            let sideways = (foot.x - face.x).abs();
            let below = (clearance * clearance - sideways * sideways).max(0.).sqrt();
            let guard = 1. - window(sideways, clearance * 0.91, clearance);
            foot.y += (face.y + below - foot.y).max(0.) * guard * windup.max(hit);
        } else if front && (left || right) {
            // Leave the other paw under the chest while the striker passes.
            let brace = window(time, 0.06, 0.27) * (1. - window(time, 0.61, 0.94));
            foot = project(paw.offset(
                sign * width * (0.12 + 0.70 * (2. * s * c).powi(2)) * brace,
                -width * 0.30 * (2. * s * c).powi(2) * brace,
                -length * 0.055 * brace,
            ));
        }
        // Use a smooth screen-space bend even when a raised paw meets the
        // shoulder. Extended limbs straighten instead of folding back.
        let (dx, dy) = (foot.x - joint.x, foot.y - joint.y);
        let distance = dx.hypot(dy);
        let axis = distance.hypot(width * 0.32).max(0.01);
        let bend = width * 0.34 * (1. - window(distance, height * 0.62, height * 1.22));
        let dir = sign * c * 0.58 - at * s * 0.66;
        let mut elbow =
            joint
                .blend(foot, 0.5)
                .offset(dy / axis * bend * dir, -dx / axis * bend * dir, 0.);
        if striking {
            // Bend underneath the cheek even when the end of the paw swings
            // up beside it. The foreleg then never cuts across the face.
            elbow.y += (face.y + radius * 1.04 - elbow.y).max(0.) * ramp(windup.max(hit) * 2.);
        }
        if front {
            // Stay in the paw's own column as it moves between keys.
            elbow = elbow.blend(joint.blend(foot, 0.42), mix);
        }
        store(b, 3 + index * 3, joint);
        store(b, 4 + index * 3, elbow);
        store(b, 5 + index * 3, foot);
    }
    for i in 0..=12 {
        let f = i as f64 / 12.;
        let swing = if quiet {
            0.
        } else {
            (clock * (if kind == 1 { 10. } else { 3. }) - f * 2.).sin()
        };
        // Different carriage for curled, plume and low counterweight tails.
        let (rise, sweep, curl) = match kind {
            0 => (0.59, 0.68, 0.09),
            1 | 2 => (0.39, 0.72, 0.32),
            3 => (0.34, 0.72, 0.1),
            4 | 5 => (0.25, 0.8, 0.08),
            6 | 8 => (0.10, 0.90, 0.08),
            9 => (-0.24, 0.90, 0.05),
            _ => (0.22, 0.79, 0.12),
        };
        let bend = (PI * f).sin();
        // From behind the tail would project onto the spine. Curl it
        // towards the flank in silhouette instead of folding it into a knot.
        let back_view = window(-c, 0.55, 1.);
        let profile = 1. - back_view * 0.80;

        let wag =
            (swing * (0.18 + if kind == 1 { 0.24 * lively } else { 0. }) + tail_hook * 0.8) * f * f;
        let tail_tip = if kind == 0 {
            // A relaxed cat raises its tail from the rump, with a soft hook
            // at the very end. Lower the tail to the floor when sitting.
            let down = crouch.max(sit);
            let sway = (clock * 2.4 - f * 1.6).sin() * if quiet { 0. } else { 0.085 };
            // Offset the plume towards one flank when viewed end-on. Fade
            // continuously through the diagonal views and into the seated pose.
            let flank = window(c.abs(), 0.65, 1.) * (1. - down) * f;
            let crossing = window(s * c, 0., 0.36) * window(c.abs(), 0.55, 0.85);
            let drop = if c > 0. { 0.61 } else { 0.29 };
            let rise = 0.88 * f - drop * flank - 0.11 * bend - 0.46 * crossing * f;
            let sweep = 0.50 * (1. - (f * 1.86).cos()) * 0.5 + 0.12 * (PI * f).sin();
            hip.offset(
                tail * (f * f * (sway + tail_hook * 0.72)
                    + 0.09 * bend
                    + 0.77 * f * down
                    + 0.77 * flank
                    + 0.19 * bend * flank),
                tail * (rise + f * f * sway * 0.35) * (1. - down) - down * (hip.y - 4.) * f,
                -tail * (sweep + 0.12 * bend + 0.12 * f * down),
            )
        } else {
            hip.offset(
                tail * (wag * profile + 0.18 * bend + 0.62 * f * back_view) + f * crouch * width,
                tail * (f * (rise + 0.11 * swing) - 0.078 * (TAU * f).sin() * profile)
                    * (1. - crouch)
                    - crouch * f * (hip.y - 6.),
                -tail * (sweep * f + curl * bend - 0.3 * f * f * tail_hook.abs()),
            )
        };
        let tucked = hip.offset(
            tail * f * 0.14,
            -tail * f * 0.16,
            -tail * 0.35 * (f * PI).sin(),
        );
        store(b, 15 + i, project(tail_tip.blend(tucked, tuck)));
    }
    let facing = if clip == 11 && !quiet {
        tilt += (s * sn).atan2(cs - 0.38 * c * sn);
        pitch += 0.65 * c * sn;
        s.atan2(c * cs - 0.38 * sn)
    } else {
        yaw
    };
    b[24..40].copy_from_slice(&[
        yaw,
        facing + look + side * impact * mix * 0.07,
        tilt,
        pitch,
        open,
        happy,
        crash,
        mouth,
        (look + mix * side * impact * 0.7).clamp(-1., 1.),
        mix * 0.64,
        ears,
        clock,
        tumble,
        lift,
        key as f64,
        impact,
    ]);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn joint(b: &Buffer, index: usize) -> Point {
        let i = 48 + index * 3;
        point(b[i], b[i + 1], b[i + 2])
    }

    fn screen_distance(a: Point, b: Point) -> f64 {
        (a.x - b.x).hypot(a.y - b.y)
    }

    #[test]
    fn roll_obeys_bearing_and_wheel_and_returns_to_rest() {
        let frame = |heading: f64, t: f64, sign: f64| {
            let mut b = [0.; 144];
            b[..10].copy_from_slice(&[36., 30., 15., 20., 44., heading, t, 1., 0., 11.]);
            b[18] = sign;
            project(&mut b);
            joint(&b, 2)
        };
        let right = frame(PI / 2., 0.32, 1.);
        let left = frame(-PI / 2., 0.32, 1.);
        let reverse = frame(PI / 2., 0.32, -1.);
        assert!((right.x + left.x).abs() < 1e-7);
        assert!(right.x > reverse.x + 8.);
        assert!(frame(0., 0.32, 1.).z > frame(PI, 0.32, 1.).z);
        for yaw in [0., PI / 4., -PI / 2., PI] {
            assert!(screen_distance(frame(yaw, 0., 1.), frame(yaw, 1., 1.)) < 1e-7);
        }
    }

    #[test]
    fn finite_all_clips() {
        for clip in 0..17 {
            for phase in 0..25 {
                let mut b = [0.; 144];
                b[..10].copy_from_slice(&[
                    36.,
                    29.,
                    14.,
                    20.,
                    40.,
                    1.35,
                    phase as f64 / 24.,
                    2.,
                    3.,
                    clip as f64,
                ]);
                project(&mut b);
                assert!(b.iter().all(|v| v.is_finite()));
            }
        }
    }
    #[test]
    fn strike_reaches_focus() {
        let mut b = [0.; 144];
        b[..10].copy_from_slice(&[36., 29., 14., 20., 40., -1.5, 0.4, 3., 0., 7.]);
        b[12] = -31.;
        b[13] = 12.;
        project(&mut b);
        assert_eq!(&b[63..65], &[-31., 12.]);
    }

    #[test]
    fn strikes_have_windup_contact_and_recovery() {
        // Different body proportions can change how much of a raised paw
        // is visible, particularly for small animals and short-legged dogs.
        let models = [
            (0, [35., 27., 15., 20., 53.]),
            (1, [34., 19., 17.5, 20.4, 9.]),
            (3, [45., 18., 11.8, 17.5, 32.]),
            (4, [14., 18., 16.2, 18.3, 5.]),
            (7, [32., 26., 14.3, 19., 52.]),
        ];
        for (kind, model) in models {
            for sector in 0..8 {
                let yaw = sector as f64 * PI / 4.;
                let focus = point(39. * yaw.sin(), 28. * yaw.cos(), 0.);
                for (clip, paw_index) in [(7, 5), (8, 8)] {
                    let mut b = [0.; 144];
                    b[..5].copy_from_slice(&model);
                    b[5] = yaw;
                    b[7] = 2.;
                    b[9] = clip as f64;
                    b[12] = focus.x;
                    b[13] = focus.y;
                    b[14] = kind as f64;
                    project(&mut b);
                    let rest = joint(&b, paw_index);
                    b[6] = 0.19;
                    project(&mut b);
                    let raised = joint(&b, paw_index);
                    assert!(
                        raised.y < rest.y - 3. && screen_distance(raised, rest) > 8.,
                        "windup for {kind} at {sector} using clip {clip}"
                    );
                    b[6] = 0.40;
                    project(&mut b);
                    let tip = joint(&b, paw_index);
                    if yaw.cos() >= -1e-8 {
                        assert!(screen_distance(raised, tip) > 9., "{kind} {sector} {clip}");
                    }
                    let head = joint(&b, 2);
                    if screen_distance(head, focus) >= model[3] * 1.29 {
                        assert!(screen_distance(tip, focus) < 1e-8);
                    }
                    assert!(screen_distance(tip, head) >= model[3]);
                    b[6] = 1.;
                    project(&mut b);
                    assert!(screen_distance(joint(&b, paw_index), rest) < 1e-8);
                }
            }
        }
    }

    #[test]
    fn striking_forelegs_keep_a_compact_reach() {
        let models = [
            (0, [35., 27., 15., 20., 53.]),
            (1, [34., 19., 17.5, 20.4, 9.]),
            (3, [45., 18., 11.8, 17.5, 32.]),
            (4, [14., 18., 16.2, 18.3, 5.]),
            (7, [32., 26., 14.3, 19., 52.]),
        ];
        for (kind, model) in models {
            // A shorter-legged rig still has some reach from its width.
            let limit = 0.72 * model[1] + 1.35 * model[2];
            for direction in 0..32 {
                let yaw = direction as f64 * TAU / 32.;
                for clip in [7, 8, 9] {
                    let mut b = [0.; 144];
                    b[..5].copy_from_slice(&model);
                    b[5] = yaw;
                    b[7] = 2.;
                    b[9] = clip as f64;
                    b[12] = 39. * yaw.sin();
                    b[13] = 28. * yaw.cos();
                    b[14] = kind as f64;
                    for frame in 0..=60 {
                        b[6] = frame as f64 / 60.;
                        project(&mut b);
                        for (active, tip) in [(clip != 8, 5), (clip != 7, 8)] {
                            if active {
                                let length = screen_distance(joint(&b, tip - 2), joint(&b, tip));
                                assert!(
                                    length < limit,
                                    "rig {kind}, direction {direction}, clip {clip}, frame {frame}: {length:.1} > {limit:.1}"
                                );
                            }
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn diagonal_strikes_clear_the_chin_and_other_paw() {
        let models = [
            [39., 32., 14., 19.8, 52.],  // cat
            [29., 26., 16.8, 21.5, 18.], // pug
            [53., 23., 13., 18.5, 35.],  // dachshund
        ];
        for model in models {
            for direction in [-1., 1.] {
                for clip in [7, 8, 9] {
                    let mut b = [0.; 144];
                    let yaw = direction * PI / 4.;
                    let focus = point(36. * yaw.sin(), 21.6 * yaw.cos(), 0.);
                    b[..5].copy_from_slice(&model);
                    b[5] = yaw;
                    b[7] = 2.;
                    b[9] = clip as f64;
                    b[12] = focus.x;
                    b[13] = focus.y;
                    for frame in 0..=100 {
                        b[6] = frame as f64 / 100.;
                        project(&mut b);
                        let left = joint(&b, 5);
                        let right = joint(&b, 8);
                        let head = joint(&b, 2);
                        assert!(
                            screen_distance(left, right) > 9.5,
                            "{direction} {clip}: {frame} left ({}, {}) right ({}, {})",
                            left.x,
                            left.y,
                            right.x,
                            right.y
                        );
                        for (strike, paw_index) in [(clip != 8, 5), (clip != 7, 8)] {
                            if strike {
                                let paw = joint(&b, paw_index);
                                let elbow = joint(&b, paw_index - 1);
                                assert!(screen_distance(head, paw) > model[3] * 1.25);
                                assert!(elbow.y > head.y + model[3] * 0.95);
                            }
                        }
                        if (39..=46).contains(&frame) {
                            let contact = match clip {
                                7 => left,
                                8 => right,
                                _ => left.blend(right, 0.5),
                            };
                            assert!(screen_distance(contact, focus) < 1e-8);
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn typing_keeps_paws_in_their_columns_and_folds_the_hind_legs() {
        let mut b = [0.; 144];
        b[..10].copy_from_slice(&[39., 32., 14., 19.8, 52., PI / 4., 0., 2., 0., 0.]);
        b[16] = 1.;
        for frame in 0..=240 {
            b[19] = 0.12 + (frame as f64 / 20.) / 7.1;
            project(&mut b);
            let left = joint(&b, 8);
            let right = joint(&b, 5);
            assert!(right.x - left.x > 15.);
            for (sign, shoulder, elbow, paw) in [
                (-1., joint(&b, 6), joint(&b, 7), left),
                (1., joint(&b, 3), joint(&b, 4), right),
            ] {
                assert!(sign * elbow.x > 7.);
                assert!(elbow.x >= shoulder.x.min(paw.x));
                assert!(elbow.x <= shoulder.x.max(paw.x));
                assert!(elbow.y >= shoulder.y && elbow.y <= paw.y);
                assert!(screen_distance(paw, joint(&b, 11)) > 10.);
                assert!(screen_distance(paw, joint(&b, 14)) > 10.);
            }
            if frame % 20 == 10 {
                let paw = if frame / 20 % 2 == 0 { left } else { right };
                assert!((paw.x - (b[38] - 3.) * 7.6 * 1.04).abs() < 1e-8);
                assert!((13.5..14.5).contains(&paw.y));
            }
        }
    }

    #[test]
    fn typing_handover_keeps_paws_and_elbows_continuous() {
        let mut b = [0.; 144];
        b[..10].copy_from_slice(&[39., 32., 14., 19.8, 52., PI / 4., 0., 2., 0., 0.]);
        b[16] = 1.;
        for stroke in 0..=12 {
            let boundary = 0.12 + stroke as f64 / 7.1;
            b[19] = boundary - 0.0001;
            project(&mut b);
            let before = b;
            b[19] = boundary + 0.0001;
            project(&mut b);
            for index in [4, 5, 7, 8] {
                assert!(screen_distance(joint(&b, index), joint(&before, index)) < 0.001);
            }
        }
    }
}
