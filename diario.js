// Sezioni Check list e Diario.
import { get, list, put, newId, meta, linked, calOp, calOps, calUndo, cercaLuoghi, luogo } from './store.js';
import { $, esc, p2, cap, G, M, tel, now, day, add, addM, dow, last, fmt, long, opts, toast, open, shut, bad, errBox, redraw, saveFile } from './ui.js';

let sec = 'check';
let vis = 'month';
export const vista = v => (v ? (vis = v) : vis);
let cur = now();
const DAYS = [0, 1, 2, 3, 4, 5, 6];
const mon = k => add(k, -dow(k));
/** Cambio di giorno: chi era su oggi, o riapre l'app, va al nuovo oggi; chi guarda un altro giorno ci resta. */
export const oggi = (ieri, tornato) => {
  if (tornato || cur == ieri) cur = now();
};
export function show(s) {
  if (s == 'diario') vis = 'month';
  sec = s;
}

// ---- check list: rep = giorni della settimana (0 lunedì), oppure on = un solo giorno ----
const has = (k, i) => !!get(`done:${k}|${i.key.slice(5)}`);
const items = () => list('item').sort((a, b) => (a.o || 0) - (b.o || 0));
const ofDay = (k, l = items()) =>
  l.filter(i => (i.on ? i.on == k || (k == now() && i.on < k && !has(i.on, i)) : i.rep.includes(dow(k)) && k >= i.from && (!i.until || k <= i.until)));
const late = i => i.on && i.on < now() && cur == now();
const when = i => (i.on ? (late(i) ? 'Rimasta da ' + long(i.on).toLowerCase() : 'Solo questo giorno') : i.rep.length == 7 ? 'Ogni giorno' : 'Ogni ' + i.rep.map(d => G[d]).join(', '));

// ---- impegni: quelli arrivati da Google più le modifiche fatte qui e non ancora inviate ----
const KAT = { l: 'Lavoro', r: 'Riunioni/meet', s: 'Studio/corso', p: 'Personale' };
// Etichette create da chi usa l'app: i nomi stanno nei dati (record cfg:etichette), non nel programma.
const MIE = ['c', 'd', 'e'];
const kats = () => {
  const m = get('cfg:etichette') || {};
  return { ...KAT, ...Object.fromEntries(MIE.filter(k => m[k]).map(k => [k, m[k]])) };
};
const COL = { 11: 'l', 10: 'r', 7: 's', 3: 'p' };
const RULES = [
  ['r', /\b(meet|meeting|riunion[ei]|call|chiamata|videochiamata|zoom|teams|incontro|comitato|consiglio)\b/i],
  ['s', /\b(lezion[ei]|corso|corsi|master|studio|studiare|esam[ei]|seminario|webinar|congresso|convegno|summit|tesi|tirocini?o?)\b/i],
  ['l', /\b(pt|client[ei]|pazient[ei]|personal|sostituzione|turno|visita|check-?up|tos|valutazione|lavoro|consulenza)\b/i]
];
const tk = t => 'cat:' + t.trim().toLowerCase().slice(0, 100);
const kat = (e, K) => {
  if (K[e.k]) return e.k;
  const scelta = get(tk(e.t))?.k;
  if (K[scelta]) return scelta;
  return COL[e.c] || MIE.find(k => K[k] && e.t.toLowerCase().includes(K[k].toLowerCase())) || RULES.find(r => r[1].test(e.t))?.[0] || 'p';
};

// serie di Google: { id: { d: primo giorno, r: ripetizione, f: ultimo giorno, n: finisce dopo N volte } }
const serieDi = id => {
  const s = { ...meta.cal?.serie?.[id] };
  for (const o of calOps()) if (o.op == 'patch' && o.id == id && 'fino' in o.ev) Object.assign(s, { f: o.ev.fino, n: 0 });
  return s;
};

let evs = [];
function build() {
  let base = meta.cal?.evs || [];
  const mine = [];
  for (const o of calOps()) {
    if (o.op == 'new') mine.push({ ...o.ev, id: o.id, mio: 1 });
    else if (o.op == 'del') {
      base = base.filter(e => e.id != o.id && e.sid != o.id);
      const i = mine.findIndex(e => e.id == o.id);
      if (i >= 0) mine.splice(i, 1);
    } else {
      const { d, d2, fino, ...same } = o.ev;
      base = base.map(e => (o.serie ? (e.sid == o.id || e.id == o.id ? { ...e, ...same } : e) : e.id == o.id ? { ...e, d2: undefined, ...o.ev } : e));
      if (o.serie && fino) base = base.filter(e => e.sid != o.id || e.d <= fino);
      mine.forEach((e, i) => e.id == o.id && (mine[i] = { ...e, ...o.ev }));
    }
  }
  // un «nuovo» già arrivato a Google può comparire per un attimo in entrambi gli elenchi
  const ids = new Set(base.flatMap(e => [e.id, e.sid]));
  const K = kats();
  evs = [...base, ...mine.filter(e => !ids.has(e.id))].map(e => ({ ...e, k: kat(e, K), K: e.k }));
}
const on = (e, k) => (e.mio && e.r ? k >= e.d && (!e.fino || k <= e.fino) && (e.r == 'd' || dow(e.d) == dow(k)) : k >= e.d && k <= (e.d2 || e.d) && !(e.d2 && k == e.d2 && e.b == '00:00'));
/** Impegni di un giorno; quelli a cavallo di più giorni sono tagliati alla giornata. */
const at = k =>
  evs
    .filter(e => on(e, k))
    .map(e => (e.a && e.d2 && !e.r ? { ...e, a: k == e.d ? e.a : '00:00', b: k == e.d2 ? e.b : '24:00' } : e))
    .sort((x, y) => (x.a || '').localeCompare(y.a || ''));
