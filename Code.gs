/**
 * Календарь занятости сотрудников — серверная часть (Google Apps Script).
 * Вставьте весь файл в «Расширения → Apps Script», затем в таблице
 * откройте меню «Календарь» → «1. Первичная настройка».
 * Все права проверяются здесь, на сервере. Токен бота хранится только
 * в свойствах скрипта и в коде не пишется.
 *
 * Чужие таблицы (слоты КЦ и график МПП) читаются. Запись в КЦ по-прежнему
 * только колонка AK (МОП) из уже существующего действия. Поля менеджера, статусы,
 * привязка Telegram и журнал уведомлений пишутся в эту книгу, на новые листы.
 */

var BOT_NAME = "kalendar_zanyatosti_akv_bot";
var SITE_URL = "https://akinshinav.github.io/team-calendar/";
// Адрес веб-приложения /exec. getUrl() иногда возвращает неверный адрес, поэтому сначала берём этот.
var EXEC_URL = "https://script.google.com/macros/s/AKfycbxUPEkQUDHtqhJRA1rKG-iNW5QRpW_QkcW5DpzyZ6e6G-sR8z2R4A6J515fSr5mEzgAyw/exec";
var TZ = "Europe/Moscow";
var DAY_START = 540;
var DAY_END = 1200;
var STEP = 5;
var MAX_RANGE_DAYS = 62;
var AMP = String.fromCharCode(38);

var SH_PEOPLE = "Люди";
var SH_ENTRIES = "Записи";
var SH_ENTRIES_R = "Записи ремонт";
var SH_LOG = "Журнал";
var H_PEOPLE = ["ID", "Имя", "Роль", "Видит всех", "Редактирует всех", "Архив и журнал", "Добавляет менеджеров", "Telegram", "Сводка в Telegram", "Статус", "Создан", "Кем создан", "Секция"];
var H_ENTRIES = ["ID", "Сотрудник (ID)", "Сотрудник", "Дата", "С", "По", "Комментарий", "Создана", "Изменена", "Удалена", "Кто менял"];
var H_LOG = ["Время", "Кто", "Действие", "Кому", "Дата", "Было", "Стало", "Секция"];
var SEC_IDS = ["k", "r"];
var WRITE_ACTIONS = ["save", "remove", "addPerson", "updatePerson", "removePerson", "reissue", "saveSettings", "tgRefresh", "sendSummaryNow", "saveView", "setMop", "saveMeeting", "saveStatuses"];
var SH_MEET_STATUS = "Статусы встреч";
var SH_MEET_FIELDS = "Поля встреч";
var SH_MEET_BIND = "Привязки МОП";
var SH_MEET_NOTIFY = "Журнал уведомлений";
var SH_MEET_SNAP = "Снимок МОП";
var H_MEET_STATUS = ["ID", "Название", "Порядок", "Активен"];
var H_MEET_FIELDS = ["Ключ", "Сумма", "Проект", "Комментарий", "Статус", "Кто", "Когда"];
var H_MEET_BIND = ["Код", "Имя", "ID человека", "Chat id", "Username", "Когда"];
var H_MEET_NOTIFY = ["Ключ", "МОП", "Когда", "Chat id", "Итог"];
var H_MEET_SNAP = ["Ключ", "МОП", "Когда"];
var MEET_READY = "MEET_READY";

// Чужие книги. Подмена без правки кода: свойства SLOTS_SS_ID и MPP_SS_ID.
var SLOTS_SS_DEFAULT = "1RuHF-bOhLPPwrz8QpmSsg7emNfZbu047LMZ4BcamAug";
var MPP_SS_DEFAULT = "1arVDKSLOOOGEqwAWZBqp1YjRY5iB_wK3kzcMDLvqb4k";
var MPP_ALIAS_SHEET = "Соответствия МПП";
var MONTH_NOM = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
var EXT_MAX_ROWS = 80;
var EXT_MAX_COLS = 40;
var EXT_VISIT_ROWS = 500;
var EXT_VISIT_COLS = 42;

/* ---------- время ---------- */

function now_() {
  return new Date();
}

function nowStr_() {
  return Utilities.formatDate(now_(), TZ, "yyyy-MM-dd HH:mm:ss");
}

function today_() {
  return Utilities.formatDate(now_(), TZ, "yyyy-MM-dd");
}

function nowMin_() {
  return Number(Utilities.formatDate(now_(), TZ, "H")) * 60 + Number(Utilities.formatDate(now_(), TZ, "m"));
}

function isDate_(s) {
  if (typeof s !== "string") return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function utcOf_(ds, n) {
  var p = ds.split("-");
  return new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n));
}

function addDays_(ds, n) {
  return utcOf_(ds, n).toISOString().slice(0, 10);
}

function daysBetween_(a, b) {
  return Math.round((utcOf_(b, 0).getTime() - utcOf_(a, 0).getTime()) / 86400000);
}

function toMin_(s) {
  if (typeof s !== "string") return -1;
  var m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return -1;
  var h = Number(m[1]);
  var mi = Number(m[2]);
  if (h > 23) return -1;
  if (mi > 59) return -1;
  return h * 60 + mi;
}

function two_(n) {
  return n < 10 ? "0" + n : String(n);
}

function fmtMin_(n) {
  return two_(Math.floor(n / 60)) + ":" + two_(n % 60);
}

/* ---------- ответы ---------- */

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.TEXT);
}

function fail_(code) {
  return { ok: false, error: code };
}

function errorText_(err) {
  if (!err) return "error";
  if (err.message) return String(err.message);
  return String(err);
}

function doGet() {
  return json_({ ok: true, service: "team-calendar" });
}

function doPost(e) {
  var locked = false;
  var lock = LockService.getScriptLock();
  try {
    if (!e) return json_(fail_("empty"));
    if (!e.postData) return json_(fail_("empty"));
    if (!e.postData.contents) return json_(fail_("empty"));
    var body = JSON.parse(e.postData.contents);
    if (!body) return json_(fail_("bad_action"));
    var action = String(body.action);
    var mustLock = WRITE_ACTIONS.indexOf(action) !== -1;
    if (needMigrate_()) mustLock = true;
    if (mustLock) {
      lock.waitLock(25000);
      locked = true;
    }
    migrate_();
    var c = load_(body.key);
    if (!c) return json_(fail_("forbidden"));
    var sp = pickSec_(c, body.sec);
    c.sec = sp.sec;
    c.secDenied = sp.denied;
    return json_(route_(c, action, body));
  } catch (err) {
    return json_(fail_(errorText_(err)));
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (e2) {}
    }
  }
}

function route_(c, action, body) {
  if (action === "sync") return handleSync_(c, body);
  if (action === "save") return handleSave_(c, body);
  if (action === "remove") return handleRemove_(c, body);
  if (action === "journal") return handleJournal_(c, body);
  if (action === "addPerson") return handleAddPerson_(c, body);
  if (action === "updatePerson") return handleUpdatePerson_(c, body);
  if (action === "removePerson") return handleRemovePerson_(c, body);
  if (action === "reissue") return handleReissue_(c, body);
  if (action === "getLink") return handleGetLink_(c, body);
  if (action === "saveSettings") return handleSaveSettings_(c, body);
  if (action === "saveView") return handleSaveView_(c, body);
  if (action === "tgRefresh") return handleTgRefresh_(c, body);
  if (action === "sendSummaryNow") return handleSummaryNow_(c, body);
  if (action === "setMop") return handleSetMop_(c, body);
  if (action === "saveMeeting") return handleSaveMeeting_(c, body);
  if (action === "saveStatuses") return handleSaveStatuses_(c, body);
  return fail_("bad_action");
}

/* ---------- таблица ---------- */

function ss_() {
  var s = null;
  try { s = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { s = null; }
  if (s) return s;
  var id = PropertiesService.getScriptProperties().getProperty("SS_ID");
  if (!id) throw new Error("no_spreadsheet");
  return SpreadsheetApp.openById(id);
}

function ensureRows_(sh, last) {
  var max = sh.getMaxRows();
  if (last > max) sh.insertRowsAfter(max, last - max + 200);
}

function ensureCols_(sh, n) {
  var max = sh.getMaxColumns();
  if (max < n) sh.insertColumnsAfter(max, n - max);
}

function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  ensureCols_(sh, headers.length);
  var rg = sh.getRange(1, 1, 1, headers.length);
  rg.setNumberFormat("@");
  rg.setValues([headers]);
  rg.setFontWeight("bold");
  sh.setFrozenRows(1);
  return sh;
}

function readRows_(sh, ncols) {
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, ncols).getValues();
}

function writeRow_(sh, row, values) {
  ensureRows_(sh, row);
  var rg = sh.getRange(row, 1, 1, values.length);
  rg.setNumberFormat("@");
  rg.setValues([values]);
}

function appendRow_(sh, values) {
  var row = sh.getLastRow() + 1;
  if (row < 2) row = 2;
  writeRow_(sh, row, values);
  return row;
}

function str_(v) {
  if (v === null) return "";
  if (v === undefined) return "";
  return String(v);
}

function cellDate_(v) {
  if (Object.prototype.toString.call(v) === "[object Date]") return Utilities.formatDate(v, TZ, "yyyy-MM-dd");
  return str_(v);
}

function cellTime_(v) {
  if (Object.prototype.toString.call(v) === "[object Date]") return Utilities.formatDate(v, TZ, "HH:mm");
  var s = str_(v);
  var m = toMin_(s);
  if (m < 0) return s;
  return fmtMin_(m);
}

function yes_(v) {
  var s = str_(v).toLowerCase();
  if (s === "да") return true;
  if (s === "true") return true;
  if (s === "1") return true;
  return false;
}

function yn_(b) {
  return b ? "Да" : "";
}

/* ---------- люди ---------- */

function personFromRow_(r, idx) {
  return {
    row: idx + 2,
    ci: idx,
    id: str_(r[0]),
    name: str_(r[1]),
    role: str_(r[2]),
    seeAll: yes_(r[3]),
    editAll: yes_(r[4]),
    archive: yes_(r[5]),
    addMgr: yes_(r[6]),
    tg: str_(r[7]).toLowerCase(),
    summary: yes_(r[8]),
    active: str_(r[9]) !== "удалён",
    created: str_(r[10]),
    by: str_(r[11]),
    sec: str_(r[2]) === "owner" ? "kr" : secOf_(r[12])
  };
}

function personRow_(p) {
  return [p.id, p.name, p.role, yn_(p.seeAll), yn_(p.editAll), yn_(p.archive), yn_(p.addMgr), p.tg, yn_(p.summary), p.active ? "активен" : "удалён", p.created, p.by, secLabel_(p.sec)];
}

/* ---------- секции: Кухни (k), Ремонт (r) ---------- */

function secOf_(label) {
  var t = str_(label).trim().toLowerCase();
  if (t === "обе") return "kr";
  if (t === "ремонт") return "r";
  return "k";
}

function secLabel_(sec) {
  if (sec === "kr") return "Обе";
  if (sec === "r") return "Ремонт";
  return "Кухни";
}

function secName_(id) {
  return id === "r" ? "Ремонт" : "Кухни";
}

function validSec_(raw, fallback) {
  var t = str_(raw);
  if (t === "k") return "k";
  if (t === "r") return "r";
  if (t === "kr") return "kr";
  return fallback;
}

function hasSec_(p, sec) {
  if (p.role === "owner") return true;
  return p.sec.indexOf(sec) !== -1;
}

function userSecs_(p) {
  var out = [];
  for (var i = 0; i < SEC_IDS.length; i++) {
    if (hasSec_(p, SEC_IDS[i])) out.push(SEC_IDS[i]);
  }
  return out;
}

function secList_(p) {
  var ids = userSecs_(p);
  var out = [];
  for (var i = 0; i < ids.length; i++) out.push({ id: ids[i], name: secName_(ids[i]) });
  return out;
}

function pickSec_(c, raw) {
  var mine = userSecs_(c.u);
  var want = str_(raw);
  if (want === "k") {
    if (hasSec_(c.u, want)) return { sec: want, denied: false };
    return { sec: mine[0], denied: true };
  }
  if (want === "r") {
    if (hasSec_(c.u, want)) return { sec: want, denied: false };
    return { sec: mine[0], denied: true };
  }
  return { sec: mine[0], denied: false };
}

function entriesSheet_(sec, create) {
  var ss = ss_();
  var name = sec === "r" ? SH_ENTRIES_R : SH_ENTRIES;
  var sh = ss.getSheetByName(name);
  if (!sh) {
    if (create) sh = ensureSheet_(ss, name, H_ENTRIES);
  }
  return sh;
}

function needMigrate_() {
  return PropertiesService.getScriptProperties().getProperty("SEC_V") !== "1";
}

function migrate_() {
  if (!needMigrate_()) return;
  var ss = ss_();
  var ps = ss.getSheetByName(SH_PEOPLE);
  if (!ps) return;
  var ncol = H_PEOPLE.length;
  ensureCols_(ps, ncol);
  var hr = ps.getRange(1, ncol, 1, 1);
  hr.setNumberFormat("@");
  hr.setValues([[H_PEOPLE[ncol - 1]]]);
  hr.setFontWeight("bold");
  var last = ps.getLastRow();
  if (last >= 2) {
    var rows = ps.getRange(2, 1, last - 1, ncol).getValues();
    var col = [];
    for (var i = 0; i < rows.length; i++) {
      var cur = str_(rows[i][ncol - 1]);
      if (str_(rows[i][0]) === "") col.push([cur]);
      else if (str_(rows[i][2]) === "owner") col.push(["Обе"]);
      else col.push([secLabel_(secOf_(cur))]);
    }
    var cr = ps.getRange(2, ncol, rows.length, 1);
    cr.setNumberFormat("@");
    cr.setValues(col);
  }
  ensureSheet_(ss, SH_ENTRIES_R, H_ENTRIES);
  var lg = ss.getSheetByName(SH_LOG);
  if (lg) {
    ensureCols_(lg, H_LOG.length);
    var lr = lg.getRange(1, H_LOG.length, 1, 1);
    lr.setNumberFormat("@");
    lr.setValues([[H_LOG[H_LOG.length - 1]]]);
    lr.setFontWeight("bold");
  }
  PropertiesService.getScriptProperties().setProperty("SEC_V", "1");
}

function loadPeople_() {
  var sh = ss_().getSheetByName(SH_PEOPLE);
  if (!sh) throw new Error("not_setup");
  var rows = readRows_(sh, H_PEOPLE.length);
  var list = [];
  for (var i = 0; i < rows.length; i++) {
    if (str_(rows[i][0]) !== "") list.push(personFromRow_(rows[i], i));
  }
  return list;
}

function savePerson_(p) {
  writeRow_(ss_().getSheetByName(SH_PEOPLE), p.row, personRow_(p));
}

function isKey_(key) {
  if (typeof key !== "string") return false;
  return /^[A-Za-z0-9_-]{32,128}$/.test(key);
}

function newKey_() {
  return (Utilities.getUuid() + Utilities.getUuid()).split("-").join("");
}

function newId_(prefix) {
  return prefix + now_().getTime().toString(36) + Utilities.getUuid().split("-")[0].slice(0, 4);
}

function load_(key) {
  if (!isKey_(key)) return null;
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var id = "";
  for (var k in all) {
    if (k.indexOf("K_") === 0) {
      if (all[k] === key) id = k.slice(2);
    }
  }
  if (id === "") return null;
  var people = loadPeople_();
  var u = null;
  var byId = {};
  for (var i = 0; i < people.length; i++) {
    byId[people[i].id] = people[i];
    if (people[i].id === id) u = people[i];
  }
  if (!u) return null;
  if (!u.active) return null;
  return { u: u, P: perms_(u), people: people, byId: byId, props: props, today: today_() };
}

function perms_(u) {
  if (u.role === "owner") return { owner: true, seeAll: true, editAll: true, archive: true, addMgr: true };
  if (u.role === "admin") {
    return {
      owner: false,
      seeAll: u.editAll ? true : u.seeAll,
      editAll: u.editAll,
      archive: u.archive,
      addMgr: u.addMgr
    };
  }
  return { owner: false, seeAll: false, editAll: false, archive: false, addMgr: false };
}

function canEdit_(c, target, d) {
  if (!target) return false;
  if (!target.active) return false;
  if (!hasSec_(target, c.sec)) return false;
  if (c.P.editAll) return true;
  if (target.id !== c.u.id) return false;
  return d >= c.today;
}

function canSeeEntry_(c, pid, d) {
  if (pid === c.u.id) return true;
  if (!c.P.seeAll) return false;
  var target = c.byId[pid];
  if (!target) return false;
  if (!hasSec_(target, c.sec)) return false;
  if (!target.active) {
    if (!c.P.archive) return false;
    return d < c.today;
  }
  if (c.P.archive) return true;
  return d >= addDays_(c.today, -1);
}

/* ---------- записи ---------- */

function entryFromRow_(r, idx) {
  return {
    row: idx + 2,
    id: str_(r[0]),
    pid: str_(r[1]),
    pname: str_(r[2]),
    d: cellDate_(r[3]),
    f: cellTime_(r[4]),
    t: cellTime_(r[5]),
    c: str_(r[6]),
    created: str_(r[7]),
    updated: str_(r[8]),
    deleted: str_(r[9]),
    by: str_(r[10])
  };
}

