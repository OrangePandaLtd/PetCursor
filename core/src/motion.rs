use super::Buffer;
use std::f64::consts::{PI, TAU};

// Closed-form critical damping under a stationary target. Subdividing a
// frame leaves the same result; no explicit Euler instability after a stall.
fn chase(position: f64, velocity: f64, target: f64, w: f64, t: f64) -> (f64, f64) {
    let d = position - target;
    let slope = velocity + w * d;
    let k = (-w * t).exp();
    (target + (d + t * slope) * k, (velocity - w * t * slope) * k)
}
fn shortest(a: f64) -> f64 {
    (a + PI).rem_euclid(TAU) - PI
}

pub fn advance(b: &mut Buffer) {
    let (x, y, vx, vy, yaw, spin) = (b[0], b[1], b[2], b[3], b[4], b[5]);
    let (tx, ty, step, speed, reach, zoom) = (b[6], b[7], b[8].clamp(0., 0.25), b[9], b[10], b[11]);
    let (dx, dy) = (tx - x, ty - y);
    let away = dx.hypot(dy);
    let turn = if away > zoom * 2. {
        shortest(dx.atan2(dy / 0.60) - yaw)
    } else {
        0.
    };
    let angle_goal = yaw + turn;
    let (angle, rate) = chase(yaw, spin, angle_goal, 17. * speed.sqrt(), step);
    // Put the focus point just in front of the shoulders. Aim using the
    // bearing to the destination rather than sliding the body sideways.
    let goal_x = tx - reach * angle_goal.sin();
    let goal_y = ty - reach * angle_goal.cos() * 0.60;
    let stiffness = (22. + 6. * (away / (120. * zoom)).min(1.)) * speed;
    let (mut nx, mut nvx) = chase(x, vx, goal_x, stiffness, step);
    let (mut ny, mut nvy) = chase(y, vy, goal_y, stiffness, step);
    let limit = zoom * 185.;
    let remaining = (nx - tx).hypot(ny - ty);
    // Only constrain ordinary following. During the return from a fall
    // the moving overlay can follow the pet as far as needed.
    if remaining > limit && b[12] == 0. {
        nx = tx + (nx - tx) * limit / remaining;
        ny = ty + (ny - ty) * limit / remaining;
        nvx = 0.;
        nvy = 0.;
    }
    b[..6].copy_from_slice(&[nx, ny, nvx, nvy, shortest(angle), rate]);
    b[13] = (nx - x).hypot(ny - y);
    b[14] = (tx - nx - reach * angle.sin()).hypot(ty - ny - reach * angle.cos() * 0.60);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn time_step_independence() {
        let a = chase(3., -24., 95., 21., 0.1);
        let (p, v) = chase(3., -24., 95., 21., 0.06);
        let b = chase(p, v, 95., 21., 0.04);
        assert!((a.0 - b.0).abs() < 1e-10 && (a.1 - b.1).abs() < 1e-10);
    }
    #[test]
    fn turn_across_pi() {
        assert!((shortest(-TAU + 0.02) - 0.02).abs() < 1e-10);
    }
    #[test]
    fn large_jump_is_bounded() {
        let mut b = [0.; 144];
        b[6] = 10000.;
        b[7] = -700.;
        b[8] = 0.016;
        b[9] = 1.;
        b[10] = 32.;
        b[11] = 1.;
        advance(&mut b);
        assert!((b[0] - b[6]).hypot(b[1] - b[7]) < 185.001);
    }
}
