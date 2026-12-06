const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function harness({remote=false,pending=false,storageFailure=false,failKey=null,journal=null,beforeDbWrite=null}={}){const store=new Map(),writes=[],reads=[],localWrites=[],manualWrites=[],events=new Map(),local={transactions:[{id:'local',amount:10}],sources:[{name:'Migrado'}]},cloud={schema:1,data:{transactions:[{id:'cloud',amount:20}],sources:[{name:'Nuvem'}]},manual:{transactions:[],investments:[],loans:[]}},ctx={console,structuredClone,Date,JSON,Map,Set,URL,AbortController,TextDecoder,clearTimeout(){},setTimeout(){},setInterval(){},addEventListener:(name,fn)=>events.set(name,fn),document:{hidden:false,addEventListener:(name,fn)=>events.set(name,fn)},navigator:{onLine:true,locks:{request:async(_,options,fn)=>fn({})}},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},loadJson:(k,f)=>({...f,...JSON.parse(store.get(k)||'{}')}),data:structuredClone(local),manual:{transactions:[],investments:[],loans:[]},user:{},readyAuth:async()=>{},CONSTRUCTION_FOLDER:'Aplicativos/Minha Obra',graphPath:x=>x,dbSet:async(key,value,guard)=>{if(beforeDbWrite)await beforeDbWrite(key);guard?.();if(storageFailure||key===failKey||typeof failKey==='function'&&failKey(key,value))throw Error("IndexedDB indisponível");localWrites.push({key,value:structuredClone(value)})},dbGet:async key=>key==='reconciliation-journal'?journal:null,saveManual(){manualWrites.push(structuredClone(ctx.manual))},importOneDriveWorkbook:async()=>{throw Error('Não deve ler planilhas automaticamente')},login:async()=>{},init:async()=>{},render(){},settingsView:()=>'',attach(){},$ :()=>null,esc:x=>x,toast(){},invalidateModel(){},reportBusy:false,constructionFolder:async()=>({id:'private-folder'}),pauseConstructionWrites(){},constructionWriteToken:async()=>'synthetic',confirm:()=>true};if(pending)store.set('controle-financeiro-sync-v1',JSON.stringify({etag:'old',dirty:true}));ctx.graph=async url=>{reads.push(url);if(url.endsWith('/content'))return {json:async()=>structuredClone(cloud)};if(!remote)throw Error('OneDrive HTTP 404');return {json:async()=>({id:'app-file',eTag:'current','@microsoft.graph.downloadUrl':'https://download.example.test/base'})}};ctx.fetch=async()=>({status:200,arrayBuffer:async()=>new TextEncoder().encode(JSON.stringify(cloud)).buffer});ctx.authorizedWrite=async(p,body,etag)=>{writes.push({p,value:JSON.parse(body),etag});return {id:'app-file',eTag:'saved'}};ctx.window=ctx;vm.createContext(ctx);vm.runInContext(fs.readFileSync(require.resolve('../app-state.js'),'utf8'),ctx);ctx.compareBasesResponsive=async(a,b)=>require('../base-reconciliation.js').compare(a,b);return {ctx,writes,reads,store,cloud,localWrites,manualWrites,events}}
test('inicialização com arquivo remoto ausente preserva a base sem criar arquivo',async()=>{const h=harness();await vm.runInContext('init()',h.ctx);assert.equal(h.writes.length,0);assert.equal(h.ctx.data.transactions[0].id,'local');assert.equal(h.store.size,0)});

test('dispositivo vazio carrega base e lançamentos após autorização explícita sem revisão',async()=>{
 const h=harness({remote:true});
 h.ctx.data={transactions:[],sources:[]};
 h.cloud.manual.transactions.push({id:'manual-nuvem'});
 await vm.runInContext('init()',h.ctx);
 assert.deepEqual(h.localWrites,[]);
 await vm.runInContext('authorizeAppState()',h.ctx);
 assert.equal(h.ctx.data.transactions[0].id,'cloud');
 assert.deepEqual(h.localWrites,[{key:'main',value:h.cloud.data}]);
 assert.deepEqual(h.manualWrites,[h.cloud.manual]);
 assert.deepEqual(h.writes,[]);
 assert.deepEqual(JSON.parse(h.store.get('controle-financeiro-sync-v1')),{etag:'current',dirty:false});
 await vm.runInContext('readAppState()',h.ctx);
 assert.equal(h.reads.filter(x=>x.endsWith('/content')).length,0);
});
test('edição cria backup, usa etag e não escreve em planilhas',async()=>{const h=harness({remote:true});h.ctx.data={transactions:[],sources:[]};await vm.runInContext('init();',h.ctx);await vm.runInContext('authorizeAppState()',h.ctx);await vm.runInContext('data.transactions[0].amount=40;dbSet("main",data)',h.ctx);await vm.runInContext('saveAppState()',h.ctx);assert.equal(h.writes.length,2);assert.ok(h.writes[0].p.includes('controle-financeiro-backup-'));assert.equal(h.writes[1].etag,'current');assert.equal(h.writes[1].value.data.transactions[0].amount,40);assert.ok(h.writes.every(x=>!x.p.includes('.xls')&&!x.p.includes('dados-completos.json')))});
test('conflito preserva dados locais e interrompe substituição',async()=>{const h=harness({remote:true,pending:true});await assert.rejects(vm.runInContext('readAppState({force:true})',h.ctx),/alterações neste dispositivo/);assert.equal(h.ctx.data.transactions[0].id,'local');assert.equal(h.writes.length,0)});
test('mudanças somente na construção não regravam base financeira inteira',async()=>{const h=harness({remote:true});h.ctx.data={transactions:[],sources:[]};await vm.runInContext('init();',h.ctx);await vm.runInContext('authorizeAppState()',h.ctx);await vm.runInContext('data.constructionSnapshot={meta:{updated:"new"}};dbSet("main",data)',h.ctx);assert.equal(vm.runInContext('appSync.dirty',h.ctx),false)});

