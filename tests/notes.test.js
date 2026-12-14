// Run with: node tests/notes.test.js
// Checks that comments written by addComment sit under "## Open" and are read back whole by parseComments,
// and that comments in WritingBuddy's own form are read correctly.
const assert = require("node:assert");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const box = { crypto: require("node:crypto").webcrypto };
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "notes.js"), "utf8") + "\nthis.addComment = addComment; this.parseComments = parseComments; this.editComment = editComment; this.moveComment = moveComment; this.addResponse = addResponse;", box);
const { addComment, editComment, moveComment } = box;
// (made in the sandbox, its lists aren't this file's kind of list: copy them over before comparing)
const parseComments = (text) => JSON.parse(JSON.stringify(box.parseComments(text)));

const app = `# Comments

Intro text.

## Open

### Chapter 4: restructure
<!-- id:t-b6a42ad7 -->
- **Stage:** todo
- **Added:** 2026-11-10
- **Section:** 1.6-participatory-authorship

Restructure it.
Second line.

### Gods and Machines
<!-- id:c-47b4e149 -->
- **Kind:** idea
- **Why held:** needs the argument.
- **Section:** 8.2-frameworks-for-understanding-the-world
- **Added:** 2026-11-27

An idea body.

## Later

### Someday
<!-- id:t-00000001 -->
- **Added:** 2026-11-11

Later thing.
`;
let file = addComment(app, { text: "Cut this.\nIt drags.", section: "chapter-1", passage: "It was a dark night.", id: "c-12345678" });
file = addComment(file, { text: "Mark for Arthur", todo: true, id: "c-87654321" });
const list = parseComments(file);

assert.deepStrictEqual(list.map((c) => c.group), ["Open", "Open", "Open", "Open", "Later"]);
assert.strictEqual(list[0].section, "1.6-participatory-authorship");
assert.strictEqual(list[0].stage, "todo");
assert.strictEqual(list[0].text, "Restructure it.\nSecond line.");
// other fields (Kind, Why held) may come before Section; the section must still be found
assert.strictEqual(list[1].section, "8.2-frameworks-for-understanding-the-world");
assert.strictEqual(list[1].added, "2026-11-27");
assert.ok(list[1].text.endsWith("An idea body."));
assert.strictEqual(list[2].title, "Cut this.");
assert.strictEqual(list[2].id, "c-12345678");
assert.strictEqual(list[2].stage, "");
assert.strictEqual(list[2].section, "chapter-1");
assert.strictEqual(list[2].passage, "It was a dark night.");
assert.strictEqual(list[2].text, "Cut this.\nIt drags.");
assert.strictEqual(list[3].stage, "todo");
assert.strictEqual(list[4].title, "Someday");
assert.ok(file.indexOf("Mark for Arthur") < file.indexOf("## Later"));

assert.ok(parseComments(addComment("# Comments\n", { text: "First" }))[0].group === "Open");

// The note is read apart from the field lines, and can be edited without touching them.
assert.strictEqual(list[1].body, "An idea body.");
const edited = parseComments(editComment(file, "c-47b4e149", { body: "New note.\nTwo lines." }));
assert.strictEqual(edited[1].body, "New note.\nTwo lines.");
assert.strictEqual(edited[1].section, "8.2-frameworks-for-understanding-the-world");
assert.strictEqual(edited.length, 5);

// Stage can be set and cleared.
const marked = parseComments(editComment(file, "c-47b4e149", { stage: "todo" }));
assert.strictEqual(marked[1].stage, "todo");
assert.strictEqual(marked[1].body, "An idea body.");
assert.strictEqual(parseComments(editComment(editComment(file, "c-47b4e149", { stage: "todo" }), "c-47b4e149", { stage: "" }))[1].stage, "");
assert.strictEqual(parseComments(editComment(file, "t-b6a42ad7", { stage: "" }))[0].stage, "");

// A comment can move between groups, and keeps its text.
const later = parseComments(moveComment(file, "c-12345678", "Later"));
assert.strictEqual(later.length, 5);
assert.strictEqual(later.find((c) => c.id === "c-12345678").group, "Later");
assert.strictEqual(later.find((c) => c.id === "c-12345678").text, "Cut this.\nIt drags.");
const done = parseComments(moveComment(file, "t-b6a42ad7", "Done", { clearStage: true }));
assert.strictEqual(done.find((c) => c.id === "t-b6a42ad7").group, "Done");
assert.strictEqual(done.find((c) => c.id === "t-b6a42ad7").stage, "");
assert.strictEqual(editComment(file, "c-nope", { body: "x" }), null);
assert.strictEqual(moveComment(file, "c-nope", "Done"), null);
// The kind of comment is kept (a plain comment needs none), and a reader note goes its own way.
assert.ok(addComment("# Comments\n", { text: "Why?", kind: "question" }).includes("- **Kind:** question"));
assert.ok(!addComment("# Comments\n", { text: "Why?", kind: "comment" }).includes("Kind"));
const noted = box.addResponse("# Reader Responses\n\n", { text: "Loved it", section: "Chapter 1", anchor: "chapter-1", name: "one.md", passage: "It was night." });
assert.ok(noted.startsWith("# Reader Responses\n\n## ") && noted.includes("— note — Chapter 1") && noted.includes("{#chapter-1}") && noted.includes("Loved it"));

console.log("notes tests passed");
