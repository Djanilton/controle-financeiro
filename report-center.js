/* Importações privadas, repetíveis e compartilhadas por todas as telas. */
'use strict';
function payrollEntryOrder(a,b){return (a.type==='Vantagens'?0:1)-(b.type==='Vantagens'?0:1)}
function dismissInitialImportErrors(target){if(target.importLogCleanup?.version===1)return false;const errors=(target.reportLog||[]).filter(x=>x.status==='Erro');target.reportErrorArchive=[...(target.reportErrorArchive||[]),...errors];target.reportLog=(target.reportLog||[]).filter(x=>x.status!=='Erro');target.importLogCleanup={version:1,removed:errors.length,time:new Date().toISOString()};return true}
NAV.splice(NAV.findIndex(x=>x[0]==='construction'),0,['payroll','▥','Contracheques']);TITLES.payroll='Contracheques';
const PAYROLL_DEFAULTS={reportsFolder:'',payrollWorkbook:'',payrollFolder:'',investmentReportsFolder:''};
settings={...PAYROLL_DEFAULTS,...settings};
if(Core.normalize(settings.reportsFolder)==='extratos'){settings.reportsFolder=PAYROLL_DEFAULTS.reportsFolder;saveSettings()}
const reportTokenBefore=token;token=async function(silent=false){await readyAuth();if(user){try{return (await auth.acquireTokenSilent({account:user,scopes:['User.Read','Files.Read']})).accessToken}catch{}}if(!silent)return reportTokenBefore();if(!user)throw Error('Entre com Microsoft para ler os relatórios.');throw Error('Não foi possível renovar o acesso ao OneDrive em segundo plano. Use Verificar conexão Microsoft. Os dados anteriores estão preservados.');};
let payrollFilters=loadJson('controle-contracheques-filtros',{from:yearStart.slice(0,7),to:today.slice(0,7),description:'',type:'',phase:''}),reportBusy=false,reportLast=0,pdfReader;
function payrollStore(){return data.payroll??={baseline:[],documents:[],checks:[]}}
function payrollRows(target=data){const p=target.payroll;return PayrollCore.monthly(p?.baseline||[],p?.documents||[])}
function reportManifest(){return data.reportManifest??={}}
function reportLog(name,status,detail){data.reportLog??=[];data.reportLog.unshift({name,status,detail,time:new Date().toISOString()});data.reportLog=data.reportLog.slice(0,100)}
async function pdfText(buffer){pdfReader??=await import('./vendor/pdf.mjs');pdfReader.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',location.href).href;const doc=await pdfReader.getDocument({data:new Uint8Array(buffer),useSystemFonts:true,isEvalSupported:false}).promise;try{const lines=[];for(let p=1;p<=doc.numPages;p++)lines.push(...StatementCore.pdfLines((await(await doc.getPage(p)).getTextContent()).items));return lines}finally{await doc.destroy()}}
function payrollBook(buffer){const meta=XLSX.read(buffer,{type:'array',bookSheets:true});return meta.SheetNames.some(x=>/^20\d{2}$/.test(x))&&!meta.SheetNames.some(x=>Core.normalize(x)==='despesas')}
function applyStatementLayers(target=data){
 const statements=Object.values(target.statementImports||{}).sort((a,b)=>(a.modified||'').localeCompare(b.modified||''));
 if(statements.length||target.sourceTables?.INSS){
  const payroll=payrollRows(target);
  for(const statement of statements){
   const result=StatementCore.apply(target.sourceTables||{},statement,payroll,Model);
   target.sourceTables??={};target.sourceTables[statement.kind]=result.records;statement.warnings=result.warnings;
  }
  if(target.sourceTables?.INSS)target.sourceTables.INSS=StatementCore.payrollInss(target.sourceTables.INSS,payroll);
 }
 if(target===data)invalidateModel();
}
const REPORT_REVIEW_PENDING='Revisão necessária';
const CONSOLIDATED_IMPORT='Planilha consolidada';
const importFields=['status','paymentDate','expenseType','considerExpense','minhasFinancas','categoryAllocation','categoryAllocations'];
const importValue=value=>value!==undefined&&value!==null&&String(value).trim()!=='';
const settled=status=>/^(efetivad[ao]|pag[ao]|concluid[ao]|liquidad[ao]|recebid[ao])$/.test(Core.normalize(status));
const pending=status=>/^(pendente|em aberto|nao pag[ao])$/.test(Core.normalize(status));
function importFieldState(row,field){
 return row.importFieldEvidence?.[field]?.state||(Object.hasOwn(row,field)?importValue(row[field])?'explicit':'blank':'absent');
}
function importTransactionKey(row){
 const date=row.dueDate||row.date,amount=row.cashAmount??row.amount;
 if(!date||!row.description||!row.account||!Number.isFinite(amount)||(row.kind==='Transferência'&&!row.destination))return null;
 return JSON.stringify([row.kind,date,Core.normalize(row.description),Core.normalize(row.account),Core.normalize(row.destination),Core.normalize(row.card),amount,row.invoiceMonth||'',row.installmentNumber??row.installments??'',row.installmentsCount??'',row.recurrence||'']);
}
function protectedImportRow(row){
 return !!(row.protected||row.isManual||row.manualOverride||row.isProjection||row.recurringTemplate||row.minhasFinancas||row.categoryAllocation||row.categoryAllocations?.length||row.expenseType||row.considerExpense||row.kind==='Transferência'&&(row.paymentDate||settled(row.status)));
}
function importConflictFields(old,row){
 const conflicts=importFields.filter(field=>importFieldState(row,field)==='invalid');
 if(row.kind==='Transferência'){
  const explicitStatus=importFieldState(row,'status')==='explicit';
  if(explicitStatus&&(pending(row.status)&&row.paymentDate||old&&(old.paymentDate||settled(old.status))&&!settled(row.status)))conflicts.push('status');
  if(old?.paymentDate&&row.paymentDate&&old.paymentDate!==row.paymentDate)conflicts.push('paymentDate');
 }
 if(old?.categoryAllocation||old?.categoryAllocations?.length)for(const field of ['category','subcategory']){
  if(importValue(row[field])&&Core.normalize(old[field])!==Core.normalize(row[field]))conflicts.push(field);
 }
 if(old)for(const field of ['expenseType','considerExpense','minhasFinancas','categoryAllocation','categoryAllocations']){
  if(!importValue(old[field]))continue;
  const structured=['minhasFinancas','categoryAllocation','categoryAllocations'].includes(field);
  if(structured?Object.hasOwn(row,field)&&JSON.stringify(row[field])!==JSON.stringify(old[field]):importFieldState(row,field)==='explicit'&&Core.normalize(row[field])!==Core.normalize(old[field]))conflicts.push(field);
 }
 return [...new Set(conflicts)];
}
function reconcileTransactionImport(previous,incoming,reserved=new Set()){
 function index(rows){const map=new Map();for(const row of rows){
  const key=importTransactionKey(row);if(!key)continue;
  if(!map.has(key))map.set(key,[]);
  map.get(key).push(row);
 }return map}
 const oldGroups=index(previous),newGroups=index(incoming),conflicts=[],matched=new Map(),protectedGroups=new Set();
 for(const old of previous){
  if(!protectedImportRow(old))continue;
  const key=importTransactionKey(old);
  if(key&&protectedGroups.has(key))continue;
  if(key)protectedGroups.add(key);
  const prior=oldGroups.get(key)||[old],next=newGroups.get(key)||[];
  if(prior.length!==1||next.length!==1)conflicts.push({code:next.length?'CORRESPONDENCIA_AMBIGUA':'REGISTRO_PROTEGIDO_SEM_CORRESPONDENCIA',local:prior,incoming:next});
 }
 const positions=new Map();
 for(const row of incoming){
  const key=importTransactionKey(row),prior=oldGroups.get(key)||[],offset=positions.get(key)||0;
  positions.set(key,offset+1);
  const old=prior[offset],fields=importConflictFields(old,row);
  if(fields.length)conflicts.push({code:'CAMPOS_CONTRADITORIOS',fields,local:old?[old]:[],incoming:[row]});
  if(old)matched.set(row,old);
 }
 if(conflicts.length)return {transactions:previous,conflicts};
 // Reserve all preserved IDs before allocating IDs to genuinely new rows.
 for(const old of matched.values())if(importValue(old.id))reserved.add(old.id);
 return {conflicts,transactions:incoming.map(row=>{
  const {importFieldEvidence,...source}=row,old=matched.get(row);
  if(!old||!importValue(old.id)){
   if(importValue(source.id)){
    const original=source.id;let suffix=1;
    while(reserved.has(source.id))source.id=original+'~'+suffix++;
    reserved.add(source.id);
   }
  }
  if(!old)return source;
  const next={...old,...source,id:old.id??source.id};
  for(const field of ['expenseType','considerExpense','paymentDate'])if(['absent','blank'].includes(importFieldState(row,field))&&importValue(old[field]))next[field]=old[field];
  if(['absent','blank'].includes(importFieldState(row,'status'))&&importValue(old.status)&&(!row.paymentDate||!pending(old.status)))next.status=old.status;
  if(old.categoryAllocation||old.categoryAllocations?.length)for(const field of ['category','subcategory'])if(!importValue(row[field]))next[field]=old[field];
  next.date=next.paymentDate||next.date;
  return next;
 })};
}
function assertTransactionImportAllowed(){
 if(globalThis.InvoiceReviewIntegrated?.active||typeof appSharedReviewLocked==='function'&&(appSync.reviewLocked||appConflictLocked||appSharedReviewLocked()))throw Object.assign(Error('Conciliação em revisão. A reimportação de lançamentos está bloqueada.'),{code:'REIMPORT_REVIEW_LOCKED'});
}
function planTransactionTail(base,transactions,cutoff){
 if(!transactions.length)return {cutoff,transactions:base,conflicts:[]};
 const kinds=new Set(transactions.map(x=>x.kind)),date=t=>t.dueDate||t.date||'';
 cutoff??=base.filter(t=>kinds.has(t.kind)&&t.paymentDate).map(date).filter(Boolean).sort().at(-1)||transactions.map(date).filter(Boolean).sort()[0];
 const incoming=transactions.filter(t=>date(t)>=cutoff);
 if(!incoming.length)throw Error('O relatório não contém transações na janela de vencimento a partir de '+cutoff+'.');
 const retained=[],previous=[];
 for(const row of base)(!kinds.has(row.kind)||date(row)<cutoff?retained:previous).push(row);
 const result=reconcileTransactionImport(previous,incoming,new Set(retained.map(row=>row.id)));
 return {cutoff,conflicts:result.conflicts,transactions:result.conflicts.length?base:[...retained,...result.transactions]};
}
function replaceTransactionTail(transactions,cutoff){
 if(!transactions.length)return;
 assertTransactionImportAllowed();
 const result=planTransactionTail(data.transactions||[],transactions,cutoff);
 if(result.conflicts.length)pauseImportReviewSync();
 data.transactionImportConflicts??={};
 for(const kind of new Set(transactions.map(row=>row.kind))){
  const conflicts=result.conflicts.filter(conflict=>[...conflict.local,...conflict.incoming].some(row=>row.kind===kind));
  if(conflicts.length)data.transactionImportConflicts[kind]={conflicts,transactions};
  else delete data.transactionImportConflicts[kind];
 }
 if(!result.conflicts.length)data.transactions=result.transactions;
 return result.cutoff;
}
function pauseImportReviewSync(){
 if(typeof pauseAppWritesForImportReview==='function')pauseAppWritesForImportReview();
}
function consolidatedReview(name,conflicts,transactions,sourceLayer){
 pauseImportReviewSync();
 data.transactionImportConflicts={...data.transactionImportConflicts,[CONSOLIDATED_IMPORT]:{
  conflicts,transactions,...(sourceLayer?{sourceLayer}:{})
 }};
 reportLog(name,REPORT_REVIEW_PENDING,'A base anterior foi preservada. Confira as evidências em Importações.');
 return REPORT_REVIEW_PENDING;
}
function mergeConsolidatedReport(mapped,name){
 assertTransactionImportAllowed();
 const incoming=mapped.transactions||[],kinds=new Set(incoming.map(row=>row.kind));
 const previous=data.transactions||[],retained=previous.filter(row=>!kinds.has(row.kind));
 const result=reconcileTransactionImport(previous.filter(row=>kinds.has(row.kind)),incoming,new Set(retained.map(row=>row.id)));
 if(result.conflicts.length)return consolidatedReview(name,result.conflicts,incoming);
 const candidate={...data,transactions:incoming.length?[...retained,...result.transactions]:previous};
 for(const [kind,layer] of Object.entries(data.transactionImports||{})){
  const replay=planTransactionTail(candidate.transactions,layer.transactions,layer.cutoff);
  if(replay.conflicts.length)return consolidatedReview(name,replay.conflicts,layer.transactions,kind);
  candidate.transactions=replay.transactions;
 }
 for(const key of ['netWorth','initialBalances','investments','loans'])
  if(mapped[key]?.length)candidate[key]=mapped[key];
 if(mapped.auxiliary?.length){
  const kinds=new Set(mapped.auxiliary.map(row=>row.kind));
  candidate.auxiliary=[...(data.auxiliary||[]).filter(row=>!kinds.has(row.kind)),...mapped.auxiliary];
 }
 const tables=Object.fromEntries(Object.entries(mapped.sourceTables||{}).filter(([,rows])=>rows?.length));
 if(Object.keys(tables).length)candidate.sourceSchema=BUILD;
 candidate.sourceTables={...data.sourceTables,...tables,...data.tableImports};
 if(mapped.source){
  const sources=data.sources||[],position=sources.findIndex(source=>source.name===mapped.source.name);
  candidate.sources=position<0?[...sources,mapped.source]:sources.map((source,index)=>index===position?mapped.source:source);
 }
 if(data.transactionImportConflicts){
  candidate.transactionImportConflicts={...data.transactionImportConflicts};
  delete candidate.transactionImportConflicts[CONSOLIDATED_IMPORT];
 }
 if(data.statementImports)candidate.statementImports=structuredClone(data.statementImports);
 applyStatementLayers(candidate);
 assertTransactionImportAllowed();
 data=candidate;
 invalidateModel();
}

async function importReportBuffer(buffer,name,source={}){
 if(/\.pdf$/i.test(name)){
  const lines=await pdfText(buffer);if(/rubrica/i.test(lines.join(' '))){const parsed=PayrollCore.parsePDF(lines,name),p=payrollStore();if(source.discoveryYear&&Number(parsed.month.slice(0,4))!==source.discoveryYear&&Number(parsed.paymentDate?.slice(0,4))!==source.discoveryYear)throw Error('Competência/identificação do PDF incompatível com a pasta anual.');if(/diferen[çc]as?\s+retroativas?|retroativo/i.test(lines.join(' '))){if(!/^\d{4}-\d{2}-\d{2}$/.test(parsed.paymentDate||''))throw Error('Diferença retroativa sem data de pagamento comprovada.');parsed.referenceMonth=parsed.month;parsed.month=parsed.paymentDate.slice(0,7);parsed.allocationReason='documented-payment-month'}p.documents=PayrollCore.mergePDF(p.documents||[],parsed);applyStatementLayers();reportLog(name,'Atualizado',parsed.month+' · '+parsed.type+' · líquido '+money(parsed.net));return 'Contracheques'}
  const statement=StatementCore.parse(lines,name);if(!statement)throw Error('Tipo de PDF não reconhecido.');statement.name=name;statement.modified=source.lastModifiedDateTime||new Date().toISOString();StatementCore.apply(data.sourceTables||{},statement,payrollRows(),Model);data.statementImports??={};data.statementImports[source.id||Core.normalize(name)]=statement;applyStatementLayers();reportLog(name,'Atualizado',statement.kind);return statement.kind;
 }
 if(payrollBook(buffer)){const parsed=PayrollCore.workbook(XLSX.read(buffer,{type:'array',bookFiles:true,cellStyles:true}),XLSX,name),p=payrollStore();p.baseline=parsed.records;p.checks=parsed.checks;p.workbook=name;p.updated=new Date().toISOString();applyStatementLayers();reportLog(name,'Atualizado',parsed.records.length+' meses históricos e previstos');return 'Contracheques'}
 const meta=XLSX.read(buffer,{type:'array',bookSheets:true}),investmentBook=['neos prev','fgts','inss'].every(n=>meta.SheetNames.some(x=>Core.normalize(x)===n))&&!meta.SheetNames.some(x=>Core.normalize(x)==='despesas');
 const book=investmentBook?XLSX.read(buffer,{type:'array',sheets:meta.SheetNames.filter(x=>['neos prev','fgts','inss'].includes(Core.normalize(x)))}):readFinanceWorkbook(buffer),mapped=investmentBook?Core.mapWorkbook(book,XLSX):Core.mapReport(book,XLSX,name,{fieldEvidence:true}),consolidated=book.SheetNames.some(x=>Core.normalize(x)==='despesas')&&book.SheetNames.some(x=>Core.normalize(x)==='receitas');
 if(investmentBook){mapped.netWorth=[];mapped.sourceTables=Object.fromEntries(Object.entries(mapped.sourceTables).filter(([key])=>['Neos Prev','FGTS','INSS'].includes(key)));mapped.source.name=name}
 if(!consolidated&&mapped.transactions?.length&&!mapped.financingConfig){
  data.transactionImports??={};
  for(const kind of new Set(mapped.transactions.map(row=>row.kind))){
   const layer=mapped.transactions.filter(row=>row.kind===kind);
   const cutoff=replaceTransactionTail(layer,data.transactionImports[kind]?.cutoff);
   if(data.transactionImportConflicts?.[kind]){
    reportLog(name,'Revisão necessária','Há conflitos no relatório. Os lançamentos anteriores foram preservados.');
    return REPORT_REVIEW_PENDING;
   }
   data.transactionImports[kind]={cutoff,transactions:layer,modified:source.lastModifiedDateTime||new Date().toISOString()};
  }
  data.sources=[...(data.sources||[]).filter(item=>item.name!==mapped.source.name),mapped.source];
 }else if(mergeImport(mapped,consolidated,name)===REPORT_REVIEW_PENDING)return REPORT_REVIEW_PENDING;
 if(!consolidated&&mapped.sourceTables)for(const key of ['Neos Prev','FGTS','INSS'])if(mapped.sourceTables[key]?.length){data.tableImports??={};data.tableImports[key]=mapped.sourceTables[key]}
 if(!consolidated)applyStatementLayers();
 reportLog(name,'Atualizado',Object.entries(mapped.source?.counts||{}).map(([k,v])=>k+': '+v).join(' · '));return 'Financeiro';
}
const reportImportBefore=importReportBuffer;importReportBuffer=async function(buffer,name,source={}){const before=structuredClone(data);try{return await reportImportBefore(buffer,name,source)}catch(e){data=before;invalidateModel();throw e}};
const reportMergeBefore=mergeImport;
mergeImport=function(mapped,replace,name=mapped.source?.name||CONSOLIDATED_IMPORT){
 if(replace&&!mapped.financingConfig)return mergeConsolidatedReport(mapped,name);
 return reportMergeBefore(mapped,replace);
};
workbookFromBuffer=importReportBuffer;
importFiles=async function(files){
 assertTransactionImportAllowed();
 if(reportBusy)throw Error('Aguarde a importação em andamento.');
 reportBusy=true;
 try{
  // Um envio iniciado antes do lote usa a base anterior. Durante o lote, o temporizador espera o resultado.
  if(typeof appSyncTask!=='undefined'&&appSyncTask)await appSyncTask.catch(appSyncError);
  let successes=0,failures=0,pendingReviews=0;
  for(const file of [...files].sort((a,b)=>Number(/\.pdf$/i.test(a.name))-Number(/\.pdf$/i.test(b.name)))){
   try{
    toast('Importando '+file.name+'…');
    const bytes=await file.arrayBuffer();
    assertTransactionImportAllowed();
    if(await importReportBuffer(bytes,file.name)===REPORT_REVIEW_PENDING)pendingReviews++;else successes++;
   }catch(error){
    if(error.code==='REIMPORT_REVIEW_LOCKED')throw error;
    failures++;reportLog(file.name,'Erro',error.message);
   }
  }
  assertTransactionImportAllowed();
  await dbSet('main',data,assertTransactionImportAllowed,{localOnly:pendingReviews>0&&successes===0});
  render();toast(successes+' arquivo(s) aplicado(s)'+(pendingReviews?' · '+pendingReviews+' em revisão':'')+(failures?' · '+failures+' com erro':'')+'.');
 }finally{reportBusy=false}
};
function payrollCandidate(item,year=Number(settings.payrollImportYear||today.slice(0,4))){const m=item.name.match(/^(0[1-9]|1[0-2])(?:[ _.-]?)(20\d{2}|\d{2})(?:[ _.-].*)?\.pdf$/i);return !!m&&Number(m[2].length===2?'20'+m[2]:m[2])===year}
async function folderFiles(path,recurse=false,{year=Number(today.slice(0,4)),historical=settings.reportHistoricalRecovery===true}={}){
 const folder=await findOneDriveItem(path,true,{silent:true});if(!folder)throw Error('Pasta privada não encontrada.');const files=[],queue=[folder],seen=new Set(),investments=path===settings.investmentReportsFolder,initial=investments&&!['Neos Prev','FGTS'].some(k=>data.sourceTables?.[k]?.length);
 while(queue.length){const current=queue.shift();if(!current.id||seen.has(current.id)||seen.size>=120)throw Error('REPORT_FOLDER_LIMIT_OR_CYCLE');seen.add(current.id);const children=await graphPages('/me/drive/items/'+encodeURIComponent(current.id)+'/children?$top=200&$select=id,name,eTag,lastModifiedDateTime,size,file,folder',{silent:true});
  for(const item of children){const annual=/^20\d{2}$/.test(item.name)&&(investments||Number(item.name)===year||Number(item.name)===year-1);if(item.folder&&(recurse||investments)&&(annual||(historical||initial)&&(/^20\d{2}$/.test(item.name)||item.name==='base inicial'))){queue.push({...item,discoveryYear:/^20\d{2}$/.test(item.name)?Number(item.name):null});continue}if(item.file&&/\.(pdf|xlsx|xlsm|xls|csv)$/i.test(item.name)){if(files.length>=5000)throw Error('REPORT_FILE_LIMIT');files.push({...item,discoveryYear:current.discoveryYear??null})}}
 }if(new Set(files.map(f=>f.id)).size!==files.length)throw Error('REPORT_DUPLICATE_FILE_ID');return files;
}

async function importCloudItem(item,force=false){
 const version=item.eTag||(item.file?.hashes?.sha256Hash?'sha256:'+item.file.hashes.sha256Hash:null);
 const previous=data.reportManifest?.[item.id],pending=previous?.status==='review-pending';
 const same=version&&(typeof previous==='string'?previous.endsWith('|'+version):previous?.version===version);
 if(!force&&!pending&&same)return false;
 const before=JSON.stringify([data.sourceTables,data.payroll,data.transactions]);
 toast('Importando '+item.name+'…');
 const buffer=typeof readPrivateItem==='function'&&item.eTag?await readPrivateItem(item):await(await graph('/me/drive/items/'+encodeURIComponent(item.id)+'/content',{silent:true})).arrayBuffer();
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',buffer))].map(x=>x.toString(16).padStart(2,'0')).join('');
 if(!force&&!pending&&previous?.hash===hash){
  reportManifest()[item.id]={...previous,version};
  await dbSet('main',data);
  return false;
 }
 const outcome=await importReportBuffer(buffer,item.name,item);
 const entry={version,hash,parser:'document-layout-v3',processedAt:new Date().toISOString()};
 if(outcome===REPORT_REVIEW_PENDING){
  assertTransactionImportAllowed();
  const lastApplied=pending?previous.lastApplied:previous;
  reportManifest()[item.id]={...entry,status:'review-pending',...(lastApplied!==undefined?{lastApplied}:{})};
  await dbSet('main',data,assertTransactionImportAllowed,{localOnly:true});
  return REPORT_REVIEW_PENDING;
 }
 reportManifest()[item.id]={...entry,status:'applied',changed:before!==JSON.stringify([data.sourceTables,data.payroll,data.transactions])};
 await dbSet('main',data);
 return true;
}
async function syncReportGroup(group='all',{silent=false,force=false}={}){
 if(group==='expenses'){if(!user)throw Error('Entre com Microsoft para preparar os relatórios.');await token(silent);if(typeof prepareCandidateReportsOneDrive!=='function')throw Error('Preparação candidata indisponível. Use a seleção local.');return prepareCandidateReportsOneDrive()}
 if(reportBusy)return;if(!user){if(!silent)toast('Entre com Microsoft para importar os relatórios.');return}reportBusy=true;let count=0,fail=0,pendingReview=false;
 const readItem=async item=>{
  const outcome=await importCloudItem(item,force);
  if(outcome===REPORT_REVIEW_PENDING){pendingReview=true;return 0}
  return Number(outcome);
 };
 const showPendingReview=()=>{render();if(!silent)toast('Importação pendente de revisão. Confira as evidências em Importações.')};
 const run=async(name,fn)=>{try{count+=await fn()}catch(e){if(e.code==='REIMPORT_REVIEW_LOCKED')throw e;fail++;reportLog(name,'Erro',e.message)}};
 try{
  // A manual click may renew consent once before any silent folder/file read.
  // Background calls remain silent and never open a popup.
  try{await token(silent)}catch(e){reportLog('Conexão Microsoft para importar relatórios','Erro',e.message);await dbSet('main',data);render();if(!silent)toast(e.message);return}
  if((group==='all'||group==='investments')&&!data.sources?.length)await run('Controle das finanças',async()=>{const item=await findOneDriveItem(settings.workbookPath,false,{silent:true});if(!item)throw Error('Planilha financeira não encontrada.');return await readItem(item)});
  if(pendingReview){showPendingReview();return}
  if(group==='all'||group==='payroll'){
   if(!payrollStore().baseline.length)await run('Planilha de contracheques',async()=>{const item=await findOneDriveItem(settings.payrollWorkbook,false,{silent:true});if(!item)throw Error('Planilha de contracheques não encontrada.');return await readItem(item)});
   await run('Pasta de contracheques',async()=>{const files=await folderFiles(settings.payrollFolder,true),latestYear=Number(settings.payrollImportYear||today.slice(0,4));let updated=0;for(const item of files.filter(x=>/\.pdf$/i.test(x.name)).sort((a,b)=>(a.lastModifiedDateTime||'').localeCompare(b.lastModifiedDateTime||''))){try{updated+=await readItem(item)}catch(e){fail++;reportLog(item.name,'Erro',e.message)}}return updated});
  }
  if(group==='all')await run('Preparar relatórios na candidata',async()=>{if(typeof prepareCandidateReportsOneDrive!=='function')throw Error('Preparação candidata indisponível; base ativa preservada.');return prepareCandidateReportsOneDrive()});
  if(group==='all'||group==='investments')await run('Extratos de investimentos',async()=>{const files=await folderFiles(settings.investmentReportsFolder);let updated=0;if(!files.length)throw Error('Nenhum extrato reconhecido.');for(const file of files)try{updated+=await readItem(file)}catch(error){fail++;reportLog(file.name,'Erro',error.message)}return updated});

  if(pendingReview){showPendingReview();return}
  applyStatementLayers();data.reportSyncAt=new Date().toISOString();await dbSet('main',data);if(!silent||count||fail){render();toast(count+' arquivos novos ou alterados importados'+(fail?' · '+fail+' pendências. Veja Importar.':'.'))}
 }finally{reportBusy=false;reportLast=Date.now()}
}
importOneDriveReports=()=>syncReportGroup('all');
function payrollView(){const all=payrollRows();if(!Array.isArray(payrollFilters.rubrics)){const query=Core.normalize(payrollFilters.description||''),names=[...new Set(all.flatMap(r=>(r.entries||[]).map(e=>e.description)))],matched=names.filter(x=>Core.normalize(x).includes(query));payrollFilters.rubrics=query?(matched.length?matched:[payrollFilters.description]):[];payrollFilters.description=''}const months=all.filter(x=>(!payrollFilters.from||x.month>=payrollFilters.from)&&(!payrollFilters.to||x.month<=payrollFilters.to)&&Core.matches(x.status,payrollFilters.phase)),filterEntry=x=>Core.matches(x.description,payrollFilters.rubrics)&&Core.matches(x.type,payrollFilters.type),rows=months.map(x=>{const entries=x.entries.filter(filterEntry),earnings=entries.filter(x=>x.type==='Vantagens').reduce((s,x)=>s+x.amount,0),deductions=entries.filter(x=>x.type==='Descontos').reduce((s,x)=>s+x.amount,0);return {...x,entries,earnings,deductions,net:earnings-deductions}}),sum=k=>rows.reduce((s,x)=>s+x[k],0),annual=[...new Set(rows.map(x=>x.month.slice(0,4)))].map(year=>({Ano:year,Proventos:rows.filter(x=>x.month.startsWith(year)).reduce((s,x)=>s+x.earnings,0),Descontos:rows.filter(x=>x.month.startsWith(year)).reduce((s,x)=>s+x.deductions,0),Líquido:rows.filter(x=>x.month.startsWith(year)).reduce((s,x)=>s+x.net,0)}));
 const rubrics=new Map();for(const row of rows)for(const entry of row.entries){const key=entry.type+'|'+Core.normalize(entry.description);if(!rubrics.has(key))rubrics.set(key,{description:entry.description,type:entry.type,values:new Map()});const r=rubrics.get(key);r.values.set(row.month,(r.values.get(row.month)||0)+entry.amount)}
 const matrix='<div class="table-wrap payroll-matrix"><table><thead><tr><th>Rubrica</th><th>Tipo</th>'+rows.map(x=>'<th>'+esc(monthName(x.month))+'</th>').join('')+'<th>Total</th></tr></thead><tbody>'+[...rubrics.values()].sort(payrollEntryOrder).map(x=>'<tr><th>'+esc(x.description)+'</th><td>'+esc(x.type)+'</td>'+rows.map(r=>'<td class="'+(r.status==='Previsto'?'payroll-predicted':'')+'">'+money(x.values.get(r.month)||0)+'</td>').join('')+'<td>'+money([...x.values.values()].reduce((s,x)=>s+x,0))+'</td></tr>').join('')+'</tbody></table></div>';
 return stickyFilters('<div class="filter-panel"><label class="filter-field"><span>Mês inicial</span><input id="payrollFrom" type="month" value="'+esc(payrollFilters.from)+'"></label><label class="filter-field"><span>Mês final</span><input id="payrollTo" type="month" value="'+esc(payrollFilters.to)+'"></label>'+selectFilter('payrollType','Tipo',payrollFilters.type,['Vantagens','Descontos'],'Todos os tipos')+selectFilter('payrollPhase','Situação',payrollFilters.phase,['Realizado','Previsto'],'Todas as situações')+selectFilter('payrollRubrics','Rubricas',payrollFilters.rubrics,[...all.flatMap(r=>(r.entries||[]).map(e=>e.description)),...(payrollFilters.rubrics||[])],'Todas as rubricas')+'</div>')+'<div class="actions"><button data-report-group="payroll">Importar contracheques do OneDrive</button><button class="secondary" id="choosePayroll">Selecionar planilha ou PDFs</button></div><section class="cards">'+metric('Proventos',money(sum('earnings')),'Período selecionado')+metric('Descontos',money(sum('deductions')),'Período selecionado')+metric('Líquido',money(sum('net')),'Proventos − descontos')+metric('Documentos PDF',String(payrollStore().documents.length),'Documentos conferidos')+'</section>'+(!all.length?'<p class="callout">Importe a planilha histórica e os PDFs da pasta de contracheques para preencher os resumos.</p>':'')+'<section class="grid-equal">'+[['Proventos','earnings'],['Descontos','deductions'],['Líquido recebido / previsto','net']].map(([title,key])=>'<article class="card"><h2>'+title+'</h2>'+lineChart(rows.map(x=>({date:x.month,total:x[key]})))+'</article>').join('')+(typeof payrollRubricChart==='function'?payrollRubricChart(rows):'')+'</section><article class="card"><h2>Resumo mensal</h2>'+tableView(['Mês','Situação','Proventos','Descontos','Líquido','Documentos'],rows.map(x=>({'Mês':monthName(x.month),Situação:x.status,Proventos:x.earnings,Descontos:x.deductions,Líquido:x.net,Documentos:x.documents.join(', ')||'Planilha histórica'})),(v,h,r)=>['Proventos','Descontos','Líquido'].includes(h)?'<span class="'+(r.Situação==='Previsto'?'payroll-predicted':'')+'">'+money(v)+'</span>':esc(v))+'</article><article class="card"><h2>Resumo anual</h2>'+tableView(['Ano','Proventos','Descontos','Líquido'],annual,(v,h)=>h==='Ano'?esc(v):money(v))+'</article><article class="card"><h2>Rendimentos e descontos por rubrica</h2>'+matrix+'</article><article class="card"><h2>Documentos e conferência mensal</h2>'+months.filter(x=>x.fromPDF).map(x=>'<details><summary>'+esc(monthName(x.month))+' · '+x.documents.length+' documento(s) · líquido '+money(x.net)+'</summary><p class="fine">'+esc(x.baselineDifference!==null&&Math.abs(x.baselineDifference)>.02?'Diferença para a planilha: '+money(x.baselineDifference)+'. Os PDFs conferidos prevalecem neste mês.':'Totais dos PDFs conferidos por rubrica.')+'</p>'+tableView(['Documento','Rubrica','Tipo','Valor'],[...x.entries].sort(payrollEntryOrder).map(e=>({Documento:e.source,Rubrica:e.description,Tipo:e.type,Valor:e.amount})),(v,h)=>h==='Valor'?money(v):esc(v))+'</details>').join('')+'</article>';
}
function reportActions(){return '<article class="card"><h2>Importar relatórios</h2><div class="actions"><button data-report-group="all">Importar todos os relatórios</button><button class="secondary" data-report-group="payroll">Contracheques</button><button class="secondary" data-report-group="investments">Alocação de investimentos</button><button class="secondary" data-report-group="expenses">Despesas, receitas e transferências</button></div><p class="fine">Arquivos novos ou alterados são lidos automaticamente ao conectar a conta e enquanto o aplicativo estiver aberto. Contracheques não são lançados novamente como receitas: as transações do Minhas Finanças continuam sendo a origem dos saldos bancários.</p><p class="fine">Última verificação: '+(data.reportSyncAt?new Date(data.reportSyncAt).toLocaleString('pt-BR'):'ainda não realizada')+'</p></article>'}
function transactionImportReviewView(){
 const entries=Object.entries(data.transactionImportConflicts||{});
 const labels={CORRESPONDENCIA_AMBIGUA:'Mais de uma ocorrência possível',REGISTRO_PROTEGIDO_SEM_CORRESPONDENCIA:'Registro protegido sem correspondência',CAMPOS_CONTRADITORIOS:'Campos contraditórios'};
 if(!entries.length)return '';
 return '<article class="card"><h2>Revisar reimportações de lançamentos</h2><p>Os lançamentos anteriores foram preservados. Confira a origem antes de reimportar.</p>'+entries.map(([source,review])=>
  '<details><summary>'+esc(source)+' · '+review.conflicts.length+' pendência(s)</summary><p>Confira as evidências abaixo. O backup completo contém todas as pendências e os registros originais.</p>'+
  review.conflicts.slice(0,20).map(conflict=>'<details><summary>'+esc([labels[conflict.code]||conflict.code,...(conflict.fields||[])].join(' · '))+'</summary><pre class="review-json">'+esc(JSON.stringify(conflict,null,2))+'</pre></details>').join('')+'</details>'
 ).join('')+'</article>';
}
const reportImportViewBefore=importView;importView=function(){return reportActions()+reportImportViewBefore()+transactionImportReviewView()+'<article class="card"><h2>Resultado das importações</h2>'+tableView(['Arquivo','Situação','Resultado','Data'],(data.reportLog||[]).map(x=>({Arquivo:x.name,Situação:x.status,Resultado:x.detail,Data:new Date(x.time).toLocaleString('pt-BR')})))+'</article>'};
const reportSettingsBefore=settingsView;settingsView=function(){return reportSettingsBefore()+'<article class="card"><h2>Pastas e arquivos dos relatórios</h2><form id="reportPaths">'+Object.entries({payrollWorkbook:'Planilha histórica dos contracheques',payrollFolder:'Pasta dos contracheques (com subpastas por ano)',investmentReportsFolder:'Pasta dos extratos NEOS, FGTS e INSS',reportsFolder:'Pasta dos relatórios de despesas, receitas e transferências'}).map(([k,label])=>'<label>'+label+'<input name="'+k+'" value="'+esc(settings[k])+'" required></label>').join('')+'<button>Salvar caminhos</button></form></article>'};
const payrollSourceView=payrollView;payrollView=function(){const html=payrollSourceView(),checks=payrollStore().checks||[];return html+(checks.length?'<article class="card"><h2>Conferência da planilha histórica</h2><p class="fine">Os totais abaixo diferem da soma das rubricas. O aplicativo calcula o resumo pelas rubricas e preserva o valor salvo na origem para conferência.</p>'+tableView(['Mês','Líquido salvo na planilha','Soma das rubricas'],checks.map(x=>({'Mês':monthName(x.month),'Líquido salvo na planilha':x.saved,'Soma das rubricas':x.calculated})),(v,h)=>h==='Mês'?esc(v):money(v))+'</article>':'')};
const reportRenderBefore=render;render=function(){localStorage.setItem('controle-contracheques-filtros',JSON.stringify(payrollFilters));if(tab==='payroll'){if(constructionFrame)constructionFrame.hidden=true;renderNav();$('pageTitle').textContent=TITLES.payroll;$('view').innerHTML=payrollView();attach()}else reportRenderBefore()};
const reportAttachBefore=attach;attach=function(){reportAttachBefore();bindMulti('payrollType',payrollFilters,'type');bindMulti('payrollPhase',payrollFilters,'phase');document.querySelectorAll('[data-report-group]').forEach(b=>b.onclick=()=>syncReportGroup(b.dataset.reportGroup).catch(e=>toast(e.message)));$('choosePayroll')?.addEventListener('click',()=>$('fileInput').click());$('reportPaths')?.addEventListener('submit',e=>{e.preventDefault();Object.assign(settings,Object.fromEntries(new FormData(e.target)));saveSettings();toast('Pastas dos relatórios salvas.');render()});for(const [id,key] of [['payrollFrom','from'],['payrollTo','to'],['payrollDescription','description']])$(id)?.addEventListener('change',e=>{payrollFilters[key]=e.target.value;render()})};
const reportInitBefore=init;init=async function(){await reportInitBefore();$('fileInput').accept='.xlsx,.xlsm,.xls,.csv,.pdf';$('fileInput').onchange=e=>{const files=[...e.target.files];e.target.value='';importFiles(files).catch(e=>toast(e.message))}};
