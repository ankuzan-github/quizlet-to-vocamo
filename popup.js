import { readQuizletSet } from './src/quizlet.js';
import { vocamoCall } from './src/vocamo.js';

const VOCAMO = 'https://vocamo.app/';
const app = document.getElementById('app');

// ---------- tiny DOM helpers (all text goes through textContent) ----------
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'class') el.className = v;
    else if (v !== undefined && v !== null && v !== false) el[k] = v;
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
function render(...nodes) {
  app.replaceChildren(...nodes.flat().filter(Boolean));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Quizlet side ----------
async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function readSet(tab) {
  if (!tab?.url || !/^https:\/\/quizlet\.com\//.test(tab.url)) return { error: 'not-quizlet' };
  const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readQuizletSet });
  return res?.result ?? { error: 'unreadable' };
}

// ---------- Vocamo side ----------
let vocamoTabId = null;
let vocamoTabFresh = false;

async function vocamoTab() {
  if (vocamoTabId != null) {
    try {
      await chrome.tabs.get(vocamoTabId);
      return vocamoTabId;
    } catch (_) {
      vocamoTabId = null;
    }
  }
  const [existing] = await chrome.tabs.query({ url: 'https://vocamo.app/*' });
  let tab = existing;
  if (!tab) {
    tab = await chrome.tabs.create({ url: VOCAMO, active: false });
    vocamoTabFresh = true;
  }
  await waitLoaded(tab.id);
  vocamoTabId = tab.id;
  return tab.id;
}

function waitLoaded(tabId, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    let timer;
    const finish = (ok) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      ok ? resolve() : reject(new Error('Vocamo tab did not load'));
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === 'complete') finish(true);
    };
    const onRemoved = (id) => {
      if (id === tabId) finish(false);
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    timer = setTimeout(() => finish(false), timeoutMs);
    chrome.tabs.get(tabId).then(
      (t) => {
        // A tab Chrome unloaded to save memory has no page to run in until it is reloaded.
        if (t.discarded) chrome.tabs.reload(tabId);
        else if (t.status === 'complete') finish(true);
      },
      () => finish(false),
    );
  });
}

async function vocamo(action, args) {
  let tabId;
  try {
    tabId = await vocamoTab();
  } catch (_) {
    vocamoTabId = null;
    return { ok: false, code: 'network' };
  }
  const run = async () => {
    try {
      const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: vocamoCall, args: [action, args] });
      return res?.result ?? { ok: false, code: 'network' };
    } catch (_) {
      // The tab shows an error page, was closed or navigated away: start from a fresh tab next time.
      vocamoTabId = null;
      return { ok: false, code: 'network' };
    }
  };
  let result = await run();
  // A freshly opened Vocamo tab may still be renewing an expired session: give it a moment once.
  if (!result.ok && result.code === 'login' && vocamoTabFresh) {
    vocamoTabFresh = false;
    await sleep(2500);
    result = await run();
  }
  return result;
}

function openVocamo() {
  if (vocamoTabId != null) chrome.tabs.update(vocamoTabId, { active: true }).catch(() => chrome.tabs.create({ url: VOCAMO }));
  else chrome.tabs.create({ url: VOCAMO });
}

// ---------- screens ----------
const ERRORS = {
  login: 'Sign in to Vocamo in this browser (vocamo.app), then click the icon again. Guest accounts cannot import.',
  limit: 'Your Vocamo plan has no room for these words.',
  unavailable: 'Import is not available in Vocamo right now.',
  'too-big': 'The set is too large to send in one go.',
  server: 'Vocamo answered with an error. Try again in a minute.',
  network: 'Could not reach Vocamo. Check the connection and try again.',
};

function errorScreen(code, retry, message) {
  const text = code === 'bad-request' && message ? `Vocamo says: ${message}` : ERRORS[code] || ERRORS.server;
  render(
    h('h1', {}, 'Something went wrong'),
    h('p', { class: 'error' }, text),
    code === 'login' && h('button', { on: { click: openVocamo } }, 'Open Vocamo'),
    retry && h('button', { class: 'link', on: { click: retry } }, 'Try again'),
  );
}

function notASetScreen(error) {
  render(
    h('h1', {}, 'Open a Quizlet set'),
    h('p', { class: 'muted' },
      error === 'not-quizlet'
        ? 'Go to a set page on quizlet.com, then click the icon again.'
        : error === 'stale'
          ? 'Reload this page (Cmd+R / Ctrl+R), then click the icon again: Quizlet has not loaded this set fully yet.'
          : 'This page does not look like a Quizlet set. Open the set itself (the page with its list of terms) and reload it.'),
  );
}

function setScreen(set) {
  const name = h('input', { type: 'text', value: set.title, maxLength: 200, required: true });
  const nonEmpty = set.rows.filter((r) => r.a || r.b).length;
  const partial = set.numTerms > set.rows.length;
  const langs = set.wordLang && set.defLang ? ` · ${set.wordLang} → ${set.defLang}` : '';
  const go = h('button', {
    on: {
      click: async () => {
        const title = name.value.trim() || set.title || 'Quizlet set';
        go.disabled = true;
        go.textContent = 'Sending to Vocamo…';
        const res = await vocamo('prepare', { name: title, rows: set.rows });
        if (!res.ok) return errorScreen(res.code, () => setScreen(set), res.message);
        previewScreen(title, res.id, res.preview);
      },
    },
  }, 'Check in Vocamo');

  render(
    h('h1', {}, 'Copy to Vocamo'),
    h('label', {}, 'Collection name', name),
    h('p', { class: 'meta' }, `${nonEmpty} cards${langs}`),
    h('p', { class: 'meta' }, 'If a collection with this name already exists in your language pair, the words are added to it without duplicates.'),
    partial && h('p', { class: 'note' },
      `Quizlet shows ${set.rows.length} of ${set.numTerms} cards on this page. Sign in to Quizlet and reload the page to get all of them.`),
    go,
  );
}

