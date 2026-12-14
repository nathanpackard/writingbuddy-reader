"use strict";
// Comments, in the form WritingBuddy keeps them (docs/comments.md): under "## Open" (or Later, Done),
// each comment is a "###" heading with an id line, "- **Field:** value" lines (Stage, Added, Section
// as the heading's anchor), then the note in the author's own words. The reader adds a "Passage" field,
// so a comment can point at the exact sentence.

const two = (n) => String(n).padStart(2, "0");
const today = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const newId = () => "c-" + [...crypto.getRandomValues(new Uint8Array(4))].map((b) => two(b.toString(16))).join("");

// Add a comment at the end of "## Open". todo: mark it for Arthur to work on.
function addComment(file, { text, section, passage, kind, todo = false, id = newId() }) {
  const first = text.trim().split("\n")[0].trim();
  const block = [`### ${first.length > 90 ? first.slice(0, 89) + "…" : first}`, `<!-- id:${id} -->`,
    ...(todo ? ["- **Stage:** todo"] : []), `- **Added:** ${today()}`,
    ...(kind && kind !== "comment" ? [`- **Kind:** ${kind}`] : []),
    ...(section ? [`- **Section:** ${section}`] : []), ...(passage ? [`- **Passage:** “${passage.replace(/\s+/g, " ")}”`] : []),
    "", text.trim(), ""];
  const lines = toLines(file);
  insertInto(lines, "Open", block.slice(0, -1));
  return fromLines(lines);
}

// A reader note: not a comment to work on, but what a reader felt, kept with the book's other responses.
function addResponse(file, { text, section, anchor, name, passage }) {
  const d = new Date();
  return file + [`## ${today(d)} ${two(d.getHours())}:${two(d.getMinutes())} — note — ${section || "unknown section"}`, "",
    ...(anchor ? [`- **Where:** \`${name}\` {#${anchor}}`] : []), `- **Passage:** “${passage}”`, "", text.trim(), "", ""].join("\n");
}

const toLines = (file) => file.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
const fromLines = (lines) => lines.join("\n").replace(/\n+$/, "") + "\n";

// Put a block at the end of a "## group" section (made if missing), after its last comment.
function insertInto(lines, group, block) {
  let start = lines.findIndex((l) => l.trimEnd().toLowerCase() === "## " + group.toLowerCase());
  if (start < 0) start = lines.push("", "## " + group) - 1;
  let end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  if (end < 0) end = lines.length;
  while (end > start + 1 && !lines[end - 1].trim()) end--;
  lines.splice(end, 0, "", ...block);
}

// Where a comment sits: its "###" line, id line, and the end of its lines (without trailing blanks).
function blockOf(lines, id) {
  const at = lines.findIndex((l) => l.trim() === `<!-- id:${id} -->`);
  if (at < 1 || !lines[at - 1].startsWith("### ")) return null;
  let end = lines.findIndex((l, i) => i > at && /^#{1,3} /.test(l));
  if (end < 0) end = lines.length;
  while (end > at + 1 && !lines[end - 1].trim()) end--;
  return { head: at - 1, id: at, end };
}

// Change a comment's note (body) and/or its Stage ("todo", or "" for none). Null if it isn't there.
function editComment(file, id, { body, stage }) {
  const lines = toLines(file);
  let b = blockOf(lines, id);
  if (!b) return null;
  if (body !== undefined) {
    let blank = lines.findIndex((l, i) => i > b.id && i < b.end && !l.trim());
    if (blank < 0) blank = b.end;
    lines.splice(blank, b.end - blank, "", ...body.trim().split("\n"));
    b = blockOf(lines, id);
  }
  if (stage !== undefined) {
    let blank = lines.findIndex((l, i) => i > b.id && i < b.end && !l.trim());
    if (blank < 0) blank = b.end;
    for (let i = blank - 1; i > b.id; i--) if (/^- \*\*Stage:\*\*/.test(lines[i])) lines.splice(i, 1);
    if (stage) lines.splice(b.id + 1, 0, `- **Stage:** ${stage}`);
  }
  return fromLines(lines);
}

// Move a comment to another group (Open, Later, Done, Let go), at its end. Null if it isn't there.
function moveComment(file, id, group, { clearStage = false } = {}) {
  const lines = toLines(file);
  const b = blockOf(lines, id);
  if (!b) return null;
  let block = lines.slice(b.head, b.end);
  lines.splice(b.head, b.end - b.head);
  if (!lines[b.head]?.trim() && !lines[b.head - 1]?.trim()) lines.splice(b.head, 1);  // one blank, not two
  if (clearStage) block = block.filter((l, i) => !(i > 0 && /^- \*\*Stage:\*\*/.test(l)));
  insertInto(lines, group, block);
  return fromLines(lines);
}

// The comments in a file: { title, id, group, stage, added, section, passage, text }.
function parseComments(file) {
  const out = [];
  let group = "", cur = null, fields = true;
  for (const line of file.replace(/\r\n?/g, "\n").split("\n")) {
    const g = /^## (.*)$/.exec(line), head = /^### (.*)$/.exec(line);
    if (g) { group = g[1].trim(); cur = null; continue; }
    if (head) { out.push(cur = { title: head[1].trim(), id: "", group, stage: "", added: "", section: "", passage: "", text: "", body: "" }); fields = true; continue; }
    if (!cur) continue;
    const id = /^<!-- id:(\S+) -->$/.exec(line);
    const field = fields && /^- \*\*(Stage|Added|Section|Passage):\*\* (.*)$/.exec(line);
    if (id) cur.id = id[1];
    else if (field) cur[field[1].toLowerCase()] = field[1] === "Passage" ? field[2].replace(/^“|”$/g, "") : field[2].trim();
    else {
      // The field lines run from the id to the first blank line; other fields (Kind, Why held…) are kept as text.
      if (!line.trim()) fields = false;
      cur.text += line + "\n";
      if (!fields) cur.body += line + "\n";  // the note itself, after the field lines
    }
  }
  return out.map((c) => ({ ...c, text: c.text.trim(), body: c.body.trim() }));
}

// Delete a block's lines, and a blank line with them. Null if they no longer read as they did.
function deleteLines(text, line, nlines, src) {
  const marked = replaceLines(text, line, nlines, src, "\u0000");
  if (marked === null) return null;
  const blank = "(?:\\r\\n|\\n)[ \\t]*(?=\\r\\n|\\n)";
  return marked.includes("\u0000\n") || marked.includes("\u0000\r\n")
    ? marked.replace(new RegExp(`\u0000(?:${blank})?(?:\\r\\n|\\n)`), "")
    : marked.replace(/(?:\r?\n)?\u0000/, "");
}
