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
const pref = {  // how this device likes to listen, whichever book is open
  get(k, d) { try { const v = localStorage.getItem("wb.pref." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("wb.pref." + k, JSON.stringify(v)); } catch {} },
};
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
      where = { file: file.path, line: b.line, nlines: b.nlines, src: b.src, type: b.type, blocks: file.blocks, block: b };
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
  if (navigator.mediaSession && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: s?.title || document.title, album: document.title });
  $("nowSection").textContent = !s ? "" : s.part && s.part !== s.title ? `${s.part} · ${s.title}` : s.title;
  $("progress").value = idx;
  if (scroll) it.el.scrollIntoView({ block: scroll });
  watchCurrent(it.el);
  showBookmarked();
  store.set("pos", { idx, t: it.t });
}

// "Back to reading" appears when the current sentence has scrolled out of view.
let watcher = null;
function watchCurrent(el) {
  const btn = $("backToReading");
  if (!window.IntersectionObserver) return;
  watcher?.disconnect();
  watcher = new IntersectionObserver(([e]) => { btn.hidden = e.isIntersecting; });
  watcher.observe(el);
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

// While something slow runs, say what, and for how long. Returns the function that ends it.
function waiting(what) {
  const began = Date.now();
  const show = () => {
    const s = Math.round((Date.now() - began) / 1000);
    status(`${what}: ${neural.stage || "starting"} (${s} s)` + (s >= 60 ? ". This is very slow: try ⋮ → Test the downloaded voice, or pick another voice." : ""), false, true);
  };
  show();
  const timer = setInterval(show, 1000);
  return () => { clearInterval(timer); status(""); };
}

// Two kinds of voice: the device's own, and downloaded neural ones ("n:<id>", voices.js).
const usingNeural = () => $("voice").value.startsWith("n:");
const player = new Audio();
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";

// Reading with the screen off (Android): while a downloaded voice reads, a silent track loops underneath, so
// the phone sees one continuous piece of audio, even between sentences, and keeps the page going.
// The device's own voices stop when the screen goes off, so for them the screen is kept on.
const keepAlive = Object.assign(new Audio(), { loop: true });
function silentTrack(seconds = 10, rate = 8000) {
  const n = seconds * rate, v = new DataView(new ArrayBuffer(44 + n));
  const put = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  put(0, "RIFF"); v.setUint32(4, 36 + n, true); put(8, "WAVEfmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate, true);
  v.setUint16(32, 1, true); v.setUint16(34, 8, true); put(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([v], { type: "audio/wav" }));
}
let wakeLock = null;
async function stayAwake(on) {
  try {
    if (!on) { await wakeLock?.release(); wakeLock = null; }
    else if (!wakeLock || wakeLock.released) wakeLock = await navigator.wakeLock?.request("screen");
  } catch (e) { console.warn("wake lock", e); }
}
function background() {
  if (playing && usingNeural()) {
    keepAlive.src ||= silentTrack();
    keepAlive.play().catch(() => {});
  } else keepAlive.pause();
  stayAwake(playing && !usingNeural());
  if (navigator.mediaSession) navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  if (playing) mediaKeys();  // some phones forget the skip buttons when new audio starts
}
// The lock screen's and headphones' buttons.
function mediaKeys() {
  const back = () => go(idx - 1, "nearest"), forward = () => go(idx + 1, "nearest");
  // The lock screen draws its own icons. This phone shows only "previous/next track" (arrow with a line),
  // not "seek" (double arrows), so these are the buttons that work. They move one sentence.
  const actions = { play: () => setPlaying(true), pause: () => setPlaying(false), previoustrack: back, nexttrack: forward, seekbackward: back, seekforward: forward };
  for (const [name, fn] of Object.entries(actions)) try { navigator.mediaSession?.setActionHandler(name, fn); } catch {}
  keepAlive.onpause = () => { if (playing && usingNeural() && keepAlive.paused) setPlaying(false); };  // paused from outside
}

// A breath between sentences, a longer one between paragraphs, longer still around headings.
function pauseAfter(i) {
  const here = items[i], next = items[i + 1];
  if (!next || here.blk === next.blk) return 160;
  return /^H\d$/.test(here.el.tagName) || /^H\d$/.test(next.el.tagName) ? 750 : 420;
}

function advance(my) {
  if (my !== token || !playing) return;
  if (idx >= items.length - 1) return setPlaying(false);
  idx++;
  highlight("nearest");
  speak();
}

async function speakNeural(my) {
  const voice = $("voice").value.slice(2), parts = speakable(items[idx].t);
  const after = items.slice(idx + 1, idx + 13).flatMap((it) => speakable(it.t));  // made well ahead
  try {
    for (let n = 0; n < parts.length; n++) {
      const clip = neural.prepare(voice, [...parts.slice(n), ...after]);
      const done = clip.ready ? null : waiting("Preparing the voice");
      let url;
      try {
        // Stop waiting if paused or moved meanwhile.
        url = await Promise.race([clip, new Promise((resolve) => { const t = setInterval(() => { if (my !== token) { clearInterval(t); resolve(null); } else if (clip.ready) clearInterval(t); }, 200); })]);
      } finally { done?.(); }
      if (my !== token) return;
      player.src = url;
      player.playbackRate = +$("rate").value;
      await new Promise((resolve, reject) => {
        player.onended = resolve;
        // Paused by something else (headphones, a call): follow it.
        player.onpause = () => { if (my === token && !player.ended) setPlaying(false); };
        player.play().catch(reject);
      });
      if (my !== token) return;
    }
    await new Promise((resolve) => setTimeout(resolve, pauseAfter(idx) / +$("rate").value));
    advance(my);
  } catch (e) {
    if (my !== token) return;
    setPlaying(false);
    status("The voice couldn't speak: " + e.message, true);
  }
}

function speak() {
  const my = ++token;
  synth?.cancel();
  player.pause();
  if (usingNeural()) return speakNeural(my);
  const u = speaking = new SpeechSynthesisUtterance(items[idx].t);  // held, or Chrome may drop its events
  u.rate = +$("rate").value;
  const v = voices.find((x) => x.name === $("voice").value);
  if (v) { u.voice = v; u.lang = v.lang; }
  u.onend = () => advance(my);
  u.onerror = (e) => { if (my === token && e.error !== "interrupted" && e.error !== "canceled") setPlaying(false); };
  synth.speak(u);  // at once, not after a delay: phones only allow speech straight from a tap
}

const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.2v13.6L19.5 12z"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></svg>';

function setPlaying(on) {
  playing = on && (!!synth || usingNeural()) && items.length > 0;
  // Phones only let audio start from a tap, and a Kokoro clip may not be ready until later:
  // playing a moment of silence now keeps the player allowed.
  if (playing && usingNeural()) { player.src = SILENCE; player.play().catch(() => {}); }
  $("play").innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
  $("play").setAttribute("aria-label", playing ? "Pause" : "Play");
  if (playing) speak();
  else { token++; synth?.cancel(); player.pause(); }
  background();
}

function loadVoices() {
  voices = (synth?.getVoices() || []).slice().sort((a, b) => (b.lang.startsWith("en") - a.lang.startsWith("en")) || a.name.localeCompare(b.name));
  const group = (label, options) => {
    const g = Object.assign(document.createElement("optgroup"), { label });
    g.append(...options);
    return g;
  };
  const sel = $("voice");
  const down = neural.ids().map((id) => new Option(PIPER_VOICES[id]?.name || "Kokoro " + KOKORO_VOICES[id], "n:" + id));
  sel.replaceChildren(
    ...(down.length ? [group("Downloaded, on this device", down)] : []),
    group("Device voices", [new Option("Device voice", ""), ...voices.map((v) => new Option(`${v.name} (${v.lang})`, v.name))]));
  const want = pref.get("voice", "Google UK English Male").replace(/^k:/, "n:");
  sel.value = [...sel.options].some((o) => o.value === want) ? want : "";
}

// Download or remove "kokoro", or a Piper voice by its id.
async function toggleVoice(which) {
  const had = neural.has(which), piper = PIPER_VOICES[which];
  const name = piper ? piper.name : "Kokoro", size = piper ? piper.size.replace(/(\d+)/, (n) => +n + 25) : "100 MB";
  if (!confirm(had ? `Delete ${name} from this device?`
    : `Download ${name}? Up to about ${size}, best on Wi-Fi. The voice engine comes from jsDelivr and Hugging Face; your book isn't sent anywhere. Speech is made on this device.`)) return;
  setPlaying(false);
  $("dialog").close();
  try {
    if (had) await neural.remove(which);
    else {
      await neural.download(which, (text) => status(`${name}: ${text}`, false, true));
      pref.set("voice", "n:" + (piper ? which : "af_heart"));
    }
    status(had ? name + " removed" : name + " is ready: tap ▶");
  } catch (e) { status("The download didn't finish: " + e.message, true); }
  loadVoices();
}

// How fast this device makes a downloaded voice's speech, and whether it can play it.
async function testVoice(button, out) {
  button.disabled = true;
  const id = usingNeural() ? $("voice").value.slice(2) : neural.ids()[0];
  const audio = new Audio(SILENCE);
  audio.play().catch(() => {});  // allowed now, from the tap
  const text = `This is a test of the reader's voice, number ${++testVoice.n}, to see how quickly this device can speak.`;
  const began = Date.now();
  const timer = setInterval(() => { out.textContent = `Testing: ${neural.stage || "starting"} (${Math.round((Date.now() - began) / 1000)} s)`; }, 500);
  const facts = () => `Processor cores: ${navigator.hardwareConcurrency || "?"}. Several used: ${crossOriginIsolated ? "yes" : "no (reload the page once)"}.`;
  try {
    neural.wanted = [];
    await neural.call("load", { voice: voiceSpec(id) });
    const ready = Date.now();
    const url = await neural.prepare(id, [text]);
    const made = (Date.now() - ready) / 1000;
    audio.src = url;
    await new Promise((resolve, reject) => { audio.onloadedmetadata = resolve; audio.onerror = () => reject(new Error("the audio couldn't be opened")); });
    const long = audio.duration;
    await audio.play();
    out.textContent = `${PIPER_VOICES[id]?.name || "Kokoro"} works. Engine ready in ${((ready - began) / 1000).toFixed(0)} s; ${long.toFixed(1)} s of speech made in ${made.toFixed(1)} s` +
      `${made > long ? `, so expect pauses (${(made / long).toFixed(1)}× slower than it plays)` : ", fast enough to read without pauses"}. ${facts()}`;
  } catch (e) {
    out.textContent = `It failed while ${neural.stage || "starting"}: ${e.message}. ${facts()}`;
  }
  clearInterval(timer);
  button.disabled = false;
}
testVoice.n = 0;

// The same two sentences made the usual way and on the graphics chip (WebGPU), timed, to hear and
// compare. Each way gets a fresh engine, so only one model is in memory at a time. The first
// sentence only warms the engine up; the second is the one timed.
async function compareGpu(button, out) {
  if (!(await navigator.gpu?.requestAdapter().catch(() => null))) {
    out.textContent = "This browser offers no graphics chip (WebGPU) to compare with.";
    return;
  }
  if (!confirm("Compare with the graphics chip? The first time, this downloads a bigger model (about 330 MB): use Wi-Fi. It may take several minutes; keep this page open. If the page crashes, the phone ran out of memory.")) return;
  button.disabled = true;
  setPlaying(false);
  const chosen = $("voice").value.slice(2);
  const voice = voiceSpec(usingNeural() && KOKORO_VOICES[chosen] ? chosen : "af_heart");
  const lines = [];
  const show = (extra) => (out.textContent = [...lines, extra].filter(Boolean).join("\n\n"));
  for (const [name, gpu] of [["The usual way (processor)", false], ["Graphics chip (WebGPU)", true]]) {
    neural.stop("Restarting for the comparison");
    neural.wanted = [];
    neural.stage = "";
    const began = Date.now();
    const timer = setInterval(() => show(`${name}: ${neural.stage || "starting"} (${Math.round((Date.now() - began) / 1000)} s)`), 500);
    try {
      await neural.call("load", { gpu });
      const ready = (Date.now() - began) / 1000;
      // A graphics chip that can't run the model may just never answer.
      const say = (text) => {
        let timer;
        const gaveUp = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("no answer after 3 minutes, so this phone can't use it this way")), 180000)));
        return Promise.race([neural.call("say", { voice, gpu, text }), gaveUp]).finally(() => clearTimeout(timer));
      };
      await say("Warming up the voice.");
      const t = Date.now();
      const { blob } = await say("The quiet river carried every question toward the open sea, and nobody hurried to answer.");
      const made = (Date.now() - t) / 1000;
      const url = URL.createObjectURL(blob), audio = new Audio(url);
      await new Promise((resolve, reject) => { audio.onloadedmetadata = resolve; audio.onerror = () => reject(new Error("the audio couldn't be opened")); });
      lines.push(`${name}: ${audio.duration.toFixed(1)} s of speech made in ${made.toFixed(1)} s (${(made / audio.duration).toFixed(2)} s per second of speech; under 1 keeps up). Engine ready in ${ready.toFixed(0)} s.`);
      button.parentNode.insertBefore(Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: "▶ Hear: " + name, onclick: () => new Audio(url).play() }), out);
    } catch (e) {
      lines.push(`${name} failed while ${neural.stage || "starting"}: ${e.message}`);
    }
    clearInterval(timer);
    show();
  }
  neural.stop("Comparison finished");  // reading goes back to the usual way
  button.disabled = false;
}

