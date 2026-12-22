#!/usr/bin/env bash
# Turn the rendered PNGs into the WebP files the site serves.
# Why: a PNG of these scenes is several megabytes; WebP is a tenth of that.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 - <<'PY'
from pathlib import Path
from PIL import Image, ImageFilter
for png in sorted(Path(".cache/views").glob("*.png")):
    if png.stem == "sheet":
        continue
    if png.stem.endswith("-depth"):
        # Near things grow a little and every edge gets a slope, so the shift
        # stretches the sky beside them instead of tearing it.
        near = Image.open(png).convert("L").filter(ImageFilter.MaxFilter(21)).filter(ImageFilter.GaussianBlur(9))
        near.save(f"site/public/views/{png.stem}.webp", quality=88, method=6)
        continue
    picture = Image.open(png).convert("RGB")
    name = {"hero": "share"}.get(png.stem, png.stem)
    if name == "share":  # link previews want 1200 by 630
        w, h = picture.size
        cut = round(w * 630 / 1200)
        picture = picture.crop((0, (h - cut) // 3, w, (h - cut) // 3 + cut)).resize((1200, 630), Image.LANCZOS)
    if name == "share":
        picture.save("site/public/views/share.webp", quality=84, method=6)
    else:
        # The browser takes the size that fits its screen.
        for wide, end, quality in ((3840, "-large", 82), (2000, "", 86), (1000, "-small", 80)):
            picture.resize((wide, round(wide * picture.height / picture.width)), Image.LANCZOS).save(f"site/public/views/{name}{end}.webp", quality=quality, method=6)
    print(name, Path(f"site/public/views/{name}.webp").stat().st_size // 1024, "KB")
PY
