import { extractFromFile } from './extract.js';

const MIN_DUR = 15;
const MAX_DUR = 3 * 60 * 60;
const MIN_FONT = 28;
const MAX_FONT = 84;
const PRESETS = [60, 120, 180, 300, 600, 900];
const RATES = [0.25, 0.375, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
const BASE_WPM = 150;
const SAMPLE = "doctime=[4:00]\n\n[1:00]\nWelcome to this demonstration of Tablet-Prompter. If you are reading this on your phone or tablet, you are already seeing how simple the app is to use. Tablet-Prompter runs right in your browser, works offline once you have opened it, can be added to your home screen for full-screen reading, and keeps your script privately on your own device without uploading anything to a server.\n\nTo get started with any talk or outline, open / import a PDF or Word document, or paste your text straight into the app and tap Start cue. If you leave the three-count switched on, you get a quick countdown before the scroll begins. Read the line sitting on the mark. Tap anywhere on the words to show or hide the controls at the bottom: tap A minus or A plus to shrink or enlarge the text size on the fly, Slower or Faster to adjust your pace with the live words-per-minute readout in between, Pause or Play if you need a breath, and Restart to jump straight back to the top. You can also drag the words up or down to move through the script, or use Back and Help at the top.\n\n{1 min}\n[1:00]\nIf you glance at the timer right now, you should be reaching the one-minute mark. That is all driven by the very first line at the top of this script: doctime equals four minutes inside square brackets. Putting doctime at the start tells Tablet-Prompter the total length of your whole cue.\n\nAs soon as you tap Start cue, the app adds those four minutes amount mentioned in doctime to the current clock to set your exact finish time. From there, it paces the scroll so your final sentence lands on the reading mark right on schedule. Even better, you do not have to stress if you get interrupted or want to repeat a point. If you tap Pause for a few seconds or drag the script back, Tablet-Prompter quietly adjusts the scrolling speed so you still finish right on time.\n\n{2 min}\n[2:00]\nWe are now two minutes in, right where the curly brackets pinned this line. Curly brackets let you lock specific moments in your script to an exact minute from the start of your reading. You can write them with a plain number like curly brace two, add the word min like curly brace two min, or use minutes and seconds like two forty-five.\n\nThis is especially useful when your talk has fixed checkpoints. Maybe you want to reach your main demonstration at five minutes, hand over to a colleague at twelve minutes, or wrap up for questions at twenty-five minutes. Dropping a curly-bracket marker right above that line brings you to that exact spot at that exact time, without any mental maths while speaking.\n\n{2:45}\nTap the Times button at the top to display the section time; end time; remaining time; and current device time. Tap it again to close it.\n\n{3:00}\n15 second pause\n{3:15}\nFor our final section, let us look at square brackets. Square brackets let you break a talk into timed sections, like one minute for an opening, two minutes for the core message, and one minute to close. Each bracketed time shares the overall doctime at the top of the script.\n\nWhat makes square brackets forgiving is that your numbers do not even have to add up perfectly. If your sections total slightly more or less than your doctime, Tablet-Prompter keeps their proportions and scales them to fit, so your talk still ends right on schedule.\n\nThat brings us to the end of our four minutes, including a fifteen-second pause. You now have everything you need to time a script cleanly, adjust text size and speed on the fly, and read with confidence on any phone or tablet. Feel free to give feedback, comments and suggestions.\nThank you for watching.";

const state = {
  text: '',
  fileName: '',
  kind: '',
  words: 0,
  duration: Number(localStorage.getItem('lectern-duration-sec')) || 120,
  font: 44,
  countdown: localStorage.getItem('lectern-countdown') !== '0',
  wall: localStorage.getItem('lectern-wall') !== '0',
  play: 'idle',
  progress: 0,
  recent: [],
  timed: false,
  endsAt: 0,
  sectionLabels: [],
};

let rateIndex = RATES.indexOf(1);

function cueColumn() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const landscape = w > h;
  const phone = Math.min(w, h) < 700;
  if (phone && !landscape) return w * 0.92;
  if (phone && landscape) return Math.min(w * 0.9, 640);
  if (landscape) return Math.min(w * 0.72, 760);
  return Math.min(w * 0.84, 680);
}

function fittedFont() {
  const h = window.innerHeight;
  const landscape = window.innerWidth > h;
  const phone = Math.min(window.innerWidth, h) < 700;
  const byWidth = cueColumn() / (phone ? 11 : 13);
  const byHeight = h / (landscape ? 9 : 12);
  return clamp(Math.round(Math.min(byWidth, byHeight) / 2) * 2, MIN_FONT, MAX_FONT);
}

function storedNudge() {
  const raw = localStorage.getItem('lectern-font-nudge');
  if (raw != null && raw !== '') return Number(raw) || 0;
  const saved = Number(localStorage.getItem('lectern-font-size'));
  if (!saved) return 0;
  return saved - fittedFont();
}

function stepFont(dir) {
  fontNudge = clamp(fontNudge + dir * 2, -36, 36);
  state.font = clamp(fittedFont() + fontNudge, MIN_FONT, MAX_FONT);
  fontNudge = state.font - fittedFont();
  localStorage.setItem('lectern-font-nudge', String(fontNudge));
  save();
}

function fitScriptToScreen() {
  state.font = clamp(fittedFont() + fontNudge, MIN_FONT, MAX_FONT);
  if ($('reader').classList.contains('on')) {
    layoutScript();
    applyProgress(state.progress);
    return;
  }
  renderSetup();
}

