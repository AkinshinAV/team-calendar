import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const { createEnv } = require("./gas-mock.cjs");

let passed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ok  " + name); }
  catch (e) { console.log("FAIL  " + name + "\n      " + e.message); process.exitCode = 1; }
}

const env = createEnv({ now: "2026-12-02T09:00:00Z" }); // 12:00 по Москве, среда
const { ownerId, ownerKey } = env.setup();
const T = "2026-12-02", Y = "2026-12-01", TOM = "2026-12-03", OLD = "2026-11-20";

function add(key, name, role, extra = {}) {
  const r = env.call({ action: "addPerson", key, name, role, ...extra });
  return r;
}
const a1 = add(ownerKey, "Админ Все", "admin");            // видит всех (по умолчанию)
const a2 = add(ownerKey, "Админ Ред", "admin");
const a3 = add(ownerKey, "Админ Архив", "admin");
const a4 = add(ownerKey, "Админ Добавляет", "admin");
const m1 = add(ownerKey, "Иван", "manager");
const m2 = add(ownerKey, "Пётр", "manager");
const k = { a1: env.keyOf(a1.id), a2: env.keyOf(a2.id), a3: env.keyOf(a3.id), a4: env.keyOf(a4.id), m1: env.keyOf(m1.id), m2: env.keyOf(m2.id) };
const upd = (id, perms, extra = {}) => env.call({ action: "updatePerson", key: ownerKey, id, perms, ...extra });
upd(a1.id, { seeAll: true });
upd(a2.id, { seeAll: true, editAll: true });
upd(a3.id, { seeAll: true, archive: true });
upd(a4.id, { addMgr: true });

const save = (key, person, date, from, to, text = "дело", id) =>
  env.call({ action: "save", key, entry: { id, person, date, from, to, text } });
const sync = (key, from = Y, to = "2026-12-07") => env.call({ action: "sync", key, from, to });

console.log("Права на запись");
t("менеджер пишет себе на сегодня", () => assert.equal(save(k.m1, m1.id, T, "09:00", "11:00", "замер").ok, true));
t("менеджер пишет себе на будущее", () => assert.equal(save(k.m1, m1.id, TOM, "10:00", "12:30", "офис").ok, true));
t("менеджер НЕ пишет на вчера", () => assert.equal(save(k.m1, m1.id, Y, "10:00", "11:00").error, "no_rights"));
t("менеджер НЕ пишет за другого", () => assert.equal(save(k.m1, m2.id, T, "12:00", "13:00").error, "no_rights"));
t("менеджер НЕ меняет чужую запись по id", () => {
  const e = save(k.m2, m2.id, T, "15:00", "16:00", "чужое").entry;
  assert.equal(save(k.m1, m1.id, T, "15:00", "16:00", "взлом", e.id).error, "no_rights");
  assert.equal(env.call({ action: "remove", key: k.m1, id: e.id }).error, "no_rights");
});
t("менеджер НЕ переносит свою запись в прошлое", () => {
  const e = save(k.m1, m1.id, T, "17:00", "18:00", "x").entry;
  assert.equal(save(k.m1, m1.id, Y, "17:00", "18:00", "x", e.id).error, "no_rights");
});
t("админ без «редактирует всех» пишет себе, не другим", () => {
  assert.equal(save(k.a1, a1.id, T, "09:00", "10:00", "своё").ok, true);
  assert.equal(save(k.a1, m1.id, T, "19:00", "20:00").error, "no_rights");
  assert.equal(save(k.a1, a1.id, Y, "09:00", "10:00").error, "no_rights");
});
t("админ с «редактирует всех» пишет другим, включая прошлое", () => {
  assert.equal(save(k.a2, m2.id, Y, "10:00", "11:00", "правка админа").ok, true);
  assert.equal(save(k.a2, m1.id, OLD, "10:00", "11:00", "давно").ok, true);
});
t("владелец пишет кому угодно и когда угодно", () => assert.equal(save(ownerKey, m1.id, OLD, "12:00", "13:00").ok, true));
t("пересечение отклоняется, соседние блоки можно", () => {
  assert.equal(save(k.m1, m1.id, T, "10:00", "10:30").error, "overlap");
  assert.equal(save(k.m1, m1.id, T, "11:00", "12:00", "встык").ok, true);
});
t("валидация времени", () => {
  assert.equal(save(k.m1, m1.id, TOM, "08:55", "10:00").error, "bad_time");
  assert.equal(save(k.m1, m1.id, TOM, "19:00", "20:05").error, "bad_time");
  assert.equal(save(k.m1, m1.id, TOM, "13:02", "14:00").error, "bad_time");
  assert.equal(save(k.m1, m1.id, TOM, "14:00", "14:00").error, "bad_time");
  assert.equal(save(k.m1, m1.id, TOM, "15:00", "14:00").error, "bad_time");
  assert.equal(save(k.m1, m1.id, "2026-13-45x", "10:00", "11:00").error, "bad_date");
  assert.equal(save(k.m1, m1.id, TOM, "09:00", "20:00", "больничный").ok, false); // пересекается с 10:00–12:30
});
t("весь день 9–20 можно занять", () => assert.equal(save(k.m2, m2.id, "2026-12-05", "09:00", "20:00", "больничный").ok, true));
t("удаление: своё будущее можно, прошлое менеджеру нельзя", () => {
  const e = save(k.m1, m1.id, "2026-12-06", "10:00", "11:00").entry;
  assert.equal(env.call({ action: "remove", key: k.m1, id: e.id }).ok, true);
  const old = sync(ownerKey, OLD, OLD).entries[0];
  assert.equal(env.call({ action: "remove", key: k.m1, id: old.id }).error, "no_rights");
});
t("формула в комментарии не превращается в формулу", () => {
  assert.equal(save(k.m1, m1.id, "2026-12-07", "10:00", "11:00", "=HYPERLINK(1)").ok, true);
  assert.deepEqual(env.warnings, []);
});

console.log("Что кто видит");
const ids = (r) => r.people.map((p) => p.name).sort().join(",");
t("менеджер видит только себя", () => {
  const r = sync(k.m1, OLD, "2026-12-07");
  assert.equal(ids(r), "Иван");
  assert.ok(r.entries.every((e) => e.p === m1.id));
  assert.ok(r.entries.some((e) => e.d === OLD), "своё прошлое видно");
});
t("менеджер не видит чужое даже запросив по id", () => {
  const r = sync(k.m1, T, T);
  assert.ok(!r.entries.some((e) => e.p === m2.id));
});
t("админ «видит всех» без архива: вчера и позже, но не давнее; своё прошлое видно", () => {
  const r = sync(k.a1, OLD, "2026-12-07");
  assert.ok(r.entries.some((e) => e.p === m2.id && e.d === Y));
  assert.ok(!r.entries.some((e) => e.p === m1.id && e.d === OLD));
});
t("админ с архивом видит давнее", () => {
  const r = sync(k.a3, OLD, "2026-12-07");
  assert.ok(r.entries.some((e) => e.p === m1.id && e.d === OLD));
});
t("админ без «видит всех» видит только себя", () => {
  const r = sync(k.a4, Y, "2026-12-07");
  assert.equal(ids(r), "Админ Добавляет");
});
t("диапазон ограничен 62 днями", () => {
  const r = sync(ownerKey, "2026-01-01", "2026-12-31");
  assert.ok(r.entries.every((e) => e.d <= "2027-03-04"));
});

console.log("Журнал");
t("журнал видят владелец и админ с архивом", () => {
  assert.equal(env.call({ action: "journal", key: ownerKey }).ok, true);
  assert.equal(env.call({ action: "journal", key: k.a3 }).ok, true);
});
t("остальные журнал не видят", () => {
  for (const key of [k.m1, k.a1, k.a2, k.a4]) assert.equal(env.call({ action: "journal", key }).error, "no_rights");
});
t("журнал хранит старое и новое значение", () => {
  const e = save(k.m1, m1.id, "2026-12-04", "10:00", "11:00", "было").entry;
  save(k.m1, m1.id, "2026-12-04", "10:00", "12:00", "стало", e.id);
  env.call({ action: "remove", key: k.m1, id: e.id });
  const rows = env.call({ action: "journal", key: ownerKey, limit: 5 }).rows;
  assert.equal(rows[0].act, "удалил запись");
  assert.equal(rows[1].act, "изменил запись");
  assert.match(rows[1].was, /10:00–11:00 «было»/);
  assert.match(rows[1].now, /10:00–12:00 «стало»/);
  assert.equal(rows[1].who, "Иван");
  assert.match(rows[1].t, /^2026-12-02 12:00:00$/);
});

console.log("Управление людьми");
t("менеджер и обычный админ не добавляют людей", () => {
  assert.equal(add(k.m1, "Хак", "manager").error, "no_rights");
  assert.equal(add(k.a1, "Хак", "manager").error, "no_rights");
});
t("админ с «добавляет менеджеров» добавляет только менеджеров", () => {
  assert.equal(add(k.a4, "Новый", "admin").error, "no_rights");
  const r = add(k.a4, "Новый менеджер", "manager");
  assert.equal(r.ok, true);
  assert.equal(env.call({ action: "getLink", key: k.a4, id: r.id }).ok, true);
  assert.equal(env.call({ action: "getLink", key: k.a4, id: m1.id }).error, "no_rights");
  assert.equal(env.call({ action: "getLink", key: k.a4, id: a1.id }).error, "no_rights");
  assert.equal(sync(k.a4).manage.length, 1);
});
t("права, удаление и перевыпуск — только владелец", () => {
  for (const key of [k.a1, k.a2, k.a3, k.a4, k.m1]) {
    assert.equal(env.call({ action: "updatePerson", key, id: m1.id, perms: { editAll: true } }).error, "no_rights");
    assert.equal(env.call({ action: "removePerson", key, id: m2.id }).error, "no_rights");
    assert.equal(env.call({ action: "reissue", key, id: m2.id }).error, "no_rights");
    assert.equal(env.call({ action: "saveSettings", key, time: "10:00" }).error, "no_rights");
    assert.equal(env.call({ action: "sendSummaryNow", key }).error, "no_rights");
  }
});
t("менеджеру права не навесить: роль manager всё сбрасывает", () => {
  upd(m1.id, { seeAll: true, editAll: true, archive: true, addMgr: true });
  const r = sync(k.m1);
  assert.deepEqual(r.me.perms, { owner: false, seeAll: false, editAll: false, archive: false, addMgr: false });
  assert.equal(add(k.m1, "Хак", "manager").error, "no_rights");
});
t("«редактирует всех» автоматически даёт «видит всех»", () => {
  upd(a4.id, { editAll: true });
  assert.equal(sync(k.a4).me.perms.seeAll, true);
  upd(a4.id, { addMgr: true, seeAll: false, editAll: false });
});
t("повышение менеджера до админа даёт права по галочкам", () => {
  const x = add(ownerKey, "Повышаемый", "manager");
  env.call({ action: "updatePerson", key: ownerKey, id: x.id, role: "admin", perms: { seeAll: true } });
  assert.equal(sync(env.keyOf(x.id)).me.perms.seeAll, true);
});
t("перевыпуск: старая ссылка перестаёт работать, новая работает", () => {
  const old = k.m2;
  const r = env.call({ action: "reissue", key: ownerKey, id: m2.id });
  assert.equal(r.ok, true);
  assert.equal(sync(old).error, "forbidden");
  assert.equal(sync(r.key).ok, true);
  k.m2 = r.key;
});
t("удаление: доступ отключается сразу, записи остаются в архиве", () => {
  assert.equal(env.call({ action: "removePerson", key: ownerKey, id: m2.id }).ok, true);
  assert.equal(sync(k.m2).error, "forbidden");
  const withArch = sync(k.a3, OLD, "2026-12-07");
  assert.ok(withArch.people.find((p) => p.id === m2.id && p.deleted), "архивный админ видит удалённого");
  assert.ok(withArch.entries.some((e) => e.p === m2.id && e.d === Y), "прошлое удалённого видно");
  assert.ok(!withArch.entries.some((e) => e.p === m2.id && e.d >= T), "будущее удалённого скрыто");
  const noArch = sync(k.a1);
  assert.ok(!noArch.people.some((p) => p.id === m2.id), "админ без архива удалённого не видит");
  assert.equal(save(ownerKey, m2.id, TOM, "10:00", "11:00").error, "no_rights", "в удалённого писать нельзя");
});
t("владельца удалить нельзя, ссылка владельца не расшифровывается чужими", () => {
  assert.equal(env.call({ action: "removePerson", key: ownerKey, id: ownerId }).error, "bad_person");
  assert.equal(sync("x".repeat(40)).error, "forbidden");
  assert.equal(sync("short").error, "forbidden");
  assert.equal(env.call({ action: "sync" }).error, "forbidden");
});
t("ключи не попадают в таблицу", () => {
  const all = JSON.stringify(env.sheets.map((s) => s.cells));
  for (const key of Object.values(k).concat([ownerKey])) assert.ok(!all.includes(key));
});
t("тексты в таблице записаны текстом (без автопреобразования дат/формул)", () => assert.deepEqual(env.warnings, []));

