// Funzioni comuni a tutte le sezioni.
export const $ = i => document.getElementById(i);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
export const p2 = n => String(n).padStart(2, '0');
export const cap = s => s[0].toUpperCase() + s.slice(1);
export const M = 'gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre'.split(' ');
export const G = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
export const tel = () => $('app').clientWidth < 760;

// date come testo AAAA-MM-GG, nell'ora locale del dispositivo
export const key = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const day = k => {
  const [a, b, c] = k.split('-');
  return new Date(a, b - 1, c);
};
export const add = (k, n) => {
  const d = day(k);
  d.setDate(d.getDate() + n);
  return key(d);
};
export const now = () => key(new Date());
export const dow = k => (day(k).getDay() + 6) % 7;
export const last = (y, m) => new Date(y, m + 1, 0).getDate(); // ultimo giorno del mese, m da 0
export const addM = (k, n) => {
  const [y, m, d] = k.split('-').map(Number);
  const x = new Date(y, m - 1 + n, 1);
  return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(Math.min(d, last(x.getFullYear(), x.getMonth())))}`;
};
export const fmt = (k, o) => cap(new Intl.DateTimeFormat('it-IT', o).format(day(k)));
export const long = k => fmt(k, { weekday: 'long', day: 'numeric', month: 'long' });

export const opts = (o, v) =>
  o.map(([k, t]) => `<option value="${esc(k)}" ${String(k) == String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('');

// avvisi in basso
let undo = null;
let tt = 0;
export function toast(t, u) {
  undo = u;
  $('toast').innerHTML = `<span>${esc(t)}</span>${u ? '<button id="und">Annulla</button>' : ''}`;
  $('toast').hidden = false;
  clearTimeout(tt);
  tt = setTimeout(() => ($('toast').hidden = true), 6000);
}
$('toast').onclick = e => {
  if (e.target.id != 'und') return;
  const u = undo;
  $('toast').hidden = true;
  u?.();
  redraw();
};

// una sola finestra di dialogo per tutta l'app
let back = null;
let H = {};
export const dlgOpen = () => !$('veil').hidden;
export function open(title, html, handlers, focus) {
  if (!dlgOpen()) back = document.activeElement;
  H = handlers || {};
  $('dlg').setAttribute('aria-label', title);
  $('dlg').innerHTML = `<div class="hd"><h2>${esc(title)}</h2><button type="button" data-no="1">Chiudi</button></div>${html}`;
  $('dlg').scrollTop = 0;
  $('veil').hidden = false;
  $('in').inert = true;
  (focus && $(focus) ? $(focus) : $('dlg').querySelector('button')).focus();
}
export function shut() {
  $('veil').hidden = true;
  $('dlg').innerHTML = '';
  $('in').inert = false;
  if (back?.isConnected) back.focus();
}
export const errBox = '<p class="over" id="f-e" role="alert" hidden></p>';
export function bad(t, f) {
  $('f-e').textContent = t;
  $('f-e').hidden = false;
  f && $(f)?.focus();
}
$('dlg').onsubmit = e => {
  e.preventDefault();
  H.submit?.();
};
$('dlg').oninput = e => {
  if ($('f-e')) $('f-e').hidden = true;
  H.input?.(e.target);
};
$('veil').onclick = e => {
  if (e.target.id == 'veil') return shut();
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.no) shut();
  else H.click?.(b.dataset, b);
};
addEventListener('keydown', e => {
  if (e.key == 'Escape' && dlgOpen()) shut();
});

let R = () => {};
export const setRedraw = f => (R = f);
export const redraw = top => R(top);

/** Salva un file sul dispositivo; su telefono apre il menu di condivisione se disponibile. */
export async function saveFile(name, blob) {
  const f = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [f] })) {
    try {
      await navigator.share({ files: [f] });
      return true;
    } catch (e) {
      if (e.name == 'AbortError') return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
