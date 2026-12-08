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

La Web App mette in cache la risposta per **6 ore**.
- Forza rebuild: apri `…/exec?refresh=1`
- Oppure esegui `clearWorksCache` dall’editor

**Non** condividere i file a ogni richiesta (era la causa della lentezza).
Se le immagini non si aprono, esegui **una volta** `shareImagesFolderOnce` dall’editor.

## Cosa aggiorna il sito

- Modifichi il **foglio** → il sito lo legge via OpenSheet al refresh pagina
- Foto su GitHub `media/` + `data/media.json` → push
- Apps Script / Drive → `?refresh=1` (cache 6h), poi il background update può applicarlo
- Nuova opera → riga sul foglio + cartella Drive / media con lo stesso `cartella_drive`
