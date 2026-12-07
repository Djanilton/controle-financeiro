'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const M=require('../mcp-monthly-review'),R=require('../minhas-financas-readonly'),O=require('../minhas-financas-observations');
const D=require('./mcp-details-fixture.cjs'),F=require('./mcp-observations-fixture.cjs');

function capture(){
 const p=D.packet(),src=p.details[0],q=R.request('run_report',{profileId:p.profileId,startDate:'2026-10-01',endDate:'2026-10-31',limit:1}).arguments;
 const details=[],pages=[];
 for(let i=0;i<6;i++){
  const e=structuredClone(src),d=e.payload.structuredContent.data,t=d.transaction;
  delete e.payload.content;
  e.request.transactionId=t.id='synthetic-'+(i===1?0:i);
  if(i===1)e.request.month=d.month='2026-09';
  if(i===2)t.completed=true;
  delete t.card;
  t.dueDate=['2026-10-04','2026-10-05','2026-10-12','2026-10-13','2026-10-23','2026-10-31'][i];
  d.monetaryCoverage.kind='detail.transaction';
  details.push(e);
  const req={...q,offset:i},item={id:t.id,type:'expenses',occurrenceMonth:d.month,description:'Synthetic '+i,dueDate:t.dueDate,monetaryProjection:{...t.monetaryProjection}};
  const pagination={offset:i,limit:1,totalCount:6,hasMore:i<5,nextOffset:i<5?i+1:null};
  const {offset,limit,...filters}=req;
  pages.push({request:req,payload:{structuredContent:{metadata:{profileId:p.profileId},data:{items:[item],pagination,filters:{...filters,search:'',tagLogic:'OR',onlyCreatedMonth:true,distributeInstallments:false,groupBy:'none',orderBy:'dateDesc',groupLimit:100,groupOffset:0},totals:{expenses:{count:6,total:600},incomes:0,transfers:0},monetaryCoverage:{complete:true,hasEstimates:false,pendingNative:[],baseCurrency:'BRL',baseScale:2}}}}});
 }
 return {schema:O.SCHEMA,profileId:p.profileId,queries:[{tool:'run_report',request:q,pages}],details};
}
const base=()=>({schema:1,data:{transactions:[]},manual:{transactions:[{id:'synthetic-manual',description:'Manter'}]}});
const run=(p=capture(),b=base())=>M.preview(b,p,{accountLinks:F.accountLinks(p)});
test('seis páginas geram prévia isolada, sem confundir competência de ocorrência, vencimento ou cobertura',()=>{
 const p=capture(),b=base(),r=run(p,b);
 assert.equal(r.receivedCount,6);assert.equal(r.pagesReceived,6);
 assert.deepEqual(r.findings,[]);assert.equal(r.totals.length,6);
 assert.equal(r.totals.reduce((n,g)=>n+g.totalMinor,0),60000);
 for(const key of ['snapshot','complete','replacementAllowed','applyAllowed'])assert.equal(r[key],false);
 assert.deepEqual(r.candidate.manual,b.manual);
 assert.equal(b.data.transactions.length,0);
 const next=run(p,r.candidate);
 assert.deepEqual(next.candidate,r.candidate);
 assert.throws(()=>M.monthlyCapture({schema:'old',profileId:p.profileId}),/MONTHLY_REPORT_REQUIRED/);
});
test('total e contagem idênticos não salvam página duplicada, omitida ou com filtro alterado',()=>{
 for(const [change,error] of [
  [p=>p.queries[0].pages.pop(),/MISSING_PAGE/],
  [p=>delete p.queries[0].pages[1].payload.structuredContent.data.pagination,/PAGINATION/],
  [p=>p.queries[0].pages[2].payload.structuredContent.data.items[0]=structuredClone(p.queries[0].pages[1].payload.structuredContent.data.items[0]),/DUPLICATE_OCCURRENCE/],
  [p=>p.queries[0].pages[0].payload.structuredContent.data.filters.status='pending',/FILTER_CONTRADICTION/]
 ]){const p=capture();change(p);assert.throws(()=>run(p),error)}
});
test('datas nunca são deslocadas, valores estimados e rateios sem prova não geram proposta',()=>{
 for(const change of [
  t=>{t.dueDate=null;t.referenceDate='2026-10-04';t.originalDate='2026-10-04'},
  t=>{t.monetaryProjection.status='estimated'},
  t=>{t.dueDate='2026-11-01'},
  t=>{t.categorySplits=[{id:'fake-a',description:'A',amount:25},{id:'fake-b',description:'B',amount:75}]}
 ]){
  const p=capture(),b=base();change(p.details[0].payload.structuredContent.data.transaction);
  const r=run(p,b);assert.ok(r.findings.length);assert.deepEqual(r.candidate,b);
 }
});
test('ausência e mudança local são preservadas sem inferir retirada',()=>{
 const p=capture(),b=base(),completed=run(p,b).candidate.data.transactions[0];
 const absent={...completed,id:'absent',minhasFinancas:{...completed.minhasFinancas,remoteId:'not-returned'}};
 b.data.transactions.push(absent);
 const r=run(p,b);assert.ok(r.candidate.data.transactions.some(t=>t.id==='absent'));
 assert.deepEqual(r.absences.map(a=>a.id),['absent']);
 b.data.transactions.push({...completed,description:'Local edit'});
 const conflict=run(p,b);assert.ok(conflict.findings.some(x=>x.code==='LOCAL_RECORD_PROTECTED'));
 assert.deepEqual(conflict.candidate,b);
});

