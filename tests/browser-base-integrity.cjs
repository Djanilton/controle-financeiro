/* Auditoria de interface com contexto completamente novo, sem fontes financeiras. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium,launchOptions}=require('./browser-runtime.cjs');
const root=path.resolve(__dirname,'..');
function serve(req,res){
 const pathname=new URL(req.url,'http://local.invalid').pathname;
 let file=path.resolve(root,'.'+decodeURIComponent(pathname));
 if(!file.startsWith(root+path.sep)&&file!==root)return res.writeHead(403).end();
 if(!fs.existsSync(file))return res.writeHead(404).end();
 if(fs.statSync(file).isDirectory())file=path.join(file,'index.html');
 if(!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();
 res.setHeader('Content-Type',/\.m?js$/.test(file)?'text/javascript':/\.css$/.test(file)?'text/css':/\.json$/.test(file)?'application/json':'text/html');
 fs.createReadStream(file).pipe(res);
}


async function verifyCachedReconnection(browser,origin,width){
 const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();
 const requests=[],errors=[];
 const original={transactions:[{id:'synthetic-local',unknown:{retained:true}}],sources:[]};
 const manual={transactions:[{id:'synthetic-manual'}],loans:[],investments:[]};
 const cloud=JSON.stringify({schema:1,data:{transactions:[{id:'synthetic-cloud'}],sources:[]},manual});
 page.on('pageerror',error=>errors.push(error.message));
 await context.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===origin){
   if(url.pathname==='/reconnect-fixture')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
   if(url.pathname.endsWith('/msal-browser.min.js'))return route.fulfill({contentType:'application/javascript',body:
    `window.msal={PublicClientApplication:class{async initialize(){}async handleRedirectPromise(){}getAllAccounts(){return [{username:'synthetic@example.test'}]}setActiveAccount(){}async acquireTokenSilent(r){window.scopes.push(r.scopes);return {accessToken:'synthetic-only',scopes:['Files.Read','Files.ReadWrite']}}}};`});
   return route.continue();
  }
  requests.push(request.method());
  if(request.method()!=='GET')return route.abort();
  if(url.hostname==='synthetic-download.test')return route.fulfill({body:cloud});
  if(url.hostname==='graph.microsoft.com'&&url.pathname.endsWith('controle-financeiro-app.json'))
   return route.fulfill({json:{id:'synthetic-item',eTag:'synthetic-version','@microsoft.graph.downloadUrl':'https://synthetic-download.test/base'}});
  return route.fulfill({status:404});
 });
 try{
  console.log('Reconexão sintética',width);
  await page.goto(origin+'/reconnect-fixture');
  await page.evaluate(async({original,manual})=>{
   localStorage.setItem('controle-financeiro-lancamentos-v1',JSON.stringify(manual));
   localStorage.setItem('controle-financeiro-sync-v1',JSON.stringify({etag:'synthetic-version',dirty:true}));
   localStorage.setItem('controle-financeiro-preferencias-v1',JSON.stringify({clientId:'synthetic-client'}));
   await new Promise((resolve,reject)=>{
    const request=indexedDB.open('controle-financeiro',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('data');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
     const db=request.result,tx=db.transaction('data','readwrite');
     tx.objectStore('data').put(original,'main');
     tx.objectStore('data').put({synthetic:'preserve'},'before-cloud-sync');
     tx.oncomplete=()=>{db.close();resolve()};
     tx.onerror=()=>reject(tx.error);
    };
   });
  },{original,manual});
  // Install before navigating so bootstrap mutations cannot go unnoticed.
  await page.addInitScript(()=>{
   window.auditWrites=[];window.scopes=[];
   for(const name of ['put','add','delete','clear']){
    const old=IDBObjectStore.prototype[name];
    IDBObjectStore.prototype[name]=function(...args){
     if(this.transaction.db.name==='controle-financeiro')auditWrites.push(name);
     return old.apply(this,args);
    };
   }
   for(const name of ['setItem','removeItem','clear']){
    const old=Storage.prototype[name];
    Storage.prototype[name]=function(key,...args){
     if(name==='clear'||/controle-financeiro-(lancamentos|sync|saldos-obra|construcao)/.test(key))auditWrites.push(name);
     return old.apply(this,arguments);
    };
   }
  });
  await page.clock.install();
  await page.goto(origin+'/?area=settings');
  await page.waitForFunction(()=>globalThis.readBaseIntegrity&&appReady&&!invoiceIntegratedInitializing);
  await page.evaluate(async()=>{
   await login();await connectAppState();
   dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.fastForward(130000);
  assert.ok(requests.length>0,JSON.stringify(await page.evaluate(()=>({account:!!user,client:!!settings.clientId,auth:!!auth,status:appSyncStatus,scopes}))));
  assert.ok(requests.every(method=>method==='GET'));
  assert.deepEqual(await page.evaluate(()=>scopes.flat()),await page.evaluate(()=>scopes.flat().filter(s=>s==='User.Read'||s==='Files.Read')));
  const state=await page.evaluate(async()=>({main:await dbGet('main'),backup:await dbGet('before-cloud-sync'),manual:JSON.parse(localStorage.getItem('controle-financeiro-lancamentos-v1')),writes:auditWrites,authorized:appWriteEnabled()}));
  assert.deepEqual(state,{main:original,backup:{synthetic:'preserve'},manual,writes:[],authorized:false});
  assert.deepEqual(errors,[]);
  await page.locator('[data-settings-section="sync"]').click();
  const captures=path.join(root,'artifacts','ui-audit');
  fs.mkdirSync(captures,{recursive:true});
  await page.screenshot({path:path.join(captures,'reconexao-leitura-'+width+'.png'),fullPage:true,animations:'disabled'});
  await page.locator('[data-settings-section="imports"]').click();
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:10000}),page.locator('#exportAppState').click({timeout:8000})]);
  assert.equal(download.suggestedFilename(),'controle-financeiro-backup.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(await download.path(),'utf8')).data.transactions,original.transactions);
  console.log('Reconexão com conta em cache e exportação sintética aprovadas:',width);
 }finally{await context.close()}
}


async function verifyConcurrentHydration(browser,origin){
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const page=await context.newPage(),other=await context.newPage();
 const syncKey='controle-financeiro-sync-v1',manualKey='controle-financeiro-lancamentos-v1',requests=[];
 const bank={schema:1,data:{transactions:[{id:'synthetic-hydration'}],sources:[],importLogCleanup:{version:1}},manual:{transactions:[{id:'synthetic-manual'}],loans:[],investments:[]}};
 const lock={etag:'synthetic-version',dirty:false,reviewLocked:true};
 await context.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===origin){
   if(url.pathname==='/review-fixture')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Revisão sintética</title>'});
   if(url.pathname.endsWith('/msal-browser.min.js'))return route.fulfill({contentType:'application/javascript',body:
    `window.msal={PublicClientApplication:class{async initialize(){}async handleRedirectPromise(){}getAllAccounts(){return [{username:'synthetic@example.test'}]}setActiveAccount(){}async acquireTokenSilent(){return {accessToken:'synthetic-only'}}}};`});
   return route.continue();
  }
  requests.push(req.method());
  if(req.method()!=='GET')return route.abort();
  if(url.hostname==='synthetic-download.test')return route.fulfill({json:bank});
  if(url.hostname==='graph.microsoft.com'&&url.pathname.endsWith('controle-financeiro-app.json'))
   return route.fulfill({json:{id:'synthetic-item',eTag:'synthetic-version','@microsoft.graph.downloadUrl':'https://synthetic-download.test/base'}});
  return route.fulfill({status:404});
 });
 try{
  await other.goto(origin+'/review-fixture');
  await page.goto(origin+'/?area=settings');
  await page.waitForFunction(()=>appReady&&!invoiceIntegratedInitializing);
  await page.locator('[data-settings-section="sync"]').click();
  await page.evaluate(()=>dbSet('before-cloud-sync',{synthetic:'preserve'}));
  const clickAuthorize=()=>page.locator('#authorizeAppState').click();
  await other.evaluate(({syncKey,lock})=>localStorage.setItem(syncKey,JSON.stringify(lock)),{syncKey,lock});
  await clickAuthorize();
  await page.waitForFunction(()=>appSyncStatus.includes('Outra aba está revisando'));
  const blocked=await page.evaluate(async({syncKey,manualKey})=>({
   main:(await dbGet('main'))??null,backup:await dbGet('before-cloud-sync'),manual:localStorage.getItem(manualKey),meta:JSON.parse(localStorage.getItem(syncKey)),transactions:data.transactions
  }),{syncKey,manualKey});
  assert.deepEqual(blocked,{main:null,backup:{synthetic:'preserve'},manual:null,meta:lock,transactions:[]});
  assert.ok(requests.every(method=>method==='GET'));
  const captures=path.join(root,'artifacts','ui-audit');
  fs.mkdirSync(captures,{recursive:true});
  await page.screenshot({path:path.join(captures,'revisao-concorrente-hidratacao.png'),fullPage:true,animations:'disabled'});
  await other.evaluate(key=>localStorage.removeItem(key),syncKey);
  await other.evaluate(()=>new Promise(started=>{
   window.fixtureLockDone=navigator.locks.request('controle-financeiro-reconciliation',()=>new Promise(resolve=>{
    window.releaseFixtureLock=resolve;
    started();
   }));
  }));
  await clickAuthorize();
  await page.waitForFunction(()=>appSyncStatus.includes('Outra aba está revisando ou carregando'));
  assert.equal(await page.evaluate(async()=>(await dbGet('main'))??null),null);
  await other.evaluate(async()=>{window.releaseFixtureLock();await window.fixtureLockDone});
  await clickAuthorize();
  await page.waitForFunction(()=>data.transactions.some(row=>row.id==='synthetic-hydration'));
  const recovered=await page.evaluate(()=>dbGet('main'));
  for(const [key,value] of Object.entries(bank.data))assert.deepEqual(recovered[key],value);
  assert.deepEqual(await page.evaluate(()=>dbGet('before-cloud-sync')),{synthetic:'preserve'});
  assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),manualKey),bank.manual);
  assert.ok(requests.every(method=>method==='GET'));
  console.log('Hidratação em duas abas: com revisão, main/manual/backup/metadados preservados. Sem revisão, autorização hidrata com zero PUT.');
 }finally{await context.close()}
}

async function verifyAtomicReportReview(browser,origin){
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const external=[],errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  if(new URL(route.request().url()).origin===origin)return route.continue();
  external.push(route.request().method());return route.abort();
 });
 try{
  await page.clock.install();
  await page.goto(origin+'/?area=import');
  await page.waitForFunction(()=>appReady&&!invoiceIntegratedInitializing);
  await page.locator('[data-settings-section="imports"]').click();
  const before=await page.evaluate(async()=>{
   data.transactions=[{id:'synthetic-review-row',kind:'Despesa',description:'Compra sintética',date:'2030-09-01',dueDate:'2030-09-01',amount:10,cashAmount:10,account:'Conta fictícia',expenseType:'Fixa',minhasFinancas:{profileId:'fixture',remoteId:'item',occurrenceMonth:'2030-09'}}];
   data.initialBalances=[{account:'Conta fictícia',year:2030,amount:50}];
   data.netWorth=[{date:'2030-09-01',total:123}];data.customPrivateField={synthetic:true};
   user={username:'synthetic@example.test'};appWriteSession={account:user};appSync.dirty=false;appSync.etag='synthetic-prior-etag';
   window.attemptedWrites=0;
   authorizedWrite=async()=>{attemptedWrites++;throw Error('unexpected write')};
   appSignature=appStateSignature();
   data.customPrivateField.previousLocalEdit=true;
   await dbSet('main',data);
   return {data:structuredClone(data),dirty:appSync.dirty,etag:appSync.etag,timerArmed:!!appSaveTimer};
  });
  assert.equal(before.dirty,true);assert.equal(before.timerArmed,true);
  const X=require('../vendor/xlsx.full.min.js'),book=X.utils.book_new();
  X.utils.book_append_sheet(book,X.utils.aoa_to_sheet([['Descrição','Vencimento','Valor','Conta','Tipo de Despesa'],['Compra sintética','2030-09-01',10,'Conta fictícia','Variável']]),'Despesas');
  X.utils.book_append_sheet(book,X.utils.aoa_to_sheet([['Descrição']]),'Receitas');
  await page.locator('#fileInput').setInputFiles({name:'consolidado-sintetico.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from(X.write(book,{type:'buffer',bookType:'xlsx'}))});
  await page.getByRole('heading',{name:'Revisar reimportações de lançamentos'}).waitFor({timeout:8000}).catch(async error=>{console.error(await page.evaluate(()=>({toast:$('toast').textContent,tab,settingsSection,logs:data.reportLog?.map(r=>r.status)})));throw error});
  await page.clock.fastForward(8000);
  const result=await page.evaluate(async()=>{
   appLastCheck=0;dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));
   await (appSyncTask||appReadTask);
   await saveAppState();
   return {current:structuredClone(data),saved:await dbGet('main'),dirty:!!appSync.dirty,etag:appSync.etag,authorized:appWriteEnabled(),writes:attemptedWrites};
  });
  for(const state of [result.current,result.saved]){
   assert.equal(state.transactionImportConflicts['Planilha consolidada'].conflicts.length,1);
   assert.equal(state.reportLog[0].status,'Revisão necessária');
   delete state.transactionImportConflicts;
   if(before.data.reportLog)state.reportLog=state.reportLog.slice(1);else delete state.reportLog;
   assert.deepEqual(state,before.data);
  }
  assert.equal(result.dirty,true);assert.equal(result.etag,before.etag);assert.equal(result.authorized,false);assert.equal(result.writes,0);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  const captures=path.join(root,'artifacts','ui-audit');
  fs.mkdirSync(captures,{recursive:true});
  await page.getByText('Planilha consolidada · 1 pendência(s)',{exact:true}).click();
  await page.evaluate(()=>scrollTo(0,0));
  await page.screenshot({path:path.join(captures,'cf-rev007-reimportacao-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:path.join(captures,'cf-rev007-reimportacao-mobile.png'),fullPage:true});
  console.log('Revisão do consolidado: base e ETag preservados, alteração anterior pendente e zero gravações Graph com timer, foco e visibilidade.');
 }finally{await page.close()}
}

(async()=>{
 const server=http.createServer(serve);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch(launchOptions());
  await verifyAtomicReportReview(browser,'http://127.0.0.1:'+server.address().port);
  await verifyConcurrentHydration(browser,'http://127.0.0.1:'+server.address().port);
  for(const width of [1440,390]){
   const context=await browser.newContext({viewport:{width,height:900}});
   const page=await context.newPage();
   const origin='http://127.0.0.1:'+server.address().port,requests=[],errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin)return route.continue();
    requests.push({method:route.request().method(),path:decodeURIComponent(url.pathname)});
    if(url.hostname!=='graph.microsoft.com'||route.request().method()!=='GET'||url.pathname.endsWith('/content'))return route.abort();
    assert.equal(url.searchParams.get('$select'),'id,eTag,lastModifiedDateTime,file,folder');
    if(url.pathname.includes('dados-construcao'))return route.fulfill({status:404});
    return route.fulfill({json:{id:'synthetic-private-id',eTag:'secret-tag-example',file:{},lastModifiedDateTime:'2026-10-22T15:00:00Z'}});
   });
   await page.goto(origin+'/?area=settings');
   await page.waitForFunction(()=>globalThis.readBaseIntegrity&&appReady&&!invoiceIntegratedInitializing);
   await page.locator('[data-settings-section="sync"]').click();
   const output=page.locator('#baseIntegrityResult');
   const inspect=()=>page.locator('#inspectBaseIntegrity').click();
   await inspect();
   await output.getByText('Cópia local',{exact:true}).waitFor({timeout:4000}).catch(async error=>{console.error({output:await output.textContent(),errors});throw error});
   assert.equal(requests.length,0);
   const before=await page.evaluate(async()=>{
    const persisted={...data,transactions:[{id:'synthetic-only'}]};
    await dbSet('main',persisted);
    await dbSet('before-cloud-sync',{data:{},manual:{}});
    appSync.dirty=true;appSync.etag='different-from-cloud';saveSyncMeta();
    user={synthetic:true};
    auth={acquireTokenSilent:async args=>{
     if(args.scopes.join(',')!=='User.Read,Files.Read')throw Error('Unexpected scopes');
     return {accessToken:'synthetic-only'};
    }};
    return {base:await dbGet('main'),manual:structuredClone(manual),meta:localStorage.getItem(APP_SYNC_KEY)};
   });
   await inspect();
   await output.getByText(/versão diferente da registrada/).waitFor();
   assert.match(await output.innerText(),/Backup inválido/);
   assert.match(await output.innerText(),/Ausente/);
   assert.doesNotMatch(await output.innerText(),/secret-tag-example|synthetic-private-id/);
   assert.equal(requests.length,2);
   const after=await page.evaluate(async()=>({base:await dbGet('main'),manual,meta:localStorage.getItem(APP_SYNC_KEY)}));
   assert.deepEqual(after,before);
   await page.evaluate(()=>{auth.acquireTokenSilent=async()=>{throw Error('expired')};});
   await inspect();
   await output.getByText(/Confira a sessão e o acesso de leitura/).first().waitFor();
   assert.equal(requests.length,2);
   assert.deepEqual(errors,[]);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
   const manifest=await page.locator('link[rel=manifest]').count();
   assert.equal(manifest,1);
   const worker=await page.evaluate(()=>!!navigator.serviceWorker?.controller);
   await page.context().setOffline(true);
   // The loaded page retains its local copy while disconnected.
   await inspect();
   await output.getByText(/sessão Microsoft ativa e ociosa/).waitFor();
   assert.deepEqual(await page.evaluate(()=>dbGet('main')),before.base);
   if(width===1440){
    const cold=await page.context().newPage();
    assert.equal(worker,false);
    await assert.rejects(cold.goto(origin+'/?area=settings'),/ERR_INTERNET_DISCONNECTED/);
    await cold.close();
   }
   await page.context().setOffline(false);
   await context.close();
   await verifyCachedReconnection(browser,origin,width);
  }
  console.log('Diagnóstico em desktop/mobile: botão acionado, metadados GET, ausência, ETag divergente, backup inválido e sessão expirada. Base/Storage preservados. Página aberta continua offline. Arranque a frio offline ausente.');
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
})().catch(error=>{console.error(error);process.exitCode=1});
