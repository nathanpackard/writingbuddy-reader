"use strict";
// The manuscript's Markdown → reader blocks, in the browser. A port of the parser in app/portal.py
// (parse_file and friends); tests/unit/test_web.py checks the two agree.

const HEADING = /^(#{1,6})\s*(.*?)\s*(?:\{#([^}]*)\})?\s*$/;
const LIST_ITEM = /^(\s*)(?:[-*+]|\d+\.)\s+(.*)$/;
const TABLE_SEP = /^\|?\s*:?-{2,}/;
const PLACEHOLDER = "[text here]";
const ABBREVIATIONS = ["e.g.", "i.e.", "Mr.", "Mrs.", "Ms.", "Dr.", "St.", "vs.", "etc.", "cf.", "Jr.", "Sr.", "Prof.", "No."];
const SENTENCE_END = /(?<=[.!?…])(["”’)\]*_]*)\s+(?=["“‘(\[*_]*[A-Z0-9])/g;
const LINE_BREAK = /(\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029])/;  // where Python's splitlines breaks

const unescapeMd = (s) => s.replace(/\\([\\`*_{}\[\]()#+\-.!|>~])/g, "$1");
const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function inlineHtml(md) {
  return escapeHtml(unescapeMd(md))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, href) =>
      /^(#|https?:|mailto:)/i.test(href) ? `<a href="${href.replace(/"/g, "&quot;")}">${text}</a>` : text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(?<![\p{L}\p{N}_*])\*(?!\s)(.+?)(?<!\s)\*(?![\p{L}\p{N}_*])/gu, "<em>$1</em>")
    .replace(/(?<![\p{L}\p{N}_])_(?!\s)(.+?)(?<!\s)_(?![\p{L}\p{N}_])/gu, "<em>$1</em>")
    .replaceAll(PLACEHOLDER, '<span class="placeholder">[text here]</span>');
}

function plainText(md) {
  return unescapeMd(md)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|(?<![\p{L}\p{N}_])\*|\*(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])_|_(?![\p{L}\p{N}_])/gu, "")
    .replace(/\s+/g, " ").trim();
}

function splitSentences(md) {
  md = md.trim();
  if (!md) return [];
  const parts = [];
  let start = 0;
  for (const m of md.matchAll(SENTENCE_END)) {
    const chunk = md.slice(start, m.index + m[1].length);
    if (ABBREVIATIONS.some((a) => chunk.trimEnd().endsWith(a))) continue;
    parts.push(chunk);
    start = m.index + m[0].length;
  }
  parts.push(md.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

const sentences = (md) => splitSentences(md).map((s) => {
  const t = plainText(s);
  return { h: inlineHtml(s), t: t.includes(PLACEHOLDER) ? "" : t };
});

const slugify = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, "-").replace(/^-+|-+$/g, "");

function splitLines(text) {
  const lines = text.split(LINE_BREAK).filter((_, i) => i % 2 === 0);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function parseMarkdown(text) {
  const blocks = [], lines = splitLines(text);
  let i = 0, start = 0;
  const add = (b) => {
    b.line = start;
    b.nlines = Math.max(1, i - start + 1);
    b.src = lines.slice(start - 1, start - 1 + b.nlines).join("\n");
    blocks.push(b);
  };
  while (i < lines.length) {
    const line = lines[i], stripped = line.trim();
    if (!stripped) { i++; continue; }
    start = i + 1;
    let m = stripped.match(HEADING);
    if (m) {
      const t = m[2].trim();
      if (t) add({ type: "heading", level: m[1].length, html: inlineHtml(t), t: plainText(t), anchor: m[3] || slugify(plainText(t)) });
      i++;
      continue;
    }
    m = stripped.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (m) { add({ type: "image", alt: m[1], path: m[2] }); i++; continue; }
    if (stripped.startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const row = lines[i].trim();
        if (!TABLE_SEP.test(row)) rows.push(row.replace(/^\|+|\|+$/g, "").split("|").map((c) => c.trim()));
        i++;
      }
      add({ type: "table", rows: rows.map((r) => r.map(inlineHtml)), sents: rows.map((r) => ({ h: "", t: r.filter(Boolean).map(plainText).join(". ") })) });
      continue;
    }
    if (stripped.startsWith(">")) {
      const quote = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) { quote.push(lines[i].trim().replace(/^>+/, "").trim()); i++; }
      add({ type: "quote", sents: sentences(quote.join(" ")) });
      continue;
    }
    m = line.match(LIST_ITEM);
    if (m) {
      const depth = Math.floor(m[1].replace(/\t/g, "    ").length / 2);
      add({ type: "li", depth: Math.min(depth, 4), sents: sentences(m[2]) });
      i++;
      continue;
    }
    if (/^\[[^\]]+\]\(#[^)]*\)$/.test(stripped)) add({ type: "toc", html: inlineHtml(stripped) });
    else add({ type: "p", sents: sentences(stripped) });
    i++;
  }
  return blocks;
}

// Replace a block's lines with new text, leaving every other byte of the file as it was.
// Returns null if those lines no longer read as they did (src).
function replaceLines(text, line, nlines, src, replacement) {
  const parts = text.split(LINE_BREAK);  // line, break, line, break, …
  const from = (line - 1) * 2, to = from + (nlines - 1) * 2 + 1;
  if (parts.slice(from, to).filter((_, i) => i % 2 === 0).join("\n") !== src) return null;
  parts.splice(from, to - from, replacement.replace(/\r\n?/g, "\n"));
  return parts.join("");
}