test('edição local durante download impede substituição pela nuvem',async()=>{const h=harness({remote:true}),original=h.ctx.fetch;h.ctx.fetch=async (...args)=>{const response=await original(...args);h.ctx.data.transactions[0].amount=99;return response};await assert.rejects(vm.runInContext('readAppState({force:true})',h.ctx),/mudaram durante a leitura/);assert.equal(h.ctx.data.transactions[0].amount,99);assert.equal(h.writes.length,0)});
test('falha de transporte conserva dados e metadados de sincronização',async()=>{const h=harness({remote:true}),original=h.ctx.graph;h.ctx.graph=async url=>{throw Error('Transport closed');return original(url)};await assert.rejects(vm.runInContext('readAppState({force:true})',h.ctx),/Transport closed/);assert.equal(h.ctx.data.transactions[0].id,'local');assert.equal(h.writes.length,0);assert.equal(vm.runInContext('appSync.etag',h.ctx),'')});

test('recuperação com falha mantém pendências locais e ETag anterior',async()=>{const h=harness({remote:true,pending:true});h.ctx.graph=async()=>{throw Error('Sessão expirada')};await assert.rejects(vm.runInContext('useCloudState()',h.ctx),/comparação não concluída/i);assert.equal(vm.runInContext('appSync.dirty',h.ctx),true);assert.equal(vm.runInContext('appSync.etag',h.ctx),'old');assert.equal(h.ctx.data.transactions[0].id,'local');assert.equal(h.writes.length,0)});

for(const failure of ['Rede interrompida','Sessão expirada HTTP 401','Conflito HTTP 412'])test('falha de gravação preserva pendência: '+failure,async()=>{const h=harness({remote:true});h.ctx.data={transactions:[],sources:[]};await vm.runInContext('init();',h.ctx);await vm.runInContext('authorizeAppState()',h.ctx);await vm.runInContext('data.transactions[0].amount=77;dbSet("main",data)',h.ctx);h.ctx.authorizedWrite=async()=>{throw Error(failure)};await assert.rejects(vm.runInContext('saveAppState()',h.ctx),new RegExp(failure));assert.equal(h.ctx.data.transactions[0].amount,77);assert.equal(vm.runInContext('appSync.dirty',h.ctx),true);assert.equal(vm.runInContext('appSync.etag',h.ctx),'current')});
test('edição durante envio permanece pendente para o próximo envio',async()=>{const h=harness({remote:true});h.ctx.data={transactions:[],sources:[]};await vm.runInContext('init();',h.ctx);await vm.runInContext('authorizeAppState()',h.ctx);await vm.runInContext('data.transactions[0].amount=40;dbSet("main",data)',h.ctx);const original=h.ctx.authorizedWrite;h.ctx.authorizedWrite=async(...args)=>{if(!args[0].includes('backup')){h.ctx.data.transactions[0].amount=90;await vm.runInContext('dbSet("main",data)',h.ctx)}return original(...args)};await vm.runInContext('saveAppState()',h.ctx);assert.equal(vm.runInContext('appSync.dirty',h.ctx),true);h.ctx.authorizedWrite=original;h.ctx.graph=async()=>({json:async()=>({id:'app-file',eTag:'saved'})});await vm.runInContext('saveAppState()',h.ctx);assert.equal(h.writes.at(-1).value.data.transactions[0].amount,90);assert.equal(vm.runInContext('appSync.dirty',h.ctx),false)});

