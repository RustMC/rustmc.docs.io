//! Sky light, block light, and which caves can be seen from outside.
//!
//! Light spreads one level per block, like in the game. The sides of the
//! world are open: daylight enters caves where the world was cut.

use crate::{Shape, World};

const FULL: u8 = 15;
/// How far into a cave the page can look from an opening.
const LOOK_STEPS: usize = 34;

impl World {
    fn passes(&self, cell: usize) -> bool {
        self.shape(cell) != Shape::Cube
    }

    /// Light lost when it enters this cell.
    fn cost(&self, cell: usize) -> u8 {
        match self.shape(cell) {
            Shape::Water | Shape::WaterPlant | Shape::Leaf => 2,
            _ => 1,
        }
    }

    fn sky(&self, cell: usize) -> u8 {
        self.light[cell] >> 4
    }

    pub fn light_all(&mut self) {
        self.light_box(0, self.sx, 0, self.sz);
    }

    /// Lights the columns of a box again, taking in light from around it.
    pub fn light_box(&mut self, x0: usize, x1: usize, z0: usize, z1: usize) {
        let layer = self.sx * self.sz;
        let mut sky: [Vec<u32>; 16] = Default::default();
        let mut lamp: [Vec<u32>; 16] = Default::default();
        for y in 0..self.sy {
            for z in z0..z1 {
                let row = self.at(0, y, z);
                self.light[row + x0..row + x1].fill(0);
            }
        }
        for z in z0..z1 {
            for x in x0..x1 {
                let edge = x == 0 || z == 0 || x + 1 == self.sx || z + 1 == self.sz;
                let mut level = FULL;
                for y in (0..self.sy).rev() {
                    let cell = self.at(x, y, z);
                    let glow = self.block(cell).light;
                    if glow > 0 {
                        self.light[cell] |= glow;
                        lamp[glow as usize].push(cell as u32);
                    }
                    if !self.passes(cell) {
                        level = 0;
                        continue;
                    }
                    if edge {
                        level = FULL;
                    } else if self.cost(cell) > 1 {
                        level = level.saturating_sub(1);
                    }
                    self.light[cell] |= level << 4;
                }
            }
        }
        // Only cells next to darker ones can spread anything.
        for z in z0.saturating_sub(1)..(z1 + 1).min(self.sz) {
            for x in x0.saturating_sub(1)..(x1 + 1).min(self.sx) {
                let border = x < x0 || x >= x1 || z < z0 || z >= z1;
                for y in 0..self.sy {
                    let cell = self.at(x, y, z);
                    let level = self.sky(cell);
                    if border && self.light[cell] & 15 > 1 {
                        lamp[(self.light[cell] & 15) as usize].push(cell as u32);
                    }
                    if level < 2 {
                        continue;
                    }
                    let darker = |other: usize| self.sky(other) + 1 < level && self.passes(other);
                    if (x > 0 && darker(cell - 1))
                        || (x + 1 < self.sx && darker(cell + 1))
                        || (z > 0 && darker(cell - self.sx))
                        || (z + 1 < self.sz && darker(cell + self.sx))
                        || (y > 0 && darker(cell - layer))
                        || (y + 1 < self.sy && darker(cell + layer))
                    {
                        sky[level as usize].push(cell as u32);
                    }
                }
            }
        }
        self.spread(sky, 4);
        self.spread(lamp, 0);
    }

    /// Floods light from the brightest level down; `shift` picks the half byte.
    fn spread(&mut self, mut levels: [Vec<u32>; 16], shift: u8) {
        for level in (2..=FULL).rev() {
            let cells = std::mem::take(&mut levels[level as usize]);
            for cell in cells {
                let cell = cell as usize;
                if self.light[cell] >> shift & 15 != level {
                    continue;
                }
                for next in self.around(cell) {
                    if !self.passes(next) {
                        continue;
                    }
                    let reach = level.saturating_sub(self.cost(next));
                    if reach > self.light[next] >> shift & 15 {
                        self.light[next] = self.light[next] & !(15 << shift) | reach << shift;
                        if reach > 1 {
                            levels[reach as usize].push(next as u32);
                        }
                    }
                }
            }
        }
    }

    /// Marks everything open to the sky or the cut sides, and the caves
    /// within [`LOOK_STEPS`] of it.
    pub fn look_everywhere(&mut self) {
        let mut front = Vec::new();
        for cell in 0..self.blocks.len() {
            if self.sky(cell) > 0 {
                self.see(cell);
                if self.sky(cell) <= 2 {
                    front.push(cell as u32);
                }
            }
        }
        self.look(front, LOOK_STEPS);
    }