function entryRow_(e) {
  return [e.id, e.pid, e.pname, e.d, e.f, e.t, e.c, e.created, e.updated, e.deleted, e.by];
}

function loadEntries_(sec, holder) {
  if (holder) {
    if (holder._ent) {
      if (holder._ent[sec]) return holder._ent[sec];
    }
  }
  var sh = entriesSheet_(sec, false);
  if (!sh) {
    if (sec === "r") return [];
    throw new Error("not_setup");
  }
  var rows = readRows_(sh, H_ENTRIES.length);
  var list = [];
  for (var i = 0; i < rows.length; i++) {
    if (str_(rows[i][0]) !== "") list.push(entryFromRow_(rows[i], i));
  }
  if (holder) {
    if (!holder._ent) holder._ent = {};
    holder._ent[sec] = list;
  }
  return list;
}

// Если клиент прислал withSync=true, в ответ на save/remove сразу кладём снимок как у sync —
// второй запрос не нужен. Берём записи из кэша этого же обращения, лист ещё раз не читаем.
function attachSync_(c, body, res) {
  if (!res) return res;
  if (!res.ok) return res;
  if (body.withSync !== true) return res;
  var s = handleSync_(c, body);
  res.today = s.today;
  res.nowMin = s.nowMin;
  res.me = s.me;
  res.people = s.people;
  res.entries = s.entries;
  res.manage = s.manage;
  res.dayStart = s.dayStart;
  res.dayEnd = s.dayEnd;
  res.sec = s.sec;
  res.secs = s.secs;
  if (s.viewHidden) res.viewHidden = s.viewHidden;
  if (s.settings) res.settings = s.settings;
  if (s.slots) res.slots = s.slots;
  if (s.visits) res.visits = s.visits;
  if (s.dayOff) res.dayOff = s.dayOff;
  if (s.meetings) res.meetings = s.meetings;
  if (s.meetStatuses) res.meetStatuses = s.meetStatuses;
  if (s.mops) res.mops = s.mops;
  return res;
}

function saveEntry_(e, sec) {
  writeRow_(entriesSheet_(sec, true), e.row, entryRow_(e));
}

function describe_(e) {
  var s = e.f + "–" + e.t;
  if (e.c !== "") s = s + " «" + e.c + "»";
  return s;
}

function log_(actor, action, whom, date, was, now, sec) {
  appendRow_(ss_().getSheetByName(SH_LOG), [nowStr_(), actor, action, whom, date, was, now, sec ? sec : ""]);
}