test('decisão explícita vincula ausências exatas à captura, cópia, janela, perfil e ETag sem removê-las',async()=>{
 const p=capture(),b=base(),row=run(p,b).candidate.data.transactions[0];
 const preserved={...row,id:'for-review',description:'Outra compra',dueDate:'2026-10-20',minhasFinancas:{...row.minhasFinancas,remoteId:'for-review'}};
 delete preserved.minhasFinancas.observationVersion;
 b.data.transactions.push(preserved);
 const args={ids:['for-review'],etag:'synthetic-etag',confirmRisk:true},opts={accountLinks:F.accountLinks(p)};
 const evidence=await M.prepareRetirementReview(b,p,opts,args);
 assert.equal(evidence.applyAllowed,false);assert.match(evidence.baseHash,/^[a-f0-9]{64}$/);
 assert.deepEqual(evidence,await M.prepareRetirementReview(b,p,opts,args));
 await assert.rejects(M.prepareRetirementReview(b,p,opts,{...args,confirmRisk:false}),/REVIEW_REQUIRED/);
 assert.notEqual((await M.prepareRetirementReview(b,p,opts,{...args,etag:'stale'})).scopeHash,evidence.scopeHash);
 b.data.transactions[0].manualOverride=true;
 await assert.rejects(M.prepareRetirementReview(b,p,opts,args),/NOT_ELIGIBLE/);
 assert.equal(b.data.transactions[0].id,'for-review');
});

test('linha compacta sem mês gera evidência pendente e só aceita o mês confirmado pelo detalhe',()=>{
 const p=capture(),b=base(),item=p.queries[0].pages[1].payload.structuredContent.data.items[0];
 delete item.occurrenceMonth;item.date=item.dueDate;
 const r=run(p,b);
 assert.equal(r.receivedCount,6);assert.deepEqual(r.findings,[]);
 const restored=r.candidate.data.transactions.find(t=>t.minhasFinancas.occurrenceMonth==='2026-09');
 assert.ok(restored);assert.equal(restored.dueDate,'2026-10-05');assert.ok(!Object.hasOwn(item,'occurrenceMonth'));
 p.details.splice(1,1);
 const pending=run(p,b);assert.deepEqual(pending.candidate,b);
 assert.equal(pending.pendingDetails[0].hypothesisMonth,'2026-10');
 assert.equal(pending.pendingDetails[0].reason,'MONTHLY_DETAIL_MONTH_REQUIRED');
});
test('mês de detalhe ambíguo não pode ser decidido pela data genérica da linha',()=>{
 const p=capture(),b=base(),item=p.queries[0].pages[1].payload.structuredContent.data.items[0];
 delete item.occurrenceMonth;item.date=item.dueDate;delete item.dueDate;
 const result=run(p,b);
 assert.equal(result.pendingDetails[0].reason,'MONTHLY_DETAIL_MONTH_AMBIGUOUS');
 assert.deepEqual(result.candidate,b);
});
test('recusa filtros restritivos, valores não definitivos e totais ausentes ou móveis',()=>{
 for(const [change,code] of [
  [d=>d.filters.search='term',/FILTER_CONTRADICTION/],
  [d=>d.filters.accountIds=['restricted'],/FILTER_CONTRADICTION/],
  [d=>d.filters.unverifiedFlag=false,/FILTER_CONTRADICTION/],
  [d=>d.filters.orderBy='dateAsc',/FILTERS_CHANGED/],
  [d=>delete d.totals,/TOTALS_MISSING/],
  [d=>d.totals.expenses.total=601,/TOTALS_CHANGED/],
  [d=>d.monetaryCoverage.hasEstimates=true,/COVERAGE_UNCONFIRMED/],
  [d=>d.items[0].monetaryProjection.equivalentMinor='9999',/AGGREGATE_MISMATCH/]
 ]){
  const p=capture();change(p.queries[0].pages[2].payload.structuredContent.data);
  assert.throws(()=>run(p),code);
 }
 const p=capture(),d=p.details[3].payload.structuredContent.data;
 d.monetaryCoverage.finalMinor=d.transaction.monetaryProjection.equivalentMinor='9999';
 assert.ok(run(p).findings.some(x=>x.code==='MONTHLY_DETAIL_VALUE_MISMATCH'));
});

