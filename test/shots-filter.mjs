import fs from "node:fs";
import { launch, newPage } from "./cdp.mjs";
const port = Number(process.env.PORT || 8798);
const keys = JSON.parse(fs.readFileSync("/tmp/tc-test/keys.json", "utf8"));
const out = new URL("../preview/", import.meta.url).pathname;
const link = (k) => `http://localhost:${port}/#u=${encodeURIComponent("http://localhost:" + port + "/exec")}&k=${k}`;
const { proc, port: cp } = await launch(9346);
const selectAll = `(() => { const s=document.querySelector('#personSel'); s.value='all'; s.dispatchEvent(new Event('change')); })()`;
async function uncheck(pg, names) {
  for (const name of names) {
    const open = await pg.eval(`document.querySelector('#viewFilterBtn') && document.querySelector('#viewFilterBtn').getAttribute('aria-expanded')`);
    if (open !== "true") { await pg.click("#viewFilterBtn"); await pg.sleep(250); }
    const ok = await pg.eval(`(() => {
      const lab = [...document.querySelectorAll('.view-filter-menu label.check')].find((l) => l.textContent.includes(${JSON.stringify(name)}));
      if (!lab) return false;
      const cb = lab.querySelector('input');
      if (cb.checked) cb.click();
      return true;
    })()`);
    if (!ok) throw new Error("no " + name);
    await pg.sleep(350);
  }
}
try {
  let pg = await newPage(cp, { width: 1280, height: 800, dpr: 1 });
  await pg.goto(link(keys.owner)); await pg.sleep(1600);
  await pg.eval(selectAll); await pg.sleep(900);
  await uncheck(pg, ["Алексей", "Дмитрий"]);
  await pg.sleep(300);
  await pg.shot(out + "filter-desktop-all.png");
  console.log("desktop:", await pg.eval(`document.querySelector('#viewFilterBtn').innerText`), "cols:", await pg.eval(`document.querySelectorAll('.ch').length`), "err:", pg.logs.join(" | ") || "нет");
  await pg.close();

  pg = await newPage(cp, { width: 390, height: 780, mobile: true, dpr: 2 });
  await pg.goto(link(keys.owner)); await pg.sleep(1600);
  await pg.eval(selectAll); await pg.sleep(900);
  // server already has Алексей+Дмитрий hidden from desktop save — open menu and also uncheck Сергей
  await uncheck(pg, ["Сергей"]);
  await pg.sleep(300);
  await pg.shot(out + "filter-phone-all.png");
  console.log("phone:", await pg.eval(`document.querySelector('#viewFilterBtn').innerText`), "err:", pg.logs.join(" | ") || "нет");

  // empty + close menu so the hint is visible
  const open = await pg.eval(`document.querySelector('#viewFilterBtn').getAttribute('aria-expanded')`);
  if (open !== "true") { await pg.click("#viewFilterBtn"); await pg.sleep(250); }
  await pg.eval(`document.querySelector('.view-filter-menu .vf-all input').click()`);
  await pg.sleep(400);
  if ((await pg.eval(`document.querySelector('#viewFilterBtn').getAttribute('aria-expanded')`)) === "true") {
    await pg.click("#viewFilterBtn"); await pg.sleep(250);
  }
  await pg.shot(out + "filter-phone-empty.png");
  console.log("empty:", await pg.eval(`document.querySelector('.board-empty') && document.querySelector('.board-empty').textContent`));
  await pg.close();
} finally { proc.kill(); }
