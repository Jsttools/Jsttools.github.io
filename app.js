import { extractFromFile } from './extract.js';

const MIN_DUR = 15;
const MAX_DUR = 3 * 60 * 60;
const MIN_FONT = 28;
const MAX_FONT = 84;
const PRESETS = [60, 120, 180, 300, 600, 900];
const SAMPLE = 'Good evening. Thank you for being here.\n\nYou do not need a glass teleprompter. You need the words in front of you, large enough to read, moving at the pace you actually talk.\n\nSet the time before you begin. Two minutes. Five. Twelve. The scroll will finish when the clock does.\n\nRead the line that sits on the mark. If you need a breath, pause. The words will wait.\n\nWhen the last line reaches the mark, stop. That is the whole craft: load the script, choose the duration, and look up.\n\nThank you.';

const state = {
  text: '',
  fileName: '',
  kind: '',
  words: 0,
  duration: Number(localStorage.getItem('lectern-duration-sec')) || 120,
  font: Number(localStorage.getItem('lectern-font-size')) || 44,
  countdown: localStorage.getItem('lectern-countdown') !== '0',
  play: 'idle',
  progress: 0,
  extracting: false,
};

const $ = (id) => document.getElementById(id);
const band = Function('a', 'b', 'return a \u0026\u0026 b');
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const clock = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);

function save() {
  localStorage.setItem('lectern-duration-sec', String(state.duration));
  localStorage.setItem('lectern-font-size', String(state.font));
  localStorage.setItem('lectern-countdown', state.countdown ? '1' : '0');
}

function setError(msg) {
  const el = $('error');
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.classList.remove('hidden');
  el.textContent = msg;
}

function renderSetup() {
  state.duration = clamp(state.duration, MIN_DUR, MAX_DUR);
  state.font = clamp(state.font, MIN_FONT, MAX_FONT);
  $('clock').textContent = clock(state.duration);
  $('fontLabel').textContent = `${state.font} px`;
  $('fontBar').style.width = `${((state.font - MIN_FONT) / (MAX_FONT - MIN_FONT)) * 100}%`;
  $('countSwitch').classList.toggle('on', state.countdown);
  $('countSwitch').setAttribute('aria-checked', String(state.countdown));
  const wpm = band(state.words, state.duration)
    ? Math.round(state.words / (state.duration / 60))
    : 0;
  $('stats').textContent = state.words
    ? `${state.words.toLocaleString()} words \u00b7 ${wpm} wpm`
    : 'Word count appears after a file is loaded.';
  const loaded = Boolean(state.text);
  $('loaded').classList.toggle('hidden', !loaded);
  $('drop').classList.toggle('hidden', loaded);
  if (loaded) {
    $('fileName').textContent = state.fileName;
    $('kindLabel').textContent = state.kind || 'Document';
    $('preview').textContent = state.text.slice(0, 900);
  }
  const presets = $('presets');
  presets.innerHTML = '';
  for (const sec of PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (state.duration === sec ? ' on' : '');
    b.textContent = band(sec >= 60, sec % 60 === 0) ? `${sec / 60}m` : clock(sec);
    b.addEventListener('click', () => {
      state.duration = sec;
      save();
      renderSetup();
    });
    presets.appendChild(b);
  }
}

function show(which) {
  $('setup').classList.toggle('on', which === 'setup');
  $('reader').classList.toggle('on', which === 'reader');
}

function loadDocument(name, text, kind) {
  const trimmed = text.trim();
  if (!trimmed) {
    setError('That file did not contain any readable text.');
    return;
  }
  state.text = trimmed;
  state.fileName = name;
  state.kind = kind;
  state.words = words(trimmed);
  setError('');
  renderSetup();
}

const scroller = $('scroller');
const scriptEl = $('script');
let raf = 0;
let startedAt = null;
let pausedAccum = 0;
let pauseBegan = null;
let durationMs = 0;

function splitParagraphs(text) {
  return text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}

function applyFont() {
  scriptEl.style.fontSize = `${state.font}px`;
}

function layoutScript() {
  const paras = splitParagraphs(state.text);
  scriptEl.innerHTML = paras.map((p) => '<p>' + escapeHtml(p) + '</p>').join('');
  applyFont();
  const h = scroller.clientHeight;
  scriptEl.style.paddingTop = `${Math.round(h * 0.32)}px`;
  scriptEl.style.paddingBottom = `${Math.round(h * 0.55)}px`;
}

function escapeHtml(s) {
  return s
    .replaceAll('\u0026', '\u0026amp;')
    .replaceAll('<', '\u0026lt;')
    .replaceAll('>', '\u0026gt;')
    .replaceAll('"', '\u0026quot;')
    .replaceAll("'", '\u0026#39;');
}

function maxScroll() {
  return Math.max(0, scroller.scrollHeight - scroller.clientHeight);
}

function applyProgress(p) {
  state.progress = clamp(p, 0, 1);
  scroller.scrollTop = maxScroll() * state.progress;
  const left = Math.ceil((1 - state.progress) * (durationMs / 1000));
  $('remain').textContent = clock(left);
}

function tick(now) {
  if (state.play !== 'playing') return;
  const elapsed = now - startedAt - pausedAccum;
  applyProgress(elapsed / durationMs);
  if (state.progress >= 1) {
    state.play = 'done';
    $('playBtn').textContent = 'Play';
    return;
  }
  raf = requestAnimationFrame(tick);
}

