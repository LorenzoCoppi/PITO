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
// Tab curriculum: pito_cv (creato da setupCvSheet)
var DRIVE_ROOT_ID = '1xvhCervSyjqi6KsJ0KW77O4sFtjVQsgT'; // cartella immagini
var POPUP_FOLDER_ID = '1udBQq_C4a4mCMYbJLJG0Nh0eDkQqfF9r'; // cartella popup (volantino mostra)

var WEB_EXT = { jpg: 1, jpeg: 1, png: 1, webp: 1, gif: 1 };
var CACHE_KEY = 'pito_works_json_v4';
var CACHE_SEC = 900; // 15 min — nuove foto Drive compaiono senza aspettare ore
var CACHE_CHUNK = 90000; // CacheService ~100KB/chiave

function doGet(e) {
  try {
    var only = e && e.parameter ? String(e.parameter.only || '') : '';
    // Popup sempre fresco da Drive (come le foto): niente cache 6h
    if (only === 'popup') {
      return ContentService
        .createTextOutput(JSON.stringify({
          ok: true,
          popup: buildPopup_(),
          generatedAt: new Date().toISOString(),
          source: 'drive-popup'
        }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var refresh = e && e.parameter && String(e.parameter.refresh || '') === '1';
    if (!refresh) {
      var cached = cacheGet_(CACHE_KEY);
      if (cached) {
        // opere in cache, ma popup riletto da Drive a ogni richiesta
        try {
          var obj = JSON.parse(cached);
          obj.popup = buildPopup_();
          obj.generatedAt = new Date().toISOString();
          return ContentService
            .createTextOutput(JSON.stringify(obj))
            .setMimeType(ContentService.MimeType.JSON);
        } catch (errCached) {}
      }
    }

    var works = buildWorks_();
    var popup = buildPopup_();
    var payload = JSON.stringify({
      ok: true,
      works: works,
      popup: popup,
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

/**
 * Volantino popup: solo immagini nella ROOT della cartella Drive "popup".
 * - Nessuna immagine in root → null (niente modal / bottone sul sito)
 * - File spostati in sottocartella "old" (o "backup") → ignorati
 * - Opzionale: titolo.txt nella root per il titolo
 */
function buildPopup_() {
  try {
    var folder = DriveApp.getFolderById(POPUP_FOLDER_ID);
    // Solo file nella root: getFiles() non entra in "old" / altre sottocartelle
    var files = folder.getFiles();
    var images = [];
    var title = '';
    while (files.hasNext()) {
      var f = files.next();
      var name = f.getName();
      var ext = extension_(name);
      if (/^titolo\.txt$/i.test(String(name).trim())) {
        try {
          title = String(f.getBlob().getDataAsString('UTF-8') || '').trim();
        } catch (errT) {}
        continue;
      }
      if (!WEB_EXT[ext]) continue;
      // sicurezza: ignora nomi tipo "old/…" se mai apparissero come file
      if (/^(old|backup)([\/\\]|$)/i.test(String(name).trim())) continue;
      images.push({ id: f.getId(), name: name });
    }
    if (!images.length) return null;
    images.sort(function (a, b) {
      return naturalCompare_(a.name, b.name);
    });
    var img = images[0];
    var file = DriveApp.getFileById(img.id);
    try {
      file.setSharing(
        DriveApp.Access.ANYONE_WITH_LINK,
        DriveApp.Permission.VIEW
      );
    } catch (errShare) {}
    var ver = 0;
    try { ver = file.getLastUpdated().getTime(); } catch (errVer) {}
    return {
      title: title || 'MOSTRA IN ATTO',
      // #t= forza il browser a riprendere l’immagine se cambia su Drive
      image: driveImageUrl_(img.id) + '#t=' + ver,
      fileId: img.id,
      name: img.name,
      updatedAt: ver || null
    };
  } catch (err) {
    Logger.log('buildPopup_ ' + err);
    return null;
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


/**
 * Esegui UNA VOLTA dall’editor Apps Script (▶ Run):
 * crea il tab `pito_cv` (bio + curriculum) e lo riempie con i dati attuali del sito.
 * Se il tab esiste già e ha righe, non sovrascrive (per non perdere modifiche di Pietro).
 * Passa force=true per ricreare dal seed (cancella le righe esistenti).
 */
function setupCvSheet(force) {
  var CV_SHEET_NAME = 'pito_cv';
  var headers = ['ordine', 'tipo', 'sezione_it', 'sezione_en', 'anno', 'testo_it', 'testo_en'];
  var seed = [
    [10, "bio", "", "", "", "Questa selezione di lavori segue un percorso di ricerca nato dalla riflessione sull’esaurimento del linguaggio, tema che trova nelle ultime opere una sua più chiara formalizzazione.\n\nLa ricerca di Pietro Coppi si sviluppa tra fotografia, performance e scultura, a partire dall’interesse per la poesia e il teatro di Samuel Beckett, dove la parola viene portata al limite fino a rivelare la propria dimensione sonora e fisica. Da questa prospettiva nasce anche il confronto con la ricerca musicale di Luciano Berio e con le sue Sequenze, in cui il linguaggio viene scomposto fino a diventare materia acustica. Il lavoro indaga il momento in cui la parola perde la propria funzione comunicativa e diventa presenza, gesto, rumore. La ricerca nasce dalla necessità di trovare nuove forme espressive capaci di raccontare il presente, recuperando una dimensione più autentica della parola attraverso il suo stesso consumo.\n\nA Coppi interessa il margine del linguaggio, la sbavatura, l’errore, ciò che rimane quando il significato si incrina. L’atto poetico emerge proprio in questa tensione, nel punto in cui la parola costruisce e distrugge se stessa. Non c’è nulla di più poetico che vedere un mancino scrivere con un inchiostro che non asciuga subito, la stessa mano che traccia la parola la trascina, la sporca e la trasforma. La scrittura nasce già modificata dal gesto che la produce, diventando allo stesso tempo parola e traccia, costruzione e perdita.", "This selection of works follows a line of research that began with a reflection on the exhaustion of language, a theme that finds its clearest formalization in the latest pieces.\n\nPietro Coppi’s research moves between photography, performance and sculpture, starting from an interest in the poetry and theatre of Samuel Beckett, where the word is pushed to its limit until it reveals its own sonic and physical dimension. From this perspective comes also the dialogue with Luciano Berio’s musical research and his Sequenze, in which language is broken down until it becomes acoustic matter. The work investigates the moment in which the word loses its communicative function and becomes presence, gesture, noise. The research arises from the need to find new expressive forms capable of recounting the present, recovering a more authentic dimension of the word through its very consumption.\n\nCoppi is interested in the margins of language: the smudge, the error, what remains when meaning cracks. The poetic act emerges precisely in this tension, at the point where the word builds and destroys itself. There is nothing more poetic than watching a left-handed person write with ink that does not dry at once: the same hand that traces the word drags it, smears it, transforms it. Writing is born already altered by the gesture that produces it, becoming at once word and trace, construction and loss."],
    [100, "cv", "Mostre", "Exhibitions", "2026", "“Come quando fuori piove”, a cura di Renata Fabbri", "“Come quando fuori piove”, curated by Renata Fabbri"],
    [110, "cv", "Mostre", "Exhibitions", "", "Rassegna dedicata ai giovani artisti, museo MACCA, Peccioli", "Survey dedicated to young artists, MACCA museum, Peccioli"],
    [120, "cv", "Mostre", "Exhibitions", "2025", "“La giostra”, Cremona Art Week", "“La giostra”, Cremona Art Week"],
    [130, "cv", "Mostre", "Exhibitions", "", "“Camera oscura”, studio di Vittorio Corsini", "“Camera oscura”, studio di Vittorio Corsini"],
    [140, "cv", "Mostre", "Exhibitions", "", "“Le due facce di Narciso”, interno 46", "“Le due facce di Narciso”, interno 46"],
    [150, "cv", "Mostre", "Exhibitions", "", "“Filter Bubbles”, Museo MAIO, Cassina de’ Pecchi", "“Filter Bubbles”, Museo MAIO, Cassina de’ Pecchi"],
    [160, "cv", "Mostre", "Exhibitions", "", "“La parabola del calabrone”, spazioContemporanea, Fondazione Clerici, Brescia", "“La parabola del calabrone”, spazioContemporanea, Fondazione Clerici, Brescia"],
    [170, "cv", "Mostre", "Exhibitions", "", "“Riflessi”, spazio Big Santa Marta, Milano", "“Riflessi”, spazio Big Santa Marta, Milano"],
    [180, "cv", "Mostre", "Exhibitions", "2024", "“La memoria non tace”", "“La memoria non tace”"],
    [190, "cv", "Mostre", "Exhibitions", "", "“Sguardi III”, Milano e Francoforte", "“Sguardi III”, Milan and Frankfurt"],
    [200, "cv", "Mostre", "Exhibitions", "", "Mostra d’arte diffusa, Massa Marittima", "Diffuse art exhibition, Massa Marittima"],
    [210, "cv", "Mostre", "Exhibitions", "", "“Maiastra”", "“Maiastra”"],
    [220, "cv", "Mostre", "Exhibitions", "2023", "“MUSELMANN”, omaggio ad Aldo Carpi, ex chiesa di San Carpoforo e Memoriale della Shoah, Milano", "“MUSELMANN”, tribute to Aldo Carpi, former church of San Carpoforo and Shoah Memorial, Milan"],
    [230, "cv", "Mostre", "Exhibitions", "2022", "Collettiva con Marino Marini, Carla Tolomeo, Mirza Cizmic – Among Artists Featured in Milan (ArtLever)", "Group show with Marino Marini, Carla Tolomeo, Mirza Cizmic – Among Artists Featured in Milan (ArtLever)"],
    [240, "cv", "Curatele e testi critici", "Curating and critical writing", "2024", "“Per al fine del Tempo”, Glenda Cinquegrana Art Consulting", "“Per al fine del Tempo”, Glenda Cinquegrana Art Consulting"],
    [250, "cv", "Curatele e testi critici", "Curating and critical writing", "", "Testi critici per “Ovunque” di Fabrizio Fortini e Filippo Zoli e “Geometrie variabili” di Matteo Negri", "Critical texts for “Ovunque” by Fabrizio Fortini and Filippo Zoli and “Geometrie variabili” by Matteo Negri"],
    [260, "cv", "Curatele e testi critici", "Curating and critical writing", "2023", "Cura la bipersonale “S’i’ fosse foco, arderei ’l mondo” e la collettiva “Caliptra”", "Curates the two-person show “S’i’ fosse foco, arderei ’l mondo” and the group show “Caliptra”"],
    [270, "cv", "Premi", "Awards", "2024", "Menzione d’onore, concorso Equita per Brera", "Honourable mention, Equita competition for Brera"],
    [280, "cv", "Formazione", "Education", "2026", "Diploma magistrale in pittura, Accademia di Belle Arti di Brera, Milano", "Master’s degree in painting, Brera Academy of Fine Arts, Milan"],
  ];
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(CV_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(CV_SHEET_NAME);
  }

  var existing = sh.getLastRow();
  if (existing > 1 && !force) {
    Logger.log('pito_cv già popolato (' + (existing - 1) + ' righe). Nessuna modifica. Chiama setupCvSheet(true) per forzare.');
    return { created: false, rows: existing - 1 };
  }

  sh.clear();
  sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  sh.setFrozenRows(1);
  if (seed.length) {
    sh.getRange(2, 1, 1 + seed.length, headers.length).setValues(seed);
  }
  // Larghezze utili per edit
  sh.setColumnWidth(1, 70);
  sh.setColumnWidth(2, 60);
  sh.setColumnWidth(3, 160);
  sh.setColumnWidth(4, 160);
  sh.setColumnWidth(5, 60);
  sh.setColumnWidth(6, 420);
  sh.setColumnWidth(7, 420);

  Logger.log('pito_cv pronto: ' + seed.length + ' righe');
  return { created: true, rows: seed.length };
}

/** Come setupCvSheet(true): ricrea pito_cv dal seed (cancella le righe esistenti). */
function forceSetupCvSheet() {
  return setupCvSheet(true);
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
  try {
    var popup = DriveApp.getFolderById(POPUP_FOLDER_ID);
    popup.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    shareFolderRecursive_(popup, 0);
  } catch (errPop) {}
  clearWorksCache();
  Logger.log('Sharing ok su cartella immagini (+ popup)');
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
