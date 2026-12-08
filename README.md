# PITO — Pietro Coppi

Sito statico. Dati in `data/works.json`, immagini live in `media/`.

## Domini (GitHub Pages)
Dominio primario in `CNAME`: **pietrocoppi.it**  
(`.com` va reindirizzato a `.it` dal registrar — GitHub Pages accetta un solo custom domain.)

### 1. GitHub
Repo → **Settings → Pages**:
- Source: branch `main` / folder `/` (root)
- Custom domain: `pietrocoppi.it`
- Abilita **Enforce HTTPS** (dopo che il DNS è propagato)

### 2. DNS — `pietrocoppi.it` (apex)
Dal pannello del dominio, record **A** verso GitHub Pages:

| Tipo | Nome | Valore |
|------|------|--------|
| A | `@` | `185.199.108.153` |
| A | `@` | `185.199.109.153` |
| A | `@` | `185.199.110.153` |
| A | `@` | `185.199.111.153` |

Opzionale `www`:

| Tipo | Nome | Valore |
|------|------|--------|
| CNAME | `www` | `LorenzoCoppi.github.io` |

### 3. DNS — `pietrocoppi.com`
Imposta un **URL redirect / forwarding** verso `https://pietrocoppi.it`  
(oppure stessi record A di GitHub se il registrar non ha redirect; in quel caso il certificato HTTPS varrà solo per il dominio impostato in Pages).

## Live locale
```bash
python3 -m http.server 5173
```

## Contenuto
- `index.html` — frontend
- `data/works.json` — opere
- `media/<opera>/` — foto live
- `media/<opera>/backup/` — extra (non in git)
