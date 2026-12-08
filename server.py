#!/usr/bin/env python3
"""PITO server: Google Sheet (testi) + Google Drive (foto, proxy)."""

from __future__ import annotations

import json
import mimetypes
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = 5173
SHEET_ID = "1anDpqTO2UTa74BHvwwvTNntYRfvMWSJHxs9yFl3q7kc"
SHEET_URLS = [
    f"https://opensheet.elk.sh/{SHEET_ID}/pito_opere",
    f"https://opensheet.elk.sh/{SHEET_ID}/1",
]
DATA_DIR = ROOT / "data"
DRIVE_CONF = DATA_DIR / "drive.json"
RCLONE_CONF = ROOT / ".rclone-config" / "rclone.conf"
# Cartella condivisa PITO (fallback se manca root_folder_id in rclone)
DRIVE_FOLDER_DEFAULT = "1xvhCervSyjqi6KsJ0KW77O4sFtjVQsgT"
# Client OAuth pubblico di rclone (usato se client_id/secret vuoti in rclone.conf)
RCLONE_CLIENT_ID = "202264815644.apps.googleusercontent.com"
RCLONE_CLIENT_SECRET = "X4Z3keRZRBwXi1R7XRecLww8"
IMG_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
DRIVE_CACHE_TTL = 60.0
FILE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{10,}$")

_drive_lock = threading.Lock()
_drive_cache: dict | None = None
_drive_cache_at = 0.0
_oauth_lock = threading.Lock()
_oauth_access: str | None = None
_oauth_expires_at = 0.0


def norm(s: str) -> str:
    s = (s or "").lower().strip()
    s = s.replace("’", "'").replace("‘", "'").replace("?", "")
    s = re.sub(r"\s+", " ", s)
    return s


def credit_from_name(name: str) -> str:
    """Only auto-fill when filename embeds a photographer credit (Ph …)."""
    stem = Path(name or "").stem
    stem = re.sub(r"^\d+[._)\-\s]+", "", stem).strip()
    m = re.search(r"(?:^|[\s_])Ph[.\s_]+(.+)$", stem, re.I)
    if m:
        return "Ph " + re.sub(r"[_\s]+", " ", m.group(1)).strip()
    return ""


def ensure_dirs() -> None:
    DATA_DIR.mkdir(exist_ok=True)


def _parse_rclone_ini(text: str) -> dict[str, dict[str, str]]:
    sections: dict[str, dict[str, str]] = {}
    current = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith(";"):
            continue
        if line.startswith("[") and line.endswith("]"):
            current = line[1:-1].strip()
            sections[current] = {}
            continue
        if current is None or "=" not in line:
            continue
        key, val = line.split("=", 1)
        sections[current][key.strip()] = val.strip()
    return sections


def load_rclone_section() -> dict[str, str]:
    if not RCLONE_CONF.exists():
        raise RuntimeError("Manca .rclone-config/rclone.conf (login Drive)")
    sections = _parse_rclone_ini(RCLONE_CONF.read_text(encoding="utf-8"))
    if "pito" in sections:
        return sections["pito"]
    for name, sec in sections.items():
        if sec.get("type") == "drive":
            return sec
    raise RuntimeError("Nessun remote Drive in .rclone-config/rclone.conf")


