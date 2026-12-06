const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium,launchOptions}=require('./browser-runtime.cjs');
(async()=>{const root=path.resolve(__dirname,'..'),server=http.createServer((req,res)=>{let file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)&&file!==root)return res.writeHead(403).end();if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();res.setHeader('Content-Type',/\.(?:m?js)$/.test(file)?'text/javascript':file.endsWith('.css')?'text/css':'text/html');fs.createReadStream(file).pipe(res)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch(launchOptions()),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],reads=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/vendor/msal-browser.min.js',route=>route.fulfill({contentType:'text/javascript',body:`window.authCalls={initialize:0,redirect:0,popup:0};window.msal={PublicClientApplication:class{async initialize(){authCalls.initialize++}async handleRedirectPromise(){authCalls.redirect++;return null}getAllAccounts(){return [{username:'teste@example.com',homeAccountId:'test'}]}getActiveAccount(){return this.active}setActiveAccount(a){this.active=a}async acquireTokenSilent(){return {accessToken:'isolated-test'}}async loginPopup(){authCalls.popup++;throw Error('Popup inesperado')}}};`}));
await page.route('https://graph.microsoft.com/**',route=>{reads.push(route.request().url());return route.fulfill({status:route.request().url().includes('/search')?200:404,contentType:'application/json',body:route.request().url().includes('/search')?JSON.stringify({value:[]}):JSON.stringify({error:'isolated test: no private files'})})});
try{const base='http://127.0.0.1:'+server.address().port;await page.goto(base+'/?area=construction');await page.waitForFunction(()=>typeof appReady!=='undefined'&&appReady);await page.waitForFunction(()=>document.getElementById('accountBadge').textContent.includes('teste@example.com'));assert.equal(await page.locator('#quickImport').count(),0);assert.equal(await page.locator('[data-tab="import"]').count(),0);assert.ok(reads.some(x=>x.includes('controle-financeiro-app.json')));await page.locator('[data-tab="settings"]').click();await page.locator('[data-settings-section="sync"]').click();assert.equal(await page.locator('#reportPaths').count(),0);assert.equal(await page.locator('#authorizeAppState').count(),1);await page.screenshot({path:path.join(os.tmpdir(),'controle-settings-sync.png')});await page.locator('[data-settings-section="imports"]').click();assert.equal(await page.locator('[name="reportsFolder"]').count(),1);assert.equal(await page.locator('#microsoftLogin').count(),0);await page.locator('[name="reportsFolder"]').fill('Teste/Relatórios');await page.locator('#reportPaths button').click();assert.equal(await page.locator('[name="reportsFolder"]').inputValue(),'Teste/Relatórios');await page.locator('#chooseFiles').click();assert.equal(await page.locator('#chooseAppBackup').count(),1);await page.locator('[data-tab="payroll"]').click();assert.ok((await page.locator('#accountBadge').textContent()).includes('teste@example.com'));await page.goto(base+'/?area=import');await page.waitForSelector('#reportPaths');assert.equal(await page.locator('[name="reportsFolder"]').inputValue(),'Teste/Relatórios');assert.equal(await page.locator('[data-settings-section="imports"]').getAttribute('aria-pressed'),'true');await page.screenshot({path:path.join(os.tmpdir(),'controle-settings-imports.png')});await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.ok(await page.locator('.shell').evaluate(e=>e.getBoundingClientRect().width)>300);await page.screenshot({path:path.join(os.tmpdir(),'controle-settings-mobile.png')});await page.evaluate(async()=>{appStateMetadata=async()=>({id:'synthetic',eTag:'review-etag'});downloadAppState=async()=>({schema:1,data:{transactions:[{id:'synthetic',description:'Teste',date:'2030-01-01',amount:10}],sources:[]},manual:{transactions:[]}});await comparePrivateBases()});await page.locator('[data-settings-section="sync"]').click();assert.equal(await page.locator('[data-review-export="local"]').count(),1);await page.locator('[data-settings-section="imports"]').click();assert.equal(await page.locator('#comparePrivateBases').count(),0);await page.locator('[data-settings-section="sync"]').click();assert.equal(await page.locator('#comparePrivateBases').count(),1);assert.ok(await page.locator('[data-review-choice]').count()>0);assert.equal(await page.evaluate(()=>appSync.reviewLocked),true);
const before=await page.evaluate(async()=>{
 const row={id:'local-synth',kind:'Despesa',description:'Compra sintética',date:'2030-01-15',dueDate:'2030-01-15',amount:10,account:'Conta sintética',card:'Cartão A'};
 const other={...row,id:'other-synth',description:'Outra compra',date:'2030-02-06',dueDate:'2030-02-06'};
 data.transactions=[row,other];
 data.transactionImports={Despesa:{transactions:[{...row,id:'layer-synth',description:'Camada sintética'}]}};
 downloadAppState=async()=>({schema:1,data:{...data,transactions:[other,{...row,amount:15,card:'Cartão B'}],transactionImports:{Despesa:{transactions:[{...row,id:'layer-synth',description:'Camada alterada'}]}}},manual:structuredClone(manual)});
 const signature=appStateSignature();
 await comparePrivateBases();
 return signature;
});
await page.locator('[data-review-filter="month"]').selectOption('2030-01');
assert.match(await page.locator('.review-table').innerText(),/Compra sintética[\s\S]*Cartão A[\s\S]*Cartão B[\s\S]*Valor/);
assert.doesNotMatch(await page.locator('.review-table').innerText(),/Camada sintética/);
await page.locator('[data-review-json] summary').click();
await page.locator('[data-review-json] pre').getByText('local-synth',{exact:false}).waitFor({state:'visible'});
await page.locator('[data-review-filter="scope"]').selectOption('importacoes');
assert.match(await page.locator('.review-table').innerText(),/Camada sintética/);
assert.equal(await page.locator('#keepFilteredReviewLocal').count(),0);
await page.locator('[data-review-filter="type"]').selectOption('alterado-ou-conflitante');
assert.equal(await page.locator('#keepFilteredReviewLocal').count(),0);
await page.locator('[data-review-filter="layer"]').selectOption('Despesa');
page.once('dialog',dialog=>dialog.accept());
await page.locator('#keepFilteredReviewLocal').click();
assert.equal(await page.locator('[data-review-choice]').inputValue(),'local');
await page.locator('[data-review-filter="scope"]').selectOption('operacional');
page.once('dialog',dialog=>dialog.accept());
await page.locator('#keepFilteredReviewLocal').click();
await page.locator('[data-review-filter="scope"]').selectOption('outros');
await page.locator('[data-review-filter="type"]').selectOption('');
await page.locator('[data-review-filter="month"]').selectOption('');
for(const row of await page.locator('[data-review-choice]').all())await row.selectOption('local');
await page.locator('[data-review-filter="scope"]').selectOption('operacional');
await page.locator('#prepareReviewPlan').click();
assert.equal(await page.evaluate(()=>!!appConflictReview.plan),true,await page.evaluate(()=>appSyncStatus+' '+JSON.stringify(appConflictReview.report.differences.map(d=>[d.id,d.type,appConflictReview.choices[d.id]]))));
assert.match(await page.locator('#reviewPlanSummary').innerText(),/Local[\s\S]*Nuvem[\s\S]*Proposta/i);
const syntheticCaptures=path.join(root,'artifacts','ui-audit');
fs.mkdirSync(syntheticCaptures,{recursive:true});
await page.evaluate(()=>scrollTo(0,0));
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
await page.screenshot({path:path.join(syntheticCaptures,'cf-rev010-plano-mobile.png'),fullPage:true});
assert.equal(await page.locator('.review-table').evaluate(table=>table.getBoundingClientRect().width<=innerWidth),true);
await page.setViewportSize({width:1440,height:1000});
await page.evaluate(()=>scrollTo(0,0));
await page.screenshot({path:path.join(syntheticCaptures,'cf-rev010-plano-desktop.png'),fullPage:true});
assert.deepEqual(await page.evaluate(async()=>{
 const results=[];
 for(const fn of [()=>saveAppState(),()=>replaceTransactionTail([{kind:'Despesa',date:'2030-01-15'}])]){
  try{await fn();results.push('unexpected')}catch(error){results.push(error.message.includes('Conciliação em revisão'))}
 }
 return {results,signature:appStateSignature()};
}),{results:[true,true],signature:before});
const download=page.waitForEvent('download');await page.locator('[data-review-export="report"]').click();assert.equal((await download).suggestedFilename(),'base-revisao-report.json');await page.reload();assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('controle-financeiro-sync-v1')).reviewLocked),true);const auth=await page.evaluate(()=>authCalls);assert.equal(auth.initialize,1);assert.equal(auth.redirect,1);assert.equal(auth.popup,0);assert.deepEqual(errors,[]);console.log(JSON.stringify({browser:'passed',auth,automaticPrivateSync:true,errors}));}finally{await browser.close();server.closeAllConnections();server.close()}})().catch(e=>{console.error(e);process.exitCode=1});