const $ = (id) => document.getElementById(id);
const splash = $('splash');
if (splash) {
  const hideSplash = () => {
    if (splash.classList.contains('out')) return;
    splash.classList.add('out');
    setTimeout(() => splash.remove(), 450);
  };
  splash.addEventListener('pointerdown', hideSplash);
  setTimeout(hideSplash, 2600);
}
const band = Function('a', 'b', 'return a \u0026\u0026 b');
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
let fontNudge = storedNudge();
localStorage.setItem('lectern-font-nudge', String(fontNudge));
state.font = clamp(fittedFont() + fontNudge, MIN_FONT, MAX_FONT);
const clock = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
const durationForWords = (count) => clamp((count / BASE_WPM) * 60, MIN_DUR, MAX_DUR);

function parseBracketTime(raw) {
  const s = String(raw || '').trim();
  const hms = s.match(/^(\d+):(\d{1,2}):(\d{1,2})$/);
  if (hms) return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
  const ms = s.match(/^(\d+):(\d{1,2})$/);
  if (ms) return Number(ms[1]) * 60 + Number(ms[2]);
  const unit = s.match(/^(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?|s|sec|secs|seconds?)?$/i);
  if (!unit) return null;
  const n = Number(unit[1]);
  const u = (unit[2] || 'm').toLowerCase();
  if (u.startsWith('h')) return Math.round(n * 3600);
  if (u.startsWith('s')) return Math.round(n);
  return Math.round(n * 60);
}

function latestBrace(text) {
  let latest = 0;
  const re = /\{([^{}]+)\}/g;
  let match = re.exec(text);
  while (match) {
    const seconds = parseBracketTime(match[1]);
    if (seconds > latest) latest = seconds;
    match = re.exec(text);
  }
  return latest;
}

function cueTiming(text) {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const doc = normalized.match(/doctime\s*=\s*\[([^[\]]+)\]/i);
  const seconds = doc ? parseBracketTime(doc[1]) : null;
  const labels = [];
  const re = /\[([^[\]]+)\]/g;
  let match = re.exec(normalized);
  while (match) {
    const before = normalized.slice(Math.max(0, match.index - 16), match.index);
    if (!/doctime\s*=\s*$/i.test(before)) labels.push(match[1].trim());
    match = re.exec(normalized);
  }
  return { seconds, labels };
}
const readingWpm = () => {
  const rate = RATES[rateIndex];
  if (!state.words || !state.duration) return Math.round(BASE_WPM * rate);
  return Math.max(1, Math.round((state.words / state.duration) * 60 * rate));
};
const paceText = () => `${readingWpm()} wpm`;

