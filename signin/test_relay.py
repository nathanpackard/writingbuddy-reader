"""Run: python3 -m unittest discover -s signin   (no network: GitHub is a stand-in)"""
import json, sys, threading, unittest, urllib.error, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import relay

ORIGIN = "https://owner.github.io"
GOOD = {"access_token": "ghu_x", "expires_in": 28800, "refresh_token": "ghr_y", "token_type": "bearer", "client_secret": "must not leak"}


class Answers(unittest.TestCase):
    def setUp(self):
        self.sent = []
        self.relay = relay.Relay("id1", "SECRET", [ORIGIN], trade=lambda form: (self.sent.append(form), GOOD)[1])

    def post(self, path, body, origin=ORIGIN):
        return self.relay.answer(path, origin, json.dumps(body).encode() if not isinstance(body, bytes) else body)

    def test_a_code_becomes_a_token_with_the_secret_added_here_and_nothing_extra_returned(self):
        status, body = self.post("/token", {"code": "c", "redirect_uri": ORIGIN + "/writingbuddy-reader/", "code_verifier": "v" * 43})
        self.assertEqual(status, 200)
        self.assertEqual(set(body), {"access_token", "expires_in", "refresh_token", "token_type"})
        self.assertEqual(self.sent[0]["client_secret"], "SECRET")
        self.assertEqual(self.sent[0]["code_verifier"], "v" * 43)
        self.assertNotIn("SECRET", json.dumps(body))

    def test_a_refresh_uses_the_refresh_grant(self):
        self.assertEqual(self.post("/refresh", {"refresh_token": "ghr_y"})[0], 200)
        self.assertEqual((self.sent[0]["grant_type"], self.sent[0]["refresh_token"]), ("refresh_token", "ghr_y"))

    def test_other_pages_are_refused_before_github_is_asked(self):
        for origin in ("https://evil.example", "", "null", ORIGIN + ".evil.example"):
            self.assertEqual(self.post("/token", {"code": "c", "redirect_uri": ORIGIN + "/", "code_verifier": "v"}, origin)[0], 403)
        self.assertEqual(self.sent, [])

    def test_a_sign_in_cannot_return_to_another_site(self):
        for back in ("https://evil.example/", "https://owner.github.io.evil.example/", "http://owner.github.io/", "javascript:1", "//evil.example"):
            self.assertEqual(self.post("/token", {"code": "c", "redirect_uri": back, "code_verifier": "v"})[0], 403, back)
        self.assertEqual(self.sent, [])

    def test_bad_requests_are_refused(self):
        self.assertEqual(self.post("/token", b"nope")[0], 400)
        self.assertEqual(self.post("/token", {"code": "c"})[0], 400)
        self.assertEqual(self.post("/token", {"code": 1, "redirect_uri": ORIGIN, "code_verifier": "v"})[0], 400)
        self.assertEqual(self.post("/token", {"code": "x" * 600, "redirect_uri": ORIGIN, "code_verifier": "v"})[0], 400)
        self.assertEqual(self.post("/other", {})[0], 404)
        self.assertEqual(self.sent, [])

    def test_a_refusal_from_github_is_said_without_passing_the_secret_on(self):
        self.relay.trade = lambda form: {"error": "bad_verification_code", "error_description": "The code is wrong."}
        status, body = self.post("/token", {"code": "c", "redirect_uri": ORIGIN + "/", "code_verifier": "v"})
        self.assertEqual(status, 401)
        self.assertIn("The code is wrong", body["error"])
        self.relay.trade = lambda form: {"error": "unreachable"}
        self.assertEqual(self.post("/refresh", {"refresh_token": "r"})[0], 401)

    def test_it_will_not_start_without_the_secret_or_with_any_origin_allowed(self):
        for args in (("", "s", [ORIGIN]), ("i", "", [ORIGIN]), ("i", "s", []), ("i", "s", ["*"])):
            with self.assertRaises(ValueError):
                relay.Relay(*args)