// The comparison's bigger model, without removing the voices.
async function removeGpuModel(out) {
  const cache = await caches.open("transformers-cache");
  const big = (await cache.keys()).filter((r) => r.url.endsWith("/onnx/model.onnx"));
  await Promise.all(big.map((r) => cache.delete(r)));
  out.textContent = big.length ? "The comparison's model was removed." : "There's no comparison model on this device.";
}

function menu() {
  const body = Object.assign(document.createElement("div"), { className: "menu" });
  const item = (label, act) => body.appendChild(Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: label, onclick: (e) => act(e.target) }));
  item("⟳ Get the latest version of the book", () => { $("dialog").close(); source.refresh().then(load).then(() => status("Up to date"), (e) => status(e.message, true)); });
  const out = document.createElement("p");
  const heading = (text) => body.append(Object.assign(document.createElement("h4"), { textContent: text }));
  heading("Piper voices: quick enough to read live");
  for (const [id, v] of Object.entries(PIPER_VOICES)) {
    if (v.shares) continue;  // comes with the voice it shares
    const names = [v.name, ...Object.values(PIPER_VOICES).filter((o) => o.shares === id).map((o) => o.name)].join(" + ");
    item(neural.has(id) ? `Remove ${names}` : `⬇ Download ${names}, ${v.size}`, () => toggleVoice(id));
  }
  heading("Kokoro voices: more natural, slow on most phones");
  item(neural.has("kokoro") ? "Remove the Kokoro voices" : "⬇ Download the Kokoro voices, 100 MB", () => toggleVoice("kokoro"));
  if (neural.has("kokoro")) {
    item("Compare with the graphics chip (WebGPU)", (button) => compareGpu(button, out));
    item("Remove the comparison's model (330 MB)", () => removeGpuModel(out));
  }
  heading("This device");
  if (neural.ids().length) item("Test the downloaded voice", (button) => testVoice(button, out));
  item(session ? "Sign out" : "Sign out (forget the token on this device)", () => { setPlaying(false); localStorage.removeItem("wb.signin"); location.reload(); });
  body.append(out, Object.assign(document.createElement("p"), { className: "hint", textContent:
    "Piper voices (rhasspy/piper-voices), pronunciation by eSpeak NG (GPL-3). Recordings: " + Object.values(PIPER_VOICES).map((v) => v.credit).filter(Boolean).join("; ") + "." }));
  ask("Menu", body, null);
}