    fn look(&mut self, mut front: Vec<u32>, steps: usize) {
        for _ in 0..steps {
            let mut next = Vec::new();
            for cell in front {
                for other in self.around(cell as usize) {
                    if !self.is_seen(other) && self.passes(other) {
                        self.see(other);
                        next.push(other as u32);
                    }
                }
            }
            front = next;
        }
    }

    /// Opens up the caves around some cells. Returns the chunks that changed.
    pub fn look_from(&mut self, mut front: Vec<u32>, steps: usize) -> Vec<u32> {
        let mut visited = vec![0u64; self.seen.len()];
        let mut changed = vec![false; self.sx / 16 * (self.sz / 16)];
        for _ in 0..steps {
            let mut next = Vec::new();
            for at in front {
                for other in self.around(at as usize) {
                    if visited[other / 64] >> (other % 64) & 1 == 1 || !self.passes(other) {
                        continue;
                    }
                    visited[other / 64] |= 1 << (other % 64);
                    if !self.is_seen(other) {
                        self.see(other);
                        // Faces on a chunk border belong to the chunk behind it.
                        changed[self.chunk_of(other)] = true;
                        for side in self.around(other) {
                            changed[self.chunk_of(side)] = true;
                        }
                    }
                    next.push(other as u32);
                }
            }
            front = next;
        }
        (0..changed.len() as u32)
            .filter(|&chunk| changed[chunk as usize])
            .collect()
    }

    /// Puts one kind of block in some places. Returns the chunks to mesh again,
    /// nearest to the first place first.
    ///
    /// Why all at once: an explosion changes hundreds of blocks, and lighting the
    /// same surroundings again for each of them took seconds.
    pub fn set(&mut self, places: &[[u32; 3]], block: u8) -> Vec<u32> {
        let cells: Vec<usize> = places
            .iter()
            .filter_map(|p| self.inside(p[0] as i32, p[1] as i32, p[2] as i32))
            .collect();
        let Some(&first) = cells.first() else {
            return Vec::new();
        };
        let place = |cell: usize| (cell % self.sx, cell / self.sx % self.sz);
        let (mut x0, mut z0) = place(first);
        let (mut x1, mut z1) = (x0, z0);
        for (x, z) in cells.iter().map(|&c| place(c)) {
            (x0, x1) = (x0.min(x), x1.max(x));
            (z0, z1) = (z0.min(z), z1.max(z));
        }
        let reach = FULL as usize;
        (x0, z0) = (x0.saturating_sub(reach), z0.saturating_sub(reach));
        x1 = (x1 + reach + 1).min(self.sx);
        z1 = (z1 + reach + 1).min(self.sz);
        for &cell in &cells {
            self.blocks[cell] = block;
        }
        let width = self.sx / 16;
        let mut changed = vec![false; width * (self.sz / 16)];
        let box_cells: Vec<usize> = self.columns(x0, x1, z0, z1).collect();
        let before: Vec<u8> = box_cells.iter().map(|&c| self.light[c]).collect();
        self.light_box(x0, x1, z0, z1);
        for (cell, old) in box_cells.into_iter().zip(before) {
            if self.light[cell] != old {
                changed[self.chunk_of(cell)] = true;
            }
        }
        for &cell in &cells {
            if self.passes(cell) {
                self.see(cell);
            }
            changed[self.chunk_of(cell)] = true;
            for side in self.around(cell) {
                changed[self.chunk_of(side)] = true;
            }
        }
        let near = self.chunk_of(first);
        for chunk in self.look_from(cells.iter().map(|&c| c as u32).collect(), LOOK_STEPS) {
            changed[chunk as usize] = true;
        }
        let mut list: Vec<u32> = (0..changed.len() as u32)
            .filter(|&c| changed[c as usize])
            .collect();
        list.sort_by_key(|&c| {
            let (dx, dz) = (c as usize % width, c as usize / width);
            dx.abs_diff(near % width) + dz.abs_diff(near / width)
        });
        list
    }

    fn columns(&self, x0: usize, x1: usize, z0: usize, z1: usize) -> impl Iterator<Item = usize> {
        let (sx, sz, sy) = (self.sx, self.sz, self.sy);
        (0..sy).flat_map(move |y| {
            (z0..z1).flat_map(move |z| (x0..x1).map(move |x| (y * sz + z) * sx + x))
        })
    }
}