console.log("Telegram и сводка");
t("токен хранится в свойствах, не в таблице и не в ответах", () => {
  assert.ok(env.props.BOT_TOKEN);
  assert.ok(!JSON.stringify(env.sheets.map((s) => s.cells)).includes(env.props.BOT_TOKEN));
  assert.ok(!JSON.stringify(sync(ownerKey)).includes(env.props.BOT_TOKEN));
  assert.equal(sync(ownerKey).settings.botReady, true);
  assert.equal(sync(k.a1).settings, undefined);
  assert.ok(env.tg.webhookDeleted);
});
t("username задаётся владельцем, @ и регистр не важны, мусор отклоняется", () => {
  assert.equal(env.call({ action: "updatePerson", key: ownerKey, id: a1.id, telegram: "@Admin_One", summary: true }).ok, true);
  assert.equal(env.call({ action: "updatePerson", key: ownerKey, id: a1.id, telegram: "bad name!" }).error, "bad_telegram");
  assert.equal(env.call({ action: "updatePerson", key: ownerKey, id: ownerId, telegram: "https://t.me/Owner_Art", summary: true }).ok, true);
  env.call({ action: "updatePerson", key: ownerKey, id: a2.id, telegram: "nobody_started", summary: true });
  env.call({ action: "updatePerson", key: ownerKey, id: a3.id, summary: true }); // без username
  const st = sync(ownerKey).manage;
  assert.equal(st.find((p) => p.id === a1.id).tgStatus, "wait");
  assert.equal(st.find((p) => p.id === a3.id).tgStatus, "none");
  assert.equal(st.find((p) => p.id === a1.id).tg, "admin_one");
});
t("до нажатия «Старт» сводка не уходит; после «Старт» статус «подключён»", () => {
  const r0 = env.call({ action: "sendSummaryNow", key: ownerKey });
  assert.equal(r0.sent, 0);
  env.tg.updates.push({ update_id: 500, message: { chat: { id: 111, type: "private" }, from: { username: "ADMIN_ONE" }, text: "/start" } });
  env.tg.updates.push({ update_id: 501, message: { chat: { id: 222, type: "private" }, from: { username: "owner_art" }, text: "/start" } });
  env.tg.updates.push({ update_id: 502, message: { chat: { id: 333, type: "private" }, from: { username: "stranger" }, text: "/start" } });
  env.tg.updates.push({ update_id: 503, message: { chat: { id: -9, type: "group" }, from: { username: "nobody_started" }, text: "hi" } });
  assert.equal(env.call({ action: "tgRefresh", key: ownerKey }).ok, true);
  const st = sync(ownerKey).manage;
  assert.equal(st.find((p) => p.id === a1.id).tgStatus, "ok");
  assert.equal(st.find((p) => p.id === a2.id).tgStatus, "wait", "в группе не считается");
  assert.ok(env.tg.sent.some((m) => m.chat_id === "111" && /подключены/.test(m.text)), "подтверждение подключения");
  assert.ok(!env.tg.sent.some((m) => m.chat_id === "333"), "чужим код МОП не предлагаем и сводку не подтверждаем");
  assert.equal(JSON.stringify(sync(ownerKey)).includes("111"), false, "chat_id не отдаётся сайту");
});
t("сводка: только отмеченным админам с chat_id; по каждому менеджеру", () => {
  env.tg.sent.length = 0;
  env.setNow("2026-12-02T07:30:00Z"); // 10:30 по Москве
  const r = env.call({ action: "sendSummaryNow", key: ownerKey });
  assert.deepEqual([r.sent, r.noChat, r.failed], [2, 2, 0]);
  const chats = env.tg.sent.map((m) => m.chat_id).sort();
  assert.deepEqual(chats, ["111", "222"]);
  const text = env.tg.sent[0].text;
  assert.match(text, /Завтра, чт 03\.12/);
  assert.ok(!/сегодня/.test(text));
  assert.ok(!/сейчас занят/.test(text), "«сейчас» относится к сегодня, в сводке на завтра его нет");
  assert.ok(!/09:00–11:00 замер/.test(text), "сегодняшние записи не попадают");
  assert.match(text, /Иван/);
  assert.match(text, /10:00–12:30 офис/);
  assert.match(text, /Новый менеджер — свободен весь день/);
  assert.ok(!/Пётр/.test(text), "удалённых нет в сводке");
  assert.ok(!/Админ Все/.test(text), "админов нет в сводке");
  env.setNow("2026-12-02T09:00:00Z");
});
t("сводка: выходной и «свободен» на завтра; кнопка «Отправить сейчас» и триггер — тот же текст", () => {
  const off = add(ownerKey, "Коля", "manager");
  const fr = add(ownerKey, "Маша", "manager");
  assert.equal(save(ownerKey, off.id, TOM, "09:00", "20:00", "выходной").ok, true);
  assert.equal(save(ownerKey, fr.id, TOM, "09:00", "20:00", "свободен").ok, true);
  env.tg.sent.length = 0;
  const r = env.call({ action: "sendSummaryNow", key: ownerKey });
  assert.ok(r.sent >= 1);
  const text = env.tg.sent[0].text;
  assert.match(text, /Завтра, чт 03\.12/);
  assert.match(text, /Коля — выходной/);
  assert.match(text, /Маша — свободен весь день/);
  assert.ok(!/09:00–20:00 выходной/.test(text));
  env.tg.sent.length = 0;
  env.ctx.sendDailySummary();
  assert.match(env.tg.sent[0].text, /Завтра, чт 03\.12/);
  assert.match(env.tg.sent[0].text, /Коля — выходной/);
});
t("триггер сводки: время по Москве пересчитывается в пояс скрипта", () => {
  assert.equal(env.call({ action: "saveSettings", key: ownerKey, time: "18:30" }).ok, true);
  let tr = env.triggers.find((x) => x.fn === "sendDailySummary");
  assert.deepEqual([tr.hour, tr.minute], [18, 30]);
  assert.equal(env.triggers.filter((x) => x.fn === "sendDailySummary").length, 1, "без дублей");
  assert.ok(env.triggers.find((x) => x.fn === "collectTelegram"));
  env.ctx.Session.getScriptTimeZone = () => "America/New_York";
  env.call({ action: "saveSettings", key: ownerKey, time: "18:30" });
  tr = env.triggers.find((x) => x.fn === "sendDailySummary");
  assert.deepEqual([tr.hour, tr.minute], [10, 30]);
  assert.equal(env.call({ action: "saveSettings", key: ownerKey, time: "25:00" }).error, "bad_time");
  assert.equal(env.call({ action: "saveSettings", key: ownerKey, time: "10:03" }).error, "bad_time");
});
t("ссылка владельца строится из адреса /exec и ключа", () => {
  env.ctx.showOwnerLink();
  assert.ok(env.dialogs.length === 1);
  assert.ok(env.dialogs[0].html.includes("k=" + ownerKey));
  assert.ok(env.dialogs[0].html.includes("u=https%3A%2F%2Fscript.google.com%2Fmacros%2Fs%2FAKfycbxUPEkQUDHtqhJRA1rKG-iNW5QRpW_QkcW5DpzyZ6e6G-sR8z2R4A6J515fSr5mEzgAyw%2Fexec"));
});
t("повторный setup не создаёт второго владельца и не стирает данные", () => {
  const before = env.ctx.loadPeople_().length;
  env.uiAnswers.push(null);
  env.ctx.setup();
  assert.equal(env.ctx.loadPeople_().length, before);
  assert.equal(sync(ownerKey).ok, true);
});
console.log("Секции: Кухни и Ремонт");
{
  const e2 = createEnv({ now: "2026-12-02T09:00:00Z" });
  const o2 = e2.setup();
  const call = (b) => e2.call(b);
  const add2 = (key, name, role, extra = {}) => call({ action: "addPerson", key, name, role, ...extra });
  const kk = add2(o2.ownerKey, "Кухня Иван", "manager");                 // секция по умолчанию = Кухни
  const rr = add2(o2.ownerKey, "Ремонт Олег", "manager", { sec: "r" });
  const rr2 = add2(o2.ownerKey, "Ремонт Вера", "manager", { sec: "r" });
  const bb = add2(o2.ownerKey, "Обе Боря", "manager", { sec: "kr" });
  const ra = add2(o2.ownerKey, "Админ Ремонт", "admin", { sec: "r" });
  const ka = add2(o2.ownerKey, "Админ Кухни", "admin");
  call({ action: "updatePerson", key: o2.ownerKey, id: ra.id, perms: { seeAll: true, archive: true, addMgr: true } });
  call({ action: "updatePerson", key: o2.ownerKey, id: ka.id, perms: { seeAll: true } });
  const K = { k: e2.keyOf(kk.id), r: e2.keyOf(rr.id), r2: e2.keyOf(rr2.id), b: e2.keyOf(bb.id), ra: e2.keyOf(ra.id), ka: e2.keyOf(ka.id) };
  const sv = (key, sec, person, date, from, to, text = "дело", id) => call({ action: "save", key, sec, entry: { id, person, date, from, to, text } });
  const sy = (key, sec) => call({ action: "sync", key, sec, from: Y, to: "2026-12-07" });
  const names = (r) => r.people.map((x) => x.name).sort();

  t("лист «Записи ремонт» и колонка «Секция» создаются сами", () => {
    assert.ok(e2.sheets.find((x) => x.name === "Записи ремонт"));
    const people = e2.sheets.find((x) => x.name === "Люди");
    assert.equal(people.cells[0][12], "Секция");
    assert.equal(people.cells[1][12], "Обе", "владелец");
    assert.equal(people.cells[2][12], "Кухни", "по умолчанию Кухни");
  });
  t("менеджер ремонта видит только ремонт, кухню не видит", () => {
    let r = sy(K.r, "r");
    assert.equal(r.sec, "r");
    assert.deepEqual(r.secs, [{ id: "r", name: "Ремонт" }]);
    assert.deepEqual(names(r), ["Ремонт Олег"]);
    r = sy(K.r, "k");                       // просит кухню — получает свою секцию, кухонных людей нет
    assert.equal(r.sec, "r");
    assert.ok(!names(r).includes("Кухня Иван"));
    assert.equal(sy(K.r).sec, "r", "без sec — своя секция");
  });
  t("менеджер кухни не видит ремонт; без sec (старый сайт) — кухня", () => {
    const r = sy(K.k, "r");
    assert.equal(r.sec, "k");
    assert.deepEqual(r.secs, [{ id: "k", name: "Кухни" }]);
    assert.ok(!names(r).includes("Ремонт Олег"));
    assert.equal(sy(K.k).sec, "k");
  });
  t("менеджер НЕ пишет и НЕ удаляет в чужой секции", () => {
    assert.equal(sv(K.r, "k", rr.id, T, "09:00", "10:00").error, "no_rights");
    assert.equal(sv(K.k, "r", kk.id, T, "09:00", "10:00").error, "no_rights");
    const e = sv(K.r, "r", rr.id, T, "09:00", "10:00", "замер ремонт").entry;
    assert.ok(e);
    assert.equal(call({ action: "remove", key: K.k, sec: "r", id: e.id }).error, "no_rights");
    assert.equal(call({ action: "remove", key: K.r, sec: "k", id: e.id }).error, "no_rights");
    assert.equal(call({ action: "remove", key: o2.ownerKey, sec: "k", id: e.id }).error, "not_found", "запись есть только в ремонте");
  });
  t("менеджер ремонта: себе на сегодня и вперёд можно, в прошлое нельзя, за коллегу нельзя", () => {
    assert.equal(sv(K.r, "r", rr.id, TOM, "10:00", "11:00").ok, true);
    assert.equal(sv(K.r, "r", rr.id, Y, "10:00", "11:00").error, "no_rights");
    assert.equal(sv(K.r, "r", rr2.id, T, "12:00", "13:00").error, "no_rights");
    assert.equal(sv(K.r, "r", kk.id, T, "12:00", "13:00").error, "bad_person", "человек из кухни в ремонте недоступен");
  });
  t("менеджер ремонта не может перенести свою запись в прошлое", () => {
    const e = sv(K.r, "r", rr.id, T, "17:00", "18:00").entry;
    assert.equal(sv(K.r, "r", rr.id, Y, "17:00", "18:00", "x", e.id).error, "no_rights");
  });
  t("записи секций лежат отдельно: кухня не видит записи ремонта и наоборот", () => {
    sv(K.k, "k", kk.id, T, "09:00", "10:00", "кухонное");
    const rk = sy(o2.ownerKey, "k"), rrr = sy(o2.ownerKey, "r");
    assert.ok(rk.entries.every((x) => x.c !== "замер ремонт"));
    assert.ok(rrr.entries.some((x) => x.c === "замер ремонт"));
    assert.ok(rrr.entries.every((x) => x.c !== "кухонное"));
    const rows = e2.sheets.find((x) => x.name === "Записи ремонт").cells.slice(1).filter((x) => x && x[0]);
    assert.ok(rows.length >= 2 && rows.every((x) => x[1] !== kk.id));
  });
  t("владелец видит обе секции и людей каждой; в каждой — только её людей", () => {
    const rk = sy(o2.ownerKey, "k"), rr_ = sy(o2.ownerKey, "r");
    assert.deepEqual(rk.secs.map((x) => x.id), ["k", "r"]);
    assert.equal(rk.sec, "k");
    assert.equal(rr_.sec, "r");
    assert.ok(names(rk).includes("Кухня Иван") && names(rk).includes("Обе Боря") && !names(rk).includes("Ремонт Олег"));
    assert.ok(names(rr_).includes("Ремонт Олег") && names(rr_).includes("Обе Боря") && !names(rr_).includes("Кухня Иван"));
    assert.equal(call({ action: "sync", key: o2.ownerKey }).sec, "k", "без sec — кухня (обратная совместимость)");
  });
  t("владелец правит любого в любой секции, включая прошлое", () => {
    assert.equal(sv(o2.ownerKey, "r", rr2.id, Y, "10:00", "11:00", "правка владельца").ok, true);
    assert.equal(sv(o2.ownerKey, "k", kk.id, Y, "10:00", "11:00", "правка владельца").ok, true);
    assert.equal(sv(o2.ownerKey, "k", rr2.id, T, "10:00", "11:00").error, "bad_person");
  });
  t("человек в «Обе» ведёт отдельные записи в каждой секции", () => {
    assert.equal(sv(K.b, "k", bb.id, T, "09:00", "10:00", "кухня").ok, true);
    assert.equal(sv(K.b, "r", bb.id, T, "09:00", "10:00", "ремонт").ok, true, "то же время в другой секции не конфликтует");
    assert.equal(sv(K.b, "r", bb.id, T, "09:30", "10:30").error, "overlap");
    const a = sy(K.b, "k"), b = sy(K.b, "r");
    assert.deepEqual(a.secs.map((x) => x.id), ["k", "r"]);
    assert.deepEqual(a.entries.filter((x) => x.p === bb.id).map((x) => x.c), ["кухня"]);
    assert.deepEqual(b.entries.filter((x) => x.p === bb.id).map((x) => x.c), ["ремонт"]);
    assert.deepEqual(names(a), ["Обе Боря"], "менеджер видит только себя");
  });
  t("админ ремонта видит людей ремонта, но не кухни", () => {
    const r = sy(K.ra, "r");
    assert.ok(names(r).includes("Ремонт Олег") && names(r).includes("Обе Боря"));
    assert.ok(!names(r).includes("Кухня Иван"));
    const k2 = sy(K.ra, "k");
    assert.equal(k2.sec, "r");
    assert.ok(!names(k2).includes("Кухня Иван"));
    assert.equal(sv(K.ra, "k", kk.id, T, "14:00", "15:00").error, "no_rights");
    assert.equal(sv(K.ra, "r", rr.id, T, "14:00", "15:00").error, "no_rights", "без «редактирует всех» чужое не правит");
  });
  t("админ кухни не видит ремонт", () => {
    const r = sy(K.ka, "r");
    assert.equal(r.sec, "k");
    assert.ok(!names(r).includes("Ремонт Олег"));
    assert.ok(r.entries.every((x) => x.c !== "замер ремонт"));
  });
  t("менеджера в секцию добавляет админ ремонта только в свою секцию", () => {
    const ok = call({ action: "addPerson", key: K.ra, sec: "r", name: "Новый ремонт", role: "manager" });
    assert.equal(ok.ok, true);
    assert.equal(sy(K.ra, "r").manage.find((x) => x.id === ok.id).sec, "r");
    assert.equal(call({ action: "addPerson", key: K.ra, sec: "k", name: "Хак", role: "manager" }).error, "no_rights");
    assert.equal(call({ action: "addPerson", key: K.ra, sec: "kr", name: "Хак", role: "manager" }).error, "no_rights");
    const dflt = call({ action: "addPerson", key: K.ra, name: "Без секции", role: "manager" });
    assert.equal(sy(o2.ownerKey, "r").manage.find((x) => x.id === dflt.id).sec, "r", "по умолчанию — секция админа");
  });
  t("секцию человека меняет только владелец; мусор отклоняется", () => {
    assert.equal(call({ action: "updatePerson", key: K.ra, id: rr.id, sec: "k" }).error, "no_rights");
    assert.equal(call({ action: "updatePerson", key: o2.ownerKey, id: rr2.id, sec: "zzz" }).error, "bad_section");
    assert.equal(call({ action: "updatePerson", key: o2.ownerKey, id: rr2.id, sec: "k" }).ok, true);
    assert.equal(sy(K.r2, "k").sec, "k", "теперь он в кухне");
    assert.ok(!sy(K.r, "r").people.some((x) => x.id === rr2.id));
    call({ action: "updatePerson", key: o2.ownerKey, id: rr2.id, sec: "r" });
    assert.equal(sy(K.r2, "r").sec, "r");
    assert.equal(sy(o2.ownerKey, "r").manage.find((x) => x.id === rr2.id).sec, "r");
    assert.equal(call({ action: "updatePerson", key: o2.ownerKey, id: o2.ownerId, sec: "k" }).ok, true);
    assert.deepEqual(sy(o2.ownerKey).secs.map((x) => x.id), ["k", "r"], "владелец всегда в обеих");
  });
  t("журнал помечает секцию; админ ремонта не видит строки кухни", () => {
    const own = call({ action: "journal", key: o2.ownerKey, limit: 400 }).rows;
    assert.ok(own.some((x) => x.sec === "Ремонт" && x.act === "добавил запись"));
    assert.ok(own.some((x) => x.sec === "Кухни" && x.act === "добавил запись"));
    const adm = call({ action: "journal", key: K.ra, limit: 400 }).rows;
    assert.ok(adm.some((x) => x.sec === "Ремонт"));
    assert.ok(adm.every((x) => x.sec !== "Кухни"));
  });
  t("сводка: две секции с заголовками, получатель видит только свои секции", () => {
    call({ action: "updatePerson", key: o2.ownerKey, id: o2.ownerId, telegram: "owner_art", summary: true });
    call({ action: "updatePerson", key: o2.ownerKey, id: ra.id, telegram: "repair_admin", summary: true });
    call({ action: "updatePerson", key: o2.ownerKey, id: ka.id, telegram: "kitchen_admin", summary: true });
    e2.tg.updates.push({ update_id: 900, message: { chat: { id: 1, type: "private" }, from: { username: "owner_art" }, text: "/start" } });
    e2.tg.updates.push({ update_id: 901, message: { chat: { id: 2, type: "private" }, from: { username: "repair_admin" }, text: "/start" } });
    e2.tg.updates.push({ update_id: 902, message: { chat: { id: 3, type: "private" }, from: { username: "kitchen_admin" }, text: "/start" } });
    assert.equal(sv(o2.ownerKey, "k", kk.id, TOM, "13:00", "14:00", "кухонное завтра").ok, true);
    assert.equal(sv(o2.ownerKey, "r", rr.id, TOM, "13:00", "14:00", "замер ремонт").ok, true);
    assert.equal(sv(o2.ownerKey, "r", rr2.id, TOM, "09:00", "20:00", "выходной").ok, true);
    e2.tg.sent.length = 0;
    e2.setNow("2026-12-02T07:30:00Z");
    const r = call({ action: "sendSummaryNow", key: o2.ownerKey });
    assert.equal(r.sent, 3);
    const text = (chat) => e2.tg.sent.filter((m) => m.chat_id === chat).map((m) => m.text).join("\n");
    const own = text("1"), rep = text("2"), kit = text("3");
    const ownSum = own.split("Завтра,")[1] || "";
    assert.match(own, /Завтра, чт 03\.12/);
    assert.match(own, /КУХНИ[\s\S]*Кухня Иван[\s\S]*РЕМОНТ[\s\S]*Ремонт Олег/);
    assert.match(own, /13:00–14:00 замер ремонт/);
    assert.match(own, /13:00–14:00 кухонное завтра/);
    assert.match(own, /Ремонт Вера — выходной/);
    assert.ok(!/сегодня/.test(ownSum) && !/сейчас занят/.test(ownSum));
    assert.ok(!/РЕМОНТ[\s\S]*Кухня Иван/.test(own), "кухонные люди не попадают под РЕМОНТ");
    assert.ok(/Ремонт Олег/.test(rep) && !/Кухня Иван/.test(rep), "админу ремонта — только ремонт");
    assert.ok(!/КУХНИ|РЕМОНТ/.test(rep), "одна секция — без заголовков, как раньше");
    assert.match(rep, /Завтра, чт 03\.12/);
    assert.ok(/Кухня Иван/.test(kit) && !/Ремонт Олег/.test(kit));
    e2.setNow("2026-12-02T09:00:00Z");
  });
  t("обратная совместимость: старая таблица (12 колонок, нет листа ремонта) мигрирует сама", () => {
    const e3 = createEnv({ now: "2026-12-02T09:00:00Z" });
    const o3 = e3.setup();
    const m = e3.call({ action: "addPerson", key: o3.ownerKey, name: "Старый менеджер", role: "manager" });
    const people = e3.sheets.find((x) => x.name === "Люди");
    people.cells.forEach((row) => { if (row) row.length = 12; });          // как в старой таблице
    people.maxCols = 12;
    e3.sheets.splice(e3.sheets.findIndex((x) => x.name === "Записи ремонт"), 1);
    e3.sheets.find((x) => x.name === "Журнал").cells.forEach((row) => { if (row) row.length = 7; });
    delete e3.props.SEC_V;
    const mk = e3.keyOf(m.id);
    const r = e3.call({ action: "sync", key: mk });
    assert.equal(r.ok, true);
    assert.equal(r.sec, "k");
    assert.deepEqual(r.secs, [{ id: "k", name: "Кухни" }]);
    assert.ok(e3.sheets.find((x) => x.name === "Записи ремонт"), "лист создан");
    assert.equal(people.cells[0][12], "Секция");
    assert.equal(people.cells[1][12], "Обе");
    assert.equal(people.cells[2][12], "Кухни");
    assert.equal(e3.call({ action: "save", key: mk, entry: { person: m.id, date: T, from: "09:00", to: "10:00", text: "по-старому" } }).ok, true, "запрос без sec = кухня");
    assert.deepEqual(e3.warnings, []);
  });
  t("лист ремонта пересоздаётся при первой записи, если его удалили", () => {
    e2.sheets.splice(e2.sheets.findIndex((x) => x.name === "Записи ремонт"), 1);
    assert.equal(sy(K.r, "r").ok, true);
    assert.equal(sv(K.r, "r", rr.id, "2026-12-05", "10:00", "11:00", "после удаления листа").ok, true);
    assert.ok(e2.sheets.find((x) => x.name === "Записи ремонт"));
  });
  t("ключи и токен не попали в листы секций", () => {
    const all = JSON.stringify(e2.sheets.map((x) => x.cells));
    for (const key of Object.values(K)) assert.ok(!all.includes(key));
    assert.ok(!all.includes(e2.props.BOT_TOKEN));
    assert.deepEqual(e2.warnings, []);
  });
}