test('rateio sem prova individual não soma o pai novamente nem libera a candidata',()=>{
 const p=capture(),b=base(),item=p.queries[0].pages[0].payload.structuredContent.data.items[0];
 item.categoriesCount=2;
 p.details[0].payload.structuredContent.data.transaction.categorySplits=[
  {id:'synthetic-split-a',description:'Sintético A',amount:40},
  {id:'synthetic-split-b',description:'Sintético B',amount:60}
 ];
 const r=run(p,b);
 assert.equal(r.reportTotals.amounts.expenses.minor,'60000');
 assert.equal(r.reportTotals.amounts.expenses.count,6);
 assert.ok(r.findings.some(f=>f.code==='SPLIT_MAPPING_REQUIRES_REVIEW'));
 assert.deepEqual(r.candidate,b);assert.equal(r.applyAllowed,false);
});

function typedCoverage(){
 const p=capture();
 const value=(n,count)=>({complete:true,hasEstimates:false,pendingNative:[],baseCurrency:'BRL',baseScale:2,
  confirmedMinor:n,estimatedMinor:'0',confirmedCount:count,estimatedCount:0,pendingCount:0,knownMinor:n,projectedMinor:n,finalMinor:n});
 for(const page of p.queries[0].pages){
  page.payload.structuredContent.data.monetaryCoverage={expenses:value('60000',6),incomes:value('0',0),transfers:value('0',0)};
 }
 return p;
}
test('cobertura por tipo confirma valores, quantidades e tipos vazios sem autorizar substituição',()=>{
 const p=typedCoverage(),r=run(p),flat=run();
 assert.deepEqual(r.candidate,flat.candidate);assert.deepEqual(r.findings,[]);
 assert.deepEqual(r.reportTotals.amounts,{expenses:{minor:'60000',count:6},incomes:{minor:'0',count:0},transfers:{minor:'0',count:0}});
 for(const field of ['snapshot','complete','replacementAllowed','applyAllowed'])assert.equal(r[field],false);
});
test('cobertura por tipo ausente, incompleta, contraditória ou alterada entre páginas bloqueia a prévia',()=>{
 for(const [mutate,error] of [
  [c=>delete c.transfers,/COVERAGE_MISSING_TYPE/],
  [c=>delete c.incomes.finalMinor,/COVERAGE_UNCONFIRMED/],
  [c=>c.transfers.confirmedMinor='1',/COVERAGE_CONTRADICTION/],
  [c=>c.expenses.finalMinor='60001',/COVERAGE_CONTRADICTION/],
  [c=>c.expenses.confirmedCount=5,/COVERAGE_CONTRADICTION/],
  [c=>c.expenses.estimatedMinor='1',/COVERAGE_UNCONFIRMED/],
  [c=>c.incomes.pendingCount=1,/COVERAGE_UNCONFIRMED/],
  [c=>c.incomes.pendingNative=[{}],/COVERAGE_UNCONFIRMED/],
  [c=>c.incomes.complete=false,/COVERAGE_UNCONFIRMED/],
  [c=>c.expenses.hasEstimates=true,/COVERAGE_UNCONFIRMED/],
  [c=>c.transfers.baseCurrency='USD',/COVERAGE_UNCONFIRMED/],
  [c=>c.transfers.baseScale=3,/COVERAGE_UNCONFIRMED/],
  [c=>c.incomes.confirmedCount=1,/TOTALS_CHANGED/]
 ]){
  const p=typedCoverage();mutate(p.queries[0].pages[3].payload.structuredContent.data.monetaryCoverage);
  assert.throws(()=>run(p),error);
 }
});
test('contagens na cobertura por tipo são verificadas mesmo quando totals traz escalar',()=>{
 const p=typedCoverage();
 for(const page of p.queries[0].pages)page.payload.structuredContent.data.monetaryCoverage.incomes.confirmedCount=1;
 assert.throws(()=>run(p),/AGGREGATE_MISMATCH/);
 const revised=typedCoverage();
 for(const page of revised.queries[0].pages)page.payload.structuredContent.data.items[0].monetaryProjection.equivalentMinor='9999';
 assert.throws(()=>run(revised),/AGGREGATE_MISMATCH/);
});
