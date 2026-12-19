import { chromium } from 'playwright';
import fs from 'node:fs';
const D=new URL('./',import.meta.url).pathname; const FX=D+'fx/', SH=D+'shots/';
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1280,height:800},acceptDownloads:true});
await ctx.addInitScript(()=>{ const voices=[{name:'Samantha',lang:'en-US',voiceURI:'samantha',localService:true,default:true}]; let cur=null,t=null;
 class U{constructor(x){this.text=x;this.rate=1;this.volume=1;}} Object.defineProperty(window,'SpeechSynthesisUtterance',{value:U,configurable:true,writable:true});
 Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>voices,addEventListener(){},removeEventListener(){},speak(u){cur=u;setTimeout(()=>{u.onstart&&u.onstart({});t=setTimeout(()=>{const c=cur;cur=null;c&&c.onend&&c.onend({});},60000);},10);},cancel(){clearTimeout(t);const c=cur;cur=null;c&&c.onerror&&c.onerror({error:'canceled'});},pause(){},resume(){}}});});
const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push('PAGEERR '+e.message)); p.on('console',m=>{if(m.type()==='error')errs.push('CONSOLE '+m.text())});
const U='http://localhost:4173/';
const open=async(t)=>{ await p.goto(U+'#/library'); await p.waitForTimeout(600); await p.locator(`article[aria-label="${t}"] .btn.primary`).click(); await p.waitForTimeout(1800); };
const label=async()=>(await p.locator('.rt-title span').innerText());
const goPage=async(n)=>{ const i=p.locator('input[aria-label="Go to page number"]'); await i.fill(String(n)); await i.press('Enter'); await p.waitForTimeout(1200); };
await p.goto(U+'#/library'); await p.waitForTimeout(1200);
await p.locator('input[type=file]').first().setInputFiles([FX+'alpha.pdf',FX+'beta.pdf',FX+'gamma.epub']); await p.waitForTimeout(3500);
// --- audio/normal independence, exactly the spec scenario
await open('Alpha Book'); await goPage(18);
await p.locator('button[aria-label="Read Aloud"]').click(); await p.waitForTimeout(500);
await p.locator('button[aria-label="Play"]').click(); await p.waitForTimeout(1500); await p.locator('button[aria-label="Pause"]').click(); await p.locator('button[aria-label="Stop"]').click(); await p.waitForTimeout(800);
await p.locator('button[aria-label="Close Read Aloud"]').click(); await goPage(25); await p.waitForTimeout(1200);
await p.goto(U+'#/library'); await p.waitForTimeout(1000); await p.reload(); await p.waitForTimeout(1500);
await open('Alpha Book'); console.log('INDEPENDENCE normal reopen:',await label());
await p.locator('button[aria-label="Read Aloud"]').click(); await p.waitForTimeout(700);
console.log('INDEPENDENCE audio panel:',(await p.locator('section.ra').innerText()).replace(/\n+/g,' | ').match(/Listening marker \| [^|]*/)?.[0]);
// annotate for backup
await p.locator('button[aria-label="Close Read Aloud"]').click();
await p.locator('button[aria-label="Fit to page"]').click(); await p.waitForTimeout(900);
const bx=await p.locator('.textLayer span:has-text("Line 3 of page")').first().boundingBox();
await p.mouse.move(bx.x+2,bx.y+bx.height/2); await p.mouse.down(); await p.mouse.move(bx.x+bx.width-10,bx.y+bx.height/2,{steps:6}); await p.mouse.up(); await p.waitForTimeout(500);
await p.locator('.seltool .dots button').nth(0).click(); await p.waitForTimeout(600);
// --- backup
await p.goto(U+'#/settings'); await p.waitForTimeout(1200); await p.screenshot({path:SH+'09-settings.png',fullPage:true});
const [dl]=await Promise.all([p.waitForEvent('download'),p.locator('button:has-text("Export backup")').click()]); const zip=D+'backup.zip'; await dl.saveAs(zip);
console.log('BACKUP file:',dl.suggestedFilename(),fs.statSync(zip).size,'bytes');
const JSZip=(await import('jszip')).default; const z=await JSZip.loadAsync(fs.readFileSync(zip)); console.log('ZIP entries:',Object.keys(z.files).join(', ').slice(0,300));
// --- import into same (duplicates must not duplicate)
await p.locator('input[aria-label="Choose a backup file"]').setInputFiles(zip); await p.waitForTimeout(3000);
console.log('IMPORT-over-existing text:',(await p.locator('.toast, [role=status], .modal').allInnerTexts()).join(' || ').replace(/\n+/g,' ').slice(0,300));
await p.goto(U+'#/library'); await p.waitForTimeout(800); console.log('books after re-import:',await p.locator('article.book').count());
// --- clear everything
await p.goto(U+'#/settings'); await p.waitForTimeout(800);
await p.locator('button:has-text("Clear all local data")').click(); await p.locator('input[aria-label="Type DELETE to confirm"]').fill('DELETE'); await p.locator('.modal .btn.danger:not([disabled])').last().click(); await p.waitForTimeout(1500);
await p.goto(U+'#/library'); await p.waitForTimeout(800); console.log('books after clear:',await p.locator('article.book').count());
// --- restore into empty
await p.goto(U+'#/settings'); await p.waitForTimeout(800);
await p.locator('input[aria-label="Choose a backup file"]').setInputFiles(zip); await p.waitForTimeout(3500);
await p.goto(U+'#/library'); await p.waitForTimeout(800); console.log('books after restore:',await p.locator('article.book').count());
await open('Alpha Book'); console.log('RESTORE alpha position:',await label());
await p.locator('button[aria-label^="Contents, highlights"]').click(); await p.waitForTimeout(500);
console.log('RESTORE panel:',(await p.locator('aside.panel').innerText()).replace(/\n+/g,' | ').slice(0,200));
await p.locator('button[aria-label="Read Aloud"]').click(); await p.waitForTimeout(600);
console.log('RESTORE audio:',(await p.locator('section.ra').innerText()).replace(/\n+/g,' | ').match(/Listening marker \| [^|]*/)?.[0]);
console.log('ERRORS:',errs.slice(0,8));
await b.close();
