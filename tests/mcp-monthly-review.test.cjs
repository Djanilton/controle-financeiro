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
  const req={...q,offset:i},item={id:t.id,type:'expense',occurrenceMonth:d.month,description:'Synthetic '+i,dueDate:t.dueDate};
  const pagination={offset:i,limit:1,totalCount:6,hasMore:i<5,nextOffset:i<5?i+1:null};
  const {offset,limit,...filters}=req;
  pages.push({request:req,payload:{structuredContent:{metadata:{profileId:p.profileId},data:{items:[item],pagination,filters}}}});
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