test('falha persistente de armazenamento conserva estado em memória e pendência',async()=>{const h=harness({storageFailure:true});await vm.runInContext('appReady=true;appSignature=appStateSignature();data.transactions[0].amount=55',h.ctx);await assert.rejects(vm.runInContext('dbSet("main",data)',h.ctx),/IndexedDB/);assert.equal(h.ctx.data.transactions[0].amount,55);assert.equal(vm.runInContext('appSync.dirty',h.ctx),true)});
test('recarga após envio incerto reconhece conteúdo aplicado sem duplicar registros',async()=>{const h=harness({remote:true,pending:true});vm.runInContext('appSync.pendingSignature=appStateSignature({data:'+JSON.stringify(h.cloud.data)+',manual:'+JSON.stringify(h.cloud.manual)+'})',h.ctx);await vm.runInContext('readAppState({force:true})',h.ctx);assert.equal(h.ctx.data.transactions.length,1);assert.equal(h.writes.length,0);assert.equal(vm.runInContext('appSync.dirty',h.ctx),true)});

test('localStorage indisponível em edição não permite envio',async()=>{const h=harness();await vm.runInContext('init()',h.ctx);h.ctx.localStorage.setItem=()=>{throw Error('Quota excedida')};h.ctx.data.transactions[0].amount=25;await assert.rejects(vm.runInContext('dbSet("main",data)',h.ctx),/Quota/);assert.match(vm.runInContext('appSyncStatus',h.ctx),/perdidas ao fechar/);assert.equal(h.writes.length,0)});

test('resposta sem ETag não confirma envio nem adota versão de terceiro',async()=>{const h=harness({remote:true});h.ctx.data={transactions:[],sources:[]};await vm.runInContext('init();',h.ctx);await vm.runInContext('authorizeAppState()',h.ctx);await vm.runInContext('data.transactions[0].amount=33;dbSet("main",data)',h.ctx);h.ctx.authorizedWrite=async()=>({id:'app-file'});await assert.rejects(vm.runInContext('saveAppState()',h.ctx),/Resultado incerto/);assert.equal(vm.runInContext('appSync.dirty',h.ctx),true);assert.equal(vm.runInContext('appSync.etag',h.ctx),'current')});

test('JSON grande completo usa URL pré-autenticada sem Authorization',async()=>{const h=harness({remote:true});h.ctx.data={transactions:[],sources:[]};h.cloud.data.privateSynthetic='x'.repeat(16*1024*1024);const original=h.ctx.fetch;h.ctx.fetch=async(url,options)=>{assert.equal(url,'https://download.example.test/base');assert.equal(options.headers,undefined);assert.equal(options.credentials,'omit');return original(url,options)};await vm.runInContext('readAppState({force:true})',h.ctx);assert.equal(vm.runInContext('appRemote.value.data.privateSynthetic.length',h.ctx),16*1024*1024);assert.equal(h.writes.length,0)});
for(const failure of ['stream','truncated','expired'])test('download grande falha com segurança: '+failure,async()=>{const h=harness({remote:true});h.ctx.fetch=async()=>({status:failure==='expired'?403:200,arrayBuffer:async()=>{if(failure==='stream')throw TypeError('Conexão interrompida após transferência parcial');return new TextEncoder().encode('{"data":"'+'x'.repeat(16*1024*1024)).buffer}});await assert.rejects(vm.runInContext('readAppState({force:true})',h.ctx));assert.equal(h.ctx.data.transactions[0].id,'local');assert.equal(h.writes.length,0);assert.equal(vm.runInContext('appSync.etag',h.ctx),'')});
test('mudança de ETag durante download interrompe aplicação',async()=>{const h=harness({remote:true}),original=h.ctx.graph;let n=0;h.ctx.graph=async url=>{const r=await original(url);return {json:async()=>({...await r.json(),eTag:++n===1?'current':'other'})}};await assert.rejects(vm.runInContext('readAppState({force:true})',h.ctx),/mudou durante/);assert.equal(h.ctx.data.transactions[0].id,'local')});

test('erros de download não expõem URL temporária nem corpo privado',async()=>{const h=harness({remote:true});h.ctx.fetch=async()=>{throw Error('https://download.example.test/base?secret=synthetic')};await assert.rejects(vm.runInContext('readAppState({force:true})',h.ctx),e=>!e.message.includes('secret')&&!e.message.includes('https://'))});
test('timeout cancela leitura e preserva dados',async()=>{const h=harness({remote:true});let trigger;h.ctx.setTimeout=fn=>{trigger=fn;return 1};h.ctx.fetch=async(_,options)=>{trigger();if(options.signal.aborted)throw Object.assign(Error('abort'),{name:'AbortError'})};await assert.rejects(vm.runInContext('readAppState({force:true})',h.ctx),/Tempo de leitura/);assert.equal(h.ctx.data.transactions[0].id,'local')});
test('nova consulta recupera URL expirada sem sobrescrever dados na falha',async()=>{const h=harness({remote:true});h.ctx.data={transactions:[],sources:[]};const original=h.ctx.fetch;h.ctx.fetch=async()=>({status:403});await assert.rejects(vm.runInContext('readAppState({force:true})',h.ctx));h.ctx.fetch=original;await vm.runInContext('init()',h.ctx);await vm.runInContext('authorizeAppState()',h.ctx);assert.equal(h.ctx.data.transactions[0].id,'cloud');assert.equal(h.writes.length,0)});
test('revisão bloqueia envio mesmo após recarga de metadados',async()=>{const h=harness({remote:true});await vm.runInContext('init();appSync.reviewLocked=true;appSync.dirty=true',h.ctx);await assert.rejects(vm.runInContext('saveAppState()',h.ctx),/Conciliação/);assert.equal(h.writes.length,0)});
test('falha de rede na comparação mantém bloqueio e dados',async()=>{const h=harness({remote:true});h.ctx.graph=async()=>{throw Error('rede indisponível')};await assert.rejects(vm.runInContext('comparePrivateBases()',h.ctx),/conexão/);assert.equal(h.ctx.data.transactions[0].id,'local');assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),true);assert.equal(h.writes.length,0)});

