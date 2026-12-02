// Скриншоты секций: node test/shots-sections.mjs (нужен запущенный test/mock-server.mjs на PORT)
import fs from "node:fs";
import { launch, newPage } from "./cdp.mjs";
const port = Number(process.env.PORT || 8790);
const keys = JSON.parse(fs.readFileSync("/tmp/tc-test/keys.json", "utf8"));
const out = new URL("../preview/", import.meta.url).pathname;
const link = (k) => `http://localhost:${port}/#u=${encodeURIComponent("http://localhost:" + port + "/exec")}&k=${k}`;
const { proc, port: cp } = await launch(9340);
try {
  const clickSeg = (id) => `document.querySelector('#secSeg [data-sec="${id}"]').click()`;
  // десктоп, владелец
  let pg = await newPage(cp, { width: 1280, height: 800, dpr: 1 });
  await pg.goto(link(keys.owner)); await pg.sleep(1500);
  await pg.eval(`document.querySelector('#personSel').value='all'; document.querySelector('#personSel').dispatchEvent(new Event('change'))`);
  await pg.sleep(800);
  await pg.shot(out + "sections-desktop-kitchen.png");
  await pg.eval(clickSeg("r")); await pg.sleep(1200);
  await pg.shot(out + "sections-desktop-repair.png");
  console.log("desktop seg:", await pg.eval(`document.querySelector('#secSeg').innerText`), "ls:", await pg.eval(`localStorage.getItem('tc-sec')`));
  // перезагрузка запоминает секцию
  await pg.goto(`http://localhost:${port}/`); await pg.sleep(1500);
  console.log("после перезагрузки выбрано:", await pg.eval(`document.querySelector('#secSeg [aria-selected=true]').textContent`));
  // карточка человека с секцией
  await pg.eval(`document.querySelector('#menuBtn').click()`); await pg.sleep(400);
  await pg.eval(`[...document.querySelectorAll('.li')].find(b=>/Люди/.test(b.textContent)).click()`); await pg.sleep(500);
  await pg.shot(out + "sections-desktop-people.png");
  console.log("ошибки:", pg.logs.join(" | ") || "нет");
  await pg.close();

  // телефон, владелец
  pg = await newPage(cp, { width: 390, height: 780, mobile: true, dpr: 2 });
  await pg.goto(link(keys.owner)); await pg.sleep(1500);
  await pg.eval(`localStorage.setItem('tc-sec','k')`);
  await pg.eval(`document.querySelector('#personSel').value='all'; document.querySelector('#personSel').dispatchEvent(new Event('change'))`);
  await pg.sleep(800);
  await pg.shot(out + "sections-phone-kitchen.png");
  await pg.eval(clickSeg("r")); await pg.sleep(1200);
  await pg.shot(out + "sections-phone-repair.png");
  await pg.eval(`document.querySelector('#menuBtn').click()`); await pg.sleep(400);
  await pg.eval(`[...document.querySelectorAll('.li')].find(b=>/Люди/.test(b.textContent)).click()`); await pg.sleep(500);
  await pg.eval(`[...document.querySelectorAll('.btn.primary')].find(b=>/Добавить/.test(b.textContent)).click()`); await pg.sleep(500);
  await pg.shot(out + "sections-phone-add-person.png");
  console.log("ошибки:", pg.logs.join(" | ") || "нет");
  await pg.close();

  // узкий телефон 360, владелец; менеджер ремонта (без переключателя)
  pg = await newPage(cp, { width: 360, height: 700, mobile: true, dpr: 2 });
  await pg.goto(link(keys.owner)); await pg.sleep(1500);
  await pg.shot(out + "sections-phone-360.png");
  await pg.close();
  pg = await newPage(cp, { width: 390, height: 780, mobile: true, dpr: 2 });
  await pg.goto(link(keys.roman)); await pg.sleep(1500);
  await pg.shot(out + "sections-phone-repair-manager.png");
  console.log("менеджер ремонта: заголовок =", await pg.eval(`document.querySelector('#appTitle').textContent`), ", переключатель скрыт =", await pg.eval(`document.querySelector('#secSeg').hidden`));
  await pg.close();
} finally { proc.kill(); }
