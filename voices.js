"use strict";
// The page's side of the downloadable voices (tts-worker.js): which there are, download, remove,
// and the clips they make.

// Piper voices. Only ones whose recordings may be used freely, credited. A voice that `shares`
// another's model is a different speaker in it: it comes with that download.
const PIPER_VOICES = {
  "piper:libritts": { name: "LibriTTS (US, female)", path: "en/en_US/libritts_r/medium/en_US-libritts_r-medium", size: "80 MB", credit: "LibriTTS-R, CC BY 4.0 (openslr.org/141)" },
  "piper:libritts-male": { name: "LibriTTS (US, male)", path: "en/en_US/libritts_r/medium/en_US-libritts_r-medium", speaker: 7, shares: "piper:libritts" },
  "piper:northern": { name: "Northern English (UK, male)", path: "en/en_GB/northern_english_male/medium/en_GB-northern_english_male-medium", size: "65 MB", credit: "Northern English male recordings, CC BY-SA 4.0 (openslr.org/83)" },
  "piper:cori": { name: "Cori (UK, female)", path: "en/en_GB/cori/medium/en_GB-cori-medium", size: "65 MB", credit: "Hi-Fi TTS dataset, NVIDIA, CC BY 4.0 (openslr.org/109)" },
};
const KOKORO_VOICES = {
  af_heart: "Heart ★ (US, female)", af_bella: "Bella ★ (US, female)", af_nicole: "Nicole (US, female, soft)",
  bf_emma: "Emma (UK, female)", am_michael: "Michael (US, male)", am_fenrir: "Fenrir (US, male)",
  am_puck: "Puck (US, male)", bm_george: "George (UK, male)", bm_fable: "Fable (UK, male)",
  bm_lewis: "Lewis (UK, male)", bm_daniel: "Daniel (UK, male)", bf_isabella: "Isabella (UK, female)",
};
const engineOf = (id) => (PIPER_VOICES[id] ? "piper" : "kokoro");
const voiceSpec = (id) => (PIPER_VOICES[id] ? { engine: "piper", path: PIPER_VOICES[id].path, speaker: PIPER_VOICES[id].speaker } : { engine: "kokoro", id });

const flag = {
  get(k) { try { return localStorage.getItem("wb." + k) === "yes"; } catch { return false; } },
  set(k, on) { if (on) localStorage.setItem("wb." + k, "yes"); else localStorage.removeItem("wb." + k); },
};

const neural = {
  worker: null, engine: null, calls: new Map(), n: 0, onProgress: null, stage: "",  // stage: what the worker last said it was doing
  clips: new Map(),  // "voice|text" -> Promise<object URL>
  wanted: [], busy: false,

  // which: "kokoro", or a Piper voice's id
  has: (which) => flag.get(PIPER_VOICES[which]?.shares || which),
  ids() { return [...Object.keys(PIPER_VOICES).filter((id) => this.has(id)), ...(this.has("kokoro") ? Object.keys(KOKORO_VOICES) : [])]; },

  call(job, data = {}) {
    // Only one engine in memory at a time: changing engines starts a fresh worker.
    if (this.worker && data.voice && this.engine !== data.voice.engine) this.stop("Changing voices");
    if (data.voice) this.engine = data.voice.engine;
    if (!this.worker) {
      this.worker = new Worker("tts-worker.js", { type: "module" });
      this.worker.onmessage = ({ data: m }) => {
        if (m.type === "progress") { this.stage = m.text; return this.onProgress?.(m.text); }
        const c = this.calls.get(m.id);
        this.calls.delete(m.id);
        if (m.error) c?.reject(new Error(m.error));
        else c?.resolve(m);
      };
      this.worker.onerror = (e) => this.stop("The voice engine stopped: " + (e.message || "it couldn't start (no connection, or not enough memory?)"));
    }
    return new Promise((resolve, reject) => {
      this.calls.set(++this.n, { resolve, reject });
      this.worker.postMessage({ id: this.n, job, ...data });
    });
  },

  stop(why) {
    this.worker?.terminate();
    this.worker = null;
    for (const c of this.calls.values()) c.reject(new Error(why));
    this.calls.clear();
  },

  async download(which, onProgress) {
    this.onProgress = onProgress;
    await navigator.storage?.persist?.();  // ask the browser not to clear it when space runs short
    const kokoro = which === "kokoro";
    try { await this.call("load", { voice: voiceSpec(kokoro ? "af_heart" : which), all: kokoro ? Object.keys(KOKORO_VOICES) : undefined }); }
    catch (e) { this.stop(e.message); throw e; }
    finally { this.onProgress = null; }
    flag.set(which, true);
  },

  async remove(which) {
    this.stop("Removed");
    this.clips.clear();
    this.wanted = [];
    flag.set(which, false);
    if (which === "kokoro") return Promise.all(["transformers-cache", "kokoro-voices"].map((c) => caches.delete(c)));
    const cache = await caches.open("piper-voices");
    const left = Object.keys(PIPER_VOICES).some((id) => this.has(id));  // the shared pronunciation files stay while one is
    for (const r of await cache.keys()) if (!left || r.url.includes(PIPER_VOICES[which].path)) await cache.delete(r);
  },

  // The audio of each text in turn, the first being the one needed now. One is made at a time, and
  // a new list replaces what was waiting, so jumping elsewhere doesn't wait behind the old place.
  prepare(voice, texts) {
    this.wanted = texts.map((text) => ({ voice, text }));
    this.pump();
    return this.clip(voice, texts[0]);
  },

  clip(voice, text) {
    const p = this.entry(voice, text);
    this.pump();
    return p;
  },

  entry(voice, text) {  // a clip's promise, made if need be; only pump() starts the work
    const key = voice + "|" + text;
    if (!this.clips.has(key)) {
      let settle;
      const p = new Promise((resolve, reject) => (settle = { resolve, reject }));
      p.catch(() => this.clips.delete(key));
      this.clips.set(key, Object.assign(p, settle, { started: false, ready: false }));
    }
    return this.clips.get(key);
  },

  async pump() {
    if (this.busy) return;
    let next, p;
    do {
      next = this.wanted.shift();
      if (!next) return;
      p = this.entry(next.voice, next.text);
    } while (p.started);
    p.started = this.busy = true;
    try {
      const { blob } = await this.call("say", { voice: voiceSpec(next.voice), text: next.text });
      p.ready = true;
      p.resolve(URL.createObjectURL(blob));
    } catch (e) { p.reject(e); }
    this.busy = false;
    // Keep memory bounded: let the oldest finished clips go.
    for (const [key, old] of this.clips) {
      if (this.clips.size <= 30) break;
      if (!old.ready) continue;
      this.clips.delete(key);
      old.then(URL.revokeObjectURL);
    }
    this.pump();
  },
};

// The model reads about 500 sounds at a time: a very long sentence goes in pieces.
function speakable(text, max = 300) {
  const out = [];
  while (text.length > max) {
    const head = text.slice(0, max);
    const at = Math.max(...[";", ":", ",", "—"].map((c) => head.lastIndexOf(c) + 1));
    const cut = at > max / 3 ? at : head.lastIndexOf(" ") + 1 || max;
    out.push(text.slice(0, cut).trim());
    text = text.slice(cut).trim();
  }
  if (text) out.push(text);
  return out;
}