const hit = (e, k) => at(k).filter(x => x.id != e.id && x.a && e.a && x.a < e.b && e.a < x.b);
const mins = h => h.slice(0, 2) * 60 + +h.slice(3);
const REP = { '': 'Non si ripete', d: 'Ogni giorno', w: 'Ogni settimana' };
const PRO = { 0: 'Nessuno', 10: '10 minuti prima', 15: '15 minuti prima', 30: '30 minuti prima', 60: '1 ora prima', 1440: '1 giorno prima' };
const pro = p => PRO[p] || (p % 1440 == 0 ? `${p / 1440} giorni prima` : p % 60 == 0 ? `${p / 60} ore prima` : `${p} minuti prima`);

// ---- pezzi di pagina ----
const PEN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-5L16 4l4 4L9 19z"/></svg>';
const vaiOggi = () => (cur == now() ? '' : `<button data-day="${now()}" class="ol">Oggi</button>`);
// Feste nazionali italiane e santo patrono (24 giugno), calcolate sul dispositivo: valgono per ogni anno e senza rete.
const FISSE = { '01-01': 'Capodanno', '01-06': 'Epifania', '04-25': 'Liberazione', '05-01': 'Festa del Lavoro', '06-02': 'Festa della Repubblica', '06-24': 'San Giovanni', '08-15': 'Ferragosto', '11-01': 'Ognissanti', '12-08': 'Immacolata', '12-25': 'Natale', '12-26': 'Santo Stefano' };
/** Domenica di Pasqua, calendario gregoriano (algoritmo di Meeus). */
const pasqua = y => {
  const a = y % 19;
  const b = (y / 100) | 0;
  const c = y % 100;
  const h = (19 * a + b - (b >> 2) - (((b - (((b + 8) / 25) | 0) + 1) / 3) | 0) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * (c >> 2) - h - (c % 4)) % 7;
  const n = h + l - 7 * (((a + 11 * h + 22 * l) / 451) | 0) + 114;
  return `${y}-${p2((n / 31) | 0)}-${p2((n % 31) + 1)}`;
};
export const festa = k => {
  const y = +k.slice(0, 4);
  const g = k.slice(5);
  const P = pasqua(y);
  const m = k == P ? 'Pasqua' : k == add(P, 1) ? 'Pasquetta' : '';
  // San Francesco è festa nazionale dal 2026 (legge 151/2025)
  return [FISSE[g] || (g == '10-04' && y >= 2026 ? 'San Francesco' : ''), m].filter(Boolean).join(', ');
};

/** Nella casella del mese, sul telefono, il nome deve stare su una riga. */
const corta = f => (tel() ? f.replace('Festa del Lavoro', '1° maggio').replace('Festa della ', '').replace('Santo ', 'S. ').replace('San ', 'S. ') : f);

const TI = (b, s) => `<div class="ph ti"><b>${b}</b><small>${s}</small></div>`;
const strip = f => {
  const m = mon(cur);
  return `<div class="wk"><button data-go="-7" aria-label="Settimana precedente">‹</button>${DAYS.map(i => {
    const k = add(m, i);
    return `<button data-day="${k}" ${k == cur ? 'aria-current="date"' : ''} class="${k == now() ? 'td' : ''} ${festa(k) ? 'fs' : ''}" aria-label="${long(k)}${festa(k) && ', ' + festa(k)}"><small>${G[i]}</small><b>${day(k).getDate()}</b>${f(k)}</button>`;
  }).join('')}<button data-go="7" aria-label="Settimana successiva">›</button></div>`;
};
const head = (t, big, sub, s, b, x = '') =>
  `<header><div class="w"><div class="b2"><h1 class="sr">${t}</h1>${x}${TI(long(cur), big == 'Libero' ? sub : big + (/^voci/.test(sub) ? ' ' : ', ') + sub[0].toLowerCase() + sub.slice(1))}${vaiOggi()}<button class="nw" data-new="1">${b}</button></div><div class="d2"><div>${long(cur)}</div><div class="bg2">${big}</div><div class="s2">${sub}</div></div>${s}</div></header>`;

function check() {
  const all = items();
  const l = ofDay(cur, all);
  const n = l.filter(i => has(cur, i)).length;
  const row = i => `<div class="ck"><label><input type="checkbox" data-ck="${i.key}" ${has(cur, i) ? 'checked' : ''}><span><span class="tx">${esc(i.t)}</span><small class="${late(i) || (i.rep && i.rep.length < 7) ? '' : 'nb'}">${when(i)}</small></span></label><button data-ed="${i.key}" class="lk" aria-label="Modifica ${esc(i.t)}"><span class="pc">Modifica</span><span class="ph">${PEN}</span></button></div>`;
  const prog = k => {
    const x = ofDay(k, all);
    const d = x.filter(i => has(k, i)).length;
    return `<i class="pr" aria-hidden="true"><i style="width:${x.length ? (d / x.length) * 100 : 0}%"></i></i>`;
  };
  return (
    head('Check list', l.length ? `${n} su ${l.length}` : 'Libero', l.length ? (n == l.length ? 'Tutto fatto.' : n ? 'voci completate' : 'voci da fare') : 'Nessuna voce per questo giorno', strip(prog), '+ Voce') +
    `<main class="w"><div class="lst"><div class="hd sr"><h2>Da fare</h2></div>${[...l.filter(i => !has(cur, i)), ...l.filter(i => has(cur, i))].map(row).join('') || '<p class="dim" style="padding-top:12px">Niente da fare. Scrivi qui sotto la prima voce, oppure usa + per una voce che si ripete.</p>'}
  <form id="qa" class="qa"><input id="q-t" maxlength="80" autocomplete="off" aria-label="Aggiungi una voce per questo giorno" placeholder="Aggiungi per questo giorno"><button class="ok">Aggiungi</button></form></div></main>`
  );
}

// lucchetto: impegni in sola lettura (altri calendari, inviti, eventi creati da Gmail)
const LOCK = '<svg class="lk1" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" role="img" aria-label="Sola lettura"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const sq = k => `<i class="sq k-${k}" aria-hidden="true"></i>`;
const leg = () => `<div class="lg" aria-label="Categorie">${Object.entries(kats()).map(([k, n]) => `<span>${sq(k)}${esc(n)}</span>`).join('')}${evs.some(e => e.ro) ? `<span>${LOCK} Sola lettura</span>` : ''}</div>`;
const quanti = n => (n ? `${n} ${n == 1 ? 'impegno' : 'impegni'}` : 'Nessun impegno');

