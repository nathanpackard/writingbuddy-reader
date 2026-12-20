// Run with: node tests/config.test.js
// The page may only reach the sign-in relay if its content policy names it, and the sign-in must never be half set.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const config = fs.readFileSync(path.join(root, "signin-config.js"), "utf8");
const get = (k) => (config.match(new RegExp(k + ': "([^"]*)"')) || [])[1];
const clientId = get("clientId"), relay = get("relay");

assert.strictEqual(!!clientId, !!relay, "set both the client id and the relay, or neither");
const connect = html.match(/connect-src ([^;"]*)/)[1].split(/\s+/);
if (relay) {
  assert.ok(relay.startsWith("https://"), "the relay must be https");
  assert.ok(connect.includes(new URL(relay).origin), "index.html's connect-src must name the relay: " + new URL(relay).origin);
}
assert.ok(!connect.includes("*") && !connect.includes("https:"), "connect-src stays specific");
assert.ok(html.indexOf("signin-config.js") < html.indexOf("signin.js") && html.indexOf("signin.js") < html.indexOf("reader.js"), "scripts load in order");
assert.ok(!/client_?secret/i.test(config + fs.readFileSync(path.join(root, "signin.js"), "utf8") + fs.readFileSync(path.join(root, "reader.js"), "utf8")), "the page never holds the secret");
console.log("config: ok");
