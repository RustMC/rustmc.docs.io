+++
title = "RustMC"
template = "index.html"

[extra]
# Release stage; README and SECURITY.md in the RustMC repository describe the
# project as pre-alpha.
stage = "pre-alpha"
headline = "A Minecraft server written in Rust"
terrain_heading = "It grows real Minecraft worlds"
terrain_text = "Give RustMC a seed and it builds the Overworld from the official game data: biomes, caves, ores, trees, plants and light. These pictures were taken in the official Java 26.3 client, connected to RustMC. Villages and other structures are not generated yet."
# Shown until the main branch has the playable server with this terrain.
pending_text = "The playable server and this terrain are in final review and reach the main branch step by step. The documentation here describes the main branch."
loading_text = "One player joins an empty world and waits until everything around them has loaded. Shorter is better."
loading_caveat = "The other servers also create structures and run mobs, which RustMC does not do yet, so this compares first loading only."
origin_text = "RustMC is its own implementation. It is built from public documentation, the official data reports and comparisons with worlds made by the official server. It does not use code from other Minecraft servers, and the repository contains none of Mojang's code or data files."

[[extra.views]]
file = "cherry-grove.webp"
alt = "A grove of pink cherry trees on a green hillside below a snowy, rocky peak, with the sea at the right."
caption = "Cherry grove below a frozen peak"

[[extra.views]]
file = "forest.webp"
alt = "Oak and birch trees on green hills beside a wide blue river with a wooded island."
caption = "Oak and birch forest by a river"

[[extra.views]]
file = "frozen-ocean.webp"
alt = "A frozen ocean with sheets of ice and white icebergs under a blue sky."
caption = "Icebergs in a frozen ocean"
+++

Join with the normal Java Edition 26.3 client, explore, build with friends, and
find everything where you left it after a restart.
