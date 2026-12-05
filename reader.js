"use strict";
// The web reader: a book read from its GitHub repository (github.js), with its contents, search,
// bookmarks and read-aloud in the device's own voices, and, with a token that may write, editing a
// passage and adding notes. No server; your place and bookmarks stay on this device.

const $ = (id) => document.getElementById(id);
const synth = window.speechSynthesis;
let key = "wb.";  // set per book, since several can share one web address
const store = {
  get(k, d) { try { const v = localStorage.getItem(key + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(key + k, JSON.stringify(v)); } catch {} },
};
let items = [];     // speakable units: {t, el, blk, sec}
let sections = [];  // headings level 1–3: {title, level, item, el, link, part}
let anchors = {};   // anchor -> item index
let idx = 0, playing = false, token = 0, voices = [], speaking = null;
let source = null, bookmarks = [];
const device = {  // the sign-in, remembered on this device
  get() { try { return JSON.parse(localStorage.getItem("wb.signin")) || {}; } catch { return {}; } },
  set(v) { try { localStorage.setItem("wb.signin", JSON.stringify(v)); } catch {} },
};

function render(book) {
  const root = $("book");
  root.innerHTML = "";
  $("toc").innerHTML = "";
  items = []; sections = []; anchors = {};
  let sec = -1, part = "";
  let where = {};  // the block's place in its file, for editing and notes
  const addItem = (t, el, blk) => {
    if (!t) return;
    el.dataset.i = items.length;
    items.push({ t, el, blk, sec, ...where });
  };
  const sentenceBlock = (tag, cls, sents) => {
    const blk = document.createElement(tag);
    blk.className = "blk " + cls;
    sents.forEach((s, n) => {
      const span = document.createElement("span");
      span.className = s.t ? "s" : "";
      span.innerHTML = s.h;
      blk.append(span, n < sents.length - 1 ? " " : "");
      addItem(s.t, span, blk);
    });
    return blk;
  };
  book.files.forEach((file, fi) => {
    if (fi > 0) root.appendChild(Object.assign(document.createElement("hr"), { className: "file-break" }));
    for (const b of file.blocks) {
      where = { file: file.path, line: b.line, nlines: b.nlines, src: b.src };
      let el;
      if (b.type === "heading") {
        el = document.createElement("h" + b.level);
        el.className = "blk";
        el.innerHTML = b.html;
        el.id = b.anchor;
        if (b.level <= 3) {
          if (b.level === 1) part = b.t;
          sec = sections.length;
          sections.push({ title: b.t, level: b.level, item: items.length, el, part });
        }
        anchors[b.anchor] = items.length;
        addItem(b.t, el, el);
      } else if (b.type === "p") el = sentenceBlock("p", "", b.sents);
      else if (b.type === "quote") el = sentenceBlock("blockquote", "", b.sents);
      else if (b.type === "li") {
        el = document.createElement("ul");
        el.appendChild(sentenceBlock("li", "d" + b.depth, b.sents));
      } else if (b.type === "table") {
        el = document.createElement("table");
        b.rows.forEach((row, r) => {
          const tr = el.insertRow();
          row.forEach((c) => { tr.insertCell().innerHTML = c; });
          tr.className = "s";
          addItem(b.sents[r].t, tr, tr);
        });
      } else if (b.type === "toc") {
        el = Object.assign(document.createElement("div"), { className: "toc-line", innerHTML: b.html });
      } else if (b.type === "image") {
        el = Object.assign(document.createElement("img"), { alt: b.alt });
        showImage(el, file.path, b.path);
      }
      if (el) root.appendChild(el);
    }
  });
  sections.forEach((s) => {
    const a = Object.assign(document.createElement("a"), { href: "#" + s.el.id, className: "l" + s.level, textContent: s.title });
    a.onclick = (e) => { e.preventDefault(); go(s.item, "start"); $("tocSide").classList.remove("open"); };
    s.link = a;
    $("toc").appendChild(a);
  });
  $("progress").max = Math.max(0, items.length - 1);
}

function highlight(scroll) {
  const it = items[idx];
  if (!it) return;
  document.querySelectorAll(".cur, .cur-blk, #toc a.current").forEach((e) => e.classList.remove("cur", "cur-blk", "current"));
  it.el.classList.add("cur");
  if (it.blk !== it.el) it.blk.classList.add("cur-blk");
  const s = sections[it.sec];
  if (s) {
    s.link.classList.add("current");
    s.link.scrollIntoView({ block: "nearest" });
  }
  $("nowSection").textContent = !s ? "" : s.part && s.part !== s.title ? `${s.part} · ${s.title}` : s.title;
  $("progress").value = idx;
  if (scroll) it.el.scrollIntoView({ block: scroll });
  store.set("pos", { idx, t: it.t });
}

function go(i, scroll = "center") {
  idx = Math.max(0, Math.min(items.length - 1, i));
  highlight(scroll);
  if (playing) speak();
}

// The saved place, found again by its sentence if the book has been republished since.
function restore(saved) {
  if (!saved) return 0;
  if (items[saved.idx]?.t === saved.t) return saved.idx;
  let best = -1;
  items.forEach((it, i) => { if (it.t === saved.t && (best < 0 || Math.abs(i - saved.idx) < Math.abs(best - saved.idx))) best = i; });
  return best >= 0 ? best : Math.max(0, Math.min(saved.idx, items.length - 1));
}

function speak() {
  const my = ++token;
  synth.cancel();
  const u = speaking = new SpeechSynthesisUtterance(items[idx].t);  // held, or Chrome may drop its events
  u.rate = +$("rate").value;
  const v = voices.find((x) => x.name === $("voice").value);
  if (v) { u.voice = v; u.lang = v.lang; }
  u.onend = () => {
    if (my !== token || !playing) return;
    if (idx >= items.length - 1) return setPlaying(false);
    idx++;
    highlight("nearest");
    speak();
  };
  u.onerror = (e) => { if (my === token && e.error !== "interrupted" && e.error !== "canceled") setPlaying(false); };
  synth.speak(u);  // at once, not after a delay: phones only allow speech straight from a tap
}

function setPlaying(on) {
  playing = on && !!synth && items.length > 0;
  $("play").textContent = playing ? "❚❚" : "▶";
  $("play").setAttribute("aria-label", playing ? "Pause" : "Play");
  if (playing) speak();
  else { token++; synth?.cancel(); }
}

function loadVoices() {
  voices = synth.getVoices().slice().sort((a, b) => (b.lang.startsWith("en") - a.lang.startsWith("en")) || a.name.localeCompare(b.name));
  const sel = $("voice");
  sel.replaceChildren(new Option("Device voice", ""), ...voices.map((v) => new Option(`${v.name} (${v.lang})`, v.name)));
  const want = store.get("voice", "Google UK English Male");
  sel.value = voices.some((v) => v.name === want) ? want : "";
}

function setRate(r) {
  $("rate").value = r;
  $("rateVal").textContent = (+$("rate").value).toFixed(2) + "×";
  store.set("rate", +$("rate").value);
}

const section = (step) => {
  const cur = items[idx]?.sec ?? -1;
  const to = step < 0 && idx > (sections[cur]?.item ?? 0) + 1 ? sections[cur] : sections[cur + step];
  if (to) go(to.item, "start");
};

// Images are in the private repository too: fetched with the token, then shown from memory.
const imageUrls = new Map();
async function showImage(el, from, path) {
  try {
    const full = decodeURIComponent(new URL(path, "https://book/" + from).pathname.slice(1));
    const sha = source.files.get(full);
    if (!imageUrls.has(sha)) {
      const type = { svg: "image/svg+xml", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" }[full.split(".").pop().toLowerCase()] || "image/png";
      imageUrls.set(sha, URL.createObjectURL(new Blob([await source.bytes(full)], { type })));
    }
    el.src = imageUrls.get(sha);
  } catch (e) { console.warn("image", path, e); }
}

function status(text, error = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", error);
  $("status").hidden = !text;
  clearTimeout(status.timer);
  if (text && !error) status.timer = setTimeout(() => status(""), 5000);
}

async function load() {
  setPlaying(false);
  const paths = source.manuscript();
  const files = await Promise.all(paths.map(async (path) => ({ path, blocks: parseMarkdown(await source.text(path)) })));
  const place = items[idx] ? { idx, t: items[idx].t } : store.get("pos", null);
  render({ files });
  bookmarks = store.get("bookmarks", []);
  renderBookmarks();
  renderDocs();
  go(restore(place));
}

function renderBookmarks() {
  const box = $("bookmarks");
  box.replaceChildren(...bookmarks.map((b) => {
    const row = Object.assign(document.createElement("div"), { className: "bm-row" });
    const a = Object.assign(document.createElement("a"), { href: "#", textContent: b.t.slice(0, 90) });
    a.onclick = (e) => { e.preventDefault(); go(restore(b), "center"); $("tocSide").classList.remove("open"); };
    const x = Object.assign(document.createElement("button"), { textContent: "✕", title: "Remove" });
    x.onclick = () => { bookmarks.splice(bookmarks.indexOf(b), 1); store.set("bookmarks", bookmarks); renderBookmarks(); };
    row.append(a, x);
    return row;
  }));
  if (!bookmarks.length) box.textContent = "None yet: 🔖 marks the sentence you're on.";
}

function toggleBookmark() {
  const it = items[idx];
  if (!it) return;
  const at = bookmarks.findIndex((b) => b.t === it.t && restore(b) === idx);
  if (at >= 0) bookmarks.splice(at, 1);
  else bookmarks.push({ idx, t: it.t });
  bookmarks.sort((a, b) => a.idx - b.idx);
  store.set("bookmarks", bookmarks);
  renderBookmarks();
  status(at >= 0 ? "Bookmark removed" : "Bookmarked");
}

function search(q) {
  q = q.trim().toLowerCase();
  const hits = q.length < 2 ? [] : items.map((it, i) => [it, i]).filter(([it]) => it.t.toLowerCase().includes(q));
  $("results").replaceChildren(...hits.slice(0, 40).map(([it, i]) => {
    const a = Object.assign(document.createElement("a"), { className: "hit", href: "#", textContent: it.t.slice(0, 140) });
    a.onclick = (e) => { e.preventDefault(); go(i, "center"); $("tocSide").classList.remove("open"); };
    return a;
  }));
  if (q.length >= 2) $("results").prepend(`${hits.length} found${hits.length > 40 ? ", first 40 shown" : ""}`);
}

// The book's notes, as they're written: ideas, TODOs, reader responses, philosophy, style.
function renderDocs() {
  const { paths, documents } = source.config;
  const wanted = [...new Set([paths.ideas, paths.todos, paths.responses, ...Object.values(documents)])].filter((p) => source.files.has(p));
  $("docs").replaceChildren(...wanted.map((path) => {
    const a = Object.assign(document.createElement("a"), { className: "hit", href: "#", textContent: path.split("/").pop() });
    a.onclick = async (e) => {
      e.preventDefault();
      try {
        const pre = Object.assign(document.createElement("pre"), { textContent: await source.text(path) });
        ask(path, pre, null);
      } catch (err) { status(err.message, true); }
    };
    return a;
  }));
}

// The one dialog. With save, it has a text box, and stays open until the save works (so nothing
// typed is lost); without, it only shows.
function ask(title, body, save, text = "") {
  setPlaying(false);
  $("dialogTitle").textContent = title;
  $("dialogBody").replaceChildren(body);
  $("dialogText").hidden = $("dialogOk").hidden = !save;
  $("dialogText").value = text;
  $("dialogCancel").textContent = save ? "Cancel" : "Close";
  $("dialogOk").onclick = async (e) => {
    e.preventDefault();
    $("dialogOk").disabled = true;
    try {
      await save($("dialogText").value);
      $("dialog").close();
      status("Saved to GitHub");
      await load();
    } catch (err) {
      $("dialogBody").replaceChildren(Object.assign(document.createElement("p"), { className: "status error", textContent: err.message }));
    }
    $("dialogOk").disabled = false;
  };
  $("dialog").showModal();
}

function editPassage() {
  const it = items[idx];
  if (!it || !source.canWrite) return;
  const section = sections[it.sec]?.title || it.file;
  ask("Edit this passage", "Markdown. Saving commits to the book on GitHub.", async (text) => {
    if (text === it.src) return;
    await source.commit(it.file, `Edited § ${section} (web reader)`, (old) => replaceLines(old, it.line, it.nlines, it.src, text));
  }, it.src);
}

// A note goes to the book's reader responses, in the same form the app writes them.
function addNote() {
  const it = items[idx];
  if (!it || !source.canWrite) return;
  const s = sections[it.sec], section = s?.title || "unknown section";
  ask("Add a note", `On: “${it.t}”`, async (text) => {
    if (!text.trim()) throw new Error("The note is empty.");
    const d = new Date(), two = (n) => String(n).padStart(2, "0");
    const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
    const entry = [`## ${stamp} — note — ${section}`, "", ...(s ? [`- **Where:** \`${it.file.split("/").pop()}\` {#${s.el.id}}`] : []),
      `- **Passage:** “${it.t}”`, "", text.trim(), "", ""].join("\n");
    await source.commit(source.config.paths.responses, `Reader note on § ${section}`, (old) => old + entry, "# Reader Responses\n\n");
  });
}

async function open(repo, secret) {
  $("connect").hidden = true;
  status("Opening " + repo + "…");
  source = new GitHubBook(repo, secret);
  await source.open();
  key = `wb.${repo}.`;
  document.title = $("bookTitle").textContent = source.config.title;
  items = [];
  $("layout").hidden = document.querySelector(".player").hidden = false;
  document.body.classList.add("has-book");
  document.body.classList.toggle("can-write", source.canWrite);
  await load();
  device.set({ repo, token: secret });
  status("");
}

function showConnect(error) {
  const saved = device.get();
  $("layout").hidden = document.querySelector(".player").hidden = true;
  document.body.classList.remove("has-book", "can-write");
  $("connect").hidden = false;
  $("repo").value = new URLSearchParams(location.search).get("repo") || saved.repo || "";
  $("token").value = "";
  status(error || "", !!error);
}

function start() {
  setRate(store.get("rate", 1));
  if (synth) {
    loadVoices();
    synth.onvoiceschanged = loadVoices;
  }
  setPlaying(false);
  const tryOpen = (repo, secret) => open(repo, secret).catch((e) => showConnect(e.message));
  $("connect").onsubmit = (e) => { e.preventDefault(); tryOpen($("repo").value.trim(), $("token").value.trim()); };
  $("signOut").onclick = () => { setPlaying(false); localStorage.removeItem("wb.signin"); location.reload(); };
  $("reloadBtn").onclick = () => source.refresh().then(load).then(() => status("Up to date"), (e) => status(e.message, true));
  $("bookmarkBtn").onclick = toggleBookmark;
  $("editBtn").onclick = editPassage;
  $("noteBtn").onclick = addNote;
  $("search").oninput = (e) => search(e.target.value);

  $("play").onclick = () => setPlaying(!playing);
  $("prevSent").onclick = () => go(idx - 1);
  $("nextSent").onclick = () => go(idx + 1);
  $("prevSec").onclick = () => section(-1);
  $("nextSec").onclick = () => section(1);
  $("progress").oninput = (e) => { idx = +e.target.value; highlight("center"); };
  $("progress").onchange = (e) => go(+e.target.value);
  $("rate").oninput = (e) => setRate(e.target.value);
  $("rate").onchange = () => { if (playing) speak(); };
  $("voice").onchange = () => { store.set("voice", $("voice").value); if (playing) speak(); };
  $("tocToggle").onclick = () => $("tocSide").classList.toggle("open");
  $("book").onclick = (e) => {
    const link = e.target.closest("a[href^='#']");
    if (link) {
      e.preventDefault();
      const to = anchors[decodeURIComponent(link.getAttribute("href").slice(1))];
      if (to !== undefined) go(to, "start");
      return;
    }
    $("tocSide").classList.remove("open");
    const el = e.target.closest("[data-i]");
    if (el && !e.target.closest("a") && !String(getSelection())) go(+el.dataset.i, false);
  };
  document.addEventListener("keydown", (e) => {
    if (!source || $("dialog").open || e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, textarea, select, button")) return;
    const keys = { " ": () => setPlaying(!playing), ArrowLeft: () => go(idx - 1), ArrowRight: () => go(idx + 1), "[": () => section(-1), "]": () => section(1), b: toggleBookmark, e: editPassage, n: addNote };
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  });
  addEventListener("pagehide", () => synth?.cancel());
}

start();
const asked = new URLSearchParams(location.search).get("repo"), saved = device.get();
if (saved.token && (!asked || asked === saved.repo)) open(saved.repo, saved.token).catch((e) => showConnect(e.message));
else showConnect();
