+++
title = "RustMC"
template = "index.html"

[extra]
stage_text = "You can join, build, mine and talk with friends. It is not a full survival game yet, so do not trust it with a world you care about."
headline = "A Minecraft server written in Rust"
terrain_heading = "It grows real Minecraft worlds"
terrain_text = "Give RustMC a seed and it builds the Overworld from the official game data: biomes, caves, ores, trees, plants and light. These pictures were taken in the official Java 26.3 client, connected to RustMC. Villages and other structures are not generated yet."
loading_text = "Measured on the same machine against the official Java 26.3 server (seed 2026, view distance 12, empty world on a memory disk, 4 GB limit). Shorter and lower are better."
loading_caveat = "Java servers also create structures, run mobs and simulate redstone, which RustMC does not yet (without structures and mobs the official server took 7.2 s instead of 7.95 s). Engine burst runs last under a second; the 50-bot test used default terrain with clustered walking bots."
origin_text = "RustMC is its own implementation. It is built from public documentation, the official data reports and comparisons with worlds made by the official server. It does not use code from other Minecraft servers, and the repository contains none of Mojang's code or data files."

[[extra.features]]
icon = "map"
title = "Vanilla-style Overworld"
text = "Biomes, caves, ores, trees, plants and sky/block light from official 26.3 data — about 98% of blocks match official worlds."

[[extra.features]]
icon = "gear"
title = "3x3 region pipeline"
text = "Four-stage chunk engine where decorations never block neighbours and chunk request order never changes the world."

[[extra.features]]
icon = "pickaxe"
title = "One-command start"
text = "Run ./rustmc-server nogui with standard server.properties, Minecraft Anvil saves, and a Pterodactyl egg."

[[extra.features]]
icon = "heart"
title = "Survival & inventory"
text = "Health, fall damage, block drops, full 46-slot inventory, armor and off hand — verified across 1,837 clicks with 0 differences."

[[extra.features]]
icon = "flag"
title = "Commands & /speed"
text = "Live command suggestions while typing, /version stats, bold red RustMC in F3, and /speed up to 20x for walking and flying."

[[extra.features]]
icon = "book"
title = "Written from scratch"
text = "Pure Rust with zero Mojang code or data in the repo; first start prepares game data once from Mojang's official server."

[[extra.pipeline]]
step = "1"
name = "Terrain"
needs = "Seed + (x, z)"
text = "Pure function of seed and position: stone, caves, aquifers, biomes and surface. Runs in parallel with no neighbour inputs."

[[extra.pipeline]]
step = "2"
name = "3x3 Decorate"
needs = "3x3 terrain"
text = "Decorates against the 3x3 undecorated terrain around a chunk and records every tree, ore and plant write into nine write lists."

[[extra.pipeline]]
step = "3"
name = "Finish"
needs = "9 decorations"
text = "Merges the chunk's own terrain with the recorded writes from the nine decorations around it. Nothing is decorated twice."

[[extra.pipeline]]
step = "4"
name = "Light & Send"
needs = "3x3 finished"
text = "Floods sky and block light over 3x3 finished chunks and encodes one network packet shared across every nearby player."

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