const LANG_KEY = 'lectern-lang';
const I18N_KEY = 'lectern-i18n';
const LANGS = [
  ['en', 'English'],
  ['es', 'Español'],
  ['fr', 'Français'],
  ['pt', 'Português'],
  ['de', 'Deutsch'],
  ['it', 'Italiano'],
  ['nl', 'Nederlands'],
  ['pl', 'Polski'],
  ['uk', 'Українська'],
  ['ru', 'Русский'],
  ['tr', 'Türkçe'],
  ['ar', 'العربية'],
  ['hi', 'हिन्दी'],
  ['zh-CN', '中文'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['vi', 'Tiếng Việt'],
  ['id', 'Bahasa Indonesia'],
  ['th', 'ไทย'],
];
let uiLang = localStorage.getItem(LANG_KEY) || 'en';
if (!LANGS.some(([code]) => code === uiLang)) uiLang = 'en';
const memory = new Map();
try {
  const saved = JSON.parse(localStorage.getItem(I18N_KEY) || '{}');
  Object.entries(saved).forEach(([key, value]) => memory.set(key, value));
} catch (err) {
  /* keep an empty memory */
}
const tx = (text) => {
  if (text == null || uiLang === 'en') return text == null ? '' : text;
  const hit = memory.get(uiLang + '\n' + text);
  return hit == null ? text : hit;
};
function setText(el, text) {
  if (!el) return;
  el.dataset.en = text;
  el.textContent = tx(text);
  const node = el.firstChild;
  if (node && node.nodeType === 3) node.__en = text;
}
const lettered = (text) => /\p{L}/u.test(text);
function persistMemory() {
  const dump = {};
  memory.forEach((value, key) => {
    if (key.length <= 180 && String(value).length <= 240) dump[key] = value;
  });
  try {
    localStorage.setItem(I18N_KEY, JSON.stringify(dump));
  } catch (err) {
    /* the tablet can refuse a full store */
  }
}
async function googleBatch(texts) {
  const sep = '\n§§§\n';
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl='
    + encodeURIComponent(uiLang) + '&dt=t&q=' + encodeURIComponent(texts.join(sep));
  const res = await fetch(url);
  if (!res.ok) throw new Error('translate');
  const data = await res.json();
  const parts = data[0].map((part) => part[0]).join('').split('§§§').map((part) => part.trim());
  if (parts.length !== texts.length) throw new Error('split');
  return parts;
}
async function translateAll(texts) {
  const result = new Array(texts.length);
  const need = [];
  texts.forEach((text, index) => {
    const key = uiLang + '\n' + text;
    if (memory.has(key)) result[index] = memory.get(key);
    else need.push(index);
  });
  const groups = [];
  let group = [];
  let size = 0;
  need.forEach((index) => {
    if (group.length && size + texts[index].length > 2800) {
      groups.push(group);
      group = [];
      size = 0;
    }
    group.push(index);
    size += texts[index].length + 8;
  });
  if (group.length) groups.push(group);
  let missed = false;
  for (const indexes of groups) {
    const sources = indexes.map((index) => texts[index]);
    let parts;
    try {
      parts = await googleBatch(sources);
    } catch (err) {
      parts = [];
      for (const source of sources) {
        try {
          const one = await googleBatch([source]);
          parts.push(one[0]);
        } catch (inner) {
          parts.push(source);
          missed = true;
        }
      }
    }
    indexes.forEach((index, n) => {
      memory.set(uiLang + '\n' + texts[index], parts[n]);
      result[index] = parts[n];
    });
  }
  persistMemory();
  return { texts: result, missed };
}
function skipLocale(el) {
  return !el || Boolean(el.closest('script, style, .notranslate'));
}
function collectLocale(root) {
  const nodes = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    if (!skipLocale(parent)) {
      if (parent.dataset && parent.dataset.en != null && parent.childNodes.length === 1) node.__en = parent.dataset.en;
      else if (node.__en == null) node.__en = node.nodeValue;
      if (lettered(node.__en)) nodes.push(node);
    }
    node = walker.nextNode();
  }
  const attrs = [];
  root.querySelectorAll('[aria-label], [placeholder]').forEach((el) => {
    if (skipLocale(el)) return;
    if (el.hasAttribute('aria-label')) {
      if (el.dataset.ariaEn == null) el.dataset.ariaEn = el.getAttribute('aria-label');
      if (lettered(el.dataset.ariaEn)) attrs.push(el);
    }
    if (el.hasAttribute('placeholder')) {
      if (el.dataset.phEn == null) el.dataset.phEn = el.getAttribute('placeholder');
    }
  });
  const placeholders = [];
  root.querySelectorAll('[placeholder]').forEach((el) => {
    if (skipLocale(el)) return;
    if (el.dataset.phEn == null) el.dataset.phEn = el.getAttribute('placeholder');
    if (lettered(el.dataset.phEn)) placeholders.push(el);
  });
  return { nodes, attrs, placeholders };
}
function applyCore(full, translated) {
  const lead = full.match(/^\s*/)[0];
  const tail = full.slice(lead.length).match(/\s*$/)[0];
  return lead + translated + tail;
}
let localGen = 0;
let localTimer = 0;
function queueLocalize() {
  clearTimeout(localTimer);
  localTimer = setTimeout(() => { localize(); }, 30);
}
async function localize() {
  const gen = ++localGen;
  syncDemoScript();
  const note = $('langNote');
  const bag = collectLocale(document.body);
  if (uiLang === 'en') {
    bag.nodes.forEach((item) => { item.nodeValue = item.__en; });
    bag.attrs.forEach((el) => el.setAttribute('aria-label', el.dataset.ariaEn));
    bag.placeholders.forEach((el) => el.setAttribute('placeholder', el.dataset.phEn));
    if (note) note.textContent = '';
    return;
  }
  const texts = []
    .concat(bag.nodes.map((item) => item.__en.trim()))
    .concat(bag.attrs.map((el) => el.dataset.ariaEn.trim()))
    .concat(bag.placeholders.map((el) => el.dataset.phEn.trim()));
  if (!texts.length) return;
  const needsNetwork = texts.some((text) => !memory.has(uiLang + '\n' + text));
  if (note && needsNetwork) note.textContent = 'Translating…';
  try {
    const outcome = await translateAll(texts);
    if (gen !== localGen) return;
    const translated = outcome.texts;
    let index = 0;
    bag.nodes.forEach((item) => {
      item.nodeValue = applyCore(item.__en, translated[index]);
      index += 1;
    });
    bag.attrs.forEach((el) => {
      el.setAttribute('aria-label', translated[index]);
      index += 1;
    });
    bag.placeholders.forEach((el) => {
      el.setAttribute('placeholder', translated[index]);
      index += 1;
    });
    if (note) {
      note.textContent = outcome.missed
        ? 'Translation needs a network. Open text stays in English until then.'
        : '';
    }
    if ($('reader').classList.contains('on')) applyProgress(state.progress);
  } catch (err) {
    if (gen !== localGen || !note) return;
    note.textContent = 'Translation needs a network. Open text stays in English until then.';
  }
}

/* Demo Script translation.
   #script and #preview stay .notranslate, so user scripts (PDF, Word, pasted)
   are never collected by localize() and never sent to Google Translate.
   Only the built-in Demo Script (kind 'Sample') is translated here, line by line:
   timing marker lines (doctime=[..], [..], {..}) are left exactly as written, and
   "Tablet-Prompter" is swapped for a placeholder that Google Translate leaves
   untouched (checked for every app language), then put back afterwards. */
const DEMO_BRAND = 'Tablet-Prompter';
const DEMO_TOKEN = 'XQZBRAND';
let demoGen = 0;

function isDemoMarkerLine(line) {
  const t = String(line || '').trim();
  if (!t) return true;
  if (/^doctime\s*=/i.test(t)) return true;
  if (/^\[[^\[\]]+\]$/.test(t)) return true;
  if (/^\{[^{}]+\}$/.test(t)) return true;
  return false;
}

function demoActive() {
  return state.kind === 'Sample';
}

