// Скриншоты слотов КЦ и «Выходной»: node test/shots-slots.mjs
// Нужен test/mock-server.mjs. Данные в кадре моковые.
import fs from "node:fs";
import { launch, newPage } from "./cdp.mjs";
const port = Number(process.env.PORT || 8914);
const keys = JSON.parse(fs.readFileSync("/tmp/tc-test/keys.json", "utf8"));
const out = process.env.OUT || "/tmp/tc-slots";
fs.mkdirSync(out, { recursive: true });
const link = (k) => `http://localhost:${port}/#u=${encodeURIComponent("http://localhost:" + port + "/exec")}&k=${k}`;
const { proc, port: cp } = await launch(9355);
const fail = (m) => { console.error("FAIL " + m); process.exitCode = 1; };
try {
  const mark = `(() => {
    const s = document.querySelector(".slots");
    if (!s || s.querySelector(".mock-tag")) return;
    const n = document.createElement("div");
    n.className = "mock-tag";
    n.textContent = "Моковые данные, не живая таблица";
    n.style.cssText = "font-size:12px;font-weight:700;color:#6B4A2B;margin:0 0 6px";
    s.prepend(n);
  })()`;
  let pg = await newPage(cp, { width: 1280, height: 920, dpr: 1 });
  await pg.goto(link(keys.alex)); await pg.sleep(1600);
  await pg.eval(`document.querySelector('#personSel').value='all'; document.querySelector('#personSel').dispatchEvent(new Event('change'))`);
  await pg.sleep(400);
  await pg.eval(`[...document.querySelectorAll('#strip .chip')].find(b => b.querySelector('b') && b.querySelector('b').textContent === '3').click()`);
  await pg.sleep(700);
  const desk = await pg.eval(`(() => {
    const slots = document.querySelector('.slots');
    const heads = [...document.querySelectorAll('.col .ch')].map(h => ({ name: h.querySelector('b') ? h.querySelector('b').textContent : '', sub: h.querySelector('span') ? h.querySelector('span').textContent : '' }));
    return {
      title: slots ? slots.querySelector('.slots-title').textContent : '',
      ro: slots ? slots.querySelector('.slots-ro').textContent : '',
      at: slots ? (slots.querySelector('.slots-at') || {}).textContent || '' : '',
      legend: slots ? slots.querySelector('.slots-leg').textContent : '',
      cell: slots ? [...slots.querySelectorAll('.sc')].some(c => c.textContent === '11.30') : false,
      days: slots ? [...slots.querySelectorAll('.sd')].map(d => d.textContent).join(' ') : '',
      heads,
      logs: null
    };
  })()`);
  console.log("desktop", JSON.stringify(desk));
  if (!/Слоты КЦ/.test(desk.title) || !/Декабрь Слоты 2026/.test(desk.title)) fail("нет заголовка слотов");
  if (desk.ro !== "только чтение") fail("нет пометки только чтение");
  if (!/2 декабря/.test(desk.at)) fail("нет времени данных");
  if (!/Людмила/.test(desk.legend) || !/Татьяна/.test(desk.legend) || !/нельзя занимать/.test(desk.legend)) fail("нет легенды");
  if (!desk.cell) fail("нет времени замера 11.30");
  if (!/Вт 1/.test(desk.days) || !/Пн 7/.test(desk.days)) fail("дни полоски не в блоке: " + desk.days);
  const g = desk.heads.find((h) => /Герман/.test(h.name));
  const a = desk.heads.find((h) => /Алексей/.test(h.name));
  if (!g || g.sub !== "Выходной") fail("у Германа нет Выходной: " + JSON.stringify(g));
  if (!a || a.sub === "Выходной") fail("у Алексея на 3 декабря не должно быть Выходной: " + JSON.stringify(a));
  await pg.eval(mark);
  await pg.shot(out + "/slots-desktop.png");
  await pg.eval(`document.querySelector('#personSel').selectedIndex = 0; document.querySelector('#personSel').dispatchEvent(new Event('change'))`);
  await pg.sleep(300);
  const oneHidden = await pg.eval(`!document.querySelector('.slots')`);
  if (!oneHidden) fail("в режиме одного человека блок слотов виден");
  if (pg.logs.filter((l) => /EXC|error/i.test(l)).length) fail("ошибки консоли: " + pg.logs.join(" | "));
  await pg.close();

  pg = await newPage(cp, { width: 1280, height: 800, dpr: 1 });
  await pg.goto(link(keys.owner)); await pg.sleep(1400);
  await pg.eval(`document.querySelector('#personSel').value='all'; document.querySelector('#personSel').dispatchEvent(new Event('change'))`);
  await pg.sleep(300);
  await pg.eval(`document.querySelector('#secSeg [data-sec="r"]').click()`);
  await pg.sleep(500);
  await pg.eval(`document.querySelector('#personSel').value='all'; document.querySelector('#personSel').dispatchEvent(new Event('change'))`);
  await pg.sleep(400);
  const repairHidden = await pg.eval(`!document.querySelector('.slots')`);
  if (!repairHidden) fail("в ремонте блок слотов виден");
  const repairOff = await pg.eval(`[...document.querySelectorAll('.col .ch span')].some(s => s.textContent === 'Выходной')`);
  if (repairOff) fail("в ремонте написан Выходной из кухонного графика");
  await pg.close();

  pg = await newPage(cp, { width: 390, height: 844, mobile: true, dpr: 2 });
  await pg.goto(link(keys.alex)); await pg.sleep(1600);
  await pg.eval(`document.querySelector('#personSel').value='all'; document.querySelector('#personSel').dispatchEvent(new Event('change'))`);
  await pg.sleep(400);
  await pg.eval(`[...document.querySelectorAll('#strip .chip')].find(b => b.querySelector('b') && b.querySelector('b').textContent === '3').click()`);
  await pg.sleep(700);
  await pg.eval(`(() => {
    const col = [...document.querySelectorAll('.col')].find((c) => /Герман/.test(c.textContent));
    const board = document.querySelector('.board');
    if (col && board) board.scrollLeft = Math.max(0, col.offsetLeft - 70);
  })()`);
  await pg.sleep(200);
  const phone = await pg.eval(`(() => {
    const at = document.querySelector('.slots-at');
    const g = [...document.querySelectorAll('.col .ch')].find(h => /Герман/.test(h.textContent));
    const box = g ? g.getBoundingClientRect() : null;
    return {
      has: !!document.querySelector('.slots'),
      atDisplay: at ? getComputedStyle(at).display : '',
      german: g ? g.querySelector('span').textContent : '',
      full: !!(box && box.left >= 0 && box.right <= window.innerWidth - 1),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    };
  })()`);
  console.log("phone", JSON.stringify(phone));
  if (!phone.has) fail("на телефоне нет блока");
  if (phone.atDisplay !== "none") fail("на телефоне видно время данных");
  if (phone.german !== "Выходной") fail("на телефоне у Германа не Выходной");
  if (!phone.full) fail("колонка Германа не целиком на экране");
  if (phone.overflow) fail("страница шире экрана");
  await pg.eval(mark);
  await pg.shot(out + "/slots-phone.png");
  if (pg.logs.filter((l) => /EXC|error/i.test(l)).length) fail("ошибки консоли телефона: " + pg.logs.join(" | "));
  await pg.close();

  pg = await newPage(cp, { width: 360, height: 740, mobile: true, dpr: 2 });
  await pg.goto(link(keys.ivan)); await pg.sleep(1500);
  const mgr = await pg.eval(`({ slots: !!document.querySelector('.slots'), all: [...document.querySelectorAll('#personSel option')].some(o => o.value === 'all') })`);
  console.log("manager", JSON.stringify(mgr));
  if (mgr.slots || mgr.all) fail("менеджер видит слоты или всех");
  await pg.close();
  console.log(process.exitCode ? "есть ошибки" : "скрины готовы");
} finally { proc.kill(); }
