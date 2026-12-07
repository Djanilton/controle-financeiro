/* Explicit, local-only application of an Excel candidate produced in this tab. */
'use strict';
const CANDIDATE_LOCAL_JOURNAL='candidate-local-journal',CANDIDATE_MANUAL_KEY='controle-financeiro-lancamentos-v1',CANDIDATE_DATA_KEYS=['transactions','transactionImports','candidateUpdate'];
let candidateLocalProof=null,candidateLocalApplying=false,candidateLocalPreparing=false;

function candidateApplicationData(current,preview){
 const prior=preview?.undo,proposed=preview?.candidate;
 if(!preview?.passed||preview.restored||preview.undone||preview.mode||preview.operations?.length!==1||preview.operations[0].source!=='excel')throw Error('Gere uma prévia Excel válida nesta aba.');
 if(appStateSignature(prior)!==appStateSignature(current))throw Error('A base mudou. Gere a prévia novamente.');
 const unchanged=d=>Object.fromEntries(Object.entries(d).filter(([key])=>!CANDIDATE_DATA_KEYS.includes(key)));
 if(JSON.stringify(unchanged(current.data))!==JSON.stringify(unchanged(proposed.data))||JSON.stringify(current.manual)!==JSON.stringify(proposed.manual))throw Error('A proposta altera coleções protegidas.');
 return Object.fromEntries(CANDIDATE_DATA_KEYS.filter(key=>Object.hasOwn(proposed.data,key)).map(key=>[key,proposed.data[key]]));
}
function candidateLocalStorageWrite(expected,next,entries,guard){
 return openDb().then(db=>new Promise((resolve,reject)=>{
  const tx=db.transaction('data','readwrite'),store=tx.objectStore('data'),read=store.get('main');
  let reason=null;
  read.onsuccess=()=>{
   try{
    guard();
    if(JSON.stringify(read.result??null)!==expected)throw Error('A base armazenada mudou em outra sessão.');
    for(const [key,value] of entries)store.put(value,key);
    store.put(next,'main');
   }catch(error){reason=error;tx.abort()}
  };
  tx.oncomplete=resolve;
  tx.onabort=()=>reject(reason||tx.error||Error('O armazenamento não confirmou a alteração.'));
  tx.onerror=()=>reject(tx.error||Error('Falha no armazenamento da candidata.'));
 }));
}
function assertCandidateLocalAvailable(){
 assertNoPendingImportReview();
 if(!appReady||appLoading||appApplying||appSyncTask||appReadTask||appStorageUnsafe||
  globalThis.InvoiceReviewIntegrated?.active||appConflictReview)throw Error('Conclua a operação ou revisão em andamento.');
}
async function applyCandidateLocal(undo=false){
 if(candidateLocalApplying||candidateBusy||candidateLocalPreparing||document.body.inert)return;
 if(!navigator.locks)throw Error('Este navegador não permite a revisão exclusiva.');
 candidateLocalApplying=true;document.body.inert=true;
 try{
  await navigator.locks.request(APP_RECONCILIATION_LOCK,{ifAvailable:true},async lock=>{
   if(!lock)throw Error('Outra aba está revisando a base.');
   assertCandidateLocalAvailable();
   pauseAppWrites();
   const current=appStateData(),signature=appStateSignature(current),expected=JSON.stringify(await dbGet('main')??null);
   const manualRaw=localStorage.getItem(CANDIDATE_MANUAL_KEY);
   if(expected!=='null'&&appStateSignature(appStateData(JSON.parse(expected)))!==signature||
      manualRaw!==null&&JSON.stringify(JSON.parse(manualRaw))!==JSON.stringify(manual))throw Error('Reabra o aplicativo para carregar o estado armazenado antes de aplicar.');

   const shared=await dbGet('reconciliation-journal'),last=await dbGet(CANDIDATE_LOCAL_JOURNAL);
   if(shared&&shared.stage!=='complete')throw Error('Recupere a conciliação interrompida antes de aplicar.');
   const proof=candidateLocalProof,p=candidatePreview,etag=appSync.etag||'';
   let next;
   if(undo){
    if(last?.stage!=='local-applied'||last.appliedSignature!==signature||last.etag!==etag||persistedSyncMeta()?.localCandidateRevision!==last.id)throw Error('A base mudou ou não há aplicação local reversível.');
    next=last.before;
   }else{
    if(!proof||proof.preview!==p||proof.version!==candidateSourceVersion||proof.signature!==signature||
     proof.etag!==etag||proof.manualRaw!==manualRaw||proof.stored!==expected||proof.syncRaw!==localStorage.getItem(APP_SYNC_KEY))throw Error('A origem, a base ou o ETag mudou. Gere nova prévia Excel.');
    const patch=candidateApplicationData(current,p);
    next={...data,...structuredClone(patch)};
   }
   if(!confirm(undo?'Restaurar a cópia anterior neste dispositivo? A sincronização continuará pausada.':'Aplicar a candidata Excel somente neste dispositivo? A cópia anterior será preservada e a sincronização continuará pausada.'))return;
   const id=crypto.randomUUID();
   const appliedSignature=appStateSignature({data:{...current.data,...Object.fromEntries(CANDIDATE_DATA_KEYS.filter(key=>Object.hasOwn(next,key)).map(key=>[key,next[key]]))},manual});
   if(!undo&&appliedSignature===signature)throw Error('A candidata já corresponde à base local.');
   const journal=undo?{...last,stage:'rolled-back'}:{stage:'local-applied',id,etag,before:structuredClone(data),manual:structuredClone(manual),baseSignature:signature,appliedSignature};
   const guard=()=>{
    assertCandidateLocalAvailable();
    if(appStateSignature()!==signature||(appSync.etag||'')!==etag||(persistedSyncMeta()?.etag||'')!==etag||
     persistedSyncMeta()?.localCandidateRevision!==id||localStorage.getItem(CANDIDATE_MANUAL_KEY)!==manualRaw||!undo&&(candidateLocalProof!==proof||candidatePreview!==p))throw Error('A sessão mudou antes da gravação local.');
   };
   appSync.reviewLocked=true;appConflictLocked=true;appSync.dirty=true;appSync.localCandidateRevision=id;
   saveSyncMeta();
   const entries=[[CANDIDATE_LOCAL_JOURNAL,journal],['before-candidate-local-'+id,structuredClone(data)]];
   await candidateLocalStorageWrite(expected,next,entries,guard);
   data=next;appRevision++;appSignature=appStateSignature();appLocalSavedAt=new Date().toISOString();
   candidateLocalProof=null;candidatePreview=null;invalidateModel();
   candidateMessage='';candidateLocalStatus=undo?'Cópia anterior restaurada neste dispositivo. Sincronização pausada.':'Candidata aplicada neste dispositivo. Cópia anterior guardada. Sincronização pausada.';
   render();
  });
 }finally{document.body.inert=false;candidateLocalApplying=false}
}

