// Мини-драйвер Chrome через DevTools Protocol (без внешних пакетов).
import { spawn } from "node:child_process";
import fs from "node:fs";

export async function launch(port = 9333) {
  const dir = "/tmp/tc-test/profile-" + port;
  const proc = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
    "--remote-debugging-port=" + port, "--user-data-dir=" + dir, "--remote-allow-origins=*", "about:blank"], { stdio: "ignore" });
  let info;
  for (let i = 0; i < 50; i++) {
    try { info = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json(); break; } catch (e) { await new Promise((r) => setTimeout(r, 200)); }
  }
  if (!info) throw new Error("chrome not started");
  return { proc, port };
}

export async function newPage(port, { width, height, mobile = false, dpr = 2 }) {
  const t = await (await fetch("http://127.0.0.1:" + port + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0; const pending = new Map(); const logs = [];
  ws.addEventListener("message", (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === "Runtime.consoleAPICalled") logs.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
    if (msg.method === "Runtime.exceptionThrown") logs.push("EXC " + JSON.stringify(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
  });
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile });
  if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const api = {
    logs,
    goto: async (url) => { await send("Page.navigate", { url }); await api.sleep(1200); },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    eval: async (expr) => {
      const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result.exceptionDetails) throw new Error("eval: " + JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
      return r.result.result.value;
    },
    click: (sel) => api.eval(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)throw new Error('no '+${JSON.stringify(sel)});e.click();return true})()`),
    shot: async (file, { full = false } = {}) => {
      let params = { format: "png" };
      if (full) {
        const m = await send("Page.getLayoutMetrics");
        const h = Math.ceil(m.result.cssContentSize.height);
        params = { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: m.result.cssContentSize.width, height: h, scale: 1 } };
      }
      const r = await send("Page.captureScreenshot", params);
      fs.writeFileSync(file, Buffer.from(r.result.data, "base64"));
    },
    close: async () => { try { ws.close(); } catch (e) {} }
  };
  return api;
}
