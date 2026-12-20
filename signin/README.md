# Sign in with GitHub

The reader can sign people in with GitHub instead of a pasted token. GitHub will only trade its one-time sign-in code for a
token if the request carries the OAuth app's **client secret**, and a page in a browser must not hold a secret (nor does GitHub's
token address accept browsers). So `relay.py` does that one trade for the page, and nothing else.

## What it does and does not do
- Holds `GITHUB_CLIENT_SECRET` (from the host's vault, never a file in this repository) and adds it to the trade.
- Answers only the reader's own address (`READER_ORIGINS`, never `*`), and only for sign-ins that return there.
- Keeps nothing and logs nothing: no sessions, no database, no request lines (they carry codes and tokens).
- The page keeps the token in its memory only, renews it from the refresh token, and loses it when the tab closes.

## To turn it on (the creator does these; nothing here does them)
1. On GitHub, register a **GitHub App** (not a classic OAuth app, so the sign-in's tokens expire and the permissions are the book's
   repository's only): Contents *Read-only* (add *Read and write* for editors), callback URL = the reader's address
   (`https://OWNER.github.io/writingbuddy-reader/`), "Expire user authorization tokens" on, "Request user authorization during
   installation" off. Install it on the book's repository. Generate a client secret.
2. Run the relay somewhere the reader's page can reach over https, with `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` (from the vault),
   `READER_ORIGINS=https://OWNER.github.io` and `PORT`. `GET /health` answers `{"ok": true}`.
3. Put the client id and the relay's address in `signin-config.js`, and the relay's origin in `index.html`'s `connect-src`
   (`node tests/config.test.js` fails until both are done together), and the relay's host under `reach` → `network` in `bugalug.json`.

PKCE (`code_challenge` / `code_verifier`) is sent as GitHub's documentation describes; check the first real sign-in end to end.

## Tests
`python3 -m unittest discover -s signin` (the relay, over real HTTP, and the page's own sign-in code in Node against it) and
`node tests/signin.test.js`, `node tests/config.test.js`.