function cleanText_(s, max) {
  var t = str_(s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.slice(0, max);
}

/* ---------- чужие таблицы: только чтение ---------- */
/* Слоты КЦ: лист «Декабрь Слоты 2026» (месяц и год в названии).
   График МПП: лист «График МПП декабрь». День — номер в строке дней, не дата.
   ПАА в графике — это Алексей в календаре. Как поменять соответствие:
   1) свойство скрипта MPP_NAMES, JSON {"ПАА":"Алексей"} — ключ как в графике, значение как в календаре;
   2) лист «Соответствия МПП» в ЭТОЙ таблице: колонка A как в графике, B как в календаре, строка 1 заголовок.
   Нижнее перекрывает верхнее. Герман совпадает по имени и без настройки. */

function nowStamp_() {
  return Utilities.formatDate(now_(), TZ, "yyyy-MM-dd HH:mm");
}

function propOf_(props, key) {
  try {
    var v = props.getProperty(key);
    if (v === null) return "";
    if (v === undefined) return "";
    return str_(v).trim();
  } catch (e) {
    return "";
  }
}

function cacheGet_(key) {
  try {
    var c = CacheService.getScriptCache();
    if (!c) return "";
    var v = c.get(key);
    if (v === null) return "";
    if (v === undefined) return "";
    return String(v);
  } catch (e) {
    return "";
  }
}

function cachePut_(key, val, sec) {
  try {
    var c = CacheService.getScriptCache();
    if (!c) return;
    var t = sec;
    if (t < 1) t = 1;
    if (t > 21600) t = 21600;
    c.put(key, String(val), t);
  } catch (e) {}
}

function cacheDrop_(key) {
  try {
    var c = CacheService.getScriptCache();
    if (!c) return;
    c.remove(key);
  } catch (e) {}
}

function normName_(s) {
  return str_(s).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim().toLowerCase().replace(/\u0451/g, "\u0435");
}

function monthCap_(m) {
  var n = MONTH_NOM[m - 1];
  if (!n) return "";
  return n.charAt(0).toUpperCase() + n.slice(1);
}

function isoDate_(y, m, d) {
  return String(y) + "-" + two_(m) + "-" + two_(d);
}

function datesOf_(from, to) {
  var out = [];
  var d = from;
  var guard = 0;
  while (d <= to) {
    out.push(d);
    d = addDays_(d, 1);
    guard++;
    if (guard >= 21) break;
  }
  return out;
}

function monthsOf_(dates) {
  var out = [];
  var seen = {};
  var i;
  for (i = 0; i < dates.length; i++) {
    var ds = dates[i];
    var key = ds.slice(0, 7);
    if (seen[key]) continue;
    seen[key] = true;
    out.push({ y: Number(ds.slice(0, 4)), m: Number(ds.slice(5, 7)), key: key });
  }
  return out;
}

function extBook_(id) {
  var ss = SpreadsheetApp.openById(id);
  return {
    sheets: function () {
      var all = ss.getSheets();
      var out = [];
      var i;
      for (i = 0; i < all.length; i++) out.push(roSheet_(all[i]));
      return out;
    }
  };
}

function roSheet_(sh) {
  return {
    name: function () { return sh.getName(); },
    grid: function () {
      var rows = sh.getMaxRows();
      var cols = sh.getMaxColumns();
      if (rows > EXT_MAX_ROWS) rows = EXT_MAX_ROWS;
      if (cols > EXT_MAX_COLS) cols = EXT_MAX_COLS;
      if (rows < 1) rows = 1;
      if (cols < 1) cols = 1;
      var rg = sh.getRange(1, 1, rows, cols);
      return { v: rg.getDisplayValues(), bg: rg.getBackgrounds() };
    },
    textGrid: function () {
      var rows = sh.getLastRow();
      var cols = sh.getMaxColumns();
      if (rows > EXT_VISIT_ROWS) rows = EXT_VISIT_ROWS;
      if (cols > EXT_VISIT_COLS) cols = EXT_VISIT_COLS;
      if (rows < 1) rows = 1;
      if (cols < 1) cols = 1;
      return sh.getRange(1, 1, rows, cols).getDisplayValues();
    },
    meetGrid: function () {
      var rows = sh.getLastRow();
      var cols = sh.getMaxColumns();
      if (rows > 900) rows = 900;
      if (cols > 48) cols = 48;
      if (rows < 1) rows = 1;
      if (cols < 1) cols = 1;
      return sh.getRange(1, 1, rows, cols).getDisplayValues();
    },
    column: function (col) {
      var rows = sh.getLastRow();
      if (rows > EXT_VISIT_ROWS) rows = EXT_VISIT_ROWS;
      if (rows < 1) rows = 1;
      if (col > sh.getMaxColumns()) return { v: [], rules: [] };
      var rg = sh.getRange(1, col, rows, 1);
      var rules = [];
      try { rules = rg.getDataValidations(); } catch (e) { rules = []; }
      return { v: rg.getDisplayValues(), rules: rules };
    }
  };
}

function safeHex_(v) {
  var t = str_(v).trim().toLowerCase();
  var m = /^#([0-9a-f]{3})$/.exec(t);
  if (m) {
    var x = m[1];
    t = "#" + x.charAt(0) + x.charAt(0) + x.charAt(1) + x.charAt(1) + x.charAt(2) + x.charAt(2);
  }
  if (!/^#[0-9a-f]{6}$/.test(t)) return "";
  return t.toUpperCase();
}

function isWhiteHex_(h) {
  if (h === "") return true;
  if (h === "#FFFFFF") return true;
  return false;
}

function slotKind_(bg) {
  var h = safeHex_(bg);
  if (h === "") return "f";
  var r = parseInt(h.slice(1, 3), 16);
  var g = parseInt(h.slice(3, 5), 16);
  var b = parseInt(h.slice(5, 7), 16);
  if (r > 248) {
    if (g > 248) {
      if (b > 248) return "f";
    }
  }
  if (b > 220) {
    if (r < 50) {
      if (g < 90) return "b";
      if (g > 220) return "t";
    }
  }
  if (r > 200) {
    if (r < 250) {
      if (g > 180) {
        if (g < 230) {
          if (b > 190) {
            if (b < 240) return "l";
          }
        }
      }
    }
  }
  return "o";
}

function cellText_(v) {
  var t = str_(v).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (t.length > 12) t = t.slice(0, 12);
  return t;
}

function valAt_(grid, r, c) {
  if (!grid.v) return "";
  if (!grid.v[r]) return "";
  if (c < 0) return "";
  if (c >= grid.v[r].length) return "";
  return grid.v[r][c];
}

function bgAt_(grid, r, c) {
  if (!grid.bg) return "";
  if (!grid.bg[r]) return "";
  if (c < 0) return "";
  if (c >= grid.bg[r].length) return "";
  return grid.bg[r][c];
}

function packCell_(grid, r, c) {
  var text = cellText_(valAt_(grid, r, c));
  var bg = bgAt_(grid, r, c);
  var k = slotKind_(bg);
  var o = { k: k };
  if (text !== "") o.t = text;
  if (k === "o") {
    var hx = safeHex_(bg);
    if (hx !== "") o.c = hx;
  }
  return o;
}

function headBg_(grid, r, c) {
  var h = safeHex_(bgAt_(grid, r, c));
  if (isWhiteHex_(h)) {
    var h2 = safeHex_(bgAt_(grid, r + 1, c));
    if (!isWhiteHex_(h2)) return h2;
  }
  if (isWhiteHex_(h)) return "#E4E2DC";
  return h;
}

function normLabel_(v) {
  return str_(v).replace(/\s+/g, "").replace(/\u2013/g, "-").replace(/\u2014/g, "-").replace(/\./g, ":");
}

function slotIndex_(v) {
  var s = normLabel_(v);
  if (s.indexOf("10:00-11:00") !== -1) return 0;
  if (s.indexOf("14:00-15:00") !== -1) return 1;
  if (s.indexOf("18:00-19:00") !== -1) return 2;
  return -1;
}

function parseDm_(v) {
  var s = str_(v).trim();
  var m = /^(\d{1,2})\.(\d{1,2})$/.exec(s);
  if (!m) m = /^(\d{1,2})\.(\d{1,2})\.\d{2,4}$/.exec(s);
  if (!m) return null;
  var day = Number(m[1]);
  var mon = Number(m[2]);
  if (day < 1) return null;
  if (day > 31) return null;
  if (mon < 1) return null;
  if (mon > 12) return null;
  return { d: day, m: mon };
}

function slotsTitleInfo_(name) {
  var n = normName_(name);
  var i;
  for (i = 0; i < MONTH_NOM.length; i++) {
    var prefix = MONTH_NOM[i] + " слоты ";
    if (n.indexOf(prefix) !== 0) continue;
    var rest = n.slice(prefix.length).trim();
    if (/^\d{4}$/.test(rest)) return { month: i + 1, year: Number(rest) };
  }
  return null;
}

function sheetKey_(name) {
  return normName_(name).replace(/[^0-9a-z\u0430-\u044f]+/g, "");
}

function slotsMatch_(name, year, month) {
  var k = sheetKey_(name);
  if (k.indexOf("исходник") !== -1) return false;
  if (k.indexOf(MONTH_NOM[month - 1]) < 0) return false;
  if (k.indexOf("слоты") < 0) return false;
  if (k.indexOf(String(year)) < 0) return false;
  return true;
}

function pickMonthSheets_(rows, year, month) {
  var expected = monthCap_(month) + " Слоты " + year;
  var hits = [];
  var i;
  for (i = 0; i < rows.length; i++) {
    if (!slotsMatch_(rows[i].name, year, month)) continue;
    hits.push(rows[i]);
  }
  var notes = [];
  if (hits.length === 0) {
    notes.push("Лист «" + expected + "» не найден.");
    return { ref: null, notes: notes, expected: expected, ambiguous: false, used: "" };
  }
  if (hits.length > 1) {
    var names = [];
    for (i = 0; i < hits.length; i++) names.push("«" + hits[i].name + "»");
    notes.push("Несколько листов похожи на «" + expected + "»: " + names.join(", ") + ". Данные не выбраны, в таблицу ничего не записано.");
    return { ref: null, notes: notes, expected: expected, ambiguous: true, used: "" };
  }
  var used = hits[0].name;
  if (sheetKey_(used) !== sheetKey_(expected)) {
    notes.push("Взят лист «" + used + "», ожидался «" + expected + "».");
  }
  return { ref: hits[0].ref, notes: notes, expected: expected, ambiguous: false, used: used };
}

function bookRows_(book) {
  var sheets = book.sheets();
  var out = [];
  var i;
  for (i = 0; i < sheets.length; i++) out.push({ name: sheets[i].name(), ref: sheets[i] });
  return out;
}

function ssRows_(ss) {
  var all = ss.getSheets();
  var out = [];
  var i;
  for (i = 0; i < all.length; i++) out.push({ name: all[i].getName(), ref: all[i] });
  return out;
}

function mppTitleInfo_(name) {
  var n = normName_(name);
  var prefix = "график мпп ";
  if (n.indexOf(prefix) !== 0) return null;
  var rest = n.slice(prefix.length).trim();
  var year = 0;
  var monthName = rest;
  var sp = rest.lastIndexOf(" ");
  if (sp > 0) {
    var tail = rest.slice(sp + 1);
    if (/^\d{4}$/.test(tail)) {
      year = Number(tail);
      monthName = rest.slice(0, sp).trim();
    }
  }
  var i;
  for (i = 0; i < MONTH_NOM.length; i++) {
    if (MONTH_NOM[i] === monthName) return { month: i + 1, year: year };
  }
  return null;
}

function findMppSheet_(book, year, month) {
  var sheets = book.sheets();
  var loose = null;
  var i;
  for (i = 0; i < sheets.length; i++) {
    var info = mppTitleInfo_(sheets[i].name());
    if (!info) continue;
    if (info.month !== month) continue;
    if (info.year === year) return sheets[i];
    if (info.year === 0) loose = sheets[i];
  }
  return loose;
}

function parseSlotsGrid_(grid, year, month, title) {
  var anchors = [];
  var labels = [];
  var r;
  var c;
  for (r = 0; r < grid.v.length; r++) {
    var row = grid.v[r];
    if (!row) row = [];
    for (c = 1; c < row.length; c++) {
      var dm = parseDm_(row[c]);
      if (!dm) continue;
      if (dm.m !== month) continue;
      anchors.push({ r: r, c: c, d: dm.d });
    }
    var lab = slotIndex_(row[0]);
    if (lab >= 0) labels.push({ r: r, idx: lab });
  }
  var dateRows = [];
  var seenRow = {};
  var i;
  for (i = 0; i < anchors.length; i++) {
    if (seenRow[anchors[i].r]) continue;
    seenRow[anchors[i].r] = true;
    dateRows.push(anchors[i].r);
  }
  dateRows.sort(function (a, b) { return a - b; });
  var days = {};
  for (i = 0; i < dateRows.length; i++) {
    var dr = dateRows[i];
    var next = 999;
    if (i + 1 < dateRows.length) next = dateRows[i + 1];
    var slotRow = [-1, -1, -1];
    var j;
    for (j = 0; j < labels.length; j++) {
      if (labels[j].r <= dr) continue;
      if (labels[j].r >= next) continue;
      if (labels[j].r > dr + 6) continue;
      slotRow[labels[j].idx] = labels[j].r;
    }
    var onRow = [];
    for (j = 0; j < anchors.length; j++) {
      if (anchors[j].r === dr) onRow.push(anchors[j]);
    }
    onRow.sort(function (a, b) { return a.c - b.c; });
    for (j = 0; j < onRow.length; j++) {
      var span = 3;
      if (j + 1 < onRow.length) span = onRow[j + 1].c - onRow[j].c;
      if (span > 3) span = 3;
      if (span < 1) span = 1;
      var rows = [];
      var s;
      for (s = 0; s < 3; s++) {
        var triple = [];
        var k;
        for (k = 0; k < 3; k++) {
          if (slotRow[s] < 0) triple.push({ k: "m" });
          else if (k >= span) triple.push({ k: "m" });
          else triple.push(packCell_(grid, slotRow[s], onRow[j].c + k));
        }
        rows.push(triple);
      }
      days[isoDate_(year, month, onRow[j].d)] = { bg: headBg_(grid, dr, onRow[j].c), rows: rows };
    }
  }
  var count = 0;
  var dk;
  for (dk in days) {
    if (Object.prototype.hasOwnProperty.call(days, dk)) count++;
  }
  return { ok: true, title: title, at: nowStamp_(), days: days, grid: count > 0 };
}

function loadSlotsMonth_(id, year, month) {
  var key = "tc_s_" + id + "_" + year + "_" + month;
  var cached = cacheGet_(key);
  if (cached !== "") {
    try { return JSON.parse(cached); } catch (e0) {}
  }
  var book = extBook_(id);
  var pick = pickMonthSheets_(bookRows_(book), year, month);
  var expect = pick.expected;
  var parsed;
  var ttl = 30;
  if (!pick.ref) parsed = { ok: false, title: expect, at: "", days: {}, grid: false, notes: pick.notes, ambiguous: pick.ambiguous };
  else {
    parsed = parseSlotsGrid_(pick.ref.grid(), year, month, pick.used);
    parsed.notes = pick.notes;
    if (parsed.grid) ttl = 120;
  }
  cachePut_(key, JSON.stringify(parsed), ttl);
  return parsed;
}

function slotsFor_(c, from, to) {
  var id = propOf_(c.props, "SLOTS_SS_ID");
  if (id === "") id = SLOTS_SS_DEFAULT;
  var dates = datesOf_(from, to);
  var months = monthsOf_(dates);
  var found = [];
  var missing = [];
  var notes = [];
  var byDate = {};
  var ats = [];
  var i;
  for (i = 0; i < months.length; i++) {
    var p = loadSlotsMonth_(id, months[i].y, months[i].m);
    if (p.notes) {
      var ni;
      for (ni = 0; ni < p.notes.length; ni++) notes.push(p.notes[ni]);
    }
    if (!p.ok) missing.push(p.title);
    else {
      found.push(p.title);
      if (p.at) ats.push(p.at);
      var dkey;
      for (dkey in p.days) {
        if (!Object.prototype.hasOwnProperty.call(p.days, dkey)) continue;
        byDate[dkey] = p.days[dkey];
      }
    }
  }
  if (found.length === 0) {
    var err = "no_sheet";
    var ei;
    for (ei = 0; ei < notes.length; ei++) {
      if (notes[ei].indexOf("Несколько листов") === 0) err = "ambiguous";
    }
    return { ok: false, error: err, sheets: [], missing: missing, notes: notes, days: [], at: "" };
  }
  var days = [];
  for (i = 0; i < dates.length; i++) {
    var hit = byDate[dates[i]];
    if (hit) days.push({ d: dates[i], bg: hit.bg, rows: hit.rows });
    else days.push({ d: dates[i], miss: true });
  }
  var at = "";
  for (i = 0; i < ats.length; i++) {
    if (at === "") at = ats[i];
    else if (ats[i] < at) at = ats[i];
  }
  return { ok: true, sheets: found, missing: missing, notes: notes, days: days, at: at };
}

function safeSlots_(c, from, to) {
  try {
    return slotsFor_(c, from, to);
  } catch (e) {
    Logger.log("slots read " + errorText_(e));
    return { ok: false, error: "read", sheets: [], missing: [], days: [], at: "" };
  }
}

function dayNumCell_(v) {
  var s = str_(v).trim();
  if (!/^\d{1,2}$/.test(s)) return 0;
  var n = Number(s);
  if (n < 1) return 0;
  if (n > 31) return 0;
  return n;
}

function dayHeader_(grid) {
  var best = null;
  var r;
  for (r = 0; r < grid.v.length; r++) {
    var row = grid.v[r];
    if (!row) row = [];
    var pos = {};
    var count = 0;
    var c;
    for (c = 0; c < row.length; c++) {
      var n = dayNumCell_(row[c]);
      if (!n) continue;
      if (pos[n] !== undefined) continue;
      pos[n] = c;
      count++;
    }
    if (pos[1] === undefined) continue;
    if (pos[2] === undefined) continue;
    if (pos[3] === undefined) continue;
    if (pos[1] >= pos[2]) continue;
    if (pos[2] >= pos[3]) continue;
    if (!best) best = { row: r, pos: pos, nameCol: pos[1] - 1, count: count };
    else if (count > best.count) best = { row: r, pos: pos, nameCol: pos[1] - 1, count: count };
  }
  return best;
}

function parseMppGrid_(grid) {
  var header = dayHeader_(grid);
  if (!header) return { ok: true, people: {}, grid: false };
  if (header.nameCol < 0) return { ok: true, people: {}, grid: false };
  var people = {};
  var r;
  for (r = header.row + 1; r < grid.v.length; r++) {
    var name = normName_(valAt_(grid, r, header.nameCol));
    if (name === "") continue;
    if (name.indexOf("имя сотрудника") !== -1) continue;
    if (name === "всего дней") continue;
    var days = {};
    var d;
    for (d = 1; d <= 31; d++) {
      if (header.pos[d] === undefined) continue;
      days[String(d)] = str_(valAt_(grid, r, header.pos[d])).trim();
    }
    people[name] = days;
  }
  return { ok: true, people: people, grid: true };
}

function loadMppMonth_(id, year, month) {
  var key = "tc_m_" + id + "_" + year + "_" + month;
  var cached = cacheGet_(key);
  if (cached !== "") {
    try { return JSON.parse(cached); } catch (e0) {}
  }
  var book = extBook_(id);
  var sh = findMppSheet_(book, year, month);
  var parsed;
  var ttl = 30;
  if (!sh) parsed = { ok: true, people: {}, grid: false };
  else {
    parsed = parseMppGrid_(sh.grid());
    if (parsed.grid) ttl = 120;
  }
  cachePut_(key, JSON.stringify(parsed), ttl);
  return parsed;
}

function aliasSheetMap_(into) {
  var sh = null;
  try { sh = ss_().getSheetByName(MPP_ALIAS_SHEET); } catch (e) { sh = null; }
  if (!sh) return;
  var last = 0;
  try { last = sh.getLastRow(); } catch (e2) { return; }
  if (last < 2) return;
  var rows;
  try { rows = sh.getRange(2, 1, last - 1, 2).getValues(); } catch (e3) { return; }
  var i;
  for (i = 0; i < rows.length; i++) {
    var a = normName_(rows[i][0]);
    var b = normName_(rows[i][1]);
    if (a === "") continue;
    if (b === "") continue;
    into[a] = b;
  }
}

function mppAliases_(props) {
  var map = {};
  map["паа"] = "алексей";
  var raw = propOf_(props, "MPP_NAMES");
  if (raw !== "") {
    try {
      var o = JSON.parse(raw);
      if (Object.prototype.toString.call(o) === "[object Object]") {
        var k;
        for (k in o) {
          if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
          var nk = normName_(k);
          var nv = normName_(o[k]);
          if (nk === "") continue;
          if (nv === "") continue;
          map[nk] = nv;
        }
      }
    } catch (e2) {}
  }
  aliasSheetMap_(map);
  return map;
}

function peopleByNorm_(c) {
  var map = {};
  var i;
  for (i = 0; i < c.people.length; i++) {
    var p = c.people[i];
    if (!p.active) continue;
    if (!hasSec_(p, "k")) continue;
    var n = normName_(p.name);
    if (n === "") continue;
    if (!map[n]) map[n] = [];
    map[n].push(p.id);
  }
  return map;
}

function dayOffFor_(c, from, to) {
  var id = propOf_(c.props, "MPP_SS_ID");
  if (id === "") id = MPP_SS_DEFAULT;
  var aliases = mppAliases_(c.props);
  var who = peopleByNorm_(c);
  var dates = datesOf_(from, to);
  var months = monthsOf_(dates);
  var loaded = {};
  var i;
  for (i = 0; i < months.length; i++) loaded[months[i].key] = loadMppMonth_(id, months[i].y, months[i].m);
  var out = {};
  var seen = {};
  for (i = 0; i < dates.length; i++) {
    var ds = dates[i];
    var pack = loaded[ds.slice(0, 7)];
    if (!pack) continue;
    if (!pack.people) continue;
    var day = String(Number(ds.slice(8, 10)));
    var sched;
    for (sched in pack.people) {
      if (!Object.prototype.hasOwnProperty.call(pack.people, sched)) continue;
      if (pack.people[sched][day] !== "0") continue;
      var cal = aliases[sched];
      if (!cal) cal = sched;
      var ids = who[cal];
      if (!ids) continue;
      var j;
      for (j = 0; j < ids.length; j++) {
        var mark = ids[j] + " " + ds;
        if (seen[mark]) continue;
        seen[mark] = true;
        if (!out[ids[j]]) out[ids[j]] = [];
        out[ids[j]].push(ds);
      }
    }
  }
  return out;
}


/* ---------- замеры КЦ: список встреч под сеткой слотов ---------- */
/* Отдельного листа «декабрь» в книге нет: список лежит на листе слотов
   месяца («Декабрь Слоты 2026»), ниже сетки. Если появится лист с именем
   месяца («декабрь»), и в нём есть шапка Дата/Время/Имя, берём его.
   Дата строки с пустой колонкой «Дата» — фиолетовая шапка над ней
   (число, название месяца, год), а не дата предыдущей строки.
   Явная дата в колонке «Дата» важнее шапки.
   Строка с «отмена» во времени, имени или статусе не отдаётся.
   Телефон и комментарии на сайт не уходят. */

function clip_(v, n) {
  var t = str_(v).replace(/\s+/g, " ").trim();
  if (t.length > n) t = t.slice(0, n);
  return t;
}

function colOf_(header, label) {
  var want = normName_(label);
  var i;
  for (i = 0; i < header.length; i++) {
    if (normName_(header[i]) === want) return i;
  }
  return -1;
}

function cellOf_(row, idx) {
  if (!row) return "";
  if (idx < 0) return "";
  if (idx >= row.length) return "";
  return row[idx];
}

function headerRow_(grid) {
  var found = -1;
  var r;
  for (r = 0; r < grid.length; r++) {
    var row = grid[r];
    if (!row) continue;
    if (colOf_(row, "дата") < 0) continue;
    if (colOf_(row, "время") < 0) continue;
    if (colOf_(row, "имя") < 0) continue;
    found = r;
  }
  return found;
}

function dayOnly_(v) {
  var t = str_(v).trim();
  if (!/^\d{1,2}$/.test(t)) return 0;
  var n = Number(t);
  if (n < 1) return 0;
  if (n > 31) return 0;
  return n;
}

function monthOnly_(v) {
  var n = normName_(v);
  var i;
  for (i = 0; i < MONTH_NOM.length; i++) {
    if (n === MONTH_NOM[i]) return i + 1;
  }
  return 0;
}

function yearOnly_(v) {
  var m = /(\d{4})/.exec(str_(v));
  if (!m) return 0;
  var y = Number(m[1]);
  if (y < 2000) return 0;
  if (y > 2100) return 0;
  return y;
}

function bannerOf_(row) {
  var day = 0;
  var month = 0;
  var year = 0;
  var i;
  for (i = 0; i < row.length; i++) {
    if (!day) day = dayOnly_(row[i]);
    if (!month) month = monthOnly_(row[i]);
    if (!year) year = yearOnly_(row[i]);
  }
  if (!day) return null;
  if (!month) return null;
  if (!year) return null;
  return isoDate_(year, month, day);
}

function dateFromCell_(v, fallbackYear) {
  var s = str_(v).trim();
  var full = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (full) {
    var y = Number(full[3]);
    var mo = Number(full[2]);
    var d = Number(full[1]);
    if (y < 2000) return "";
    if (mo < 1) return "";
    if (mo > 12) return "";
    if (d < 1) return "";
    if (d > 31) return "";
    return isoDate_(y, mo, d);
  }
  var dm = parseDm_(s);
  if (!dm) return "";
  if (!fallbackYear) return "";
  return isoDate_(fallbackYear, dm.m, dm.d);
}

function visitTime_(v) {
  var t = str_(v).replace(/\s+/g, " ").trim();
  var m = /^(\d{1,2})[.:](\d{2})/.exec(t);
  if (!m) {
    if (t === "") return "";
    return clip_(t, 8);
  }
  var h = Number(m[1]);
  if (h > 23) return clip_(t, 8);
  return two_(h) + ":" + m[2];
}

function visitMin_(t) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return 9999;
  return Number(m[1]) * 60 + Number(m[2]);
}

function isCancelVisit_(timeRaw, status, name) {
  var blob = normName_(str_(timeRaw) + " " + str_(status) + " " + str_(name));
  if (blob.indexOf("отмена") !== -1) return true;
  return false;
}

function scanVisits_(grid, sheetYear) {
  var head = headerRow_(grid);
  if (head < 0) return { head: -1, mopCol: 0, rows: [] };
  var cols = grid[head];
  var cDate = colOf_(cols, "дата");
  var cTime = colOf_(cols, "время");
  var cName = colOf_(cols, "имя");
  var cFmt = colOf_(cols, "формат встречи");
  var cAddr = colOf_(cols, "адрес");
  var cMppt = colOf_(cols, "мппт");
  var cMop = colOf_(cols, "моп");
  var cSt = colOf_(cols, "статус");
  var banner = "";
  var rows = [];
  var r;
  for (r = head + 1; r < grid.length; r++) {
    var row = grid[r];
    if (!row) continue;
    var name = clip_(cellOf_(row, cName), 60);
    var timeRaw = cellOf_(row, cTime);
    var time = visitTime_(timeRaw);
    if (name === "") {
      if (clip_(timeRaw, 8) === "") {
        var ban = bannerOf_(row);
        if (ban) banner = ban;
      }
      continue;
    }
    var status = clip_(cellOf_(row, cSt), 40);
    var when = dateFromCell_(cellOf_(row, cDate), sheetYear);
    if (when === "") when = banner;
    var item = { t: time, name: name };
    var fmt = clip_(cellOf_(row, cFmt), 80);
    var addr = clip_(cellOf_(row, cAddr), 180);
    var mppt = clip_(cellOf_(row, cMppt), 40);
    var mop = clip_(cellOf_(row, cMop), 24);
    if (fmt !== "") item.fmt = fmt;
    if (addr !== "") item.addr = addr;
    if (mppt !== "") item.mppt = mppt;
    if (mop !== "") item.mop = mop;
    if (status !== "") item.st = status;
    rows.push({
      row: r + 1,
      when: when,
      time: time,
      name: name,
      cancelled: isCancelVisit_(timeRaw, status, name),
      item: item
    });
  }
  var mopCol = 0;
  if (cMop >= 0) mopCol = cMop + 1;
  return { head: head, mopCol: mopCol, rows: rows };
}

function parseVisits_(grid, sheetYear) {
  var scan = scanVisits_(grid, sheetYear);
  var byDay = {};
  if (scan.head < 0) return { byDay: byDay, grid: false, mopCol: 0 };
  var i;
  for (i = 0; i < scan.rows.length; i++) {
    var one = scan.rows[i];
    if (one.cancelled) continue;
    if (one.when === "") continue;
    if (!byDay[one.when]) byDay[one.when] = [];
    byDay[one.when].push(one.item);
  }
  var dk;
  for (dk in byDay) {
    if (!Object.prototype.hasOwnProperty.call(byDay, dk)) continue;
    byDay[dk].sort(function (a, b) { return visitMin_(a.t) - visitMin_(b.t); });
  }
  return { byDay: byDay, grid: true, mopCol: scan.mopCol };
}

function isAbbrHead_(s) {
  var n = normName_(s).replace(/\u0440+/g, "\u0440");
  if (n === "\u0430\u0431\u0440\u0435\u0432\u0438\u0430\u0442\u0443\u0440\u0430") return true;
  if (n === "\u0430\u0431\u0431\u0440\u0435\u0432\u0438\u0430\u0442\u0443\u0440\u0430") return true;
  return false;
}

function isDesignerSheet_(name) {
  var k = sheetKey_(name);
  if (k.indexOf("\u0432\u044b\u0435\u0437\u0434\u043d") < 0) return false;
  if (k.indexOf("\u0434\u0438\u0437\u0430\u0439\u043d\u0435\u0440") < 0) return false;
  return true;
}

function loadDesigners_(book) {
  var rows = bookRows_(book);
  var hits = [];
  var i;
  for (i = 0; i < rows.length; i++) {
    if (isDesignerSheet_(rows[i].name)) hits.push(rows[i]);
  }
  if (hits.length === 0) return { ok: false, list: [], note: "Лист «Выездные дизайнеры» не найден. Нового МОП выбрать нельзя." };
  if (hits.length > 1) return { ok: false, list: [], note: "Листов про выездных дизайнеров несколько. Нового МОП выбрать нельзя." };
  var grid = hits[0].ref.textGrid();
  var col = -1;
  var head = -1;
  var r;
  var c;
  for (r = 0; r < grid.length; r++) {
    var row = grid[r];
    if (!row) continue;
    for (c = 0; c < row.length; c++) {
      if (!isAbbrHead_(row[c])) continue;
      col = c;
      head = r;
    }
    if (col >= 0) break;
  }
  if (col < 0) return { ok: false, list: [], note: "На листе «" + hits[0].name + "» нет колонки аббревиатуры. Нового МОП выбрать нельзя." };
  var list = [];
  var seen = {};
  for (r = head + 1; r < grid.length; r++) {
    var v = "";
    if (grid[r]) v = grid[r][col];
    pushMop_(list, seen, v);
  }
  if (list.length === 0) return { ok: false, list: [], note: "Лист «" + hits[0].name + "» без аббревиатур. Нового МОП выбрать нельзя." };
  list.sort();
  var note = "";
  if (sheetKey_(hits[0].name) !== sheetKey_("Выездные дизайнеры")) {
    note = "Аббревиатуры МОП взяты с листа «" + hits[0].name + "».";
  }
  return { ok: true, list: list, note: note };
}

function pushMop_(into, seen, raw) {
  var t = clip_(raw, 24);
  if (t === "") return;
  if (normName_(t) === "моп") return;
  var k = normName_(t);
  if (seen[k]) return;
  seen[k] = true;
  into.push(t);
}

function mopsFromColumn_(meta) {
  var into = [];
  var seen = {};
  if (!meta) return into;
  var rules = meta.rules;
  if (!rules) rules = [];
  var i;
  var j;
  for (i = 0; i < rules.length; i++) {
    var row = rules[i];
    if (!row) continue;
    for (j = 0; j < row.length; j++) {
      var rule = row[j];
      if (!rule) continue;
      var type = "";
      var args = [];
      try { type = rule.getCriteriaType(); } catch (e1) { type = ""; }
      try { args = rule.getCriteriaValues(); } catch (e2) { args = []; }
      if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) {
        var list = args[0];
        var n;
        if (!list) continue;
        for (n = 0; n < list.length; n++) pushMop_(into, seen, list[n]);
      }
      if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) {
        var rg = args[0];
        var vals = [];
        try { vals = rg.getDisplayValues(); } catch (e3) { vals = []; }
        var a;
        var b;
        for (a = 0; a < vals.length; a++) {
          if (!vals[a]) continue;
          for (b = 0; b < vals[a].length; b++) pushMop_(into, seen, vals[a][b]);
        }
      }
    }
  }
  if (into.length > 0) {
    into.sort();
    return into;
  }
  var values = meta.v;
  if (!values) values = [];
  for (i = 0; i < values.length; i++) {
    if (!values[i]) continue;
    pushMop_(into, seen, values[i][0]);
  }
  into.sort();
  return into;
}

