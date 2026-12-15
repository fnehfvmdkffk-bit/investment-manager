import test from 'node:test';
import assert from 'node:assert/strict';
import {isoDate,validRecords,parseAce,parseSol,parsePlus,parseKodex,parseNotice,discoverNotices,discoverKrxReceipts,parseKrxDistribution,rise} from '../lib/dividend-sources.js';
import {KNOWN_CODES,nameKey,resolveCode} from '../lib/etf-codes.js';
test('official parsers select gross distribution rather than taxable distribution',()=>{
 const ace=parseAce({dividendList:[{std_DT:'20261015',dividend_DT:'20261019',dividend_PRI:191,tax_PRI:149}]},'https://papi.aceetf.co.kr/example');
 const sol=parseSol({items:[{WORK_DT:'20261030',DIVIDEND_DT:'20261102',DIVIDEND_PRI:103,WEEK_PRI:0,TAX_PRI:1}]},'https://www.soletf.co.kr/example');
 const plus=parsePlus({content:[{wkdate:'20261015',dkdate:'20261019',dividend:'95',taxBase:'0'}]},'https://www.plusetf.co.kr/example');
 const kodex=parseKodex({dividList:[{basicD:'20261030',payD:'20261103',dividA:'112',taxDividA:'0'}]},'https://m.samsungfund.com/example');
 assert.deepEqual([ace[0].unit,sol[0].unit,plus[0].unit,kodex[0].unit],[191,103,95,112]);
 assert.ok([ace,sol,plus,kodex].every(x=>x[0].officialVerified&&x[0].payDate&&x[0].sourceUrl));
});
test('invalid calendar dates and incomplete events are rejected',()=>{
 assert.equal(isoDate('20260230'),'');assert.equal(isoDate('20261015'),'2026-10-15');
 assert.deepEqual(validRecords([{recordDate:'2026-10-15',payDate:'',unit:10},{recordDate:'2026-10-15',payDate:'2026-10-14',unit:10},{recordDate:'2026-10-15',payDate:'2026-10-19',unit:Infinity}]),[]);
});
test('event correction uses record date, not amount, as identity',()=>{const records=validRecords([{recordDate:'20261015',payDate:'20261019',unit:112},{recordDate:'20261015',payDate:'20261019',unit:110}]);assert.equal(records.length,1);assert.equal(records[0].unit,112)});
test('alphanumeric and historical names resolve without external lookup',async()=>{
 assert.equal(await resolveCode('KODEX 미국S&P500데일리커버드콜otm'),'0005A0');
 assert.equal(await resolveCode('SOL 미국500 타켓커버드콜액티브'),'494210');
 assert.equal(await resolveCode('KODEX 테슬라인컴프리미엄혼합액티브'),'475080');
 assert.equal(await resolveCode('TIGER 은행고배당TOP10'),'466940');
 assert.equal(KNOWN_CODES[nameKey('RISE 미국ai밸류체인데일리고정커버드콜')],'490590');
});
test('explicit user code is preserved',async()=>{assert.equal(await resolveCode('ACE 미국30년국채액티브(H)','476760'),'476760')});

test('RISE notices use the gross amount and both explicitly stated dates',()=>{const html='<h1>2026년 10월 중순 분배금 지급 안내</h1><p>지급기준일 : 2026년 10월 15일 지급예정일 : 2026년 10월 19일</p><table><tr><td>RISE ETF</td><td>490600</td><td>106</td><td>0</td></tr></table>';const rows=parseNotice(html,'490600','RISE','https://kbam.co.kr/support/notice/example');assert.equal(rows[0].unit,106);assert.equal(rows[0].recordDate,'2026-10-15');assert.equal(rows[0].payDate,'2026-10-19');assert.deepEqual(parseNotice(html.replace('지급예정일','unknown'),'490600','RISE','https://kbam.co.kr/support/notice/example'),[])});

