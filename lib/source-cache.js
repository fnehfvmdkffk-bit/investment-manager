import {get,put} from '@vercel/blob';
import seeds from './verified-official-responses.js';
import riseSeeds from './verified-rise-krx.js';
import {validRecords} from './dividend-sources.js';
export const SOURCE_CACHE_MAX_AGE=31*86400000;
const memory=new Map();
const officialHosts={PLUS:['www.plusetf.co.kr','kind.krx.co.kr'],KODEX:['m.samsungfund.com','www.samsungfund.com'],TIGER:['investments.miraeasset.com'],RISE:['kbam.co.kr','kind.krx.co.kr'],ACE:['papi.aceetf.co.kr'],SOL:['www.soletf.com','www.soletf.co.kr']};
const pathFor=(brand,code)=>'dividend-source-cache/v1/'+brand+'-'+code+'.json';
export function normalizeOfficialCache(entry,brand,code,now=Date.now()){
 if(!entry||entry.brand!==brand||entry.code!==code||entry.officialVerified!==true||!Array.isArray(entry.records))return null;
 const time=Date.parse(entry.verifiedAt);if(!Number.isFinite(time)||time>now+300000||now-time>SOURCE_CACHE_MAX_AGE)return null;
 const host=officialHosts[brand];
 if(!host)return null;
 const allowed=x=>x.officialVerified===true&&typeof x.sourceUrl==='string'&&host.some(origin=>x.sourceUrl.startsWith('https://'+origin+'/'));
 const records=validRecords(entry.records||[]).filter(allowed);
 const estimates=validRecords(Array.isArray(entry.estimates)?entry.estimates:[]).filter(x=>allowed(x)&&x.status==='estimated'&&!records.some(r=>r.recordDate===x.recordDate||r.payDate===x.payDate));
 if(!records.length&&!estimates.length)return null;
 return {...entry,records,estimates,cached:true,cacheAgeMs:Math.max(0,now-time),source:String(entry.source||brand+' official notices')+' (verified cache)'};
}
export async function readOfficialCache(brand,code){
 if(!officialHosts[brand])return null;
 const key=brand+'|'+code,remembered=memory.get(key),local=remembered&&remembered.until>Date.now()?normalizeOfficialCache(remembered.entry,brand,code):null;
 if(local)return local;
 let entry=null;
 try{const r=await get(pathFor(brand,code),{access:'private',abortSignal:AbortSignal.timeout(5000)});if(r?.statusCode===200)entry=JSON.parse(await new Response(r.stream).text())}catch{}
 const remote=normalizeOfficialCache(entry,brand,code),seed=normalizeOfficialCache(['RISE','PLUS'].includes(brand)?(riseSeeds[code]||seeds[code]):seeds[code],brand,code);
 const newest=e=>[e?.records[0]?.recordDate,e?.estimates[0]?.recordDate].filter(Boolean).sort().pop()||'';
 const best=remote&&(!seed||newest(remote)>newest(seed)||newest(remote)===newest(seed)&&remote.verifiedAt>=seed.verifiedAt)?remote:seed;
 if(best)memory.set(key,{entry:{...best,source:best.source.replace(/ \(verified cache\)$/,'')},until:Date.now()+60000});
 return best;
}
export async function writeOfficialCache(brand,code,result,verifiedAt){
 if(!officialHosts[brand]||result.officialVerified!==true||(!result.records?.length&&!result.estimates?.length))return;
 const entry={brand,code,source:result.source,officialVerified:true,records:result.records||[],estimates:result.estimates||[],verifiedAt};
 if(!normalizeOfficialCache(entry,brand,code))return;
 memory.set(brand+'|'+code,{entry,until:Date.now()+60000});
 try{await put(pathFor(brand,code),JSON.stringify(entry),{access:'private',addRandomSuffix:false,allowOverwrite:true,cacheControlMaxAge:60,contentType:'application/json',abortSignal:AbortSignal.timeout(5000)})}catch{}
}
