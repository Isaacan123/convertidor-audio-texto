/* VozClara: audio → transcripción → texto bien redactado. */
{
  const $ = (id) => document.getElementById(id);
  const SR = 16000;
  const state = { file: null, chunks: [], result: null, worker: null, url: null };

  /* ---------- Onda decorativa ---------- */
  const wave = $('wave');
  const N = 46;
  wave.innerHTML = Array.from({ length: N }, (_, i) => {
    const h = 18 + Math.round(78 * Math.abs(Math.sin(i * 0.47) * Math.cos(i * 0.13)));
    const red = i > N * 0.42 && i < N * 0.58;
    return `<i class="${red ? 'r' : ''}" style="--h:${h};--d:${(i * 0.09).toFixed(2)}"></i>`;
  }).join('');

  /* ---------- Utilidades ---------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); };
  const fmtTime = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const fmtDur = (s) => { s = Math.round(s); if (s < 60) return s + ' s'; const m = Math.floor(s / 60); return m < 60 ? `${m} min ${s % 60 ? (s % 60) + ' s' : ''}`.trim() : `${Math.floor(m / 60)} h ${m % 60} min`; };
  const mb = (b) => (b / 1048576).toFixed(0) + ' MB';
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };

  /* ---------- Preferencias ---------- */
  ['lang', 'model'].forEach((id) => { const v = store.get('vc-' + id); if (v && [...$(id).options].some((o) => o.value === v)) $(id).value = v; $(id).addEventListener('change', () => store.set('vc-' + id, $(id).value)); });
  const savedKey = store.get('vc-key');
  if (savedKey) { $('apikey').value = savedKey; $('remember').checked = true; }
  $('remember').addEventListener('change', () => store.set('vc-key', $('remember').checked ? $('apikey').value.trim() : null));
  $('apikey').addEventListener('input', () => { if ($('remember').checked) store.set('vc-key', $('apikey').value.trim()); });

  /* ---------- Carga del archivo ---------- */
  const drop = $('drop');
  drop.addEventListener('click', (e) => { if (!e.target.closest('button,label,form')) $('file').click(); });
  drop.addEventListener('keydown', (e) => { if (e.target === drop && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); $('file').click(); } });
  // Soltar en cualquier parte de la página: archivos o enlaces arrastrados desde otra pestaña
  let dragDepth = 0;
  const isAudio = (f) => f && (/^(audio|video)\//.test(f.type) || /\.(mp3|wav|m4a|ogg|oga|opus|webm|flac|aac|mp4|mov|amr|3gp)$/i.test(f.name || ''));
  document.addEventListener('dragenter', (e) => { if (![...e.dataTransfer.types].some((t) => t === 'Files' || t === 'text/uri-list')) return; e.preventDefault(); dragDepth++; $('dropall').classList.add('show'); drop.classList.add('over'); });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('dropall').classList.remove('show'); drop.classList.remove('over'); } });
  document.addEventListener('drop', (e) => {
    e.preventDefault(); dragDepth = 0; $('dropall').classList.remove('show'); drop.classList.remove('over');
    const f = [...e.dataTransfer.files].find(isAudio) || e.dataTransfer.files[0];
    if (f) return isAudio(f) ? start(f) : toast('Ese archivo no parece ser un audio');
    const url = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '').split('\n').find((l) => /^https?:/i.test(l.trim()));
    if (url) fromUrl(url.trim());
  });
  // Pegar con Ctrl+V / ⌘+V: un archivo copiado o un enlace
  document.addEventListener('paste', (e) => {
    if (e.target.closest && e.target.closest('[contenteditable], textarea, input:not(#link)')) return;
    const files = [...(e.clipboardData?.files || [])];
    const f = files.find(isAudio);
    if (f) { e.preventDefault(); return start(f); }
    if (files.length) { e.preventDefault(); return toast('Lo que pegaste no es un audio'); }
    const txt = (e.clipboardData?.getData('text') || '').trim();
    if (e.target.id !== 'link' && /^https?:\/\/\S+$/i.test(txt)) { e.preventDefault(); $('link').value = txt; fromUrl(txt); }
  });
  $('link-form').addEventListener('submit', (e) => { e.preventDefault(); const u = $('link').value.trim(); if (u) fromUrl(u); });

  const SOCIAL = /youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|vimeo\.com|twitch\.tv|spotify\.com/i;
  async function fromUrl(url) {
    if (SOCIAL.test(url)) { setMode($('m-redes')); $('social-link').value = url; $('redes').scrollIntoView({ behavior: 'smooth', block: 'center' }); return toast('Para este sitio graba el audio de la pestaña: sigue los 3 pasos'); }
    if (/drive\.google\.com\/file\/d\/([^/]+)/.test(url)) url = 'https://drive.google.com/uc?export=download&id=' + url.match(/\/d\/([^/]+)/)[1];
    toast('Descargando el audio del enlace…');
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(res.status);
      const blob = await res.blob();
      if (!/^(audio|video)\//.test(blob.type) && !/\.(mp3|wav|m4a|ogg|opus|webm|flac|aac|mp4)(\?|$)/i.test(url)) throw new Error('tipo');
      const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'audio') || 'audio';
      start(new File([blob], name, { type: blob.type || 'audio/mpeg' }));
    } catch (err) {
      toast(err.message === 'tipo' ? 'El enlace no lleva a un archivo de audio' : 'Ese sitio no deja leer el audio desde otra página. Descárgalo y arrástralo aquí.');
    }
  }
  $('file').addEventListener('change', () => { const f = $('file').files[0]; if (f) start(f); $('file').value = ''; });
  $('demo').addEventListener('click', runDemo);
  $('again').addEventListener('click', () => { $('resultado').hidden = true; $('trabajo').hidden = true; $('inicio').scrollIntoView({ behavior: 'smooth' }); });


  /* ---------- Modos: subir / dictar ---------- */
  const modes = [$('m-subir'), $('m-dictar'), $('m-redes')];
  function setMode(btn) { modes.forEach((m) => { const on = m === btn; m.setAttribute('aria-selected', on); m.tabIndex = on ? 0 : -1; $(m.getAttribute('aria-controls')).hidden = !on; }); store.set('vc-mode', btn.id); }
  modes.forEach((m, i) => {
    m.addEventListener('click', () => setMode(m));
    m.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const n = modes[(i + d + modes.length) % modes.length]; setMode(n); n.focus(); } });
  });
  { const mm = store.get('vc-mode'); if (mm && $(mm)) setMode($(mm)); }

  /* ---------- Dictado en vivo ---------- */
  const SRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const LANGS = { spanish: 'es', english: 'en-US', portuguese: 'pt-BR', french: 'fr-FR', italian: 'it-IT', german: 'de-DE' };
  const dict = { on: false, paused: false, rec: null, media: null, stream: null, parts: [], finals: [], t0: 0, acc: 0, timer: null };
  const dText = $('dict-text');
  $('dict-engine').textContent = SRec ? 'El texto aparece en vivo mientras hablas' : 'Tu navegador no muestra texto en vivo: se transcribe al terminar';

  function recLang() {
    const v = $('lang').value, nav = navigator.language || 'es-MX';
    if (v === 'auto') return nav;
    if (v === 'spanish') return nav.toLowerCase().startsWith('es') ? nav : 'es-MX';
    return LANGS[v] || nav;
  }
  function voiceCommands(t) {
    return t
      .replace(/\s*\b(punto y aparte|nuevo párrafo|punto y seguido)\b\s*/gi, '. ')
      .replace(/\s*\bdos puntos\b\s*/gi, ': ')
      .replace(/\s*\bpunto y coma\b\s*/gi, '; ')
      .replace(/\s*\bcoma\b\s*/gi, ', ')
      .replace(/\s*\b(signo de interrogación|cierra interrogación)\b\s*/gi, '? ')
      .replace(/\s*\bpunto\s*$/i, '.')
      .replace(/\s+([,.;:?])/g, '$1').trim();
  }
  const elapsed = () => dict.acc + (dict.on && !dict.paused ? (performance.now() - dict.t0) / 1000 : 0);
  function tick() { $('dict-time').textContent = fmtTime(elapsed()); }
  function showText(interim) {
    const fin = dict.finals.map((f) => f.text).join(' ');
    dText.innerHTML = esc(fin) + (interim ? ' <span class="interim">' + esc(interim) + '</span>' : '');
    dText.scrollTop = dText.scrollHeight;
  }
  function startRecognition() {
    if (!SRec) return;
    const r = new SRec();
    r.lang = recLang(); r.continuous = true; r.interimResults = true;
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i], txt = res[0].transcript;
        if (res.isFinal) {
          const t = voiceCommands(txt);
          if (t) { const end = elapsed(); dict.finals.push({ text: t, start: Math.max(0, end - t.split(' ').length * 0.4), end }); }
        } else interim += txt;
      }
      showText(voiceCommands(interim));
    };
    r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { toast('Permite el micrófono para dictar'); } };
    r.onend = () => { if (dict.on && !dict.paused && dict.rec === r) { try { r.start(); } catch {} } };
    dict.rec = r;
    try { r.start(); } catch {}
  }
  async function dictStart() {
    if (!navigator.mediaDevices?.getUserMedia) return toast('Tu navegador no permite usar el micrófono');
    try { dict.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { return toast('No se pudo usar el micrófono. Revisa los permisos.'); }
    dict.parts = []; dict.finals = []; dict.acc = 0; dText.textContent = '';
    try {
      dict.media = new MediaRecorder(dict.stream);
      dict.media.ondataavailable = (e) => { if (e.data.size) dict.parts.push(e.data); };
      dict.media.start(1000);
    } catch { dict.media = null; }
    dict.on = true; dict.paused = false; dict.t0 = performance.now();
    dict.timer = setInterval(tick, 250);
    startRecognition();
    $('rec').classList.add('on'); $('rec').setAttribute('aria-label', 'Terminar dictado');
    $('dict-state').textContent = 'Escuchando…';
    $('dict-pause').disabled = false; $('dict-stop').disabled = false; $('dict-pause').textContent = 'Pausar';
  }
  function dictPause() {
    if (!dict.on) return;
    if (!dict.paused) {
      dict.acc = elapsed(); dict.paused = true;
      try { dict.rec && dict.rec.stop(); } catch {}
      try { dict.media && dict.media.pause(); } catch {}
      $('dict-state').textContent = 'En pausa'; $('dict-pause').textContent = 'Continuar'; $('rec').classList.remove('on');
    } else {
      dict.paused = false; dict.t0 = performance.now();
      try { dict.media && dict.media.resume(); } catch {}
      startRecognition();
      $('dict-state').textContent = 'Escuchando…'; $('dict-pause').textContent = 'Pausar'; $('rec').classList.add('on');
    }
  }
  async function dictStop() {
    if (!dict.on) return;
    const dur = elapsed();
    dict.acc = dur; dict.on = false; clearInterval(dict.timer); tick();
    const r = dict.rec; dict.rec = null; try { r && r.stop(); } catch {}
    const blob = await new Promise((res) => {
      if (!dict.media || dict.media.state === 'inactive') return res(null);
      dict.media.onstop = () => res(new Blob(dict.parts, { type: dict.media.mimeType || 'audio/webm' }));
      try { dict.media.stop(); } catch { res(null); }
    });
    dict.stream && dict.stream.getTracks().forEach((t) => t.stop());
    $('rec').classList.remove('on'); $('rec').setAttribute('aria-label', 'Empezar a dictar');
    $('dict-pause').disabled = true; $('dict-stop').disabled = true;
    $('dict-state').textContent = 'Pulsa para dictar de nuevo';
    const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
    const name = `dictado_${stamp}.webm`;
    // El usuario pudo editar el texto a mano: usar lo que se ve en pantalla
    const typed = dText.innerText.trim();
    if (SRec && typed) {
      const edited = typed !== dict.finals.map((f) => f.text).join(' ').trim();
      const chunks = edited || !dict.finals.length ? [{ text: typed, start: 0, end: dur }] : dict.finals;
      if (blob) { if (state.url) URL.revokeObjectURL(state.url); state.url = URL.createObjectURL(blob); $('player').src = state.url; }
      finish(chunks, dur, name, false, true);
    } else if (blob && blob.size > 2000) {
      start(new File([blob], name, { type: blob.type }), true);
    } else toast('No se grabó nada. Inténtalo de nuevo.');
  }
  $('rec').addEventListener('click', () => (dict.on ? dictStop() : dictStart()));
  $('dict-pause').addEventListener('click', dictPause);
  $('dict-stop').addEventListener('click', dictStop);


  /* ---------- Grabar el audio de otra pestaña (YouTube, Facebook, TikTok, Instagram…) ---------- */
  const tabRec = { media: null, stream: null, parts: [], t0: 0, timer: null };
  $('social-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = $('social-link').value.trim();
    if (!/^https?:\/\//i.test(u)) return toast('Pega un enlace que empiece con https://');
    const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
    $('tab-state').textContent = 'Video abierto: ahora pulsa “Grabar audio de la pestaña”';
  });
  async function tabStart() {
    if (!navigator.mediaDevices?.getDisplayMedia) return toast('Tu navegador no permite grabar otra pestaña. Usa Chrome o Edge en computadora.');
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, preferCurrentTab: false, selfBrowserSurface: 'exclude', systemAudio: 'include', surfaceSwitching: 'include' });
    } catch { return toast('No se compartió ninguna pestaña'); }
    const audio = stream.getAudioTracks();
    if (!audio.length) { stream.getTracks().forEach((t) => t.stop()); return toast('Falta el audio: activa “Compartir audio de la pestaña” al elegirla'); }
    tabRec.stream = stream; tabRec.parts = [];
    tabRec.media = new MediaRecorder(new MediaStream(audio));
    tabRec.media.ondataavailable = (e) => { if (e.data.size) tabRec.parts.push(e.data); };
    tabRec.media.start(1000);
    stream.getTracks().forEach((t) => t.addEventListener('ended', tabStop));
    tabRec.t0 = performance.now();
    tabRec.timer = setInterval(() => { $('tab-time').textContent = fmtTime((performance.now() - tabRec.t0) / 1000); }, 250);
    $('tab-state').textContent = 'Grabando… reproduce el video';
    $('tab-rec').disabled = true; $('tab-stop').disabled = false;
  }
  async function tabStop() {
    const m = tabRec.media; if (!m || m.state === 'inactive') return;
    clearInterval(tabRec.timer);
    const blob = await new Promise((res) => { m.onstop = () => res(new Blob(tabRec.parts, { type: m.mimeType || 'audio/webm' })); m.stop(); });
    tabRec.stream.getTracks().forEach((t) => t.stop());
    tabRec.media = null;
    $('tab-rec').disabled = false; $('tab-stop').disabled = true;
    $('tab-state').textContent = 'Grabación terminada';
    if (blob.size < 2000) return toast('No se grabó audio. ¿Se estaba reproduciendo el video?');
    let host = 'video';
    try { host = new URL($('social-link').value.trim()).hostname.replace(/^www\./, '').split('.')[0]; } catch {}
    start(new File([blob], `${host}_${new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-')}.webm`, { type: blob.type }));
  }
  $('tab-rec').addEventListener('click', tabStart);
  $('tab-stop').addEventListener('click', tabStop);

  /* ---------- Pasos de progreso ---------- */
  function step(name, title, detail) {
    const order = ['audio', 'model', 'asr', 'write'];
    const idx = order.indexOf(name);
    document.querySelectorAll('#steps li').forEach((li, i) => { li.classList.toggle('ok', i < idx); li.classList.toggle('on', i === idx); });
    if (title) $('status-title').textContent = title;
    $('detail').textContent = detail || '';
  }
  const bar = (p) => { $('bar').style.width = Math.round(p * 100) + '%'; $('bar').parentElement.setAttribute('aria-valuenow', Math.round(p * 100)); };
  function fail(msg) { $('error').hidden = false; $('error').textContent = msg; $('status-title').textContent = 'No se pudo completar'; document.querySelectorAll('#steps li.on').forEach((li) => li.classList.remove('on')); }

  async function decode(file) {
    const buf = await file.arrayBuffer();
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    const ab = await new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); });
    ctx.close && ctx.close();
    const off = new OfflineAudioContext(1, Math.ceil(ab.duration * SR), SR);
    const src = off.createBufferSource(); src.buffer = ab; src.connect(off.destination); src.start();
    const out = await off.startRendering();
    return out.getChannelData(0);
  }

  async function start(file, dictation) {
    state.file = file; state.chunks = [];
    $('resultado').hidden = true; $('trabajo').hidden = false; $('error').hidden = true; $('live').textContent = '';
    $('file-name').textContent = file.name;
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = URL.createObjectURL(file); $('player').src = state.url; $('player').hidden = false;
    $('trabajo').scrollIntoView({ behavior: 'smooth', block: 'start' });
    bar(0); step('audio', 'Preparando el audio…', 'Convirtiendo a 16 kHz mono');
    let audio;
    try { audio = await decode(file); } catch (e) { return fail('No pudimos leer este archivo. Prueba con MP3, WAV o M4A.'); }
    const duration = audio.length / SR;
    if (duration < 0.5) return fail('El audio está vacío o es demasiado corto.');
    step('model', 'Cargando el modelo de voz…', 'Se guarda en tu navegador para la próxima vez');

    if (!state.worker) {
      try { state.worker = new Worker('js/worker.js', { type: 'module' }); }
      catch (e) { return fail('Tu navegador no permite ejecutar el transcriptor. Usa Chrome, Edge o Firefox recientes.'); }
    }
    const w = state.worker;
    const t0 = performance.now();
    w.onerror = () => fail('No se pudo cargar el transcriptor. Revisa tu conexión: la primera vez hay que descargar el modelo.');
    w.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'download') { bar(m.progress); $('detail').textContent = m.total ? `${mb(m.loaded)} de ${mb(m.total)}` : 'Descargando…'; }
      else if (m.type === 'device') { $('detail').textContent = m.device === 'webgpu' ? 'Usando la tarjeta gráfica (WebGPU)' : 'Usando el procesador'; }
      else if (m.type === 'ready') { bar(0); step('asr', 'Transcribiendo…', `Duración del audio: ${fmtDur(duration)}`); }
      else if (m.type === 'partial') {
        state.chunks.push(...m.chunks); bar(m.progress);
        const el = performance.now() - t0, left = m.progress > 0.05 ? (el / m.progress - el) / 1000 : 0;
        $('detail').textContent = `${Math.round(m.progress * 100)} %` + (left > 5 ? ` · quedan unos ${fmtDur(left)}` : '');
        $('live').textContent = state.chunks.map((c) => c.text).join(' ');
        $('live').scrollTop = $('live').scrollHeight;
      }
      else if (m.type === 'done') { finish(m.chunks, duration, file.name, false, dictation); }
      else if (m.type === 'error') {
        const net = /fetch|network|load|404|CORS/i.test(m.message);
        fail(net ? 'No se pudo descargar el modelo de voz. Revisa tu conexión a internet e inténtalo otra vez.' : 'Error al transcribir: ' + m.message);
      }
    };
    w.postMessage({ type: 'run', audio, model: $('model').value, language: $('lang').value }, [audio.buffer]);
  }

  async function finish(chunks, duration, name, demo, dictation) {
    step('write', 'Redactando el texto…', '');
    bar(1);
    const join = (cs) => cs.map((c) => c.text).join(' ').replace(/\s+/g, ' ').trim();
    const raw = join(chunks);
    if (!raw) { if (dictation) return toast('No se detectó voz en el dictado.'); return fail('No se detectó voz en el audio.'); }
    const src = sourceLang(raw), tgt = $('target').value;
    const needTr = !!tgt && tgt !== src;
    let note = demo ? 'Este es un ejemplo con una reunión inventada, para que veas cómo queda el resultado.' : '';
    let result = null, outChunks = chunks;
    const key = $('apikey').value.trim();
    if (key && !demo) {
      $('detail').textContent = needTr ? 'Redactando y traduciendo con IA' : 'Mejorando la redacción con IA';
      try { result = { ...localWrite(raw), ...(await aiWrite(raw, key, needTr ? LNAME[tgt] : null)), ai: true }; note = needTr ? `Redactado y traducido al ${LNAME[tgt]} con IA (Claude).` : 'Redactado con IA (Claude).'; }
      catch (e) { note = 'La IA no respondió (' + e.message + '). Se usa la redacción automática del navegador.'; }
    }
    if (!result) {
      if (needTr) {
        step('write', `Traduciendo al ${LNAME[tgt]}…`, '');
        if (dictation) toast(`Traduciendo al ${LNAME[tgt]}…`);
        try {
          const texts = await translateTexts(chunks.map((c) => c.text), src, tgt);
          outChunks = chunks.map((c, i) => ({ ...c, text: (texts[i] ?? c.text).trim() })).filter((c) => c.text);
          note = (note ? note + ' ' : '') + `Traducido del ${LNAME[src] || src} al ${LNAME[tgt]}.`;
        } catch (e) { note = (note ? note + ' ' : '') + 'No se pudo traducir: ' + e.message; }
      }
      result = localWrite(join(outChunks), outChunks !== chunks ? tgt : src);
    }
    const translated = needTr && (result.ai || outChunks !== chunks);
    result.original = translated ? localWrite(raw).paragraphs : null;
    result.src = src; result.tgt = translated ? tgt : src;
    result.chunks = outChunks; result.duration = duration; result.name = name; result.raw = raw;
    state.result = result;
    render(result, note);
    if (dictation) setTimeout(() => { download(asMarkdown(), 'md', 'text/markdown'); toast('Archivo .md creado'); }, 400);
    document.querySelectorAll('#steps li').forEach((li) => { li.classList.add('ok'); li.classList.remove('on'); });
    $('status-title').textContent = 'Listo';
    $('detail').textContent = '';
  }

  /* ---------- Traducción ---------- */
  const LNAME = { es: 'español', en: 'inglés', fr: 'francés', pt: 'portugués', it: 'italiano', de: 'alemán', zh: 'chino', ja: 'japonés', ko: 'coreano', ar: 'árabe', ru: 'ruso' };
  const WHISPER2ISO = { spanish: 'es', english: 'en', portuguese: 'pt', french: 'fr', italian: 'it', german: 'de' };
  // Modelos abiertos (Opus-MT) para traducir sin internet cuando el navegador no trae traductor
  const TO_EN = { es: 'Xenova/opus-mt-es-en', fr: 'Xenova/opus-mt-fr-en', de: 'Xenova/opus-mt-de-en', it: 'Xenova/opus-mt-it-en', ru: 'Xenova/opus-mt-ru-en', zh: 'Xenova/opus-mt-zh-en', ar: 'Xenova/opus-mt-ar-en', ja: 'Xenova/opus-mt-jap-en', ko: 'Xenova/opus-mt-ko-en', pt: 'Xenova/opus-mt-mul-en' };
  const FROM_EN = { es: 'Xenova/opus-mt-en-es', fr: 'Xenova/opus-mt-en-fr', de: 'Xenova/opus-mt-en-de', it: 'Xenova/opus-mt-en-it', ru: 'Xenova/opus-mt-en-ru', zh: 'Xenova/opus-mt-en-zh', ar: 'Xenova/opus-mt-en-ar', ja: 'Xenova/opus-mt-en-jap' };

  function sourceLang(text) {
    const v = $('lang').value;
    if (WHISPER2ISO[v]) return WHISPER2ISO[v];
    const w = ' ' + text.toLowerCase().replace(/[^\p{L}\s]/gu, ' ') + ' ';
    const count = (list) => list.reduce((n, x) => n + (w.split(' ' + x + ' ').length - 1), 0);
    const scores = {
      es: count(['que', 'el', 'los', 'por', 'una', 'con', 'para', 'es', 'del', 'pero']),
      en: count(['the', 'and', 'is', 'to', 'of', 'that', 'it', 'you', 'with', 'for']),
      pt: count(['não', 'uma', 'com', 'para', 'você', 'é', 'os', 'mas', 'muito', 'isso']),
      fr: count(['le', 'les', 'est', 'et', 'des', 'une', 'pas', 'vous', 'nous', 'avec']),
      it: count(['il', 'che', 'non', 'di', 'per', 'una', 'sono', 'gli', 'questo', 'anche']),
      de: count(['der', 'die', 'und', 'ist', 'nicht', 'das', 'ich', 'mit', 'sie', 'ein']),
    };
    if (/[一-鿿]/.test(text)) return 'zh';
    if (/[぀-ヿ]/.test(text)) return 'ja';
    if (/[가-힯]/.test(text)) return 'ko';
    if (/[؀-ۿ]/.test(text)) return 'ar';
    if (/[Ѐ-ӿ]/.test(text)) return 'ru';
    return Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
  }

  // 1) Traductor integrado del navegador (Chrome/Edge, en el equipo)
  const nativeTr = {};
  const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  async function nativeTranslator(src, tgt) {
    if (!('Translator' in self)) return null;
    const k = src + '>' + tgt;
    if (nativeTr[k]) return nativeTr[k];
    // Algunos navegadores anuncian el traductor pero no responden: no esperar de más
    const av = await timeout(Translator.availability({ sourceLanguage: src, targetLanguage: tgt }), 4000);
    if (av !== 'available') return null;
    nativeTr[k] = await timeout(Translator.create({ sourceLanguage: src, targetLanguage: tgt }), 8000);
    return nativeTr[k];
  }
  // Preparar el traductor en cuanto el usuario elige idioma (el navegador lo exige tras un clic)
  $('target').addEventListener('change', () => {
    store.set('vc-target', $('target').value);
    const t = $('target').value, src = WHISPER2ISO[$('lang').value] || 'es';
    if (t && t !== src) nativeTranslator(src, t).catch(() => {});
  });
  { const v = store.get('vc-target'); if (v != null && [...$('target').options].some((o) => o.value === v)) $('target').value = v; }

  // 2) Modelos abiertos dentro del navegador (pasando por inglés si hace falta)
  function workerTranslate(texts, models) {
    if (!state.worker) state.worker = new Worker('js/worker.js', { type: 'module' });
    const w = state.worker, prev = w.onmessage;
    return new Promise((res, rej) => {
      w.onmessage = (ev) => {
        const m = ev.data;
        if (m.type === 'tr-download') $('detail').textContent = `Descargando el traductor: ${Math.round(m.progress * 100)} %`;
        else if (m.type === 'tr-progress') { $('detail').textContent = `Traduciendo: ${Math.round(m.progress * 100)} %`; bar(m.progress); }
        else if (m.type === 'tr-done') { w.onmessage = prev; res(m.texts); }
        else if (m.type === 'tr-error') { w.onmessage = prev; rej(new Error(m.message)); }
      };
      w.postMessage({ type: 'translate', texts, models });
    });
  }

  async function translateTexts(texts, src, tgt) {
    try {
      const nt = await nativeTranslator(src, tgt);
      if (nt) { const out = []; for (let i = 0; i < texts.length; i++) { out.push(await timeout(nt.translate(texts[i]), 20000)); bar((i + 1) / texts.length); } return out; }
    } catch {}
    const models = [];
    if (src !== 'en') { if (!TO_EN[src]) throw new Error(`no hay traductor sin conexión desde el ${LNAME[src] || src}`); models.push(TO_EN[src]); }
    if (tgt !== 'en') { if (!FROM_EN[tgt]) throw new Error(`para traducir al ${LNAME[tgt]} usa Chrome o Edge, o activa la redacción con IA`); models.push(FROM_EN[tgt]); }
    // Agrupar frases para que cada petición sea de tamaño razonable
    const groups = [], map = [];
    let buf = [], len = 0;
    texts.forEach((t, i) => { buf.push(i); len += t.length; if (len > 350) { groups.push(buf); buf = []; len = 0; } });
    if (buf.length) groups.push(buf);
    const joined = groups.map((g) => g.map((i) => texts[i]).join(' '));
    const out = await workerTranslate(joined, models);
    const res = new Array(texts.length).fill('');
    groups.forEach((g, k) => { res[g[0]] = out[k]; });
    return res;
  }

  /* ---------- Redacción local (sin internet) ---------- */
  const STOP = new Set('left said want good thanks okay right about would could should there their they have been were what when will just like really know think going yeah well also into from your which more some then them very a al algo algunos ante antes aquí así aunque bien bueno cada casi como con contra cual cuando de del desde donde dos el ella ellas ellos en entonces entre era eran es esa esas ese eso esos esta estaba estamos están estar este esto estos estoy fue fueron ha había han hasta hay la las le les lo los más me mi mis mismo mucho muy nada ni no nos nosotros o otra otro otros para pero poco por porque pues que qué quien se sea según ser si sí sido sin sobre solo son su sus también tan tanto te tenemos tener tengo ti tiene tienen todo todos tu tus un una uno unos usted ustedes va vamos van ver vez y ya yo creo cosa cosas hacer hace digamos hecho puede pueden tenía va voy mira oye gracias claro vale okay ok cómo dónde cuándo quién cuál cual algún alguna buenos días the and of to is in it that you this for are was'.split(' '));

  const HES = '(?:e+h+m*|e+m+|m+h*m+|hmm+|u+m+|a+h+)';
  function cleanText(t) {
    return t
      .replace(/\[[^\]]*\]|\([^)]*(música|risas|aplausos|music|applause|inaudible)[^)]*\)/gi, ' ')
      .replace(new RegExp(',\\s*' + HES + '\\s*,', 'giu'), ' ')
      .replace(new RegExp('(?<![\\p{L}])' + HES + '(?![\\p{L}])[,.]?\\s*', 'giu'), '')
      .replace(/,\s*(?:este|o sea|digamos|pues|bueno)\s*,/giu, ' ')
      .replace(/(^|[.!?]\s+)(?:bueno|este|pues|o sea|vale),\s+/giu, '$1')
      .replace(/(?<![\p{L}])([\p{L}']+)(?:\s+\1(?![\p{L}]))+/giu, '$1')
      .replace(/\s+([,.;:!?])/g, '$1')
      .replace(/([,.;:!?])(?=[\p{L}])/gu, '$1 ')
      .replace(/,\s*,+/g, ',')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function sentencesOf(t) {
    const parts = t.split(/(?<=[.!?…]["»”]?)\s+/u);
    const out = [];
    for (let s of parts) {
      s = s.trim().replace(/^[,;:\-–\s]+/, '');
      if (!s) continue;
      // Frases larguísimas sin puntuación: dividir en comas.
      if (s.split(' ').length > 45) {
        let buf = [];
        s.split(/,\s+/).forEach((p) => { buf.push(p); if (buf.join(', ').split(' ').length > 22) { out.push(buf.join(', ')); buf = []; } });
        if (buf.length) out.push(buf.join(', '));
      } else out.push(s);
    }
    return out.map(polish).filter((s) => s.replace(/[^\p{L}\d]/gu, '').length > 1);
  }

  function polish(s) {
    s = s.trim();
    if (!/[.!?…]["»”]?$/.test(s)) s = s.replace(/[,;:]$/, '') + '.';
    if (/\?$/.test(s) && !s.includes('¿')) s = '¿' + s;
    if (/!$/.test(s) && !s.includes('¡')) s = '¡' + s;
    return s.replace(/^([¿¡"«]*)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());
  }

  const words = (s) => (s.toLowerCase().match(/[\p{L}\d]+/gu) || []);

  function localWrite(raw, lang) {
    const text = cleanText(raw);
    const sents = sentencesOf(text);
    // Frecuencias de palabras con significado
    const freq = new Map();
    sents.forEach((s) => words(s).forEach((w) => { if (w.length > 3 && !STOP.has(w) && !/^\d+$/.test(w)) freq.set(w, (freq.get(w) || 0) + 1); }));
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1]);
    const maxF = top.length ? top[0][1] : 1;
    const scored = sents.map((s, i) => {
      const ws = words(s);
      const sc = ws.reduce((a, w) => a + (freq.get(w) || 0) / maxF, 0) / Math.pow(Math.max(ws.length, 1), 0.55);
      const bonus = (i === 0 ? 0.25 : 0) + (/\d/.test(s) ? 0.15 : 0) + (/(importante|clave|conclusi|decidi|acord|objetivo|resumen|necesit|debemos|vamos a|propuesta|problema|solución)/i.test(s) ? 0.3 : 0);
      return { s, i, sc: sc + bonus, n: ws.length };
    });
    const nSum = Math.min(5, Math.max(2, Math.round(sents.length * 0.15)));
    const best = scored.filter((x) => x.n >= 5).sort((a, b) => b.sc - a.sc);
    const sumSet = best.slice(0, nSum).sort((a, b) => a.i - b.i);
    const rest = sents.length > 8 ? best.slice(nSum) : best;
    const pts = rest.slice(0, Math.min(8, Math.max(3, Math.round(sents.length * 0.35)))).sort((a, b) => a.i - b.i)
      .map((x) => shorten(x.s));
    // Nombres propios: palabras que aparecen en mayúscula a mitad de frase
    const proper = new Set();
    sents.forEach((s) => (s.match(/(?<=[\p{L},;:]\s)\p{Lu}[\p{Ll}]+/gu) || []).forEach((w) => proper.add(w.toLowerCase())));

    // Párrafos: agrupar frases por longitud
    const paras = []; let cur = [], wc = 0;
    sents.forEach((s) => {
      cur.push(s); wc += s.split(' ').length;
      if (wc > 80 || cur.length >= 5) { paras.push(cur.join(' ')); cur = []; wc = 0; }
    });
    if (cur.length) paras.push(cur.join(' '));

    const topics = top.slice(0, 8).filter((x) => x[1] > 1).map((x) => x[0]);
    const facts = sents.filter((s) => /\d|\b(lunes|martes|miércoles|jueves|viernes|sábado|domingo|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|mañana|pasado mañana|próxima semana)\b|%|\$|€|euros|pesos|dólares/iu.test(s)).slice(0, 8).map(shorten);
    const tt = topics.filter((w) => !proper.has(w)).slice(0, 3);
    const title = !tt.length ? 'Transcripción' : (!lang || lang === 'es') ? 'Sobre ' + (tt.length > 1 ? tt.slice(0, -1).join(', ') + ' y ' + tt[tt.length - 1] : tt[0]) : cap(tt.join(' · '));
    return { title, summary: sumSet.map((x) => x.s).join(' '), points: pts, topics, facts, paragraphs: paras };
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function shorten(s) {
    const w = s.split(' ');
    if (w.length <= 28) return s;
    const cut = s.slice(0, s.indexOf(' ', 150) > 0 ? s.indexOf(' ', 150) : 150).replace(/[,;:]?\s*\S*$/, '');
    return cut + '…';
  }

  /* ---------- Redacción con IA (opcional, Claude) ---------- */
  async function aiWrite(raw, key, target) {
    const prompt = `Eres un editor profesional. Recibes la transcripción automática de un audio (puede tener errores de reconocimiento, muletillas y repeticiones). Devuelve SOLO un JSON válido, ${target ? 'con TODO el contenido traducido al ' + target + ' (traducción natural y fiel, no literal)' : 'en el mismo idioma del audio'}, con esta forma:
{"title":"título breve y descriptivo","summary":"resumen de 3 a 5 frases","points":["punto clave", "..."],"topics":["tema", "..."],"facts":["cifra, fecha, nombre o acuerdo concreto mencionado", "..."],"paragraphs":["párrafo del texto completo bien redactado", "..."]}
En "paragraphs" reescribe TODO el contenido con buena ortografía, puntuación y párrafos claros, sin muletillas ni repeticiones, sin inventar nada y sin omitir información. Corrige palabras mal reconocidas solo cuando el contexto lo deje claro.

Transcripción:
"""${raw}"""`;
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: 16000, messages: [{ role: 'user', content: prompt }] }),
    });
    if (!res.ok) { let m = 'código ' + res.status; try { m = (await res.json()).error.message; } catch {} throw new Error(m); }
    const data = await res.json();
    const txt = (data.content || []).map((c) => c.text || '').join('');
    const json = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
    const arr = (v) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
    return { title: String(json.title || 'Transcripción'), summary: String(json.summary || ''), points: arr(json.points), topics: arr(json.topics), facts: arr(json.facts), paragraphs: arr(json.paragraphs) };
  }

  /* ---------- Mostrar resultado ---------- */
  function render(r, note) {
    $('res-source').textContent = r.name;
    $('res-title').textContent = r.title;
    $('note').hidden = !note; $('note').textContent = note || '';
    const wc = r.paragraphs.join(' ').split(/\s+/).filter(Boolean).length;
    const stats = [['Duración', fmtDur(r.duration)], ['Palabras', wc.toLocaleString('es')], ['Lectura', Math.max(1, Math.round(wc / 220)) + ' min'], ['Párrafos', r.paragraphs.length]];
    $('stats').innerHTML = stats.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    $('summary').textContent = r.summary;
    $('points').innerHTML = r.points.map((p) => `<li>${esc(p)}</li>`).join('');
    $('topics').innerHTML = r.topics.length ? r.topics.map((t) => `<span>${esc(t)}</span>`).join('') : '<span>General</span>';
    $('facts').innerHTML = r.facts.map((f) => `<li>${esc(f)}</li>`).join('');
    $('clean').innerHTML = `<h3>${esc(r.title)}</h3>` + r.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('');
    $('t-original').hidden = !r.original;
    $('original').innerHTML = r.original ? `<h3>Texto original (${esc(LNAME[r.src] || r.src)})</h3>` + r.original.map((p) => `<p>${esc(p)}</p>`).join('') : '';
    $('timeline').innerHTML = r.chunks.map((c) => `<li><button type="button" data-t="${Number(c.start) || 0}">${fmtTime(c.start)}</button><span>${esc(c.text)}</span></li>`).join('');
    $('resultado').hidden = false;
    selectTab('t-resumen');
    setTimeout(() => $('resultado').scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  }

  $('timeline').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-t]'); if (!b || !$('player').src) return;
    $('player').currentTime = Number(b.dataset.t); $('player').play().catch(() => {});
  });

  const tabs = [...document.querySelectorAll('.tabs [role=tab]')];
  function selectTab(id) { tabs.forEach((t) => { const on = t.id === id; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; $(t.getAttribute('aria-controls')).hidden = !on; }); }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => selectTab(t.id));
    t.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const vis = tabs.filter((x) => !x.hidden), k = vis.indexOf(t); const n = vis[(k + d + vis.length) % vis.length]; selectTab(n.id); n.focus(); } });
  });

  /* ---------- Exportar ---------- */
  function currentParagraphs() { return [...$('clean').querySelectorAll('p')].map((p) => p.textContent.trim()).filter(Boolean); }
  function asMarkdown() {
    const r = state.result; if (!r) return '';
    return `# ${r.title}\n\n_Archivo: ${r.name} · Duración: ${fmtDur(r.duration)}${r.original ? ' · Traducido del ' + (LNAME[r.src] || r.src) + ' al ' + LNAME[r.tgt] : ''}_\n\n## Resumen\n\n${r.summary}\n\n## Puntos clave\n\n${r.points.map((p) => '- ' + p).join('\n')}\n\n` +
      (r.facts.length ? `## Cifras, fechas y datos\n\n${r.facts.map((p) => '- ' + p).join('\n')}\n\n` : '') +
      (r.topics.length ? `**Temas:** ${r.topics.join(', ')}\n\n` : '') + `## Texto completo${r.original ? ' (' + LNAME[r.tgt] + ')' : ''}\n\n${currentParagraphs().join('\n\n')}\n` +
      (r.original ? `\n## Texto original (${LNAME[r.src] || r.src})\n\n${r.original.join('\n\n')}\n` : '');
  }
  function asText() { return asMarkdown().replace(/^#+\s*/gm, '').replace(/\*\*|_/g, ''); }
  function asSrt() {
    const t = (s) => { const ms = Math.round(s * 1000); const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, x = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
    return state.result.chunks.map((c, i) => `${i + 1}\n${t(c.start)} --> ${t(Math.max(c.end, c.start + 0.5))}\n${c.text}\n`).join('\n');
  }
  function download(text, ext, type) {
    if (!state.result) return;
    const base = state.result.name.replace(/\.[^.]+$/, '') || 'transcripcion';
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
      a.download = `${base}.${ext}`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch { toast('No se pudo descargar. Usa “Copiar todo”.'); }
  }
  $('copy-all').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(asMarkdown()); toast('Copiado al portapapeles'); }
    catch { toast('Tu navegador no dejó copiar. Selecciona el texto a mano.'); }
  });
  $('dl-md').addEventListener('click', () => download(asMarkdown(), 'md', 'text/markdown'));
  $('dl-txt').addEventListener('click', () => download(asText(), 'txt', 'text/plain'));
  $('dl-srt').addEventListener('click', () => download(asSrt(), 'srt', 'application/x-subrip'));

  /* ---------- Ejemplo ---------- */
  function runDemo() {
    const lines = [
      [0, 'Bueno, eh, buenos días a todos, gracias por conectarse.'], [4.2, 'Hoy vamos a revisar el lanzamiento de la nueva tienda en línea'],
      [8.1, 'y, este, cómo vamos con el presupuesto.'], [11.5, 'Lo más importante es que la fecha de lanzamiento queda para el lunes 15 de marzo.'],
      [17.3, 'Laura, ¿cómo va el diseño de la página principal?'], [21, 'Va muy bien, ya tenemos el diseño aprobado, solo falta, mmm, ajustar las fotos de los productos.'],
      [28.4, 'Necesito que el equipo de fotografía entregue las imágenes antes del viernes.'], [33.9, 'Perfecto. Sobre el presupuesto, llevamos gastado el 60 % de los 12.000 dólares asignados.'],
      [40.6, 'O sea que nos quedan unos 4.800 dólares para publicidad.'], [45.2, 'Propongo que la mitad vaya a anuncios en redes sociales y la otra mitad a correo electrónico.'],
      [52, 'Me parece bien. Entonces quedamos de acuerdo: Laura termina las fotos, Carlos prepara la campaña de correo'],
      [58.7, 'y yo reviso el contrato con la empresa de envíos esta semana.'], [63.5, '¿Alguna duda? Bueno, si no hay más dudas, nos vemos el próximo martes a las 10 de la mañana. Gracias.'],
    ];
    const chunks = lines.map(([s, t], i) => ({ start: s, end: lines[i + 1] ? lines[i + 1][0] - 0.3 : s + 6, text: t }));
    state.file = null; state.chunks = chunks;
    $('trabajo').hidden = false; $('error').hidden = true; $('player').removeAttribute('src'); $('player').hidden = true;
    $('file-name').textContent = 'reunion-de-equipo.mp3 (ejemplo)';
    $('live').textContent = chunks.map((c) => c.text).join(' ');
    finish(chunks, 70, 'reunion-de-equipo.mp3 (ejemplo)', true);
  }
}
