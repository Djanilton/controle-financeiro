/* Offline evidence only. This module has no transport, persistence or application entry point. */
'use strict';
(function(root){
const O=root.MinhasFinancasObservations||(typeof require==='function'?require('./minhas-financas-observations'):null);
const R=root.MinhasFinancasReadonly||(typeof require==='function'?require('./minhas-financas-readonly'):null);
const fail=code=>{throw Object.assign(Error(code),{code})};
const need=(condition,code)=>{if(!condition)fail(code)};
const own=(x,k)=>Object.hasOwn(x||{},k);
const protectedRow=t=>t.recurringTemplate||t.isProjection||t.calculated||t.isCalculated||t.isFinancing||t.loanId||t.investmentId||
 t.constructionId||t.payrollId||t.fgtsId||t.origin==='projection'||t.protected||t.isManual||t.manualOverride||t.includedInTotals===false||
 t.monthlySavings===true||O.hasLocalChanges(t);
const same=(a,b)=>JSON.stringify(a,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x)===JSON.stringify(b,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);

function monthlyCapture(packet){
 need(packet?.schema===O.SCHEMA&&packet.queries?.length===1,'MONTHLY_REPORT_REQUIRED');
 const q=packet.queries[0],request=q.request;
 need(q.tool==='run_report'&&request?.offset===0&&request.requestUpdateOpenFinance===false&&request.profileId===packet.profileId,'MONTHLY_REPORT_REQUIRED');
 const {startDate:from,endDate:to}=request;
 const args=R.request('run_report',request).arguments;
 need(same(args,request)&&from>='2026-10-01'&&from.endsWith('-01'),'MONTHLY_REQUEST_FILTERS_UNCONFIRMED');
 const nextMonth=new Date(from+'T00:00:00Z');nextMonth.setUTCMonth(nextMonth.getUTCMonth()+1);nextMonth.setUTCDate(0);
 need(to===nextMonth.toISOString().slice(0,10),'MONTHLY_WINDOW_REQUIRED');

 const keys=new Set();let declared=null,offset=0,ended=false;
 for(const page of q.pages){
  need(!ended&&page.request?.offset===offset&&same({...page.request,offset:0},request),'MONTHLY_PAGE_CURSOR_INVALID');
  const envelope={},body=O.readEnvelope(page.payload,envelope),d=body.data||body;
  const scope=[envelope.metadata,body.metadata,d,body];
  for(const value of scope){
   if(own(value,'profileId'))need(value.profileId===packet.profileId,'MONTHLY_PROFILE_MISMATCH');
   for(const key of ['bankRefreshMayBeRequested','requestUpdateOpenFinance'])if(own(value,key))need(value[key]===false,'MONTHLY_REFRESH_CONTRADICTION');
  }
  const filters=[body.querySummary,d.querySummary,d.filters,body.filters,body.metadata?.criteria,envelope.metadata?.criteria].filter(Boolean);
  const confirmed={};
  const ref=(k,v)=>k==='dateReference'&&v==='vencimento'?'due':v;
  for(const f of filters)for(const [key,value] of Object.entries(f)){
   if(key==='limit'||key==='offset')continue;
   need(own(request,key)&&same(ref(key,value),request[key]),'MONTHLY_FILTER_CONTRADICTION');
   confirmed[key]=ref(key,value);
  }
  for(const key of Object.keys(request).filter(k=>!['limit','offset','requestUpdateOpenFinance','profileId'].includes(k)))need(own(confirmed,key),'MONTHLY_FILTERS_NOT_REPORTED');
  const items=d.items??d.transactions,p=d.pagination??body.pagination;
  need(Array.isArray(items)&&items.length<=request.limit&&p&&typeof p.hasMore==='boolean'&&Number.isSafeInteger(p.totalCount)&&p.totalCount>=0&&p.totalCount<=100000,'MONTHLY_PAGINATION_REQUIRED');
  need((declared===null||p.totalCount===declared)&&(!own(p,'offset')||p.offset===offset),'MONTHLY_PAGE_TOTAL_CHANGED');
  declared=p.totalCount;
  for(const item of items){
   if(own(item,'profileId'))need(item.profileId===packet.profileId,'MONTHLY_PROFILE_MISMATCH');
   const key=O.identityKey(packet.profileId,item);
   need(!keys.has(key),'MONTHLY_DUPLICATE_OCCURRENCE');keys.add(key);
  }
  offset+=items.length;need(offset<=declared,'MONTHLY_PAGE_COUNT_MISMATCH');
  if(p.hasMore)need(items.length&&p.nextOffset===offset&&offset<declared,'MONTHLY_PAGE_CURSOR_INVALID');
  else {need(p.nextOffset==null&&offset===declared,'MONTHLY_PAGE_COUNT_MISMATCH');ended=true}
 }
 need(ended,'MONTHLY_MISSING_PAGE');
 for(const detail of packet.details||[])need(detail.request?.requestUpdateOpenFinance===false,'MONTHLY_DETAIL_NO_REFRESH_REQUIRED');
 return {window:{from,to,dateReference:'due'},keys,pageCount:q.pages.length};
}
function summarize(rows){
 const groups=new Map();
 for(const t of rows){
  const k=JSON.stringify([t.dueDate,t.kind,t.account,t.status]),group=groups.get(k)||{day:t.dueDate,month:t.dueDate.slice(0,7),kind:t.kind,account:t.account,status:t.status,count:0,totalMinor:0};
  const cents=O.minor(t.cashAmount,2);need(cents!==null&&Number.isSafeInteger(group.totalMinor+cents),'MONTHLY_AMOUNT_PRECISION');
  group.count++;group.totalMinor+=cents;groups.set(k,group);
 }
 return [...groups.values()];
}
function preview(base,packet,{accountLinks=[],cardLinks=[],isProtected}={}){
 const collected=monthlyCapture(packet),capture=O.collect(packet),{window,keys,pageCount}=collected,profileId=packet.profileId;
 const original=base.data.transactions,manual=base.manual.transactions;
 const findings=[],dateDifferences=[],oldByKey=new Map(original.map(t=>[O.remoteKey(t),t]));
 for(const {item} of capture.rows){
  const key=O.identityKey(profileId,item),detail=capture.details.get(key),context=capture.detailContexts.get(key),due=detail&&O.calendarDue(detail.dueDate);
  const old=oldByKey.get(key);if(old&&due&&due!==old.dueDate)dateDifferences.push({id:old.id,from:old.dueDate,to:due});
  if(!due||due<window.from||due>window.to){findings.push({key,code:'MONTHLY_DUE_NOT_CONFIRMED'});continue}
  const evidence=O.projectionEvidence(detail,context,{profileId,transactionId:item.id,type:item.type,month:item.occurrenceMonth});
  if(!evidence.proposalAllowed||!evidence.coverage.some(c=>c.kindRecognized&&c.flagsConsistent))findings.push({key,code:'MONTHLY_MONEY_NOT_CONFIRMED'});
 }
 const reviewed=O.compare(original,packet,{window,accountLinks,cardLinks,isProtected:t=>protectedRow(t)||isProtected?.(t),protectedRecords:manual});
 const observed=reviewed.passed&&!findings.length?reviewed.rows.filter(t=>keys.has(O.remoteKey(t))):[];
 const localIds=new Map();
 for(const t of original){const list=localIds.get(t.id)||[];list.push(t);localIds.set(t.id,list)}
 const absences=reviewed.notObserved.map(({id})=>{
  const list=localIds.get(id)||[],row=list[0];
  return {id,retained:true,reviewEligible:list.length===1&&!!O.remoteKey(row)&&!protectedRow(row)&&!isProtected?.(row),reason:'MONTHLY_ABSENCE_IS_NOT_DELETION'};
 });
 return {schema:'mcp-monthly-review-preview-v1',profileId,window,pagesReceived:pageCount,receivedCount:keys.size,
  snapshot:false,complete:false,replacementAllowed:false,applyAllowed:false,
  findings:[...findings,...reviewed.conflicts],categoryReports:reviewed.categoryReports,observed:observed.map(t=>t.id),
  absences,dateDifferences,totals:summarize(observed),before:structuredClone(base),
  candidate:reviewed.passed&&!findings.length?{...structuredClone(base),data:{...structuredClone(base.data),transactions:reviewed.rows}}:structuredClone(base)};
}
async function prepareRetirementReview(base,packet,options,{ids,etag,confirmRisk}={}){
 const report=preview(base,packet,options);
 need(confirmRisk===true&&typeof etag==='string'&&etag.trim()&&Array.isArray(ids)&&ids.length&&new Set(ids).size===ids.length&&!report.findings.length,'MONTHLY_REMOVAL_REVIEW_REQUIRED');
 const candidates=new Map(report.absences.filter(row=>row.reviewEligible).map(row=>[row.id,row]));
 need(ids.every(id=>candidates.has(id)),'MONTHLY_REMOVAL_NOT_ELIGIBLE');
 const digest=async value=>[...new Uint8Array(await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(x=>x.toString(16).padStart(2,'0')).join('');
 const ordered=[...ids].sort(),scope={window:report.window,profileId:report.profileId,ids:ordered,etag};
 const [captureHash,baseHash,scopeHash]=await Promise.all([digest(packet),digest(base),digest(scope)]);
 return {schema:'mcp-monthly-retirement-review-v1',...scope,captureHash,baseHash,scopeHash,reason:'RISK_ACCEPTED_BY_REVIEWER_NOT_REMOTE_CANCELLATION',applyAllowed:false};
}
const api={preview,monthlyCapture,prepareRetirementReview};if(typeof module==='object')module.exports=api;else root.McpMonthlyReview=api;
})(globalThis);
