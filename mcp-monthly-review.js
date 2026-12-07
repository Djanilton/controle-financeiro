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

const reportTypes=['expenses','incomes','transfers'];
const optionalEnums={groupBy:['none','category','subcategory','day','month'],orderBy:['dateAsc','dateDesc','valueAsc','valueDesc','description']};
const optionalLists=new Set(['accountIds','cardIds','tagIds','expenseCategories','incomeCategories','originAccountIds','destinationAccountIds']);
function harmlessDefault(key,value){
 if(key==='search')return value==='';
 if(key==='tagLogic')return value==='OR';
 if(key==='onlyCreatedMonth')return value===true; // This flag affects grouping by creation date; this mode requires due.
 if(key==='distributeInstallments')return value===false;
 if(own(optionalEnums,key))return optionalEnums[key].includes(value);
 if(key==='groupLimit')return Number.isSafeInteger(value)&&value>=0&&value<=100;
 if(key==='groupOffset')return Number.isSafeInteger(value)&&value>=0;
 return optionalLists.has(key)&&Array.isArray(value)&&value.length===0;
}
const integer=v=>typeof v==='string'&&/^-?\d+$/.test(v)?BigInt(v):Number.isSafeInteger(v)?BigInt(v):null;
const minorValue=v=>{const n=O.minor(v,2);return n===null||!Number.isSafeInteger(n)?null:BigInt(n)};
function definitiveCoverage(coverage,currency,scale){
 return coverage?.complete===true&&coverage.hasEstimates===false&&Array.isArray(coverage.pendingNative)&&
  !coverage.pendingNative.length&&(coverage.baseCurrency??currency)==='BRL'&&(coverage.baseScale??scale)===2;
}
function typeCoverage(coverage,amount,declaredCount){
 need(definitiveCoverage(coverage)&&Number.isSafeInteger(coverage.confirmedCount)&&coverage.confirmedCount>=0&&
  ['estimatedCount','pendingCount'].every(field=>!own(coverage,field)||coverage[field]===0)&&
  (!own(coverage,'estimatedMinor')||integer(coverage.estimatedMinor)===0n),'MONTHLY_MONETARY_COVERAGE_UNCONFIRMED');
 const final=integer(coverage.finalMinor);
 need(final!==null,'MONTHLY_MONETARY_COVERAGE_UNCONFIRMED');
 need(final===amount&&(declaredCount===null||declaredCount===coverage.confirmedCount)&&
  (coverage.confirmedCount>0||final===0n)&&
  ['confirmedMinor','knownMinor','projectedMinor'].every(field=>!own(coverage,field)||integer(coverage[field])===final),
  'MONTHLY_MONETARY_COVERAGE_CONTRADICTION');
 return coverage.confirmedCount;
}
function pageTotals(body,d){
 const totals=d.totals??body.totals;
 need(totals&&typeof totals==='object'&&!Array.isArray(totals),'MONTHLY_TOTALS_MISSING');
 if(own(d,'totals')&&own(body,'totals')&&d!==body)need(same(d.totals,body.totals),'MONTHLY_TOTALS_CONTRADICTION');
 const coverage=d.monetaryCoverage??body.monetaryCoverage??body.metadata?.monetaryCoverage;
 const perType=reportTypes.some(type=>own(coverage,type));
 if(perType){
  need(reportTypes.every(type=>own(coverage,type)),'MONTHLY_MONETARY_COVERAGE_MISSING_TYPE');
  need(!['complete','hasEstimates','pendingNative','finalMinor'].some(field=>own(coverage,field)),'MONTHLY_MONETARY_COVERAGE_CONTRADICTION');
 }else need(definitiveCoverage(coverage,d.currency??body.currency,d.scale??body.scale)&&
  (!own(coverage,'finalMinor')||integer(coverage.finalMinor)!==null),'MONTHLY_MONETARY_COVERAGE_UNCONFIRMED');
 const amounts={};
 for(const type of reportTypes){
  const value=totals[type],aggregate=value&&typeof value==='object';
  const number=aggregate&&own(value,'finalMinor')?integer(value.finalMinor):minorValue(aggregate?value.total:value);
  need(number!==null,'MONTHLY_TOTALS_VALUE_UNCONFIRMED');
  if(aggregate&&own(value,'count'))need(Number.isSafeInteger(value.count)&&value.count>=0,'MONTHLY_TOTALS_VALUE_UNCONFIRMED');
  if(aggregate&&own(value,'total'))need(minorValue(value.total)===number,'MONTHLY_TOTALS_CONTRADICTION');
  const count=aggregate?value.count??null:null;
  amounts[type]={minor:String(number),count:perType?typeCoverage(coverage[type],number,count):count};
 }
 return {amounts,totals,coverage};
}
function totalsOfRows(rows){
 const amounts=Object.fromEntries(reportTypes.map(t=>[t,{total:0n,count:0}]));
 for(const {item} of rows){
  const type=O.normalizeType(item.type),m=item.monetaryProjection,minor=integer(m?.equivalentMinor);
  need(amounts[type]&&m?.baseCurrency==='BRL'&&m.baseScale===2&&m.status==='confirmed'&&m.pendingReason===null&&typeof m.equivalentMinor==='string'&&minor!==null,'MONTHLY_ROW_TOTAL_UNCONFIRMED');
  amounts[type].total+=minor;amounts[type].count++;
 }
 return amounts;
}
const evidenceKey=(profile,item)=>JSON.stringify([profile,O.normalizeType(item.type),item.id,item.splitId??null]);
function resolveMonthlyRows(packet,queries){
 const details=O.collect({...packet,queries:[]}).details;
 const byKey=new Map();
 for(const [key,detail] of details){
  const [profile,type,id,month,splitId]=JSON.parse(key);
  const anchor=evidenceKey(profile,{type,id,splitId}),list=byKey.get(anchor)||[];
  list.push({key,month,due:O.calendarDue(detail.dueDate)});byKey.set(anchor,list);
 }
 const pendingDetails=[],keys=new Set(),normalized=[];
 for(const page of queries){
  const items=[];
  for(const item of page.items){
   need(typeof item.id==='string'&&item.id&&O.normalizeType(item.type),'MONTHLY_ROW_ID_UNCONFIRMED');
   let resolved=item;
   if(!own(item,'occurrenceMonth')||item.occurrenceMonth==null){
    const candidates=byKey.get(evidenceKey(packet.profileId,item))||[],due=O.calendarDue(item.dueDate);
    const compatible=due?candidates.filter(t=>t.due===due):candidates;
    if(compatible.length!==1){
     pendingDetails.push({id:item.id,type:item.type,reportedDate:item.date??null,hypothesisMonth:page.request.startDate.slice(0,7),
      reason:compatible.length>1?'MONTHLY_DETAIL_MONTH_AMBIGUOUS':'MONTHLY_DETAIL_MONTH_REQUIRED'});
     continue;
    }
    resolved={...item,occurrenceMonth:compatible[0].month};
   }
   const key=O.identityKey(packet.profileId,resolved);
   need(!keys.has(key),'MONTHLY_DUPLICATE_OCCURRENCE');keys.add(key);items.push(resolved);
  }
  normalized.push({request:page.request,payload:{structuredContent:{...page.body,data:{...page.data,items}}}});
 }
 return {pendingDetails,keys,normalized};
}

