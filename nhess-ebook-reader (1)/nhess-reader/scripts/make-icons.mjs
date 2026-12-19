// Dev-only helper (needs `npm i -D sharp`). Regenerates every icon from src/lib/logo-art.mjs.
// Run: node scripts/make-icons.mjs
import sharp from 'sharp';
import fs from 'node:fs';
import { defs, art, tile, renderInner } from '../src/lib/logo-art.mjs';

const wrap = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><defs>${defs}</defs>${inner}</svg>`;
const rounded = wrap(`${tile(112)}${art}`);
// Maskable icons are cropped by the OS, so fill the whole square and keep the art inside the safe zone.
const maskable = wrap(`${tile(0)}<g transform="translate(256 256) scale(.74) translate(-256 -256)">${art}</g>`);
// iOS rounds corners itself, so give it a square tile.
const apple = wrap(`${tile(0)}<g transform="translate(256 256) scale(.9) translate(-256 -256)">${art}</g>`);

fs.writeFileSync('public/icons/icon.svg', rounded);
await sharp(Buffer.from(rounded)).resize(512).png().toFile('public/icons/icon-512.png');
await sharp(Buffer.from(rounded)).resize(192).png().toFile('public/icons/icon-192.png');
await sharp(Buffer.from(rounded)).resize(64).png().toFile('public/icons/favicon-64.png');
await sharp(Buffer.from(apple)).resize(180).png().toFile('public/icons/apple-touch-icon.png');
await sharp(Buffer.from(maskable)).resize(512).png().toFile('public/icons/icon-maskable-512.png');

// The loading screen in index.html is plain HTML (it shows before React starts), so its logo is generated here
// from the same artwork. Same classes as the <Logo> component, so the same CSS animates it.
const boot = `<span class="logo logo-intro" style="--logo:112px"><svg class="logo-img" viewBox="0 0 512 512" aria-hidden="true" focusable="false">${renderInner('Boot')}</svg><i class="logo-sheen"></i><i class="logo-shine"></i></span>`;
const html = fs.readFileSync('index.html', 'utf8').replace(/<!-- boot-logo:start -->[\s\S]*?<!-- boot-logo:end -->/, `<!-- boot-logo:start -->\n        ${boot}\n        <!-- boot-logo:end -->`);
fs.writeFileSync('index.html', html);
console.log('icons + boot logo ok');