test('TIGER schedule reads a date before its label and ignores the calendar grid',()=>{const h='<h1>TIGER ETF 2026년 10월 중순 분배금 지급 안내</h1><table><tr><td>0008S0</td><td>TIGER ETF</td><td>92</td><td>1.00%</td></tr></table><table><tr><td>10/13 (화)</td><td>분배금 공시일</td></tr><tr><td>10/15 (목)</td><td>분배금 지급기준일</td></tr><tr><td>10/19 (월)</td><td>분배금 지급일 (예정)</td></tr></table>';const r=parseNotice(h,'0008S0','TIGER','https://investments.miraeasset.com/example');assert.equal(r[0].unit,92);assert.equal(r[0].recordDate,'2026-10-15');assert.equal(r[0].payDate,'2026-10-19')});
test('dynamic notice IDs are discovered from TIGER JS links and RISE Flight JSON',()=>{const tiger='<li><a href="javascript:cmmCtrl.details(\'detailsKey\', \'982\', \'/view.do\');">2027년 1월 분배금 지급 안내</a></li>';assert.deepEqual(discoverNotices(tiger,'TIGER'),['982']);const payload='42:'+JSON.stringify({items:[{id:846,category:{id:1,name:'분배금'},title:'RISE ETF 10월 말 분배금 지급 안내'},{id:847,category:{id:2,name:'공지사항'},title:'다른 공지'},{id:842,category:{id:1,name:'분배금'},title:'RISE ETF 10월 중순 분배금 지급 안내'}]});const rise='<script>self.__next_f.push('+JSON.stringify([1,payload])+')</script>';assert.deepEqual(discoverNotices(rise,'RISE'),['846','842'])});
test('RISE does not request a numbered notice when the official listing is unavailable',async()=>{
 const original=globalThis.fetch,requested=[];
 globalThis.fetch=async url=>{requested.push(String(url));throw Error('listing unavailable')};
 try{
  await assert.rejects(rise('490600'),/official_index_unavailable/);
  assert.ok(!requested.some(url=>/kbam\.co\.kr\/support\/notice\/\d+/.test(url)));
 }finally{globalThis.fetch=original}
});
test('KIND disclosure matches the exact ETF ticker and both announced dates',()=>{
 const list="<tr><td><a onclick=\"etfisusummary_open('49060'); return false;\" title='RISE 미국배당100데일리고정커버드콜'>ETF</a></td><td><a onclick=\"openDisclsViewer('20261211000673','')\">ETF이익금분배신고(분배금안내)(일괄공시)</a></td></tr>";
 assert.deepEqual(discoverKrxReceipts(list,'490600'),['20261211000673']);
 assert.deepEqual(discoverKrxReceipts(list,'490590'),[]);
 const document='<title>:: 68659_ETF이익금분배 신고(분배금 안내)(일괄공시)</title><table><tr><td><span>KR7490600004</span></td><td>RISE 미국배당100</td><td>2026-12-15</td><td>2026-12-17</td><td>137</td></tr><tr><td>KR7490590007</td><td>RISE AI</td><td>2026-12-15</td><td>2026-12-17</td><td>228</td></tr></table>';
 assert.deepEqual(parseKrxDistribution(document,'490600','https://kind.krx.co.kr/external/2026/12/11/123/456/68659.htm').map(x=>[x.recordDate,x.payDate,x.unit]),[['2026-12-15','2026-12-17',137]]);
});
test('RISE searches the official dividend notices and follows newly published IDs',async()=>{
 const original=globalThis.fetch,requested=[];
 const flight='42:'+JSON.stringify({items:[{title:'RISE ETF 12월 중순 분배금 지급 안내',id:866,category:{id:1}},{id:865,title:'RISE ETF 12월 초 분배금 지급 안내',category:{id:1}}]});
 globalThis.fetch=async url=>{
  requested.push(String(url));
  const text=String(url).endsWith('/category/1')?'<script>self.__next_f.push('+JSON.stringify([1,flight])+')</script>'
   :String(url).endsWith('/notice')?'<a href="/support/notice/865">RISE ETF 분배금 안내</a>'
   :String(url).endsWith('/866')?'<h1>RISE ETF 2026년 12월 중순 분배금 지급 안내</h1><p>지급기준일 : 2026년 12월 15일 지급예정일 : 2026년 12월 17일</p><table><tr><td>RISE ETF</td><td>490600</td><td>202</td></tr></table>'
   :'<h1>RISE ETF 2026년 12월 초 분배금 지급 안내</h1><p>지급기준일 : 2026년 12월 7일 지급예정일 : 2026년 12월 9일</p><table><tr><td>RISE ETF</td><td>490600</td><td>101</td></tr></table>';
  return new Response(text,{status:200});
 };
 try{
  const result=await rise('490600');
  assert.deepEqual(result.records.map(row=>[row.recordDate,row.payDate,row.unit]),[['2026-12-15','2026-12-17',202],['2026-12-07','2026-12-09',101]]);
  assert.ok(requested.some(url=>url.endsWith('/866')));
  assert.ok(requested.some(url=>url.endsWith('/865')));
  assert.ok(!requested.some(url=>url.endsWith('/864')));
 }finally{globalThis.fetch=original}
});
test('RISE estimates with image-only dates retain the published amount without guessing dates',()=>{
 const html='<h1>RISE ETF 11월 중순 분배금 지급 안내</h1><p>분배금은 변경될 수 있습니다.</p><table><tr><td>RISE ETF</td><td>490600</td><td>94</td><td>1.06%</td></tr></table>';
 const [row]=parseNotice(html,'490600','RISE','https://kbam.co.kr/support/notice/854');
 assert.equal(row.status,'estimated');
 assert.equal(row.unit,94);
 assert.equal(row.recordDate,'');
 assert.equal(row.payDate,'');
});
