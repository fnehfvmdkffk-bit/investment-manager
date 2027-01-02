// Only public ETF events. No app session or portfolio state is used.
import {writeFile} from 'node:fs/promises';
import {issuerLookup,validRecords} from '../lib/dividend-sources.js';
import current from '../lib/verified-rise-krx.js';

const codes=['0138T0','490600','490590','491620','494420'];
const entries={...current};
let changed=false,successful=0;
const clean=({recordDate,payDate,unit,sourceUrl,status})=>({
 recordDate,payDate,unit,sourceUrl,officialVerified:true,...(status==='estimated'?{status}:{})
});
await Promise.all(codes.map(async code=>{
 const brand=code==='494420'?'PLUS':'RISE';
 try{
  const fresh=await issuerLookup(code,brand);
  const previous=current[code];
  const records=validRecords([...fresh.records,...(previous?.records||[])]).map(clean);
  const estimates=validRecords([...(fresh.estimates||[]),...(previous?.estimates||[])])
   .filter(e=>!records.some(r=>r.recordDate===e.recordDate||r.payDate===e.payDate)).map(clean);
  const latest=[...records,...estimates].sort((a,b)=>b.recordDate.localeCompare(a.recordDate))[0];
  if(!latest)throw Error('empty notice');
  console.log(code,fresh.source,latest.recordDate,latest.unit);
  successful++;
  if(JSON.stringify([records,estimates])===JSON.stringify([(previous?.records||[]).map(clean),previous?.estimates||[]]))return;
  entries[code]={brand,code,source:fresh.source,officialVerified:true,verifiedAt:new Date().toISOString(),records,estimates};
  changed=true;
 }catch(error){console.error(code,String(error.message||error))}
}));
if(!successful)process.exitCode=1;
if(changed)await writeFile(new URL('../lib/verified-rise-krx.js',import.meta.url),
 '// Public ETF distributions checked by scripts/refresh-rise.mjs.\nexport default '+JSON.stringify(entries,null,2)+';\n');
