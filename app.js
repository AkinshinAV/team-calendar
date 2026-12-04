(function () {
  "use strict";

  /* ---------- утилиты ---------- */
  const $ = (s) => document.querySelector(s);
  const DOW = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
  const MON = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
  const MON_LONG = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const COLORS = ["#2F5D4A", "#A33B32", "#B7791F", "#3E5C7A", "#7A4B6B", "#2B7A7A", "#6B7A2F", "#8A5A3C", "#4A545B"];
  const SYNC_MS = 20000;
  const DAY_START = 540, DAY_END = 1200;

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    if (props) for (const k in props) {
      const v = props[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k === "style") n.style.cssText = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (k === "value") n.value = v;
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return n;
  }
  const pad = (n) => (n < 10 ? "0" + n : String(n));
  const fmtMin = (m) => pad(Math.floor(m / 60)) + ":" + pad(m % 60);
  const toMin = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : -1; };
  const utc = (ds, n = 0) => { const p = ds.split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); };
  const addDays = (ds, n) => utc(ds, n).toISOString().slice(0, 10);
  const dow = (ds) => utc(ds).getUTCDay();
  const dayNum = (ds) => Number(ds.slice(8, 10));
  const monShort = (ds) => MON[Number(ds.slice(5, 7)) - 1];
  const monLong = (ds) => MON_LONG[Number(ds.slice(5, 7)) - 1];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const durText = (m) => { const h = Math.floor(m / 60), r = m % 60; return (h ? h + " ч" : "") + (h && r ? " " : "") + (r ? r + " мин" : ""); };
  const tint = (hex, a) => {
    const n = parseInt(hex.slice(1), 16), bg = [247, 246, 243], c = [n >> 16, (n >> 8) & 255, n & 255];
    return "rgb(" + c.map((v, i) => Math.round(bg[i] + (v - bg[i]) * a)).join(",") + ")";
  };
  const colorOf = (ci) => COLORS[(ci || 0) % COLORS.length];
  const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone = () => window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  const isWide = () => window.matchMedia("(min-width: 900px)").matches;

  const ERR = {
    forbidden: "Доступ отключён или ссылка устарела",
    no_rights: "Нет прав на это действие",
    overlap: "Это время уже занято",
    bad_time: "Проверьте время: с 9:00 до 20:00, шаг 5 минут",
    bad_date: "Неверная дата",
    bad_name: "Введите имя",
    bad_telegram: "Telegram-username: 4–32 символа, латиница, цифры и _",
    bad_person: "Человек не найден",
    bad_role: "Неверная роль",
    bad_section: "Неверная секция",
    not_found: "Запись не найдена, обновите страницу",
    no_token: "Токен бота ещё не указан в таблице",
    tg_error: "Telegram не ответил, попробуйте позже",
    bad_response: "Нет связи с таблицей",
    network: "Нет связи",
    bad_mop: "Такого МОП нет в списке таблицы",
    ambiguous: "В таблице две одинаковые строки, МОП не записан",
    mop_col: "Колонка МОП в этом листе не AK, запись остановлена",
    no_sheet: "Листа на этот месяц ещё нет",
    bad_project: "Ссылка на проект: начните с https://, без пробелов",
    bad_status: "Такого статуса нет",
    bad_key: "Встреча не найдена",
    bad_text: "Текст похож на формулу и не сохранён",
    read: "Таблица КЦ сейчас не открылась"
  };
  const errText = (code) => ERR[code] || "Ошибка: " + code;

  /* ---------- состояние ---------- */
  const LS_CFG = "tc-cfg", LS_CACHE = "tc-cache", LS_PERSON = "tc-person", LS_HINT = "tc-hint-off", LS_SEC = "tc-sec", LS_VIEW = "tc-view";
  let cfg = null;
  let data = null;
  let fetchedAt = 0;
  let view = { date: null, start: null, person: "self" };
  let syncing = false, syncQueued = false;
  let dataVer = 0;          // растёт при локальном изменении; устаревший sync не затирает доску
  let openedViaLink = false;
  let lastSig = "";
  let sec = null;            // текущая секция: "k" (Кухни) или "r" (Ремонт); null — старый сервер без секций
  const secCache = {};       // последние ответы по секциям, чтобы переключение было мгновенным
  try { sec = localStorage.getItem(LS_SEC) || null; } catch (e) {}
  const hasSecs = () => !!(data && data.secs && data.secs.length);
  const multiSec = () => !!(data && data.secs && data.secs.length > 1);
  const secName = (id) => { const s = data && data.secs && data.secs.find((x) => x.id === id); return s ? s.name : (id === "r" ? "Ремонт" : "Кухни"); };

  let viewHidden = [];       // id людей, скрытых в режиме «Все» для текущей секции
  let viewServer = false;    // сервер поддерживает saveView (есть поле viewHidden)
  let viewDirty = false;
  let viewSaveTimer = 0;
  let viewMenuOpen = false;

  function viewSecKey() { return (data && data.sec) || sec || "k"; }
  function loadLocalHidden(key) {
    try {
      const o = JSON.parse(localStorage.getItem(LS_VIEW) || "{}");
      return Array.isArray(o[key]) ? o[key].map(String) : [];
    } catch (e) { return []; }
  }
  function saveLocalHidden(key, ids) {
    try {
      const o = JSON.parse(localStorage.getItem(LS_VIEW) || "{}");
      o[key] = ids;
      localStorage.setItem(LS_VIEW, JSON.stringify(o));
    } catch (e) {}
  }
  function adoptHidden(res, fromServer) {
    const key = (res && res.sec) || viewSecKey();
    if (fromServer && Array.isArray(res.viewHidden)) {
      viewServer = true;
      if (!viewDirty) viewHidden = res.viewHidden.map(String);
      saveLocalHidden(key, viewHidden);
    } else if (!fromServer || !viewDirty) {
      viewHidden = loadLocalHidden(key);
    }
  }
  const isHidden = (id) => viewHidden.indexOf(id) !== -1;
  function allPeopleList() {
    if (!data) return [];
    const m = me();
    const list = data.people.filter((p) => !p.deleted || data.entries.some((e) => e.p === p.id && e.d === view.date));
    list.sort((a, b) => (a.id === m.id ? -1 : b.id === m.id ? 1 : a.ci - b.ci));
    return list;
  }
  function visiblePeople() { return allPeopleList().filter((p) => !isHidden(p.id)); }

  const todayStr = () => (data ? data.today : new Date().toISOString().slice(0, 10));
  const me = () => data && data.me;
  const personById = (id) => data && data.people.find((p) => p.id === id);

  function loadCfg() { try { const c = JSON.parse(localStorage.getItem(LS_CFG)); if (c && c.url && c.key) cfg = c; } catch (e) {} }
  function saveCfg(c) { cfg = c; localStorage.setItem(LS_CFG, JSON.stringify(c)); }

  function parseLink(text) {
    if (!text) return null;
    try {
      const i = text.indexOf("#");
      const q = new URLSearchParams(i === -1 ? text : text.slice(i + 1));
      const url = (q.get("u") || "").trim(), key = (q.get("k") || "").trim();
      const okUrl = /^https:\/\/script\.google(usercontent)?\.com\/.+\/exec$/.test(url) || /^http:\/\/(localhost|127\.0\.0\.1):\d+\/exec$/.test(url);
      if (okUrl && /^[A-Za-z0-9_-]{32,128}$/.test(key)) return { url, key };
    } catch (e) {}
    return null;
  }
  const linkFor = (key) => location.origin + location.pathname + "#u=" + encodeURIComponent(cfg.url) + "&k=" + key;
  const personalLink = () => (cfg ? linkFor(cfg.key) : "");

  async function post(payload, timeout = 30000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(cfg.url, {
        method: "POST", mode: "cors", redirect: "follow", signal: ctrl.signal,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(Object.assign({ key: cfg.key, sec: sec || undefined }, payload))
      });
      const text = await res.text();
      try { return JSON.parse(text); } catch (e) { return { ok: false, error: "bad_response" }; }
    } catch (e) {
      return { ok: false, error: "network" };
    } finally { clearTimeout(timer); }
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    try {
      const ta = el("textarea", { style: "position:fixed;opacity:0;left:0;top:0" });
      ta.value = text; document.body.append(ta); ta.focus(); ta.select();
      const ok = document.execCommand("copy"); ta.remove(); return ok;
    } catch (e) { return false; }
  }
  let toastTimer = 0;
  function toast(text) {
    const t = $("#toast"); t.textContent = text; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  /* ---------- синхронизация ---------- */
  function setStatus(kind, text) {
    const s = $("#syncStatus");
    s.hidden = !text; s.textContent = text || ""; s.className = "sync-status" + (kind === "err" ? " err" : "");
  }

  async function syncNow() {
    if (!cfg) return;
    if (syncing) { syncQueued = true; return; }
    if (!navigator.onLine) { setStatus("err", "Офлайн"); return; }
    syncing = true;
    const asked = sec;
    const ver = dataVer;
    const res = await post({ action: "sync", from: view.start || undefined, to: view.start ? addDays(view.start, 6) : undefined });
    syncing = false;
    if (dataVer !== ver) {                 // пока ждали, запись уже изменили локально — этот ответ может быть старым
      if (syncQueued) { syncQueued = false; syncNow(); }
      return;
    }
    if (res.ok && asked !== sec) { syncNow(); return; }   // пока ждали ответ, переключили секцию — ответ устарел
    if (!res.ok) {
      if (res.error === "forbidden") { showForbidden(); return; }
      if (!data && res.error === "bad_response") { stopPolling(); showConnect("Сервер календаря по этой ссылке не отвечает — похоже, в ссылке неверный адрес скрипта. Попроси у владельца актуальную ссылку и вставь её."); return; }
      setStatus("err", res.error === "network" ? "Нет связи" : "Ошибка");
      return;
    }
    setStatus("ok", "");
    applyData(res);
    if (syncQueued) { syncQueued = false; syncNow(); }
  }

  function snapshotEntries() { return data && data.entries ? data.entries.slice() : []; }
  function restoreEntries(prev) {
    if (!data) return;
    dataVer++;
    data.entries = prev;
    lastSig = "";
    renderAll();
  }
  function hasSyncPayload(res) { return !!(res && res.ok && res.people && Array.isArray(res.entries)); }
  function applyLocalEntries() {
    lastSig = "";
    try { localStorage.setItem(LS_CACHE, JSON.stringify(data)); } catch (e) {}
    renderAll();
  }
  // Мгновенно правит доску до ответа сервера. dataVer не даёт параллельному опросу вернуть старую запись.
  function localUpsert(entry) {
    if (!data || !entry) return;
    dataVer++;
    const i = data.entries.findIndex((e) => e.id === entry.id);
    if (i >= 0) data.entries[i] = entry;
    else data.entries.push(entry);
    applyLocalEntries();
  }
  function localRemove(id) {
    if (!data) return;
    dataVer++;
    data.entries = data.entries.filter((e) => e.id !== id);
    applyLocalEntries();
  }
  function afterWrite(res, fallback) {
    if (hasSyncPayload(res)) applyData(res);
    else { if (fallback) fallback(); syncNow(); }
  }

  function applyData(res) {
    const first = !data;
    data = res; fetchedAt = Date.now();
    if (res.sec) {
      sec = res.sec; secCache[res.sec] = { res, at: fetchedAt };
      try { localStorage.setItem(LS_SEC, res.sec); } catch (e) {}
    }
    adoptHidden(res, true);
    try { localStorage.setItem(LS_CACHE, JSON.stringify(res)); } catch (e) {}
    if (first) initView();
    const sig = JSON.stringify([res.entries, res.people, res.me, res.today, res.manage, res.settings, res.sec, res.secs, res.viewHidden, viewHidden, res.slots, res.visits, res.dayOff, res.meetings, res.meetStatuses]);
    if (sig === lastSig) return;
    lastSig = sig;
    renderAll();
    if (modalStack.length && modalRefresh) modalRefresh();
  }

  function initView() {
    const t = todayStr();
    view.date = t; view.start = addDays(t, -1);
    let p = "self";
    try { p = localStorage.getItem(LS_PERSON) || "self"; } catch (e) {}
    view.person = p;
  }

  /* ---------- права (зеркало серверных, только для интерфейса) ---------- */
  function canEdit(pid, date) {
    const m = me(); if (!m) return false;
    const p = personById(pid); if (!p || p.deleted) return false;
    if (m.perms.editAll) return true;
    return pid === m.id && date >= todayStr();
  }
  const canSeeOthers = () => me().perms.seeAll && data.people.length > 1;
  function minDate() {
    if (view.person === "self" || view.person === me().id) return "0000-00-00";
    if (me().perms.archive) return "0000-00-00";
    return addDays(todayStr(), -1);
  }
  function viewPerson() {
    if (view.person === "self") return me().id;
    if (view.person === "all") return "all";
    return personById(view.person) ? view.person : me().id;
  }
  const mode = () => (isWide() && viewPerson() !== "all" ? "week" : "day");

  /* ---------- отрисовка ---------- */
  function renderAll() {
    if (!data) return;
    $("#top").hidden = false; $("#boardWrap").hidden = false; $("#connect").hidden = true;
    renderTop(); renderSections(); renderViewFilter(); renderMeetings(); renderSlots(); renderBoard(); renderHints(); renderFab();
  }

  /* ---------- секции: Кухни / Ремонт ---------- */
  function renderSections() {
    const seg = $("#secSeg"), title = $("#appTitle");
    const multi = multiSec();
    seg.hidden = !multi;
    $("#top").classList.toggle("has-seg", multi);
    // одна секция, и это не кухня: подписываем, где мы; иначе заголовок прежний
    title.textContent = hasSecs() && !multi && data.sec === "r" ? "Занятость ремонта" : "Занятость";
    if (!multi) { seg.replaceChildren(); return; }
    seg.replaceChildren(...data.secs.map((s) => el("button", {
      type: "button", role: "tab", "aria-selected": s.id === data.sec ? "true" : "false", "data-sec": s.id,
      onclick: () => setSec(s.id)
    }, s.name)));
  }

  function setSec(id) {
    if (!multiSec() || id === sec) return;
    sec = id;
    try { localStorage.setItem(LS_SEC, id); } catch (e) {}
    view.person = "self";
    try { localStorage.setItem(LS_PERSON, "self"); } catch (e) {}
    viewMenuOpen = false; viewDirty = false;
    const c = secCache[id];
    if (c) { data = c.res; fetchedAt = c.at; adoptHidden(data, Array.isArray(data.viewHidden)); }
    else {
      const m = data.people.find((p) => p.id === data.me.id);
      data = Object.assign({}, data, { sec: id, entries: [], people: m ? [m] : [] });
      adoptHidden(data, false);
    }
    lastSig = "";
    view.date = todayStr(); view.start = addDays(todayStr(), -1);
    renderAll();
    syncNow();
  }

  function dayCaption(d) {
    const t = todayStr();
    if (d === t) return "сегодня";
    if (d === addDays(t, -1)) return "вчера";
    if (d === addDays(t, 1)) return "завтра";
    return d < t ? "архив" : "";
  }

  function renderTop() {
    const t = todayStr(), md = mode(), pickable = canSeeOthers();
    const sel = $("#personSel");
    sel.hidden = !pickable;
    if (pickable) {
      const cur = viewPerson(), m = me();
      sel.replaceChildren();
      sel.append(el("option", { value: m.id, text: "Я — " + m.name }));
      data.people.filter((p) => p.id !== m.id && !p.deleted).forEach((p) => sel.append(el("option", { value: p.id, text: p.name })));
      sel.append(el("option", { value: "all", text: "Все сотрудники" }));
      const gone = data.people.filter((p) => p.deleted);
      if (gone.length) {
        const g = el("optgroup", { label: "Удалённые (архив)" });
        gone.forEach((p) => g.append(el("option", { value: p.id, text: p.name })));
        sel.append(g);
      }
      sel.value = cur;
    }
    const lab = $("#dayLabel"); lab.replaceChildren();
    if (md === "week") {
      const a = view.start, b = addDays(view.start, 6);
      const same = a.slice(5, 7) === b.slice(5, 7);
      lab.append(el("b", { text: dayNum(a) + (same ? "" : " " + monShort(a)) + " – " + dayNum(b) + " " + monShort(b) }));
      lab.append(el("span", { text: b < t ? "архив" : "\u00a0" }));
    } else {
      const d = view.date;
      lab.append(el("b", { text: cap(DOW[dow(d)]) + ", " + dayNum(d) + " " + monLong(d) }));
      lab.append(el("span", { text: dayCaption(d) || "\u00a0" }));
    }
    const lim = minDate();
    const prevTarget = md === "week" ? addDays(view.start, -7) : addDays(view.date, -1);
    $("#prevBtn").disabled = md === "week" ? addDays(prevTarget, 6) < lim : prevTarget < lim;
    const onToday = md === "week" ? view.start === addDays(t, -1) : (view.date === t && view.start === addDays(t, -1));
    $("#todayBtn").disabled = onToday;
    const strip = $("#strip"); strip.replaceChildren();
    strip.hidden = md !== "day";
    if (md === "day") {
      const vp = viewPerson();
      for (let i = 0; i < 7; i++) {
        const d = addDays(view.start, i);
        const has = data.entries.some((e) => e.d === d && (vp === "all" ? !isHidden(e.p) : e.p === vp));
        strip.append(el("button", {
          type: "button", class: "chip" + (d === view.date ? " sel" : "") + (d === t ? " today" : "") + (d < t ? " past" : ""),
          disabled: d < lim, onclick: () => setDate(d)
        }, el("span", { text: DOW[dow(d)] }), el("b", { text: dayNum(d) }), has ? el("i") : null));
      }
    }
    renderPickRow();
  }

  function renderPickRow() {
    const badge = $("#roBadge"), vp = viewPerson();
    let ro;
    if (mode() === "week") ro = !Array.from({ length: 7 }, (_, i) => addDays(view.start, i)).some((d) => canEdit(vp, d));
    else if (vp === "all") ro = !data.people.some((p) => canEdit(p.id, view.date));
    else ro = !canEdit(vp, view.date);
    badge.hidden = !ro;
    badge.textContent = "Только просмотр";
    $("#personPick").hidden = $("#personSel").hidden && !ro;
  }

  function renderViewFilter() {
    const box = $("#viewFilter");
    const show = canSeeOthers() && viewPerson() === "all";
    box.hidden = !show;
    $("#top").classList.toggle("has-filter", show);
    if (!show) { viewMenuOpen = false; box.replaceChildren(); return; }
    const all = allPeopleList();
    const vis = all.filter((p) => !isHidden(p.id)).length;
    const btn = el("button", {
      type: "button", class: "view-filter-btn", id: "viewFilterBtn",
      "aria-expanded": viewMenuOpen ? "true" : "false", "aria-haspopup": "true",
      onclick: (ev) => { ev.stopPropagation(); viewMenuOpen = !viewMenuOpen; renderViewFilter(); }
    }, el("span", { text: vis === all.length ? "Кого показать" : "Показаны " + vis + " из " + all.length }),
      el("span", { class: "muted", text: viewMenuOpen ? "▴" : "▾" }));
    box.replaceChildren(btn);
    if (!viewMenuOpen) return;
    const menu = el("div", { class: "view-filter-menu", role: "group", "aria-label": "Кого показать", onclick: (ev) => ev.stopPropagation() });
    const toggleAll = el("input", { type: "checkbox" });
    toggleAll.checked = vis === all.length;
    toggleAll.indeterminate = vis > 0 && vis < all.length;
    toggleAll.addEventListener("change", () => setHiddenMany(all.map((p) => p.id), !toggleAll.checked));
    menu.append(el("label", { class: "check vf-all" }, toggleAll, "Все"));
    all.forEach((p) => {
      const cb = el("input", { type: "checkbox" });
      cb.checked = !isHidden(p.id);
      cb.addEventListener("change", () => setHidden(p.id, !cb.checked));
      menu.append(el("label", { class: "check" }, cb, p.name + (p.id === me().id ? " (я)" : "") + (p.deleted ? " (архив)" : "")));
    });
    box.append(menu);
  }

  function setHidden(id, hide) {
    const next = hide ? viewHidden.concat([id]) : viewHidden.filter((x) => x !== id);
    commitHidden(next);
  }
  function setHiddenMany(ids, hide) {
    commitHidden(hide ? ids.slice() : []);
  }
  function commitHidden(ids) {
    const seen = {};
    viewHidden = ids.filter((id) => (seen[id] ? false : (seen[id] = true)));
    viewDirty = true;
    saveLocalHidden(viewSecKey(), viewHidden);
    renderAll();
    queueSaveView();
  }
  function queueSaveView() {
    clearTimeout(viewSaveTimer);
    viewSaveTimer = setTimeout(async () => {
      const hidden = viewHidden.slice();
      const res = await post({ action: "saveView", hidden: hidden });
      if (res.ok) {
        viewServer = true;
        if (Array.isArray(res.hidden) && !viewDirty) viewHidden = res.hidden.map(String);
        // если пользователь успел снова поменять — не затираем, просто подтверждаем успешную отправку этого снимка
        if (viewHidden.join("\0") === hidden.join("\0")) viewDirty = false;
        saveLocalHidden(viewSecKey(), viewHidden);
      } else if (res.error === "bad_action") {
        viewServer = false; viewDirty = false;
      }
    }, 400);
  }
  document.addEventListener("click", () => { if (viewMenuOpen) { viewMenuOpen = false; renderViewFilter(); } });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && viewMenuOpen) { viewMenuOpen = false; renderViewFilter(); } });

  function slotsVisible() {
    if (!data || !data.slots) return false;
    if (data.sec === "r") return false;
    const m = me();
    if (!m) return false;
    if (m.role !== "owner" && m.role !== "admin") return false;
    return viewPerson() === "all";
  }
  function isDayOff(pid, date) {
    if (!data || data.sec === "r" || !data.dayOff) return false;
    const list = data.dayOff[pid];
    return Array.isArray(list) && list.indexOf(date) !== -1;
  }
  const SLOT_FILL = { f: "#ffffff", b: "#0000FF", l: "#EAD1DC", t: "#00FFFF", m: "#E4E2DC" };
  const SLOT_WORD = { f: "свободен", b: "нельзя занимать", l: "Людмила", t: "Татьяна", m: "нет данных", o: "" };
  function safeCssHex(v, fallback) {
    return /^#[0-9A-F]{6}$/.test(v || "") ? v : fallback;
  }
  function slotInk(bg) {
    const n = parseInt(bg.slice(1), 16);
    const y = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    return y < 150 ? "#ffffff" : "#1F2A28";
  }
  function slotsTitle(s) {
    const names = (s.sheets && s.sheets.length) ? s.sheets : (s.missing || []);
    if (!names.length) return "Слоты КЦ";
    return "Слоты КЦ · " + names.map((n) => "«" + n + "»").join(", ");
  }
  function slotsWhen(at) {
    if (!at || at.length < 16) return "";
    const d = at.slice(0, 10);
    return "данные на " + Number(d.slice(8, 10)) + " " + monLong(d) + ", " + at.slice(11, 16) + " МСК";
  }
  function slotsFailText(s) {
    if (s.error === "no_sheet") {
      const name = (s.missing && s.missing[0]) ? s.missing[0] : "этого месяца";
      return "Листа «" + name + "» нет. Блок заполнится, когда лист появится. Это не «свободно».";
    }
    return "Таблица слотов сейчас не открылась. Это не значит, что время свободно.";
  }
  function slotsFoot(s) {
    if ((s.days || []).some((d) => d.miss)) return "Серые клетки — нет данных, это не «свободно».";
    return "";
  }
  function renderKcNotes() {
    const notes = [];
    const add = (arr) => { if (!arr) return; arr.forEach((t) => { if (t && notes.indexOf(t) < 0) notes.push(t); }); };
    if (data.slots) add(data.slots.notes);
    if (data.visits) add(data.visits.notes);
    if (!notes.length) return null;
    return el("div", { class: "kc-notes" }, ...notes.map((t) => el("p", { text: t })));
  }
  function slotCellEl(cell, edge) {
    const k = cell && cell.k ? cell.k : "m";
    const bg = k === "o" && cell.c ? safeCssHex(cell.c, "#E4E2DC") : (SLOT_FILL[k] || "#E4E2DC");
    let tip = SLOT_WORD[k] || "";
    if (cell && cell.t) tip = tip ? tip + ", " + cell.t : cell.t;
    return el("div", {
      class: "sc" + (edge ? " g0" : ""),
      style: "background:" + bg + ";color:" + slotInk(bg),
      title: tip
    }, cell && cell.t ? cell.t : "");
  }
  function slotsLegend() {
    const item = (k, word) => el("span", {}, el("i", { class: "sw k-" + k }), word);
    return el("div", { class: "slots-leg" },
      item("f", "свободен"), item("l", "Людмила"), item("t", "Татьяна"), item("b", "нельзя занимать"),
      el("span", { class: "slots-leg-note", text: "время в ячейке — замер уже стоит" }));
  }
  function mopOptions(date, current) {
    const key = date.slice(0, 7);
    const base = (data.visits && data.visits.lists && data.visits.lists[key]) || [];
    const opts = base.slice();
    if (current && opts.indexOf(current) < 0) opts.push(current);
    return opts;
  }
  async function changeMop(item, date, value, select) {
    const prev = item.mop || "";
    if (value === prev) return;
    select.disabled = true;
    const res = await post({
      action: "setMop", withSync: true,
      from: view.start, to: addDays(view.start, 6),
      date: date, time: item.t, name: item.name, mop: value
    });
    if (!res.ok) {
      select.value = prev;
      select.disabled = false;
      toast(errText(res.error));
      return;
    }
    if (res.validation) toast("Записано. В списке ячейки AK этого кода нет, таблица может пометить ячейку.");
    if (hasSyncPayload(res)) applyData(res);
    else { item.mop = value; select.disabled = false; renderSlots(); }
  }
  function renderVisits() {
    const v = data.visits;
    if (!v) return null;
    const d = view.date;
    const box = el("div", { class: "visits" },
      el("div", { class: "visits-h", text: "Замеры · " + cap(DOW[dow(d)]) + ", " + dayNum(d) + " " + monLong(d) }));
    if (!v.ok) {
      let msg = "Список замеров сейчас не открылся.";
      if (v.error === "no_sheet") msg = "Листа с замерами на этот месяц нет. Уже открытый месяц при этом остаётся.";
      if (v.error === "ambiguous") msg = "Несколько похожих листов, список не выбран.";
      box.append(el("p", { class: "visits-empty", text: msg }));
      return box;
    }
    if (v.missingMonths && v.missingMonths.indexOf(d.slice(0, 7)) >= 0) {
      const title = (v.missing && v.missing[0]) ? v.missing[0] : "этого месяца";
      box.append(el("p", { class: "visits-empty", text: "Листа «" + title + "» ещё нет. Дни, для которых лист есть, показываются как раньше." }));
      return box;
    }
    const list = (v.byDay && v.byDay[d]) || [];
    if (!list.length) {
      box.append(el("p", { class: "visits-empty", text: "На этот день замеров нет." }));
      return box;
    }
    const editable = !!(v.lists && v.lists[d.slice(0, 7)]);
    box.append(el("div", { class: "vhead" },
      el("span", { text: "Время" }), el("span", { text: "Имя" }), el("span", { text: "Формат" }),
      el("span", { text: "Адрес" }), el("span", { text: "МППТ" }), el("span", { text: "Статус" }), el("span", { text: "МОП" })));
    list.forEach((item) => {
      let mopCtl = el("span", { class: "vmop", text: item.mop || "—" });
      if (editable) {
        const opts = mopOptions(d, item.mop || "");
        const sel = el("select", { "aria-label": "МОП, " + (item.name || "") });
        if (!item.mop) sel.append(el("option", { value: "", text: "—" }));
        opts.forEach((code) => sel.append(el("option", { value: code, text: code })));
        sel.value = item.mop || "";
        sel.addEventListener("change", () => { if (sel.value) changeMop(item, d, sel.value, sel); });
        mopCtl = sel;
      }
      const sub = [item.fmt, item.addr, item.mppt, item.st].filter(Boolean).join(" · ");
      box.append(el("div", { class: "vrow" },
        el("span", { class: "vt", text: item.t || "—" }),
        el("span", { class: "vn", text: item.name || "" }),
        el("span", { class: "vf", text: item.fmt || "" }),
        el("span", { class: "va", title: item.addr || "", text: item.addr || "" }),
        el("span", { class: "vm", text: item.mppt || "" }),
        el("span", { class: "vs", text: item.st || "" }),
        mopCtl,
        sub ? el("span", { class: "sub", text: sub }) : null));
    });
    return box;
  }
  function ruDot(ds) {
    if (!ds || ds.length < 10) return ds || "—";
    return ds.slice(8, 10) + "." + ds.slice(5, 7) + "." + ds.slice(0, 4);
  }
  function renderMeetings() {
    const host = $("#meetHost");
    if (!host) return;
    const pack = data && data.meetings;
    if (!pack || data.sec === "r") { host.hidden = true; host.replaceChildren(); return; }
    host.hidden = false;
    const title = pack.bound ? "Мои встречи · " + pack.mop + (pack.mopName ? " " + pack.mopName : "") : "Мои встречи";
    const box = el("section", { class: "meet", id: "meetings", "aria-label": "Встречи менеджера" }, el("h2", { text: title }));
    if (pack.note) box.append(el("p", { class: "meet-note", text: pack.note }));
    if (!pack.ok) {
      box.append(el("p", { class: "meet-note", text: pack.note || "Список встреч сейчас не открылся." }));
      host.replaceChildren(box);
      return;
    }
    if (!pack.bound) { host.replaceChildren(box); return; }
    const rows = pack.rows || [];
    if (!rows.length) {
      box.append(el("p", { class: "meet-note", text: "Замеров с вашим кодом пока нет." }));
      host.replaceChildren(box);
      return;
    }
    const head = el("tr");
    ["amo", "Дата", "Заказчик", "Контакт", "Сумма", "Проект", "Комментарий", "Статус", ""].forEach((t) => head.append(el("th", { text: t })));
    const body = el("tbody");
    rows.forEach((row) => {
      const sum = el("input", { type: "text", maxlength: "40", "aria-label": "Сумма, " + (row.name || ""), value: row.sum || "" });
      const projectProps = { type: "url", maxlength: "300", placeholder: "https://", "aria-label": "Проект, " + (row.name || ""), value: row.project || "" };
      if (!row.project) projectProps.class = "need-project";
      const project = el("input", projectProps);
      const comment = el("input", { type: "text", maxlength: "500", "aria-label": "Комментарий, " + (row.name || ""), value: row.comment || "" });
      const status = el("select", { "aria-label": "Статус, " + (row.name || "") });
      status.append(el("option", { value: "", text: "—" }));
      (pack.statuses || []).forEach((s) => status.append(el("option", { value: s.id, text: s.name })));
      if (row.status && !(pack.statuses || []).some((s) => s.id === row.status)) {
        status.append(el("option", { value: row.status, text: row.statusName || row.status }));
      }
      status.value = row.status || "";
      const err = el("div", { class: "meet-err" });
      const btn = el("button", { class: "btn small", type: "button" }, "Сохранить");
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        err.textContent = "";
        const res = await post({
          action: "saveMeeting", withSync: true,
          from: view.start, to: addDays(view.start, 6),
          meet: row.key, sum: sum.value, project: project.value, comment: comment.value, status: status.value
        });
        btn.disabled = false;
        if (!res.ok) { err.textContent = errText(res.error); return; }
        if (hasSyncPayload(res)) applyData(res);
        else syncNow();
        toast("Встреча сохранена");
      });
      const when = ruDot(row.date) + (row.time ? " " + row.time : "");
      const amo = row.amo ? el("a", { href: row.amo, target: "_blank", rel: "noopener", text: "amo" }) : el("span", { class: "meet-ke", text: "—" });
      body.append(el("tr", {},
        el("td", {}, amo),
        el("td", { text: when }),
        el("td", { text: row.name || "" }),
        el("td", { text: row.phone || "—" }),
        el("td", {}, sum),
        el("td", {}, project),
        el("td", {}, comment),
        el("td", {}, status),
        el("td", {}, btn, err)));
    });
    box.append(el("div", { class: "meet-scroll" }, el("table", { class: "meet-table" }, el("thead", {}, head), body)));
    host.replaceChildren(box);
  }
  function renderSlots() {
    const host = $("#slotsHost");
    if (!host) return;
    if (!slotsVisible()) { host.hidden = true; host.replaceChildren(); return; }
    host.hidden = false;
    const s = data.slots;
    const head = el("div", { class: "slots-head" },
      el("div", { class: "slots-title", text: slotsTitle(s) }),
      el("div", { class: "slots-meta" },
        el("span", { class: "slots-ro", text: "только чтение" }),
        s.at ? el("span", { class: "slots-at", text: " · " + slotsWhen(s.at) }) : null));
    const box = el("section", { class: "slots", "aria-label": "Слоты КЦ и замеры" }, head);
    const notes = renderKcNotes();
    if (notes) box.append(notes);
    if (!s.ok) {
      box.append(el("p", { class: "slots-msg", text: slotsFailText(s) }));
      const visits = renderVisits();
      if (visits) box.append(visits);
      host.replaceChildren(box);
      return;
    }
    const days = s.days || [];
    const grid = el("div", { class: "slots-grid", style: "--slot-n:" + (days.length * 3) });
    grid.append(el("div", { class: "lab corner" }));
    days.forEach((day) => {
      const bg = day.miss ? "#E4E2DC" : safeCssHex(day.bg, "#E4E2DC");
      grid.append(el("div", {
        class: "sd",
        style: "background:" + bg + ";color:" + slotInk(bg)
      }, cap(DOW[dow(day.d)]) + " " + dayNum(day.d)));
    });
    ["10:00–11:00", "14:00–15:00", "18:00–19:00"].forEach((lab, si) => {
      grid.append(el("div", { class: "lab", text: lab }));
      days.forEach((day) => {
        const row = !day.miss && day.rows && day.rows[si] ? day.rows[si] : null;
        for (let k = 0; k < 3; k++) grid.append(slotCellEl(row ? (row[k] || { k: "m" }) : { k: "m" }, k === 0));
      });
    });
    box.append(el("div", { class: "slots-scroll" }, grid));
    box.append(slotsLegend());
    const foot = slotsFoot(s);
    if (foot) box.append(el("p", { class: "slots-msg", text: foot }));
    const visits = renderVisits();
    if (visits) box.append(visits);
    host.replaceChildren(box);
  }

  const busyMinutes = (list) => list.reduce((s, e) => s + (toMin(e.t) - toMin(e.f)), 0);
  const nowMinutes = () => (data ? data.nowMin + (Date.now() - fetchedAt) / 60000 : 0);

  function renderBoard() {
    const board = $("#board"); board.replaceChildren();
    const md = mode(), vp = viewPerson(), t = todayStr();
    const cols = [];
    if (md === "week") {
      for (let i = 0; i < 7; i++) {
        const d = addDays(view.start, i);
        cols.push({ date: d, pid: vp, head: cap(DOW[dow(d)]) + ", " + dayNum(d), today: d === t });
      }
    } else if (vp === "all") {
      const people = visiblePeople();
      if (!people.length) {
        board.append(el("div", { class: "board-empty", text: "Никто не выбран. Отметьте сотрудников в фильтре выше." }));
        return;
      }
      people.forEach((p) => cols.push({ date: view.date, pid: p.id, person: p, head: p.name }));
    } else {
      cols.push({ date: view.date, pid: vp, head: cap(DOW[dow(view.date)]) + ", " + dayNum(view.date), today: view.date === t });
    }
    board.classList.toggle("many", md === "day" && cols.length > 3);

    const gb = el("div", { class: "gbody" });
    for (let h = 9; h <= 20; h++) gb.append(el("span", { text: pad(h) + ":00", style: "top:" + ((h - 9) * 100 / 11) + "%" }));
    const gut = el("div", { class: "gutter" }, el("div", { class: "gh" }), gb);
    const colsEl = el("div", { class: "cols" });
    const hourPx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hour")) || 56;

    cols.forEach((c) => {
      const p = personById(c.pid), ci = p ? p.ci : 0, color = colorOf(ci);
      const list = data.entries.filter((e) => e.p === c.pid && e.d === c.date).sort((a, b) => toMin(a.f) - toMin(b.f));
      const editable = canEdit(c.pid, c.date);
      const bm = busyMinutes(list);
      const head = el("div", { class: "ch" + (c.today ? " today" : "") });
      if (c.person) head.append(el("b", {}, el("i", { class: "dot", style: "background:" + color }), c.head));
      else head.append(el("b", { text: c.head }));
      const off = !!(c.person && isDayOff(c.pid, c.date));
      const sub = off ? "Выходной" : (bm ? "занят " + durText(bm) : (c.person ? "свободен" : monLong(c.date)));
      head.append(el("span", { class: off ? "off" : "", text: sub }));
      const body = el("div", { class: "cb" });
      const col = el("div", { class: "col" + (c.date < t ? " past" : "") + (editable ? " editable" : "") }, head, body);
      list.forEach((e) => {
        const f = toMin(e.f), tt = toMin(e.t), hgt = (tt - f) / 60 * hourPx;
        body.append(el("button", {
          type: "button", class: "blk" + (hgt < 44 ? " short" : ""),
          style: "top:" + ((f - DAY_START) / 60 * hourPx) + "px;height:" + (hgt - 1) + "px;--c:" + color + ";--tint:" + tint(color, 0.26),
          onclick: (ev) => { ev.stopPropagation(); openEditor({ entry: e, pid: c.pid, date: c.date }); }
        }, el("span", { class: "bt", text: hgt < 44 ? e.f : e.f + "–" + e.t }), el("span", { class: "bc", text: e.c || "Занят" })));
      });
      if (c.date === t) {
        const nm = nowMinutes();
        if (nm >= DAY_START && nm <= DAY_END) body.append(el("div", { class: "now-line", style: "top:" + ((nm - DAY_START) / 60 * hourPx) + "px" }));
      }
      body.addEventListener("click", (ev) => {
        if (ev.target !== body || !editable) return;
        const y = ev.clientY - body.getBoundingClientRect().top;
        let from = Math.floor((DAY_START + y / hourPx * 60) / 30) * 30;
        list.forEach((e) => { if (from > toMin(e.f) && from < toMin(e.t)) from = toMin(e.t); });
        let to = Math.min(from + 60, DAY_END);
        list.forEach((e) => { if (toMin(e.f) >= from && toMin(e.f) < to) to = toMin(e.f); });
        if (from < DAY_START || from >= DAY_END || to <= from) { toast("Здесь нет свободного места"); return; }
        openEditor({ entry: null, pid: c.pid, date: c.date, from, to });
      });
      colsEl.append(col);
    });
    board.append(el("div", { class: "board-inner" }, gut, colsEl));
  }

  function fabTarget() {
    const m = me(), vp = viewPerson();
    const t = todayStr();
    const date = mode() === "week" ? (t >= view.start && t <= addDays(view.start, 6) ? t : view.start) : view.date;
    const pid = vp === "all" || !canEdit(vp, date) ? m.id : vp;
    return { pid, date, ok: canEdit(pid, date) };
  }
  function renderFab() { $("#fab").hidden = !fabTarget().ok; }

  function renderHints() {
    const box = $("#hints"); box.replaceChildren();
    let off = false; try { off = localStorage.getItem(LS_HINT) === "1"; } catch (e) {}
    if (openedViaLink && isIos() && !isStandalone() && !off) {
      box.append(el("div", { class: "banner" },
        el("b", { text: "Добавь календарь на экран «Домой»" }),
        el("p", { text: "Поделиться → «На экран Домой». У приложения своё хранилище, отдельное от Safari: при первом запуске вставь в нём личную ссылку. Скопируй её сейчас." }),
        el("div", { class: "row" },
          el("button", { class: "btn primary small", type: "button", onclick: async () => toast((await copyText(personalLink())) ? "Ссылка скопирована" : "Не удалось скопировать") }, "Скопировать ссылку"),
          el("button", { class: "btn small", type: "button", onclick: () => { try { localStorage.setItem(LS_HINT, "1"); } catch (e) {} renderHints(); } }, "Скрыть"))));
    }
  }

  /* ---------- экран подключения ---------- */
  function showConnect(message) {
    $("#top").hidden = true; $("#boardWrap").hidden = true; $("#fab").hidden = true; $("#hints").replaceChildren();
    const box = $("#connect"); box.hidden = false; box.replaceChildren();
    const input = el("input", { type: "text", placeholder: "Вставь личную ссылку", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
    const err = el("div", { class: "err" });
    const apply = (text) => {
      const c = parseLink(text);
      if (!c) { err.textContent = "Это не похоже на личную ссылку. Нужна ссылка целиком, с «#u=…»."; return; }
      saveCfg(c); data = null; lastSig = ""; box.hidden = true; start();
    };
    box.append(
      el("h1", { text: "Календарь занятости" }),
      el("div", { class: "banner" },
        el("b", { text: message || "Вставь личную ссылку" }),
        el("p", { text: "Её даёт владелец календаря. Если открыл сайт в приложении с экрана «Домой», вставь ссылку сюда: хранилище приложения отдельное от Safari." }),
        input, err,
        el("div", { class: "row" },
          el("button", { class: "btn primary", type: "button", onclick: () => apply(input.value) }, "Подключить"),
          el("button", { class: "btn", type: "button", onclick: async () => {
            try { const tx = await navigator.clipboard.readText(); input.value = tx; apply(tx); } catch (e) { err.textContent = "Вставь ссылку вручную в поле выше."; }
          } }, "Вставить из буфера"))));
  }
  function showForbidden() {
    stopPolling();
    showConnect("Доступ отключён или ссылка устарела. Попроси у владельца новую ссылку и вставь её.");
  }

  /* ---------- навигация ---------- */
  function setDate(d) {
    if (d < minDate()) return;
    view.date = d;
    if (d < view.start) view.start = d;
    if (d > addDays(view.start, 6)) view.start = addDays(d, -6);
    renderAll(); syncNow();
  }
  function step(dir) {
    if (mode() === "week") {
      const ns = addDays(view.start, dir * 7);
      if (addDays(ns, 6) < minDate()) return;
      view.start = ns;
      if (view.date < ns || view.date > addDays(ns, 6)) view.date = ns;
      renderAll(); syncNow();
    } else setDate(addDays(view.date, dir));
  }
  $("#prevBtn").addEventListener("click", () => step(-1));
  $("#nextBtn").addEventListener("click", () => step(1));
  $("#todayBtn").addEventListener("click", () => { const t = todayStr(); view.date = t; view.start = addDays(t, -1); renderAll(); syncNow(); });
  $("#personSel").addEventListener("change", (ev) => {
    view.person = ev.target.value === me().id ? "self" : ev.target.value;
    try { localStorage.setItem(LS_PERSON, view.person); } catch (e) {}
    if (view.date < minDate()) { view.date = todayStr(); view.start = addDays(todayStr(), -1); }
    renderAll(); syncNow();
  });
  $("#fab").addEventListener("click", () => {
    const { pid, date } = fabTarget();
    const list = data.entries.filter((e) => e.p === pid && e.d === date).sort((a, b) => toMin(a.f) - toMin(b.f));
    let from = DAY_START;
    if (date === todayStr()) from = Math.min(Math.max(DAY_START, Math.ceil(nowMinutes() / 30) * 30), DAY_END - 30);
    let moved = true;
    while (moved) { moved = false; list.forEach((e) => { if (from >= toMin(e.f) && from < toMin(e.t)) { from = toMin(e.t); moved = true; } }); }
    if (from >= DAY_END) from = DAY_START;
    let to = Math.min(from + 60, DAY_END);
    list.forEach((e) => { if (toMin(e.f) >= from && toMin(e.f) < to) to = toMin(e.f); });
    if (to <= from) to = Math.min(from + 5, DAY_END);
    openEditor({ entry: null, pid, date, from, to });
  });
  $("#menuBtn").addEventListener("click", () => { if (data) openMenu(); else toast("Загрузка…"); });

  (function () {
    let x0 = 0, y0 = 0, t0 = 0, active = false;
    const wrap = $("#boardWrap");
    wrap.addEventListener("touchstart", (e) => { if (e.touches.length !== 1) return; active = true; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); }, { passive: true });
    wrap.addEventListener("touchend", (e) => {
      if (!active) return; active = false;
      const slots = e.target && e.target.closest ? e.target.closest(".slots-scroll") : null;
      if (slots && slots.scrollWidth > slots.clientWidth + 2) return;
      const b = $("#board");
      if (b.scrollWidth > b.clientWidth + 2) return;
      const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6 && Date.now() - t0 < 700) step(dx < 0 ? 1 : -1);
    }, { passive: true });
  })();

  /* ---------- модальные окна ---------- */
  let modalStack = [];
  let modalRefresh = null;
  function modalClose(all) {
    if (all) modalStack = []; else modalStack.pop();
    drawModal();
  }
  function modalOpen(title, build) { modalStack.push({ title, build }); drawModal(); }
  function drawModal() {
    const root = $("#modalRoot"); root.replaceChildren();
    modalRefresh = null;
    if (!modalStack.length) return;
    const top = modalStack[modalStack.length - 1];
    const head = el("div", { class: "sheet-head" });
    if (modalStack.length > 1) head.append(el("button", { class: "x", type: "button", "aria-label": "Назад", onclick: () => modalClose(false) }, "‹"));
    head.append(el("h2", { text: top.title }), el("button", { class: "x", type: "button", "aria-label": "Закрыть", onclick: () => modalClose(true) }, "✕"));
    const body = el("div", {});
    const sheet = el("div", { class: "sheet", role: "dialog", "aria-modal": "true" }, head, body);
    root.append(el("div", { class: "modal-root" }, el("div", { class: "backdrop", onclick: () => modalClose(true) }), sheet));
    top.build(body, { close: () => modalClose(false), closeAll: () => modalClose(true), setRefresh: (fn) => { modalRefresh = fn; } });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modalStack.length) { e.preventDefault(); modalClose(false); }
  });

  /* ---------- редактор записи ---------- */
  function timeSelect(init, min, max, onChange) {
    const hs = el("select", { "aria-label": "Часы" }), ms = el("select", { "aria-label": "Минуты" });
    for (let h = Math.floor(min / 60); h <= Math.floor(max / 60); h++) hs.append(el("option", { value: h, text: pad(h) }));
    function fillMinutes(h) {
      const keep = ms.value;
      ms.replaceChildren();
      for (let m = 0; m < 60; m += 5) {
        const v = h * 60 + m;
        if (v < min || v > max) continue;
        ms.append(el("option", { value: m, text: pad(m) }));
      }
      if (keep && Array.from(ms.options).some((o) => o.value === keep)) ms.value = keep;
    }
    const api = {
      el: el("div", { class: "tsel" }, hs, el("em", { text: ":" }), ms),
      get: () => Number(hs.value) * 60 + Number(ms.value),
      set: (v) => { v = Math.max(min, Math.min(max, v)); hs.value = Math.floor(v / 60); fillMinutes(Math.floor(v / 60)); ms.value = v % 60; },
      disable: (d) => { hs.disabled = d; ms.disabled = d; }
    };
    hs.addEventListener("change", () => { fillMinutes(Number(hs.value)); onChange(); });
    ms.addEventListener("change", onChange);
    api.set(init);
    return api;
  }

  function openEditor(o) {
    const entry = o.entry, date = o.date;
    modalOpen(entry ? "Запись" : "Новая запись", (body, ctl) => {
      const m = me();
      let pid = o.pid;
      const ro = !canEdit(pid, date);
      const person = personById(pid);
      const live = data.people.filter((p) => !p.deleted);
      const whoSel = (!entry && m.perms.editAll && live.length > 1)
        ? el("select", { "aria-label": "Сотрудник" }, live.map((p) => el("option", { value: p.id, text: p.name })))
        : null;
      if (whoSel) { whoSel.value = pid; whoSel.addEventListener("change", () => { pid = whoSel.value; }); }
      body.append(el("p", { class: "sheet-sub", text: (person ? person.name + " · " : "") + DOW[dow(date)] + ", " + dayNum(date) + " " + monLong(date) + (ro ? " · только просмотр" : "") }));
      if (whoSel) body.append(el("div", { class: "field" }, el("label", { text: "Сотрудник" }), whoSel));

      const fromV = entry ? toMin(entry.f) : o.from, toV = entry ? toMin(entry.t) : o.to;
      const dur = el("span", { class: "hint", text: durText(toV - fromV) });
      let toSel;
      const fromSel = timeSelect(fromV, DAY_START, DAY_END - 5, () => {
        if (toSel.get() <= fromSel.get()) toSel.set(Math.min(fromSel.get() + 60, DAY_END));
        dur.textContent = durText(toSel.get() - fromSel.get());
      });
      toSel = timeSelect(toV, DAY_START + 5, DAY_END, () => { dur.textContent = durText(Math.max(0, toSel.get() - fromSel.get())); });
      body.append(el("div", { class: "time-row" },
        el("div", { class: "field" }, el("label", { text: "С" }), fromSel.el),
        el("div", { class: "field" }, el("label", { text: "По" }), toSel.el)));
      const quick = (t, d) => el("button", { class: "qbtn", type: "button", onclick: () => { toSel.set(Math.min(fromSel.get() + d, DAY_END)); dur.textContent = durText(toSel.get() - fromSel.get()); } }, t);
      if (ro) { fromSel.disable(true); toSel.disable(true); body.append(el("div", { class: "chips" }, dur)); }
      else body.append(el("div", { class: "chips" }, quick("30 мин", 30), quick("1 час", 60), quick("2 часа", 120),
        el("button", { class: "qbtn", type: "button", onclick: () => { fromSel.set(DAY_START); toSel.set(DAY_END); dur.textContent = durText(DAY_END - DAY_START); } }, "Весь день"), dur));
      const text = el("input", { type: "text", maxlength: "120", placeholder: "Чем занят и где", value: entry ? entry.c : "", disabled: ro, autocomplete: "off" });
      body.append(el("div", { class: "field" }, el("label", { text: "Комментарий" }), text));
      const err = el("div", { class: "err" });
      body.append(err);
      const acts = el("div", { class: "actions" });
      if (ro) acts.append(el("button", { class: "btn grow", type: "button", onclick: ctl.close }, "Закрыть"));
      else {
        let busy = false;
        const saveBtn = el("button", { class: "btn primary grow", type: "button" }, "Сохранить");
        saveBtn.addEventListener("click", async () => {
          if (busy) return;
          const f = fromSel.get(), t = toSel.get();
          if (t <= f) { err.textContent = errText("bad_time"); return; }
          busy = true; saveBtn.disabled = true; err.textContent = "";
          const prev = snapshotEntries();
          const draft = { id: entry ? entry.id : ("tmp-" + Date.now()), p: pid, d: date, f: fmtMin(f), t: fmtMin(t), c: text.value, u: "" };
          localUpsert(draft);
          ctl.closeAll();
          const res = await post({ action: "save", withSync: true, entry: { id: entry ? entry.id : undefined, person: pid, date, from: fmtMin(f), to: fmtMin(t), text: text.value } });
          busy = false;
          if (!res.ok) {
            restoreEntries(prev);
            toast(errText(res.error) + (res.with ? ": " + res.with : ""));
            if (res.error === "forbidden") showForbidden();
            return;
          }
          afterWrite(res, () => {
            data.entries = data.entries.filter((e) => e.id !== draft.id);
            if (res.entry) {
              const i = data.entries.findIndex((e) => e.id === res.entry.id);
              if (i >= 0) data.entries[i] = res.entry; else data.entries.push(res.entry);
            }
            applyLocalEntries();
          });
        });
        if (entry) {
          const del = el("button", { class: "btn danger", type: "button" }, "Удалить");
          del.addEventListener("click", async () => {
            if (busy) return;
            busy = true; del.disabled = true;
            const prev = snapshotEntries();
            localRemove(entry.id);
            ctl.closeAll();
            const res = await post({ action: "remove", withSync: true, id: entry.id });
            busy = false;
            if (!res.ok) {
              restoreEntries(prev);
              toast(errText(res.error));
              if (res.error === "forbidden") showForbidden();
              return;
            }
            afterWrite(res);
          });
          acts.append(del);
        }
        acts.append(saveBtn);
        text.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); saveBtn.click(); } });
      }
      body.append(acts);
    });
  }

  /* ---------- меню ---------- */
  const ROLE_TEXT = { owner: "владелец", admin: "админ", manager: "менеджер" };
  const SEC_TEXT = { k: "Кухни", r: "Ремонт", kr: "Кухни и ремонт" };
  function secField(value) {
    const s = el("select", { "aria-label": "Секция" }, el("option", { value: "k", text: "Кухни" }), el("option", { value: "r", text: "Ремонт" }), el("option", { value: "kr", text: "Обе секции" }));
    s.value = value || "k";
    return s;
  }
  function menuItem(list, label, sub, fn) {
    list.append(el("button", { class: "li", type: "button", onclick: fn },
      el("div", { class: "main" }, el("b", { text: label }), sub ? el("span", { text: sub }) : null), el("span", { class: "arrow", text: "›" })));
  }
  function openMenu() {
    modalOpen("Меню", (body, ctl) => {
      const m = me();
      body.append(el("p", { class: "sheet-sub", text: m.name + " · " + ROLE_TEXT[m.role] }));
      const list = el("div", { class: "list" });
      menuItem(list, "Скопировать личную ссылку", "Для входа с другого устройства", async () => toast((await copyText(personalLink())) ? "Ссылка скопирована" : "Не удалось скопировать"));
      if (m.perms.owner || m.perms.addMgr) menuItem(list, "Люди", m.perms.owner ? "Добавить, права, ссылки, удаление" : "Добавить менеджера", openPeople);
      if (m.perms.archive) menuItem(list, "Журнал изменений", "Кто, что и когда менял", openJournal);
      if (m.perms.owner) menuItem(list, "Сводка в Telegram", "Время и получатели", openTelegram);
      if (data.meetings) menuItem(list, "Мои встречи", data.meetings.bound ? "Код " + data.meetings.mop : "Нужен код МОП", () => {
        ctl.closeAll();
        const n = document.getElementById("meetings");
        if (n) n.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      if (data.meetStatuses) menuItem(list, "Статусы встреч", "Названия, новые и скрытые", () => { ctl.close(); openStatuses(); });
      menuItem(list, "Обновить", null, () => { ctl.closeAll(); syncNow(); });
      menuItem(list, "Выйти на этом устройстве", "Ссылку придётся вставить заново", () => {
        if (!confirm("Выйти на этом устройстве? Данные в таблице останутся.")) return;
        localStorage.removeItem(LS_CFG); localStorage.removeItem(LS_CACHE);
        cfg = null; data = null; lastSig = ""; ctl.closeAll(); stopPolling(); showConnect();
      });
      body.append(list);
    });
  }

  function shareLinkScreen(name, key, title) {
    modalOpen(title || "Ссылка для входа", (body) => {
      const link = linkFor(key);
      body.append(el("p", { class: "note", text: "Личная ссылка для «" + name + "». Отправь её только этому человеку. На iPhone: открыть в Safari, «На экран Домой», затем в приложении вставить эту же ссылку." }));
      const ta = el("textarea", { class: "linkbox", readonly: "readonly" }); ta.value = link;
      ta.addEventListener("focus", () => ta.select());
      const row = el("div", { class: "actions", style: "margin-top:12px" },
        el("button", { class: "btn primary grow", type: "button", onclick: async () => toast((await copyText(link)) ? "Ссылка скопирована" : "Выдели и скопируй вручную") }, "Скопировать"));
      if (navigator.share) row.append(el("button", { class: "btn", type: "button", onclick: () => navigator.share({ title: "Календарь занятости", text: "Твоя ссылка в календарь занятости:", url: link }).catch(() => {}) }, "Поделиться"));
      body.append(ta, row);
    });
  }

  function tgText(p) {
    if (!p.tg) return "Telegram не указан";
    return "@" + p.tg + (p.tgStatus === "ok" ? " · бот подключён" : " · ещё не нажал «Старт»");
  }

  function openPeople() {
    modalOpen("Люди", (body, ctl) => {
      const m = me();
      const render = () => {
        body.replaceChildren();
        body.append(el("button", { class: "btn primary", style: "width:100%;margin-bottom:12px", type: "button", onclick: openAddPerson }, m.perms.owner ? "＋ Добавить человека" : "＋ Добавить менеджера"));
        const list = el("div", { class: "list" });
        data.manage.forEach((p) => {
          const sub = ROLE_TEXT[p.role] + (multiSec() && p.sec ? " · " + SEC_TEXT[p.sec] : "") + (m.perms.owner && p.role !== "manager" ? " · " + tgText(p) : "");
          list.append(el("button", { class: "li", type: "button", onclick: () => (m.perms.owner ? openPerson(p.id) : openManagerLink(p)) },
            el("i", { class: "dotc", style: "background:" + colorOf(p.ci) }),
            el("div", { class: "main" }, el("b", { text: p.name + (p.id === m.id ? " (я)" : "") }), el("span", { text: sub })),
            el("span", { class: "arrow", text: "›" })));
        });
        if (!data.manage.length) list.append(el("div", { class: "li" }, el("div", { class: "main" }, el("span", { text: "Пока никого" }))));
        body.append(list);
      };
      render(); ctl.setRefresh(render);
    });
  }

  async function openManagerLink(p) {
    const res = await post({ action: "getLink", id: p.id });
    if (!res.ok) { toast(errText(res.error)); return; }
    shareLinkScreen(p.name, res.key, "Ссылка: " + p.name);
  }

  function openAddPerson() {
    modalOpen("Новый человек", (body) => {
      const m = me();
      const name = el("input", { type: "text", maxlength: "40", placeholder: "Имя, как будет видно в календаре", autocomplete: "off" });
      const role = el("select", {}, el("option", { value: "manager", text: "Менеджер: видит и меняет только себя" }), el("option", { value: "admin", text: "Админ: права задаются галочками" }));
      const tg = el("input", { type: "text", placeholder: "@username (для сводки, можно позже)", autocomplete: "off", autocapitalize: "off" });
      const secSel = secField(data.sec);
      const err = el("div", { class: "err" });
      body.append(el("div", { class: "field" }, el("label", { text: "Имя" }), name));
      if (m.perms.owner && multiSec()) body.append(el("div", { class: "field" }, el("label", { text: "Секция" }), secSel));
      if (m.perms.owner) body.append(el("div", { class: "field" }, el("label", { text: "Роль" }), role), el("div", { class: "field" }, el("label", { text: "Telegram" }), tg));
      body.append(err);
      const btn = el("button", { class: "btn primary", style: "width:100%", type: "button" }, "Создать и получить ссылку");
      btn.addEventListener("click", async () => {
        btn.disabled = true; err.textContent = "";
        const res = await post({ action: "addPerson", name: name.value, role: m.perms.owner ? role.value : "manager", telegram: tg.value, sec: m.perms.owner && multiSec() ? secSel.value : (data.sec || undefined) });
        btn.disabled = false;
        if (!res.ok) { err.textContent = errText(res.error); return; }
        syncNow();
        modalStack.pop();
        shareLinkScreen(name.value.trim(), res.key, "Готово: ссылка");
      });
      body.append(btn);
    });
  }

  function openPerson(id) {
    modalOpen("Человек", (body, ctl) => {
      const p0 = data.manage.find((p) => p.id === id);
      if (!p0) { ctl.close(); return; }
      const m = me();
      const name = el("input", { type: "text", maxlength: "40", value: p0.name, autocomplete: "off" });
      const role = el("select", {}, el("option", { value: "manager", text: "Менеджер" }), el("option", { value: "admin", text: "Админ" }));
      role.value = p0.role;
      const perms = { seeAll: el("input", { type: "checkbox" }), editAll: el("input", { type: "checkbox" }), archive: el("input", { type: "checkbox" }), addMgr: el("input", { type: "checkbox" }) };
      Object.keys(perms).forEach((k) => { perms[k].checked = !!p0[k]; });
      perms.editAll.addEventListener("change", () => { if (perms.editAll.checked) perms.seeAll.checked = true; });
      perms.seeAll.addEventListener("change", () => { if (!perms.seeAll.checked) perms.editAll.checked = false; });
      const chk = (inp, label) => el("label", { class: "check" }, inp, label);
      const permBox = el("div", { class: "field" }, el("label", { text: "Права" }),
        chk(perms.seeAll, "Видит всех"), chk(perms.editAll, "Редактирует всех (и прошлые дни)"),
        chk(perms.archive, "Видит архив и журнал изменений"), chk(perms.addMgr, "Может добавлять менеджеров"));
      const secSel = secField(p0.sec);
      const tg = el("input", { type: "text", placeholder: "@username", value: p0.tg ? "@" + p0.tg : "", autocomplete: "off", autocapitalize: "off" });
      const summary = el("input", { type: "checkbox" }); summary.checked = !!p0.summary;
      const summaryRow = chk(summary, "Присылать ежедневную сводку");
      const tgBox = el("div", { class: "field" }, el("label", { text: "Telegram" }), tg,
        el("div", { class: "note", style: "margin:2px 0 0" }, "Ник без @. После «Старт» у бота по нему приходят замеры. " + tgText(p0)),
        summaryRow);
      const syncVis = () => {
        const isOwner = p0.role === "owner";
        permBox.hidden = isOwner || role.value !== "admin";
        tgBox.hidden = false;
        summaryRow.hidden = !isOwner && role.value !== "admin";
      };
      role.addEventListener("change", syncVis);
      body.append(el("div", { class: "field" }, el("label", { text: "Имя" }), name));
      if (p0.role !== "owner") body.append(el("div", { class: "field" }, el("label", { text: "Роль" }), role));
      if (p0.role !== "owner" && multiSec()) body.append(el("div", { class: "field" }, el("label", { text: "Секция" }), secSel));
      const err = el("div", { class: "err" });
      let mopSel = null;
      if (m.perms.owner && Array.isArray(data.mops)) {
        mopSel = el("select", { "aria-label": "Код МОП" });
        mopSel.append(el("option", { value: "", text: "не указан" }));
        data.mops.forEach((x) => mopSel.append(el("option", { value: x.code, text: x.name ? x.code + " — " + x.name : x.code })));
        let known = !p0.mop;
        data.mops.forEach((x) => { if (x.code === p0.mop) known = true; });
        if (p0.mop && !known) mopSel.append(el("option", { value: p0.mop, text: p0.mop }));
        mopSel.value = p0.mop || "";
      }
      body.append(permBox, tgBox);
      if (mopSel) body.append(el("div", { class: "field" }, el("label", { text: "Код МОП в таблице КЦ" }), mopSel, el("div", { class: "note", text: "По этому коду человек видит свои замеры. Бот узнает его по нику Telegram выше, когда он нажмёт «Старт»." })));
      body.append(err);
      syncVis();
      const save = el("button", { class: "btn primary", style: "width:100%;margin-bottom:10px", type: "button" }, "Сохранить");
      save.addEventListener("click", async () => {
        save.disabled = true; err.textContent = "";
        const payload = { action: "updatePerson", id, name: name.value };
        if (p0.role !== "owner") {
          payload.role = role.value;
          if (multiSec()) payload.sec = secSel.value;
          payload.perms = { seeAll: perms.seeAll.checked, editAll: perms.editAll.checked, archive: perms.archive.checked, addMgr: perms.addMgr.checked };
        }
        if (!tgBox.hidden) { payload.telegram = tg.value; payload.summary = summary.checked; }
        if (mopSel) payload.mop = mopSel.value;
        const res = await post(payload);
        save.disabled = false;
        if (!res.ok) { err.textContent = errText(res.error); return; }
        await syncNow(); toast("Сохранено"); ctl.close();
      });
      body.append(save, el("div", { class: "actions" },
        el("button", { class: "btn grow", type: "button", onclick: async () => {
          const res = await post({ action: "getLink", id });
          if (!res.ok) { toast(errText(res.error)); return; }
          shareLinkScreen(p0.name, res.key, "Ссылка: " + p0.name);
        } }, "Ссылка"),
        el("button", { class: "btn grow", type: "button", onclick: async () => {
          if (!confirm("Перевыпустить ссылку для «" + p0.name + "»? Старая перестанет работать сразу.")) return;
          const res = await post({ action: "reissue", id });
          if (!res.ok) { toast(errText(res.error)); return; }
          if (id === m.id) saveCfg({ url: cfg.url, key: res.key });
          shareLinkScreen(p0.name, res.key, "Новая ссылка");
        } }, "Перевыпустить")));
      if (p0.role !== "owner") {
        body.append(el("button", { class: "btn danger", style: "width:100%;margin-top:10px", type: "button", onclick: async () => {
          if (!confirm("Удалить «" + p0.name + "»? Доступ отключится сразу, записи останутся в архиве.")) return;
          const res = await post({ action: "removePerson", id });
          if (!res.ok) { toast(errText(res.error)); return; }
          if (view.person === id) view.person = "self";
          await syncNow(); toast("Удалён"); ctl.close();
        } }, "Удалить человека"));
      }
    });
  }

  function openStatuses() {
    modalOpen("Статусы встреч", (body, ctl) => {
      const list = data.meetStatuses || [];
      const inputs = [];
      list.forEach((s) => {
        const name = el("input", { type: "text", maxlength: "40", value: s.name, "aria-label": "Название статуса" });
        const on = el("input", { type: "checkbox" });
        on.checked = !!s.active;
        inputs.push({ id: s.id, name: name, on: on });
        body.append(el("div", { class: "field" }, name, el("label", { class: "check" }, on, "показывать в списке")));
      });
      const add = el("input", { type: "text", maxlength: "40", placeholder: "Новый статус", "aria-label": "Новый статус" });
      const err = el("div", { class: "err" });
      const btn = el("button", { class: "btn primary", type: "button", style: "width:100%" }, "Сохранить");
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        err.textContent = "";
        const res = await post({
          action: "saveStatuses", withSync: true,
          from: view.start, to: addDays(view.start, 6),
          items: inputs.map((x) => ({ id: x.id, name: x.name.value, active: x.on.checked })),
          add: add.value
        });
        btn.disabled = false;
        if (!res.ok) { err.textContent = errText(res.error); return; }
        if (hasSyncPayload(res)) applyData(res);
        else await syncNow();
        toast("Статусы сохранены");
        ctl.close();
      });
      body.append(el("div", { class: "field" }, el("label", { text: "Добавить" }), add), err, btn);
      body.append(el("p", { class: "note", text: "Снятая галочка прячет статус из выбора. Уже проставленные встречи его сохраняют. Строки из таблицы не удаляются." }));
    });
  }

  function openJournal() {
    modalOpen("Журнал изменений", (body) => {
      body.append(el("p", { class: "note", text: "Загрузка…" }));
      post({ action: "journal", limit: 200 }).then((res) => {
        body.replaceChildren();
        if (!res.ok) { body.append(el("p", { class: "err", text: errText(res.error) })); return; }
        if (!res.rows.length) { body.append(el("p", { class: "note", text: "Пока пусто." })); return; }
        const list = el("div", { class: "list" });
        res.rows.forEach((r) => {
          const when = r.t.slice(8, 10) + "." + r.t.slice(5, 7) + " " + r.t.slice(11, 16);
          const row = el("div", { class: "log-row" }, el("div", { class: "lt", text: when }),
            el("div", { class: "lw", text: r.who + " · " + r.act + (r.whom ? " · " + r.whom : "") + (multiSec() && r.sec ? " · " + r.sec : "") }));
          if (r.was || r.now) {
            const v = el("div", { class: "lv" });
            if (r.d) v.append(r.d.slice(8, 10) + "." + r.d.slice(5, 7) + ": ");
            if (r.was) v.append(el("s", { text: r.was.replace(/^\d{4}-\d{2}-\d{2} /, "") }));
            if (r.was && r.now) v.append(" → ");
            if (r.now) v.append(r.now.replace(/^\d{4}-\d{2}-\d{2} /, ""));
            row.append(v);
          }
          list.append(row);
        });
        body.append(list);
      });
    });
  }

  function openTelegram() {
    modalOpen("Сводка в Telegram", (body, ctl) => {
      const render = () => {
        body.replaceChildren();
        const s = data.settings || { time: "09:00", botName: "", botReady: false };
        const tm = toMin(s.time);
        const hs = el("select", { "aria-label": "Часы" }), ms = el("select", { "aria-label": "Минуты" });
        for (let h = 0; h < 24; h++) hs.append(el("option", { value: h, text: pad(h) }));
        for (let i = 0; i < 60; i += 5) ms.append(el("option", { value: i, text: pad(i) }));
        hs.value = Math.floor(tm / 60); ms.value = tm % 60;
        const err = el("div", { class: "err" });
        body.append(el("p", { class: "note", text: "Каждый день в выбранное время бот присылает отмеченным админам занятость каждого менеджера на завтра. Время отправки московское, срабатывает с точностью до 15 минут." }));
        body.append(el("div", { class: "field" }, el("label", { text: "Время отправки" }), el("div", { class: "tsel", style: "max-width:200px" }, hs, el("em", { text: ":" }), ms)));
        const sv = el("button", { class: "btn small", type: "button", style: "align-self:flex-start;margin-bottom:12px" }, "Сохранить время");
        sv.addEventListener("click", async () => {
          sv.disabled = true;
          const res = await post({ action: "saveSettings", time: pad(Number(hs.value)) + ":" + pad(Number(ms.value)) });
          sv.disabled = false;
          if (!res.ok) { err.textContent = errText(res.error); return; }
          await syncNow(); toast("Время сохранено");
        });
        body.append(sv, err, el("div", { class: "lbl", style: "margin-bottom:6px", text: "Получатели" }));
        const list = el("div", { class: "list" });
        const rcp = data.manage.filter((p) => p.role !== "manager");
        rcp.forEach((p) => list.append(el("div", { class: "li" }, el("div", { class: "main" }, el("b", { text: p.name }),
          el("span", { class: p.tg ? (p.tgStatus === "ok" ? "st-ok" : "st-wait") : "", text: tgText(p) + (p.summary ? "" : " · сводка выключена") })))));
        if (!rcp.length) list.append(el("div", { class: "li" }, el("div", { class: "main" }, el("span", { text: "Нет админов" }))));
        body.append(list);
        body.append(el("p", { class: "note" }, "Чтобы получать сводку: в карточке человека («Люди») впиши его Telegram-@username и включи «Присылать сводку». Затем он один раз открывает ",
          el("b", { text: "t.me/" + s.botName }), " и жмёт «Старт»."));
        if (!s.botReady) body.append(el("p", { class: "err", text: "Токен бота ещё не указан: в таблице меню «Календарь» → «Указать токен бота»." }));
        body.append(el("div", { class: "actions" },
          el("button", { class: "btn grow", type: "button", onclick: async (ev) => {
            ev.target.disabled = true;
            const res = await post({ action: "tgRefresh" }); ev.target.disabled = false;
            if (!res.ok) { toast(errText(res.error)); return; }
            await syncNow(); toast("Подключения обновлены");
          } }, "Проверить подключения"),
          el("button", { class: "btn grow", type: "button", onclick: async (ev) => {
            ev.target.disabled = true;
            const res = await post({ action: "sendSummaryNow" }); ev.target.disabled = false;
            if (!res.ok) { toast(errText(res.error)); return; }
            toast("Отправлено: " + res.sent + (res.noChat ? ", без «Старт»: " + res.noChat : "") + (res.failed ? ", ошибок: " + res.failed : ""));
          } }, "Отправить сейчас")));
      };
      render(); ctl.setRefresh(render);
    });
  }

  /* ---------- запуск ---------- */
  let pollTimer = 0;
  function startPolling() {
    stopPolling();
    pollTimer = setInterval(() => { if (document.visibilityState === "visible") syncNow(); }, SYNC_MS);
  }
  function stopPolling() { clearInterval(pollTimer); pollTimer = 0; }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && cfg) syncNow(); });
  window.addEventListener("online", () => { if (cfg) syncNow(); });
  window.addEventListener("focus", () => { if (cfg) syncNow(); });
  window.addEventListener("resize", () => { if (data) { lastSig = ""; renderAll(); } });
  setInterval(() => { if (data && document.visibilityState === "visible") renderBoard(); }, 60000);

  function start() {
    if (!cfg) { showConnect(); return; }
    if (!data) {
      try {
        const c = JSON.parse(localStorage.getItem(LS_CACHE));
        if (c && c.me && c.people) { data = c; fetchedAt = Date.now(); if (c.sec) sec = c.sec; adoptHidden(c, Array.isArray(c.viewHidden)); initView(); renderAll(); }
      } catch (e) {}
    }
    syncNow(); startPolling();
  }

  function init() {
    loadCfg();
    const fromHash = parseLink(location.hash || "");
    if (fromHash) {
      if (!cfg || cfg.key !== fromHash.key || cfg.url !== fromHash.url) {
        try { localStorage.removeItem(LS_CACHE); } catch (e) {}
        saveCfg(fromHash);
      }
      openedViaLink = true;
      try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    }
    start();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").then((reg) => {
        reg.addEventListener("updatefound", () => {
          const w = reg.installing; if (!w) return;
          w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) toast("Вышло обновление: перезапусти приложение"); });
        });
      }).catch(() => {});
    }
  }
  init();
})();
