import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const extract=name=>html.slice(html.indexOf('function '+name+'('),html.indexOf('\n}',html.indexOf('function '+name+'('))+2);
function context(){
 const elements=new Map();
 const ctx=vm.createContext({DIV_STORE_KEY:'test',PENDING_SYNC_KEY:'pending',BASE_HOLDINGS:{A:[{'상품명':'ETF','수량':100,'평단가':10}]},TRADES:[],USER_DIVS:[],DATA:{A:{rows:[]}},names:['A'],holdingNameKey:s=>String(s).replace(/\s/g,''),holdingStockCode:()=> '123456',productsFor:()=>['ETF'],prevTradingDay:d=>d,AbortSignal,Date,Map,Set,Number,String,Array,fmt:v=>String(v),dividendTable:()=>'',localStorage:{setItem(){},getItem(){return null}},saveServerState:async()=>{},render(){},setTimeout(){},document:{getElementById:id=>{if(!elements.has(id))elements.set(id,{textContent:'',style:{},classList:{add(){},remove(){}}});return elements.get(id)}}});
 ctx.calculatedHoldings=a=>(ctx.BASE_HOLDINGS[a]||[]).map(h=>({...h,'수량':ctx.holdingStateAtDate(a,h['상품명'],'2099-01-01').qty}));
 vm.runInContext(html.match(/const KRX_HOLIDAYS=[^\n]+/)[0]+'\n'+html.match(/function prevTradingDay[^\n]+/)[0]+'\n'+html.match(/function dividendProductKey[^\n]+/)[0]+'\n'+extract('dividendTargets')+'\n'+html.match(/function dividendEntitlementState[^\n]+/)[0]+'\n'+extract('holdingQtyOnDate')+'\n'+html.match(/function holdingStateAtDate[^\n]+/)[0]+'\n'+'async '+extract('refreshAllDividends'),ctx);return ctx;
}
const row={recordDate:'2026-10-15',payDate:'2026-10-19',unit:50};
function source(c,rows=[row]){let calls=0;c.fetch=async()=>{calls++;return{ok:true,json:async()=>({records:rows,source:'test'})}};return()=>calls}
test('manual and automatic quantity agree; future trades are excluded',()=>{const c=context();c.TRADES=[{account:'A',product:'E TF',date:'2026-10-10',type:'매수',qty:10,price:20},{account:'A',product:'ETF',date:'2026-10-20',type:'매수',qty:9,price:30}];assert.equal(c.holdingQtyOnDate('A','ETF','2026-10-15'),110)});
test('repeat lookup is idempotent and refreshes automatic quantity',async()=>{const c=context();source(c);await c.refreshAllDividends();await c.refreshAllDividends();assert.equal(c.USER_DIVS.length,1);c.TRADES.push({account:'A',product:'ETF',date:'2026-10-10',type:'매수',qty:5,price:10});await c.refreshAllDividends();assert.equal(c.USER_DIVS[0].qty,105)});
test('corrected amount does not duplicate baseline dividend',async()=>{const c=context();source(c);c.DATA.A.rows=[{'상품명':'ETF','기준일':row.recordDate,'배당단가':40}];await c.refreshAllDividends();assert.equal(c.USER_DIVS.length,0)});
test('manual and preexisting duplicate records are preserved',async()=>{const c=context();source(c);const d={account:'A',product:'ETF',baseDate:row.recordDate,payDate:row.payDate,unit:40,qty:99};c.USER_DIVS=[{...d,id:1},{...d,id:2}];await c.refreshAllDividends();assert.equal(c.USER_DIVS.length,2);assert.equal(c.USER_DIVS[0].unit,40);assert.equal(c.USER_DIVS[0].qty,99)});
test('same ETF is fetched once but allocated separately by account',async()=>{const c=context();c.names=['A','B'];c.BASE_HOLDINGS.B=[{'상품명':'ETF','수량':20}];c.DATA.B={rows:[]};const calls=source(c);await c.refreshAllDividends();assert.equal(calls(),1);assert.equal(c.USER_DIVS.length,2);assert.equal(c.USER_DIVS.find(x=>x.account==='B').qty,20)});
test('missing dates and reversed payment dates cannot be imported',async()=>{const c=context();source(c,[{...row,payDate:''},{...row,payDate:'2026-10-01'}]);await c.refreshAllDividends();assert.equal(c.USER_DIVS.length,0)});
test('an unchanged lookup does not write server state',async()=>{const c=context();source(c);let writes=0;c.saveServerState=async()=>{writes++};await c.refreshAllDividends();await c.refreshAllDividends();assert.equal(writes,1)});
test('a sold position is still checked for an earlier distribution',async()=>{const c=context();source(c);c.TRADES=[{account:'A',product:'ETF',date:'2026-10-20',type:'매도',qty:100,price:10}];await c.refreshAllDividends();assert.equal(c.USER_DIVS[0].qty,100)});
test('dividend entitlement excludes trades on and after the ex-dividend day',async()=>{const c=context();source(c);c.TRADES=[{account:'A',product:'ETF',date:'2026-10-13',type:'매수',qty:10,price:10},{account:'A',product:'ETF',date:'2026-10-14',type:'매수',qty:7,price:10},{account:'A',product:'ETF',date:'2026-10-15',type:'매수',qty:9,price:10}];await c.refreshAllDividends();assert.equal(c.USER_DIVS[0].qty,110);assert.equal(c.holdingQtyOnDate('A','ETF','2026-10-15'),110)});
test('sale on ex-dividend day does not reduce dividend entitlement',async()=>{const c=context();source(c);c.TRADES=[{account:'A',product:'ETF',date:'2026-10-14',type:'매도',qty:100,price:10}];await c.refreshAllDividends();assert.equal(c.USER_DIVS[0].qty,100)});
test('historical-only products are not queried and existing records remain',async()=>{const c=context();const calls=source(c);c.productsFor=()=>['ETF','no longer held'];c.DATA.A.rows=[{'상품명':'no longer held','기준일':'2026-09-15','배당단가':50}];await c.refreshAllDividends();assert.equal(calls(),1);assert.equal(c.DATA.A.rows.length,1)});
test('normalized aliases of a product are queried once per account',async()=>{const c=context();const calls=source(c);c.BASE_HOLDINGS.A.push({'상품명':'E TF','수량':20,'평단가':10});await c.refreshAllDividends();assert.equal(calls(),1);assert.equal(c.USER_DIVS.length,1);assert.equal(c.USER_DIVS[0].qty,120)});
test('a source failure never erases a saved dividend or writes empty state',async()=>{const c=context();const existing={id:1,account:'A',product:'ETF',baseDate:'2026-09-15',unit:40,qty:100};c.USER_DIVS=[existing];c.fetch=async()=>{throw Error('timeout')};let writes=0;c.saveServerState=async()=>{writes++};const r=await c.refreshAllDividends();assert.equal(c.USER_DIVS[0],existing);assert.equal(r.failed,1);assert.equal(writes,0)});
test('verified cached response imports idempotently and shows verification time separately from failures',async()=>{
 const c=context();c.fetch=async()=>({ok:true,json:async()=>({records:[row],source:'RISE official notices (verified cache)',cached:true,cacheReason:'official_source_temporarily_unavailable',verifiedAt:'2026-11-02T12:22:17.648Z'})});
 await c.refreshAllDividends();const r=await c.refreshAllDividends();
 assert.equal(c.USER_DIVS.length,1);assert.equal(r.failed,0);
 const detail=c.document.getElementById('dividendFailureDetail');
 assert.match(detail.textContent,/최신 공식 조회 지연 · 이전 검증자료 사용/);assert.match(detail.textContent,/21:22/);
 assert.doesNotMatch(detail.textContent,/배당 조회 실패/);assert.equal(detail.hidden,false);
});
test('estimated payment total sums only known amounts across accounts',async()=>{
 const c=context();c.names=['A','B'];c.BASE_HOLDINGS.B=[{'상품명':'ETF','수량':20}];c.DATA.B={rows:[]};
 c.fetch=async()=>({ok:true,json:async()=>({records:[],estimates:[{status:'estimated',recordDate:'2026-12-15',payDate:'2026-12-17',unit:94}]})});
 await c.refreshAllDividends();
 assert.equal(c.document.getElementById('dividendEstimateTotal').textContent,'11280원');
 assert.equal(c.document.getElementById('dividendEstimates').hidden,false);
});
