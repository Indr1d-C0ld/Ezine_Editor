/* editor.js – l'editor (index.html): modulo, anteprima, bozza, archivio, stampa.
 *
 * Una sola fonte di verità, `content`: ogni modifica passa da checkpoint() prima
 * e commit() dopo, così si può annullare. Anche il testo ancora nel modulo fa
 * parte della bozza: ricaricando la pagina o cambiando articolo non si perde.
 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const { api, postJson, toast } = UI;
  const LOCAL_KEY = 'ezine.bozza';

  const STATIC_TARGETS = [
    ['fullWidth', 'Prima pagina – a tutta larghezza'],
    ['colLeft', 'Prima pagina – sinistra'],
    ['colRight', 'Prima pagina – destra'],
    ['straight', 'Riquadro in evidenza'],
    ['roundup', 'Colonna 1 (nuova voce)'],
    ['letters', 'Colonna 2 (nuova voce)'],
    ['fight', 'Colonna 3 (nuova voce)'],
    ['fakeAd', 'Consiglio'],
    ['nextIssue', 'Prossimo numero (piè di pagina)'],
    ['rubric', 'Rubrica fissa (piè di pagina)']
  ];
  const SINGLE = ['straight', 'fakeAd', 'nextIssue', 'rubric'];   // un solo testo: si modifica, non si aggiunge
  const DEFAULT_STRAIGHT = '<strong>Ignazio “Naz” Marra</strong> – La tua playlist non ti appartiene. Se ti ritrovi a canticchiare tormentoni prodotti in serie da algoritmi svedesi, potresti essere bersaglio di un attacco armonico indotto. Smettetela di ballare, ragazzi. Iniziate a dubitare.';

  let content = null;          // il numero in lavorazione (fonte di verità)
  let mh = Ezine.masthead();   // impostazioni della testata
  let issue = { id: null, updatedAt: null };  // uscita d'archivio collegata
  let dirty = false;           // modifiche non ancora archiviate
  let editing = null;          // { loc, index } quando si modifica un elemento esistente
  let formImage = { image: '', imageOriginal: '', imageBaked: false };
  let formBase = '';           // com'era il modulo appena aperto: serve a sapere se è cambiato
  let formGen = 0;             // cambia ogni volta che il modulo passa ad altro
  let formStash = null;        // voce "in attesa" da cui viene il testo nel modulo

  // ---------- utilità ----------

  function todayIt() {
    const s = new Date().toLocaleDateString('it-IT', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const timeIt = d => (d || new Date()).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const dateIt = s => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const plain = s => String(s || '').replace(/<[^>]*>/g, '').replace(/\*\*|__/g, '').trim();
  const words = s => (plain(s).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  const fail = (what, e) => toast(`${what}: ${e.message}`, { type: 'err' });

  function exampleContent() {
    return Ezine.normalize({
      header: { anno: 'I', numero: '0', data: todayIt(), titleColor: '#8b1f1f' },
      fullWidth: {
        type: 'article', title: "SPECIALE: UN ARTICOLO A TUTTA LARGHEZZA",
        text: "Questa è una dimostrazione di un articolo che occupa l'intera larghezza della pagina, ideale per notizie di prima pagina o editoriali. Puoi aggiungerlo, modificarlo o eliminarlo con i pulsanti qui sotto.\n\nIl testo può essere suddiviso in più colonne, come nei veri giornali. Prova a selezionare 2 o 3 colonne quando lo modifichi.",
        kicker: '🔥 IN PRIMO PIANO', byline: 'Redazione', image: '', imageFloat: 'none', imagePosition: 'top',
        imageCaption: '', imageStyle: 'normal', fwTitleSize: '3rem', fwTitleAlign: 'center', fwTextAlign: 'justify', fwColumns: '2'
      },
      colLeft: [
        { type: 'article', title: "I tuoi dati nel WC dell'aeroporto?", text: 'Nuove prove suggeriscono che i bagni pubblici degli aeroporti internazionali siano dotati di aspiratori silenziosi per il campionamento del DNA. Un ex tecnico TSA ha rivelato l’esistenza del programma “Project Soggy Swab”.', kicker: '🔍 ESCLUSIVO', byline: 'Redazione', image: '', imageFloat: 'none', imagePosition: 'top', imageCaption: '', imageStyle: 'normal' },
        { type: 'article', title: 'MORTE PER BALLOTTAGGIO', text: 'Un candidato sindaco a Bogotà è stato trascinato per 3 km dietro un carro dei rifiuti dopo aver promesso “trasparenza nei contratti dei rifiuti”.', kicker: '', byline: 'dalla nostra inviata', image: '', imageFloat: 'none', imagePosition: 'top', imageCaption: '', imageStyle: 'normal' }
      ],
      colRight: [
        { type: 'article', title: 'Allarme: serie TV “di qualità” causano strabismo', text: 'I nostri Alpha-scanner hanno rilevato array di particelle subliminali nei segnali 4K di produzioni come Severance e The White Lotus.', kicker: '🛸 CONTROLLO MENTALE', byline: '', image: '', imageFloat: 'none', imagePosition: 'top', imageCaption: '', imageStyle: 'normal' },
        { type: 'article', title: 'ALLARME MUCCHE PAZZE', text: 'L’Europa ci attacca con la malattia della mucca pazza? Un allevatore dell’Iowa accusa la Francia.', kicker: '', byline: '', image: '', imageFloat: 'none', imagePosition: 'top', imageCaption: '', imageStyle: 'normal' }
      ],
      straightFromTheMan: { text: DEFAULT_STRAIGHT },
      roundup: [{ text: '**CLONAZIONE ALIENA** – Embrioni ibridi in Nebraska.' }, { text: '**GUERRA PSICHICA** – Bounty hunter psichici per giornalisti.' }],
      letters: [{ text: '*“Ho scollegato l’antenna dopo il vostro articolo sul 5G”* – Lettore di Catanzaro' }],
      fight: [{ text: 'Distribuisci questo foglio, stampalo e appendilo nei luoghi di ritrovo.' }],
      fakeAd: { text: '⚠️ CONSIGLIO: guardate solo programmi con rating IMDb sotto 5.0', enabled: true, colored: false },
      nextIssue: 'Le miniere di litio in Sardegna e il patto segreto con le EV car',
      fixedRubric: '“Unravel the Mystery” – Il triangolo delle Bermuda',
      pages: []
    });
  }

  // ---------- luoghi del giornale ----------

  const isArticleLoc = loc => ['fullWidth', 'colLeft', 'colRight'].includes(loc) || /^page:\d+$/.test(loc);
  function listOf(d, loc) {
    if (loc === 'colLeft' || loc === 'colRight' || ['roundup', 'letters', 'fight'].includes(loc)) return d[loc];
    const m = /^page:(\d+)$/.exec(loc);
    return m && d.pages[+m[1]] ? d.pages[+m[1]].articles : null;
  }
  function locLabel(loc) {
    const s = STATIC_TARGETS.find(t => t[0] === loc);
    if (s) return s[1];
    const m = /^page:(\d+)$/.exec(loc);
    return m ? `Pagina ${+m[1] + 2}` : loc;
  }

  function itemAt(loc, index) {
    if (loc === 'fullWidth') return content.fullWidth;
    if (loc === 'straight') return { text: content.straightFromTheMan.text };
    if (loc === 'fakeAd') return { text: content.fakeAd.text };
    if (loc === 'nextIssue') return { text: content.nextIssue };
    if (loc === 'rubric') return { text: content.fixedRubric };
    const l = listOf(content, loc);
    return (l && l[index]) || null;
  }
  const allArticles = d => [d.fullWidth, ...d.colLeft, ...d.colRight, ...d.pages.flatMap(p => p.articles)].filter(Boolean);

  // ---------- modulo ----------

  const FIELDS = ['newTitle', 'newText', 'kickerSelect', 'newKicker', 'newByline', 'newImage', 'imageFloat', 'imagePosition',
                  'imageCaption', 'imageStyle', 'fwTitleSize', 'fwTitleAlign', 'fwTextAlign', 'fwColumns'];

  function readForm() {
    const loc = $('targetSection').value;
    const kicker = $('newKicker').value || $('kickerSelect').value;
    const text = $('newText').value;
    const external = $('newImage').value.trim();
    const img = external ? { image: external, imageOriginal: '', imageBaked: false } : formImage;
    const item = {
      type: 'article', title: $('newTitle').value, text, kicker, byline: $('newByline').value,
      image: img.image, imageOriginal: img.imageOriginal, imageBaked: img.imageBaked,
      imageFloat: $('imageFloat').value, imagePosition: $('imagePosition').value,
      imageCaption: $('imageCaption').value, imageStyle: $('imageStyle').value
    };
    if (loc === 'fullWidth') Object.assign(item, {
      fwTitleSize: $('fwTitleSize').value, fwTitleAlign: $('fwTitleAlign').value,
      fwTextAlign: $('fwTextAlign').value, fwColumns: $('fwColumns').value
    });
    return { loc, item, text, colored: $('coloredBg').checked };
  }

  const formIsEmpty = f => !f.item.title.trim() && !f.text.trim() && !f.item.image;
  const markFormClean = () => { formBase = JSON.stringify(readForm()); };
  // C'è qualcosa da perdere? In modifica: è cambiato rispetto all'apertura.
  // Altrimenti: c'è un titolo, un testo o un'immagine non ancora aggiunti.
  const formDirty = () => (editing ? JSON.stringify(readForm()) !== formBase : !formIsEmpty(readForm()));

  // Applica il modulo a una copia del contenuto; restituisce dove è finito l'elemento.
  function applyForm(d, f, edit) {
    const { loc, item, text } = f;
    if (edit && isArticleLoc(edit.loc) && isArticleLoc(loc) && edit.loc !== loc) {
      // destinazione cambiata durante la modifica: l'articolo si sposta
      if (edit.loc === 'fullWidth') d.fullWidth = null; else listOf(d, edit.loc).splice(edit.index, 1);
      edit = null;
    }
    if (loc === 'fullWidth') { d.fullWidth = item; return { loc }; }
    const list = listOf(d, loc);
    if (list && isArticleLoc(loc)) {
      if (edit) { list[edit.index] = item; return { loc, index: edit.index }; }
      list.push(item); return { loc, index: list.length - 1 };
    }
    if (list) {
      if (edit) { list[edit.index] = { text }; return { loc, index: edit.index }; }
      list.push({ text }); return { loc, index: list.length - 1 };
    }
    if (loc === 'straight') d.straightFromTheMan.text = text;
    else if (loc === 'fakeAd') d.fakeAd = { text, enabled: true, colored: f.colored };
    else if (loc === 'nextIssue') d.nextIssue = text;
    else if (loc === 'rubric') d.fixedRubric = text;
    return { loc };
  }

  function resetFields() {
    for (const id of ['newTitle', 'newText', 'newKicker', 'newByline', 'newImage', 'imageCaption']) $(id).value = '';
    $('kickerSelect').value = '';
    $('imageFloat').value = 'none';
    $('imagePosition').value = 'top';
    $('imageStyle').value = 'normal';
    $('coloredBg').checked = false;
    $('fwTitleSize').value = '3rem'; $('fwTitleAlign').value = 'center'; $('fwTextAlign').value = 'justify'; $('fwColumns').value = '2';
    $('imageFile').value = '';
    $('externalBox').open = false;
    formImage = { image: '', imageOriginal: '', imageBaked: false };
    formStash = null;
    formGen++;
  }

  function clearForm() {
    resetFields();
    showImageState();
    markFormClean();
  }

  function fillForm(art) {
    resetFields();
    $('newTitle').value = art.title || '';
    $('newText').value = art.text || '';
    $('newByline').value = art.byline || '';
    const known = [...$('kickerSelect').options].some(o => o.value && o.value === art.kicker);
    if (known) $('kickerSelect').value = art.kicker; else $('newKicker').value = art.kicker || '';
    if (art.image && art.imageOriginal) formImage = { image: art.image, imageOriginal: art.imageOriginal, imageBaked: !!art.imageBaked };
    else if (art.image && /^uploads\//.test(art.image)) formImage = { image: art.image, imageOriginal: art.image, imageBaked: false };
    else if (art.image) { $('newImage').value = art.image; $('externalBox').open = true; }
    $('imageFloat').value = art.imageFloat || 'none';
    $('imagePosition').value = art.imagePosition || 'top';
    $('imageCaption').value = art.imageCaption || '';
    $('imageStyle').value = EzineImages.STYLES[art.imageStyle] ? art.imageStyle : (art.imageStyle === 'bitmap' ? 'dither' : 'normal');
    $('fwTitleSize').value = art.fwTitleSize || '3rem'; $('fwTitleAlign').value = art.fwTitleAlign || 'center';
    $('fwTextAlign').value = art.fwTextAlign || 'justify'; $('fwColumns').value = art.fwColumns || '2';
    showImageState();
  }

  function showWordCount() {
    const n = words($('newText').value);
    $('wordCount').textContent = n ? `${n} ${n === 1 ? 'parola' : 'parole'}` : '';
  }

  function refreshFormVisibility() {
    const loc = $('targetSection').value;
    const article = isArticleLoc(loc);
    document.querySelectorAll('[data-for="article"]').forEach(el => { el.hidden = !article; });
    $('fullwidthExtra').hidden = loc !== 'fullWidth';
    $('coloredRow').hidden = loc !== 'fakeAd';
    $('parkBtn').hidden = !article;
    $('addContentBtn').textContent = editing || SINGLE.includes(loc) ? 'Aggiorna' : 'Aggiungi';
    $('editStatus').hidden = !editing;
    $('cancelEditBtn').hidden = !editing;
    if (editing) {
      $('editStatus').textContent = `Stai modificando: ${locLabel(editing.loc)}${editing.index != null ? `, ${isArticleLoc(editing.loc) ? 'articolo' : 'voce'} ${editing.index + 1}` : ''}`;
    }
    // durante la modifica si può spostare un articolo, ma non trasformarlo in altro
    [...$('targetSection').options].forEach(o => {
      o.disabled = !!editing && (isArticleLoc(editing.loc) ? !isArticleLoc(o.value) : o.value !== editing.loc);
    });
    showWordCount();
  }

  function rebuildTargets() {
    const sel = $('targetSection');
    const prev = sel.value || 'colLeft';
    sel.innerHTML = '';
    for (const [v, t] of STATIC_TARGETS) sel.add(new Option(t, v));
    content.pages.forEach((p, i) => sel.add(new Option(`Pagina ${i + 2}${p.title ? ' – ' + plain(p.title) : ''}`, `page:${i}`)));
    sel.value = [...sel.options].some(o => o.value === prev) ? prev : 'colLeft';
  }

  function openInForm(loc, index) {
    const art = itemAt(loc, index);
    if (!art) return;
    editing = null;
    $('targetSection').value = loc;
    fillForm(art);
    if (loc === 'fakeAd') $('coloredBg').checked = !!content.fakeAd.colored;
    editing = { loc, index: index == null ? null : index };
    markFormClean();
    refreshFormVisibility();
    showTab('write'); showView('write');
    renderPreview();
    saveLocal();
    $('newText').focus();
  }

  function endEdit() {
    editing = null;
    clearForm();
    refreshFormVisibility();
  }

  // Applica le modifiche in corso su un elemento esistente. Si chiama prima di
  // ogni azione che porterebbe altrove: l'anteprima le mostra già, quindi dopo
  // questo passaggio numero e anteprima coincidono e gli indici tornano.
  function flushEdit() {
    if (!editing) return;
    if (formDirty()) {
      const loc = editing.loc;
      checkpoint(`modifica in ${locLabel(loc)}`);
      applyForm(content, readForm(), editing);
      endEdit();
      commit();
      toast(`Modifiche applicate: ${locLabel(loc)}.`);
    } else endEdit();
  }

  // Prima di lasciare il modulo. Restituisce false se si preferisce restare.
  async function settleForm() {
    if (editing) { flushEdit(); return true; }
    if (!formDirty()) return true;
    const f = readForm();
    const v = await UI.ask({
      title: 'C\'è un testo non ancora aggiunto',
      text: `“${(plain(f.item.title) || plain(f.text) || 'Immagine senza testo').slice(0, 80)}” è nel modulo ma non nel numero.`,
      buttons: [{ label: 'Annulla', value: null }, { label: 'Scartalo', value: 'drop', kind: 'danger' },
                { label: 'Aggiungilo', value: 'add', kind: 'primary' }]
    });
    if (v === 'add') return addOrUpdate();
    if (v === 'drop') { endEdit(); renderPreview(); saveLocal(); return true; }
    return false;
  }

  async function addOrUpdate() {
    if (imageBusy) { toast('Aspetta la fine del caricamento dell\'immagine.', { type: 'warn' }); return false; }
    const f = readForm();
    if (!f.text.trim() && !f.item.image && !SINGLE.includes(f.loc)) {
      toast('Scrivi almeno il testo, o aggiungi un\'immagine.', { type: 'warn' });
      showTab('write'); showView('write'); $('newText').focus();
      return false;
    }
    if (f.loc === 'fullWidth' && content.fullWidth && !(editing && editing.loc === 'fullWidth')) {
      const ok = await UI.confirm('Sostituire l\'articolo a tutta larghezza?',
        `In quella posizione c'è già “${plain(content.fullWidth.title) || 'un articolo'}”. Ce ne sta uno solo.`, 'Sostituisci');
      if (!ok) return false;
    }
    const wasEditing = !!editing, stash = formStash;
    checkpoint(wasEditing ? `modifica in ${locLabel(editing.loc)}` : `aggiunta in ${locLabel(f.loc)}`);
    applyForm(content, f, editing);
    endEdit();
    commit();
    toast(wasEditing || SINGLE.includes(f.loc) ? 'Aggiornato.' : `Aggiunto: ${locLabel(f.loc)}.`, { ms: 2500 });
    if (stash) postJson('api/deposito.php', { id: stash, azione: 'usato' }).then(loadStash).catch(() => { /* resta solo senza il segno */ });
    return true;
  }

  // ---------- articoli in attesa ----------

  let stashItems = [];
  async function loadStash() {
    try { stashItems = await api('api/deposito.php?tipo=articolo'); }
    catch (e) { $('stashList').textContent = 'Elenco non disponibile: ' + e.message; return; }
    const waiting = stashItems.filter(s => !s.usato_il).length;
    $('stashCount').hidden = !waiting;
    $('stashCount').textContent = waiting;
    const box = $('stashList');
    box.innerHTML = '';
    if (!stashItems.length) {
      box.appendChild(UI.el('div', 'item-empty', 'Ancora niente. Scrivi un articolo e premi “Metti da parte”.'));
      return;
    }
    for (const s of stashItems) {
      const row = itemRow(s.titolo, `${s.parole} parole · ${dateIt(s.created_at)}${s.usato_il ? ` · usato il ${dateIt(s.usato_il)}` : ''}`);
      row.classList.toggle('used', !!s.usato_il);
      row.append(smallBtn('Usa', '', () => useStash(s)), smallBtn('', 'delete', () => removeStored(s, 'articolo'), `Elimina “${s.titolo}”`));
      box.appendChild(row);
    }
  }

  function itemRow(title, sub) {
    const row = UI.el('div', 'item'), t = UI.el('div');
    t.append(UI.el('strong', '', title), UI.el('small', '', sub));
    row.appendChild(t);
    return row;
  }
  function smallBtn(label, icon, fn, title) {
    const b = UI.el('button', label ? '' : 'icon-only', label);
    b.type = 'button';
    if (icon) b.insertAdjacentHTML('afterbegin', UI.icon(icon));
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    b.addEventListener('click', fn);
    return b;
  }

  async function useStash(s) {
    if (!await settleForm()) return;
    if (!isArticleLoc($('targetSection').value)) $('targetSection').value = 'colLeft';
    fillForm(s.contenuto);
    formStash = s.id;
    refreshFormVisibility();
    showTab('write');
    renderPreview();
    saveDraftSoon();
    toast('Articolo nel modulo: scegli dove va e premi “Aggiungi”.');
  }

  async function removeStored(s, tipo) {
    const what = tipo === 'articolo' ? 'questo articolo in attesa' : 'questo modello';
    if (!await UI.confirm(`Eliminare ${what}?`, `“${s.titolo}” verrà eliminato definitivamente.`, 'Elimina', 'danger')) return;
    try {
      await postJson('api/deposito.php', { id: s.id, azione: 'elimina' });
      await (tipo === 'articolo' ? loadStash() : loadTemplates());
    } catch (e) { fail('Eliminazione non riuscita', e); }
  }

  const stashTitle = a => plain(a.title) || plain(a.text).slice(0, 60) || 'Immagine senza testo';
  const storeArticle = a => postJson('api/deposito.php', { tipo: 'articolo', titolo: stashTitle(a), contenuto: a });

  // Dal modulo: un testo nuovo lascia il modulo, un articolo del numero lascia il numero.
  async function parkForm() {
    if (imageBusy) { toast('Aspetta la fine del caricamento dell\'immagine.', { type: 'warn' }); return; }
    const f = readForm();
    if (formIsEmpty(f)) { toast('Il modulo è vuoto: scrivi qualcosa da mettere da parte.', { type: 'warn' }); return; }
    if (editing) {
      const at = editing;
      if (!await parkAway(at.loc, at.index, f.item)) return;
    } else {
      try { await storeArticle(f.item); } catch (e) { fail('Articolo non messo da parte', e); return; }
      endEdit(); renderPreview(); saveDraftSoon();
      toast('Messo da parte: lo trovi in “In attesa”.');
    }
    loadStash();
  }

  async function parkAway(loc, index, item) {
    try { await storeArticle(item); } catch (e) { fail('Articolo non messo da parte', e); return false; }
    editing = null; clearForm();
    checkpoint(`messo da parte da ${locLabel(loc)}`);
    if (loc === 'fullWidth') content.fullWidth = null; else listOf(content, loc).splice(index, 1);
    commit();
    undoToast('Tolto dal numero e messo “In attesa”.');
    return true;
  }

  // ---------- immagini ----------

  function showImageState() {
    const external = $('newImage').value.trim();
    const local = !external && formImage.image;
    $('imageThumbBox').hidden = !local;
    if (local) {
      $('imageThumb').src = formImage.image;
      $('imageInfo').textContent = formImage.imageBaked ? 'Stile applicato ai pixel: resta uguale in stampa e in fotocopia.' : 'Caricata, senza metadati.';
    }
    $('imageOptions').hidden = !local && !external;
    $('externalWarn').hidden = !/^https?:\/\//i.test(external);
  }

  let imageBusy = false;
  function setBusy(on, msg) {
    imageBusy = on;
    for (const id of ['addContentBtn', 'imageStyle', 'imagePick', 'imageLibrary', 'parkBtn']) $(id).disabled = on;
    if (msg) $('imageInfo').textContent = msg;
    if (on) $('imageThumbBox').hidden = false;
  }

  async function applyImageStyle() {
    const gen = formGen;
    if (formImage.imageOriginal) {
      const style = $('imageStyle').value;
      if (style === 'normal') {
        formImage.image = formImage.imageOriginal; formImage.imageBaked = false;
      } else {
        setBusy(true, 'Applico lo stile…');
        try {
          const up = await EzineImages.upload(await EzineImages.stylize(formImage.imageOriginal, style), style);
          sizes[up.url] = [up.width, up.height];
          if (gen === formGen) { formImage.image = up.url; formImage.imageBaked = true; }
        } catch (e) {
          fail('Stile non applicato', e);
          if (gen === formGen) {
            $('imageStyle').value = 'normal';
            formImage.image = formImage.imageOriginal; formImage.imageBaked = false;
          }
        } finally { setBusy(false); }
      }
    }
    if (gen !== formGen) { showImageState(); return; }
    showImageState();
    onFormChange();
  }

  async function onImageFile(file) {
    if (!file) return;
    if (imageBusy) { toast('Un\'altra immagine è in caricamento.', { type: 'warn' }); return; }
    const gen = formGen;
    setBusy(true, 'Preparo l\'immagine…');
    try {
      const up = await EzineImages.upload(await EzineImages.prepare(file));
      sizes[up.url] = [up.width, up.height];
      setBusy(false);
      // nel frattempo si è passati a un altro articolo: non la si mette lì
      if (gen !== formGen) { showImageState(); toast('Immagine caricata: la trovi in “Già caricate”.'); return; }
      $('newImage').value = '';
      formImage = { image: up.url, imageOriginal: up.url, imageBaked: false };
      await applyImageStyle();
    } catch (e) {
      setBusy(false);
      fail('Caricamento non riuscito', e);
      showImageState();
    } finally { $('imageFile').value = ''; }
  }

  async function pickFromLibrary() {
    let list;
    try { list = await api('api/images.php'); } catch (e) { fail('Libreria non disponibile', e); return; }
    if (!list.length) { toast('Non hai ancora caricato immagini.', { type: 'warn' }); return; }
    const gen = formGen;
    const url = await UI.ask({
      title: 'Immagini già caricate', wide: true,
      text: `${list.length} ${list.length === 1 ? 'immagine' : 'immagini'}, dalla più recente. Sono gli originali: lo stile si sceglie dopo.`,
      body: close => {
        const g = UI.el('div', 'gallery');
        list.forEach((im, i) => {
          const b = UI.el('button');
          b.type = 'button';
          b.setAttribute('aria-label', `Immagine ${i + 1}, ${im.width} per ${im.height} pixel`);
          const pic = UI.el('img');
          pic.loading = 'lazy'; pic.alt = ''; pic.src = 'api/images.php?miniatura=' + im.name;
          b.append(pic, UI.el('span', '', `${im.width} × ${im.height}${im.in_use ? '' : ' · non usata'}`));
          b.addEventListener('click', () => close(im.url));
          g.appendChild(b);
        });
        return g;
      },
      buttons: [{ label: 'Annulla', value: null }]
    });
    if (!url || gen !== formGen) return;
    $('newImage').value = '';
    formImage = { image: url, imageOriginal: url, imageBaked: false };
    applyImageStyle();
  }

  // ---------- misure delle immagini ----------

  // Una pagina si può misurare solo sapendo quanto sono alte le sue immagini.
  // Le misure si leggono una volta e si passano al motore, che le scrive nei
  // tag: il risultato è giusto anche se il file non è ancora arrivato.
  const sizes = {};                 // percorso -> [larghezza, altezza]; [0, 0] = non si carica
  const loadingSizes = new Map();
  function loadSizes(d) {
    for (const a of allArticles(d)) {
      const src = a.image;
      if (!src || sizes[src] || loadingSizes.has(src)) continue;
      loadingSizes.set(src, new Promise(done => {
        const img = new Image();
        const end = (w, h) => { clearTimeout(t); sizes[src] = [w, h]; loadingSizes.delete(src); done(); renderPreviewSoon(); };
        const t = setTimeout(() => end(0, 0), 15000);
        img.onload = () => end(img.naturalWidth, img.naturalHeight);
        img.onerror = () => end(0, 0);
        img.src = src;
      }));
    }
  }
  const sizesKnown = d => allArticles(d).every(a => !a.image || sizes[a.image]);
  async function imagesReady() {
    loadSizes(content);
    await Promise.all([...loadingSizes.values()]);
    renderPreview();
  }

  // ---------- anteprima ----------

  function previewContent() {
    const f = readForm();
    if (!editing && formIsEmpty(f)) return { d: content, ghost: null };
    const d = Ezine.clone(content);
    const ghost = applyForm(d, f, editing);
    ghost.isNew = !editing;
    return { d, ghost };
  }

  function renderPreview() {
    const { d, ghost } = previewContent();
    loadSizes(d);
    const misure = measurePages(d);
    // La scala calcolata fa parte dell'uscita: export, stampa e pagine pubblicate
    // la applicano senza poter misurare nulla. Si salva quella del contenuto
    // vero, non dell'anteprima di ciò che si sta scrivendo, e solo quando le
    // misure di tutte le immagini sono note.
    if (content.autoFit && sizesKnown(content)) {
      const fit = (d === content ? misure : measurePages(content)).map(m => m.k);
      if (JSON.stringify(fit) !== JSON.stringify(content.fit)) { content.fit = fit; saveLocalSoon(); saveDraftSoon(); }
    }
    const pages = Ezine.render(Object.assign({}, d, { fit: misure.map(m => m.k) }), mh,
      { editable: true, ghost, bw: $('bwMode').checked, sizes, icon: UI.icon, pagesOnly: true });
    showPages(pages, d);
    fitPreview();
    showReport(misure);
  }
  const renderPreviewSoon = debounce(renderPreview, 120);

  // Ridisegna solo le pagine cambiate: le altre, con le loro immagini, restano dove sono.
  const shown = { key: '', pages: [] };
  function showPages(pages, d) {
    const pv = $('newspaperPreview');
    const accent = Ezine.esc(d.header.titleColor || '#8b1f1f');
    const key = `${$('bwMode').checked}|${accent}|${pages.length}`;
    if (key !== shown.key) {
      pv.innerHTML = `<div class="newspaper editing${$('bwMode').checked ? ' bw' : ''}" style="--accent:${accent}">${pages.join('')}</div>`;
    } else {
      const box = pv.firstElementChild;
      pages.forEach((h, i) => {
        if (h === shown.pages[i]) return;
        const t = document.createElement('template');
        t.innerHTML = h;
        box.children[i].replaceWith(t.content.firstElementChild);
      });
    }
    shown.key = key; shown.pages = pages;
  }

  // L'anteprima è a dimensione A4 reale: la si riduce per farla stare nel pannello.
  function fitPreview() {
    const pane = $('previewPane'), el = $('newspaperPreview'), box = $('previewScaler');
    if (!pane.clientWidth) return;       // vista nascosta su uno schermo piccolo
    const w = el.offsetWidth;
    const style = getComputedStyle(pane);
    const k = Math.min(1, (pane.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / w);
    el.style.setProperty('--inv', Math.min(2.4, 1 / k).toFixed(2));
    el.style.transform = `scale(${k})`;
    box.style.width = (w * k) + 'px';
    box.style.height = (el.offsetHeight * k) + 'px';
  }

  // Misura ogni pagina su una copia senza pulsanti di modifica, nascosta (è ciò
  // che finisce sulla carta), e calcola la scala a cui sta nell'A4.
  //   natural  quanto occupa a grandezza piena (1 = esattamente un A4)
  //   k        scala applicata (1 se sta già, o se l'adattamento è spento)
  //   residual quanto occupa alla scala k (> 1: sfora ancora)
  // Misurare costa: il risultato si conserva per ogni pagina e si rifà solo se
  // la pagina cambia. Scrivendo in un numero di otto pagine se ne misura una.
  let a4 = 0;
  let measured = new Map();
  function measurePages(d) {
    let box = $('measureBox');
    if (!box) { box = document.createElement('div'); box.id = 'measureBox'; document.body.appendChild(box); }
    a4 = a4 || Ezine.a4LimitPx();
    // L'adattamento punta al 99% del foglio (~3 mm di margine): un altro browser,
    // o font di sistema leggermente diversi, non devono far traboccare qualche
    // riga su un secondo foglio quasi vuoto.
    const target = a4 * 0.99, bw = $('bwMode').checked;
    const html = Ezine.render(Object.assign({}, d, { autoFit: false }), mh, { bw, sizes, pagesOnly: true });
    const keys = html.map(h => `${d.autoFit}|${bw}|${h}`);
    const todo = html.map((h, i) => i).filter(i => !measured.has(keys[i]));
    if (todo.length) {
      if (measured.size > 150) measured = new Map([...measured].slice(-60));
      box.innerHTML = `<div class="newspaper${bw ? ' bw' : ''}">${todo.map(i => html[i]).join('')}</div>`;
      [...box.querySelectorAll('.page-body')].forEach((body, n) => {
        const natural = Ezine.measurePageAt(body, 1) / a4;
        const k = d.autoFit ? Ezine.fitScale(x => Ezine.measurePageAt(body, x), target) : 1;
        measured.set(keys[todo[n]], { natural, k, residual: Ezine.measurePageAt(body, k) / a4 });
      });
      box.innerHTML = '';
    }
    return keys.map((key, i) => Object.assign({ page: i + 1 }, measured.get(key)));
  }

  const pct = x => Math.round(x * 100);
  const isOver = m => m.residual > 1.005;

  function movableCount(n) {
    return n === 0 ? content.colLeft.length + content.colRight.length : (content.pages[n - 1] || { articles: [] }).articles.length;
  }

  let lastMeasure = [];
  function showReport(misure) {
    lastMeasure = misure;
    const pages = [...$('newspaperPreview').querySelectorAll('.page')];
    const list = $('fitList');
    list.innerHTML = '';
    for (const m of misure) {
      const over = isOver(m);
      if (pages[m.page - 1]) pages[m.page - 1].classList.toggle('ez-overflow', over);
      const li = document.createElement('li');
      if (over) {
        li.className = 'over';
        li.textContent = m.k < 1
          ? `Pagina ${m.page}: anche ridotta al ${pct(m.k)}% supera l'A4 del ${Math.max(1, pct(m.residual - 1))}%`
          : `Pagina ${m.page}: supera l'A4 del ${Math.max(1, pct(m.residual - 1))}%`;
        if (movableCount(m.page - 1) > 0) {
          li.append(document.createElement('br'), smallBtn(`Sposta l'eccedenza a pagina ${m.page + 1}`, '', () => relieve(m.page - 1)));
        } else {
          li.textContent += ' – accorcia i testi: non ci sono articoli da spostare';
        }
      } else if (m.k < 1) {
        li.className = 'fit';
        li.textContent = `Pagina ${m.page}: adattata all'A4, ridotta al ${pct(m.k)}%`;
      } else {
        li.className = 'ok';
        li.textContent = `Pagina ${m.page}: sta nell'A4 (${pct(m.natural)}% dello spazio)`;
      }
      list.appendChild(li);
    }
    const checks = contentChecks();
    $('checkList').innerHTML = '';
    for (const c of checks) $('checkList').appendChild(UI.el('li', '', c));
    const n = misure.length, padded = Ezine.bookletOrder(n).n;
    const sheets = padded / 4, blank = padded - n;
    const pagine = n === 1 ? '1 pagina' : `${n} pagine`;
    const bianche = blank === 0 ? '' : blank === 1 ? ' + 1 bianca' : ` + ${blank} bianche`;
    const fogli = sheets === 1 ? '1 foglio' : `${sheets} fogli`;
    $('bookletInfo').textContent = `Libretto: ${pagine}${bianche} su ${fogli} A4 fronte/retro.`;
    const problems = misure.filter(isOver).length + checks.length;
    $('checkCount').hidden = !problems;
    $('checkCount').textContent = problems;
  }

  // Ciò che conviene sapere prima di stampare o esportare, oltre allo spazio.
  function contentChecks() {
    const out = [];
    const arts = allArticles(content);
    const ext = arts.filter(a => /^https?:\/\//i.test(a.image || '')).length;
    if (ext) out.push(`${ext === 1 ? 'Un\'immagine esterna' : `${ext} immagini esterne`}: nel sito pubblicato non si ${ext === 1 ? 'vedrà' : 'vedranno'}. Meglio caricarle qui.`);
    const broken = arts.filter(a => a.image && sizes[a.image] && !sizes[a.image][0]).length;
    if (broken) out.push(`${broken === 1 ? 'Un\'immagine non si carica' : `${broken} immagini non si caricano`}: al suo posto resterebbe un vuoto.`);
    const noText = arts.filter(a => !plain(a.text) && !a.image).length;
    if (noText) out.push(`${noText === 1 ? 'Un articolo ha' : `${noText} articoli hanno`} solo il titolo.`);
    content.pages.forEach((p, i) => { if (!p.articles.length) out.push(`Pagina ${i + 2}: è vuota.`); });
    return out;
  }

  // Sposta gli ultimi articoli della pagina n nella successiva (creandola se
  // serve) finché la pagina sta nell'A4. Gli articoli restano interi e
  // nell'ordine originale; le sezioni fisse della prima pagina non si spostano.
  function relieve(n) {
    flushEdit();
    checkpoint(`alleggerimento della pagina ${n + 1}`);
    let spostati = 0;
    for (let guard = 0; guard < 80; guard++) {
      const m = measurePages(content)[n];
      if (!m || !isOver(m)) break;
      let art = null;
      if (n === 0) {
        const col = content.colRight.length >= content.colLeft.length ? 'colRight' : 'colLeft';
        art = content[col].pop() || null;
      } else {
        art = content.pages[n - 1].articles.pop() || null;
      }
      if (!art) break;
      if (!content.pages[n]) content.pages.splice(n, 0, { title: '', columns: 2, articles: [] });
      content.pages[n].articles.unshift(art);
      spostati++;
    }
    const resta = measurePages(content)[n];
    commit();
    const quanti = `Spostat${spostati === 1 ? 'o 1 articolo' : `i ${spostati} articoli`}`;
    if (resta && isOver(resta)) {
      toast(`${quanti}, ma la pagina ${n + 1} supera ancora l'A4: l'eccedenza sta nelle parti che non si spostano ` +
            '(testata, articolo a tutta larghezza, riquadro, colonne brevi). Accorcia lì i testi.', { type: 'warn', ms: 12000 });
    } else undoToast(`${quanti} a pagina ${n + 2}.`);
  }

  // ---------- azioni dentro l'anteprima ----------

  const ACT_LABEL = { delete: 'eliminazione', up: 'spostamento', down: 'spostamento', hide: 'consiglio nascosto',
                      enable: 'consiglio riattivato', reset: 'riquadro ripristinato' };

  async function onPreviewAction(act, loc, index) {
    if (act === 'edit' && editing && editing.loc === loc && editing.index === index && $('targetSection').value === loc) {
      showTab('write'); showView('write'); $('newText').focus();
      return;
    }
    if (act === 'add' || act === 'addFw') {
      flushEdit();
      if (!formDirty() && SINGLE.includes(loc)) { openInForm(loc, null); return; }
      $('targetSection').value = loc;      // un testo già iniziato resta nel modulo
      refreshFormVisibility();
      showTab('write'); showView('write'); renderPreview();
      (act === 'addFw' ? $('newTitle') : $('newText')).focus();
      return;
    }
    // aprire un altro elemento libera il modulo; le altre azioni toccano solo il
    // testo in modifica, che viene applicato prima
    if (act === 'edit') { if (!await settleForm()) return; openInForm(loc, index); return; }
    flushEdit();
    if (act === 'park') { if (await parkAway(loc, index, itemAt(loc, index))) loadStash(); return; }

    const list = listOf(content, loc);
    if (ACT_LABEL[act]) checkpoint(`${ACT_LABEL[act]} in ${locLabel(loc)}`);
    switch (act) {
      case 'delete':
        if (loc === 'fullWidth') content.fullWidth = null;
        else if (loc === 'nextIssue') content.nextIssue = '';
        else if (loc === 'rubric') content.fixedRubric = '';
        else if (list) list.splice(index, 1);
        break;
      case 'up': if (list && index > 0) [list[index - 1], list[index]] = [list[index], list[index - 1]]; break;
      case 'down': if (list && index < list.length - 1) [list[index + 1], list[index]] = [list[index], list[index + 1]]; break;
      case 'hide': content.fakeAd.enabled = false; break;
      case 'enable':
        content.fakeAd.enabled = true;
        if (!content.fakeAd.text) content.fakeAd.text = '⚠️ CONSIGLIO: difendete i vostri occhi dalla TV di qualità';
        break;
      case 'reset': content.straightFromTheMan.text = DEFAULT_STRAIGHT; break;
    }
    commit();
    if (act === 'delete') undoToast('Eliminato.');
  }

  // Avviso con il pulsante per tornare indietro, finché quel passo è l'ultimo.
  function undoToast(text) {
    const at = hist.size().undo;
    toast(text, { action: { label: 'Annulla', fn: () => {
      if (hist.size().undo === at) undoRedo(false);
      else toast('Nel frattempo hai fatto altre modifiche: torna indietro con il pulsante Annulla.', { type: 'warn' });
    } } });
  }

  function setupPreviewEvents() {
    const pv = $('newspaperPreview');
    pv.addEventListener('click', e => {
      const b = e.target.closest('.ez-btn');
      if (b) { onPreviewAction(b.dataset.act, b.dataset.loc, b.dataset.index === undefined ? null : Number(b.dataset.index)); return; }
      if (e.target.closest('a')) e.preventDefault();     // un link del giornale non deve portare via dall'editor
    });
    // doppio clic su un articolo: lo apre nel modulo
    pv.addEventListener('dblclick', e => {
      const it = e.target.closest('.ez-item');
      const b = it && !e.target.closest('.ez-btn') && it.querySelector('.ez-btn[data-act="edit"]');
      if (b) b.click();
    });

    // trascinamento degli articoli, anche fra colonne e pagine diverse
    let drag = null;
    const clearMarks = () => pv.querySelectorAll('.drop-before, .drag-over, .dragging').forEach(el => el.classList.remove('drop-before', 'drag-over', 'dragging'));
    pv.addEventListener('dragstart', e => {
      const a = e.target.closest && e.target.closest('article[draggable="true"]');
      if (!a) return;
      drag = { loc: a.dataset.loc, index: Number(a.dataset.index) };
      a.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', '');
    });
    pv.addEventListener('dragover', e => {
      if (!drag) return;
      const zone = e.target.closest('.ez-drop');
      if (!zone || !isArticleLoc(zone.dataset.loc)) return;
      e.preventDefault();
      pv.querySelectorAll('.drop-before, .drag-over').forEach(el => el.classList.remove('drop-before', 'drag-over'));
      const a = e.target.closest('article[data-index]');
      if (a && a.dataset.loc === zone.dataset.loc) a.classList.add('drop-before'); else zone.classList.add('drag-over');
    });
    pv.addEventListener('drop', e => {
      if (!drag) return;
      const zone = e.target.closest('.ez-drop');
      if (!zone || !isArticleLoc(zone.dataset.loc)) return;
      e.preventDefault();
      const to = zone.dataset.loc, from = drag;
      const a = e.target.closest('article[data-index]');
      const before = a && a.dataset.loc === to ? Number(a.dataset.index) : null;
      drag = null;
      clearMarks();
      flushEdit();
      const src = listOf(content, from.loc), dest = listOf(content, to);
      if (!src || !dest || !src[from.index]) return;
      let at = before === null ? dest.length : before;
      checkpoint(`trascinamento in ${locLabel(to)}`);
      const [moved] = src.splice(from.index, 1);
      if (src === dest && from.index < at) at--;
      dest.splice(at, 0, moved);
      commit();
    });
    pv.addEventListener('dragend', () => { drag = null; clearMarks(); });
  }

  // ---------- pagine interne ----------

  function renderPagesList() {
    const box = $('pagesList');
    box.innerHTML = '';
    if (!content.pages.length) box.appendChild(UI.el('div', 'item-empty', 'Questo numero ha solo la prima pagina.'));
    content.pages.forEach((p, i) => {
      const row = document.createElement('div');
      row.className = 'page-row';
      row.innerHTML = `<b>p. ${i + 2}</b>
        <input placeholder="Titolo (facoltativo)" aria-label="Titolo della pagina ${i + 2}">
        <select aria-label="Colonne della pagina ${i + 2}"><option value="1">1 col.</option><option value="2">2 col.</option><option value="3">3 col.</option></select>
        <span class="page-acts"><small></small></span>`;
      const [title, cols] = [row.querySelector('input'), row.querySelector('select')];
      title.value = p.title; cols.value = String(p.columns);
      row.querySelector('small').textContent = p.articles.length === 1 ? '1 articolo' : `${p.articles.length} articoli`;
      title.addEventListener('input', () => {
        checkpoint(`titolo della pagina ${i + 2}`, `pageTitle:${i}`);
        content.pages[i].title = title.value; commit({ typing: true });
      });
      cols.addEventListener('change', () => { checkpoint(`colonne della pagina ${i + 2}`); content.pages[i].columns = Number(cols.value); commit(); });
      const move = d => () => {
        flushEdit();
        checkpoint(`spostamento della pagina ${i + 2}`);
        const ps = content.pages;
        [ps[i], ps[i + d]] = [ps[i + d], ps[i]];
        commit();
      };
      const up = smallBtn('', 'up', move(-1), 'Sposta prima'), down = smallBtn('', 'down', move(1), 'Sposta dopo');
      up.disabled = i === 0; down.disabled = i === content.pages.length - 1;
      const del = smallBtn('', 'delete', () => {
        flushEdit();
        checkpoint(`eliminazione della pagina ${i + 2}`);
        content.pages.splice(i, 1);
        commit();
        undoToast(`Pagina ${i + 2} eliminata.`);
      }, 'Elimina la pagina');
      row.querySelector('.page-acts').append(up, down, del);
      box.appendChild(row);
    });
  }

  // ---------- stato, bozza e salvataggio ----------

  function commit(opts = {}) {
    hist.settle(content);
    updateUndoUi();
    dirty = true;
    rebuildTargets();
    if (!opts.typing) renderPagesList();      // mentre si digita il titolo il campo non va ricreato
    refreshFormVisibility();
    updateIssueUi();
    renderPreview();
    saveLocal();
    saveDraftSoon();
  }

  // Qualcosa è cambiato nel modulo: l'anteprima lo mostra e la bozza lo conserva.
  function onFormChange() {
    showWordCount();
    renderPreviewSoon();
    saveLocalSoon();
    saveDraftSoon();
  }

  // ---------- annulla e ripeti ----------

  // Ogni modifica al numero chiama checkpoint() prima di cambiarlo e commit()
  // dopo. Si annulla il contenuto del numero; se il passo annullato aveva
  // cambiato uscita (apri dall'archivio, nuovo numero, contenuto di esempio)
  // tornano anche il collegamento all'uscita e il suo titolo. Le impostazioni
  // della testata, comuni a tutti i numeri, restano fuori.
  const hist = EzineHistory.create({ limit: 100 });

  // La cronologia si conserva nella scheda (sessionStorage): sopravvive al
  // ricaricamento e sparisce chiudendola. Insieme si salva il numero su cui è
  // stata registrata: al riavvio si riprende solo se è ancora quello, perché
  // nel frattempo un'altra scheda o un altro computer possono averlo cambiato.
  const HIST_KEY = 'ezine.cronologia';
  function saveHistoryNow() {
    const at = JSON.stringify(content);
    // se lo spazio non basta si tengono meno passi, gli ultimi
    for (const max of [100, 30, 10]) {
      try { sessionStorage.setItem(HIST_KEY, JSON.stringify(Object.assign({ at }, hist.dump(max)))); return; } catch (e) { /* si riprova */ }
    }
    try { sessionStorage.removeItem(HIST_KEY); } catch (e) { /* storage non disponibile */ }
  }
  const saveHistorySoon = debounce(saveHistoryNow, 500);
  function loadHistory() {
    try {
      const h = JSON.parse(sessionStorage.getItem(HIST_KEY) || 'null');
      if (h && h.at === JSON.stringify(content)) hist.load(h);
    } catch (e) { /* cronologia illeggibile: si riparte vuoti */ }
  }

  function snapshot() {
    return { content, issue: Object.assign({}, issue), title: $('issueTitle').value, dirty };
  }
  function checkpoint(label, key) { hist.checkpoint(snapshot(), label, key); }

  function restoreState(s) {
    content = Ezine.normalize(s.content);
    if (s.issue.id !== issue.id) {
      issue = Object.assign({}, s.issue);
      $('issueTitle').value = s.title;
      dirty = s.dirty;
    } else {
      // Stessa uscita: resta la data dell'ultimo salvataggio, altrimenti il
      // prossimo aggiornamento segnalerebbe un conflitto inesistente.
      dirty = true;
    }
    fillHeaderFields(); applyIdentity();
    rebuildTargets(); renderPagesList(); refreshFormVisibility(); updateIssueUi(); renderPreview();
    updateUndoUi();
    saveLocal(); saveDraftSoon();
  }

  function undoRedo(redo) {
    // le modifiche in corso diventano un passo: annullarle è reversibile con Ripeti
    flushEdit();
    const r = redo ? hist.redo(snapshot()) : hist.undo(snapshot());
    if (r) restoreState(r.state);
  }

  function updateUndoUi() {
    $('undoBtn').disabled = !hist.canUndo();
    $('redoBtn').disabled = !hist.canRedo();
    $('undoBtn').title = hist.canUndo() ? `Annulla: ${hist.undoLabel()} (Ctrl+Z)` : 'Niente da annullare';
    $('redoBtn').title = hist.canRedo() ? `Ripeti: ${hist.redoLabel()} (Ctrl+Y)` : 'Niente da ripetere';
    saveHistorySoon();
  }

  // Ctrl+S archivia, Ctrl+P stampa il giornale (non la pagina dell'editor),
  // Ctrl+Invio aggiunge. Ctrl+Z / Ctrl+Y (o Ctrl+Maiusc+Z; Cmd su Mac) annullano
  // e ripetono: dentro un campo di testo resta l'annulla del browser, che
  // corregge solo quello che stai scrivendo.
  function onKey(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if (k === 's' && !e.shiftKey) { e.preventDefault(); if (!e.repeat) archive(); return; }
    if (k === 'p' && !e.shiftKey) { e.preventDefault(); if (!e.repeat) openPrint('normal'); return; }
    if (k === 'enter' && $('panel-write').contains(e.target)) { e.preventDefault(); if (!e.repeat) addOrUpdate(); return; }
    if (k !== 'z' && k !== 'y') return;
    const t = e.target;
    const typing = t.isContentEditable || t.tagName === 'TEXTAREA' ||
      (t.tagName === 'INPUT' && !['checkbox', 'radio', 'color', 'file', 'button', 'submit', 'range'].includes(t.type));
    if (typing) return;
    e.preventDefault();
    undoRedo(k === 'y' || e.shiftKey);
  }

  // Il modulo, se contiene qualcosa, viaggia con la bozza.
  function formDraft() {
    if (!formDirty() && !editing) return null;
    const fields = {};
    for (const id of FIELDS) fields[id] = $(id).value;
    return { loc: $('targetSection').value, editing, fields, colored: $('coloredBg').checked, image: formImage, base: formBase, stash: formStash };
  }
  function restoreForm(f) {
    if (!f || !f.fields) return;
    // l'elemento in modifica deve esistere ancora, altrimenti il testo resta come nuovo
    const at = f.editing && itemAt(f.editing.loc, f.editing.index) ? f.editing : null;
    resetFields();
    if ([...$('targetSection').options].some(o => o.value === f.loc)) $('targetSection').value = f.loc;
    for (const id of FIELDS) if (typeof f.fields[id] === 'string') $(id).value = f.fields[id];
    $('coloredBg').checked = !!f.colored;
    if (f.image && typeof f.image.image === 'string') formImage = Object.assign({}, f.image);
    $('externalBox').open = !!$('newImage').value;
    editing = at;
    formBase = at && f.base ? f.base : '';
    formStash = f.stash || null;
    showImageState();
  }

  function draftPayload() {
    return { content, issue, dirty, title: $('issueTitle').value, form: formDraft(), savedAt: new Date().toISOString() };
  }

  function saveLocal() {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(draftPayload())); }
    catch (e) { /* spazio esaurito o accesso negato: resta la bozza sul server */ }
  }
  const saveLocalSoon = debounce(saveLocal, 250);

  let lastServerSave = null, pendingDraft = false;
  async function saveDraftNow() {
    pendingDraft = false;
    try {
      await postJson('api/draft.php', { payload: draftPayload() });
      lastServerSave = new Date();
      setDraftStatus();
    } catch (e) {
      $('draftStatus').className = 'bar-sub warn';
      $('draftStatus').textContent = `Bozza non salvata sul server (${e.message}): resta solo in questo browser.`;
    }
  }
  const saveDraftDebounced = debounce(saveDraftNow, 1500);
  function saveDraftSoon() { pendingDraft = true; saveDraftDebounced(); }

  function setDraftStatus() {
    $('draftStatus').className = 'bar-sub';
    const where = issue.id != null ? `Uscita #${issue.id}` : 'Bozza';
    const state = dirty ? (issue.id != null ? 'modifiche da archiviare' : 'non ancora archiviata') : (issue.id != null ? 'archiviata' : 'nuova');
    $('draftStatus').textContent = `${where} · ${state}${lastServerSave ? ` · bozza salvata alle ${timeIt(lastServerSave)}` : ''}`;
  }

  function updateIssueUi() {
    const linked = issue.id != null;
    $('updateIssueBtn').hidden = !linked;
    $('issueStatus').textContent = linked
      ? `Collegata all'uscita #${issue.id}${dirty ? ': ci sono modifiche da archiviare' : ', archiviata'}`
      : 'Numero non ancora archiviato';
    $('saveIssueBtn').classList.toggle('primary', !linked);
    setDraftStatus();
  }

  function readLocalDraft() {
    try {
      const v = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
      if (v && v.content) return v;
      // Versioni precedenti salvavano direttamente il contenuto, con un'altra
      // chiave: lo si riconosce dalla struttura. La chiave NON viene rimossa qui,
      // ma solo dopo che la bozza è stata messa al sicuro (vedi boot).
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k === LOCAL_KEY) continue;
        try {
          const old = JSON.parse(localStorage.getItem(k));
          if (old && old.header && Array.isArray(old.colLeft)) {
            return { content: old, issue: { id: null, updatedAt: null }, dirty: true, savedAt: '1970-01-01T00:00:00Z', legacyKey: k };
          }
        } catch (e) { /* chiave estranea */ }
      }
    } catch (e) { /* localStorage non disponibile */ }
    return null;
  }

  function applyDraft(p) {
    content = Ezine.normalize(p.content);
    issue = Object.assign({ id: null, updatedAt: null }, p.issue || {});
    dirty = !!p.dirty;
    $('issueTitle').value = p.title || '';
  }

  function fillHeaderFields() {
    $('anno').value = content.header.anno;
    $('numero').value = content.header.numero;
    $('data').value = content.header.data;
    $('titleColor').value = content.header.titleColor || '#8b1f1f';
    $('autoFit').checked = content.autoFit !== false;
  }

  function withMasthead(d) {
    const c = Ezine.clone(d);
    c.masthead = Ezine.clone(mh);   // l'uscita archiviata conserva la sua testata
    return c;
  }

  // ---------- archivio ----------

  let archiving = false;
  // Salva nell'archivio: aggiorna l'uscita collegata, o ne crea una nuova.
  async function archive({ asNew = false } = {}) {
    if (archiving) return false;
    archiving = true;
    $('saveBtn').disabled = true;
    try {
      if (!await settleForm()) return false;
      await imagesReady();       // la scala di ogni pagina va salvata giusta
      return issue.id == null || asNew ? await saveNew() : await updateIssue(false);
    } finally { archiving = false; $('saveBtn').disabled = false; }
  }

  function archived() {
    dirty = false;
    saveLocal(); saveDraftNow(); updateIssueUi();
  }

  async function saveNew() {
    const title = $('issueTitle').value.trim() || `Anno ${content.header.anno} – Numero ${content.header.numero}`;
    const sent = JSON.stringify(content);
    try {
      const r = await postJson('api/save_issue.php', { title, data: content.header.data, content: withMasthead(content) });
      issue = { id: r.id, updatedAt: r.updated_at };
      $('issueTitle').value = title;
      archived();
      if (JSON.stringify(content) !== sent) { dirty = true; updateIssueUi(); }
      toast(`Archiviata come uscita #${r.id}, “${title}”.`);
      return true;
    } catch (e) { fail('Salvataggio non riuscito', e); return false; }
  }

  async function updateIssue(force) {
    const sent = JSON.stringify(content);
    try {
      const r = await postJson('api/update_issue.php', {
        id: issue.id, title: $('issueTitle').value.trim(), data: content.header.data,
        content: withMasthead(content), expected_updated_at: issue.updatedAt, force
      });
      issue.updatedAt = r.updated_at;
      archived();
      if (JSON.stringify(content) !== sent) { dirty = true; updateIssueUi(); }
      toast(`Uscita #${issue.id} aggiornata. La versione precedente è nella cronologia.`);
      return true;
    } catch (e) {
      if (e.status === 409) {
        const ok = await UI.confirm('L\'uscita è cambiata altrove',
          'È stata salvata da un\'altra finestra dopo che l\'hai aperta.\n\nSovrascrivendola, la versione attuale resta comunque nella cronologia.', 'Sovrascrivi', 'danger');
        return ok ? updateIssue(true) : false;
      }
      if (e.status === 404) {
        issue = { id: null, updatedAt: null }; updateIssueUi();
        toast('L\'uscita non esiste più nell\'archivio. Premi di nuovo “Archivia” per salvarla come nuova.', { type: 'err' });
      } else fail('Aggiornamento non riuscito', e);
      return false;
    }
  }

  // Prima di passare a un altro numero. Restituisce false se si preferisce restare.
  async function leaveIssue() {
    if (!await settleForm()) return false;
    if (!dirty) return true;
    const v = await UI.ask({
      title: 'Il numero attuale ha modifiche non archiviate',
      text: 'Puoi archiviarle adesso, oppure continuare: con “Annulla” si torna indietro finché questa scheda resta aperta.',
      buttons: [{ label: 'Resta qui', value: null }, { label: 'Continua senza', value: 'go', kind: 'danger' },
                { label: 'Archivia e continua', value: 'save', kind: 'primary' }]
    });
    return v === 'go' ? true : v === 'save' ? archive() : false;
  }

  // ---------- nuovo numero e modelli ----------

  function nextNumberFrom(d) {
    const c = Ezine.clone(d);
    const n = parseInt(c.header.numero, 10);
    if (!Number.isNaN(n)) c.header.numero = String(n + 1);
    c.header.data = todayIt();
    delete c.masthead;
    return c;
  }
  // Numero successivo senza articoli. keepStructure: stesse pagine e rubrica fissa.
  function emptyFrom(d, keepStructure) {
    const c = nextNumberFrom(d);
    return Ezine.normalize({
      header: c.header, autoFit: c.autoFit,
      fixedRubric: keepStructure ? c.fixedRubric : '',
      pages: keepStructure ? c.pages.map(p => ({ title: p.title, columns: p.columns, articles: [] })) : []
    });
  }

  function startIssue(c, label) {
    checkpoint(label);
    content = Ezine.normalize(c);
    issue = { id: null, updatedAt: null };
    $('issueTitle').value = '';
    fillHeaderFields(); applyIdentity();
    commit();
    $('previewPane').scrollTop = 0;
  }

  async function newIssue() {
    if (!await leaveIssue()) return;
    await loadTemplates();
    const pick = await UI.ask({
      title: 'Nuovo numero',
      body: close => {
        const box = UI.el('div', 'choices');
        const add = (icon, title, sub, value) => {
          const b = UI.el('button'), t = UI.el('span', '', title);
          b.type = 'button';
          t.appendChild(UI.el('small', '', sub));
          b.innerHTML = UI.icon(icon);
          b.appendChild(t);
          b.addEventListener('click', () => close(value));
          box.appendChild(b);
        };
        add('file', 'Vuoto', 'Solo la prima pagina, senza articoli.', { c: () => emptyFrom(content, false) });
        add('pages', 'Stessa struttura', 'Stesse pagine e rubrica fissa, senza articoli.', { c: () => emptyFrom(content, true) });
        add('copy', 'Copia del numero attuale', 'Tutti i testi restano, da riscrivere.', { c: () => nextNumberFrom(content) });
        // un modello prende anno e numero da quello attuale, non da quando fu salvato
        for (const t of templates) add('masthead', t.titolo, `Modello del ${dateIt(t.created_at)}`, { c: () => nextNumberFrom(
          Object.assign(Ezine.clone(t.contenuto), { header: Object.assign({}, t.contenuto.header, { anno: content.header.anno, numero: content.header.numero }) })) });
        add('reset', 'Numero di esempio', 'Testi dimostrativi, per vedere cosa sa fare l\'editor.', { c: exampleContent });
        return box;
      },
      buttons: [{ label: 'Annulla', value: null }]
    });
    if (!pick) return;
    startIssue(pick.c(), 'nuovo numero');
    undoToast(`Nuovo numero: Anno ${content.header.anno}, Numero ${content.header.numero}.`);
  }

  let templates = [];
  async function loadTemplates() {
    try { templates = await api('api/deposito.php?tipo=modello'); }
    catch (e) { $('templateList').textContent = 'Modelli non disponibili: ' + e.message; return; }
    const box = $('templateList');
    box.innerHTML = '';
    for (const t of templates) {
      const row = itemRow(t.titolo, `${dateIt(t.created_at)} · ${1 + (t.contenuto.pages || []).length} pag.`);
      row.appendChild(smallBtn('', 'delete', () => removeStored(t, 'modello'), `Elimina il modello “${t.titolo}”`));
      box.appendChild(row);
    }
  }

  async function saveTemplate() {
    if (!await settleForm()) return;
    const name = await UI.prompt({ title: 'Salva come modello', label: 'Nome del modello', placeholder: 'Es. Numero speciale a 8 pagine', ok: 'Salva' });
    if (name === null) return;
    const c = Ezine.clone(content);
    delete c.masthead; delete c.fit;
    try {
      await postJson('api/deposito.php', { tipo: 'modello', titolo: name || `Modello del ${new Date().toLocaleDateString('it-IT')}`, contenuto: c });
      await loadTemplates();
      toast('Modello salvato: lo trovi in “Nuovo numero”.');
    } catch (e) { fail('Modello non salvato', e); }
  }

  // Apre un'uscita dell'archivio, per modificarla o come base del numero successivo.
  async function openFromArchive(id, mode) {
    if (mode === 'edit' && issue.id === id && (dirty || formDirty())) {
      const v = await UI.ask({
        title: 'Stai già lavorando a questa uscita',
        text: `L'uscita #${id} è aperta qui e ha modifiche non archiviate.`,
        buttons: [{ label: 'Apri la versione archiviata', value: 'old', kind: 'danger' },
                  { label: 'Continua il mio lavoro', value: null, kind: 'primary' }]
      });
      if (v !== 'old') return;
      editing = null; clearForm();
    } else if (!await leaveIssue()) return;
    try {
      const r = await api(`api/load_issue.php?id=${id}`);
      if (mode === 'duplicate') {
        startIssue(nextNumberFrom(r.content), `nuovo numero dall'uscita #${id}`);
        return;
      }
      checkpoint(`apertura dell'uscita #${id}`);
      const c = Ezine.clone(r.content); delete c.masthead;
      content = Ezine.normalize(c);
      issue = { id: r.id, updatedAt: r.updated_at };
      $('issueTitle').value = r.title || '';
      dirty = false;
      endEdit(); fillHeaderFields(); applyIdentity();
      rebuildTargets(); renderPagesList(); refreshFormVisibility(); updateIssueUi(); renderPreview();
      hist.settle(content); updateUndoUi();
      saveLocal(); saveDraftNow();
    } catch (e) { fail('Impossibile aprire l\'uscita', e); }
  }

  // ---------- impostazioni della testata ----------

  function fillSettings() {
    document.querySelectorAll('[data-mh]').forEach(el => { el.value = mh[el.dataset.mh] || ''; });
    document.querySelectorAll('[data-mh-section]').forEach(el => { el.value = mh.sections[el.dataset.mhSection] || ''; });
  }
  function applyIdentity() {
    document.title = `${mh.fullName} – Editor`;
    $('appTitle').textContent = mh.fullName;
    Ezine.favicon(mh.nameA || mh.fullName, content ? content.header.titleColor : '#8b1f1f');
  }
  const saveSettingsSoon = debounce(async () => {
    try {
      await postJson('api/settings.php', { masthead: mh });
      $('settingsStatus').textContent = `Impostazioni salvate alle ${timeIt()}.`;
    } catch (e) { $('settingsStatus').textContent = 'Impostazioni non salvate: ' + e.message; }
  }, 800);
  function onSettingsChange() {
    applyIdentity(); renderPreviewSoon(); saveSettingsSoon();
  }

  // ---------- stampa ed esportazione ----------

  function fileBase() {
    const raw = `${mh.exportName || 'ezine'}-anno-${content.header.anno}-n${content.header.numero}`;
    return raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9-]+/g, '_').replace(/_+/g, '_');
  }
  const docTitle = () => `${mh.fullName} – Anno ${content.header.anno} N. ${content.header.numero}`;

  // Controllo prima di stampare o esportare: se qualcosa non va lo dice, e
  // lascia decidere. Nel libretto il testo in eccesso verrebbe tagliato.
  async function readyFor(mode) {
    if (!await settleForm()) return false;
    await imagesReady();
    const over = mode === 'export' ? [] : lastMeasure.filter(isOver).map(m =>
      `Pagina ${m.page}: supera il foglio del ${Math.max(1, pct(m.residual - 1))}%. ${mode === 'booklet' ? 'Il testo in eccesso verrà tagliato.' : 'Continuerà su un secondo foglio.'}`);
    const list = [...over, ...contentChecks()];
    if (!list.length) return true;
    const v = await UI.ask({
      title: over.length && mode === 'booklet' ? 'Nel libretto mancherebbe del testo' : 'Prima di continuare',
      list,
      buttons: [{ label: mode === 'export' ? 'Esporta comunque' : 'Stampa comunque', value: 'go', kind: over.length && mode === 'booklet' ? 'danger' : 'secondary' },
                { label: 'Torna al numero', value: null, kind: 'primary' }]
    });
    if (v !== 'go') { showTab('print'); showView('write'); return false; }
    return true;
  }

  async function openPrint(mode) {
    if (!await readyFor(mode)) return;
    const w = window.open('', '_blank');
    if (!w) { toast('Il browser ha bloccato la finestra di stampa: consenti i pop-up per questo sito.', { type: 'err' }); return; }
    w.document.write('<p style="font:16px sans-serif;padding:2rem">Preparazione della stampa…</p>');
    try {
      const html = await Ezine.printDocument(content, mh, { mode, bw: $('bwMode').checked, title: docTitle() });
      w.document.open(); w.document.write(html); w.document.close();
    } catch (e) { w.close(); fail('Stampa non riuscita', e); }
  }

  async function exportHtml() {
    if (!await readyFor('export')) return;
    try {
      const html = await Ezine.exportDocument(content, mh, { bw: $('bwMode').checked, title: docTitle() });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      a.download = fileBase() + '.html';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { fail('Esportazione non riuscita', e); }
  }

  // ---------- Markdown ----------

  async function mdAction(kind) {
    const ta = $('newText');
    const [s, e] = [ta.selectionStart, ta.selectionEnd];
    const sel = ta.value.slice(s, e);
    let ins, caret;
    if (kind === 'bold') { ins = `**${sel || 'grassetto'}**`; caret = s + 2; }
    else if (kind === 'italic') { ins = `*${sel || 'corsivo'}*`; caret = s + 1; }
    else if (kind === 'link') {
      const url = await UI.prompt({ title: 'Collegamento', label: 'Indirizzo', value: 'https://', ok: 'Inserisci' });
      if (!url) return;
      if (!/^(https?:\/\/\S+\.\S+|mailto:\S+)/i.test(url)) { toast('Indirizzo non valido: deve iniziare con https://, http:// o mailto:.', { type: 'warn' }); return; }
      ins = `[${sel || 'testo del link'}](${url.replace(/\)/g, '%29')})`;
    } else ins = '\n\n';
    ta.setRangeText(ins, s, e, 'end');
    if (!sel && caret) ta.setSelectionRange(caret, caret + (kind === 'bold' ? 9 : 7));
    ta.focus();
    onFormChange();
  }

  // ---------- schede e viste ----------

  const TABS = ['write', 'stash', 'pages', 'issue', 'print', 'masthead'];
  function showTab(name) {
    for (const t of TABS) {
      const on = t === name;
      $(`tab-${t}`).setAttribute('aria-selected', String(on));
      $(`tab-${t}`).tabIndex = on ? 0 : -1;
      $(`panel-${t}`).hidden = !on;
    }
  }
  // Sugli schermi piccoli si vede una parte alla volta: comandi o anteprima.
  function showView(v) {
    document.body.dataset.view = v;
    document.querySelectorAll('[data-view-btn]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.viewBtn === v)));
    if (v === 'preview') fitPreview();
  }

  // ---------- avvio ----------

  function bindUi() {
    TABS.forEach((t, i) => {
      $(`tab-${t}`).addEventListener('click', () => showTab(t));
      $(`tab-${t}`).addEventListener('keydown', e => {
        const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!d) return;
        const n = TABS[(i + d + TABS.length) % TABS.length];
        showTab(n); $(`tab-${n}`).focus();
      });
    });
    document.querySelectorAll('[data-view-btn]').forEach(b => b.addEventListener('click', () => showView(b.dataset.viewBtn)));

    const HEAD = { anno: 'anno della testata', numero: 'numero della testata', data: 'data della testata' };
    for (const id of Object.keys(HEAD)) $(id).addEventListener('input', () => {
      checkpoint(HEAD[id], `header:${id}`);
      content.header[id] = $(id).value; commit({ typing: true });
    });
    $('titleColor').addEventListener('input', () => {
      checkpoint('colore del numero', 'titleColor');
      content.header.titleColor = $('titleColor').value; applyIdentity(); commit({ typing: true });
    });

    $('targetSection').addEventListener('change', () => {
      const loc = $('targetSection').value;
      // un solo testo in quel punto: se il modulo è vuoto si apre quello che c'è
      if (!editing && !formDirty() && (SINGLE.includes(loc) || (loc === 'fullWidth' && content.fullWidth))) { openInForm(loc, null); return; }
      refreshFormVisibility(); onFormChange();
    });
    for (const id of FIELDS) if (id !== 'newImage' && id !== 'imageStyle') $(id).addEventListener('input', onFormChange);
    $('coloredBg').addEventListener('input', onFormChange);
    $('newImage').addEventListener('input', () => { showImageState(); onFormChange(); });
    $('imagePick').addEventListener('click', () => $('imageFile').click());
    $('imageFile').addEventListener('change', () => onImageFile($('imageFile').files[0]));
    $('imageLibrary').addEventListener('click', pickFromLibrary);
    $('imageClear').addEventListener('click', () => {
      formImage = { image: '', imageOriginal: '', imageBaked: false };
      $('newImage').value = '';
      showImageState(); onFormChange();
    });
    $('imageStyle').addEventListener('change', applyImageStyle);

    // immagini incollate nel modulo o trascinate dal computer
    const panel = $('panel-write'), imageBox = $('imageBox');
    const firstImage = dt => [...((dt && dt.files) || [])].find(f => f.type.startsWith('image/'));
    panel.addEventListener('paste', e => {
      const f = firstImage(e.clipboardData);
      if (!f || !isArticleLoc($('targetSection').value)) return;
      e.preventDefault(); onImageFile(f);
    });
    const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    // un file lasciato cadere fuori posto farebbe aprire l'immagine al posto dell'editor
    window.addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); imageBox.classList.toggle('dropping', panel.contains(e.target)); } });
    window.addEventListener('dragleave', e => { if (!e.relatedTarget) imageBox.classList.remove('dropping'); });
    window.addEventListener('drop', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      imageBox.classList.remove('dropping');
      if (panel.contains(e.target) && isArticleLoc($('targetSection').value)) onImageFile(firstImage(e.dataTransfer));
    });

    document.querySelectorAll('[data-md]').forEach(b => b.addEventListener('click', () => mdAction(b.dataset.md)));
    $('addContentBtn').addEventListener('click', addOrUpdate);
    $('cancelEditBtn').addEventListener('click', async () => {
      if (formDirty() && !await UI.confirm('Scartare le modifiche?', 'Il testo torna com\'era prima di aprirlo.', 'Scarta', 'danger')) return;
      endEdit(); renderPreview(); saveLocal(); saveDraftSoon();
    });
    $('parkBtn').addEventListener('click', parkForm);
    $('addPageBtn').addEventListener('click', () => {
      flushEdit();
      checkpoint('nuova pagina');
      content.pages.push({ title: '', columns: 2, articles: [] });
      commit();
      $('targetSection').value = `page:${content.pages.length - 1}`;
      refreshFormVisibility();
    });

    $('newIssueBtn').addEventListener('click', newIssue);
    $('saveBtn').addEventListener('click', () => archive());
    $('updateIssueBtn').addEventListener('click', () => archive());
    $('saveIssueBtn').addEventListener('click', () => archive({ asNew: true }));
    $('saveTemplateBtn').addEventListener('click', saveTemplate);
    $('issueTitle').addEventListener('input', () => { dirty = true; updateIssueUi(); saveLocalSoon(); saveDraftSoon(); });

    $('bwMode').addEventListener('change', renderPreview);
    $('autoFit').addEventListener('change', () => { checkpoint('adattamento all\'A4'); content.autoFit = $('autoFit').checked; commit({ typing: true }); });
    $('printBtn').addEventListener('click', () => openPrint('normal'));
    $('barPrintBtn').addEventListener('click', () => openPrint('normal'));
    $('bookletBtn').addEventListener('click', () => openPrint('booklet'));
    $('exportBtn').addEventListener('click', exportHtml);

    document.querySelectorAll('[data-mh]').forEach(el => el.addEventListener('input', () => { mh[el.dataset.mh] = el.value; onSettingsChange(); }));
    document.querySelectorAll('[data-mh-section]').forEach(el => el.addEventListener('input', () => { mh.sections[el.dataset.mhSection] = el.value; onSettingsChange(); }));
    $('mhLogoPick').addEventListener('click', () => $('mhLogoFile').click());
    $('mhLogoFile').addEventListener('change', async () => {
      const f = $('mhLogoFile').files[0];
      if (!f) return;
      try {
        const up = await EzineImages.upload(await EzineImages.prepare(f, { maxSide: 600, png: true }), 'logo');
        mh.logo = up.url; $('mhLogo').value = up.url; onSettingsChange();
      } catch (e) { fail('Caricamento del logo non riuscito', e); }
      $('mhLogoFile').value = '';
    });

    $('undoBtn').addEventListener('click', () => undoRedo(false));
    $('redoBtn').addEventListener('click', () => undoRedo(true));
    document.addEventListener('keydown', onKey);

    setupPreviewEvents();
    window.addEventListener('resize', debounce(fitPreview, 100));
    // chiudendo o ricaricando: la bozza, il modulo e la cronologia restano nel
    // browser, e l'ultima bozza parte comunque verso il server
    window.addEventListener('pagehide', () => {
      saveLocal();
      saveHistoryNow();
      if (pendingDraft) navigator.sendBeacon('api/draft.php', new Blob([JSON.stringify({ payload: draftPayload() })], { type: 'application/json' }));
    });
  }

  async function boot() {
    UI.icons();
    showTab('write');
    for (const [v, t] of Object.entries(EzineImages.STYLES)) $('imageStyle').add(new Option(t, v));
    try { mh = Ezine.masthead((await api('api/settings.php')).masthead); } catch (e) { mh = Ezine.masthead(); }
    fillSettings();

    const local = readLocalDraft();
    let server = null;
    try { server = (await api('api/draft.php')).payload; } catch (e) { /* si lavora con la copia locale */ }
    let chosen = [local, server].filter(Boolean).sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))[0];
    // Una bozza della versione precedente non ha data: non la si scarta in
    // silenzio a favore di quella sul server, si chiede.
    if (local && local.legacyKey) {
      chosen = !server || await UI.confirm('Bozza di una versione precedente', 'In questo browser c\'è una bozza salvata dalla versione precedente dell\'editor. Annulla per tenere quella salvata sul server.', 'Recuperala') ? local : server;
    }
    if (chosen) applyDraft(chosen); else content = exampleContent();
    if (!content.header.data) content.header.data = todayIt();
    rebuildTargets();
    clearForm();
    if (chosen && chosen.form) restoreForm(chosen.form);
    // La bozza scelta va scritta subito ovunque, poi la vecchia chiave si può togliere.
    saveLocal();
    if (chosen && chosen !== server) await saveDraftNow();
    if (local && local.legacyKey) { try { localStorage.removeItem(local.legacyKey); } catch (e) { /* irrilevante */ } }

    loadHistory();
    fillHeaderFields();
    applyIdentity();
    bindUi();
    renderPagesList();
    refreshFormVisibility();
    updateIssueUi();
    updateUndoUi();
    renderPreview();
    loadStash();
    loadTemplates();

    const q = new URLSearchParams(location.search);
    const id = Number(q.get('edit') || q.get('from'));
    if (id > 0) {
      history.replaceState(null, '', location.pathname);  // ricaricando non si riapre
      await openFromArchive(id, q.get('from') ? 'duplicate' : 'edit');
    }
  }

  boot();
})();
