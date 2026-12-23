# RustMC website

The website of [RustMC](https://github.com/RustMC/RustMC), published at
<https://rustmc.in/>.

It is a scroll through a real world that RustMC generated, from the sky down to
bedrock, plus docs, blog, progress, updates and downloads. Visitors can walk
around in that world, and fly through its caves.

## Run it

```sh
git clone https://github.com/RustMC/RustMC.git upstream
node pipeline/content.mjs upstream HEAD       # docs, progress, updates, numbers
cd site
npm ci           # once; needs Node.js 22.23.4 or newer
npm run build    # writes dist/ and the search index
npm run preview  # http://127.0.0.1:4400
```

`npm run dev` is for working on it. Search only works in the built site.

## How it fits together

| Folder | What it is |
| --- | --- |
| `site/` | The website: [Astro](https://astro.build), [three.js](https://threejs.org), [Pagefind](https://pagefind.app) for search |
| `site/src/world/` | The 3D world: engine, shaders, camera path, loading race, chunk stages, crabs and animals, walking around, the cave flight, sound |
| `mesher/` | A small Rust program, compiled to WebAssembly, that lights the blocks and finds the faces to draw |
| `pipeline/` | Scripts that make what the site shows: terrain, textures, the crab, the rendered pictures and film, docs and numbers |
| `tools/` | Scripts that look at the site in a browser and take pictures |

The terrain is not drawn by hand. `pipeline/capture.py` starts RustMC 0.3.0
with the seed 18, joins as a normal client and stores the 625 chunks it gets.
`pipeline/pack_world.py` adds the copper sign and packs them for the browser.
Thin plants on walls and mushrooms are left out.

### How it stays smooth

- The Rust mesher joins equal faces and writes the chunk's number into every
  vertex, so all 625 chunks of a material are one buffer and one drawing command
  (`site/src/world/pack.ts`) instead of one command each.
- `Engine.pace` looks for the finest picture the device can draw 60 times a
  second and keeps the answer in the browser (`detail` in its local storage).
- A device that cannot keep up at the lowest level gets the still picture.
- Phones and upright tablets have camera views of their own (`tall`, `across`
  and `up` in `site/src/world/director.ts`): first the picture, then the card.
- Phones and tablets leave out the loading box, the loading race, the chunk
  stages and the sun slider (one `@media` rule in `site/src/pages/index.astro`).
  They show the still picture until the whole world is ready.

TODO: walking around needs a keyboard and a mouse; phones only get the flight.

## Make the parts again

```sh
node pipeline/release.mjs                     # newest release, for Download
python3 pipeline/sponsors.py                  # sponsors; needs the GitHub CLI
python3 pipeline/textures.py                  # block textures
python3 pipeline/icons.py                     # icons for tabs and search results
pipeline/build_mesher.sh                      # tests and builds the WebAssembly
blender -b -P "$PWD/pipeline/crab.py"         # the crab
blender -b -P "$PWD/pipeline/render.py"       # page pictures (add -- --fast for drafts)
blender -b -P "$PWD/pipeline/render.py" -- --depth docs updates tester sponsor
pipeline/views.sh                             # pictures to WebP
blender -b -P "$PWD/pipeline/film.py"         # film and moving page heads in 4K, about five hours
pipeline/film.sh film progress blog download  # frames to video; needs ffmpeg
python3 pipeline/flight.py                    # the way through the caves
node tools/poster.mjs http://127.0.0.1:4400/ poster.png  # first picture, views/hero.webp
node tools/poster.mjs http://127.0.0.1:4400/ tall.png 430x932  # on phones, views/hero-tall.webp
```

To serve the site from a sub-folder, build with `SITE_BASE=/folder/`. When it is
published, its address comes from Settings, Pages in this repository: after a
change of the custom domain, run the `site` workflow once.

Search engines get `sitemap.xml`, `robots.txt` and the facts in
`site/src/lib/facts.ts`, all made by the build. `python3 tools/announce.py
https://rustmc.in/` tells Bing and others about larger changes.

The terrain scripts need `RUSTMC_DATA`: a folder with the reports of the official
data generator in `vanilla-data/reports/` and the registry files a RustMC
server is started with. None of those files belong in this repository.

## Checks and publishing

`.github/workflows/site.yml` builds every change and checks types, links and
accessibility (axe-core), and the Rust mesher with its tests. Pushes to `main`
are published to GitHub Pages. An hourly run does the same with the newest docs,
changes, release and sponsors, so none of those are typed in here. Blog posts
are the files in `site/src/content/blog/`.

```sh
python3 tools/links.py site/dist              # links, pictures and anchors
node tools/access.mjs http://127.0.0.1:4400/  # needs the preview running
node tools/sharp.mjs http://127.0.0.1:4400/ out 1    # pictures to judge sharpness, still and moving
node tools/passes.mjs 1920x1080 URL URL       # what a picture costs, one build against another
node tools/touch.mjs http://127.0.0.1:4400/ out 390x844 4  # a phone: smoothness and pictures
node tools/others.mjs http://127.0.0.1:4400/  # other sites a page talks to; there should be none
python3 tools/serve.py site/dist 4404 / 90    # a server as slow as 90 KB a second
python3 tools/serve.py site/dist 4404 / refusing    # a server that refuses each file once
python3 tools/serve.py site/dist 4404 / unlucky  # one on which the first try for the world crawls
node tools/slow.mjs http://127.0.0.1:4404/ .  # what a visitor sees on it
```

The terrain, textures, WebAssembly, pictures and film are committed, because
making them needs a running server, Rust, Blender and a graphics card.

## Whose work is in here

All block textures, the crab and the pictures were made for this site; none of
Mojang's files are used. Fonts: Jersey 10 and Geologica, both under the SIL Open
Font License 1.1. three.js, Astro, marked and Pagefind are under the MIT License.

Not an official Minecraft product. Not approved by or associated with Mojang or
Microsoft.
