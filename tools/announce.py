"""Tell search engines that take part in IndexNow (Bing, Yandex and others) about all pages.

  python3 tools/announce.py https://rustmc.in/

Why: they otherwise find changes only when they come by. Google does not take
part; it reads sitemap.xml. The key is public: it only shows that whoever sends
the list can also put a file on the site. Run it after larger changes, not on
every build.
"""
import json
import re
import sys
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

base = sys.argv[1]
key = next(p.stem for p in (Path(__file__).parent.parent / "site/public").glob("*.txt") if re.fullmatch(r"[0-9a-f]{32}", p.stem))
pages = re.findall(r"<loc>([^<]+)</loc>", urllib.request.urlopen(base + "sitemap.xml", timeout=30).read().decode())
body = json.dumps({"host": urlsplit(base).netloc, "key": key, "keyLocation": f"{base}{key}.txt", "urlList": pages}).encode()
request = urllib.request.Request("https://api.indexnow.org/indexnow", body, {"Content-Type": "application/json; charset=utf-8"})
print(len(pages), "pages sent, answer", urllib.request.urlopen(request, timeout=30).status)
