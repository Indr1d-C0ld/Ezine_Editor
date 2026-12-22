// Test dell'editor e dell'archivio in un browser vero (Chromium senza finestra).
//
// uso: node tests/editor_test.mjs <url_base>   (lo avvia tests/run.sh, se c'è Chromium)
//
// Nessuna dipendenza: il browser si comanda con il protocollo DevTools
// attraverso una coppia di pipe. Coprono soprattutto i modi in cui si poteva
// perdere del testo: ognuno di questi casi è stato un difetto vero.
//
// Attenzione: crea uscite e bozze. Va lanciato solo contro una copia di prova.

import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = (process.argv[2] || '').replace(/\/$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(BASE)) {
  console.error('uso: node tests/editor_test.mjs http://127.0.0.1:PORTA   (solo una copia di prova locale)');
  process.exit(2);
}
const BROWSER = process.env.CHROMIUM || ['chromium', 'chromium-browser', 'google-chrome'].find(b => spawnSync('which', [b]).status === 0);

let passati = 0;
const falliti = [];
const sezione = t => console.log(`\n── ${t}`);
function verifica(descrizione, ok, dettaglio = '') {
  if (ok) { passati++; console.log(`  ✓ ${descrizione}`); return; }
  falliti.push(descrizione);
  console.log(`  ✗ ${descrizione}${dettaglio !== '' ? `\n      → ${typeof dettaglio === 'string' ? dettaglio : JSON.stringify(dettaglio)}` : ''}`);
}
const attendi = ms => new Promise(r => setTimeout(r, ms));

// ---------- browser ----------

