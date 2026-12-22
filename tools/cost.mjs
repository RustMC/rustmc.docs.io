// Shows what each part of a picture costs, in milliseconds, at one place.
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--use-angle=default", "--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage({ viewport: { width: 1440, height: 810 } });
await p.goto(process.argv[2] + "#debug");
await p.waitForSelector("#loading.over", { state: "attached", timeout: 25000 });
await p.waitForTimeout(1500);
console.log(await p.evaluate(async () => {
  const e = window.engine, gl = e.renderer.getContext(); e.stop(); e.pace = () => {};
  const out = [], px = new Uint8Array(4);
  const time = (name) => { const t = []; for (let i = 0; i < 14; i++) { const s = performance.now(); e.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - s); } t.sort((a, b) => a - b); out.push(name.padEnd(26) + t[7].toFixed(1) + " ms  " + (e.renderer.info.render.triangles / 1e6).toFixed(2) + "M"); };
  const hide = (test, f) => { const list = []; e.worldGroup.traverse((o) => { if (o.material && o.visible && test(o)) { o.visible = false; list.push(o); } }); f(); list.forEach((o) => (o.visible = true)); };
  const scale = (s) => { e.scale = s; e.resize(); };
  e.renderer.info.autoReset = false; const r = e.render.bind(e); e.render = () => { e.renderer.info.reset(); r(); };
  scale(1); time("everything, scale 1"); time("again");
  scale(0.55); time("scale 0.55"); scale(1);
  const trim = e.trim.bind(e);
  for (const n of ["solid", "cutout", "water"]) hide((o) => o.material.name === n, () => time("without " + n));
  hide(() => true, () => time("only sky, clouds, crabs"));
  e.quality.samples = 0; e.resize(); time("no antialiasing");
  e.uniforms.shadowOn.value = 0; time(" and no shadow lookups");
  return out.join("\n");
}));
await b.close();