function setRate(r) {
  $("rate").value = r;
  $("rateVal").textContent = (+$("rate").value).toFixed(2) + "×";
}

function chooseRate(r) {
  setRate(r);
  pref.set("rate", +$("rate").value);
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

function status(text, error = false, stay = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", error);
  $("status").hidden = !text;
  clearTimeout(status.timer);
  if (text && !error && !stay) status.timer = setTimeout(() => status(""), 5000);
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
  try { await renderComments(); } catch (e) { status(e.message, true); }
  go(restore(place));
}

function renderBookmarks() {
  // The count on the 🔖 button. Made here if the page still has an older index.html without it.
  let count = $("bmCount");
  if (!count) $("bookmarkBtn").append(count = Object.assign(document.createElement("span"), { id: "bmCount", className: "badge" }));
  count.textContent = bookmarks.length || "";
  document.querySelectorAll(".bm").forEach((e) => e.classList.remove("bm"));
  for (const b of bookmarks) items[restore(b)]?.el.classList.add("bm");
  showBookmarked();
}

// Look at a bookmark without moving the reading place: scroll to it and flash it. Tapping the sentence
// moves the place there; "Back to reading" returns to where reading was (so a mistaken tap loses nothing).
function peek(i) {
  const el = items[i]?.el;
  if (!el) return;
  el.scrollIntoView({ block: "center" });
  el.classList.add("peek");
  setTimeout(() => el.classList.remove("peek"), 2500);
  status("Tap the sentence to read from here, or “Back to reading” to return.");
}

// The 🔖 button in the top bar: add (or remove) a bookmark at the current sentence, or go to one.
// The list is built fresh each time it is opened.
function showBookmarks() {
  const body = document.createElement("div");
  const rows = bookmarkRows(bookmarks, restore, items, sections);
  const here = items[idx];
  if (here) {
    const marked = here.el.classList.contains("bm");
    body.append(Object.assign(document.createElement("button"), { type: "button", className: "btn accent", style: "width:100%;margin-bottom:8px;text-align:left",
      textContent: `${marked ? "Remove the bookmark from" : "Add a bookmark at"}: “${here.t.slice(0, 70)}”`,
      onclick: () => { $("dialog").close(); toggleBookmark(); } }));
  }
  if (!rows.length) body.append("No bookmarks yet.");
  for (const r of rows) {
    const row = Object.assign(document.createElement("div"), { className: "bm-row" });
    const a = Object.assign(document.createElement("a"), { href: "#", className: "hit" });
    a.append(r.text.slice(0, 90), ...(r.section ? [Object.assign(document.createElement("small"), { textContent: r.section })] : []));
    a.onclick = (e) => { e.preventDefault(); $("dialog").close(); peek(r.i); };
    const x = Object.assign(document.createElement("button"), { type: "button", textContent: "✕", title: "Remove" });
    x.onclick = () => {
      bookmarks.splice(bookmarks.indexOf(r.b), 1);
      store.set("bookmarks", bookmarks);
      renderBookmarks();
      $("dialog").close();
      showBookmarks();
    };
    row.append(a, x);
    body.append(row);
  }
  ask(`Bookmarks${rows.length ? ` (${rows.length})` : ""}`, body, null);
}

const showBookmarked = () => $("bookmarkBtn").classList.toggle("on", !!items[idx]?.el.classList.contains("bm"));

function toggleBookmark() {
  const it = items[idx];
  if (!it) return;
  const at = bookmarks.findIndex((b) => b.t === it.t && restore(b) === idx);
  if (at >= 0) bookmarks.splice(at, 1);
  else bookmarks.push({ idx, t: it.t });
  bookmarks.sort((a, b) => a.idx - b.idx);
  store.set("bookmarks", bookmarks);
  renderBookmarks();
  status(at >= 0 ? "Bookmark removed" : "Bookmarked. Tap 🔖 at the top to go to your bookmarks.");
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

// The book's notes, as they're written: comments, philosophy, style.
function renderDocs() {
  const { paths, documents } = source.config;
  const wanted = [...new Set([paths.comments, ...Object.values(documents)])].filter((p) => source.files.has(p));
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

async function saveAndClose(save) {
  $("dialogOk").disabled = true;
  try {
    await save();
    $("dialog").close();
    status("Saved to GitHub");
    await load();
  } catch (err) {
    $("dialogBody").replaceChildren(Object.assign(document.createElement("p"), { className: "status error", textContent: err.message }));
  }
  $("dialogOk").disabled = false;
}

function extraButton(label, act) {
  const b = Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: label, onclick: () => act(b) });
  $("dialogExtra").append(b);
}

// The one dialog. With save, it has a text box, and stays open until the save works (so nothing
// typed is lost); without, it only shows.
function ask(title, body, save, text = "") {
  setPlaying(false);
  $("dialogTitle").textContent = title;
  $("dialogExtra").replaceChildren();
  $("dialogBody").replaceChildren(body);
  $("dialogText").hidden = $("dialogOk").hidden = !save;
  $("dialogText").value = text;
  $("dialogCancel").textContent = save ? "Cancel" : "Close";
  $("dialogOk").onclick = (e) => { e.preventDefault(); saveAndClose(() => save($("dialogText").value)); };
  $("dialog").showModal();
}

function editPassage() {
  const it = items[idx];
  if (!it || !source.canWrite) return;
  const section = sections[it.sec]?.title || it.file;
  let span = { line: it.line, nlines: it.nlines, src: it.src };  // grows when merged with the next
  ask("Edit this passage", "Markdown. Saving commits to the book on GitHub.", async (text) => {
    if (text === span.src) return;
    if (!text.trim()) throw new Error("It's empty: use Delete to remove it.");
    await source.commit(it.file, `Edited § ${section} (web reader)`, (old) => replaceLines(old, span.line, span.nlines, span.src, text));
  }, it.src);
  if (!["p", "quote", "li"].includes(it.type)) return;
  const next = it.blocks[it.blocks.indexOf(it.block) + 1];
  if (it.type === "p" && next?.type === "p") extraButton("Merge with next", async (button) => {
    try {
      const lines = splitLines(await source.text(it.file));
      const nlines = next.line + next.nlines - it.line;
      span = { line: it.line, nlines, src: lines.slice(it.line - 1, it.line - 1 + nlines).join("\n") };
      $("dialogText").value = `${$("dialogText").value.trimEnd()} ${next.src.trimStart()}`;
      $("dialogBody").textContent = "Joined with the next paragraph: look it over, then Save (or Cancel to leave them apart).";
      button.remove();
    } catch (e) { status(e.message, true); }
  });
  extraButton("Delete", () => {
    if (!confirm("Delete this paragraph from the book?\n\n" + it.src.slice(0, 200))) return;
    saveAndClose(() => source.commit(it.file, `Deleted a paragraph in § ${section} (web reader)`, (old) => deleteLines(old, it.line, it.nlines, it.src)));
  });
}

// A comment on the passage, saved in the book's comments file (where WritingBuddy keeps them).
function comment() {
  const it = items[idx];
  if (!it || !source.canWrite) return;
  const s = sections[it.sec];
  const kind = document.createElement("select");
  kind.setAttribute("aria-label", "What it is");
  kind.append(new Option("Comment", "comment"), new Option("Question", "question"), new Option("Pushback", "pushback"),
    new Option("Story", "story"), new Option("Reader note (not a comment)", "note"));
  const body = document.createElement("div");
  body.append(kind, Object.assign(document.createElement("p"), { textContent: `“${it.t}”` }));
  ask("Comment on this passage", body, async (text) => {
    if (!text.trim()) throw new Error("The comment is empty.");
    const about = { text, passage: it.t }, where = s?.title || it.file;
    if (kind.value === "note") {
      await source.commit(source.config.paths.responses, `Reader note on § ${where}`,
        (old) => addResponse(old, { ...about, section: where, anchor: s?.el.id, name: it.file.split("/").pop() }), "# Reader Responses\n\n");
    } else {
      await source.commit(source.config.paths.comments, `Comment on § ${where}`,
        (old) => addComment(old, { ...about, section: s?.el.id, kind: kind.value }), "# Comments\n");
    }
  });
  $("dialogText").placeholder = "Your comment";
  $("dialogText").focus();
}

// The book's comments: marked in the text, and listed under ☰ so each can be jumped to.
// Where a comment points: its sentence if it names one, else its section (the app's comments name only
// the section, sometimes by a shorter anchor, so a match on the section number is accepted).
function commentItem(c) {
  const here = c.passage ? items.map((it, i) => i).filter((i) => items[i].t === c.passage) : [];
  const inSection = here.find((i) => c.section && sections[items[i].sec]?.el.id === c.section);
  const exact = inSection ?? here[0];
  if (exact !== undefined) return exact;
  if (!c.section) return undefined;
  if (anchors[c.section] !== undefined) return anchors[c.section];
  const num = c.section.split("-")[0];
  const key = /^\d/.test(num) && Object.keys(anchors).find((k) => k.startsWith(num + "-"));
  return key ? anchors[key] : undefined;
}

async function renderComments() {
  const path = source.config.paths.comments, box = $("comments");
  document.querySelectorAll(".has-comment").forEach((e) => e.classList.remove("has-comment"));
  const all = source.files.has(path) ? parseComments(await source.text(path)) : [];
  const list = all.filter((c) => /^(open|later)$/i.test(c.group));  // not the done or let-go ones
  const bySection = new Map();  // contents line -> its comments
  const byBlock = new Map();  // paragraph (or heading) in the text -> its comments
  const loose = [];  // comments with no place in the book
  for (const c of list) {
    c.at = commentItem(c);
    if (c.at !== undefined) {
      items[c.at].el.classList.add("has-comment");
      const blk = items[c.at].blk;
      byBlock.set(blk, [...(byBlock.get(blk) || []), c]);
    }
    const link = c.at === undefined ? null : sections[items[c.at].sec]?.link;
    if (link) bySection.set(link, [...(bySection.get(link) || []), c]);
    else loose.push(c);
  }
  // A 💬 with a count beside the section's line in the contents; tap it to read, edit or move them.
  for (const [link, cs] of bySection) {
    const btn = Object.assign(document.createElement("button"), { type: "button", className: "cmt-badge", textContent: `💬 ${cs.length}`, title: `${cs.length} comment${cs.length > 1 ? "s" : ""} in this section` });
    btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); viewComments(link.textContent.replace(/💬 \d+$/, ""), cs); };
    link.append(btn);
  }
  // The same 💬, off to the right of the text itself.
  for (const [blk, cs] of byBlock) {
    const host = blk.tagName === "TR" ? blk.cells[blk.cells.length - 1] : blk;
    const btn = Object.assign(document.createElement("button"), { type: "button", className: "cmt-badge cmt-inline", textContent: `💬 ${cs.length}`, title: `${cs.length} comment${cs.length > 1 ? "s" : ""} here` });
    btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); viewComments("Comments here", cs); };
    host?.append(btn);
  }
  box.replaceChildren(...loose.map((c) => {
    const a = Object.assign(document.createElement("a"), { className: "hit", href: "#", textContent: `💬 ${c.title}`.slice(0, 120) });
    a.onclick = (e) => { e.preventDefault(); viewComments("Comment", [c]); };
    return a;
  }));
  $("commentsBox").hidden = !loose.length;
}

