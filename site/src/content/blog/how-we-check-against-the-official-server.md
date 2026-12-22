---
title: "How we check against the official server"
date: "2026-12-17T12:00:00+00:00"
description: "We run the official Minecraft server and RustMC with the same input and compare what comes out — blocks, biomes, inventory slots, player saves, drops, death and protocol packets."
tags: ["parity", "testing"]
---


RustMC is written from scratch. It uses no code from Mojang and no code from
other Minecraft servers. That leaves a practical question: how do we know a
feature actually behaves like the official Java Edition 26.3 server?

The rule is simple: we run the official 26.3 server and RustMC, give both the
same input, and compare what comes out. A feature is only marked as matching
when a measured number backs it. Anything without a recorded comparison stays
"not started" in the [parity table](../../docs/parity/), no matter how much code
already exists.

## 1. Worlds: block by block and biome by biome

To check terrain generation, the official 26.3 server generated two Overworld
saves locally for seeds `2026` and `12345` with structures turned off. RustMC
generated the same 324 chunks for each seed, and the test
`official_worlds_have_the_same_blocks` compared every block in those finished
chunks.

| Seed | Chunks | Blocks compared | Equal blocks | Equal biome cells (of 55,296) |
| --- | ---: | ---: | ---: | ---: |
| 2026 | 324 | 11,513,855 | 98.505% | 99.996% |
| 12345 | 324 | 10,903,944 | 97.952% | 100% |

Comparing real finished chunks caught two subtle rules that are easy to get
wrong from reading summaries alone:

- Surface rules and the biome filter of decorations use the biome **after the
  per-block blur**, not the raw 4x4x4 biome cell.
- Everything except `#minecraft:uncarvable` is open to carvers.

We also check the internal math in two other ways:

- **Density and fluids:** `density_and_fluids_match_the_reference` compares the
  fast chunk engine against RustMC's older block-by-block reference generator.
  Of `38,016` sampled positions, `0` differ.
- **Biome placement table:** The official 26.3 data generator outputs
  `reports/biome_parameters/minecraft/overworld.json`. All `7,594` entries were
  checked against our earlier reference table — same order, same biomes, and
  every parameter equal after multiplying by `10,000` and rounding — so the
  server now reads the official report directly.

### Why the remaining ~1.5–2% differs

The differences are known and listed in [PARITY.md](../../docs/parity/):

- Villages, mineshafts, strongholds, desert wells, fossils and block entities
  (chest loot, spawners) are not generated yet.
- Some trees, moss and clay patches stand in other places, sculk veins are too
  frequent, and poplar shape is estimated.
- Part of the gap cannot be closed completely: in the official server, a
  chunk's decoration can depend on whether its neighbours were decorated first,
  which follows chunk loading order. Where features of neighbouring chunks
  meet, two runs do not even have a single order-independent outcome.

## 2. Inventory clicks: side-by-side black-box testing

Inventory rules have dozens of edge cases across click types and slot groups.
Rather than guessing them, we built a harness that talks to two live servers —
the official 26.3 server and RustMC — as black boxes.

Both servers receive the exact same randomized starting inventory and the exact
same sequence of random clicks:

- Left click, right click, and shift-click
- Number-key hotbar swaps and the off-hand swap key
- Drop key (`Q`) and drop-stack (`Ctrl+Q`)
- Double-click stack gathering and left/right drag painting

Every slot outside the crafting grid is fair game. After **every single
click**, the harness compares all 46 inventory slots plus the cursor item
between both servers.

- **Result:** `30` rounds with `1,837` clicks showed `0` differences.
- **What earlier rounds caught:** Two bugs surfaced before those 30 clean
  rounds — shift-clicking a stack of wearable armor equips one piece and moves
  the rest, and an item taken from the creative menu above its max stack size
  is rejected rather than stored. RustMC was fixed to match both.

## 3. Player save files: every tag unchanged

