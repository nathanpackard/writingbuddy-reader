// Run with: node tests/notes.test.js
// Checks that a comment written by addComment is read back whole by parseComments.
const assert = require("node:assert");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const box = {};
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "notes.js"), "utf8") + "\nthis.addComment = addComment; this.parseComments = parseComments;", box);
const { addComment, parseComments } = box;

let file = addComment("# Comments\n", { text: "Cut this.\nIt drags.", section: "Chapter 1", anchor: "chapter-1", passage: "It was a dark night." });
file = addComment(file, { text: "Nice image", section: "", anchor: "", passage: "Rain fell." });
const list = parseComments(file);

assert.strictEqual(list.length, 2);
assert.strictEqual(list[0].section, "Chapter 1");
assert.strictEqual(list[0].anchor, "chapter-1");
assert.strictEqual(list[0].passage, "It was a dark night.");
assert.strictEqual(list[0].text, "Cut this.\nIt drags.");
assert.strictEqual(list[1].section, "");
assert.strictEqual(list[1].anchor, "");
assert.strictEqual(list[1].text, "Nice image");
console.log("notes tests passed");