function loadVisitsMonth_(id, year, month) {
  var key = "tc_v_" + id + "_" + year + "_" + month;
  var cached = cacheGet_(key);
  if (cached !== "") {
    try { return JSON.parse(cached); } catch (e0) {}
  }
  var book = extBook_(id);
  var pick = pickMonthSheets_(bookRows_(book), year, month);
  var expect = pick.expected;
  var designers = loadDesigners_(book);
  var parsed;
  var ttl = 30;
  var notes = pick.notes.slice();
  if (designers.note !== "") notes.push(designers.note);
  if (!pick.ref) parsed = { ok: false, title: expect, at: "", byDay: {}, notes: notes, mops: designers.list, mopCol: 0, ambiguous: pick.ambiguous };
  else {
    var got = parseVisits_(pick.ref.textGrid(), year);
    if (got.grid) {
      if (got.mopCol !== 37) notes.push("На листе «" + pick.used + "» колонка «МОП» не в AK. Запись выключена.");
    }
    var mops = [];
    if (got.mopCol === 37) mops = designers.list;
    parsed = { ok: true, title: pick.used, at: nowStamp_(), byDay: got.byDay, grid: got.grid, mops: mops, mopCol: got.mopCol, notes: notes };
    if (got.grid) ttl = 120;
  }
  cachePut_(key, JSON.stringify(parsed), ttl);
  return parsed;
}

function visitsFor_(c, from, to) {
  var id = propOf_(c.props, "SLOTS_SS_ID");
  if (id === "") id = SLOTS_SS_DEFAULT;
  var dates = datesOf_(from, to);
  var months = monthsOf_(dates);
  var byDay = {};
  var sheets = [];
  var missing = [];
  var missingMonths = [];
  var lists = {};
  var notes = [];
  var seenNote = {};
  var ats = [];
  var i;
  for (i = 0; i < months.length; i++) {
    var p = loadVisitsMonth_(id, months[i].y, months[i].m);
    if (p.notes) {
      var ni;
      for (ni = 0; ni < p.notes.length; ni++) {
        if (seenNote[p.notes[ni]]) continue;
        seenNote[p.notes[ni]] = true;
        notes.push(p.notes[ni]);
      }
    }
    if (!p.ok) {
      missing.push(p.title);
      missingMonths.push(months[i].key);
    } else {
      sheets.push(p.title);
      if (p.at) ats.push(p.at);
      if (p.mopCol === 37) lists[months[i].key] = p.mops;
      var dkey;
      for (dkey in p.byDay) {
        if (!Object.prototype.hasOwnProperty.call(p.byDay, dkey)) continue;
        byDay[dkey] = p.byDay[dkey];
      }
    }
  }
  if (sheets.length === 0) {
    var err = "no_sheet";
    var ei;
    for (ei = 0; ei < notes.length; ei++) {
      if (notes[ei].indexOf("Несколько листов") === 0) err = "ambiguous";
    }
    return { ok: false, error: err, sheets: [], missing: missing, missingMonths: missingMonths, notes: notes, lists: {}, byDay: {}, at: "" };
  }
  var out = {};
  for (i = 0; i < dates.length; i++) {
    if (byDay[dates[i]]) out[dates[i]] = byDay[dates[i]];
  }
  var at = "";
  for (i = 0; i < ats.length; i++) {
    if (at === "") at = ats[i];
    else if (ats[i] < at) at = ats[i];
  }
  return { ok: true, sheets: sheets, missing: missing, missingMonths: missingMonths, notes: notes, lists: lists, byDay: out, at: at };
}

function safeVisits_(c, from, to) {
  try {
    return visitsFor_(c, from, to);
  } catch (e) {
    Logger.log("visits read " + errorText_(e));
    return { ok: false, error: "read", sheets: [], missing: [], byDay: {}, at: "" };
  }
}

/* Месяц берётся из даты на экране. 1 января читается лист «Январь Слоты 2027»,
   декабрь остаётся своим листом. Триггер на 1–2 число не ставится: он не создаёт
   лист и не должен ничего писать в таблицу КЦ. Если нового листа нет, дни этого
   месяца помечаются отдельно, а уже открытый месяц не ломается. */

function readVisitGrid_(sh) {
  var rows = sh.getLastRow();
  var cols = sh.getMaxColumns();
  if (rows > EXT_VISIT_ROWS) rows = EXT_VISIT_ROWS;
  if (cols > EXT_VISIT_COLS) cols = EXT_VISIT_COLS;
  if (rows < 1) rows = 1;
  if (cols < 1) cols = 1;
  return sh.getRange(1, 1, rows, cols).getDisplayValues();
}

function sheetByMonth_(ss, year, month) {
  return pickMonthSheets_(ssRows_(ss), year, month);
}

function canonMop_(list, raw) {
  var want = normName_(raw);
  var i;
  for (i = 0; i < list.length; i++) {
    if (normName_(list[i]) === want) return list[i];
  }
  return "";
}

function ruleList_(rule) {
  if (!rule) return [];
  var type = "";
  var args = [];
  try { type = rule.getCriteriaType(); } catch (e1) { type = ""; }
  try { args = rule.getCriteriaValues(); } catch (e2) { args = []; }
  var out = [];
  var seen = {};
  if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) {
    var list = args[0];
    var n;
    if (list) {
      for (n = 0; n < list.length; n++) pushMop_(out, seen, list[n]);
    }
  }
  if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) {
    var rg = args[0];
    var vals = [];
    try { vals = rg.getDisplayValues(); } catch (e3) { vals = []; }
    var a;
    var b;
    for (a = 0; a < vals.length; a++) {
      if (!vals[a]) continue;
      for (b = 0; b < vals[a].length; b++) pushMop_(out, seen, vals[a][b]);
    }
  }
  return out;
}

function handleSetMop_(c, body) {
  if (c.sec !== "k") return fail_("no_rights");
  if (c.u.role !== "owner") {
    if (c.u.role !== "admin") return fail_("no_rights");
  }
  var date = str_(body.date);
  if (!isDate_(date)) return fail_("bad_date");
  var time = str_(body.time);
  if (!/^\d{2}:\d{2}$/.test(time)) return fail_("bad_time");
  var name = clip_(body.name, 60);
  if (name === "") return fail_("bad_name");
  var mopRaw = clip_(body.mop, 24);
  if (mopRaw === "") return fail_("bad_mop");
  if (mopRaw.charAt(0) === "=") return fail_("bad_mop");
  var year = Number(date.slice(0, 4));
  var month = Number(date.slice(5, 7));
  var id = propOf_(c.props, "SLOTS_SS_ID");
  if (id === "") id = SLOTS_SS_DEFAULT;
  var pick = null;
  try { pick = sheetByMonth_(SpreadsheetApp.openById(id), year, month); } catch (eOpen) { pick = null; }
  if (!pick) return fail_("no_sheet");
  if (pick.ambiguous) return fail_("ambiguous");
  if (!pick.ref) return fail_("no_sheet");
  var sh = pick.ref;
  var scan = scanVisits_(readVisitGrid_(sh), year);
  if (scan.mopCol !== 37) return fail_("mop_col");
  var hits = [];
  var i;
  for (i = 0; i < scan.rows.length; i++) {
    var one = scan.rows[i];
    if (one.cancelled) continue;
    if (one.when !== date) continue;
    if (one.time !== time) continue;
    if (one.name !== name) continue;
    hits.push(one);
  }
  if (hits.length === 0) return fail_("not_found");
  if (hits.length > 1) return fail_("ambiguous");
  var cell = sh.getRange(hits[0].row, 37);
  var shown = cell.getDisplayValues();
  var current = "";
  if (shown) {
    if (shown[0]) current = clip_(shown[0][0], 24);
  }
  var designers = { ok: false, list: [], note: "" };
  try { designers = loadDesigners_(extBook_(id)); } catch (eDes) { designers = { ok: false, list: [], note: "" }; }
  var allowed = designers.list;
  if (!allowed) allowed = [];
  var canon = canonMop_(allowed, mopRaw);
  if (canon === "") {
    if (normName_(mopRaw) === normName_(current)) {
      if (current !== "") canon = current;
    }
  }
  if (canon === "") return fail_("bad_mop");
  var rule = [];
  try { rule = ruleList_(cell.getDataValidation()); } catch (eRule) { rule = []; }
  var outside = false;
  if (rule.length > 0) {
    if (canonMop_(rule, canon) === "") outside = true;
  }
  if (canon !== current) {
    cell.setValue(canon);
    log_(c.u.name, "изменил МОП", name, date, current, canon, "k");
  }
  cacheDrop_("tc_v_" + id + "_" + year + "_" + month);
  cacheDrop_("tc_mt_" + id + "_" + year + "_" + month);
  var res = { ok: true, mop: canon };
  if (outside) res.validation = true;
  return attachSync_(c, body, res);
}


/* ---------- sync ---------- */

function handleSync_(c, body) {
  var today = c.today;
  var from = isDate_(body.from) ? body.from : addDays_(today, -1);
  var to = isDate_(body.to) ? body.to : addDays_(today, 5);
  if (to < from) {
    var tmp = from;
    from = to;
    to = tmp;
  }
  if (daysBetween_(from, to) > MAX_RANGE_DAYS) to = addDays_(from, MAX_RANGE_DAYS);

  var entries = loadEntries_(c.sec, c);
  var outE = [];
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i];
    if (e.deleted !== "") continue;
    if (e.d < from) continue;
    if (e.d > to) continue;
    if (!canSeeEntry_(c, e.pid, e.d)) continue;
    outE.push({ id: e.id, p: e.pid, d: e.d, f: e.f, t: e.t, c: e.c, u: e.updated });
  }

  var outP = [];
  for (var j = 0; j < c.people.length; j++) {
    var p = c.people[j];
    var show = false;
    if (p.id === c.u.id) show = true;
    else if (c.P.seeAll) {
      if (hasSec_(p, c.sec)) {
        if (p.active) show = true;
        else if (c.P.archive) show = true;
      }
    }
    if (show) outP.push({ id: p.id, name: p.name, role: p.role, ci: p.ci, deleted: !p.active });
  }

  var res = {
    ok: true,
    today: today,
    nowMin: nowMin_(),
    me: { id: c.u.id, name: c.u.name, role: c.u.role, perms: c.P },
    people: outP,
    entries: outE,
    manage: manageList_(c),
    dayStart: DAY_START,
    dayEnd: DAY_END,
    sec: c.sec,
    secs: secList_(c.u)
  };
  if (c.P.seeAll) res.viewHidden = loadViewHidden_(c);
  if (c.P.owner) res.settings = settings_(c);
  if (c.sec === "k") {
    if (c.u.role === "owner") {
      res.slots = safeSlots_(c, from, to);
      res.visits = safeVisits_(c, from, to);
    } else if (c.u.role === "admin") {
      res.slots = safeSlots_(c, from, to);
      res.visits = safeVisits_(c, from, to);
    }
  }
  if (c.sec === "k") {
    if (c.P.seeAll) {
      try {
        res.dayOff = dayOffFor_(c, from, to);
      } catch (eOff) {
        Logger.log("mpp read " + errorText_(eOff));
        res.dayOff = {};
      }
    }
  }
  if (c.sec === "k") {
    var showMeet = false;
    if (c.u.role === "manager") showMeet = true;
    else if (bindByPerson_(c.u.id)) showMeet = true;
    if (showMeet) res.meetings = safeMeetings_(c);
  }
  if (c.P.owner) {
    res.mops = designerPairs_(c.props);
    res.meetStatuses = statusPayload_(true);
  } else if (c.u.role === "admin") {
    res.meetStatuses = statusPayload_(true);
  }
  return res;
}

function viewKey_(c) {
  return "V_" + c.u.id + "_" + c.sec;
}

function loadViewHidden_(c) {
  var raw = c.props.getProperty(viewKey_(c));
  if (!raw) return [];
  try {
    var a = JSON.parse(raw);
    if (Object.prototype.toString.call(a) !== "[object Array]") return [];
    var out = [];
    var seen = {};
    for (var i = 0; i < a.length; i++) {
      var id = str_(a[i]);
      if (!c.byId[id]) continue;
      if (seen[id]) continue;
      seen[id] = true;
      out.push(id);
    }
    return out;
  } catch (e) {
    return [];
  }
}

function handleSaveView_(c, body) {
  if (!c.P.seeAll) return fail_("no_rights");
  var raw = body.hidden;
  if (raw === undefined) raw = [];
  if (raw === null) raw = [];
  if (Object.prototype.toString.call(raw) !== "[object Array]") return fail_("bad_view");
  var out = [];
  var seen = {};
  var max = raw.length;
  if (max > 200) max = 200;
  for (var i = 0; i < max; i++) {
    var id = str_(raw[i]);
    if (!c.byId[id]) continue;
    if (seen[id]) continue;
    seen[id] = true;
    out.push(id);
  }
  c.props.setProperty(viewKey_(c), JSON.stringify(out));
  return { ok: true, hidden: out };
}

function chatMap_(props) {
  var raw = props.getProperty("TG_CHATS");
  if (!raw) return {};
  try { return JSON.parse(raw); } catch (e) { return {}; }
}

function tgStatus_(c, chats, p) {
  if (p.tg === "") return "none";
  if (chats[p.tg]) return "ok";
  return "wait";
}

function manageList_(c) {
  var out = [];
  var chats = chatMap_(c.props);
  var binds = [];
  if (c.P.owner) binds = loadBinds_();
  for (var i = 0; i < c.people.length; i++) {
    var p = c.people[i];
    if (!p.active) continue;
    if (c.P.owner) {
      var b = null;
      var bi;
      for (bi = 0; bi < binds.length; bi++) {
        if (binds[bi].person === p.id) b = binds[bi];
      }
      out.push({
        id: p.id, name: p.name, role: p.role,
        seeAll: p.seeAll, editAll: p.editAll, archive: p.archive, addMgr: p.addMgr,
        tg: p.tg, tgStatus: tgStatus_(c, chats, p), summary: p.summary, ci: p.ci, sec: p.sec,
        mop: b ? b.code : "", mopName: b ? b.name : ""
      });
    } else if (c.P.addMgr) {
      if (p.role === "manager") {
        if (p.by === c.u.id) out.push({ id: p.id, name: p.name, role: p.role, ci: p.ci, sec: p.sec });
      }
    }
  }
  return out;
}

function settings_(c) {
  var time = c.props.getProperty("SUMMARY_TIME");
  if (!time) time = "09:00";
  return { time: time, botName: BOT_NAME, botReady: !!c.props.getProperty("BOT_TOKEN") };
}

/* ---------- записи: сохранить / удалить ---------- */