To make sure worlds and players move cleanly between RustMC and vanilla, a bot
joined the official 26.3 server on a local flat world, was given items carrying
each data component RustMC models, took damage, and saved the world. Reading
the resulting `.dat` file and join packets verified the exact layout:

- Item stacks store `id`, `count` and `components` (a count of `1` is written).
  Inventory slots use a byte `Slot` from `0` to `35`; armor and off hand live
  under `equipment` (`feet`, `legs`, `chest`, `head`, `offhand`).
- A component equal to an item's default is omitted (for example, a goat horn
  with its default instrument has no `components` tag).
- Exact numeric types match vanilla: `Health` and `foodSaturationLevel` are
  floats, `foodLevel` and `SelectedItemSlot` are ints, `fall_distance` is a
  double, and `abilities.flying` is a byte.
- On join, the server sends `Set Held Item` and later `Set Container Content`
  for window `0` with all 46 slots and the cursor.

The test `an_official_player_file_survives_a_load_and_a_save` loads a real
official player file, writes it back out, and fails if **any** tag changes —
including items and tags RustMC does not interpret yet, which must pass through
untouched.

## 4. Thrown items, block drops and death

Even small physical details are measured with bots instead of eyeballed:

- **Thrown items** (`52` throws measured): spawn `0.3` blocks below the eyes
  moving `0.3` blocks per tick along the view direction and `0.1` upwards
  (upward spread up to `0.1`, standard deviation `0.041`; sideways up to
  `0.02`).
- **Block drops** (`60` drops measured): spawn within `0.25` blocks of the
  block centre on each axis, lowered by half the item's height, moving `0.2`
  upwards and up to `0.1` to each side.
- **Items held at death:** A bot carrying `5` sand in the hotbar, `10` stone in
  the 2x2 inventory crafting grid, and `7` dirt on the cursor was killed on the
  official server. With `keep_inventory` off, all three dropped. With
  `keep_inventory` on, the sand stayed with the player while the 2x2 grid and
  cursor items still dropped. One minor timing difference remains documented:
  the official server spawns the grid and cursor drops by respawn, while RustMC
  drops all of them at the moment of death.

## 5. When the documentation is wrong

Before 0.1.0, blocks would not break in Survival when playing with the official
26.3 client. The cause was the status numbers inside the serverbound Player
Action packet. The `minecraft.wiki` page for that packet listed "cancelled
digging" as `1` and shifted every later status down by one, which does not
match protocol `777`.

We put a relay between the official client and RustMC to record what the real
client actually sent, then had a bot send each number to the official 26.3
server to observe what each one did:

| Status | Recorded from official 26.3 client / server |
| ---: | --- |
| `0` | Start digging |
| `1` or `2` | End digging early (`2` sent when releasing the button early) |
| `3` | Finish digging (breaks the block after `0`) |
| `4` | Drop whole stack (`Ctrl` + drop key) |
| `5` | Drop single item (drop key) |
| `7` | Swap main hand and off hand |

RustMC now follows what the real client and server do, and the discrepancy is
recorded in [PROVENANCE.md](../../docs/provenance/).

## 6. How new features are checked next

The same side-by-side method is running for the features currently being built
for the next release (tracked on the [Progress page](../../progress/)):

- **Block placement direction and shape:** `8,545` single-block placements
  compared with `0` differences.
- **Doors, trapdoors, fence gates, levers and buttons:** `610` cases covering
  sounds, timing and sneaking with `0` differences.
- **2x2 inventory crafting:** `1,870` random clicks on filled grids with `0`
  differences in any slot.

## Where all the evidence lives

- [Vanilla parity](../../docs/parity/): every subsystem, its status, evidence and
  known differences.
- [Sources and verification log](../../docs/provenance/): every measurement,
  packet check and data source.
- [Benchmarks](../../docs/benchmarks/): speed and memory numbers with hardware
  and caveats.
