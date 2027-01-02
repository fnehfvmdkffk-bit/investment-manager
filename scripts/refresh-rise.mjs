import {writeFile} from 'node:fs/promises';
import {krxRise,validRecords} from '../lib/dividend-sources.js';
import older from '../lib/verified-official-responses.js';
import current from '../lib/verified-rise-krx.js';

const codes=['0138T0','490600','490590','491620','494420'];
const entries={...current};
let changed=false,successful=0;
for(const code of codes){
 try{
  const fresh=await krxRise(code);
  const previous=current[code]||older[code];
  const records=validRecords([...fresh.records,...(previous?.records||[])]);
  const compact=rows=>rows.map(({recordDate,payDate,unit,sourceUrl})=>({recordDate,payDate,unit,sourceUrl}));
  successful++;
  if(JSON.stringify(compact(records))===JSON.stringify(compact(previous?.records||[])))continue;
  entries[code]={brand:code==='494420'?'PLUS':'RISE',code,source:'KRX KIND official ETF distribution disclosures',officialVerified:true,
   verifiedAt:new Date().toISOString(),records};
  changed=true;
  console.log(code,records[0].recordDate,records[0].unit);
 }catch(error){console.error(code,String(error.message||error))}
}
if(!successful)process.exitCode=1;
if(changed)await writeFile(new URL('../lib/verified-rise-krx.js',import.meta.url),
 '// Refreshed from public KRX KIND ETF distribution disclosures by scripts/refresh-rise.mjs.\nexport default '+JSON.stringify(entries,null,2)+';\n');