console.log("Фильтр «Все сотрудники»");
{
  const e4 = createEnv({ now: "2026-12-02T09:00:00Z" });
  const o4 = e4.setup();
  const add4 = (name, role, extra = {}) => e4.call({ action: "addPerson", key: o4.ownerKey, name, role, ...extra });
  const mk = add4("Кухня Аня", "manager");
  const mr = add4("Ремонт Глеб", "manager", { sec: "r" });
  const adm = add4("Админ Все", "admin");
  const admNo = add4("Админ Без обзора", "admin");
  e4.call({ action: "updatePerson", key: o4.ownerKey, id: adm.id, perms: { seeAll: true } });
  e4.call({ action: "updatePerson", key: o4.ownerKey, id: admNo.id, perms: { seeAll: false, editAll: false, archive: false, addMgr: false } });
  const K4 = { m: e4.keyOf(mk.id), r: e4.keyOf(mr.id), a: e4.keyOf(adm.id), n: e4.keyOf(admNo.id) };
  const sy = (key, sec) => e4.call({ action: "sync", key, sec });
  const svv = (key, sec, hidden) => e4.call({ action: "saveView", key, sec, hidden });

  t("sync отдаёт viewHidden владельцу и админу с seeAll, менеджеру — нет", () => {
    assert.deepEqual(sy(o4.ownerKey, "k").viewHidden, []);
    assert.deepEqual(sy(K4.a, "k").viewHidden, []);
    assert.equal(sy(K4.m, "k").viewHidden, undefined);
    assert.equal(sy(K4.n, "k").viewHidden, undefined, "без seeAll нет режима «Все»");
  });
  t("владелец сохраняет фильтр своей секции, чужие id отбрасываются", () => {
    const r = svv(o4.ownerKey, "k", [mk.id, "нет-такого", mk.id, mr.id]);
    assert.equal(r.ok, true);
    assert.deepEqual(r.hidden, [mk.id, mr.id]);
    assert.deepEqual(sy(o4.ownerKey, "k").viewHidden, [mk.id, mr.id]);
  });
  t("фильтр кухни не влияет на ремонт; пустой список = все видны", () => {
    assert.deepEqual(sy(o4.ownerKey, "r").viewHidden, [], "в ремонте по умолчанию все");
    assert.equal(svv(o4.ownerKey, "r", [mr.id]).ok, true);
    assert.deepEqual(sy(o4.ownerKey, "r").viewHidden, [mr.id]);
    assert.deepEqual(sy(o4.ownerKey, "k").viewHidden, [mk.id, mr.id], "кухня не сбросилась");
    assert.equal(svv(o4.ownerKey, "k", []).ok, true);
    assert.deepEqual(sy(o4.ownerKey, "k").viewHidden, []);
  });
  t("фильтр только своего профиля: менеджер и админ без seeAll не могут, чужой профиль не пишется", () => {
    assert.equal(svv(K4.m, "k", [mk.id]).error, "no_rights");
    assert.equal(svv(K4.n, "k", [mk.id]).error, "no_rights");
    assert.equal(svv(K4.a, "k", [mk.id]).ok, true);
    assert.deepEqual(sy(K4.a, "k").viewHidden, [mk.id]);
    assert.deepEqual(sy(o4.ownerKey, "k").viewHidden, [], "фильтр админа не затронул владельца");
  });
  t("saveView отклоняет не-массив; люди в таблице не удаляются", () => {
    assert.equal(e4.call({ action: "saveView", key: o4.ownerKey, sec: "k", hidden: "all" }).error, "bad_view");
    const before = e4.ctx.loadPeople_().length;
    svv(o4.ownerKey, "k", [mk.id]);
    assert.equal(e4.ctx.loadPeople_().length, before);
    assert.equal(sy(o4.ownerKey, "k").people.find((p) => p.id === mk.id).name, "Кухня Аня");
  });
}