def load_drive_conf() -> dict:
    """Auth: api_key in drive.json, oppure OAuth da rclone.conf."""
    ensure_dirs()
    conf: dict = {}
    if DRIVE_CONF.exists():
        try:
            loaded = json.loads(DRIVE_CONF.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                conf = loaded
        except Exception as e:  # noqa: BLE001
            raise RuntimeError(f"data/drive.json non valido: {e}") from e

    api_key = str(conf.get("api_key") or "").strip()
    if api_key.startswith("YOUR_"):
        api_key = ""

    folder_id = str(conf.get("folder_id") or "").strip()
    auth = str(conf.get("auth") or "").strip().lower()

    rclone: dict[str, str] | None = None
    if not api_key or auth in {"rclone", "oauth", ""}:
        try:
            rclone = load_rclone_section()
        except RuntimeError:
            rclone = None

    if not folder_id and rclone:
        folder_id = str(rclone.get("root_folder_id") or "").strip()
    if not folder_id:
        folder_id = DRIVE_FOLDER_DEFAULT

    if api_key and auth != "rclone":
        return {"mode": "api_key", "api_key": api_key, "folder_id": folder_id}

    if rclone and rclone.get("token"):
        return {"mode": "oauth", "folder_id": folder_id, "rclone": rclone}

    raise RuntimeError(
        "Serve un accesso Drive: metti api_key in data/drive.json "
        "oppure configura .rclone-config/rclone.conf"
    )


def refresh_oauth_token(rclone: dict[str, str]) -> str:
    global _oauth_access, _oauth_expires_at
    now = time.time()
    with _oauth_lock:
        if _oauth_access and now < _oauth_expires_at - 60:
            return _oauth_access

    try:
        token = json.loads(rclone.get("token") or "{}")
    except Exception as e:  # noqa: BLE001
        raise RuntimeError(f"token rclone non valido: {e}") from e

    refresh = token.get("refresh_token")
    if not refresh:
        raise RuntimeError("rclone.conf senza refresh_token — rifai il login rclone")

    client_id = (rclone.get("client_id") or "").strip() or RCLONE_CLIENT_ID
    client_secret = (rclone.get("client_secret") or "").strip() or RCLONE_CLIENT_SECRET
    body = urllib.parse.urlencode(
        {
            "client_id": client_id,
            "client_secret": client_secret,
            "refresh_token": refresh,
            "grant_type": "refresh_token",
        }
    ).encode()
    req = urllib.request.Request(
        "https://oauth2.googleapis.com/token",
        data=body,
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded", "User-Agent": "pito-server/2.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            fresh = json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err = e.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"OAuth refresh fallito ({e.code}): {err}") from e

    access = fresh.get("access_token")
    if not access:
        raise RuntimeError("OAuth refresh senza access_token")
    expires_in = int(fresh.get("expires_in") or 3500)
    with _oauth_lock:
        _oauth_access = access
        _oauth_expires_at = time.time() + expires_in
    return access


def drive_auth_headers(conf: dict) -> dict[str, str]:
    if conf["mode"] == "api_key":
        return {}
    token = refresh_oauth_token(conf["rclone"])
    return {"Authorization": f"Bearer {token}"}


def http_get_json(url: str, headers: dict | None = None) -> dict:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "pito-server/2.0", **(headers or {})},
    )
    with urllib.request.urlopen(req, timeout=45) as res:
        return json.loads(res.read().decode("utf-8"))


def drive_list_children(folder_id: str, conf: dict) -> list[dict]:
    """List non-trashed children of a Drive folder (paginated)."""
    files: list[dict] = []
    page_token = None
    headers = drive_auth_headers(conf)
    while True:
        params = {
            "q": f"'{folder_id}' in parents and trashed=false",
            "fields": "nextPageToken,files(id,name,mimeType)",
            "pageSize": "1000",
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
        }
        if conf["mode"] == "api_key":
            params["key"] = conf["api_key"]
        if page_token:
            params["pageToken"] = page_token
        url = "https://www.googleapis.com/drive/v3/files?" + urllib.parse.urlencode(params)
        try:
            data = http_get_json(url, headers=headers)
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", errors="replace")[:400]
            raise RuntimeError(f"Drive API {e.code}: {body}") from e
        files.extend(data.get("files") or [])
        page_token = data.get("nextPageToken")
        if not page_token:
            break
    return files


def is_web_image(name: str, mime: str) -> bool:
    ext = Path(name or "").suffix.lower()
    if ext in IMG_EXT:
        return True
    mime = (mime or "").lower()
    return mime in {"image/jpeg", "image/png", "image/webp", "image/gif"}


def fetch_drive_index(force: bool = False) -> dict[str, tuple[str, list[dict]]]:
    """
    norm(folder_name) → (original_name, images sorted by name).
    Skips `_archivio` folders; only direct image children of each work folder.
    """
    global _drive_cache, _drive_cache_at
    now = time.monotonic()
    with _drive_lock:
        if (
            not force
            and _drive_cache is not None
            and (now - _drive_cache_at) < DRIVE_CACHE_TTL
        ):
            return _drive_cache

    conf = load_drive_conf()
    root_id = conf["folder_id"]

    children = drive_list_children(root_id, conf)
    folders = [
        f
        for f in children
        if f.get("mimeType") == "application/vnd.google-apps.folder"
        and not str(f.get("name") or "").strip().startswith("_")
        and norm(str(f.get("name") or "")) != "archivio"
    ]

    index: dict[str, tuple[str, list[dict]]] = {}
    for folder in folders:
        fname = str(folder.get("name") or "").strip()
        if not fname:
            continue
        items = drive_list_children(str(folder["id"]), conf)
        images = []
        for it in items:
            name = str(it.get("name") or "")
            mime = str(it.get("mimeType") or "")
            # Ignore nested folders (e.g. _archivio) and non-web images (HEIC…)
            if mime == "application/vnd.google-apps.folder":
                continue
            if name.startswith("."):
                continue
            if not is_web_image(name, mime):
                if Path(name).suffix.lower() in {".heic", ".heif"}:
                    sys.stderr.write(f"skip HEIC on Drive: {fname}/{name}\n")
                continue
            images.append(
                {
                    "id": it["id"],
                    "name": name,
                    "mimeType": mime,
                    "credit": credit_from_name(name),
                }
            )
        images.sort(key=lambda x: x["name"].lower())
        index[norm(fname)] = (fname, images)

    with _drive_lock:
        _drive_cache = index
        _drive_cache_at = time.monotonic()
    return index


