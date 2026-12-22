<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Archivio</title>
  <link rel="stylesheet" href="assets/ui.css?v=5">
  <link rel="stylesheet" href="assets/archivio.css?v=5">
</head>
<body class="ui archivio">

<header class="bar">
  <div class="bar-id">
    <h1 id="pageTitle">Archivio</h1>
    <div class="bar-sub" id="count">Archivio</div>
  </div>
  <div class="bar-acts">
    <a class="btn" href="index.html" data-icon="edit" title="Torna all'editor" aria-label="Editor"><span class="lbl">Editor</span></a>
  </div>
</header>

<main class="sheet">
  <form class="search" id="searchForm" role="search">
    <input type="search" id="searchText" placeholder="Cerca nei titoli e negli articoli…" aria-label="Cerca nei titoli e negli articoli">
    <select id="sortBy" aria-label="Ordina per">
      <option value="modifica">Ultima modifica</option>
      <option value="creazione">Più nuove</option>
      <option value="titolo">Titolo</option>
    </select>
  </form>
  <div class="tags tag-bar" id="tagBar" aria-label="Etichette" hidden></div>
  <datalist id="tagList"></datalist>
  <details class="cloud" id="cloud" hidden>
    <summary>Parole più frequenti</summary>
    <div id="cloudSpan"></div>
  </details>
  <div class="filter-info" id="filterInfo" role="status" hidden></div>

  <div id="issueList" aria-label="Uscite"></div>
  <div class="empty" id="emptyMsg" hidden></div>

  <h2 class="section">Sito pubblico</h2>
  <section class="tool">
    <p>Le uscite pubblicate formano un sito statico, che <b>questo server non serve mai</b>: lo scarichi e lo carichi su un hosting statico o un servizio onion. Ogni pagina è autonoma, si legge anche dal telefono e non fa contattare a chi legge nessun sito terzo.</p>
    <p id="pubSummary">Caricamento…</p>
    <div class="note" id="pubContactNote" hidden></div>
    <div class="btn-row">
      <a class="btn primary" id="pubDownload" href="api/site_package.php" data-icon="download">Scarica il sito (.zip)</a>
      <a class="btn" id="pubPreview" href="api/site_preview.php/index.html" target="_blank" rel="noopener" data-icon="eye" title="Il sito come lo vedranno i lettori. Lo vedi solo tu, dietro il login.">Anteprima del sito</a>
    </div>
    <label for="pubUrl">Indirizzo pubblico del sito (facoltativo: serve solo al feed RSS)</label>
    <input type="url" id="pubUrl" placeholder="https://… oppure http://….onion/">
    <label class="check"><input type="checkbox" id="pubNoindex"> Escludi dai motori di ricerca</label>
    <div class="btn-row"><button type="button" id="pubSaveBtn">Salva impostazioni</button></div>
  </section>

  <h2 class="section">Manutenzione</h2>
  <div class="tools">
    <section class="tool">
      <h3>Backup</h3>
      <p>Un unico file .zip con uscite, cronologia, articoli in attesa, modelli, testata e immagini.</p>
      <a class="btn" href="api/backup.php" data-icon="download">Scarica il backup</a>
    </section>
    <section class="tool">
      <h3>Ripristino</h3>
      <p>Aggiunge ciò che c'è nel backup senza cancellare nulla. Le uscite già presenti vengono saltate.</p>
      <input type="file" id="restoreFile" accept=".zip,application/zip" aria-label="File di backup">
      <label class="check"><input type="checkbox" id="restoreSettings"> Sostituisci anche la testata</label>
      <div class="btn-row"><button type="button" id="restoreBtn" data-icon="upload">Ripristina</button></div>
      <div class="result" id="restoreResult" role="status"></div>
    </section>
    <section class="tool">
      <h3>Immagini inutilizzate</h3>
      <p>Le immagini tolte dagli articoli restano sul server. Qui le trovi e le elimini.</p>
      <div class="btn-row">
        <button type="button" id="cleanupCheckBtn" data-icon="search">Controlla</button>
        <button type="button" id="cleanupDoBtn" class="danger" data-icon="delete" hidden>Elimina</button>
      </div>
      <div class="result" id="cleanupResult" role="status"></div>
    </section>
  </div>
</main>

<script src="assets/ui.js?v=5"></script>
<script src="assets/render.js?v=5"></script>
<script src="assets/archivio.js?v=5"></script>
</body>
</html>