console.log("Скорость: withSync и кэш записей");
{
  const e5 = createEnv({ now: "2026-12-02T09:00:00Z" });
  const o5 = e5.setup();
  const m = e5.call({ action: "addPerson", key: o5.ownerKey, name: "Игорь", role: "manager" });
  const mk = e5.keyOf(m.id);
  const T = "2026-12-02", TOM = "2026-12-03";
  t("без withSync ответ save/remove как раньше: есть entry, нет people/entries", () => {
    const r = e5.call({ action: "save", key: mk, entry: { person: m.id, date: T, from: "10:00", to: "11:00", text: "замер" } });
    assert.equal(r.ok, true);
    assert.ok(r.entry && r.entry.id);
    assert.equal(r.people, undefined);
    assert.equal(r.entries, undefined);
    const rm = e5.call({ action: "remove", key: mk, id: r.entry.id });
    assert.equal(rm.ok, true);
    assert.equal(rm.people, undefined);
  });
  t("withSync на save: снимок как у sync, новая запись сразу в entries, лист не читают дважды отдельно не проверяем", () => {
    const r = e5.call({ action: "save", key: o5.ownerKey, withSync: true, sec: "k", from: T, to: "2026-12-07", entry: { person: m.id, date: TOM, from: "11:00", to: "12:30", text: "офис" } });
    assert.equal(r.ok, true);
    assert.ok(Array.isArray(r.people) && Array.isArray(r.entries));
    assert.equal(r.me.id, o5.ownerId);
    assert.ok(r.entries.some((e) => e.id === r.entry.id && e.c === "офис" && e.d === TOM));
    const viaSync = e5.call({ action: "sync", key: o5.ownerKey, from: T, to: "2026-12-07" });
    assert.deepEqual(viaSync.entries.map((e) => e.id).sort(), r.entries.map((e) => e.id).sort());
  });
  t("withSync на remove: удалённой записи в снимке нет", () => {
    const add = e5.call({ action: "save", key: mk, entry: { person: m.id, date: T, from: "15:00", to: "16:00", text: "снять" } });
    const r = e5.call({ action: "remove", key: mk, withSync: true, from: T, to: "2026-12-07", id: add.entry.id });
    assert.equal(r.ok, true);
    assert.ok(Array.isArray(r.entries));
    assert.ok(!r.entries.some((e) => e.id === add.entry.id));
    const viaSync = e5.call({ action: "sync", key: mk, from: T, to: "2026-12-07" });
    assert.ok(!viaSync.entries.some((e) => e.id === add.entry.id));
  });
  t("withSync не обходит права: менеджер не удаляет чужое и не получает снимок", () => {
    const other = e5.call({ action: "addPerson", key: o5.ownerKey, name: "Другой", role: "manager" });
    const e = e5.call({ action: "save", key: e5.keyOf(other.id), entry: { person: other.id, date: T, from: "09:00", to: "10:00", text: "чужое" } });
    const r = e5.call({ action: "remove", key: mk, withSync: true, id: e.entry.id });
    assert.equal(r.error, "no_rights");
    assert.equal(r.entries, undefined);
  });
}

t("в коде Code.gs нет символов | и &", () => {
  const src = require("node:fs").readFileSync(new URL("../Code.gs", import.meta.url), "utf8");
  assert.equal(/[|&]/.test(src), false);
});

