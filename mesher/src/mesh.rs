//! Turns the visible faces of one chunk into packed vertices.
//!
//! A vertex is two `u32`s, decoded by `site/src/world/shaders.ts`:
//!
//! ```text
//! a: x 5 | z 5 | y 8 | normal 3 | occlusion 2 | corner 2 | kind 3
//! b: layer 8 | sky 6 | lamp 6 | tint 1 | water depth 5
//! ```
//!
//! Four vertices make a quad; the page shares one index buffer for all.

use crate::{Shape, World};

/// How the vertex shader places a quad.
#[derive(Clone, Copy)]
pub enum Kind {
    Cube = 0,
    CrossA = 1,
    CrossB = 2,
    Flat = 3,
    LeafA = 4,
    LeafB = 5,
    Lava = 6,
    WaterTop = 7,
}

const UPRIGHT: u32 = 6;
/// Layer of the black wall that closes a cave where the page stops looking.
const DARK: u8 = 255;

/// Faces of blocks below this row go into their own mesh, so the page can skip
/// the caves while nobody can see them. Row 104 is height 40 in the game.
const DEEP_ROWS: i32 = 104;

#[derive(Default)]
pub struct Meshes {
    /// Blocks from [`DEEP_ROWS`] up.
    pub solid: Vec<u32>,
    pub cutout: Vec<u32>,
    pub water: Vec<u32>,
    pub deep: Vec<u32>,
    /// Where the direction groups of [`ORDER`] end, for `solid` then `deep`;
    /// the last one is where the loose leaves begin in `cutout`.
    pub cuts: [u32; 7],
}

/// Direction, then the two directions that span the face, ordered so that
/// `u x v` points outwards.
const FACES: [([i32; 3], [i32; 3], [i32; 3]); 6] = [
    ([1, 0, 0], [0, 1, 0], [0, 0, 1]),
    ([-1, 0, 0], [0, 0, 1], [0, 1, 0]),
    ([0, 1, 0], [0, 0, 1], [1, 0, 0]),
    ([0, -1, 0], [1, 0, 0], [0, 0, 1]),
    ([0, 0, 1], [1, 0, 0], [0, 1, 0]),
    ([0, 0, -1], [0, 1, 0], [1, 0, 0]),
];
/// Faces are written west, then up and south, then east, then north and down.
/// Seen from one side, what is visible is then a single run of quads.
const ORDER: [&[usize]; 4] = [&[1], &[2, 4], &[0], &[5, 3]];
const CORNERS: [(i32, i32); 4] = [(0, 0), (1, 0), (1, 1), (0, 1)];

/// Everything a corner needs besides its place.
#[derive(Clone, Copy, PartialEq, Eq, Default)]
struct Corner {
    occlusion: u8,
    sky: u8,
    lamp: u8,
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct Face {
    layer: u8,
    tint: bool,
    kind: u8,
    corners: [Corner; 4],
}

fn add(a: [i32; 3], b: [i32; 3], times: i32) -> [i32; 3] {
    [
        a[0] + b[0] * times,
        a[1] + b[1] * times,
        a[2] + b[2] * times,
    ]
}

/// One corner in the 64 bits that the shader unpacks; one argument per field.
#[allow(clippy::too_many_arguments)]
fn pack(
    at: [i32; 3],
    normal: u32,
    corner: u32,
    kind: u32,
    look: Corner,
    layer: u8,
    tint: bool,
    depth: u8,
) -> [u32; 2] {
    [
        at[0] as u32
            | (at[2] as u32) << 5
            | (at[1] as u32) << 10
            | normal << 18
            | (look.occlusion as u32) << 21
            | corner << 23
            | kind << 25,
        layer as u32
            | (look.sky as u32) << 8
            | (look.lamp as u32) << 14
            | (tint as u32) << 20
            | (depth.min(31) as u32) << 21,
    ]
}

impl World {
    /// Light of a cell, or open daylight outside the world.
    fn light_at(&self, p: [i32; 3]) -> Option<(u8, u8)> {
        match self.inside(p[0], p[1], p[2]) {
            Some(cell) if self.hides(cell) => None,
            Some(cell) => Some((self.light[cell] >> 4, self.light[cell] & 15)),
            None => Some((15, 0)),
        }
    }