test('aplicação recusa versão da nuvem alterada após comparação',async()=>{const h=harness({remote:true});h.ctx.BaseReconciliation=require('../base-reconciliation.js');await vm.runInContext('comparePrivateBases();',h.ctx);await vm.runInContext('for(const d of appConflictReview.report.differences)appConflictReview.choices[d.id]="local";prepareReviewPlan()',h.ctx);h.ctx.graph=async()=>({json:async()=>({id:'app-file',eTag:'new'})});await assert.rejects(vm.runInContext('applyReviewedBase()',h.ctx),/nuvem mudou/);assert.equal(h.writes.length,0);assert.equal(h.ctx.data.transactions[0].id,'local')});
test('sem confirmação aplicação não altera dados nem grava',async()=>{const h=harness({remote:true});h.ctx.BaseReconciliation=require('../base-reconciliation.js');await vm.runInContext('comparePrivateBases()',h.ctx);await vm.runInContext('for(const d of appConflictReview.report.differences)appConflictReview.choices[d.id]="local";prepareReviewPlan()',h.ctx);h.ctx.confirm=()=>false;await vm.runInContext('applyReviewedBase()',h.ctx);assert.equal(h.writes.length,0);assert.equal(h.ctx.data.transactions[0].id,'local')});
async function reviewedHarness(options={}){const h=harness({remote:true,...options});h.ctx.BaseReconciliation=require('../base-reconciliation.js');await vm.runInContext('appReady=true;appSignature=appStateSignature();comparePrivateBases()',h.ctx);await vm.runInContext('for(const d of appConflictReview.report.differences)appConflictReview.choices[d.id]="local";prepareReviewPlan()',h.ctx);return h}
for(const key of ['reconciliation-journal','main'])test('falha IndexedDB em '+key+' bloqueia aplicação sem envio',async()=>{const h=await reviewedHarness({failKey:key});await assert.rejects(vm.runInContext('applyReviewedBase()',h.ctx),/interrompida/);assert.equal(h.writes.length,0);assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),true)});
test('falha localStorage antes da aplicação não envia',async()=>{const h=await reviewedHarness();h.ctx.localStorage.setItem=()=>{throw Error('quota')};await assert.rejects(vm.runInContext('applyReviewedBase()',h.ctx));assert.equal(h.writes.length,0);assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),true)});
for(const mode of ['network','uncertain'])test('falha remota '+mode+' preserva bloqueio e proposta',async()=>{const h=await reviewedHarness(),original=h.ctx.authorizedWrite;h.ctx.authorizedWrite=async(...args)=>{if(args[0].includes('backup'))return original(...args);if(mode==='uncertain')await original(...args);throw Error('resposta perdida')};await assert.rejects(vm.runInContext('applyReviewedBase()',h.ctx),/interrompida/);assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),true);assert.equal(h.ctx.data.transactions.length,1);assert.notEqual(vm.runInContext('appSyncStatus',h.ctx),'Sincronizado com o OneDrive')});
test('recarga com diário incompleto bloqueia sincronização automática',async()=>{const h=harness({remote:true,journal:{stage:'local-applied'}});await vm.runInContext('init()',h.ctx);assert.equal(h.writes.length,0);assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),true);assert.match(vm.runInContext('appSyncStatus',h.ctx),/interrompida/);assert.equal(h.store.size,0)});
test('outra aba com bloqueio impede aplicação',async()=>{const h=await reviewedHarness();h.ctx.navigator.locks.request=async(_,o,fn)=>fn(null);await assert.rejects(vm.runInContext('applyReviewedBase()',h.ctx),/Outra aba/);assert.equal(h.writes.length,0)});
test('aplicação aprovada não duplica e não pode ser repetida sem revisão',async()=>{const h=await reviewedHarness();await vm.runInContext('applyReviewedBase()',h.ctx);assert.equal(h.ctx.data.transactions.length,1);assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),false);assert.ok(h.localWrites.some(write=>write.key==='main'));assert.equal(JSON.parse(h.store.get('controle-financeiro-sync-v1')).reviewLocked,false);await assert.rejects(vm.runInContext('applyReviewedBase()',h.ctx),/Compare/);assert.equal(h.writes.filter(x=>!x.p.includes('backup')).length,1)});

