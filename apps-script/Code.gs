/**
 * PITO — Web App: foglio + cartella Drive "immagini"
 *
 * Deploy → New deployment → Web app
 * - Execute as: Me
 * - Who has access: Anyone
 * Incolla l'URL in index.html (APPS_SCRIPT_URL).
 *
 * GET  /exec              → JSON { ok, works }
 * (le imgs usano link Drive "chiunque con il link": lh3.googleusercontent.com)
 */

var SHEET_ID = '1anDpqTO2UTa74BHvwwvTNntYRfvMWSJHxs9yFl3q7kc';
var SHEET_NAME = 'pito_opere';
var DRIVE_ROOT_ID = '1xvhCervSyjqi6KsJ0KW77O4sFtjVQsgT'; // cartella immagini

var WEB_EXT = { jpg: 1, jpeg: 1, png: 1, webp: 1, gif: 1 };
var CACHE_KEY = 'pito_works_json_v2';
var CACHE_SEC = 21600; // 6 ore — rebuild con ?refresh=1
var CACHE_CHUNK = 90000; // CacheService ~100KB/chiave

function doGet(e) {
  try {
    var refresh = e && e.parameter && String(e.parameter.refresh || '') === '1';
    if (!refresh) {
      var cached = cacheGet_(CACHE_KEY);
      if (cached) {
        return ContentService
          .createTextOutput(cached)
          .setMimeType(ContentService.MimeType.JSON);
      }
    }

    var works = buildWorks_();
    var payload = JSON.stringify({
      ok: true,
      works: works,
      generatedAt: new Date().toISOString(),
      source: 'sheet+drive',
      cachedForSec: CACHE_SEC
    });
    cachePut_(CACHE_KEY, payload, CACHE_SEC);

    return ContentService
      .createTextOutput(payload)
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function cacheGet_(key) {
  var cache = CacheService.getScriptCache();
  var meta = cache.get(key + '__n');
  if (!meta) {
    return cache.get(key); // single blob
  }
  var n = parseInt(meta, 10);
  if (!n || n < 1) return null;
  var parts = [];
  for (var i = 0; i < n; i++) {
    var part = cache.get(key + '__' + i);
    if (part == null) return null;
    parts.push(part);
  }
  return parts.join('');
}

function cachePut_(key, text, sec) {
  var cache = CacheService.getScriptCache();
  try {
    if (text.length <= CACHE_CHUNK) {
      cache.put(key, text, sec);
      cache.remove(key + '__n');
      return;
    }
    var n = Math.ceil(text.length / CACHE_CHUNK);
    cache.put(key + '__n', String(n), sec);
    for (var i = 0; i < n; i++) {
      cache.put(key + '__' + i, text.substring(i * CACHE_CHUNK, (i + 1) * CACHE_CHUNK), sec);
    }
    cache.remove(key);
  } catch (err) {
    // cache piena / troppo grande: ignora
  }
}

/** Svuota cache (editor ▶ Run, o ?refresh=1). */
function clearWorksCache() {
  var cache = CacheService.getScriptCache();
  cache.remove(CACHE_KEY);
  var meta = cache.get(CACHE_KEY + '__n');
  if (meta) {
    var n = parseInt(meta, 10) || 0;
    cache.remove(CACHE_KEY + '__n');
    for (var i = 0; i < n; i++) cache.remove(CACHE_KEY + '__' + i);
  }
}

function buildWorks_() {
  var rows = readSheetRows_();
  var folders = indexDriveFolders_();
  var works = [];

  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var titolo = String(r.titolo || '').trim();
    if (!titolo) continue;
    var ordine = parseFloat(String(r.ordine || '').trim());
    if (!isFinite(ordine)) continue;

    var cartella = String(r.cartella_drive || titolo).trim();
    var folder = folders[norm_(cartella)] || folders[norm_(titolo)] || null;
    var imgs = [];
    var credits = [];
    var ws = null;
    var serieFlag = parseSerieFlag_(r); // true | false | null (vuoto)

    if (folder) {
      // serie=sì → usa sottocartelle; serie vuoto → auto se >=2 sottocartelle; serie=no → mai
      if (serieFlag !== false) {
        var series = buildSeriesFromFolder_(folder);
        if (series && series.length >= 2 && (serieFlag === true || serieFlag === null)) {
          ws = series;
          for (var s = 0; s < ws.length; s++) {
            imgs = imgs.concat(ws[s].imgs);
            credits = credits.concat(ws[s].credits);
          }
        }
      }
      if (!ws) {
        var files = (serieFlag === true)
          ? listImagesInFolder_(folder)
          : listImagesRecursive_(folder, '');
        files.sort(function (a, b) {
          return naturalCompare_(a.sortKey, b.sortKey);
        });
        for (var j = 0; j < files.length; j++) {
          imgs.push(driveImageUrl_(files[j].id));
          credits.push(creditFromName_(files[j].name));
        }
      }
    }

    var serie = serieFlag === true || !!ws;

    var desc = String(r.descrizione || '').trim();
    if (/^testo in arrivo\.?$/i.test(desc)) desc = '';
    var tecnica = String(r.tecnica || '').trim();

    var work = {
      ordine: ordine,
      t: titolo,
      sub: String(r.sottotitolo || '').trim(),
      it: desc,
      en: desc,
      y: String(r.anno || '').trim(),
      te: [tecnica, tecnica],
      d: String(r.dimensioni || '').trim(),
      cartella: folder ? folder.getName() : cartella,
      serie: serie,
      imgs: imgs,
      credits: credits,
      ar: imgs.map(function () { return 1.5; })
    };
    if (ws) {
      work.ws = ws;
      work.lay = layFromWs_(ws);
    }
    works.push(work);
  }

  works.sort(function (a, b) { return a.ordine - b.ordine; });
  return works;
}

/**
 * Colonna foglio `serie`:
 *  sì/si/yes/1/x → true
 *  no/0/false → false
 *  vuoto → null (auto: serie se ci sono sottocartelle)
 */
function parseSerieFlag_(r) {
  var raw = String((r && (r.serie || r.series)) || '').trim();
  if (!raw) return null;
  var v = raw.toLowerCase().replace(/ì/g, 'i');
  if (v === '0' || v === 'false' || v === 'no' || v === 'n') return false;
  if (v === '1' || v === 'true' || v === 'si' || v === 'yes' || v === 'y' || v === 'x' || v === 'ok' || v === 'serie') return true;
  return null;
}

/** Serie: una sottocartella (non Backup) con immagini = un'opera della serie. */
function buildSeriesFromFolder_(folder) {
  var subs = [];
  var it = folder.getFolders();
  while (it.hasNext()) {
    var sub = it.next();
    if (/^backup$/i.test(String(sub.getName()).trim())) continue;
    var files = listImagesInFolder_(sub);
    if (!files.length) continue;
    files.sort(function (a, b) {
      return naturalCompare_(a.sortKey, b.sortKey);
    });
    subs.push({ folder: sub, files: files });
  }
  if (subs.length < 2) return null;

  subs.sort(function (a, b) {
    return naturalCompare_(a.folder.getName(), b.folder.getName());
  });

  var ws = [];
  for (var i = 0; i < subs.length; i++) {
    var imgs = [];
    var credits = [];
    for (var j = 0; j < subs[i].files.length; j++) {
      imgs.push(driveImageUrl_(subs[i].files[j].id));
      credits.push(creditFromName_(subs[i].files[j].name));
    }
    var folderName = subs[i].folder.getName();
    ws.push({
      t: titleFromSubfolder_(folderName),
      folder: folderName,
      y: '',
      te: ['', ''],
      d: '',
      it: '',
      en: '',
      imgs: imgs,
      credits: credits,
      ar: imgs.map(function () { return 1.5; })
    });
  }
  return ws;
}

/** Solo file immagine nella cartella (non ricorsivo). */
function listImagesInFolder_(folder) {
  var out = [];
  if (/^backup$/i.test(String(folder.getName()).trim())) return out;
  var files = folder.getFiles();
  while (files.hasNext()) {
    var file = files.next();
    var fname = file.getName();
    if (fname.charAt(0) === '.') continue;
    var ext = extension_(fname);
    if (!WEB_EXT[ext]) continue;
    out.push({ id: file.getId(), name: fname, sortKey: fname });
  }
  return out;
}

function titleFromSubfolder_(name) {
  var s = String(name || '').trim();
  var m = s.match(/\)\s*(.+)$/);
  if (m && m[1].trim()) return m[1].trim();
  return s;
}

