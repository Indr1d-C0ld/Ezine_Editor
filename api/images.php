<?php
// Libreria delle immagini già caricate.
//   GET                   -> elenco, dalla più recente: percorso, misure, peso, se è in uso
//   GET ?miniatura=NOME   -> anteprima ridotta (JPEG, lato massimo 320 px)
//
// Le versioni retinate non compaiono: si riparte sempre dall'originale, e lo
// stile si sceglie nel modulo.
require __DIR__ . '/lib.php';
ezine_metodo('GET');

if (isset($_GET['miniatura'])) {
    $nome = (string) $_GET['miniatura'];
    $file = DIR_UPLOADS . '/' . $nome;
    if (!preg_match('/^[a-f0-9]{24}\.(png|jpg)$/', $nome) || !is_file($file)) ezine_errore('Immagine non trovata', 404);
    ini_set('memory_limit', '384M');
    $src = @imagecreatefromstring((string) file_get_contents($file));
    if (!$src) ezine_errore('Immagine non leggibile', 415);
    $k = min(1, 320 / max(imagesx($src), imagesy($src)));
    $w = max(1, (int) round(imagesx($src) * $k));
    $h = max(1, (int) round(imagesy($src) * $k));
    $dst = imagecreatetruecolor($w, $h);
    imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255));
    imagecopyresampled($dst, $src, 0, 0, 0, 0, $w, $h, imagesx($src), imagesy($src));
    header('Content-Type: image/jpeg');
    // il nome è casuale e il contenuto non cambia mai: il browser può tenerla
    header('Cache-Control: private, max-age=31536000, immutable');
    imagejpeg($dst, null, 78);
    exit;
}

$db = ezine_db();
$inUso = array_flip(ezine_immagini_in_uso($db));
$retinate = [];
foreach (['SELECT content FROM issues', 'SELECT content FROM issue_revisions',
          'SELECT payload FROM drafts', 'SELECT contenuto FROM deposito'] as $q) {
    $r = $db->query($q);
    while ($row = $r->fetchArray(SQLITE3_NUM)) {
        foreach (ezine_immagini_retinate(json_decode((string) $row[0], true)) as $n) $retinate[$n] = true;
    }
}
$out = [];
foreach (glob(DIR_UPLOADS . '/*.{png,jpg}', GLOB_BRACE) ?: [] as $file) {
    $nome = basename($file);
    if (!preg_match('/^[a-f0-9]{24}\.(png|jpg)$/', $nome) || isset($retinate[$nome])) continue;
    [$w, $h] = @getimagesize($file) ?: [0, 0];
    $out[] = ['url' => 'uploads/' . $nome, 'name' => $nome, 'width' => $w, 'height' => $h, 'bytes' => filesize($file),
              'in_use' => isset($inUso[$nome]), 'mtime' => filemtime($file)];
}
usort($out, fn($a, $b) => $b['mtime'] <=> $a['mtime'] ?: strcmp($a['name'], $b['name']));
ezine_json($out);