function handleSave_(c, body) {
  var inp = body.entry;
  if (!inp) return fail_("bad_entry");
  if (c.secDenied) return fail_("no_rights");
  var entries = loadEntries_(c.sec, c);
  var existing = null;
  if (inp.id) {
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].id === String(inp.id)) existing = entries[i];
    }
    if (!existing) return fail_("not_found");
    if (existing.deleted !== "") return fail_("not_found");
  }
  var pid = existing ? existing.pid : String(inp.person);
  var target = c.byId[pid];
  if (!target) return fail_("bad_person");
  if (!hasSec_(target, c.sec)) return fail_("bad_person");
  if (!isDate_(inp.date)) return fail_("bad_date");
  var d = inp.date;
  if (daysBetween_(c.today, d) > 400) return fail_("bad_date");
  if (daysBetween_(c.today, d) < -3700) return fail_("bad_date");
  var f = toMin_(inp.from);
  var t = toMin_(inp.to);
  if (f < DAY_START) return fail_("bad_time");
  if (t > DAY_END) return fail_("bad_time");
  if (t <= f) return fail_("bad_time");
  if (f % STEP !== 0) return fail_("bad_time");
  if (t % STEP !== 0) return fail_("bad_time");
  var text = cleanText_(inp.text, 200);

  if (existing) {
    if (!canEdit_(c, target, existing.d)) return fail_("no_rights");
  }
  if (!canEdit_(c, target, d)) return fail_("no_rights");

  for (var k = 0; k < entries.length; k++) {
    var o = entries[k];
    if (o.deleted !== "") continue;
    if (o.pid !== pid) continue;
    if (o.d !== d) continue;
    if (existing) {
      if (o.id === existing.id) continue;
    }
    var of = toMin_(o.f);
    var ot = toMin_(o.t);
    if (f < ot) {
      if (of < t) return { ok: false, error: "overlap", with: describe_(o) };
    }
  }

  var stamp = nowStr_();
  if (existing) {
    var was = existing.d + " " + describe_(existing);
    existing.d = d;
    existing.f = fmtMin_(f);
    existing.t = fmtMin_(t);
    existing.c = text;
    existing.updated = stamp;
    existing.by = c.u.id;
    saveEntry_(existing, c.sec);
    log_(c.u.name, "изменил запись", target.name, d, was, d + " " + describe_(existing), secName_(c.sec));
    return attachSync_(c, body, { ok: true, entry: { id: existing.id, p: pid, d: d, f: existing.f, t: existing.t, c: text, u: stamp } });
  }
  var fresh = {
    row: 0, id: newId_("e"), pid: pid, pname: target.name, d: d,
    f: fmtMin_(f), t: fmtMin_(t), c: text,
    created: stamp, updated: stamp, deleted: "", by: c.u.id
  };
  var sh = entriesSheet_(c.sec, true);
  var row = sh.getLastRow() + 1;
  if (row < 2) row = 2;
  fresh.row = row;
  saveEntry_(fresh, c.sec);
  entries.push(fresh);
  log_(c.u.name, "добавил запись", target.name, d, "", describe_(fresh), secName_(c.sec));
  return attachSync_(c, body, { ok: true, entry: { id: fresh.id, p: pid, d: d, f: fresh.f, t: fresh.t, c: text, u: stamp } });
}

function handleRemove_(c, body) {
  if (c.secDenied) return fail_("no_rights");
  var entries = loadEntries_(c.sec, c);
  var e = null;
  for (var i = 0; i < entries.length; i++) {
    if (entries[i].id === String(body.id)) e = entries[i];
  }
  if (!e) return fail_("not_found");
  if (e.deleted !== "") return { ok: true };
  var target = c.byId[e.pid];
  if (!canEdit_(c, target, e.d)) return fail_("no_rights");
  e.deleted = nowStr_();
  e.updated = e.deleted;
  e.by = c.u.id;
  saveEntry_(e, c.sec);
  log_(c.u.name, "удалил запись", target.name, e.d, describe_(e), "", secName_(c.sec));
  return attachSync_(c, body, { ok: true });
}

function handleJournal_(c, body) {
  if (!c.P.archive) return fail_("no_rights");
  var limit = Number(body.limit);
  if (!limit) limit = 150;
  if (limit > 400) limit = 400;
  var sh = ss_().getSheetByName(SH_LOG);
  var last = sh.getLastRow();
  var out = [];
  if (last >= 2) {
    var start = last - limit + 1;
    if (start < 2) start = 2;
    var rows = sh.getRange(start, 1, last - start + 1, H_LOG.length).getValues();
    for (var i = rows.length - 1; i >= 0; i--) {
      var r = rows[i];
      var rs = str_(r[7]);
      if (rs === "Кухни") {
        if (!hasSec_(c.u, "k")) continue;
      }
      if (rs === "Ремонт") {
        if (!hasSec_(c.u, "r")) continue;
      }
      out.push({ t: str_(r[0]), who: str_(r[1]), act: str_(r[2]), whom: str_(r[3]), d: cellDate_(r[4]), was: str_(r[5]), now: str_(r[6]), sec: rs });
    }
  }
  return { ok: true, rows: out };
}

/* ---------- люди: управление ---------- */

function cleanName_(s) {
  return cleanText_(s, 40);
}

function normTg_(s) {
  var t = str_(s).trim().toLowerCase();
  t = t.replace(/^https?:\/\/t\.me\//, "");
  t = t.replace(/^https?:\/\/telegram\.me\//, "");
  t = t.replace(/^@/, "");
  return t;
}

function validTg_(t) {
  if (t === "") return true;
  return /^[a-z0-9_]{4,32}$/.test(t);
}

function handleAddPerson_(c, body) {
  var role = String(body.role);
  if (c.P.owner) {
    if (role !== "admin") {
      if (role !== "manager") return fail_("bad_role");
    }
  } else {
    if (!c.P.addMgr) return fail_("no_rights");
    if (role !== "manager") return fail_("no_rights");
  }
  var name = cleanName_(body.name);
  if (name === "") return fail_("bad_name");
  var psec = "k";
  if (c.P.owner) {
    psec = validSec_(body.sec, "k");
  } else {
    var mine = userSecs_(c.u);
    psec = validSec_(body.sec, mine.length === 1 ? mine[0] : c.sec);
    for (var si = 0; si < psec.length; si++) {
      if (!hasSec_(c.u, psec.charAt(si))) return fail_("no_rights");
    }
  }
  var tg = "";
  if (c.P.owner) {
    tg = normTg_(body.telegram);
    if (!validTg_(tg)) return fail_("bad_telegram");
  }
  var sh = ss_().getSheetByName(SH_PEOPLE);
  var row = sh.getLastRow() + 1;
  if (row < 2) row = 2;
  var p = {
    row: row, ci: row - 2, id: newId_("p"), name: name, role: role,
    seeAll: role === "admin", editAll: false, archive: false, addMgr: false,
    tg: tg, summary: false, active: true, created: nowStr_(), by: c.u.id, sec: psec
  };
  savePerson_(p);
  var key = newKey_();
  c.props.setProperty("K_" + p.id, key);
  log_(c.u.name, "добавил человека", name, "", "", role === "admin" ? "админ" : "менеджер", secLabel_(psec));
  return { ok: true, id: p.id, key: key };
}

function permsText_(p) {
  var a = [];
  if (p.seeAll) a.push("видит всех");
  if (p.editAll) a.push("редактирует всех");
  if (p.archive) a.push("архив и журнал");
  if (p.addMgr) a.push("добавляет менеджеров");
  if (a.length === 0) return "без прав";
  return a.join(", ");
}

function roleText_(p) {
  if (p.role === "owner") return "владелец";
  if (p.role === "admin") return "админ";
  return "менеджер";
}

function handleUpdatePerson_(c, body) {
  if (!c.P.owner) return fail_("no_rights");
  var p = c.byId[String(body.id)];
  if (!p) return fail_("bad_person");
  if (!p.active) return fail_("bad_person");
  var mopPlan = null;
  if (body.mop !== undefined) {
    mopPlan = lookupMop_(c.props, body.mop);
    if (mopPlan.error) return fail_(mopPlan.error);
  }
  var before = p.name + ", " + roleText_(p) + ", " + permsText_(p) + ", tg: " + (p.tg === "" ? "—" : "@" + p.tg) + ", сводка: " + (p.summary ? "да" : "нет") + ", секция: " + secLabel_(p.sec);

  if (body.name !== undefined) {
    var name = cleanName_(body.name);
    if (name === "") return fail_("bad_name");
    p.name = name;
  }
  if (body.telegram !== undefined) {
    var tg = normTg_(body.telegram);
    if (!validTg_(tg)) return fail_("bad_telegram");
    p.tg = tg;
  }
  if (body.summary !== undefined) p.summary = body.summary === true;
  if (p.role !== "owner") {
    if (body.sec !== undefined) {
      var ns = validSec_(body.sec, "");
      if (ns === "") return fail_("bad_section");
      p.sec = ns;
    }
    if (body.role !== undefined) {
      var role = String(body.role);
      if (role !== "admin") {
        if (role !== "manager") return fail_("bad_role");
      }
      p.role = role;
    }
    if (body.perms) {
      p.seeAll = body.perms.seeAll === true;
      p.editAll = body.perms.editAll === true;
      p.archive = body.perms.archive === true;
      p.addMgr = body.perms.addMgr === true;
      if (p.editAll) p.seeAll = true;
    }
    if (p.role === "manager") {
      p.seeAll = false;
      p.editAll = false;
      p.archive = false;
      p.addMgr = false;
      p.summary = false;
    }
  }
  savePerson_(p);
  var after = p.name + ", " + roleText_(p) + ", " + permsText_(p) + ", tg: " + (p.tg === "" ? "—" : "@" + p.tg) + ", сводка: " + (p.summary ? "да" : "нет") + ", секция: " + secLabel_(p.sec);
  if (after !== before) log_(c.u.name, "изменил человека", p.name, "", before, after, secLabel_(p.sec));
  if (mopPlan) writePersonMop_(c, p, mopPlan);
  return { ok: true };
}

function handleRemovePerson_(c, body) {
  if (!c.P.owner) return fail_("no_rights");
  var p = c.byId[String(body.id)];
  if (!p) return fail_("bad_person");
  if (p.role === "owner") return fail_("bad_person");
  if (!p.active) return { ok: true };
  p.active = false;
  p.summary = false;
  savePerson_(p);
  c.props.deleteProperty("K_" + p.id);
  log_(c.u.name, "удалил человека", p.name, "", roleText_(p), "", secLabel_(p.sec));
  return { ok: true };
}

function handleReissue_(c, body) {
  if (!c.P.owner) return fail_("no_rights");
  var p = c.byId[String(body.id)];
  if (!p) return fail_("bad_person");
  if (!p.active) return fail_("bad_person");
  var key = newKey_();
  c.props.setProperty("K_" + p.id, key);
  log_(c.u.name, "перевыпустил ссылку", p.name, "", "", "", secLabel_(p.sec));
  return { ok: true, key: key };
}

function handleGetLink_(c, body) {
  var p = c.byId[String(body.id)];
  if (!p) return fail_("bad_person");
  if (!p.active) return fail_("bad_person");
  var allowed = false;
  if (c.P.owner) allowed = true;
  else if (c.P.addMgr) {
    if (p.role === "manager") {
      if (p.by === c.u.id) allowed = true;
    }
  }
  if (!allowed) return fail_("no_rights");
  var key = c.props.getProperty("K_" + p.id);
  if (!key) return fail_("bad_person");
  return { ok: true, key: key };
}

/* ---------- настройки и Telegram ---------- */

function handleSaveSettings_(c, body) {
  if (!c.P.owner) return fail_("no_rights");
  var m = toMin_(str_(body.time));
  if (m < 0) return fail_("bad_time");
  if (m % 5 !== 0) return fail_("bad_time");
  c.props.setProperty("SUMMARY_TIME", fmtMin_(m));
  installTriggers_();
  log_(c.u.name, "изменил время сводки", "", "", "", fmtMin_(m));
  return { ok: true };
}

function handleTgRefresh_(c, body) {
  if (!c.P.owner) return fail_("no_rights");
  if (!c.props.getProperty("BOT_TOKEN")) return fail_("no_token");
  var r = pollTelegram_();
  return { ok: r.ok, error: r.ok ? undefined : "tg_error" };
}

function handleSummaryNow_(c, body) {
  if (!c.P.owner) return fail_("no_rights");
  if (!c.props.getProperty("BOT_TOKEN")) return fail_("no_token");
  var r = sendSummaryCore_();
  return { ok: true, sent: r.sent, noChat: r.noChat, failed: r.failed };
}

function tgCall_(method, payload) {
  var token = PropertiesService.getScriptProperties().getProperty("BOT_TOKEN");
  if (!token) return { ok: false, description: "no_token" };
  try {
    var res = UrlFetchApp.fetch("https://api.telegram.org/bot" + token + "/" + method, {
      method: "post",
      payload: payload,
      muteHttpExceptions: true
    });
    return JSON.parse(res.getContentText());
  } catch (e) {
    return { ok: false, description: "network" };
  }
}

function pollTelegram_() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty("BOT_TOKEN")) return { ok: false };
  var offset = Number(props.getProperty("TG_OFFSET"));
  if (!offset) offset = 0;
  var map = chatMap_(props);
  var found = [];
  var okAll = true;
  for (var round = 0; round < 5; round++) {
    var r = tgCall_("getUpdates", { offset: offset, limit: 100, timeout: 0 });
    if (!r.ok) {
      okAll = false;
      break;
    }
    var list = r.result;
    if (!list) break;
    if (list.length === 0) break;
    for (var i = 0; i < list.length; i++) {
      var up = list[i];
      if (up.update_id >= offset) offset = up.update_id + 1;
      var msg = up.message;
      if (!msg) continue;
      if (!msg.chat) continue;
      if (msg.chat.type !== "private") continue;
      if (!msg.from) continue;
      if (msg.from.username) {
        var uname = String(msg.from.username).toLowerCase();
        if (map[uname] !== String(msg.chat.id)) {
          map[uname] = String(msg.chat.id);
          found.push(uname);
        }
      }
      var text = "";
      if (msg.text) text = str_(msg.text);
      try { routeTg_(props, msg, text); } catch (eTg) { Logger.log("tg route " + errorText_(eTg)); }
    }
    if (list.length < 100) break;
  }
  props.setProperty("TG_OFFSET", String(offset));
  props.setProperty("TG_CHATS", JSON.stringify(map));
  props.setProperty("TG_LAST", String(now_().getTime()));
  if (found.length > 0) {
    var people = loadPeople_();
    for (var k = 0; k < people.length; k++) {
      var p = people[k];
      if (!p.active) continue;
      if (p.tg === "") continue;
      if (found.indexOf(p.tg) !== -1) {
        tgCall_("sendMessage", { chat_id: map[p.tg], text: "Готово, вы подключены к календарю занятости. Сводка будет приходить сюда, когда владелец включит её для вас." });
      }
    }
    var seenCode = {};
    for (var d = 0; d < people.length; d++) {
      if (!people[d].active) continue;
      if (people[d].tg === "") continue;
      if (found.indexOf(people[d].tg) === -1) continue;
      var mb = bindByPerson_(people[d].id);
      if (!mb) continue;
      if (seenCode[normName_(mb.code)]) continue;
      seenCode[normName_(mb.code)] = true;
      try { deliverPending_(mb.code); } catch (eDel) { Logger.log("deliver " + errorText_(eDel)); }
    }
  }
  return { ok: okAll };
}

function collectTelegram() {
  pollTelegram_();
}

function weekdayShort_(ds) {
  return ["вс", "пн", "вт", "ср", "чт", "пт", "сб"][utcOf_(ds, 0).getUTCDay()];
}

function monthGen_(ds) {
  return ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"][Number(ds.slice(5, 7)) - 1];
}

function summaryDay_() {
  return addDays_(today_(), 1);
}

function summaryHead_(d) {
  return "Завтра, " + weekdayShort_(d) + " " + two_(Number(d.slice(8, 10))) + "." + two_(Number(d.slice(5, 7)));
}

function isFullDay_(e) {
  if (e.f !== "09:00") return false;
  if (e.t !== "20:00") return false;
  return true;
}

function summaryLines_(people, entries, day, sec) {
  var lines = [];
  var count = 0;
  for (var i = 0; i < people.length; i++) {
    var p = people[i];
    if (!p.active) continue;
    if (p.role !== "manager") continue;
    if (!hasSec_(p, sec)) continue;
    count++;
    var mine = [];
    for (var j = 0; j < entries.length; j++) {
      var e = entries[j];
      if (e.deleted !== "") continue;
      if (e.pid !== p.id) continue;
      if (e.d !== day) continue;
      mine.push(e);
    }
    mine.sort(function (a, b) { return toMin_(a.f) - toMin_(b.f); });
    lines.push("");
    if (mine.length === 0) {
      lines.push(p.name + " — свободен весь день");
      continue;
    }
    if (mine.length === 1) {
      if (isFullDay_(mine[0])) {
        var cmt = mine[0].c.toLowerCase();
        if (cmt === "выходной") {
          lines.push(p.name + " — выходной");
          continue;
        }
        if (cmt === "свободен") {
          lines.push(p.name + " — свободен весь день");
          continue;
        }
      }
    }
    lines.push(p.name);
    for (var n = 0; n < mine.length; n++) {
      lines.push(mine[n].f + "–" + mine[n].t + (mine[n].c === "" ? "" : " " + mine[n].c));
    }
  }
  return { lines: lines, count: count };
}

