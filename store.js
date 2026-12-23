// Archivio locale (IndexedDB) e sincronizzazione con lo script Google personale.
// Ogni dato è un record { key, u: ora della modifica, del?, ...campi }.
// Tra due versioni dello stesso record vince la più recente.
const DB = 'produttivita';
const recs = new Map();
export const meta = { since: 0, cal: null, hash: '', link: null, last: 0 };
let ops = []; // modifiche al calendario non ancora arrivate a Google
let db = null;
let lastU = 0;
const listeners = new Set();
export const onChange = f => listeners.add(f);
const emit = why => listeners.forEach(f => f(why));
const channel = 'BroadcastChannel' in self ? new BroadcastChannel(DB) : null;

const openDb = () =>
  new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('rec', { keyPath: 'key' });
      r.result.createObjectStore('meta');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

const all = (store, withKeys) =>
  new Promise((ok, no) => {
    const s = db.transaction(store).objectStore(store);
    const v = s.getAll();
    const k = withKeys ? s.getAllKeys() : null;
    s.transaction.oncomplete = () => ok(withKeys ? k.result.map((x, i) => [x, v.result[i]]) : v.result);
    s.transaction.onerror = () => no(s.transaction.error);
  });

export let saveError = '';
function write(list, metaKeys = []) {
  return new Promise(ok => {
    try {
      const t = db.transaction(['rec', 'meta'], 'readwrite');
      list.forEach(r => t.objectStore('rec').put(r));
      metaKeys.forEach(k => t.objectStore('meta').put(k == 'ops' ? ops : meta[k], k));
      t.commit?.(); // subito, anche se l'app viene chiusa in questo istante
      t.oncomplete = () => {
        saveError = '';
        channel?.postMessage(1);
        ok(true);
      };
      t.onabort = t.onerror = () => {
        saveError = 'Salvataggio non riuscito: controlla lo spazio libero sul dispositivo.';
        emit('stato');
        ok(false);
      };
    } catch {
      saveError = 'Salvataggio non riuscito: chiudi e riapri l’app.';
      emit('stato');
      ok(false);
    }
  });
}

async function load() {
  recs.clear();
  (await all('rec')).forEach(r => {
    recs.set(r.key, r);
    lastU = Math.max(lastU, r.u || 0);
  });
  (await all('meta', true)).forEach(([k, v]) => (k == 'ops' ? (ops = v || []) : (meta[k] = v)));
}

export async function start() {
  db = await openDb();
  await load();
  if (channel)
    channel.onmessage = async () => {
      if (busy) return;
      await load();
      emit('altro');
    };
  navigator.storage?.persist?.().catch(() => {});
}

// ---- record ----
const stamp = () => (lastU = Math.max(Date.now(), lastU + 1));
export const newId = () => {
  const a = crypto.getRandomValues(new Uint8Array(13));
  return [...a].map(x => '0123456789abcdefghijklmnopqrstuv'[x & 31]).join('');
};
export const get = key => {
  const r = recs.get(key);
  return r && !r.del ? r : null;
};
export const list = type => {
  const out = [];
  for (const r of recs.values()) if (!r.del && r.key.startsWith(type + ':')) out.push(r);
  return out;
};
/** Crea un record solo se non è mai esistito, neanche cancellato. La data vecchia fa vincere ogni modifica a mano. */
export function seed(key, v, u) {
  if (recs.has(key)) return false;
  const r = { ...v, key, u, s: 0 };
  recs.set(key, r);
  write([r]);
  later();
  return true;
}
/** Salva più record insieme. Un valore null cancella. Restituisce la funzione per annullare. */
export function put(changes) {
  const old = Object.keys(changes).map(k => [k, get(k)]);
  const l = Object.entries(changes).map(([key, v]) =>
    v ? { ...v, key, u: stamp(), s: 0, del: undefined } : { key, u: stamp(), s: 0, del: 1 }
  );
  l.forEach(r => recs.set(r.key, r));
  write(l);
  later();
  return () => put(Object.fromEntries(old));
}

export const setMeta = (k, v) => {
  meta[k] = v;
  return write([], [k]);
};

// ---- calendario: eventi arrivati da Google + modifiche in attesa ----
export const linked = () => !!meta.link;
export const pending = () => ops.length + [...recs.values()].filter(r => !r.s).length;
export const calOps = () => ops;
export function calOp(op) {
  ops = compact([...ops, { ...op, uid: newId() }]);
  write([], ['ops']);
  later();
}
/** Per «Annulla»: rimette la coda com'era, finché la modifica non è partita verso Google. */
export function calUndo() {
  const was = ops;
  const sent = meta.last;
  return () => {
    if (busy || meta.last != sent) return false;
    ops = was;
    write([], ['ops']);
    later();
    return true;
  };
}
// Un impegno creato e poi modificato prima dell'invio resta un solo «nuovo».
function compact(l) {
  if (busy) return l;
  const out = [];
  for (const o of l) {
    const i = out.findIndex(x => x.op == 'new' && x.id == o.id);
    if (i >= 0 && o.op == 'patch') out[i] = { ...out[i], ev: { ...out[i].ev, ...o.ev } };
    else if (i >= 0 && o.op == 'del') out.splice(i, 1);
    else out.push(o);
  }
  return out;
}

