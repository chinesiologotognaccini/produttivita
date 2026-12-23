/**
 * @OnlyCurrentDoc
 * Collega l'app «Produttività» a questo foglio Google e al tuo Google Calendar.
 * Il foglio «Dati» conserva la copia comune a PC e telefono: non modificarlo a mano.
 */
const CHIAVE = '__CHIAVE__';
const VERSIONE = 2;
const FUSO = 'Europe/Rome';
const COLORI = { l: '11', r: '10', s: '7', p: '3' };

function doGet() {
  return ContentService.createTextOutput('Il collegamento è attivo. Copia questo indirizzo nell\'app.');
}

function doPost(e) {
  let r;
  try {
    const q = JSON.parse(e.postData.contents);
    if (CHIAVE.length < 20 || q.k !== CHIAVE) throw new Error('Codice di collegamento non valido.');
    r = q.op === 'prova' ? prova() : sincronizza(q);
  } catch (x) {
    r = { ok: false, err: String((x && x.message) || x) };
  }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

/** Da eseguire una volta dall'editor, per concedere i permessi. */
function autorizza() {
  prova();
  Logger.log('Tutto a posto: ora crea il deployment.');
}

function prova() {
  foglio();
  Calendar.Events.list('primary', { maxResults: 1 });
  return { ok: true };
}

function foglio() {
  const f = SpreadsheetApp.getActiveSpreadsheet();
  let s = f.getSheetByName('Dati');
  if (!s) {
    s = f.insertSheet('Dati');
    s.getRange('A:D').setNumberFormat('@');
    s.getRange(1, 1, 1, 4).setValues([['chiave', 'modifica', 'numero', 'contenuto']]);
    s.setFrozenRows(1);
  }
  return s;
}

function sincronizza(q) {
  // Chi chiede solo se ci sono novità non aspetta gli altri dispositivi.
  const invia = (q.recs && q.recs.length) || (q.ops && q.ops.length);
  const lock = invia ? LockService.getScriptLock() : null;
  if (lock) lock.waitLock(30000);
  let recs, n;
  const fatte = [];
  const avvisi = [];
  try {
    const p = PropertiesService.getScriptProperties();
    n = Number(p.getProperty('n') || 0);
    const since = Number(q.since) || 0;
    recs = [];
    if ((q.recs && q.recs.length) || since < n) {
      const s = foglio();
      const righe = s.getLastRow() > 1 ? s.getRange(2, 1, s.getLastRow() - 1, 4).getValues() : [];
      const dove = {};
      righe.forEach((r, i) => (dove[r[0]] = i));
      const vecchie = righe.length;
      const cambiate = [];
      if (q.recs && q.recs.length) {
        const nuovo = n + 1;
        let scritto = false;
        q.recs.forEach(r => {
          const i = dove[r.key];
          if (i !== undefined && Number(righe[i][1]) >= r.u) return;
          const riga = [r.key, String(r.u), String(nuovo), JSON.stringify(r)];
          if (riga[3].length > 49000) {
            avvisi.push('Un testo troppo lungo non è stato copiato su Google.');
            return;
          }
          scritto = true;
          if (i === undefined) {
            dove[r.key] = righe.length;
            righe.push(riga);
          } else {
            righe[i] = riga;
            if (i < vecchie) cambiate.push(i);
          }
        });
        if (scritto) {
          n = nuovo;
          if (cambiate.length > 30) s.getRange(2, 1, vecchie, 4).setValues(righe.slice(0, vecchie));
          else cambiate.forEach(i => s.getRange(i + 2, 1, 1, 4).setValues([righe[i]]));
          if (righe.length > vecchie) {
            const nuove = righe.slice(vecchie);
            s.getRange(vecchie + 2, 1, nuove.length, 4).setNumberFormat('@').setValues(nuove);
          }
          SpreadsheetApp.flush();
          p.setProperty('n', String(n));
        }
      }
      recs = righe.filter(r => Number(r[2]) > since).map(r => JSON.parse(r[3]));
    }
    (q.ops || []).some(o => {
      try {
        applica(o);
        fatte.push(o.uid);
      } catch (x) {
        const m = String((x && x.message) || x);
        if (/not found|deleted|notFound|404|410/i.test(m)) {
          fatte.push(o.uid);
          avvisi.push('Un impegno era già stato eliminato in Google Calendar.');
        } else if (/invalid|bad request|forbidden|400|403/i.test(m) && !/limit|quota/i.test(m)) {
          fatte.push(o.uid);
          avvisi.push('Google Calendar ha rifiutato una modifica: ' + m);
        } else {
          avvisi.push('Modifica al calendario da riprovare: ' + m);
          return true; // si ferma qui, per rispettare l'ordine
        }
      }
      return false;
    });
  } finally {
    if (lock) lock.releaseLock();
  }
  // «c» cambia a ogni modifica al calendario fatta dall'app: così gli altri dispositivi sanno di doverlo rileggere
  const props = PropertiesService.getScriptProperties();
  if (fatte.length) props.setProperty('c', String(Date.now()));
  const out = { ok: true, v: VERSIONE, c: props.getProperty('c') || '', n: n, recs: recs, done: fatte, warn: avvisi[0] || '' };
  if (q.cal === 0) return out; // il calendario non serve in questa richiesta
  const cal = leggi();
  const h = Utilities.base64Encode(
    Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(cal), Utilities.Charset.UTF_8)
  );
  if (h !== q.hash) {
    out.cal = cal;
    out.hash = h;
  }
  return out;
}

