import { chromium } from 'playwright';
const D=new URL('./',import.meta.url).pathname; const FX=D+'fx/', SH=D+'shots/';
const U='http://localhost:4173/';
const b=await chromium.launch(); let fails=0; const ok=(c,m)=>{ console.log((c?'PASS ':'FAIL ')+m); if(!c) fails++; };
const mkCtx=async(vp)=>{ const ctx=await b.newContext({viewport:vp,deviceScaleFactor:2});
  await ctx.addInitScript(()=>{ const voices=[{name:'Samantha',lang:'en-US',voiceURI:'sam',localService:true,default:true},{name:'Microsoft Rosa Online (Natural) - Filipino (Philippines)',lang:'fil-PH',voiceURI:'rosa',localService:false,default:false}];
   window.__spoken=[]; let cur=null,t=null; class UU{constructor(x){this.text=x;this.rate=1;this.volume=1;}}
   Object.defineProperty(window,'SpeechSynthesisUtterance',{value:UU,configurable:true,writable:true});
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>voices,addEventListener(){},removeEventListener(){},speak(u){window.__spoken.push({t:u.text.slice(0,40),voice:u.voice&&u.voice.name,lang:u.lang});cur=u;setTimeout(()=>{u.onstart&&u.onstart({});t=setTimeout(()=>{const c=cur;cur=null;c&&c.onend&&c.onend({});},40);},5);},cancel(){clearTimeout(t);const c=cur;cur=null;c&&c.onerror&&c.onerror({error:'canceled'});},pause(){},resume(){}}});});
  return ctx; };
const ctx=await mkCtx({width:1280,height:800}); const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
let reqs=[]; let mode='ok';
await p.route('**/api.mymemory.translated.net/**', async r=>{ const u=new URL(r.request().url()); reqs.push({q:u.searchParams.get('q'),lp:u.searchParams.get('langpair'),de:u.searchParams.get('de')});
  if(mode==='blocked') return r.abort('failed');
  if(mode==='quota') return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({responseData:{translatedText:'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.'},responseStatus:429,responseDetails:'quota'})});
  const q=u.searchParams.get('q'); r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({responseData:{translatedText:'Isinalin: '+q.slice(0,60)+' &amp; ok'},responseStatus:200})}); });
