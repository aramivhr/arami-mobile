// Swipes the real calendar screen in a browser and measures, on every frame,
// how far each date is from its column. Fails when any is off by over 1 px.
//
//   npm run check:calendar            (about 15 seconds; needs Playwright with Chromium)
//   npm run check:calendar -- <dir>   (the calendar of another checkout of this app)
//
// "late" delays every scroll event by three frames, standing in for a phone
// that is busy: a layout that copies one scroll position to another drifts
// there, a layout that scrolls as one piece does not. A browser is not an
// iPhone, so this checks the layout, not how smooth the phone feels.
import { build } from "esbuild";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] ?? path.join(here, "../.."));
const own = path.resolve(here, "../..");
const shots = process.env.SHOTS;
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch {
  ({ chromium } = createRequire(import.meta.url)(path.join(execSync("npm root -g").toString().trim(), "playwright")));
}

const fakes = {
  "expo-router": `export const router={push(){},back(){},replace(){}};export const useRouter=()=>router;export const useLocalSearchParams=()=>({});`,
  "react-native-safe-area-context": `export const useSafeAreaInsets=()=>({top:0,bottom:0,left:0,right:0});`,
  "@/lib/supabase": `export const supabase=new Proxy({},{get:(_,k)=>{const d=globalThis.__db;return typeof d[k]==='function'?d[k].bind(d):d[k];}});export const invokeFunction=async(n,b)=>(await supabase.functions.invoke(n,{body:b})).data;`,
  "@/hooks/auth": `export const useAuth=()=>({user:globalThis.__user,session:{},loading:false});`,
  "@react-native-async-storage/async-storage": `export default {getItem:async()=>null,setItem:async()=>{},removeItem:async()=>{}};`,
};
const resolveExt = (p) => [p, ...[".web.tsx", ".web.ts", ".tsx", ".ts", "/index.tsx", "/index.ts"].map((e) => p + e)].find((f) => existsSync(f) && path.extname(f));
const out = await build({
  entryPoints: [path.join(here, "app.tsx")],
  bundle: true, write: false, format: "iife", jsx: "automatic", platform: "browser",
  nodePaths: [path.join(own, "node_modules")],
  resolveExtensions: [".web.tsx", ".web.ts", ".web.js", ".tsx", ".ts", ".mjs", ".js", ".json"],
  mainFields: ["browser", "module", "main"],
  loader: { ".png": "dataurl", ".ttf": "dataurl", ".js": "jsx" },
  define: { "process.env.NODE_ENV": '"production"', __DEV__: "false", global: "globalThis", "process.env": "{}" },
  logLevel: "error",
  plugins: [{
    name: "app",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => (a.path in fakes ? { path: a.path, namespace: "fake" } : undefined));
      b.onLoad({ filter: /.*/, namespace: "fake" }, (a) => ({ contents: fakes[a.path], loader: "js" }));
      b.onResolve({ filter: /^react-native$/ }, () => ({ path: path.join(own, "node_modules/react-native-web/dist/index.js") }));
      b.onResolve({ filter: /^@\// }, (a) => ({ path: resolveExt(path.join(root, "src", a.path.slice(2))) }));
    },
  }],
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 440, height: 900 }, hasTouch: true, isMobile: true, deviceScaleFactor: shots ? 2 : 1 });
page.on("pageerror", (e) => console.error("page error:", e.stack));
page.on("console", (m) => m.type() === "error" && console.error(m.text()));
await page.addInitScript(() => {
  // Every scroll event reaches the app `__late` frames after it happened.
  globalThis.__late = 0;
  addEventListener("scroll", (e) => {
    if (e.__again || !globalThis.__late) return;
    e.stopImmediatePropagation();
    const t = e.target;
    let left = globalThis.__late;
    const again = () => {
      if (--left > 0) return requestAnimationFrame(again);
      const c = new Event("scroll");
      c.__again = true;
      t.dispatchEvent(c);
    };
    requestAnimationFrame(again);
  }, true);
});
await page.setContent(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><style>html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}</style><div id=root></div>`);
await page.addScriptTag({ content: out.outputFiles[0].text });
await page.waitForFunction(() => document.body.innerText.includes("AED 5"), null, { timeout: 15000 }).catch(async (e) => {
  console.error("the calendar did not load:", (await page.evaluate(() => document.body.innerText)).replace(/\n/g, " ").slice(-700));
  throw e;
});
await page.waitForTimeout(400);

await page.evaluate(() => {
  const all = [...document.querySelectorAll("div")].filter((d) => d.children.length >= 28);
  const strip = all.find((d) => /^[SMTWF]\d+$/.test(d.children[0].textContent.trim()) && /^[SMTWF]\d+$/.test(d.children[27].textContent.trim()));
  const row = all.find((d) => d !== strip && Math.round(d.getBoundingClientRect().height) === 34);
  let grid = row;
  while (!(grid.scrollWidth > grid.clientWidth + 50 && /auto|scroll/.test(getComputedStyle(grid).overflowX))) grid = grid.parentElement;
  let pageEl = grid.parentElement;
  while (!(pageEl.scrollHeight > pageEl.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(pageEl).overflowY))) pageEl = pageEl.parentElement;
  const n = [...strip.children].filter((x) => /^[SMTWF]\d+$/.test(x.textContent.trim())).length;
  const left = (x) => x.getBoundingClientRect().left;
  globalThis.__cal = {
    grid, pageEl, strip,
    off: () => { let m = 0; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(left(strip.children[i]) - left(row.children[i]))); return m; },
    pinned: () => strip.getBoundingClientRect().top - pageEl.getBoundingClientRect().top,
    // Sweeps across the grid and back, about as fast as a flick, measuring each frame.
    sweep: (el, axis) => new Promise((done) => {
      const max = axis === "x" ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
      let f = 0, worst = 0, sum = 0, moved = 0;
      const step = () => {
        const off = globalThis.__cal.off();
        worst = Math.max(worst, off); sum += off; moved += 1;
        if (++f > 120) return done({ worst, mean: sum / moved, frames: moved });
        const v = (max * (1 - Math.cos((f / 120) * 4 * Math.PI))) / 2;
        if (axis === "x") el.scrollLeft = v; else el.scrollTop = v;
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }),
  };
});

const results = [];
const run = async (name, late, axis) => {
  await page.evaluate((l) => { globalThis.__late = l; }, late);
  const r = await page.evaluate((a) => globalThis.__cal.sweep(a === "x" ? globalThis.__cal.grid : globalThis.__cal.pageEl, a), axis);
  results.push({ name, "worst px": +r.worst.toFixed(2), "mean px": +r.mean.toFixed(2), frames: r.frames });
};
if (shots) mkdirSync(shots, { recursive: true });
await run("sideways", 0, "x");
await run("sideways, late", 3, "x");
await run("up and down", 0, "y");
await run("up and down, late", 3, "y");

// A real finger flick, then scrolled down with new data arriving: the dates stay pinned and in line.
await page.evaluate(() => { globalThis.__late = 0; globalThis.__cal.pageEl.scrollTop = 0; });
const cdp = await page.context().newCDPSession(page);
const y = 500;
const watch = page.evaluate(() => new Promise((done) => { let w = 0, f = 0; const s = globalThis.__cal.grid.scrollLeft; const t = () => { w = Math.max(w, globalThis.__cal.off()); ++f > 90 ? done({ w, moved: Math.abs(globalThis.__cal.grid.scrollLeft - s), f }) : requestAnimationFrame(t); }; t(); }));
await cdp.send("Input.synthesizeScrollGesture", { x: 380, y, xDistance: -250, yDistance: 0, speed: 2500, preventFling: false });
const flick = await watch;
results.push({ name: `finger flick (moved ${Math.round(flick.moved)} px)`, "worst px": +flick.w.toFixed(2), frames: flick.f });
await page.evaluate(() => { globalThis.__cal.pageEl.scrollTop = 450; globalThis.__cal.grid.scrollLeft = globalThis.__cal.grid.scrollWidth * 0.6; });
await page.waitForTimeout(300);
await page.evaluate(() => globalThis.__refetch());
await page.waitForTimeout(400);
const rest = await page.evaluate(() => ({ off: globalThis.__cal.off(), pinned: globalThis.__cal.pinned() }));
results.push({ name: "scrolled down, data reloaded", "worst px": +rest.off.toFixed(2), "dates from top px": +rest.pinned.toFixed(1) });
if (shots) await page.screenshot({ path: path.join(shots, "pinned.png") });
await browser.close();

console.table(results);
const bad = results.filter((r) => r["worst px"] > 1);
if (flick.moved < 50) bad.push({ name: "the flick did not move the calendar" });
if (Math.abs(rest.pinned) > 2) bad.push({ name: "the dates are not pinned at the top" });
console.log(bad.length ? `FAILED: ${bad.map((b) => b.name).join("; ")}` : "OK: every date stayed on its column.");
process.exit(bad.length ? 1 : 0);