const profilo = mkdtempSync(join(tmpdir(), 'ezine-browser-'));
// password-store=basic: senza, in una sessione SSH il browser resta ad aspettare
// il portachiavi del desktop e non carica nessuna pagina.
const chrome = spawn(BROWSER, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run', '--no-proxy-server',
  '--password-store=basic', '--disable-background-networking', '--disable-component-update', '--disable-sync',
  '--disable-popup-blocking', `--user-data-dir=${profilo}`, '--remote-debugging-pipe', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let n = 0, coda = '';
const attese = new Map(), errori = [];
chrome.stdio[4].on('data', d => {
  coda += d;
  for (let i; (i = coda.indexOf('\0')) >= 0; coda = coda.slice(i + 1)) {
    const m = JSON.parse(coda.slice(0, i));
    if (m.id && attese.has(m.id)) { const [ok, ko] = attese.get(m.id); attese.delete(m.id); m.error ? ko(new Error(m.error.message)) : ok(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errori.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  }
});
const invia = (method, params = {}, sessionId) => new Promise((ok, ko) => {
  const id = ++n, t = setTimeout(() => { attese.delete(id); ko(new Error(`${method} non risponde: ${JSON.stringify(params).slice(0, 200)}`)); }, 12000);
  attese.set(id, [r => { clearTimeout(t); ok(r); }, e => { clearTimeout(t); ko(e); }]);
  chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
});
let finito = false;
function fine(codice) {
  if (finito) return;
  finito = true;
  chrome.once('exit', () => setTimeout(() => {      // i processi figli finiscono di scrivere un attimo dopo
    try { rmSync(profilo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) { /* resta in /tmp */ }
    process.exit(codice);
  }, 300));
  chrome.kill('SIGKILL');
}
for (const ev of ['unhandledRejection', 'uncaughtException']) process.on(ev, e => { console.error('  ✗ test interrotto:', e.message); fine(1); });
for (const ev of ['SIGTERM', 'SIGINT']) process.on(ev, () => fine(1));
setTimeout(() => { console.error('  ✗ test interrotto: oltre 90 secondi'); fine(1); }, 90000).unref();

const { targetId } = await invia('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await invia('Target.attachToTarget', { targetId, flatten: true });
const S = (m, p) => invia(m, p, sessionId);
await S('Page.enable'); await S('Runtime.enable'); await S('Network.enable');
// senza cache le immagini arrivano sempre dopo il primo disegno: è il caso difficile
await S('Network.setCacheDisabled', { cacheDisabled: true });
const schermo = (width, height, mobile = false) => S('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
await schermo(1400, 900);

async function js(codice) {
  const r = await S('Runtime.evaluate', { expression: `(async () => { ${codice} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function finche(codice, ms = 10000) {
  for (const t = Date.now(); Date.now() - t < ms; await attendi(60)) {
    try { if (await js(`return !!(${codice})`)) return true; } catch (e) { /* la pagina sta cambiando */ }
  }
  return false;
}
const AIUTI = `
  window.$ = id => document.getElementById(id);
  window.scrivi = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event('input', { bubbles: true })); $(id).dispatchEvent(new Event('change', { bubbles: true })); };
  window.bozza = () => JSON.parse(localStorage.getItem('ezine.bozza'));
  window.cmd = (act, loc, i) => document.querySelector('.ez-btn[data-act="' + act + '"][data-loc="' + loc + '"]' + (i == null ? '' : '[data-index="' + i + '"]')).click();
  window.finestra = () => { const d = document.querySelector('dialog[open]'); return d ? d.querySelector('h2').textContent : ''; };
  window.scegli = t => { const b = [...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.includes(t)); if (!b) throw new Error('manca il pulsante ' + t); b.click(); };
  window.lettera = (key, extra) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key, ctrlKey: true, bubbles: true, cancelable: true }, extra)));
`;
async function apri(p) {
  await S('Page.navigate', { url: `${BASE}/${p}` });
  await attendi(150);
  const pronta = p.startsWith('archivio') ? 'document.querySelector("#issueList").children.length || !document.querySelector("#emptyMsg").hidden'
                                          : 'document.querySelector("#newspaperPreview .page") && !document.querySelector("#draftStatus").textContent.includes("Caricamento")';
  if (!await finche(pronta)) throw new Error(`${p} non si è aperta`);
  await js(AIUTI);
  await attendi(200);
}

// ===================================================================
sezione('Il testo che si sta scrivendo non si perde');
await apri('index.html');
await js(`scrivi('newTitle', 'IN CORSO'); scrivi('newText', 'testo mai aggiunto');`);
await attendi(400);
verifica('entra subito nella bozza', await js(`return JSON.stringify(bozza().form || {}).includes('testo mai aggiunto')`));
await apri('index.html');
verifica('ricaricando la pagina è ancora nel modulo', await js(`return $('newTitle').value === 'IN CORSO' && $('newText').value === 'testo mai aggiunto'`));
verifica('...e l\'anteprima lo mostra tratteggiato', await js(`return document.querySelector('.ez-ghost').textContent.includes('testo mai aggiunto')`));
verifica('...senza comandi: non fa ancora parte del numero', await js(`return !document.querySelector('.ez-ghost .ez-btn') && !document.querySelector('.ez-ghost').draggable`));
await js(`cmd('edit', 'colRight', 0)`); await attendi(150);
verifica('aprendo un altro articolo si chiede cosa farne', (await js('return finestra()')).includes('non ancora aggiunto'), await js('return finestra()'));
await js(`scegli('Annulla')`); await attendi(100);
verifica('annullando resta tutto com\'era', await js(`return $('newText').value === 'testo mai aggiunto' && $('editStatus').hidden`));
const prima = await js(`return bozza().content.colLeft.length`);
await js(`cmd('down', 'colLeft', 0)`); await attendi(150);
verifica('spostare un altro articolo non tocca il modulo', await js(`return $('newText').value`) === 'testo mai aggiunto');
await js(`cmd('edit', 'colRight', 0)`); await attendi(100); await js(`scegli('Aggiungilo')`); await attendi(250);
verifica('“Aggiungilo” lo mette nel numero e apre l\'altro', await js(`return bozza().content.colLeft.length === ${prima + 1} && !$('editStatus').hidden && $('newText').value.startsWith('I nostri')`));

sezione('Modifiche a un articolo già nel numero');
await js(`scrivi('newText', 'riscrittura importante')`); await attendi(200);
await js(`cmd('up', 'colLeft', 1)`); await attendi(200);
verifica('spostandone un altro le modifiche vengono applicate', await js(`return bozza().content.colRight[0].text`) === 'riscrittura importante');
await js(`cmd('edit', 'colRight', 0)`); await attendi(100);
await js(`scrivi('newText', 'seconda riscrittura')`); await attendi(150); await js(`cmd('edit', 'colLeft', 0)`); await attendi(200);
verifica('aprendone un altro le modifiche vengono applicate', await js(`return bozza().content.colRight[0].text`) === 'seconda riscrittura');
await js(`$('cancelEditBtn').click()`); await attendi(100);
await js(`$('undoBtn').click()`); await attendi(150);
verifica('Annulla le toglie', await js(`return bozza().content.colRight[0].text`) === 'riscrittura importante');
await js(`cmd('edit', 'colRight', 0)`); await attendi(100); await js(`scrivi('newTitle', 'SPOSTATO'); scrivi('targetSection', 'colLeft');`); await attendi(250);
await js(`cmd('delete', 'colLeft', 0)`); await attendi(200);
verifica('cambiando destinazione i comandi colpiscono l\'articolo giusto', await js(`return bozza().content.colLeft.some(a => a.title === 'SPOSTATO') && bozza().content.colRight.length === 1`), await js(`return bozza().content.colLeft.map(a => a.title)`));
await js(`cmd('edit', 'colRight', 0)`); await attendi(100); await js(`scrivi('newText', 'da ritrovare dopo il ricaricamento')`); await attendi(400);
await apri('index.html');
verifica('ricaricando si è ancora in modifica dello stesso articolo', await js(`return !$('editStatus').hidden && $('newText').value === 'da ritrovare dopo il ricaricamento'`));
await js(`$('addContentBtn').click()`); await attendi(200);
verifica('...e “Aggiorna” lo sostituisce senza doppioni', await js(`return bozza().content.colRight.length === 1 && bozza().content.colRight[0].text === 'da ritrovare dopo il ricaricamento'`));

// ===================================================================
sezione('Archiviare');
await js(`scrivi('targetSection', 'colLeft'); scrivi('newTitle', 'DIMENTICATO'); scrivi('newText', 'quasi dimenticato'); scrivi('issueTitle', 'Prova editor');`);
await js(`lettera('s')`); await attendi(200);
verifica('Ctrl+S con un testo in sospeso chiede cosa farne', (await js('return finestra()')).includes('non ancora aggiunto'));
await js(`scegli('Aggiungilo')`);
verifica('l\'uscita viene archiviata', await finche(`bozza().issue.id > 0 && !bozza().dirty`));
const id = await js(`return bozza().issue.id`);
verifica('...con dentro anche quel testo', await js(`return JSON.stringify(await UI.api('api/load_issue.php?id=${id}')).includes('quasi dimenticato')`));
await js(`scrivi('anno', 'NON ARCHIVIATO')`); await attendi(400);
await S('Page.navigate', { url: `${BASE}/index.html?edit=${id}` }); await finche(`document.querySelector('dialog[open]')`); await js(AIUTI);
verifica('riaprire la stessa uscita con modifiche in sospeso chiede conferma', (await js('return finestra()')).includes('Stai già lavorando'), await js('return finestra()'));
await js(`scegli('Continua il mio lavoro')`); await attendi(150);
verifica('...e di base le conserva', await js(`return bozza().content.header.anno`) === 'NON ARCHIVIATO');
await js(`lettera('s')`); await finche(`!bozza().dirty`);
verifica('Ctrl+S aggiorna la stessa uscita', await js(`return (await UI.api('api/load_issue.php?id=${id}')).content.header.anno === 'NON ARCHIVIATO' && bozza().issue.id === ${id}`));
await js(`const u = await UI.api('api/load_issue.php?id=${id}'); await UI.postJson('api/update_issue.php', { id: ${id}, title: 'altrove', data: '', content: u.content, force: true });`);
await js(`scrivi('anno', 'II'); lettera('s')`);
verifica('se l\'uscita è cambiata altrove avvisa', await finche(`finestra().includes('cambiata altrove')`));
await js(`scegli('Annulla')`); await attendi(100);

// ===================================================================
sezione('Immagini e adattamento all\'A4');
await js(`
  $('newIssueBtn').click(); await new Promise(r => setTimeout(r, 200)); scegli('Continua senza'); await new Promise(r => setTimeout(r, 400)); scegli('Vuoto');`);
await attendi(300);
verifica('il numero vuoto non ha articoli né voci di esempio', await js(`const c = bozza().content; return !c.fullWidth && !c.colLeft.length && !c.colRight.length && !c.roundup.length && !c.pages.length && !c.nextIssue`));
verifica('...è scollegato dall\'uscita precedente e porta il numero successivo', await js(`return bozza().issue.id === null && bozza().content.header.numero === '1'`));
await js(`
  const c = document.createElement('canvas'); c.width = 1500; c.height = 3000; const g = c.getContext('2d');
  for (let y = 0; y < 3000; y += 20) for (let x = 0; x < 1500; x += 20) { g.fillStyle = 'rgb(' + (x * 7 % 255) + ',' + (y * 3 % 255) + ',90)'; g.fillRect(x, y, 20, 20); }
  const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9)); const dt = new DataTransfer(); dt.items.add(new File([b], 'foto.jpg', { type: 'image/jpeg' }));
  scrivi('targetSection', 'colLeft'); scrivi('newTitle', 'CON FOTO'); scrivi('newText', 'parola '.repeat(420));
  $('imageFile').files = dt.files; $('imageFile').dispatchEvent(new Event('change'));`);
verifica('una foto si carica', await finche(`!$('imageThumbBox').hidden && $('imageThumb').src.includes('uploads/') && !$('addContentBtn').disabled`));
await js(`$('addContentBtn').click()`); await attendi(500);
const scala = await js(`return bozza().content.fit[0]`);
verifica('la pagina con la foto viene ridotta', scala < 1 && scala >= 0.75, String(scala));
await apri('index.html'); await attendi(1500);
verifica('ricaricando la scala resta la stessa', await js(`return bozza().content.fit[0]`) === scala, await js(`return bozza().content.fit`));
verifica('l\'anteprima arriva fino in fondo alla pagina', await js(`return Math.abs($('previewScaler').getBoundingClientRect().height - $('newspaperPreview').getBoundingClientRect().height) < 3`));
await js(`$('tab-write').click(); $('imageLibrary').click()`);
verifica('la libreria propone la foto già caricata', await finche(`document.querySelectorAll('.gallery button').length === 1`));
await js(`document.querySelector('.gallery button').click()`); await attendi(200);
verifica('...e la mette nel modulo', await js(`return !$('imageThumbBox').hidden && $('imageThumb').src.includes('uploads/')`));
await js(`$('imageClear').click()`); await attendi(150);

// ===================================================================
sezione('Articoli in attesa e modelli');
await js(`scrivi('newTitle', 'PER DOPO'); scrivi('newText', 'pezzo senza tempo'); $('parkBtn').click();`);
verifica('un testo si mette da parte', await finche(`document.querySelector('#stashList .item strong')?.textContent === 'PER DOPO' && !$('newText').value`));
await js(`document.querySelector('#stashList .item button').click()`); await attendi(200);
verifica('usarlo lo riporta nel modulo', await js(`return $('newText').value`) === 'pezzo senza tempo');
await js(`$('addContentBtn').click()`);
verifica('una volta aggiunto risulta usato, ma c\'è ancora', await finche(`document.querySelector('#stashList .item.used')`));
await js(`cmd('park', 'colLeft', 0)`);
verifica('si mette da parte anche un articolo del numero', await finche(`document.querySelectorAll('#stashList .item').length === 2 && bozza().content.colLeft.length === 1`));
await js(`$('addPageBtn').click(); $('saveTemplateBtn').click()`); await attendi(200);
await js(`document.querySelector('dialog input').value = 'Due pagine'; scegli('Salva')`);
verifica('il numero si salva come modello', await finche(`document.querySelector('#templateList .item strong')?.textContent === 'Due pagine'`));
await js(`$('newIssueBtn').click(); await new Promise(r => setTimeout(r, 200)); scegli('Continua senza'); await new Promise(r => setTimeout(r, 400)); scegli('Due pagine');`); await attendi(300);
verifica('un numero nuovo può partire dal modello', await js(`return bozza().content.pages.length === 1 && bozza().content.colLeft[0].title === 'PER DOPO' && bozza().content.header.numero === '2'`), await js(`return bozza().content.header`));

// ===================================================================
sezione('Stampa');
await js(`scrivi('targetSection', 'page:0'); scrivi('newTitle', 'LUNGHISSIMO'); scrivi('newText', 'parola '.repeat(6000)); $('addContentBtn').click();`); await attendi(500);
await js(`$('bookletBtn').click()`);
verifica('il libretto avvisa che del testo verrebbe tagliato', await finche(`finestra().includes('mancherebbe del testo')`));
await js(`scegli('Torna al numero')`); await attendi(150);
verifica('...e porta al controllo del numero', await js(`return !$('panel-print').hidden && !!document.querySelector('#fitList .over')`));
await js(`$('undoBtn').click()`); await attendi(200);
await js(`$('exportBtn').click()`);
verifica('una pagina vuota viene segnalata prima di esportare', await finche(`document.querySelector('dialog[open]')?.textContent.includes('Pagina 2: è vuota')`));
await js(`scegli('Torna al numero')`); await attendi(100);

// ===================================================================
sezione('Velocità con otto pagine piene');
await js(`
  const t = 'Il segnale è arrivato di notte, quando le antenne tacevano e nessuno si aspettava più nulla. '.repeat(18);
  const art = i => ({ type: 'article', title: 'Titolo ' + i, text: t, kicker: '', byline: '', image: '' });
  const c = Ezine.normalize({ header: { anno: 'I', numero: '9', data: 'Martedì 22 dicembre 2026' }, colLeft: [art(0)], pages: Array.from({ length: 7 }, (_, p) => ({ columns: 2, articles: [art(p * 3), art(p * 3 + 1), art(p * 3 + 2)] })) });
  window.otto = (await UI.postJson('api/save_issue.php', { title: 'Otto', data: '', content: c })).id;
  localStorage.setItem('otto', window.otto);`);
const otto = await js(`return localStorage.getItem('otto')`);
await js(`lettera('s')`); await finche(`!bozza().dirty`);
await apri(`index.html?edit=${otto}`); await finche(`bozza().issue.id === ${otto}`); await js(AIUTI); await attendi(500);
const ms = await js(`
  const tempi = [];
  const vera = Ezine.fitScale; let misurate = 0; Ezine.fitScale = (...a) => { misurate++; return vera(...a); };
  scrivi('targetSection', 'colLeft');
  for (let i = 0; i < 5; i++) { const t = performance.now(); $('bwMode').dispatchEvent(new Event('change')); scrivi('newText', 'tasto ' + 'x'.repeat(i + 1)); await new Promise(r => setTimeout(r, 300)); }
  Ezine.fitScale = vera; scrivi('newText', ''); return misurate;`);
verifica('scrivendo si rimisura solo la pagina che cambia', ms <= 6, `${ms} misure per 5 modifiche`);

// ===================================================================
sezione('Archivio');
await apri('archivio.php');
verifica('elenca le uscite', await js(`return document.querySelectorAll('.issue').length`) === 3, await js(`return document.querySelectorAll('.issue').length`));
await js(`scrivi('searchText', 'dimenticato')`);
verifica('la ricerca trova il testo degli articoli mentre si scrive', await finche(`document.querySelectorAll('.issue').length === 1 && document.querySelector('.occ')`));
await js(`scrivi('searchText', '')`); await finche(`document.querySelectorAll('.issue').length === 3`);
await js(`document.querySelector('.issue summary').click(); [...document.querySelectorAll('.issue')][0].querySelector('.menu-box button').click()`);
verifica('un\'uscita si pubblica dal menu', await finche(`document.querySelector('.issue .pub')`));
verifica('...e compaiono anteprima e pacchetto del sito', await js(`return !$('pubDownload').hidden && !$('pubPreview').hidden`));

// ===================================================================
sezione('Telefono');
await schermo(375, 740, true);
const slug = await js(`return (await UI.api('api/publications.php')).items[0].slug`);
await S('Page.navigate', { url: `${BASE}/api/site_preview.php/${slug}.html` }); await finche(`document.querySelector('.newspaper')`); await attendi(200);
const pag = await js(`const p = [...document.querySelectorAll('article *')].find(p => !p.children.length && !/^H/.test(p.tagName) && p.textContent.length > 20) || document.querySelector('article'); return { larga: document.documentElement.scrollWidth, corpo: parseFloat(getComputedStyle(p).fontSize), flusso: [...document.querySelectorAll('.flow')].every(f => getComputedStyle(f).columnCount === '1') }`);
verifica('una pagina pubblicata sta nello schermo, senza scorrere di lato', pag.larga <= 375, pag);
verifica('...con caratteri leggibili e una colonna sola', pag.corpo >= 16 && pag.flusso, pag);
for (const p of ['index.html', 'archivio.php']) {
  await apri(p);
  verifica(`${p} sta nello schermo`, await js(`return document.documentElement.scrollWidth`) <= 375, await js(`return document.documentElement.scrollWidth`));
}
await apri('index.html');
verifica('nell\'editor si vede il modulo e non l\'anteprima', await js(`return $('previewPane').offsetWidth === 0 && $('newText').offsetWidth > 200`));
await js(`document.querySelector('[data-view-btn="preview"]').click()`); await attendi(150);
const tocco = await js(`const r = document.querySelector('.ez-btn').getBoundingClientRect(); return { h: r.height, foglio: $('newspaperPreview').getBoundingClientRect().width }`);
verifica('“Anteprima” mostra il foglio intero', tocco.foglio > 300 && tocco.foglio <= 375, tocco);
verifica('...con comandi abbastanza grandi da toccare', tocco.h >= 22, tocco);

// ===================================================================
verifica('nessun errore JavaScript durante le prove', errori.length === 0, errori.join('\n        '));
const totale = passati + falliti.length;
console.log('\n' + '─'.repeat(60));
if (falliti.length) {
  console.log(`EDITOR: ${passati}/${totale} superati, ${falliti.length} falliti:`);
  falliti.forEach(f => console.log(`  ✗ ${f}`));
} else console.log(`EDITOR: tutti i ${totale} test superati`);
fine(falliti.length ? 1 : 0);
