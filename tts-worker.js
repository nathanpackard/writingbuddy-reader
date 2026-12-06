// The downloadable neural voices, run on this device: Piper (light and quick: it keeps up on a
// phone) and Kokoro (more natural, much slower). In a worker so that speaking doesn't freeze the
// page, and so the code loaded from outside (pinned versions) can't reach the reader's GitHub
// token: workers have no access to localStorage, where it's kept.
//
// Libraries are imported when first needed, not at the top: a worker's own top-level imports fall
// under the page's rules (its own scripts only).
const KOKORO_LIBRARY = "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js";
const KOKORO_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";  // ~92 MB, 8-bit
const KOKORO_VOICE_URL = (v) => `https://huggingface.co/${KOKORO_MODEL}/resolve/main/voices/${v}.bin`;
const ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";  // runs Piper's models
const PHONEMIZE = "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize";  // eSpeak NG
const PIPER = "https://huggingface.co/rhasspy/piper-voices/resolve/main/";
const progress = (text) => postMessage({ type: "progress", text });

// A file fetched once and kept by the browser.
async function kept(url, label) {
  const cache = await caches.open("piper-voices");
  let r = await cache.match(url);
  if (r) return r.arrayBuffer();
  r = await fetch(url);
  if (!r.ok) throw new Error(`couldn't download ${label} (${r.status})`);
  const total = +r.headers.get("content-length"), parts = [];
  let got = 0;
  for (const reader = r.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    progress(`downloading ${label} ${total > got ? Math.round((100 * got) / total) + "%" : Math.round(got / 1e6) + " MB"}`);
  }
  const bytes = await new Blob(parts).arrayBuffer();
  await cache.put(url, new Response(bytes));
  return bytes;
}

// ---- Piper: text → sounds (eSpeak) → audio (the voice's model)
let ort = null, phonemizer = null, piper = null;  // piper: the one voice in memory

async function loadPhonemizer() {
  const source = new TextDecoder().decode(await kept(PHONEMIZE + ".js", "pronunciation"));
  const create = new Function(source + "\nreturn createPiperPhonemize;")();
  const url = async (ext, type) => URL.createObjectURL(new Blob([await kept(PHONEMIZE + ext, "pronunciation")], { type }));
  const wasm = await url(".wasm", "application/wasm"), data = await url(".data", "application/octet-stream");
  return (text, language) => new Promise((resolve, reject) => {
    create({ print: (line) => resolve(JSON.parse(line).phoneme_ids), printErr: (e) => reject(new Error(e)),
      locateFile: (f) => (f.endsWith(".wasm") ? wasm : f.endsWith(".data") ? data : f) })
      .then((m) => m.callMain(["-l", language, "--input", JSON.stringify([{ text }]), "--espeak_data", "/espeak-ng-data"]))
      .catch(reject);
  });
}

async function loadPiper(path) {
  if (!ort) {
    progress("starting the voice engine");
    ort = await import(ORT + "ort.wasm.min.mjs");
    ort.env.wasm.wasmPaths = ORT;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  }
  phonemizer ||= await loadPhonemizer();
  if (piper?.path !== path) {
    await piper?.session.release();
    piper = null;
    const config = JSON.parse(new TextDecoder().decode(await kept(PIPER + path + ".onnx.json", "the voice's settings")));
    const model = await kept(PIPER + path + ".onnx", "the voice");
    progress("loading the voice");
    piper = { path, config, session: await ort.InferenceSession.create(model) };
  }
  return piper;
}

async function piperSay(path, text, speaker = 0) {
  const { config, session } = await loadPiper(path);
  progress("making speech");
  const ids = await phonemizer(text, config.espeak.voice);
  const { noise_scale, length_scale, noise_w } = config.inference;
  const feeds = {
    input: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
    input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor("float32", Float32Array.from([noise_scale, length_scale, noise_w]), [3]),
  };
  if (config.num_speakers > 1) feeds.sid = new ort.Tensor("int64", BigInt64Array.from([BigInt(speaker)]), [1]);
  return wav((await session.run(feeds)).output.data, config.audio.sample_rate);
}

// ---- Kokoro
let kokoro = null;
async function loadKokoro(gpu) {
  if (kokoro) return kokoro;
  progress("starting the voice engine");
  const { KokoroTTS } = await import(KOKORO_LIBRARY);
  progress("loading the model");
  kokoro = await KokoroTTS.from_pretrained(KOKORO_MODEL, {
    // gpu: only for the comparison in the menu; the graphics chip needs the full model (~330 MB).
    ...(gpu ? { dtype: "fp32", device: "webgpu" } : { dtype: "q8", device: "wasm" }),
    progress_callback: (p) => {
      if (p.status === "progress" && p.file.endsWith(".onnx")) progress(`loading the model ${Math.round(p.progress)}%`);
    },
  });
  return kokoro;
}

// The voices too (half a megabyte each), into the cache the library reads them from.
async function fetchVoices(ids) {
  const cache = await caches.open("kokoro-voices");
  for (const [n, id] of ids.entries()) {
    if (!(await cache.match(KOKORO_VOICE_URL(id)))) await cache.add(KOKORO_VOICE_URL(id));
    progress(`voices ${n + 1} of ${ids.length}`);
  }
}

// A WAV file of the samples, without the silence at either end (the reader sets its own pauses).
function wav(samples, rate) {
  const loud = (x) => Math.abs(x) > 0.006, pad = Math.round(rate * 0.04);
  let from = samples.findIndex(loud), to = samples.length - 1;
  while (to > from && !loud(samples[to])) to--;
  const cut = from < 0 ? samples : samples.subarray(Math.max(0, from - pad), Math.min(samples.length, to + pad));
  const v = new DataView(new ArrayBuffer(44 + cut.length * 2));
  const put = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  put(0, "RIFF"); v.setUint32(4, 36 + cut.length * 2, true); put(8, "WAVEfmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); put(36, "data"); v.setUint32(40, cut.length * 2, true);
  for (let i = 0; i < cut.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, cut[i])) * 32767, true);
  return new Blob([v], { type: "audio/wav" });
}

// voice: {engine: "piper", path} or {engine: "kokoro", id}
const jobs = {
  async load({ voice, all, gpu }) {
    if (voice.engine === "piper") await loadPiper(voice.path);
    else {
      await loadKokoro(gpu);
      if (all) await fetchVoices(all);
    }
    return {};
  },
  async say({ voice, text, gpu }) {
    if (voice.engine === "piper") return { blob: await piperSay(voice.path, text, voice.speaker) };
    const tts = await loadKokoro(gpu);
    progress("making speech");
    const out = await tts.generate(text, { voice: voice.id });
    return { blob: wav(out.audio, out.sampling_rate) };
  },
};

let queue = Promise.resolve();  // one job at a time: a model can't make two clips at once
onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try { postMessage({ type: "done", id: data.id, ...(await jobs[data.job](data)) }); }
    catch (e) { postMessage({ type: "done", id: data.id, error: String(e.message || e) }); }
  });
};