function grid(k) {
  const l = at(k).filter(e => e.a);
  const H = tel() ? 46 : 56;
  const A = Math.min(tel() ? 9 : 8, ...l.map(e => +e.a.slice(0, 2)));
  const B = Math.min(24, Math.max(tel() ? 18 : 20, ...l.map(e => Math.ceil(mins(e.b) / 60))));
  // impegni sovrapposti affiancati, un gruppo alla volta
  const place = new Map();
  let group = [];
  let end = '';
  const close = () => {
    const cols = [];
    group.forEach(e => {
      let c = cols.findIndex(x => x <= e.a);
      if (c < 0) c = cols.length;
      cols[c] = e.b;
      place.set(e, c);
    });
    group.forEach(e => place.set(e, [place.get(e), cols.length]));
    group = [];
  };
  l.forEach(e => {
    if (group.length && e.a >= end) {
      close();
      end = '';
    }
    group.push(e);
    if (e.b > end) end = e.b;
  });
  close();
  const hh = `height:${(B - A) * H}px`;
  const ad = at(k).filter(e => !e.a);
  return `${festa(k) && `<p class="fe">${festa(k)}, ${k.endsWith('-06-24') ? 'santo patrono' : 'festa nazionale'}</p>`}<div class="gr" style="--c:1">${ad.length ? `<small class="dim">Tutto il giorno</small><div>${ad.map(e => `<button class="ad k-${e.k}" data-ev="${esc(e.id)}">${esc(e.t)}${e.ro ? ` ${LOCK}` : ''}</button>`).join('')}</div>` : ''}
  <div class="hr" style="${hh}">${Array.from({ length: B - A }, (_, i) => `<span style="top:${i * H}px">${p2(A + i)}:00</span>`).join('')}</div>
  <div class="gc" style="${hh};background-size:100% ${H}px">${l
    .map(e => {
      const [c, n] = place.get(e);
      return `<button class="ge k-${e.k} ${e.ro ? 'uf' : ''}" data-ev="${esc(e.id)}" style="top:${(mins(e.a) / 60 - A) * H}px;height:${Math.max(24, ((mins(e.b) - mins(e.a)) / 60) * H - 2)}px;left:${(c / n) * 100}%;width:calc(${100 / n}% - 3px)">${e.ro ? LOCK : ''}<b>${esc(e.t)}</b> <span>${e.a} – ${e.b}${e.l ? `, ${esc(e.l)}` : ''}</span></button>`;
    })
    .join('')}</div></div>`;
}

function giorno() {
  const l = at(cur);
  const h = l.filter(e => e.a);
  return (
    head('Diario', l.length ? quanti(l.length) : 'Libero', h.length ? `Dalle ${h[0].a} alle ${h.reduce((s, e) => (e.b > s ? e.b : s), '')}` : l.length ? 'Tutto il giorno' : 'Nessun impegno per questo giorno', strip(k => `<i class="dt" aria-hidden="true">${at(k).slice(0, 3).map(() => '<i></i>').join('')}</i>`), '+ Impegno', '<button class="ol bk" data-vis="month" aria-label="Torna al mese">‹ Mese</button>') +
    `<main class="w"><div class="cols dv"><div>${grid(cur)}${leg()}</div><div><div class="hd"><h2>Note del giorno</h2></div><textarea id="nt" rows="6" maxlength="20000" aria-label="Note del giorno" placeholder="Com’è andata, idee, cose da ricordare">${esc(get('note:' + cur)?.t || '')}</textarea><p class="dim" style="font-size:14px;padding-top:6px">Le note restano nell’app e non vanno sul calendario.</p></div></div></main>`
  );
}

function mensile() {
  const f = cur.slice(0, 8) + '01';
  const [y, m] = f.split('-').map(Number);
  const s = mon(f);
  const ds = Array.from({ length: Math.ceil((dow(f) + last(y, m - 1)) / 7) * 7 }, (_, i) => add(s, i));
  const inM = k => k.slice(0, 7) == f.slice(0, 7);
  const q = quanti(evs.filter(e => ds.some(k => inM(k) && on(e, k))).reduce((n, e) => n + (e.mio && e.r ? ds.filter(k => inM(k) && on(e, k)).length : 1), 0));
  const c = +now().slice(0, 4);
  const a = Math.min(c - 5, y);
  const cell = k => {
    const l = at(k);
    const F = festa(k);
    const v = tel() ? 9 : l.length > 3 - !!F ? 2 - !!F : 3 - !!F; // sul telefono ci pensa adatta()
    return `<div class="mc ${inM(k) ? '' : 'ot'} ${k == cur ? 'on' : ''} ${k == now() ? 'td' : ''} ${F ? 'fs' : ''}"><button class="mb" data-dd="${k}" ${k == cur ? 'aria-current="date"' : ''} aria-label="${long(k)}, ${F && F + ', '}${quanti(l.length).toLowerCase()}"></button><b aria-hidden="true">${day(k).getDate()}</b>${F && `<span class="fe" aria-hidden="true">${corta(F)}</span>`}${l.slice(0, v).map(e => `<button class="me k-${e.k} ${e.ro ? 'uf' : ''}" data-ev="${esc(e.id)}" data-on="${k}">${e.ro && !tel() ? `${LOCK} ` : ''}${e.a ? `<i>${e.a}</i> ` : ''}${esc(e.t)}${e.ro && tel() ? ` ${LOCK}` : ''}</button>`).join('')}${tel() && l.length ? `<span class="mo" data-n="${l.length}" hidden></span>` : l.length > v ? `<span class="mo">+${l.length - v}</span>` : ''}</div>`;
  };
  const w = meta.cal;
  const fuori = w && linked() && (ds.at(-1) < w.da || f >= w.a);
  return `<header class="per"><div class="w"><div class="b2"><h1 class="sr">Diario</h1><div class="pn"><button data-per="-1" aria-label="Mese precedente">‹</button><span class="my"><select id="s-m" aria-label="Mese">${opts(M.map((n, i) => [i + 1, cap(n)]), m)}</select><select id="s-y" aria-label="Anno">${opts(Array.from({ length: Math.max(c + 5, y) - a + 1 }, (_, i) => [a + i, a + i]), y)}</select></span><button data-per="1" aria-label="Mese successivo">›</button></div><span class="qn">${q}</span>${vaiOggi()}<button class="nw" data-new="1">+ Impegno</button></div></div></header>
  <main class="w"><div class="mh" aria-hidden="true">${G.map(g => `<span>${g}</span>`).join('')}</div><div class="mg">${ds.map(cell).join('')}</div>${leg()}${fuori ? '<p class="dim" style="font-size:14px;padding-top:10px">Di questo mese vedi solo ciò che hai aggiunto qui: da Google arrivano gli ultimi 6 mesi e i prossimi 12.</p>' : ''}<div style="height:24px"></div></main>`;
}