function demoScriptNodes() {
  const nodes = [];
  const walker = document.createTreeWalker(scriptEl, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.__demoEn == null) node.__demoEn = node.nodeValue;
    nodes.push(node);
    node = walker.nextNode();
  }
  return nodes;
}

function restoreDemoEnglish() {
  demoScriptNodes().forEach((node) => {
    if (node.nodeValue !== node.__demoEn) node.nodeValue = node.__demoEn;
  });
  const preview = $('preview');
  if (preview && demoActive() && document.activeElement !== preview) {
    const shown = state.text;
    if (preview.value !== shown) preview.value = shown;
  }
}

function unprotectDemoBrand(source, translated) {
  const text = String(translated == null ? source : translated);
  const expected = source.split(DEMO_TOKEN).length - 1;
  const got = text.split(DEMO_TOKEN).length - 1;
  // If the placeholder did not survive intact, keep the English line rather than
  // show a placeholder or a translated brand.
  const base = expected === got ? text : source;
  return base.replaceAll(DEMO_TOKEN, DEMO_BRAND);
}

async function syncDemoScript() {
  const gen = ++demoGen;
  const lang = uiLang;
  if (!demoActive() || lang === 'en') {
    const wasTranslated = demoScriptNodes().some((node) => node.nodeValue !== node.__demoEn);
    restoreDemoEnglish();
    if (wasTranslated && $('reader').classList.contains('on')) {
      buildScrollMap();
      applyProgress(state.progress);
    }
    return;
  }

  const jobs = [];
  demoScriptNodes().forEach((node) => {
    const en = node.__demoEn;
    if (node.nodeValue !== en) node.nodeValue = en;
    if (!isDemoMarkerLine(en) && lettered(en)) jobs.push({ node, en });
  });

  const preview = $('preview');
  let previewLines = null;
  if (preview && document.activeElement !== preview) {
    const shown = state.text;
    preview.value = shown;
    previewLines = shown.split('\n');
    previewLines.forEach((line, index) => {
      if (!isDemoMarkerLine(line) && lettered(line)) jobs.push({ previewIndex: index, en: line });
    });
  }
  if (!jobs.length) return;

  const sources = jobs.map((job) => job.en.trim().replaceAll(DEMO_BRAND, DEMO_TOKEN));
  let outcome;
  try {
    outcome = await translateAll(sources);
  } catch (err) {
    return;
  }
  if (gen !== demoGen || lang !== uiLang || !demoActive()) return;

  let scriptChanged = false;
  jobs.forEach((job, i) => {
    const translated = unprotectDemoBrand(sources[i], outcome.texts[i]);
    if (job.node) {
      if (!job.node.isConnected) return;
      job.node.nodeValue = applyCore(job.en, translated);
      scriptChanged = true;
    } else if (previewLines) {
      previewLines[job.previewIndex] = applyCore(job.en, translated);
    }
  });
  if (preview && previewLines && document.activeElement !== preview) preview.value = previewLines.join('\n');

  if (scriptChanged && $('reader').classList.contains('on')) {
    buildScrollMap();
    applyProgress(state.progress);
  }
}

function save() {
  localStorage.setItem('lectern-duration-sec', String(state.duration));
  localStorage.setItem('lectern-font-nudge', String(fontNudge));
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
    delete el.dataset.en;
    return;
  }
  el.classList.remove('hidden');
  setText(el, msg);
  queueLocalize();
}

function renderSetup() {
  state.duration = clamp(state.duration, MIN_DUR, MAX_DUR);
  state.font = clamp(state.font, MIN_FONT, MAX_FONT);
  $('clock').textContent = clock(state.duration);
  setText($('fontLabel'), `${state.font} px`);
  $('fontBar').style.width = `${((state.font - MIN_FONT) / (MAX_FONT - MIN_FONT)) * 100}%`;
  $('countSwitch').classList.toggle('on', state.countdown);
  $('countSwitch').setAttribute('aria-checked', String(state.countdown));
  const wpm = band(state.words, state.duration)
    ? Math.round(state.words / (state.duration / 60))
    : 0;
  setText(
    $('stats'),
    state.words
      ? `${state.words.toLocaleString()} words \u00b7 ${wpm} wpm`
      : 'Word count appears after a file is loaded.',
  );
  const loaded = Boolean(state.text) || Boolean(state.fileName);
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
      b.className = 'btn notranslate';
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
    setText($('kindLabel'), state.kind || 'Document');
    const preview = $('preview');
    if (preview.value !== state.text) preview.value = state.text;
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
  paintEnds();
  queueLocalize();
}


