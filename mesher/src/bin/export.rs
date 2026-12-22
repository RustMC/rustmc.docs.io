//! Writes every chunk's vertices to one file for the Blender renders.
//!
//! ```text
//! export BLOCKS TABLE SX SZ SY OUT
//! ```
//!
//! OUT holds, per chunk and part: chunk x, chunk z, part, word count, words.

use std::io::Write;

use world_mesher::World;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [blocks, table, sx, sz, sy, out] = args.as_slice() else {
        return Err("usage: export BLOCKS TABLE SX SZ SY OUT".into());
    };
    let (sx, sz, sy) = (
        sx.parse::<usize>()?,
        sz.parse::<usize>()?,
        sy.parse::<usize>()?,
    );
    let start = std::time::Instant::now();
    let world = World::new(sx, sz, sy, std::fs::read(blocks)?, &std::fs::read(table)?)
        .ok_or("the sizes do not match the file")?;
    let lit = start.elapsed();
    let mut file = std::io::BufWriter::new(std::fs::File::create(out)?);
    let mut quads = [0usize; 4];
    for z in 0..sz / 16 {
        for x in 0..sx / 16 {
            let mesh = world.mesh(x, z, true);
            for (part, words) in [&mesh.solid, &mesh.cutout, &mesh.water, &mesh.deep]
                .into_iter()
                .enumerate()
            {
                quads[part] += words.len() / 8;
                for word in [x as u32, z as u32, part as u32, words.len() as u32]
                    .iter()
                    .chain(words)
                {
                    file.write_all(&word.to_le_bytes())?;
                }
            }
        }
    }
    println!(
        "light {lit:?}, all {:?}, quads solid/cutout/water/deep {quads:?}",
        start.elapsed()
    );
    Ok(())
}