export function draw(top) {
  build();
  const y = $('two').scrollTop;
  $('two').innerHTML = sec == 'check' ? check() : vis == 'day' ? giorno() : mensile();
  $('two').classList.toggle('mese', sec == 'diario' && vis == 'month');
  $('two').scrollTop = top ? 0 : y;
  adatta();
}

/** Sul telefono il mese sta tutto nello schermo: in ogni giorno si mostrano gli impegni che entrano, poi "+N". */
export function adatta() {
  if (!tel() || !$('two').classList.contains('mese')) return;
  const celle = [...$('two').querySelectorAll('.mc:has(.me, .fe)')].map(c => ({ c, me: [...c.querySelectorAll('.me')], fe: c.querySelector('.fe'), mo: c.querySelector('.mo') }));
  for (const { c, me, fe, mo } of celle) {
    c.classList.remove('fit');
    if (mo) mo.hidden = true;
    if (fe) fe.hidden = false;
    me.forEach(e => (e.hidden = false));
  }
  const oltre = x => x.c.scrollHeight > x.c.clientHeight + 1;
  const strette = celle.filter(oltre);
  strette.forEach(x => x.c.classList.add('fit')); // nomi su una riga sola
  for (const x of strette.filter(oltre)) {
    if (x.mo) x.mo.hidden = false;
    for (let i = x.me.length - 1; i >= 0; i--) {
      x.me[i].hidden = true;
      x.mo.textContent = '+' + (x.mo.dataset.n - i);
      if (!oltre(x)) break;
    }
    if (x.fe && oltre(x)) x.fe.hidden = true; // schermo molto basso: resta il numero rosso
  }
}

// ---- finestra di una voce ----
function fItem(i) {
  const E = i ? { ...i, rep: i.rep ? [...i.rep] : null } : { t: '', rep: [...DAYS], from: cur };
  const days = () => {
    $('dlg').querySelectorAll('[data-rp]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.rp == 1) == !!E.rep));
    $('g-d').innerHTML = E.rep ? `<p class="dim" style="font-size:14px;margin-bottom:4px">In quali giorni</p><div class="gg">${G.map((g, d) => `<button type="button" data-g="${d}" aria-pressed="${E.rep.includes(d)}">${g}</button>`).join('')}</div>` : '';
  };
  open(
    i ? 'Modifica voce' : 'Nuova voce',
    `<label>Cosa vuoi fare<input id="g-t" maxlength="80" autocomplete="off" value="${esc(E.t)}"></label><div class="chips"><button type="button" data-rp="1">Si ripete</button><button type="button" data-rp="0">Solo ${long(E.on || cur).toLowerCase()}</button></div><div id="g-d"></div>${errBox}<div class="act">${i ? '<button type="button" data-del="1" class="over">Elimina</button>' : ''}<button class="ok">Salva</button></div>`,
    {
      click: D => {
        if (D.rp) {
          E.rep = D.rp == 1 ? E.rep || [...DAYS] : null;
          days();
        } else if (D.g) {
          const g = +D.g;
          E.rep = E.rep.includes(g) ? E.rep.filter(x => x != g) : [...E.rep, g].sort();
          days();
          $('dlg').querySelector(`[data-g="${g}"]`).focus();
        } else if (D.del) {
          // una voce ripetuta resta nei giorni passati
          const u = put({ [i.key]: i.on || i.from >= now() ? null : { ...i, until: add(now(), -1) } });
          shut();
          redraw();
          toast(i.on ? 'Voce eliminata' : 'Voce eliminata da oggi in poi', u);
        }
      },
      submit: () => {
        const t = $('g-t').value.trim();
        if (!t) return bad('Scrivi cosa vuoi fare.', 'g-t');
        if (E.rep && !E.rep.length) return bad('Scegli almeno un giorno.');
        const n = { t, o: E.o || Date.now(), ...(E.rep ? { rep: E.rep, from: E.from || cur, ...(E.until ? { until: E.until } : {}) } : { on: E.on || cur }) };
        const u = put({ [i?.key || 'item:' + newId()]: n });
        shut();
        redraw();
        toast(i ? 'Voce modificata' : 'Voce aggiunta', u);
      }
    },
    'g-t'
  );
  days();
}

// ---- finestra di un impegno ----
const chipK = (k, nuova) => {
  const K = kats();
  return `<div class="chips kc" role="group" aria-label="Categoria">${Object.entries(K).map(([c, n]) => `<button type="button" class="k-${c}" data-cat="${c}" aria-pressed="${c == k}">${sq(c)}${esc(n)}</button>`).join('')}${nuova && MIE.some(c => !K[c]) ? '<button type="button" data-cat="+" aria-pressed="false">+ Etichetta</button>' : ''}</div>`;
};
const press = b => $('dlg').querySelectorAll('[data-cat]').forEach(x => x.setAttribute('aria-pressed', x == b));
const send = (op, msg) => {
  const u = calUndo();
  calOp(op);
  shut();
  redraw();
  toast(msg, () => u() || toast('È già arrivato a Google: modificalo di nuovo dall’impegno.'));
};

// Luoghi già usati negli impegni, dai più frequenti. Si cercano sul dispositivo, quindi anche senza rete.
const piano = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function luoghi(q) {
  const n = new Map();
  const visti = new Set();
  for (const e of evs) {
    const l = e.l?.trim();
    const chi = l + '|' + (e.sid || e.id); // una serie conta una volta sola
    if (!l || visti.has(chi)) continue;
    visti.add(chi);
    n.set(l, (n.get(l) || 0) + 1);
  }
  const w = piano(q).split(/\s+/).filter(Boolean);
  return [...n]
    .filter(([l]) => l != q.trim() && (w.length ? w.every(x => piano(l).includes(x)) : !/^https?:/.test(l)))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([l]) => l);
}
// Indirizzi nuovi, cercati con Google Maps quando ci si ferma un attimo mentre si scrive.
const trovati = new Map(); // ricerche già fatte
let cerco = 0;
const PICCOLE = /^(a|al|alla|da|dal|dalla|di|del|della|dei|e|il|la|lo|le|i|in|san?)$/;
const maiuscole = s => (/[A-Z]/.test(s) ? s : s.split(/\s+/).map((w, i) => (i && PICCOLE.test(w) && !/^san/.test(w) ? w : cap(w))).join(' '));
/** Google dà l'indirizzo e non sempre il nome del posto: se manca, si mette davanti quello scritto. */
const conNome = (q, p) => {
  const a = p.a.replace(/, Italia$/, '');
  const c = piano(a);
  const manca = piano(q).split(/[^a-z0-9]+/).some(w => w.length > 2 && !c.includes(w));
  return p.n && manca ? `${maiuscole(q)}, ${a}` : a;
};
function suggerisci(scrive) {
  const q = $('g-l').value.trim();
  const miei = luoghi(q);
  const riga = x => `<button type="button" data-luogo="${esc(x)}">${esc(x)}</button>`;
  const mostra = nuovi => {
    const l = Array.isArray(nuovi) ? nuovi.filter(x => x != q && !miei.includes(x)) : [];
    $('g-ls').innerHTML = miei.map(riga).join('') + (typeof nuovi == 'string' ? `<p role="status">${nuovi}</p>` : l.length ? `<p>Da Google Maps</p>${l.map(riga).join('')}` : '');
    $('g-ls').hidden = !$('g-ls').innerHTML;
  };
  clearTimeout(cerco);
  if (!scrive || q.length < 4 || /^https?:|^www\./i.test(q) || !cercaLuoghi()) return mostra();
  const k = piano(q);
  if (trovati.has(k)) return mostra(trovati.get(k));
  mostra();
  const qui = () => $('g-l')?.value.trim() == q && document.activeElement?.id == 'g-l';
  cerco = setTimeout(async () => {
    if (!qui()) return;
    mostra('Cerco su Google Maps…');
    let l;
    try {
      l = [...new Set((await luogo(q)).map(p => conNome(q, p)))];
      trovati.set(k, l);
    } catch {
      l = 'Ricerca non riuscita: puoi scrivere l’indirizzo a mano.';
    }
    if (qui()) mostra(l.length || miei.length ? l : 'Nessun indirizzo trovato: va bene anche quello che hai scritto.');
  }, 700);
}

