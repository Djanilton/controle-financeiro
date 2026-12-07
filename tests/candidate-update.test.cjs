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