// What a comment can be: the group it sits in, in the comments file.
const COMMENT_STATES = [["open", "Open", "Open"], ["later", "Later", "Later"], ["done", "Done", "Done"], ["letgo", "Let go", "Let go"]];
const stateOf = (c) => /^later$/i.test(c.group) ? "later" : "open";

function changeState(c, state) {
  const [, , group] = COMMENT_STATES.find((s) => s[0] === state);
  return source.commit(source.config.paths.comments, `Comment marked ${group.toLowerCase()} (web reader)`, (old) => moveComment(old, c.id, group));
}

function editCommentText(c) {
  ask("Edit comment", `“${c.title}”`, async (text) => {
    if (!text.trim()) throw new Error("The comment is empty.");
    await source.commit(source.config.paths.comments, "Edited a comment (web reader)", (old) => editComment(old, c.id, { body: text }));
  }, c.body);
}

// Read comments, with what each can do: jump to it, edit it, change its state.
function viewComments(title, list) {
  const body = document.createElement("div");
  const can = source.canWrite;
  for (const c of list) {
    const card = Object.assign(document.createElement("div"), { className: "cmt-card" });
    const note = c.at === undefined ? (c.section ? `Its section (${c.section}) isn't in the book now.` : "Not tied to a section.") : "";
    card.append(Object.assign(document.createElement("h4"), { textContent: c.title }),
      Object.assign(document.createElement("pre"), { className: "cmt-text", textContent: [note, c.text].filter(Boolean).join("\n\n") }));
    const row = Object.assign(document.createElement("div"), { className: "row" });
    if (c.at !== undefined) row.append(Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: "Go to it",
      onclick: () => { $("dialog").close(); go(c.at, "center"); $("tocSide").classList.remove("open"); } }));
    if (can && c.id) {
      row.append(Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: "Edit",
        onclick: () => { $("dialog").close(); editCommentText(c); } }));
      const state = document.createElement("select");
      state.setAttribute("aria-label", "State");
      state.append(...COMMENT_STATES.map(([v, label]) => new Option(label, v)));
      state.value = stateOf(c);
      state.onchange = () => saveAndClose(() => changeState(c, state.value));
      row.append(state);
    }
    card.append(row);
    body.append(card);
  }
  ask(title, body, null);
}

