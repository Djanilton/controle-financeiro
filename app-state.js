/* App-owned private database. Source documents are read only on explicit import. */
'use strict';
const APP_STATE_FILE='controle-financeiro-app.json',APP_SYNC_KEY='controle-financeiro-sync-v1';
const APP_RECONCILIATION_LOCK='controle-financeiro-reconciliation';
let appSync=loadJson(APP_SYNC_KEY,{etag:'',dirty:false}),appRemote=null,appSyncTask=null,appSaveTimer,appReady=false,appLoading=false,appRevision=0,appLastCheck=0,appSignature='',appSyncStatus='Dados deste dispositivo';
function appStateData(){const result={...data};for(const key of ['constructionSnapshot','constructionStatus','constructionImportedAt','constructionItemId','constructionEtag','financingConfig','constructionSyncError','financialBridgeError'])delete result[key];return {schema:1,data:result,manual:structuredClone(manual)}}
function appStateSignature(value=appStateData()){return JSON.stringify({data:value.data,manual:value.manual})}
let appStorageUnsafe=false, appLocalSavedAt=null, appVersionConflict=false;
function appStorageFailure(error){appStorageUnsafe=true;pauseAppWrites();appSyncStatus='Falha no armazenamento local. Alterações podem ser perdidas ao fechar o navegador. Exporte uma cópia antes de fechar.';toast(appSyncStatus);return error}
function persistedSyncMeta(){return JSON.parse(localStorage.getItem(APP_SYNC_KEY)||'null')}
function saveSyncMeta({clearReviewLock=false}={}){
 try{
  // Normal local edits must not clear a review started by another tab.
  if(!clearReviewLock&&persistedSyncMeta()?.reviewLocked)appSync.reviewLocked=true;
  localStorage.setItem(APP_SYNC_KEY,JSON.stringify(appSync));
 }catch(error){throw appStorageFailure(error)}
}
addEventListener('beforeunload',event=>{if(appStorageUnsafe){event.preventDefault();event.returnValue=''}});
function hasAppData(){return Object.values(data).some(value=>Array.isArray(value)&&value.length>0)||
 !!(data.payroll?.baseline?.length||data.payroll?.documents?.length||
    Object.values(data.sourceTables||{}).some(rows=>Array.isArray(rows)&&rows.length>0)||
    Object.values(manual).some(rows=>Array.isArray(rows)&&rows.length>0))}
