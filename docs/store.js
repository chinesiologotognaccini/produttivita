// Archivio locale (IndexedDB) e sincronizzazione con lo script Google personale.
// Ogni dato è un record { key, u: ora della modifica, del?, ...campi }.
// Tra due versioni dello stesso record vince la più recente.
const DB = 'produttivita';
const recs = new Map();
export const meta = { since: 0, cal: null, hash: '', link: null, last: 0, v: 1 }; // v: versione dello script Google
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
  // un'eliminazione aspetta quanto dura «Annulla», il resto parte subito
  const w = op.op == 'del' ? HOLD : 0;
  ops = compact([...ops, { ...op, uid: newId(), ...(w ? { w: Date.now() + w } : {}) }]);
  write([], ['ops']);
  later(w || SOON);
}
const ferma = o => meta.v < 3 && !!o.ev && 'fino' in o.ev;
const held = o => o.w > Date.now() && o.w <= Date.now() + HOLD;
/** Per «Annulla»: rimette la coda com'era, finché la modifica non è partita verso Google. */
export function calUndo() {
  const was = ops;
  const sent = gen;
  return () => {
    if (gen != sent) return false;
    ops = was;
    write([], ['ops']);
    later();
    return true;
  };
}
// Un impegno creato e poi modificato prima dell'invio resta un solo «nuovo».
function compact(l) {
  if (flying) return l;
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
const SOON = 400;
const HOLD = 6500;
const CAL = 60000; // ogni quanto rileggere il calendario, se lo script sa rispondere senza
let busy = false;
let loud = false; // solo gli invii e le richieste a mano si vedono come «Sincronizzo…»
let flying = false; // modifiche al calendario in viaggio
let gen = 0; // invii di modifiche al calendario già partiti
let calAt = 0; // ultima lettura del calendario
let primed = false; // la prossima richiesta deve rileggere il calendario
let calC = null; // ultima modifica al calendario vista, fatta da uno dei dispositivi
let tried = 0;
let timer = 0;
let at = 0;
export let syncError = '';
export const syncing = () => busy && loud;
function plan(ms) {
  const t = Date.now() + ms;
  if (timer && at <= t) return;
  clearTimeout(timer);
  at = t;
  timer = setTimeout(() => {
    timer = 0;
    if (primed || pending()) go();
  }, ms);
}
function later(ms = SOON) {
  plan(ms);
  emit('stato');
}
/** Sincronizza tutto adesso: all'apertura, al ritorno sull'app o a mano. */
export function sync() {
  calAt = 0;
  return go(true);
}
/** Controllo periodico: cerca novità solo se è passato abbastanza tempo dall'ultimo contatto. */
export function poll(ms) {
  if (Date.now() - tried >= (syncError ? Math.max(ms, 60000) : ms)) go();
}
/** L'app sta per essere chiusa: ciò che è in attesa parte subito. */
export function hurry() {
  ops = ops.map(({ w, ...o }) => o);
  if (pending()) go();
}
const LINK = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;
export const validUrl = u => LINK.test(u);

async function call(link, body) {
  // Senza intestazioni particolari il browser invia una richiesta «semplice», accettata da Apps Script.
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 90000);
  const txt = JSON.stringify({ ...body, k: link.key });
  try {
    const r = await fetch(link.url, {
      method: 'POST',
      body: txt,
      keepalive: txt.length < 20000, // l'invio finisce anche se l'app viene chiusa
      credentials: 'omit',
      signal: c.signal
    });
    const res = await r.text();
    let j;
    try {
      j = JSON.parse(res);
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

export const ULTIMO = 4; // versione dello script distribuita con l'app
export const cercaLuoghi = () => linked() && meta.v > 3 && navigator.onLine;
/** Indirizzi trovati da Google Maps, attraverso lo script nell'account di chi usa l'app. */
export const luogo = async q => (await call(meta.link, { op: 'luogo', q })).posti || [];

export async function connect(url, key) {
  const link = { url: url.trim(), key };
  if (!validUrl(link.url)) throw new Error('L’indirizzo deve iniziare con https://script.google.com e finire con /exec.');
  await call(link, { op: 'prova' });
  Object.assign(meta, { link, since: 0, hash: '', cal: null, v: 1 });
  recs.forEach(r => (r.s = 0)); // il nuovo archivio potrebbe essere vuoto
  await write([...recs.values()], ['link', 'since', 'hash', 'cal', 'v']);
  return sync();
}
export async function disconnect() {
  Object.assign(meta, { link: null, since: 0, hash: '' });
  await write([], ['link', 'since', 'hash']);
  emit('stato');
}

const MAX = 1500;
async function go(hand) {
  if (!meta.link || busy) return;
  tried = Date.now();
  if (!navigator.onLine) {
    syncError = 'offline';
    return emit('stato');
  }
  busy = true;
  let more = false;
  let changed = false;
  try {
    const link = meta.link;
    const out = [...recs.values()].filter(r => !r.s).slice(0, MAX);
    const sent = new Map(out.map(r => [r.key, r.u]));
    // l'ordine va rispettato; uno script vecchio ignorerebbe la data di fine, quindi quella modifica aspetta
    const stop = ops.findIndex(o => held(o) || ferma(o));
    const sentOps = ops.slice(0, stop < 0 ? 40 : Math.min(stop, 40));
    // Con lo script aggiornato il calendario si legge solo quando serve: budget e check list viaggiano da soli.
    const due = Date.now() - calAt >= CAL;
    const full = meta.v < 2 || sentOps.length > 0 || primed || (due && calAt > 0);
    primed = due && !full;
    flying = sentOps.length > 0;
    if (flying) gen++;
    loud = !!(hand || out.length || flying);
    if (loud) emit('stato');
    const j = await call(link, {
      op: 'sync',
      since: meta.since,
      hash: meta.hash,
      cal: full ? 1 : 0,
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
    if (full) {
      calAt = Date.now();
      calC = j.c;
    } else if (j.c != calC) primed = true;
    meta.last = Date.now();
    const sblocca = ops.some(ferma) && (j.v || 1) > 2;
    // se non c'è niente di nuovo non si scrive: così le altre schede aperte non si ridisegnano
    if (touched.size || j.cal || done.size || meta.since != j.n || meta.v != (j.v || 1)) {
      meta.since = j.n;
      meta.v = j.v || 1;
      await write([...touched.values()], ['since', 'cal', 'hash', 'last', 'ops', 'v']);
    }
    const bloccata = ops.some(ferma);
    syncError = j.warn || (bloccata ? 'Una data di fine aspetta lo script nuovo: usa «Aggiorna lo script» qui sotto.' : '');
    more = primed || sblocca || [...recs.values()].some(r => !r.s) || (done.size > 0 && ops.length > 0 && !held(ops[0]));
  } catch (e) {
    syncError = e.message;
  } finally {
    busy = flying = false;
  }
  emit(changed ? 'dati' : 'stato');
  const wait = ops.find(held);
  if (more) plan(50);
  else if (wait) plan(Math.max(50, wait.w - Date.now() + 50));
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
