"use strict";
// Comments, in the form WritingBuddy keeps them (docs/comments.md): under "## Open" (or Later, Done),
// each comment is a "###" heading with an id line, "- **Field:** value" lines (Stage, Added, Section
// as the heading's anchor), then the note in the author's own words. The reader adds a "Passage" field,
// so a comment can point at the exact sentence.

const two = (n) => String(n).padStart(2, "0");
const today = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const newId = () => "c-" + [...crypto.getRandomValues(new Uint8Array(4))].map((b) => two(b.toString(16))).join("");

// Add a comment at the end of "## Open". todo: mark it for Arthur to work on.
function addComment(file, { text, section, passage, todo = false, id = newId() }) {
  const first = text.trim().split("\n")[0].trim();
  const block = [`### ${first.length > 90 ? first.slice(0, 89) + "…" : first}`, `<!-- id:${id} -->`,
    ...(todo ? ["- **Stage:** todo"] : []), `- **Added:** ${today()}`,
    ...(section ? [`- **Section:** ${section}`] : []), ...(passage ? [`- **Passage:** “${passage.replace(/\s+/g, " ")}”`] : []),
    "", text.trim(), ""];
  const lines = file.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  let open = lines.findIndex((l) => /^## open\s*$/i.test(l));
  if (open < 0) open = lines.push("", "## Open") - 1;
  let end = lines.findIndex((l, i) => i > open && l.startsWith("## "));
  if (end < 0) end = lines.length;
  while (end > open + 1 && !lines[end - 1].trim()) end--;  // after the last comment, before the blank lines
  lines.splice(end, 0, "", ...block.slice(0, -1));
  return lines.join("\n").replace(/\n+$/, "") + "\n";
}

// The comments in a file: { title, id, group, stage, added, section, passage, text }.
function parseComments(file) {
  const out = [];
  let group = "", cur = null, fields = true;
  for (const line of file.replace(/\r\n?/g, "\n").split("\n")) {
    const g = /^## (.*)$/.exec(line), head = /^### (.*)$/.exec(line);
    if (g) { group = g[1].trim(); cur = null; continue; }
    if (head) { out.push(cur = { title: head[1].trim(), id: "", group, stage: "", added: "", section: "", passage: "", text: "" }); fields = true; continue; }
    if (!cur) continue;
    const id = /^<!-- id:(\S+) -->$/.exec(line);
    const field = fields && /^- \*\*(Stage|Added|Section|Passage):\*\* (.*)$/.exec(line);
    if (id) cur.id = id[1];
    else if (field) cur[field[1].toLowerCase()] = field[1] === "Passage" ? field[2].replace(/^“|”$/g, "") : field[2].trim();
    else {
      // The field lines run from the id to the first blank line; other fields (Kind, Why held…) are kept as text.
      if (!line.trim()) fields = false;
      cur.text += line + "\n";
    }
  }
  return out.map((c) => ({ ...c, text: c.text.trim() }));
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
