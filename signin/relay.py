#!/usr/bin/env python3
"""The reader's sign-in relay: trades GitHub's one-time sign-in code for a token, because that trade needs the OAuth app's
client secret, which a page in a browser must not hold (and GitHub's token address refuses browsers).

It keeps nothing: no sessions, no database, and it never writes a code or token to a log. The secret comes from the
environment (the host's vault puts it there); the reader's address and GitHub's are the only places it talks to.

  GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET   the OAuth app's (secret from the vault, never in a file here)
  READER_ORIGINS                           comma-separated page origins allowed to call it, e.g. https://owner.github.io
  PORT                                     default 8801
  POST /token    {"code", "redirect_uri", "code_verifier"}  ->  {"access_token", "expires_in", "refresh_token"}
  POST /refresh  {"refresh_token"}                          ->  the same
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

GITHUB = "https://github.com/login/oauth/access_token"
MAX_BODY = 4096
FIELDS = {"/token": ("code", "redirect_uri", "code_verifier"), "/refresh": ("refresh_token",)}
SHOWN = ("access_token", "expires_in", "refresh_token", "refresh_token_expires_in", "scope", "token_type")


def trade(form):
    """Ask GitHub; returns its answer as a dict. (Replaced in tests.)"""
    request = urllib.request.Request(GITHUB, urllib.parse.urlencode(form).encode(),
                                     {"Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(request, timeout=15) as reply:
            return json.load(reply)
    except (urllib.error.URLError, OSError, ValueError):
        return {"error": "unreachable"}


class Relay:
    def __init__(self, client_id, client_secret, origins, trade=trade):
        if not client_id or not client_secret:
            raise ValueError("GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET are needed")
        self.id, self.secret, self.trade = client_id, client_secret, trade
        self.origins = {o.strip().rstrip("/") for o in origins if o.strip()}
        if not self.origins or "*" in self.origins:
            raise ValueError("READER_ORIGINS must name the reader's own address (never *)")

    def answer(self, path, origin, body):
        """(status, body) for a request. The origin must be one the reader is served from, and the sign-in must return there."""
        if origin not in self.origins:
            return 403, {"error": "This page may not sign in here."}
        if path not in FIELDS:
            return 404, {"error": "Not found."}
        try:
            given = json.loads(body)
        except ValueError:
            return 400, {"error": "Not understood."}
        if not isinstance(given, dict) or not all(isinstance(given.get(k), str) and 0 < len(given[k]) < 512 for k in FIELDS[path]):
            return 400, {"error": "Not understood."}
        form = {"client_id": self.id, "client_secret": self.secret}
        if path == "/token":
            back = urllib.parse.urlsplit(given["redirect_uri"])
            if f"{back.scheme}://{back.netloc}" not in self.origins:
                return 403, {"error": "That return address is not the reader's."}
            form.update(code=given["code"], redirect_uri=given["redirect_uri"], code_verifier=given["code_verifier"])
        else:
            form.update(grant_type="refresh_token", refresh_token=given["refresh_token"])
        reply = self.trade(form)
        if not isinstance(reply, dict) or not reply.get("access_token"):
            return 401, {"error": "GitHub did not sign you in" + (": " + str(reply.get("error_description") or reply.get("error"))[:200] if isinstance(reply, dict) and (reply.get("error_description") or reply.get("error")) else ".")}
        return 200, {k: reply[k] for k in SHOWN if k in reply}


def serve(relay, port, host="127.0.0.1"):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):   # nothing is logged: requests carry codes and tokens
            pass

        def reply(self, status, body, origin=""):
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            if origin in relay.origins:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.end_headers()
            self.wfile.write(data)

        def do_OPTIONS(self):
            origin = self.headers.get("Origin", "")
            self.send_response(204 if origin in relay.origins else 403)
            if origin in relay.origins:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", "POST")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header("Access-Control-Max-Age", "600")
            self.end_headers()

        def do_POST(self):
            origin = self.headers.get("Origin", "")
            digits = self.headers.get("Content-Length", "")
            if not digits.isdigit() or int(digits) > MAX_BODY:
                return self.reply(413, {"error": "Too large."}, origin)
            status, body = relay.answer(self.path, origin, self.rfile.read(int(digits)))
            self.reply(status, body, origin)

        def do_GET(self):
            self.reply(200 if self.path == "/health" else 404, {"ok": True} if self.path == "/health" else {"error": "Not found."})

    server = ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    return server


def main():
    try:
        relay = Relay(os.environ.get("GITHUB_CLIENT_ID", ""), os.environ.get("GITHUB_CLIENT_SECRET", ""),
                      os.environ.get("READER_ORIGINS", "").split(","))
    except ValueError as e:
        sys.exit(str(e))
    serve(relay, int(os.environ.get("PORT", "8801")), os.environ.get("HOST", "127.0.0.1")).serve_forever()


if __name__ == "__main__":
    main()