const SKIP_LABELS = {
  emptyFront: 'empty word',
  emptyBack: 'empty translation',
  duplicate: 'duplicates',
  wrongLanguage: 'not in your language',
  tooLong: 'too long',
};

function previewScreen(title, id, p, notice) {
  const skipped = Object.entries(p.skipped || {}).filter(([, n]) => n > 0);
  const overLimit = p.limit != null && p.cardsAfter > p.limit;
  const swap = p.learningColumn === 'a' ? 'b' : 'a';
  const start = h('button', {
    disabled: p.willImport === 0,
    on: {
      click: async () => {
        start.disabled = true;
        const res = await vocamo('start', { id, learningColumn: p.learningColumn });
        if (!res.ok) return errorScreen(res.code, () => previewScreen(title, id, p), res.message);
        // Vocamo runs one import at a time and answers with the one already running.
        if (res.busy && res.state.id !== id) {
          return previewScreen(title, id, p,
            `Another import (“${res.state.name}”) is still running in Vocamo. Wait until it finishes, then press Import again.`);
        }
        progressScreen(res.state);
      },
    },
  }, `Import ${p.willImport} ${p.willImport === 1 ? 'word' : 'words'}`);

  render(
    h('h1', {}, title),
    h('p', { class: 'meta' }, `${p.willImport} of ${p.total} will be imported`),
    p.sample && h('div', { class: 'sample' },
      h('span', {}, h('b', {}, p.sample.learning), ' — you are learning'),
      h('span', { class: 'muted' }, `${p.sample.native} — translation`)),
    h('button', {
      class: 'link',
      on: {
        click: async () => {
          const res = await vocamo('preview', { id, learningColumn: swap });
          if (!res.ok) return errorScreen(res.code, () => previewScreen(title, id, p), res.message);
          previewScreen(title, id, res.preview);
        },
      },
    }, 'Wrong way round? Swap sides'),
    skipped.length > 0 && h('ul', { class: 'stats' },
      skipped.map(([k, n]) => h('li', {}, h('span', {}, `Skipped: ${SKIP_LABELS[k] || k}`), h('span', {}, String(n))))),
    overLimit && h('p', { class: 'note' },
      `Your plan fits ${p.limit} words; after this import you would have ${p.cardsAfter}. Import stops at the limit.`),
    notice && h('p', { class: 'note' }, notice),
    start,
  );
}

async function progressScreen(state) {
  const bar = h('progress', { max: Math.max(state.total, 1), value: state.processed });
  const line = h('p', { class: 'meta' }, `${state.processed} of ${state.total}`);
  render(h('h1', {}, state.name), h('p', { class: 'muted' }, 'Importing… you can close this window, it keeps going.'), bar, line);

  let s = state;
  let failures = 0;
  while (s.status === 'queued' || s.status === 'running') {
    await sleep(1500);
    const res = await vocamo('status', { id: s.id });
    if (!res.ok) {
      // The import keeps running on the server; a short network hiccup is not a reason to give up.
      if (++failures < 4) continue;
      return errorScreen(res.code, () => progressScreen(s), res.message);
    }
    failures = 0;
    s = res.state;
    bar.max = Math.max(s.total, 1);
    bar.value = s.processed;
    line.textContent = `${s.processed} of ${s.total}`;
  }
  doneScreen(s);
}

const collectionUrl = (id) => `${VOCAMO}?collection=${id}`;

function doneScreen(s) {
  // Vocamo opens `?collection=<id>` only for a positive safe integer; anything else gets the plain start.
  const id = Number.isSafeInteger(s.collectionId) && s.collectionId > 0 ? s.collectionId : null;
  const rows = [
    ['Linked to the dictionary', s.dictionary],
    ['Your own cards', s.own],
    ['Already in Vocamo', s.alreadyThere],
    ['Not imported', s.skipped],
  ].filter(([, n]) => n > 0);
  render(
    h('h1', {}, s.status === 'done' ? 'Done' : 'Stopped'),
    h('p', { class: 'muted' }, `Collection “${s.name}”`),
    h('ul', { class: 'stats' }, rows.map(([k, n]) => h('li', {}, h('span', {}, k), h('span', {}, String(n))))),
    s.status === 'stopped' && h('p', { class: 'note' }, 'The import stopped early, most likely at your plan limit.'),
    id != null
      // Always a new tab: an open Vocamo tab may hold a half-typed answer.
      ? h('button', { on: { click: () => chrome.tabs.create({ url: collectionUrl(id) }) } }, 'Open collection')
      : h('button', { on: { click: openVocamo } }, 'Open Vocamo'),
  );
}

// ---------- start ----------
(async () => {
  try {
    const set = await readSet(await activeTab());
    if (set.error) return notASetScreen(set.error);
    if (set.rows.length === 0) return notASetScreen('empty');
    setScreen(set);
  } catch (e) {
    render(h('p', { class: 'error' }, String(e?.message || e)));
  }
})();
