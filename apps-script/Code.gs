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

function doGet(e) {
  try {
    var works = buildWorks_();
    return ContentService
      .createTextOutput(JSON.stringify({
        ok: true,
        works: works,
        generatedAt: new Date().toISOString(),
        source: 'sheet+drive'
      }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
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
          ensureLinkShare_(files[j].file);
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
      ensureLinkShare_(subs[i].files[j].file);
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
    out.push({ id: file.getId(), name: fname, sortKey: fname, file: file });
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
      sortKey: prefix ? prefix + '/' + item.name : item.name,
      file: item.file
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

function ensureLinkShare_(file) {
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    // already shared or restricted by domain policy
  }
}

function driveImageUrl_(fileId) {
  // Funziona con "chiunque con il link"; adatto a <img src>
  return 'https://lh3.googleusercontent.com/d/' + fileId + '=w2400';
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