def fetch_sheet() -> list[dict]:
    last_err = None
    for url in SHEET_URLS:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "pito-server/2.0"})
            with urllib.request.urlopen(req, timeout=30) as res:
                data = json.loads(res.read().decode("utf-8"))
            if isinstance(data, list):
                return data
        except Exception as e:  # noqa: BLE001
            last_err = e
    raise RuntimeError(f"Impossibile leggere il foglio Google: {last_err}")


def build_works() -> list[dict]:
    rows = fetch_sheet()
    index = fetch_drive_index()
    works = []
    for r in rows:
        titolo = (r.get("titolo") or "").strip()
        if not titolo:
            continue
        try:
            ordine = float(str(r.get("ordine") or "").strip())
        except ValueError:
            continue

        cartella = (r.get("cartella_drive") or titolo).strip()
        hit = index.get(norm(cartella)) or index.get(norm(titolo))
        folder_key = hit[0] if hit else cartella
        items = hit[1] if hit else []

        imgs = []
        credits = []
        for it in items:
            fid = it.get("id")
            if not fid:
                continue
            imgs.append(f"/media/drive/{urllib.parse.quote(str(fid), safe='')}")
            credits.append((it.get("credit") or "").strip())

        tecnica = (r.get("tecnica") or "").strip()
        desc = (r.get("descrizione") or "").strip()
        if re.match(r"^testo in arrivo\.?$", desc, re.I):
            desc = ""

        works.append(
            {
                "ordine": ordine,
                "t": titolo,
                "sub": (r.get("sottotitolo") or "").strip(),
                "it": desc,
                "en": desc,
                "y": (r.get("anno") or "").strip(),
                "te": [tecnica, tecnica],
                "d": (r.get("dimensioni") or "").strip(),
                "cartella": folder_key,
                "imgs": imgs,
                "credits": credits,
                "ar": [1.5] * len(imgs),
            }
        )

    works.sort(key=lambda w: w["ordine"])
    return works


def proxy_drive_file(handler: SimpleHTTPRequestHandler, file_id: str) -> None:
    if not FILE_ID_RE.match(file_id):
        handler.send_error(400, "invalid file id")
        return
    conf = load_drive_conf()
    params = {
        "alt": "media",
        "supportsAllDrives": "true",
    }
    headers = {"User-Agent": "pito-server/2.0", **drive_auth_headers(conf)}
    if conf["mode"] == "api_key":
        params["key"] = conf["api_key"]
    url = (
        f"https://www.googleapis.com/drive/v3/files/{urllib.parse.quote(file_id, safe='')}"
        + "?"
        + urllib.parse.urlencode(params)
    )
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            ctype = res.headers.get("Content-Type") or "application/octet-stream"
            data = res.read()
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")[:200]
        handler.send_error(e.code, body)
        return
    except Exception as e:  # noqa: BLE001
        handler.send_error(502, str(e))
        return

    handler.send_response(200)
    handler.send_header("Content-Type", ctype)
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Cache-Control", "public, max-age=3600")
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.end_headers()
    handler.wfile.write(data)


def json_response(handler: SimpleHTTPRequestHandler, code: int, payload: dict) -> None:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(code)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        if not self.path.startswith("/api/") and not self.path.startswith("/media/drive/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)

        if parsed.path == "/api/works":
            try:
                json_response(
                    self,
                    200,
                    {"ok": True, "works": build_works(), "source": "sheet+drive"},
                )
            except Exception as e:  # noqa: BLE001
                json_response(self, 500, {"ok": False, "error": str(e)})
            return

        if parsed.path.startswith("/media/drive/"):
            file_id = urllib.parse.unquote(parsed.path[len("/media/drive/") :]).strip("/")
            try:
                proxy_drive_file(self, file_id)
            except Exception as e:  # noqa: BLE001
                self.send_error(500, str(e))
            return

        if parsed.path in ("/", ""):
            self.path = "/Pietro%20Coppi.html"
        return super().do_GET()

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main():
    ensure_dirs()
    mimetypes.add_type("image/jpeg", ".jpg")
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"PITO server on http://127.0.0.1:{PORT}/")
    print(f"API        http://127.0.0.1:{PORT}/api/works")
    print("Immagini   Google Drive (proxy /media/drive/…)")
    try:
        conf = load_drive_conf()
        print(f"Drive auth {conf['mode']} · folder {conf['folder_id']}")
    except Exception as e:  # noqa: BLE001
        print(f"ATTENZIONE Drive: {e}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nbye")


if __name__ == "__main__":
    main()
