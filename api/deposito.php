<?php
// Deposito: articoli messi da parte per un numero futuro ("articolo") e modelli
// di numero ("modello").
//   GET  ?tipo=articolo|modello           -> elenco, dal più recente, col contenuto
//   POST {tipo, titolo, contenuto}        -> mette da parte
//   POST {id, azione: "usato"|"elimina"}  -> segna come già usato, oppure elimina
//
// Usare un articolo non lo toglie dal deposito: lo segna soltanto. Se poi si
// annulla l'inserimento, il testo c'è ancora.
require __DIR__ . '/lib.php';
ezine_metodo('GET', 'POST');
$db = ezine_db();

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $tipo = $_GET['tipo'] ?? '';
    if (!in_array($tipo, EZINE_TIPI_DEPOSITO, true)) ezine_errore('Tipo non valido', 400);
    $st = $db->prepare('SELECT id, titolo, contenuto, created_at, usato_il FROM deposito WHERE tipo = :t ORDER BY id DESC');
    $st->bindValue(':t', $tipo, SQLITE3_TEXT);
    $r = $st->execute();
    $out = [];
    while ($row = $r->fetchArray(SQLITE3_ASSOC)) {
        $row['contenuto'] = json_decode($row['contenuto'], true);
        $row['parole'] = ezine_statistiche($row['contenuto'])['words'];
        $out[] = $row;
    }
    ezine_json($out);
}

$in = ezine_input_json();
if (isset($in['azione'])) {
    $id = ezine_id($in['id'] ?? null);
    $sql = ['usato' => 'UPDATE deposito SET usato_il = CURRENT_TIMESTAMP WHERE id = :id',
            'elimina' => 'DELETE FROM deposito WHERE id = :id'][$in['azione']] ?? null;
    if (!$sql) ezine_errore('Azione non valida', 400);
    $st = $db->prepare($sql);
    $st->bindValue(':id', $id, SQLITE3_INTEGER);
    $st->execute();
    if ($db->changes() === 0) ezine_errore('Voce non trovata', 404);
    ezine_json(['success' => true]);
}

$tipo = $in['tipo'] ?? '';
if (!in_array($tipo, EZINE_TIPI_DEPOSITO, true)) ezine_errore('Tipo non valido', 400);
if (!isset($in['contenuto']) || !is_array($in['contenuto'])) ezine_errore('Contenuto mancante', 400);
$json = json_encode($in['contenuto'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
if (strlen($json) > 5 * 1024 * 1024) ezine_errore('Contenuto troppo grande', 413);
$titolo = trim(preg_replace('/\s+/u', ' ', strip_tags((string) ($in['titolo'] ?? ''))) ?? '');
$st = $db->prepare('INSERT INTO deposito (tipo, titolo, contenuto) VALUES (:t, :n, :c)');
$st->bindValue(':t', $tipo, SQLITE3_TEXT);
$st->bindValue(':n', mb_substr($titolo, 0, 200) ?: 'Senza titolo', SQLITE3_TEXT);
$st->bindValue(':c', $json, SQLITE3_TEXT);
$st->execute();
ezine_json(['success' => true, 'id' => $db->lastInsertRowID()]);
