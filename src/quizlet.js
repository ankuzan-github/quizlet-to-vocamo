// Runs inside the Quizlet set tab (chrome.scripting.executeScript). Self-contained on purpose:
// the function is serialized into the page, so it cannot use anything from this module.
//
// Reads only what the page already holds: the Next.js state embedded in the HTML. No extra
// requests to Quizlet are made.
export function readQuizletSet() {
  const text = (side) =>
    (side?.media || [])
      .filter((m) => m && m.type === 1 && typeof m.plainText === 'string')
      .map((m) => m.plainText)
      .join(' ')
      .trim();

  const holder = document.getElementById('__NEXT_DATA__');
  if (!holder) return { error: 'not-a-set' };

  let state;
  try {
    const next = JSON.parse(holder.textContent);
    const raw = next?.props?.pageProps?.dehydratedReduxStateKey;
    state = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (_) {
    return { error: 'unreadable' };
  }

  const data = state?.studyModesCommon?.studiableData;
  const set = data?.studiableContainer || state?.setPage?.set;
  const items = data?.studiableItems;
  if (!set || !Array.isArray(items)) return { error: 'not-a-set' };

  // The embedded state is filled on a full page load only. After moving from one set to another
  // inside Quizlet it still describes the first set, so compare it with the address bar.
  const urlId = location.pathname.match(/\/(\d{4,})(?:\/|$)/)?.[1];
  if (urlId && set.id != null && String(set.id) !== urlId) return { error: 'stale' };

  const rows = [];
  for (const item of items) {
    if (item?.isDeleted) continue;
    const sides = item?.cardSides || [];
    const word = sides.find((s) => s.label === 'word') || sides[0];
    const definition = sides.find((s) => s.label === 'definition') || sides[1];
    rows.push({ a: text(word), b: text(definition) });
  }

  return {
    id: set.id ?? null,
    title: (set.title || '').trim(),
    wordLang: set.wordLang || null,
    defLang: set.defLang || null,
    numTerms: typeof set.numTerms === 'number' ? set.numTerms : rows.length,
    rows,
  };
}
