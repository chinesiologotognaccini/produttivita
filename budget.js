// Sezione Budget. Movimenti: { d: data, c: categoria, a: importo (lordo per il lavoro),
// r: tassa in %, t: descrizione, x: straordinaria, y: anno a cui si riferisce una tassa, ric: uscita ricorrente }
import { get, list, put, seed, newId } from './store.js';
import { $, esc, p2, cap, M, tel, now, last, addM, fmt, opts, toast, open, shut, bad, errBox, redraw, saveFile } from './ui.js';

// I nomi si possono cambiare con il record cfg:nomi, che sta nei dati e non nel programma.
const BASE = ['Corsi e lavoro', 'Sponsorizzazioni/social', 'Ricreativo', 'Varie', 'Tasse', 'Investimenti', 'Lavoro principale', 'Ricerca', 'Altri lavori', 'Altro', 'Alimenti e bevande', 'Vestiario', 'Altro e abbonamenti', 'Viaggi', 'Personal training/consulenze', 'Libri', 'Salute e visite'];
let C = BASE;
const OUT = [0, 15, 1, 2, 10, 11, 16, 13, 12, 4, 5];
const INC = [6, 7, 8, 14, 9];
const ALL = [0, 15, 1, 2, 10, 11, 16, 13, 12, 3, 4, 5, ...INC];
const LIMC = [0, 15, 1, 2, 10, 11, 16, 13, 12, 3, 4, 5];
const RATE = [23.2, 0];
const EVERY = { 1: 'Ogni mese', 2: 'Ogni 2 mesi', 3: 'Ogni 3 mesi', 6: 'Ogni 6 mesi', 12: 'Ogni anno' };

let view = 'mese';
export const vista = v => (v ? (view = v) : view);
let yr = +now().slice(0, 4);
let mon = +now().slice(5, 7) - 1;
let q = '';
let fc = '';
let fm = String(mon);
/** Cambio di giorno: chi guardava il mese in corso passa a quello nuovo, chi ne guardava un altro ci resta. */
export const oggi = ieri => {
  if (yr != +ieri.slice(0, 4) || (view != 'anno' && mon != +ieri.slice(5, 7) - 1)) return;
  const [y, m] = now().split('-').map(Number);
  if (fm == String(mon)) fm = String(m - 1);
  yr = y;
  mon = m - 1;
};
const pref = () => get('cfg:conta') || { x: true, i: false };