// ---- sincronizzazione ----
let busy = false;
let timer = 0;
export let syncError = '';
export const syncing = () => busy;
function later() {
  clearTimeout(timer);
  timer = setTimeout(sync, 2500);
  emit('stato');
}
const LINK = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;
export const validUrl = u => LINK.test(u);

async function call(link, body) {
  // Senza intestazioni particolari il browser invia una richiesta «semplice», accettata da Apps Script.
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 90000);
  try {
    const r = await fetch(link.url, {
      method: 'POST',
      body: JSON.stringify({ ...body, k: link.key }),
      credentials: 'omit',
      signal: c.signal
    });
    const txt = await r.text();
    let j;
    try {
      j = JSON.parse(txt);
    } catch {
      throw new Error('Lo script Google non risponde come previsto. Controlla che l’accesso sia impostato su «Chiunque».');
    }
    if (!j.ok) throw new Error(j.err || 'Errore dello script Google.');
    return j;
  } catch (e) {
    if (e.name == 'AbortError') throw new Error('Google non ha risposto in tempo.');
    if (e instanceof TypeError) throw new Error(navigator.onLine ? 'Google non raggiungibile.' : 'offline');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

export async function connect(url, key) {
  const link = { url: url.trim(), key };
  if (!validUrl(link.url)) throw new Error('L’indirizzo deve iniziare con https://script.google.com e finire con /exec.');
  await call(link, { op: 'prova' });
  Object.assign(meta, { link, since: 0, hash: '', cal: null });
  recs.forEach(r => (r.s = 0)); // il nuovo archivio potrebbe essere vuoto
  await write([...recs.values()], ['link', 'since', 'hash', 'cal']);
  return sync();
}
export async function disconnect() {
  Object.assign(meta, { link: null, since: 0, hash: '' });
  await write([], ['link', 'since', 'hash']);
  emit('stato');
}

const MAX = 1500;
export async function sync() {
  if (!meta.link || busy) return;
  if (!navigator.onLine) {
    syncError = 'offline';
    return emit('stato');
  }
  busy = true;
  emit('stato');
  let more = false;
  let changed = false;
  try {
    const link = meta.link;
    const out = [...recs.values()].filter(r => !r.s).slice(0, MAX);
    const sent = new Map(out.map(r => [r.key, r.u]));
    const sentOps = ops.slice(0, 40);
    const j = await call(link, {
      op: 'sync',
      since: meta.since,
      hash: meta.hash,
      recs: out.map(({ s, ...r }) => r),
      ops: sentOps
    });
    if (meta.link != link) return;
    const touched = new Map();
    for (const [k, u] of sent) {
      const r = recs.get(k);
      if (r && r.u == u) touched.set(k, { ...r, s: 1 });
    }
    for (const r of j.recs) {
      const mine = recs.get(r.key);
      lastU = Math.max(lastU, r.u);
      if (!mine || r.u > mine.u) {
        touched.set(r.key, { ...r, s: 1 });
        changed = true;
      }
    }
    touched.forEach((r, k) => recs.set(k, r));
    const done = new Set(j.done);
    ops = ops.filter(o => !done.has(o.uid));
    if (j.cal) {
      meta.cal = j.cal;
      meta.hash = j.hash;
      changed = true;
    }
    meta.since = j.n;
    meta.last = Date.now();
    await write([...touched.values()], ['since', 'cal', 'hash', 'last', 'ops']);
    syncError = j.warn || '';
    more = [...recs.values()].some(r => !r.s) || (ops.length > 0 && done.size > 0);
  } catch (e) {
    syncError = e.message;
  } finally {
    busy = false;
  }
  emit(changed ? 'dati' : 'stato');
  if (more) {
    clearTimeout(timer);
    timer = setTimeout(sync, 500);
  }
}

// ---- copia di sicurezza ----
export const backup = () => ({
  app: DB,
  v: 1,
  recs: [...recs.values()].filter(r => !r.del).map(({ s, ...r }) => r),
  ops: linked() ? [] : ops
});
export async function restore(j) {
  if (j?.app != DB || !Array.isArray(j.recs)) throw new Error('Questo file non è una copia dei dati dell’app.');
  const l = [];
  for (const r of j.recs) {
    if (typeof r?.key != 'string' || !/^\w+:/.test(r.key)) continue;
    const mine = recs.get(r.key);
    // un file più vecchio non sovrascrive modifiche successive
    if (!mine || (r.u || 0) > mine.u) l.push({ ...r, u: r.u || 1, s: 0 });
  }
  l.forEach(r => recs.set(r.key, r));
  const known = new Set(ops.map(o => o.uid));
  ops = [...ops, ...(Array.isArray(j.ops) ? j.ops : []).filter(o => o?.uid && !known.has(o.uid))];
  await write(l, ['ops']);
  later();
  emit('dati');
  return l.length;
}
