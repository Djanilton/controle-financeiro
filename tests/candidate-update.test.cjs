const {normalizedFixture,controls}=require('./mcp-contract-fixture.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),C=require('../candidate-update.js'),Core=require('../app-core.js');
const base=()=>({schema:1,data:{transactions:[{id:'historic',date:'2020-01-01',dueDate:'2020-01-01',description:'Histórico',amount:3,source:'Planilha'}],sources:[{name:'Original'}],initialBalances:[{account:'Conta',amount:100}],payroll:{private:true},constructionSnapshot:{meta:{id:'preserve'}},auxiliary:[{kind:'FGTS'}],investments:[{id:'inv'}],loans:[{id:'loan'}]},manual:{transactions:[{id:'manual',date:'2028-01-01',dueDate:'2028-01-01',description:'Privado',amount:1}],pluginOutbox:[{id:'intent'}]},privateField:{keep:true}});
function files(){return Object.entries(C.FILES).map(([name,kind],i)=>({name,independentControl:true,transactions:[Core.transaction({'Descrição':'Teste '+i,'Vencimento':'2026-10-10','Valor':10+i,'Conta':'Conta','Conta Origem':'Conta','Conta Destino':kind==='Transferência'?'Outra':'','Situação':'Pendente'},kind,0)],expectedCount:1,expectedTotalMinor:(10+i)*100}))}
const coverage=()=>({complete:true,dateReference:'due',profileId:'test',from:'2026-10-01',to:'2044-12-31',types:['Despesa','Receita','Transferência']});
const options=extra=>({asOf:'2026-10-25',coverage:coverage(),...extra,pluginControl:extra?.packet?controls(extra.packet):undefined});
function rawPacket(){return {schema:'minhas-financas-report-v1',profileId:'test',currency:'BRL',complete:true,dateReference:'due',from:'2026-10-01',to:'2027-09-30',generatedAt:'2026-10-25T00:00:00Z',replacementCoverage:{complete:true,dateReference:'due',profileId:'test',from:'2026-10-01',to:'2027-09-30',status:'all',unfiltered:true,types:['expenses','incomes','transfers']},pages:[{pagination:{offset:0,limit:100,totalCount:1,included:true,hasMore:false}}],detailsComplete:true,details:[{profile:{id:'test'},month:'2026-10',transaction:{id:'r1',amount:10,dueDate:'2026-10-10'}}],totals:{expenses:{count:1,total:10},incomes:{count:0,total:0},transfers:{count:0,total:0}},items:[{id:'r1',type:'expenses',description:'Teste 0',presentationAmount:10,date:'2026-10-10',status:'pending',account:{description:'Conta'}}]}}
function packet(){return normalizedFixture(rawPacket())}
test('carga completa isolada preserva módulos e pode ser desfeita',()=>{const b=base(),original=structuredClone(b),r=C.preview(b,options({excel:files()}));assert.equal(r.passed,true);assert.equal(r.candidate.data.transactions.length,4);assert.deepEqual(b,original);assert.deepEqual(C.undo(r),original);assert.deepEqual(r.candidate.manual,b.manual);for(const k of ['sources','initialBalances','payroll','constructionSnapshot','auxiliary','investments','loans'])assert.deepEqual(r.candidate.data[k],b.data[k])});
test('substituição mensal remove só origem gerenciada dentro do vencimento',()=>{const a=C.preview(base(),options({excel:files()})).candidate;const oct=a.data.transactions[1];a.data.transactions.push({...oct,id:'outside',dueDate:'2026-11-01',date:'2026-10-10'});const f=files();f[0].transactions=[];f[0].expectedCount=0;f[0].expectedTotalMinor=0;const r=C.preview(a,options({excel:f,period:{from:'2026-10-01',to:'2026-10-31'}}));assert.equal(r.passed,true);assert.ok(!r.candidate.data.transactions.some(t=>t.id===oct.id));assert.ok(r.candidate.data.transactions.some(t=>t.id==='outside'));assert.equal(r.summary.removed,3);assert.equal(r.summary.included,2)});
test('histórico, origem desconhecida, manual e projeções não são removidos',()=>{const b=base();b.data.transactions.push({id:'unknown',dueDate:'2026-10-15',date:'2026-10-15',description:'Privado',amount:4,source:'Outra'}, {id:'other-profile',dueDate:'2026-10-20',description:'Outro perfil',amount:6,kind:'Despesa',source:Object.keys(C.FILES)[0],candidateImport:{source:'excel',profileId:'other'}},{id:'projection',dueDate:'2026-10-15',description:'Projeção',amount:5,isProjection:true});const r=C.preview(b,options({excel:files()}));assert.equal(r.passed,true);for(const id of ['historic','unknown','projection','other-profile'])assert.ok(r.candidate.data.transactions.some(t=>t.id===id));assert.deepEqual(r.candidate.manual,b.manual)});
test('fonte sem vencimento é rejeitada, sem fallback para pagamento',()=>{const f=files();delete f[0].transactions[0].dueDate;assert.throws(()=>C.preview(base(),options({excel:f})),/vencimento/)});
test('páginas, escopo, perfil, tipos e totais incompletos impedem substituição',()=>{for(const mutate of [p=>p.pages[0].pagination.hasMore=true,p=>delete p.replacementCoverage,p=>p.replacementCoverage.types=['expenses'],p=>p.replacementCoverage.profileId='other',p=>p.replacementCoverage.status='pending',p=>p.totals.expenses.total=11]){const p=packet();mutate(p);assert.throws(()=>C.preview(base(),options({packet:p})))}const f=files();f[0].expectedTotalMinor=0;assert.throws(()=>C.preview(base(),options({excel:f})));assert.throws(()=>C.preview(base(),options({excel:files(),coverage:{...coverage(),complete:false}})))});
test('Excel e MCP não são misturados nem substituem por flags',()=>{assert.throws(()=>C.preview(base(),options({packet:packet()})),/OBSERVATION_CAPTURE_REQUIRED/);assert.throws(()=>C.preview(base(),options({excel:files(),packet:packet()})),/misture/)});
test('pacote legado vazio não autoriza remoção MCP',()=>{assert.throws(()=>C.preview(base(),options({packet:packet()})),/OBSERVATION_CAPTURE_REQUIRED/);assert.throws(()=>C.preview(base(),options({excel:files(),packet:packet()})),/misture/)});
test('mesma operação com IDs diferentes não é unida a protegido',()=>{const b=base(),f=files();b.manual.transactions.push({...f[0].transactions[0],id:'private'});const r=C.preview(b,options({excel:f}));assert.equal(r.passed,false);assert.deepEqual(r.candidate.data.transactions,b.data.transactions)});
test('multiplicidade documentada é preservada com IDs estáveis e sem dupla contagem',()=>{
 const f=files();f[0].transactions.push({...f[0].transactions[0],id:'another-observed-row'});f[0].expectedCount=2;f[0].expectedTotalMinor=2000;
 const first=C.preview(base(),options({excel:f}));assert.equal(first.passed,true);
 const expenses=first.candidate.data.transactions.filter(t=>t.kind==='Despesa');
 assert.equal(expenses.length,2);assert.equal(new Set(expenses.map(t=>t.id)).size,2);
 assert.deepEqual(C.preview(first.candidate,options({excel:f})).candidate,first.candidate);
});
test('até 2044 e período fora da cobertura não pode substituir',()=>{const f=files();f[1].transactions[0].dueDate='2044-12-01';f[1].transactions[0].date='2044-12-01';assert.ok(C.preview(base(),options({excel:f,period:{from:'2026-10-01',to:'2044-12-31'}})).candidate.data.transactions.some(t=>t.dueDate==='2044-12-01'));assert.throws(()=>C.preview(base(),options({excel:f,period:{from:'2026-09-01',to:'2026-10-31'}})));assert.throws(()=>C.preview(base(),options({packet:packet(),asOf:'2026-11-01'})))});
test('Planilha genérica exige opção explícita de gestão',()=>{const b=base(),t={...files()[0].transactions[0],id:'legacy',source:'Planilha'};b.data.transactions.push(t);assert.equal(C.preview(b,options({excel:files()})).passed,false);assert.equal(C.preview(b,options({excel:files(),includeLegacyPlanilha:true})).passed,true)});
test('pacote legado não estabelece precedência de substituição MCP',()=>{assert.throws(()=>C.preview(base(),options({packet:packet()})),/OBSERVATION_CAPTURE_REQUIRED/);assert.throws(()=>C.preview(base(),options({excel:files(),packet:packet()})),/misture/)});
test('controles independentes de arquivo inteiro são distintos dos controles opcionais da janela',()=>{const excel=files();for(const f of excel){f.transactions.push({...structuredClone(f.transactions[0]),id:'outside-'+f.name,dueDate:'2027-01-10',date:'2027-01-10'});f.expectedCount=2;f.expectedTotalMinor*=2;f.windowControl={from:'2026-10-01',to:'2026-10-31',expectedCount:1,expectedTotalMinor:f.expectedTotalMinor/2}}const opts=options({excel,period:{from:'2026-10-01',to:'2026-10-31'}});assert.equal(C.preview(base(),opts).passed,true);excel[0].windowControl.expectedCount=2;assert.throws(()=>C.preview(base(),opts),/janela/);excel[0].windowControl.expectedCount=1;excel[0].expectedCount=1;assert.throws(()=>C.preview(base(),opts),/Contagens/)});

test('renovação de conjunto aceita mudança e retirada no perfil gerenciado, preservando vínculo e transferência efetivada',()=>{
 const f=files(),b=base(),old={...f[2].transactions[0],id:'linked-local',source:'Planilha',status:'Efetivada',paymentDate:'2026-09-29',extra:{preserve:true},minhasFinancas:{profileId:'test',remoteId:'opaque-transfer',occurrenceMonth:'2026-10',observationVersion:'synthetic'}};
 require('../minhas-financas-core.js').rebaseImportFingerprint(old);
 const removed={...f[0].transactions[0],id:'absent',source:'Planilha',description:'Ausência documentada'};
 const edited={...old,id:'local-edit',description:'Edição local',minhasFinancas:undefined,manualOverride:true};
 const outside={...removed,id:'outside',dueDate:'2026-09-30',paymentDate:'2026-10-10'};
 const undated={...removed,id:'undated',dueDate:'',date:'2026-10-10'};
 const other={...removed,id:'other',candidateImport:{dataset:'different'}};
 b.data.transactions.push(old,removed,edited,outside,undated,other);
 b.data.transactionImports={'Transferência':{cutoff:'2026-10-01',transactions:[old]},Despesa:{cutoff:'2026-10-01',transactions:[removed]}};
 Object.assign(f[2].transactions[0],{status:'Não informado',paymentDate:'',effectiveDateKnown:false,amount:18,cashAmount:18});
 f[2].expectedTotalMinor=1800;
 const opts=options({excel:f,includeLegacyPlanilha:true,period:{from:'2026-10-01',to:'2044-12-31'}}),r=C.preview(b,opts);
 assert.equal(r.passed,true);
 assert.deepEqual(r.possibleDeletions.map(x=>x.id),['absent']);
 const next=r.candidate.data.transactions.find(t=>t.id==='linked-local');
 assert.equal(next.minhasFinancas.remoteId,'opaque-transfer');assert.equal(next.paymentDate,'2026-09-29');assert.equal(next.status,'Efetivada');
 assert.deepEqual(next.extra,{preserve:true});
 assert.deepEqual(r.candidate.data.transactionImports['Transferência'].transactions,[next]);
 assert.ok(!r.candidate.data.transactionImports.Despesa.transactions.some(t=>t.id==='absent'));
 assert.deepEqual(r.candidate.data.transactions.filter(t=>['local-edit','outside','undated','other'].includes(t.id)),[edited,outside,undated,other]);
 assert.deepEqual(C.preview(r.candidate,opts).candidate,r.candidate);
 const ambiguous=structuredClone(b);ambiguous.data.transactions.push({...old,id:'other-link',minhasFinancas:{profileId:'test',remoteId:'another',occurrenceMonth:'2026-10'}});
 const conflict=C.preview(ambiguous,opts);
 assert.equal(conflict.passed,false);assert.deepEqual(conflict.candidate,ambiguous);
});

test('equivalências de recorrência são específicas do tipo e não alteram o texto da fonte',()=>{
 for(const [kind,legacy,current,same] of [
  ['Receita','M','Fixa mensal',true],['Transferência','Mensal','Fixa',true],['Despesa','F','Fixa mensal',true],
  ['Despesa','M','Parcelada',true],['Despesa','M','Fixa',false],['Receita','P','Mensal',false]
 ]){
  const f=files(),row=f.find(file=>file.transactions[0].kind===kind).transactions[0];
  const b=base(),old={...row,id:'legacy-opaque',source:'Planilha',recurrence:legacy,minhasFinancas:{profileId:'test',remoteId:'proof',occurrenceMonth:'2026-10'}};
  b.data.transactions.push(old);row.recurrence=current;
  const r=C.preview(b,options({excel:f,includeLegacyPlanilha:true}));
  assert.equal(r.passed,same);
  if(same){
   const linked=r.candidate.data.transactions.find(t=>t.id===old.id);
   assert.equal(linked.recurrence,current);assert.equal(linked.minhasFinancas.remoteId,'proof');
  }else assert.deepEqual(r.candidate,b);
 }
});

function adjustedFixture(){
 const excel=files(),row=excel[2].transactions[0],b=base();
 Object.assign(row,{dueDate:'2026-11-02',date:'2026-11-02',status:'Não informado',paymentDate:'',recurrence:'Fixa mensal'});
 const old={...row,id:'local-transfer',source:'Planilha',dueDate:'2026-10-31',date:'2026-10-31',recurrence:'M',notes:'Preservar local',
  minhasFinancas:{profileId:'test',remoteId:'opaque-rec',occurrenceMonth:'2026-10',accountId:'origin',destinationAccountId:'destination'}};
 b.data.transactions.push(old);
 b.data.transactionImports={'Transferência':{transactions:[old],cutoff:'2026-10-01'}};
 const request={profileId:'test',transactionId:'opaque-rec',type:'transferencia',month:'2026-10',requestUpdateOpenFinance:false};
 const transaction={id:request.transactionId,profileId:'test',dueDate:'2026-10-31 00:00:00',originalDate:'2026-10-31',referenceDate:'2026-10-15',
  effectiveDate:'2026-10-30 12:30:00',completed:true,originAccount:{id:'origin'},destinationAccount:{id:'destination'},consideredInStatistics:false,
  monetaryProjection:{baseCurrency:'BRL',baseScale:2,status:'confirmed',pendingReason:null,equivalentMinor:'1200'}};
 const detail={tool:'get_transaction_details',request,payload:{structuredContent:{data:{type:'transfer',month:'2026-10',profile:{id:'test'},transaction}}}};
 const opts=options({excel,includeLegacyPlanilha:true,baseEtag:'synthetic-etag',period:{from:'2026-10-01',to:'2026-11-30'}});
 return {b,row,detail,opts};
}
test('prova privada preserva identidade, data original, efetivação e conta de uma transferência sem duplicar a virada do mês',async()=>{
 const {b,detail,opts}=adjustedFixture();
 const review=await C.previewReviewed(b,opts);
 assert.equal(review.passed,false);assert.equal(review.associationReview.find(x=>x.state==='ambiguo').candidates[0].dueDate,'2026-11-02');
 const decisions={schema:'candidate-excel-decisions-v1',binding:review.evidenceBinding,acceptLostLinks:[],
  associations:[{oldId:'local-transfer',sourceRef:{file:opts.excel[2].name,rowIndex:0},detail}]};
 const resolved=await C.previewReviewed(b,{...opts,decisions}),next=resolved.candidate.data.transactions.find(t=>t.id==='local-transfer');
 assert.equal(resolved.passed,true);assert.equal(resolved.possibleDeletions.length,0);assert.equal(next.dueDate,'2026-11-02');
 assert.equal(next.candidateImport.dueEvidence.mcp,'2026-10-31');assert.equal(next.candidateImport.dueEvidence.referenceDate,'2026-10-15');
 assert.equal(next.paymentDate,'2026-10-30');assert.equal(next.status,'Efetivada');
 assert.equal(next.consideredInStatistics,false);assert.equal(next.notes,'Preservar local');
 assert.ok(!Object.hasOwn(next,'includedInTotals'));assert.equal(next.minhasFinancas.occurrenceMonth,'2026-10');
 assert.deepEqual(resolved.candidate.data.transactionImports['Transferência'].transactions,[next]);
 assert.ok(resolved.dailyImpact.some(r=>r.basis==='efetivação'&&r.day==='2026-10-30'&&r.afterCount===1));
 assert.deepEqual(C.preview(resolved.candidate,opts).candidate,resolved.candidate);
 await assert.rejects(C.previewReviewed(b,{...opts,baseEtag:'changed',decisions}),/ETag/);
 const altered=structuredClone(decisions);altered.associations[0].detail.payload.structuredContent.data.transaction.destinationAccount.id='wrong';
 await assert.rejects(C.previewReviewed(b,{...opts,decisions:altered}),/Conta/);
 const boundary=await C.previewReviewed(b,{...opts,period:{from:'2026-11-01',to:'2026-11-30'}});
 assert.equal(boundary.passed,false);assert.match(boundary.conflicts[0].reason,/borda/);
 assert.deepEqual(boundary.candidate,b);
});

test('perda patrimonial sinalizada permanece fora do consumo e retirada recorrente é restrita à ocorrência',async()=>{
 const b=base(),excel=files(),expense=excel[0].transactions[0],income=excel[1].transactions[0];
 expense.amount=10;expense.cashAmount=-10;excel[0].expectedTotalMinor=-1000;
 const old={...expense,id:'local-loss',source:'Planilha',minhasFinancas:{profileId:'test',remoteId:'loss',occurrenceMonth:'2026-10',accountId:'portfolio'}};
 const occurrence={...income,id:'income-oct',source:'Planilha',recurrence:'Fixa',minhasFinancas:{profileId:'test',remoteId:'series-opaque',occurrenceMonth:'2026-10',originId:'origin'}};
 const next={...occurrence,id:'income-nov',date:'2026-11-10',dueDate:'2026-11-10',minhasFinancas:{...occurrence.minhasFinancas,occurrenceMonth:'2026-11'}};
 b.data.transactions.push(old,occurrence,next);
 excel[1].transactions=[];excel[1].expectedCount=0;excel[1].expectedTotalMinor=0;
 const opts=options({excel,includeLegacyPlanilha:true,baseEtag:'local',period:{from:'2026-10-01',to:'2026-10-31'}});
 const detail={tool:'get_transaction_details',request:{profileId:'test',transactionId:'loss',type:'despesa',month:'2026-10',requestUpdateOpenFinance:false},
  payload:{structuredContent:{data:{type:'expense',month:'2026-10',profile:{id:'test'},transaction:{id:'loss',profileId:'test',dueDate:expense.dueDate,
   account:{id:'portfolio'},includedInTotals:false,consideredInStatistics:false,monetaryProjection:{baseCurrency:'BRL',baseScale:2,status:'confirmed',pendingReason:null,equivalentMinor:'-1000'}}}}}};
 const binding=(await C.previewReviewed(b,opts)).evidenceBinding;
 const r=await C.previewReviewed(b,{...opts,decisions:{schema:'candidate-excel-decisions-v1',binding,acceptLostLinks:[],associations:[{oldId:'local-loss',sourceRef:{file:excel[0].name,rowIndex:0},detail}]}});
 assert.ok(r.passed);assert.deepEqual(r.possibleDeletions.map(x=>x.id),['income-oct']);assert.ok(r.possibleDeletions[0].remoteIdentity);
 const loss=r.candidate.data.transactions.find(t=>t.id==='local-loss');
 assert.equal(loss.cashAmount,-10);assert.equal(loss.includedInTotals,false);assert.equal(loss.consideredInStatistics,false);
 assert.ok(!('monthlySavings' in loss));assert.deepEqual(r.candidate.data.transactions.find(t=>t.id==='income-nov'),next);
 assert.deepEqual(C.preview(r.candidate,opts).candidate,r.candidate);
});

test('perda revisada de vínculo é distinguida de retirada sem similar e não autoriza associação aproximada',async()=>{
 const {b,opts}=adjustedFixture(),unresolved=await C.previewReviewed(b,opts);
 const decisions={schema:'candidate-excel-decisions-v1',binding:unresolved.evidenceBinding,associations:[],acceptLostLinks:['local-transfer']};
 const r=await C.previewReviewed(b,{...opts,decisions});
 assert.equal(r.passed,true);
 const transfer=r.candidate.data.transactions.find(t=>t.kind==='Transferência');
 assert.notEqual(transfer.id,'local-transfer');assert.equal(transfer.minhasFinancas,undefined);
 assert.match(r.possibleDeletions.find(x=>x.id==='local-transfer').reason,/ID novo/);
 assert.equal(r.linkTotals.find(x=>x.state==='perdido').count,1);
 assert.deepEqual(C.preview(r.candidate,opts).candidate,r.candidate);
});

test('sufixo comprovado de parcela só altera a comparação, preservando multiplicidade e vencimento',()=>{
 for(const [recurrence,installments,description,matched] of [
  ['Parcelada','2/5','Compra 02/05',true],['Parcelada','2/5','Compra 3/5',false],
  ['Parcelada','','Compra 2/5',false],['Fixa','2/5','Compra 2/5',false],['Parcelada','2/5','Compra item2/5',false]
 ]){
  const b=base(),excel=files(),row=excel[0].transactions[0];
  Object.assign(row,{description,recurrence,installments,sourceFields:{Descrição:description}});
  const old={...row,id:'old-installment',description:'Compra',notes:'Nota original',source:excel[0].name,
   minhasFinancas:{profileId:'test',remoteId:'installment',occurrenceMonth:'2026-10'}};
  b.data.transactions.push(old);
  const r=C.preview(b,options({excel}));
  if(matched){
   const next=r.candidate.data.transactions.find(x=>x.id===old.id);
   assert.equal(next.description,description);assert.equal(next.sourceFields.Descrição,description);assert.equal(next.notes,old.notes);
   const duplicate={...row,id:'second'};excel[0].transactions.push(duplicate);excel[0].expectedCount=2;excel[0].expectedTotalMinor=2000;
   assert.equal(C.preview(b,options({excel})).passed,false);
   excel[0].transactions.pop();excel[0].expectedCount=1;excel[0].expectedTotalMinor=1000;
  }else assert.equal(r.candidate.data.transactions.filter(x=>x.source===excel[0].name).some(x=>x.id===old.id),false);
  row.dueDate='2026-10-13';
  const shifted=C.preview(b,options({excel}));
  if(matched){assert.equal(shifted.passed,false);assert.equal(shifted.associationReview[0].candidates[0].dueDate,'2026-10-13')}
 }
});
function batchDetail(type,id,row,fields={}){
 const money=n=>({baseCurrency:'BRL',baseScale:2,status:'confirmed',equivalentMinor:String(n),pendingReason:null});
 const transaction={id,profileId:'test',description:row.description,dueDate:row.dueDate,account:{id:'account'},
  monetaryProjection:money(Math.round((row.cashAmount??row.amount)*100)),...fields};
 return {tool:'get_transaction_details',request:{profileId:'test',type,transactionId:id,month:'2026-10',requestUpdateOpenFinance:false},
  payload:{structuredContent:{data:{type,month:'2026-10',profile:{id:'test'},transaction}}}};
}
const captureFor=details=>({schema:'minhas-financas-observations-v1',profileId:'test',queries:[],details});
const localLink=(remoteId,localName)=>({profileId:'test',remoteId,localName});
test('lote offline preserva parcela, transferência antiga e legitima retirada sem correspondente',async()=>{
 const {b,row,detail,opts}=adjustedFixture(),excel=opts.excel,expense=excel[0].transactions[0];
 Object.assign(expense,{description:'Compra sintética 2/5',recurrence:'Parcelada',installments:'2/5'});
 const previous={...expense,id:'existing-installment',description:'Compra sintética',source:excel[0].name,
  minhasFinancas:{profileId:'test',remoteId:'part-old',occurrenceMonth:'2026-10',accountId:'origin',originId:'series'}};
 b.data.transactions.push(previous,{...previous,id:'removed',description:'Fora da nova fonte',minhasFinancas:{...previous.minhasFinancas,remoteId:'removed'}});
 Object.assign(detail.payload.structuredContent.data.transaction,{description:row.description,recurrence:'M'});
 const installment=batchDetail('expense','part-old',expense,{description:previous.description,account:{id:'origin'},recurrence:'M',originId:'series',installmentNumber:2,installmentsCount:5});
 const unsupportedShift=await C.previewReviewed(b,{...opts,decisions:captureFor([detail,installment])});
 assert.equal(unsupportedShift.passed,false);assert.deepEqual(unsupportedShift.candidate,b);
 assert.ok(unsupportedShift.associationBatch.some(x=>x.code==='EXCEL_MATCH_UNCONFIRMED'));
 row.sourceFields={Vencimento_Ori:'31/10/2026'};
 const result=await C.previewReviewed(b,{...opts,decisions:captureFor([detail,installment])});
 assert.equal(result.passed,true);assert.equal(result.preparedDecisions.associations.length,2);assert.deepEqual(result.preparedDecisions.acceptLostLinks,[]);
 assert.deepEqual(result.associationBatch,[]);assert.deepEqual(result.possibleDeletions.map(x=>x.id),['removed']);
 const transfer=result.candidate.data.transactions.find(x=>x.id==='local-transfer');
 assert.equal(transfer.paymentDate,'2026-10-30');assert.equal(transfer.status,'Efetivada');assert.equal(transfer.dueDate,'2026-11-02');
 assert.equal(result.candidate.data.transactions.find(x=>x.id===previous.id).description,expense.description);
 assert.deepEqual((await C.previewReviewed(b,{...opts,decisions:result.preparedDecisions})).candidate,result.candidate);
 await assert.rejects(C.previewReviewed(b,{...opts,baseEtag:'different',decisions:result.preparedDecisions}),/ETag/);
 const rejected=await C.previewReviewed(b,{...opts,decisions:captureFor([detail,detail,installment])});
 assert.equal(rejected.passed,false);assert.ok(rejected.associationBatch.some(x=>x.code==='BATCH_ASSOCIATION_CONFLICT'));assert.deepEqual(rejected.candidate,b);
});
test('lote enriquece transferência nova e perda patrimonial nova sem acrescentar linhas ou pressupor flags',async()=>{
 const b=base(),excel=files(),expense=excel[0].transactions[0],transfer=excel[2].transactions[0];
 Object.assign(expense,{amount:10,cashAmount:-10});excel[0].expectedTotalMinor=-1000;
 Object.assign(transfer,{status:'Não informado',paymentDate:'',dueDate:'2026-10-31',sourceFields:{Vencimento_Ori:(Date.UTC(2026,9,30)-Date.UTC(1899,11,30))/86400000}});
 const details=[batchDetail('expense','new-loss',expense,{includedInTotals:false,consideredInStatistics:false,monthlySavings:null}),
  batchDetail('transfer','new-transfer',transfer,{originAccount:{id:'account'},destinationAccount:{id:'other'},
   dueDate:'2026-10-30 00:00:00',completed:true,effectiveDate:'2026-10-25 13:00:00'})];
 const opts=options({excel,decisions:captureFor(details),baseEtag:'etag',accountLinks:[localLink('account','Conta'),localLink('other','Outra')]});
 const result=await C.previewReviewed(b,opts);
 assert.equal(result.passed,true);assert.equal(result.preparedDecisions.associations.length,2);
 assert.ok(result.preparedDecisions.associations.every(x=>!('oldId' in x)));
 const next=result.candidate.data.transactions.find(x=>x.minhasFinancas?.remoteId==='new-transfer');
 assert.equal(next.status,'Efetivada');assert.equal(next.paymentDate,'2026-10-25');assert.equal(next.dueDate,'2026-10-31');
 assert.ok(!('monthlySavings' in next));assert.equal(next.minhasFinancas.destinationAccountId,'other');
 const loss=result.candidate.data.transactions.find(x=>x.minhasFinancas?.remoteId==='new-loss');
 assert.equal(loss.cashAmount,-10);assert.equal(loss.includedInTotals,false);assert.equal(loss.consideredInStatistics,false);
 assert.equal(result.candidate.data.transactions.length,4);
 assert.deepEqual((await C.previewReviewed(result.candidate,opts)).candidate,result.candidate);
 assert.deepEqual(C.undo(result),b);
});
test('rateio só vincula com IDs individuais, valor definitivo e todas as linhas Excel sem duplicar o total',async()=>{
 const b=base(),excel=files(),first=excel[0].transactions[0];
 Object.assign(first,{category:'Grupo A',amount:4,cashAmount:4});
 const second={...first,category:'Grupo B',amount:6,cashAmount:6};
 excel[0].transactions.push(second);excel[0].expectedCount=2;
 const projected=n=>({baseCurrency:'BRL',baseScale:2,status:'confirmed',pendingReason:null,equivalentMinor:n});
 const detail=batchDetail('expense','parent',first,{monetaryProjection:projected('1000'),categorySplits:[
  {id:'part-a',description:first.category,monetaryProjection:projected('400')},
  {id:'part-b',description:second.category,monetaryProjection:projected('600')}
 ]});
 const opts=options({excel,baseEtag:'etag',accountLinks:[localLink('account','Conta')],decisions:captureFor([detail])});
 const accepted=await C.previewReviewed(b,opts);
 assert.equal(accepted.passed,true);assert.equal(accepted.preparedDecisions.associations.length,2);
 const rows=accepted.candidate.data.transactions.filter(x=>x.kind==='Despesa');
 assert.deepEqual(rows.map(x=>x.minhasFinancas.splitId),['part-a','part-b']);
 assert.equal(new Set(rows.map(x=>x.id)).size,2);assert.equal(rows.reduce((n,x)=>n+x.cashAmount,0),10);
 assert.deepEqual((await C.previewReviewed(b,{...opts,decisions:accepted.preparedDecisions})).candidate,accepted.candidate);
 const incomplete=structuredClone(accepted.preparedDecisions);incomplete.associations.pop();
 await assert.rejects(C.previewReviewed(b,{...opts,decisions:incomplete}),/Rateio incompleto/);
 detail.payload.structuredContent.data.transaction.categorySplits[1].monetaryProjection.equivalentMinor='601';
 const unresolved=await C.previewReviewed(b,opts);
 assert.equal(unresolved.preparedDecisions.associations.length,0);assert.equal(unresolved.associationBatch[0].code,'DETAIL_EVIDENCE_UNCONFIRMED');
 assert.ok(unresolved.candidate.data.transactions.every(x=>!x.minhasFinancas));
});
