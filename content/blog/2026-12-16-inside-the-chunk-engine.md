+++
title = "Inside the chunk engine: 3x3 regions and lock-free workers"
date = 2026-12-16T18:00:00Z
description = "How RustMC splits Overworld generation into four lock-free stages so every CPU core stays busy and chunk request order never changes the terrain."

[extra]
tags = ["architecture", "worldgen"]
cover = "views/forest.webp"
cover_alt = "Oak and birch trees on green hills beside a wide blue river with a wooded island."
cover_caption = "An Overworld river and forest built by RustMC's chunk engine, seen in the official Java 26.3 client."
+++

Terrain generation is one of the heaviest jobs a Minecraft server does. When a
player joins a new world or flies quickly across unexplored ground, the server
has to build hundreds of 16x384x16 columns of blocks, place trees and ores that
spill across chunk borders, flood sky and block light, and compress network
packets — all without stalling the 20 TPS game loop.

RustMC's chunk engine (`crates/rustmc-server/src/worldgen/`) solves this by
breaking each chunk into four stages and never letting one worker wait on
another.

## The four stages of a chunk

Every chunk moves through the same four stages:

```text
1. Terrain(c)   pure function of seed and (x, z)
2. Decorate(c)  reads 3x3 terrain around c  -> writes 9 small write lists
3. Finish(c)    terrain(c) + writes from the 9 decorations around c
4. Light/Send   floods light over 3x3 finished chunks -> encodes one packet
```

1. **Terrain** computes biomes, density, caves, aquifers and surface blocks for
   one chunk from the seed and coordinates alone. Because it needs nothing from
   neighbouring chunks, every core can build terrain chunks in parallel.
2. **3x3 Decorate** places ores, trees and plants. Features cross chunk borders,
   so this stage reads the undecorated 3x3 terrain centred on the chunk and
   records every changed block into nine small write lists (one for each chunk
   in the 3x3 region).
3. **Finish** takes a chunk's own terrain and merges the recorded writes from
   the nine decorations that can reach it.
4. **Light & Send** propagates sky and block light across the 3x3 finished
   chunks and encodes the finished `Level Chunk With Light` packet.

## Why 3x3 regions avoid locks and order bugs

If decoration mutated neighbouring chunks directly, two adjacent chunks could
not safely decorate at the same time without locking — and which chunk ran
first would change what the other saw.

Recording writes against undecorated 3x3 terrain avoids both problems:

- **No waiting on neighbours' decoration:** a chunk only needs the 3x3 base
  terrain, never another chunk's finished decoration.
- **No repeated work:** every chunk is decorated exactly once.
- **Order independence:** whether you approach a forest from the north or the
  south, the same nine write lists merge into the same finished chunk (when two
  neighbouring features overlap, a fixed merge rule decides: logs win, then the
  chunk's own blocks).

## How the worker pool stays busy

A worker thread sitting blocked on a neighbour is a wasted core. In RustMC,
`Schedule` tracks each `(chunk, stage)` as its own task with explicit
dependencies. A task only enters the ready queue once all of its inputs exist,
so worker threads across all cores always pick up work they can finish
immediately.

A few extra details keep memory and latency predictable:

- **Neighbour cache:** up to `1,024` finished intermediate pieces are kept in
  memory for neighbouring chunks that are about to be requested.
- **Cancellation:** if a player flies past an area, chunks nobody views anymore
  are cancelled along with any earlier stages only those chunks needed.
- **Compact storage to the wire:** blocks stay as flat protocol-state IDs from
  the first noise sample straight into the encoded packet, and chunk sections
  that hold a single state (open air or solid stone) store one value instead of
  `4,096` blocks.
- **Shared packets:** once a column is encoded, the `Arc<Packet>` is shared
  across every player in view until a block edit invalidates it.
- **Non-blocking game loop:** one thread owns the live world state at 20 TPS
  without world locks; each player connection runs its own reader and writer
  threads for TCP framing, encryption and fast zlib compression.

## Measured engine speed

On a 13th Gen Intel Core i7-13650HX laptop (6 performance cores, 8 efficiency
cores, 20 threads), seed `2026`, `terrain = "vanilla"`, measuring from request
to the last encoded packet (including terrain, decoration, light, encoding and
the three-chunk margin around the view):

| Profile | Workers | Chunks | Chunks per second |
| --- | ---: | ---: | ---: |
| Low-power (turbo off, max 2.6 GHz) | 1 | 2,401 | 223 |
| Low-power (turbo off, max 2.6 GHz) | 20 | 625 | 2,030 to 2,077 |
| Low-power (turbo off, max 2.6 GHz) | 20 | 2,401 | 2,566 to 2,582 |
| Performance burst (turbo on) | 1 | 169 | 245 to 249 |
| Performance burst (turbo on) | 20 | 625 | 3,537 to 3,599 |
| Performance burst (turbo on) | 20 | 2,401 | 3,734 to 4,448 |

For comparison, the older generator this replaced reached `115` chunks per
second on 16 workers in the same low-power profile — without trees or light.

The burst runs finish in under a second and pushed the laptop CPU to 97 °C, so
they show burst capacity rather than a rate held for minutes. Structures,
desert wells, fossils and block entities (such as chest loot and spawners) are
not generated yet. Full hardware notes are in [BENCHMARKS.md](@/docs/benchmarks.md).
