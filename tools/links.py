"""Check that every link, picture and anchor in the built site exists.

  python3 tools/links.py site/dist [/base/]
"""
import html
import os
import re
import sys
from urllib.parse import unquote, urljoin

root, base = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "/")
pages = {}
for folder, _, files in os.walk(root):
    for f in files:
        if f.endswith(".html"):
            path = os.path.relpath(os.path.join(folder, f), root)
            pages[path] = open(os.path.join(root, path)).read()
ids = {p: set(re.findall(r'\sid="?([^"\s>]+)', t)) for p, t in pages.items()}
bad, count = {}, 0
for p, text in pages.items():
    here = base + p.replace("index.html", "")
    for link in re.findall(r'(?:href|src)="([^"]+)"', text):
        link = html.unescape(link)
        if re.match(r"(https?:|mailto:|data:)", link):
            continue
        count += 1
        path, _, anchor = urljoin(here, link).partition("#")
        path = unquote(path.split("?")[0])
        file = path[len(base):] if path.startswith(base) else "outside the base: " + path
        file += "index.html" if file.endswith("/") or not file else ""
        if not os.path.exists(os.path.join(root, file)):
            bad.setdefault(link, p)
        elif anchor and file in ids and unquote(anchor) not in ids[file]:
            bad.setdefault("#" + anchor + " in " + file, p)
print(count, "links,", len(bad), "broken")
for link, p in bad.items():
    print(" ", link, "on", p)
sys.exit(bool(bad))
