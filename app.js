// Avvio, cambio di sezione, impostazioni.
import * as S from './store.js';
import { $, esc, tel, now, toast, open, shut, bad, errBox, dlgOpen, setRedraw, saveFile, p2, passo, togli } from './ui.js';
import * as B from './budget.js';
import * as D from './diario.js';
import CODICE from './codice.js';
import qrcode from './lib/qrcode.mjs';

export const VERSIONE = '__VERSIONE__';
let sec = 'budget';
let stale = false;

function draw(top) {
  document.querySelectorAll('[data-s]').forEach(b => (b.dataset.s == sec ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $('scroll').hidden = sec != 'budget';
  $('two').hidden = sec == 'budget';
  $('fab').setAttribute('aria-label', { budget: 'Nuovo movimento', check: 'Nuova voce', diario: 'Nuovo impegno' }[sec]);
  if (sec == 'budget') B.draw(top);
  else D.draw(top);
}
setRedraw(draw);

function status() {
  const p = S.pending();
  const h = d => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const l = new Date(S.meta.last);
  const quando = l.toDateString() == new Date().toDateString() ? `alle ${h(l)}` : `il ${l.getDate()}/${l.getMonth() + 1} alle ${h(l)}`;
  const t = S.saveError
    ? S.saveError
    : !S.linked()
      ? 'Salvato su questo dispositivo'
      : S.syncing()
        ? 'Sincronizzo…'
        : S.syncError == 'offline'
          ? 'Offline: salvato qui, lo invio appena torna la rete'
          : S.syncError
            ? 'Da controllare: apri le impostazioni'
            : p
              ? 'Salvato, invio tra poco'
              : `Sincronizzato ${quando}`;
  const err = S.saveError || (S.linked() && S.syncError && S.syncError != 'offline');
  document.querySelectorAll('.stt').forEach(e => {
    e.textContent = t;
    e.classList.toggle('ko', !!err);
  });
  if ($('st-now')) $('st-now').innerHTML = `${esc(t)}${S.syncError && S.syncError != 'offline' ? `<br><span class="over">${esc(S.syncError)}</span>` : ''}`;
}
const typing = () => ['nt', 'q', 'q-t'].includes(document.activeElement?.id);
S.onChange(why => {
  status();
  if (why == 'stato') return;
  B.ricorrenti();
  if (dlgOpen() || typing()) stale = true;
  else draw();
});
// quando si chiude una finestra o si finisce di scrivere, si mostrano i dati arrivati nel frattempo
const late = () =>
  setTimeout(() => {
    if (!stale || dlgOpen() || typing()) return;
    stale = false;
    draw();
  }, 50);
new MutationObserver(late).observe($('veil'), { attributes: true, attributeFilter: ['hidden'] });
addEventListener('focusout', late);

// ---- impostazioni ----
const TOK = 'prod1.';
const b64 = s => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const codice = () => TOK + b64(JSON.stringify([S.meta.link.url, S.meta.link.key]));
function leggiCodice(t) {
  try {
    const x = t.trim().split(TOK)[1];
    const [url, key] = JSON.parse(atob(x.replace(/-/g, '+').replace(/_/g, '/')));
    return S.validUrl(url) && /^\w{20,}$/.test(key) ? { url, key } : null;
  } catch {
    return null;
  }
}
async function copy(t, msg) {
  try {
    await navigator.clipboard.writeText(t);
  } catch {
    const a = document.createElement('textarea');
    a.value = t;
    $('dlg').append(a);
    a.select();
    document.execCommand('copy');
    a.remove();
  }
  toast(msg);
}

function settings() {
  const on = S.linked();
  open(
    'Impostazioni',
    `<section class="box"><b>Google Calendar e copia tra dispositivi</b><p id="st-now" class="dim" style="padding-block:4px 10px"></p>
    ${on ? '<div class="chips"><button type="button" data-a="sync">Sincronizza ora</button><button type="button" data-a="altro">Collega un altro dispositivo</button><button type="button" data-a="scollega">Scollega</button></div>' + (S.meta.v < S.ULTIMO ? '<p style="padding-block:12px 8px">C’è uno script Google nuovo: serve per cercare gli indirizzi quando scrivi un luogo e per scegliere fino a quando si ripete un impegno. Richiede un paio di minuti dal PC.</p><button type="button" class="lb" data-a="script">Aggiorna lo script</button>' : '') : '<div class="chips"><button type="button" data-a="google">Collega Google</button><button type="button" data-a="incolla">Ho già un codice</button></div>'}</section>
    <section class="box"><b>I tuoi dati</b><p class="dim" style="padding-block:4px 10px">La copia di sicurezza contiene budget, check list, note e impegni creati qui. Conservala in un posto privato.</p><div class="chips"><button type="button" data-a="salva">Salva una copia</button><button type="button" data-a="carica">Carica un file</button></div><input type="file" id="s-f" accept=".json,application/json" hidden></section>
    <p class="dim" style="font-size:14px">Versione ${VERSIONE}</p>`,
    {
      click: async (d, b) => {
        if (d.a == 'google') guida();
        else if (d.a == 'incolla') incolla();
        else if (d.a == 'altro') altro();
        else if (d.a == 'script') aggiorna();
        else if (d.a == 'sync') S.sync();
        else if (d.a == 'scollega') {
          if (b.dataset.sure) {
            await S.disconnect();
            settings();
          } else {
            b.dataset.sure = 1;
            b.textContent = 'Tocca di nuovo per scollegare';
          }
        } else if (d.a == 'salva') {
          D.flush();
          const ok = await saveFile(`Egeria ${now()}.json`, new Blob([JSON.stringify(S.backup())], { type: 'application/json' }));
          if (ok) toast('Copia di sicurezza pronta');
        } else if (d.a == 'carica') $('s-f').click();
      },
      input: async t => {
        if (t.id != 's-f' || !t.files[0]) return;
        try {
          const n = await S.restore(JSON.parse(await t.files[0].text()));
          shut();
          B.ricorrenti();
          draw();
          toast(n ? `Dati caricati: ${n} ${n == 1 ? 'elemento' : 'elementi'}` : 'Il file non contiene nulla di nuovo');
        } catch (e) {
          toast(e instanceof SyntaxError ? 'Questo file non è una copia dei dati dell’app.' : e.message);
        }
        t.value = '';
      }
    }
  );
  status();
}
const chiave = async () => {
  if (!S.meta.chiave) await S.setMeta('chiave', S.newId() + S.newId() + S.newId());
  return S.meta.chiave;
};
async function guida() {
  const k = await chiave();
  open(
    'Collega Google',
    `<p class="dim">Si fa una volta sola, meglio dal PC. Lo script resta nel tuo account Google e lo usi solo tu.</p>
    <ol class="ol2"><li><a target="_blank" rel="noopener noreferrer" href="https://sheets.new">Crea un nuovo foglio Google</a> e chiamalo «Produttività».</li>
    <li>Nel foglio apri <b>Estensioni</b>, poi <b>Apps Script</b>.</li>
    <li>Cancella quello che trovi e incolla lo script.<br><button type="button" class="lb" data-a="copia">Copia lo script</button></li>
    <li>A sinistra, accanto a <b>Servizi</b>, premi <b>+</b>, scegli <b>Google Calendar API</b> e premi <b>Aggiungi</b>. Poi salva con il dischetto.</li>
    <li>In alto scegli la funzione <b>autorizza</b>, premi <b>Esegui</b> e dai i permessi. Google avvisa che l’app non è verificata: è normale, perché lo script è tuo. Premi <b>Avanzate</b> e prosegui.</li>
    <li>Premi <b>Esegui il deployment</b>, <b>Nuovo deployment</b>, tipo <b>App web</b>. Esegui come: <b>Io</b>. Chi può accedere: <b>Chiunque</b>.</li>
    <li>Copia l’indirizzo dell’app web, quello che finisce con /exec, e incollalo qui.</li></ol>
    <label>Indirizzo dell’app web<input id="l-u" type="url" autocomplete="off" placeholder="https://script.google.com/…/exec"></label><p class="dim" style="font-size:14px">«Chiunque» serve perché l’app possa parlare con lo script. Senza il codice segreto contenuto nel tuo script, nessuno può leggere i dati.</p>${errBox}<div class="act"><button class="ok" id="l-ok">Collega</button></div>`,
    {
      click: d => d.a == 'copia' && copy(CODICE.replace('__CHIAVE__', k), 'Script copiato'),
      submit: () => prova({ url: $('l-u').value.trim(), key: k })
    }
  );
}
function aggiorna() {
  open(
    'Aggiorna lo script Google',
    `<p class="dim">I tuoi dati e i dispositivi collegati restano come sono.</p>
    <ol class="ol2"><li>Apri il foglio Google «Produttività», poi <b>Estensioni</b> e <b>Apps Script</b>.</li>
    <li>Cancella tutto lo script e incolla quello nuovo.<br><button type="button" class="lb" data-a="copia">Copia lo script</button></li>
    <li>Salva con il dischetto. In alto scegli <b>autorizza</b> e premi <b>Esegui</b>: se Google chiede un permesso, è per questo script.</li>
    <li>Premi <b>Esegui il deployment</b>, poi <b>Gestisci deployment</b>. Non scegliere «Nuovo deployment»: cambierebbe l’indirizzo.</li>
    <li>Premi la <b>matita</b>. In <b>Versione</b> scegli <b>Nuova versione</b>, poi premi <b>Esegui il deployment</b>.</li></ol>
    <div class="act"><button class="ok" id="l-ok">Ho finito, controlla</button></div>${errBox}`,
    {
      click: d => d.a == 'copia' && copy(CODICE.replace('__CHIAVE__', S.meta.link.key), 'Script copiato'),
      submit: async () => {
        $('l-ok').disabled = true;
        await S.sync();
        if (!$('l-ok')) return;
        $('l-ok').disabled = false;
        if (S.meta.v < S.ULTIMO) return bad(S.syncError == 'offline' ? 'Sei offline: collega la rete e riprova.' : 'Risponde ancora lo script di prima. Controlla di aver scelto «Nuova versione» e riprova.');
        shut();
        toast('Script aggiornato');
      }
    }
  );
}
async function prova(l) {
  if (!l || !S.validUrl(l.url)) return bad('Controlla il testo: deve essere l’indirizzo che inizia con https://script.google.com e finisce con /exec.', 'l-u');
  $('l-ok').disabled = true;
  $('l-ok').textContent = 'Provo il collegamento…';
  try {
    await S.connect(l.url, l.key);
    await S.setMeta('chiave', l.key);
    shut();
    draw();
    toast('Google collegato');
  } catch (e) {
    if (!$('l-ok')) return;
    $('l-ok').disabled = false;
    $('l-ok').textContent = 'Collega';
    bad(e.message == 'offline' ? 'Sei offline: collega la rete e riprova.' : e.message);
  }
}
function altro() {
  const c = codice();
  const q = qrcode(0, 'L');
  const web = location.protocol == 'https:';
  q.addData(web ? location.origin + location.pathname + '#' + c : c);
  q.make();
  open(
    'Collega un altro dispositivo',
    `<p>Sull’altro dispositivo apri l’app, vai in <b>Impostazioni</b>, <b>Ho già un codice</b>, e incolla questo codice.</p><button type="button" class="lb" data-a="copia" style="justify-self:start">Copia il codice</button>
    ${web ? `<p class="dim">Su un telefono Android puoi anche inquadrare questo riquadro con la fotocamera.</p>` : ''}<div class="qr">${q.createSvgTag({ cellSize: 4, margin: 16, scalable: true })}</div><p class="dim" style="font-size:14px">Il codice apre l’accesso ai tuoi dati: non darlo a nessuno.</p>`,
    { click: d => d.a == 'copia' && copy(c, 'Codice copiato') }
  );
}
function incolla(t = '') {
  open(
    t ? 'Collegare questo dispositivo?' : 'Collega con un codice',
    `${t ? '<p>Prosegui solo se il codice viene da un tuo dispositivo: i dati di questa app saranno copiati lì.</p>' : ''}<label>Codice di collegamento<input id="l-u" autocomplete="off" value="${esc(t)}"></label>${errBox}<div class="act"><button class="ok" id="l-ok">Collega</button></div>`,
    {
      submit: () => {
        const l = leggiCodice($('l-u').value);
        if (!l) return bad('Questo codice non è valido. Copialo di nuovo dall’altro dispositivo.', 'l-u');
        prova(l);
      }
    },
    'l-u'
  );
}

// ---- comandi generali ----
document.querySelectorAll('[data-s]').forEach(
  b =>
    (b.onclick = () => {
      D.flush();
      sec = b.dataset.s;
      if (sec != 'budget') D.show(sec);
      draw(1);
    })
);
// Tasto indietro tra le schermate. Tornando a quella di prima con un tasto dell'app, il passo si toglie.
const dove = () => [sec, sec == 'budget' ? B.vista() : sec == 'diario' ? D.vista() : ''];
const strada = [];
let qui = dove();
function vai([s, v]) {
  D.flush();
  sec = s;
  if (s == 'budget') B.vista(v);
  else {
    D.show(s);
    if (v) D.vista(v);
  }
  qui = strada.pop();
  draw(1);
}
addEventListener('click', () => {
  const ora = dove();
  if (String(ora) == String(qui)) return;
  if (String(strada.at(-1)) == String(ora)) {
    strada.pop();
    togli(1);
  } else {
    const prima = qui;
    strada.push(prima);
    passo(() => vai(prima));
  }
  qui = ora;
});
$('fab').onclick = () => (sec == 'budget' ? B.form() : D.nuovo());
document.addEventListener('script', aggiorna);
document.querySelectorAll('.gear').forEach(b => (b.onclick = settings));

let was = tel();
let oggi = now();
let tocco = Date.now();
// Al cambio di giorno le schermate che erano su oggi passano al nuovo giorno. Se è aperta una finestra o si sta scrivendo, si aspetta.
const cambio = tornato => {
  if (now() == oggi || dlgOpen() || typing()) return;
  D.flush();
  B.oggi(oggi);
  D.oggi(oggi, tornato);
  oggi = now();
  B.ricorrenti();
  draw();
};
const wake = () => {
  if (document.visibilityState == 'hidden') {
    D.flush();
    return S.hurry();
  }
  B.ricorrenti();
  cambio(true);
  S.sync();
};

async function main() {
  try {
    await S.start();
  } catch {
    $('in').innerHTML = '<p style="padding:24px">Questo browser non permette all’app di salvare i dati. Se sei in una finestra anonima, aprila in una finestra normale.</p>';
    return;
  }
  B.ricorrenti();
  draw(1);
  status();
  new ResizeObserver(() => {
    if (tel() != was) {
      was = !was;
      if (typing() || dlgOpen()) stale = true;
      else draw();
    } else if (sec == 'budget') B.chart();
    else D.adatta();
  }).observe($('app'));
  document.addEventListener('visibilitychange', wake);
  setInterval(() => document.visibilityState == 'visible' && cambio(), 3000);
  addEventListener('pagehide', D.flush);
  addEventListener('online', () => S.sync());
  setInterval(() => document.visibilityState == 'visible' && wake(), 300000);
  // Con l'app in uso si cercano novità ogni 15 secondi, se resta aperta senza toccarla ogni minuto.
  for (const e of ['pointerdown', 'pointermove', 'keydown', 'scroll']) addEventListener(e, () => (tocco = Date.now()), { passive: true, capture: true });
  setInterval(() => document.visibilityState == 'visible' && navigator.onLine && S.poll(Date.now() - tocco < 120000 ? 15000 : 60000), 3000);
  if (location.hash.includes(TOK)) {
    const t = location.hash.slice(1);
    history.replaceState(null, '', location.pathname);
    if (leggiCodice(t) && !S.linked()) incolla(t);
  }
  S.sync();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) sw();
}
async function sw() {
  let mine = !!navigator.serviceWorker.controller;
  const r = await navigator.serviceWorker.register('./sw.js').catch(() => null);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (mine) toast('Nuova versione pronta: chiudi e riapri l’app per usarla.');
    mine = true;
  });
  document.addEventListener('visibilitychange', () => document.visibilityState == 'visible' && r?.update().catch(() => {}));
}
main();
