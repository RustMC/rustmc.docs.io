//! Lights and meshes the block world shown on the website.
//!
//! Why: the page draws 38 million blocks. Doing the light and the visible
//! faces in Rust (as WebAssembly, in a worker) takes well under a second and
//! keeps the page itself responsive.
//!
//! The browser calls the functions in [`exports`]; everything else is plain
//! Rust and also runs natively for the Blender renders and the tests.

pub mod exports;
pub mod light;
pub mod mesh;

/// What a block looks like; matches the shapes in `pipeline/textures.py`.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Shape {
    #[default]
    Air,
    Cube,
    Leaf,
    Cross,
    Flat,
    Water,
    Lava,
    WaterPlant,
}

impl Shape {
    fn from_byte(byte: u8) -> Self {
        match byte {
            1 => Self::Cube,
            2 => Self::Leaf,
            3 => Self::Cross,
            4 => Self::Flat,
            5 => Self::Water,
            6 => Self::Lava,
            7 => Self::WaterPlant,
            _ => Self::Air,
        }
    }
}

#[derive(Clone, Copy, Default, Debug)]
pub struct Block {
    pub shape: Shape,
    /// Texture layers of the top, the sides and the bottom.
    pub faces: [u8; 3],
    pub light: u8,
    pub tint: bool,
}

/// Bytes per block in the table the page sends: shape, three layers, light, tint.
pub const BLOCK_BYTES: usize = 6;

/// Most chunks in a row: a vertex has five bits for each half of its chunk's number.
const MOST_CHUNKS: usize = 32;

/// A box of blocks with its light and what can be seen of it.
pub struct World {
    pub sx: usize,
    pub sz: usize,
    pub sy: usize,
    pub blocks: Vec<u8>,
    /// Sky light in the high four bits, block light in the low four.
    pub light: Vec<u8>,
    /// One bit per cell that is open to the outside within a few dozen steps.
    pub seen: Vec<u64>,
    pub table: Vec<Block>,
}

impl World {
    /// Takes blocks ordered by y, then z, then x. `None` if sizes disagree.
    pub fn new(sx: usize, sz: usize, sy: usize, blocks: Vec<u8>, table: &[u8]) -> Option<Self> {
        let cells = sx.checked_mul(sz)?.checked_mul(sy)?;
        if blocks.len() != cells
            || cells == 0
            || !sx.is_multiple_of(16)
            || !sz.is_multiple_of(16)
            || sy > 255
            || sx.max(sz) > MOST_CHUNKS * 16
        {
            return None;
        }
        let mut parsed: Vec<Block> = table
            .as_chunks::<BLOCK_BYTES>()
            .0
            .iter()
            .map(|b| Block {
                shape: Shape::from_byte(b[0]),
                faces: [b[1], b[2], b[3]],
                light: b[4].min(15),
                tint: b[5] != 0,
            })
            .collect();
        // Every possible byte has an entry, so a lookup cannot go out of range.
        parsed.resize(256, Block::default());
        let mut world = Self {
            sx,
            sz,
            sy,
            blocks,
            light: vec![0; cells],
            seen: vec![0; cells.div_ceil(64)],
            table: parsed,
        };
        world.light_all();
        world.look_everywhere();
        Some(world)
    }

    pub fn at(&self, x: usize, y: usize, z: usize) -> usize {
        (y * self.sz + z) * self.sx + x
    }

    pub fn inside(&self, x: i32, y: i32, z: i32) -> Option<usize> {
        let inside = x >= 0
            && y >= 0
            && z >= 0
            && (x as usize) < self.sx
            && (y as usize) < self.sy
            && (z as usize) < self.sz;
        inside.then(|| self.at(x as usize, y as usize, z as usize))
    }

    pub fn block(&self, cell: usize) -> Block {
        self.table[self.blocks[cell] as usize]
    }

    pub fn shape(&self, cell: usize) -> Shape {
        self.block(cell).shape
    }

    /// Whether the block hides the faces behind it.
    pub fn hides(&self, cell: usize) -> bool {
        matches!(self.shape(cell), Shape::Cube | Shape::Leaf)
    }

    pub fn is_seen(&self, cell: usize) -> bool {
        self.seen[cell / 64] >> (cell % 64) & 1 == 1
    }

    pub fn see(&mut self, cell: usize) {
        self.seen[cell / 64] |= 1 << (cell % 64);
    }

    /// The up to six neighbours of a cell.
    pub fn around(&self, cell: usize) -> impl Iterator<Item = usize> {
        let layer = self.sx * self.sz;
        let (x, z, y) = (cell % self.sx, cell / self.sx % self.sz, cell / layer);
        let (sx, sz, sy) = (self.sx, self.sz, self.sy);
        [
            (x > 0).then(|| cell - 1),
            (x + 1 < sx).then(|| cell + 1),
            (z > 0).then(|| cell - sx),
            (z + 1 < sz).then(|| cell + sx),
            (y > 0).then(|| cell - layer),
            (y + 1 < sy).then(|| cell + layer),
        ]
        .into_iter()
        .flatten()
    }

    pub fn chunk_of(&self, cell: usize) -> usize {
        cell / self.sx % self.sz / 16 * (self.sx / 16) + cell % self.sx / 16
    }
}
