/* ui.js – elementi d'interfaccia comuni a editor e archivio.
 *
 *   UI.icon(nome)           icona SVG in linea, dello stesso colore del testo
 *   UI.icons(radice)        disegna le icone degli elementi con data-icon
 *   UI.toast(testo, opz)    avviso discreto che non blocca il lavoro
 *   UI.ask(opz)             finestra di scelta: Promise con il valore del pulsante
 *   UI.prompt(opz)          chiede una riga di testo: Promise con testo o null
 *
 * Le icone sono disegnate qui e non sono emoji: queste cambiano aspetto (o
 * mancano) da un sistema all'altro. Nessun file esterno da scaricare.
 */
(function (global) {
  'use strict';

  const P = {
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
    delete: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    park: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1.5 3h5L16 13h5"/>',
    hide: '<path d="M4 4l16 16M10 6.2A9.6 9.6 0 0 1 12 6c5 0 8.5 4 9.5 6a15 15 0 0 1-2.7 3.5M6.5 7.7A14.5 14.5 0 0 0 2.5 12c1 2 4.5 6 9.5 6a9.5 9.5 0 0 0 4-.9"/>',
    eye: '<path d="M2.5 12c1-2 4.5-6 9.5-6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6z"/><circle cx="12" cy="12" r="2.7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    reset: '<path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
    print: '<path d="M7 9V4h10v5M7 17H4V9h16v8h-3"/><path d="M7 14h10v6H7z"/>',
    book: '<path d="M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v14"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>',
    upload: '<path d="M12 16V5M7 9l5-5 5 5M4 20h16"/>',
    archive: '<path d="M3 4h18v5H3zM5 9v11h14V9M10 13h4"/>',
    image: '<path d="M3 5h18v14H3z"/><circle cx="8.5" cy="10" r="1.6"/><path d="M3 17l5-4 4 3 4-5 5 5"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c5 5 5 12 0 17-5-5-5-12 0-17z"/>',
    copy: '<path d="M8 8h12v12H8z"/><path d="M16 8V4H4v12h4"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    close: '<path d="M5 5l14 14M19 5L5 19"/>',
    check: '<path d="M4 13l5 5L20 6"/>',
    warn: '<path d="M12 3.5L2.5 20h19z"/><path d="M12 10v4.5M12 17v.5"/>',
    link: '<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7L12 17"/>',
    file: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M12.5 11.5v6M9.5 14.5h6"/>',
    pages: '<path d="M8 3h11v14H8z"/><path d="M5 7v14h11M11 7h5M11 10h5M11 13h3"/>',
    number: '<path d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4"/>',
    masthead: '<path d="M3 5h18M3 9h18M3 14h8M3 18h8M14 13h7v6h-7z"/>',
    clean: '<path d="M14 4l-3 8M7 12h9l1 8H5z"/><path d="M9 20v-3M13 20v-3"/>'
  };
  // nomi dei comandi dell'anteprima (render.js) che usano la stessa icona
  Object.assign(P, { enable: P.eye, add: P.plus, addFw: P.plus });

  const icon = n => (P[n] ? `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[n]}</svg>` : '');
  function icons(root) {
    for (const el of (root || document).querySelectorAll('[data-icon]')) {
      if (!el.querySelector(':scope > svg.ico')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
    }
  }

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  // ---------- avvisi ----------

  let area = null;
  /** opz: { type: 'ok'|'warn'|'err', ms, action: { label, fn } } */
  function toast(text, opts = {}) {
    if (!area) {
      area = el('div', 'ui-toasts');
      area.setAttribute('role', 'status');
      area.setAttribute('aria-live', 'polite');
    }
    // una finestra modale copre tutto il resto: finché è aperta gli avvisi stanno lì dentro
    const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
    if (area.parentNode !== host) host.appendChild(area);
    const type = opts.type || 'ok';
    const t = el('div', `ui-toast ${type}`);
    t.insertAdjacentHTML('afterbegin', icon(type === 'ok' ? 'check' : 'warn'));
    t.appendChild(el('span', '', text));
    const gone = () => t.remove();
    if (opts.action) {
      const b = el('button', 'ui-toast-act', opts.action.label);
      b.type = 'button';
      b.addEventListener('click', () => { gone(); opts.action.fn(); });
      t.appendChild(b);
    }
    const x = el('button', 'ui-toast-x');
    x.type = 'button'; x.title = 'Chiudi'; x.setAttribute('aria-label', 'Chiudi avviso');
    x.innerHTML = icon('close');
    x.addEventListener('click', gone);
    t.appendChild(x);
    area.appendChild(t);
    while (area.children.length > 4) area.firstChild.remove();
    // gli errori restano finché non li si chiude
    if (type !== 'err') setTimeout(gone, opts.ms || (opts.action ? 9000 : 4500));
  }

  // ---------- finestre di scelta ----------

  /**
   * opz: { title, text, list: [righe], body: elemento o funzione(chiudi) -> elemento,
   *        wide, buttons: [{ label, value, kind: 'primary'|'danger', icon }] }
   * Esc e il clic fuori valgono come annullare: la Promise dà null.
   */
  function ask(opts) {
    return new Promise(resolve => {
      const d = el('dialog', 'ui-dialog' + (opts.wide ? ' wide' : ''));
      let value = null;
      const close = v => { value = v === undefined ? null : v; d.close(); };
      const h = el('h2', '', opts.title);
      h.id = 'ui-dlg-' + Math.random().toString(36).slice(2);
      d.setAttribute('aria-labelledby', h.id);
      d.appendChild(h);
      if (opts.text) for (const p of String(opts.text).split('\n\n')) d.appendChild(el('p', '', p));
      if (opts.list && opts.list.length) {
        const ul = el('ul');
        for (const r of opts.list) ul.appendChild(el('li', '', r));
        d.appendChild(ul);
      }
      if (opts.body) d.appendChild(typeof opts.body === 'function' ? opts.body(close) : opts.body);
      const foot = el('div', 'ui-dialog-foot');
      for (const b of opts.buttons || [{ label: 'Chiudi', value: null }]) {
        const n = el('button', b.kind || 'secondary', b.label);
        n.type = 'button';
        if (b.icon) n.insertAdjacentHTML('afterbegin', icon(b.icon));
        n.addEventListener('click', () => close(b.value));
        foot.appendChild(n);
      }
      d.appendChild(foot);
      d.addEventListener('click', e => { if (e.target === d) close(null); });
      d.addEventListener('close', () => { d.remove(); resolve(value); });
      document.body.appendChild(d);
      icons(d);
      d.showModal();
      const first = d.querySelector('input, .primary, .danger') || foot.querySelector('button');
      if (first) first.focus();
    });
  }

  const confirm = (title, text, label = 'Continua', kind = 'primary') =>
    ask({ title, text, buttons: [{ label: 'Annulla', value: null }, { label, value: true, kind }] }).then(v => v === true);

  function prompt({ title, text, label, value = '', placeholder = '', ok = 'Conferma', type = 'text' }) {
    const input = el('input');
    input.type = type; input.value = value; input.placeholder = placeholder;
    return ask({
      title, text,
      body: close => {
        const l = el('label', 'ui-field', label);
        l.appendChild(input);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); close(true); } });
        return l;
      },
      buttons: [{ label: 'Annulla', value: null }, { label: ok, value: true, kind: 'primary' }]
    }).then(v => (v ? input.value.trim() : null));
  }

  // ---------- richieste al server ----------

  async function api(path, opts = {}) {
    let res;
    try { res = await fetch(path, opts); }
    catch (e) { throw new Error('il server non risponde, controlla la connessione'); }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(out.error || `Errore HTTP ${res.status}`); e.status = res.status; e.body = out; throw e; }
    return out;
  }
  const postJson = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  global.UI = { icon, icons, el, toast, ask, confirm, prompt, api, postJson };
})(window);