async function open(repo, secret, signedIn = false) {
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
  if (!signedIn) device.set({ repo, token: secret });   // (a pasted token is kept on the device; a sign-in is not)
  status("");
}

function showConnect(error) {
  const saved = device.get();
  $("layout").hidden = document.querySelector(".player").hidden = true;
  document.body.classList.remove("has-book", "can-write");
  $("connect").hidden = false;
  $("repo").value = new URLSearchParams(location.search).get("repo") || saved.repo || "";
  $("token").value = "";
  const signIn = !!(SIGNIN.clientId && SIGNIN.relay);
  $("signInBtn").hidden = $("signInHint").hidden = !signIn;
  $("token").required = !signIn;
  $("tokenLabel").firstChild.textContent = signIn ? "Or paste a GitHub token " : "GitHub token ";
  status(error || "", !!error);
}

function start() {
  setRate(pref.get("rate", 1));
  loadVoices();
  if (synth) synth.onvoiceschanged = loadVoices;
  mediaKeys();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) stayAwake(playing && !usingNeural()); });  // the lock is lost when hidden
  setPlaying(false);
  const tryOpen = (repo, secret) => open(repo, secret).catch((e) => showConnect(e.message));
  $("connect").onsubmit = (e) => { e.preventDefault(); const t = $("token").value.trim(); if (t) tryOpen($("repo").value.trim(), t); else $("signInBtn").click(); };
  $("signInBtn").onclick = async () => {
    const repo = $("repo").value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return status("Type the book's repository as owner/name first.", true);
    location.assign(await beginSignIn(SIGNIN, repo, location.href, sessionStorage));
  };
  $("menuBtn").onclick = menu;
  $("bookmarkBtn").onclick = showBookmarks;
  $("editBtn").onclick = editPassage;
  $("noteBtn").onclick = comment;
  $("search").oninput = (e) => search(e.target.value);

  $("backToReading").onclick = () => { items[idx]?.el.scrollIntoView({ block: "center", behavior: "smooth" }); };
  $("play").onclick = () => setPlaying(!playing);
  $("prevSent").onclick = () => go(idx - 1);
  $("nextSent").onclick = () => go(idx + 1);
  $("prevSec").onclick = () => section(-1);
  $("nextSec").onclick = () => section(1);
  $("progress").oninput = (e) => { idx = +e.target.value; highlight("center"); };
  $("progress").onchange = (e) => go(+e.target.value);
  $("rate").oninput = (e) => { chooseRate(e.target.value); player.playbackRate = +e.target.value; };
  $("rate").onchange = () => { if (playing && !usingNeural()) speak(); };
  $("voice").onchange = () => { pref.set("voice", $("voice").value); if (playing) setPlaying(true); };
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
    const keys = { " ": () => setPlaying(!playing), ArrowLeft: () => go(idx - 1), ArrowRight: () => go(idx + 1), "[": () => section(-1), "]": () => section(1), b: toggleBookmark, e: editPassage, n: comment };
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  });
  addEventListener("pagehide", () => { synth?.cancel(); player.pause(); keepAlive.pause(); });
}

