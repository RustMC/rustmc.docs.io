---
title: "RustMC 0.1.0 is out"
date: "2026-12-16T12:00:00+00:00"
description: "The first version of RustMC you can download and play, for Minecraft Java 26.3: what works, how to start it and what is still missing."
tags: ["release"]
cover: "views/cherry-grove.webp"
cover_alt: "A grove of pink cherry trees on a green hillside below a snowy, rocky peak, with the sea at the right."
cover_caption: "A world made by RustMC, seen in the official Java 26.3 client."
---


RustMC 0.1.0 is the first version you can download and play. It is a
Minecraft server for **Java Edition 26.3**, written in Rust.

It is early. There are no mobs, crafting, villages or Nether yet, and doors and
chests do not open. Do not use it for a world you care about.

## What works

- A vanilla-style Overworld with biomes, caves, ores, trees, plants and light.
  About 98% of the blocks match worlds made by the official server. Villages
  and other structures are not generated yet.
- Building and mining. Mined blocks drop items, and you pick them up.
- The whole inventory, armor slots and off hand, and throwing items.
- Health, fall damage, death and respawning.
- Chat, and commands that are suggested while you type.
- Worlds and players saved in Minecraft's own formats, so everything is still
  there after a restart.
- `server.properties` with the names you know from the official server, and an
  egg for Pterodactyl.

There are two commands of RustMC's own: `/version` shows the build, game
version, uptime, tick speed and world, and `/speed` changes how fast you walk
and fly.

On the test laptop, a view distance of 12 loads in about 0.6 seconds over
loopback. How that was measured is in the
[benchmarks](../../docs/benchmarks/).

## How to start it

1. Download the file for your system from the
   [release page](https://github.com/RustMC/RustMC/releases/tag/v0.1.0-mc26.3)
   and unpack it into a folder.
2. Run `./rustmc-server nogui` (on Windows `rustmc-server.exe nogui`).
3. Read the Minecraft EULA. If you agree, set `eula=true` in `eula.txt` and run
   the same command again.
4. Join `localhost` with Minecraft 26.3.

The first start needs Java 25. It downloads Mojang's server once to prepare
blocks, items and terrain. Later starts need neither. RustMC itself contains
none of Mojang's files.

**Cannot join?** `online-mode=true` has not been tried with a real account yet
([#170](https://github.com/RustMC/RustMC/issues/170)). If only people you trust
can reach the server, set it to `false` in `server.properties`.

Every setting is in the [quick start](../../docs/quick-start/).

## How it was tested

The Linux download was started in an empty folder and joined with the official
client. It was also started in Pterodactyl's Java 25 container with 1 GB of
memory. The egg has not been imported into a panel yet, and the Windows program
has only been through the automatic tests.

## What is missing

- Animals, monsters and fighting.
- Crafting, furnaces, hunger, and tools that dig faster or slower.
- Doors and chests that open, water and lava that flow, sand and gravel that
  fall. Stairs, logs and doors do not yet face the way you place them.
- Villages and other structures, rain and snow, the Nether and the End.
- Whitelist and bans, plugins, and Bedrock Edition.

The [Progress page](../../progress/) shows what is being built now, and every
change is in the [changelog](../../docs/changelog/). Questions are welcome on
[Discord](https://discord.gg/8h6gsAFHTP).
