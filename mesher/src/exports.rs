//! The functions the browser calls.
//!
//! Data moves through two buffers: the page fills `input` before a call, and
//! reads `output` after it. Worlds live in numbered slots, so the page can
//! hold the big world and the small one of the chunk stages side by side.

use std::sync::Mutex;

use crate::mesh::Meshes;
use crate::World;

const SLOTS: usize = 20;

struct State {
    input: Vec<u8>,
    table: Vec<u8>,
    worlds: [Option<World>; SLOTS],
    meshes: Meshes,
    chunks: Vec<u32>,
}

static STATE: Mutex<State> = Mutex::new(State {
    input: Vec::new(),
    table: Vec::new(),
    worlds: [const { None }; SLOTS],
    meshes: Meshes {
        solid: Vec::new(),
        cutout: Vec::new(),
        water: Vec::new(),
        deep: Vec::new(),
        cuts: [0; 7],
        spans: [[0; 2]; 4],
    },
    chunks: Vec::new(),
});

fn with<T>(run: impl FnOnce(&mut State) -> T) -> T {
    run(&mut STATE.lock().unwrap_or_else(|broken| broken.into_inner()))
}

/// Makes room for `size` bytes and returns where to write them.
#[no_mangle]
pub extern "C" fn input(size: usize) -> usize {
    with(|s| {
        s.input = vec![0; size];
        s.input.as_ptr() as usize
    })
}

/// Takes the input as the block table.
#[no_mangle]
pub extern "C" fn take_table() {
    with(|s| s.table = std::mem::take(&mut s.input));
}

/// Takes the input as the blocks of a world. Returns 1 if it was accepted.
#[no_mangle]
pub extern "C" fn take_world(slot: usize, sx: usize, sz: usize, sy: usize) -> u32 {
    with(|s| {
        let blocks = std::mem::take(&mut s.input);
        let world = World::new(sx, sz, sy, blocks, &s.table);
        let accepted = world.is_some();
        if let Some(place) = s.worlds.get_mut(slot) {
            *place = world;
        }
        accepted as u32
    })
}

/// Meshes a chunk; read the result with `mesh_at` and `mesh_len`.
#[no_mangle]
pub extern "C" fn mesh(slot: usize, chunk_x: usize, chunk_z: usize, bushy: u32) {
    with(|s| {
        s.meshes = match s.worlds.get(slot) {
            Some(Some(world)) => world.mesh(chunk_x, chunk_z, bushy != 0),
            _ => Meshes::default(),
        };
    });
}

fn part(s: &State, which: u32) -> &Vec<u32> {
    match which {
        0 => &s.meshes.solid,
        1 => &s.meshes.cutout,
        2 => &s.meshes.water,
        _ => &s.meshes.deep,
    }
}

#[no_mangle]
pub extern "C" fn mesh_at(which: u32) -> usize {
    with(|s| part(s, which).as_ptr() as usize)
}

/// Length in words.
#[no_mangle]
pub extern "C" fn mesh_len(which: u32) -> usize {
    with(|s| part(s, which).len())
}

/// Where direction group `index % 3` of the solid (0..3) or deep (3..6) mesh ends.
#[no_mangle]
pub extern "C" fn mesh_cut(index: usize) -> u32 {
    with(|s| s.meshes.cuts.get(index).copied().unwrap_or(0))
}

/// Lowest (`end` 0) or highest (`end` 1) row of a part of the last mesh.
#[no_mangle]
pub extern "C" fn mesh_span(which: usize, end: usize) -> u32 {
    with(|s| {
        let span = s.meshes.spans.get(which).and_then(|span| span.get(end));
        span.copied().unwrap_or(0)
    })
}

/// Puts `block` in the places of the input: x, y and z, two bytes each.
/// Returns how many chunks to mesh again; see `chunks_at`.
#[no_mangle]
pub extern "C" fn set_blocks(slot: usize, block: u32) -> usize {
    with(|s| {
        let input = std::mem::take(&mut s.input);
        let places: Vec<[u32; 3]> = input
            .as_chunks::<6>()
            .0
            .iter()
            .map(|p| [0, 2, 4].map(|i| u16::from_le_bytes([p[i], p[i + 1]]) as u32))
            .collect();
        s.chunks = match s.worlds.get_mut(slot) {
            Some(Some(world)) => world.set(&places, block as u8),
            _ => Vec::new(),
        };
        s.chunks.len()
    })
}

/// Shows the caves around a place. Returns how many chunks changed.
#[no_mangle]
pub extern "C" fn look_from(slot: usize, x: i32, y: i32, z: i32, steps: usize) -> usize {
    with(|s| {
        s.chunks = match s.worlds.get_mut(slot) {
            Some(Some(world)) => match world.inside(x, y, z) {
                Some(cell) => world.look_from(vec![cell as u32], steps),
                None => Vec::new(),
            },
            _ => Vec::new(),
        };
        s.chunks.len()
    })
}

#[no_mangle]
pub extern "C" fn chunks_at() -> usize {
    with(|s| s.chunks.as_ptr() as usize)
}
