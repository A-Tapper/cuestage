"""Serve the packaged editor, its catalog and one optional draft on loopback."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import mimetypes
from pathlib import Path
from secrets import token_urlsafe
from urllib.parse import urlsplit
import webbrowser

parser = argparse.ArgumentParser(description="CoreStudio Local")
parser.add_argument("project", nargs="?", type=Path, help="Optional .cue.json to review")
parser.add_argument("--port", type=int, default=4107)
parser.add_argument("--no-browser", action="store_true")
args = parser.parse_args()
root = Path(__file__).resolve().parent / "editor"
if not (root / "index.html").is_file():
    parser.error("Распакуйте комплект целиком")
if args.project and (not args.project.name.endswith(".cue.json") or not args.project.is_file()):
    parser.error("Укажите существующий файл .cue.json")
key = token_urlsafe(24)
mimetypes.add_type("text/javascript", ".js")

class Preview(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def do_GET(self):
        if self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}":
            return self.send_error(403)
        path = urlsplit(self.path).path
        # Only these two JSON files live outside the static editor directory.
        if path == "/catalog.json":
            source = root.parent / "catalog.json"
        elif path == "/draft/" + key and args.project:
            source = args.project
        else:
            source = None
        if source is not None:
            try:
                if source.stat().st_size > 100 * 1024 * 1024:
                    return self.send_error(413)
                data = source.read_bytes()
            except OSError:
                return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if path == "/local":
            self.path = "/index.html"
        super().do_GET()

    def list_directory(self, path):
        self.send_error(404)

with ThreadingHTTPServer(("127.0.0.1", args.port), partial(Preview, directory=str(root))) as server:
    address = f"http://127.0.0.1:{server.server_port}/local"
    if args.project:
        address += "#draft=" + key
    print(address, flush=True)
    if not args.no_browser:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
