/* On demand inspection. This module never invokes operational sync or downloads JSON bodies. */
'use strict';

function integrityDate(value){
 return typeof value==='string'&&Number.isFinite(Date.parse(value))
  ?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(new Date(value))
  :'Não verificado';
}

async function integrityRemoteMetadata(account, path, signal){
 const grant=await auth.acquireTokenSilent({account,scopes:['User.Read','Files.Read']});
 if(!grant?.accessToken||user!==account)throw Error('INTEGRITY_SESSION_CHANGED');
 const response=await fetch('https://graph.microsoft.com/v1.0/me/drive/root:/'+graphPath(path)+'?$select=id,eTag,lastModifiedDateTime,file,folder',{
  method:'GET',headers:{Authorization:'Bearer '+grant.accessToken},cache:'no-store',redirect:'error',signal
 });
 if(response.status===404)return {state:'Ausente'};
 if(!response.ok)throw Error('INTEGRITY_METADATA_UNAVAILABLE');
 const item=await response.json();
 if(user!==account)throw Error('INTEGRITY_SESSION_CHANGED');
 return {state:item.file?'Encontrado':item.folder?'Pasta encontrada':'Não verificado',etag:item.eTag,id:item.id,modifiedAt:item.lastModifiedDateTime};
}

async function readBaseIntegrity(){
 const rows=[];
 const busy=appLoading||appReadTask||appSyncTask||appApplying||constructionSyncTask;
 let local='Não verificado',backup='Não verificado',journal='Não verificado';
 try{
  const [saved,previous,recovery]=await Promise.all(['main','before-cloud-sync','reconciliation-journal'].map(key=>dbGet(key)));
  const valid=(base,manualCopy)=>{
   try{validateAppState({data:base,manual:manualCopy});return true}catch{return false}
  };
  const manualRaw=localStorage.getItem(MANUAL);
  const persistedManual=manualRaw===null?{transactions:[]}:JSON.parse(manualRaw);
  local=saved==null?'Sem cópia principal no IndexedDB':valid(saved,persistedManual)?'Presente, formato reconhecido':'Formato inválido';
  backup=previous==null?'Ausente neste navegador':valid(previous.data,previous.manual)?'Formato reconhecido. Recuperação não verificada.':'Backup inválido';
  journal=recovery==null?'Ausente':recovery.stage==='complete'?'Concluído':'Revisão pendente';
 }catch{/* Leave unknown fields explicit when browser storage cannot be read. */}
 rows.push(['Cópia local',local],['Última gravação local conhecida nesta sessão',integrityDate(appLocalSavedAt)],
  ['Alterações locais pendentes',appSync.dirty===true?'Sim':'Nenhuma sinalizada'],
  ['Conflito ou revisão',appVersionConflict||appConflictLocked||appSync.reviewLocked||journal==='Revisão pendente'?'Revisão necessária':'Nenhum sinalizado'],
  ['Backup local',backup],['Diário de recuperação',journal],['Origem operacional',CONSTRUCTION_FOLDER],
  ['Destino proposto',settings.privateBasesFolder||'Não configurado']);
 const account=user;
 if(busy||!account||!auth||navigator.onLine===false||globalThis.InvoiceReviewIntegrated?.active){
  rows.push(['Metadados remotos','Não verificados. É necessária uma sessão Microsoft ativa e ociosa.']);
  return rows;
 }
 const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),15000);
 const paths=[CONSTRUCTION_FOLDER+'/'+APP_STATE_FILE,CONSTRUCTION_FOLDER+'/'+CONSTRUCTION_FILE];
 if(settings.privateBasesFolder)paths.push(settings.privateBasesFolder);
 try{
  const metadata=await Promise.allSettled(paths.map(path=>integrityRemoteMetadata(account,path,abort.signal)));
  const fileStatus=(entry,knownETag)=>entry.status==='fulfilled'
   ?entry.value.state+(entry.value.etag&&knownETag?(entry.value.etag===knownETag?' · versão igual à registrada':' · versão diferente da registrada'):' · versão não verificada')+' · modificação '+integrityDate(entry.value.modifiedAt)
   :'Não verificado. Confira a sessão e o acesso de leitura.';
  rows.push(['Base financeira remota',fileStatus(metadata[0],appSync.etag)],
   ['Salvamento informado no JSON financeiro já lido',integrityDate(metadata[0].status==='fulfilled'&&metadata[0].value.etag&&appRemote?.item?.eTag===metadata[0].value.etag&&appRemote?.item?.id===metadata[0].value.id?appRemote.value?.savedAt:null)],
   ['Construção remota',fileStatus(metadata[1],constructionRemote?.etag||data.constructionEtag)]);
  if(metadata[2])rows.push(['Pasta de destino',metadata[2].status==='fulfilled'?metadata[2].value.state:'Não verificada']);
 }finally{clearTimeout(timeout)}
 return rows;
}

const integritySettingsBefore=syncSettingsView;
syncSettingsView=function(){
 return integritySettingsBefore()+'<article class="card"><h2>Integridade das bases privadas</h2><p>Confira a cópia local e a versão informada pelo OneDrive. A data do arquivo remoto, sozinha, não indica qual cópia contém as alterações mais recentes.</p><button type="button" class="secondary" id="inspectBaseIntegrity">Conferir sem sincronizar</button><dl id="baseIntegrityResult" aria-live="polite"></dl></article>';
};
const integrityAttachBefore=attach;
attach=function(){
 integrityAttachBefore();
 $('inspectBaseIntegrity')?.addEventListener('click',async event=>{
  const button=event.currentTarget,output=$('baseIntegrityResult');
  button.disabled=true;output.textContent='Verificando cópias e metadados…';
  try{output.innerHTML=(await readBaseIntegrity()).map(([label,value])=>'<dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd>').join('')}
  catch{output.textContent='Diagnóstico indisponível. Tente novamente.'}
  finally{button.disabled=false}
 });
};
