import { chromium } from 'playwright';
const D=new URL('./',import.meta.url).pathname; const FX=D+'fx/', SH=D+'shots/';
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1280,height:800}}); const p=await ctx.newPage();
const errs=[]; p.on('pageerror',e=>errs.push('PAGEERR '+e.message)); p.on('console',m=>{if(m.type()==='error')errs.push('CONSOLE '+m.text())});
const U='http://localhost:4173/';
await p.goto(U+'#/library'); await p.waitForTimeout(1200);
await p.locator('input[type=file]').first().setInputFiles([FX+'alpha.pdf',FX+'beta.pdf',FX+'gamma.epub',FX+'scan.pdf']); await p.waitForTimeout(4000);
const open=async(title)=>{ await p.goto(U+'#/library'); await p.waitForTimeout(600); await p.locator(`article[aria-label="${title}"] .btn.primary`).click(); await p.waitForTimeout(1800); };
const goPage=async(n)=>{ const i=p.locator('input[aria-label="Go to page number"]'); await i.fill(String(n)); await i.press('Enter'); await p.waitForTimeout(1200); };
const label=async()=>(await p.locator('.rt-title span').innerText());
await open('Alpha Book'); await goPage(25); console.log('Alpha at:',await label());
await p.screenshot({path:SH+'03-reader-pdf.png'});
await open('Beta Book'); await goPage(10); console.log('Beta at:',await label());
await open('Alpha Book'); console.log('Alpha reopened at:',await label());
await open('Beta Book'); console.log('Beta reopened at:',await label());
// highlight: select text in text layer
await open('Alpha Book');
await p.locator('button[aria-label="Fit to page"]').click(); await p.waitForTimeout(1200); console.log('textLayer spans:',await p.locator('.textLayer span').count());
const box=await p.locator('.textLayer span:has-text("Line 3 of page")').first().boundingBox();
await p.mouse.move(box.x+2,box.y+box.height/2); await p.mouse.down(); await p.mouse.move(box.x+box.width-10,box.y+box.height/2,{steps:8}); await p.mouse.up(); await p.waitForTimeout(500);
console.log('seltool visible:',await p.locator('.seltool').count(), '| selection:',JSON.stringify(await p.evaluate(()=>getSelection().toString())));
await p.screenshot({path:SH+'04-select.png'});
await p.locator('.seltool .dots button').nth(1).click(); await p.waitForTimeout(800);
// underline another line
const box2=await p.locator('.textLayer span:has-text("Line 6 of page")').first().boundingBox();
await p.mouse.move(box2.x+2,box2.y+box2.height/2); await p.mouse.down(); await p.mouse.move(box2.x+box2.width-10,box2.y+box2.height/2,{steps:8}); await p.mouse.up(); await p.waitForTimeout(400);
await p.locator('.seltool button[aria-label="Underline"]').click(); await p.waitForTimeout(600);
// note
const box3=await p.locator('.textLayer span:has-text("Line 9 of page")').first().boundingBox();
await p.mouse.move(box3.x+2,box3.y+box3.height/2); await p.mouse.down(); await p.mouse.move(box3.x+box3.width-10,box3.y+box3.height/2,{steps:8}); await p.mouse.up(); await p.waitForTimeout(400);
if(0)console.log('seltool before note:',await p.locator('.seltool').count(),'sel:',JSON.stringify(await p.evaluate(()=>getSelection().toString())),'spans9:',await p.locator('.textLayer span:has-text("Line 9 of page")').count(), JSON.stringify(box3)); await p.screenshot({path:SH+'dbg.png'});
await p.locator('.seltool button[aria-label="Add note"]').click({timeout:3000}); await p.locator('.seltool textarea').fill('My first note'); await p.locator('.seltool .btn.primary').click(); await p.waitForTimeout(600);
// bookmark
await p.locator('button[aria-label="Add bookmark"]').click(); await p.locator('input[aria-label="Bookmark title"]').fill('Important spot'); await p.locator('.modal .btn.primary, [role=dialog] .btn.primary').last().click(); await p.waitForTimeout(600);
await p.locator('button[aria-label^="Contents, highlights"]').click(); await p.waitForTimeout(600);
await p.screenshot({path:SH+'05-panel.png'});
console.log('panel text:',(await p.locator('aside.panel').innerText()).replace(/\n+/g,' | ').slice(0,400));
// persistence: reload whole app
await p.reload(); await p.waitForTimeout(2500);
console.log('after reload route:',p.url().split('#')[1],'| label:',await label().catch(()=> 'n/a'));
await p.locator('button[aria-label^="Contents, highlights"]').click().catch(()=>{}); await p.waitForTimeout(600);
console.log('panel after reload:',(await p.locator('aside.panel').innerText()).replace(/\n+/g,' | ').slice(0,300));
console.log('marks drawn on page:',await p.locator('mark, .hl, [data-ann]').count());
// jump to another page then click annotation
await goPage(2);
const goBtn=p.locator('button[aria-label^="Go to bookmark"]').first(); if(await goBtn.count()){ await goBtn.click(); await p.waitForTimeout(1000); console.log('after clicking bookmark:',await label()); }
console.log('ERRORS:',errs.slice(0,8));
await b.close();
