"""Make the icons for browser tabs and search results from the 16 by 16 crab.

Why: search engines want at least 48 by 48, and enlarging pixel art by whole
steps keeps its edges sharp.
"""
from pathlib import Path

from PIL import Image

public = Path(__file__).parent.parent / "site/public"
crab = Image.open(public / "crab.png").convert("RGBA")
crab.resize((192, 192), Image.NEAREST).save(public / "icon.png", optimize=True)
crab.resize((48, 48), Image.NEAREST).save(public / "favicon.ico", sizes=[(48, 48)])
