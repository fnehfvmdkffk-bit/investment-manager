// Shared forecast-only state. Never turns a notice into a paid dividend.
(function(root){
 const accounts=new Set(['연금저축','연금저축2','irp','퇴직연금']);
 const nameKey=value=>String(value||'').normalize('NFKC').replace(/타켓/g,'타겟').replace(/[^0-9a-zA-Z가-힣]/g,'').toUpperCase();
 const date=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '';
  const d=new Date(value+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?value:'';
 };
 const sameProduct=(a,b)=>a.account===b.account&&((a.code&&b.code&&a.code===b.code)||nameKey(a.product)===nameKey(b.product));
 function normalize(raw){
  if(!raw||!accounts.has(raw.account)||typeof raw.product!=='string'||!raw.product.trim()||raw.product.length>180)return null;
  const recordDate=date(raw.recordDate),payDate=date(raw.payDate);
  if((raw.recordDate&&!recordDate)||(raw.payDate&&!payDate)||(recordDate&&payDate&&payDate<recordDate))return null;
  const unit=raw.unit,qty=raw.qty,checkedAt=raw.checkedAt;
  if(!Number.isFinite(unit)||unit<=0||unit>1e8||(qty!==null&&(!Number.isFinite(qty)||qty<0||qty>1e10))||!['estimated','scheduled'].includes(raw.status)||typeof checkedAt!=='string'||!Number.isFinite(Date.parse(checkedAt)))return null;
  const code=typeof raw.code==='string'&&/^[A-Z0-9]{6}$/.test(raw.code)?raw.code:'';
  return {account:raw.account,product:raw.product.trim(),code,recordDate,payDate,unit,qty,status:raw.status,checkedAt:new Date(checkedAt).toISOString(),sourceUrl:typeof raw.sourceUrl==='string'?raw.sourceUrl.slice(0,1000):''};
 }
 function sameEvent(a,b){
  if(!sameProduct(a,b))return false;
  if((a.recordDate&&a.recordDate===b.recordDate)||(a.payDate&&a.payDate===b.payDate))return true;
  // Undated notices are only matched to the same notice and amount.
  return (!a.recordDate&&!a.payDate||!b.recordDate&&!b.payDate)&&!!a.sourceUrl&&a.sourceUrl===b.sourceUrl&&a.unit===b.unit;
 }
 function merge(previous,incoming){
  const result=[];
  for(const value of [...(Array.isArray(previous)?previous:[]),...(Array.isArray(incoming)?incoming:[])]){
   const row=normalize(value);if(!row)continue;
   const matches=result.filter(other=>sameEvent(other,row));
   const newer=matches.find(other=>other.checkedAt>row.checkedAt||
    (other.checkedAt===row.checkedAt&&other.status==='scheduled'&&row.status==='estimated'));
   if(newer)continue;
   for(const match of matches)result.splice(result.indexOf(match),1);
   result.push(row);
  }
  return result;
 }
 function confirmedMatch(row,other,previousTradingDay){
  if(!sameProduct(row,other))return false;
  if(row.payDate&&row.payDate===other.payDate||row.recordDate&&row.recordDate===other.recordDate)return true;
  if(!previousTradingDay||!row.recordDate||!other.recordDate)return false;
  // Legacy manual/auto entries may store the entitlement cutoff instead of record date.
  return other.recordDate===previousTradingDay(previousTradingDay(row.recordDate))&&
   (!row.payDate||!other.payDate||row.payDate===other.payDate);
 }
 function pending(saved,confirmed,today,previousTradingDay){
  const known=Array.isArray(confirmed)?confirmed:[];
  const forecasts=merge([],saved).filter(row=>!known.some(other=>confirmedMatch(row,other,previousTradingDay))).map(row=>({...row,amount:row.qty===null?null:row.qty*row.unit}));
  const scheduled=known.filter(row=>date(row.payDate)>today).map(row=>({...row,status:'scheduled',amount:Number.isFinite(row.amount)?row.amount:row.unit*row.qty}));
  return forecasts.concat(scheduled).filter(r=>r.qty!==0).sort((a,b)=>(a.payDate||'9999-12-31').localeCompare(b.payDate||'9999-12-31')||a.account.localeCompare(b.account)||a.product.localeCompare(b.product));
 }
 function totals(rows,year,account){
  const values=Array(12).fill(0);let unknown=0;
  for(const r of rows){
   if(account&&r.account!==account)continue;
   if(!r.payDate){unknown++;continue}
   if(r.payDate.slice(0,4)!==year)continue;
   if(r.amount===null||!Number.isFinite(r.amount)){unknown++;continue}
   values[Number(r.payDate.slice(5,7))-1]+=r.amount;
  }
  return {values,unknown};
 }
 root.DividendEstimates=Object.freeze({normalize,merge,pending,totals});
})(globalThis);