await p.goto(U+'#/library'); await p.waitForTimeout(1200);
await p.locator('input[type=file]').first().setInputFiles([FX+'alpha.pdf',FX+'gamma.epub',FX+'scan.pdf']); await p.waitForTimeout(4000);
const open=async(t,pg=p)=>{ await pg.goto(U+'#/library'); await pg.waitForTimeout(600); await pg.locator(`article[aria-label="${t}"] .btn.primary`).click(); await pg.waitForTimeout(1800); };
await open('Alpha Book');
// 1 consent gate
await p.locator('button[aria-label="Translate"]').click(); await p.waitForTimeout(500);
ok(await p.locator('.tr-consent').count()===1,'consent card shown before any request'); ok(reqs.length===0,'no network request before consent');
await p.screenshot({path:SH+'20-consent.png'});
await p.locator('.tr-consent .btn.primary').click(); await p.waitForTimeout(400);
ok(/Tagalog/.test(await p.locator('#tr-to option:checked').innerText()),'target defaults to Tagalog');
// 2 translate the page
const txt=await p.locator('.tr-page p').innerText(); console.log('page info:',txt);
await p.locator('.tr-page .btn.primary').click(); await p.waitForTimeout(2500);
ok(reqs.length>=3,'page split into several requests ('+reqs.length+')'); ok(reqs.every(r=>new TextEncoder().encode(r.q).length<=500),'every request <= 500 bytes'); ok(reqs.every(r=>r.lp==='en|tl'),'langpair en|tl');
ok(await p.locator('.tr-pair').count()===reqs.length,'one result per chunk'); ok(/& ok/.test(await p.locator('.tr-t').first().innerText()),'HTML entities decoded');
await p.screenshot({path:SH+'21-page-translated.png'});
// 3 listen with Filipino voice
await p.locator('.tr-foot button:has-text("Listen")').click(); await p.waitForTimeout(600);
const sp=await p.evaluate(()=>window.__spoken); ok(sp.length>0&&/Rosa/.test(sp[0].voice||'')&&/fil/i.test(sp[0].lang||''),'Listen uses the Filipino voice: '+JSON.stringify(sp[0]));
await p.waitForTimeout(800);
// 4 selection -> auto translate
await p.locator('button[aria-label="Close translator"]').click();
await p.locator('button[aria-label="Fit to page"]').click(); await p.waitForTimeout(900);
const bx=await p.locator('.textLayer span:has-text("Line 3 of page")').first().boundingBox();
await p.mouse.move(bx.x+2,bx.y+bx.height/2); await p.mouse.down(); await p.mouse.move(bx.x+bx.width-10,bx.y+bx.height/2,{steps:8}); await p.mouse.up(); await p.waitForTimeout(500);
const before=reqs.length; await p.locator('button[aria-label="Translate selected text"]').click(); await p.waitForTimeout(1200);
console.log('selection reqs:',reqs.slice(before).map(r=>r.q.slice(0,50)+' | '+r.lp)); ok(reqs.length===before+1,'selection translated with 1 request'); ok(await p.locator('.tr-mode button.on').innerText()==='Selected text','panel opens on "Selected text"');
await p.screenshot({path:SH+'22-selection.png'});
// 5 quota
mode='quota'; await p.locator('select#tr-to').selectOption('ceb'); await p.locator('.tr-mode button:has-text("This page")').click(); await p.waitForTimeout(300); await p.locator('.tr-page .btn.primary').click(); await p.waitForTimeout(800);
ok(/limit/i.test(await p.locator('.tr .banner').innerText()) && await p.locator('#tr-email').count()===1,'quota message + email box');
await p.screenshot({path:SH+'23-quota.png'});
await p.locator('#tr-email').fill('me@example.com'); await p.locator('.tr-email button').click(); await p.waitForTimeout(300);
mode='ok'; reqs=[]; await p.locator('.tr-page .btn.primary').click(); await p.waitForTimeout(1500); ok(reqs.length>0&&reqs.every(r=>r.de==='me@example.com'),'email sent as de= after saving');
// 6 blocked + offline
mode='blocked'; await p.locator('.tr-mode button:has-text("Selected text")').click().catch(()=>{});
await p.locator('select#tr-to').selectOption('es'); await p.waitForTimeout(300); await p.locator('.tr-mode button:has-text("This page")').click(); await p.locator('.tr-page .btn.primary').click(); await p.waitForTimeout(800);
ok(/Could not reach/i.test(await p.locator('.tr .banner').innerText()) && await p.locator('.tr .banner a[href^="https://translate.google.com"]').count()===1,'blocked -> clear message + Google Translate link');
await ctx.setOffline(true); await p.locator('.tr .banner').waitFor(); await p.locator('select#tr-to').selectOption('fr'); await p.locator('.tr-page .btn.primary').click(); await p.waitForTimeout(800);
ok(/offline/i.test(await p.locator('.tr .banner').innerText()),'offline -> "You are offline" message'); await ctx.setOffline(false);
mode='ok'; await ctx.setOffline(false); await p.locator('select#tr-to').selectOption('tl'); await p.waitForTimeout(300);
// 7 persistence across reload
await p.reload(); await p.waitForTimeout(2000); await p.locator('button[aria-label="Translate"]').click(); await p.waitForTimeout(500);
ok(await p.locator('.tr-consent').count()===0,'consent remembered after reload'); ok(/Tagalog/.test(await p.locator('#tr-to option:checked').innerText()),'language remembered');
// 8 settings page
await p.goto(U+'#/settings'); await p.waitForTimeout(900); await p.locator('#translation').scrollIntoViewIfNeeded(); await p.locator('#translation').screenshot({path:SH+'24-settings.png'});
// 9 scanned pdf
await open('scan'); await p.locator('button[aria-label="Translate"]').click(); await p.waitForTimeout(700); ok(/scanned/i.test(await p.locator('.tr .banner').innerText()),'scanned PDF explained');
// 10 epub chapter
await open('Gamma Epub'); await p.locator('button[aria-label="Translate"]').click(); await p.waitForTimeout(600); const ei=await p.locator('.tr-page p').innerText(); ok(/chapter/.test(ei),'EPUB uses chapter wording: '+ei);
mode='ok'; reqs=[]; await p.locator('.tr-page .btn.primary').click(); await p.waitForTimeout(4500); ok(reqs.length>0&&await p.locator('.tr-pair').count()>0,'EPUB chapter translated');
// 11 mobile
const mctx=await mkCtx({width:390,height:780}); const mp=await mctx.newPage(); mp.on('pageerror',e=>errs.push('M '+e.message));
await mp.route('**/api.mymemory.translated.net/**', r=>{const u=new URL(r.request().url()); r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({responseData:{translatedText:'Isinalin: '+u.searchParams.get('q').slice(0,80)},responseStatus:200})});});
await mp.goto(U+'#/library'); await mp.waitForTimeout(1000); await mp.locator('input[type=file]').first().setInputFiles([FX+'alpha.pdf']); await mp.waitForTimeout(2500);
await mp.evaluate(()=>{}); await open('Alpha Book',mp);
await mp.locator('button[aria-label="Fit to page"]').click(); await mp.waitForTimeout(900);
const mb=await mp.locator('.textLayer span:has-text("Line 3 of page")').first().boundingBox();
await mp.mouse.move(mb.x+2,mb.y+mb.height/2); await mp.mouse.down(); await mp.mouse.move(mb.x+mb.width-4,mb.y+mb.height/2,{steps:6}); await mp.mouse.up(); await mp.waitForTimeout(500);
const tb=await mp.locator('.seltool').boundingBox(); ok(tb&&tb.x>=0&&tb.x+tb.width<=390,'selection toolbar fits a 390px phone');
await mp.screenshot({path:SH+'25-mobile-seltool.png'});
await mp.locator('button[aria-label="Translate selected text"]').click(); await mp.waitForTimeout(500); await mp.locator('.tr-consent .btn.primary').click(); await mp.waitForTimeout(1200);
await mp.screenshot({path:SH+'26-mobile-translate.png'});
console.log('JS ERRORS:',errs); console.log(fails?`${fails} FAILED`:'ALL PASSED'); await b.close();
