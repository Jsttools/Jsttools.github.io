import { extractFromFile } from './extract.js';

const MIN_DUR = 15;
const MAX_DUR = 3 * 60 * 60;
const MIN_FONT = 28;
const MAX_FONT = 84;
const PRESETS = [60, 120, 180, 300, 600, 900];
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const BASE_WPM = 150;
const SAMPLE = 'Good evening. Thank you for being here.\n\nYou do not need a glass teleprompter. You need the words in front of you, large enough to read, moving at the pace you actually talk.\n\nSet the time before you begin. Two minutes. Five. Twelve. The scroll will finish when the clock does.\n\nRead the line that sits on the mark. If you need a breath, pause. The words will wait.\n\nWhen the last line reaches the mark, stop. That is the whole craft: load the script, choose the duration, and look up.\n\nThank you.';

const state = {
  text: '',
  fileName: '',
  kind: '',
  words: 0,
  duration: Number(localStorage.getItem('lectern-duration-sec')) || 120,
  font: Number(localStorage.getItem('lectern-font-size')) || 44,
  countdown: localStorage.getItem('lectern-countdown') !== '0',
  wall: localStorage.getItem('lectern-wall') !== '0',
  play: 'idle',
  progress: 0,
  recent: [],
};

let rateIndex = 2;

const $ = (id) => document.getElementById(id);
const splash = $('splash');
if (splash) {
  const hideSplash = () => {
    if (splash.classList.contains('out')) return;
    splash.classList.add('out');
    setTimeout(() => splash.remove(), 450);
  };
  splash.addEventListener('pointerdown', hideSplash);
  setTimeout(hideSplash, 1800);
}
const band = Function('a', 'b', 'return a \u0026\u0026 b');
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const clock = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
const durationForWords = (count) => clamp((count / BASE_WPM) * 60, MIN_DUR, MAX_DUR);
const readingWpm = () => {
  const rate = RATES[rateIndex];
  if (!state.words || !state.duration) return Math.round(BASE_WPM * rate);
  return Math.max(1, Math.round((state.words / state.duration) * 60 * rate));
};
const paceText = () => `${readingWpm()} wpm`;

