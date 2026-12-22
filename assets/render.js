/* render.js – rendering condiviso del giornale.
 *
 * Usato da editor (index.html), archivio (archivio.php), esportazione HTML e
 * stampa. Prima la stessa logica esisteva in due copie, da modificare sempre
 * insieme: ogni differenza fra editor e archivio nasceva lì.
 *
 * Il testo degli articoli accetta Markdown essenziale (**grassetto**,
 * *corsivo*, [link](https://...), riga vuota = nuovo paragrafo) e, per
 * compatibilità con i contenuti già scritti, anche HTML.
 */
(function (global) {
  'use strict';

  const SCHEMA = 2;

  // Riduzione minima applicata dall'adattamento all'A4: sotto il 75% il corpo
  // del testo scende sotto i 7 punti stampati e smette di essere leggibile.
  const FIT_MIN = 0.75;

  // Valori neutri: la testata reale vive nelle impostazioni salvate sul server.
  const DEFAULT_MASTHEAD = {
    nameA: 'LA MIA',
    nameB: 'EZINE',
    fullName: 'La Mia Ezine',
    motto: 'Il tuo giornale, a modo tuo',
    subhead: 'INDIPENDENTE • LIBERO • PERSONALE',
    contact: '',
    price: 'Libero',
    disclaimer: '{nome} non si assume responsabilità per le allucinazioni uditive e visive derivanti dalla lettura ad alta voce di questo foglio. Vietato fotocopiare per fini commerciali – incoraggiato fotocopiare per fini sovversivi.',
    logo: '',
    exportName: 'ezine',
    sections: {
      straight: '✊ STRAIGHT FROM THE MAN',
      roundup: '🌍 ROUNDUP',
      letters: '📬 LETTERE',
      fight: '⚡ FIGHT THE POWER'
    }
  };

  // ---------- dati ----------

  function masthead(m) {
    const out = Object.assign({}, DEFAULT_MASTHEAD, m || {});
    out.sections = Object.assign({}, DEFAULT_MASTHEAD.sections, (m && m.sections) || {});
    return out;
  }

  // Completa un contenuto con tutte le sezioni previste. Un'uscita salvata da una
  // versione precedente (o inviata a mano all'API) può non averle: senza questo
  // passaggio il render lancia un TypeError e non mostra nulla.
  function normalize(c) {
    const d = Object.assign({ fullWidth: null, nextIssue: '', fixedRubric: '' }, c || {});
    d.header = Object.assign({ anno: '', numero: '', data: '', titleColor: '#8b1f1f' }, d.header);
    d.straightFromTheMan = Object.assign({ text: '' }, d.straightFromTheMan);
    d.fakeAd = Object.assign({ text: '', enabled: false, colored: false }, d.fakeAd);
    for (const k of ['colLeft', 'colRight', 'roundup', 'letters', 'fight']) {
      if (!Array.isArray(d[k])) d[k] = [];
    }
    // Adattamento all'A4: attivo se non disattivato esplicitamente. In fit c'è la
    // scala calcolata dall'editor per ciascuna pagina (0 = prima pagina).
    d.autoFit = d.autoFit !== false;
    d.fit = (Array.isArray(d.fit) ? d.fit : []).map(k =>
      (typeof k === 'number' && isFinite(k) ? Math.min(1, Math.max(FIT_MIN, k)) : 1));
    d.pages = (Array.isArray(d.pages) ? d.pages : []).map(p => ({
      title: (p && p.title) || '',
      columns: [1, 2, 3].includes(Number(p && p.columns)) ? Number(p.columns) : 2,
      articles: Array.isArray(p && p.articles) ? p.articles : []
    }));
    d.v = SCHEMA;
    return d;
  }

  const clone = o => JSON.parse(JSON.stringify(o));

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ---------- Markdown essenziale ----------

  function inlineMd(s) {
    // I link vengono messi da parte prima delle enfasi: un "_" dentro un URL non
    // deve diventare corsivo.
    const link = [];
    s = s.replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g, (_, t, u) => {
      link.push(`<a href="${esc(u)}">${t}</a>`);
      return `\u0000${link.length - 1}\u0000`;
    });
    s = s
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w*])\*([^*\n]+)\*(?![\w*])/g, '$1<em>$2</em>')
      .replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => link[i]);
  }

  // ---------- filtro dell'HTML scritto dall'autore ----------

  // I testi accettano un po' di HTML: i contenuti scritti prima del Markdown
  // usano <strong> ed <em>. Restano solo i tag di formattazione elencati qui,
  // senza attributi, più <a> con un indirizzo http(s) o mailto. Tutto il resto
  // viene tolto: i tag pericolosi insieme al loro contenuto (script, style,
  // iframe...), gli altri lasciando il testo. Alla fine ogni < e > rimasto nel
  // testo diventa entità, così nessun tag può ricomporsi da frammenti.
  // Vale ovunque: editor, archivio, stampa, export e pagine pubblicate.
  const TAG_PERMESSI = new Set(['strong', 'b', 'em', 'i', 'u', 's', 'mark', 'small', 'sub', 'sup', 'br', 'code', 'a']);
  const TAG_DA_SVUOTARE = new Set(['script', 'style', 'iframe', 'frame', 'object', 'embed', 'noscript', 'template',
                                   'textarea', 'select', 'svg', 'math', 'title', 'head', 'xmp', 'plaintext']);
  const ENT_ATTR = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' };

  function sanitize(html) {
    const src = String(html == null ? '' : html);
    const tag = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g;
    const testo = t => t.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let out = '', ultimo = 0, svuota = null, m;
    while ((m = tag.exec(src))) {
      if (!svuota) out += testo(src.slice(ultimo, m.index));
      ultimo = tag.lastIndex;
      if (!m[2]) continue;                                   // commento HTML
      const chiude = m[1] === '/', nome = m[2].toLowerCase();
      if (svuota) { if (chiude && nome === svuota) svuota = null; continue; }
      if (TAG_DA_SVUOTARE.has(nome)) { if (!chiude && !/\/\s*$/.test(m[3])) svuota = nome; continue; }
      if (!TAG_PERMESSI.has(nome)) continue;
      if (nome === 'br') { if (!chiude) out += '<br>'; continue; }
      if (chiude) { out += `</${nome}>`; continue; }
      if (nome === 'a') {
        const h = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[3]);
        const url = h ? (h[1] ?? h[2] ?? h[3]).replace(/&amp;|&quot;|&#39;|&lt;|&gt;/g, x => ENT_ATTR[x]).trim() : '';
        out += /^(https?:\/\/|mailto:)/i.test(url) ? `<a href="${esc(url)}">` : '<a>';
        continue;
      }
      out += `<${nome}>`;
    }
    if (!svuota) out += testo(src.slice(ultimo));
    return out;
  }

  const safe = t => sanitize(t);                              // titoli, occhielli, firme, didascalie
  const md = t => sanitize(inlineMd(String(t || '')));         // testi brevi con Markdown

  function paragraphs(text) {
    return String(text || '')
      .split(/\n\s*\n/)
      .map(p => p.trim())
      .filter(Boolean)
      .map(p => sanitize(inlineMd(p).replace(/\n/g, '<br>')));
  }

  // Divide un paragrafo HTML circa a metà, su uno spazio fuori dai tag.
  function splitHtml(html) {
    const mid = html.length / 2;
    let inTag = false, best = -1;
    for (let i = 0; i < html.length; i++) {
      const ch = html[i];
      if (ch === '<') inTag = true;
      else if (ch === '>') inTag = false;
      else if (ch === ' ' && !inTag && (best === -1 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
    }
    return best === -1 ? [html, ''] : [html.slice(0, best), html.slice(best + 1)];
  }

  // ---------- articoli ----------

  // sizes: misure note delle immagini ({percorso: [larghezza, altezza]}). Con
  // width e height nel tag il browser riserva lo spazio giusto anche prima che
  // il file arrivi: senza, una pagina misurata troppo presto risulta più corta.
  function renderImage(art, sizes) {
    if (!art.image) return '';
    const wh = sizes && sizes[art.image];
    const dim = wh && wh[0] && wh[1] ? ` width="${Number(wh[0])}" height="${Number(wh[1])}"` : '';
    const legacy = art.imageBaked ? '' : { woodcut: 'img-woodcut', bitmap: 'img-bitmap', dither: 'img-bitmap',
                                           contrast: 'img-contrast', xerox: 'img-xerox' }[art.imageStyle] || '';
    // "Bianco e nero contrastato" ha toni di grigio: niente pixel netti come nei retini
    const baked = !art.imageBaked ? '' : art.imageStyle === 'contrast' ? 'img-baked img-gray' : 'img-baked';
    const cls = ['article-img', legacy, baked].filter(Boolean).join(' ');
    const fl = art.imageFloat === 'left' || art.imageFloat === 'right' ? ` float-${art.imageFloat}` : '';
    const cap = art.imageCaption ? `<figcaption class="caption">${safe(art.imageCaption)}</figcaption>` : '';
    return `<figure class="image-wrapper${fl}"><img class="${cls}" src="${esc(art.image)}"${dim} alt="${esc(art.imageCaption || 'illustrazione')}">${cap}</figure>`;
  }

  function renderArticle(art, opts = {}) {
    if (!art) return '';
    const fw = !!opts.fullWidth;
    let h = '';
    if (art.kicker) h += `<div class="kicker">${safe(art.kicker)}</div>`;
    if (art.title) {
      h += fw && art.fwTitleSize
        ? `<h2 class="fw-title" style="font-size:${esc(art.fwTitleSize)};text-align:${esc(art.fwTitleAlign || 'center')}">${safe(art.title)}</h2>`
        : `<h2>${safe(art.title)}</h2>`;
    }
    if (art.byline) h += `<div class="byline">${safe(art.byline)}</div>`;

    const img = renderImage(art, opts.sizes);
    const pos = art.imagePosition || 'top';
    const floated = art.imageFloat === 'left' || art.imageFloat === 'right';
    const align = fw && art.fwTextAlign ? ` style="text-align:${esc(art.fwTextAlign)}"` : '';
    const IMG = '\u0001';

    let paras = paragraphs(art.text);
    if (img && pos === 'middle') {
      if (paras.length >= 2) {
        const at = Math.ceil(paras.length / 2);
        paras = [...paras.slice(0, at), IMG, ...paras.slice(at)];
      } else if (paras.length === 1) {
        const [a, b] = splitHtml(paras[0]);
        paras = b ? [a, IMG, b] : [a, IMG];
      } else {
        paras = [IMG];
      }
    }
    const body = paras.map(p => (p === IMG ? img : `<p${align}>${p}</p>`)).join('');
    const cols = fw ? Number(art.fwColumns || 1) : 1;
    const wrapped = cols > 1 ? `<div class="fullwidth-columns" style="column-count:${cols}">${body}</div>` : body;

    if (img && pos === 'top') h += img + wrapped;
    else if (img && pos === 'bottom') h += wrapped + img;
    else h += wrapped;
    if (floated) h = `<div class="clearfix">${h}</div>`;
    return h;
  }

  // ---------- strumenti di modifica (solo nell'editor) ----------

  // Nome per esteso di ogni comando: si legge passando sopra e nella lettura
  // vocale. opts.icon, fornita dall'editor, disegna le icone; senza restano i nomi.
  const TOOL_LABEL = { edit: 'Modifica', delete: 'Elimina', up: 'Sposta su', down: 'Sposta giù', park: 'Metti da parte',
                       hide: 'Nascondi', enable: 'Attiva', reset: 'Testo predefinito', add: 'Aggiungi', addFw: 'Aggiungi articolo a tutta larghezza' };
  const TOOL_TEXT = ['edit', 'enable', 'add', 'addFw'];      // questi mostrano sempre anche il nome

  function tools(loc, index, actions, o) {
    const idx = index == null ? '' : ` data-index="${index}"`;
    // uno <span>: dentro un <p> un <div> lo chiuderebbe, lasciando fuori i comandi
    return `<span class="ez-tools">${actions.map(a => {
      const label = TOOL_LABEL[a] || a, icon = o && o.icon ? o.icon(a) : '';
      const inner = icon ? icon + (TOOL_TEXT.includes(a) ? `<span>${label}</span>` : '') : label;
      return `<button type="button" class="ez-btn ez-${a}" data-act="${a}" data-loc="${loc}"${idx} title="${label}" aria-label="${label}">${inner}</button>`;
    }).join('')}</span>`;
  }

  function isGhost(o, loc, index) {
    return o.ghost && o.ghost.loc === loc && (o.ghost.index == null || o.ghost.index === index);
  }

  // Un elemento che si sta ancora scrivendo non esiste nel numero: niente
  // comandi e niente trascinamento finché non viene aggiunto.
  const isNew = (o, loc, index) => isGhost(o, loc, index) && !!o.ghost.isNew;

  function articleList(list, loc, o) {
    return list.map((art, i) => {
      const ghost = isGhost(o, loc, i) ? ' ez-ghost' : '';
      const usable = o.editable && !isNew(o, loc, i);
      const drag = usable ? ` draggable="true" data-loc="${loc}" data-index="${i}"` : '';
      const acts = ['edit', 'delete', 'park'];
      if (i > 0) acts.push('up');
      if (i < list.length - 1 && !isNew(o, loc, i + 1)) acts.push('down');
      return `<article class="ez-item${ghost}"${drag}>${renderArticle(art, { sizes: o.sizes })}${usable ? tools(loc, i, acts, o) : ''}</article>`;
    }).join('');
  }

  function listSection(d, key, title, o) {
    let h = `<div><h2>${title}</h2><div class="ez-drop" data-loc="${key}">`;
    d[key].forEach((item, i) => {
      const ghost = isGhost(o, key, i) ? ' ez-ghost' : '';
      h += `<p class="ez-item${ghost}">${md(item.text)}${o.editable && !isNew(o, key, i) ? tools(key, i, ['edit', 'delete'], o) : ''}</p>`;
    });
    if (o.editable) h += tools(key, null, ['add'], o);
    return h + '</div></div>';
  }

  // ---------- pagine ----------

  function titleFontSize(text, hasLogo) {
    // Il titolo resta su una riga: la dimensione scende con la lunghezza del nome.
    const avail = hasLogo ? 600 : 690;
    const px = Math.max(26, Math.min(64, avail / (Math.max(text.length, 1) * 0.74)));
    return Math.round(px) + 'px';
  }

  // L'anno del copyright è quello della data di testata: rileggendo un numero
  // vecchio non deve cambiare. Senza un anno nella data vale quello corrente.
  function copyrightYear(d) {
    const y = /(?:^|\D)((?:19|20)\d{2})(?!\d)/.exec(String(d.header.data || ''));
    return y ? y[1] : String(new Date().getFullYear());
  }

  function renderHeader(d, m) {
    const h = d.header;
    const full = `${m.nameA} ${m.nameB}`.trim();
    const logo = m.logo ? `<img class="header-logo" src="${esc(m.logo)}" alt="" onerror="this.style.display='none'">` : '';
    const contact = m.contact ? `<span>📧 ${esc(m.contact)}</span>` : '';
    return `<div class="header">
      <div class="title-wrapper">${logo}
        <div class="title" style="font-size:${titleFontSize(full, !!m.logo)}"><span class="name-a">${esc(m.nameA)}</span>${m.nameB ? ` <span class="name-b">${esc(m.nameB)}</span>` : ''}</div>
      </div>
      ${m.motto ? `<div class="motto">“${esc(m.motto)}”</div>` : ''}
      ${m.subhead ? `<div class="subhead">${esc(m.subhead)}</div>` : ''}
      <div class="edition-info">
        <span>Anno ${esc(h.anno)} – Numero ${esc(h.numero)}</span>
        <span>${esc(h.data)}</span>
        <span>${esc(m.price)}</span>
      </div>
      <div class="edition-info">${contact}<span>${esc(m.fullName)} © ${copyrightYear(d)}</span></div>
    </div>`;
  }

  function renderFooter(d, m, o) {
    // le voci vuote si vedono solo nell'editor, dove servono per riempirle
    const voce = (loc, titolo, testo) => (!testo && !o.editable ? '' :
      `<span class="ez-item${isGhost(o, loc) ? ' ez-ghost' : ''}">➤ ${titolo}: ${md(testo)}${o.editable ? tools(loc, null, testo ? ['edit', 'delete'] : ['add'], o) : ''}</span>`);
    const voci = voce('nextIssue', 'PROSSIMO NUMERO', d.nextIssue) + voce('rubric', 'RUBRICA FISSA', d.fixedRubric);
    let h = '<footer>' + (voci ? `<div class="edition-info">${voci}</div>` : '');
    if (m.disclaimer) h += `<p>${esc(m.disclaimer.replace(/\{nome\}/g, m.fullName))}</p>`;
    return h + '</footer>';
  }

  function renderFront(d, m, o) {
    let h = renderHeader(d, m);

    if (d.fullWidth) {
      h += `<div class="full-width ez-item${isGhost(o, 'fullWidth') ? ' ez-ghost' : ''}">${renderArticle(d.fullWidth, { fullWidth: true, sizes: o.sizes })}${o.editable && !isNew(o, 'fullWidth') ? tools('fullWidth', null, ['edit', 'delete', 'park'], o) : ''}</div>`;
    } else if (o.editable) {
      h += `<div class="full-width ez-empty"><em>Nessun articolo a tutta larghezza</em>${tools('fullWidth', null, ['addFw'], o)}</div>`;
    }

    h += `<div class="columns-2"><div class="ez-drop" data-loc="colLeft">${articleList(d.colLeft, 'colLeft', o)}</div>`;
    h += `<div class="ez-drop" data-loc="colRight">${articleList(d.colRight, 'colRight', o)}</div></div>`;

    if (d.fakeAd.enabled) {
      h += `<div class="fake-ad ez-item${d.fakeAd.colored ? ' fake-ad-colored' : ''}${isGhost(o, 'fakeAd') ? ' ez-ghost' : ''}">${md(d.fakeAd.text)}${o.editable ? tools('fakeAd', null, ['edit', 'hide'], o) : ''}</div>`;
    } else if (o.editable) {
      h += `<div class="fake-ad ez-empty"><em>Consiglio nascosto</em>${tools('fakeAd', null, ['enable'], o)}</div>`;
    }

    // Riquadro e colonne brevi: se sono vuoti non si stampa il solo titolo. Le
    // colonne rimaste si dividono tutta la larghezza.
    const riquadro = paragraphs(d.straightFromTheMan.text);
    if (riquadro.length || o.editable) {
      h += `<div class="feature-box ez-item${isGhost(o, 'straight') ? ' ez-ghost' : ''}"><h3>${esc(m.sections.straight)}</h3>`;
      h += riquadro.map(p => `<p>${p}</p>`).join('');
      if (o.editable) h += tools('straight', null, ['edit', 'reset'], o);
      h += '</div>';
    }
    const brevi = ['roundup', 'letters', 'fight'].filter(k => o.editable || d[k].length);
    if (brevi.length) {
      h += `<hr><div class="columns-3" style="--n:${brevi.length}">`;
      h += brevi.map(k => listSection(d, k, esc(m.sections[k]), o)).join('');
      h += '</div>';
    }
    return h;
  }

  function renderInner(d, m, page, i, o) {
    const n = i + 2;
    let h = `<div class="running-head"><span><b>${esc(m.fullName)}</b></span><span>Anno ${esc(d.header.anno)} – Numero ${esc(d.header.numero)}</span><span>pag. ${n}</span></div>`;
    if (page.title) h += `<h1 class="page-title">${safe(page.title)}</h1>`;
    const loc = `page:${i}`;
    h += `<div class="flow ez-drop" data-loc="${loc}" style="column-count:${page.columns}">${articleList(page.articles, loc, o)}</div>`;
    if (o.editable && !page.articles.length) {
      h += `<div class="ez-empty"><em>Pagina vuota: scegli “Pagina ${n}” come destinazione nel pannello per aggiungere articoli.</em></div>`;
    }
    return h;
  }

  /**
   * Rende un'uscita.
   *  opts.editable  mostra i comandi di modifica (solo editor)
   *  opts.ghost     {loc, index, isNew} elemento in anteprima mentre lo si scrive
   *  opts.sizes     misure note delle immagini, vedi renderImage
   *  opts.icon      disegna l'icona di un comando di modifica (solo editor)
   *  opts.bw        modalità fotocopia in bianco e nero
   *  opts.pagesOnly restituisce un array con l'HTML di ciascuna pagina
   */
  function render(content, mh, opts = {}) {
    const d = normalize(content);
    const m = masthead(mh);
    const o = Object.assign({ editable: false, ghost: null }, opts);

    const pages = [];
    const lastInner = d.pages.length - 1;
    // La pagina adattata viene ridotta con zoom (che, a differenza di transform,
    // conta anche nell'impaginazione e in stampa) e allargata in proporzione:
    // il testo si riimpagina su righe più lunghe invece di rimpicciolire soltanto.
    const body = (i, html) => {
      const k = d.autoFit ? (d.fit[i] || 1) : 1;
      const style = k < 0.999 ? ` style="zoom:${k};width:calc(190mm / ${k})"` : '';
      return `<div class="page-body"${style}>${html}</div>`;
    };
    let front = renderFront(d, m, o);
    if (lastInner < 0) front += renderFooter(d, m, o);
    pages.push(`<section class="page page-front">${body(0, front)}</section>`);
    d.pages.forEach((p, i) => {
      let inner = renderInner(d, m, p, i, o);
      if (i === lastInner) inner += renderFooter(d, m, o);
      pages.push(`<section class="page page-inner" data-page="${i}">${body(i + 1, inner)}</section>`);
    });

    if (o.pagesOnly) return pages;
    const cls = ['newspaper', o.editable ? 'editing' : '', o.bw ? 'bw' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}" style="--accent:${esc(d.header.titleColor || '#8b1f1f')}">${pages.join('')}</div>`;
  }

  // ---------- libretto ----------

  // Ordine di stampa per un libretto pinzato al centro: n pagine (multiplo di 4,
  // completato con pagine bianche), due per facciata, fronte e retro.
  // Esempio con 8: [8|1] [2|7] [6|3] [4|5].
  function bookletOrder(count) {
    const n = Math.max(4, Math.ceil(count / 4) * 4);
    const sides = [];
    for (let s = 0; s < n / 4; s++) {
      sides.push([n - 2 * s, 2 * s + 1]);
      sides.push([2 * s + 2, n - 2 * s - 1]);
    }
    return { n, sides };
  }

  function renderBooklet(content, mh, opts = {}) {
    const pages = render(content, mh, Object.assign({}, opts, { pagesOnly: true, editable: false }));
    const { n, sides } = bookletOrder(pages.length);
    const blank = '<section class="page page-blank"></section>';
    const at = k => pages[k - 1] || blank;
    const html = sides.map(([l, r]) => `<div class="sheet-side"><div class="slot">${at(l)}</div><div class="slot">${at(r)}</div></div>`).join('');
    const d = normalize(content);
    return {
      html: `<div class="newspaper booklet${opts.bw ? ' bw' : ''}" style="--accent:${esc(d.header.titleColor || '#8b1f1f')}">${html}</div>`,
      pages: pages.length, padded: n, sheets: n / 4
    };
  }

  // ---------- adattamento all'A4 ----------

  // Altezza dell'area stampabile di un A4 (277 mm), in pixel dello schermo.
  function a4LimitPx() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;height:277mm;width:1px';
    document.body.appendChild(probe);
    const limit = probe.getBoundingClientRect().height;
    probe.remove();
    return limit;
  }

  // Quanto ogni pagina eccede l'area stampabile di un A4 (190 × 277 mm).
  // getBoundingClientRect e non offsetHeight: tiene conto dello zoom delle
  // pagine adattate.
  function measureOverflow(root) {
    const limit = a4LimitPx();
    return Array.from(root.querySelectorAll('.page')).map((page, i) => {
      const body = page.querySelector('.page-body');
      const h = body ? body.getBoundingClientRect().height : 0;
      return { page: i + 1, el: page, limitPx: limit, heightPx: h, ratio: h / limit };
    });
  }

  /**
   * Scala più grande (fra FIT_MIN e 1) a cui una pagina sta nell'A4.
   * measureAt(k) restituisce l'altezza della pagina ridotta a k. La ricerca è
   * binaria perché l'altezza non è proporzionale a k: riducendo, il testo si
   * riimpagina su righe più lunghe. Se nemmeno al minimo la pagina sta nel
   * foglio, restituisce FIT_MIN: la riduzione resta leggibile, e l'eccedenza
   * va spostata in un'altra pagina.
   */
  function fitScale(measureAt, limit, min = FIT_MIN) {
    if (measureAt(1) <= limit) return 1;
    if (measureAt(min) > limit) return min;
    let lo = min, hi = 1;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (measureAt(mid) <= limit) lo = mid; else hi = mid;
    }
    return Math.floor(lo * 1000) / 1000;
  }

  // Applica una scala di prova a una pagina già nel DOM e ne misura l'altezza.
  function measurePageAt(body, k) {
    body.style.zoom = k < 0.999 ? String(k) : '';
    body.style.width = k < 0.999 ? `calc(190mm / ${k})` : '';
    return body.getBoundingClientRect().height;
  }

  // ---------- indirizzi email ----------

  // Gli indirizzi email nelle pagine diffuse (export e pubblicazione) vengono
  // spezzati con frammenti nascosti, e @ e . scritti come entità. Chi legge
  // vede e copia l'indirizzo giusto: il testo nascosto non finisce negli
  // appunti né nella lettura vocale. Nel sorgente invece l'indirizzo intero non
  // esiste, quindi i programmi che raccolgono email per lo spam non lo trovano;
  // chi toglie i tag e tiene il testo ottiene un indirizzo non valido. Il
  // frammento è "(togli)" e non il classico NOSPAM, che i raccoglitori sanno
  // eliminare; e se un browser senza stile lo mostrasse, si capisce cosa farne.
  const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
  const ESCA = '<span class="ez-esca" hidden>(togli)</span>';

  function obfuscateEmail(addr) {
    const at = addr.indexOf('@');
    const local = addr.slice(0, at), domain = addr.slice(at + 1);
    const cut = Math.max(1, Math.floor(local.length / 2));
    const dot = domain.lastIndexOf('.');
    const ent = s => esc(s).replace(/\./g, '&#46;');
    return `<span class="ez-email">${ent(local.slice(0, cut))}${ESCA}${ent(local.slice(cut))}&#64;${ESCA}`
         + `${ent(domain.slice(0, dot))}&#46;${ent(domain.slice(dot + 1))}</span>`;
  }

  // Solo nel testo, mai dentro i tag: un link mailto: deve restare valido.
  function obfuscateEmails(html) {
    return html.split(/(<[^>]*>)/).map(p => (p.charAt(0) === '<' ? p : p.replace(EMAIL, obfuscateEmail))).join('');
  }

  // ---------- documenti autonomi (esportazione e stampa) ----------

  let cssCache = null;
  async function css() {
    if (cssCache) return cssCache;
    const res = await fetch('assets/newspaper.css', { cache: 'no-cache' });
    if (!res.ok) throw new Error('Foglio di stile non disponibile');
    return (cssCache = await res.text());
  }

  const toDataUri = blob => new Promise((ok, ko) => {
    const fr = new FileReader();
    fr.onload = () => ok(fr.result);
    fr.onerror = () => ko(fr.error);
    fr.readAsDataURL(blob);
  });

  // Il logo originale può pesare molto: nell'intestazione è alto 60px, quindi
  // ne basta una versione a 120px, o a 360px per la stampa (oltre 500 dpi).
  async function logoUri(src, h) {
    try {
      // onload e non img.decode(): in una scheda non visibile decode() viene
      // rimandato a tempo indeterminato, e "Esporta" o "Pubblica" resterebbero
      // fermi finché non si torna sulla scheda.
      const img = await new Promise((ok, ko) => {
        const i = new Image();
        const t = setTimeout(() => ko(new Error('logo non caricato')), 8000);
        i.onload = () => { clearTimeout(t); ok(i); };
        i.onerror = () => { clearTimeout(t); ko(new Error('logo non leggibile')); };
        i.src = src;
      });
      h = Math.min(h, img.naturalHeight);
      const k = h / img.naturalHeight;
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    } catch (e) {
      return null;
    }
  }

  // Sostituisce immagini caricate e logo con data URI: il file risultante si
  // apre ovunque, senza dipendere dal sito. Le immagini esterne restano link.
  async function inlineAssets(html, mh, logoPx = 120) {
    const m = masthead(mh);
    if (m.logo && !/^data:/.test(m.logo)) {
      const uri = await logoUri(m.logo, logoPx);
      html = html.split(`src="${esc(m.logo)}"`).join(uri ? `src="${uri}"` : 'src=""');
    }
    const locali = [...new Set((html.match(/src="(uploads\/[a-f0-9]{24}\.(?:png|jpg))"/g) || [])
      .map(s => s.slice(5, -1)))];
    for (const path of locali) {
      try {
        const res = await fetch(path);
        if (!res.ok) continue;
        const uri = await toDataUri(await res.blob());
        html = html.split(`src="${path}"`).join(`src="${uri}"`);
      } catch (e) { /* resta il percorso: meglio un'immagine mancante che un export fallito */ }
    }
    return html;
  }

  const PAGE_RULE = {
    normal: '@page { size: A4 portrait; margin: 10mm; }',
    booklet: '@page { size: A4 landscape; margin: 0; }'
  };

  // Lettura su schermi stretti: export e pagine pubblicate diventano una colonna
  // sola, con caratteri leggibili e senza la riduzione all'A4. Vale solo a
  // schermo: la stampa resta identica anche da telefono. Non sta in
  // newspaper.css perché l'editor deve mostrare l'A4 anche su un telefono.
  const READING_CSS = `
@media screen and (max-width: 820px) {
  html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  body { padding: 0 !important; background: #fef9ef !important; }
  .newspaper .page { width: auto; min-height: 0; margin: 0; padding: 20px 16px; border: none; box-shadow: none; overflow-wrap: break-word; }
  .newspaper .page + .page { border-top: 4px double var(--ink); }
  .newspaper .page-body { width: auto !important; zoom: 1 !important; }
  .newspaper .title-wrapper { flex-wrap: wrap; gap: 6px 14px; }
  .newspaper .title { white-space: normal; transform: none; font-size: clamp(1.8rem, 9.5vw, 3.2rem) !important; }
  .newspaper .motto { font-size: 0.9rem; }
  .newspaper .edition-info { flex-wrap: wrap; justify-content: center; gap: 0.2rem 1rem; font-size: 0.8rem; }
  .newspaper .edition-info > span, .newspaper .edition-info > span:first-child, .newspaper .edition-info > span:last-child { flex: 0 1 auto; text-align: center; }
  .newspaper .columns-2, .newspaper .columns-3 { grid-template-columns: 1fr; gap: 0.6rem; }
  .newspaper .flow, .newspaper .fullwidth-columns { column-count: 1 !important; }
  .newspaper p { font-size: 1rem; line-height: 1.5; text-align: left !important; }
  .newspaper h2 { font-size: 1.35rem; line-height: 1.2; }
  .newspaper h2.fw-title { font-size: clamp(1.6rem, 8vw, 2.6rem) !important; }
  .newspaper .page-title { font-size: 1.6rem; }
  .newspaper .kicker, .newspaper .byline, .newspaper .caption, .newspaper .fake-ad, .newspaper footer, .newspaper footer p { font-size: 0.82rem; }
  .newspaper .running-head { font-size: 0.72rem; }
  .newspaper .float-left, .newspaper .float-right { float: none; width: 100%; margin: 0.6rem 0; }
}`;

  function shell(title, styles, body, extraHead = '') {
    return `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><style>${styles}</style>${extraHead}</head>
<body style="margin:0;padding:8mm 0;background:#e6e3db">${body}</body></html>`;
  }

  async function exportDocument(content, mh, opts = {}) {
    const m = masthead(mh);
    const body = await inlineAssets(obfuscateEmails(render(content, m, { bw: opts.bw })), m);
    const styles = (await css()) + '\n' + PAGE_RULE.normal + READING_CSS + '\n@media print { body { padding: 0 !important; background: #fff !important; } }';
    return shell(opts.title || m.fullName, styles, body);
  }

  async function printDocument(content, mh, opts = {}) {
    const m = masthead(mh);
    let body, rule, banner = '';
    if (opts.mode === 'booklet') {
      const b = renderBooklet(content, m, { bw: opts.bw });
      body = b.html;
      rule = PAGE_RULE.booklet;
      banner = `<div class="ez-istruzioni">Libretto: ${b.pages === 1 ? '1 pagina' : `${b.pages} pagine`}${b.padded > b.pages ? ` + ${b.padded - b.pages === 1 ? '1 bianca' : `${b.padded - b.pages} bianche`}` : ''} su ${b.sheets === 1 ? '1 foglio' : `${b.sheets} fogli`} A4.
        Stampa <b>fronte/retro</b> con rilegatura sul <b>lato corto</b>, piega i fogli a metà tutti insieme e pinza al centro.</div>`;
    } else {
      body = render(content, m, { bw: opts.bw });
      rule = PAGE_RULE.normal;
    }
    body = await inlineAssets(body, m, 360);
    const styles = (await css()) + '\n' + rule + `
      .ez-istruzioni { max-width: 297mm; margin: 0 auto 6mm; font: 14px/1.4 system-ui, sans-serif; background: #fff8d6; border: 1px solid #c9b45c; padding: 10px 14px; }
      @media print { .ez-istruzioni { display: none; } body { padding: 0 !important; background: #fff !important; } }`;
    const script = '<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},200)});<\/script>';
    return shell(opts.title || m.fullName, styles, banner + body, script);
  }

  // ---------- favicon ----------

  function favicon(letter, color) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = color || '#8b1f1f';
    g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff';
    g.font = 'bold 40px Georgia, serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText((letter || 'E').charAt(0).toUpperCase(), 32, 35);
    let link = document.querySelector('link[rel="icon"]');
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
    link.href = c.toDataURL('image/png');
  }

  global.Ezine = {
    SCHEMA, FIT_MIN, DEFAULT_MASTHEAD, masthead, normalize, clone, esc,
    inlineMd, sanitize, paragraphs, renderArticle, render, renderBooklet, bookletOrder,
    measureOverflow, a4LimitPx, fitScale, measurePageAt, obfuscateEmails,
    exportDocument, printDocument, inlineAssets, favicon
  };
})(window);
