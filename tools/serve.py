"""Serve a built site the way GitHub Pages does, with 404.html for missing pages.

  python3 tools/serve.py FOLDER [PORT] [/base/] [KB a second]

With a speed, all files together come no faster than that, like a slow line.
With "unlucky" as the speed, the first request for the world crawls at 12 KB a
second and the next one does not, like the unlucky connections of a real host.
With "refusing", the first request for each file the scripts fetch gets a 503.
"""
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

folder, port, base = Path(sys.argv[1]).resolve(), int((sys.argv[2:] or [4400])[0]), (sys.argv[3:] or ["/"])[0]
mode, asked = (sys.argv[4:] or ["0"])[0], set()
unlucky, refusing = mode == "unlucky", mode == "refusing"
speed = 12000 if unlucky else 0 if refusing else float(mode) * 1000
line, PIECE = threading.Lock(), 4096


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        clean = path.split("?")[0].split("#")[0]
        return super().translate_path("/" + clean.removeprefix(base) if clean.startswith(base) else "/404.html")

    def do_GET(self):
        if refusing and ("/world/" in self.path or "/fragment/" in self.path) and self.path not in asked:
            asked.add(self.path)
            return self.send_error(503)
        super().do_GET()

    def copyfile(self, source, target):
        slow = speed and not (unlucky and (self.path in asked or not self.path.endswith("world.bin.gz")))
        asked.add(self.path)
        while slow and (piece := source.read(PIECE)):
            with line:  # One line for everybody: pieces go out one after another.
                time.sleep(len(piece) / speed)
            target.write(piece)
        super().copyfile(source, target)

    def send_error(self, code, message=None, explain=None):
        page = folder / "404.html"
        if code != 404 or not page.exists():
            return super().send_error(code, message, explain)
        body = page.read_bytes()
        self.send_response(404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(folder))).serve_forever()
