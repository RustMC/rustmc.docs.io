"""Serve a built site the way GitHub Pages does, with 404.html for missing pages.

  python3 tools/serve.py FOLDER [PORT] [/base/]
"""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

folder, port, base = Path(sys.argv[1]).resolve(), int((sys.argv[2:] or [4400])[0]), (sys.argv[3:] or ["/"])[0]


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        clean = path.split("?")[0].split("#")[0]
        return super().translate_path("/" + clean.removeprefix(base) if clean.startswith(base) else "/404.html")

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
