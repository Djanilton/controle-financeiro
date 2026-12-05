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

(async()=>{
 const server=http.createServer(serve);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch(launchOptions());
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
  }
  console.log('Diagnóstico em desktop/mobile: botão acionado, metadados GET, ausência, ETag divergente, backup inválido e sessão expirada. Base/Storage preservados. Página aberta continua offline. Arranque a frio offline ausente.');
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
})().catch(error=>{console.error(error);process.exitCode=1});
