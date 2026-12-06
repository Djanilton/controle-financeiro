const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),X=require('../vendor/xlsx.full.min.js'),P=require('../payroll-core.js');
function harness(){const memory=new Map(),context={console,Date,Intl,TextDecoder,URL,Map,Set,crypto:require('node:crypto').webcrypto,XLSX:X,localStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)},addEventListener(){},setInterval(){},setTimeout,clearTimeout,document:{addEventListener(){},querySelectorAll:()=>[]},location:{href:'http://localhost/',origin:'http://localhost',pathname:'/'},navigator:{onLine:true}};context.window=context;context.globalThis=context;vm.createContext(context);for(const file of ['app-core.js','financial-model.js','sac-engine.js','sac-adapter.js','app.js','app-enhancements.js','construction-finance.js','integration-ui.js','construction-migration.js','construction-host.js','payroll-core.js','statement-core.js','report-center.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context,{filename:file});return context}
test('pasta de contracheques ignora anos antigos e arquivos alheios',()=>{const c=harness();for(const name of ['0126.pdf','092026.pdf','0326_PLR.pdf','0526_Férias.pdf'])assert.equal(vm.runInContext(`payrollCandidate({name:${JSON.stringify(name)}},2026)`,c),true,name);for(const name of ['0217.pdf','0320_PLR.pdf','1219_Dif 13.pdf','informe.pdf','comprovante.pdf','0126.xlsx'])assert.equal(vm.runInContext(`payrollCandidate({name:${JSON.stringify(name)}},2026)`,c),false,name)});
test('grupo de transações usa caminho completo e importa os três tipos',async()=>{const c=harness();vm.runInContext("user={};settings.reportsFolder='Privado/Aplicativo/Relatório App Minhas Finanças';token=async()=> 'synthetic-test-token';globalThis.visited=[];globalThis.imported=[];folderFiles=async path=>{visited.push(path);return ['despesas','receitas','transferências'].map((name,i)=>({id:String(i),name:name+'-2030-01.xlsx',lastModifiedDateTime:'2030-01-01'}))};importCloudItem=async()=>{throw Error('Não pode aplicar transações diretamente')};prepareCandidateReportsOneDrive=async()=>{const files=await folderFiles(settings.reportsFolder);imported.push(...files.map(x=>x.name));return files.length};dbSet=async()=>{};render=()=>{};toast=()=>{};",c);await vm.runInContext("syncReportGroup('expenses')",c);assert.equal(vm.runInContext('imported.length',c),3);assert.ok(vm.runInContext('visited[0]',c).endsWith('/Relatório App Minhas Finanças'));assert.equal(vm.runInContext('(data.reportLog||[]).filter(x=>x.status===\"Erro\").length',c),0)});
test('limpeza remove apenas erros iniciais e mantém cópia recuperável e erros futuros',()=>{const c=harness();vm.runInContext("data.reportLog=[{name:'antigo.pdf',status:'Erro'},{name:'novo.pdf',status:'Importado'}];dismissInitialImportErrors(data)",c);assert.equal(vm.runInContext('data.reportLog.length',c),1);assert.equal(vm.runInContext('data.reportErrorArchive.length',c),1);vm.runInContext("data.reportLog.push({status:'Erro',name:'erro novo.pdf'});dismissInitialImportErrors(data)",c);assert.equal(vm.runInContext('data.reportLog.length',c),2)});
test('ordenação por tipo agrupa vantagens antes dos descontos sem alterar valores',()=>{const c=harness();vm.runInContext("data.payroll={baseline:[{month:'2026-09',earnings:100,deductions:20,net:80,status:'Realizado',entries:[{type:'Descontos',description:'INSS',amount:20},{type:'Vantagens',description:'Salário',amount:100}]}],documents:[],checks:[]};payrollFilters.from='2026-09';payrollFilters.to='2026-09'",c);const html=vm.runInContext('payrollView()',c),matrix=html.slice(html.indexOf('payroll-matrix'));assert.ok(matrix.indexOf('>Salário<')<matrix.indexOf('>INSS<'));assert.equal(vm.runInContext('data.payroll.baseline[0].entries[0].amount',c),20)});
test('PDF de salário é conferido e reimportar não duplica',()=>{const lines=['COMPROVANTE DE PAGAMENTO','Setembro 2030','| A001 | 30,00 | Salário | | 2.000,00 | |','| /314 | 14,00 | INSS | | | 200,00 |','| T O T A I S | 2.000,00 | 200,00 |','| 25.09.2030 | 1.800,00 | | 1.800,00 |'],d=P.parsePDF(lines,'092030.pdf');assert.equal(d.net,1800);assert.equal(P.mergePDF([d],{...d,name:'copia.pdf'}).length,1);assert.throws(()=>P.parsePDF(lines.map(x=>x.replace('2.000,00 | 200,00','2.100,00 | 200,00')),'092030.pdf'),/Totais/)});
test('férias e salário substituem o consolidado sem somar a base duas vezes',()=>{const a={month:'2030-09',name:'salario.pdf',paymentDate:'2030-09-25',earnings:2000,deductions:200,entries:[{description:'Salário',type:'Vantagens',amount:2000},{description:'INSS',type:'Descontos',amount:200}]},b={...a,name:'ferias.pdf',paymentDate:'2030-09-03',earnings:1000,deductions:100,entries:[{description:'Férias',type:'Vantagens',amount:1000},{description:'IRRF',type:'Descontos',amount:100}]};const rows=P.monthly([{...a,net:1800}],[a,b]);assert.equal(rows.length,1);assert.equal(rows[0].net,2700);assert.equal(rows[0].baselineDifference,900)});
test('PDF com rotação de 90 graus agrupa as competências por linha',()=>{const lines=P.pdfLines([{str:'01/2030',transform:[0,10,-10,0,200,40]},{str:'1.000,00',transform:[0,10,-10,0,200,140]},{str:'02/2030',transform:[0,10,-10,0,220,40]}]);assert.equal(lines[0],'01/2030 1.000,00');assert.equal(lines[1],'02/2030')});
test('atualização da planilha preserva contracheques e relatórios importados',()=>{const c=harness();vm.runInContext(`data.payroll={baseline:[{month:'2030-09',entries:[],earnings:0,deductions:0,net:0}],documents:[],checks:[]};data.transactions=[Core.transaction({Conta:'Itaú',Descrição:'Anterior',Vencimento:'01/01/2030',Valor:10},'Despesa',0)];const next=[Core.transaction({Conta:'Itaú',Descrição:'Atual',Vencimento:'25/09/2030',Valor:20},'Despesa',0)];const cutoff=replaceTransactionTail(next,'2030-09-01');data.transactionImports={Despesa:{cutoff,transactions:next}};mergeImport({transactions:[],netWorth:[],initialBalances:[],investments:[],loans:[],auxiliary:[],source:{name:'Nova planilha'}},true);`,c);assert.equal(vm.runInContext('data.payroll.baseline.length',c),1);assert.deepEqual(snapshot(c,'data.transactions.map(row=>row.description)'),['Anterior','Atual'])});
test('cauda é substituída uma vez e remove lançamentos antigos sobrando',()=>{const c=harness();vm.runInContext(`data.transactions=[{kind:'Despesa',date:'2030-08-01',amount:1},{kind:'Despesa',date:'2030-09-02',amount:2},{kind:'Despesa',date:'2030-10-02',amount:3},{kind:'Receita',date:'2030-09-02',amount:5}];const n=[{kind:'Despesa',date:'2030-09-02',amount:9}];replaceTransactionTail(n,'2030-09-01');replaceTransactionTail(n,'2030-09-01');`,c);assert.equal(vm.runInContext('data.transactions.length',c),3);assert.equal(vm.runInContext('data.transactions.filter(x=>x.kind===\'Receita\').length',c),1);assert.equal(vm.runInContext('data.transactions.some(x=>x.amount===3)',c),false)});
test('views de contracheque e importação não apresentam NaN e preservam navegação',()=>{const c=harness();vm.runInContext(`data.payroll={baseline:[{month:'2026-09',entries:[{description:'Salário',type:'Vantagens',amount:1000}],earnings:1000,deductions:0,net:1000,status:'Realizado'}],documents:[],checks:[]};`,c);for(const f of ['payrollView','importView','settingsView']){const html=vm.runInContext(f+'()',c);assert.ok(html.length>100);assert.ok(!html.includes('NaN'))}assert.equal(vm.runInContext(`NAV.filter(x=>x[0]==='payroll').length`,c),1)});
test('planilha de alocação reconhece as três tabelas sem criar despesas',async()=>{const c=harness();c.structuredClone=structuredClone;const book=X.utils.book_new();for(const [name,rows] of [['Neos Prev',[['Data','Perfil','Valor Contribuição (R$)','Saldo (R$)'],['2030-01-01','Perfil',10,100]]],['FGTS',[['Mês','Data','Descrição','Contribuição','Saldo'],['2030-01-01','2030-01-02','Depósito',20,200]]],['INSS',[['Mês','Contribuição INSS','Saldo'],['2030-01-01',30,300]]]])X.utils.book_append_sheet(book,X.utils.aoa_to_sheet(rows),name);c.testBytes=X.write(book,{type:'array',bookType:'xlsx'});await vm.runInContext('importReportBuffer(testBytes,"Alocação dos investimentos.xlsx")',c);assert.equal(vm.runInContext('data.transactions.length',c),0);assert.equal(vm.runInContext('data.sourceTables.FGTS.length',c),1);assert.equal(vm.runInContext('data.sourceTables.INSS.length',c),1);assert.equal(vm.runInContext('data.sourceTables["Neos Prev"].length',c),1)});
test('link de transição abre Construção mesmo com outra aba salva',()=>{const c=harness();c.location.href='http://localhost/?area=construction&section=resumo';c.localStorage.setItem('controle-financeiro-filtros-v1',JSON.stringify({tab:'payroll'}));vm.runInContext(fs.readFileSync(path.join(__dirname,'../interaction-state.js'),'utf8').replace(/\binit\(\);\s*$/,''),c);assert.equal(vm.runInContext('tab',c),'construction')});
test('descoberta real de pastas acompanha virada anual, complementos e anos futuros sem configuração manual',async()=>{for(const year of [2027,2028]){const c=harness();vm.runInContext(`globalThis.chosenYear=${year};settings.payrollFolder='Privado/Salários';findOneDriveItem=async()=>({id:'root'});graphPages=async url=>url.includes('/root/')?['2026','2027','2028'].map(name=>({id:name,name,folder:{}})):[{id:'pdf-'+url,name:'complemento.pdf',eTag:'v1',file:{}}];`,c);const original=vm.runInContext('today',c);const files=await vm.runInContext("folderFiles(settings.payrollFolder,true,{year:chosenYear})",c);assert.deepEqual(Array.from(files.map(x=>x.discoveryYear)).sort(),[year-1,year]);assert.equal(vm.runInContext('today',c),original)}});
test('manifesto legado com mesmo ETag não provoca reimportação pela troca de versão do parser',async()=>{const c=harness();vm.runInContext("data.reportManifest={same:'pdf-layout-v2|etag-original'};graph=async()=>{throw Error('Download indevido')};toast=()=>{}",c);assert.equal(await vm.runInContext("importCloudItem({id:'same',name:'complemento.pdf',eTag:'etag-original'})",c),false)});
test('ETag novo com conteúdo idêntico atualiza manifesto sem reprocessar rubricas',async()=>{const c=harness();vm.runInContext("globalThis.bytes=new TextEncoder().encode('synthetic');toast=()=>{};dbSet=async()=>{};graph=async()=>({arrayBuffer:async()=>bytes.buffer});importReportBuffer=async()=>{throw Error('Não deve reprocessar')}",Object.assign(c,{TextEncoder}));const hash=require('node:crypto').createHash('sha256').update('synthetic').digest('hex');vm.runInContext(`data.reportManifest={same:{version:'old',hash:'${hash}'}}`,c);assert.equal(await vm.runInContext("importCloudItem({id:'same',name:'complemento.pdf',eTag:'new'})",c),false);assert.equal(vm.runInContext("data.reportManifest.same.version",c),'new')});
test('diferença retroativa usa mês do pagamento documentado sem duplicar o PDF',async()=>{const c=harness();c.structuredClone=structuredClone;vm.runInContext("pdfText=async()=>['COMPROVANTE DE PAGAMENTO','Rubrica','Setembro 2030','Diferença retroativa','| A001 | 30,00 | Salário | | 2.000,00 | |','| /314 | 14,00 | INSS | | | 200,00 |','| T O T A I S | 2.000,00 | 200,00 |','| 25.11.2030 | 1.800,00 | | 1.800,00 |'];render=()=>{};toast=()=>{}",c);await vm.runInContext("importReportBuffer(new ArrayBuffer(0),'diferenca.pdf',{discoveryYear:2030})",c);assert.equal(vm.runInContext('data.payroll.documents[0].month',c),'2030-11');assert.equal(vm.runInContext('data.payroll.documents[0].referenceMonth',c),'2030-09');await vm.runInContext("importReportBuffer(new ArrayBuffer(0),'diferenca.pdf',{discoveryYear:2030})",c);assert.equal(vm.runInContext('data.payroll.documents.length',c),1)});
test('investimentos descobre raiz/base inicial/todos os anos na primeira leitura e preserva o escopo anual documental',async()=>{const c=harness();vm.runInContext("settings.investmentReportsFolder='Privado/Investimentos';findOneDriveItem=async()=>({id:'root'});graphPages=async url=>url.includes('/root/')?[{id:'cnis',name:'cnis.pdf',file:{}},...['base inicial','2026','2027','2028'].map(name=>({id:name,name,folder:{}}))]:[{id:'file-'+url,name:'extrato.pdf',eTag:'v1',file:{}}];",c);const files=await vm.runInContext("folderFiles(settings.investmentReportsFolder)",c);assert.equal(files.length,5);assert.deepEqual(Array.from(files.map(x=>x.discoveryYear)).filter(Boolean),[2026,2027,2028]);vm.runInContext("data.sourceTables={FGTS:[{Saldo:1}]}",c);const next=await vm.runInContext("folderFiles(settings.investmentReportsFolder)",c);assert.equal(next.length,4)});
test('limite/ciclo de pastas bloqueia descoberta sem apagar dados anteriores',async()=>{const c=harness();vm.runInContext("settings.investmentReportsFolder='Privado/Investimentos';findOneDriveItem=async()=>({id:'root'});graphPages=async()=>[{id:'root',name:'2028',folder:{}}];",c);await assert.rejects(vm.runInContext("folderFiles(settings.investmentReportsFolder)",c),/CYCLE/)});

function importFixture(rows,sheet='Relatório'){
 const book=X.utils.book_new();
 X.utils.book_append_sheet(book,X.utils.aoa_to_sheet(rows),sheet);
 return X.write(book,{type:'array',bookType:'xlsx'});
}
const transferCells=['Descrição','Vencimento','Valor','Conta Origem','Conta Destino'];
const transferRow=['Reserva sintética','2030-09-02',15,'Conta A','Conta B'];
function snapshot(c,expr){return JSON.parse(vm.runInContext('JSON.stringify('+expr+')',c))}
test('reimportação XLSX diferencia ausência/vazio e preserva efetivação, ID e vínculo sem duplicar',async()=>{
 const c=harness();c.structuredClone=structuredClone;
 vm.runInContext(`data.transactions=[{id:'legacy-id',kind:'Transferência',description:'Reserva sintética',date:'2030-09-05',dueDate:'2030-09-02',paymentDate:'2030-09-05',status:'Efetivada',account:'Conta A',destination:'Conta B',cashAmount:15,amount:15,minhasFinancas:{profileId:'synthetic',remoteId:'item',occurrenceMonth:'2030-09'}}]`,c);
 for(const headers of [transferCells,[...transferCells,'Pagamento','Situação']]){
  c.file=importFixture([headers,transferRow]);
  await vm.runInContext('importReportBuffer(file,"transferências sintéticas.xlsx")',c);
  const tx=snapshot(c,'data.transactions');
  assert.equal(tx.length,1);assert.equal(tx[0].id,'legacy-id');assert.equal(tx[0].status,'Efetivada');
  assert.equal(tx[0].paymentDate,'2030-09-05');assert.equal(tx[0].date,'2030-09-05');assert.equal(tx[0].minhasFinancas.remoteId,'item');
  const evidence=snapshot(c,'data.transactionImports["Transferência"].transactions[0].importFieldEvidence');
  assert.equal(evidence.paymentDate.state,headers===transferCells?'absent':'blank');
  assert.equal(evidence.status.state,evidence.paymentDate.state);
 }
 assert.equal(snapshot(c,'data.sources').length,1);
 assert.equal(snapshot(c,'data.transactions[0]').importFieldEvidence,undefined);
});

test('transferência pendente pode ser efetivada por evidência e contradição posterior exige revisão',async()=>{
 const c=harness();c.structuredClone=structuredClone;
 c.file=importFixture([[...transferCells,'Pagamento','Situação'],[...transferRow,'','Pendente']]);
 await vm.runInContext('importReportBuffer(file,"transferências.xlsx")',c);
 const old=snapshot(c,'data.transactions[0]');
 c.file=importFixture([[...transferCells,'Pagamento','Situação'],[...transferRow,'2030-09-03','Efetivada']]);
 await vm.runInContext('importReportBuffer(file,"transferências.xlsx")',c);
 const paid=snapshot(c,'data.transactions');
 assert.equal(paid[0].status,'Efetivada');assert.equal(paid[0].paymentDate,'2030-09-03');assert.equal(paid[0].id,old.id);
 c.file=importFixture([[...transferCells,'Pagamento','Situação'],[...transferRow,'','Pendente']]);
 for(let i=0;i<2;i++)await vm.runInContext('importReportBuffer(file,"transferências.xlsx")',c);
 assert.deepEqual(snapshot(c,'data.transactions'),paid);
 const review=snapshot(c,'data.transactionImportConflicts["Transferência"]');
 assert.equal(review.conflicts.length,1);
 assert.equal(review.conflicts[0].incoming[0].importFieldEvidence.status.state,'explicit');
 assert.deepEqual(review.conflicts[0].fields,['status']);
 assert.equal(snapshot(c,'data.transactionImports["Transferência"].transactions[0]').status,'Efetivada');
});

test('classificações explícitas e IDs sobrevivem a linhas renumeradas; mudanças incompatíveis ficam em revisão',async()=>{
 const c=harness();c.structuredClone=structuredClone;
 const header=['Descrição','Vencimento','Valor','Conta','Cartão','Recorrência','Parcelas'];
 const row=['Previsão sintética','2030-10-03',15,'Conta A','Cartão A','Fixa','1/2'];
 c.file=importFixture([[...header,'expenseType','Considerar como despesa'],[...row,'Prefixado personalizado','Não']]);
 await vm.runInContext('importReportBuffer(file,"despesas.xlsx")',c);
 const id=snapshot(c,'data.transactions[0].id');
 c.file=importFixture([header,['Outra','2030-10-03',15,'Conta A','Cartão A'],row]);
 await vm.runInContext('importReportBuffer(file,"despesas.xlsx")',c);
 const rows=snapshot(c,'data.transactions'),retained=rows.find(tx=>tx.description===row[0]);
 assert.equal(retained.id,id);assert.equal(retained.expenseType,'Prefixado personalizado');assert.equal(retained.considerExpense,'Não');
 assert.equal(new Set(rows.map(tx=>tx.id)).size,2);
 assert.equal(snapshot(c,'Model.enrich(data.transactions).find(row=>row.id==='+JSON.stringify(id)+')').expenseType,'Prefixado personalizado');
 assert.equal(snapshot(c,'Core.filterTransactions(Model.enrich(data.transactions),{considerExpense:"Não"}).length'),1);
 c.file=importFixture([[...header,'Tipo de Despesa','Considerar Despesa'],[...row,'Variável','Sim']]);
 await vm.runInContext('importReportBuffer(file,"despesas.xlsx")',c);
 assert.deepEqual(snapshot(c,'data.transactions'),rows);
 assert.deepEqual(snapshot(c,'data.transactionImportConflicts.Despesa.conflicts[0].fields'),['expenseType','considerExpense']);
});

test('alteração legítima de valor sem evidência protegida pode substituir; vínculo inequívoco conflitante bloqueia',()=>{
 const c=harness();
 vm.runInContext(`const row={id:'a',kind:'Despesa',date:'2030-09-01',description:'Compra',account:'Conta',amount:10};data.transactions=[row];replaceTransactionTail([{...row,amount:12}],'2030-09-01')`,c);
 assert.equal(snapshot(c,'data.transactions[0].amount'),12);
 vm.runInContext(`data.transactions[0].minhasFinancas={profileId:'p',remoteId:'old',occurrenceMonth:'2030-09'};replaceTransactionTail([{...data.transactions[0],minhasFinancas:{profileId:'p',remoteId:'new',occurrenceMonth:'2030-09'}}],'2030-09-01')`,c);
 assert.equal(snapshot(c,'data.transactions[0].minhasFinancas.remoteId'),'old');
 assert.equal(snapshot(c,'data.transactionImportConflicts.Despesa.conflicts[0].incoming[0].minhasFinancas.remoteId'),'new');
});

test('revisão persistida bloqueia a reimportação antes de alterar a base',async()=>{
 const c=harness();c.structuredClone=structuredClone;
 vm.runInContext('globalThis.appSharedReviewLocked=()=>true;globalThis.appSync={};globalThis.appConflictLocked=false',c);
 c.file=importFixture([transferCells,transferRow]);
 const before=snapshot(c,'data');
 await assert.rejects(vm.runInContext('importReportBuffer(file,"transferências.xlsx")',c),/Conciliação em revisão/);
 assert.deepEqual(snapshot(c,'data'),before);
});

test('rateios de uma transação protegida permanecem intactos diante de relatório agregado',()=>{
 const c=harness();
 vm.runInContext(`
 const row={kind:'Despesa',date:'2030-09-01',description:'Compra',account:'Conta',amount:10};
 data.transactions=['a','b'].map(id=>({...row,id,categoryAllocation:{splitId:id},minhasFinancas:{profileId:'p',remoteId:'remote',occurrenceMonth:'2030-09',splitId:id}}));
 globalThis.before=JSON.stringify(data.transactions);
 replaceTransactionTail([{...row,id:'new',amount:20}],'2030-09-01');
 `,c);
 assert.deepEqual(snapshot(c,'data.transactions'),JSON.parse(c.before));
 assert.equal(snapshot(c,'data.transactionImportConflicts.Despesa.transactions.length'),1);
});

test('reaplicar camada depois da planilha consolidada conserva vínculo e pagamento recuperados',async()=>{
 const c=harness();c.structuredClone=structuredClone;
 c.file=importFixture([[...transferCells,'Pagamento','Situação'],[...transferRow,'2030-09-03','Efetivada']]);
 await vm.runInContext('importReportBuffer(file,"transferências.xlsx")',c);
 vm.runInContext("data.transactions[0].minhasFinancas={profileId:'p',remoteId:'remote',occurrenceMonth:'2030-09'}",c);
 c.file=importFixture([transferCells,transferRow]);
 await vm.runInContext('importReportBuffer(file,"transferências.xlsx")',c);
 const row=snapshot(c,'data.transactions[0]');
 const consolidated=X.utils.book_new();
 for(const kind of ['Despesas','Receitas','Transferências'])X.utils.book_append_sheet(consolidated,X.utils.aoa_to_sheet(kind==='Transferências'?[transferCells,transferRow]:[['Descrição']]),kind);
 c.file=X.write(consolidated,{type:'array',bookType:'xlsx'});
 await vm.runInContext('importReportBuffer(file,"Histórico sintético.xlsx")',c);
 assert.deepEqual(snapshot(c,'data.transactions'),[row]);
 assert.equal(snapshot(c,'Object.keys(data.transactionImportConflicts).length'),0);
});

test('revisão iniciada durante leitura local impede inclusive a persistência de log',async()=>{
 const c=harness();c.structuredClone=structuredClone;
 vm.runInContext('let locked=false,writes=0;globalThis.appSharedReviewLocked=()=>locked;globalThis.appSync={};globalThis.appConflictLocked=false;dbSet=async()=>{writes++};toast=()=>{}',c);
 c.file={name:'transferências.xlsx',arrayBuffer:async()=>{vm.runInContext('locked=true',c);return importFixture([transferCells,transferRow])}};
 const before=snapshot(c,'data');
 await assert.rejects(vm.runInContext('importFiles([file])',c),{code:'REIMPORT_REVIEW_LOCKED'});
 assert.deepEqual(snapshot(c,'data'),before);
 assert.equal(vm.runInContext('writes',c),0);
});

test('campo booleano falso do XLSX é escolha explícita de não considerar a despesa',async()=>{
 const c=harness();c.structuredClone=structuredClone;
 c.file=importFixture([['Descrição','Vencimento','Valor','Conta','considerExpense'],['Compra sintética','2030-09-01',10,'Conta',false]]);
 await vm.runInContext('importReportBuffer(file,"despesas.xlsx")',c);
 assert.equal(snapshot(c,'data.transactions[0].considerExpense'),'Não');
 assert.equal(snapshot(c,'data.transactionImports.Despesa.transactions[0].importFieldEvidence.considerExpense.state'),'explicit');
 assert.deepEqual(snapshot(c,'data.transactionImports.Despesa.transactions[0].importFieldEvidence.considerExpense.raw'),[false]);
 assert.equal(snapshot(c,'Model.enrich(data.transactions)[0].considerExpense'),'Não');
});

function consolidatedFixture(expenses=[],income=[],other={}){
 const book=X.utils.book_new(),header=['Descrição','Vencimento','Valor','Conta','Tipo de Despesa'];
 for(const [name,rows] of [['Despesas',[header,...expenses]],['Receitas',[header,...income]],...Object.entries(other)])
  X.utils.book_append_sheet(book,X.utils.aoa_to_sheet(rows),name);
 return X.write(book,{type:'array',bookType:'xlsx'});
}
function seedConsolidatedState(c,{replay=false}={}){
 c.structuredClone=structuredClone;
 vm.runInContext(`
  data.transactions=[
   {id:'old',kind:'Despesa',description:'Compra sintética',date:'2030-09-01',dueDate:'2030-09-01',amount:10,cashAmount:10,account:'Conta',expenseType:'Fixa',considerExpense:'Sim',minhasFinancas:{profileId:'fixture',remoteId:'occurrence',occurrenceMonth:'2030-09'}},
   {id:'income',kind:'Receita',description:'Receita sintética',date:'2030-09-01',dueDate:'2030-09-01',amount:40,cashAmount:40,account:'Conta'}
  ];
  data.initialBalances=[{account:'Conta',year:2030,amount:500}];
  data.netWorth=[{date:'2030-09-01',total:123}];
  data.investments=[{id:'inv-fixture'}]; data.loans=[{id:'loan-fixture'}]; data.auxiliary=[{id:'aux-fixture'}];
  data.sources=[{name:'fonte existente'}]; data.sourceTables={Configurações:[{Conta:'Conta',Ano:2030}]};
  data.reportLog=[{name:'histórico',status:'Atualizado'}]; data.statementImports={}; data.tableImports={};
  data.reportManifest={previous:{version:'applied-fixture',hash:'fixture'}};
  data.constructionSnapshot={synthetic:true}; data.constructionImportedAt='2030-09-01';
  data.financingConfig={synthetic:true}; data.customPrivateField={nested:{sentinel:true}};
  data.transactionImports=${replay?'{"Despesa":{"cutoff":"2030-09-01","transactions":[{"id":"layer-ok","kind":"Despesa","description":"Compra sintética","dueDate":"2030-09-01","amount":10,"account":"Conta","expenseType":"Fixa"},{"id":"layer-extra","kind":"Despesa","description":"Só na camada","dueDate":"2030-09-02","amount":7,"account":"Conta"}]},"Receita":{"cutoff":"2030-09-01","transactions":[{"id":"layer-conflict","kind":"Receita","description":"Receita sintética","dueDate":"2030-09-01","amount":40,"account":"Conta","expenseType":"Variável"}]}}':'{}'};
  globalThis.originalData=data;
 `,c);
 return snapshot(c,'data');
}
function assertConsolidatedReview(c,before,sourceLayer){
 const after=snapshot(c,'data');
 assert.equal(after.transactionImportConflicts['Planilha consolidada'].sourceLayer,sourceLayer);
 assert.ok(after.transactionImportConflicts['Planilha consolidada'].conflicts.length);
 assert.equal(after.reportLog[0].status,'Revisão necessária');
 assert.deepEqual(after.reportLog.slice(1),before.reportLog);
 delete after.transactionImportConflicts;
 after.reportLog=after.reportLog.slice(1);
 assert.deepEqual(after,before);
 assert.equal(vm.runInContext('data===originalData',c),true);
}
test('conflito inicial da planilha consolidada conserva a base operacional inteira',async()=>{
 const c=harness(),before=seedConsolidatedState(c);
 c.file=consolidatedFixture([['Compra sintética','2030-09-01',10,'Conta','Variável']]);
 await vm.runInContext('importReportBuffer(file,"consolidado sintético.xlsx")',c);
 assertConsolidatedReview(c,before);
});
test('conflito no replay descarta inclusive a primeira camada já preparada',async()=>{
 const c=harness(),before=seedConsolidatedState(c,{replay:true});
 c.file=consolidatedFixture([['Compra sintética','2030-09-01',10,'Conta','Fixa']],[['Receita sintética','2030-09-01',40,'Conta','Fixa']],{Resumo:[['Mês','Total'],['2030-09-01',900]]});
 await vm.runInContext('importReportBuffer(file,"consolidado sintético.xlsx")',c);
 assertConsolidatedReview(c,before,'Receita');
});

test('planilha consolidada válida aplica somente tabelas com dados e repete sem duplicar',async()=>{
 const c=harness(),before=seedConsolidatedState(c);
 c.file=consolidatedFixture([['Compra sintética','2030-09-01',10,'Conta','Fixa']],[],{Resumo:[['Mês','Total'],['2030-09-01',900]],Investimentos:[['Descrição']]});
 assert.equal(await vm.runInContext('importReportBuffer(file,"consolidado sintético.xlsx")',c),'Financeiro');
 const applied=snapshot(c,'data');
 assert.equal(applied.netWorth[0].total,900);
 for(const field of ['initialBalances','loans','investments','auxiliary','customPrivateField','constructionSnapshot','constructionImportedAt','financingConfig','reportManifest'])
  assert.deepEqual(applied[field],before[field],field);
 assert.deepEqual(applied.sourceTables.Configurações,before.sourceTables.Configurações);
 assert.equal(applied.sourceTables.Resumo[0].Total,900);
 assert.deepEqual(applied.transactions.find(row=>row.id==='income'),before.transactions[1]);
 assert.deepEqual(applied.transactions.find(row=>row.id==='old').minhasFinancas,before.transactions[0].minhasFinancas);
 await vm.runInContext('importReportBuffer(file,"consolidado sintético.xlsx")',c);
 const operational=({reportLog,sources,...state})=>({...state,sources:sources.map(({importedAt,...source})=>source)});
 assert.deepEqual(operational(snapshot(c,'data')),operational(applied));
});

test('manifesto pendente permite repetir o mesmo ETag e hash após resolver o conflito',async()=>{
 const c=harness(),before=seedConsolidatedState(c);
 c.file=consolidatedFixture([['Compra sintética','2030-09-01',10,'Conta','Variável']]);
 vm.runInContext(`
 globalThis.item={id:'previous',name:'consolidado sintético.xlsx',eTag:'same-fixture'};
 globalThis.persisted=[];globalThis.graphReads=0;toast=()=>{};
 graph=async()=>{graphReads++;return {arrayBuffer:async()=>file}};
 dbSet=async(key,value,guard,{localOnly=false}={})=>{guard?.();persisted.push({key,localOnly})};
 `,c);
 assert.equal(await vm.runInContext('importCloudItem(item)',c),'Revisão necessária');
 const pending=snapshot(c,'data.reportManifest.previous');
 assert.equal(pending.status,'review-pending');
 assert.deepEqual(pending.lastApplied,before.reportManifest.previous);
 assert.deepEqual(snapshot(c,'persisted'),[{key:'main',localOnly:true}]);
 vm.runInContext("data.transactions[0].expenseType='Variável'",c);
 assert.equal(await vm.runInContext('importCloudItem(item)',c),true);
 const applied=snapshot(c,'data.reportManifest.previous');
 assert.equal(applied.status,'applied');
 assert.equal(applied.version,pending.version);
 assert.equal(applied.hash,pending.hash);
 assert.equal(snapshot(c,'Object.keys(data.transactionImportConflicts).length'),0);
 assert.equal(await vm.runInContext('importCloudItem(item)',c),false);
 assert.equal(vm.runInContext('graphReads',c),2);
 assert.deepEqual(snapshot(c,'persisted'),[{key:'main',localOnly:true},{key:'main',localOnly:false}]);
});

test('lote OneDrive pendente conserva a base e encerra antes das outras importações',async()=>{
 const c=harness(),before=seedConsolidatedState(c);
 before.sources=[];
 c.file=consolidatedFixture([['Compra sintética','2030-09-01',10,'Conta','Variável']]);
 vm.runInContext(`
 data.sources=[];user={};token=async()=>{};toast=()=>{};render=()=>{};
 findOneDriveItem=async()=>({id:'workbook',name:'consolidado sintético.xlsx',eTag:'fixture'});
 graph=async()=>({arrayBuffer:async()=>file});
 globalThis.writes=[];dbSet=async(key,value,guard,options)=>{guard?.();writes.push({key,localOnly:options?.localOnly})};
 `,c);
 await vm.runInContext("syncReportGroup('all')",c);
 const after=snapshot(c,'data');
 assert.equal(after.reportManifest.workbook.status,'review-pending');
 delete after.reportManifest.workbook;
 delete after.transactionImportConflicts;
 after.reportLog=after.reportLog.slice(1);
 assert.deepEqual(after,before);
 assert.deepEqual(snapshot(c,'writes'),[{key:'main',localOnly:true}]);
});

test('planilha OneDrive pendente encerra antes de carregar dados de construção ou financiamento',async()=>{
 const c=harness(),before=seedConsolidatedState(c);
 c.file=consolidatedFixture([['Compra sintética','2030-09-01',10,'Conta','Variável']]);
 vm.runInContext(`
 user={};globalThis.relatedLoads=[];toast=()=>{};render=()=>{};
 findOneDriveItem=async()=>({id:'workbook',name:'consolidado sintético.xlsx'});
 graph=async()=>({arrayBuffer:async()=>file});
 importConstruction=async()=>relatedLoads.push('construction');
 importFinancing=async()=>relatedLoads.push('financing');
 globalThis.writes=[];dbSet=async(key,value,guard,options)=>{guard?.();writes.push({key,localOnly:options?.localOnly})};
 `,c);
 assert.equal(await vm.runInContext('importOneDriveWorkbook()',c),'Revisão necessária');
 assertConsolidatedReview(c,before);
 assert.deepEqual(snapshot(c,'relatedLoads'),[]);
 assert.deepEqual(snapshot(c,'writes'),[{key:'main',localOnly:true}]);
});

async function reportWithPendingSync(c){
 c.structuredClone=structuredClone;
 c.syncWrites=[];c.savedImport=[];
 c.setTimeout=(fn,ms)=>{if(ms===3500)c.pendingSync=fn;return ms};
 vm.runInContext(`
 dbSet=async(key,value,guard)=>{guard?.();savedImport.push(structuredClone(value))};
 `,c);
 const file=path.join(__dirname,'../app-state.js');
 vm.runInContext(fs.readFileSync(file,'utf8'),c,{filename:file});
 await vm.runInContext(`
 user={};appReady=true;appSignature=appStateSignature();appSync.etag='fixture-etag';appWriteSession={account:user};
 appStateMetadata=async()=>({id:'file',eTag:'fixture-etag'});constructionFolder=async()=>({id:'folder'});
 appRemote={item:{id:'file',eTag:'fixture-etag'},value:structuredClone(appStateData())};
 authorizedWrite=async(path,body)=>{syncWrites.push({path,body:JSON.parse(body)});return {id:'file',eTag:'saved'}};
 toast=()=>{};render=()=>{};
 data.customPrivateField.localEdit=true;dbSet('main',data);
 `,c);
 assert.equal(typeof c.pendingSync,'function');
}
function reportFile(name,buffer){return {name,arrayBuffer:async()=>buffer}}
const reviewedExpense=['Compra sintética','2030-09-01',10,'Conta','Fixa'];
const contradictoryExpense=[...reviewedExpense.slice(0,-1),'Variável'];
for(const replay of [false,true])test('conflito '+(replay?'no replay':'inicial')+' revoga escrita antes de persistir o diagnóstico',async()=>{
 const c=harness();
 seedConsolidatedState(c,{replay});
 await reportWithPendingSync(c);
 const before=snapshot(c,'data');
 const bytes=replay?consolidatedFixture([reviewedExpense],[['Receita sintética','2030-09-01',40,'Conta','Fixa']]):consolidatedFixture([contradictoryExpense]);
 c.files=[reportFile('consolidado.xlsx',bytes)];
 await vm.runInContext('importFiles(files)',c);
 c.pendingSync();
 await vm.runInContext('saveAppState()',c);
 assertConsolidatedReview(c,before,replay?'Receita':undefined);
 assert.deepEqual(snapshot(c,'savedImport.at(-1)'),snapshot(c,'data'));
 assert.equal(vm.runInContext('appSync.dirty&&appSync.etag==="fixture-etag"&&!appWriteEnabled()',c),true);
 assert.deepEqual(c.syncWrites,[]);
});
test('lote local conserva o sucesso anterior e mantém o envio pausado se um arquivo conflitar',async()=>{
 const c=harness();seedConsolidatedState(c);await reportWithPendingSync(c);
 const valid=consolidatedFixture([reviewedExpense],[],{Resumo:[['Mês','Total'],['2030-09-01',900]]});
 const conflict=consolidatedFixture([contradictoryExpense]);
 c.files=[reportFile('valido.xlsx',valid),{name:'conflito.xlsx',arrayBuffer:async()=>{
  assert.equal(vm.runInContext('data.netWorth[0].total',c),900);
  c.pendingSync();
  await vm.runInContext('appSyncTask',c);
  assert.deepEqual(c.syncWrites,[]);
  return conflict;
 }}];
 await vm.runInContext('importFiles(files)',c);
 assert.equal(vm.runInContext('data.netWorth[0].total',c),900);
 assert.equal(vm.runInContext('data.customPrivateField.localEdit&&appSync.dirty&&!appWriteEnabled()',c),true);
 assert.ok(snapshot(c,'savedImport.at(-1).transactionImportConflicts["Planilha consolidada"]'));
 c.pendingSync();await vm.runInContext('saveAppState()',c);
 assert.deepEqual(c.syncWrites,[]);
});
test('lote local válido conserva autorização e permite enviar apenas a base aplicada',async()=>{
 const c=harness();seedConsolidatedState(c);await reportWithPendingSync(c);
 c.files=[reportFile('valido.xlsx',consolidatedFixture([reviewedExpense],[],{Resumo:[['Mês','Total'],['2030-09-01',900]]}))];
 await vm.runInContext('importFiles(files)',c);
 assert.equal(vm.runInContext('appWriteEnabled()&&appSync.dirty',c),true);
 await vm.runInContext('saveAppState()',c);
 assert.equal(c.syncWrites.length,2);
 assert.equal(c.syncWrites[1].body.data.netWorth[0].total,900);
 assert.equal(c.syncWrites[1].body.data.transactionImportConflicts,undefined);
});