test('falha após atualização local mantém diário e bloqueia envio',async()=>{const h=await reviewedHarness({failKey:(k,v)=>k==='reconciliation-journal'&&v.stage==='local-applied'});await assert.rejects(vm.runInContext('applyReviewedBase()',h.ctx),/interrompida/);assert.equal(h.writes.length,0);assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),true)});
test('localStorage falha após persistir base não indica sucesso',async()=>{const h=await reviewedHarness(),original=h.ctx.localStorage.setItem;h.ctx.localStorage.setItem=(k,v)=>{if(JSON.parse(v).dirty)throw Error('quota');original(k,v)};await assert.rejects(vm.runInContext('applyReviewedBase()',h.ctx),/interrompida|armazenamento/);assert.equal(h.writes.length,0);assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),true)});
test('falha no backup após diário impede alterar base e enviar',async()=>{const h=await reviewedHarness({failKey:k=>k.startsWith('before-reconciliation-')});await assert.rejects(vm.runInContext('applyReviewedBase()',h.ctx),/interrompida/);assert.equal(h.ctx.data.transactions[0].id,'local');assert.equal(h.writes.length,0);assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),true)});

test('renovação interativa solicita somente leitura e compara sem enviar',async()=>{const h=harness({remote:true});h.ctx.BaseReconciliation=require('../base-reconciliation.js');let popup=0;h.ctx.auth={acquireTokenPopup:async request=>{popup++;assert.deepEqual(Array.from(request.scopes),['User.Read','Files.Read']);assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),true);return {accessToken:'synthetic',account:{}}},setActiveAccount(){}};await vm.runInContext('renewReconciliationReadAccess()',h.ctx);assert.equal(popup,1);assert.equal(h.writes.length,0);assert.equal(h.ctx.data.transactions[0].id,'local')});
test('popup cancelado preserva base e bloqueio sem expor erro MSAL',async()=>{const h=harness({remote:true});h.ctx.auth={acquireTokenPopup:async()=>{throw Error('secret-token-private')}};await assert.rejects(vm.runInContext('renewReconciliationReadAccess()',h.ctx),e=>e.message.includes('Autenticação')&&!e.message.includes('secret'));assert.equal(h.writes.length,0);assert.equal(vm.runInContext('appSync.reviewLocked',h.ctx),true)});
test('envio bloqueado durante e após renovação de leitura',async()=>{const h=harness({remote:true});h.ctx.BaseReconciliation=require('../base-reconciliation.js');h.ctx.auth={acquireTokenPopup:async()=>{await assert.rejects(vm.runInContext('saveAppState()',h.ctx),/Conciliação/);return {accessToken:'synthetic'};}};await vm.runInContext('renewReconciliationReadAccess()',h.ctx);await assert.rejects(vm.runInContext('saveAppState()',h.ctx),/Conciliação/);assert.equal(JSON.parse(h.store.get('controle-financeiro-sync-v1')).reviewLocked,true);assert.equal(h.writes.length,0)});
test('Graph falha após renovar: bloqueio persistente sem escrita',async()=>{const h=harness({remote:true});h.ctx.auth={acquireTokenPopup:async()=>({accessToken:'synthetic'})};h.ctx.graph=async()=>{throw Object.assign(Error('OneDrive HTTP 403: permissão insuficiente'),{code:'GRAPH_PERMISSION'})};await assert.rejects(vm.runInContext('renewReconciliationReadAccess()',h.ctx),/403/);await assert.rejects(vm.runInContext('saveAppState()',h.ctx),/Conciliação/);assert.equal(JSON.parse(h.store.get('controle-financeiro-sync-v1')).reviewLocked,true);assert.equal(h.writes.length,0)});

for(const savedAt of ['2020-01-01T00:00:00Z','2030-01-01T00:00:00Z'])test('cópias divergentes exigem revisão independentemente da data '+savedAt,async()=>{
 const h=harness({remote:true});h.cloud.savedAt=savedAt;
 await assert.rejects(vm.runInContext('readAppState({force:true})',h.ctx),/divergem/);
 assert.equal(h.ctx.data.transactions[0].id,'local');assert.equal(h.writes.length,0);assert.equal(h.store.size,0);
 await vm.runInContext('useCloudState()',h.ctx);
 assert.equal(h.ctx.data.transactions[0].id,'local');assert.equal(h.writes.length,0);
 assert.equal(vm.runInContext('appConflictReview.cloud.savedAt',h.ctx),savedAt);
});
test('reconexão preserva alteração persistida por outra sessão durante download',async()=>{
 const h=harness({remote:true});h.ctx.data={transactions:[],sources:[]};
 let other=null;h.ctx.dbGet=async key=>key==='main'?other:null;
 const fetch=h.ctx.fetch;h.ctx.fetch=async(...args)=>{const result=await fetch(...args);other={transactions:[{id:'other-tab'}],sources:[]};return result};
 await assert.rejects(vm.runInContext('readAppState({force:true})',h.ctx),/mudaram durante a leitura/);
 assert.deepEqual(h.ctx.data,{transactions:[],sources:[]});assert.equal(h.writes.length,0);
});

