// Runs inside a vocamo.app tab (chrome.scripting.executeScript), so every request is
// same-origin and goes out with the session the person already has there. Self-contained on
// purpose: the function is serialized into the page.
//
// The extension never refreshes or stores tokens itself. A refresh rotates the token pair, and
// doing it behind the web app's back would log the person out of Vocamo.
export async function vocamoCall(action, args) {
  const BASE = '/api/v1/imports';
  const ROWS_PER_REQUEST = 1000;
  const BODY_BUDGET = 512 * 1024;
  const MAX_SIDE = 500;

  const token = (() => {
    try {
      return JSON.parse(localStorage.getItem('auth_tokens') || 'null')?.access_token || null;
    } catch (_) {
      return null;
    }
  })();

  class CallError extends Error {
    constructor(code, status, data) {
      super(code);
      this.code = code;
      this.status = status;
      this.data = data;
    }
  }

  async function call(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(path, {
      method,
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let json = null;
    try {
      json = await res.json();
    } catch (_) {
      /* 204 and empty bodies */
    }
    if (res.ok) return json?.data ?? null;
    const code =
      res.status === 400 ? 'bad-request'
      : res.status === 401 || res.status === 403 ? 'login'
      : res.status === 402 ? 'limit'
      : res.status === 404 ? 'unavailable'
      : res.status === 409 ? 'busy'
      : res.status === 413 ? 'too-big'
      : 'server';
    throw new CallError(code, res.status, json?.data ?? json?.message ?? null);
  }

  const clip = (s) => {
    const flat = String(s ?? '').trim().replace(/[ \t\n\v\f\r]+/g, ' ');
    if (flat.length <= MAX_SIDE) return flat;
    const last = flat.charCodeAt(MAX_SIDE - 1);
    return flat.slice(0, last >= 0xd800 && last <= 0xdbff ? MAX_SIDE - 1 : MAX_SIDE);
  };

  function batches(rows) {
    const out = [];
    const enc = new TextEncoder();
    let batch = [];
    let bytes = 0;
    for (const r of rows) {
      const row = { a: clip(r.a), b: clip(r.b) };
      const size = enc.encode(JSON.stringify(row)).length + 1;
      if (batch.length && (batch.length === ROWS_PER_REQUEST || bytes + size > BODY_BUDGET)) {
        out.push(batch);
        batch = [];
        bytes = 0;
      }
      batch.push(row);
      bytes += size;
    }
    if (batch.length) out.push(batch);
    return out;
  }

  const tz = -new Date().getTimezoneOffset();

  try {
    if (action === 'prepare') {
      const { rows } = args;
      // The server keeps only the part after the last "::" (Anki subdeck syntax), so a title like
      // "Spanish :: Unit 1" would become "Unit 1".
      const name = String(args.name).replaceAll('::', ':');
      const created = await call('POST', BASE, { source: 'list', name, total: rows.length });
      for (const batch of batches(rows)) {
        await call('POST', `${BASE}/${created.id}/rows`, { rows: batch });
      }
      const preview = await call('POST', `${BASE}/${created.id}/preview`, { tzOffsetMinutes: tz });
      return { ok: true, id: created.id, preview };
    }
    if (action === 'preview') {
      const { id, learningColumn } = args;
      const preview = await call('POST', `${BASE}/${id}/preview`, { learningColumn, tzOffsetMinutes: tz });
      return { ok: true, id, preview };
    }
    if (action === 'start') {
      const { id, learningColumn } = args;
      const state = await call('POST', `${BASE}/${id}/start`, { learningColumn, tzOffsetMinutes: tz });
      return { ok: true, state };
    }
    if (action === 'status') {
      return { ok: true, state: await call('GET', `${BASE}/${args.id}`) };
    }
    return { ok: false, code: 'bad-action' };
  } catch (e) {
    if (e instanceof CallError) {
      // 409 on start carries the import that is already running.
      if (e.code === 'busy' && e.data && typeof e.data.id === 'number') return { ok: true, state: e.data, busy: true };
      return { ok: false, code: e.code, status: e.status, message: typeof e.data === 'string' ? e.data : null };
    }
    return { ok: false, code: 'network', message: String(e?.message || e) };
  }
}