// Deliberately in memory: Microsoft consent and cached accounts are not operational authorization.
let appWriteSession=null,appAuthorizationEpoch=0;
function pauseAppWrites(){appAuthorizationEpoch++;appWriteSession=null;clearTimeout(appSaveTimer)}
function appWriteSessionIsActive(session){
 return !!session&&session===appWriteSession&&session.account===user&&!appStorageUnsafe&&!globalThis.InvoiceReviewIntegrated?.active&&
 (!appSync.reviewLocked&&!appConflictLocked||session.review&&appReconcileSending);
}
function appSharedReviewLocked(){
 try{return !!persistedSyncMeta()?.reviewLocked}catch(error){throw appStorageFailure(error)}
}
function assertNoSharedAppReview(){
 if(appSharedReviewLocked())throw Error('Outra aba está revisando a base. Gravação bloqueada.');
}
function appWriteEnabled(session=appWriteSession){
 if(!appWriteSessionIsActive(session))return false;
 try{return session.review||!appSharedReviewLocked()}catch{return false}
}
function scheduleAppSave(session=appWriteSession){
 clearTimeout(appSaveTimer);
 if(appWriteEnabled(session)&&!session.review)appSaveTimer=setTimeout(()=>{if(appWriteEnabled(session))saveAppState().catch(appSyncError)},3500);
}
function appChanged(){if(globalThis.InvoiceReviewIntegrated?.active)return;if(!appReady||appLoading)return;const signature=appStateSignature();if(signature===appSignature)return;appSignature=signature;appRevision++;appSync.dirty=true;saveSyncMeta();scheduleAppSave()}
function appSyncError(e){if(appStorageUnsafe){toast(appSyncStatus);return}const status=e.message||String(e);if(appSyncStatus!==status){appSyncStatus=status;toast(status)}}
const appDbBefore=dbSet;dbSet=async function(key,value){if(key==='main')appChanged();try{await appDbBefore(key,value);if(key==='main')appLocalSavedAt=new Date().toISOString()}catch(error){throw appStorageFailure(error)}};
const appManualBefore=saveManual;saveManual=function(){try{appManualBefore();appLocalSavedAt=new Date().toISOString();appChanged()}catch(error){throw appStorageFailure(error)}};
const sourcesWorkbookBefore=importOneDriveWorkbook;importOneDriveWorkbook=async function(event){if(!event)return;return sourcesWorkbookBefore()};
async function appStateMetadata(){try{return await (await graph('/me/drive/root:/'+graphPath(CONSTRUCTION_FOLDER+'/'+APP_STATE_FILE),{silent:true})).json()}catch(e){if(e.message.includes('404'))return null;throw e}}
async function downloadAppState(item){
 const safeError=message=>Object.assign(new Error(message),{appDownloadSafe:true});
 const url=item['@microsoft.graph.downloadUrl'];
 let validUrl=false;try{validUrl=new URL(url).protocol==='https:'}catch{}
 if(!url||!validUrl)throw safeError('URL de leitura da base indisponível. Consulte novamente os metadados do OneDrive.');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),120000);
 try{
  const response=await fetch(url,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(response.status!==200)throw safeError('Download da base não concluído (HTTP '+response.status+'). Consulte novamente o OneDrive; a URL pode ter expirado.');
  const bytes=await response.arrayBuffer();
  if(Number.isFinite(item.size)&&bytes.byteLength!==item.size)throw safeError('Download incompleto da base. Os dados locais foram preservados.');
  const value=validateAppState(JSON.parse(new TextDecoder().decode(bytes)));
  const latest=await appStateMetadata();
  if(!item.eTag||latest?.id!==item.id||latest?.eTag!==item.eTag)throw safeError('A base mudou durante o download. Confira a versão da nuvem antes de continuar.');
  return value;
 }catch(error){if(error.name==='AbortError')throw safeError('Tempo de leitura da base excedido. Os dados locais foram preservados.');if(error.appDownloadSafe)throw error;throw safeError('Falha ao transferir ou interpretar a base. Os dados locais foram preservados; consulte novamente o OneDrive.')}finally{clearTimeout(timer)}
}
function validateAppState(value){if(![undefined,1].includes(value?.schema)||!value?.data||!Array.isArray(value.data.transactions)||!Array.isArray(value.data.sources)||!value.manual||!Array.isArray(value.manual.transactions))throw Error('Base privada do aplicativo inválida. Os dados deste dispositivo foram preservados.');return {...value,schema:1}}
async function readAppStorageStamp(){
 const saved=await dbGet('main');
 const manualRaw=localStorage.getItem('controle-financeiro-lancamentos-v1');
 return {
  hasMain:saved!=null||manualRaw!==null,
  signature:JSON.stringify([saved??null,manualRaw,localStorage.getItem(APP_SYNC_KEY)])
 };
}
async function readAppState({force=false}={}){
 if(globalThis.InvoiceReviewIntegrated?.active)return false;const writeSession=appWriteSession;await readyAuth();if(!user||appSync.reviewLocked)return false;if(!force&&Date.now()-appLastCheck<60000&&appRemote)return false;
 const account=user,item=await appStateMetadata();appLastCheck=Date.now();
 if(account!==user||globalThis.InvoiceReviewIntegrated?.active)return false;
 if(!item){
  appRemote=null;
  appSyncStatus='Arquivo remoto ausente. A cópia local foi preservada.';
  return false;
 }
 if(item.eTag===appSync.etag&&appRemote?.item?.id===item.id&&appRemote.item.eTag===item.eTag&&!writeSession)return false;

 const readSignature=appStateSignature();
 const localStamp=await readAppStorageStamp();
 const value=await downloadAppState(item);
 if(account!==user||globalThis.InvoiceReviewIntegrated?.active)return false;
 const currentStamp=await readAppStorageStamp();
 if(writeSession&&!writeSession.review)assertNoSharedAppReview();
 if(localStamp.signature!==currentStamp.signature||appStateSignature()!==readSignature)throw Error('Os dados locais mudaram durante a leitura da nuvem. Suas alterações foram preservadas; tente sincronizar novamente.');
 if(appSync.dirty&&appSync.etag!==item.eTag){if(!appSync.pendingSignature||appStateSignature(value)!==appSync.pendingSignature)throw Error('Há alterações neste dispositivo e outra versão na nuvem. Abra Configurações para conferir as cópias.');
  if(appWriteEnabled(writeSession)){appSync.etag=item.eTag;delete appSync.pendingSignature;saveSyncMeta()}}
 if(!appSync.dirty&&(hasAppData()||localStamp.hasMain)){
  if(appStateSignature(value)!==readSignature){
   appVersionConflict=true;
   throw Error('As cópias local e remota divergem. Compare as versões em Configurações antes de aplicar.');
  }
  appRemote={item,value};appVersionConflict=false;
  if(appWriteEnabled(writeSession)&&appSync.etag!==item.eTag){appSync.etag=item.eTag;saveSyncMeta()}
  appSyncStatus='Conteúdo local e remoto conferido nesta sessão.';
  return false;
 }
 appRemote={item,value};appVersionConflict=false;
 if(!appWriteEnabled(writeSession)||appSync.dirty){
  appSyncStatus=appSync.dirty?'Alterações locais preservadas. Autorize a gravação para sincronizar.':'Cópia da nuvem conferida em modo somente leitura.';
  return false;
 }
 // Serializa a hidratação com o início e a aplicação de uma revisão em outra aba.
 if(!navigator.locks)throw Error('Este navegador não oferece bloqueio seguro entre abas. Nenhuma base foi carregada.');
 return navigator.locks.request(APP_RECONCILIATION_LOCK,{ifAvailable:true},async lock=>{
  if(!lock)throw Error('Outra aba está revisando ou carregando a base. Gravação bloqueada.');
  assertNoSharedAppReview();
  const storageStamp=await readAppStorageStamp();
  if(storageStamp.signature!==localStamp.signature)throw Error('Os dados locais mudaram durante a recuperação. Alterações preservadas.');
  const assertHydrationAllowed=()=>{
   assertNoSharedAppReview();
   if(!appWriteSessionIsActive(writeSession)||appStateSignature()!==readSignature)
    throw Error('A sessão ou a base local mudou durante a recuperação. Alterações preservadas.');
  };
  const construction=Object.fromEntries(['constructionSnapshot','constructionStatus','constructionImportedAt','constructionItemId','constructionEtag','financingConfig'].filter(key=>data[key]!==undefined).map(key=>[key,data[key]]));
  const next={...value.data,...construction};
  appLoading=true;
  try{
   assertHydrationAllowed();
   await appDbBefore('main',next,assertHydrationAllowed);
   assertHydrationAllowed();
   data=next;
   manual=structuredClone(value.manual);
   appManualBefore();
   invalidateModel();
   appLocalSavedAt=new Date().toISOString();
   appSync={etag:item.eTag,dirty:false};
   saveSyncMeta();
   appSignature=appStateSignature();
   appSyncStatus='Sincronizado com o OneDrive';
   render();
   return true;
  }finally{appLoading=false}
 });
}
async function saveAppState({allowCreate=false}={}){
 const session=appWriteSession;
 if(!appWriteSessionIsActive(session)||!appReady||appLoading||!appSync.dirty||!user)return;if(appVersionConflict)throw Error('Compare as versões da base privada antes de gravar.');if(reportBusy){if(session.review)throw Error('Aguarde a importação terminar antes de aplicar.');scheduleAppSave(session);return}
 if(appSyncTask)return appSyncTask;
 const assertWritable=()=>{
  if(!appWriteSessionIsActive(session))throw Error('Autorização de gravação encerrada. Alterações locais preservadas.');
  if(!session.review)assertNoSharedAppReview();
 };
 appSyncTask=(async()=>{const revision=appRevision,current=await appStateMetadata();if((current?.eTag||'')!==(appSync.etag||''))throw Error('Outra sessão alterou a base. Suas alterações locais foram preservadas; confira em Configurações.');
  if(!current&&!allowCreate)throw Error('Arquivo remoto ausente. A criação exige autorização explícita.');
  const folder=await constructionFolder(),prefix='/me/drive/items/'+encodeURIComponent(folder.id)+':/';
  if(current&&!session.backupMade){const old=appRemote?.item?.id===current.id&&appRemote.item.eTag===current.eTag?appRemote.value:await downloadAppState(current);assertWritable();await authorizedWrite(prefix+'controle-financeiro-backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json:/content',JSON.stringify(old),null,undefined,assertWritable);session.backupMade=true}
  assertWritable();
  const payload={...appStateData(),savedAt:new Date().toISOString()};appSync.pendingSignature=appStateSignature(payload);saveSyncMeta();const saved=await authorizedWrite(current?'/me/drive/items/'+encodeURIComponent(current.id)+'/content':prefix+APP_STATE_FILE+':/content',JSON.stringify(payload),current?.eTag||null,undefined,assertWritable);if(user!==session.account)return;appRemote={item:saved,value:payload};if(!saved.eTag)throw Error('Envio sem ETag confirmado. Resultado incerto; confira a versão da nuvem antes de repetir.');appSync.etag=saved.eTag;appSync.dirty=appRevision!==revision;delete appSync.pendingSignature;saveSyncMeta();appSyncStatus=appSync.dirty?'Alterações locais aguardando sincronização':'Sincronizado com o OneDrive';if(appSync.dirty)scheduleAppSave(session)
 })().catch(error=>{if(appWriteSession===session)pauseAppWrites();throw error}).finally(()=>{appSyncTask=null});return appSyncTask;
}
async function connectAppState(){try{if(appSyncTask)await appSyncTask;await readAppState({force:true})}catch(e){appSyncError(e)}}
const stateLoginBefore=login;login=async function(){pauseAppWrites();pauseConstructionWrites();await stateLoginBefore();await connectAppState()};
const stateInitBefore=init;init=async function(){pauseAppWrites();pauseConstructionWrites();await stateInitBefore();try{const journal=await dbGet('reconciliation-journal');if(journal&&journal.stage!=='complete'){appSync.reviewLocked=true;appConflictLocked=true;appSyncStatus='Conciliação interrompida. Gravação bloqueada. Exporte a cópia de recuperação e compare novamente antes de aplicar.'}}catch(error){appStorageFailure(error);appSync.reviewLocked=true;appConflictLocked=true}appSignature=appStateSignature();appReady=true;await connectAppState()};
async function authorizeAppState(){
 if(globalThis.InvoiceReviewIntegrated?.active||appStorageUnsafe||appSync.reviewLocked||appConflictLocked)throw Error('Gravação bloqueada. Revise as cópias antes de sincronizar.');
 pauseAppWrites();
 const account=user,epoch=appAuthorizationEpoch;
 assertNoSharedAppReview();
 const token=await constructionWriteToken(true);
 assertNoSharedAppReview();
 if(!token||epoch!==appAuthorizationEpoch||!account||account!==user||globalThis.InvoiceReviewIntegrated?.active)throw Error('A sessão mudou. Autorize novamente.');
 const session={account};
 appWriteSession=session;
 try{
  if(appSyncTask)await appSyncTask;
  if(appReadTask)await appReadTask;
  assertNoSharedAppReview();
  await readAppState({force:true});
  assertNoSharedAppReview();
  if(!appWriteEnabled(session))return;
  if(!appRemote&&hasAppData()&&!appSync.etag&&!appVersionConflict){
   const absent=!(await appStateMetadata());
   if(!appWriteEnabled(session))return;
   if(!absent||!confirm('Criar a base privada no OneDrive a partir da cópia deste dispositivo?')){pauseAppWrites();return}
   appSync.dirty=true;saveSyncMeta();await saveAppState({allowCreate:true});
  }else if(!appRemote){pauseAppWrites();return}else await saveAppState();
  if(appWriteEnabled(session)&&typeof syncConstruction==='function')await syncConstruction(true);
  toast(appSyncStatus);render();
 }catch(error){if(appWriteSession===session)pauseAppWrites();throw error}
}
async function useCloudState(){return comparePrivateBases()}

