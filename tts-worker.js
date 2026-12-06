// Kokoro, the app's neural voices, run on this device. In a worker so that speaking doesn't freeze
// the page, and so the code loaded from outside (the library, pinned) can't reach the reader's
// GitHub token: workers have no access to localStorage, where it's kept.
// Imported when first needed, not at the top: a worker's own top-level imports fall under the
// page's rules (its own scripts only).
const LIBRARY = "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";  // ~92 MB, 8-bit; kept by the browser once fetched
const VOICE_URL = (v) => `https://huggingface.co/${MODEL}/resolve/main/voices/${v}.bin`;
let tts = null;

// The voices too (half a megabyte each), into the cache the library reads them from.
async function fetchVoices(ids) {
  const cache = await caches.open("kokoro-voices");
  for (const [n, id] of ids.entries()) {
    if (!(await cache.match(VOICE_URL(id)))) await cache.add(VOICE_URL(id));
    postMessage({ type: "progress", text: `voices ${n + 1} of ${ids.length}` });
  }
}

const jobs = {
  // gpu: only for the comparison in the menu; the graphics chip needs the full model (~330 MB).
  async load({ voices, gpu }) {
    if (!tts) postMessage({ type: "progress", text: "starting the voice engine" });
    const { KokoroTTS } = await import(LIBRARY);
    if (!tts) postMessage({ type: "progress", text: "loading the model" });
    tts ||= await KokoroTTS.from_pretrained(MODEL, {
      ...(gpu ? { dtype: "fp32", device: "webgpu" } : { dtype: "q8", device: "wasm" }),
      progress_callback: (p) => {
        if (p.status === "progress" && p.file.endsWith(".onnx")) postMessage({ type: "progress", text: `loading the model ${Math.round(p.progress)}%` });
      },
    });
    if (voices) await fetchVoices(voices);
    return {};
  },
  async say({ text, voice, gpu }) {
    await jobs.load({ gpu });
    postMessage({ type: "progress", text: "making speech" });
    return { blob: (await tts.generate(text, { voice })).toBlob() };
  },
};

let queue = Promise.resolve();  // one job at a time: the model can't make two clips at once
onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try { postMessage({ type: "done", id: data.id, ...(await jobs[data.job](data)) }); }
    catch (e) { postMessage({ type: "done", id: data.id, error: String(e.message || e) }); }
  });
};
