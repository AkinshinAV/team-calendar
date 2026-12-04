// Локальный сервер: отдаёт сайт и имитирует Apps Script (настоящий Code.gs в песочнице).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createEnv } = require("./gas-mock.cjs");

const port = Number(process.env.PORT || 8790);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const env = createEnv({ now: "2026-12-02T09:40:00Z" }); // 12:40 по Москве
env.execUrl = "http://localhost:" + port + "/exec";
const { ownerKey } = env.setup();

const mk = (name, role, perms, sec) => {
  const r = env.call({ action: "addPerson", key: ownerKey, name, role, sec });
  if (perms) env.call({ action: "updatePerson", key: ownerKey, id: r.id, perms });
  return { id: r.id, key: env.keyOf(r.id) };
};
const alex = mk("Алексей", "admin", { seeAll: true, archive: true });
const german = mk("Герман", "manager");
const viewer = mk("Дмитрий", "admin", { seeAll: true });
const ivan = mk("Иван Петров", "manager");
const maria = mk("Мария", "manager");
const sergey = mk("Сергей", "manager");
const olga = mk("Ольга", "manager");
const roman = mk("Роман Ремонтов", "manager", null, "r");
const lena = mk("Елена Смирнова", "manager", null, "r");
const boris = mk("Борис (кухни и ремонт)", "manager", null, "kr");
const T = "2026-12-02";
const d = (n) => { const x = new Date(Date.UTC(2026, 11, 2 + n)); return x.toISOString().slice(0, 10); };
const add = (k, person, date, from, to, text, sec) => {
  const r = env.call({ action: "save", key: ownerKey, sec, entry: { person, date, from, to, text } });
  if (!r.ok) console.error("seed", r);
};
add(0, ivan.id, d(-1), "10:00", "12:00", "Замер, Ленина 5");
add(0, ivan.id, d(-1), "14:00", "17:30", "Офис, смета");
add(0, ivan.id, T, "09:00", "11:30", "Замер, Рязанский 80к3");
add(0, ivan.id, T, "13:30", "14:30", "Встреча с клиентом, офис");
add(0, ivan.id, T, "16:00", "20:00", "Выезд на объект, Южнопортовая 26");
add(0, ivan.id, d(1), "10:00", "12:00", "Встреча, КП");
add(0, ivan.id, d(2), "09:00", "20:00", "Больничный");
add(0, ivan.id, d(4), "15:00", "16:00", "Склад");
add(0, maria.id, d(-1), "09:00", "13:00", "Объект");
add(0, maria.id, T, "10:00", "12:00", "Замер, Ленина 5");
add(0, maria.id, T, "12:30", "13:00", "Звонки");
add(0, maria.id, T, "15:00", "18:00", "Показ кухни, салон");
add(0, maria.id, d(3), "11:00", "13:00", "Замер");
add(0, sergey.id, T, "09:00", "20:00", "Отпуск");
add(0, sergey.id, d(1), "09:00", "20:00", "Отпуск");
add(0, olga.id, T, "11:00", "11:30", "Планёрка");
add(0, olga.id, T, "14:00", "16:00", "Согласование проекта");
add(0, alex.id, T, "10:00", "11:00", "Планёрка");
add(0, alex.id, d(2), "10:00", "18:00", "Объект, Рязанский 80к3");
const owner = env.ctx.loadPeople_().find((p) => p.role === "owner");
add(0, owner.id, d(-1), "11:00", "12:30", "Совещание по сметам");
add(0, owner.id, T, "09:30", "10:30", "Планёрка, офис");
add(0, owner.id, T, "14:00", "16:30", "Смета Южнопортовая 26");
add(0, owner.id, d(1), "10:00", "13:00", "Выезд на объект, Рязанский 80к3");
add(0, owner.id, d(3), "12:00", "14:00", "Встреча с клиентом");
add(0, owner.id, d(3), "16:00", "18:00", "КП по кухне");
// секция «Ремонт»
add(0, roman.id, d(-1), "09:00", "12:00", "Обмер, Ленинский 40", "r");
add(0, roman.id, T, "09:00", "13:00", "Демонтаж, Рязанский 80к3", "r");
add(0, roman.id, T, "15:00", "17:30", "Приёмка черновых работ", "r");
add(0, roman.id, d(1), "10:00", "18:00", "Объект, Южнопортовая 26", "r");
add(0, lena.id, T, "11:00", "12:00", "Закупка материалов", "r");
add(0, lena.id, T, "14:00", "16:00", "Замер санузла", "r");
add(0, lena.id, d(2), "09:00", "20:00", "Выходной", "r");
add(0, boris.id, T, "10:00", "11:30", "Замер кухни", "k");
add(0, boris.id, T, "13:00", "18:00", "Стяжка, Ленина 5", "r");
add(0, owner.id, T, "12:00", "13:00", "Обход объектов", "r");
// записи прошлых недель для архива
add(0, ivan.id, d(-10), "10:00", "12:00", "Замер, старый");
env.call({ action: "updatePerson", key: ownerKey, id: alex.id, telegram: "@alex_tg", summary: true });
env.call({ action: "updatePerson", key: ownerKey, id: viewer.id, telegram: "dmitry_tg", summary: true });
env.tg.updates.push({ update_id: 900, message: { chat: { id: 77, type: "private" }, from: { username: "alex_tg" }, text: "/start" } });
env.call({ action: "tgRefresh", key: ownerKey });
const keys = { roman: roman.key, lena: lena.key, boris: boris.key, owner: ownerKey, alex: alex.key, german: german.key, viewer: viewer.key, ivan: ivan.key, maria: maria.key, sergey: sergey.key, olga: olga.key };