// ---- calendario ----
function giorno(d, n) {
  const x = new Date(d + 'T12:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

function orari(v) {
  return v.a
    ? {
        start: { dateTime: v.d + 'T' + v.a + ':00', timeZone: FUSO, date: null },
        end: { dateTime: (v.d2 || v.d) + 'T' + v.b + ':00', timeZone: FUSO, date: null }
      }
    : {
        start: { date: v.d, dateTime: null, timeZone: null },
        end: { date: giorno(v.d2 || v.d, 1), dateTime: null, timeZone: null }
      };
}

function pulisci(o) {
  Object.keys(o).forEach(k => o[k] === null && delete o[k]);
  return o;
}

function campi(v) {
  const o = {};
  if ('t' in v) o.summary = v.t;
  if ('l' in v) o.location = v.l;
  if ('n' in v) o.description = v.n;
  if ('p' in v) o.reminders = { useDefault: false, overrides: +v.p ? [{ method: 'popup', minutes: +v.p }] : [] };
  if ('k' in v) {
    o.colorId = COLORI[v.k];
    o.extendedProperties = { private: { cat: v.k } };
  }
  if (v.r) o.recurrence = ['RRULE:FREQ=' + (v.r === 'd' ? 'DAILY' : 'WEEKLY')];
  return o;
}

function applica(o) {
  const zitto = { sendUpdates: 'none' };
  if (o.op === 'new') {
    const ev = Object.assign({ id: o.id }, campi(o.ev), orari(o.ev));
    pulisci(ev.start);
    pulisci(ev.end);
    try {
      Calendar.Events.insert(ev, 'primary', zitto);
    } catch (x) {
      if (!/already exists|duplicate|409/i.test(String(x))) throw x; // già arrivato al tentativo precedente
    }
  } else if (o.op === 'del') {
    Calendar.Events.remove('primary', o.id, zitto);
  } else if (o.op === 'patch') {
    const c = campi(o.ev);
    if ('d' in o.ev || 'a' in o.ev) {
      if (o.serie) {
        // tutta la serie: cambia l'orario, resta la data del primo impegno
        const m = Calendar.Events.get('primary', o.id);
        const d = m.start.date || Utilities.formatDate(new Date(m.start.dateTime), FUSO, 'yyyy-MM-dd');
        Object.assign(c, orari({ d: d, a: o.ev.a, b: o.ev.b }));
      } else Object.assign(c, orari(o.ev));
      if (!o.tipo) {
        // i valori nulli servono solo quando si passa da «tutto il giorno» a un orario, o viceversa
        pulisci(c.start);
        pulisci(c.end);
      }
    }
    Calendar.Events.patch(c, 'primary', o.id, zitto);
  }
}

const CAMPI =
  'nextPageToken,defaultReminders,items(id,status,summary,description,location,start,end,recurringEventId,reminders,' +
  'extendedProperties,colorId,htmlLink,hangoutLink,attendees,organizer,eventType)';

/** Calendari da mostrare. L'elenco cambia di rado: si tiene da parte per dieci minuti. */
function calendari() {
  const cache = CacheService.getScriptCache();
  const pronti = cache.get('calendari');
  if (pronti) return JSON.parse(pronti);
  const cals = [];
  let token;
  do {
    const l = Calendar.CalendarList.list({ pageToken: token, maxResults: 100 });
    (l.items || []).forEach(c => {
      if (c.primary || (c.selected && !/#(holiday|contacts)@/.test(c.id)))
        cals.push({ id: c.id, primary: !!c.primary, summary: c.summaryOverride || c.summary });
    });
    token = l.nextPageToken;
  } while (token);
  const testo = JSON.stringify(cals);
  if (testo.length < 90000) cache.put('calendari', testo, 600);
  return cals;
}

function leggi() {
  const ora = new Date();
  // Finestra a mesi interi: così l'impronta cambia solo quando cambiano gli impegni.
  const da = new Date(ora.getFullYear(), ora.getMonth() - 6, 1);
  const a = new Date(ora.getFullYear(), ora.getMonth() + 13, 1);
  const out = [];
  calendari().forEach(c => {
    let t;
    do {
      const l = Calendar.Events.list(c.id, {
        timeMin: da.toISOString(),
        timeMax: a.toISOString(),
        singleEvents: true,
        orderBy: 'startTime',
        maxResults: 2500,
        timeZone: FUSO,
        fields: CAMPI,
        pageToken: t
      });
      (l.items || []).forEach(e => {
        const v = evento(e, c, l.defaultReminders);
        if (v) out.push(v);
      });
      t = l.nextPageToken;
    } while (t);
  });
  return {
    da: Utilities.formatDate(da, FUSO, 'yyyy-MM-dd'),
    a: Utilities.formatDate(a, FUSO, 'yyyy-MM-dd'),
    evs: out
  };
}

function evento(e, c, base) {
  if (e.status === 'cancelled' || !e.start || e.eventType === 'workingLocation') return null;
  const io = (e.attendees || []).filter(x => x.self)[0];
  if (io && io.responseStatus === 'declined') return null;
  const v = { id: e.id, t: e.summary || '(senza titolo)' };
  if (e.start.date) {
    v.d = e.start.date;
    v.d2 = giorno(e.end.date, -1);
  } else {
    // le date arrivano già nel fuso di Roma, perché richiesto con timeZone
    v.d = e.start.dateTime.slice(0, 10);
    v.a = e.start.dateTime.slice(11, 16);
    v.d2 = e.end.dateTime.slice(0, 10);
    v.b = e.end.dateTime.slice(11, 16);
  }
  if (v.d2 <= v.d) delete v.d2;
  if (e.location) v.l = e.location;
  if (e.description) v.n = String(e.description).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').slice(0, 2000);
  if (e.recurringEventId) v.sid = e.recurringEventId;
  const pr = e.reminders && (e.reminders.useDefault ? base : e.reminders.overrides);
  if (pr && pr.length) v.p = pr[0].minutes;
  const cat = e.extendedProperties && e.extendedProperties.private && e.extendedProperties.private.cat;
  if (cat) v.k = cat;
  if (e.colorId) v.c = e.colorId;
  if (e.htmlLink) v.h = e.htmlLink;
  if (e.hangoutLink) v.m = e.hangoutLink;
  if (!c.primary) v.cal = c.summary;
  // sola lettura: altri calendari, eventi con invitati, eventi creati da Gmail
  if (!c.primary) v.ro = 'cal';
  else if (e.eventType && e.eventType !== 'default') v.ro = 'auto';
  else if ((e.attendees || []).length || (e.organizer && !e.organizer.self)) v.ro = 'inv';
  return v;
}
