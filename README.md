# rustmc.docs.io

The website of [RustMC](https://github.com/RustMC/RustMC), published at
<https://rustmc.github.io/rustmc.docs.io/>.

Every reference page about RustMC is generated from the RustMC repository at
build time: the documentation pages, the plan steps and Progress page (from
`docs/STAGE.md`), the loading comparison (from `docs/BENCHMARKS.md`) and the
Updates page (one entry per commit on `main`). The Sponsor page reads
`data/sponsors.json`, written by `scripts/fetch_sponsors.py` from the GitHub
Sponsors listing; the build refreshes it when the repository has a
`SPONSORS_TOKEN` secret (a read-only personal token), because the workflow's
own token cannot read a user's Sponsors listing. The project text kept here is
the short introduction in `content/_index.md` and the blog posts in
`content/blog/`.

## Design

The home page is a slice through a Minecraft world: sky, grass, dirt, stone,
deepslate and bedrock. The landscape at the top grows from the seed a visitor
types, the eight plan steps sit in the slots of a hotbar, and the light
and dark themes are day and night.

None of it uses Mojang's textures or fonts. The ground tiles are drawn by
`scripts/make_tiles.py`, the landscape by `static/js/world.js`, and the fonts
are [Jersey 15](https://github.com/scfried/soft-type-jersey) and
[Atkinson Hyperlegible](https://github.com/googlefonts/atkinson-hyperlegible-next)
under the SIL Open Font License (texts in `static/fonts/`). The pictures in
`static/views/` are screenshots of the official client connected to RustMC.

## Why Zola

The site is built with [Zola](https://www.getzola.org/), a static site
generator distributed as one self-contained binary. It needs no language
runtime or package installation, which keeps the hourly build fast and its
supply chain small (the workflow downloads one pinned release and checks its
SHA-256); it renders Markdown, so the RustMC docs are used as written; and its
templates need no JavaScript: the pages work without it, and the small
scripts only add the landscape, the day and night switch, filters, search and
copy buttons. Like RustMC itself, it is
written in Rust.

## Build locally

```sh
git clone https://github.com/RustMC/RustMC.git upstream
python3 scripts/fetch_sponsors.py        # needs the GitHub CLI; optional
python3 scripts/build_content.py upstream
zola build
python3 scripts/check_site.py public static/css/site.css
```

`zola serve` previews the site at <http://127.0.0.1:1111>.

## Layout

| Path | Purpose |
| --- | --- |
| `scripts/build_content.py` | Generates the docs pages, status and updates from a RustMC checkout |
| `scripts/fetch_sponsors.py` | Refreshes `data/sponsors.json` from GitHub Sponsors |
| `scripts/check_site.py` | Contrast, colour-token and page-structure checks |
| `scripts/make_tiles.py` | Draws the ground textures in `static/tiles/` |
| `content/blog/` | Blog posts (`YYYY-MM-DD-slug.md`) and the Atom feed |
| `templates/` | Page templates |
| `static/css/site.css` | All styles; every colour is a token there, for day and night |
| `static/js/world.js` | The landscape on the home page |
| `static/js/theme.js`, `static/js/site.js` | Day and night switch; docs filter, search over every commit, copy buttons (all optional) |
| `static/icons/` | The site's own 8x8 pixel icons |
| `.github/workflows/site.yml` | Builds and checks every change; deploys `main` on push and hourly |

The site is not affiliated with Mojang or Microsoft.