const nf = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
const eur = (v, s) => (v < -0.004 ? '−' : s && v > 0.004 ? '+' : '') + nf.format(Math.abs(v)) + ' €';
const sg = v => (v < -0.004 ? '−' : '') + nf.format(Math.abs(v));
const pct = v => String(v).replace('.', ',') + '%';
const txt = v => (v == null ? '' : String(v).replace('.', ','));
const r2 = v => Math.round(v * 100) / 100;
const num = s => {
  s = String(s).trim().replace(/[\s€]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^\d+(\.\d+)?$/.test(s) ? r2(+s) : NaN;
};
const sum = (l, f) => l.reduce((s, t) => s + f(t), 0);

// ---- calcoli ----
let tx = [];
const Y = t => +t.d.slice(0, 4);
const mo = t => +t.d.slice(5, 7) - 1;
const isIn = t => INC.includes(t.c);
/** A quale anno si riferisce una tassa, rispetto all'anno in cui è stata pagata. */
const rif = t => (t.c != 4 || !t.y ? '' : t.y == Y(t) - 1 ? 'anno precedente' : t.y == Y(t) ? 'anno in corso' : '');
/** Descrizione da mostrare: nelle tasse l'anno finale diventa «anno precedente» o «anno in corso». */
const nome = t => {
  const r = rif(t);
  if (!r) return t.t || '';
  if (!t.t) return t.y == Y(t) ? 'Acconto anno in corso' : 'Tasse anno precedente';
  return t.t.endsWith(' ' + t.y) ? t.t.slice(0, -4) + r : t.t;
};
const net = t => t.a * (1 - (t.r || 0) / 100);
const ok = t => pref().x || !t.x;
const ofY = y => tx.filter(t => Y(t) == y);
const ofM = (m, y = yr) => tx.filter(t => Y(t) == y && mo(t) == m);
function stat(l) {
  l = l.filter(ok);
  const e = sum(l.filter(isIn), net);
  // le tasse pagate restano fuori: le entrate sono già contate al netto della percentuale trattenuta
  const u = sum(l.filter(t => !isIn(t) && t.c != 5 && t.c != 4), net);
  const s = sum(l.filter(t => t.c == 4), net);
  const i = sum(l.filter(t => t.c == 5), net);
  const v = pref().i ? u + i : u;
  return { e, u: v, i, s, b: e - v };
}
/** Bilanci mensili di un anno: dai movimenti, altrimenti dai totali caricati a parte. */
function months(y) {
  if (ofY(y).length) return M.map((_, m) => stat(ofM(m, y)).b);
  return get('cfg:bil-' + y)?.v || null;
}
const lk = (y, m) => `lim:${y}-${p2(m + 1)}`;
/** Limiti di un mese: se non indicati, valgono quelli dell'ultimo mese in cui sono stati scritti. */
function limits(y, m) {
  const k = lk(y, m);
  const l = list('lim').filter(r => r.key <= k).sort((a, b) => (a.key < b.key ? 1 : -1))[0];
  return l ? l.v : [];
}
function goals(y) {
  const l = list('goal').filter(r => +r.key.slice(5) <= y).sort((a, b) => (a.key < b.key ? 1 : -1))[0];
  return l || {};
}

// ---- tasse: regime forfettario e gestione separata INPS ----
const DEF = { k: 78, c: 26.07, i: 5 };
function tasse(y) {
  const cfg = get('tax:' + y) || {};
  const before = Object.keys(get('tax:' + (y - 1)) || {}).length || ofY(y - 1).some(t => isIn(t) && t.r > 0);
  const P = before ? tasse(y - 1) : null;
  // versamenti già fatti nell'anno: indicati a mano, oppure dedotti dalla stima dell'anno prima
  const auto = P ? { inps: r2(P.ac * 2), imp: P.imp, ver: r2(P.con - P.w.inps + P.ac * 2) } : { inps: 0, imp: 0, ver: 0 };
  const w = { k: cfg.k ?? P?.w.k ?? DEF.k, c: cfg.c ?? P?.w.c ?? DEF.c, i: cfg.i ?? P?.w.i ?? DEF.i, inps: cfg.inps ?? auto.inps, imp: cfg.imp ?? auto.imp, ver: cfg.ver ?? auto.ver };
  const T = tx.filter(t => t.c == 4 && Math.abs(Y(t) - y) < 2);
  const g = {};
  ofY(y).filter(t => isIn(t) && t.r > 0).forEach(t => (g[t.r] = (g[t.r] || 0) + t.a));
  const d = Object.entries(g).map(([k, v]) => [+k, v, (v * k) / 100]).sort((a, b) => a[0] - b[0]);
  const lor = sum(d, x => x[1]);
  const red = (lor * w.k) / 100;
  const con = r2((red * w.c) / 100);
  const imp = r2((Math.max(0, red - w.ver) * w.i) / 100);
  const ac = r2(con * 0.4);
  const ai = r2(imp / 2);
  const v = [
    ['Saldo contributi INPS, anno in corso', r2(con - w.inps), 0],
    ['Saldo imposta, anno in corso', r2(imp - w.imp), 0],
    ['Acconti contributi INPS, anno prossimo', ac, ac],
    ['Acconti imposta, anno prossimo', ai, r2(imp - ai)]
  ];
  const l = sum(v, x => x[1]);
  const n = sum(v, x => x[2]);
  return {
    cfg, auto, w, d, lor, red, con, imp, ac, v, l, n,
    p: sum(T.filter(t => t.y == y - 1), net),
    now: sum(T.filter(t => t.y == y && Y(t) == y), net),
    no: sum(T.filter(t => !t.y && Y(t) == y), net),
    acc: sum(d, x => x[2]),
    f: Math.max(0, l + n)
  };
}

// ---- uscite ricorrenti ----
const due = (r, i) => {
  const [y, m, d] = r.d.split('-').map(Number);
  const x = new Date(y, m - 1 + i * r.e, 1);
  return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(Math.min(d, last(x.getFullYear(), x.getMonth())))}`;
};
/** Date previste tra due giorni compresi. */
function dates(r, a, b) {
  const out = [];
  for (let i = 0; i < 1200; i++) {
    const d = due(r, i);
    if (d > b || (r.fine && d > r.fine)) break;
    if (d >= a) out.push(d);
  }
  return out;
}
const rk = (r, d) => `tx:ric-${r.key.slice(4)}-${d.slice(0, 7)}`;
/** Registra le uscite ricorrenti già scadute. La chiave è fissa: due dispositivi non creano doppioni. */
export function ricorrenti() {
  let n = 0;
  for (const r of list('ric')) {
    for (const d of dates(r, r.da, now())) {
      if (seed(rk(r, d), { d, c: r.c, a: r.a, r: 0, t: r.t, x: false, y: 0, ric: r.key }, +new Date(d + 'T00:00:00Z'))) n++;
    }
  }
  return n;
}
const inArrivo = (y, m) => {
  const a = `${y}-${p2(m + 1)}-01`;
  const b = `${y}-${p2(m + 1)}-${p2(last(y, m))}`;
  if (b <= now()) return [];
  return list('ric')
    .flatMap(r => dates(r, a > now() ? a : now(), b).filter(d => d > now() && d >= r.da).map(d => ({ r, d })))
    .sort((x, z) => (x.d < z.d ? -1 : 1));
};

// ---- pezzi di pagina ----
const bar = (v, max, o) =>
  `<div class="tr"><i class="${o ? 'o' : ''}" style="width:${max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : v > 0 ? 100 : 0}%"></i></div>`;
const mv = (t, full) => `<button class="mv" data-id="${t.key}"><span class="n">${+t.d.slice(8)}${full ? `<small>${M[mo(t)].slice(0, 3)}</small>` : ''}</span>
  <span>${nome(t) ? esc(nome(t)) : C[t.c]}${t.x ? '<span class="tag">straordinaria</span>' : ''}${t.ric ? '<span class="tag">ricorrente</span>' : ''}${nome(t) ? `<small>${C[t.c]}</small>` : ''}${t.r ? `<small>lordo ${eur(t.a)}, tassa ${pct(t.r)}</small>` : ''}</span>
  <span class="n ${isIn(t) ? 'in' : ''}">${isIn(t) ? eur(net(t), 1) : eur(-t.a)}</span></button>`;
const sort = l => [...l].sort((a, b) => (a.d == b.d ? b.u - a.u : a.d < b.d ? 1 : -1));
const row = (n, v, sub, c = '') =>
  `<div class="bg"><div><span>${n}</span><b class="n">${eur(v)}</b></div><small class="${c}">${sub}</small></div>`;
// telefono: nella vista Anno i riquadri si aprono con un tocco
const OP = new Set();
const fold = (k, t, v, h, pc) =>
  tel()
    ? `<details data-f="${k}" ${OP.has(k) ? 'open' : ''}><summary><h2>${t}</h2><b class="n">${v}</b></summary><div>${h}</div></details>`
    : pc;

function mese() {
  const l = ofM(mon).filter(ok);
  const sp = [0, 15, 1, 2, 10, 11, 16, 13, 12, 3]
    .map(c => [C[c], sum(l.filter(t => t.c == c), net), c])
    .filter(x => x[1] || x[2] != 3)
    .sort((a, b) => b[1] - a[1]);
  const b = limits(yr, mon)
    .map(([c, g]) => {
      const s = sum(l.filter(t => t.c == c), net);
      const o = s > g + 0.004;
      const note = o
        ? `${c == 5 ? 'Obiettivo superato di' : 'Limite superato di'} ${eur(s - g)}`
        : c == 5
          ? s < g ? `Mancano ${eur(g - s)} all’obiettivo` : 'Obiettivo raggiunto'
          : `Puoi spendere ancora ${eur(g - s)}`;
      return `<div class="bg"><div><span>${C[c]}</span><span class="n"><b>${eur(s)}</b> <span class="dim">su ${eur(g)}</span></span></div>${bar(s, g, o && c != 5)}<small class="${o && c != 5 ? 'over' : ''}">${note}</small></div>`;
    })
    .join('');
  const arr = inArrivo(yr, mon);
  const ric = list('ric').length;
  return `<div class="cols"><div><div class="hd"><h2>Limiti del mese</h2><button class="lk" data-do="limiti">Modifica</button></div>${b || '<p class="dim">Nessun limite per questo mese. Tocca Modifica per aggiungerne uno.</p>'}
  <div class="hd sp"><h2>Uscite per categoria</h2></div>${sp.map(([n, v]) => `<div class="cat"><span>${n}</span>${bar(v, sp[0][1])}<span class="n">${eur(v)}</span></div>`).join('')}</div>
  <div><div class="hd"><h2>Uscite ricorrenti</h2><button class="lk" data-do="ricorrenti">${ric ? 'Gestisci' : 'Aggiungi'}</button></div>
  ${arr.length
    ? `<p class="dim">In arrivo questo mese: <b class="n">${eur(sum(arr, x => x.r.a))}</b></p>${arr.map(x => `<button class="mv" data-ric="${x.r.key}"><span class="n">${+x.d.slice(8)}</span><span>${esc(x.r.t)}<small>${C[x.r.c]}</small></span><span class="n dim">${eur(-x.r.a)}</span></button>`).join('')}`
    : `<p class="dim">${ric ? 'Nessun’altra uscita in arrivo per questo mese.' : 'Abbonamenti e spese fisse: l’app li registra da sola nel giorno giusto.'}</p>`}
  <div class="hd sp"><h2>Ultimi movimenti</h2><button class="lk" data-do="tutti">Vedi tutti</button></div>${sort(l).slice(0, 8).map(t => mv(t)).join('') || '<p class="dim">Nessun movimento in questo mese.</p>'}</div></div>`;
}

function lista() {
  const s = q.toLowerCase();
  const l = sort(ofY(yr).filter(t => ok(t) && (fm === '' || mo(t) == fm) && (fc === '' || t.c == fc) && (!s || `${nome(t)} ${C[t.c]} ${nf.format(t.a)}`.toLowerCase().includes(s))));
  // stesse regole del bilancio, a meno che si guardi proprio quella categoria
  const via = [!pref().i && fc !== '5' && 5, fc !== '4' && 4].filter(c => c && l.some(t => t.c == c));
  const no = via.map(c => (c == 5 ? 'investimenti' : 'tasse pagate')).join(' e ');
  const saldo = sum(l.filter(t => !via.includes(t.c)), t => (isIn(t) ? net(t) : -t.a));
  return `<p class="dim" style="padding-bottom:6px">${l.length} ${l.length == 1 ? 'movimento' : 'movimenti'}, saldo ${eur(saldo, 1)}${no ? ` (senza ${no})` : ''}</p>${l.slice(0, 200).map(t => mv(t, fm === '' || !tel())).join('')}${l.length > 200 ? '<p class="dim" style="padding-top:12px">Sono mostrati i 200 più recenti. Usa i filtri per vedere gli altri.</p>' : ''}`;
}

function box() {
  const a = tasse(yr);
  const h = `${row('Anno precedente, pagate', a.cfg.p ?? a.p, a.cfg.p != null ? 'Inserito a mano' : 'Tasse riferite all’anno precedente')}
  ${a.no > 0 ? row('Bolli e altri acconti da verificare', a.no, 'Quando sai l’anno, aprili in Movimenti e indicalo') : ''}
  ${row('Acconto anno in corso, pagato', a.now, 'Tasse riferite all’anno in corso')}
  ${row('Previsione anno prossimo', a.cfg.f ?? a.f, a.cfg.f != null ? 'Inserito a mano' : `Stima su ${eur(a.lor)} lordi tassati`)}
  <table><thead><tr><th>Stima anno prossimo</th><th>Estate</th><th>Nov.</th></tr></thead><tbody>${a.v.map(x => `<tr><td>${x[0]}</td><td class="n">${sg(x[1])}</td><td class="n">${x[2] ? nf.format(x[2]) : '–'}</td></tr>`).join('')}</tbody><tfoot><tr><td>Totale</td><td class="n">${sg(a.l)}</td><td class="n">${nf.format(a.n)}</td></tr></tfoot></table>
  <p class="dim" style="font-size:14px;padding:8px 0">Reddito ${pct(a.w.k)} del lordo, contributi ${pct(a.w.c)}, imposta ${pct(a.w.i)}. Stima indicativa, da confermare con il commercialista.</p>
  ${row('Trattenuto con le tue percentuali', a.acc, a.d.map(x => `${pct(x[0])} su ${eur(x[1])} lordi`).join('<br>') || 'Nessuna entrata tassata')}`;
  const m = '<button class="lk" data-do="tasse">Modifica</button>';
  const nota = '<p class="dim" style="font-size:14px;padding-bottom:8px">Le tasse pagate non entrano nelle uscite né nel bilancio, perché le entrate sono già contate al netto.</p>';
  return fold('tax', 'Tasse', `${eur(a.cfg.f ?? a.f)} l’anno prossimo`, `<section id="tax"><div style="text-align:right">${m}</div>${nota}${h}</section>`, `<section id="tax"><div class="hd"><h2>Tasse</h2>${m}</div>${nota}${h}</section>`);
}

function anno() {
  const s = M.map((_, m) => stat(ofM(m)));
  const y = stat(ofY(yr));
  const P = months(yr - 1);
  const g = goals(yr);
  const one = (n, v, t) =>
    `<div class="bg"><div><span>${n}</span><span class="n"><b>${eur(v)}</b></span></div>${bar(v, t)}<small>${Math.round((v / t) * 100)}% di ${eur(t)}${v < t ? `, mancano ${eur(t - v)}` : ', raggiunto'}</small></div>`;
  const edit = '<button class="lk" data-do="obiettivi">Modifica</button>';
  const go = `<div class="go">${g.bil ? one('Bilancio', y.b, g.bil) : ''}${g.net ? one('Entrate nette', y.e, g.net) : ''}${g.bil || g.net ? '' : '<p class="dim">Nessun obiettivo. Tocca Modifica per aggiungerlo.</p>'}</div>`;
  const rie = `<table><thead><tr><th>Mese</th><th>Entrate</th><th>Uscite</th><th>Bilancio</th></tr></thead><tbody>${s.map((r, m) => `<tr><td><button data-m="${m}" aria-label="Apri ${M[m]}">${cap(M[m]).slice(0, 3)}</button></td><td class="n">${nf.format(r.e)}</td><td class="n">${nf.format(r.u)}</td><td class="n ${r.b < 0 ? 'over' : ''}">${sg(r.b)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Tot.</td><td class="n">${nf.format(y.e)}</td><td class="n">${nf.format(y.u)}</td><td class="n">${sg(y.b)}</td></tr></tfoot></table>`;
  const cf = (a, b) => `<td class="n">${sg(a)}</td><td class="n">${sg(b)}</td><td class="n ${b - a < -0.004 ? 'over' : 'up'}">${b - a > 0.004 ? '+' : ''}${sg(b - a)}</td>`;
  const con = P && `<table id="cmp"><thead><tr><th>Mese</th><th>${yr - 1}</th><th>${yr}</th><th>Differenza</th></tr></thead><tbody>${s.map((r, m) => `<tr><td>${cap(M[m]).slice(0, 3)}</td>${cf(P[m], r.b)}</tr>`).join('')}</tbody><tfoot><tr><td>Tot.</td>${cf(sum(P, v => v), y.b)}</tr></tfoot></table>`;
  const t2 = `Bilancio ${yr} e ${yr - 1} a confronto`;
  return `<div class="cols y"><div><div class="hd"><h2>Bilancio mese per mese</h2></div><div class="key"><span><i style="background:var(--main)"></i>${yr}</span>${P ? `<span><i style="background:var(--old)"></i>${yr - 1}</span>` : ''}</div><div id="ch"><svg role="img" aria-label="Bilancio mensile ${yr}${P ? ` e ${yr - 1}` : ''}"></svg><div id="tip" hidden></div></div>
  ${fold('go', 'Obiettivi ' + yr, g.bil ? `bilancio al ${Math.round((y.b / g.bil) * 100)}%` : '', `<div style="text-align:right">${edit}</div>${go}`, `<div class="hd sp"><h2>Obiettivi ${yr}</h2>${edit}</div>${go}`)}${box()}</div>
  <div>${fold('rie', 'Riepilogo', eur(y.b, 1), rie, `<div class="hd"><h2>Riepilogo</h2></div>${rie}`)}
  ${P ? fold('cmp', `${yr} e ${yr - 1} a confronto`, eur(y.b - sum(P, v => v), 1), con, `<div class="hd" style="margin-top:28px"><h2>${t2}</h2></div>${con}`) : ''}</div></div>`;
}

export function chart() {
  const sv = document.querySelector('#ch svg');
  if (!sv || !sv.clientWidth) return;
  const W = sv.clientWidth;
  const H = 270;
  const s = M.map((_, m) => stat(ofM(m)).b);
  const P = months(yr - 1);
  const all = [...s, ...(P || []), 0];
  const hi = Math.max(...all);
  const lo = Math.min(...all);
  const st = [100, 250, 500, 1000, 2000, 4000, 5000, 10000, 20000, 50000].find(x => (hi - lo) / x <= 5) || 100000;
  const T = Math.ceil(hi / st) * st || st;
  const B = Math.floor(lo / st) * st;
  const y = v => 12 + ((T - v) / (T - B)) * (H - 42);
  const L = 60;
  const cw = (W - L) / 12;
  const bw = Math.min(13, (cw - 5) / 2);
  let h = '';
  for (let v = B; v <= T; v += st)
    h += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(${v ? '--line' : '--dim'})"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="13" fill="var(--dim)">${v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('it-IT', { useGrouping: 'always' })}</text>`;
  const r = (x, v, c) => {
    const a = y(0);
    const b = y(v);
    const k = Math.min(3, Math.abs(a - b));
    const d = b < a ? 1 : -1;
    return `<path d="M${x} ${a}V${b + k * d}Q${x} ${b} ${x + k} ${b}H${x + bw - k}Q${x + bw} ${b} ${x + bw} ${b + k * d}V${a}Z" fill="${c}"/>`;
  };
  M.forEach((n, m) => {
    const x = L + cw * m;
    const c = x + cw / 2;
    h += (P ? r(c - bw - 1, s[m], 'var(--main)') + r(c + 1, P[m], 'var(--old)') : r(c - bw / 2, s[m], 'var(--main)')) +
      `<text x="${c}" y="${H - 6}" text-anchor="middle" font-size="13" fill="var(--dim)">${cw < 36 ? n[0].toUpperCase() : n.slice(0, 3)}</text><rect data-h="${m}" x="${x}" y="0" width="${cw}" height="${H}" fill="transparent"/>`;
  });
  sv.setAttribute('viewBox', `0 0 ${W} ${H}`);
  sv.innerHTML = h;
  sv.onpointermove = sv.onpointerdown = e => {
    const m = e.target.dataset?.h;
    const t = $('tip');
    if (m == null) return void (t.hidden = true);
    t.hidden = false;
    t.textContent = `${cap(M[m])}: ${eur(s[m], 1)}${P ? ` (${yr - 1}: ${eur(P[m], 1)})` : ''}`;
    t.style.left = Math.max(0, Math.min(W - t.offsetWidth, L + cw * m + cw / 2 - t.offsetWidth / 2)) + 'px';
  };
  sv.onpointerleave = () => ($('tip').hidden = true);
}

const TABS = [['mese', 'Mese'], ['movimenti', 'Movimenti'], ['anno', 'Anno']];
const years = () => {
  const c = +now().slice(0, 4);
  const l = tx.map(Y).concat(c, yr);
  const a = Math.min(...l);
  return Array.from({ length: Math.max(...l) + 1 - a + 1 }, (_, i) => a + i);
};
export function draw(top) {
  tx = list('tx');
  const nomi = get('cfg:nomi') || {};
  C = BASE.map((n, i) => (typeof nomi[i] == 'string' ? esc(nomi[i]) : n));
  $('tabs').innerHTML = TABS.map(([k, t]) => `<button data-v="${k}" ${k == view ? 'aria-current="page"' : ''}>${t}</button>`).join('');
  const y = view == 'anno';
  const s = stat(y ? ofY(yr) : ofM(mon));
  $('hero').hidden = view == 'movimenti';
  $('b-m').innerHTML = opts(M.map((m, i) => [i, cap(m)]), mon);
  $('b-m').hidden = y;
  $('b-y').innerHTML = opts(years().map(v => [v, v]), yr);
  $('prev').setAttribute('aria-label', y ? 'Anno precedente' : 'Mese precedente');
  $('next').setAttribute('aria-label', y ? 'Anno successivo' : 'Mese successivo');
  $('lbl').textContent = y ? `Bilancio ${yr}` : 'Bilancio del mese';
  $('big').textContent = eur(s.b, 1);
  $('io').innerHTML = `<span>Entrate nette <b class="n">${eur(s.e)}</b></span><span>Uscite <b class="n">${eur(s.u)}</b></span>${s.i ? `<span>${pref().i ? 'Di cui investiti' : 'Investiti a parte'} <b class="n">${eur(s.i)}</b></span>` : ''}${s.s ? `<span>Tasse pagate, a parte <b class="n">${eur(s.s)}</b></span>` : ''}`;
  $('xtra').checked = pref().x;
  $('inv').checked = pref().i;
  if (view == 'movimenti' && document.activeElement?.id == 'q' && !top) $('ls').innerHTML = lista();
  else
    $('main').innerHTML =
      view == 'mese'
        ? mese()
        : y
          ? anno()
          : `<div class="cols one"><div><div class="fl"><input id="q" type="search" placeholder="Cerca descrizione, categoria o importo" aria-label="Cerca" value="${esc(q)}"><select id="fm" aria-label="Mese">${opts([['', 'Tutto l’anno'], ...M.map((m, i) => [i, cap(m)])], fm)}</select><select id="fy" aria-label="Anno">${opts(years().map(v => [v, v]), yr)}</select><select id="fc" aria-label="Categoria">${opts([['', 'Tutte le categorie'], ...ALL.map(i => [i, i == 9 ? 'Altro (entrate)' : C[i]])], fc)}</select></div><div id="ls">${lista()}</div></div></div>`;
  if (top) $('scroll').scrollTop = 0;
  chart();
}

// ---- finestra del movimento ----
let ed = null;
const chip = (on, k, t, n) => `<button type="button" data-${n}="${k}" aria-pressed="${on}">${t}</button>`;
export function form(t) {
  const today = now();
  const here = `${yr}-${p2(mon + 1)}`;
  ed = t ? { ...t, k: isIn(t) ? 1 : 0 } : { c: null, r: 0, k: 0, a: null, t: '', x: false, d: today.startsWith(here) ? today : here + '-01' };
  ed.o = ed.r > 0 && !RATE.includes(ed.r);
  open(
    t ? 'Modifica movimento' : 'Nuovo movimento',
    `<div class="sg"><button type="button" data-k="0">Uscita</button><button type="button" data-k="1">Entrata</button></div>
    <label><span id="f-il">Importo in euro</span><input id="f-imp" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${txt(ed.a)}"></label>
    <div class="chips" id="f-c"></div><div id="f-tx"></div><div id="net" hidden></div>
    <div class="two"><label>Data<input id="f-d" type="date" value="${ed.d}"></label><label>Descrizione (facoltativa)<input id="f-t" maxlength="60" autocomplete="off" value="${esc(ed.t && nome(ed))}"></label></div>
    <label class="sw" id="f-xl"><input type="checkbox" id="f-x" ${ed.x ? 'checked' : ''}>Spesa straordinaria, da poter escludere dai conti</label>
    ${errBox}<div class="act">${t ? '<button type="button" data-del="1" class="over">Elimina</button>' : ''}<button class="ok">Salva</button></div>`,
    { submit: saveTx, input: inTx, click: clickTx },
    'f-imp'
  );
  chips();
}
const taxed = () => ed.k && ed.c != null && ed.c != 9;
function chips() {
  document.querySelectorAll('.sg button').forEach(e => e.setAttribute('aria-pressed', e.dataset.k == ed.k));
  $('f-c').innerHTML = (ed.k ? INC : ed.key && ed.c == 3 ? [...OUT, 3] : OUT).map(k => chip(k === ed.c, k, C[k], 'c')).join('');
  const head = t => `<p class="dim" style="font-size:14px;margin-bottom:4px">${t}</p>`;
  const a = +($('f-d').value || ed.d).slice(0, 4);
  $('f-tx').innerHTML =
    !ed.k && ed.c == 4
      ? `${head('Anno di riferimento')}<div class="chips">${chip(ed.y == a - 1, a - 1, 'Anno precedente', 'y')}${chip(ed.y == a, a, 'Acconto anno in corso', 'y')}${chip(!ed.y, 0, 'Non lo so', 'y')}</div>`
      : taxed()
        ? `${head('Tasse')}<div class="chips">${RATE.map(v => chip(!ed.o && ed.r == v, v, v ? pct(v) : 'Non tassato', 'r')).join('')}${chip(ed.o, 'x', 'Tassato a…', 'r')}</div>${ed.o ? `<label style="margin-top:10px">Percentuale di tassa<input id="f-r" inputmode="decimal" autocomplete="off" placeholder="per esempio 20" value="${ed.r ? txt(ed.r) : ''}"></label>` : ''}`
        : '';
  $('f-xl').hidden = !!ed.k;
  netto();
}
function netto() {
  const a = num($('f-imp').value);
  const w = taxed();
  const r = w ? ed.r : 0;
  $('f-il').textContent = w && (r || ed.o) ? 'Importo lordo in euro' : 'Importo in euro';
  $('net').hidden = !(w && (r || ed.o));
  $('net').textContent = a > 0 && r > 0 ? `Netto ${eur(a * (1 - r / 100))}, tasse ${eur((a * r) / 100)}` : 'Scrivi lordo e percentuale: il netto si calcola da solo.';
}
function inTx(t) {
  if (t.id == 'f-r') ed.r = num(t.value) || 0;
  if (t.id == 'f-imp' || t.id == 'f-r') netto();
  if (t.id == 'f-d' && ed.c == 4) chips();
}
function clickTx(D) {
  const again = s => $('dlg').querySelector(s)?.focus();
  if (D.k) {
    if (D.k != ed.k) {
      Object.assign(ed, { k: +D.k, c: null, r: +D.k ? RATE[0] : 0, o: false });
      chips();
    }
  } else if (D.c) {
    ed.c = +D.c;
    chips();
    again(`[data-c="${D.c}"]`);
  } else if (D.r) {
    ed.o = D.r == 'x';
    ed.r = ed.o ? 0 : +D.r;
    chips();
    again(ed.o ? '#f-r' : `[data-r="${D.r}"]`);
  } else if (D.y) {
    ed.y = +D.y;
    chips();
    again(`[data-y="${D.y}"]`);
  } else if (D.del) {
    const u = put({ [ed.key]: null });
    shut();
    redraw();
    toast('Movimento eliminato', u);
  }
}
const okDate = d => /^\d{4}-\d\d-\d\d$/.test(d) && d >= '2000' && d < '2100';
function saveTx() {
  const a = num($('f-imp').value);
  const d = $('f-d').value;
  if (!(a > 0)) return bad('Scrivi un importo maggiore di zero, per esempio 12,50.', 'f-imp');
  if (ed.c == null) return bad(ed.k ? 'Scegli da dove arriva l’entrata.' : 'Scegli una categoria.');
  if (taxed() && ed.o && !(ed.r > 0 && ed.r < 100)) return bad('Scrivi una percentuale tra 0 e 100, per esempio 20.', 'f-r');
  if (!okDate(d)) return bad('Scegli una data valida.', 'f-d');
  const n = { d, c: ed.c, a, r: taxed() ? ed.r : 0, t: $('f-t').value.trim(), x: !ed.k && $('f-x').checked, y: !ed.k && ed.c == 4 ? ed.y || 0 : 0, ...(ed.ric ? { ric: ed.ric } : {}) };
  const u = put({ [ed.key || 'tx:' + newId()]: n });
  yr = Y(n);
  mon = mo(n);
  if (view == 'movimenti' && fm !== '') fm = String(mon);
  const was = ed.key;
  shut();
  redraw();
  toast(was ? 'Movimento modificato' : 'Movimento aggiunto', u);
}

// ---- finestra delle uscite ricorrenti ----
function listaRic() {
  const l = list('ric').sort((a, b) => a.t.localeCompare(b.t));
  const att = l.filter(r => !r.fine || r.fine >= now());
  const m = sum(att, r => r.a / r.e);
  open(
    'Uscite ricorrenti',
    `${att.length ? `<p class="dim">In media <b class="n">${eur(m)}</b> al mese.</p>` : '<p class="dim">Aggiungi abbonamenti e spese fisse: l’app li registra da sola nel giorno giusto.</p>'}
    <div>${l.map(r => `<button type="button" class="mv" data-ric="${r.key}"><span>${esc(r.t)}<small>${EVERY[r.e]}, il giorno ${+r.d.slice(8)}. ${C[r.c]}${r.fine ? `. Fino al ${fmt(r.fine, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</small></span><span class="n">${eur(r.a)}</span></button>`).join('')}</div>
    <button type="button" class="ok" data-new="1">+ Uscita ricorrente</button>`,
    { click: D => (D.ric ? formRic(get(D.ric)) : D.new && formRic()) }
  );
}
function formRic(r) {
  ed = r ? { ...r } : { t: '', c: null, a: null, d: now(), e: 1, fine: '' };
  const cs = () => ($('f-c').innerHTML = OUT.map(k => chip(k === ed.c, k, C[k], 'c')).join(''));
  open(
    r ? 'Modifica uscita ricorrente' : 'Nuova uscita ricorrente',
    `<label>Nome<input id="r-t" maxlength="60" autocomplete="off" placeholder="Per esempio: palestra" value="${esc(ed.t)}"></label>
    <label>Importo in euro<input id="r-a" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${txt(ed.a)}"></label><div class="chips" id="f-c"></div>
    <div class="two"><label>${r ? 'Data di partenza' : 'Prima uscita'}<input id="r-d" type="date" value="${ed.d}"></label><label>Si ripete<select id="r-e">${opts(Object.entries(EVERY), ed.e)}</select></label></div>
    <label>Fino al (facoltativo)<input id="r-f" type="date" value="${ed.fine || ''}"></label>
    ${r ? '<p class="dim" style="font-size:14px">Le modifiche valgono da oggi in poi. Le uscite già registrate restano com’erano.</p>' : ''}
    ${errBox}<div class="act">${r ? '<button type="button" data-del="1" class="over">Elimina</button>' : ''}<button class="ok">Salva</button></div>`,
    {
      click: D => {
        if (D.c) {
          ed.c = +D.c;
          cs();
          $('dlg').querySelector(`[data-c="${D.c}"]`).focus();
        } else if (D.del) {
          const u = put({ [r.key]: null });
          shut();
          redraw();
          toast('Uscita ricorrente eliminata. I movimenti già registrati restano.', u);
        }
      },
      submit: () => {
        const t = $('r-t').value.trim();
        const a = num($('r-a').value);
        const d = $('r-d').value;
        const f = $('r-f').value;
        if (!t) return bad('Scrivi un nome, per esempio palestra.', 'r-t');
        if (!(a > 0)) return bad('Scrivi un importo maggiore di zero, per esempio 39,90.', 'r-a');
        if (ed.c == null) return bad('Scegli una categoria.');
        if (!okDate(d)) return bad('Scegli una data valida.', 'r-d');
        if (f && f < d) return bad('La data di fine deve venire dopo la prima uscita.', 'r-f');
        // «da»: da quale giorno registrare. In modifica non si riscrive il passato.
        const v = { t, a, c: ed.c, d, e: +$('r-e').value, fine: f, da: r ? (r.da > now() ? d : now()) : d };
        const id = r?.key || 'ric:' + newId();
        put({ [id]: v });
        const n = ricorrenti();
        shut();
        redraw();
        toast(r ? 'Uscita ricorrente modificata' : n ? `Salvata. ${n == 1 ? 'Registrata 1 uscita' : `Registrate ${n} uscite`} fino a oggi` : 'Uscita ricorrente salvata');
      }
    },
    'r-t'
  );
  cs();
}

// ---- finestre di limiti, obiettivi e tasse ----
let lim = [];
function formLim() {
  lim = limits(yr, mon).map(([c, v]) => [c, txt(v)]);
  const rows = () => {
    $('b-l').innerHTML =
      lim.map(([c, v], k) => `<div class="lr"><select id="s-${k}" data-l="${k}" aria-label="Categoria">${opts(LIMC.filter(x => x == c || !lim.some(y => y[0] == x)).map(x => [x, C[x]]), c)}</select><input id="b-${k}" data-l="${k}" inputmode="decimal" autocomplete="off" placeholder="euro" aria-label="Limite in euro per ${C[c]}" value="${esc(v)}"><button type="button" data-x="${k}" aria-label="Togli ${C[c]}">Togli</button></div>`).join('') ||
      '<p class="dim">Nessun limite per questo mese.</p>';
    $('b-add').hidden = lim.length >= LIMC.length;
  };
  open(
    `Limiti di ${M[mon]} ${yr}`,
    `<div id="b-l"></div><button type="button" id="b-add" data-add="1" class="lk" style="justify-self:start;margin:0">+ Aggiungi limite</button><label class="sw"><input type="checkbox" id="b-all" checked>Applica anche ai mesi successivi</label>${errBox}<div class="act"><button class="ok">Salva</button></div>`,
    {
      input: t => {
        if (!t.dataset.l) return;
        if (t.tagName == 'SELECT') {
          lim[t.dataset.l][0] = +t.value;
          rows();
          $(t.id).focus();
        } else lim[t.dataset.l][1] = t.value;
      },
      click: D => {
        if (D.x) {
          lim.splice(D.x, 1);
          rows();
          $('b-add').focus();
        } else if (D.add) {
          lim.push([LIMC.find(x => !lim.some(y => y[0] == x)), '']);
          rows();
          $('s-' + (lim.length - 1)).focus();
        }
      },
      submit: () => {
        const v = lim.map(x => num(x[1]));
        const i = v.findIndex(x => !(x > 0));
        if (i >= 0) return bad('Scrivi un limite maggiore di zero, per esempio 450 oppure 450,50.', 'b-' + i);
        const k = lk(yr, mon);
        const ch = {};
        if ($('b-all').checked) list('lim').forEach(r => r.key > k && (ch[r.key] = null));
        else {
          const nx = lk(mon == 11 ? yr + 1 : yr, (mon + 1) % 12);
          if (!get(nx)) ch[nx] = { v: limits(yr, mon) };
        }
        ch[k] = { v: lim.map((x, j) => [x[0], v[j]]) };
        const u = put(ch);
        shut();
        redraw();
        toast('Limiti aggiornati', u);
      }
    }
  );
  rows();
}
const opt0 = i => ($(i).value.trim() ? num($(i).value) : null);
function formGoal() {
  const g = goals(yr);
  open(
    `Obiettivi ${yr}`,
    `<label>Bilancio dell’anno, in euro<input id="o-b" inputmode="decimal" autocomplete="off" placeholder="Nessun obiettivo" value="${txt(g.bil)}"></label><label>Entrate nette dell’anno, in euro<input id="o-n" inputmode="decimal" autocomplete="off" placeholder="Nessun obiettivo" value="${txt(g.net)}"></label>${errBox}<div class="act"><button class="ok">Salva</button></div>`,
    {
      submit: () => {
        const v = ['o-b', 'o-n'].map(opt0);
        const i = v.findIndex(x => x != null && !(x > 0));
        if (i >= 0) return bad('Scrivi un importo maggiore di zero, oppure lascia vuoto.', ['o-b', 'o-n'][i]);
        const u = put({ ['goal:' + yr]: { bil: v[0], net: v[1] } });
        shut();
        redraw();
        toast('Obiettivi aggiornati', u);
      }
    },
    'o-b'
  );
}
function formTax() {
  const a = tasse(yr);
  const f = (id, n, v, auto) => `<label>${n}<input id="t-${id}" inputmode="decimal" autocomplete="off" placeholder="Automatico: ${auto}" value="${txt(v)}"></label>`;
  open(
    `Tasse ${yr}`,
    `<p class="dim">Lascia vuoto un campo per usare il calcolo automatico.</p>${f('p', 'Anno precedente, pagate, in euro', a.cfg.p, nf.format(a.p))}${f('f', 'Previsione anno prossimo, in euro', a.cfg.f, nf.format(a.f))}
    <div class="two tre">${f('k', 'Reddito, % del lordo', a.cfg.k, txt(a.w.k))}${f('c', 'Contributi INPS, %', a.cfg.c, txt(a.w.c))}${f('i', 'Imposta, %', a.cfg.i, txt(a.w.i))}</div>
    <p class="dim" style="font-size:14px">Dal prospetto del commercialista, per l’anno in corso:</p>${f('inps', 'Acconti INPS, anno in corso', a.cfg.inps, nf.format(a.auto.inps))}${f('imp', 'Acconti imposta, anno in corso', a.cfg.imp, nf.format(a.auto.imp))}${f('ver', 'Contributi INPS versati nell’anno in corso', a.cfg.ver, nf.format(a.auto.ver))}
    ${errBox}<div class="act"><button class="ok">Salva</button></div>`,
    {
      submit: () => {
        const v = {};
        for (const k of ['p', 'f', 'k', 'c', 'i', 'inps', 'imp', 'ver']) {
          const x = opt0('t-' + k);
          if (Number.isNaN(x)) return bad('Scrivi un numero valido, per esempio 1500 oppure 1500,50.', 't-' + k);
          if ('kci'.includes(k) && x > 100) return bad('Scrivi una percentuale tra 0 e 100.', 't-' + k);
          if (x != null) v[k] = x;
        }
        const u = put({ ['tax:' + yr]: Object.keys(v).length ? v : null });
        shut();
        redraw();
        toast('Tasse aggiornate', u);
      }
    },
    't-p'
  );
}

// ---- esportazione Excel ----
export function book() {
  const X = self.XLSX;
  const w = X.utils.book_new();
  const T = ofY(yr);
  const sheet = (n, r, c) => {
    const s = X.utils.aoa_to_sheet(r);
    s['!cols'] = c.map(wch => ({ wch }));
    for (const k in s) if (s[k].t == 'n' && !s[k].z) s[k].z = '#,##0.00';
    X.utils.book_append_sheet(w, s, n);
  };
  // totali indipendenti dalle spunte scelte a schermo
  const st = x =>
    M.map((_, m) => {
      const l = ofM(m).filter(t => x || !t.x);
      const e = sum(l.filter(isIn), net);
      const u = sum(l.filter(t => !isIn(t) && t.c != 5 && t.c != 4), net);
      return { e, u, s: sum(l.filter(t => t.c == 4), net), i: sum(l.filter(t => t.c == 5), net), b: e - u };
    });
  const s = st(true);
  const z = st(false);
  const P = months(yr - 1);
  const serial = d => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)) / 864e5) + 25569;
  sheet(
    'Movimenti',
    [['Data', 'Tipo', 'Categoria', 'Descrizione', 'Importo', 'Tassa %', 'Netto', 'Straordinaria'],
      ...sort(T).reverse().map(t => [{ t: 'n', v: serial(t.d), z: 'dd/mm/yyyy' }, isIn(t) ? 'Entrata' : t.c == 5 ? 'Investimento' : t.c == 4 ? 'Tassa' : 'Uscita', C[t.c], nome(t), t.a, t.r || 0, r2(net(t)), t.x ? 'sì' : ''])],
    [12, 13, 26, 26, 12, 9, 12, 13]
  );
  const F = (f, v) => ({ t: 'n', f, v });
  const tot = (c, f) => F(`SUM(${c}2:${c}13)`, s.reduce((a, r, i) => a + f(r, i), 0));
  sheet(
    'Riepilogo',
    [['Mese', 'Entrate nette', 'Uscite', 'Investimenti', 'Bilancio', 'Bilancio senza straordinarie', 'Bilancio con investimenti', ...(P ? [`Bilancio ${yr - 1}`, `Differenza sul ${yr - 1}`] : []), 'Tasse pagate (fuori dal bilancio)'],
      ...s.map((r, m) => [cap(M[m]), r.e, r.u, r.i, F(`B${m + 2}-C${m + 2}`, r.b), z[m].b, F(`E${m + 2}-D${m + 2}`, r.b - r.i), ...(P ? [P[m], F(`E${m + 2}-H${m + 2}`, r.b - P[m])] : []), r.s]),
      ['Totale', tot('B', r => r.e), tot('C', r => r.u), tot('D', r => r.i), tot('E', r => r.b), tot('F', (r, i) => z[i].b), tot('G', r => r.b - r.i), ...(P ? [tot('H', (r, i) => P[i]), tot('I', (r, i) => r.b - P[i])] : []), tot(P ? 'J' : 'H', r => r.s)]],
    [12, 14, 12, 13, 12, 27, 25, ...(P ? [14, 20] : []), 32]
  );
  const L = i => String.fromCharCode(65 + i);
  const inc = c => INC.includes(c);
  sheet(
    'Per categoria',
    [['Mese', ...ALL.map(c => C[c] + (inc(c) ? ' (entrata)' : ''))],
      ...M.map((n, m) => [cap(n), ...ALL.map(c => r2(sum(ofM(m).filter(t => t.c == c), net)))]),
      ['Totale', ...ALL.map((c, i) => F(`SUM(${L(i + 1)}2:${L(i + 1)}13)`, sum(T.filter(t => t.c == c), net)))]],
    [12, ...ALL.map(c => Math.max(12, C[c].length + (inc(c) ? 11 : 2)))]
  );
  const lr = M.flatMap((n, m) => limits(yr, m).map(([c, g]) => [cap(n), C[c], g, r2(sum(ofM(m).filter(t => t.c == c), net))]));
  sheet('Limiti', [['Mese', 'Categoria', 'Limite', 'Speso', 'Rimanente'], ...lr.map((x, i) => [...x, F(`C${i + 2}-D${i + 2}`, x[2] - x[3])])], [12, 26, 12, 12, 12]);
  sheet(
    'Ricorrenti',
    [['Nome', 'Categoria', 'Importo', 'Si ripete', 'Giorno', 'Fino al'], ...list('ric').map(r => [r.t, C[r.c], r.a, EVERY[r.e], { t: 'n', v: +r.d.slice(8), z: '0' }, r.fine ? { t: 'n', v: serial(r.fine), z: 'dd/mm/yyyy' } : ''])],
    [26, 26, 12, 14, 9, 12]
  );
  const a = tasse(yr);
  sheet(
    'Tasse',
    [['Voce', 'Estate', 'Novembre', 'Totale'], ['Anno precedente, pagate', '', '', a.cfg.p ?? a.p], ['Bolli e altri acconti da verificare', '', '', a.no], ['Acconto anno in corso, pagato', '', '', a.now], ['Stima anno prossimo'],
      ...a.v.map((x, i) => [x[0], x[1], x[2], F(`B${i + 6}+C${i + 6}`, x[1] + x[2])]),
      ['Totale stimato anno prossimo', F('SUM(B6:B9)', a.l), F('SUM(C6:C9)', a.n), F('SUM(D6:D9)', a.l + a.n)], ['Previsione anno prossimo usata', '', '', a.cfg.f ?? a.f], ['Trattenuto con le percentuali delle entrate', '', '', a.acc], ['Entrate lorde tassate, anno in corso', '', '', a.lor], ['Reddito, % del lordo', '', '', a.w.k], ['Contributi INPS, %', '', '', a.w.c], ['Imposta, %', '', '', a.w.i]],
    [44, 13, 13, 13]
  );
  return new Uint8Array(X.write(w, { type: 'array', bookType: 'xlsx' }));
}
async function excel() {
  if (!self.XLSX) return toast('Esportazione non ancora pronta, riprova tra poco.');
  try {
    const f = await saveFile(`Contabilità ${yr}.xlsx`, new Blob([book()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    if (f) toast('File Excel pronto');
  } catch {
    toast('Non sono riuscito a creare il file Excel.');
  }
}

// ---- comandi ----
const step = n => {
  if (view == 'anno') yr += n;
  else {
    const k = addM(`${yr}-${p2(mon + 1)}-01`, n);
    yr = +k.slice(0, 4);
    mon = +k.slice(5, 7) - 1;
  }
};
$('scroll').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  const D = b.dataset;
  if (D.v) {
    view = D.v;
    if (view == 'movimenti') fm = String(mon);
    draw(1);
    $('tabs').querySelector(`[data-v=${view}]`).focus();
  } else if (D.id) form(get(D.id));
  else if (D.ric) formRic(get(D.ric));
  else if (D.m) {
    mon = +D.m;
    view = 'mese';
    draw(1);
  } else if (b.id == 'prev' || b.id == 'next') {
    step(b.id == 'next' ? 1 : -1);
    draw();
  } else if (b.id == 'new') form();
  else if (b.id == 'xls') excel();
  else if (D.do == 'tutti') {
    view = 'movimenti';
    fm = String(mon);
    fc = q = '';
    draw(1);
  } else if (D.do) ({ limiti: formLim, ricorrenti: () => (list('ric').length ? listaRic() : formRic()), tasse: formTax, obiettivi: formGoal })[D.do]();
};
$('scroll').oninput = e => {
  const t = e.target;
  if (t.id == 'q') q = t.value;
  else if (t.id == 'fm') {
    fm = t.value;
    if (fm !== '') mon = +fm;
  } else if (t.id == 'fc') fc = t.value;
  else if (t.id == 'fy') yr = +t.value;
  else if (t.id == 'b-m' || t.id == 'b-y') {
    if (t.id == 'b-m') mon = +t.value;
    else yr = +t.value;
    draw();
    return $(t.id).focus();
  } else if (t.id == 'xtra' || t.id == 'inv') {
    put({ 'cfg:conta': { x: $('xtra').checked, i: $('inv').checked } });
    return draw();
  } else return;
  $('ls').innerHTML = lista();
};
$('main').addEventListener('toggle', e => {
  const k = e.target.dataset?.f;
  if (k) OP[e.target.open ? 'add' : 'delete'](k);
}, true);
