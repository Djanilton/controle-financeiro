/* Auditoria de interface com contexto completamente novo, sem fontes financeiras. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium,launchOptions}=require('./browser-runtime.cjs');
const root=path.resolve(__dirname,'..'),output=path.join(root,'artifacts','ui-audit');
const viewports=[{name:'desktop',width:1440,height:900},{name:'mobile',width:390,height:844}];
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
async function inspect(page,kind,tab){
 const controls=await page.locator('#view button').evaluateAll(elements=>elements.map(el=>{
  const style=getComputedStyle(el),rect=el.getBoundingClientRect();
  return {id:el.id||null,label:(el.getAttribute('aria-label')||el.textContent||'').trim().replace(/\s+/g,' ').slice(0,90),
    disabled:el.disabled,visible:style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0};
 }));
 await page.screenshot({path:path.join(output,kind+'-'+tab+'.png'),animations:'disabled'});
 return {viewport:kind,tab,heading:await page.locator('#pageTitle').textContent(),buttons:controls,
   horizontalOverflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2)};
}
(async()=>{
 fs.mkdirSync(output,{recursive:true});
 const server=http.createServer(serve);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch(launchOptions()),report={schema:'cf-ui-audit-synthetic-v1',viewports:[],errors:[],externalRequests:0};
 try{
  for(const viewport of viewports){
   const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},serviceWorkers:'block'});
   const page=await context.newPage(),errors=[],external=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/*',route=>{
    if(new URL(route.request().url()).origin===origin)return route.continue();
    external.push(route.request().method());return route.abort();
   });
   await page.goto(origin+'/',{waitUntil:'load'});
   await page.waitForFunction(()=>typeof appReady!=='undefined'&&appReady,{timeout:15000});
   const keys=await page.locator('#nav button[data-tab]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-tab')));
   assert.ok(keys.length>=10,'Esperadas pelo menos dez áreas de navegação');
   assert.equal(new Set(keys).size,keys.length,'Área de navegação duplicada');
   const rows=[];
   for(const tab of keys){
    if(tab==='cardInvoices')continue; // Conferência tem inicialização isolada, testada em outra sessão.
    const nav=page.locator('#nav button[data-tab="'+tab+'"]');
    if(viewport.name==='mobile'&&!(await nav.isVisible())){
      const toggle=page.locator('#menuButton');
      if(await toggle.isVisible())await toggle.click();
    }
    await nav.click({timeout:10000});
    await page.waitForTimeout(120);
    assert.ok((await page.locator('#nav button[data-tab="'+tab+'"]').getAttribute('class')).includes('active'),'Aba não ativa: '+tab);
    rows.push(await inspect(page,viewport.name,tab));
   }
   // Preferências de navegação podem mudar, mas não devem aparecer transações reais num contexto novo.
   const privateData=await page.evaluate(()=>({transactions:data.transactions?.length||0,manual:manual.transactions?.length||0,loggedIn:!!user}));
   assert.deepEqual(privateData,{transactions:0,manual:0,loggedIn:false});
   assert.deepEqual(errors,[],'Erros de JavaScript na navegação');
   assert.deepEqual(external,[],'Solicitação externa não prevista');
   report.viewports.push({name:viewport.name,size:[viewport.width,viewport.height],tabs:keys,inspected:rows});
   await context.close();
  }
  // A conferência deve abrir em modo isolado antes de qualquer rotina financeira operacional.
  const isolated=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'}),page=await isolated.newPage(),isolationErrors=[];
  page.on('pageerror',e=>isolationErrors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin+'/?mode=invoice-review');
  await page.waitForFunction(()=>typeof appReady!=='undefined'&&appReady&&!!globalThis.InvoiceReviewIntegrated?.active,{timeout:15000});
  await page.locator('iframe[title="Conferência integrada de faturas"]').waitFor({state:'attached'});
  report.isolated={active:true,iframe:true};
  await page.screenshot({path:path.join(output,'desktop-conciliacao-isolada.png'),animations:'disabled'});
  assert.deepEqual(isolationErrors,[],'Erro na inicialização isolada');
  await isolated.close();
  fs.writeFileSync(path.join(output,'inventario-sintetico.json'),JSON.stringify(report,null,2)+'\n');
  console.log('AUDITORIA VISUAL SINTETICA APROVADA: '+report.viewports.map(v=>v.name+'='+v.inspected.length+' abas').join('; ')+', conciliação isolada, nenhuma chamada externa.');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
})().catch(e=>{console.error(e);process.exitCode=1});
