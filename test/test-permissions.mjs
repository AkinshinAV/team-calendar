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
  assert.ok(!env.tg.sent.some((m) => m.chat_id === "333"), "чужим не отвечаем");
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
  assert.match(text, /Занятость на сегодня — ср, 2 декабря/);
  assert.match(text, /Иван — сейчас занят до 11:00/);
  assert.match(text, /09:00–11:00 замер/);
  assert.match(text, /Новый менеджер — свободен весь день/);
  assert.ok(!/Пётр/.test(text), "удалённых нет в сводке");
  assert.ok(!/Админ Все/.test(text), "админов нет в сводке");
  env.setNow("2026-12-02T09:00:00Z");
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
  assert.ok(env.dialogs[0].html.includes("u=https%3A%2F%2Fscript.google.com%2Fmacros%2Fs%2FAKfycbwS0zSnfUKkOf8BouDyzXjPOXOa9LvBxiiwHcA3XH6bXiWvlGsB8dSPb2lX2zyAr0uTUQ%2Fexec"));
});
t("повторный setup не создаёт второго владельца и не стирает данные", () => {
  const before = env.ctx.loadPeople_().length;
  env.uiAnswers.push(null);
  env.ctx.setup();
  assert.equal(env.ctx.loadPeople_().length, before);
  assert.equal(sync(ownerKey).ok, true);
});
t("в коде Code.gs нет символов | и &", () => {
  const src = require("node:fs").readFileSync(new URL("../Code.gs", import.meta.url), "utf8");
  assert.equal(/[|&]/.test(src), false);
});

console.log("\nПройдено проверок: " + passed + (process.exitCode ? " (есть ошибки)" : ""));