function save() {
  localStorage.setItem('lectern-duration-sec', String(state.duration));
  localStorage.setItem('lectern-font-size', String(state.font));
  localStorage.setItem('lectern-countdown', state.countdown ? '1' : '0');
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('lectern', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('scripts')) db.createObjectStore('scripts');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function withStore(mode, run) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction('scripts', mode);
        const req = run(tx.objectStore('scripts'));
        tx.oncomplete = () => {
          db.close();
          resolve(req ? req.result : undefined);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

function rememberScript() {
  if (!state.text) return;
  const saved = {
    text: state.text,
    fileName: state.fileName,
    kind: state.kind,
    savedAt: Date.now(),
  };
  const rest = state.recent.filter((item) => item.text !== saved.text);
  state.recent = [saved, ...rest].slice(0, 3);
  withStore('readwrite', (store) => store.put(state.recent, 'recent')).catch(() => {});
}

function forgetScript() {
  const text = state.text;
  state.recent = state.recent.filter((item) => item.text !== text);
  withStore('readwrite', (store) => store.put(state.recent, 'recent')).catch(() => {});
}

function scriptLabel(item) {
  const name = item.fileName || 'Saved script';
  if (name !== 'Pasted script') return name;
  const line = (item.text || '').trim().split('\n')[0].replace(/\s+/g, ' ');
  return line.slice(0, 48) || name;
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
  const recentWrap = $('recentWrap');
  const recent = $('recent');
  recent.innerHTML = '';
  const showRecent = band(!loaded, state.recent.length > 0);
  recentWrap.classList.toggle('hidden', !showRecent);
  if (showRecent) {
    for (const item of state.recent) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      const label = document.createElement('span');
      label.textContent = scriptLabel(item);
      b.appendChild(label);
      b.addEventListener('click', () => {
        loadDocument(item.fileName || 'Saved script', item.text, item.kind || 'Saved');
      });
      recent.appendChild(b);
    }
  }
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


function wallText() {
  return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function paintWall() {
  const on = state.wall;
  const label = on ? 'Hide the time' : 'Show the time';
  const text = wallText();
  document.querySelectorAll('.wall').forEach((box) => {
    const time = box.querySelector('time');
    const sw = box.querySelector('button');
    time.textContent = text;
    time.classList.toggle('hidden', !on);
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-checked', String(on));
    sw.setAttribute('aria-label', label);
  });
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
  state.duration = durationForWords(state.words);
  save();
  setError('');
  rememberScript();
  renderSetup();
}

const scroller = $('scroller');
const scriptEl = $('script');
let raf = 0;
let startedAt = null;
let pausedAccum = 0;
let pauseBegan = null;
let durationMs = 0;
let countTimer = 0;

function scriptHtml(text) {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/).filter((block) => block.length);
  return blocks
    .map((block) => '<p>' + block.split('\n').map((line) => escapeHtml(line)).join('<br>') + '</p>')
    .join('');
}

function applyFont() {
  scriptEl.style.fontSize = `${state.font}px`;
}

function layoutScript() {
  scriptEl.innerHTML = scriptHtml(state.text);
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

function effectiveMs() {
  return durationMs / RATES[rateIndex];
}

function applyProgress(p) {
  state.progress = clamp(p, 0, 1);
  scroller.scrollTop = maxScroll() * state.progress;
  const left = Math.ceil((1 - state.progress) * (effectiveMs() / 1000));
  $('remain').textContent = clock(left);
}

function tick(now) {
  if (state.play !== 'playing') return;
  const elapsed = now - startedAt - pausedAccum;
  applyProgress(elapsed / effectiveMs());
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

function paintPace() {
  $('paceLabel').textContent = paceText();
  $('slowerBtn').disabled = rateIndex === 0;
  $('fasterBtn').disabled = rateIndex === RATES.length - 1;
}

function retarget(p) {
  const effective = effectiveMs();
  pausedAccum = 0;
  startedAt = performance.now() - p * effective;
  pauseBegan = state.play === 'paused' ? performance.now() : null;
}

function stepRate(dir) {
  const next = clamp(rateIndex + dir, 0, RATES.length - 1);
  if (next === rateIndex) return;
  const p = state.progress;
  rateIndex = next;
  if (startedAt != null) retarget(p);
  paintPace();
  if (durationMs) applyProgress(p);
}

function stopCountdown() {
  if (countTimer) {
    clearInterval(countTimer);
    countTimer = 0;
  }
  $('count').classList.add('hidden');
}

function startCue() {
  holdWake();
  if (!state.text) {
    setError('Add a document first - PDF, Word, or the sample script.');
    return;
  }
  stopCountdown();
  show('reader');
  $('fileChip').textContent = state.fileName;
  rateIndex = 2;
  paintPace();
  layoutScript();
  startedAt = null;
  pausedAccum = 0;
  pauseBegan = null;
  durationMs = state.duration * 1000;
  applyProgress(0);
  if (state.countdown) {
    state.play = 'countdown';
    let n = 3;
    const el = $('count');
    el.classList.remove('hidden');
    el.textContent = String(n);
    countTimer = setInterval(() => {
      n -= 1;
      if (n <= 0) {
        stopCountdown();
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
  const files = e.target.files;
  const file = files ? files[0] : null;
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
  const files = e.dataTransfer.files;
  const file = files ? files[0] : null;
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
  forgetScript();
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
  loadDocument('Sample cue', SAMPLE, 'Sample');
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
  stopCountdown();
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
$('slowerBtn').addEventListener('click', () => stepRate(-1));
$('fasterBtn').addEventListener('click', () => stepRate(1));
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
document.querySelectorAll('.wall-switch').forEach((sw) => {
  sw.addEventListener('click', () => {
    state.wall = !state.wall;
    localStorage.setItem('lectern-wall', state.wall ? '1' : '0');
    paintWall();
  });
});
document.querySelectorAll('.logo-btn').forEach((btn) => {
  btn.addEventListener('click', () => $('infoPage').classList.remove('hidden'));
});
$('closeInfo').addEventListener('click', () => $('infoPage').classList.add('hidden'));
paintWall();
setInterval(paintWall, 1000);

let wakeLock = null;
let wakePending = false;
function holdWake() {
  if (!navigator.wakeLock) return;
  if (document.visibilityState !== 'visible') return;
  if (wakeLock || wakePending) return;
  wakePending = true;
  navigator.wakeLock
    .request('screen')
    .then((lock) => {
      wakeLock = lock;
      lock.addEventListener('release', () => {
        if (wakeLock === lock) wakeLock = null;
      });
    })
    .catch(() => {})
    .then(() => {
      wakePending = false;
    });
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') holdWake();
});
document.addEventListener('pointerdown', holdWake);
holdWake();

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('infoPage').classList.contains('hidden')) {
    $('infoPage').classList.add('hidden');
    return;
  }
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
paintPace();
withStore('readonly', (store) => store.get('recent'))
  .then((list) => {
    if (Array.isArray(list)) return list.filter((item) => item && item.text).slice(0, 3);
    return withStore('readonly', (store) => store.get('last')).then((saved) => {
      if (saved && saved.text) return [saved];
      return [];
    });
  })
  .then((list) => {
    state.recent = list;
    if (list.length) {
      withStore('readwrite', (store) => {
        store.put(list, 'recent');
        store.delete('last');
        return store.get('recent');
      }).catch(() => {});
    }
    renderSetup();
  })
  .catch(() => {});
