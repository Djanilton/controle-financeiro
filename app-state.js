/* App-owned private database. Source documents are read only on explicit import. */
'use strict';
const APP_STATE_FILE='controle-financeiro-app.json',APP_SYNC_KEY='controle-financeiro-sync-v1';
const APP_RECONCILIATION_LOCK='controle-financeiro-reconciliation';
let appSync=loadJson(APP_SYNC_KEY,{etag:'',dirty:false}),appRemote=null,appSyncTask=null,appSaveTimer,appReady=false,appLoading=false,appRevision=0,appLastCheck=0,appSignature='',appSyncStatus='Dados deste dispositivo';
function appStateData(d=data,m=manual){const result={...d};for(const key of ['constructionSnapshot','constructionStatus','constructionImportedAt','constructionItemId','constructionEtag','financingConfig','constructionSyncError','financialBridgeError'])delete result[key];return {schema:1,data:result,manual:structuredClone(m)}}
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
const IMPORT_REVIEW_SYNC_PAUSED='Sincronização pausada. Resolva as pendências em Importações e autorize novamente.';
function hasPendingImportReview(){return Object.keys(data.transactionImportConflicts||{}).length>0}
function pauseAppWritesForImportReview(){pauseAppWrites();appSyncStatus=IMPORT_REVIEW_SYNC_PAUSED}
function assertNoPendingImportReview(){if(hasPendingImportReview())throw Error(IMPORT_REVIEW_SYNC_PAUSED)}
function appWriteSessionIsActive(session){
 return !!session&&session===appWriteSession&&session.account===user&&!appStorageUnsafe&&!globalThis.InvoiceReviewIntegrated?.active&&!hasPendingImportReview()&&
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
const appDbBefore=dbSet;
dbSet=async function(key,value,beforeWrite,{localOnly=false}={}){
 if(key==='main'&&localOnly)pauseAppWritesForImportReview();
 if(key==='main'&&!localOnly&&!beforeWrite)appChanged();
 try{await appDbBefore(key,value,beforeWrite);if(key==='main')appLocalSavedAt=new Date().toISOString()}
 catch(error){if(error.code==='REIMPORT_REVIEW_LOCKED')throw error;throw appStorageFailure(error)}
 if(key==='main'&&!localOnly&&beforeWrite)appChanged();
};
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
  const payload={...appStateData(),savedAt:new Date().toISOString()};appSync.pendingSignature=appStateSignature(payload);saveSyncMeta();const saved=await authorizedWrite(current?'/me/drive/items/'+encodeURIComponent(current.id)+'/content':prefix+APP_STATE_FILE+':/content',JSON.stringify(payload),current?.eTag||null,undefined,assertWritable);if(user!==session.account)return;appRemote={item:saved,value:payload};if(!saved.eTag)throw Error('Envio sem ETag confirmado. Resultado incerto; confira a versão da nuvem antes de repetir.');appSync.etag=saved.eTag;appSync.dirty=appRevision!==revision;delete appSync.pendingSignature;saveSyncMeta();appSyncStatus=hasPendingImportReview()?IMPORT_REVIEW_SYNC_PAUSED:appSync.dirty?'Alterações locais aguardando sincronização':'Sincronizado com o OneDrive';if(appSync.dirty)scheduleAppSave(session)
 })().catch(error=>{if(appWriteSession===session)pauseAppWrites();throw error}).finally(()=>{appSyncTask=null});return appSyncTask;
}
async function connectAppState(){try{if(appSyncTask)await appSyncTask;await readAppState({force:true})}catch(e){appSyncError(e)}}
const stateLoginBefore=login;login=async function(){pauseAppWrites();pauseConstructionWrites();await stateLoginBefore();await connectAppState()};
const stateInitBefore=init;init=async function(){pauseAppWrites();pauseConstructionWrites();await stateInitBefore();try{const journal=await dbGet('reconciliation-journal');if(journal&&journal.stage!=='complete'){appSync.reviewLocked=true;appConflictLocked=true;appSyncStatus='Conciliação interrompida. Gravação bloqueada. Exporte a cópia de recuperação e compare novamente antes de aplicar.'}}catch(error){appStorageFailure(error);appSync.reviewLocked=true;appConflictLocked=true}appSignature=appStateSignature();appReady=true;await connectAppState()};
async function authorizeAppState(){
 assertNoPendingImportReview();
 if(globalThis.InvoiceReviewIntegrated?.active||appStorageUnsafe||appSync.reviewLocked||appConflictLocked)throw Error('Gravação bloqueada. Revise as cópias antes de sincronizar.');
 pauseAppWrites();
 const account=user,epoch=appAuthorizationEpoch;
 assertNoSharedAppReview();
 const token=await constructionWriteToken(true);
 assertNoPendingImportReview();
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
function checkAppState(){if(globalThis.InvoiceReviewIntegrated?.active||hasPendingImportReview())return;if(!appReady||!user||document.hidden||!navigator.onLine||appSyncTask||Date.now()-appLastCheck<60000)return;appLastCheck=Date.now();(appSync.dirty&&appWriteEnabled()?saveAppState():readAppState({force:true})).catch(appSyncError)}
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
function compareBasesResponsive(local,cloud){if(typeof Worker==='undefined')return Promise.reject(Error('Comparação em segundo plano indisponível neste navegador.'));return new Promise((resolve,reject)=>{const worker=new Worker('./base-reconciliation-worker.js?v=cf-aud-rev011'),timer=setTimeout(()=>{worker.terminate();reject(Error('Tempo de comparação excedido.'))},180000);const finish=()=>{clearTimeout(timer);worker.terminate()};worker.onmessage=({data})=>{if(data.progress){appComparisonProgress='Comparando '+data.progress.processed+' de '+data.progress.total;const el=$('comparisonProgress');if(el)el.textContent=appComparisonProgress}else{finish();data.error?reject(Error('Comparação interrompida.')):resolve(data.report)}};worker.onerror=()=>{finish();reject(Error('Falha no processo de comparação.'))};try{worker.postMessage({local,cloud})}catch{finish();reject(Error('Não foi possível iniciar a comparação.'))}})}
async function comparePrivateBasesRead(){await publishAppReviewLock();if(appSyncTask)await appSyncTask;const item=await appStateMetadata();if(!item)throw Error('Base da nuvem não encontrada. Nenhuma gravação realizada.');if(typeof item.eTag!=='string'||!item.eTag.trim())throw Error('Versão da nuvem indisponível para revisão.');appComparisonProgress='Lendo e preparando comparação…';render();const localCandidateRevision=persistedSyncMeta()?.localCandidateRevision;if(localCandidateRevision!==appSync.localCandidateRevision)throw Error('Reabra para carregar a candidata aplicada em outra aba.');const local=structuredClone(appStateData()),signature=appStateSignature(local),cloud=await downloadAppState(item);if(appStateSignature()!==signature)throw Error('A base local mudou durante a comparação. Compare novamente.');const report=await compareBasesResponsive(local,cloud);if(appStateSignature()!==signature||persistedSyncMeta()?.localCandidateRevision!==localCandidateRevision)throw Error('A base local mudou durante a comparação. Compare novamente.');appReviewPage=0;appReviewFilters={scope:'operacional',type:'',month:'',layer:''};appConflictReview={local,cloud,etag:item.eTag,signature,localCandidateRevision,cloudSignature:JSON.stringify(cloud),report,choices:{},choiceHistory:[]};render()}
function serializeConflictExport(value){return new Promise((resolve,reject)=>{const worker=new Worker('./base-reconciliation-worker.js?v=cf-aud-rev011'),timer=setTimeout(()=>{worker.terminate();reject(Error('Exportação excedeu o tempo limite.'))},180000);const finish=()=>{clearTimeout(timer);worker.terminate()};worker.onmessage=({data})=>{finish();data.blob?resolve(data.blob):reject(Error('Falha na exportação.'))};worker.onerror=()=>{finish();reject(Error('Falha na exportação.'))};try{worker.postMessage({operation:'export',value})}catch{finish();reject(Error('Falha na exportação.'))}})}
async function exportConflictCopy(kind){if(!appConflictReview)throw Error('Compare as bases primeiro.');let value=kind==='proposal'?BaseReconciliation.consolidate(appConflictReview.report,appConflictReview.choices,{localReference:appConflictReview.localReference}):kind==='report'?appConflictReview.report:appConflictReview[kind];const url=URL.createObjectURL(await serializeConflictExport(value)),a=document.createElement('a');a.href=url;a.download='base-revisao-'+kind+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
const reviewTypes={
 'grupo-equivalente':'Grupo equivalente da camada',
 'alterado-ou-conflitante':'Alteração por identidade',
 'candidato-financeiro':'Candidato financeiro',
 'ambiguo':'Correspondência ambígua',
 'exclusivo-local-ou-exclusao':'Exclusivo local',
 'exclusivo-nuvem-ou-exclusao':'Exclusivo na nuvem',
 'campo-conflitante':'Campo divergente'
};
const reviewScopes={operacional:'Transações operacionais',importacoes:'Camadas de importação',outros:'Outros dados'};
const reviewFieldLabels={date:'Data',dueDate:'Vencimento',paymentDate:'Pagamento',postedDate:'Lançamento',description:'Descrição',amount:'Valor',cashAmount:'Valor com sinal',kind:'Natureza',card:'Cartão',account:'Conta',destination:'Conta destino',status:'Situação',expenseType:'Tipo de despesa',considerExpense:'Considerar despesa',minhasFinancas:'Vínculo Minhas Finanças',installments:'Parcelas'};
let appReviewFilters={scope:'operacional',type:'',month:'',layer:''};
const reviewIndexes=new WeakMap();
function reviewIndex(report){
 if(reviewIndexes.has(report))return reviewIndexes.get(report);
 const rows=report.differences.map((difference,index)=>{
  const path=difference.id;
  const scope=/^base\/(?:data\/)?transactionImport(?:s|Conflicts)(?:\/|$)/.test(path)?'importacoes':/^base\/(?:data\/|manual\/)?transactions(?:\/|$)/.test(path)?'operacional':'outros';
  const months=[difference.local,difference.cloud,...(difference.candidates||[])].map(row=>String(row?.dueDate||row?.date||row?.minhasFinancas?.occurrenceMonth||'').slice(0,7)).filter(month=>/^\d{4}-(0[1-9]|1[0-2])$/.test(month));
  const layer=path.match(/^base\/(?:data\/)?transactionImports\/([^/]+)\/transactions(?:\/|$)/)?.[1]||'';
  return {difference,index,scope,layer,month:months[0]||'',months};
 });
 rows.sort((a,b)=>a.month.localeCompare(b.month));
 const counts=Object.fromEntries(Object.keys(reviewTypes).map(type=>[type,0]));
 for(const {difference} of rows)counts[difference.type]=(counts[difference.type]||0)+1;
 const result={rows,counts,layers:[...new Set(rows.map(row=>row.layer).filter(Boolean))].sort(),months:[...new Set(rows.flatMap(row=>row.months))].sort()};
 reviewIndexes.set(report,result);return result;
}
function filteredReviewRows(report){
 return reviewIndex(report).rows.filter(row=>
  row.scope===appReviewFilters.scope&&(row.scope!=='importacoes'||!appReviewFilters.layer||row.layer===appReviewFilters.layer)&&(!appReviewFilters.type||row.difference.type===appReviewFilters.type)&&
  (!appReviewFilters.month||(appReviewFilters.month==='sem-competencia'?!row.month:row.months.includes(appReviewFilters.month))));
}
function reviewPlanBinding(review){
 return {local:review.signature,cloud:review.cloudSignature,etag:review.etag,localReference:!!review.localReference,choices:JSON.stringify(Object.entries(review.choices).sort())};
}
function reviewBindingMatches(review,binding){
 return appConflictReview===review&&!!binding&&binding.local===review.signature&&binding.cloud===JSON.stringify(review.cloud)&&
  binding.etag===review.etag&&binding.localReference===!!review.localReference&&binding.choices===JSON.stringify(Object.entries(review.choices).sort());
}
function prepareReviewPlan(){
 const review=appConflictReview;
 if(appStateSignature()!==review.signature||review.cloudSignature&&JSON.stringify(review.cloud)!==review.cloudSignature)throw Error('Uma das cópias mudou. Compare novamente.');
 const approved=validateAppState(BaseReconciliation.consolidate(review.report,review.choices,{localReference:review.localReference}));
 const columns=[review.local,review.cloud,approved].map(BaseReconciliation.summarize);
 const groups=new Map();
 columns.forEach((column,index)=>column.forEach(row=>{
  if(!groups.has(row.key))groups.set(row.key,[null,null,null]);
  groups.get(row.key)[index]=row;
 }));
 review.plan={binding:reviewPlanBinding(review),groups,page:0,choiceHistory:structuredClone(review.choiceHistory||[])};
 render();
}
function eligibleReviewGroup(rows){
 const {scope,type,month,layer}=appReviewFilters;
 if(!type||!month||scope==='outros'||scope==='importacoes'&&!layer)return [];
 return rows.filter(row=>row.month===(month==='sem-competencia'?'':month)&&BaseReconciliation.canKeepLocalInGroup(row.difference));
}
function keepFilteredReviewLocal(){
 const review=appConflictReview,{scope,type,month,layer}=appReviewFilters;
 const ids=eligibleReviewGroup(filteredReviewRows(review.report)).map(row=>row.difference.id);
 if(!ids.length)return;
 if(!confirm('Manter a versão local para as '+ids.length+' diferenças elegíveis deste filtro? Escolhas individuais já feitas serão preservadas.'))return;
 const result=BaseReconciliation.keepLocalGroup(review.report,ids,review.choices);
 if(result.added){
  review.choices=result.choices;delete review.plan;
  (review.choiceHistory??=[]).push({action:'prefer-local',scope,type,month,layer,count:result.added,at:new Date().toISOString()});
 }
 render();
}
function setLocalReviewReference(enable){
 const review=appConflictReview;if(!review||!!review.localReference===enable)return;
 if(enable&&!confirm('Usar a base local integral como referência? Registros exclusivos da nuvem ficarão de fora salvo exceção individual. Isso pode retirar dados da cópia remota se você aplicar depois. A revisão ainda bloqueia ambiguidades.'))return;
 review.localReference=enable;delete review.plan;
 review.choiceHistory.push({action:enable?'local-reference':'disable-local-reference',at:new Date().toISOString()});
 render();
}
function localReviewReferenceView(review,index){
 const count=type=>index.counts[type]||0;
 const omitted=index.rows.filter(({difference:d})=>d.type==='exclusivo-nuvem-ou-exclusao'&&review.choices[d.id]!=='cloud').length;
 const overrides=index.rows.filter(({difference:d})=>review.choices[d.id]==='cloud').length;
 return '<section class="callout"><h3>Base local integral como referência</h3><p>'+count('exclusivo-local-ou-exclusao')+' exclusivos locais e '+count('exclusivo-nuvem-ou-exclusao')+' exclusivos da nuvem. '+
 count('ambiguo')+' ambiguidades continuam bloqueadas. Confira os totais por conta e competência no plano.</p>'+
 (review.localReference?'<p>Política ativa. '+omitted+' exclusivos da nuvem ficam de fora da proposta. '+overrides+' escolhas explícitas pela nuvem serão respeitadas. Isso pode retirar registros da cópia remota se o plano for aplicado.</p><button class="secondary" id="disableLocalReviewReference">Remover política</button>':
 '<button class="secondary" id="enableLocalReviewReference">Usar base local integral como referência</button>')+'</section>';
}
const REVIEW_DECISIONS_SCHEMA='base-review-decisions-v1';
async function reviewCopyHashes(review){
 const digest=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
 return Promise.all([digest(review.signature),digest(review.cloudSignature)]);
}
async function exportReviewDecisions(){
 const review=appConflictReview,binding=review?.plan?.binding;
 if(!review||!reviewBindingMatches(review,binding))throw Error('Gere e confira o plano primeiro.');
 const [local,cloud]=await reviewCopyHashes(review);
 if(review.plan?.binding!==binding||!reviewBindingMatches(review,binding)||appStateSignature()!==review.signature)throw Error('A comparação mudou. Gere o plano novamente.');
 const value={schema:REVIEW_DECISIONS_SCHEMA,local,cloud,etag:review.etag,localReference:binding.localReference,choices:Object.entries(review.choices).filter(([,choice])=>choice)};
 const url=URL.createObjectURL(await serializeConflictExport(value)),a=document.createElement('a');
 a.href=url;a.download='decisoes-conciliacao-privada.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function importReviewDecisions(file){
 const review=appConflictReview,binding=review&&reviewPlanBinding(review);
 if(!review||!file||file.size>5000000)throw Error('Escolha um arquivo de decisões após comparar as bases.');
 const value=JSON.parse(await file.text());
 if(!value||Object.keys(value).length!==6||value.schema!==REVIEW_DECISIONS_SCHEMA||typeof value.localReference!=='boolean'||typeof value.etag!=='string')throw Error('Formato de decisões não reconhecido.');
 const [local,cloud]=await reviewCopyHashes(review);
 if(value.local!==local||value.cloud!==cloud||value.etag!==review.etag||!reviewBindingMatches(review,binding)||appStateSignature()!==review.signature)throw Error('O arquivo pertence a outra revisão ou versão da nuvem.');
 const choices=BaseReconciliation.importDecisions(review.report,value.choices);
 if(!confirm('Carregar '+value.choices.length+' decisões privadas para revisão'+(value.localReference?' com a política de base local (exclusivos da nuvem podem ficar de fora)':'')+'? Confira as exceções e gere o plano antes de aplicar.'))return;
 review.choices=choices;review.localReference=value.localReference;delete review.plan;
 review.choiceHistory.push({action:'import-decisions',localReference:value.localReference,count:value.choices.length,at:new Date().toISOString()});
 render();
}
function reviewPlanView(review){
 const groups=review.plan?.groups;
 if(!groups)return '';
 const headings=['Local','Nuvem','Proposta'];
 const summary=row=>row?row.count+' · '+(row.unknown?'total parcial '+money(row.minor/100)+' ('+row.unknown+' sem valor exato)':money(row.minor/100)):'0';
 const start=review.plan.page*100;
 const table=[...groups].slice(start,start+100).map(([key,rows])=>'<tr><th scope="row">'+esc(JSON.parse(key).join(' · '))+'</th>'+rows.map(row=>'<td>'+esc(summary(row))+'</td>').join('')+'</tr>').join('');
 return '<details open id="reviewPlanSummary"><summary>Plano vinculado às duas cópias e à versão do OneDrive</summary><p>'+groups.size+' grupos de totais por área, tipo, conta e competência'+'.</p>'+(groups.size>100?'<div class="actions"><button class="secondary" data-review-plan-page="-1" '+(!start?'disabled':'')+'>Totais anteriores</button><span>'+String(start+1)+'–'+Math.min(start+100,groups.size)+' de '+groups.size+'</span><button class="secondary" data-review-plan-page="1" '+(start+100>=groups.size?'disabled':'')+'>Próximos totais</button></div>':'')+'<div class="table-wrap"><table><thead><tr><th>Grupo</th>'+headings.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+table+'</tbody></table></div></details>';
}
function reviewFieldValue(field,value){
 if(value==null||value==='')return '—';
 if(typeof value==='number'&&['amount','cashAmount'].includes(field))return money(value);
 return typeof value==='object'?'Ver no JSON':String(value);
}
function reviewSide(value){
 if(value===undefined)return '<span class="fine">Ausente nesta cópia</span>';
 if(!value||typeof value!=='object')return esc(reviewFieldValue('',value));
 const fields=['dueDate','date','amount','account','card','status'];
 return '<strong>'+esc(value.description||value.kind||'Registro')+'</strong><dl class="review-fields">'+fields.filter(key=>value[key]!=null&&value[key]!=='').map(key=>'<dt>'+esc(reviewFieldLabels[key])+'</dt><dd>'+esc(reviewFieldValue(key,value[key]))+'</dd>').join('')+'</dl>';
}
function reviewDifferences(d){
 if(d.type==='grupo-equivalente')return esc(d.count+' ocorrências equivalentes. Manter o conjunto e os IDs locais.');
 if(d.local===undefined||d.cloud===undefined)return esc(d.reason||(d.candidateCount?d.candidateCount+' candidatos':''));
 if(!d.local||!d.cloud||typeof d.local!=='object'||typeof d.cloud!=='object')return esc(d.id.split('/').at(-1));
 const keys=[...new Set([...Object.keys(d.local),...Object.keys(d.cloud)])].filter(key=>JSON.stringify(d.local[key])!==JSON.stringify(d.cloud[key]));
 return keys.map(key=>'<div><strong>'+esc(reviewFieldLabels[key]||key)+'</strong> '+esc(reviewFieldValue(key,d.local[key]))+' → '+esc(reviewFieldValue(key,d.cloud[key]))+'</div>').join('');
}
function conflictReviewResults(review){
 const index=reviewIndex(review.report),rows=filteredReviewRows(review.report),start=appReviewPage*50,page=rows.slice(start,start+50);
 const select=(key,label,options)=>'<label class="filter-field"><span>'+label+'</span><select data-review-filter="'+key+'">'+Object.entries(options).map(([value,name])=>'<option value="'+esc(value)+'"'+(appReviewFilters[key]===value?' selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>';
 const filters=select('scope','Área',reviewScopes)+(appReviewFilters.scope==='importacoes'?select('layer','Camada',{'':'Todas as camadas',...Object.fromEntries(index.layers.map(layer=>[layer,layer]))}):'')+select('type','Tipo de diferença',{'':'Todos os tipos',...reviewTypes})+
  select('month','Competência',{'':'Todas','sem-competencia':'Sem competência',...Object.fromEntries(index.months.map(month=>[month,monthName(month)]))});
 const summary=Object.entries(reviewTypes).map(([type,label])=>'<li>'+esc(label)+' <strong>'+index.counts[type]+'</strong></li>').join('');
 const body=page.map(({difference:d,index:i,month},offset)=>{
  const heading=!offset||page[offset-1].month!==month?'<tr class="review-month"><th scope="row" colspan="5">'+esc(month?monthName(month):'Sem competência')+'</th></tr>':'';
  const choice=d.type==='ambiguo'?'<span class="fine">Revisão externa</span>':'<select data-review-choice="'+i+'" aria-label="Decisão '+(i+1)+'"><option value="">'+(review.localReference?'Pela política: manter local':'Revisar')+'</option><option value="local" '+(review.choices[d.id]==='local'?'selected':'')+'>'+(d.local===undefined?'Manter ausente (local)':'Manter local')+'</option>'+(d.type==='grupo-equivalente'?'':'<option value="cloud" '+(review.choices[d.id]==='cloud'?'selected':'')+'>'+(d.cloud===undefined?'Aceitar exclusão (nuvem)':'Usar nuvem')+'</option>')+'</select>';
  return heading+'<tr><td>'+esc(reviewTypes[d.type]||d.type)+'<details data-review-json="'+i+'"><summary>JSON da diferença</summary><pre class="review-json"></pre></details></td><td data-review-label="Local">'+reviewSide(d.local)+'</td><td data-review-label="Nuvem">'+(d.candidates?d.candidates.slice(0,3).map(reviewSide).join('<hr>'):reviewSide(d.cloud))+'</td><td data-review-label="Campos divergentes">'+reviewDifferences(d)+'</td><td data-review-label="Decisão">'+choice+'</td></tr>';
 }).join('');
 return '<p>'+review.report.differences.length+' diferenças. Sincronização bloqueada durante a revisão.</p><ul class="review-summary">'+summary+'</ul>'+localReviewReferenceView(review,index)+'<div class="filter-panel">'+filters+'</div>'+
 (eligibleReviewGroup(rows).length?'<button class="secondary" id="keepFilteredReviewLocal">Manter local no grupo filtrado</button>':'')+
 '<div class="actions"><button class="secondary" id="reviewPrev" '+(!appReviewPage?'disabled':'')+'>Anterior</button><span>Página '+(appReviewPage+1)+' de '+Math.max(1,Math.ceil(rows.length/50))+' · '+rows.length+' diferenças filtradas</span><button class="secondary" id="reviewNext" '+(start+50>=rows.length?'disabled':'')+'>Próxima</button></div>'+
 (page.length?'<div class="table-wrap"><table class="review-table"><thead><tr><th scope="col">Diferença</th><th scope="col">Local</th><th scope="col">Nuvem</th><th scope="col">Campos divergentes</th><th scope="col">Decisão</th></tr></thead><tbody>'+body+'</tbody></table></div>':'<p>Nenhuma diferença com esses filtros.</p>');
}
function conflictReviewView(){
 const review=appConflictReview;
 return '<article class="card"><h2>Conciliação da base privada</h2><p>Comparação somente de leitura. Guarde as cópias e relatórios com segurança. Sem base comum, um registro exclusivo pode representar exclusão.</p><p id="comparisonProgress" role="status">'+esc(appComparisonProgress)+'</p><div class="actions"><button class="secondary" id="comparePrivateBases">Comparar local e nuvem</button><button class="secondary" id="renewReconciliationReadAccess">Renovar acesso de leitura Microsoft</button></div>'+
 (review?conflictReviewResults(review)+reviewPlanView(review)+'<details id="reviewDecisions"><summary>Decisões privadas para a mesma comparação</summary><p>O arquivo contém decisões sobre diferenças observadas. Confira as exceções antes de aplicar.</p><label>Arquivo de decisões<input type="file" id="reviewDecisionsFile" accept=".json"></label><div class="actions"><button class="secondary" id="importReviewDecisions">Carregar decisões para revisão</button>'+(review.plan?'<button class="secondary" id="exportReviewDecisions">Exportar decisões do plano</button>':'')+'</div></details><div class="actions"><button class="secondary" id="prepareReviewPlan">Gerar plano e conferir totais</button>'+Object.entries({local:'Exportar cópia local',cloud:'Exportar cópia da nuvem',report:'Exportar relatório JSON',proposal:'Exportar proposta'}).map(([key,label])=>'<button class="secondary" data-review-export="'+key+'">'+label+'</button>').join('')+'</div><p>A aplicação exige confirmação explícita e reconfere a versão da nuvem.</p>':'')+'</article>';
}
const conflictAttachBefore=attach;
attach=function(){
 conflictAttachBefore();
 $('reviewPrev')?.addEventListener('click',()=>{appReviewPage=Math.max(0,appReviewPage-1);render()});
 $('reviewNext')?.addEventListener('click',()=>{appReviewPage++;render()});
 $('renewReconciliationReadAccess')?.addEventListener('click',()=>renewReconciliationReadAccess().catch(appSyncError));
 $('comparePrivateBases')?.addEventListener('click',()=>comparePrivateBases().catch(appSyncError));
 document.querySelectorAll('[data-review-filter]').forEach(el=>el.addEventListener('change',()=>{
  appReviewFilters[el.dataset.reviewFilter]=el.value;appReviewPage=0;render();
  document.querySelector('[data-review-filter="'+el.dataset.reviewFilter+'"]')?.focus();
 }));
 $('keepFilteredReviewLocal')?.addEventListener('click',()=>{try{keepFilteredReviewLocal()}catch(error){appSyncError(error)}});
 document.querySelectorAll('[data-review-plan-page]').forEach(button=>button.addEventListener('click',()=>{
  const plan=appConflictReview?.plan;if(!plan)return;
  plan.page+=Number(button.dataset.reviewPlanPage);render();$('reviewPlanSummary')?.querySelector('summary')?.focus();
 }));
 $('importReviewDecisions')?.addEventListener('click',()=>importReviewDecisions($('reviewDecisionsFile')?.files[0]).catch(appSyncError));
 $('exportReviewDecisions')?.addEventListener('click',()=>exportReviewDecisions().catch(appSyncError));
 $('enableLocalReviewReference')?.addEventListener('click',()=>setLocalReviewReference(true));
 $('disableLocalReviewReference')?.addEventListener('click',()=>setLocalReviewReference(false));
 $('prepareReviewPlan')?.addEventListener('click',()=>{try{prepareReviewPlan()}catch(error){appSyncError(error)}});
 document.querySelectorAll('[data-review-choice]').forEach(el=>el.addEventListener('change',()=>{
  const review=appConflictReview,id=review.report.differences[Number(el.dataset.reviewChoice)].id;
  review.choices[id]=el.value;delete review.plan;$('reviewPlanSummary')?.remove();
  if($('applyReviewedBase'))$('applyReviewedBase').disabled=true;
  (review.choiceHistory??=[]).push({action:'individual',id,choice:el.value,at:new Date().toISOString()});
 }));
 document.querySelectorAll('[data-review-json]').forEach(el=>el.addEventListener('toggle',()=>{
  if(el.open)el.querySelector('pre').textContent=JSON.stringify(appConflictReview.report.differences[Number(el.dataset.reviewJson)],null,2);
 }));
 document.querySelectorAll('[data-review-export]').forEach(el=>el.addEventListener('click',()=>exportConflictCopy(el.dataset.reviewExport).catch(appSyncError)));
};
async function applyReviewedBase(){
 if(appComparisonTask)throw Error('Aguarde a comparação terminar antes de aplicar.');if(appApplying)throw Error('Aplicação já em andamento.');
 if(!navigator.locks)throw Error('Este navegador não oferece bloqueio seguro entre abas. Exporte as cópias e utilize um navegador compatível.');
 return navigator.locks.request(APP_RECONCILIATION_LOCK,{ifAvailable:true},async lock=>{if(!lock)throw Error('Outra aba está aplicando uma conciliação. Aguarde e compare novamente.');appApplying=true;try{return await applyReviewedBaseLocked()}finally{appApplying=false}})
}
async function applyReviewedBaseLocked(){
 assertNoPendingImportReview();
 const review=appConflictReview;if(!review)throw Error('Compare as bases primeiro.');
 const binding=review.plan?.binding,choices=structuredClone(review.choices);
 const localCandidateUnchanged=()=>review.localCandidateRevision===persistedSyncMeta()?.localCandidateRevision;
 if(!localCandidateUnchanged())throw Error('O dispositivo recebeu uma candidata depois da comparação. Compare novamente.');
 if(review.cloudSignature&&JSON.stringify(review.cloud)!==review.cloudSignature)throw Error('A cópia comparada da nuvem mudou. Compare novamente.');
 if(!reviewBindingMatches(review,review.plan?.binding))throw Error('Gere e confira o plano antes de aplicar.');
 const approved=validateAppState(BaseReconciliation.consolidate(review.report,choices,{localReference:binding.localReference}));
 if(appStateSignature()!==review.signature)throw Error('A base local mudou. Compare novamente.');
 const item=await appStateMetadata();if(item?.eTag!==review.etag)throw Error('A nuvem mudou. Compare novamente.');
 if(!confirm('Aplicar a proposta revisada neste dispositivo e sincronizar com OneDrive? As duas cópias serão guardadas antes da gravação.'))return;
 if(globalThis.InvoiceReviewIntegrated?.active||appStorageUnsafe)throw Error('Gravação indisponível nesta sessão.');
 pauseAppWrites();
 const account=user,epoch=appAuthorizationEpoch;
 const token=await constructionWriteToken(true);
 if(!token||epoch!==appAuthorizationEpoch||!account||account!==user||globalThis.InvoiceReviewIntegrated?.active||review.plan?.binding!==binding||!reviewBindingMatches(review,binding))throw Error('A sessão mudou. Compare novamente.');
 const session={account,review:true};
 appWriteSession=session;
 const journal={stage:'prepared',local:review.local,cloud:review.cloud,approved,etag:review.etag,localReference:binding.localReference,choices,choiceHistory:structuredClone(review.choiceHistory||[])};
 appSync.reviewLocked=true;appConflictLocked=true;
 try{
 saveSyncMeta();
 await appDbBefore('reconciliation-journal',journal);
 await appDbBefore('before-reconciliation-'+Date.now(),journal);
 if(appStateSignature()!==review.signature)throw Error('A base local mudou durante o backup. Compare novamente.');
 const current=await appStateMetadata();if(appStateSignature()!==review.signature)throw Error('A base local mudou. Compare novamente.');if(current?.eTag!==review.etag)throw Error('A nuvem mudou durante o backup. Compare novamente.');
 if(appWriteSession!==session||account!==user||globalThis.InvoiceReviewIntegrated?.active||!localCandidateUnchanged()||review.plan?.binding!==binding||!reviewBindingMatches(review,binding))throw Error('A sessão ou o plano mudou. Compare novamente.');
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
function conflictApplyView(){return '<button id="exportReconciliationJournal">Exportar cópia de recuperação privada</button>'+(appConflictReview?'<article class="card"><button id="applyReviewedBase" '+(appConflictReview.plan?'':'disabled')+'>Aplicar proposta revisada e sincronizar</button></article>':'')};
const reviewAttachBefore=attach;attach=function(){reviewAttachBefore();$('exportReconciliationJournal')?.addEventListener('click',()=>exportReconciliationJournal().catch(appSyncError));$('applyReviewedBase')?.addEventListener('click',()=>applyReviewedBase().catch(appSyncError))};
