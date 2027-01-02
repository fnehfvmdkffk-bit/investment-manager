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
  const verifiedLatest=[...fresh.records,...fresh.estimates].some(r=>r.recordDate===latest.recordDate&&r.payDate===latest.payDate&&r.unit===latest.unit);
  console.log(code,fresh.source,latest.recordDate,latest.unit,'issuer:',fresh.noticeStatus,'latest checked:',verifiedLatest);
  successful++;
  const same=JSON.stringify([records,estimates])===JSON.stringify([(previous?.records||[]).map(clean),previous?.estimates||[]]);
  // Keep unchanged monthly events available during long gaps between payments.
  // An older notice must never renew the latest event's verification date.
  if(!verifiedLatest||same&&previous?.verificationSource&&Date.now()-Date.parse(previous.verifiedAt)<7*86400000)return;
  entries[code]={brand,code,source:fresh.source,verificationSource:latest.sourceUrl,officialVerified:true,verifiedAt:new Date().toISOString(),records,estimates};
  changed=true;
 }catch(error){console.error(code,String(error.message||error))}
}));
if(!successful)process.exitCode=1;
if(changed)await writeFile(new URL('../lib/verified-rise-krx.js',import.meta.url),
 '// Public ETF distributions checked by scripts/refresh-rise.mjs.\nexport default '+JSON.stringify(entries,null,2)+';\n');