function fEv(e, serie) {
  const E = e ? { l: '', n: '', a: '', b: '', r: '', p: 0, ...e } : { t: '', d: cur, a: '09:00', b: '10:00', l: '', n: '', r: '', p: 30, k: 'l' };
  let k = E.k;
  const fisso = !!e?.sid; // ripetizione decisa in Google
  const PP = Object.entries(PRO).map(([v, n]) => [v, n]);
  if (!(E.p in PRO)) PP.push([E.p, pro(E.p)]);
  const id = serie ? e.sid : e?.id;
  const S = serie ? serieDi(id) : { d: E.d, f: E.fino };
  const F = S.f || '';
  const vecchio = linked() && meta.v < 3; // lo script Google installato non conosce la data di fine
  const tutta = serie || (e?.mio && e.r); // «Elimina» toglie anche i giorni passati
  // nome di un'etichetta: nuova, oppure da cambiare
  const nome = (titolo, v) => {
    $('g-e').hidden = !titolo;
    $('g-er').hidden = !!titolo || !MIE.includes(k);
    $('g-et').textContent = titolo || '';
    $('g-en').value = v || '';
    if (titolo) $('g-en').focus();
  };
  // spostando l'inizio, la fine segue: la durata resta quella
  let giorni = E.d2 ? Math.round((day(E.d2) - day(E.d)) / 864e5) : 0;
  let durata = 60;
  const misura = () => {
    const m = giorni * 1440 + mins($('g-b').value) - mins($('g-a').value);
    if (m > 0) durata = m;
  };
  open(
    e ? (serie ? 'Modifica tutta la serie' : fisso ? 'Modifica solo questo' : 'Modifica impegno') : 'Nuovo impegno',
    `<label>Titolo<input id="g-t" maxlength="200" autocomplete="off" value="${esc(E.t)}"></label>${chipK(k, true)}<div id="g-e" hidden><label><span id="g-et"></span><input id="g-en" maxlength="30" autocomplete="off"></label></div><button type="button" class="lk" id="g-er" data-rin="1" style="margin:0;justify-self:start" hidden>Cambia nome all’etichetta</button><label>Luogo<input id="g-l" maxlength="300" autocomplete="off" placeholder="Indirizzo, aula o link" value="${esc(E.l)}"></label><div id="g-ls" class="ls" role="group" aria-label="Luoghi già usati" hidden></div>
    <div class="two" style="align-items:end">${serie ? '<span class="dim">Vale per tutte le date</span>' : `<label>Data<input id="g-da" type="date" value="${E.d}"></label>`}<label class="sw" ${serie ? 'hidden' : ''}><input type="checkbox" id="g-w" ${E.a ? '' : 'checked'}>Tutto il giorno</label></div>
    <div class="two" id="g-h" ${E.a ? '' : 'hidden'}><label>Inizio<input id="g-a" type="time" value="${E.a || '09:00'}"></label><label>Fine<input id="g-b" type="time" value="${E.b || '10:00'}"></label></div>
    ${E.d2 && !serie ? `<p class="dim" style="font-size:14px">Dura fino a ${long(E.d2).toLowerCase()}. Se cambi la data, si sposta tutto.</p>` : ''}
    <div class="two">${fisso ? '' : `<label>Ripetizione<select id="g-r">${opts(Object.entries(REP), E.r)}</select></label>`}<label>Promemoria<select id="g-p">${opts(PP, E.p)}</select></label></div>
    <div id="g-u" ${serie || (!fisso && E.r) ? '' : 'hidden'}>${vecchio ? '<div class="box">Per scegliere fino a quando si ripete, aggiorna prima lo script Google.<br><button type="button" class="lk" data-script="1" style="margin:0">Aggiorna lo script</button></div>' : `<label>Ripeti fino al (facoltativo)<input id="g-f" type="date" value="${F}"></label><p class="dim" style="font-size:14px;padding-top:4px">${S.n ? 'Ora finisce dopo un certo numero di volte. Se scegli una data, vale quella.' : 'L’ultimo giorno è incluso. Vuoto: si ripete senza fine.'}${serie ? ' Se lo anticipi, gli impegni precedenti restano.' : ''}</p>`}</div>
    <label>Dettagli<textarea id="g-n" rows="2" maxlength="2000">${esc(E.n)}</textarea></label>${errBox}${tutta ? `<p class="box" id="g-c" role="alert" hidden>Elimini <b>tutta la serie, anche gli impegni passati</b>.${vecchio ? '' : ' Per interromperla e tenere quelli passati, scegli invece una data in «Ripeti fino al» e salva.'}</p>` : ''}<div class="act">${e ? `<button type="button" data-del="1" class="over">${tutta ? 'Elimina la serie' : 'Elimina'}</button>` : ''}<button class="ok">Salva</button></div>`,
    {
      input: t => {
        if (t.id == 'g-l') suggerisci(true);
        if (t.id == 'g-r') $('g-u').hidden = !t.value;
        if (t.id == 'g-w') $('g-h').hidden = t.checked;
        if (t.id == 'g-b' && t.value && $('g-a').value) misura();
        if (t.id == 'g-a' && t.value && !(E.d2 && serie)) {
          let m = mins(t.value) + durata;
          if (E.d2) giorni = Math.floor(m / 1440);
          m = E.d2 ? m % 1440 : Math.min(1439, m);
          $('g-b').value = p2((m / 60) | 0) + ':' + p2(m % 60);
        }
      },
      click: (D, b) => {
        if (D.cat) {
          k = D.cat;
          press(b);
          nome(k == '+' && 'Nome della nuova etichetta');
        } else if (D.rin) nome('Nome dell’etichetta (vuoto per toglierla)', kats()[k]);
        else if (D.luogo) {
          $('g-l').value = D.luogo;
          $('g-ls').hidden = true;
          clearTimeout(cerco);
        } else if (D.script) document.dispatchEvent(new Event('script'));
        else if (D.del) {
          if (tutta && $('g-c').hidden) {
            $('g-c').hidden = false;
            b.textContent = 'Sì, elimina tutto';
            $('dlg').scrollTop = $('dlg').scrollHeight;
          } else send({ op: 'del', id }, tutta ? 'Serie eliminata' : 'Impegno eliminato');
        }
      },
      submit: () => {
        const w = $('g-w').checked;
        const et = $('g-e').hidden ? null : $('g-en').value.trim();
        const K = kats();
        if (k == '+' && !et) return bad('Scrivi il nome dell’etichetta.', 'g-en');
        const doppia = et && Object.keys(K).find(c => c != k && K[c].toLowerCase() == et.toLowerCase());
        if (doppia && k != '+') return bad('Esiste già un’etichetta con questo nome.', 'g-en');
        const kn = k != '+' ? (et === '' ? 'p' : k) : doppia || MIE.find(c => !K[c]);
        const n = { t: $('g-t').value.trim(), l: $('g-l').value.trim(), n: $('g-n').value.trim(), p: +$('g-p').value, k: kn, d: serie ? E.d : $('g-da').value, a: w ? '' : $('g-a').value, b: w ? '' : $('g-b').value };
        if (!fisso) n.r = $('g-r').value;
        if (!n.t) return bad('Scrivi un titolo.', 'g-t');
        if (!n.d) return bad('Scegli una data.', 'g-da');
        if (!w && !(n.a && n.b && (n.a < n.b || E.d2))) return bad('L’ora di fine deve venire dopo quella di inizio.', 'g-b');
        const u = $('g-f') && (serie || n.r) ? $('g-f').value : F;
        if (u && u != F && u < (serie ? S.d || '' : n.d)) return bad(`La data di fine non può venire prima dell’inizio${serie ? `, ${long(S.d).toLowerCase()} ${S.d.slice(0, 4)}` : ''}.`, 'g-f');
        if (E.d2 && giorni) n.d2 = add(n.d, giorni);
        if (et != null && !doppia) {
          const { key, u: _, s: _s, del, ...m } = get('cfg:etichette') || {};
          put({ 'cfg:etichette': { ...m, [k == '+' ? kn : k]: et } });
        }
        if (!e) {
          if (!n.r) delete n.r;
          else if (u) n.fino = u;
          calOp({ op: 'new', id: newId() + newId(), ev: n });
        } else {
          // si inviano solo i campi cambiati, per non toccare il resto
          const ev = {};
          for (const f of ['t', 'l', 'n', 'p']) if (n[f] != String(E[f]).trim()) ev[f] = n[f];
          if (n.k != e.K) ev.k = n.k;
          if (!fisso && n.r != E.r) ev.r = n.r;
          if (u != F || (ev.r && u)) ev.fino = u;
          if (n.d != E.d || n.a != E.a || n.b != E.b) Object.assign(ev, serie ? { a: n.a, b: n.b } : { d: n.d, a: n.a, b: n.b, ...(n.d2 ? { d2: n.d2 } : {}) });
          if (!Object.keys(ev).length) {
            shut();
            return redraw();
          }
          calOp({ op: 'patch', id, serie: serie ? 1 : 0, tipo: !n.a != !E.a ? 1 : 0, ev });
        }
        if (!serie) cur = n.d;
        shut();
        redraw();
        const c = hit({ ...n, id: id || '' }, n.d).filter(x => x.t != n.t || x.a != n.a);
        toast(c.length ? `Salvato. Si sovrappone a ${c[0].t}` : e ? 'Impegno modificato' : 'Impegno aggiunto');
      }
    },
    'g-t'
  );
  misura();
  nome();
}

