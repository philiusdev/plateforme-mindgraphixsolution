import { chromium } from "playwright";
const b = await chromium.launch({ executablePath: "/usr/bin/chromium" });
for (const scheme of ["light", "dark"]) {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  const p = await c.newPage();
  await p.goto("https://ampcode.com/docs", { waitUntil: "networkidle", timeout: 45000 });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `.amp/in/amp/docs-${scheme}.png` });
  const r = await p.evaluate(() => {
    const st = (el) => { if (!el) return null; const s = getComputedStyle(el); return { bg: s.backgroundColor, c: s.color, b: s.borderTopColor + " " + s.borderTopWidth, r: s.borderRadius, f: s.fontSize + "/" + s.lineHeight + " " + s.fontWeight, ff: s.fontFamily.slice(0, 40), pad: s.padding, h: el.getBoundingClientRect().height }; };
    const byText = (t) => [...document.querySelectorAll("a,button,span,p,div,h1,h2,kbd")].find((e) => e.textContent.trim() === t && e.children.length === 0);
    const vars = {}; const rs = getComputedStyle(document.documentElement);
    for (const sheet of document.styleSheets) { try { for (const rule of sheet.cssRules) { if (rule.selectorText === ":root" || rule.selectorText === ".dark" || rule.selectorText?.includes("dark")) { for (const n of rule.style) if (n.startsWith("--")) vars[n] = rs.getPropertyValue(n).trim(); } } } catch {} }
    return { body: st(document.body), active: st(byText("Introduction")?.closest("a") ?? byText("Introduction")), item: st(byText("The Dial")?.closest("a")), groupe: st(byText("Get Started")), h1: st(document.querySelector("h1")), search: st(byText("Search docs...")?.closest("button") ?? byText("Search docs...")), kbd: st(byText("Ctrl+K")), signin: st(byText("Sign In")?.closest("a,button")), copy: st(byText("Copy Page")?.closest("button")), header: st(document.querySelector("header")), link: st(document.querySelector("main a[href*='podcast'], article a")), vars: Object.fromEntries(Object.entries(vars).slice(0, 80)) };
  });
  console.log(scheme, JSON.stringify(r, null, 0));
  await c.close();
}
await b.close();
