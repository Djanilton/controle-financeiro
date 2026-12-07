const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium,launchOptions}=require('./browser-runtime.cjs');
(async()=>{const root=path.resolve(__dirname,'..'),server=http.createServer((req,res)=>{let file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)&&file!==root)return res.writeHead(403).end();if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();res.setHeader('Content-Type',/\.(?:m?js)$/.test(file)?'text/javascript':file.endsWith('.css')?'text/css':'text/html');fs.createReadStream(file).pipe(res)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch(launchOptions()),context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[],reads=[],requestMethods=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/vendor/msal-browser.min.js',route=>route.fulfill({contentType:'text/javascript',body:`window.authCalls={initialize:0,redirect:0,popup:0};window.msal={PublicClientApplication:class{async initialize(){authCalls.initialize++}async handleRedirectPromise(){authCalls.redirect++;return null}getAllAccounts(){return [{username:'teste@example.com',homeAccountId:'test'}]}getActiveAccount(){return this.active}setActiveAccount(a){this.active=a}async acquireTokenSilent(){return {accessToken:'isolated-test'}}async loginPopup(){authCalls.popup++;throw Error('Popup inesperado')}}};`}));
await page.route('https://graph.microsoft.com/**',route=>{reads.push(route.request().url());requestMethods.push(route.request().method());return route.fulfill({status:route.request().url().includes('/search')?200:404,contentType:'application/json',body:route.request().url().includes('/search')?JSON.stringify({value:[]}):JSON.stringify({error:'isolated test: no private files'})})});
try{const base='http://127.0.0.1:'+server.address().port;await page.goto(base+'/?area=construction');await page.waitForFunction(()=>typeof appReady!=='undefined'&&appReady);await page.waitForFunction(()=>document.getElementById('accountBadge').textContent.includes('teste@example.com'));assert.equal(await page.locator('#quickImport').count(),0);assert.equal(await page.locator('[data-tab="import"]').count(),0);assert.ok(reads.some(x=>x.includes('controle-financeiro-app.json')));await page.locator('[data-tab="settings"]').click();await page.locator('[data-settings-section="sync"]').click();assert.equal(await page.locator('#reportPaths').count(),0);assert.equal(await page.locator('#authorizeAppState').count(),1);await page.screenshot({path:path.join(os.tmpdir(),'controle-settings-sync.png')});await page.locator('[data-settings-section="imports"]').click();assert.equal(await page.locator('[name="reportsFolder"]').count(),1);assert.equal(await page.locator('#microsoftLogin').count(),0);await page.locator('[name="reportsFolder"]').fill('Teste/Relatórios');await page.locator('#reportPaths button').click();assert.equal(await page.locator('[name="reportsFolder"]').inputValue(),'Teste/Relatórios');await page.locator('#chooseFiles').click();assert.equal(await page.locator('#chooseAppBackup').count(),1);await page.locator('[data-tab="payroll"]').click();assert.ok((await page.locator('#accountBadge').textContent()).includes('teste@example.com'));await page.goto(base+'/?area=import');await page.waitForSelector('#reportPaths');assert.equal(await page.locator('[name="reportsFolder"]').inputValue(),'Teste/Relatórios');assert.equal(await page.locator('[data-settings-section="imports"]').getAttribute('aria-pressed'),'true');await page.screenshot({path:path.join(os.tmpdir(),'controle-settings-imports.png')});await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.ok(await page.locator('.shell').evaluate(e=>e.getBoundingClientRect().width)>300);await page.screenshot({path:path.join(os.tmpdir(),'controle-settings-mobile.png')});await page.locator('[data-settings-section="imports"]').click();const expectedWindow=await page.evaluate(()=>CandidateUpdate.window12(today));assert.equal(await page.locator('#candidateFrom').inputValue(),expectedWindow.from);assert.equal(await page.locator('#candidateTo').inputValue(),expectedWindow.to);const signature=await page.evaluate(()=>appStateSignature()),networkBaseline=requestMethods.length;const X=require('../vendor/xlsx.full.min.js'),names=['despesas-2026-10-22-22-30-11.xlsx','receitas-2026-10-22-22-33-58.xlsx','transferências-2026-10-22-22-35-10.xlsx'];await page.locator('#candidateFiles').setInputFiles(names.map((name,i)=>{const book=X.utils.book_new();X.utils.book_append_sheet(book,X.utils.json_to_sheet([{'Descrição':'Sintético '+i,'Vencimento':'2026-10-10','Valor':10+i,'Conta':'Conta','Origem':'Conta','Destino':i===2?'Outra':''}]),'Relatório');return {name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(X.write(book,{type:'buffer',bookType:'xlsx'}))}}));await page.waitForFunction(()=>candidateSourceAudit.length===3);await page.locator('#candidateControls summary').click();for(let i=0;i<3;i++){await page.locator('#candidateCount'+i).fill('1');await page.locator('#candidateTotal'+i).fill(String(10+i))}await page.locator('#candidateAsOf').fill('2026-10-25');await page.locator('#candidateProfile').fill('test');await page.locator('#candidateComplete').check();await page.locator('#buildCandidateUpdate').click();await page.waitForFunction(()=>candidatePreview!==null);assert.equal(await page.evaluate(()=>appStateSignature()),signature);assert.equal(await page.evaluate(()=>candidatePreview.passed),true);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.evaluate(()=>candidatePreview.candidate.data.transactions.length),3);assert.equal(await page.evaluate(()=>appSync.reviewLocked),true);const exportEvent=page.waitForEvent('download');await page.locator('[data-candidate-export="candidate"]').click();assert.equal((await exportEvent).suggestedFilename(),'atualizacao-candidate-privada.json');const reviewEvent=page.waitForEvent('download');await page.locator('[data-candidate-export="review"]').click();const reviewDownload=await reviewEvent,reviewBuffer=fs.readFileSync(await reviewDownload.path());assert.equal(JSON.parse(reviewBuffer).schema,'candidate-review-v1');await page.reload();await page.waitForFunction(()=>typeof appReady!=='undefined'&&appReady);await page.waitForSelector('#candidateRecoveryFile');await page.locator('#candidateRecoveryFile').setInputFiles({name:'revisao-sintetica.json',mimeType:'application/json',buffer:reviewBuffer});await page.waitForFunction(()=>candidatePreview?.restored===true);assert.equal(await page.evaluate(()=>appStateSignature()),signature);assert.equal(await page.evaluate(()=>appSync.reviewLocked),true);assert.equal(await page.locator('#candidateDirectMcp').isDisabled(),true);const stale=await page.evaluate(async()=>{data.transactions.push({id:'synthetic-extra',kind:'Despesa',amount:1});try{await exportCandidateUpdate('candidate');return false}catch{return true}finally{data.transactions.pop()}});assert.equal(stale,true);await page.locator('#undoCandidateUpdate').click();assert.equal(await page.evaluate(()=>candidatePreview.undone),true);assert.equal(await page.evaluate(()=>appStateSignature()),signature);assert.equal(await page.evaluate(()=>candidatePreview.passed),false);const badReview=JSON.parse(reviewBuffer);badReview.preview.summary.removed='<img src=x onerror="window.candidateInjected=true">';await page.locator('#candidateRecoveryFile').setInputFiles({name:'revisao-invalida-sintetica.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(badReview))});await page.waitForFunction(()=>candidateMessage.includes('Formato'));assert.equal(await page.evaluate(()=>window.candidateInjected),undefined);await page.locator('#candidateFiles').setInputFiles({name:'amostra-sintetica.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schema:'minhas-financas-source-report-v1',poc:{sampleOnly:true},complete:false}))});await page.waitForFunction(()=>candidateMessage.includes('OBSERVATION_CAPTURE_REQUIRED'));assert.equal(await page.evaluate(()=>candidatePreview),null);assert.equal(await page.evaluate(()=>appStateSignature()),signature);assert.equal(await page.evaluate(()=>appSync.reviewLocked),true);assert.ok(requestMethods.slice(networkBaseline).every(method=>method==='GET'));const raced=await page.evaluate(async()=>{const oldCompute=computeCandidate,signature=appStateSignature();let calls=0,error='';computeCandidate=async()=>{calls++;throw Error('Unexpected worker')};$('candidateFiles').value='';for(let i=0;i<3;i++){$('candidateCount'+i).value='1';$('candidateTotal'+i).value='1'}candidateSelectedFiles=[{name:'synthetic-race.json',arrayBuffer:async()=>{data.transactions.push({id:'synthetic-race'});return new TextEncoder().encode(JSON.stringify({profileId:'test'})).buffer}}];try{await buildCandidateUpdate()}catch(e){error=e.message}finally{data.transactions.pop();computeCandidate=oldCompute}return {calls,blocked:error.includes('mudaram durante a leitura'),preserved:signature===appStateSignature()}});assert.deepEqual(raced,{calls:0,blocked:true,preserved:true});
assert.equal(await page.locator('#applyCandidateLocal').isDisabled(),true);
const integratedEngine=await page.evaluate(()=>typeof CandidateUpdate.previewReviewed==='function');
const applicationSignature=await page.evaluate(async allowManagedLink=>{
 const dueDate=allowManagedLink?'2026-10-10':'2026-09-30';
 const linked={id:'synthetic-existing-link',kind:'Despesa',description:'Aplicação sintética 0',date:dueDate,dueDate,
  amount:10,cashAmount:10,account:'Conta',metadata:{keep:'synthetic'},minhasFinancas:{profileId:'test',remoteId:'opaque-fixture',occurrenceMonth:'2026-10'}};
 data.transactions=[linked];
 data.transactionImports={Despesa:{cutoff:'2026-10-01',transactions:[linked]}};
 await appDbBefore('main',data);
 return appStateSignature();
},integratedEngine);
const failedWrite=await page.evaluate(async()=>{
 const original=await dbGet('main'),journal=await dbGet(CANDIDATE_LOCAL_JOURNAL);
 try{
  await candidateLocalStorageWrite(JSON.stringify(original),{...original,transactions:[]},
   [[CANDIDATE_LOCAL_JOURNAL,{stage:'bad-write'}],['synthetic-uncloneable',()=>{}]],()=>{});
  return false;
 }catch{
  return JSON.stringify(await dbGet('main'))===JSON.stringify(original)&&
   JSON.stringify(await dbGet(CANDIDATE_LOCAL_JOURNAL))===JSON.stringify(journal);
 }
});
assert.equal(failedWrite,true);
await page.locator('#candidateFiles').setInputFiles(names.map((name,i)=>{
 const book=X.utils.book_new();X.utils.book_append_sheet(book,X.utils.json_to_sheet([{'Descrição':'Aplicação sintética '+i,'Vencimento':'2026-10-10','Valor':10+i,'Conta':'Conta','Origem':'Conta','Destino':i===2?'Outra':''}]),'Relatório');
 return {name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(X.write(book,{type:'buffer',bookType:'xlsx'}))};
}));
await page.waitForFunction(()=>candidateSourceAudit.length===3);
await page.locator('#candidateAsOf').fill('2026-10-25');
await page.locator('#candidateFrom').fill('2026-10-01');
await page.locator('#candidateTo').fill('2026-10-31');
await page.locator('#candidateProfile').fill('test');
await page.locator('#candidateComplete').check();
await page.locator('#candidateControls').evaluate(el=>el.open=true);
for(let i=0;i<3;i++){await page.locator('#candidateCount'+i).fill('1');await page.locator('#candidateTotal'+i).fill(String(10+i))}
await page.locator('#buildCandidateUpdate').click();
await page.waitForFunction(()=>candidateLocalProof!==null||candidateMessage||candidatePreview?.conflicts.length);
assert.equal(await page.evaluate(()=>!!candidateLocalProof),true,await page.evaluate(()=>candidateMessage||JSON.stringify(candidatePreview?.conflicts)));
const sibling=await page.context().newPage();
await sibling.route('https://graph.microsoft.com/**',r=>r.abort());
await sibling.goto(base+'/?area=import');
const originalMetadata=await sibling.evaluate(()=>{
 const original=localStorage.getItem('controle-financeiro-sync-v1'),next=JSON.parse(original);
 next.etag='changed-by-other-tab';localStorage.setItem('controle-financeiro-sync-v1',JSON.stringify(next));
 return original;
});
await page.locator('#applyCandidateLocal').click();
await page.waitForFunction(()=>candidateLocalStatus.includes('ETag'));
assert.equal(await page.evaluate(()=>appStateSignature()),applicationSignature);
await sibling.evaluate(v=>localStorage.setItem('controle-financeiro-sync-v1',v),originalMetadata);
await sibling.close();
const priorMeta=await page.evaluate(()=>appSync.etag);
await page.evaluate(()=>{candidateLocalStatus='';appSync.etag='changed-after-preview'});
await page.locator('#applyCandidateLocal').click();
await page.waitForFunction(()=>candidateLocalStatus.includes('ETag'));
assert.equal(await page.evaluate(()=>appStateSignature()),applicationSignature);
await page.evaluate(v=>appSync.etag=v,priorMeta);
page.once('dialog',d=>d.accept());
await page.locator('#applyCandidateLocal').click();
await page.waitForFunction(()=>candidateLocalStatus.startsWith('Candidata aplicada'));
assert.equal(await page.evaluate(async()=>(await dbGet('main')).transactions.length),integratedEngine?3:4);
assert.equal(await page.evaluate(async()=>(await dbGet(CANDIDATE_LOCAL_JOURNAL)).baseSignature),applicationSignature);
assert.equal(await page.evaluate(()=>appSync.reviewLocked),true);
assert.deepEqual(await page.evaluate(async()=>{
 const row=(await dbGet('main')).transactions.find(t=>t.id==='synthetic-existing-link');
 return [row.minhasFinancas.remoteId,row.metadata.keep];
}),['opaque-fixture','synthetic']);
await page.reload();await page.waitForFunction(()=>appReady);
assert.equal(await page.evaluate(()=>appSync.reviewLocked),true);
assert.equal(await page.locator('#applyCandidateLocal').isDisabled(),true);
page.once('dialog',d=>d.accept());
await page.locator('#undoCandidateLocal').click();
await page.waitForFunction(()=>candidateLocalStatus.startsWith('Cópia anterior restaurada'));
assert.equal(await page.evaluate(()=>appStateSignature()),applicationSignature);
assert.equal(await page.evaluate(async()=>(await dbGet(CANDIDATE_LOCAL_JOURNAL)).stage),'rolled-back');
assert.ok(requestMethods.slice(networkBaseline).every(method=>method==='GET'));
const auth=await page.evaluate(()=>authCalls);assert.equal(auth.initialize,1);assert.equal(auth.redirect,1);assert.equal(auth.popup,0);assert.deepEqual(errors,[]);console.log(JSON.stringify({browser:'passed',auth,existingBaseReadPreserved:true,mcpAutomaticSync:false,errors}));}finally{await browser.close();server.closeAllConnections();server.close()}})().catch(e=>{console.error(e);process.exitCode=1});