// i suggerimenti compaiono toccando «Luogo» e spariscono passando a un altro campo
$('dlg').addEventListener('focusin', e => {
  if (!$('g-ls')) return;
  if (e.target.id == 'g-l') suggerisci();
  else if (!e.target.closest('#g-ls')) $('g-ls').hidden = true;
});

const st = x => x.replace(/[-:]/g, '');
const regola = e => `FREQ=${e.r == 'd' ? 'DAILY' : 'WEEKLY'}${e.fino ? ';UNTIL=' + (e.a ? st(new Date(+day(e.fino) + 864e5 - 1000).toISOString().slice(0, 19)) + 'Z' : st(e.fino)) : ''}`;
const gcal = e =>
  'https://calendar.google.com/calendar/render?' +
  new URLSearchParams({ action: 'TEMPLATE', text: e.t, dates: e.a ? `${st(e.d)}T${st(e.a)}00/${st(e.d2 || e.d)}T${st(e.b)}00` : `${st(e.d)}/${st(add(e.d2 || e.d, 1))}`, ctz: 'Europe/Rome', location: e.l || '', details: e.n || '', ...(e.r ? { recur: 'RRULE:' + regola(e) } : {}) });
const RO = { cal: 'Arriva da un altro calendario: qui lo vedi soltanto.', auto: 'È stato creato da Google in automatico: qui lo vedi soltanto.', inv: 'Ha degli invitati: per avvisarli dei cambiamenti, modificalo in Google Calendar.' };
const ext = (u, t) => `<a target="_blank" rel="noopener noreferrer" href="${esc(u)}">${t}</a>`;