class OverHttp(unittest.TestCase):
    def setUp(self):
        self.sent = []
        r = relay.Relay("id1", "SECRET", [ORIGIN], trade=lambda form: (self.sent.append(form), GOOD)[1])
        self.server = relay.serve(r, 0)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def call(self, path, body=None, origin=ORIGIN, method="POST"):
        request = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", json.dumps(body).encode() if body is not None else None,
                                         {"Origin": origin, "Content-Type": "application/json"}, method=method)
        try:
            with urllib.request.urlopen(request, timeout=5) as r:
                return r.status, dict(r.headers), r.read()
        except urllib.error.HTTPError as e:
            return e.code, dict(e.headers), e.read()

    def test_the_page_may_read_the_answer_and_no_other_page_may(self):
        status, headers, body = self.call("/token", {"code": "c", "redirect_uri": ORIGIN + "/", "code_verifier": "v"})
        self.assertEqual((status, headers["Access-Control-Allow-Origin"], headers["Cache-Control"]), (200, ORIGIN, "no-store"))
        status, headers, _ = self.call("/token", {"code": "c", "redirect_uri": ORIGIN + "/", "code_verifier": "v"}, origin="https://evil.example")
        self.assertEqual(status, 403)
        self.assertNotIn("Access-Control-Allow-Origin", headers)

    def test_the_preflight_names_only_the_reader(self):
        status, headers, _ = self.call("/token", origin=ORIGIN, method="OPTIONS")
        self.assertEqual((status, headers["Access-Control-Allow-Origin"]), (204, ORIGIN))
        self.assertEqual(self.call("/token", origin="https://evil.example", method="OPTIONS")[0], 403)

    def test_a_large_body_is_refused_unread_and_health_answers(self):
        self.assertEqual(self.call("/token", {"code": "x" * 9000, "redirect_uri": "", "code_verifier": ""})[0], 413)
        self.assertEqual(self.call("/health", method="GET")[0], 200)
        self.assertEqual(self.sent, [])


if __name__ == "__main__":
    unittest.main()


class WithThePage(unittest.TestCase):
    """The reader's own sign-in code (signin.js, run in Node) against this relay over real HTTP, with GitHub as a stand-in."""

    def test_the_page_signs_in_and_renews_through_the_relay(self):
        import shutil, subprocess
        if not shutil.which("node"):
            self.skipTest("node is not installed")
        seen = []
        r = relay.Relay("id1", "SECRET", [ORIGIN], trade=lambda form: (seen.append(form), GOOD)[1])
        server = relay.serve(r, 0)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        script = f"""
const fs = require("fs"), vm = require("vm");
const origin = "{ORIGIN}";
const box = {{ crypto: require("crypto").webcrypto, URL, URLSearchParams, TextEncoder, btoa, Date, JSON }};
// the page's fetch always says which page it is
box.fetch = (url, o) => fetch(url, {{ ...o, headers: {{ ...o.headers, Origin: origin }} }});
vm.createContext(box);
vm.runInContext(fs.readFileSync("signin.js", "utf8") + "\\nthis.api = {{ beginSignIn, finishSignIn, renewSignIn }};", box);
const m = new Map(), store = {{ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }};
const config = {{ clientId: "id1", relay: "http://127.0.0.1:{server.server_address[1]}" }};
(async () => {{
  const go = new URL(await box.api.beginSignIn(config, "o/b", origin + "/reader/?repo=o/b", store));
  const s = await box.api.finishSignIn(config, origin + "/reader/?code=C&state=" + go.searchParams.get("state"), store, box.fetch);
  const t = await box.api.renewSignIn(config, s, box.fetch);
  console.log(JSON.stringify([s.token, s.repo, t.token]));
}})().catch((e) => {{ console.error(e); process.exit(1); }});
"""
        done = subprocess.run(["node", "-e", script], cwd=Path(__file__).resolve().parent.parent, capture_output=True, text=True, timeout=30)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(json.loads(done.stdout), ["ghu_x", "o/b", "ghu_x"])
        self.assertEqual([f.get("code_verifier") is not None for f in seen], [True, False])
        self.assertEqual(seen[0]["redirect_uri"], ORIGIN + "/reader/")