// Мок внешних таблиц (только для локальных скриншотов). Живые таблицы сервер не пишет.
const SLOTS_ID = "1RuHF-bOhLPPwrz8QpmSsg7emNfZbu047LMZ4BcamAug";
const MPP_ID = "1arVDKSLOOOGEqwAWZBqp1YjRY5iB_wK3kzcMDLvqb4k";
const Y = "#ffff00", O = "#ff9900", BL = "#0000ff", PK = "#ead1dc", CY = "#00ffff";
const slotSheet = "Декабрь Слоты 2026";
env.putExt(SLOTS_ID, slotSheet, 8, 1, "10:00-11:00", "#c9daf8");
env.putExt(SLOTS_ID, slotSheet, 9, 1, "14:00-15:00", "#c9daf8");
env.putExt(SLOTS_ID, slotSheet, 10, 1, "18:00-19:00", "#c9daf8");
const heads = [Y, Y, Y, Y, O, O, Y];
const cells = [
  [[["", Y], ["", Y], ["", BL]], [["", Y], ["", BL], ["", BL]], [["", Y], ["", Y], ["", BL]]],
  [[["", Y], ["11.00", CY], ["", BL]], [["", Y], ["", BL], ["", BL]], [["18.30", PK], ["", Y], ["", BL]]],
  [[["11.30", PK], ["", BL], ["", BL]], [["", Y], ["", BL], ["", BL]], [["", Y], ["", Y], ["", BL]]],
  [[["", BL], ["", BL], ["", BL]], [["", Y], ["", BL], ["", BL]], [["", BL], ["19.30", CY], ["", BL]]],
  [[["", Y], ["", Y], ["", BL]], [["13.00", PK], ["", BL], ["", BL]], [["18.00", PK], ["18.00", CY], ["", BL]]],
  [[["", Y], ["11.00", CY], ["", BL]], [["", Y], ["", BL], ["", BL]], [["", Y], ["", Y], ["", BL]]],
  [[["", Y], ["", Y], ["", BL]], [["", Y], ["", BL], ["", BL]], [["", Y], ["", Y], ["", BL]]]
];
for (let day = 1; day <= 7; day++) {
  const col = 2 + (day - 1) * 3;
  env.putExt(SLOTS_ID, slotSheet, 6, col, String(day).padStart(2, "0") + ".12", heads[day - 1]);
  for (let s = 0; s < 3; s++) for (let k = 0; k < 3; k++) {
    const [text, bg] = cells[day - 1][s][k];
    if (bg === Y) continue;
    env.putExt(SLOTS_ID, slotSheet, 8 + s, col + k, text, bg);
  }
}
const mppSheet = "График МПП декабрь";
env.putExt(MPP_ID, mppSheet, 6, 2, "Имя сотрудника");
for (let d = 1; d <= 31; d++) env.putExt(MPP_ID, mppSheet, 6, 2 + d, String(d));
env.putExt(MPP_ID, mppSheet, 7, 2, "ПАА");
[1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0].forEach((v, i) => env.putExt(MPP_ID, mppSheet, 7, 3 + i, v));
const vHead = ["Дата", "Время", "Имя", "Телефон", "Формат встречи", "Адрес", "МППТ"];
vHead.forEach((h, i) => env.putExt(SLOTS_ID, slotSheet, 30, i + 1, h));
env.putExt(SLOTS_ID, "Выездные дизайнеры", 3, 2, "Фамилия имя");
env.putExt(SLOTS_ID, "Выездные дизайнеры", 3, 3, "Абрревиатура");
env.putExt(SLOTS_ID, "Выездные дизайнеры", 4, 2, "Пашков Алексей");
env.putExt(SLOTS_ID, "Выездные дизайнеры", 4, 3, "ПАА");
env.putExt(SLOTS_ID, "Выездные дизайнеры", 5, 2, "Бельков Герман");
env.putExt(SLOTS_ID, "Выездные дизайнеры", 5, 3, "БГВ");
env.putExt(SLOTS_ID, slotSheet, 30, 8, "Комментарий МППТ");
env.putExt(SLOTS_ID, slotSheet, 30, 9, "Ссылка");
env.putExt(SLOTS_ID, slotSheet, 30, 10, "Комментарий ОП");
env.putExt(SLOTS_ID, slotSheet, 30, 37, "МОП");
env.putExt(SLOTS_ID, slotSheet, 30, 38, "Статус");
const mopList = ["ПАА", "ЛДА", "БГВ"];
const vBan = (row, day) => {
  env.putExt(SLOTS_ID, slotSheet, row, 11, String(day));
  env.putExt(SLOTS_ID, slotSheet, row, 12, "декабрь");
  env.putExt(SLOTS_ID, slotSheet, row, 13, "2026 г.");
};
vBan(31, 2);
env.putExt(SLOTS_ID, slotSheet, 32, 1, "02.12");
env.putExt(SLOTS_ID, slotSheet, 32, 2, "11.00");
env.putExt(SLOTS_ID, slotSheet, 32, 3, "Елена");
env.putExt(SLOTS_ID, slotSheet, 32, 4, "79031825440");
env.putExt(SLOTS_ID, slotSheet, 32, 5, "Выезд");
env.putExt(SLOTS_ID, slotSheet, 32, 6, "Зеленоград, ул. Логвиненко, д. 1820, кв. 82");
env.putExt(SLOTS_ID, slotSheet, 32, 7, "Татьяна");
env.putExt(SLOTS_ID, slotSheet, 32, 37, "ПАА");
env.setExtList(SLOTS_ID, slotSheet, 32, 37, mopList);
env.putExt(SLOTS_ID, slotSheet, 32, 38, "Встреча проведена");
env.putExt(SLOTS_ID, slotSheet, 33, 1, "02.12");
env.putExt(SLOTS_ID, slotSheet, 33, 2, "11.00 ОТМЕНА КЛИЕНТОМ");
env.putExt(SLOTS_ID, slotSheet, 33, 3, "Татьяна Владимир");
env.putExt(SLOTS_ID, slotSheet, 33, 4, "79137591963");
env.putExt(SLOTS_ID, slotSheet, 33, 5, "Выезд");
env.putExt(SLOTS_ID, slotSheet, 34, 2, "18.30");
env.putExt(SLOTS_ID, slotSheet, 34, 3, "Владимир");
env.putExt(SLOTS_ID, slotSheet, 34, 4, "79152976696");
env.putExt(SLOTS_ID, slotSheet, 34, 5, "Выезд");
env.putExt(SLOTS_ID, slotSheet, 34, 6, "Реутов, ул. Комсомольская, д. 3, корп. 1");
env.putExt(SLOTS_ID, slotSheet, 34, 7, "Людмила");
env.putExt(SLOTS_ID, slotSheet, 34, 8, "Клиент с Авито, план с размерами уже есть");
env.putExt(SLOTS_ID, slotSheet, 34, 9, "https://kitchencrm.amocrm.ru/leads/detail/34481273");
env.putExt(SLOTS_ID, slotSheet, 34, 10, "Хочет рассрочку");
env.putExt(SLOTS_ID, slotSheet, 34, 37, "БГВ");
env.setExtList(SLOTS_ID, slotSheet, 34, 37, mopList);
env.putExt(SLOTS_ID, slotSheet, 37, 1, "01.12");
env.putExt(SLOTS_ID, slotSheet, 37, 2, "10.00");
env.putExt(SLOTS_ID, slotSheet, 37, 3, "Ольга");
env.putExt(SLOTS_ID, slotSheet, 37, 4, "79160001122");
env.putExt(SLOTS_ID, slotSheet, 37, 6, "Старый адрес, ноябрьский перенос");
env.putExt(SLOTS_ID, slotSheet, 37, 9, "https://kitchencrm.amocrm.ru/leads/detail/33000001");
env.putExt(SLOTS_ID, slotSheet, 37, 37, "БГВ");
env.putExt(SLOTS_ID, slotSheet, 38, 1, "05.12");
env.putExt(SLOTS_ID, slotSheet, 38, 2, "16.00");
env.putExt(SLOTS_ID, slotSheet, 38, 3, "Виктор");
env.putExt(SLOTS_ID, slotSheet, 38, 4, "79001112233");
env.putExt(SLOTS_ID, slotSheet, 38, 6, "Адрес Виктора, будущий замер");
env.putExt(SLOTS_ID, slotSheet, 38, 9, "https://kitchencrm.amocrm.ru/leads/detail/34470001");
env.putExt(SLOTS_ID, slotSheet, 38, 37, "БГВ");
vBan(35, 3);
env.putExt(SLOTS_ID, slotSheet, 36, 2, "11.30");
env.putExt(SLOTS_ID, slotSheet, 36, 3, "Валерия");
env.putExt(SLOTS_ID, slotSheet, 36, 4, "79775120200");
env.putExt(SLOTS_ID, slotSheet, 36, 5, "Выезд");
env.putExt(SLOTS_ID, slotSheet, 36, 6, "Видное, ул. Черняховского, д. 38");
env.putExt(SLOTS_ID, slotSheet, 36, 7, "Людмила");
env.putExt(SLOTS_ID, slotSheet, 36, 37, "ЛДА");
env.setExtList(SLOTS_ID, slotSheet, 36, 37, mopList);
env.putExt(MPP_ID, mppSheet, 9, 2, "Герман");
[1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0].forEach((v, i) => env.putExt(MPP_ID, mppSheet, 9, 3 + i, v));
env.cache = {};
const bound = env.call({ action: "updatePerson", key: ownerKey, id: german.id, mop: "БГВ" });
if (!bound.ok) console.error("mop bind", bound);
fs.mkdirSync("/tmp/tc-test", { recursive: true });
fs.writeFileSync("/tmp/tc-test/keys.json", JSON.stringify(keys));

const mime = { ".html": "text/html;charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };
http.createServer(async (req, res) => {
  if (req.url === "/exec") {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString("utf8");
    const out = env.ctx.doPost({ postData: { contents: body } });
    res.writeHead(200, { "Content-Type": "text/plain;charset=utf-8", "Access-Control-Allow-Origin": "*" });
    let text = out.getContent();
    if (process.env.OLD_SERVER) { // имитация старого Code.gs без секций: поля sec/secs не приходят
      const o = JSON.parse(text); delete o.sec; delete o.secs; if (o.manage) o.manage.forEach((m) => delete m.sec);
      text = JSON.stringify(o);
    }
    return res.end(text);
  }
  let p = req.url.split("?")[0].split("#")[0];
  if (p === "/") p = "/index.html";
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("no"); }
  res.writeHead(200, { "Content-Type": mime[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(f).pipe(res);
}).listen(port, () => console.log("mock on " + port));