async function exportCandidateLocalBackup(){
 const journal=await dbGet(CANDIDATE_LOCAL_JOURNAL);
 if(!journal?.before||!journal.manual)throw Error('Nenhum backup de aplicação local disponível.');
 const blob=await serializeConflictExport({schema:1,data:journal.before,manual:journal.manual});
 const url=URL.createObjectURL(blob),link=document.createElement('a');
 link.href=url;link.download='backup-candidata-local-privado.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

let candidateLocalStatus='';
const buildCandidateBeforeLocal=buildCandidateUpdate;
buildCandidateUpdate=async function(){
 if(candidateBusy||candidateLocalApplying||candidateLocalPreparing)return;
 candidateLocalProof=null;candidatePreview=null;candidateLocalPreparing=true;
 pauseAppWrites();
 try{
  const stored=JSON.stringify(await dbGet('main')??null),manualRaw=localStorage.getItem(CANDIDATE_MANUAL_KEY);
  await buildCandidateBeforeLocal();
  const p=candidatePreview;
  if(p?.passed&&!p.mode&&p.operations?.length===1&&p.operations[0].source==='excel'){
   candidateLocalProof={preview:p,version:candidateSourceVersion,signature:candidateSourceSignature,etag:p.baseEtag||'',stored,manualRaw,syncRaw:localStorage.getItem(APP_SYNC_KEY)};
   render();
  }
 }finally{candidateLocalPreparing=false}
};
const candidateLocalPreviousView=importSettingsView;
importSettingsView=function(){
 return candidateLocalPreviousView()+'<article class="card"><h2>Aplicação local da candidata Excel</h2><p>Confira os totais e as retiradas na prévia. A aplicação mantém a sincronização pausada.</p>'+
  '<button id="applyCandidateLocal" '+(candidateLocalProof?.preview===candidatePreview&&candidatePreview?.passed?'':'disabled')+'>Aplicar Excel neste dispositivo</button>'+
  '<button id="undoCandidateLocal">Restaurar após aplicação local</button><button id="exportCandidateLocalBackup">Exportar backup da última aplicação</button>'+
  '<p id="candidateLocalStatus" role="status">'+esc(candidateLocalStatus)+'</p></article>';
};
const candidateLocalPreviousAttach=attach;
attach=function(){
 candidateLocalPreviousAttach();
 const run=undo=>applyCandidateLocal(undo).catch(error=>{candidateLocalStatus=error.message;render()});
 $('applyCandidateLocal')?.addEventListener('click',()=>run(false));
 $('undoCandidateLocal')?.addEventListener('click',()=>run(true));
 $('exportCandidateLocalBackup')?.addEventListener('click',()=>exportCandidateLocalBackup().catch(appSyncError));
};