// entriesBy: { k: [...], r: [...] }; secs: какие секции показать получателю.
// Дата сводки — завтра относительно момента отправки. Секция попадает в сводку,
// если в ней есть менеджеры. Заголовки секций — когда секций больше одной.
function summaryText_(people, entriesBy, day, secs) {
  var out = [];
  out.push(summaryHead_(day));
  var blocks = [];
  for (var i = 0; i < secs.length; i++) {
    var b = summaryLines_(people, entriesBy[secs[i]], day, secs[i]);
    if (b.count > 0) blocks.push({ sec: secs[i], lines: b.lines });
  }
  if (blocks.length === 0) {
    out.push("", "Менеджеров пока нет.");
    return out.join("\n");
  }
  for (var k = 0; k < blocks.length; k++) {
    if (blocks.length > 1) {
      out.push("");
      out.push(secName_(blocks[k].sec).toUpperCase());
    }
    for (var n = 0; n < blocks[k].lines.length; n++) out.push(blocks[k].lines[n]);
  }
  return out.join("\n");
}

function splitText_(text, max) {
  if (text.length <= max) return [text];
  var parts = [];
  var cur = "";
  var blocks = text.split("\n\n");
  for (var i = 0; i < blocks.length; i++) {
    var next = cur === "" ? blocks[i] : cur + "\n\n" + blocks[i];
    if (next.length > max) {
      if (cur !== "") parts.push(cur);
      cur = blocks[i].slice(0, max);
    } else {
      cur = next;
    }
  }
  if (cur !== "") parts.push(cur);
  return parts;
}

function sendSummaryCore_() {
  var props = PropertiesService.getScriptProperties();
  pollTelegram_();
  var map = chatMap_(props);
  var people = loadPeople_();
  var entriesBy = { k: loadEntries_("k"), r: loadEntries_("r") };
  var sent = 0;
  var noChat = 0;
  var failed = 0;
  for (var i = 0; i < people.length; i++) {
    var p = people[i];
    if (!p.active) continue;
    if (!p.summary) continue;
    if (p.role === "manager") continue;
    var chat = p.tg === "" ? "" : map[p.tg];
    if (!chat) {
      noChat++;
      continue;
    }
    var text = summaryText_(people, entriesBy, summaryDay_(), userSecs_(p));
    var parts = splitText_(text, 3800);
    var ok = true;
    for (var k = 0; k < parts.length; k++) {
      var r = tgCall_("sendMessage", { chat_id: chat, text: parts[k] });
      if (!r.ok) ok = false;
    }
    if (ok) sent++;
    else failed++;
  }
  return { sent: sent, noChat: noChat, failed: failed };
}

function sendDailySummary() {
  sendSummaryCore_();
}

/* ---------- триггеры ---------- */

function installTriggers_() {
  var props = PropertiesService.getScriptProperties();
  var time = props.getProperty("SUMMARY_TIME");
  if (!time) time = "09:00";
  var mins = toMin_(time);
  var mskNoon = new Date(utcOf_(today_(), 0).getTime() + (mins - 180) * 60000);
  var h = Number(Utilities.formatDate(mskNoon, Session.getScriptTimeZone(), "H"));
  var mi = Number(Utilities.formatDate(mskNoon, Session.getScriptTimeZone(), "m"));
  var all = ScriptApp.getProjectTriggers();
  for (var i = 0; i < all.length; i++) {
    var fn = all[i].getHandlerFunction();
    if (fn === "sendDailySummary") ScriptApp.deleteTrigger(all[i]);
    if (fn === "collectTelegram") ScriptApp.deleteTrigger(all[i]);
    if (fn === "checkMeasureAssign") ScriptApp.deleteTrigger(all[i]);
  }
  ScriptApp.newTrigger("sendDailySummary").timeBased().everyDays(1).atHour(h).nearMinute(mi).create();
  ScriptApp.newTrigger("collectTelegram").timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger("checkMeasureAssign").timeBased().everyMinutes(5).create();
}

/* ---------- встречи менеджера: читаем КЦ, пишем только свою книгу ---------- */
/* Назначение — это смена пустой ячейки МОП на код. Смена кода на другой код
   уведомление не шлёт: встреча просто переходит к новому менеджеру.
   Первая проверка запоминает текущие коды и никому не пишет.
   Повторная проверка то же состояние второй раз не отправляет. */

function slotsId_(props) {
  var id = propOf_(props, "SLOTS_SS_ID");
  if (id === "") id = SLOTS_SS_DEFAULT;
  return id;
}

function ensureMeetSheets_() {
  var ss = ss_();
  if (!ss.getSheetByName(SH_MEET_STATUS)) ensureSheet_(ss, SH_MEET_STATUS, H_MEET_STATUS);
  if (!ss.getSheetByName(SH_MEET_FIELDS)) ensureSheet_(ss, SH_MEET_FIELDS, H_MEET_FIELDS);
  if (!ss.getSheetByName(SH_MEET_BIND)) ensureSheet_(ss, SH_MEET_BIND, H_MEET_BIND);
  if (!ss.getSheetByName(SH_MEET_NOTIFY)) ensureSheet_(ss, SH_MEET_NOTIFY, H_MEET_NOTIFY);
  if (!ss.getSheetByName(SH_MEET_SNAP)) ensureSheet_(ss, SH_MEET_SNAP, H_MEET_SNAP);
}

function seedStatuses_() {
  ensureMeetSheets_();
  var sh = ss_().getSheetByName(SH_MEET_STATUS);
  var rows = readRows_(sh, 4);
  var i;
  for (i = 0; i < rows.length; i++) {
    if (str_(rows[i][0]) !== "") return;
  }
  var names = ["встреча проведена", "назначен ШУ", "подписан", "отказ", "дожимаем"];
  for (i = 0; i < names.length; i++) appendRow_(sh, [newId_("s"), names[i], String(i + 1), "Да"]);
}

function loadStatuses_() {
  ensureMeetSheets_();
  var rows = readRows_(ss_().getSheetByName(SH_MEET_STATUS), 4);
  var out = [];
  var i;
  for (i = 0; i < rows.length; i++) {
    if (str_(rows[i][0]) === "") continue;
    out.push({ row: i + 2, id: str_(rows[i][0]), name: str_(rows[i][1]), order: str_(rows[i][2]), on: yes_(rows[i][3]) });
  }
  out.sort(function (a, b) {
    var na = Number(a.order);
    var nb = Number(b.order);
    if (na < nb) return -1;
    if (na > nb) return 1;
    return 0;
  });
  return out;
}

function statusPayload_(allFlag) {
  seedStatuses_();
  var all = loadStatuses_();
  var out = [];
  var i;
  for (i = 0; i < all.length; i++) {
    if (!allFlag) {
      if (!all[i].on) continue;
    }
    out.push({ id: all[i].id, name: all[i].name, active: all[i].on });
  }
  return out;
}

function statusKnown_(id) {
  if (id === "") return true;
  var all = loadStatuses_();
  var i;
  for (i = 0; i < all.length; i++) {
    if (all[i].id === id) return true;
  }
  return false;
}

function statusNameOf_(all, id) {
  var i;
  for (i = 0; i < all.length; i++) {
    if (all[i].id === id) return all[i].name;
  }
  return "";
}

function statusByName_(name) {
  var want = normName_(name);
  if (want === "") return "";
  var all = loadStatuses_();
  var i;
  for (i = 0; i < all.length; i++) {
    if (!all[i].on) continue;
    if (normName_(all[i].name) === want) return all[i].id;
  }
  return "";
}

function loadBinds_() {
  ensureMeetSheets_();
  var rows = readRows_(ss_().getSheetByName(SH_MEET_BIND), 6);
  var out = [];
  var i;
  for (i = 0; i < rows.length; i++) {
    if (str_(rows[i][0]) === "") continue;
    out.push({
      row: i + 2,
      code: str_(rows[i][0]),
      name: str_(rows[i][1]),
      person: str_(rows[i][2]),
      chat: str_(rows[i][3]),
      username: str_(rows[i][4]),
      at: str_(rows[i][5])
    });
  }
  return out;
}

function bindByPerson_(pid) {
  var all = loadBinds_();
  var i;
  for (i = 0; i < all.length; i++) {
    if (all[i].person === pid) return all[i];
  }
  return null;
}

function bindByChat_(chat) {
  var all = loadBinds_();
  var i;
  for (i = 0; i < all.length; i++) {
    if (all[i].chat === chat) return all[i];
  }
  return null;
}

function chatOf_(binds, code) {
  var want = normName_(code);
  var people = loadPeople_();
  var chats = chatMap_(PropertiesService.getScriptProperties());
  var i;
  for (i = 0; i < binds.length; i++) {
    if (normName_(binds[i].code) !== want) continue;
    if (binds[i].person === "") continue;
    var p;
    for (p = 0; p < people.length; p++) {
      if (people[p].id !== binds[i].person) continue;
      if (!people[p].active) return "";
      if (people[p].tg === "") return "";
      var chat = chats[people[p].tg];
      if (!chat) return "";
      return String(chat);
    }
  }
  return "";
}

function loadDesignerPairs_(book) {
  var rows = bookRows_(book);
  var hits = [];
  var i;
  for (i = 0; i < rows.length; i++) {
    if (isDesignerSheet_(rows[i].name)) hits.push(rows[i]);
  }
  if (hits.length !== 1) return { ok: false, list: [] };
  var grid = hits[0].ref.textGrid();
  var col = -1;
  var head = -1;
  var r;
  var c;
  for (r = 0; r < grid.length; r++) {
    var row = grid[r];
    if (!row) continue;
    for (c = 0; c < row.length; c++) {
      if (!isAbbrHead_(row[c])) continue;
      col = c;
      head = r;
    }
    if (col >= 0) break;
  }
  if (col < 0) return { ok: false, list: [] };
  var nameCol = -1;
  var header = grid[head];
  for (c = 0; c < header.length; c++) {
    if (normName_(header[c]).indexOf("фамил") !== -1) nameCol = c;
  }
  if (nameCol < 0) {
    for (c = 0; c < header.length; c++) {
      if (normName_(header[c]) === "имя") nameCol = c;
    }
  }
  if (nameCol < 0) {
    if (col > 0) nameCol = col - 1;
  }
  var list = [];
  var seen = {};
  for (r = head + 1; r < grid.length; r++) {
    var code = "";
    var name = "";
    if (grid[r]) {
      code = clip_(grid[r][col], 24);
      if (nameCol >= 0) {
        if (grid[r][nameCol] !== undefined) name = clip_(grid[r][nameCol], 60);
      }
    }
    if (code === "") continue;
    if (normName_(code) === "моп") continue;
    var k = normName_(code);
    if (seen[k]) continue;
    seen[k] = true;
    list.push({ code: code, name: name });
  }
  list.sort(function (a, b) {
    if (a.code < b.code) return -1;
    if (a.code > b.code) return 1;
    return 0;
  });
  return { ok: true, list: list };
}

function designerPairs_(props) {
  var id = slotsId_(props);
  var key = "tc_dp_" + id;
  var cached = cacheGet_(key);
  if (cached !== "") {
    try {
      var parsed = JSON.parse(cached);
      if (Object.prototype.toString.call(parsed) === "[object Array]") return parsed;
    } catch (e0) {}
  }
  var list = [];
  try { list = loadDesignerPairs_(extBook_(id)).list; } catch (e1) { list = []; }
  if (!list) list = [];
  cachePut_(key, JSON.stringify(list), 120);
  return list;
}

function canonPair_(pairs, raw) {
  var want = normName_(raw);
  if (want === "") return null;
  var i;
  for (i = 0; i < pairs.length; i++) {
    if (normName_(pairs[i].code) === want) return pairs[i];
  }
  for (i = 0; i < pairs.length; i++) {
    if (pairs[i].name === "") continue;
    if (normName_(pairs[i].name) === want) return pairs[i];
  }
  return null;
}

function lookupMop_(props, raw) {
  var code = clip_(raw, 24);
  if (code === "") return { clear: true, pair: null };
  if (code.charAt(0) === "=") return { error: "bad_mop" };
  var pair = canonPair_(designerPairs_(props), code);
  if (!pair) return { error: "bad_mop" };
  return { clear: false, pair: pair };
}

function writePersonMop_(c, person, plan) {
  ensureMeetSheets_();
  var sh = ss_().getSheetByName(SH_MEET_BIND);
  var rows = readRows_(sh, 6);
  var i;
  var target = -1;
  var changed = false;
  for (i = 0; i < rows.length; i++) {
    var samePerson = str_(rows[i][2]) === person.id;
    var sameCode = false;
    if (plan.pair) {
      if (normName_(rows[i][0]) === normName_(plan.pair.code)) sameCode = true;
    }
    if (samePerson) {
      if (!sameCode) {
        writeRow_(sh, i + 2, [str_(rows[i][0]), str_(rows[i][1]), "", str_(rows[i][3]), str_(rows[i][4]), str_(rows[i][5])]);
        changed = true;
      }
    }
    if (sameCode) target = i;
  }
  if (plan.clear) {
    if (changed) log_(c.u.name, "убрал код МОП", person.name, "", "", "", "k");
    return;
  }
  var code = plan.pair.code;
  var name = plan.pair.name;
  if (target >= 0) {
    if (str_(rows[target][2]) === person.id) {
      if (str_(rows[target][0]) === code) {
        if (!changed) return;
      }
    }
    writeRow_(sh, target + 2, [code, name, person.id, str_(rows[target][3]), str_(rows[target][4]), nowStr_()]);
  } else {
    appendRow_(sh, [code, name, person.id, "", "", nowStr_()]);
  }
  log_(c.u.name, "указал код МОП", person.name, "", "", code, "k");
}

function bindChat_(pair, chat, username) {
  ensureMeetSheets_();
  var sh = ss_().getSheetByName(SH_MEET_BIND);
  var rows = readRows_(sh, 6);
  var found = -1;
  var i;
  for (i = 0; i < rows.length; i++) {
    if (str_(rows[i][3]) !== chat) continue;
    if (normName_(rows[i][0]) === normName_(pair.code)) continue;
    writeRow_(sh, i + 2, [str_(rows[i][0]), str_(rows[i][1]), str_(rows[i][2]), "", str_(rows[i][4]), str_(rows[i][5])]);
  }
  for (i = 0; i < rows.length; i++) {
    if (normName_(rows[i][0]) === normName_(pair.code)) found = i;
  }
  if (found >= 0) {
    writeRow_(sh, found + 2, [pair.code, pair.name, str_(rows[found][2]), chat, username, nowStr_()]);
  } else {
    appendRow_(sh, [pair.code, pair.name, "", chat, username, nowStr_()]);
  }
}

function slotsYearMonth_(name) {
  var k = sheetKey_(name);
  if (k.indexOf("исходник") !== -1) return null;
  if (k.indexOf("слоты") < 0) return null;
  var ym = /(20\d{2})/.exec(k);
  if (!ym) return null;
  var year = Number(ym[1]);
  var month = 0;
  var i;
  for (i = 0; i < MONTH_NOM.length; i++) {
    if (k.indexOf(MONTH_NOM[i]) !== -1) month = i + 1;
  }
  if (!month) return null;
  return { year: year, month: month };
}

function listSlotMonths_(book) {
  var rows = bookRows_(book);
  var grouped = {};
  var order = [];
  var i;
  for (i = 0; i < rows.length; i++) {
    var info = slotsYearMonth_(rows[i].name);
    if (!info) continue;
    var key = String(info.year) + "-" + two_(info.month);
    if (!grouped[key]) {
      grouped[key] = [];
      order.push(key);
    }
    grouped[key].push({ name: rows[i].name, ref: rows[i].ref, year: info.year, month: info.month });
  }
  var out = [];
  for (i = 0; i < order.length; i++) {
    var hits = grouped[order[i]];
    if (hits.length === 1) out.push({ key: order[i], year: hits[0].year, month: hits[0].month, ref: hits[0].ref, name: hits[0].name, ambiguous: false });
    else out.push({ key: order[i], year: hits[0].year, month: hits[0].month, ref: null, name: "", ambiguous: true });
  }
  return out;
}

function isCommentHead_(v) {
  var n = normName_(v);
  if (n.indexOf("комментар") !== -1) return true;
  if (n.indexOf("какие акции") !== -1) return true;
  return false;
}

function isKeHead_(v) {
  if (normName_(v).indexOf("кэ") !== -1) return true;
  return false;
}

function headerLabel_(v) {
  var t = clip_(v, 80);
  if (t === "") return "Комментарий";
  return t;
}

function keepLines_(v, n) {
  var t = str_(v).replace(/\u00a0/g, " ");
  t = t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ");
  t = t.replace(/[ \t]+\n/g, "\n");
  t = t.trim();
  if (t.length > n) t = t.slice(0, n);
  return t;
}

function amoOf_(v) {
  var s = str_(v).trim();
  var m = /leads\/detail\/(\d+)/.exec(s);
  if (!m) return { url: "", id: "" };
  var url = s;
  if (url.indexOf("http://") !== 0) {
    if (url.indexOf("https://") !== 0) url = "https://kitchencrm.amocrm.ru/leads/detail/" + m[1];
  }
  return { url: url, id: m[1] };
}

function keToken_(v) {
  var t = str_(v).replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").trim();
  if (t.length > 24) return "";
  if (/^КЭ\s*-?\s*\d+$/i.test(t)) return t;
  return "";
}