function wallText() {
  return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

let timesSignature = '';
function paintWall() {
  const text = wallText();
  document.querySelectorAll('.wall-time').forEach((time) => {
    time.textContent = text;
  });
  paintEnds();
  // Re-fit the one-line bar when a readout changes width (e.g. 9:59 to 10:00, or a new section).
  const times = $('cueTimes');
  if (times) {
    const sig = `${state.font}|${innerWidth}|${times.textContent}`;
    if (sig !== timesSignature) {
      timesSignature = sig;
      syncTimesBar();
    }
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
  const timing = cueTiming(trimmed);
  state.sectionLabels = timing.labels;
  state.timed = timing.seconds != null && timing.seconds > 0;
  state.endsAt = 0;
  state.duration = state.timed ? clamp(Math.round(timing.seconds), MIN_DUR, MAX_DUR) : durationForWords(state.words);
  const braceEnd = latestBrace(trimmed);
  if (!state.timed && braceEnd > state.duration) state.duration = clamp(braceEnd, MIN_DUR, MAX_DUR);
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
let deadline = 0;
let anchorProgress = 0;
let anchorWall = 0;

function scriptHtml(text) {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/).filter((block) => block.length);
  return blocks
    .map((block) => {
      const lines = block.split('\n').map((line) => {
        const html = escapeHtml(line);
        if (/doctime\s*=/i.test(line)) return html;
        const brace = line.match(/\{([^{}]+)\}/);
        const at = brace ? parseBracketTime(brace[1]) : null;
        let body = html;
        if (at > 0) body = `<span class="cue-at" data-at="${at}">${body}</span>`;
        const mark = line.match(/\[([^[\]]+)\]/);
        if (!mark) return body;
        return `<span class="section-mark" data-section="${escapeHtml(mark[1].trim())}">${body}</span>`;
      });
      return '<p>' + lines.join('<br>') + '</p>';
    })
    .join('');
}

/* v2.8: clock and timers across the top match the current cue text size, and auto-scroll
   horizontally in a seamless loop whenever they are wider than the bar. */
const MARQUEE_SPEED = 55; // px per second
const MARQUEE_GAP = 48; // 3rem between the group and its loop copy
let marqueeShift = 0;
function syncTimesBar() {
  const times = $('cueTimes');
  const cue = times && times.closest('.cue');
  if (!cue) return;
  cue.style.setProperty('--cue-font', `${state.font}px`);
  if (!cue.classList.contains('times-on')) {
    times.classList.remove('times-marquee');
    return;
  }
  const btn = $('timesToggle');
  if (btn) cue.style.setProperty('--times-btn-w', `${Math.ceil(btn.getBoundingClientRect().width)}px`);
  const track = times.querySelector('.cue-times-track');
  const group = times.querySelector('.cue-times-group:not(.cue-times-clone)');
  // Prefer full labels; fall back to short labels if the full ones do not fit on one line.
  times.classList.remove('times-compact');
  const avail = () => {
    const cs = getComputedStyle(times);
    return times.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  };
  const groupW = () => (group ? group.getBoundingClientRect().width : 0);
  if (groupW() > avail() + 1) times.classList.add('times-compact');
  const need = groupW();
  const overflow = need > avail() + 1;
  if (overflow && track) {
    const shift = Math.round((need + MARQUEE_GAP) * 100) / 100;
    if (!times.classList.contains('times-marquee')) times.classList.add('times-marquee');
    if (Math.abs(shift - marqueeShift) > 0.5) {
      // Keep the loop position proportional so a resize does not jump the readouts.
      const anim = track.getAnimations ? track.getAnimations()[0] : null;
      const progress = anim && anim.effect && anim.effect.getComputedTiming ? anim.effect.getComputedTiming().progress : null;
      marqueeShift = shift;
      times.style.setProperty('--marquee-shift', `${shift}px`);
      times.style.setProperty('--marquee-dur', `${Math.max(6, shift / MARQUEE_SPEED).toFixed(2)}s`);
      if (anim && progress != null && anim.effect.updateTiming) {
        const dur = anim.effect.getComputedTiming().duration;
        if (typeof dur === 'number') anim.currentTime = progress * dur;
      }
    }
  } else {
    times.classList.remove('times-marquee');
    marqueeShift = 0;
  }
  const h = Math.ceil(times.getBoundingClientRect().height);
  if (h > 0) cue.style.setProperty('--times-h', `${h}px`);
  if (btn && cue.classList.contains('times-on')) cue.style.setProperty('--times-btn-w', `${Math.ceil(btn.getBoundingClientRect().width)}px`);
}

function applyFont() {
  scriptEl.style.fontSize = `${state.font}px`;
  syncTimesBar();
}

function markOffset() {
  const cue = scroller.closest('.cue');
  const line = cue && cue.querySelector('.hairline');
  if (!line || !cue) return scroller.clientHeight * 0.32;
  return line.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

let sectionEls = [];
function bindSections() {
  sectionEls = [...scriptEl.querySelectorAll('.section-mark')].map((el) => ({
    label: el.dataset.section,
    el,
  }));
}

function currentSectionLabel() {
  if (!$('reader').classList.contains('on') || !sectionEls.length) return state.sectionLabels[0] || '';
  const mark = scroller.getBoundingClientRect().top + markOffset();
  let label = sectionEls[0].label;
  for (const section of sectionEls) {
    if (section.el.getBoundingClientRect().top <= mark + 8) label = section.label;
  }
  return label;
}

function endDate() {
  if (!state.text || !state.duration) return null;
  if (deadline && $('reader').classList.contains('on') && state.play !== 'idle') return new Date(deadline);
  const remain = $('reader').classList.contains('on') && durationMs
    ? (1 - state.progress) * (effectiveMs() / 1000)
    : state.duration;
  return new Date(Date.now() + remain * 1000);
}

function secondsLeft() {
  if (deadline && $('reader').classList.contains('on') && state.play !== 'idle') {
    return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  }
  return Math.max(0, Math.ceil((1 - state.progress) * (effectiveMs() / 1000)));
}

function paintEnds() {
  const label = currentSectionLabel();
  const end = endDate();
  // Update the primary readouts and the marquee loop copy together.
  const sections = document.querySelectorAll('#reader .t-section');
  document.querySelectorAll('#reader .section-val').forEach((val) => {
    if (label) val.textContent = label;
  });
  sections.forEach((section) => section.classList.toggle('hidden', !label));
  const endText = end ? end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '--:--';
  document.querySelectorAll('#reader .end-time').forEach((endTime) => {
    endTime.textContent = endText;
  });
  if ($('reader').classList.contains('on')) {
    const left = clock(secondsLeft());
    document.querySelectorAll('#reader .remain-val').forEach((el) => {
      el.textContent = left;
    });
  }
}

function layoutScript() {
  scriptEl.innerHTML = scriptHtml(state.text);
  applyFont();
  const h = scroller.clientHeight;
  const mark = markOffset();
  scriptEl.style.paddingTop = `${Math.round(mark)}px`;
  scriptEl.style.paddingBottom = `${Math.round(h)}px`;
  if (h) {
    const max = Math.max(0, scroller.scrollHeight - h);
    const prev = scroller.scrollTop;
    scroller.scrollTop = max;
    const range = document.createRange();
    range.selectNodeContents(scriptEl);
    const rects = [...range.getClientRects()].filter((r) => r.height > 0 && r.width > 0);
    const last = rects.length ? rects[rects.length - 1].top : null;
    if (last != null) {
      const top = last - scroller.getBoundingClientRect().top;
      scriptEl.style.paddingBottom = `${Math.round(Math.max(0, h + (top - mark)))}px`;
    }
    scroller.scrollTop = prev;
  }
  bindSections();
  buildScrollMap();
  queueLocalize();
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

let scrollMap = null;
function lineScroll(el) {
  const max = maxScroll();
  const mark = markOffset();
  const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  return clamp(top - mark, 0, max);
}

function buildBraceMap(braces) {
  const max = maxScroll();
  const points = [{ t: 0, scroll: 0 }];
  let lastT = 0;
  let lastScroll = 0;
  for (const brace of braces) {
    const t = clamp(brace.seconds / state.duration, 0, 1);
    if (t <= lastT + 0.0001) continue;
    const scroll = Math.max(lineScroll(brace.el), lastScroll);
    points.push({ t, scroll });
    lastT = t;
    lastScroll = scroll;
  }
  if (lastT < 0.999) points.push({ t: 1, scroll: max });
  scrollMap = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i];
    const to = points[i + 1];
    scrollMap.push({
      start: from.scroll,
      end: Math.max(from.scroll, to.scroll),
      timeStart: from.t,
      share: to.t - from.t,
    });
  }
}

function buildScrollMap() {
  scrollMap = null;
  const braces = [...scriptEl.querySelectorAll('.cue-at')]
    .map((el) => ({ el, seconds: Number(el.dataset.at) }))
    .filter((brace) => brace.seconds > 0);
  if (braces.length && state.duration > 0) {
    buildBraceMap(braces);
    return;
  }
  if (!state.timed) return;
  const timed = sectionEls
    .map((section) => ({ el: section.el, seconds: parseBracketTime(section.label) }))
    .filter((section) => section.seconds > 0);
  if (!timed.length) return;
  const max = maxScroll();
  const mark = markOffset();
  const atMark = timed.map((section) => {
    const top = section.el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    return clamp(top - mark, 0, max);
  });
  const sum = timed.reduce((total, section) => total + section.seconds, 0);
  let timeStart = 0;
  scrollMap = timed.map((section, index) => {
    const share = section.seconds / sum;
    const start = index === 0 ? 0 : atMark[index];
    const end = index === timed.length - 1 ? max : atMark[index + 1];
    const piece = {
      start,
      end: Math.max(start, end),
      share,
      timeStart,
    };
    timeStart += share;
    return piece;
  });
}

function scrollForProgress(p) {
  const max = maxScroll();
  if (!scrollMap) return max * p;
  for (let i = 0; i < scrollMap.length; i += 1) {
    const section = scrollMap[i];
    const end = section.timeStart + section.share;
    if (p <= end + 0.0001 || i === scrollMap.length - 1) {
      const local = section.share ? clamp((p - section.timeStart) / section.share, 0, 1) : 1;
      return section.start + local * (section.end - section.start);
    }
  }
  return max;
}

function progressForScroll(top) {
  const max = maxScroll();
  if (!scrollMap) return max ? top / max : 0;
  for (let i = 0; i < scrollMap.length; i += 1) {
    const section = scrollMap[i];
    if (top <= section.end + 1 || i === scrollMap.length - 1) {
      const span = section.end - section.start || 1;
      const local = clamp((top - section.start) / span, 0, 1);
      return clamp(section.timeStart + local * section.share, 0, 1);
    }
  }
  return 1;
}

function applyProgress(p) {
  state.progress = clamp(p, 0, 1);
  scroller.scrollTop = scrollForProgress(state.progress);
  paintEnds();
}

function tick() {
  if (state.play !== 'playing') return;
  const now = Date.now();
  const span = deadline - anchorWall;
  let p = 1;
  if (now < deadline && span > 0) {
    const t = (now - anchorWall) / span;
    p = anchorProgress + (1 - anchorProgress) * t;
  }
  applyProgress(p);
  if (state.progress >= 1 || now >= deadline) {
    applyProgress(1);
    state.play = 'done';
    setText($('playBtn'), 'Play');
    setQuiet(false);
    return;
  }
  raf = requestAnimationFrame(tick);
}

function play() {
  durationMs = state.duration * 1000;
  if (state.play === 'done') {
    startedAt = null;
    pausedAccum = 0;
    deadline = 0;
    applyProgress(0);
  }
  if (!deadline) deadline = Date.now() + (1 - state.progress) * effectiveMs();
  if (Date.now() >= deadline) {
    applyProgress(1);
    state.play = 'done';
    setText($('playBtn'), 'Play');
    setQuiet(false);
    return;
  }
  anchorProgress = state.progress;
  anchorWall = Date.now();
  if (startedAt == null) startedAt = performance.now();
  pauseBegan = null;
  state.play = 'playing';
  setText($('playBtn'), 'Pause');
  setQuiet(true);
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
}

function pause() {
  if (state.play !== 'playing') return;
  state.play = 'paused';
  pauseBegan = performance.now();
  setText($('playBtn'), 'Play');
  setQuiet(false);
  cancelAnimationFrame(raf);
}

function paintPace() {
  setText($('paceLabel'), paceText());
  $('slowerBtn').disabled = rateIndex === 0;
  $('fasterBtn').disabled = rateIndex === RATES.length - 1;
  queueLocalize();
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
  if (deadline && state.play !== 'idle') {
    deadline = Date.now() + (1 - state.progress) * effectiveMs();
    anchorProgress = state.progress;
    anchorWall = Date.now();
  }
  paintPace();
  if (durationMs) applyProgress(p);
}

function setQuiet(on) {
  const cue = document.querySelector('#reader .cue');
  if (!cue) return;
  cue.classList.toggle('quiet', on);
  cue.querySelectorAll('.cue-chrome, .cue-dock, .cue-help').forEach((el) => {
    el.inert = on;
  });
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
  setQuiet(false);
  const cue = document.querySelector('#reader .cue');
  if (cue) cue.classList.toggle('times-on', state.wall);
  $('timesToggle').setAttribute('aria-pressed', String(state.wall));
  $('fileChip').textContent = state.fileName;
  rateIndex = RATES.indexOf(1);
  paintPace();
  layoutScript();
  startedAt = null;
  pausedAccum = 0;
  pauseBegan = null;
  durationMs = state.duration * 1000;
  deadline = Date.now() + durationMs;
  anchorProgress = 0;
  anchorWall = Date.now();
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
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.navigator.standalone === true
  );
}
function deviceKind() {
  const ua = navigator.userAgent || '';
  const touchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (/iPad/.test(ua) || touchMac) return 'ipad';
  if (/iPhone|iPod/.test(ua)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}
function showInstallSteps() {
  const kind = deviceKind();
  const titles = {
    iphone: 'Safari on iPhone',
    ipad: 'Safari on iPad',
    android: 'Chrome on an Android phone or tablet',
    other: 'iPhone, iPad, or Android',
  };
  $('installKicker').textContent = titles[kind];
  ['iphone', 'ipad', 'android', 'other'].forEach((name) => {
    $('install-' + name).classList.toggle('hidden', name !== kind);
  });
  $('installSheet').classList.remove('hidden');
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
  showInstallSteps();
});
$('closeSheet').addEventListener('click', () => $('installSheet').classList.add('hidden'));
$('gotIt').addEventListener('click', () => $('installSheet').classList.add('hidden'));

$('file').addEventListener('change', async (e) => {
  const files = e.target.files;
  const file = files ? files[0] : null;
  e.target.value = '';
  if (!file) return;
  setError('');
  setText($('dropTitle'), 'Reading the file');
  try {
    const result = await extractFromFile(file);
    loadDocument(file.name, result.text, result.kind);
  } catch (err) {
    setError(err instanceof Error ? err.message : 'Could not read that file.');
  } finally {
    setText($('dropTitle'), 'Drop a document');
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

/* Script editing (v2.6).
   The setup preview is an editable textarea, and Expand opens a full-screen
   editor with Save at the top right. Edits update the word count, doctime
   timing, stats and saved recent scripts straight away. An edited Demo Script
   stops being kind 'Sample', so syncDemoScript no longer overwrites it. */
function applyEditedText(raw) {
  const text = String(raw == null ? '' : raw).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (text === state.text) return false;
  const wasTimed = state.timed;
  if (state.kind === 'Sample') state.kind = 'Edited';
  state.text = text;
  state.words = words(text);
  const timing = cueTiming(text);
  state.sectionLabels = timing.labels;
  state.timed = timing.seconds != null && timing.seconds > 0;
  if (state.timed) {
    state.duration = clamp(Math.round(timing.seconds), MIN_DUR, MAX_DUR);
  } else if (wasTimed) {
    state.duration = durationForWords(state.words);
  }
  if (!state.timed) {
    const braceEnd = latestBrace(text);
    if (braceEnd > state.duration) state.duration = clamp(braceEnd, MIN_DUR, MAX_DUR);
  }
  save();
  if (text.trim()) rememberScript();
  renderSetup();
  return true;
}

const previewEditor = $('preview');
previewEditor.addEventListener('focus', () => {
  // Edit the English source, not a translated view of the Demo Script.
  if (demoActive() && previewEditor.value !== state.text) previewEditor.value = state.text;
});
previewEditor.addEventListener('input', () => {
  applyEditedText(previewEditor.value);
});
previewEditor.addEventListener('blur', () => {
  if (previewEditor.value !== state.text) previewEditor.value = state.text;
  if (demoActive()) queueLocalize();
});

function editorOpen() {
  return !$('editorPage').classList.contains('hidden');
}

function fitEditorToViewport() {
  const page = $('editorPage');
  const vv = window.visualViewport;
  if (!editorOpen() || !vv) return;
  page.style.height = `${Math.round(vv.height)}px`;
  page.style.top = `${Math.round(vv.offsetTop)}px`;
}

function openEditor() {
  if (!state.text && !state.fileName) return;
  const full = $('fullEditor');
  full.value = state.text;
  $('editorFile').textContent = state.fileName || '';
  $('editorPage').classList.remove('hidden');
  document.body.classList.add('editing');
  fitEditorToViewport();
  full.focus({ preventScroll: true });
  full.setSelectionRange(0, 0);
  full.scrollTop = 0;
}

function saveEditor() {
  if (!editorOpen()) return;
  const value = $('fullEditor').value;
  $('editorPage').classList.add('hidden');
  $('editorPage').style.height = '';
  $('editorPage').style.top = '';
  document.body.classList.remove('editing');
  applyEditedText(value);
  const preview = $('preview');
  if (preview.value !== state.text) preview.value = state.text;
  renderSetup();
  if (demoActive()) queueLocalize();
}

$('expandBtn').addEventListener('click', openEditor);
$('editorSave').addEventListener('click', saveEditor);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', fitEditorToViewport);
  window.visualViewport.addEventListener('scroll', fitEditorToViewport);
}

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
  stepFont(-1);
  renderSetup();
});
$('fontPlus').addEventListener('click', () => {
  stepFont(1);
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
  deadline = 0;
  show('setup');
});
$('playBtn').addEventListener('click', () => {
  if (state.play === 'playing') pause();
  else play();
});
$('restartBtn').addEventListener('click', () => {
  stopCountdown();
  if (state.play === 'done' || !deadline || Date.now() >= deadline) deadline = 0;
  pausedAccum = 0;
  pauseBegan = null;
  startedAt = null;
  applyProgress(0);
  play();
});
$('slowerBtn').addEventListener('click', () => stepRate(-1));
$('fasterBtn').addEventListener('click', () => stepRate(1));
$('smallerBtn').addEventListener('click', () => {
  stepFont(-1);
  applyFont();
  layoutScript();
  applyProgress(state.progress);
});
$('largerBtn').addEventListener('click', () => {
  stepFont(1);
  applyFont();
  layoutScript();
  applyProgress(state.progress);
});
document.querySelectorAll('.logo-btn').forEach((btn) => {
  if (btn.id === 'timesToggle') return;
  btn.addEventListener('click', () => $('infoPage').classList.remove('hidden'));
});
$('timesToggle').addEventListener('click', () => {
  const cue = document.querySelector('#reader .cue');
  const on = !cue.classList.contains('times-on');
  cue.classList.toggle('times-on', on);
  $('timesToggle').setAttribute('aria-pressed', String(on));
  state.wall = on;
  localStorage.setItem('lectern-wall', on ? '1' : '0');
  applyFont();
  // The script area moves below (or back up from) the bar, so re-lay out to keep the reading mark aligned.
  layoutScript();
  applyProgress(state.progress);
});
$('closeInfo').addEventListener('click', () => $('infoPage').classList.add('hidden'));
paintWall();
setInterval(paintWall, 1000);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => syncTimesBar());

