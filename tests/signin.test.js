// Run with: node tests/signin.test.js
const assert = require("node:assert");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const box = { crypto: require("node:crypto").webcrypto, URL, URLSearchParams, TextEncoder, btoa, Date, JSON };
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "signin.js"), "utf8") + "\nthis.api = { beginSignIn, finishSignIn, renewSignIn };", box);
const { beginSignIn, finishSignIn, renewSignIn } = box.api;

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), has: (k) => m.has(k) }; };
const config = { clientId: "Iv1.abc", relay: "https://relay.example/" };
const here = "https://owner.github.io/writingbuddy-reader/?repo=o/b";
const reply = (status, body) => async () => ({ ok: status < 300, status, json: async () => body });

(async () => {
  // The trip out: PKCE, a state, the page's own address without its query, and the repository remembered.
  const store = memory();
  const go = new URL(await beginSignIn(config, "o/b", here, store));
  assert.strictEqual(go.origin + go.pathname, "https://github.com/login/oauth/authorize");
  assert.strictEqual(go.searchParams.get("client_id"), "Iv1.abc");
  assert.strictEqual(go.searchParams.get("redirect_uri"), "https://owner.github.io/writingbuddy-reader/");
  assert.strictEqual(go.searchParams.get("code_challenge_method"), "S256");
  const pending = JSON.parse(store.getItem("wb.signin.pending"));
  assert.strictEqual(go.searchParams.get("state"), pending.state);
  assert.strictEqual(pending.repo, "o/b");
  const want = require("node:crypto").createHash("sha256").update(pending.verifier).digest("base64url");
  assert.strictEqual(go.searchParams.get("code_challenge"), want);          // (the challenge is the verifier's hash; the verifier itself never goes to GitHub's page)
  assert.ok(pending.verifier.length >= 43);

  // The trip back: the code and the verifier go to the relay, the token is returned, nothing is left in storage.
  let sent;
  const call = async (url, o) => (sent = { url, body: JSON.parse(o.body) }, { ok: true, json: async () => ({ access_token: "ghu_1", refresh_token: "ghr_1", expires_in: 3600 }) });
  const session = await finishSignIn(config, `https://owner.github.io/writingbuddy-reader/?code=C&state=${pending.state}`, store, call);
  assert.strictEqual(sent.url, "https://relay.example/token");
  assert.deepStrictEqual(sent.body, { code: "C", redirect_uri: "https://owner.github.io/writingbuddy-reader/", code_verifier: pending.verifier });
  assert.strictEqual(session.token, "ghu_1");
  assert.strictEqual(session.repo, "o/b");
  assert.ok(session.expires > Date.now() + 3500 * 1000);
  assert.ok(!store.has("wb.signin.pending"));

  // Not a return from GitHub: nothing happens, and storage is left alone.
  assert.strictEqual(await finishSignIn(config, here, memory(), call), null);

  // A return nobody here asked for (a wrong or missing state, or used twice) is refused without calling the relay.
  const store2 = memory();
  await beginSignIn(config, "o/b", here, store2);
  let called = false;
  const spy = async () => { called = true; return { ok: true, json: async () => ({}) }; };
  await assert.rejects(finishSignIn(config, "https://x/?code=C&state=WRONG", store2, spy), /not started here/);
  await assert.rejects(finishSignIn(config, "https://x/?code=C&state=WRONG", store2, spy), /not started here/);
  assert.ok(!called);

  // GitHub's refusal and the relay's are said, in the person's terms.
  const store3 = memory();
  await beginSignIn(config, "o/b", here, store3);
  const st = JSON.parse(store3.getItem("wb.signin.pending")).state;
  await assert.rejects(finishSignIn(config, `https://x/?error=access_denied&error_description=You%20said%20no&state=${st}`, store3, spy), /You said no/);
  await beginSignIn(config, "o/b", here, store3);
  const st2 = JSON.parse(store3.getItem("wb.signin.pending")).state;
  await assert.rejects(finishSignIn(config, `https://x/?code=C&state=${st2}`, store3, reply(401, { error: "GitHub did not sign you in." })), /did not sign you in/);
  await beginSignIn(config, "o/b", here, store3);
  const st3 = JSON.parse(store3.getItem("wb.signin.pending")).state;
  await assert.rejects(finishSignIn(config, `https://x/?code=C&state=${st3}`, store3, async () => { throw new Error("offline"); }), /can't be reached/);

  // Renewing keeps the repository and takes the new tokens.
  const renewed = await renewSignIn(config, session, async (url, o) => (sent = { url, body: JSON.parse(o.body) }, { ok: true, json: async () => ({ access_token: "ghu_2", refresh_token: "ghr_2", expires_in: 3600 }) }));
  assert.strictEqual(sent.url, "https://relay.example/refresh");
  assert.deepStrictEqual(sent.body, { refresh_token: "ghr_1" });
  assert.deepStrictEqual([renewed.repo, renewed.token, renewed.refresh], ["o/b", "ghu_2", "ghr_2"]);
  await assert.rejects(renewSignIn(config, session, reply(401, {})), /ran out/);
  console.log("signin: ok");
})().catch((e) => { console.error(e); process.exit(1); });