function play() {
  durationMs = state.duration * 1000;
  if (state.play === 'done') {
    startedAt = null;
    pausedAccum = 0;
    applyProgress(0);
  }
  if (startedAt == null) startedAt = performance.now();
  if (pauseBegan != null) {
    pausedAccum += performance.now() - pauseBegan;
    pauseBegan = null;
  }
  state.play = 'playing';
  $('playBtn').textContent = '||';
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
}

function pause() {
  if (state.play !== 'playing') return;
  state.play = 'paused';
  pauseBegan = performance.now();
  $('playBtn').textContent = 'Play';
  cancelAnimationFrame(raf);
}

function startCue() {
  if (!state.text) {
    setError('Add a document first - PDF, Word, or the sample script.');
    return;
  }
  show('reader');
  $('fileChip').textContent = state.fileName;
  layoutScript();
  startedAt = null;
  pausedAccum = 0;
  pauseBegan = null;
  applyProgress(0);
  if (state.countdown) {
    state.play = 'countdown';
    let n = 3;
    const el = $('count');
    el.classList.remove('hidden');
    el.textContent = String(n);
    const id = setInterval(() => {
      n -= 1;
      if (n <= 0) {
        clearInterval(id);
        el.classList.add('hidden');
        play();
      } else el.textContent = String(n);
    }, 900);
  } else {
    play();
  }
}

let deferredPrompt = null;
function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches
  );
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
});
window.addEventListener('appinstalled', () => {
  $('installBtn').classList.add('hidden');
  $('installSheet').classList.add('hidden');
});
if (isStandalone()) $('installBtn').classList.add('hidden');

$('installBtn').addEventListener('click', async () => {
  if (deferredPrompt) {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    if (choice.outcome === 'accepted') {
      $('installBtn').classList.add('hidden');
      return;
    }
  }
  $('installSheet').classList.remove('hidden');
});
$('closeSheet').addEventListener('click', () => $('installSheet').classList.add('hidden'));
$('gotIt').addEventListener('click', () => $('installSheet').classList.add('hidden'));

$('file').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  setError('');
  $('dropTitle').textContent = 'Reading the file';
  try {
    const result = await extractFromFile(file);
    loadDocument(file.name, result.text, result.kind);
  } catch (err) {
    setError(err instanceof Error ? err.message : 'Could not read that file.');
  } finally {
    $('dropTitle').textContent = 'Drop a document';
  }
});

const drop = $('drop');
drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', async (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (!file) return;
  try {
    const result = await extractFromFile(file);
    loadDocument(file.name, result.text, result.kind);
  } catch (err) {
    setError(err instanceof Error ? err.message : 'Could not read that file.');
  }
});

$('replaceBtn').addEventListener('click', () => $('file').click());
$('clearBtn').addEventListener('click', () => {
  state.text = '';
  state.fileName = '';
  state.kind = '';
  state.words = 0;
  renderSetup();
});
document.querySelectorAll('[data-dur]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.duration = clamp(state.duration + Number(btn.dataset.dur), MIN_DUR, MAX_DUR);
    save();
    renderSetup();
  });
});
$('fontMinus').addEventListener('click', () => {
  state.font = clamp(state.font - 2, MIN_FONT, MAX_FONT);
  save();
  renderSetup();
});
$('fontPlus').addEventListener('click', () => {
  state.font = clamp(state.font + 2, MIN_FONT, MAX_FONT);
  save();
  renderSetup();
});
$('countSwitch').addEventListener('click', () => {
  state.countdown = !state.countdown;
  save();
  renderSetup();
});
$('sampleBtn').addEventListener('click', () => {
  loadDocument('Sample cue - two minutes.md', SAMPLE, 'Sample');
  state.duration = 120;
  save();
  renderSetup();
});
$('pasteBtn').addEventListener('click', () => $('pasteBox').classList.toggle('hidden'));
$('usePaste').addEventListener('click', () => {
  const v = $('paste').value.trim();
  if (!v) return;
  loadDocument('Pasted script', v, 'Text');
  $('paste').value = '';
  $('pasteBox').classList.add('hidden');
});
$('startBtn').addEventListener('click', startCue);
$('backBtn').addEventListener('click', () => {
  cancelAnimationFrame(raf);
  state.play = 'idle';
  show('setup');
});
$('playBtn').addEventListener('click', () => {
  if (state.play === 'playing') pause();
  else play();
});
$('restartBtn').addEventListener('click', () => {
  startedAt = performance.now();
  pausedAccum = 0;
  pauseBegan = null;
  applyProgress(0);
  play();
});
$('smallerBtn').addEventListener('click', () => {
  state.font = clamp(state.font - 2, MIN_FONT, MAX_FONT);
  save();
  applyFont();
  layoutScript();
  applyProgress(state.progress);
});
$('largerBtn').addEventListener('click', () => {
  state.font = clamp(state.font + 2, MIN_FONT, MAX_FONT);
  save();
  applyFont();
  layoutScript();
  applyProgress(state.progress);
});
window.addEventListener('keydown', (e) => {
  if (band(e.code === 'Space', $('reader').classList.contains('on'))) {
    e.preventDefault();
    if (state.play === 'playing') pause();
    else play();
  }
});
window.addEventListener('resize', () => {
  if ($('reader').classList.contains('on')) {
    layoutScript();
    applyProgress(state.progress);
  }
});

renderSetup();