const syncKey='controle-financeiro-sync-v1';
for(const action of ['init','login','checkAppState']){
 test(action+' não envia pendências com ETag coincidente em sessão de leitura',async()=>{
  const h=harness({remote:true});
  const original=structuredClone(h.ctx.data);
  vm.runInContext("appSync.dirty=true;appSync.etag='current';appReady=true",h.ctx);
  await vm.runInContext(action+'()',h.ctx);
  if(action==='checkAppState')await vm.runInContext('appReadTask',h.ctx);
  // Exercita também a leitura rápida com a mesma versão já em memória.
  await vm.runInContext('readAppState({force:true})',h.ctx);
  assert.deepEqual(h.writes,[]);
  assert.deepEqual(h.ctx.data,original);
  assert.equal(vm.runInContext('appSync.dirty',h.ctx),true);
 });
}
test('cópia vazia pode inspecionar a nuvem sem hidratar IndexedDB ou lançamentos',async()=>{
 const h=harness({remote:true});
 h.ctx.data={transactions:[],sources:[]};
 await vm.runInContext('init()',h.ctx);
 assert.equal(h.ctx.data.transactions.length,0);
 assert.equal(vm.runInContext('appRemote.value.data.transactions.length',h.ctx),1);
 assert.equal(h.store.has(syncKey),false);
 assert.deepEqual(h.writes,[]);
});
test('login invalida o callback de 3,5 segundos agendado antes da reconexão',async()=>{
 const h=harness({remote:true});
 h.ctx.data={transactions:[],sources:[]};
 let pending;
 h.ctx.setTimeout=(fn,ms)=>{if(ms===3500)pending=fn};
 await vm.runInContext('init()',h.ctx);
 await vm.runInContext('authorizeAppState()',h.ctx);
 await vm.runInContext('data.transactions[0].amount=90;dbSet("main",data)',h.ctx);
 assert.equal(typeof pending,'function');
 await vm.runInContext('login()',h.ctx);
 pending();
 await vm.runInContext('appSyncTask',h.ctx);
 assert.deepEqual(h.writes,[]);
 assert.equal(h.ctx.data.transactions[0].amount,90);
});
test('reconexão durante o backup impede o PUT da base e preserva o rascunho',async()=>{
 const h=harness({remote:true});
 h.ctx.data={transactions:[],sources:[]};
 await vm.runInContext('init()',h.ctx);
 await vm.runInContext('authorizeAppState()',h.ctx);
 await vm.runInContext('data.transactions[0].unknown={keep:true};dbSet("main",data)',h.ctx);
 const actual=h.ctx.authorizedWrite;
 let release,started;
 const sending=new Promise(resolve=>{started=resolve});
 h.ctx.authorizedWrite=async(...args)=>{const result=await actual(...args);await new Promise(resolve=>{release=resolve;started()});return result};
 const send=vm.runInContext('saveAppState()',h.ctx);
 const refused=assert.rejects(send,/Autorização de gravação encerrada/);
 await sending;
 const reconnect=vm.runInContext('login()',h.ctx);
 release();
 await refused;
 await reconnect;
 assert.equal(h.writes.length,1);
 assert.match(h.writes[0].p,/backup/);
 assert.equal(h.ctx.data.transactions[0].id,'cloud');
 assert.deepEqual(structuredClone(h.ctx.data.transactions[0].unknown),{keep:true});
 assert.equal(vm.runInContext('appSync.dirty',h.ctx),true);
});
test('autorização cancelada mantém somente leitura e não é compartilhada com outra aba',async()=>{
 const first=harness({remote:true}),second=harness({remote:true});
 for(const h of [first,second])await vm.runInContext("appSync.dirty=true;appSync.etag='current';init()",h.ctx);
 first.ctx.constructionWriteToken=async()=>{throw Error('Cancelada')};
 await assert.rejects(vm.runInContext('authorizeAppState()',first.ctx),/Cancelada/);
 assert.deepEqual(first.writes,[]);
 first.ctx.constructionWriteToken=async()=>'synthetic';
 await vm.runInContext('authorizeAppState()',first.ctx);
 await vm.runInContext('init()',second.ctx);
 assert.equal(first.writes.length,2);
 assert.deepEqual(second.writes,[]);
 assert.equal(vm.runInContext('appWriteEnabled()',second.ctx),false);
});

test('uma revisão iniciada em outra aba bloqueia a aba operacional antes do backup',async()=>{
 const editing=harness({remote:true}),review=harness({remote:true});
 editing.ctx.data={transactions:[],sources:[]};
 review.ctx.localStorage=editing.ctx.localStorage;
 await vm.runInContext('init()',editing.ctx);
 await vm.runInContext('authorizeAppState()',editing.ctx);
 await vm.runInContext('data.transactions[0].amount=91;dbSet("main",data)',editing.ctx);
 vm.runInContext("appSync.reviewLocked=true;appSync.dirty=true;saveSyncMeta()",review.ctx);
 await assert.rejects(vm.runInContext('saveAppState()',editing.ctx),/Outra aba está revisando/);
 assert.deepEqual(editing.writes,[]);
 assert.equal(editing.ctx.data.transactions[0].amount,91);
 assert.equal(vm.runInContext('appWriteEnabled()',editing.ctx),false);
});


