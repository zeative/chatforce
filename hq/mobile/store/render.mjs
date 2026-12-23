// Draws every image Android and Google Play need, from assets/brand and the Android board. See README.md for how to run it.
//
//   node render.mjs                 everything
//   node render.mjs icons           assets/images: launcher layers, splash mark, notification icon
//   node render.mjs play            graphics/: the 512 icon and the feature graphic
//   node render.mjs shots           graphics/: phone and tablet screenshots
//   node render.mjs check <folder>  the launcher icon under every mask, to look at before you accept it
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const IMAGES = resolve(HERE, '../assets/images');
const OUT = process.env.OUT ? resolve(process.env.OUT) : HERE;
const GRAPHICS = resolve(OUT, 'graphics');
const CAPTURES = resolve(HERE, 'captures');
const imagesOut = process.env.OUT ? resolve(OUT, 'images') : IMAGES;

const ORANGE = '#ff7a2b';
const INK = '#1b1b1f';
const MARK = / d="([^"]+)"/.exec(readFileSync(`${ROOT}/assets/brand/mark.svg`, 'utf8'))[1]; // 336 × 300
const OUTLINE = MARK.slice(0, MARK.indexOf('Z') + 1); // the bubble without its three dots
const file = (p) => `file://${p}`;

// The mark at a width, its box at x, y. Everything below is in the units of the viewBox it sits in.
const mark = (x, y, w, fill, d = MARK) => `<path transform="translate(${x} ${y}) scale(${w / 336})" fill="${fill}" d="${d}"/>`;
const svg = (box, inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" width="100%" height="100%">${inner}</svg>`;

// 108 dp, the size of an adaptive icon layer. The mark is 48 dp wide, the least Android asks for, and sits a little low so
// the bubble rather than the tail looks centred. Its farthest point is 31.3 dp from the middle; the safe circle is 33.
const layer = (fill) => svg(108, mark(30, 33.77, 48, fill));

const browser = await chromium.launch();
async function shoot(path, w, h, html, { clear = false, scale = 1, base } = {}) {
  mkdirSync(dirname(path), { recursive: true });
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  if (base) await page.goto(base);
  await page.setContent(`<style>*{box-sizing:border-box}html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}svg{display:block}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path, omitBackground: clear });
  await page.close();
  console.log(path.replace(`${ROOT}/`, ''));
}

// ---------- assets/images ----------
async function icons() {
  await shoot(`${imagesOut}/android-icon-foreground.png`, 1024, 1024, layer(INK), { clear: true });
  // Android takes only the shape and paints it itself.
  await shoot(`${imagesOut}/android-icon-monochrome.png`, 1024, 1024, layer('#ffffff'), { clear: true });
  // Android 12 masks a splash icon to a circle, and the app's opening goes on from this mark, so it is not the rounded tile.
  // The bare mark, edge to edge: at imageWidth 120 its farthest point is 71 dp from the middle, the circle is 96.
  await shoot(`${imagesOut}/splash-mark.png`, 1024, 1024, svg(336, mark(0, 18, 336, ORANGE)), { clear: true });
  // 24 dp at xxxhdpi with 2 dp of air. White on clear: Android uses the shape alone and tints it.
  await shoot(`${imagesOut}/notification-icon.png`, 96, 96, svg(24, mark(2, 3.2, 20, '#ffffff')), { clear: true });
}

// ---------- Google Play ----------
const fonts = `@font-face{font-family:DM;font-weight:100 1000;src:url("${file(`${ROOT}/hq/public/fonts/dm-sans-latin.woff2`)}")}`;
const blank = file(`${mkdtempSync(`${tmpdir()}/cf-`)}/blank.html`); // a page on file://, so local images load
writeFileSync(fileURLToPath(blank), '<!doctype html>');
async function play() {
  // Full square: Google rounds the corners itself.
  const icon = readFileSync(`${ROOT}/assets/brand/icon.svg`, 'utf8').replace(/ rx="[\d.]+"/, '').replace('<svg ', '<svg width="512" height="512" ');
  // Through a canvas, because Play wants 32 bits here and a screenshot of something opaque has 24.
  const page = await browser.newPage();
  const png = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = `data:image/svg+xml,${encodeURIComponent(src)}`;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  }, icon);
  await page.close();
  mkdirSync(GRAPHICS, { recursive: true });
  writeFileSync(`${GRAPHICS}/icon-512.png`, Buffer.from(png, 'base64'));
  console.log('hq/mobile/store/graphics/icon-512.png');

  // The mark's three growing dots, as three of the team. On orange, because Play's own page is white or dark grey, and with
  // everything that matters away from the edges Play may cut.
  const S = 380 / 336;
  const [bx, by] = [104, 80];
  const face = (k, bg, cx, cy, r) => `<i style="left:${bx + cx * S - r}px;top:${by + cy * S - r}px;width:${2 * r}px;height:${2 * r}px;background:url('${file(`${ROOT}/hq/design/ios/avatars/${k}.svg`)}') center/cover ${bg}"></i>`;
  await shoot(`${GRAPHICS}/feature-1024x500.png`, 1024, 500, `<style>${fonts}
    body{background:radial-gradient(circle at 1px 1px,rgba(27,27,31,.13) 1.2px,transparent 1.6px) 0 0/16px 16px,${ORANGE};font-family:DM}
    i{position:absolute;border-radius:50%} h1{position:absolute;left:532px;top:0;height:500px;display:flex;align-items:center;margin:0;font-size:62px;line-height:66px;font-weight:800;letter-spacing:-.03em;color:${INK}}</style>
    <svg style="position:absolute;inset:0" width="1024" height="500" viewBox="0 0 1024 500">${mark(bx, by, 380, INK, OUTLINE)}</svg>
    ${face('designer', '#d1609c', 62, 137, 36)}${face('ceo', '#2aa6b8', 142, 125, 50)}${face('frontend', '#2f9e62', 247, 112, 67)}
    <h1>Your AI team,<br>in one chat</h1>`, { base: blank });
}

// ---------- screenshots ----------
// Play wants 9:16 for phones (1080 × 1920 is the least for its recommendations) and 16:9 for tablets, no extra words on those.
const PHONE = [
  ['home', 'See who is working, right now'],
  ['channel', 'Talk to your team in channels'],
  ['worklog', 'Watch the work as it happens'],
  ['overview', 'Know what is done and what is stuck'],
  ['dm', 'Message anyone directly'],
  ['notifications', 'Hear from them when it matters'],
  ['team', 'Hire the roles you need'],
  ['signin', 'Connects to your own server'],
];
const TABLET = ['channel', 'worklog', 'settings', 'dm'];
const board = file(`${ROOT}/hq/design/android/index.html`);

async function boardPage(w, h, scale) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  await page.goto(board);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return page;
}
// One screen of the board alone, at any size: no frame, no camera hole.
const isolate = (id, w, h) => {
  const scr = document.querySelector(`[data-s="${id}"] .scr`);
  const sprite = document.querySelector('body > svg');
  scr.querySelector('.cam')?.remove();
  document.body.replaceChildren(sprite, scr);
  document.documentElement.style.cssText = '--z:1';
  scr.style.cssText += `;position:fixed;inset:0 auto auto 0;width:${w}px;height:${h}px`;
  // A log is read at its end. On a short phone the Team list stops before the part the button would cover.
  if (id === 'worklog') {
    scr.querySelector('.ic').remove();
    scr.querySelector('.body').scrollTop = 9999;
  }
  if (id === 'channel') {
    scr.querySelectorAll('.mosaic > *').forEach((x) => (x.style.height = '124px'));
    if (w < 600) scr.querySelectorAll('.chat .day, .chat .day + .m').forEach((x) => x.remove()); // half a line under the bar
  }
  if (id === 'team') [...scr.querySelectorAll('.body > *')].slice(-2).forEach((x) => x.remove());
};

async function shots() {
  for (const [n, [id, words]] of PHONE.entries()) {
    const name = `phone-${n + 1}-${id}`;
    const own = `${CAPTURES}/${name}.png`;
    let screen = own;
    if (!existsSync(own)) {
      // 412 × 732 dp is a 16:9 phone; the layout is the same as on the taller one.
      const page = await boardPage(412, 732, 3);
      await page.evaluate(`(${isolate})(${JSON.stringify(id)}, 412, 732)`);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
      screen = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
      await page.close();
    } else screen = file(own);
    await shoot(`${GRAPHICS}/${name}.png`, 1080, 1920, `<style>${fonts}
      body{background:#17181b;font-family:DM}
      body::before{content:"";position:absolute;inset:0;background:radial-gradient(circle at 2px 2px,rgba(255,255,255,.07) 2px,transparent 2.6px) 0 0/36px 36px;-webkit-mask:radial-gradient(90% 40% at 50% 0,#000,transparent);mask:radial-gradient(90% 40% at 50% 0,#000,transparent)}
      h1{position:absolute;left:90px;right:90px;top:0;height:352px;display:flex;align-items:center;justify-content:center;margin:0;text-align:center;font-size:76px;line-height:84px;font-weight:800;letter-spacing:-.025em;color:#fff;text-wrap:balance}
      div{position:absolute;left:112px;top:352px;width:856px;height:1521px;border-radius:52px;background:url("${screen}") top/cover;box-shadow:0 0 0 2px #3a3b40}</style><h1>${words}</h1><div></div>`, { base: blank });
  }
  for (const [n, id] of TABLET.entries()) {
    const name = `tablet-${n + 1}-${id}`;
    if (existsSync(`${CAPTURES}/${name}.png`)) {
      await shoot(`${GRAPHICS}/${name}.png`, 2560, 1440, `<div style="width:2560px;height:1440px;background:url('${file(`${CAPTURES}/${name}.png`)}') top/cover"></div>`, { base: blank });
      continue;
    }
    const page = await boardPage(1280, 720, 2);
    await page.evaluate((which) => {
      const dst = document.querySelector('[data-s="tablet"] .pane2');
      const src = document.querySelector(`[data-s="${which}"] .scr`);
      if (which === 'channel' || which === 'settings') return;
      // The phone's screen, laid into the right pane: its own bar without the arrow, then everything under it.
      const parts = [...src.children].filter((x) => !x.matches('.sb, .cam, .gb'));
      parts[0].querySelector('.ib')?.remove();
      dst.replaceChildren(...parts);
      if (which === 'dm') {
        document.querySelectorAll('[data-s="tablet"] .ch.sel').forEach((x) => x.classList.remove('sel'));
        const row = document.querySelector('[data-s="tablet"] .dm');
        row.classList.remove('un');
        row.style.background = 'var(--sel)';
      }
    }, id);
    await page.evaluate(`(${isolate})(${JSON.stringify(id === 'settings' ? 'tablet-settings' : 'tablet')}, 1280, 720)`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    mkdirSync(GRAPHICS, { recursive: true });
    await page.screenshot({ path: `${GRAPHICS}/${name}.png` });
    await page.close();
    console.log(`hq/mobile/store/graphics/${name}.png`);
  }
}

// ---------- the launcher icon as launchers cut it ----------
async function check(dir) {
  const at = (src, clip, bg, extra = '') => `<span style="position:relative;width:288px;height:288px;overflow:hidden;clip-path:${clip};background:${bg}"><img src="${file(src)}" style="position:absolute;left:-72px;top:-72px;width:432px;height:432px;${extra}"></span>`;
  const sq = "path('M144 0C245 0 288 43 288 144C288 245 245 288 144 288C43 288 0 245 0 144C0 43 43 0 144 0Z')";
  const fg = `${imagesOut}/android-icon-foreground.png`;
  const mono = `${imagesOut}/android-icon-monochrome.png`;
  const safe = `<span style="position:relative;width:432px;height:432px;background:${ORANGE}"><img src="${file(fg)}" width="432" height="432"><svg style="position:absolute;inset:0" viewBox="0 0 108 108" fill="none" stroke="#fff" stroke-width=".5"><circle cx="54" cy="54" r="33"/><circle cx="54" cy="54" r="36"/><rect x="18" y="18" width="72" height="72"/></svg></span>`;
  const small = [192, 96, 48].map((s) => `<span style="width:${s}px;height:${s}px;border-radius:50%;background:${ORANGE} url('${file(fg)}') center/150%"></span>`).join('');
  const bar = `<span style="display:flex;gap:16px;align-items:center;padding:12px;background:#111"><img src="${file(`${imagesOut}/notification-icon.png`)}" width="96"><img src="${file(`${imagesOut}/notification-icon.png`)}" width="24"></span>`;
  const splash = `<span style="position:relative;width:432px;height:432px;background:#27282c;display:grid;place-items:center"><img src="${file(`${imagesOut}/splash-mark.png`)}" width="180"><svg style="position:absolute;inset:0" viewBox="0 0 288 288" fill="none" stroke="#fff" stroke-width="1"><circle cx="144" cy="144" r="96"/></svg></span>`;
  await shoot(`${resolve(dir)}/icon-check.png`, 1320, 1130, `<style>body{background:#1d1e21;display:flex;flex-wrap:wrap;gap:32px;padding:32px;align-items:center;align-content:flex-start}span{display:block;flex:none}</style>
    ${at(fg, 'circle(50%)', ORANGE)}${at(fg, sq, ORANGE)}${at(fg, 'inset(0 round 66px)', ORANGE)}${at(fg, 'inset(0 round 144px 144px 36px 144px)', ORANGE)}
    ${at(mono, 'circle(50%)', '#303c52', 'filter:brightness(.86)')}${at(mono, sq, '#23402a', 'filter:brightness(.9)')}${small}${bar}
    ${safe}${splash}`, { base: blank });
}

const [what = 'all', arg] = process.argv.slice(2);
if (what === 'check') await check(arg || '.');
else {
  if (what === 'all' || what === 'icons') await icons();
  if (what === 'all' || what === 'play') await play();
  if (what === 'all' || what === 'shots') await shots();
}
await browser.close();