    /// Occlusion and smoothed light at the four corners of a face.
    fn corners(&self, cell: [i32; 3], face: usize) -> [Corner; 4] {
        let (out, u, v) = FACES[face];
        let front = add(cell, out, 1);
        let middle = self.light_at(front).unwrap_or((0, 0));
        CORNERS.map(|(cu, cv)| {
            let (du, dv) = (cu * 2 - 1, cv * 2 - 1);
            let one = self.light_at(add(front, u, du));
            let two = self.light_at(add(front, v, dv));
            let both = if one.is_none() && two.is_none() {
                None
            } else {
                self.light_at(add(add(front, u, du), v, dv))
            };
            let blocked = one.is_none() as u8 + two.is_none() as u8 + both.is_none() as u8;
            let (mut sky, mut lamp, mut count) = (middle.0 as u32, middle.1 as u32, 1);
            for (s, l) in [one, two, both].into_iter().flatten() {
                sky += s as u32;
                lamp += l as u32;
                count += 1;
            }
            Corner {
                occlusion: 3 - blocked,
                sky: (sky * 4 / count) as u8,
                lamp: (lamp * 4 / count) as u8,
            }
        })
    }

    fn face(&self, at: [i32; 3], face: usize) -> Option<Face> {
        let cell = self.inside(at[0], at[1], at[2])?;
        let mut block = self.block(cell);
        let kind = match block.shape {
            Shape::Cube | Shape::Leaf => Kind::Cube,
            Shape::Lava => Kind::Lava,
            _ if self.is_seen(cell) => return None,
            _ => {
                block.faces = [DARK; 3];
                Kind::Cube
            }
        };
        let front = add(at, FACES[face].0, 1);
        let next = self.inside(front[0], front[1], front[2]);
        if next.is_none() && block.faces[0] == DARK {
            return None;
        }
        if let Some(next) = next {
            if self.hides(next)
                || !self.is_seen(next)
                || (block.shape == Shape::Lava && self.shape(next) == Shape::Lava)
            {
                return None;
            }
        }
        Some(Face {
            layer: block.faces[match face {
                2 => 0,
                3 => 2,
                _ => 1,
            }],
            tint: block.tint,
            kind: kind as u8,
            corners: self.corners(at, face),
        })
    }

    /// Meshes one chunk. `bushy` adds loose leaves around the tree crowns.
    pub fn mesh(&self, chunk_x: usize, chunk_z: usize, bushy: bool) -> Meshes {
        let mut out = Meshes::default();
        if chunk_x * 16 >= self.sx || chunk_z * 16 >= self.sz {
            return out;
        }
        let origin = [chunk_x as i32 * 16, 0, chunk_z as i32 * 16];
        let split = DEEP_ROWS.min(self.sy as i32);
        let upper = [origin[0], split, origin[2]];
        for (group, faces) in ORDER.iter().enumerate() {
            for &face in *faces {
                self.flat_faces(&mut out.deep, origin, [16, split, 16], face);
                self.flat_faces(
                    &mut out.solid,
                    upper,
                    [16, self.sy as i32 - split, 16],
                    face,
                );
            }
            if group < 3 {
                out.cuts[group] = out.solid.len() as u32;
                out.cuts[group + 3] = out.deep.len() as u32;
            }
        }
        self.plants(&mut out.cutout, origin, false);
        out.cuts[6] = out.cutout.len() as u32;
        if bushy {
            self.plants(&mut out.cutout, origin, true);
        }
        self.water(&mut out.water, origin);
        out
    }

