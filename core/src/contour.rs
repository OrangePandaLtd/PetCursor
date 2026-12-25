//! Rounded unions of tapered capsules. Only cells in a bone's bounding box
//! are evaluated. Return subpixel vector contours rather than a bitmap.
use std::cell::UnsafeCell;

const N: usize = 144;
const EDGES: usize = N * N * 2;
const PITCH: f32 = 1.45;
const X: f32 = -104.;
const Y: f32 = -128.;
const MAX: usize = 80;
type Bone = [f32; 7];
struct Field {
    bones: [Bone; MAX],
    grid: [f32; N * N],
    next: [u16; EDGES],
    xy: [[f32; 2]; 4096],
}
thread_local! {
    static FIELD: UnsafeCell<Field> = const { UnsafeCell::new(Field{
        bones:[[0.;7];MAX],grid:[0.;N*N],next:[0;EDGES],xy:[[0.;2];4096]
    }) };
}
#[no_mangle]
pub extern "C" fn bones() -> *mut f32 {
    FIELD.with(|p| unsafe { (*p.get()).bones.as_mut_ptr().cast() })
}
#[no_mangle]
pub extern "C" fn path() -> *mut f32 {
    FIELD.with(|p| unsafe { (*p.get()).xy.as_mut_ptr().cast() })
}
#[no_mangle]
pub extern "C" fn outline(count: usize) -> usize {
    FIELD.with(|p| unsafe { (&mut *p.get()).trace(count.min(MAX)) })
}

fn range(a: f32, b: f32, r: f32, base: f32) -> std::ops::RangeInclusive<usize> {
    let i = ((a.min(b) - r - base) / PITCH).floor() as usize;
    let j = ((a.max(b) + r - base) / PITCH).ceil() as usize;
    i.max(1)..=j.min(N - 2)
}
impl Field {
    fn add(&mut self, [ax, ay, ar, bx, by, br, k]: Bone) {
        let border = ar.max(br) + k + PITCH * 2.;
        let (dx, dy) = (bx - ax, by - ay);
        let scale = 1. / (dx * dx + dy * dy).max(0.001);
        let xs = range(ax, bx, border, X);
        for j in range(ay, by, border, Y) {
            let py = Y + j as f32 * PITCH - ay;
            for i in xs.clone() {
                let px = X + i as f32 * PITCH - ax;
                let t = ((px * dx + py * dy) * scale).clamp(0., 1.);
                let u = px - t * dx;
                let v = py - t * dy;
                let d = (u * u + v * v).sqrt() - ar - (br - ar) * t;
                let q = &mut self.grid[j * N + i];
                let h = (k - (*q - d).abs()).max(0.);
                *q = q.min(d) - h * h / (4. * k.max(0.01));
            }
        }
    }
    fn trace(&mut self, count: usize) -> usize {
        self.grid.fill(32.);
        self.next.fill(0);
        for i in 0..count {
            self.add(self.bones[i]);
        }
        for j in 0..N - 1 {
            for i in 0..N - 1 {
                let p = j * N + i;
                let [a, b, c, d] = [
                    self.grid[p],
                    self.grid[p + 1],
                    self.grid[p + 1 + N],
                    self.grid[p + N],
                ];
                let mask = (a < 0.) as u8
                    | (((b < 0.) as u8) << 1)
                    | (((c < 0.) as u8) << 2)
                    | (((d < 0.) as u8) << 3);
                if mask == 0 || mask == 15 {
                    continue;
                }
                let (top, right, down, left) = (2 * p, 2 * p + 3, 2 * (p + N), 2 * p + 1);
                let mut link = |x: usize, y: usize| self.next[x] = y as u16;
                match mask {
                    1 => link(left, top),
                    2 => link(top, right),
                    3 => link(left, right),
                    4 => link(right, down),
                    5 if a + b + c + d < 0. => {
                        link(left, down);
                        link(right, top)
                    }
                    5 => {
                        link(left, top);
                        link(right, down)
                    }
                    6 => link(top, down),
                    7 => link(left, down),
                    8 => link(down, left),
                    9 => link(down, top),
                    10 if a + b + c + d < 0. => {
                        link(top, left);
                        link(down, right)
                    }
                    10 => {
                        link(top, right);
                        link(down, left)
                    }
                    11 => link(down, right),
                    12 => link(right, left),
                    13 => link(right, top),
                    14 => link(top, left),
                    _ => unreachable!(),
                }
            }
        }
        let mut n = 0;
        for start in 0..EDGES {
            if self.next[start] == 0 {
                continue;
            }
            let mut e = start;
            loop {
                let slot = e / 2;
                let a = self.grid[slot];
                let vertical = e % 2 == 1;
                let b = self.grid[slot + if vertical { N } else { 1 }];
                let t = a / (a - b);
                let x = (slot % N) as f32 + if vertical { 0. } else { t };
                let y = (slot / N) as f32 + if vertical { t } else { 0. };
                if n + 2 >= self.xy.len() {
                    return n;
                }
                self.xy[n] = [X + x * PITCH, Y + y * PITCH];
                n += 1;
                let next = self.next[e] as usize;
                self.next[e] = 0;
                if next == start || next == 0 {
                    break;
                }
                e = next;
            }
            self.xy[n] = [f32::NAN, 0.];
            n += 1;
        }
        n
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rounded_union_is_one_closed_loop() {
        FIELD.with(|f| unsafe {
            let g = &mut *f.get();
            g.bones[0] = [0., 0., 18., 18., -12., 9., 4.];
            g.bones[1] = [18., -12., 9., 17., 17., 5., 4.];
            let n = g.trace(2);
            assert!(n > 50);
            assert_eq!(g.xy[..n].iter().filter(|p| p[0].is_nan()).count(), 1);
            assert!(g.xy[..n - 1].iter().flatten().all(|f| f.is_finite()));
        })
    }
}