// The first visit reloads once the service worker is in charge, so its headers apply (sw.js).
if (navigator.serviceWorker) {
  const first = !navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js").catch((e) => console.warn("service worker", e));
  if (first) navigator.serviceWorker.addEventListener("controllerchange", () => { if (!source) location.reload(); });
}
start();
// The sign-in lives in this page's memory; it is renewed before it runs out, and gone when the page is closed.
let session = null;
function keepSignedIn() {
  if (!session?.expires || !session.refresh) return;
  setTimeout(async () => {
    try { session = await renewSignIn(SIGNIN, session); source.token = session.token; keepSignedIn(); }
    catch (e) { status(e.message, true); }
  }, Math.max(session.expires - Date.now() - 120000, 1000));
}
const asked = new URLSearchParams(location.search).get("repo"), saved = device.get();
finishSignIn(SIGNIN, location.href, sessionStorage).catch((e) => { history.replaceState(null, "", location.pathname); showConnect(e.message); return "failed"; }).then((back) => {
  if (back === "failed") return;
  if (back) {   // GitHub has sent the person back: the address loses the code, and the book opens with the new token
    history.replaceState(null, "", location.pathname + "?repo=" + encodeURIComponent(back.repo).replace("%2F", "/"));
    session = back;
    return open(back.repo, back.token, true).then(keepSignedIn).catch((e) => showConnect(e.message));
  }
  if (saved.token && (!asked || asked === saved.repo)) open(saved.repo, saved.token).catch((e) => showConnect(e.message));
  else showConnect();
});