function keTokenInRow_(row) {
  if (!row) return "";
  var i;
  for (i = 0; i < row.length; i++) {
    var k = keToken_(row[i]);
    if (k !== "") return k;
  }
  return "";
}

function meetKey_(amoId, when, time, name, phone) {
  if (amoId !== "") return "a" + amoId;
  var nm = normName_(name).replace(/[^0-9a-z\u0430-\u044f]+/g, "");
  if (nm.length > 40) nm = nm.slice(0, 40);
  var ph = str_(phone).replace(/\D/g, "");
  if (ph.length > 4) ph = ph.slice(ph.length - 4);
  var tt = str_(time).replace(/:/g, "");
  return "c" + when + "~" + tt + "~" + nm + "~" + ph;
}

function validMeetKey_(key) {
  if (/^a\d{3,}$/.test(key)) return true;
  if (/^c\d{4}-\d{2}-\d{2}~\d{0,4}~[0-9a-z\u0430-\u044f]{0,40}~\d{0,4}$/.test(key)) return true;
  return false;
}

function parseMeetGrid_(grid, sheetYear, withComments) {
  var head = headerRow_(grid);
  if (head < 0) return { rows: [], keColumn: false };
  var cols = grid[head];
  var cDate = colOf_(cols, "дата");
  var cTime = colOf_(cols, "время");
  var cName = colOf_(cols, "имя");
  var cPhone = colOf_(cols, "телефон");
  var cAddr = colOf_(cols, "адрес");
  var cMop = colOf_(cols, "моп");
  var cSt = colOf_(cols, "статус");
  var cLink = colOf_(cols, "ссылка");
  var cKe = -1;
  var cComments = [];
  var c;
  for (c = 0; c < cols.length; c++) {
    if (isKeHead_(cols[c])) cKe = c;
    if (isCommentHead_(cols[c])) cComments.push({ idx: c, label: headerLabel_(cols[c]) });
  }
  var banner = "";
  var rows = [];
  var r;
  for (r = head + 1; r < grid.length; r++) {
    var row = grid[r];
    if (!row) continue;
    var name = clip_(cellOf_(row, cName), 80);
    var timeRaw = cellOf_(row, cTime);
    var time = visitTime_(timeRaw);
    if (name === "") {
      if (clip_(timeRaw, 8) === "") {
        var ban = bannerOf_(row);
        if (ban) banner = ban;
      }
      continue;
    }
    var kcStatus = clip_(cellOf_(row, cSt), 40);
    if (isCancelVisit_(timeRaw, kcStatus, name)) continue;
    var when = dateFromCell_(cellOf_(row, cDate), sheetYear);
    if (when === "") when = banner;
    if (when === "") continue;
    var phone = clip_(cellOf_(row, cPhone), 40);
    var addr = clip_(cellOf_(row, cAddr), 300);
    var mop = clip_(cellOf_(row, cMop), 24);
    var amo = amoOf_(cellOf_(row, cLink));
    var ke = "";
    if (cKe >= 0) ke = clip_(cellOf_(row, cKe), 40);
    if (ke === "") ke = keTokenInRow_(row);
    var comments = [];
    if (withComments) {
      var ci;
      for (ci = 0; ci < cComments.length; ci++) {
        var text = keepLines_(cellOf_(row, cComments[ci].idx), 700);
        if (text === "") continue;
        comments.push({ label: cComments[ci].label, text: text });
      }
    }
    rows.push({
      key: meetKey_(amo.id, when, time, name, phone),
      ke: ke,
      amo: amo.url,
      when: when,
      time: time,
      name: name,
      phone: phone,
      addr: addr,
      mop: mop,
      comments: comments
    });
  }
  return { rows: rows, keColumn: cKe >= 0 };
}

function monthCacheKey_(id, month) {
  return "tc_mt_" + id + "_" + month.year + "_" + month.month;
}

function readAllMeetings_(id, withComments) {
  var book = extBook_(id);
  var months = listSlotMonths_(book);
  var rows = [];
  var keColumn = false;
  var keAny = false;
  var notes = [];
  var i;
  for (i = 0; i < months.length; i++) {
    var month = months[i];
    if (month.ambiguous) {
      notes.push("Несколько листов на " + month.key + ". Этот месяц пропущен.");
      continue;
    }
    var part = null;
    if (!withComments) {
      var cached = cacheGet_(monthCacheKey_(id, month));
      if (cached !== "") {
        try { part = JSON.parse(cached); } catch (e0) { part = null; }
      }
    }
    if (!part) {
      part = parseMeetGrid_(month.ref.meetGrid(), month.year, withComments);
      if (!withComments) cachePut_(monthCacheKey_(id, month), JSON.stringify(part), 120);
    }
    if (part.keColumn) keColumn = true;
    var j;
    var partRows = part.rows;
    if (!partRows) partRows = [];
    for (j = 0; j < partRows.length; j++) {
      if (partRows[j].ke !== "") keAny = true;
      rows.push(partRows[j]);
    }
  }
  rows.sort(function (a, b) {
    if (a.when < b.when) return 1;
    if (a.when > b.when) return -1;
    if (a.time < b.time) return 1;
    if (a.time > b.time) return -1;
    return 0;
  });
  return { rows: rows, keColumn: keColumn, keAny: keAny, notes: notes };
}

function fieldMap_() {
  ensureMeetSheets_();
  var rows = readRows_(ss_().getSheetByName(SH_MEET_FIELDS), 7);
  var map = {};
  var i;
  for (i = 0; i < rows.length; i++) {
    var key = str_(rows[i][0]);
    if (key === "") continue;
    map[key] = { row: i + 2, sum: str_(rows[i][1]), project: str_(rows[i][2]), comment: str_(rows[i][3]), status: str_(rows[i][4]) };
  }
  return map;
}

function writeFields_(key, sum, project, comment, status, who) {
  ensureMeetSheets_();
  var sh = ss_().getSheetByName(SH_MEET_FIELDS);
  var map = fieldMap_();
  var row = [key, sum, project, comment, status, who, nowStr_()];
  if (map[key]) writeRow_(sh, map[key].row, row);
  else appendRow_(sh, row);
}

function cleanUser_(v, max) {
  var t = cleanText_(v, max);
  if (t.charAt(0) === "=") return { error: "bad_text" };
  return { value: t };
}

function cleanProject_(v) {
  var t = cleanText_(v, 300);
  if (t === "") return { value: "" };
  if (t.charAt(0) === "=") return { error: "bad_project" };
  if (t.indexOf("https://") !== 0) {
    if (t.indexOf("http://") !== 0) return { error: "bad_project" };
  }
  if (/\s/.test(t)) return { error: "bad_project" };
  return { value: t };
}

function publicMeeting_(m, fields, statuses) {
  var f = fields[m.key];
  if (!f) f = { sum: "", project: "", comment: "", status: "" };
  return {
    key: m.key,
    ke: m.ke,
    amo: m.amo,
    date: m.when,
    time: m.time,
    name: m.name,
    phone: m.phone,
    sum: f.sum,
    project: f.project,
    comment: f.comment,
    status: f.status,
    statusName: statusNameOf_(statuses, f.status)
  };
}

function meetingsFor_(c) {
  seedStatuses_();
  var statuses = loadStatuses_();
  var active = [];
  var i;
  for (i = 0; i < statuses.length; i++) {
    if (statuses[i].on) active.push({ id: statuses[i].id, name: statuses[i].name });
  }
  var bind = bindByPerson_(c.u.id);
  if (!bind) {
    return {
      ok: true, bound: false, mop: "", mopName: "",
      note: "Код МОП не указан. Его выбирает владелец в карточке человека, там же ник Telegram.",
      keNote: "", statuses: active, rows: []
    };
  }
  var cat = readAllMeetings_(slotsId_(c.props), false);
  var fields = fieldMap_();
  var mine = [];
  for (i = 0; i < cat.rows.length; i++) {
    if (normName_(cat.rows[i].mop) !== normName_(bind.code)) continue;
    mine.push(publicMeeting_(cat.rows[i], fields, statuses));
  }
  var note = "";
  if (cat.notes.length) note = cat.notes[0];
  return {
    ok: true, bound: true, mop: bind.code, mopName: bind.name,
    note: note, keNote: "", statuses: active, rows: mine
  };
}

function safeMeetings_(c) {
  try { return meetingsFor_(c); }
  catch (e) {
    Logger.log("meetings " + errorText_(e));
    return { ok: false, error: "read", bound: false, mop: "", mopName: "", note: "Список встреч сейчас не открылся.", keNote: "", statuses: [], rows: [] };
  }
}

function meetingEditable_(c, meeting) {
  if (c.P.owner) return true;
  var b = bindByPerson_(c.u.id);
  if (!b) return false;
  if (normName_(b.code) !== normName_(meeting.mop)) return false;
  return true;
}

function handleSaveMeeting_(c, body) {
  var key = str_(body.meet);
  if (!validMeetKey_(key)) return fail_("bad_key");
  var cat;
  try { cat = readAllMeetings_(slotsId_(c.props), false); } catch (eRead) { return fail_("read"); }
  var meeting = null;
  var i;
  for (i = 0; i < cat.rows.length; i++) {
    if (cat.rows[i].key === key) meeting = cat.rows[i];
  }
  if (!meeting) return fail_("not_found");
  if (!meetingEditable_(c, meeting)) return fail_("no_rights");
  var sumR = cleanUser_(body.sum, 40);
  if (sumR.error) return fail_(sumR.error);
  var pr = cleanProject_(body.project);
  if (pr.error) return fail_(pr.error);
  var cm = cleanUser_(body.comment, 500);
  if (cm.error) return fail_(cm.error);
  var st = str_(body.status);
  if (!statusKnown_(st)) return fail_("bad_status");
  var before = fieldMap_()[key];
  writeFields_(key, sumR.value, pr.value, cm.value, st, c.u.name);
  var was = "";
  if (before) was = before.project;
  log_(c.u.name, "заполнил встречу", meeting.name, meeting.when, was, pr.value, "k");
  return attachSync_(c, body, { ok: true });
}

function handleSaveStatuses_(c, body) {
  if (!c.P.owner) {
    if (c.u.role !== "admin") return fail_("no_rights");
  }
  seedStatuses_();
  var items = body.items;
  if (!items) items = [];
  if (Object.prototype.toString.call(items) !== "[object Array]") return fail_("bad_status");
  var all = loadStatuses_();
  var byId = {};
  var i;
  for (i = 0; i < all.length; i++) byId[all[i].id] = all[i];
  var plan = [];
  var seen = {};
  var touched = {};
  for (i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it) continue;
    var id = str_(it.id);
    var cur = byId[id];
    if (!cur) continue;
    var name = cleanText_(it.name, 40);
    if (name === "") return fail_("bad_status");
    if (name.charAt(0) === "=") return fail_("bad_status");
    var nk = normName_(name);
    if (seen[nk]) return fail_("bad_status");
    seen[nk] = true;
    touched[id] = true;
    var on = "";
    if (it.active === true) on = "Да";
    plan.push({ row: cur.row, id: id, name: name, order: cur.order, on: on });
  }
  for (i = 0; i < all.length; i++) {
    if (touched[all[i].id]) continue;
    var left = normName_(all[i].name);
    if (seen[left]) return fail_("bad_status");
    seen[left] = true;
  }
  var add = cleanText_(body.add, 40);
  if (add !== "") {
    if (add.charAt(0) === "=") return fail_("bad_status");
    if (seen[normName_(add)]) return fail_("bad_status");
  }
  var sh = ss_().getSheetByName(SH_MEET_STATUS);
  for (i = 0; i < plan.length; i++) {
    writeRow_(sh, plan[i].row, [plan[i].id, plan[i].name, plan[i].order, plan[i].on]);
  }
  if (add !== "") appendRow_(sh, [newId_("s"), add, String(all.length + 1), "Да"]);
  log_(c.u.name, "изменил статусы встреч", "", "", "", add === "" ? "список" : add, "k");
  return attachSync_(c, body, { ok: true });
}

function ruDate_(iso) {
  if (!isDate_(iso)) return str_(iso);
  return iso.slice(8, 10) + "." + iso.slice(5, 7) + "." + iso.slice(0, 4);
}

function measureText_(m) {
  var lines = [];
  lines.push("Замер");
  if (m.name !== "") lines.push("Заказчик: " + m.name);
  lines.push("Дата: " + ruDate_(m.when));
  if (m.time === "") lines.push("Время: не указано");
  else lines.push("Время: " + m.time);
  if (m.addr === "") lines.push("Адрес: не указан");
  else lines.push("Адрес: " + m.addr);
  if (m.amo === "") lines.push("Сделка: ссылка в таблице не заполнена");
  else lines.push("Сделка: " + m.amo);
  var n = 0;
  var i;
  var comments = m.comments;
  if (!comments) comments = [];
  for (i = 0; i < comments.length; i++) {
    if (comments[i].text === "") continue;
    lines.push(comments[i].label + ": " + comments[i].text);
    n++;
  }
  if (n === 0) lines.push("Комментарии: в строке нет");
  return lines.join("\n");
}

function sendMeasure_(chat, m) {
  var parts = splitText_(measureText_(m), 3500);
  var i;
  for (i = 0; i < parts.length; i++) {
    var r = tgCall_("sendMessage", { chat_id: chat, text: parts[i] });
    if (!r.ok) return false;
  }
  return true;
}

function snapMap_() {
  ensureMeetSheets_();
  var rows = readRows_(ss_().getSheetByName(SH_MEET_SNAP), 3);
  var map = {};
  var i;
  for (i = 0; i < rows.length; i++) {
    var key = str_(rows[i][0]);
    if (key === "") continue;
    map[key] = { row: i + 2, mop: clip_(rows[i][1], 24) };
  }
  return map;
}

function saveSnap_(map, key, mop) {
  var sh = ss_().getSheetByName(SH_MEET_SNAP);
  var cur = map[key];
  if (cur) {
    if (cur.mop === mop) return;
    writeRow_(sh, cur.row, [key, mop, nowStr_()]);
    cur.mop = mop;
    return;
  }
  var n = appendRow_(sh, [key, mop, nowStr_()]);
  map[key] = { row: n, mop: mop };
}

function journalMap_() {
  ensureMeetSheets_();
  var rows = readRows_(ss_().getSheetByName(SH_MEET_NOTIFY), 5);
  var map = {};
  var i;
  for (i = 0; i < rows.length; i++) {
    var key = str_(rows[i][0]);
    if (key === "") continue;
    map[key + "~" + normName_(rows[i][1])] = str_(rows[i][4]);
  }
  return map;
}

function noteNotify_(journals, key, mop, result, chat) {
  if (result === "") return;
  var jk = key + "~" + normName_(mop);
  if (journals[jk] === result) return;
  appendRow_(ss_().getSheetByName(SH_MEET_NOTIFY), [key, mop, nowStr_(), chat, result]);
  journals[jk] = result;
}

function tryNotify_(m, journals, binds) {
  var chat = chatOf_(binds, m.mop);
  var result = "нет чата";
  if (chat !== "") {
    if (sendMeasure_(chat, m)) result = "отправлено";
    else result = "ошибка";
  }
  noteNotify_(journals, m.key, m.mop, result, chat);
  return result;
}

function checkMeasureAssign_() {
  ensureMeetSheets_();
  var props = PropertiesService.getScriptProperties();
  var id = slotsId_(props);
  var full = readAllMeetings_(id, true);
  var ready = props.getProperty(MEET_READY) === "1";
  var snaps = snapMap_();
  var journals = journalMap_();
  var binds = loadBinds_();
  var sent = 0;
  var noChat = 0;
  var i;
  for (i = 0; i < full.rows.length; i++) {
    var m = full.rows[i];
    var cur = m.mop;
    var prev = snaps[m.key];
    if (!ready) {
      saveSnap_(snaps, m.key, cur);
      continue;
    }
    if (!prev) {
      saveSnap_(snaps, m.key, cur);
      continue;
    }
    if (prev.mop === cur) {
      if (cur !== "") {
        var last = journals[m.key + "~" + normName_(cur)];
        if (last) {
          if (last !== "отправлено") {
            var again = tryNotify_(m, journals, binds);
            if (again === "отправлено") sent++;
            if (again === "нет чата") noChat++;
          }
        }
      }
      continue;
    }
    var was = prev.mop;
    saveSnap_(snaps, m.key, cur);
    if (was === "") {
      if (cur !== "") {
        var result = tryNotify_(m, journals, binds);
        if (result === "отправлено") sent++;
        if (result === "нет чата") noChat++;
      }
    }
  }
  if (!ready) props.setProperty(MEET_READY, "1");
  return { ok: true, baselined: !ready, sent: sent, noChat: noChat };
}

function checkMeasureAssign() {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(25000);
    locked = true;
    return checkMeasureAssign_();
  } catch (e) {
    Logger.log("measure check " + errorText_(e));
    return { ok: false, error: "read", sent: 0 };
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (e2) {}
    }
  }
}