test('edição posterior em outra aba preserva o bloqueio de revisão já persistido',async()=>{
 const h=harness({remote:true});
 h.ctx.data={transactions:[],sources:[]};
 await vm.runInContext('init()',h.ctx);
 await vm.runInContext('authorizeAppState()',h.ctx);
 h.store.set(syncKey,JSON.stringify({etag:'current',dirty:true,reviewLocked:true}));
 await vm.runInContext('data.transactions[0].amount=92;dbSet("main",data)',h.ctx);
 assert.equal(JSON.parse(h.store.get(syncKey)).reviewLocked,true);
 await assert.rejects(vm.runInContext('saveAppState()',h.ctx),/Conciliação/);
 assert.deepEqual(h.writes,[]);
 assert.equal(h.ctx.data.transactions[0].amount,92);
});

for(const phase of ['antes da autorização','durante o token','durante o download','antes da transação IndexedDB']){
 test('hidratação respeita revisão de outra aba '+phase,async()=>{
  const lockedMeta=JSON.stringify({etag:'current',dirty:false,reviewLocked:true,unknown:'preservar'});
  const lock=()=>h.store.set(syncKey,lockedMeta);
  const h=harness({remote:true,beforeDbWrite:phase==='antes da transação IndexedDB'?async key=>{if(key==='main')lock()}:null});
  const original={transactions:[],sources:[]};
  h.ctx.data=structuredClone(original);
  h.cloud.manual.transactions.push({id:'manual-nuvem'});
  await vm.runInContext('init()',h.ctx);
  let tokenCalls=0;
  h.ctx.constructionWriteToken=async()=>{tokenCalls++;if(phase==='durante o token')lock();return 'synthetic'};
  if(phase==='antes da autorização')lock();
  if(phase==='durante o download'){
   const fetch=h.ctx.fetch;
   h.ctx.fetch=async(...args)=>{const response=await fetch(...args);lock();return response};
  }
  await assert.rejects(vm.runInContext('authorizeAppState()',h.ctx),/Outra aba está revisando/);
  assert.equal(tokenCalls,phase==='antes da autorização'?0:1);
  assert.deepEqual(h.ctx.data,original);
  assert.deepEqual(h.ctx.manual.transactions,[]);
  assert.deepEqual(h.localWrites,[]);
  assert.deepEqual(h.manualWrites,[]);
  assert.deepEqual(h.writes,[]);
  assert.equal(h.store.get(syncKey),lockedMeta);
  assert.equal(vm.runInContext('appWriteEnabled()',h.ctx),false);
 });
}

test('a hidratação espera autorização nova quando outra aba já tem bloqueio exclusivo',async()=>{
 const h=harness({remote:true});
 h.ctx.data={transactions:[],sources:[]};
 await vm.runInContext('init()',h.ctx);
 h.ctx.navigator.locks.request=async(_,options,fn)=>{assert.equal(options.ifAvailable,true);return fn(null)};
 await assert.rejects(vm.runInContext('authorizeAppState()',h.ctx),/Outra aba está revisando ou carregando/);
 assert.deepEqual(h.localWrites,[]);
 assert.deepEqual(h.manualWrites,[]);
 assert.deepEqual(h.writes,[]);
 assert.equal(h.store.has(syncKey),false);
});

async function authorizedDirtyImportFixture(){
 const h=harness({remote:true});
 h.ctx.setTimeout=(fn,ms)=>{if(ms===3500)h.pending=fn;return ms};
 h.ctx.clearTimeout=ms=>{if(ms===3500)h.timerCleared=true};
 h.ctx.data={transactions:[],sources:[]};
 await vm.runInContext('init()',h.ctx);
 await vm.runInContext('authorizeAppState()',h.ctx);
 await vm.runInContext('data.transactions[0].amount=40;dbSet("main",data)',h.ctx);
 return h;
}