const ripete = e => {
  if (!e.r && !e.sid) return '';
  const s = e.r ? { r: e.r, f: e.fino } : serieDi(e.sid);
  return `<br><span class="dim">${s.r ? REP[s.r] : 'Si ripete'}${s.f ? `, ultimo giorno ${fmt(s.f, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</span>`;
};

function info(e, k) {
  const web = /^https:\/\//.test(e.l || '');
  const g = /^https:\/\/(www|calendar)\.google\.com\//.test(e.h || '') ? e.h : '';
  const meet = /^https:\/\/meet\.google\.com\//.test(e.m || '') ? e.m : '';
  open(
    e.t,
    `<div><b>${long(k)}</b><br>${e.a ? `${e.a} – ${e.b}` : 'Tutto il giorno'}${e.d2 ? `<br><span class="dim">Dal ${fmt(e.d, { day: 'numeric', month: 'long' })} al ${fmt(e.d2, { day: 'numeric', month: 'long' })}</span>` : ''}<br>${e.K ? sq(e.k) + esc(kats()[e.k]) : ''}${ripete(e)}</div>
    ${e.K ? '' : `<div>${chipK(e.k)}<p class="dim" style="font-size:14px;padding-top:6px">Categoria scelta in base al titolo. Se la cambi, vale per tutti gli impegni con questo titolo.</p></div>`}
    ${e.l ? `<div>${esc(e.l)}<br>${ext(web ? e.l : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(e.l), web ? 'Apri il link' : 'Apri in Google Maps')}</div>` : ''}${meet ? `<div>${ext(meet, 'Entra in Google Meet')}</div>` : ''}${e.n ? `<div class="dim" style="white-space:pre-line;overflow-wrap:anywhere">${esc(e.n)}</div>` : ''}${+e.p ? `<div class="dim">Promemoria: ${pro(e.p)}</div>` : ''}
    ${e.ro ? `<p class="box">${e.cal ? `<b>${esc(e.cal)}</b><br>` : ''}${RO[e.ro]}</p>` : ''}
    ${g ? `<div>${ext(g, 'Apri in Google Calendar')}</div>` : linked() ? '' : `<div class="box"><b>Portalo sul tuo calendario</b><div class="act" style="flex-wrap:wrap;margin-top:6px"><a class="lb" target="_blank" rel="noopener noreferrer" href="${esc(gcal(e))}">Apri in Google Calendar</a><button type="button" class="lb" data-ics="1">File per Outlook</button></div></div>`}
    ${e.ro ? '' : e.sid ? '<div class="two"><button type="button" class="ok" data-med="1">Modifica solo questo</button><button type="button" class="ok" data-med="2">Modifica la serie</button></div>' : '<button type="button" class="ok" data-med="1">Modifica</button>'}`,
    {
      click: (D, b) => {
        if (D.cat) {
          put({ [tk(e.t)]: { k: D.cat } });
          press(b);
          redraw();
        } else if (D.med) fEv(evs.find(x => x.id == e.id) || e, D.med == 2);
        else if (D.ics) saveFile('impegno.ics', new Blob([ics(e)], { type: 'text/calendar' }));
      }
    }
  );
}

// file .ics (RFC 5545), leggibile da Outlook e Google Calendar
export function ics(e) {
  const x = s => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const enc = new TextEncoder();
  const fold = l => {
    let o = '';
    let n = 0;
    for (const c of l) {
      const b = enc.encode(c).length;
      if (n + b > 74) {
        o += '\r\n ';
        n = 1;
      }
      o += c;
      n += b;
    }
    return o;
  };
  const zone = (n, a, b, s, m, h) => [`BEGIN:${n}`, 'TZOFFSETFROM:' + a, 'TZOFFSETTO:' + b, 'TZNAME:' + s, `DTSTART:1970${h}`, `RRULE:FREQ=YEARLY;BYMONTH=${m};BYDAY=-1SU`, `END:${n}`];
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Produttivita//IT', 'METHOD:PUBLISH', 'BEGIN:VTIMEZONE', 'TZID:Europe/Rome',
    ...zone('DAYLIGHT', '+0100', '+0200', 'CEST', 3, '0329T020000'), ...zone('STANDARD', '+0200', '+0100', 'CET', 10, '1025T030000'), 'END:VTIMEZONE',
    'BEGIN:VEVENT', `UID:${e.id}@produttivita`, 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d+/g, ''),
    ...(e.a ? [`DTSTART;TZID=Europe/Rome:${st(e.d)}T${st(e.a)}00`, `DTEND;TZID=Europe/Rome:${st(e.d2 || e.d)}T${st(e.b)}00`] : [`DTSTART;VALUE=DATE:${st(e.d)}`, `DTEND;VALUE=DATE:${st(add(e.d2 || e.d, 1))}`]),
    'SUMMARY:' + x(e.t), 'CATEGORIES:' + x(kats()[e.k]), ...(e.l ? ['LOCATION:' + x(e.l)] : []), ...(e.n ? ['DESCRIPTION:' + x(e.n)] : []), ...(e.r ? ['RRULE:' + regola(e)] : []),
    ...(+e.p ? ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + x(e.t), `TRIGGER:-PT${e.p}M`, 'END:VALARM'] : []), 'END:VEVENT', 'END:VCALENDAR'];
  return L.map(fold).join('\r\n') + '\r\n';
}

// ---- comandi ----
export const nuovo = () => (sec == 'check' ? fItem() : fEv());
$('two').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  const D = b.dataset;
  const again = a => $('two').querySelector(`[data-${a}="${D[a]}"]`)?.focus();
  if (D.go) {
    cur = add(cur, +D.go);
    draw();
    again('go');
  } else if (D.vis) {
    vis = D.vis;
    draw(1);
    $('two').querySelector('.mb[aria-current]').focus();
  } else if (D.per) {
    cur = addM(cur, +D.per);
    draw();
    again('per');
  } else if (D.dd) {
    cur = D.dd;
    vis = 'day';
    draw(1);
    $('two').querySelector('.bk').focus();
  } else if (D.day) {
    cur = D.day;
    draw();
    again('day');
  } else if (D.new) nuovo();
  else if (D.ed) fItem(get(D.ed));
  else if (D.ev) {
    const k = D.on || cur;
    info(at(k).find(x => x.id == D.ev), k);
  }
};
$('two').onchange = e => {
  const I = e.target.id;
  if (I == 's-m' || I == 's-y') {
    cur = addM(cur, ($('s-y').value - cur.slice(0, 4)) * 12 + ($('s-m').value - cur.slice(5, 7)));
    draw();
    return $(I).focus();
  }
  const c = e.target.dataset.ck;
  if (!c) return;
  const i = get(c);
  const ch = { [`done:${cur}|${c.slice(5)}`]: e.target.checked ? { v: 1 } : null };
  if (i.on && i.on < cur) ch[c] = { ...i, on: cur }; // spuntata in ritardo: passa a oggi
  put(ch);
  draw();
  $('two').querySelector(`[data-ck="${c}"]`)?.focus();
};

// Telefono, vista mese: un gesto verso l'alto passa al mese dopo, uno verso il basso a quello prima.
let dito = null;
let trascinato = 0;
let attesa = 0;
const griglia = () => $('two').querySelector('.mg');
const calmo = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
$('two').addEventListener('pointerdown', e => {
  dito = e.isPrimary && e.pointerType != 'mouse' && tel() && $('two').classList.contains('mese') && !e.target.closest('select') ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), via: false } : null;
});
$('two').addEventListener('pointermove', e => {
  if (!dito || e.pointerId != dito.id) return;
  const dy = e.clientY - dito.y;
  if (!dito.via && Math.hypot(e.clientX - dito.x, dy) > 10) {
    dito.via = true;
    $('two').setPointerCapture(dito.id);
  }
  if (dito.via && !calmo()) griglia().style.transform = `translateY(${Math.max(-60, Math.min(60, dy / 3))}px)`;
});
const lascia = e => {
  if (!dito || e.pointerId != dito.id) return;
  const { x, y, t, via } = dito;
  dito = null;
  if (!via) {
    // subito dopo uno scorrimento il browser a volte ignora il primo tocco: in quel caso lo si completa qui
    const b = e.type == 'pointerup' && Date.now() - t < 500 && e.target.closest?.('button');
    if (b) attesa = setTimeout(() => {
      if (b.isConnected) b.click();
      trascinato = Date.now();
    }, 80);
    return;
  }
  trascinato = Date.now();
  griglia().style.transform = '';
  const dy = e.clientY - y;
  if (e.type == 'pointercancel' || Math.abs(dy) < 45 || Math.abs(dy) < Math.abs(e.clientX - x)) return;
  const n = dy < 0 ? 1 : -1;
  cur = addM(cur, n);
  draw(1);
  if (!calmo()) griglia().animate([{ transform: `translateY(${n * 90}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'ease-out' });
};
$('two').addEventListener('pointerup', lascia);
$('two').addEventListener('pointercancel', lascia);
// dopo uno scorrimento il dito che si alza non deve aprire un giorno
$('two').addEventListener('click', e => {
  clearTimeout(attesa);
  if (Date.now() - trascinato < 350) e.stopImmediatePropagation();
}, true);

let nt = 0;
let waiting = null;
export const flush = () => {
  clearTimeout(nt);
  if (waiting) put(waiting);
  waiting = null;
};
$('two').oninput = e => {
  if (e.target.id != 'nt') return;
  const t = e.target.value;
  waiting = { ['note:' + cur]: t.trim() ? { t } : null };
  clearTimeout(nt);
  nt = setTimeout(flush, 800);
};
$('two').addEventListener('focusout', e => e.target.id == 'nt' && flush());
$('two').onsubmit = e => {
  e.preventDefault();
  const t = $('q-t').value.trim();
  if (!t) return $('q-t').focus();
  put({ ['item:' + newId()]: { t, on: cur, o: Date.now() } });
  draw();
  $('q-t').focus();
};
