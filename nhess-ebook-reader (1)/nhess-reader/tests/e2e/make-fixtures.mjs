import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import fs from 'node:fs';
const out=new URL('./fx/',import.meta.url).pathname; fs.mkdirSync(out,{recursive:true});
const lorem = 'The quick brown fox jumps over the lazy dog while reading a very long book about oceans and mountains. ';
async function mkPdf(name,title,author,pages){
  const d=await PDFDocument.create(); d.setTitle(title); d.setAuthor(author);
  const f=await d.embedFont(StandardFonts.TimesRoman);
  for(let i=1;i<=pages;i++){ const p=d.addPage([420,600]);
    p.drawText(`${title} - Page ${i}`,{x:40,y:540,size:20,font:f});
    for(let l=0;l<18;l++) p.drawText(`Line ${l+1} of page ${i}. `+lorem.slice(0,60),{x:40,y:500-l*22,size:12,font:f}); }
  fs.writeFileSync(out+name,await d.save());
}
await mkPdf('alpha.pdf','Alpha Book','Ada Author',30);
await mkPdf('beta.pdf','Beta Book','Ben Writer',12);
// scanned-style pdf: image only
{ const d=await PDFDocument.create(); const png=await (await import('sharp')).default({create:{width:300,height:400,channels:3,background:{r:200,g:200,b:200}}}).png().toBuffer();
  const img=await d.embedPng(png); for(let i=0;i<3;i++){const p=d.addPage([300,400]); p.drawImage(img,{x:0,y:0,width:300,height:400});} fs.writeFileSync(out+'scan.pdf',await d.save()); }
// epub
{ const z=new JSZip(); z.file('mimetype','application/epub+zip',{compression:'STORE'});
  z.file('META-INF/container.xml','<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const chs=[1,2,3,4]; 
  z.file('OEBPS/content.opf',`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:1234</dc:identifier><dc:title>Gamma Epub</dc:title><dc:creator>Cy Novelist</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${chs.map(i=>`<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chs.map(i=>`<itemref idref="c${i}"/>`).join('')}</spine></package>`);
  z.file('OEBPS/nav.xhtml',`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Nav</title></head><body><nav epub:type="toc"><ol>${chs.map(i=>`<li><a href="c${i}.xhtml">Chapter ${i}</a></li>`).join('')}</ol></nav></body></html>`);
  for(const i of chs) z.file(`OEBPS/c${i}.xhtml`,`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter ${i}</title></head><body><h1>Chapter ${i}</h1>${Array.from({length:12},(_,k)=>`<p>Chapter ${i} paragraph ${k+1}. ${lorem.repeat(3)}</p>`).join('')}</body></html>`);
  fs.writeFileSync(out+'gamma.epub',await z.generateAsync({type:'nodebuffer'})); }
fs.writeFileSync(out+'broken.pdf','this is not a pdf');
fs.writeFileSync(out+'notes.txt','hello');
