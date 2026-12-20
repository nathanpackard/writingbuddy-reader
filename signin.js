"use strict";
// "Sign in with GitHub": the page sends the person to GitHub, GitHub sends them back with a one-time code, and the
// sign-in relay (signin/relay.py, which holds the OAuth app's secret) trades it for a token. The token is kept in this
// page's memory only, so closing the tab signs out; one tap on the button signs in again.

const SIGNIN_KEY = "wb.signin.pending";   // sessionStorage: survives the trip to GitHub and back, holds nothing secret to others

function randomText(bytes) {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function challengeOf(verifier) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return btoa(String.fromCharCode(...hash)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Where GitHub sends the person back to: this page, without what a previous sign-in left in its address.
const returnAddress = (here) => { const u = new URL(here); u.search = ""; u.hash = ""; return u.href; };

// The address of GitHub's sign-in page for this book; remembers what is needed to finish (sessionStorage `store`).
async function beginSignIn(config, repo, here, store) {
  const verifier = randomText(48), state = randomText(24);
  store.setItem(SIGNIN_KEY, JSON.stringify({ state, verifier, repo }));
  const q = new URLSearchParams({ client_id: config.clientId, redirect_uri: returnAddress(here), state,
    code_challenge: await challengeOf(verifier), code_challenge_method: "S256" });
  return "https://github.com/login/oauth/authorize?" + q;
}

// Called on every load: when the address carries GitHub's answer, finish signing in. Returns null when this is not a
// return from GitHub, else { repo, token, expires } or throws with what to tell the person. The code leaves the address either way.
async function finishSignIn(config, here, store, call = fetch) {
  const u = new URL(here), code = u.searchParams.get("code"), state = u.searchParams.get("state"), refused = u.searchParams.get("error");
  if (!state || !(code || refused)) return null;
  const pending = JSON.parse(store.getItem(SIGNIN_KEY) || "null");
  store.removeItem(SIGNIN_KEY);
  if (!pending || pending.state !== state) throw new Error("That sign-in was not started here. Tap Sign in with GitHub again.");
  if (refused) throw new Error("GitHub did not sign you in" + (u.searchParams.get("error_description") ? ": " + u.searchParams.get("error_description") : "."));
  let r;
  try {
    r = await call(config.relay.replace(/\/+$/, "") + "/token", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, redirect_uri: returnAddress(here), code_verifier: pending.verifier }) });
  } catch { throw new Error("The sign-in service can't be reached. Try again, or use a token."); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) throw new Error(body.error || "The sign-in service refused. Try again.");
  return { repo: pending.repo, token: body.access_token, refresh: body.refresh_token || null, expires: body.expires_in ? Date.now() + body.expires_in * 1000 : null };
}

// A new token from the refresh token, before the old one runs out. Returns the same shape, or throws.
async function renewSignIn(config, session, call = fetch) {
  const r = await call(config.relay.replace(/\/+$/, "") + "/refresh", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh }) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) throw new Error("Your sign-in ran out. Tap Sign in with GitHub again.");
  return { repo: session.repo, token: body.access_token, refresh: body.refresh_token || session.refresh, expires: body.expires_in ? Date.now() + body.expires_in * 1000 : null };
}
