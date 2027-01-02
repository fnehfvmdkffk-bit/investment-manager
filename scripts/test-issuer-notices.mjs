import assert from 'node:assert/strict';
import {discoverNotices,parseNotice,parseKrxDistribution,disclosureUrl,issuerLookup} from '../lib/dividend-sources.js';
import {plusImageRows} from '../lib/plus-notice-ocr.js';
const riseUrl='https://kbam.co.kr/support/notice',plusUrl='https://www.plusetf.co.kr/customer/notice/';
const plusList='<li><a href="/customer/notice/detail?n=501">PLUS ETF 1월 분배금 공지(월중)</a></li><li><a href="/customer/notice/detail?n=502">이벤트</a></li>';
const flight='<script>self.__next_f.push([1,'+JSON.stringify('a:[{"title":"RISE ETF 1월 중순 분배금 지급 안내","id":901}]')+'])</script>';
assert.deepEqual(discoverNotices(flight,'RISE'),['901']);
assert.deepEqual(discoverNotices(plusList,'PLUS'),['501']);
const rise='2027. 01. 11 *지급기준일 : 2027년 1월 15일(금) *지급예정일 : 2027년 1월 19일(화) <table><tr><td>RISE</td><td>0138T0</td><td>88</td><td>0</td></tr></table>';
const plus='2027.01.11 예상 분배금 지급 기준일 1월 15일 분배금 지급일 1월 19일 <table><tr><td>494420</td><td>PLUS 미국배당증가성장주데일리커버드콜</td><td>117원</td><td>1.25%</td></tr></table>';
assert.equal(parseNotice(rise,'0138T0','RISE',riseUrl)[0].payDate,'2027-01-19');
assert.equal(parseNotice(rise,'490590','RISE',riseUrl).length,0);
assert.equal(parseNotice(plus,'494420','PLUS',plusUrl)[0].status,'estimated');
assert.equal(parseNotice(plus,'494420','PLUS',plusUrl)[0].unit,117);
const view="<option value='20270111001111|Y'selected='selected'>ETF이익금분배신고(분배금안내)</option>";
const doc=disclosureUrl('20270111000123',view);
assert.equal(doc,'https://kind.krx.co.kr/external/2027/01/11/000123/20270111001111/68659.htm');
assert.equal(disclosureUrl('20270112000123',view),'');
const table='68659_ETF이익금분배 <tr><td>KR7494420003</td><td>PLUS</td><td>2027-01-15</td><td>2027-01-19</td><td>119</td></tr>';
assert.equal(parseKrxDistribution(table,'490600',doc).length,0);
const tsv=[['494420','PLUS','미국배당증가성장주','117','1.25'],['1.15','분배금','지급기준일'],['1.19','분배금','지급일']].flatMap((r,i)=>r.map((t,j)=>[5,1,1,1,1,1,100*j,i*40,70,20,97,t].join('\t'))).join('\n');
assert.equal(plusImageRows(tsv,'494420',2027).unit,117);
assert.equal(plusImageRows(tsv,'490590',2027),null);
const pages=new Map([[riseUrl,flight],[riseUrl+'/901',rise],[plusUrl+'list',plusList],[plusUrl+'detail?n=501',plus],['https://kind.krx.co.kr/disclosure/disclosurebystocktype.do',"<tr><td><a onclick=\"etfisusummary_open('49442')\" title='PLUS 미국배당증가성장주데일리커버드콜'>PLUS</a></td><td><a onclick=\"openDisclsViewer('20270111000123','')\">ETF이익금분배신고(분배금안내)</a></td></tr>"],['https://kind.krx.co.kr/common/disclsviewer.do?method=search&acptno=20270111000123',view],[doc,table]]);
const orig=globalThis.fetch;
try{
 globalThis.fetch=async url=>new Response(pages.get(url)||'',{status:pages.has(url)?200:404});
 const a=await issuerLookup('0138T0','RISE'),b=await issuerLookup('494420','PLUS');
 assert.equal(a.records[0].unit,88);
 assert.equal(b.records[0].unit,119);assert.equal(b.estimates.length,0);
 assert(a.issuerNotice&&!b.issuerNotice); // the estimate differs from the filing
}finally{globalThis.fetch=orig}
console.log('OK: notice discovery, matching, dates, image, filing and estimate reconciliation');
