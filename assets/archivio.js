/* archivio.js – l'archivio (archivio.php): elenco, ricerca, etichette,
 * cronologia, pubblicazione, backup. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const { api, postJson, toast, el } = UI;
  const fail = (what, e) => toast(`${what}: ${e.message}`, { type: 'err' });
  let allIssues = [];
  let settings = Ezine.masthead();
  let published = new Map();   // issue_id -> pubblicazione

  const asDate = s => new Date(s.replace(' ', 'T') + 'Z');   // SQLite salva in UTC
  const fmtDate = s => {
    if (!s) return '';
    const d = asDate(s);
    return isNaN(d) ? s : d.toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' });
  };
  const fmtBytes = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  const button = (label, icon, fn, cls) => {
    const b = el('button', cls || '', label);
    b.type = 'button';
    if (icon) b.insertAdjacentHTML('afterbegin', UI.icon(icon));
    b.addEventListener('click', fn);
    return b;
  };

  // ---------- elenco ----------

  const ORDER = {
    modifica: (a, b) => String(b.updated_at).localeCompare(String(a.updated_at)),
    creazione: (a, b) => b.id - a.id,
    titolo: (a, b) => String(a.title).localeCompare(String(b.title), 'it', { numeric: true })
  };

  function renderList(issues, keepOrder) {
    const list = $('issueList');
    list.innerHTML = '';
    $('emptyMsg').hidden = issues.length > 0;
    $('emptyMsg').textContent = allIssues.length
      ? 'Nessuna uscita corrisponde alla ricerca.'
      : 'L\'archivio è vuoto. Componi un numero nell\'editor e premi “Archivia”.';
    if (!keepOrder) issues = [...issues].sort(ORDER[$('sortBy').value]);
    for (const issue of issues) list.appendChild(issueCard(issue));
  }

  function issueCard(issue) {
    const card = el('article', 'issue');
    const main = el('div', 'issue-main');
    const h = el('h2');
    const a = el('a', '', issue.title);
    a.href = `index.html?edit=${issue.id}`;
    a.title = 'Apri nell\'editor';
    h.appendChild(a);
    const pub = published.get(issue.id);
    if (pub) {
      const s = el('span', 'pub' + (pub.stale ? ' stale' : ''), pub.stale ? 'da ripubblicare' : 'pubblicata');
      s.title = `${pub.slug}.html · pubblicata il ${fmtDate(pub.published_at)}${pub.stale ? ' · modificata dopo la pubblicazione' : ''}`;
      h.append(' ', s);
    }
    const parole = issue.word_count == null ? '' : `${Number(issue.word_count).toLocaleString('it-IT')} parole`;
    const meta = el('p', 'issue-meta', [`#${issue.id}`, issue.data, parole, `modificata ${fmtDate(issue.updated_at)}`].filter(Boolean).join(' · '));
    meta.title = issue.char_count == null ? '' : `${Number(issue.char_count).toLocaleString('it-IT')} caratteri`;
    if (issue.occorrenze) meta.append(' · ', el('b', 'occ', issue.occorrenze === 1 ? 'trovato 1 volta' : `trovato ${issue.occorrenze} volte`));
    const tags = el('div');
    tagsCell(tags, issue);
    main.append(h, meta, tags);

    const acts = el('div', 'issue-acts');
    acts.append(
      button('Modifica', 'edit', () => { location.href = `index.html?edit=${issue.id}`; }, 'primary'),
      button('Leggi', 'eye', () => openRendered(issue.id, false)),
      menu(issue, pub));
    card.append(main, acts);
    return card;
  }

  // Le azioni meno frequenti stanno in un menu: a vista ne restano due.
  function menu(issue, pub) {
    const d = el('details', 'menu');
    const s = el('summary');
    s.innerHTML = UI.icon('more');
    s.title = 'Altre azioni'; s.setAttribute('aria-label', `Altre azioni per “${issue.title}”`);
    const box = el('div', 'menu-box');
    const add = (label, icon, fn, cls) => box.appendChild(button(label, icon, () => { d.open = false; fn(); }, cls));
    if (pub) {
      add(pub.stale ? 'Ripubblica le modifiche' : 'Ripubblica', 'globe', () => publish(issue));
      add('Ritira dal sito', 'hide', () => unpublish(issue));
    } else add('Pubblica nel sito', 'globe', () => publish(issue));
    add('Stampa', 'print', () => openRendered(issue.id, true));
    add('Usa per un nuovo numero', 'copy', () => { location.href = `index.html?from=${issue.id}`; });
    add('Cronologia', 'clock', () => showRevisions(issue));
    add('Elimina', 'delete', () => deleteIssue(issue), 'danger');
    d.append(s, box);
    d.addEventListener('keydown', e => { if (e.key === 'Escape' && d.open) { d.open = false; s.focus(); } });
    return d;
  }

  async function loadPublications() {
    try {
      const r = await api('api/publications.php');
      published = new Map(r.items.map(p => [p.issue_id, p]));
      $('pubUrl').value = r.config.publicUrl;
      $('pubNoindex').checked = r.config.noindex;
      const n = r.items.length, stale = r.items.filter(p => p.stale).length;
      $('pubSummary').textContent = n
        ? `${n} uscit${n === 1 ? 'a pubblicata' : 'e pubblicate'}${stale ? `, di cui ${stale} modificat${stale === 1 ? 'a' : 'e'} dopo la pubblicazione: va ripubblicat${stale === 1 ? 'a' : 'e'} per aggiornare il sito` : ''}.`
        : 'Nessuna uscita pubblicata: scegli “Pubblica nel sito” dal menu di un\'uscita.';
      $('pubDownload').hidden = $('pubPreview').hidden = n === 0;
      const contatto = (settings.contact || '').trim();
      $('pubContactNote').hidden = !contatto;
      $('pubContactNote').textContent = `Le pagine pubblicate mostrano il contatto “${contatto}” impostato nella testata. Se non vuoi diffonderlo, svuota il campo nell'editor e ripubblica.`;
    } catch (e) { $('pubSummary').textContent = 'Stato della pubblicazione non disponibile: ' + e.message; }
  }

  function externalImages(content) {
    const c = Ezine.normalize(content);
    const arts = [c.fullWidth, ...c.colLeft, ...c.colRight, ...c.pages.flatMap(p => p.articles)].filter(Boolean);
    return arts.filter(a => /^https?:\/\//i.test(a.image || '')).map(a => a.image);
  }

  async function publish(issue) {
    try {
      const r = await api(`api/load_issue.php?id=${issue.id}`);
      const ext = externalImages(r.content);
      if (ext.length && !await UI.confirm(ext.length === 1 ? 'C\'è un\'immagine esterna' : `Ci sono ${ext.length} immagini esterne`,
        'Nel sito pubblicato non si vedrà: i lettori dovrebbero scaricarla da un sito terzo, che ne vedrebbe l\'indirizzo IP. Per includerla, caricala nell\'editor.', 'Pubblica comunque')) return;
      const mh = r.content.masthead || settings;
      const h = Ezine.normalize(r.content).header;
      const html = await Ezine.exportDocument(r.content, mh, { title: `${Ezine.masthead(mh).fullName} – Anno ${h.anno} N. ${h.numero}` });
      const out = await postJson('api/publish.php', { issue_id: issue.id, html });
      await loadPublications();
      refreshList();
      toast(`Uscita #${issue.id} pubblicata come ${out.slug}.html. Scarica di nuovo il sito per aggiornare la copia online.`, { ms: 9000 });
    } catch (e) { fail('Pubblicazione non riuscita', e); }
  }

  async function unpublish(issue) {
    if (!await UI.confirm(`Ritirare “${issue.title}” dal sito?`, 'Sparirà dal prossimo pacchetto scaricato. Le copie già caricate online vanno aggiornate a mano.', 'Ritira', 'danger')) return;
    try {
      await postJson('api/publish.php', { issue_id: issue.id, action: 'unpublish' });
      await loadPublications();
      refreshList();
      toast(`Uscita #${issue.id} ritirata.`);
    } catch (e) { fail('Ritiro non riuscito', e); }
  }

  async function savePublishing() {
    try {
      const r = await postJson('api/publications.php', { config: { publicUrl: $('pubUrl').value.trim(), noindex: $('pubNoindex').checked } });
      $('pubUrl').value = r.config.publicUrl;
      toast('Impostazioni del sito salvate.' + (r.config.publicUrl ? ' Il pacchetto includerà il feed RSS.' : ' Senza indirizzo pubblico il pacchetto non include il feed RSS.'));
    } catch (e) { fail('Impostazioni non salvate', e); }
  }

  async function loadIssues() {
    await loadPublications();
    try {
      allIssues = await api('api/list_issues.php');
      const n = allIssues.length;
      $('count').textContent = n ? `Archivio · ${n} ${n === 1 ? 'uscita' : 'uscite'}` : 'Archivio';
      renderTagBar();
      refreshList();
    } catch (e) {
      $('emptyMsg').hidden = false;
      $('emptyMsg').textContent = 'Archivio non disponibile: ' + e.message;
    }
    loadKeywords();
  }

  async function loadKeywords() {
    const span = $('cloudSpan');
    try {
      const words = await api('api/keywords.php');
      span.innerHTML = '';
      $('cloud').hidden = !words.length;
      for (const { word, count } of words) {
        const b = button(word, '', () => {
          if (b.getAttribute('aria-pressed') === 'true') { resetSearch(); return; }
          $('searchText').value = word;
          search(true);
        }, 'keyword');
        b.dataset.word = word;
        b.setAttribute('aria-pressed', String(lastWholeWord && $('searchText').value === word));
        b.title = `Mostra le uscite che contengono «${word}», dalla più ricca di occorrenze`;
        b.append(' ', el('small', '', count));
        span.appendChild(b);
      }
    } catch (e) { span.textContent = 'non disponibile.'; }
  }

  // Apre l'uscita in una finestra; le uscite archiviate usano la testata con cui
  // sono state salvate, non quella attuale.
  async function openRendered(id, print, revisionId) {
    const w = window.open('', '_blank');
    if (!w) { toast('Il browser ha bloccato la finestra: consenti i pop-up per questo sito.', { type: 'err' }); return; }
    w.document.write('<p style="font:16px sans-serif;padding:2rem">Caricamento…</p>');
    try {
      const r = revisionId ? await api(`api/revisions.php?id=${revisionId}`) : await api(`api/load_issue.php?id=${id}`);
      const mh = r.content && r.content.masthead ? r.content.masthead : settings;
      const title = revisionId ? `Uscita ${id} – versione del ${fmtDate(r.saved_at)}` : `Uscita ${id} – ${r.title}`;
      const html = print
        ? await Ezine.printDocument(r.content, mh, { title })
        : await Ezine.exportDocument(r.content, mh, { title });
      w.document.open(); w.document.write(html); w.document.close();
    } catch (e) {
      w.close();
      fail(`Impossibile aprire l'uscita ${id}`, e);
    }
  }

  async function deleteIssue(issue) {
    const pubNote = published.has(issue.id) ? '\n\nÈ pubblicata: sparirà anche dal sito al prossimo pacchetto.' : '';
    if (!await UI.confirm(`Eliminare “${issue.title}”?`, `L'uscita #${issue.id} e la sua cronologia verranno eliminate. Si recuperano solo da un backup.${pubNote}`, 'Elimina', 'danger')) return;
    try { await postJson('api/delete_issue.php', { id: issue.id }); await loadIssues(); toast(`Uscita #${issue.id} eliminata.`); }
    catch (e) { fail('Eliminazione non riuscita', e); }
  }

  async function showRevisions(issue) {
    let revs;
    try { revs = await api(`api/revisions.php?issue_id=${issue.id}`); }
    catch (e) { fail('Cronologia non disponibile', e); return; }
    const chosen = await UI.ask({
      title: `Cronologia di “${issue.title}”`, wide: true,
      text: revs.length
        ? 'Ogni aggiornamento conserva la versione che stava sostituendo (fino a 30). Ripristinarne una salva prima quella attuale, quindi si può sempre tornare indietro.'
        : 'Nessuna versione precedente: la cronologia si riempie ogni volta che archivi di nuovo l\'uscita.',
      body: close => {
        const box = el('div');
        for (const r of revs) {
          const row = el('div', 'rev');
          row.append(el('span', '', [fmtDate(r.saved_at), r.title, r.reason].filter(Boolean).join(' · ')),
            button('Leggi', 'eye', () => openRendered(issue.id, false, r.id)),
            button('Ripristina', 'reset', () => close(r)));
          box.appendChild(row);
        }
        return box;
      },
      buttons: [{ label: 'Chiudi', value: null }]
    });
    if (!chosen) return;
    if (!await UI.confirm('Ripristinare questa versione?', `Quella del ${fmtDate(chosen.saved_at)} prenderà il posto dell'attuale, che resterà nella cronologia.`, 'Ripristina')) return;
    try {
      await postJson('api/restore_revision.php', { revision_id: chosen.id });
      await loadIssues();
      toast('Versione ripristinata. Quella che c\'era prima è ora nella cronologia.');
    } catch (e) { fail('Ripristino non riuscito', e); }
  }

  // ---------- etichette ----------

  let tagFilter = '';   // etichetta scelta nella barra, in minuscolo ('' = nessuna)

  function tagsCell(box, issue) {
    box.className = 'tags';
    box.innerHTML = '';
    for (const t of issue.tags || []) {
      const on = tagFilter === t.toLowerCase();
      const b = button(t, '', () => setTagFilter(on ? '' : t.toLowerCase()), 'tag');
      b.title = on ? 'Togli il filtro' : `Mostra solo le uscite con l'etichetta «${t}»`;
      b.setAttribute('aria-pressed', String(on));
      box.appendChild(b);
    }
    const has = issue.tags && issue.tags.length;
    const edit = button(has ? '' : 'Aggiungi etichette', 'tag', () => editTags(box, issue), 'tag-edit');
    edit.title = has ? 'Modifica le etichette' : '';
    edit.setAttribute('aria-label', `${has ? 'Modifica' : 'Aggiungi'} etichette di “${issue.title}”`);
    box.appendChild(edit);
  }

  // Modifica sul posto: Invio salva, Esc annulla, uscendo dal campo salva.
  function editTags(box, issue) {
    box.innerHTML = '';
    const input = el('input');
    input.value = (issue.tags || []).join(', ');
    input.setAttribute('list', 'tagList');
    input.setAttribute('aria-label', `Etichette di “${issue.title}”, separate da virgole`);
    input.placeholder = 'satira, inchiesta…';
    box.append(input, el('div', 'hint', 'Separate da virgole · Invio salva · Esc annulla'));
    input.focus();
    let finito = false;
    const chiudi = async salva => {
      if (finito) return;
      finito = true;
      if (salva) {
        try {
          const r = await postJson('api/issue_tags.php', { id: issue.id, tags: input.value });
          for (const i of allIssues) if (i.id === issue.id) i.tags = r.tags;
          issue.tags = r.tags;
        } catch (e) { fail('Etichette non salvate', e); }
      }
      renderTagBar();
      tagsCell(box, issue);
      // un'uscita che non ha più l'etichetta filtrata esce dall'elenco
      if (salva && tagFilter) refreshList();
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); chiudi(true); }
      if (e.key === 'Escape') { e.preventDefault(); chiudi(false); }
    });
    input.addEventListener('blur', () => chiudi(true));
  }

  // Barra delle etichette: tutte quelle in archivio, con quante uscite le usano.
  function renderTagBar() {
    const conta = new Map();
    for (const i of allIssues) {
      for (const t of i.tags || []) {
        const k = t.toLowerCase();
        if (!conta.has(k)) conta.set(k, { nome: t, n: 0 });
        conta.get(k).n++;
      }
    }
    if (tagFilter && !conta.has(tagFilter)) tagFilter = '';
    const voci = [...conta.entries()].sort((a, b) => a[1].nome.localeCompare(b[1].nome, 'it'));
    $('tagBar').hidden = voci.length === 0;
    $('tagBar').innerHTML = '';
    $('tagList').innerHTML = '';
    for (const [k, { nome, n }] of voci) {
      const b = button(nome, '', () => setTagFilter(tagFilter === k ? '' : k), 'tag');
      b.append(' ', el('small', '', n));
      b.setAttribute('aria-pressed', String(tagFilter === k));
      b.title = tagFilter === k ? 'Togli il filtro' : `Mostra solo le uscite con l'etichetta «${nome}»`;
      $('tagBar').appendChild(b);
      $('tagList').appendChild(new Option(nome));
    }
  }

  function setTagFilter(k) {
    tagFilter = k;
    renderTagBar();
    search(lastWholeWord);
  }

  // ---------- ricerca ----------

  // Con wholeWord (clic su una parola della nuvola) cerca la parola intera solo
  // negli articoli, come la conta la nuvola; dalla casella di ricerca trova
  // anche pezzi di parola e guarda pure titolo e data. In entrambi i casi le
  // uscite arrivano ordinate da quella in cui il testo compare più volte.
  let lastWholeWord = false, searchId = 0;
  async function search(wholeWord = false) {
    const q = $('searchText').value.trim();
    lastWholeWord = wholeWord === true && !!q;
    const mine = ++searchId;
    let filtered = allIssues;
    if (q) {
      const qs = new URLSearchParams({ q, ordina: 'occorrenze' });
      if (lastWholeWord) qs.set('parola', '1');
      try { filtered = await api('api/search_issues.php?' + qs); }
      catch (e) { fail('Ricerca non riuscita', e); return; }
      if (mine !== searchId) return;      // nel frattempo si è cercato altro
    }
    if (tagFilter) filtered = filtered.filter(i => (i.tags || []).some(t => t.toLowerCase() === tagFilter));
    for (const b of document.querySelectorAll('button.keyword')) {
      b.setAttribute('aria-pressed', String(lastWholeWord && b.dataset.word === q));
    }
    const info = $('filterInfo');
    info.hidden = !q && !tagFilter;
    if (!info.hidden) {
      const nomeTag = tagFilter && ((allIssues.flatMap(i => i.tags || []).find(t => t.toLowerCase() === tagFilter)) || tagFilter);
      const cosa = [q && `«${q}»${lastWholeWord ? ' (parola intera, negli articoli)' : ''}`,
                    tagFilter && `etichetta «${nomeTag}»`].filter(Boolean).join(' e ');
      info.textContent = `${filtered.length} ${filtered.length === 1 ? 'uscita' : 'uscite'} per ${cosa}${q ? ', dalla più ricca di occorrenze' : ''}. `;
      info.appendChild(button('Mostra tutte', '', resetSearch));
    }
    $('sortBy').disabled = !!q;
    renderList(filtered, !!q);
  }

  // Dopo una modifica (pubblica, ritira, elimina) ridisegna l'elenco senza
  // perdere il filtro attivo.
  function refreshList() {
    if ($('searchText').value.trim() || tagFilter) search(lastWholeWord);
    else { $('filterInfo').hidden = true; $('sortBy').disabled = false; renderList(allIssues); }
  }

  function resetSearch() {
    $('searchText').value = '';
    tagFilter = '';
    renderTagBar();
    search();
  }

  // ---------- backup, ripristino, pulizia ----------

  async function restore() {
    const f = $('restoreFile').files[0];
    if (!f) { toast('Scegli prima un file di backup (.zip).', { type: 'warn' }); return; }
    const fd = new FormData();
    fd.append('backup', f);
    if ($('restoreSettings').checked) fd.append('restore_settings', '1');
    $('restoreBtn').disabled = true;
    $('restoreResult').textContent = 'Ripristino in corso…';
    try {
      const r = await api('api/restore_backup.php', { method: 'POST', body: fd });
      $('restoreResult').textContent =
        `Uscite aggiunte: ${r.issues_imported} (già presenti, saltate: ${r.issues_skipped})\n` +
        `Versioni in cronologia: ${r.revisions_imported}\n` +
        `Pubblicazioni: ${r.publications_imported}\n` +
        `Articoli in attesa e modelli: ${r.deposito_imported}\n` +
        `Immagini aggiunte: ${r.images_imported} (già presenti: ${r.images_skipped}${r.images_invalid ? `, non valide: ${r.images_invalid}` : ''})\n` +
        `Impostazioni: ${r.settings_restored ? 'ripristinate' : 'invariate'}`;
      loadIssues();
    } catch (e) { $('restoreResult').textContent = 'Ripristino non riuscito: ' + e.message; }
    finally { $('restoreBtn').disabled = false; }
  }

  async function cleanupCheck() {
    $('cleanupResult').textContent = 'Controllo…';
    try {
      const r = await api('api/cleanup_images.php');
      $('cleanupDoBtn').hidden = r.count === 0;
      $('cleanupResult').textContent = r.count
        ? `${r.count} immagin${r.count === 1 ? 'e non più usata' : 'i non più usate'} (${fmtBytes(r.bytes)}). ${r.in_use} in uso, non verranno toccate.`
        : `Nessuna immagine inutilizzata. ${r.in_use} in uso.`;
    } catch (e) { $('cleanupResult').textContent = 'Controllo non riuscito: ' + e.message; }
  }

  async function cleanupDo() {
    if (!await UI.confirm('Eliminare le immagini inutilizzate?', 'Spariranno anche da “Già caricate”. Si recuperano solo da un backup.', 'Elimina', 'danger')) return;
    try {
      const r = await postJson('api/cleanup_images.php', { confirm: true });
      $('cleanupDoBtn').hidden = true;
      $('cleanupResult').textContent = `Eliminate ${r.deleted} immagini (${fmtBytes(r.bytes)}).`;
    } catch (e) { $('cleanupResult').textContent = 'Eliminazione non riuscita: ' + e.message; }
  }

  // ---------- avvio ----------

  let typing = 0;
  $('searchText').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(search, 250); });
  $('searchForm').addEventListener('submit', e => { e.preventDefault(); clearTimeout(typing); search(); });
  $('sortBy').addEventListener('change', refreshList);
  $('restoreBtn').addEventListener('click', restore);
  $('cleanupCheckBtn').addEventListener('click', cleanupCheck);
  $('cleanupDoBtn').addEventListener('click', cleanupDo);
  $('pubSaveBtn').addEventListener('click', savePublishing);
  // un menu aperto si chiude cliccando altrove o aprendone un altro
  document.addEventListener('click', e => {
    for (const d of document.querySelectorAll('details.menu[open]')) if (!d.contains(e.target)) d.open = false;
  });

  (async () => {
    UI.icons();
    try { settings = Ezine.masthead((await api('api/settings.php')).masthead); } catch (e) { /* valori neutri */ }
    document.title = `Archivio – ${settings.fullName}`;
    $('pageTitle').textContent = settings.fullName;
    Ezine.favicon(settings.nameA || settings.fullName, '#8b1f1f');
    loadIssues();
  })();
})();