test('diagnóstico local preserva alteração pendente e bloqueia o envio disparado por checagem',async()=>{
 const h=await authorizedDirtyImportFixture();
 const meta=h.store.get(syncKey);
 assert.equal(typeof h.pending,'function');
 h.timerCleared=false;
 await vm.runInContext('data.transactionImportConflicts={fixture:{conflicts:[{code:"synthetic"}]}};dbSet("main",data,()=>{},{localOnly:true})',h.ctx);
 assert.equal(h.writes.length,0);
 assert.equal(h.timerCleared,true);
 h.pending();
 for(const event of ['focus','visibilitychange']){
  vm.runInContext('appLastCheck=0',h.ctx);
  h.events.get(event)();
  await vm.runInContext('appSyncTask||appReadTask',h.ctx);
 }
 await assert.rejects(vm.runInContext('authorizeAppState()',h.ctx),/Resolva as pendências/);
 await vm.runInContext('saveAppState()',h.ctx);
 assert.deepEqual(h.writes,[]);
 assert.equal(h.store.get(syncKey),meta);
 assert.equal(h.ctx.data.transactions[0].amount,40);
 assert.equal(h.localWrites.at(-1).value.transactionImportConflicts.fixture.conflicts.length,1);
 await vm.runInContext('delete data.transactionImportConflicts;dbSet("main",data)',h.ctx);
 h.pending();
 await vm.runInContext('saveAppState()',h.ctx);
 assert.deepEqual(h.writes,[]);
 await vm.runInContext('authorizeAppState()',h.ctx);
 assert.equal(h.writes.length,2);
 assert.equal(h.writes[1].value.data.transactions[0].amount,40);
 assert.equal(h.writes[1].value.data.transactionImportConflicts,undefined);
});

test('diagnóstico entre o backup e a última guarda bloqueia o PUT da base',async()=>{
 const h=await authorizedDirtyImportFixture();
 const actual=h.ctx.authorizedWrite;
 let continueWrite,waiting;
 const barrier=new Promise(resolve=>{waiting=resolve});
 h.ctx.authorizedWrite=async(path,body,etag,type,guard)=>{
  guard();
  if(!path.includes('backup'))await new Promise(resolve=>{continueWrite=resolve;waiting()});
  guard();
  return actual(path,body,etag,type,guard);
 };
 const send=vm.runInContext('saveAppState()',h.ctx);
 const blocked=assert.rejects(send,/Autorização de gravação encerrada/);
 await barrier;
 await vm.runInContext('data.transactionImportConflicts={fixture:{conflicts:[{}]}};dbSet("main",data,()=>{},{localOnly:true})',h.ctx);
 continueWrite();
 await blocked;
 assert.equal(h.writes.length,1);
 assert.match(h.writes[0].p,/backup/);
 assert.equal(h.writes[0].value.data.transactionImportConflicts,undefined);
 assert.equal(vm.runInContext('appSync.dirty&&appSync.etag==="current"',h.ctx),true);
 assert.equal(h.ctx.data.transactions[0].amount,40);
});

test('pedido já entregue mantém o payload anterior e revisão bloqueia novos envios',async()=>{
 const h=await authorizedDirtyImportFixture();
 const actual=h.ctx.authorizedWrite;
 let delivered,finishWrite;
 const submitted=new Promise(resolve=>{delivered=resolve});
 h.ctx.authorizedWrite=async(...args)=>{
  const result=await actual(...args);
  if(!args[0].includes('backup'))await new Promise(resolve=>{finishWrite=resolve;delivered()});
  return result;
 };
 const send=vm.runInContext('saveAppState()',h.ctx);
 await submitted;
 await vm.runInContext('data.transactions[0].amount=41;dbSet("main",data)',h.ctx);
 await vm.runInContext('data.transactionImportConflicts={fixture:{conflicts:[{}]}};dbSet("main",data,()=>{},{localOnly:true})',h.ctx);
 finishWrite();
 await send;
 await vm.runInContext('saveAppState()',h.ctx);
 assert.equal(h.writes.length,2);
 assert.equal(h.writes[1].value.data.transactions[0].amount,40);
 assert.equal(h.writes[1].value.data.transactionImportConflicts,undefined);
 assert.equal(h.ctx.data.transactions[0].amount,41);
 assert.equal(vm.runInContext('appSync.dirty&&appSync.etag==="saved"',h.ctx),true);
});

test('plano agrupado exige conferência e invalida escolhas, cópia e ETag alterados',async()=>{
 const h=await reviewedHarness(),run=code=>vm.runInContext(code,h.ctx);
 run('appConflictReview.choiceHistory=[{action:"prefer-local"}];delete appConflictReview.plan');
 await assert.rejects(run('applyReviewedBase()'),/confira o plano/);
 run('prepareReviewPlan(); appConflictReview.choices.extra="local"');
 await assert.rejects(run('applyReviewedBase()'),/confira o plano/);
 run('delete appConflictReview.choices.extra; prepareReviewPlan(); appConflictReview.cloud.data.transactions[0].amount=33');
 await assert.rejects(run('applyReviewedBase()'),/cópia comparada/);
 await run('comparePrivateBases()');
 run('for(const d of appConflictReview.report.differences)appConflictReview.choices[d.id]="local"; appConflictReview.choiceHistory=[{action:"prefer-local"}];prepareReviewPlan()');
 h.ctx.graph=async()=>({json:async()=>({id:'app-file',eTag:'stale'})});
 await assert.rejects(run('applyReviewedBase()'),/nuvem mudou/);
 assert.equal(h.writes.length,0);
 assert.ok(!h.localWrites.some(write=>write.key==='main'));
});
