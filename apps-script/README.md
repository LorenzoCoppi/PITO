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

## Regole Drive (cartella immagini)

1. Una sottocartella per opera = nome esatto di `cartella_drive` nel foglio
2. Foto live: `.jpg` / `.jpeg` / `.png` / `.webp`
3. Ordine = nome file (naturale: `1.…`, `2.…`)
4. Extra / HEIC / PDF → sottocartella `Backup/` (ignorata)
5. Sottocartelle (es. serie) = tutte le immagini vengono raccolte in ordine

## Cosa aggiorna il sito

- Modifichi il **foglio** → refresh del sito
- Aggiungi/togli foto in Drive → refresh del sito
- Nuova opera → riga sul foglio + cartella Drive con lo stesso `cartella_drive`