function monthlyCapture(packet){
 need(packet?.schema===O.SCHEMA&&packet.queries?.length===1,'MONTHLY_REPORT_REQUIRED');
 const q=packet.queries[0],request=q.request;
 need(q.tool==='run_report'&&request?.offset===0&&request.requestUpdateOpenFinance===false&&request.profileId===packet.profileId,'MONTHLY_REPORT_REQUIRED');
 const {startDate:from,endDate:to}=request;
 const args=R.request('run_report',request).arguments;
 need(same(args,request)&&from>='2026-10-01'&&from.endsWith('-01'),'MONTHLY_REQUEST_FILTERS_UNCONFIRMED');
 const nextMonth=new Date(from+'T00:00:00Z');nextMonth.setUTCMonth(nextMonth.getUTCMonth()+1);nextMonth.setUTCDate(0);
 need(to===nextMonth.toISOString().slice(0,10),'MONTHLY_WINDOW_REQUIRED');

 const pages=[],rows=[],known=new Set();let declared=null,offset=0,ended=false,stableTotals=null,effectiveDefaults=null;
 for(const page of q.pages){
  need(!ended&&page.request?.offset===offset&&same({...page.request,offset:0},request),'MONTHLY_PAGE_CURSOR_INVALID');
  const envelope={},body=O.readEnvelope(page.payload,envelope),d=body.data||body;
  const scope=[envelope.metadata,body.metadata,d,body];
  for(const value of scope){
   if(own(value,'profileId'))need(value.profileId===packet.profileId,'MONTHLY_PROFILE_MISMATCH');
   for(const key of ['bankRefreshMayBeRequested','requestUpdateOpenFinance'])if(own(value,key))need(value[key]===false,'MONTHLY_REFRESH_CONTRADICTION');
  }
  const filters=[body.querySummary,d.querySummary,d.filters,body.filters,body.metadata?.criteria,envelope.metadata?.criteria].filter(Boolean);
  const confirmed={},defaults={};
  const ref=(k,v)=>k==='dateReference'&&v==='vencimento'?'due':v;
  for(const f of filters)for(const [key,value] of Object.entries(f)){
   if(key==='limit'||key==='offset')continue;
   if(!own(request,key)){
    need(harmlessDefault(key,value)&&(!own(defaults,key)||same(defaults[key],value)),'MONTHLY_FILTER_CONTRADICTION');
    defaults[key]=value;continue;
   }
   need(same(ref(key,value),request[key]),'MONTHLY_FILTER_CONTRADICTION');
   confirmed[key]=ref(key,value);
  }
  if(effectiveDefaults!==null)need(same(defaults,effectiveDefaults),'MONTHLY_FILTERS_CHANGED');
  effectiveDefaults=defaults;
  for(const key of Object.keys(request).filter(k=>!['limit','offset','requestUpdateOpenFinance','profileId'].includes(k)))need(own(confirmed,key),'MONTHLY_FILTERS_NOT_REPORTED');
  const items=d.items??d.transactions,p=d.pagination??body.pagination;
  need(Array.isArray(items)&&items.length<=request.limit&&p&&typeof p.hasMore==='boolean'&&Number.isSafeInteger(p.totalCount)&&p.totalCount>=0&&p.totalCount<=100000,'MONTHLY_PAGINATION_REQUIRED');
  need((declared===null||p.totalCount===declared)&&(!own(p,'offset')||p.offset===offset),'MONTHLY_PAGE_TOTAL_CHANGED');
  declared=p.totalCount;
  const totals=pageTotals(body,d);
  if(stableTotals!==null)need(same(stableTotals,totals),'MONTHLY_TOTALS_CHANGED');
  stableTotals=totals;pages.push({request:page.request,body,data:d,items});
  for(const item of items){
   if(own(item,'profileId'))need(item.profileId===packet.profileId,'MONTHLY_PROFILE_MISMATCH');
   if(item.occurrenceMonth!=null){
    const key=O.identityKey(packet.profileId,item);
    need(!known.has(key),'MONTHLY_DUPLICATE_OCCURRENCE');known.add(key);
   }
   rows.push({item});
  }
  offset+=items.length;need(offset<=declared,'MONTHLY_PAGE_COUNT_MISMATCH');
  if(p.hasMore)need(items.length&&p.nextOffset===offset&&offset<declared,'MONTHLY_PAGE_CURSOR_INVALID');
  else {need(p.nextOffset==null&&offset===declared,'MONTHLY_PAGE_COUNT_MISMATCH');ended=true}
 }
 need(ended,'MONTHLY_MISSING_PAGE');
 for(const detail of packet.details||[])need(detail.request?.requestUpdateOpenFinance===false,'MONTHLY_DETAIL_NO_REFRESH_REQUIRED');
 const amounts=totalsOfRows(rows);
 for(const type of reportTypes){
  const expected=stableTotals.amounts[type],actual=amounts[type];
  need(actual.total===BigInt(expected.minor)&&(expected.count===null||actual.count===expected.count),'MONTHLY_AGGREGATE_MISMATCH');
 }
 const resolved=resolveMonthlyRows(packet,pages);
 return {window:{from,to,dateReference:'due'},keys:resolved.keys,receivedCount:rows.length,pageCount:q.pages.length,pendingDetails:resolved.pendingDetails,
  reportTotals:stableTotals,normalized:{...packet,queries:[{...q,pages:resolved.normalized}]}};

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
 const collected=monthlyCapture(packet),{window,keys,pageCount,receivedCount,normalized,pendingDetails,reportTotals}=collected,profileId=packet.profileId;
 if(pendingDetails.length)return {schema:'mcp-monthly-review-preview-v1',profileId,window,pagesReceived:pageCount,receivedCount,
  snapshot:false,complete:false,replacementAllowed:false,applyAllowed:false,findings:pendingDetails,pendingDetails,reportTotals,
  categoryReports:[],observed:[],absences:[],dateDifferences:[],totals:[],before:structuredClone(base),candidate:structuredClone(base)};
 const capture=O.collect(normalized);
 const original=base.data.transactions,manual=base.manual.transactions;
 const findings=[],dateDifferences=[],oldByKey=new Map(original.map(t=>[O.remoteKey(t),t]));
 for(const {item} of capture.rows){
  const key=O.identityKey(profileId,item),detail=capture.details.get(key),context=capture.detailContexts.get(key),due=detail&&O.calendarDue(detail.dueDate);
  const old=oldByKey.get(key);if(old&&due&&due!==old.dueDate)dateDifferences.push({id:old.id,from:old.dueDate,to:due});
  if(!due||due<window.from||due>window.to){findings.push({key,code:'MONTHLY_DUE_NOT_CONFIRMED'});continue}
  const evidence=O.projectionEvidence(detail,context,{profileId,transactionId:item.id,type:item.type,month:item.occurrenceMonth});
  if(!evidence.proposalAllowed||!evidence.coverage.some(c=>c.kindRecognized&&c.flagsConsistent))findings.push({key,code:'MONTHLY_MONEY_NOT_CONFIRMED'});
  else if(integer(item.monetaryProjection.equivalentMinor)!==integer(detail.monetaryProjection.equivalentMinor))findings.push({key,code:'MONTHLY_DETAIL_VALUE_MISMATCH'});
 }
 const reviewed=O.compare(original,normalized,{window,accountLinks,cardLinks,isProtected:t=>protectedRow(t)||isProtected?.(t),protectedRecords:manual});
 const observed=reviewed.passed&&!findings.length?reviewed.rows.filter(t=>keys.has(O.remoteKey(t))):[];
 const localIds=new Map();
 for(const t of original){const list=localIds.get(t.id)||[];list.push(t);localIds.set(t.id,list)}
 const absences=reviewed.notObserved.map(({id})=>{
  const list=localIds.get(id)||[],row=list[0];
  return {id,retained:true,reviewEligible:list.length===1&&!!O.remoteKey(row)&&!protectedRow(row)&&!isProtected?.(row),reason:'MONTHLY_ABSENCE_IS_NOT_DELETION'};
 });
 return {schema:'mcp-monthly-review-preview-v1',profileId,window,pagesReceived:pageCount,receivedCount,reportTotals,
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