function deliverPending_(code) {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(MEET_READY) !== "1") return;
  var full;
  try { full = readAllMeetings_(slotsId_(props), true); } catch (e) { return; }
  var snaps = snapMap_();
  var journals = journalMap_();
  var binds = loadBinds_();
  var i;
  for (i = 0; i < full.rows.length; i++) {
    var m = full.rows[i];
    if (normName_(m.mop) !== normName_(code)) continue;
    var prev = snaps[m.key];
    if (!prev) continue;
    if (prev.mop !== m.mop) continue;
    var last = journals[m.key + "~" + normName_(m.mop)];
    if (!last) continue;
    if (last === "отправлено") continue;
    tryNotify_(m, journals, binds);
  }
}

function tgSend_(chat, text) {
  var parts = splitText_(text, 3500);
  var i;
  for (i = 0; i < parts.length; i++) tgCall_("sendMessage", { chat_id: chat, text: parts[i] });
}

function isStartText_(text) {
  var t = str_(text).trim().toLowerCase();
  if (t === "/start") return true;
  if (t.indexOf("/start@") === 0) return true;
  if (t === "старт") return true;
  return false;
}

function isListText_(text) {
  var t = normName_(text);
  if (t === "/meetings") return true;
  if (t === "встречи") return true;
  if (t === "мои встречи") return true;
  if (t === "замеры") return true;
  if (t === "мои замеры") return true;
  return false;
}

function statusLine_() {
  var all = loadStatuses_();
  var names = [];
  var i;
  for (i = 0; i < all.length; i++) {
    if (!all[i].on) continue;
    names.push(all[i].name);
  }
  if (!names.length) return "";
  return "Статусы: " + names.join(", ") + ".";
}

function helpText_(bind) {
  var who = bind.code;
  if (bind.name !== "") who = who + " (" + bind.name + ")";
  var lines = [];
  lines.push("Вы подключены как " + who + ".");
  lines.push("Напишите «встречи», чтобы получить свои замеры.");
  lines.push("Чтобы записать итог, пришлите сообщение:");
  lines.push("1");
  lines.push("сумма: 150000");
  lines.push("проект: https://...");
  lines.push("комментарий: текст");
  lines.push("статус: дожимаем");
  lines.push("Первая строка — номер из списка или номер сделки amo.");
  lines.push("Проект можно не указывать. Если указываете, ссылка начинается с https://.");
  var st = statusLine_();
  if (st !== "") lines.push(st);
  return lines.join("\n");
}

function meetingBits_(n, m, f, stName) {
  var head = String(n) + ". " + ruDate_(m.when);
  if (m.time !== "") head = head + " " + m.time;
  head = head + " " + m.name;
  if (/^a\d+$/.test(m.key)) head = head + ", сделка " + m.key.slice(1);
  var lines = [head];
  if (m.amo !== "") lines.push("amo: " + m.amo);
  else lines.push("amo: ссылка не заполнена");
  if (m.phone !== "") lines.push("контакт: " + m.phone);
  if (m.addr !== "") lines.push("адрес: " + m.addr);
  var tail = "статус: ";
  if (stName === "") tail = tail + "не выбран";
  else tail = tail + stName;
  if (f.sum !== "") tail = tail + ", сумма " + f.sum;
  lines.push(tail);
  if (f.project === "") lines.push("проект: не заполнен");
  else lines.push("проект: " + f.project);
  return lines.join("\n");
}

function rememberList_(chat, keys) {
  PropertiesService.getScriptProperties().setProperty("TGL_" + chat, keys.join("\n"));
}

function rowsForCode_(code, withComments) {
  var props = PropertiesService.getScriptProperties();
  var cat = readAllMeetings_(slotsId_(props), withComments);
  var out = [];
  var i;
  for (i = 0; i < cat.rows.length; i++) {
    if (normName_(cat.rows[i].mop) !== normName_(code)) continue;
    out.push(cat.rows[i]);
  }
  return out;
}

function sendMeetingList_(chat, bind) {
  var rows;
  try { rows = rowsForCode_(bind.code, false); } catch (e) {
    tgSend_(chat, "Список замеров сейчас не открылся. Попробуйте ещё раз чуть позже.");
    return;
  }
  var fields = fieldMap_();
  var statuses = loadStatuses_();
  if (!rows.length) {
    tgSend_(chat, "У " + bind.code + " пока нет замеров в таблице КЦ.");
    rememberList_(chat, []);
    return;
  }
  var lines = [];
  lines.push("Ваши встречи, " + bind.code + ".");
  var keys = [];
  var limit = rows.length;
  if (limit > 40) limit = 40;
  var i;
  for (i = 0; i < limit; i++) {
    var m = rows[i];
    var f = fields[m.key];
    if (!f) f = { sum: "", project: "", comment: "", status: "" };
    lines.push("");
    lines.push(meetingBits_(i + 1, m, f, statusNameOf_(statuses, f.status)));
    keys.push(m.key);
  }
  if (rows.length > limit) lines.push("", "Показаны 40 последних. Остальные есть на сайте.");
  lines.push("", "Номер первой строкой, ниже сумма, проект, комментарий и статус.");
  var st = statusLine_();
  if (st !== "") lines.push(st);
  rememberList_(chat, keys);
  tgSend_(chat, lines.join("\n"));
}

function fieldOf_(line) {
  var p = line.indexOf(":");
  if (p < 1) return null;
  var lab = normName_(line.slice(0, p));
  var val = line.slice(p + 1).trim();
  if (lab === "сумма") return { k: "sum", v: val };
  if (lab === "проект") return { k: "project", v: val };
  if (lab === "комментарий") return { k: "comment", v: val };
  if (lab === "статус") return { k: "status", v: val };
  return null;
}

function parsePatch_(text) {
  var lines = str_(text).split("\n");
  var patch = {};
  var head = "";
  var any = false;
  var i;
  for (i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (line === "") continue;
    var f = fieldOf_(line);
    if (f) {
      any = true;
      patch[f.k] = f.v;
    } else if (head === "") head = line;
  }
  return { head: head, patch: patch, any: any };
}

function resolveMeeting_(chat, token, rows) {
  var t = str_(token).trim();
  var stored = str_(PropertiesService.getScriptProperties().getProperty("TGL_" + chat));
  var keys = [];
  if (stored !== "") keys = stored.split("\n");
  if (/^\d{1,2}$/.test(t)) {
    var n = Number(t);
    if (n >= 1) {
      if (n <= keys.length) {
        var want = keys[n - 1];
        var i;
        for (i = 0; i < rows.length; i++) {
          if (rows[i].key === want) return rows[i];
        }
      }
    }
  }
  var amo = amoOf_(t);
  if (amo.id === "") {
    if (/^\d{5,}$/.test(t)) amo = { id: t, url: "" };
  }
  var j;
  for (j = 0; j < rows.length; j++) {
    if (amo.id !== "") {
      if (rows[j].key === "a" + amo.id) return rows[j];
    }
    if (rows[j].key === t) return rows[j];
  }
  return null;
}

function savePatch_(meeting, patch, who) {
  var cur = fieldMap_()[meeting.key];
  if (!cur) cur = { sum: "", project: "", comment: "", status: "" };
  var sum = cur.sum;
  var project = cur.project;
  var comment = cur.comment;
  var status = cur.status;
  if (patch.sum !== undefined) {
    var s = cleanUser_(patch.sum, 40);
    if (s.error) return s.error;
    sum = s.value;
  }
  if (patch.project !== undefined) {
    var p = cleanProject_(patch.project);
    if (p.error) return p.error;
    project = p.value;
  }
  if (patch.comment !== undefined) {
    var cmt = cleanUser_(patch.comment, 500);
    if (cmt.error) return cmt.error;
    comment = cmt.value;
  }
  if (patch.status !== undefined) {
    if (str_(patch.status) === "") status = "";
    else {
      var id = statusByName_(patch.status);
      if (id === "") return "bad_status";
      status = id;
    }
  }
  writeFields_(meeting.key, sum, project, comment, status, who);
  log_(who, "заполнил встречу", meeting.name, meeting.when, cur.project, project, "k");
  return "";
}

function replyErr_(chat, code) {
  if (code === "bad_project") {
    tgSend_(chat, "Ссылка на проект должна начинаться с https:// и быть без пробелов.");
    return;
  }
  if (code === "bad_status") {
    var st = statusLine_();
    tgSend_(chat, "Такого статуса нет. " + st);
    return;
  }
  if (code === "bad_text") {
    tgSend_(chat, "Текст не сохранён: он похож на формулу.");
    return;
  }
  tgSend_(chat, "Не удалось сохранить. Проверьте номер встречи и поля.");
}

function personByUsername_(username) {
  if (username === "") return null;
  var people = loadPeople_();
  var i;
  for (i = 0; i < people.length; i++) {
    if (!people[i].active) continue;
    if (people[i].tg === username) return people[i];
  }
  return null;
}

function meetUser_(username) {
  var person = personByUsername_(username);
  if (!person) return null;
  var bind = bindByPerson_(person.id);
  if (!bind) return { code: "", name: person.name };
  return { code: bind.code, name: bind.name };
}

function routeTg_(props, msg, text) {
  if (text === "") return;
  var chat = String(msg.chat.id);
  var username = "";
  if (msg.from) {
    if (msg.from.username) username = String(msg.from.username).toLowerCase();
  }
  if (username === "") {
    if (isStartText_(text)) {
      tgSend_(chat, "В Telegram не задано имя пользователя. Без него бот не узнает, кто вы. Задайте username в настройках Telegram и попросите владельца вписать этот ник в разделе «Люди».");
    }
    return;
  }
  var who = meetUser_(username);
  if (isStartText_(text)) {
    if (!who) return;
    if (who.code === "") return;
    tgSend_(chat, helpText_(who));
    try { deliverPending_(who.code); } catch (eStart) { Logger.log("deliver " + errorText_(eStart)); }
    return;
  }
  if (!who) return;
  if (who.code === "") {
    if (isListText_(text)) tgSend_(chat, "Владелец ещё не указал ваш код МОП в разделе «Люди».");
    return;
  }
  var bind = { code: who.code, name: who.name };
  if (isListText_(text)) {
    sendMeetingList_(chat, bind);
    return;
  }
  var parsed = parsePatch_(text);
  var rows;
  try { rows = rowsForCode_(bind.code, false); } catch (eRows) {
    tgSend_(chat, "Список замеров сейчас не открылся.");
    return;
  }
  if (!parsed.any) {
    var one = resolveMeeting_(chat, text.trim(), rows);
    if (!one) {
      tgSend_(chat, "Напишите «встречи» или пришлите номер встречи и поля.");
      return;
    }
    var fields = fieldMap_();
    var statuses = loadStatuses_();
    var f = fields[one.key];
    if (!f) f = { sum: "", project: "", comment: "", status: "" };
    rememberList_(chat, [one.key]);
    tgSend_(chat, meetingBits_(1, one, f, statusNameOf_(statuses, f.status)) + "\n\nЭто встреча 1. Пришлите поля следом.");
    return;
  }
  if (parsed.head === "") {
    tgSend_(chat, "Первой строкой напишите номер из списка или номер сделки.");
    return;
  }
  var meeting = resolveMeeting_(chat, parsed.head, rows);
  if (!meeting) {
    tgSend_(chat, "Встреча не найдена среди ваших замеров. Напишите «встречи».");
    return;
  }
  var err = savePatch_(meeting, parsed.patch, bind.code);
  if (err !== "") {
    replyErr_(chat, err);
    return;
  }
  tgSend_(chat, "Сохранено: " + meeting.name + ", " + ruDate_(meeting.when) + ".");
}

function enableMeasureCheck() {
  installTriggers_();
  say_("Проверка замеров включена. Таблица КЦ читается примерно раз в 5 минут. Первая проверка только запоминает, кто уже указан, и никому не пишет. Дальше сообщение уходит, когда ячейка менеджера была пустой и в ней появилось имя. Смена менеджера на другого сообщение не шлёт. Новое развёртывание создавать не нужно.");
}

/* ---------- меню и первичная настройка ---------- */

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu("Календарь")
      .addItem("1. Первичная настройка", "setup")
      .addItem("2. Показать мою ссылку", "showOwnerLink")
      .addItem("3. Включить проверку замеров", "enableMeasureCheck")
      .addItem("Указать токен бота", "setBotToken")
      .addToUi();
  } catch (e) {}
}

function say_(msg) {
  try {
    SpreadsheetApp.getUi().alert(msg);
  } catch (e) {
    Logger.log(msg);
  }
}

function ask_(title, msg) {
  try {
    var ui = SpreadsheetApp.getUi();
    var r = ui.prompt(title, msg, ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) return null;
    return String(r.getResponseText()).trim();
  } catch (e) {
    return null;
  }
}

function setup() {
  var ss = ss_();
  var props = PropertiesService.getScriptProperties();
  props.setProperty("SS_ID", ss.getId());
  var sheets = ss.getSheets();
  if (sheets.length === 1) {
    var only = sheets[0];
    if (only.getLastRow() === 0) {
      if (only.getName() !== SH_PEOPLE) only.setName(SH_PEOPLE);
    }
  }
  ensureSheet_(ss, SH_PEOPLE, H_PEOPLE);
  ensureSheet_(ss, SH_ENTRIES, H_ENTRIES);
  ensureSheet_(ss, SH_ENTRIES_R, H_ENTRIES);
  ensureSheet_(ss, SH_LOG, H_LOG);
  ensureMeetSheets_();
  seedStatuses_();

  var people = loadPeople_();
  var hasOwner = false;
  for (var i = 0; i < people.length; i++) {
    if (people[i].role === "owner") hasOwner = true;
  }
  if (!hasOwner) {
    var row = ss.getSheetByName(SH_PEOPLE).getLastRow() + 1;
    if (row < 2) row = 2;
    var owner = {
      row: row, ci: row - 2, id: newId_("p"), name: "Артем", role: "owner",
      seeAll: true, editAll: true, archive: true, addMgr: true,
      tg: "", summary: false, active: true, created: nowStr_(), by: "", sec: "kr"
    };
    savePerson_(owner);
    props.setProperty("K_" + owner.id, newKey_());
    log_("система", "создан владелец", owner.name, "", "", "");
  }
  migrate_();
  if (!props.getProperty("SUMMARY_TIME")) props.setProperty("SUMMARY_TIME", "09:00");
  installTriggers_();

  if (!props.getProperty("BOT_TOKEN")) setBotToken();
  say_("Таблица подготовлена. Следующий шаг: «Развернуть» → «Новое развертывание» → «Веб-приложение». Потом в меню «Календарь» выберите «2. Показать мою ссылку».");
}

function setBotToken() {
  var t = ask_("Токен Telegram-бота", "Вставьте токен бота (его выдал @BotFather) и нажмите OK. Токен сохранится в защищённых свойствах скрипта, в таблице его не будет.");
  if (t === null) return;
  if (t === "") return;
  if (!/^\d{5,}:[A-Za-z0-9_-]{25,}$/.test(t)) {
    say_("Токен выглядит неверно. Он должен быть вида 123456789:AA... Попробуйте ещё раз: меню «Календарь» → «Указать токен бота».");
    return;
  }
  var props = PropertiesService.getScriptProperties();
  props.setProperty("BOT_TOKEN", t);
  props.deleteProperty("TG_OFFSET");
  tgCall_("deleteWebhook", {});
  var me = tgCall_("getMe", {});
  if (me.ok) {
    say_("Бот подключён: @" + me.result.username + ".");
  } else {
    props.deleteProperty("BOT_TOKEN");
    say_("Telegram не принял токен. Проверьте, что скопировали его целиком, и повторите.");
  }
}

function esc_(s) {
  return String(s).split(AMP).join(AMP + "amp;").split("<").join(AMP + "lt;").split('"').join(AMP + "quot;");
}

function ownerLink_() {
  var props = PropertiesService.getScriptProperties();
  var people = loadPeople_();
  var id = "";
  for (var i = 0; i < people.length; i++) {
    if (people[i].role === "owner") id = people[i].id;
  }
  if (id === "") return "";
  var key = props.getProperty("K_" + id);
  var url = EXEC_URL;
  if (!url) url = ScriptApp.getService().getUrl();
  if (!url) return "";
  url = url.replace(/\/dev$/, "/exec");
  return SITE_URL + "#u=" + encodeURIComponent(url) + AMP + "k=" + key;
}

function showOwnerLink() {
  var link = ownerLink_();
  if (link === "") {
    say_("Ссылки пока нет. Сначала выполните «1. Первичная настройка» и «Развернуть → Новое развертывание → Веб-приложение», потом повторите.");
    return;
  }
  try {
    var html = HtmlService.createHtmlOutput(
      '<div style="font-family:Arial,sans-serif;font-size:14px">' +
      "<p>Ваша личная ссылка. Скопируйте её (поле выделено) и откройте на телефоне и компьютере. Никому её не отправляйте.</p>" +
      '<textarea id="l" style="width:100%;height:150px" onfocus="this.select()">' + esc_(link) + "</textarea>" +
      "</div>"
    ).setWidth(480).setHeight(260);
    SpreadsheetApp.getUi().showModalDialog(html, "Ваша ссылка на календарь");
  } catch (e) {
    Logger.log(link);
    say_("Не удалось показать окно. Ссылка записана в журнал выполнения (Вид → Журналы).");
  }
}