    /// All faces in one direction; equal neighbours become one quad.
    fn flat_faces(&self, out: &mut Vec<u32>, origin: [i32; 3], size: [i32; 3], face: usize) {
        let (normal, u, v) = FACES[face];
        let axis = |d: [i32; 3]| d.iter().position(|&n| n != 0).unwrap_or(0);
        let (nu, nv) = (size[axis(u)] as usize, size[axis(v)] as usize);
        let mut mask: Vec<Option<Face>> = vec![None; nu * nv];
        for slice in 0..size[axis(normal)] {
            let mut any = false;
            for b in 0..nv {
                for a in 0..nu {
                    let mut at = origin;
                    at[axis(normal)] += slice;
                    at[axis(u)] += a as i32;
                    at[axis(v)] += b as i32;
                    let found = self.face(at, face);
                    any |= found.is_some();
                    mask[b * nu + a] = found;
                }
            }
            if !any {
                continue;
            }
            for b in 0..nv {
                let mut a = 0;
                while a < nu {
                    let Some(look) = mask[b * nu + a] else {
                        a += 1;
                        continue;
                    };
                    let even = look.corners.iter().all(|&c| c == look.corners[0]);
                    let (mut w, mut h) = (1, 1);
                    if even {
                        while a + w < nu && mask[b * nu + a + w] == Some(look) {
                            w += 1;
                        }
                        while b + h < nv && (a..a + w).all(|i| mask[(b + h) * nu + i] == Some(look))
                        {
                            h += 1;
                        }
                    }
                    for row in b..b + h {
                        mask[row * nu + a..row * nu + a + w].fill(None);
                    }
                    // Places are relative to the chunk, but count from the bottom.
                    let mut at = [0, origin[1], 0];
                    at[axis(normal)] += slice + face.is_multiple_of(2) as i32;
                    at[axis(u)] += a as i32;
                    at[axis(v)] += b as i32;
                    let quad: [[u32; 2]; 4] = std::array::from_fn(|i| {
                        let (cu, cv) = CORNERS[i];
                        let place = add(add(at, u, cu * w as i32), v, cv * h as i32);
                        pack(
                            place,
                            face as u32,
                            i as u32,
                            look.kind as u32,
                            look.corners[i],
                            look.layer,
                            look.tint,
                            0,
                        )
                    });
                    // Cut the quad along the diagonal that keeps shading even.
                    let c = look
                        .corners
                        .map(|c| c.occlusion as i32 * 21 + c.sky as i32 + c.lamp as i32);
                    let turn = (c[0] + c[2] < c[1] + c[3]) as usize;
                    for i in 0..4 {
                        out.extend(quad[(i + turn) % 4]);
                    }
                    a += w;
                }
            }
        }
    }

    /// Adds the plants, or with `leaves` only the loose leaves of the trees.
    fn plants(&self, out: &mut Vec<u32>, origin: [i32; 3], leaves: bool) {
        for y in 0..self.sy {
            for z in 0..16 {
                for x in 0..16 {
                    let cell = self.at(origin[0] as usize + x, y, origin[2] as usize + z);
                    let block = self.block(cell);
                    let kinds = match block.shape {
                        Shape::Cross | Shape::WaterPlant if !leaves => [Kind::CrossA, Kind::CrossB],
                        Shape::Flat if !leaves => [Kind::Flat, Kind::Flat],
                        Shape::Leaf if leaves => [Kind::LeafA, Kind::LeafB],
                        _ => continue,
                    };
                    let (mut sky, mut lamp) = (self.light[cell] >> 4, self.light[cell] & 15);
                    if block.shape == Shape::Leaf {
                        let mut open = false;
                        for next in self.around(cell) {
                            if !self.hides(next) && self.is_seen(next) {
                                open = true;
                                sky = sky.max(self.light[next] >> 4);
                                lamp = lamp.max(self.light[next] & 15);
                            }
                        }
                        if !open {
                            continue;
                        }
                    } else if !self.is_seen(cell) {
                        continue;
                    }
                    let look = Corner {
                        occlusion: 3,
                        sky: sky * 4,
                        lamp: lamp * 4,
                    };
                    let at = [x as i32, y as i32, z as i32];
                    let count = if block.shape == Shape::Flat { 1 } else { 2 };
                    for kind in &kinds[..count] {
                        for corner in 0..4 {
                            // The loose leaves use the side layer, which has holes.
                            out.extend(pack(
                                at,
                                UPRIGHT,
                                corner,
                                *kind as u32,
                                look,
                                block.faces[1],
                                block.tint,
                                0,
                            ));
                        }
                    }
                }
            }
        }
    }

    fn is_water(&self, cell: usize) -> bool {
        matches!(self.shape(cell), Shape::Water | Shape::WaterPlant)
    }

    /// Water blocks from this cell down.
    fn water_depth(&self, x: i32, y: i32, z: i32) -> u8 {
        (0..31)
            .take_while(|&d| self.inside(x, y - d, z).is_some_and(|c| self.is_water(c)))
            .count() as u8
    }

