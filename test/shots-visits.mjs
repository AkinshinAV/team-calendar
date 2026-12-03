// Скриншоты замеров: node test/shots-visits.mjs (нужен test/mock-server.mjs). Данные моковые.
import fs from "node:fs";
import { launch, newPage } from "./cdp.mjs";
const port = Number(process.env.PORT || 8916);
const keys = JSON.parse(fs.readFileSync("/tmp/tc-test/keys.json", "utf8"));
const out = process.env.OUT || "/tmp/tc-visits";
fs.mkdirSync(out, { recursive: true });
const link = (k) => `http://localhost:${port}/#u=${encodeURIComponent("http://localhost:" + port + "/exec")}&k=${k}`;
const { proc, port: cp } = await launch(9366);
const fail = (m) => { console.error("FAIL " + m); process.exitCode = 1; };
const mark = `(() => {
  const note = () => {
    const n = document.createElement("div");
    n.className = "mock-tag";
    n.textContent = "Моковые данные, не живая таблица";
    n.style.cssText = "font-size:12px;font-weight:700;color:#6B4A2B;margin:0 0 6px";
    return n;
  };
  const s = document.querySelector(".slots");
  if (s && !s.querySelector(":scope > .mock-tag")) s.prepend(note());
})()`;
const openAll = async (pg, key) => {
  await pg.goto(link(key)); await pg.sleep(1600);
  await pg.eval(`document.querySelector('#personSel').value='all'; document.querySelector('#personSel').dispatchEvent(new Event('change'))`);
  await pg.sleep(500);
};
const clickDay = async (pg, n) => {
  await pg.eval(`[...document.querySelectorAll('#strip .chip')].find(b => b.querySelector('b') && b.querySelector('b').textContent === ${JSON.stringify(String(n))}).click()`);
  await pg.sleep(400);
};
const visitState = `(() => {
  const box = document.querySelector('.visits');
  const text = box ? box.innerText : '';
  return {
    title: box ? box.querySelector('.visits-h').textContent : '',
    names: box ? [...box.querySelectorAll('.vn')].map(n => n.textContent) : [],
    text,
    slots: !!document.querySelector('.slots-grid')
  };
})()`;
try {
  let pg = await newPage(cp, { width: 1280, height: 980, dpr: 1 });
  await openAll(pg, keys.alex);
  let day2 = await pg.eval(visitState);
  console.log("day2", JSON.stringify(day2));
  if (!day2.slots) fail("нет сетки слотов");
  if (day2.title.indexOf("2 декабря") < 0) fail("заголовок не на 2 декабря: " + day2.title);
  if (day2.names.join(",") !== "Елена,Владимир") fail("на 2 декабря не те имена: " + day2.names.join(","));
  if (/7903|7913|7915|7977|ОТМЕНА|отмена/.test(day2.text)) fail("телефон или отмена попали на экран");
  const opts = await pg.eval(`[...document.querySelectorAll('.vrow select')].map(s => ({ v: s.value, o: [...s.options].map(x => x.value) }))`);
  console.log("mop", JSON.stringify(opts));
  if (!opts.length || opts[0].v !== "ПАА") fail("у Елены не выбран ПАА");
  if (opts[0].o.includes("ЛДА")) fail("ЛДА не должна быть в списке дизайнеров");
  if (!opts[0].o.includes("БГВ") || !opts[0].o.includes("ПАА")) fail("нет кодов дизайнеров");
  const twins = await pg.eval(`[...document.querySelectorAll('#personSel option:checked, #viewFilterBtn')].map(n => n.textContent.trim()).join('|')`);
  if (twins.split("|").filter((t) => t === "Все сотрудники").length > 1) fail("два списка «Все сотрудники»");
  await pg.eval(mark);
  await pg.shot(out + "/visits-desktop.png");
  await pg.eval(`(() => { const s = document.querySelector('.vrow select'); s.value = 'БГВ'; s.dispatchEvent(new Event('change')); })()`);
  await pg.sleep(900);
  const wrote = await pg.eval(`document.querySelector('.vrow select') && document.querySelector('.vrow select').value`);
  if (wrote !== "БГВ") fail("смена МОП не сохранилась: " + wrote);
  await clickDay(pg, 3);
  let day3 = await pg.eval(visitState);
  console.log("day3", JSON.stringify(day3));
  if (day3.title.indexOf("3 декабря") < 0) fail("после смены даты заголовок не обновился: " + day3.title);
  if (day3.names.join(",") !== "Валерия") fail("3 декабря должно быть только Валерия: " + day3.names.join(","));
  if (/Елена|Владимир/.test(day3.names.join(","))) fail("список не сменился");
  await clickDay(pg, 2);
  if (pg.logs.filter((l) => /EXC /.test(l)).length) fail("консоль: " + pg.logs.join(" | "));
  await pg.close();

  pg = await newPage(cp, { width: 390, height: 844, mobile: true, dpr: 2 });
  await openAll(pg, keys.alex);
  await clickDay(pg, 3);
  const phone = await pg.eval(visitState);
  console.log("phone", JSON.stringify(phone));
  if (phone.names.join(",") !== "Валерия") fail("телефон: не Валерия");
  if (/7903|ОТМЕНА|отмена/.test(phone.text)) fail("телефон: лишние данные");
  const overflow = await pg.eval(`document.documentElement.scrollWidth > document.documentElement.clientWidth + 2`);
  if (overflow) fail("страница шире экрана");
  await pg.eval(`document.querySelector('.visits').scrollIntoView({block:'center'})`);
  await pg.sleep(200);
  await pg.eval(mark);
  await pg.shot(out + "/visits-phone.png");
  await pg.close();

  pg = await newPage(cp, { width: 390, height: 700, mobile: true, dpr: 2 });
  await pg.goto(link(keys.ivan)); await pg.sleep(1400);
  const mgr = await pg.eval(`!!document.querySelector('.visits') || !!document.querySelector('.slots')`);
  if (mgr) fail("менеджер видит замеры или слоты");
  await pg.close();
  console.log(process.exitCode ? "есть ошибки" : "скрины готовы");
} finally { proc.kill(); }
