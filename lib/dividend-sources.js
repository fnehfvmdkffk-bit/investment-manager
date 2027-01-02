import { KNOWN_CODES, nameKey } from './etf-codes.js';
const cache=new Map();
export async function load(url,options={}){
 const {sessionUrl,timeoutMs,retries=2,...requestOptions}=options;
 const key=(options.method||'GET')+' '+url+' '+(options.body||'');
 const old=cache.get(key);if(old&&old.until>Date.now())return old.promise;
 const promise=(async()=>{
  for(let attempt=0;attempt<retries;attempt++){
   try{
    let cookie='';
    if(sessionUrl){const landing=await fetch(sessionUrl,{headers:{'User-Agent':'Mozilla/5.0','Accept':'text/html','Accept-Language':'ko-KR,ko;q=0.9'},signal:AbortSignal.timeout(12000)});if(!landing.ok)throw Error('upstream_'+landing.status);await landing.text();cookie=landing.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')}
    const r=await fetch(url,{...requestOptions,headers:{'User-Agent':'Mozilla/5.0','Accept':'application/json,text/html,*/*',...options.headers,...(cookie?{Cookie:cookie}:{})},signal:AbortSignal.timeout(timeoutMs||(attempt?9000:18000))});
    if(!r.ok){const error=Error('upstream_'+r.status);error.retryable=r.status>=500;throw error}
    return await r.text();
   }catch(e){if(attempt===retries-1||!(e.retryable||e.name==='TimeoutError'||e.name==='AbortError'||e instanceof TypeError))throw e}
  }
 })();
 const entry={until:Date.now()+300000,promise};cache.set(key,entry);
 try{return await promise}catch(e){if(cache.get(key)===entry)cache.delete(key);throw e}
}
const json=async(u,o)=>JSON.parse(await load(u,o));
export const plain=s=>String(s||'').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim();
export function isoDate(v){
 const m=String(v||'').match(/^(20\d{2})[.\-/]?(\d{2})[.\-/]?(\d{2})$/);if(!m)return '';
 const date=m[1]+'-'+m[2]+'-'+m[3],d=new Date(date+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===date?date:'';
}
export function validRecords(rows){
 const result=new Map();
 for(const row of rows){
  const recordDate=isoDate(row.recordDate),payDate=isoDate(row.payDate),unit=Number(String(row.unit).replace(/,/g,''));
  if(!recordDate||!payDate||payDate<recordDate||!Number.isFinite(unit)||unit<=0||payDate<'2026-09-01')continue;
  const key=recordDate;
  // Keep the first (newest source) record; do not duplicate a corrected event.
  if(!result.has(key))result.set(key,{...row,recordDate,payDate,unit});
 }
 return [...result.values()].sort((a,b)=>b.recordDate.localeCompare(a.recordDate));
}
export function parseAce(data,url){return validRecords((data.dividendList||[]).map(x=>({recordDate:x.std_DT,payDate:x.dividend_DT,unit:x.dividend_PRI,sourceUrl:url,officialVerified:true})))}
export async function ace(code){
 const root='https://papi.aceetf.co.kr/api/funds';
 const funds=await json(root+'?page=1&size=300');
 const fund=(funds.data||[]).find(x=>(x.badge?.stockCode||String(x.stockCd||'').slice(3,9))===code);
 if(!fund)throw Error('official_product_not_found');
 const url=root+'/'+encodeURIComponent(fund.fundCd)+'/dividend?page=1&size=100';
 return {records:parseAce(await json(url),url),source:'ACE official distribution history',officialVerified:true};
}
export function parseSol(data,url){return validRecords((data.items||[]).map(x=>({recordDate:x.WORK_DT,payDate:x.DIVIDEND_DT,unit:x.DIVIDEND_PRI,sourceUrl:url,officialVerified:true})))}
// Stable product IDs verified on the official product cards; no financial values are fixed.
const SOL_PRODUCTS={'494210':'211064','473330':'211044'};
export async function sol(code){
 const root='https://www.soletf.com';let id=SOL_PRODUCTS[code];
 if(!id){
  const home=await load(root+'/');
  const tags=[...home.matchAll(/<a\b[^>]*\bdata-etf-cd6=["']([^"']+)["'][^>]*>/gi)];
  const tag=tags.find(x=>x[1]===code)?.[0];id=tag?.match(/href=["'](?:\/ko)?\/fund\/etf\/(\d+)/)?.[1];
 }
 if(!id)throw Error('official_product_not_found');
 const urls=[root,'https://www.soletf.co.kr'].map(host=>host+'/api/etf/pds/dividend/'+id);
 return Promise.any(urls.map(async url=>{
  const records=parseSol(await json(url,{timeoutMs:15000,retries:1}),url);
  if(!records.length)throw Error('official_records_empty');
  return {records,source:'SOL official distribution history',officialVerified:true};
 }));
}
export function parsePlus(data,url){return validRecords((data.content||[]).map(x=>({recordDate:x.wkdate,payDate:x.dkdate,unit:x.dividend,sourceUrl:url,officialVerified:true})))}
async function plusHistory(code){
 const root='https://www.plusetf.co.kr';
 const data=code==='494420'?{content:[{id:'006376',nameCode:code}]}:await json(root+'/api/v1/product/find/list',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({page:0,searchSortTy:'fn1m',searchSort:'DESC',fundType:'DIVID',productOption:'FOREIGN'})});
 const fund=(data.content||[]).find(x=>x.nameCode===code);if(!fund)throw Error('official_product_not_found');
 const url=root+'/api/v1/product/dividend/list?n='+encodeURIComponent(fund.id)+'&page=0';
 return {records:parsePlus(await json(url,{timeoutMs:8500,retries:1}),url),source:'PLUS official distribution history',officialVerified:true};
}
export async function kodex(code){
 const root='https://m.samsungfund.com';
 const products=await json(root+'/api/v1/kodex/product.do?ordrColm=NAV&ordrSort=DESC&pageNo=1&srchTerm=w&srchVal='+encodeURIComponent(code));
 const fund=(Array.isArray(products)?products:[]).find(x=>x.stkTicker===code);if(!fund)throw Error('official_product_not_found');
 const url=root+'/api/v1/kodex/divid-info.do?id='+encodeURIComponent(fund.fId);
 const history=await json(url);
 return {records:parseKodex(history,url),source:'KODEX official distribution history',officialVerified:true};
}
export function parseKodex(data,url){return validRecords((data.dividList||[]).map(x=>({recordDate:x.basicD,payDate:x.payD,unit:x.dividA,sourceUrl:url,officialVerified:true})))}
function tableRows(html){return (html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)||[]).map(tr=>[...tr.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(x=>plain(x[1])))}
function noticeDate(text,label,year){
 const m=text.match(new RegExp(label+'\\s*[:：]?\\s*(?:(20\\d{2})[.\\-/년 ]+)?(\\d{1,2})[.\\-/월 ]+(\\d{1,2})'));
 return m?isoDate((m[1]||year)+String(m[2]).padStart(2,'0')+String(m[3]).padStart(2,'0')):'';
}
function cellDate(cell,year){
 const m=plain(cell).match(/^(?:(20\d{2})[.\-/년]\s*)?(\d{1,2})[.\-/월]\s*(\d{1,2})(?:일)?(?:\s*\([월화수목금토일]\))?$/);
 return m?isoDate((m[1]||year)+m[2].padStart(2,'0')+m[3].padStart(2,'0')):'';
}
export function parseNotice(html,code,brand,url,calendar=null){
 const text=plain(html);
 const estimated=brand==='PLUS'||/예상\s*분배금|분배금(?:은|액은)[^.]{0,100}변경될 수/.test(text);
 const year=text.match(/(20\d{2})년\s*\d{1,2}월[^.]{0,50}분배금/)?.[1]
   ||text.match(/(20\d{2})\s*[.\/-]\s*\d{1,2}\s*[.\/-]\s*\d{1,2}/)?.[1]
   ||text.match(/(?:등록일|작성일|공시일)\s*[:：]?\s*(20\d{2})[.년/-]/)?.[1];
 if(!year&&!estimated)return [];
 const table=tableRows(html);
 let recordDate=calendar?.recordDate||noticeDate(text,'(?:분배금\\s*)?지급\\s*기준일',year);
 let payDate=calendar?.payDate||noticeDate(text,'(?:(?:분배금\\s*)?지급\\s*예정일|실제\\s*지급일|실\\s*지급일|지급\\s*예정일|분배금\\s*지급일)',year);
 // TIGER places dates before their labels in a schedule table, not after them.
 for(const cells of table){
  const dates=cells.map(x=>cellDate(x,year)).filter(Boolean);if(dates.length!==1)continue;
  if(cells.some(x=>/^(?:분배금\s*)?지급\s*기준일$/.test(x)))recordDate=dates[0];
  if(cells.some(x=>/^(?:분배금\s*)?(?:실제\s*)?지급(?:일|예정일)(?:\s*\(예정\))?$/.test(x)))payDate=dates[0];
 }
 if((!recordDate||!payDate)&&!estimated)return [];
 if(['PLUS','RISE'].includes(brand)&&recordDate?.slice(5,7)==='12'&&payDate?.slice(5,7)==='01'&&payDate.slice(0,4)===recordDate.slice(0,4)&&!calendar&&!new RegExp(year+'\\s*[.년/-]\\s*0?1[.월/-]').test(text))payDate=isoDate((Number(year)+1)+payDate.slice(4));
 const rows=[];
 for(const cells of table){
  const i=cells.indexOf(code);if(i<0)continue;
  const unit=Number((cells[i+(brand==='TIGER'||brand==='PLUS'&&/^PLUS/i.test(cells[i+1])?2:1)]||'').replace(/[,원\s]/g,''));
  rows.push({recordDate,payDate,unit,sourceUrl:url,officialVerified:true,...(estimated?{status:'estimated'}:{}),...(calendar?{dateSourceUrl:calendar.sourceUrl,calendarSha256:calendar.sha256,dateVerification:calendar.method}:{})});
 }
 return estimated?rows.filter(row=>Number.isFinite(row.unit)&&row.unit>0&&(!row.recordDate||!row.payDate||row.payDate>=row.recordDate)):validRecords(rows);
}
export function discoverNotices(html,brand){
 const ids=new Set();
 if(brand==='PLUS'){
  for(const m of html.matchAll(/<(a|li|tr)\b([^>]*)>([\s\S]*?)<\/\1>/gi)){
   const label=plain(m[3]);if(!/분배금/.test(label)||/기준일\s*변경|정책\s*변경/.test(label))continue;
   const id=m[0].match(/(?:detail\?n=|(?:goDetail|fnDetail|fnView|goView)\s*\(\s*['"]?|data-(?:id|seq|no|n)=['"])(\d+)/i)?.[1];
   if(id)ids.add(id);
  }
  return [...ids].sort((a,b)=>b-a).slice(0,4);
 }
 if(brand==='TIGER'){
  for(const block of html.match(/<li\b[^>]*>[\s\S]*?<\/li>/gi)||[]){
   if(!/분배금/.test(plain(block)))continue;
   const id=block.match(/detailsKey(?:=|["']?\s*,\s*["']?)(\d+)/)?.[1];if(id)ids.add(id);
  }
 }else{
  for(const m of html.matchAll(/<a\b[^>]*href=["']([^"']*\/support\/notice\/(\d+))["'][^>]*>([\s\S]*?)<\/a>/gi))if(/분배금/.test(plain(m[3])))ids.add(m[2]);
  // Allow serialized data with a different field order, including split Next.js payloads.
  const stream=[...html.matchAll(/self\.__next_f\.push\(\s*\[1,\s*("(?:[^"\\]|\\.)*")\s*\]\s*\)/g)].map(m=>{try{return JSON.parse(m[1])}catch{return ''}}).join('');
  for(const entry of stream.matchAll(/\{(?:[^{}]|\{[^{}]{0,500}\}){0,3500}\}/g)){
   try{const obj=JSON.parse(entry[0]);if(/^\d+$/.test(obj.id)&&/분배금/.test(obj.title))ids.add(String(obj.id))}catch{}
  }
  // The RISE Next.js page serializes notice objects instead of rendering detail links.
  for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
   const script=m[1].trim();if(!script.startsWith('self.__next_f.push(')||!script.endsWith(')'))continue;
   try{
    const payload=JSON.parse(script.slice('self.__next_f.push('.length,-1));
    if(payload[0]!==1||typeof payload[1]!=='string')continue;
    const flight=payload[1];
    try{
     const data=JSON.parse(flight.replace(/^\d+:/,''));
     const visit=(value)=>{
      if(!value||typeof value!=='object')return;
      if(/^\d+$/.test(String(value.id))&&typeof value.title==='string'&&/분배금/.test(value.title))ids.add(String(value.id));
      for(const child of Object.values(value))visit(child);
     };
     visit(data);
    }catch{
     // Some Flight chunks are fragments rather than complete JSON values.
     for(const entry of flight.matchAll(/"id":(\d+),"category":\{[^{}]{0,200}\},"title":("(?:[^"\\]|\\.)*")/g))if(/분배금/.test(JSON.parse(entry[2])))ids.add(entry[1]);
    }
   }catch{}
  }
 }
 return (brand==='RISE'?[...ids].sort((a,b)=>Number(b)-Number(a)):[...ids]).slice(0,brand==='RISE'?8:6);
}
const calendarImages=new Map();
async function readNoticeCalendar(html,noticeUrl){
 const period=plain(html).match(/(20\d{2})년\s*(\d{1,2})월[^.]{0,50}분배금/)||plain(html).match(/(20\d{2})\s*[.\/-]\s*(\d{1,2})\s*[.\/-]\s*\d{1,2}/);if(!period){console.warn('official_calendar_period_missing',{noticeUrl});return null;}
 const images=[...html.matchAll(/<img\b[^>]*src=["']([^"']+)["'][^>]*>/gi)].map(x=>new URL(x[1].replace(/&amp;/g,'&'),noticeUrl)).filter(x=>x.origin==='https://kbam.co.kr'&&x.pathname.startsWith('/media/tinymce/')&&x.pathname.endsWith('.png')).slice(0,2);
 for(const url of images){
  const key=url.href+'|'+period[1]+'-'+period[2];let cached=calendarImages.get(key);
  if(!cached||cached.until<Date.now()){
   const promise=(async()=>{
    let bytes;
    const response=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0','Accept':'image/avif,image/webp,image/*,*/*;q=0.8','Referer':noticeUrl},signal:AbortSignal.timeout(6500)});
    if(!response.ok)throw Error('calendar_image_'+response.status);
    bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>4000000)throw Error('calendar_image_too_large');
    const {calendarFromImage}=await import('./calendar-ocr.js');
    const dates=await calendarFromImage(bytes,{year:Number(period[1]),month:Number(period[2]),sourceUrl:url.href});return dates?{...dates,sourceUrl:url.href}:null;
   })();
   cached={until:Date.now()+300000,promise};calendarImages.set(key,cached);
  }
  try{const result=await cached.promise;if(result)return result;console.warn('official_calendar_unverified',{source:url.href,year:period[1],month:period[2]})}catch(e){calendarImages.delete(key);console.warn('official_calendar_lookup_failed',{source:url.href,reason:String(e.message)})}
 }
 return null;
}
async function notices(code,brand){
 const root=brand==='RISE'?'https://kbam.co.kr/support/notice':'https://investments.miraeasset.com/tigeretf/ko/customer/notice/';
 let ids=[],discoveryWarning='';
 try{
  if(brand==='RISE'){
   // The dividend category filters unrelated notices, but the general listing
   // remains a second official discovery route when the category is unavailable.
   const lists=await Promise.allSettled([root+'/category/1',root].map(url=>load(url,{timeoutMs:12000,retries:1})));
   ids=[...new Set(lists.flatMap(result=>result.status==='fulfilled'?discoverNotices(result.value,brand):[]))]
    .sort((a,b)=>Number(b)-Number(a)).slice(0,4);
  }else{
   const listing=await load(root+'list.ajax',{method:'POST',sessionUrl:root+'list.do?listCnt=30&pageIndex=1',headers:{'Accept':'text/html, */*; q=0.01','Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','X-Requested-With':'XMLHttpRequest','Origin':'https://investments.miraeasset.com','Referer':root+'list.do?listCnt=30&pageIndex=1'},body:'firstIndex=0&listCnt=10&pageIndex=1&detailsKey=&q='});
   ids=discoverNotices(listing,brand);
  }
 }catch(e){discoveryWarning=String(e.message)}
 // RISE notice numbers must come from the current official listing. An older
 // announcement is never a substitute for discovering a newly published one.
 if(brand==='RISE'&&!ids.length)throw Error('official_index_unavailable');
 if(!ids.length){ids=['777','774','773','767'];discoveryWarning=discoveryWarning||'official_index_empty'}
 let successfulDetails=0;
 const results=await Promise.all(ids.map(async (id,index)=>{
  const url=brand==='RISE'?root+'/'+id:root+'view.do?listCnt=10&pageIndex=1&detailsKey='+id+'&q=';
  try{
   const html=await load(url,brand==='RISE'?{timeoutMs:9500,retries:1}:{});
   const records=parseNotice(html,code,brand,url);
   successfulDetails++;
   if(records.some(row=>row.recordDate&&row.payDate)||brand!=='RISE'||!tableRows(html).some(cells=>cells.includes(code)))return records;
   const calendar=await readNoticeCalendar(html,url);return calendar?parseNotice(html,code,brand,url,calendar):records;
  }catch(e){if(brand==='RISE'&&index<2)discoveryWarning='recent_notice_unavailable';console.warn('official_notice_lookup_failed',{source:url,reason:String(e.message)});return []}
 }));
 if(!successfulDetails)throw Error('official_notice_unavailable');
 const rows=results.flat();
 const records=validRecords(rows.filter(row=>row.status!=='estimated'));
 const estimates=rows.filter(row=>row.status==='estimated'&&!records.some(confirmed=>row.recordDate&&confirmed.recordDate===row.recordDate));
 return {records,estimates,source:brand+' official notices',officialVerified:true,...(discoveryWarning?{discoveryWarning}: {})};
}
export const tiger=code=>notices(code,'TIGER');
export function discoverKrxReceipts(html,code){
 const names=new Set(Object.entries(KNOWN_CODES).filter(([,ticker])=>ticker===code).map(([name])=>name));
 const ids=new Set();
 for(const tr of html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)||[]){
  const name=tr.match(/etfisusummary_open\('[^']+'\)[^>]*title=['"]([^'"]+)['"]/i)?.[1];
  const receipt=tr.match(/openDisclsViewer\('(\d{14})'/)?.[1];
  if(name&&receipt&&names.has(nameKey(plain(name)))&&/ETF이익금분배신고\s*\(분배금안내\)/.test(plain(tr)))ids.add(receipt);
 }
 return [...ids].sort((a,b)=>b.localeCompare(a)).slice(0,5);
}
export function parseKrxDistribution(html,code,url){
 if(!/68659_ETF이익금분배/.test(html))return [];
 const rows=[];
 for(const cells of tableRows(html)){
  if(!/^KR[0-9A-Z]{10}$/.test(cells[0]||'')||cells[0].slice(3,9)!==code)continue;
  rows.push({recordDate:cells[2],payDate:cells[3],unit:cells[4],sourceUrl:url,officialVerified:true});
 }
 return validRecords(rows);
}
const kind='https://kind.krx.co.kr';
const listing=kind+'/disclosure/disclosurebystocktype.do';
const etfSearch=listing+'?method=searchDisclosureByStockTypeEtf';
const kindOptions=referer=>({headers:{Referer:referer},timeoutMs:9000,retries:1});
export function disclosureUrl(receipt,html){
 const option=(html.match(/<option\b[^>]*>[^<]*/gi)||[]).find(tag=>/['"\s]selected\b/i.test(tag)&&/ETF\s*이익금\s*분배\s*신고/.test(plain(tag)));
 const doc=option?.match(/value\s*=\s*['"](\d{14})\|[YN]['"]/i)?.[1];
 if(!doc||!/^\d{14}$/.test(receipt)||receipt.slice(0,8)!==doc.slice(0,8))return '';
 // KIND form 68659 uses the receipt date, receipt sequence and selected document ID.
 return kind+'/external/'+receipt.replace(/^(....)(..)(..)(......)$/,'$1/$2/$3/$4/')+doc+'/68659.htm';
}
export async function krxRise(code){
 const kst=new Date(Date.now()+9*3600000);
 const today=kst.toISOString().slice(0,10),from=new Date(+kst-38*86400000).toISOString().slice(0,10);
 const body=new URLSearchParams({method:'searchDisclosureByStockTypeEtfSub',forward:'disclosurebystocktype_etf_sub',
  currentPageSize:'1500',pageIndex:'1',orderMode:'',orderStat:'',etfIsuSrtCd:'',reportCd:'',reportTmp:'',etfIsuSrtNm:'',
  reportNm:'ETF이익금분배 신고',fromDate:from,toDate:today}).toString();
 const html=await load(listing,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8',Referer:etfSearch},body,timeoutMs:12000,retries:1});
 if(Number(html.match(/전체\s*<em>([\d,]+)/)?.[1]?.replaceAll(',',''))>1500)throw Error('krx_incomplete_list');
 const ids=discoverKrxReceipts(html,code);
 if(!ids.length)throw Error('official_krx_disclosure_not_found');
 const results=await Promise.all(ids.slice(0,2).map(async(receipt,i)=>{
  try{
   const viewer=kind+'/common/disclsviewer.do?method=search&acptno='+receipt;
   const page=await load(viewer,kindOptions(etfSearch));
   const url=disclosureUrl(receipt,page);
   if(!url)throw Error('official_krx_document_missing');
   const rows=parseKrxDistribution(await load(url,kindOptions(viewer)),code,url);
   if(!rows.length)throw Error('official_krx_records_empty');
   return rows;
  }catch(e){if(!i)throw e;return []}
 }));
 return {records:validRecords(results.flat()),source:'KRX KIND official ETF distribution disclosures',officialVerified:true};
}
const plusRoot='https://www.plusetf.co.kr/customer/notice/';
export async function plusNotices(code){
 const list=await load(plusRoot+'list',{timeoutMs:10000,retries:1});
 const ids=discoverNotices(list,'PLUS');
 if(!ids.length)throw Error('plus_notice_index_unavailable');
 for(const id of ids.slice(0,3)){
  const url=plusRoot+'detail?n='+id;
  const html=await load(url,{timeoutMs:7500,retries:1});
  const rows=parseNotice(html,code,'PLUS',url);
  if(rows.some(x=>x.recordDate&&x.payDate))return {records:[],estimates:rows,source:'PLUS official notices'};
  if(code!=='494420')continue;
  const body=html.split(/이전글|다음글/)[0];
  if(!/분배금/.test(plain(body))||/분배금\s*공지\s*\(월말\)/.test(plain(body)))continue;
  const {plusImageNotice}=await import('./plus-notice-ocr.js');
  const estimate=await plusImageNotice(body,code,url);
  if(estimate)return {records:[],estimates:[estimate],source:'PLUS official notices (image)'};
 }
 throw Error('plus_notice_no_match');
}
async function bounded(promise,ms){
 let timer;
 try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('source_timeout')),ms)})])}
 finally{clearTimeout(timer)}
}
export async function issuerLookup(code,brand){
 const sources=await Promise.allSettled([
  bounded(brand==='RISE'?notices(code,brand):plusNotices(code),35000),
  krxRise(code),
  ...(brand==='PLUS'?[plusHistory(code)]:[])
 ]);
 const [notice,kindResult,history]=sources.map(r=>r.value);
 const records=validRecords([...(kindResult?.records||[]),...(history?.records||[]),...(notice?.records||[])]);
 const estimates=[];
 for(const row of notice?.estimates||[]){
  if(!row.recordDate||!row.payDate||row.payDate<row.recordDate||!row.unit)continue;
  if([...records,...estimates].some(r=>r.recordDate===row.recordDate||r.payDate===row.payDate))continue;
  estimates.push(row);
 }
 if(!records.length&&!estimates.length)throw Error(sources.map(r=>r.reason?.message||'no_matching_notice').join(', '));
 const latest=[...records,...estimates].sort((a,b)=>b.recordDate.localeCompare(a.recordDate))[0];
 const issuerNotice=!!notice&&!notice.discoveryWarning&&[...notice.records,...(notice.estimates||[])].some(e=>
  e.recordDate===latest.recordDate&&e.payDate===latest.payDate&&e.unit===latest.unit);
 return {records,estimates,source:[...new Set([...records,...estimates].map(row=>row.sourceUrl.startsWith(kind+'/')?'KRX KIND':row.sourceUrl.includes('/api/v1/')?'PLUS official history':brand+' official notices'))].join(' + '),
  officialVerified:true,issuerNotice,noticeStatus:issuerNotice?'matched':sources[0].reason?.message||notice?.discoveryWarning||'no_matching_notice'};
}
export const rise=code=>issuerLookup(code,'RISE');
export const plus=code=>issuerLookup(code,'PLUS');
export async function calendar(code){
 const url='https://etfcal.com/etfs/kr/'+encodeURIComponent(code),text=plain(await load(url)),records=[];
 for(const m of text.matchAll(/(20\d{2}-\d{2}-\d{2})\s+(20\d{2}-\d{2}-\d{2})\s+([\d,]+(?:\.\d+)?)원/g))records.push({payDate:m[1],recordDate:m[2],unit:m[3],sourceUrl:url,officialVerified:false});
 return {records:validRecords(records),source:'ETFcal (third-party calendar)',officialVerified:false};
}
export const providers={ACE:ace,SOL:sol,PLUS:plus,KODEX:kodex,TIGER:tiger,RISE:rise};
