// Worker de transcripción: corre Whisper dentro del navegador con Transformers.js.
// El audio nunca sale del equipo del usuario.
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';

env.allowLocalModels = false;

const SR = 16000;
let asr = null;
let loadedKey = '';

async function hasWebGPU() {
  try {
    if (!self.navigator || !navigator.gpu) return false;
    const adapter = await navigator.gpu.requestAdapter();
    return !!adapter;
  } catch { return false; }
}

async function load(model, onProgress) {
  const gpu = await hasWebGPU();
  const key = model + (gpu ? ':gpu' : ':cpu');
  if (asr && loadedKey === key) return;
  const tries = gpu
    ? [{ device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' } }, { device: 'wasm', dtype: 'q8' }]
    : [{ device: 'wasm', dtype: 'q8' }];
  let lastErr;
  for (const opt of tries) {
    try {
      asr = await pipeline('automatic-speech-recognition', model, { ...opt, progress_callback: onProgress });
      loadedKey = key;
      postMessage({ type: 'device', device: opt.device });
      return;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// Corta el audio en ventanas de ~30 s, buscando el punto más silencioso
// cerca del final de cada ventana para no partir palabras.
function split(audio) {
  const win = 30 * SR, look = 4 * SR, frame = Math.round(0.05 * SR);
  const out = [];
  let s = 0;
  while (s < audio.length) {
    let e = Math.min(s + win, audio.length);
    if (e < audio.length) {
      let best = e, bestE = Infinity;
      for (let p = e - look; p + frame <= e; p += frame) {
        let sum = 0;
        for (let i = p; i < p + frame; i++) sum += audio[i] * audio[i];
        if (sum < bestE) { bestE = sum; best = p + (frame >> 1); }
      }
      e = best;
    }
    out.push([s, e]);
    s = e;
  }
  return out;
}

const mt = {};
async function translate(texts, models) {
  let cur = texts;
  for (let m = 0; m < models.length; m++) {
    if (!mt[models[m]]) {
      const files = {};
      mt[models[m]] = await pipeline('translation', models[m], {
        dtype: 'q8', device: 'wasm',
        progress_callback: (p) => {
          if (p.status === 'progress' && p.file) {
            files[p.file] = { l: p.loaded || 0, t: p.total || 0 };
            let L = 0, T = 0; for (const f of Object.values(files)) { L += f.l; T += f.t; }
            postMessage({ type: 'tr-download', progress: T ? L / T : 0 });
          }
        },
      });
    }
    const t = mt[models[m]], out = [];
    for (let i = 0; i < cur.length; i++) {
      const r = await t(cur[i], { max_new_tokens: 400 });
      out.push(((Array.isArray(r) ? r[0] : r).translation_text || '').trim());
      postMessage({ type: 'tr-progress', progress: (m + (i + 1) / cur.length) / models.length });
    }
    cur = out;
  }
  return cur;
}

self.onmessage = async (ev) => {
  const { type, audio, model, language } = ev.data || {};
  if (type === 'translate') {
    try { postMessage({ type: 'tr-done', texts: await translate(ev.data.texts, ev.data.models) }); }
    catch (err) { postMessage({ type: 'tr-error', message: String((err && err.message) || err) }); }
    return;
  }
  if (type !== 'run') return;
  try {
    const files = {};
    await load(model, (p) => {
      if (p.status === 'progress' && p.file) {
        files[p.file] = { l: p.loaded || 0, t: p.total || 0 };
        let L = 0, T = 0;
        for (const f of Object.values(files)) { L += f.l; T += f.t; }
        postMessage({ type: 'download', progress: T ? L / T : 0, loaded: L, total: T });
      }
    });
    postMessage({ type: 'ready' });

    const segs = split(audio);
    const all = [];
    for (let i = 0; i < segs.length; i++) {
      const [s, e] = segs[i];
      const opts = { task: 'transcribe', return_timestamps: true };
      if (language && language !== 'auto') opts.language = language;
      const r = await asr(audio.subarray(s, e), opts);
      const off = s / SR, len = (e - s) / SR;
      const raw = (r.chunks && r.chunks.length) ? r.chunks : [{ text: r.text || '', timestamp: [0, len] }];
      const chunks = raw
        .map(c => ({
          text: (c.text || '').trim(),
          start: off + (c.timestamp?.[0] ?? 0),
          end: off + (c.timestamp?.[1] ?? len),
        }))
        .filter(c => c.text);
      all.push(...chunks);
      postMessage({ type: 'partial', chunks, progress: (i + 1) / segs.length });
    }
    postMessage({ type: 'done', chunks: all });
  } catch (err) {
    postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
};