console.log("Слоты КЦ и выходной из графика МПП");
{
  const SLOTS = "1RuHF-bOhLPPwrz8QpmSsg7emNfZbu047LMZ4BcamAug";
  const MPP = "1arVDKSLOOOGEqwAWZBqp1YjRY5iB_wK3kzcMDLvqb4k";
  const e = createEnv({ now: "2026-12-02T09:00:00Z" });
  const { ownerKey } = e.setup();
  const addP = (name, role, extra = {}) => e.call({ action: "addPerson", key: ownerKey, name, role, ...extra });
  const alex = addP("Алексей", "admin");
  e.call({ action: "updatePerson", key: ownerKey, id: alex.id, perms: { seeAll: true } });
  const german = addP("Герман", "manager");
  const germanR = addP("Герман", "manager", { sec: "r" });
  const petr = addP("Пётр", "manager");
  const ivan = addP("Иван", "manager");
  const semen = addP("Семен", "manager");
  const bare = addP("Админ без обзора", "admin");
  e.call({ action: "updatePerson", key: ownerKey, id: bare.id, perms: { seeAll: false, editAll: false, archive: false, addMgr: false } });
  const ra = addP("Админ ремонта", "admin", { sec: "r" });
  e.call({ action: "updatePerson", key: ownerKey, id: ra.id, perms: { seeAll: true } });
  const Y = "#ffff00", O = "#ff9900", B = "#0000ff", P = "#ead1dc", C = "#00ffff";
  const slotName = "Декабрь Слоты 2026";
  e.putExt(SLOTS, slotName, 8, 1, "10:00-11:00", "#c9daf8");
  e.putExt(SLOTS, slotName, 9, 1, "14:00-15:00", "#c9daf8");
  e.putExt(SLOTS, slotName, 10, 1, "18:00-19:00", "#c9daf8");
  const heads = [Y, Y, Y, Y, O, O, Y];
  const grid = [
    [[["", Y], ["", Y], ["", B]], [["", Y], ["", B], ["", B]], [["", Y], ["", Y], ["", B]]],
    [[["", Y], ["11.00", C], ["", B]], [["", Y], ["", B], ["", B]], [["18.30", P], ["", Y], ["", B]]],
    [[["11.30", P], ["", B], ["", B]], [["", Y], ["", B], ["", B]], [["", Y], ["", Y], ["", B]]],
    [[["", B], ["", B], ["", B]], [["", Y], ["", B], ["", B]], [["", B], ["19.30", C], ["", B]]],
    [[["", Y], ["", Y], ["", B]], [["13.00", P], ["", B], ["", B]], [["18.00", P], ["18.00", C], ["", B]]],
    [[["", Y], ["11.00", C], ["", B]], [["", Y], ["", B], ["", B]], [["", Y], ["", Y], ["", B]]],
    [[["", Y], ["", Y], ["", B]], [["", Y], ["", B], ["", B]], [["", Y], ["", Y], ["", B]]]
  ];
  // шапка дня — цвет в ячейке даты; белые клетки не красим, это «свободен»
  for (let day = 1; day <= 7; day++) {
    const col = 2 + (day - 1) * 3;
    e.putExt(SLOTS, slotName, 6, col, String(day).padStart(2, "0") + ".12", heads[day - 1]);
    for (let s = 0; s < 3; s++) {
      for (let k = 0; k < 3; k++) {
        const [text, bg] = grid[day - 1][s][k];
        if (bg === Y) continue;
        e.putExt(SLOTS, slotName, 8 + s, col + k, text, bg);
      }
    }
  }
  e.putExt(SLOTS, "Ноябрь Слоты 2026", 6, 2, "02.12", "#ff00ff");
  e.putExt(SLOTS, "Ноябрь Слоты 2026", 8, 1, "10:00-11:00");
  e.putExt(SLOTS, "Ноябрь Слоты 2026", 8, 2, "77.77", "#ff00ff");
  const mpp = "График МПП декабрь";
  e.putExt(MPP, mpp, 6, 2, "Имя сотрудника");
  for (let d = 1; d <= 10; d++) e.putExt(MPP, mpp, 6, 2 + d, String(d));
  e.putExt(MPP, mpp, 6, 13, "Всего дней");
  e.putExt(MPP, mpp, 7, 2, "ПАА");
  [1, 1, 1, 1, 0, 0, 1, 1, 1, 1].forEach((v, i) => e.putExt(MPP, mpp, 7, 3 + i, v));
  e.putExt(MPP, mpp, 9, 2, "  Герман ");
  [1, 1, 0, 1, 1, 1, 1, 1, 1, 1].forEach((v, i) => e.putExt(MPP, mpp, 9, 3 + i, String(v)));
  e.putExt(MPP, mpp, 11, 2, "Пётр");
  e.putExt(MPP, mpp, 11, 5, "В");
  e.putExt(MPP, mpp, 11, 6, "");
  e.putExt(MPP, mpp, 11, 7, 0);
  e.putExt(MPP, mpp, 12, 2, "Семён");
  e.putExt(MPP, mpp, 12, 3, "0");
  e.putExt(MPP, "График МППТ декабрь", 6, 2, "Имя");
  for (let d = 1; d <= 10; d++) e.putExt(MPP, "График МППТ декабрь", 6, 2 + d, String(d));
  e.putExt(MPP, "График МППТ декабрь", 7, 2, "ПАА");
  for (let d = 1; d <= 10; d++) e.putExt(MPP, "График МППТ декабрь", 7, 2 + d, "0");
  const syncR = (key, extra = {}) => e.call({ action: "sync", key, from: "2026-12-01", to: "2026-12-08", ...extra });
  const day = (r, ds) => r.slots.days.find((x) => x.d === ds);

  t("владелец в кухнях видит слоты полоски дат и выходные по графику", () => {
    const r = syncR(ownerKey);
    assert.equal(r.ok, true);
    assert.equal(r.slots.ok, true);
    assert.deepEqual(r.slots.sheets, ["Декабрь Слоты 2026"]);
    assert.equal(r.slots.at, "2026-12-02 12:00");
    assert.equal(r.slots.days.length, 8);
    assert.equal(day(r, "2026-12-05").bg, "#FF9900");
    assert.equal(day(r, "2026-12-02").bg, "#FFFF00");
    assert.deepEqual(day(r, "2026-12-02").rows[0][1], { k: "t", t: "11.00" });
    assert.deepEqual(day(r, "2026-12-03").rows[0][0], { k: "l", t: "11.30" });
    assert.deepEqual(day(r, "2026-12-01").rows[0][2], { k: "b" });
    assert.equal(day(r, "2026-12-01").rows[0][0].k, "f");
    assert.equal(day(r, "2026-12-08").miss, true);
    assert.equal(JSON.stringify(r.slots).includes("77.77"), false);
    assert.equal(JSON.stringify(r).includes(SLOTS), false);
    assert.deepEqual(r.dayOff[alex.id], ["2026-12-05", "2026-12-06"]);
    assert.deepEqual(r.dayOff[german.id], ["2026-12-03"]);
    assert.equal(r.dayOff[germanR.id], undefined);
    assert.deepEqual(r.dayOff[petr.id], ["2026-12-05"]);
    assert.deepEqual(r.dayOff[semen.id], ["2026-12-01"]);
    assert.equal(r.dayOff[ivan.id], undefined);
    assert.equal(e.externalWrites.length, 0);
  });
  t("кэш слотов держит прошлый снимок, пока его не сбросить", () => {
    e.putExt(SLOTS, slotName, 8, 6, "99.00", C);
    const stale = syncR(ownerKey);
    assert.equal(day(stale, "2026-12-02").rows[0][1].t, "11.00");
    e.cache = {};
    const fresh = syncR(ownerKey);
    assert.equal(day(fresh, "2026-12-02").rows[0][1].t, "99.00");
  });
  t("менеджер, ремонт и админ без обзора слоты не получают так, как не должны", () => {
    const m = syncR(e.keyOf(german.id));
    assert.equal(m.slots, undefined);
    assert.equal(m.dayOff, undefined);
    const rep = syncR(ownerKey, { sec: "r" });
    assert.equal(rep.sec, "r");
    assert.equal(rep.slots, undefined);
    assert.equal(rep.dayOff, undefined);
    const b = syncR(e.keyOf(bare.id));
    assert.equal(b.slots.ok, true);
    assert.equal(b.dayOff, undefined);
    const redirected = e.call({ action: "sync", key: e.keyOf(ra.id), sec: "k", from: "2026-12-01", to: "2026-12-07" });
    assert.equal(redirected.sec, "r");
    assert.equal(redirected.slots, undefined);
  });
  t("сводка в Telegram не считает выходным того, у кого в графике МПП ноль", () => {
    const text = e.ctx.summaryText_(e.ctx.loadPeople_(), { k: e.ctx.loadEntries_("k"), r: [] }, "2026-12-03", ["k"]);
    assert.match(text, /Герман — свободен весь день/);
    assert.equal(/Герман — выходной/.test(text), false);
  });
  t("соответствие имён: свойство MPP_NAMES, затем лист «Соответствия МПП»", () => {
    e.props.MPP_NAMES = JSON.stringify({ ПАА: "Пётр" });
    let r = syncR(ownerKey);
    assert.equal(r.dayOff[alex.id], undefined);
    assert.deepEqual(r.dayOff[petr.id], ["2026-12-05", "2026-12-06"]);
    e.ctx.ss_().insertSheet("Соответствия МПП");
    const sh = e.sheets[e.sheets.length - 1];
    sh.cells[0] = ["В графике", "В календаре"];
    sh.cells[1] = ["ПАА", "Иван"];
    r = syncR(ownerKey);
    assert.deepEqual(r.dayOff[ivan.id], ["2026-12-05", "2026-12-06"]);
    assert.deepEqual(r.dayOff[petr.id], ["2026-12-05"]);
    assert.equal(r.dayOff[alex.id], undefined);
  });
  t("нет листа месяца — не «свободно»; сбой чтения не роняет sync", () => {
    const r = e.call({ action: "sync", key: ownerKey, from: "2027-01-01", to: "2027-01-03" });
    assert.equal(r.ok, true);
    assert.equal(r.slots.ok, false);
    assert.equal(r.slots.error, "no_sheet");
    assert.deepEqual(r.slots.missing, ["Январь Слоты 2027"]);
    assert.deepEqual(r.slots.days, []);
    assert.deepEqual(r.dayOff, {});
    const saved = e.call({
      action: "save", key: ownerKey, withSync: true, from: "2026-12-01", to: "2026-12-07",
      entry: { person: ivan.id, date: "2026-12-04", from: "10:00", to: "11:00", text: "дело" }
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.slots.ok, true);
    assert.ok(saved.dayOff[german.id]);
    const orig = e.ctx.SpreadsheetApp.openById;
    e.ctx.SpreadsheetApp.openById = (id) => { if (id === "boom") throw new Error("denied"); return orig(id); };
    e.props.SLOTS_SS_ID = "boom";
    e.cache = {};
    const bad = syncR(ownerKey);
    assert.equal(bad.ok, true);
    assert.equal(bad.slots.error, "read");
    assert.ok(Array.isArray(bad.entries));
    assert.equal(e.externalWrites.length, 0);
  });
}

console.log("Замеры КЦ за выбранный день");
{
  const SLOTS = "1RuHF-bOhLPPwrz8QpmSsg7emNfZbu047LMZ4BcamAug";
  const e = createEnv({ now: "2026-12-02T09:00:00Z" });
  const { ownerKey } = e.setup();
  const mgr = e.call({ action: "addPerson", key: ownerKey, name: "Иван", role: "manager" });
  const sheet = "Декабрь Слоты 2026";
  const head = ["Дата", "Время", "Имя", "Телефон", "Формат встречи", "Адрес", "МППТ", "МОП", "Статус"];
  head.forEach((h, i) => e.putExt(SLOTS, sheet, 10, i + 1, h));
  const ban = (row, day) => {
    e.putExt(SLOTS, sheet, row, 11, String(day));
    e.putExt(SLOTS, sheet, row, 12, "декабрь");
    e.putExt(SLOTS, sheet, row, 13, "2026 г.");
  };
  ban(11, 2);
  e.putExt(SLOTS, sheet, 12, 1, "02.12");
  e.putExt(SLOTS, sheet, 12, 2, "11.00");
  e.putExt(SLOTS, sheet, 12, 3, "ЕЛЕНА");
  e.putExt(SLOTS, sheet, 12, 4, "79031825440");
  e.putExt(SLOTS, sheet, 12, 5, "Выезд");
  e.putExt(SLOTS, sheet, 12, 6, "Зеленоград, ул. Логвиненко, д. 1820");
  e.putExt(SLOTS, sheet, 12, 7, "Татьяна");
  e.putExt(SLOTS, sheet, 12, 8, "ПАА");
  e.putExt(SLOTS, sheet, 12, 9, "Встреча проведена");
  e.putExt(SLOTS, sheet, 13, 1, "02.12");
  e.putExt(SLOTS, sheet, 13, 2, "11.00   ОТМЕНА  КЛИЕНТОМ");
  e.putExt(SLOTS, sheet, 13, 3, "ТАТЬЯНА ВЛАДИМИР");
  e.putExt(SLOTS, sheet, 13, 4, "79137591963");
  e.putExt(SLOTS, sheet, 14, 2, "18.30");
  e.putExt(SLOTS, sheet, 14, 3, "Владимир");
  e.putExt(SLOTS, sheet, 14, 4, "79152976696");
  e.putExt(SLOTS, sheet, 14, 5, "Выезд");
  e.putExt(SLOTS, sheet, 14, 6, "Реутов, ул. Комсомольская, д. 3");
  e.putExt(SLOTS, sheet, 14, 7, "Людмила");
  e.putExt(SLOTS, sheet, 14, 8, "БГВ");
  ban(15, 3);
  e.putExt(SLOTS, sheet, 16, 2, "11.30");
  e.putExt(SLOTS, sheet, 16, 3, "Валерия");
  e.putExt(SLOTS, sheet, 16, 5, "Выезд");
  e.putExt(SLOTS, sheet, 16, 6, "Видное, ул. Черняховского, д. 38");
  e.putExt(SLOTS, sheet, 16, 7, "Людмила");
  e.putExt(SLOTS, sheet, 17, 1, "04.12");
  e.putExt(SLOTS, sheet, 17, 2, "14.00");
  e.putExt(SLOTS, sheet, 17, 3, "Мария");
  e.putExt(SLOTS, sheet, 17, 9, "Отмена");
  const syncR = (key, from, to) => e.call({ action: "sync", key, from, to });
  t("замеры дня: шапка задаёт пустую дату, отмена и телефон не попадают на сайт", () => {
    const r = syncR(ownerKey, "2026-12-02", "2026-12-04");
    assert.equal(r.ok, true);
    assert.equal(r.visits.ok, true);
    assert.deepEqual(r.visits.sheets, ["Декабрь Слоты 2026"]);
    const d2 = r.visits.byDay["2026-12-02"];
    assert.deepEqual(d2.map((x) => x.name), ["ЕЛЕНА", "Владимир"]);
    assert.equal(d2[0].t, "11:00");
    assert.equal(d2[0].fmt, "Выезд");
    assert.equal(d2[0].mppt, "Татьяна");
    assert.equal(d2[0].mop, "ПАА");
    assert.equal(d2[0].st, "Встреча проведена");
    assert.equal(d2[1].t, "18:30");
    assert.deepEqual(r.visits.byDay["2026-12-03"].map((x) => x.name), ["Валерия"]);
    assert.equal(r.visits.byDay["2026-12-04"], undefined);
    const raw = JSON.stringify(r.visits);
    assert.equal(raw.includes("7903"), false);
    assert.equal(raw.includes("7913"), false);
    assert.equal(raw.includes("7915"), false);
    assert.equal(/отмена/i.test(raw), false);
    assert.equal(e.externalWrites.length, 0);
  });
  t("список замеров зависит от запрошенного дня; менеджер его не получает", () => {
    const only3 = syncR(ownerKey, "2026-12-03", "2026-12-03");
    assert.deepEqual(Object.keys(only3.visits.byDay), ["2026-12-03"]);
    const m = syncR(e.keyOf(mgr.id), "2026-12-02", "2026-12-03");
    assert.equal(m.visits, undefined);
    const rep = e.call({ action: "sync", key: ownerKey, sec: "r", from: "2026-12-02", to: "2026-12-03" });
    assert.equal(rep.visits, undefined);
  });
  t("два похожих листа слотов: данные не выбираются и запись не идёт", () => {
    const alt = "слоты-декабрь-2026";
    ["Дата", "Время", "Имя"].forEach((h, i) => e.putExt(SLOTS, alt, 1, i + 1, h));
    e.putExt(SLOTS, alt, 2, 11, "2");
    e.putExt(SLOTS, alt, 2, 12, "декабрь");
    e.putExt(SLOTS, alt, 2, 13, "2026 г.");
    e.putExt(SLOTS, alt, 3, 2, "12.00");
    e.putExt(SLOTS, alt, 3, 3, "Особый");
    e.putExt(SLOTS, "Исходник Слоты 2026", 1, 1, "Дата");
    e.cache = {};
    const r = syncR(ownerKey, "2026-12-02", "2026-12-02");
    assert.equal(r.visits.ok, false);
    assert.equal(r.visits.error, "ambiguous");
    assert.equal(r.visits.byDay["2026-12-02"], undefined);
    assert.ok(r.visits.notes.some((t) => t.indexOf("Несколько листов") === 0));
    assert.equal(e.call({ action: "setMop", key: ownerKey, date: "2026-12-02", time: "11:00", name: "ЕЛЕНА", mop: "БГВ" }).error, "ambiguous");
    assert.equal(e.mopWrites.length, 0);
  });
}

console.log("МОП и смена месяца");
{
  const SLOTS = "1RuHF-bOhLPPwrz8QpmSsg7emNfZbu047LMZ4BcamAug";
  const e = createEnv({ now: "2026-12-03T09:00:00Z" });
  const { ownerKey } = e.setup();
  const mgr = e.call({ action: "addPerson", key: ownerKey, name: "Иван", role: "manager" });
  const adm = e.call({ action: "addPerson", key: ownerKey, name: "Алексей", role: "admin" });
  const sheet = "Декабрь Слоты 2026";
  const list = ["ПАА", "ЛДА", "БГВ"];
  ["Дата", "Время", "Имя", "Телефон", "Формат встречи", "Адрес", "МППТ"].forEach((h, i) => e.putExt(SLOTS, sheet, 10, i + 1, h));
  e.putExt(SLOTS, sheet, 10, 37, "МОП");
  e.putExt(SLOTS, sheet, 10, 38, "Статус");
  const ban = (row, day) => {
    e.putExt(SLOTS, sheet, row, 11, String(day));
    e.putExt(SLOTS, sheet, row, 12, "декабрь");
    e.putExt(SLOTS, sheet, row, 13, "2026 г.");
  };
  const visit = (row, date, time, name, phone, mop) => {
    if (date) e.putExt(SLOTS, sheet, row, 1, date);
    e.putExt(SLOTS, sheet, row, 2, time);
    e.putExt(SLOTS, sheet, row, 3, name);
    e.putExt(SLOTS, sheet, row, 4, phone);
    e.putExt(SLOTS, sheet, row, 5, "Выезд");
    e.putExt(SLOTS, sheet, row, 37, mop);
    e.setExtList(SLOTS, sheet, row, 37, list);
  };
  ban(11, 2);
  visit(12, "02.12", "11.00", "ЕЛЕНА", "79031825440", "ПАА");
  visit(13, "02.12", "11.00 ОТМЕНА КЛИЕНТОМ", "ТАТЬЯНА", "79130000000", "БГВ");
  visit(14, "", "18.30", "Владимир", "79150000000", "БГВ");
  ban(15, 3);
  visit(16, "", "11.30", "Валерия", "79770000000", "ЛДА");
  ban(17, 31);
  visit(18, "", "10.00", "Конец", "79000000000", "ПАА");
  e.putExt(SLOTS, "Выездные дизайнеры", 3, 2, "Фамилия имя");
  e.putExt(SLOTS, "Выездные дизайнеры", 3, 3, "Абрревиатура");
  e.putExt(SLOTS, "Выездные дизайнеры", 4, 2, "Пашков Алексей");
  e.putExt(SLOTS, "Выездные дизайнеры", 4, 3, "ПАА");
  e.putExt(SLOTS, "Выездные дизайнеры", 5, 2, "Бельков Герман");
  e.putExt(SLOTS, "Выездные дизайнеры", 5, 3, "БГВ");
  const syncR = (key, from, to, extra = {}) => e.call({ action: "sync", key, from, to, ...extra });
  const setMop = (key, date, time, name, mop, extra = {}) => e.call({ action: "setMop", key, date, time, name, mop, ...extra });
  t("список МОП берётся с листа дизайнеров, ЛДА из AK в список не попадает", () => {
    const r = syncR(ownerKey, "2026-12-02", "2026-12-03");
    assert.deepEqual(r.visits.lists["2026-12"], ["БГВ", "ПАА"]);
    assert.equal(r.visits.byDay["2026-12-03"].find((x) => x.name === "Валерия").mop, "ЛДА");
    assert.equal(r.visits.byDay["2026-12-02"].find((x) => x.name === "ЕЛЕНА").mop, "ПАА");
    assert.equal(JSON.stringify(r.visits).includes("7903"), false);
  });
  t("админ пишет только AK этой строки, если дата, время и имя совпали", () => {
    const r = setMop(ownerKey, "2026-12-02", "11:00", "ЕЛЕНА", "бгв", { withSync: true, from: "2026-12-02", to: "2026-12-02" });
    assert.equal(r.ok, true);
    assert.equal(r.mop, "БГВ");
    assert.equal(r.visits.byDay["2026-12-02"].find((x) => x.name === "ЕЛЕНА").mop, "БГВ");
    assert.deepEqual(e.mopWrites, [{ sheet, row: 12, col: 37, value: "БГВ" }]);
    assert.deepEqual(e.externalWrites, ["Декабрь Слоты 2026 setValue"]);
    const row = e.externalSheet(SLOTS, sheet).cells[11];
    assert.equal(row[0], "02.12");
    assert.equal(row[2], "ЕЛЕНА");
    assert.equal(row[3], "79031825440");
    assert.equal(row[36], "БГВ");
    const again = syncR(ownerKey, "2026-12-02", "2026-12-02");
    assert.equal(again.visits.byDay["2026-12-02"].find((x) => x.name === "ЕЛЕНА").mop, "БГВ");
  });
  t("менеджер, чужое имя, две строки, чужой код и отмена не пишут AK", () => {
    const n0 = e.mopWrites.length;
    assert.equal(setMop(e.keyOf(mgr.id), "2026-12-02", "11:00", "ЕЛЕНА", "ЛДА").error, "no_rights");
    assert.equal(setMop(ownerKey, "2026-12-02", "11:00", "Нет такого", "ЛДА").error, "not_found");
    assert.equal(setMop(ownerKey, "2026-12-02", "11:00", "ТАТЬЯНА", "ЛДА").error, "not_found");
    assert.equal(setMop(ownerKey, "2026-12-02", "18:30", "Владимир", "ХХХ").error, "bad_mop");
    assert.equal(e.call({ action: "setMop", key: ownerKey, sec: "r", date: "2026-12-02", time: "18:30", name: "Владимир", mop: "ЛДА" }).error, "no_rights");
    visit(19, "02.12", "11.00", "ЕЛЕНА", "79030000000", "ПАА");
    e.cache = {};
    assert.equal(setMop(ownerKey, "2026-12-02", "11:00", "ЕЛЕНА", "ЛДА").error, "ambiguous");
    assert.equal(e.mopWrites.length, n0);
  });
  t("админ меняет МОП, стык декабря и января не затирает декабрь", () => {
    assert.equal(setMop(e.keyOf(adm.id), "2026-12-02", "18:30", "Владимир", "лда").error, "bad_mop");
    const r = setMop(e.keyOf(adm.id), "2026-12-02", "18:30", "Владимир", "ПАА");
    assert.equal(r.ok, true);
    assert.equal(r.mop, "ПАА");
    assert.equal(e.mopWrites[e.mopWrites.length - 1].col, 37);
    assert.equal(e.mopWrites[e.mopWrites.length - 1].value, "ПАА");
    const cross = syncR(ownerKey, "2026-12-31", "2027-01-02");
    assert.equal(cross.slots.ok, true);
    assert.ok(cross.slots.missing.includes("Январь Слоты 2027"));
    assert.equal(cross.slots.days.find((d) => d.d === "2027-01-01").miss, true);
    assert.equal(cross.visits.byDay["2026-12-31"][0].name, "Конец");
    assert.ok(cross.visits.missingMonths.includes("2027-01"));
    const jan = syncR(ownerKey, "2027-01-01", "2027-01-02");
    assert.equal(jan.slots.error, "no_sheet");
    assert.equal(jan.visits.error, "no_sheet");
    const n = e.mopWrites.length;
    assert.equal(setMop(ownerKey, "2027-01-02", "11:00", "ЕЛЕНА", "БГВ").error, "no_sheet");
    assert.equal(e.mopWrites.length, n);
  });
}

console.log("Название листа и код вне списка ячейки");
{
  const SLOTS = "1RuHF-bOhLPPwrz8QpmSsg7emNfZbu047LMZ4BcamAug";
  const e = createEnv({ now: "2026-12-02T09:00:00Z" });
  const { ownerKey } = e.setup();
  const name = "Слоты декабрь 2026";
  e.putExt(SLOTS, name, 1, 1, "Дата");
  e.putExt(SLOTS, name, 1, 2, "Время");
  e.putExt(SLOTS, name, 1, 3, "Имя");
  e.putExt(SLOTS, name, 1, 37, "МОП");
  e.putExt(SLOTS, name, 2, 11, "2");
  e.putExt(SLOTS, name, 2, 12, "декабрь");
  e.putExt(SLOTS, name, 2, 13, "2026 г.");
  e.putExt(SLOTS, name, 3, 2, "11.00");
  e.putExt(SLOTS, name, 3, 3, "ЕЛЕНА");
  e.putExt(SLOTS, name, 3, 37, "ПАА");
  e.setExtList(SLOTS, name, 3, 37, ["ПАА", "ЛДА", "БГВ"]);
  e.putExt(SLOTS, "Исходник Слоты 2026", 1, 1, "Дата");
  e.putExt(SLOTS, "Выездные дизайнеры", 2, 3, "аббревиатура");
  e.putExt(SLOTS, "Выездные дизайнеры", 3, 3, "ПАА");
  e.putExt(SLOTS, "Выездные дизайнеры", 4, 3, "НОВ");
  t("чуть другое название листа берётся, исходник не берётся", () => {
    const r = e.call({ action: "sync", key: ownerKey, from: "2026-12-02", to: "2026-12-02" });
    assert.equal(r.visits.ok, true);
    assert.deepEqual(r.visits.sheets, [name]);
    assert.ok(r.visits.notes.some((t) => t.indexOf("Взят лист") === 0));
    assert.equal(JSON.stringify(r.visits.notes).includes("Исходник"), false);
    assert.deepEqual(r.visits.lists["2026-12"], ["НОВ", "ПАА"]);
  });
  t("код дизайнера вне проверки AK записывается и помечается", () => {
    const w = e.call({ action: "setMop", key: ownerKey, date: "2026-12-02", time: "11:00", name: "ЕЛЕНА", mop: "НОВ" });
    assert.equal(w.ok, true);
    assert.equal(w.validation, true);
    assert.equal(w.mop, "НОВ");
    assert.equal(e.mopWrites.length, 1);
    assert.equal(e.mopWrites[0].col, 37);
    assert.equal(e.mopWrites[0].value, "НОВ");
  });
}

console.log("Встречи менеджера");
{
  const fs = require("node:fs");
  const path = require("node:path");
  t("в Code.gs нет символов | и &", () => {
    const src = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "Code.gs"), "utf8");
    assert.equal(src.includes("|"), false);
    assert.equal(src.includes("&"), false);
  });

  const SLOTS = "1RuHF-bOhLPPwrz8QpmSsg7emNfZbu047LMZ4BcamAug";
  const e = createEnv({ now: "2026-12-04T09:00:00Z" }); // 12:00 МСК, пятница 4 декабря
  const { ownerKey } = e.setup();
  const german = e.call({ action: "addPerson", key: ownerKey, name: "Герман", role: "manager" });
  const ivan = e.call({ action: "addPerson", key: ownerKey, name: "Иван", role: "manager" });
  const adm = e.call({ action: "addPerson", key: ownerKey, name: "Алексей", role: "admin", perms: { seeAll: true } });
  const sheet = "Декабрь Слоты 2026";
  const nov = "Ноябрь Слоты 2026";
  const head = ["Дата", "Время", "Имя", "Телефон", "Адрес", "Ссылка", "Комментарий МППТ", "МОП", "Статус", "Какие акции озвучены клиенту", "Комментарий ОП"];
  head.forEach((h, i) => e.putExt(SLOTS, sheet, 10, i + 1, h));
  head.forEach((h, i) => e.putExt(SLOTS, nov, 1, i + 1, h));
  const row = (sh, r, date, time, name, phone, addr, link, c1, mop, st, promo, c2) => {
    e.putExt(SLOTS, sh, r, 1, date);
    e.putExt(SLOTS, sh, r, 2, time);
    e.putExt(SLOTS, sh, r, 3, name);
    e.putExt(SLOTS, sh, r, 4, phone);
    e.putExt(SLOTS, sh, r, 5, addr);
    e.putExt(SLOTS, sh, r, 6, link);
    e.putExt(SLOTS, sh, r, 7, c1);
    e.putExt(SLOTS, sh, r, 8, mop);
    e.putExt(SLOTS, sh, r, 9, st);
    e.putExt(SLOTS, sh, r, 10, promo);
    e.putExt(SLOTS, sh, r, 11, c2);
  };
  row(sheet, 12, "02.12", "11.00", "ЕЛЕНА", "79031825440", "Зеленоград, Логвиненко 1820", "https://kitchencrm.amocrm.ru/leads/detail/34402595", "Угловая кухня на семью", "ПАА", "Встреча проведена", "30 процентов", "Ждёт мужа");
  row(sheet, 13, "05.12", "14.00", "МАРИЯ", "79683755957", "Ясенево, Рокотова 8", "https://kitchencrm.amocrm.ru/leads/detail/34467837", "Классика беж", "", "", "подарки", "");
  row(sheet, 14, "04.12", "19.30 ОТМЕНА", "ХАКИМОВ", "79036635144", "Балашиха", "https://kitchencrm.amocrm.ru/leads/detail/34462205", "отмена болезни", "БГВ", "Отмена", "", "");
  row(sheet, 17, "08.12", "16.00", "ВИКТОР", "79001112233", "Адрес Виктора", "https://kitchencrm.amocrm.ru/leads/detail/34470001", "Будущий замер", "БГВ", "", "", "Комментарий Виктора");
  row(nov, 2, "15.11", "10.00", "ОЛЬГА", "79160001122", "Старый адрес ноября", "https://kitchencrm.amocrm.ru/leads/detail/33000001", "Прошлый замер", "БГВ", "", "", "Комментарий ноября");
  e.putExt(SLOTS, "Выездные дизайнеры", 3, 2, "Фамилия имя");
  e.putExt(SLOTS, "Выездные дизайнеры", 3, 3, "Абрревиатура");
  e.putExt(SLOTS, "Выездные дизайнеры", 4, 2, "Пашков Алексей");
  e.putExt(SLOTS, "Выездные дизайнеры", 4, 3, "ПАА");
  e.putExt(SLOTS, "Выездные дизайнеры", 5, 2, "Бельков Герман");
  e.putExt(SLOTS, "Выездные дизайнеры", 5, 3, "БГВ");
  const gKey = e.keyOf(german.id);
  const iKey = e.keyOf(ivan.id);
  t("владелец указывает код МОП, чужой код отклоняется", () => {
    assert.equal(e.call({ action: "updatePerson", key: ownerKey, id: german.id, mop: "бгв" }).ok, true);
    assert.equal(e.call({ action: "updatePerson", key: ownerKey, id: ivan.id, mop: "ПАА" }).ok, true);
    assert.equal(e.call({ action: "updatePerson", key: ownerKey, id: german.id, mop: "НЕТ" }).error, "bad_mop");
    assert.equal(e.call({ action: "updatePerson", key: gKey, id: german.id, mop: "ПАА" }).error, "no_rights");
    const manage = e.call({ action: "sync", key: ownerKey }).manage;
    assert.equal(manage.find((p) => p.id === german.id).mop, "БГВ");
    assert.equal(manage.find((p) => p.id === german.id).mopName, "Бельков Герман");
  });
  t("менеджер видит свои прошлые и будущие замеры, телефон чужим не уходит", () => {
    const g = e.call({ action: "sync", key: gKey, from: "2026-12-04", to: "2026-12-04" });
    assert.equal(g.meetings.bound, true);
    assert.equal(g.meetings.mop, "БГВ");
    assert.equal(g.visits, undefined);
    const names = g.meetings.rows.map((x) => x.name).sort();
    assert.deepEqual(names, ["ВИКТОР", "ОЛЬГА"]);
    const olga = g.meetings.rows.find((x) => x.name === "ОЛЬГА");
    const victor = g.meetings.rows.find((x) => x.name === "ВИКТОР");
    assert.equal(olga.phone, "79160001122");
    assert.equal(olga.date, "2026-11-15");
    assert.equal(victor.date, "2026-12-08");
    assert.equal(victor.time, "16:00");
    assert.equal(g.meetings.keNote, "");
    assert.equal(g.meetings.rows.some((x) => x.name === "ХАКИМОВ"), false);
    const owner = e.call({ action: "sync", key: ownerKey, from: "2026-12-04", to: "2026-12-04" });
    assert.equal(owner.meetings, undefined);
    assert.equal(JSON.stringify(owner.visits || {}).includes("7903"), false);
    assert.equal(JSON.stringify(owner).includes("79160001122"), false);
    assert.ok(owner.meetStatuses.length >= 5);
    assert.deepEqual(owner.mops.map((x) => x.code), ["БГВ", "ПАА"]);
  });
  t("первая проверка КЦ никому не пишет, повтор тоже", () => {
    e.tg.sent.length = 0;
    const r1 = e.ctx.checkMeasureAssign();
    assert.equal(r1.baselined, true);
    assert.equal(r1.sent, 0);
    assert.equal(e.tg.sent.length, 0);
    assert.equal(e.externalWrites.length, 0);
    const r2 = e.ctx.checkMeasureAssign();
    assert.equal(r2.baselined, false);
    assert.equal(r2.sent, 0);
    assert.equal(e.tg.sent.length, 0);
  });
  t("пустое поле МОП, затем имя: одно уведомление по нику из «Люди», без телефона", () => {
    assert.equal(e.call({ action: "updatePerson", key: ownerKey, id: ivan.id, telegram: "@Ivan_M" }).ok, true);
    e.tg.updates.push({ update_id: 800, message: { chat: { id: 555, type: "private" }, from: { username: "ivan_m" }, text: "/start" } });
    assert.equal(e.call({ action: "tgRefresh", key: ownerKey }).ok, true);
    assert.ok(e.tg.sent.some((m) => m.chat_id === "555" && /встречи/.test(m.text)));
    assert.ok(!e.tg.sent.some((m) => /ответьте своим кодом/.test(m.text)));
    e.tg.sent.length = 0;
    e.putExt(SLOTS, sheet, 13, 8, "ПАА");
    e.cache = {};
    const r = e.ctx.checkMeasureAssign();
    assert.equal(r.sent, 1);
    assert.equal(e.tg.sent.length, 1);
    const text = e.tg.sent[0].text;
    assert.equal(e.tg.sent[0].chat_id, "555");
    assert.match(text, /05\.12\.2026/);
    assert.match(text, /14:00/);
    assert.match(text, /Рокотова 8/);
    assert.match(text, /34467837/);
    assert.match(text, /Классика беж/);
    assert.match(text, /подарки/);
    assert.match(text, /МАРИЯ/);
    assert.equal(text.includes("79683755957"), false);
    const again = e.ctx.checkMeasureAssign();
    assert.equal(again.sent, 0);
    assert.equal(e.tg.sent.length, 1);
  });
  t("смена менеджера не шлёт уведомление и переносит встречу", () => {
    e.putExt(SLOTS, sheet, 13, 8, "БГВ");
    e.cache = {};
    e.tg.sent.length = 0;
    const r = e.ctx.checkMeasureAssign();
    assert.equal(r.sent, 0);
    assert.equal(e.tg.sent.length, 0);
    const g = e.call({ action: "sync", key: gKey });
    const i = e.call({ action: "sync", key: iKey });
    assert.ok(g.meetings.rows.some((x) => x.name === "МАРИЯ"));
    assert.ok(!i.meetings.rows.some((x) => x.name === "МАРИЯ"));
    assert.ok(i.meetings.rows.some((x) => x.name === "ЕЛЕНА"));
  });
  t("новая строка сразу с менеджером не считается назначением", () => {
    row(sheet, 15, "06.12", "11.00", "НОВАЯ", "79000000001", "Адрес новой", "https://kitchencrm.amocrm.ru/leads/detail/35000001", "Комментарий новой", "БГВ", "", "", "");
    e.cache = {};
    e.tg.sent.length = 0;
    const r = e.ctx.checkMeasureAssign();
    assert.equal(r.sent, 0);
    assert.equal(e.tg.sent.length, 0);
  });
  t("пустой проект сохраняется, кривая ссылка нет, чужой менеджер не пишет", () => {
    const maria = e.call({ action: "sync", key: gKey }).meetings.rows.find((x) => x.name === "МАРИЯ");
    assert.ok(maria);
    assert.equal(e.call({ action: "saveMeeting", key: gKey, meet: "nope", sum: "150000", project: "", comment: "", status: "" }).error, "bad_key");
    const empty = e.call({ action: "saveMeeting", key: gKey, meet: maria.key, sum: "150000", project: "", comment: "ждём", status: "", withSync: true });
    assert.equal(empty.ok, true);
    assert.equal(empty.meetings.rows.find((x) => x.key === maria.key).project, "");
    assert.equal(empty.meetings.rows.find((x) => x.key === maria.key).comment, "ждём");
    assert.equal(e.call({ action: "saveMeeting", key: gKey, meet: maria.key, sum: "150000", project: "=HYPERLINK(1)", comment: "", status: "" }).error, "bad_project");
    assert.equal(e.call({ action: "saveMeeting", key: gKey, meet: maria.key, sum: "150000", project: "сайт.ру", comment: "", status: "" }).error, "bad_project");
    const st = e.call({ action: "sync", key: gKey }).meetings.statuses;
    const ok = e.call({ action: "saveMeeting", key: gKey, meet: maria.key, sum: "150 000", project: "https://project.example/k", comment: "дожать в понедельник", status: st[0].id, withSync: true });
    assert.equal(ok.ok, true);
    const saved = ok.meetings.rows.find((x) => x.key === maria.key);
    assert.equal(saved.sum, "150 000");
    assert.equal(saved.project, "https://project.example/k");
    assert.equal(saved.comment, "дожать в понедельник");
    assert.equal(saved.status, st[0].id);
    assert.equal(e.call({ action: "saveMeeting", key: iKey, meet: maria.key, sum: "1", project: "https://project.example/k", comment: "", status: "" }).error, "no_rights");
    const elena = e.call({ action: "sync", key: iKey }).meetings.rows.find((x) => x.name === "ЕЛЕНА");
    assert.equal(e.call({ action: "saveMeeting", key: ownerKey, meet: elena.key, sum: "80000", project: "https://project.example/e", comment: "от владельца", status: "" }).ok, true);
  });
  t("после смены менеджера его поля остаются у встречи", () => {
    e.putExt(SLOTS, sheet, 13, 8, "ПАА");
    e.cache = {};
    e.tg.sent.length = 0;
    assert.equal(e.ctx.checkMeasureAssign().sent, 0);
    const rowBack = e.call({ action: "sync", key: iKey }).meetings.rows.find((x) => x.name === "МАРИЯ");
    assert.equal(rowBack.project, "https://project.example/k");
    assert.equal(rowBack.sum, "150 000");
    assert.ok(!e.call({ action: "sync", key: gKey }).meetings.rows.some((x) => x.name === "МАРИЯ"));
  });
  t("очистка и новое назначение снова шлёт, повторная проверка нет", () => {
    e.putExt(SLOTS, sheet, 13, 8, "");
    e.cache = {};
    assert.equal(e.ctx.checkMeasureAssign().sent, 0);
    e.putExt(SLOTS, sheet, 13, 8, "ПАА");
    e.cache = {};
    e.tg.sent.length = 0;
    const r = e.ctx.checkMeasureAssign();
    assert.equal(r.sent, 1);
    assert.match(e.tg.sent[0].text, /34467837/);
    assert.equal(e.ctx.checkMeasureAssign().sent, 0);
  });
  t("без чата уведомление ждёт привязки и не дублируется", () => {
    e.putExt(SLOTS, sheet, 16, 1, "07.12");
    e.putExt(SLOTS, sheet, 16, 2, "10.00");
    e.putExt(SLOTS, sheet, 16, 3, "СВЕТА");
    e.putExt(SLOTS, sheet, 16, 5, "Адрес Светы");
    e.putExt(SLOTS, sheet, 16, 6, "https://kitchencrm.amocrm.ru/leads/detail/36000002");
    e.putExt(SLOTS, sheet, 16, 7, "Комментарий Светы");
    e.putExt(SLOTS, sheet, 16, 8, "");
    e.cache = {};
    assert.equal(e.ctx.checkMeasureAssign().sent, 0);
    e.putExt(SLOTS, sheet, 16, 8, "БГВ");
    e.cache = {};
    e.tg.sent.length = 0;
    const wait = e.ctx.checkMeasureAssign();
    assert.equal(wait.sent, 0);
    assert.equal(wait.noChat, 1);
    assert.equal(e.tg.sent.length, 0);
    assert.equal(e.ctx.checkMeasureAssign().sent, 0);
    assert.equal(e.call({ action: "updatePerson", key: ownerKey, id: german.id, telegram: "german_m" }).ok, true);
    e.tg.updates.push({ update_id: 801, message: { chat: { id: 777, type: "private" }, from: { username: "german_m" }, text: "/start" } });
    e.tg.sent.length = 0;
    assert.equal(e.call({ action: "tgRefresh", key: ownerKey }).ok, true);
    assert.ok(e.tg.sent.some((m) => m.chat_id === "777" && /Светы/.test(m.text)));
    const n = e.tg.sent.filter((m) => /Светы/.test(m.text)).length;
    assert.equal(n, 1);
  });
  t("бот отдаёт встречи по нику и сохраняет без проекта", () => {
    e.tg.updates.push({ update_id: 802, message: { chat: { id: 555, type: "private" }, from: { username: "ivan_m" }, text: "встречи" } });
    e.tg.sent.length = 0;
    assert.equal(e.call({ action: "tgRefresh", key: ownerKey }).ok, true);
    const list = e.tg.sent.map((m) => m.text).join("\n");
    assert.match(list, /ЕЛЕНА/);
    assert.match(list, /МАРИЯ/);
    assert.match(list, /79031825440/);
    row(sheet, 18, "09.12", "12.00", "НИНА", "79009998877", "Адрес Нины", "https://kitchencrm.amocrm.ru/leads/detail/37000009", "", "ПАА", "", "", "");
    e.cache = {};
    e.tg.updates.push({ update_id: 803, message: { chat: { id: 555, type: "private" }, from: { username: "ivan_m" }, text: "37000009\nстатус: дожимаем" } });
    e.tg.sent.length = 0;
    e.call({ action: "tgRefresh", key: ownerKey });
    assert.match(e.tg.sent.map((m) => m.text).join("\n"), /Сохранено/);
    const nina = e.call({ action: "sync", key: iKey }).meetings.rows.find((x) => x.name === "НИНА");
    assert.equal(nina.project, "");
    assert.equal(nina.statusName, "дожимаем");
    e.tg.updates.push({ update_id: 805, message: { chat: { id: 555, type: "private" }, from: { username: "ivan_m" }, text: "встречи" } });
    e.tg.sent.length = 0;
    e.call({ action: "tgRefresh", key: ownerKey });
    assert.match(e.tg.sent.map((m) => m.text).join("\n"), /проект: не заполнен/);
    e.tg.updates.push({ update_id: 806, message: { chat: { id: 555, type: "private" }, from: { username: "ivan_m" }, text: "34402595\nсумма: 90000\nпроект: https://project.example/elena\nкомментарий: созвон\nстатус: дожимаем" } });
    e.tg.sent.length = 0;
    e.call({ action: "tgRefresh", key: ownerKey });
    assert.match(e.tg.sent.map((m) => m.text).join("\n"), /Сохранено/);
    const elena = e.call({ action: "sync", key: iKey }).meetings.rows.find((x) => x.name === "ЕЛЕНА");
    assert.equal(elena.sum, "90000");
    assert.equal(elena.project, "https://project.example/elena");
    assert.equal(elena.comment, "созвон");
    assert.equal(elena.statusName, "дожимаем");
  });
  t("владелец и админ меняют статусы, менеджер нет, скрытие не удаляет строку", () => {
    const before = e.call({ action: "sync", key: ownerKey }).meetStatuses;
    const refusal = before.find((s) => s.name === "отказ");
    const items = before.map((s) => ({ id: s.id, name: s.name === "дожимаем" ? "дожимаем ещё" : s.name, active: s.id !== refusal.id }));
    assert.equal(e.call({ action: "saveStatuses", key: gKey, items }).error, "no_rights");
    assert.equal(e.call({ action: "saveStatuses", key: e.keyOf(adm.id), items, add: "ждём смету" }).ok, true);
    const after = e.call({ action: "sync", key: ownerKey }).meetStatuses;
    assert.ok(after.some((s) => s.name === "дожимаем ещё" && s.active));
    assert.ok(after.some((s) => s.name === "отказ" && s.active === false));
    assert.ok(after.some((s) => s.name === "ждём смету" && s.active));
    assert.equal(after.length, before.length + 1);
    const active = e.call({ action: "sync", key: iKey }).meetings.statuses.map((s) => s.name);
    assert.ok(active.includes("дожимаем ещё"));
    assert.ok(!active.includes("отказ"));
    const sh = e.sheets.find((s) => s.name === "Статусы встреч");
    assert.ok(sh.cells.length > before.length);
  });
  t("триггер проверки замеров ставится вместе со сводкой и без второго веб-приложения", () => {
    assert.equal(e.call({ action: "saveSettings", key: ownerKey, time: "18:30" }).ok, true);
    assert.equal(e.triggers.filter((x) => x.fn === "checkMeasureAssign").length, 1);
    assert.equal(e.triggers.find((x) => x.fn === "checkMeasureAssign").everyMinutes, 5);
    assert.equal(e.triggers.filter((x) => x.fn === "collectTelegram").length, 1);
    assert.equal(e.triggers.filter((x) => x.fn === "sendDailySummary").length, 1);
  });
}

console.log("\nПройдено проверок: " + passed + (process.exitCode ? " (есть ошибки)" : ""));