async function exportStateBackup(previous=false){const value=previous?await dbGet('before-cloud-sync'):appStateData();if(!value)return toast('Nenhuma cópia anterior neste dispositivo.');const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));a.href=url;a.download='controle-financeiro-'+(previous?'copia-anterior':'backup')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
const stateSettingsBefore=settingsView;settingsView=function(){return stateSettingsBefore()+'<article class="card"><h2>Base privada do aplicativo</h2><p>'+esc(appSyncStatus)+'</p><p class="fine">A conexão começa somente em leitura. Use Autorizar e sincronizar para permitir envios nesta sessão. Reabrir ou reconectar exige nova autorização.</p><div class="actions"><button class="primary" id="authorizeAppState">Autorizar e sincronizar</button><button class="secondary" id="exportAppState">Exportar base completa</button><button class="secondary" id="exportPreviousState">Exportar cópia anterior deste dispositivo</button><button class="secondary" id="useCloudState">Revisar versão da nuvem</button></div></article>'};
const stateAttachBefore=attach;attach=function(){stateAttachBefore();$('authorizeAppState')?.addEventListener('click',()=>authorizeAppState().catch(appSyncError));$('exportAppState')?.addEventListener('click',()=>exportStateBackup());$('exportPreviousState')?.addEventListener('click',()=>exportStateBackup(true));$('useCloudState')?.addEventListener('click',()=>useCloudState().catch(appSyncError))};
function checkAppState(){if(globalThis.InvoiceReviewIntegrated?.active)return;if(!appReady||!user||document.hidden||!navigator.onLine||appSyncTask||Date.now()-appLastCheck<60000)return;appLastCheck=Date.now();(appSync.dirty&&appWriteEnabled()?saveAppState():readAppState({force:true})).catch(appSyncError)}
setInterval(checkAppState,60000);addEventListener('focus',checkAppState);document.addEventListener('visibilitychange',checkAppState);
let appReadTask=null;const appReaderBefore=readAppState;readAppState=function(options){if(appReadTask)return appReadTask;appReadTask=appReaderBefore(options).finally(()=>{appReadTask=null});return appReadTask};