/** Indici (in imgs flatten) delle prime foto delle opere successive, max 2 layer. */
function layFromWs_(ws) {
  if (!ws || ws.length < 2) return null;
  var lay = [];
  var offset = 0;
  for (var i = 0; i < ws.length && lay.length < 2; i++) {
    var n = (ws[i].imgs && ws[i].imgs.length) || 0;
    if (i > 0 && n > 0) lay.push(offset);
    offset += n;
  }
  return lay.length ? lay : null;
}

/**
 * Esegui UNA VOLTA dall’editor Apps Script (▶ Run):
 * aggiunge la colonna `serie` e mette "sì" sulle serie note.
 */
function setupSerieColumn() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
  var values = sh.getDataRange().getValues();
  if (!values.length) throw new Error('Foglio vuoto');

  var headers = values[0].map(function (h) {
    return String(h || '').trim();
  });
  var headersLower = headers.map(function (h) {
    return h.toLowerCase();
  });

  var serieCol = headersLower.indexOf('serie');
  if (serieCol < 0) {
    // Inserisci dopo cartella_drive (o in coda)
    var after0 = headersLower.indexOf('cartella_drive'); // 0-based
    var colAfter = after0 >= 0 ? after0 + 1 : Math.max(1, sh.getLastColumn()); // 1-based
    sh.insertColumnAfter(colAfter);
    sh.getRange(1, colAfter + 1).setValue('serie');

    values = sh.getDataRange().getValues();
    headers = values[0].map(function (h) { return String(h || '').trim(); });
    headersLower = headers.map(function (h) { return h.toLowerCase(); });
    serieCol = headersLower.indexOf('serie');
  }

  if (serieCol < 0) throw new Error('Colonna serie non trovata dopo insert');

  var titoloCol = headersLower.indexOf('titolo');
  if (titoloCol < 0) throw new Error('Colonna titolo mancante');

  var yes = {
    'in origine era la parola': 1,
    'hai mai provato a suonare un cactus': 1,
    'hai mai provato a suonare un cactus?': 1,
    'scritti critici': 1
  };

  var updated = 0;
  for (var r = 1; r < values.length; r++) {
    var titolo = String(values[r][titoloCol] || '').trim();
    if (!titolo) continue;
    var key = norm_(titolo);
    if (yes[key]) {
      var cell = sh.getRange(r + 1, serieCol + 1);
      if (String(cell.getValue() || '').trim() === '') {
        cell.setValue('sì');
        updated++;
      }
    }
  }

  Logger.log('Colonna serie ok. Righe aggiornate: ' + updated);
  return { serieCol: serieCol + 1, updated: updated };
}

