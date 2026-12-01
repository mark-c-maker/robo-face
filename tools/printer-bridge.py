#!/usr/bin/env python3
"""LOOI printer-camera bridge: a tiny read-only CORS proxy for ONE camera picture.

Why: LOOI runs on an HTTPS website. To check printer pictures automatically it must read their pixels, and most cameras don't send the
CORS header that allows that. This script runs on a computer on your home Wi-Fi, fetches ONE configured camera URL, and serves the latest
JPEG with an Access-Control-Allow-Origin header for exactly your LOOI site. Standard library only (Python 3.8+).

  python tools/printer-bridge.py --camera "http://192.168.1.50/webcam/?action=snapshot" --origin https://YOURNAME.github.io

Then in LOOI's Printer tab use the address it prints, e.g. http://192.168.1.20:8089/snapshot.jpg (an IP address, so Chrome can ask for
local-network permission).

Safety: GET of a single fixed URL only (no open proxy), binds to this computer's LAN address (not 0.0.0.0) unless you say otherwise,
at most one upstream fetch per second, 5 MB cap. Do NOT port-forward it to the internet. For remote access use a tunnel such as Tailscale.
Camera passwords: put them in the CAMERA_USER / CAMERA_PASS environment variables (sent as HTTP Basic auth), not on the command line.
"""
import argparse, base64, os, socket, sys, threading, time, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX = 5 * 1024 * 1024
SOI, EOI = b"\xff\xd8", b"\xff\xd9"


def lan_ip():
    # Finds the address of the interface that routes to the LAN; a UDP "connect" sends no packets.
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.168.0.1", 9))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


class Grabber:
    def __init__(self, url, timeout=6.0):
        self.url, self.timeout, self.lock = url, timeout, threading.Lock()
        self.last, self.at, self.err = None, 0.0, None
        user, pw = os.environ.get("CAMERA_USER"), os.environ.get("CAMERA_PASS")
        self.auth = "Basic " + base64.b64encode(f"{user}:{pw}".encode()).decode() if user else None

    def fetch(self):
        req = urllib.request.Request(self.url, headers={"User-Agent": "looi-printer-bridge"})
        if self.auth:
            req.add_header("Authorization", self.auth)
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            ctype = (r.headers.get("Content-Type") or "").lower()
            if "multipart" in ctype:  # MJPEG stream: read until the first complete JPEG
                buf = b""
                while len(buf) < MAX:
                    chunk = r.read(16384)
                    if not chunk:
                        break
                    buf += chunk
                    a = buf.find(SOI)
                    b = buf.find(EOI, a + 2) if a >= 0 else -1
                    if b > 0:
                        return buf[a:b + 2]
                raise ValueError("no JPEG frame found in the stream")
            data = r.read(MAX + 1)
            if len(data) > MAX:
                raise ValueError("picture larger than 5 MB")
            if not data.startswith(SOI):
                raise ValueError("camera did not return a JPEG")
            return data

    def get(self):
        with self.lock:  # at most one upstream request per second, shared by all clients
            # review fix: the 1 s limit now also applies while the camera is failing (before, every request retried upstream)
            if time.time() - self.at >= 1.0:
                try:
                    self.last, self.err = self.fetch(), None
                except Exception as e:  # keep serving nothing rather than crash
                    self.last, self.err = None, str(e)[:200]
                self.at = time.time()
            return self.last, self.err


def make_handler(grab, origin, path):
    class H(BaseHTTPRequestHandler):
        server_version = "looi-bridge"

        def cors(self):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")  # older Chrome preflights; harmless otherwise
            self.send_header("Cache-Control", "no-store")

        def do_OPTIONS(self):
            self.send_response(204)
            self.cors()
            self.send_header("Access-Control-Allow-Methods", "GET")
            self.send_header("Access-Control-Max-Age", "600")
            self.end_headers()

        def do_GET(self):
            if urllib.parse.urlsplit(self.path).path != path:
                self.send_error(404)
                return
            data, err = grab.get()
            if data is None:
                self.send_response(502)
                self.cors()
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.end_headers()
                self.wfile.write(("camera error: " + (err or "unknown")).encode())
                return
            self.send_response(200)
            self.cors()
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            self.send_error(405)

        do_PUT = do_DELETE = do_PATCH = do_POST

        def log_message(self, fmt, *args):  # quiet: no per-request logging of client addresses
            pass

    return H


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--camera", required=True, help="camera snapshot (JPEG) or MJPEG stream URL, http(s) only")
    p.add_argument("--origin", required=True, help="your LOOI site origin, e.g. https://name.github.io (no path, no wildcard)")
    p.add_argument("--bind", default=None, help="address to listen on (default: this computer's LAN IP)")
    p.add_argument("--port", type=int, default=8089)
    a = p.parse_args(argv)
    cam = urllib.parse.urlsplit(a.camera)
    if cam.scheme not in ("http", "https") or not cam.hostname:
        p.error("--camera must be an http:// or https:// URL")
    if cam.username or cam.password:
        p.error("leave passwords out of the URL; use CAMERA_USER / CAMERA_PASS environment variables")
    o = urllib.parse.urlsplit(a.origin)
    if o.scheme not in ("http", "https") or not o.hostname or "*" in a.origin or o.path not in ("", "/"):
        p.error("--origin must be an exact origin like https://name.github.io")
    origin = f"{o.scheme}://{o.netloc}"
    bind = a.bind or lan_ip()
    srv = ThreadingHTTPServer((bind, a.port), make_handler(Grabber(a.camera), origin, "/snapshot.jpg"))
    print(f"LOOI printer bridge: use  http://{bind}:{a.port}/snapshot.jpg  in the Printer tab (allowed site: {origin}). Ctrl+C to stop.")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    sys.exit(main())
