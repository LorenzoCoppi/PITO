# PITO Apps Script (gratis)

Collega **foglio Google** + cartella Drive **immagini** al sito su GitHub Pages.

## Deploy (una volta)

1. Vai su [script.google.com](https://script.google.com) → **Nuovo progetto**
2. Incolla il contenuto di `Code.gs` (sostituisci il file di default)
3. Salva (nome: `PITO`)
4. **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Autorizza l’accesso a Fogli e Drive
6. Copia l’URL (`…/exec`) e incollalo in `index.html` come `APPS_SCRIPT_URL`

Se aggiorni lo script: **Deploy → Manage deployments → matita → New version**.

### Aggiornamento veloce (codice + colonna `serie`)

1. Apri il progetto su [script.google.com](https://script.google.com)
2. Incolla il nuovo `Code.gs` → **Salva**
3. Seleziona la funzione **`setupSerieColumn`** → ▶ **Run** (autorizza se chiesto)
4. **Deploy → Manage deployments → matita → New version → Deploy**

## Foglio — curriculum (`pito_cv`)

Bio e CV del sito vivono in un **secondo tab** dello stesso spreadsheet delle opere.  
**Senza Apps Script** (consigliato se non hai l’account Google dello script):

1. Apri lo spreadsheet delle opere (quello con il tab `pito_opere`)
2. In basso: **+** → rinomina il tab in **`pito_cv`**
3. **File → Importa → Carica** il file [`data/pito_cv.csv`](../data/pito_cv.csv)
4. Imposta: *Sostituisci foglio corrente* (o *Inserisci nuovi fogli* e poi rinomina in `pito_cv`)
5. Pietro modifica le celle; al refresh del sito i testi si aggiornano (via OpenSheet)

Alternativa con Apps Script: esegui **`setupCvSheet`** (o **`forceSetupCvSheet`** per ricreare dal seed).

| Colonna | Uso |
|---------|-----|
| `ordine` | Ordine di lettura (bio ≈ 10, voci CV da 100 in su) |
| `tipo` | `bio` (una riga) oppure `cv` (una riga per voce) |
| `sezione_it` / `sezione_en` | Intestazione sezione (`Mostre` / `Exhibitions`, …); vuoto per `bio` |
| `anno` | Anno (può restare vuoto sotto la stessa sezione) |
| `testo_it` / `testo_en` | Testo IT/EN (per `bio`: più paragrafi separati da riga vuota) |
| `link` | (opzionale) URL della mostra: sul sito il nome diventa cliccabile. Se manca, il sito usa il primo `https://…` trovato in `testo_it` |

**Nuova voce CV:** basta `testo_it`. Idealmente compila anche `tipo=cv`, `sezione_it`, `ordine`.  
Se mancano `tipo` / `sezione`, il sito **non scarta** la riga: eredita la sezione sopra, oppure usa `Altro`.

Contatti (email / Instagram) restano in `index.html`.

Fallback statico del sito: `data/cv.json` (usato se OpenSheet non risponde).

## Foglio — colonna `serie`

La funzione `setupSerieColumn` crea la colonna e mette `sì` sulle serie note.
Manuale: colonna **`serie`** (dopo `cartella_drive`).

| Valore | Effetto |
|--------|---------|
| `sì` / `si` / `yes` / `1` / `x` | Forza **serie** |
| `no` / `0` | Progetto normale (anche con sottocartelle) |
| vuoto | Auto: serie se la cartella Drive ha ≥2 sottocartelle con foto |

Per le serie:
- in Drive: una **sottocartella per ogni opera** della serie (con le foto)
- titolo opera = testo dopo `)` nel nome cartella, es. `(bronzo) Vuoi fare poesia?` → `Vuoi fare poesia?`
- in gallery compare l’anteprima stacked; in pagina si scorre orizzontalmente tra le opere

Segna `serie = sì` almeno per: *In origine era la parola*, *Hai mai provato a suonare un cactus?*, *Scritti critici*.

## Regole Drive (cartella immagini)

1. Una cartella per opera = nome esatto di `cartella_drive` nel foglio
2. Foto live: `.jpg` / `.jpeg` / `.png` / `.webp`
3. Ordine = nome file (naturale: `1.…`, `2.…`)
4. Extra / HEIC / PDF → sottocartella `Backup/` (ignorata)
5. Se `serie = sì` e ci sono sottocartelle con foto → ogni sottocartella = un’opera della serie

## Velocità

Il sito carica prima **OpenSheet + media.json** (GitHub Pages, veloce).
Apps Script gira in background e non blocca il preloader.

La Web App mette in cache la risposta per **15 minuti**.
- Forza rebuild: apri `…/exec?refresh=1`
- Oppure esegui `clearWorksCache` dall’editor

**Non** condividere i file a ogni richiesta (era la causa della lentezza).
Se le immagini non si aprono, esegui **una volta** `shareImagesFolderOnce` dall’editor.

## Popup mostra (cartella Drive `popup`)

Il modal all’apertura del sito legge la cartella Drive **`popup`** (accanto a `immagini`).

| Contenuto cartella | Effetto sul sito |
|--------------------|------------------|
| **vuota** (o solo sottocartella **`old`**) | nessun modal, nessun bottone in header |
| **1+ immagini in root** (jpg/png/webp/…) | mostra la prima + bottone **MOSTRA IN ATTO** |
| immagini spostate in **`old/`** (o `backup/`) | ignorate → popup e bottone spariscono |
| file opzionale **`titolo.txt`** (in root) | testo del titolo (default: `MOSTRA IN ATTO`) |

Il popup si aggiorna **a ogni caricamento** della pagina (`…/exec?only=popup`, senza cache 6h): basta cambiare/rimuovere il file in Drive e ricaricare il sito.

Fallback statico: `data/popup.json` (`image: null` = niente popup se Apps Script non risponde).

## Cosa aggiorna il sito

- Modifichi il tab **`pito_opere`** → opere via OpenSheet al refresh pagina
- Modifichi il tab **`pito_cv`** → bio / curriculum via OpenSheet al refresh pagina
- Foto su GitHub `media/` + `data/media.json` → push
- Cartella Drive **`popup`** → volantino modal (via Apps Script)
- Apps Script / Drive → `?refresh=1` (cache 6h), poi il background update può applicarlo
- Nuova opera → riga sul foglio + cartella Drive / media con lo stesso `cartella_drive`
