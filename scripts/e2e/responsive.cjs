// 반응형 점검: /dev 화면 목록(dev.tsx의 SCREENS)을 6가지 크기로 전부 열어
// 화면 밖으로 넘친 요소, 칸보다 넓어 잘린 글자, 페이지 오류를 찾고 캡처를 남긴다.
// 줄이 이상하게 꺾이는 건 숫자로 안 잡히니 캡처를 눈으로 볼 것 (특히 320).
// 사용: node scripts/e2e/responsive.cjs <캡처폴더>   (개발 서버 8095가 켜져 있어야 함)
/* global __dirname */
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PW_CORE || 'playwright-core');
const OUT = process.argv[2] || 'responsive-out';
const src = fs.readFileSync(path.join(__dirname, '../../src/app/dev.tsx'), 'utf8');
const routes = [...src.slice(src.indexOf('const SCREENS')).matchAll(/\['[^']*', '([^']*)', '([^']*)'\]/g)].map((m) => [m[1], m[2].replace('?out=1', '')]);
const VPS = [['p320', 320, 568, true], ['p390', 390, 844, true], ['p430', 430, 932, true], ['t768', 768, 1024, true], ['d1440', 1440, 900, false], ['land', 844, 390, true]];
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const problems = [];
  await Promise.all(VPS.map(async ([name, w, h, mobile]) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => problems.push(`${name} 오류: ${String(e).slice(0, 120)}`));
    for (let i = 0; i < routes.length; i++) {
      const [label, href] = routes[i];
      await p.goto((process.env.E2E_URL || 'http://localhost:8095') + href, { waitUntil: 'load' }).catch(() => {});
      await p.waitForTimeout(href === '/' ? 4200 : 1600);
      const bad = await p.evaluate(() => {
        const vw = innerWidth, out = [];
        const inScroller = (el) => { for (let e = el.parentElement; e; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if (o === 'auto' || o === 'scroll') return true; if (o === 'hidden' && e !== document.body && e !== document.documentElement) { const r = e.getBoundingClientRect(); if (r.right <= vw + 1 && r.left >= -1) return true; } } return false; };
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
          const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
          if ((r.right > vw + 1 || r.left < -1) && !inScroller(el)) out.push(`넘침 ${el.tagName} ${Math.round(r.left)}..${Math.round(r.right)} "${(el.innerText || '').slice(0, 20).replace(/\n/g, ' ')}"`);
          if (el.children.length === 0 && el.innerText && el.scrollWidth > el.clientWidth + 2 && cs.overflow === 'hidden' && cs.textOverflow !== 'ellipsis') out.push(`잘림 "${el.innerText.slice(0, 20)}"`);
        }
        return out.slice(0, 5);
      });
      if (bad.length) problems.push(`${name} ${href} (${label}): ${bad.join(' | ')}`);
      await p.screenshot({ path: `${OUT}/${name}_${String(i).padStart(2, '0')}.png` });
    }
    await ctx.close();
  }));
  console.log(`화면 ${routes.length}개 × 크기 ${VPS.length}개`);
  console.log(problems.length ? problems.join('\n') : '문제 없음');
  await b.close();
})();