let wakeLock = null;
let wakePending = false;
function holdWake() {
  if (!navigator.wakeLock) {
    const note = $('wakeNote');
    if (note) note.classList.remove('hidden');
    return;
  }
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
  if (e.key === 'Escape' && editorOpen()) {
    saveEditor();
    return;
  }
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
let viewportTimer = 0;
function onViewport() {
  clearTimeout(viewportTimer);
  viewportTimer = setTimeout(fitScriptToScreen, 80);
}
window.addEventListener('resize', onViewport);
window.addEventListener('orientationchange', onViewport);

let drag = null;
function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const resume = drag.moved && drag.wasPlaying;
  const moved = drag.moved;
  drag = null;
  scroller.classList.remove('dragging');
  if (!moved) {
    const cue = scroller.closest('.cue');
    if (cue) setQuiet(!cue.classList.contains('quiet'));
    return;
  }
  if (resume) {
    state.play = 'playing';
    retarget(state.progress);
    play();
    return;
  }
  state.play = 'paused';
  retarget(state.progress);
  setText($('playBtn'), 'Play');
}
scroller.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  drag = {
    id: e.pointerId,
    y: e.clientY,
    top: scroller.scrollTop,
    wasPlaying: state.play === 'playing',
    moved: false,
  };
  scroller.setPointerCapture(e.pointerId);
});
scroller.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const delta = drag.y - e.clientY;
  if (!drag.moved) {
    if (Math.abs(delta) < 8) return;
    drag.moved = true;
    scroller.classList.add('dragging');
    if (state.play === 'countdown') stopCountdown();
    if (state.play === 'playing') pause();
  }
  const max = maxScroll();
  const top = clamp(drag.top + delta, 0, max);
  applyProgress(progressForScroll(top));
});
scroller.addEventListener('pointerup', endDrag);
scroller.addEventListener('pointercancel', endDrag);

const langSelect = $('lang');
LANGS.forEach(([code, name]) => {
  const option = document.createElement('option');
  option.value = code;
  option.textContent = name;
  langSelect.appendChild(option);
});
langSelect.value = uiLang;
langSelect.addEventListener('change', () => {
  uiLang = langSelect.value;
  localStorage.setItem(LANG_KEY, uiLang);
  const note = $('langNote');
  if (note) note.textContent = uiLang === 'en' ? '' : 'Translating…';
  localize();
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
