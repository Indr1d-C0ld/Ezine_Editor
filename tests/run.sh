#!/bin/bash
# =============================================================================
# Esegue tutti i test automatici dell'editor.
#
#   bash tests/run.sh
#
# Lavora su una copia temporanea dell'app, con un database vuoto e un server PHP
# di prova su una porta libera: il sito vero, il suo database e le immagini
# caricate non vengono mai toccati. A fine esecuzione (anche se un test fallisce
# o lo interrompi) la copia viene eliminata.
#
# Contiene:
#   - controllo di sintassi di tutto il PHP e il JavaScript
#   - tests/api_test.php     il backend via HTTP: uscite, cronologia, conflitti,
#                            ricerca, immagini e metadati, pubblicazione, backup
#   - tests/render_test.mjs  il motore di impaginazione (richiede Node; se manca
#                            viene saltato con un avviso)
#   - tests/history_test.mjs annulla e ripeti dell'editor (anche questo con Node)
#   - tests/editor_test.mjs  editor e archivio in un Chromium senza finestra
#                            (se manca Chromium viene saltato con un avviso)
#
# Le regole di Apache (.htaccess, autenticazione, header) il server di prova non
# le applica: per quelle c'è tests/check_apache.sh, da lanciare sul sito vero.
#
# Backend, impaginazione ed editor non dipendono l'uno dall'altro: girano insieme,
# ognuno con la sua copia e il suo server. L'esito si stampa sempre nello stesso ordine.
#
# Requisiti: php (con sqlite3, gd, fileinfo, mbstring, zip, exif), node facoltativo.
# Esce con codice 0 se tutto è superato, 1 altrimenti.
# =============================================================================
set -u

QUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SORGENTE="$(dirname "$QUI")"
LAVORO="$(mktemp -d -t ezine-test-XXXXXX)"
SERVER_PIDS=()
PARTI_PID=()

# L'anteprima del sito si costruisce nella cartella temporanea di sistema, in
# una sottocartella legata al percorso dell'app (vedi api/site_preview.php).
anteprima() { php -r 'echo sys_get_temp_dir(), "/ezine-anteprima-", substr(sha1(realpath($argv[1])), 0, 10);' "$1"; }
ANTEPRIME=()

pulizia() {
    trap - EXIT INT TERM
    local pid
    for pid in "${PARTI_PID[@]}"; do kill "$pid" 2>/dev/null; done
    # il server di prova ha dei processi figli: si fermano solo quelli suoi
    for pid in "${SERVER_PIDS[@]}"; do pkill -P "$pid" 2>/dev/null; kill "$pid" 2>/dev/null; done
    wait 2>/dev/null
    rm -rf "$LAVORO" "${ANTEPRIME[@]}"
}
trap pulizia EXIT
trap 'pulizia; exit 130' INT TERM

ESITO=0
fallito() { ESITO=1; }

# avvia_copia NOME: copia l'app in $LAVORO/NOME, con un database vuoto, e avvia
# un server di prova. Lascia il numero di porta in PORTA.
avvia_copia() {
    local copia="$LAVORO/$1" log="$LAVORO/$1.server.log"
    # Solo il codice: mai il database, le immagini caricate o le credenziali.
    mkdir -p "$copia/uploads"
    cp "$SORGENTE/index.html" "$SORGENTE/archivio.php" "$copia/"
    cp -r "$SORGENTE/assets" "$SORGENTE/api" "$copia/"
    cp "$SORGENTE/uploads/.htaccess" "$copia/uploads/"
    ANTEPRIME+=("$(anteprima "$copia")")
    PORTA=$(php -r '$s = stream_socket_server("tcp://127.0.0.1:0"); echo explode(":", stream_socket_get_name($s, false))[1];')
    # Il server di prova gira apposta in un fuso lontano da UTC (+5:30): un errore
    # legato all'ora locale, come una data che rivela il fuso orario della
    # redazione, su una macchina impostata in UTC passerebbe inosservato.
    # I limiti di caricamento sono quelli della configurazione consigliata.
    TZ=Asia/Kolkata PHP_CLI_SERVER_WORKERS=4 php -d upload_max_filesize=16M -d post_max_size=64M \
        -S "127.0.0.1:$PORTA" -t "$copia" > "$log" 2>&1 &
    SERVER_PIDS+=($!)
    for _ in $(seq 1 50); do
        php -r "exit(@fsockopen('127.0.0.1', $PORTA) ? 0 : 1);" 2>/dev/null && return 0
        sleep 0.1
    done
    echo "  ✗ il server di prova non si è avviato:"; cat "$log"; exit 1
}

# in_parallelo NOME comando...: lo lancia, tenendo da parte ciò che scrive.
PARTI=()
in_parallelo() {
    local nome="$1"; shift
    "$@" > "$LAVORO/$nome.esito" 2>&1 &
    PARTI+=("$nome"); PARTI_PID+=($!)
}

echo "── Sintassi"
for f in "$SORGENTE"/api/*.php "$SORGENTE/archivio.php"; do
    if out=$(php -l "$f" 2>&1); then echo "  ✓ ${f#$SORGENTE/}"; else echo "  ✗ ${f#$SORGENTE/}: $out"; fallito; fi
done
if command -v node >/dev/null 2>&1; then
    for f in "$SORGENTE"/assets/*.js; do
        if out=$(node --check "$f" 2>&1); then echo "  ✓ ${f#$SORGENTE/}"; else echo "  ✗ ${f#$SORGENTE/}: $out"; fallito; fi
    done
fi

SALTATI=""
avvia_copia backend
in_parallelo backend php "$QUI/api_test.php" "http://127.0.0.1:$PORTA" "$LAVORO/backend"
if command -v node >/dev/null 2>&1; then
    in_parallelo impaginazione node "$QUI/render_test.mjs"
    in_parallelo annulla node "$QUI/history_test.mjs"
    if command -v chromium >/dev/null 2>&1 || command -v chromium-browser >/dev/null 2>&1 || command -v google-chrome >/dev/null 2>&1; then
        avvia_copia editor
        in_parallelo editor node "$QUI/editor_test.mjs" "http://127.0.0.1:$PORTA"
    else
        SALTATI="Editor nel browser: saltato, Chromium non è installato"
    fi
else
    SALTATI="Impaginazione, annulla/ripeti ed editor: saltati, Node non è installato"
fi

for i in "${!PARTI[@]}"; do
    wait "${PARTI_PID[$i]}" || fallito
    cat "$LAVORO/${PARTI[$i]}.esito"
done
PARTI_PID=()
[ -n "$SALTATI" ] && printf '\n── %s\n' "$SALTATI"

# Errori PHP finiti nel log dei server (avvisi, eccezioni non gestite).
if grep -qiE "PHP (Fatal|Warning|Notice|Deprecated)" "$LAVORO"/*.server.log; then
    echo
    echo "── Errori registrati dal server di prova"
    grep -hiE "PHP (Fatal|Warning|Notice|Deprecated)" "$LAVORO"/*.server.log | sed 's/^/  /'
    fallito
fi

echo
[ "$ESITO" -eq 0 ] && echo "ESITO: tutti i test superati" || echo "ESITO: ci sono test falliti"
exit "$ESITO"
