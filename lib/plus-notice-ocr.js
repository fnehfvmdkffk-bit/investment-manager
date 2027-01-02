import {createRequire} from 'node:module';
import path from 'node:path';
import {PNG} from 'pngjs';
import jpeg from 'jpeg-js';
import {createWorker} from 'tesseract.js';
const require=createRequire(import.meta.url);

// Only an estimate can be produced by image recognition. A filing or product
// history is required to book the actual payment.
export function plusImageRows(tsv,code,year){
 const words=tsv.split(/\r?\n/).map(x=>x.split('\t')).filter(c=>c[0]==='5'&&Number(c[10])>=55&&c[11]?.trim())
  .map(c=>({x:+c[6],cy:+c[7]+c[9]/2,h:+c[9],conf:+c[10],text:c[11].trim()}));
 const lines=[];
 for(const word of words.sort((a,b)=>a.cy-b.cy)){
  let row=lines.find(r=>Math.abs(word.cy-r.cy)<Math.max(4,word.h*.55));
  if(!row){row={cy:word.cy,words:[]};lines.push(row)}
  row.words.push(word);
 }
 const rows=lines.map(l=>l.words.sort((a,b)=>a.x-b.x));
 const target=rows.find(r=>r.some(w=>w.text===code&&w.conf>=85));
 if(!target)return null;
 const last=target.at(-1),unit=target.at(-2);
 if(!/^\d+\.\d{1,3}%?$/.test(last.text)||!/^\d{1,4}$/.test(unit?.text)||unit.conf<85||Number(unit.text)<1)return null;
 if(!/미국배당증가성장주/.test(target.map(t=>t.text).join('')))return null;
 const dateFor=pattern=>{
  for(const row of rows){
   const s=row.map(x=>x.text).join('');
   const m=s.match(/^(\d{1,2})[./월](\d{1,2})(?:일)?(?:\([월화수목금토일]\))?/);
   if(m&&row[0].conf>=75&&pattern.test(s.slice(m[0].length)))return [+m[1],+m[2]];
  }
 };
 const r=dateFor(/^(분배금)?지급기준일/),p=dateFor(/^(분배금)?(실제)?지급(예정)?일/);
 if(!r||!p)return null;
 const date=(y,[m,d])=>[y,String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
 const recordDate=date(year,r),payDate=date(year+(r[0]===12&&p[0]===1?1:0),p);
 if([recordDate,payDate].some(x=>!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,10)!==x))return null;
 const days=(Date.parse(payDate)-Date.parse(recordDate))/86400000;
 return days>0&&days<=21?{recordDate,payDate,unit:Number(unit.text)}:null;
}
export async function plusImageNotice(html,code,sourceUrl){
 const year=Number(html.replace(/<[^>]+>/g,' ').match(/(20\d\d)\s*[.년/-]\s*\d{1,2}\s*[.월/-]\s*\d{1,2}/)?.[1]);
 if(!year)return null;
 const images=[...html.matchAll(/<img\b[^>]*?\bsrc=["']([^"']+)["']/gi)].map(m=>new URL(m[1].replaceAll('&amp;','&'),sourceUrl))
  .filter(x=>x.origin===new URL(sourceUrl).origin&&!/logo|icon|banner|footer|header|gnb/i.test(x.pathname)&&!x.pathname.endsWith('.svg'));
 for(const url of images.slice(0,3)){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5500)});
  if(!res.ok||Number(res.headers.get('content-length'))>6000000)continue;
  const bytes=Buffer.from(await res.arrayBuffer());
  if(bytes.length<10000||bytes.length>6000000)continue;
  let image;
  if(bytes.readUInt32BE(0)===0x89504e47&&bytes.readUInt32BE(16)*bytes.readUInt32BE(20)<=8000000)image=PNG.sync.read(bytes);
  else if(bytes.readUInt16BE(0)===0xffd8)image=jpeg.decode(bytes,{maxResolutionInMP:8,maxMemoryUsageInMB:128});
  if(!image||image.width<480||image.height<500)continue;
  const langPath=path.join(path.dirname(require.resolve('@tesseract.js-data/kor/package.json')),'4.0.0');
  const worker=await createWorker('kor',1,{langPath,cacheMethod:'none',workerPath:require.resolve('tesseract.js/src/worker-script/node/index.js'),corePath:path.dirname(require.resolve('tesseract.js-core/tesseract-core.wasm.js'))});
  try{
   await worker.setParameters({tessedit_pageseg_mode:'6',user_defined_dpi:'150'});
   const {data}=await worker.recognize(PNG.sync.write(image),{},{tsv:true});
   const row=plusImageRows(data.tsv,code,year);
   if(row)return {...row,sourceUrl,dateSourceUrl:url.href,status:'estimated',officialVerified:true,dateVerification:'notice-image'};
  }finally{await worker.terminate()}
 }
 return null;
}
