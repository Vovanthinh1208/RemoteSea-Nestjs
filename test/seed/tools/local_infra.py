"""Usage: python3 -I test/seed/tools/local_infra.py test/seed/.seed-output/infra

Local QA infrastructure (no Docker needed).

- SMTP sink on 127.0.0.1:1036: accepts every message and writes it to
  <storage>/mailbox/<n>.eml so email flows can be verified without
  delivering anything to real inboxes.
- S3-compatible object store stub on 127.0.0.1:9910 (path-style): stores the
  real uploaded bytes under <storage>/s3/ and serves them back for the
  CDN_URL reads. It does NOT verify SigV4 signatures, so it proves the app's
  upload/read wiring, not Cloudflare R2 itself.
"""
import asyncio, os, sys, threading, json, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, unquote

ROOT = sys.argv[1]
MAILDIR = os.path.join(ROOT, "mailbox"); S3DIR = os.path.join(ROOT, "s3")
os.makedirs(MAILDIR, exist_ok=True); os.makedirs(S3DIR, exist_ok=True)
counter = [len(os.listdir(MAILDIR))]


async def smtp_session(reader, writer):
    def send(line):
        writer.write((line + "\r\n").encode())
    send("220 qa-sink ESMTP")
    await writer.drain()
    mail_from, rcpts = None, []
    while True:
        raw = await reader.readline()
        if not raw:
            break
        cmd = raw.decode(errors="replace").strip()
        up = cmd.upper()
        if up.startswith("EHLO"):
            send("250-qa-sink"); send("250-8BITMIME"); send("250 SIZE 52428800")
        elif up.startswith("HELO"):
            send("250 qa-sink")
        elif up.startswith("MAIL FROM"):
            mail_from, rcpts = cmd[10:], []; send("250 OK")
        elif up.startswith("RCPT TO"):
            rcpts.append(cmd[8:]); send("250 OK")
        elif up == "DATA":
            send("354 End data with <CR><LF>.<CR><LF>"); await writer.drain()
            lines = []
            while True:
                l = await reader.readline()
                if l in (b".\r\n", b".\n", b""):
                    break
                lines.append(l[1:] if l.startswith(b"..") else l)
            counter[0] += 1
            path = os.path.join(MAILDIR, f"{counter[0]:04d}.eml")
            with open(path, "wb") as f:
                f.write(f"X-QA-Envelope-From: {mail_from}\r\nX-QA-Envelope-To: {','.join(rcpts)}\r\n".encode())
                f.write(b"".join(lines))
            send("250 OK queued")
        elif up == "QUIT":
            send("221 Bye"); await writer.drain(); break
        elif up in ("RSET", "NOOP"):
            send("250 OK")
        else:
            send("502 Command not implemented")
        await writer.drain()
    writer.close()


class S3Handler(BaseHTTPRequestHandler):
    def _path(self):
        p = unquote(urlparse(self.path).path).lstrip("/")
        if ".." in p:
            raise ValueError("bad path")
        return os.path.join(S3DIR, p)

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin") or "*")
        self.send_header("Access-Control-Allow-Methods", "GET,PUT,DELETE,HEAD,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Expose-Headers", "ETag")

    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()

    def do_PUT(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n)
        p = self._path(); os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            f.write(body)
        with open(p + ".meta.json", "w") as f:
            json.dump({"content-type": self.headers.get("Content-Type"), "size": n, "at": time.time()}, f)
        self.send_response(200); self._cors(); self.send_header("ETag", '"qa"'); self.end_headers()

    def do_GET(self, head=False):
        p = self._path()
        if not os.path.isfile(p):
            self.send_response(404); self._cors(); self.end_headers(); return
        meta = {}
        if os.path.exists(p + ".meta.json"):
            meta = json.load(open(p + ".meta.json"))
        data = open(p, "rb").read()
        self.send_response(200); self._cors()
        self.send_header("Content-Type", meta.get("content-type") or "application/octet-stream")
        self.send_header("Content-Length", str(len(data))); self.end_headers()
        if not head:
            self.wfile.write(data)

    def do_HEAD(self):
        self.do_GET(head=True)

    def do_DELETE(self):
        p = self._path()
        for x in (p, p + ".meta.json"):
            if os.path.exists(x):
                os.remove(x)
        self.send_response(204); self._cors(); self.end_headers()

    def log_message(self, fmt, *args):
        sys.stdout.write("[s3] " + fmt % args + "\n"); sys.stdout.flush()


def run_s3():
    ThreadingHTTPServer(("127.0.0.1", 9910), S3Handler).serve_forever()


async def main():
    threading.Thread(target=run_s3, daemon=True).start()
    server = await asyncio.start_server(smtp_session, "127.0.0.1", 1036)
    print("qa-infra ready: smtp 127.0.0.1:1036, s3 127.0.0.1:9910", flush=True)
    async with server:
        await server.serve_forever()

asyncio.run(main())
