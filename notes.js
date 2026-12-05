"use strict";
// Writing comments into the book's own files, in the forms WritingBuddy reads: ideas go under
// Captured in the ideas file (app/ideas.py), notes into the reader responses (app/portal.py).

const CAPTURED = "## Captured (not yet weighed)";
const two = (n) => String(n).padStart(2, "0");
const today = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

function addIdea(file, { text, kind, section, anchor, passage }) {
  const words = text.trim().replace(/\s+/g, " ").split(" ");
  const [first, ...rest] = text.trim().split("\n");
  const block = [`### ${words.slice(0, 8).join(" ")}${words.length > 8 ? "…" : ""}`,
    `- **Raised:** ${today()}${section ? `, while reading §${section}` : ""}`, `- **Kind:** ${kind}`, `- **Idea:** ${first.trim()}`,
    ...rest.map((l) => (l.trim() ? `  > ${l.trim()}` : "  >")),
    ...(passage ? ["  >", `  > On the passage: “${passage}”`] : []),
    `- **Likely home:** ${anchor ? `§${section} {#${anchor}}` : "unknown"}`,
    "- **Status:** captured in the reader portal; not yet weighed"];
  const lines = file.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const isCaptured = (l) => l.toLowerCase().startsWith("## captured");
  let start = lines.findIndex(isCaptured);
  if (start < 0) {  // before the other lists, where the app would put it
    const later = lines.findIndex((l) => /^## (open|decided|placed|released)/i.test(l));
    start = later < 0 ? lines.push("", CAPTURED) - 1 : (lines.splice(later, 0, CAPTURED, ""), later);
  }
  let end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  if (end < 0) end = lines.length;
  const body = lines.slice(start + 1, end).filter((l) => l.trim() !== "_None yet._").join("\n").replace(/^\n+|\n+$/g, "");
  lines.splice(start + 1, end - start - 1, "", ...(body ? [body, ""] : []), ...block, "");
  return lines.join("\n").replace(/\n+$/, "") + "\n";
}

function addResponse(file, { text, section, anchor, name, passage }) {
  const d = new Date();
  return file + [`## ${today(d)} ${two(d.getHours())}:${two(d.getMinutes())} — note — ${section || "unknown section"}`, "",
    ...(anchor ? [`- **Where:** \`${name}\` {#${anchor}}`] : []), `- **Passage:** “${passage}”`, "", text.trim(), "", ""].join("\n");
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
