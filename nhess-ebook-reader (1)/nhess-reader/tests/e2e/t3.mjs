import { chromium } from 'playwright';
import fs from 'node:fs';
const D=new URL('./',import.meta.url).pathname; const FX=D+'fx/', SH=D+'shots/';
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1280,height:800},acceptDownloads:true}); 
await ctx.addInitScript(()=>{
  const voices=[{name:'Microsoft Guy Online',lang:'en-US',voiceURI:'guy',localService:false,default:false},{name:'Samantha',lang:'en-US',voiceURI:'samantha',localService:true,default:true},{name:'Google UK English Female',lang:'en-GB',voiceURI:'ukf',localService:false,default:false},{name:'Daniel',lang:'en-GB',voiceURI:'daniel',localService:true,default:false}];
  window.__spoken=[]; let cur=null,paused=false,timer=null;
  class U{constructor(t){this.text=t;this.rate=1;this.pitch=1;this.volume=1;this.voice=null;}}
  Object.defineProperty(window,'SpeechSynthesisUtterance',{value:U,configurable:true,writable:true});
  const fire=()=>{ if(!cur||paused) return; timer=setTimeout(()=>{const u=cur;cur=null;u.onend&&u.onend({});},120); };
  const SS={ speaking:false,paused:false,pending:false,getVoices:()=>voices,addEventListener(){},removeEventListener(){},
    speak(u){ window.__spoken.push({t:u.text.slice(0,60),voice:u.voice&&u.voice.name,rate:u.rate}); cur=u; setTimeout(()=>{u.onstart&&u.onstart({}); fire();},10);},
    cancel(){ clearTimeout(timer); const u=cur; cur=null; paused=false; if(u&&u.onerror) u.onerror({error:'canceled'}); },
    pause(){paused=true;clearTimeout(timer);this.paused=true;}, resume(){paused=false;this.paused=false;fire();} };
  Object.defineProperty(window,'speechSynthesis',{value:SS,configurable:true});
});
const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push('PAGEERR '+e.message)); p.on('console',m=>{if(m.type()==='error')errs.push('CONSOLE '+m.text())});
const U='http://localhost:4173/';
await p.goto(U+'#/library'); await p.waitForTimeout(1200);
await p.locator('input[type=file]').first().setInputFiles([FX+'alpha.pdf',FX+'beta.pdf',FX+'gamma.epub',FX+'scan.pdf']); await p.waitForTimeout(4000);
const open=async(t)=>{ await p.goto(U+'#/library'); await p.waitForTimeout(600); await p.locator(`article[aria-label="${t}"] .btn.primary`).click(); await p.waitForTimeout(1800); };
const label=async()=>(await p.locator('.rt-title span').innerText());
const goPage=async(n)=>{ const i=p.locator('input[aria-label="Go to page number"]'); await i.fill(String(n)); await i.press('Enter'); await p.waitForTimeout(1200); };
// ---- EPUB
await open('Gamma Epub'); console.log('EPUB opened:',await label());
await p.locator('button[aria-label="Next chapter"]').click(); await p.waitForTimeout(800); await p.locator('button[aria-label="Next chapter"]').click(); await p.waitForTimeout(800);
console.log('EPUB after 2 next:',await label());
await p.locator('.epub-content, .stage').first().evaluate(e=>{const s=e.closest('.stage')||e; s.scrollTop=300;}); await p.waitForTimeout(1200);
await p.screenshot({path:SH+'06-epub.png'});
await p.locator('button[aria-label^="Contents, highlights"]').click(); await p.waitForTimeout(500);
console.log('EPUB TOC:',(await p.locator('aside.panel').innerText()).replace(/\n+/g,' | ').slice(0,160));
// epub highlight
const para=p.locator('.epub-content p').nth(2); await para.scrollIntoViewIfNeeded(); const bx=await para.boundingBox();
await p.mouse.move(bx.x+4,bx.y+6); await p.mouse.down(); await p.mouse.move(bx.x+bx.width*0.7,bx.y+6,{steps:6}); await p.mouse.up(); await p.waitForTimeout(500);
console.log('EPUB seltool:',await p.locator('.seltool').count());
if(await p.locator('.seltool').count()){ await p.locator('.seltool .dots button').nth(2).click(); await p.waitForTimeout(700);} 
console.log('EPUB marks drawn:',await p.locator('.epub-content .nh-mark').count());
await p.waitForTimeout(1200);
await p.goto(U+'#/library'); await p.waitForTimeout(500); await p.locator('article[aria-label="Gamma Epub"]').screenshot({path:SH+'07-card.png'});
await open('Gamma Epub'); console.log('EPUB reopened:',await label(), '| marks after reopen:',await p.locator('.epub-content .nh-mark').count());
// ---- Read aloud on PDF: normal=25, audio started at 18
await open('Alpha Book'); await goPage(25);
await p.locator('button[aria-label="Read Aloud"]').click(); await p.waitForTimeout(800);
console.log('RA panel:',(await p.locator('section.ra').innerText()).replace(/\n+/g,' | ').slice(0,300));
console.log('voice options:',await p.locator('select[aria-label="Voice"] option').allInnerTexts(),'| selected:',await p.locator('select[aria-label="Voice"]').inputValue());
await goPage(18); await p.locator('button[aria-label="Play"]').click(); await p.waitForTimeout(900);
console.log('speaking spoken[0..2]:',JSON.stringify(await p.evaluate(()=>window.__spoken.slice(0,3))));
await p.locator('button[aria-label="Pause"]').click(); await p.waitForTimeout(400); const nPaused=await p.evaluate(()=>window.__spoken.length); await p.waitForTimeout(600); console.log('paused holds:', nPaused===await p.evaluate(()=>window.__spoken.length));
await p.locator('button[aria-label="Resume"]').click(); await p.waitForTimeout(600);
await p.locator('button[aria-label="Next passage"]').click(); await p.waitForTimeout(400);
await p.locator('input[aria-label^="Reading speed"]').fill('1.4'); await p.waitForTimeout(300);
await p.locator('button[aria-label="Pause"]').click().catch(()=>{});
await p.locator('button[aria-label="Stop"]').click(); await p.waitForTimeout(600);
await p.screenshot({path:SH+'08-readaloud.png'});
console.log('after stop rate used:',JSON.stringify(await p.evaluate(()=>window.__spoken.slice(-1))));
// separate markers
const db=await p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('nhess-reader');r.onsuccess=()=>{const d=r.result;const out={};const t=d.transaction(['progress','audioProgress','books']);t.objectStore('progress').getAll().onsuccess=e=>out.progress=e.target.result.map(x=>({loc:x.locator,pct:Math.round(x.percent)}));t.objectStore('audioProgress').getAll().onsuccess=e=>out.audio=e.target.result.map(x=>({unit:x.unit,passage:x.passage}));t.oncomplete=()=>res(out);}}));
console.log('DB markers:',JSON.stringify(db));
// reload: normal reading should resume where it was left (page 18 view since goPage moved it) -- check audio resumes at its own place
await p.reload(); await p.waitForTimeout(2200); console.log('after reload normal label:',await label());
// ---- scanned pdf
await open('scan'); console.log('scan banner:',(await p.locator('.banner.warn').innerText().catch(()=> 'NO BANNER')).replace(/\n+/g,' ').slice(0,260));
await p.locator('button[aria-label="Read Aloud"]').click(); await p.waitForTimeout(600);
console.log('scan RA:',(await p.locator('section.ra').innerText()).replace(/\n+/g,' | ').slice(0,260));
console.log('ERRORS:',errs.slice(0,8));
await b.close();
