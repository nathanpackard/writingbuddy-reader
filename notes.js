"use strict";
// Writing comments into the book's own files, and reading them back. A comment is a "###" block in the
// comments file: a title, its fields, then the comment itself. This is a guess at WritingBuddy's comment
// format; change it here (addComment and parseComments) if the app's differs.

const two = (n) => String(n).padStart(2, "0");
const today = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

function addComment(file, { text, section, anchor, passage }) {
  const words = text.trim().replace(/\s+/g, " ").split(" ");
  const block = [`### ${words.slice(0, 8).join(" ")}${words.length > 8 ? "…" : ""}`,
    `- **Raised:** ${today()}`,
    `- **Where:** ${section ? `§${section}` : "unknown section"}${anchor ? ` {#${anchor}}` : ""}`,
    `- **Passage:** “${passage.replace(/\s+/g, " ")}”`, "", text.trim(), ""];
  return file.replace(/\r\n?/g, "\n").replace(/\n+$/, "") + "\n\n" + block.join("\n");
}

// The comments in a file: { title, raised, section, anchor, passage, text }.
function parseComments(file) {
  const out = [];
  let cur = null;
  for (const line of file.replace(/\r\n?/g, "\n").split("\n")) {
    const head = /^### (.*)$/.exec(line);
    if (head) { out.push(cur = { title: head[1], raised: "", section: "", anchor: "", passage: "", text: "" }); continue; }
    if (!cur) continue;
    if (/^## /.test(line)) { cur = null; continue; }
    const field = /^- \*\*(Raised|Where|Passage):\*\* (.*)$/.exec(line);
    if (field?.[1] === "Raised") cur.raised = field[2];
    else if (field?.[1] === "Where") {
      const m = /^(?:§(.*?))?(?: ?\{#(.*)\})?$/.exec(field[2]);
      cur.section = m?.[1] || ""; cur.anchor = m?.[2] || "";
    } else if (field) cur.passage = field[2].replace(/^“|”$/g, "");
    else cur.text += line + "\n";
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