    fn water(&self, out: &mut Vec<u32>, origin: [i32; 3]) {
        for y in 0..self.sy as i32 {
            for z in 0..16 {
                for x in 0..16 {
                    let at = [origin[0] + x, y, origin[2] + z];
                    let cell = self.at(at[0] as usize, y as usize, at[2] as usize);
                    if !self.is_water(cell) {
                        continue;
                    }
                    let covered = self
                        .inside(at[0], y + 1, at[2])
                        .is_some_and(|c| self.is_water(c));
                    for (face, (normal, u, v)) in FACES.iter().enumerate() {
                        let front = add(at, *normal, 1);
                        let open = match self.inside(front[0], front[1], front[2]) {
                            Some(next) => {
                                !self.is_water(next) && !self.hides(next) && self.is_seen(next)
                            }
                            None => face != 3,
                        };
                        if !open {
                            continue;
                        }
                        let corners = self.corners(at, face);
                        let base = add([x, y, z], *normal, face.is_multiple_of(2) as i32);
                        for (i, (cu, cv)) in CORNERS.iter().enumerate() {
                            let place = add(add(base, *u, *cu), *v, *cv);
                            let depth = if face == 2 {
                                // Average over the four columns that meet here.
                                let (px, pz) = (origin[0] + place[0], origin[2] + place[2]);
                                let sum: u32 = [(0, 0), (1, 0), (0, 1), (1, 1)]
                                    .iter()
                                    .map(|(a, b)| {
                                        let (cx, cz) = (
                                            (px - a).clamp(0, self.sx as i32 - 1),
                                            (pz - b).clamp(0, self.sz as i32 - 1),
                                        );
                                        self.water_depth(cx, y, cz) as u32
                                    })
                                    .sum();
                                (sum / 4) as u8
                            } else {
                                0
                            };
                            // The surface sits a little below the block's top.
                            let lowered = !covered && place[1] > y;
                            let kind = if lowered { Kind::WaterTop } else { Kind::Cube };
                            out.extend(pack(
                                place,
                                face as u32,
                                i as u32,
                                kind as u32,
                                corners[i],
                                self.block(cell).faces[0],
                                false,
                                depth,
                            ));
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::{World, BLOCK_BYTES};

    /// Air, stone, water, a lamp.
    const TABLE: [u8; 4 * BLOCK_BYTES] = [
        0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 5, 2, 2, 2, 0, 0, 1, 3, 3, 3, 15, 0,
    ];

    fn world(fill: impl Fn(usize, usize, usize) -> u8) -> World {
        let mut blocks = Vec::new();
        for y in 0..16 {
            for z in 0..16 {
                for x in 0..16 {
                    blocks.push(fill(x, y, z));
                }
            }
        }
        World::new(16, 16, 16, blocks, &TABLE).expect("sizes match")
    }

    #[test]
    fn a_flat_floor_becomes_one_quad_per_side() {
        let mesh = world(|_, y, _| (y < 4) as u8).mesh(0, 0, true);
        // Top, bottom and four sides; eight words per quad.
        assert_eq!(mesh.deep.len(), 6 * 8);
        assert!(mesh.water.is_empty());
    }

    #[test]
    fn a_closed_cave_is_dark_and_not_drawn() {
        let w = world(|x, y, z| !(x == 8 && y == 8 && z == 8) as u8);
        assert_eq!(w.light[w.at(8, 8, 8)], 0);
        assert_eq!(w.mesh(0, 0, true).deep.len(), 6 * 8);
    }

    #[test]
    fn digging_down_lets_the_light_in_and_filling_up_shuts_it_out() {
        let mut w = world(|_, y, _| (y < 10) as u8);
        assert_eq!(w.set(8, 9, 8, 0), vec![0]);
        assert_eq!(w.light[w.at(8, 9, 8)] >> 4, 15);
        w.set(8, 9, 8, 1);
        assert_eq!(w.light[w.at(8, 9, 8)] >> 4, 0);
    }

    #[test]
    fn a_lamp_loses_one_level_per_block() {
        let mut w =
            world(|x, y, z| (x == 0 || y == 0 || z == 0 || x == 15 || y == 15 || z == 15) as u8);
        w.set(4, 4, 4, 3);
        assert_eq!(w.light[w.at(5, 4, 4)] & 15, 14);
        assert_eq!(w.light[w.at(8, 4, 4)] & 15, 11);
        w.set(4, 4, 4, 0);
        assert_eq!(w.light[w.at(5, 4, 4)] & 15, 0);
    }

    #[test]
    fn wrong_sizes_are_refused() {
        assert!(World::new(16, 16, 16, vec![0; 5], &TABLE).is_none());
        assert!(World::new(15, 16, 16, vec![0; 15 * 256], &TABLE).is_none());
    }

    #[test]
    fn a_change_outside_the_world_does_nothing() {
        assert!(world(|_, _, _| 0).set(99, 3, 3, 1).is_empty());
    }
}
