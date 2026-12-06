// Run with: node tests/bookmarks.test.js
// Checks the rows of the bookmarks list: book order, section names, and that it is rebuilt from the
// current bookmarks each time (so a removed one is gone and an empty list is empty).
const assert = require("node:assert");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const box = {};
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "bookmarks.js"), "utf8") + "\nthis.bookmarkRows = bookmarkRows;", box);
const { bookmarkRows } = box;

const items = [{ t: "A", sec: 0 }, { t: "B", sec: 0 }, { t: "C", sec: 1 }, { t: "D", sec: -1 }];
const sections = [{ title: "One" }, { title: "Two" }];
const restore = (b) => items.findIndex((it) => it.t === b.t);

const list = [{ t: "C" }, { t: "A" }, { t: "D" }];
const rows = bookmarkRows(list, restore, items, sections);
assert.deepStrictEqual(rows.map((r) => r.text), ["A", "C", "D"]);  // book order
assert.deepStrictEqual(rows.map((r) => r.section), ["One", "Two", ""]);  // D is before any section
assert.strictEqual(rows[0].b, list[1]);  // the row keeps its bookmark, so it can be removed

list.splice(list.indexOf(rows[1].b), 1);  // remove C
assert.deepStrictEqual(bookmarkRows(list, restore, items, sections).map((r) => r.text), ["A", "D"]);
assert.deepStrictEqual(bookmarkRows([], restore, items, sections), []);
console.log("bookmarks tests passed");
