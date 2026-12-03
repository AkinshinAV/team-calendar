// Локальная имитация Google Apps Script: запускает настоящий Code.gs в песочнице.
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function fmtDate(date, tz, pattern) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  }).formatToParts(date);
  const g = {};
  for (const p of parts) g[p.type] = p.value;
  const h = String(Number(g.hour));
  const m = String(Number(g.minute));
  return pattern.replace(/yyyy|MM|dd|HH|mm|ss|H|m/g, (t) => ({
    yyyy: g.year, MM: g.month, dd: g.day, HH: g.hour, mm: g.minute, ss: g.second, H: h, m
  })[t]);
}

function createEnv(opts = {}) {
  const env = {
    now: opts.now ? new Date(opts.now) : new Date(),
    scriptTz: opts.scriptTz || "Europe/Moscow",
    props: {},
    sheets: [],
    triggers: [],
    tg: { updates: [], sent: [], calls: [], nextUpdateId: 100, webhookDeleted: false, token: null, botUsername: "kalendar_zanyatosti_akv_bot" },
    uiAnswers: [],
    alerts: [],
    dialogs: [],
    warnings: [],
    logs: [],
    books: {},
    cache: {},
    externalWrites: [],
    mopWrites: []
  };

  function makeSheet(name) {
    const sh = { name, cells: [], formats: {}, bgs: {}, lists: {}, max: 1000, maxCols: 26, frozen: 0, external: false };
    const mark = (what) => { if (sh.external) env.externalWrites.push(sh.name + " " + what); };
    sh.api = {
      getName: () => sh.name,
      setName: (n) => { mark("setName"); sh.name = n; },
      getLastRow: () => {
        let last = 0;
        sh.cells.forEach((row, i) => { if (row && row.some((v) => v !== "" && v !== undefined)) last = i + 1; });
        return last;
      },
      getMaxRows: () => sh.max,
      getMaxColumns: () => sh.maxCols,
      insertColumnsAfter: (after, n) => { mark("insertColumns"); sh.maxCols += n; },
      insertRowsAfter: (after, n) => { mark("insertRows"); sh.max += n; },
      setFrozenRows: (n) => { mark("freeze"); sh.frozen = n; },
      getRange: (r, c, nr = 1, nc = 1) => {
        if (r > sh.max) throw new Error("Координаты диапазона вне размеров листа.");
        if (r + nr - 1 > sh.max) throw new Error("Координаты диапазона вне размеров листа.");
        if (c + nc - 1 > sh.maxCols) throw new Error("Координаты диапазона вне размеров листа.");
        const range = {
          getValues: () => {
            const out = [];
            for (let i = 0; i < nr; i++) {
              const row = [];
              for (let j = 0; j < nc; j++) {
                const v = (sh.cells[r - 1 + i] || [])[c - 1 + j];
                row.push(v === undefined ? "" : v);
              }
              out.push(row);
            }
            return out;
          },
          getDisplayValues: () => {
            const out = [];
            for (let i = 0; i < nr; i++) {
              const row = [];
              for (let j = 0; j < nc; j++) {
                const v = (sh.cells[r - 1 + i] || [])[c - 1 + j];
                row.push(v === undefined || v === null ? "" : String(v));
              }
              out.push(row);
            }
            return out;
          },
          getBackgrounds: () => {
            const out = [];
            for (let i = 0; i < nr; i++) {
              const row = [];
              for (let j = 0; j < nc; j++) row.push(sh.bgs[(r + i) + ":" + (c + j)] || "#ffffff");
              out.push(row);
            }
            return out;
          },
          setBackgrounds: () => { mark("setBackgrounds"); },
          setValues: (vals) => {
            mark("setValues");
            for (let i = 0; i < nr; i++) {
              sh.cells[r - 1 + i] = sh.cells[r - 1 + i] || [];
              for (let j = 0; j < nc; j++) {
                const v = vals[i][j];
                const fmt = sh.formats[(r + i) + ":" + (c + j)];
                if (fmt !== "@" && typeof v === "string" && /^(=|\d{4}-\d{2}-\d{2}$|\d{1,2}:\d{2}$)/.test(v)) {
                  env.warnings.push("Лист " + sh.name + ": ячейка без текстового формата получит «" + v + "»");
                }
                if (typeof v !== "string" && v !== "" && v !== undefined && v !== null) {
                  env.warnings.push("Лист " + sh.name + ": записано не текстом: " + typeof v);
                }
                sh.cells[r - 1 + i][c - 1 + j] = v;
              }
            }
          },
          setNumberFormat: (f) => {
            mark("setNumberFormat");
            for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) sh.formats[(r + i) + ":" + (c + j)] = f;
          },
          setFontWeight: () => { mark("setFontWeight"); },
          getDataValidations: () => {
            const out = [];
            for (let i = 0; i < nr; i++) {
              const row = [];
              for (let j = 0; j < nc; j++) {
                const list = sh.lists[(r + i) + ":" + (c + j)];
                if (!list) row.push(null);
                else row.push({
                  getCriteriaType: () => sandbox.SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST,
                  getCriteriaValues: () => [list.slice(), true]
                });
              }
              out.push(row);
            }
            return out;
          },
          getDataValidation: () => {
            const list = sh.lists[r + ":" + c];
            if (!list || nr !== 1 || nc !== 1) return null;
            return {
              getCriteriaType: () => sandbox.SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST,
              getCriteriaValues: () => [list.slice(), true]
            };
          },
          setValue: (v) => {
            mark("setValue");
            env.mopWrites.push({ sheet: sh.name, row: r, col: c, value: v });
            sh.cells[r - 1] = sh.cells[r - 1] || [];
            sh.cells[r - 1][c - 1] = v;
          }
        };
        return range;
      }
    };
    return sh;
  }

  function makeBook(id) {
    const sheets = [];
    return {
      getId: () => id,
      getSheets: () => sheets.map((s) => s.api),
      getSheetByName: (n) => { const s = sheets.find((x) => x.name === n); return s ? s.api : null; },
      insertSheet: (n) => {
        const s = makeSheet(n);
        s.external = true;
        sheets.push(s);
        return s.api;
      },
      _sheets: sheets
    };
  }

  const ssApi = {
    getId: () => "mock-spreadsheet-id",
    getSheets: () => env.sheets.map((s) => s.api),
    getSheetByName: (n) => { const s = env.sheets.find((x) => x.name === n); return s ? s.api : null; },
    insertSheet: (n) => { const s = makeSheet(n); env.sheets.push(s); return s.api; }
  };
  env.sheets.push(makeSheet("Лист1"));

  const ui = {
    ButtonSet: { OK_CANCEL: "OK_CANCEL" },
    Button: { OK: "OK" },
    alert: (m) => { env.alerts.push(String(m)); },
    prompt: () => {
      const a = env.uiAnswers.shift();
      return { getSelectedButton: () => (a === null || a === undefined ? "CANCEL" : "OK"), getResponseText: () => (a === null || a === undefined ? "" : a) };
    },
    createMenu: () => { const m = { addItem: () => m, addToUi: () => {} }; return m; },
    showModalDialog: (html, title) => { env.dialogs.push({ html: html.html, title }); }
  };

  function tgFetch(method, payload) {
    const t = env.tg;
    t.calls.push(method);
    if (method === "getMe") return { ok: true, result: { username: t.botUsername } };
    if (method === "deleteWebhook") { t.webhookDeleted = true; return { ok: true, result: true }; }
    if (method === "getUpdates") {
      const off = Number(payload.offset) || 0;
      const list = t.updates.filter((u) => u.update_id >= off).slice(0, payload.limit || 100);
      return { ok: true, result: list };
    }
    if (method === "sendMessage") {
      t.sent.push({ chat_id: String(payload.chat_id), text: payload.text });
      return { ok: true, result: {} };
    }
    return { ok: false, description: "unknown" };
  }

  const sandbox = {
    console, Date, JSON, Math, Object, String, Number, Array, RegExp, Error, encodeURIComponent,
    Logger: { log: (m) => env.logs.push(String(m)) },
    Session: { getScriptTimeZone: () => env.scriptTz },
    Utilities: {
      formatDate: (d, tz, p) => fmtDate(d, tz, p),
      getUuid: () => crypto.randomUUID()
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in env.props ? env.props[k] : null),
        setProperty: (k, v) => { env.props[k] = String(v); },
        deleteProperty: (k) => { delete env.props[k]; },
        getProperties: () => ({ ...env.props })
      })
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: {
      MimeType: { TEXT: "TEXT" },
      createTextOutput: (s) => ({ getContent: () => s, setMimeType() { return this; } })
    },
    HtmlService: { createHtmlOutput: (html) => { const o = { html, setWidth() { return o; }, setHeight() { return o; } }; return o; } },
    SpreadsheetApp: {
      DataValidationCriteria: { VALUE_IN_LIST: "VALUE_IN_LIST", VALUE_IN_RANGE: "VALUE_IN_RANGE" },
      getActiveSpreadsheet: () => ssApi,
      openById: (id) => {
        if (id === ssApi.getId()) return ssApi;
        if (!env.books[id]) env.books[id] = makeBook(id);
        return env.books[id];
      },
      getUi: () => ui
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => {
          const hit = env.cache[k];
          if (!hit) return null;
          if (hit.exp < Date.now()) { delete env.cache[k]; return null; }
          return hit.v;
        },
        put: (k, v, sec) => {
          const ttl = Number(sec) > 0 ? Number(sec) : 120;
          env.cache[k] = { v: String(v), exp: Date.now() + ttl * 1000 };
        },
        remove: (k) => { delete env.cache[k]; }
      })
    },
    UrlFetchApp: {
      fetch: (url, o) => {
        const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
        if (!m) throw new Error("unexpected url");
        if (env.tg.token !== null && m[1] !== env.tg.token) {
          return { getContentText: () => JSON.stringify({ ok: false, description: "Unauthorized" }) };
        }
        return { getContentText: () => JSON.stringify(tgFetch(m[2], o.payload || {})) };
      }
    },
    ScriptApp: {
      getService: () => ({ getUrl: () => env.execUrl || "https://script.google.com/macros/s/MOCK/exec" }),
      getProjectTriggers: () => env.triggers.map((t) => ({ getHandlerFunction: () => t.fn, _t: t })),
      deleteTrigger: (tr) => { env.triggers = env.triggers.filter((t) => t !== tr._t); },
      newTrigger: (fn) => {
        const t = { fn };
        const b = {
          timeBased: () => b,
          everyDays: (n) => { t.everyDays = n; return b; },
          everyMinutes: (n) => { t.everyMinutes = n; return b; },
          atHour: (h) => { t.hour = h; return b; },
          nearMinute: (m) => { t.minute = m; return b; },
          create: () => { env.triggers.push(t); return t; }
        };
        return b;
      }
    }
  };
  vm.createContext(sandbox);
  const code = fs.readFileSync(path.join(__dirname, "..", "Code.gs"), "utf8");
  vm.runInContext(code, sandbox, { filename: "Code.gs" });
  sandbox.now_ = () => new Date(env.now);

  env.ctx = sandbox;
  env.makeSheet = makeSheet;
  env.book = (id) => {
    if (!env.books[id]) env.books[id] = makeBook(id);
    return env.books[id];
  };
  env.externalSheet = (id, name) => {
    const book = env.book(id);
    let sh = book._sheets.find((s) => s.name === name);
    if (!sh) {
      sh = makeSheet(name);
      sh.external = true;
      sh.maxCols = 42;
      sh.max = 200;
      book._sheets.push(sh);
    }
    return sh;
  };
  env.putExt = (id, name, r, c, value, bg) => {
    const sh = env.externalSheet(id, name);
    sh.cells[r - 1] = sh.cells[r - 1] || [];
    sh.cells[r - 1][c - 1] = value;
    if (bg) sh.bgs[r + ":" + c] = bg;
  };
  env.setExtList = (id, name, r, c, list) => {
    const sh = env.externalSheet(id, name);
    sh.lists[r + ":" + c] = list.slice();
  };
  env.call = (body) => {
    const out = sandbox.doPost({ postData: { contents: JSON.stringify(body) } });
    return JSON.parse(out.getContent());
  };
  env.keyOf = (id) => env.props["K_" + id];
  env.setNow = (iso) => { env.now = new Date(iso); };
  env.setup = (token) => {
    env.uiAnswers.push(token === undefined ? "123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" : token);
    env.tg.token = token === undefined ? "123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" : token;
    sandbox.setup();
    const people = sandbox.loadPeople_();
    const owner = people.find((p) => p.role === "owner");
    return { ownerId: owner.id, ownerKey: env.keyOf(owner.id) };
  };
  return env;
}

module.exports = { createEnv };
