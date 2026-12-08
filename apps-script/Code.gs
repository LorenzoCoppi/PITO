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

    if (folder) {
      var files = listImagesRecursive_(folder, '');
      files.sort(function (a, b) {
        return naturalCompare_(a.sortKey, b.sortKey);
      });
      for (var j = 0; j < files.length; j++) {
        ensureLinkShare_(files[j].file);
        imgs.push(driveImageUrl_(files[j].id));
        credits.push(creditFromName_(files[j].name));
      }
    }

    var desc = String(r.descrizione || '').trim();
    if (/^testo in arrivo\.?$/i.test(desc)) desc = '';
    var tecnica = String(r.tecnica || '').trim();

    works.push({
      ordine: ordine,
      t: titolo,
      sub: String(r.sottotitolo || '').trim(),
      it: desc,
      en: desc,
      y: String(r.anno || '').trim(),
      te: [tecnica, tecnica],
      d: String(r.dimensioni || '').trim(),
      cartella: folder ? folder.getName() : cartella,
      imgs: imgs,
      credits: credits,
      ar: imgs.map(function () { return 1.5; })
    });
  }

  works.sort(function (a, b) { return a.ordine - b.ordine; });
  return works;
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
  var out = [];
  if (/^backup$/i.test(String(folder.getName()).trim())) return out;

  var files = folder.getFiles();
  while (files.hasNext()) {
    var file = files.next();
    var fname = file.getName();
    if (fname.charAt(0) === '.') continue;
    var ext = extension_(fname);
    if (!WEB_EXT[ext]) continue;
    var sortKey = prefix ? prefix + '/' + fname : fname;
    out.push({ id: file.getId(), name: fname, sortKey: sortKey, file: file });
  }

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
  var stem = String(name || '').replace(/\.[^.]+$/, '');
  stem = stem.replace(/^\d+[._)\-\s]+/, '').trim();
  var m = stem.match(/(?:^|[\s_])Ph[.\s_]+(.+)$/i);
  if (m) return 'Ph ' + m[1].replace(/[_\s]+/g, ' ').trim();
  if (stem.indexOf(',') >= 0 && stem.length > 25) return stem;
  if (/^(IMG_|DSC|Still|foto|jack|alex|_)/i.test(stem)) return '';
  if (/^[0-9a-f-]{8,}$/i.test(stem)) return '';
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