function readSheetRows_() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
  var values = sh.getDataRange().getValues();
  if (!values.length) return [];
  var headers = values[0].map(function (h) {
    return String(h || '').trim().toLowerCase();
  });
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var row = {};
    for (var c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      var v = values[i][c];
      row[headers[c]] = v === null || v === undefined ? '' : String(v);
    }
    rows.push(row);
  }
  return rows;
}

function indexDriveFolders_() {
  var root = DriveApp.getFolderById(DRIVE_ROOT_ID);
  var out = {};
  var it = root.getFolders();
  while (it.hasNext()) {
    var f = it.next();
    var name = f.getName();
    if (/^backup$/i.test(String(name).trim())) continue;
    out[norm_(name)] = f;
  }
  return out;
}

function listImagesRecursive_(folder, prefix) {
  // Mantenuta per compatibilità / debug; buildWorks_ usa listImagesInFolder_ + serie.
  var out = listImagesInFolder_(folder).map(function (item) {
    return {
      id: item.id,
      name: item.name,
      sortKey: prefix ? prefix + '/' + item.name : item.name
    };
  });
  var subs = folder.getFolders();
  while (subs.hasNext()) {
    var sub = subs.next();
    if (/^backup$/i.test(String(sub.getName()).trim())) continue;
    var nextPrefix = prefix ? prefix + '/' + sub.getName() : sub.getName();
    out = out.concat(listImagesRecursive_(sub, nextPrefix));
  }
  return out;
}

/**
 * NON chiamare ad ogni richiesta (è lentissimo).
 * Esegui UNA VOLTA dall’editor se le immagini non si vedono:
 * condivide la cartella root "immagini" con link.
 */
function shareImagesFolderOnce() {
  var root = DriveApp.getFolderById(DRIVE_ROOT_ID);
  root.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  shareFolderRecursive_(root, 0);
  clearWorksCache();
  Logger.log('Sharing ok su cartella immagini');
}

function shareFolderRecursive_(folder, depth) {
  if (depth > 6) return;
  if (/^backup$/i.test(String(folder.getName()).trim())) return;
  var files = folder.getFiles();
  while (files.hasNext()) {
    var file = files.next();
    var ext = extension_(file.getName());
    if (!WEB_EXT[ext]) continue;
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (err) {}
  }
  var subs = folder.getFolders();
  while (subs.hasNext()) {
    var sub = subs.next();
    try {
      sub.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (err2) {}
    shareFolderRecursive_(sub, depth + 1);
  }
}

function driveImageUrl_(fileId) {
  // w1600: abbastanza per gallery/lightbox, più leggero di w2400
  return 'https://lh3.googleusercontent.com/d/' + fileId + '=w1600';
}

function creditFromName_(name) {
  // Solo crediti fotografo: "Ph …" nel nome file
  var stem = String(name || '').replace(/\.[^.]+$/, '');
  stem = stem.replace(/^\d+[._)\-\s]+/, '').trim();
  var m = stem.match(/(?:^|[\s_])Ph[.\s_]+(.+)$/i);
  if (m) return 'Ph ' + m[1].replace(/[_\s]+/g, ' ').trim();
  if (/^Ph[.\s_]+(.+)$/i.test(stem)) {
    return 'Ph ' + stem.replace(/^Ph[.\s_]+/i, '').replace(/[_\s]+/g, ' ').trim();
  }
  return '';
}

function extension_(name) {
  var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

function norm_(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function naturalCompare_(a, b) {
  return String(a || '').localeCompare(String(b || ''), undefined, {
    numeric: true,
    sensitivity: 'base'
  });
}