let appConflictReview=null,appConflictLocked=false,appReconcileSending=false,appApplying=false;
const conflictSaveBefore=saveAppState;saveAppState=async function(options){if((appConflictLocked||appSync.reviewLocked)&&!appReconcileSending)throw Error('Conciliação em revisão. Gravação bloqueada; exporte e revise as cópias.');return conflictSaveBefore(options)};
async function publishAppReviewLock(){
 pauseAppWrites();
 appConflictLocked=true;
 const persistLock=()=>{appSync.reviewLocked=true;saveSyncMeta()};
 if(navigator.locks)await navigator.locks.request(APP_RECONCILIATION_LOCK,{},persistLock);
 else persistLock();
}
async function renewReconciliationReadAccess(){
 await publishAppReviewLock();
 try{await readyAuth();const result=await auth.acquireTokenPopup({scopes:['User.Read','Files.Read'],...(user?{account:user}:{})});if(!result?.accessToken)throw Error('missing token');if(result.account){user=result.account;auth.setActiveAccount?.(user)}}catch{throw Error('Autenticação: renovação de leitura não concluída. Permita a janela Microsoft e tente novamente. Nenhuma gravação foi realizada.')}return comparePrivateBases();
}
async function comparePrivateBases(){if(appComparisonTask)return appComparisonTask;appComparisonTask=comparePrivateBasesRead();try{return await appComparisonTask}catch(error){if(error.code?.startsWith('GRAPH_')||error.code==='READ_AUTH_REQUIRED')throw error;const message=String(error.message||'');if(/URL de leitura|Download|download|transferir|Tempo de leitura|base mudou/i.test(message))throw Error('Download: leitura incompleta, URL indisponível/expirada ou versão alterada. Os dados locais foram preservados; compare novamente.');if(/base local mudou/.test(message))throw Error('Conciliação: a base local mudou durante a leitura. Compare novamente.');throw Error('Conciliação: comparação não concluída. Confira conexão, armazenamento e formato da base. Os dados locais foram preservados.')}finally{appComparisonTask=null;appComparisonProgress='';const el=$('comparisonProgress');if(el)el.textContent=''}}
let appComparisonTask=null,appComparisonProgress='',appReviewPage=0;
function compareBasesResponsive(local,cloud){if(typeof Worker==='undefined')return Promise.reject(Error('Comparação em segundo plano indisponível neste navegador.'));return new Promise((resolve,reject)=>{const worker=new Worker('./base-reconciliation-worker.js'),timer=setTimeout(()=>{worker.terminate();reject(Error('Tempo de comparação excedido.'))},180000);const finish=()=>{clearTimeout(timer);worker.terminate()};worker.onmessage=({data})=>{if(data.progress){appComparisonProgress='Comparando '+data.progress.processed+' de '+data.progress.total;const el=$('comparisonProgress');if(el)el.textContent=appComparisonProgress}else{finish();data.error?reject(Error('Comparação interrompida.')):resolve(data.report)}};worker.onerror=()=>{finish();reject(Error('Falha no processo de comparação.'))};try{worker.postMessage({local,cloud})}catch{finish();reject(Error('Não foi possível iniciar a comparação.'))}})}
async function comparePrivateBasesRead(){await publishAppReviewLock();if(appSyncTask)await appSyncTask;const item=await appStateMetadata();if(!item)throw Error('Base da nuvem não encontrada. Nenhuma gravação realizada.');appComparisonProgress='Lendo e preparando comparação…';render();const local=structuredClone(appStateData()),signature=appStateSignature(local),cloud=await downloadAppState(item);if(appStateSignature()!==signature)throw Error('A base local mudou durante a comparação. Compare novamente.');const report=await compareBasesResponsive(local,cloud);if(appStateSignature()!==signature)throw Error('A base local mudou durante a comparação. Compare novamente.');appReviewPage=0;appConflictReview={local,cloud,etag:item.eTag,signature,report,choices:{}};render()}
function serializeConflictExport(value){return new Promise((resolve,reject)=>{const worker=new Worker('./base-reconciliation-worker.js'),timer=setTimeout(()=>{worker.terminate();reject(Error('Exportação excedeu o tempo limite.'))},180000);const finish=()=>{clearTimeout(timer);worker.terminate()};worker.onmessage=({data})=>{finish();data.blob?resolve(data.blob):reject(Error('Falha na exportação.'))};worker.onerror=()=>{finish();reject(Error('Falha na exportação.'))};try{worker.postMessage({operation:'export',value})}catch{finish();reject(Error('Falha na exportação.'))}})}
async function exportConflictCopy(kind){if(!appConflictReview)throw Error('Compare as bases primeiro.');let value=kind==='proposal'?BaseReconciliation.consolidate(appConflictReview.report,appConflictReview.choices):kind==='report'?appConflictReview.report:appConflictReview[kind];const url=URL.createObjectURL(await serializeConflictExport(value)),a=document.createElement('a');a.href=url;a.download='base-revisao-'+kind+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function conflictPreview(value){return JSON.stringify(value,(_,v)=>typeof v==='string'?v.slice(0,300):Array.isArray(v)?v.slice(0,3):v)}
function conflictReviewView(){const review=appConflictReview;return `<article class="card"><h2>Conciliação da base privada</h2><p>Comparação somente de leitura. Cópias e relatórios contêm dados privados: guarde-os com segurança. Sem base comum, um registro exclusivo pode representar exclusão; escolha explicitamente.</p><p id="comparisonProgress" role="status">${esc(appComparisonProgress)}</p><button id="comparePrivateBases">Comparar local e nuvem</button><button id="renewReconciliationReadAccess">Renovar acesso de leitura Microsoft</button>${review?`<p>${review.report.differences.length} diferenças; gravação bloqueada durante revisão. Prévia limitada; exporte as cópias para ver o conteúdo integral.</p><div class="actions"><button id="reviewPrev">Anterior</button><span>Página ${appReviewPage+1} de ${Math.max(1,Math.ceil(review.report.differences.length/50))}</span><button id="reviewNext">Próxima</button></div><div class="table-wrap"><table><tbody>${review.report.differences.slice(appReviewPage*50,(appReviewPage+1)*50).map((d,offset)=>{const i=appReviewPage*50+offset;return `<tr><td>${esc(d.id)}</td><td>${esc(d.type)}</td><td><pre>${esc(conflictPreview(d.local))}</pre></td><td><pre>${esc(conflictPreview(d.cloud??d.candidates))}</pre></td><td><select data-review-choice="${i}"><option value="">Revisar</option><option value="local" ${review.choices[d.id]==='local'?'selected':''}>Local (ou exclusão)</option><option value="cloud" ${review.choices[d.id]==='cloud'?'selected':''}>Nuvem (ou exclusão)</option></select></td></tr>`}).join('')}</tbody></table></div><div class="actions">${['local','cloud','report','proposal'].map(k=>`<button data-review-export="${k}">Exportar ${k}</button>`).join('')}</div><p>Exportar proposta não aplica nem envia dados. O botão de aplicação exige confirmação explícita e reconfere a versão da nuvem.</p>`:''}</article>`};
const conflictAttachBefore=attach;attach=function(){conflictAttachBefore();$('reviewPrev')?.addEventListener('click',()=>{appReviewPage=Math.max(0,appReviewPage-1);render()});$('reviewNext')?.addEventListener('click',()=>{appReviewPage=Math.min(Math.max(0,Math.ceil(appConflictReview.report.differences.length/50)-1),appReviewPage+1);render()});$('renewReconciliationReadAccess')?.addEventListener('click',()=>renewReconciliationReadAccess().catch(appSyncError));$('comparePrivateBases')?.addEventListener('click',()=>comparePrivateBases().catch(appSyncError));document.querySelectorAll('[data-review-choice]').forEach(el=>el.addEventListener('change',()=>{appConflictReview.choices[appConflictReview.report.differences[Number(el.dataset.reviewChoice)].id]=el.value}));document.querySelectorAll('[data-review-export]').forEach(el=>el.addEventListener('click',async()=>{try{await exportConflictCopy(el.dataset.reviewExport)}catch(error){appSyncError(error)}}))};
async function applyReviewedBase(){
 if(appComparisonTask)throw Error('Aguarde a comparação terminar antes de aplicar.');if(appApplying)throw Error('Aplicação já em andamento.');
 if(!navigator.locks)throw Error('Este navegador não oferece bloqueio seguro entre abas. Exporte as cópias e utilize um navegador compatível.');
 return navigator.locks.request(APP_RECONCILIATION_LOCK,{ifAvailable:true},async lock=>{if(!lock)throw Error('Outra aba está aplicando uma conciliação. Aguarde e compare novamente.');appApplying=true;try{return await applyReviewedBaseLocked()}finally{appApplying=false}})
}
async function applyReviewedBaseLocked(){
 const review=appConflictReview;if(!review)throw Error('Compare as bases primeiro.');
 const approved=validateAppState(BaseReconciliation.consolidate(review.report,review.choices));
 if(appStateSignature()!==review.signature)throw Error('A base local mudou. Compare novamente.');
 const item=await appStateMetadata();if(item?.eTag!==review.etag)throw Error('A nuvem mudou. Compare novamente.');
 if(!confirm('Aplicar a proposta revisada neste dispositivo e sincronizar com OneDrive? As duas cópias serão guardadas antes da gravação.'))return;
 if(globalThis.InvoiceReviewIntegrated?.active||appStorageUnsafe)throw Error('Gravação indisponível nesta sessão.');
 pauseAppWrites();
 const account=user,epoch=appAuthorizationEpoch;
 const token=await constructionWriteToken(true);
 if(!token||epoch!==appAuthorizationEpoch||!account||account!==user||globalThis.InvoiceReviewIntegrated?.active)throw Error('A sessão mudou. Compare novamente.');
 const session={account,review:true};
 appWriteSession=session;
 const journal={stage:'prepared',local:review.local,cloud:review.cloud,approved,etag:review.etag,choices:structuredClone(review.choices)};
 appSync.reviewLocked=true;appConflictLocked=true;
 try{
 saveSyncMeta();
 await appDbBefore('reconciliation-journal',journal);
 await appDbBefore('before-reconciliation-'+Date.now(),journal);
 if(appStateSignature()!==review.signature)throw Error('A base local mudou durante o backup. Compare novamente.');
 const current=await appStateMetadata();if(appStateSignature()!==review.signature)throw Error('A base local mudou. Compare novamente.');if(current?.eTag!==review.etag)throw Error('A nuvem mudou durante o backup. Compare novamente.');
 if(appWriteSession!==session||account!==user||globalThis.InvoiceReviewIntegrated?.active)throw Error('A sessão mudou. Compare novamente.');
 appLoading=true;
 const next={...data,...approved.data};await appDbBefore('main',next);manual=structuredClone(approved.manual);appManualBefore();data=next;appLocalSavedAt=new Date().toISOString();invalidateModel();appSync.etag=review.etag;appSync.dirty=true;appRemote={item:current,value:review.cloud};appRevision++;appSignature=appStateSignature();saveSyncMeta();
 await appDbBefore('reconciliation-journal',{...journal,stage:'local-applied'});
 appLoading=false;appVersionConflict=false;appReconcileSending=true;await saveAppState();appReconcileSending=false;
 if(appSync.dirty)throw Error('Existem alterações posteriores ao envio. Compare novamente antes de concluir.');
 await appDbBefore('reconciliation-journal',{stage:'complete'});
 appSync.reviewLocked=false;appConflictLocked=false;saveSyncMeta({clearReviewLock:true});appConflictReview=null;render();
 }catch(error){appSync.reviewLocked=true;appConflictLocked=true;appSyncStatus='Conciliação interrompida. Não feche sem exportar a cópia de recuperação. Compare novamente; não force a substituição.';try{saveSyncMeta()}catch{}throw Error(appSyncStatus)}finally{if(appWriteSession===session)pauseAppWrites();appLoading=false;appReconcileSending=false}

}
async function exportReconciliationJournal(){const journal=await dbGet('reconciliation-journal');if(!journal||journal.stage==='complete')throw Error('Nenhuma recuperação pendente.');const url=URL.createObjectURL(new Blob([JSON.stringify(journal)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='conciliacao-recuperacao-privada.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function conflictApplyView(){return '<button id="exportReconciliationJournal">Exportar cópia de recuperação privada</button>'+(appConflictReview?'<article class="card"><button id="applyReviewedBase">Aplicar proposta revisada e sincronizar</button></article>':'')};
const reviewAttachBefore=attach;attach=function(){reviewAttachBefore();$('exportReconciliationJournal')?.addEventListener('click',()=>exportReconciliationJournal().catch(appSyncError));$('applyReviewedBase')?.addEventListener('click',()=>applyReviewedBase().catch(appSyncError))};
