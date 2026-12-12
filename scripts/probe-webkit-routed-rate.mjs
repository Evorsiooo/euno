// Manual probe, not part of CI. Shows that Playwright's WebKit reports an <audio> element's position far ahead
// of the sound once its playbackRate changes while it is routed into an AudioContext (ADR 0001, decision 9).
// Needs WebKit installed for Playwright. Run: node scripts/probe-webkit-routed-rate.mjs
// Each line is currentTime (seconds) every 250 ms. Expected: the "ctx" lines jump ahead, the "noctx" line does not.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { webkit } = require("playwright");
const browser = await webkit.launch();
const variants = [
  { name: "ctx-ramp-50ms", ctx: true, every: 50 },
  { name: "ctx-ramp-250ms", ctx: true, every: 250 },
  { name: "ctx-ramp-500ms", ctx: true, every: 500 },
  { name: "ctx-single-change", ctx: true, every: 0, single: true },
  { name: "noctx-ramp-50ms", ctx: false, every: 50 },
];
for (const v of variants) {
  const page = await browser.newPage();
  await page.goto("about:blank");
  const out = await page.evaluate(async (v) => {
    const mk = (s) => { const sr = 8000, n = sr * s * 2, b = new ArrayBuffer(44 + n), d = new DataView(b);
      const p = (o, t) => { for (let i = 0; i < t.length; i++) d.setUint8(o + i, t.charCodeAt(i)); };
      p(0, "RIFF"); d.setUint32(4, 36 + n, true); p(8, "WAVE"); p(12, "fmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
      d.setUint32(24, sr, true); d.setUint32(28, sr * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); p(36, "data"); d.setUint32(40, n, true);
      return URL.createObjectURL(new Blob([b], { type: "audio/wav" })); };
    const el = new Audio(); el.preservesPitch = true; el.muted = true; el.preload = "auto"; el.src = mk(120);
    await new Promise((r) => el.addEventListener("canplay", r, { once: true }));
    if (v.ctx) { const c = new AudioContext(); c.createMediaElementSource(el).connect(c.destination); }
    el.playbackRate = 1.05; await el.play();
    const t0 = performance.now(); const tr = [];
    let iv;
    if (v.single) setTimeout(() => { el.playbackRate = 1; }, 1000);
    else iv = setInterval(() => { const dt = performance.now() - t0; el.playbackRate = 1.05 - 0.05 * Math.min(1, Math.max(0, (dt - 1000) / 1500)); }, v.every);
    await new Promise((r) => { const s = setInterval(() => { tr.push(Math.round(el.currentTime * 10) / 10); if (performance.now() - t0 > 4000) { clearInterval(s); r(); } }, 250); });
    clearInterval(iv);
    return tr.join(" ");
  }, v);
  console.log(v.name, out);
  await page.close();
}
await browser.close();
