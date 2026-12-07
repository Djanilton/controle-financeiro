/* Period replacement is candidate-only: no network, activation or persistence. */
(function(root){'use strict';
const Sources=root.CandidateSources||(typeof require==='function'?require('./candidate-sources.js'):null);
const Core=root.FinanceCore||(typeof require==='function'?require('./app-core.js'):null),MF=root.MinhasFinancasCore||(typeof require==='function'?require('./minhas-financas-core.js'):null),clone=x=>structuredClone(x),CUTOFF='2026-10-01',DATASET='minhas-financas-transactions';
const Observations=root.MinhasFinancasObservations||(typeof require==='function'?require('./minhas-financas-observations.js'):null);
const FILES=Sources.FILES,TYPES=['Despesa','Receita','Transferência'];
const stable=x=>JSON.stringify(x&&typeof x==='object'?Array.isArray(x)?x.map(v=>JSON.parse(stable(v))):Object.fromEntries(Object.keys(x).sort().filter(k=>x[k]!==undefined).map(k=>[k,JSON.parse(stable(x[k]))])):x??null);
function validDate(d){return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d}
function period(p){if(!p||!validDate(p.from)||!validDate(p.to)||p.from<CUTOFF||p.to<p.from)throw Error('Período de vencimento inválido ou anterior ao corte.');return {from:p.from,to:p.to,dateReference:'due'}}
function window12(asOf){if(!validDate(asOf))throw Error('Data de referência inválida.');return period({from:asOf.slice(0,7)+'-01',to:new Date(Date.UTC(Number(asOf.slice(0,4)),Number(asOf.slice(5,7))+11,0)).toISOString().slice(0,10)})}
const projection=t=>t.recurringTemplate||t.isProjection||t.calculated||t.isCalculated||t.isFinancing||t.loanId||t.investmentId||t.constructionId||t.payrollId||t.fgtsId||t.origin==='projection';
const protectedRow=t=>projection(t)||t.includedInTotals===false||t.monthlySavings===true||t.isManual||t.protected||t.manualOverride||(t.minhasFinancas?.observationVersion?Observations.hasLocalChanges(t):MF.hasLocalChanges?.(t))||(validDate(t.dueDate)&&t.dueDate<CUTOFF);
const valueOf=t=>Object.hasOwn(t,'cashAmount')?t.cashAmount:t.amount;
const minor=n=>{try{return typeof n==='number'?Math.round(Sources.money(n)*100):null}catch{return null}};
const requiredMinor=n=>{const value=minor(n);if(value===null)throw Error('Valor monetário desconhecido ou inválido.');return value};
const business=t=>JSON.stringify([t.kind,t.dueDate,Core.normalize(t.description),Core.normalize(t.account),Core.normalize(t.destination)]);
const identity=t=>JSON.stringify([business(t),minor(valueOf(t)),Core.normalize(t.card),Core.normalize(t.category),Core.normalize(t.subcategory),t.installments||'',t.recurrence||'',t.notes||'',t.tags||'']);
const sourceId=value=>{let a=2166136261,b=2246822507;for(let i=0;i<value.length;i++){a=Math.imul(a^value.charCodeAt(i),16777619);b=Math.imul(b^value.charCodeAt(i),3266489909)}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0')};
const occurrence=t=>JSON.stringify([business(t),Core.normalize(t.card),t.installments||'',t.recurrence||'']);
const excelFields=new Set(['id','kind','date','cashAmount','postedDate','dueDate','paymentDate','description','amount','category','subcategory','account','destination','card','expenseType','considerExpense','status','recurrence','installments','notes','source','sourceFields','sourceDocumentName','tags','effectiveDateKnown','candidateImport','importFieldEvidence']);
const hasPrivateEvidence=t=>Object.keys(t).some(key=>!excelFields.has(key)&&t[key]!=null)||!!t.paymentDate||t.status==='Efetivada'||!!t.expenseType||t.considerExpense!=null&&t.considerExpense!=='';
const remote=t=>MF.remoteKey(t);
const inside=(t,p)=>validDate(t.dueDate)&&t.dueDate>=p.from&&t.dueDate<=p.to;
function totals(rows){const groups=new Map();for(const t of rows){if(projection(t)||!validDate(t.dueDate))continue;const key=JSON.stringify([t.dueDate.slice(0,7),t.kind,t.status||'Não informado']);if(!groups.has(key))groups.set(key,{month:t.dueDate.slice(0,7),kind:t.kind,status:t.status||'Não informado',count:0,totalMinor:0,unknownAmounts:0});const g=groups.get(key),amount=minor(valueOf(t));g.count++;if(amount!==null)g.totalMinor+=amount;else g.unknownAmounts++}return [...groups.values()].sort((a,b)=>stable(a).localeCompare(stable(b)))}
function preview(base,{excel=[],packet=null,asOf,period:selected,coverage=null,accountLinks=[],cardLinks=[],includeLegacyPlanilha=false}={},ownedBase=false){
 if(!base?.data||!Array.isArray(base.data.transactions)||!base.manual||!Array.isArray(base.manual.transactions))throw Error('Envelope de base inválido.');
 if(!excel.length&&!packet)throw Error('Selecione fonte completa para substituição.');
 const annual=window12(asOf),excelPeriod=period(selected||annual);if(excel.length&&excelPeriod.to>'2044-12-31')throw Error('Excel limitado a dezembro de 2044.');
 if(packet){if(excel.length)throw Error('Não misture substituição Excel e observações MCP.');return observationPreview(base,packet,excelPeriod,accountLinks,cardLinks,ownedBase)}
 const profile=String(coverage?.profileId||'');if(!profile)throw Error('Informe o perfil da fonte.');
 const previousProfile=base.data.candidateUpdate?.profileId||base.data.minhasFinancas?.profileId;if(previousProfile&&String(previousProfile)!==profile)throw Error('Perfil diferente da base gerenciada.');
 if(excel.length){if(excel.length!==3||new Set(excel.map(f=>f.name)).size!==3||excel.some(f=>!FILES[f.name]))throw Error('Exigem-se os três relatórios Excel.');if(coverage?.complete!==true||coverage.dateReference!=='due'||String(coverage.profileId)!==profile||!validDate(coverage.from)||!validDate(coverage.to)||coverage.from>excelPeriod.from||coverage.to<excelPeriod.to||stable([...(coverage.types||[])].sort())!==stable([...TYPES].sort()))throw Error('Completude, perfil, tipos e cobertura do Excel devem ser confirmados.');}
 const candidate=clone(base),conflicts=[],operations=[],manifest=excel.map(f=>f.name);
 const managed=t=>TYPES.includes(t.kind)&&!protectedRow(t)&&(!t.candidateImport?.dataset||t.candidateImport.dataset===DATASET)&&
  (!t.candidateImport?.profileId||String(t.candidateImport.profileId)===profile)&&(!t.minhasFinancas?.profileId||String(t.minhasFinancas.profileId)===profile)&&
  (t.candidateImport?.dataset===DATASET||t.candidateImport?.source==='excel'||Sources.excelReference(t.source)||
    t.source==='Planilha'&&includeLegacyPlanilha||remote(t)&&String(t.minhasFinancas.profileId)===profile);
 const inScope=t=>inside(t,excelPeriod)&&managed(t);
 function replace(rows){
  const prior=candidate.data.transactions,toRemove=prior.filter(inScope),kept=prior.filter(t=>!inScope(t));
  const protectedRows=[...kept,...candidate.manual.transactions];
  const protectedKeys=new Set(protectedRows.filter(t=>inside(t,excelPeriod)).map(occurrence));
  const protectedRemote=new Set(protectedRows.map(remote).filter(Boolean)),ids=new Set(protectedRows.map(t=>t.id));
  const group=(values,key)=>{const map=new Map();for(const item of values){const k=key(item);if(!map.has(k))map.set(k,[]);map.get(k).push(item)}return map};
  const incoming=rows.filter(t=>inside(t,excelPeriod)),byExact=group(incoming,identity),previousExact=group(toRemove,identity);
  const matches=new Map(),usedOld=new Set(),conflict=(row,reason)=>conflicts.push({description:row.description,dueDate:row.dueDate,kind:row.kind,reason,key:business(row)});
  const associate=(row,old)=>{matches.set(row,old);usedOld.add(old)};
  for(const [key,list] of byExact){
   const previous=previousExact.get(key)||[];
   if(list.length===1&&previous.length===1)associate(list[0],previous[0]);
  }
  const remainingOld=group(toRemove.filter(row=>!usedOld.has(row)),occurrence);
  for(const [key,list] of group(incoming.filter(row=>!matches.has(row)),occurrence)){
   const previous=remainingOld.get(key)||[];
   if(list.length===1&&previous.length===1)associate(list[0],previous[0]);
   else if(previous.some(hasPrivateEvidence))conflict(list[0],'Há vínculos ou situação comprovada em ocorrências indistinguíveis. Revise antes de renovar o conjunto.');
  }
  const incomingBusiness=group(incoming,business);
  for(const previous of toRemove)if(!usedOld.has(previous)&&hasPrivateEvidence(previous)&&incomingBusiness.has(business(previous))){
   conflict(previous,'A renovação pode perder metadados de uma ocorrência semelhante. Revise o vínculo ou a retirada.');
  }
  // Reserve previously used IDs before allocating identifiers for indistinguishable Excel rows.
  for(const old of matches.values())if(old.id){if(ids.has(old.id))conflict(old,'ID conflita com registro preservado.');ids.add(old.id)}
  const sequence=new Map(),remoteKeys=new Set(),out=[];
  for(const row of incoming){
   if(protectedRow(row)||protectedKeys.has(occurrence(row))){conflict(row,'Operação corresponde a registro privado/não gerenciado protegido.');continue}
   const old=matches.get(row),key=identity(row);
   const linked=remote(old||row);
   if(linked&&(protectedRemote.has(linked)||remoteKeys.has(linked))){conflict(row,'Identidade remota conflita com outra ocorrência.');continue}
   if(linked)remoteKeys.add(linked);
   let id=old?.id;
   if(!id){let n=sequence.get(key)||0;do{id='candidate-excel:'+sourceId(key)+(n?'~'+n:'');n++}while(ids.has(id));sequence.set(key,n);ids.add(id)}
   const next={...old,...row,id};
   if(old?.sourceFields&&row.sourceFields)next.sourceFields={...old.sourceFields,...row.sourceFields};
   if(old?.paymentDate&&!row.paymentDate&&row.status!=='Pendente'){
    next.paymentDate=old.paymentDate;next.effectiveDateKnown=true;next.date=old.paymentDate;
   }
   if(old?.status&&row.status==='Não informado'&&(!row.paymentDate||old.status!=='Pendente'))next.status=old.status;
   if(!row.expenseType&&old?.expenseType)next.expenseType=old.expenseType;
   if((row.considerExpense==null||row.considerExpense==='')&&old?.considerExpense!=null)next.considerExpense=old.considerExpense;
   next.candidateImport={...old?.candidateImport,dataset:DATASET,profileId:profile,source:'excel',file:row.source,businessKey:business(row)};
   if(old?.minhasFinancas){next.minhasFinancas=clone(old.minhasFinancas);MF.rebaseImportFingerprint(next)}
   out.push(next);
  }
  operations.push({source:'excel',period:excelPeriod,removed:toRemove.length,included:out.length,preserved:kept.length+candidate.manual.transactions.length});
  if(conflicts.length)return;
  candidate.data.transactions=[...kept,...out];
  // Existing import layers are replayed later. Remove stale in-scope copies and keep the same IDs in the managed layers.
  for(const [kind,layer] of Object.entries(candidate.data.transactionImports||{})){
   if(!TYPES.includes(kind)||!Array.isArray(layer?.transactions)||!layer.transactions.some(managed))continue;
   layer.transactions=[...layer.transactions.filter(t=>!inScope(t)),...out.filter(t=>t.kind===kind).map(clone)];
  }
 }
 if(excel.length){const rows=[];for(const f of excel){if(f.independentControl!==true)throw Error('Controles independentes do Excel não informados.');if(!Array.isArray(f.transactions)||!Number.isInteger(f.expectedCount)||f.expectedCount!==f.transactions.length||!Number.isSafeInteger(f.expectedTotalMinor)||f.transactions.reduce((sum,t)=>sum+requiredMinor(valueOf(t)),0)!==f.expectedTotalMinor)throw Error('Contagens/totais Excel não conciliados.');if(f.windowControl){const control=f.windowControl,selected=f.transactions.filter(t=>inside(t,excelPeriod));if(control.from!==excelPeriod.from||control.to!==excelPeriod.to||control.expectedCount!==selected.length||control.expectedTotalMinor!==selected.reduce((sum,t)=>sum+requiredMinor(valueOf(t)),0))throw Error('Controles da janela de vencimento não conciliados.')}for(const t of f.transactions){if(!validDate(t.dueDate)||!t.description||!t.account||t.kind!==FILES[f.name]||minor(valueOf(t))===null||t.kind==='Transferência'&&!t.destination)throw Error('Excel sem vencimento/campos obrigatórios válidos.');rows.push({...clone(t),source:f.name,id:'candidate-excel:'+encodeURIComponent(business(t))})}}replace(rows)}
 if(conflicts.length)candidate.data.transactions=clone(base.data.transactions);
 if(!conflicts.length)candidate.data.candidateUpdate={schema:2,mode:'replace-due-period',dataset:DATASET,profileId:profile,cutoff:CUTOFF,window:annual,excel:manifest.length?manifest:base.data.candidateUpdate?.excel||[],pluginPeriods:base.data.candidateUpdate?.pluginPeriods||[],pluginGeneratedAt:base.data.candidateUpdate?.pluginGeneratedAt||null};
 const sourcePeriod=excelPeriod,managedBefore=base.data.transactions.filter(inScope),newIds=new Set(candidate.data.transactions.map(t=>t.id));
 let summary={removed:operations[0].removed,included:operations[0].included,preserved:operations[0].preserved,conflicting:conflicts.length};
 if(conflicts.length)summary={removed:0,included:0,preserved:base.data.transactions.length+base.manual.transactions.length,conflicting:conflicts.length};
 return {schema:'controlled-update-preview-v2',passed:!conflicts.length,activeUnchanged:true,window:sourcePeriod,operations,summary,changes:{added:summary.included,updated:0,unchanged:summary.preserved,protected:summary.preserved},pluginChanges:null,conflicts,possibleDeletions:(conflicts.length?[]:managedBefore).filter(t=>!newIds.has(t.id)).map(t=>({id:t.id,description:t.description,dueDate:t.dueDate,kind:t.kind,reason:'Remoção candidata por substituição completa confirmada.'})),before:totals([...base.data.transactions,...base.manual.transactions]),after:totals([...candidate.data.transactions,...candidate.manual.transactions]),undo:ownedBase?base:clone(base),candidate};
}
function observationPreview(base,packet,window,accountLinks,cardLinks,ownedBase){
 const localIds=[...base.data.transactions,...base.manual.transactions].map(t=>t.id);if(localIds.some(id=>typeof id!=='string'||!id)||new Set(localIds).size!==localIds.length)throw Error('LOCAL_IDENTITY_AMBIGUOUS');
 const priorProfile=base.data.candidateUpdate?.profileId||base.data.minhasFinancas?.profileId;
 if(priorProfile&&priorProfile!==packet.profileId)throw Error('Perfil diferente da base gerenciada.');
 const result=Sources.fromObservations(base.data.transactions,packet,{window,accountLinks,cardLinks,protectedRecords:base.manual.transactions,isProtected:protectedRow});
 const candidate=clone({...base,data:{...base.data,transactions:[]}});candidate.data.transactions=result.rows;if(result.passed&&!result.mappingOnly)candidate.data.mcpObservationReview={schema:'mcp-observation-review-v1',profileId:packet.profileId,window,snapshot:false,complete:false,replacementAllowed:false,applyAllowed:false};
 return {schema:'controlled-update-preview-v2',mode:'mcp-observations',mappingOnly:result.mappingOnly===true,mappingReport:result.mappingReport,passed:result.passed,activeUnchanged:true,window,snapshot:false,complete:false,replacementAllowed:false,applyAllowed:false,
 operations:[{source:'plugin',mode:'observations',period:window,removed:0,included:result.changes.added}],
 summary:{removed:0,included:result.passed?result.changes.added:0,preserved:base.data.transactions.length+base.manual.transactions.length,conflicting:result.conflicts.length},
 changes:result.changes,categoryReports:result.categoryReports||[],pluginChanges:result.changes,conflicts:result.conflicts,notObserved:result.notObserved,proposals:result.proposals,warnings:result.warnings,possibleDeletions:[],
 before:totals([...base.data.transactions,...base.manual.transactions]),after:totals([...candidate.data.transactions,...candidate.manual.transactions]),undo:ownedBase?base:clone(base),candidate};
}
function undo(result){return clone(result.undo)}
function recoverReview(value,signature,ownedValue=false){
 const state=x=>x?.schema===1&&Array.isArray(x.data?.transactions)&&Array.isArray(x.manual?.transactions);
 const count=n=>Number.isSafeInteger(n)&&n>=0;
 const group=r=>r&&count(r.count)&&Number.isSafeInteger(r.totalMinor)&&count(r.unknownAmounts||0);
 const span=p=>p&&validDate(p.from)&&validDate(p.to)&&p.from<=p.to;
 const p=value?.preview;
 if(value?.schema!=='candidate-review-v1'||p?.schema!=='controlled-update-preview-v2'||!state(p.candidate)||!state(p.undo)||typeof p.passed!=='boolean'||!span(p.window)||!Array.isArray(p.before)||!p.before.every(group)||!Array.isArray(p.after)||!p.after.every(group)||!Array.isArray(p.conflicts)||!p.conflicts.every(c=>c&&typeof c.reason==='string')||!Array.isArray(p.operations)||!p.operations.every(o=>['excel','plugin'].includes(o.source)&&span(o.period))||!p.summary||!['removed','included','preserved','conflicting'].every(k=>count(p.summary[k]))||typeof value.sourceSignature!=='string')throw Error('Formato de revisão candidata não reconhecido.');
 if(p.operations.some(o=>o.source==='plugin')&&(p.mode!=='mcp-observations'||p.replacementAllowed!==false||p.applyAllowed!==false||p.snapshot!==false||p.complete!==false||p.summary.removed!==0||p.possibleDeletions?.length!==0||p.operations.some(o=>o.source==='plugin'&&(o.mode!=='observations'||o.removed!==0))))throw Error('Revisão MCP antiga de substituição bloqueada; gere comparação por observações.');
 if(p.mappingOnly&&(stable(p.candidate)!==stable(p.undo)||p.summary.included!==0||p.proposals?.length!==0))throw Error('Captura de detalhes não pode alterar a candidata.');
 if(p.mode==='mcp-observations'){
  const index=new Map(p.candidate.data.transactions.map(t=>[t.id,t]));
  if(index.size!==p.candidate.data.transactions.length||p.undo.data.transactions.some(t=>!index.has(t.id)||protectedRow(t)&&stable(t)!==stable(index.get(t.id)))||stable(p.undo.manual)!==stable(p.candidate.manual))throw Error('Revisão de observações perdeu identidade ou alterou registro protegido.');
 }
 if(value.sourceSignature!==signature||JSON.stringify({data:p.undo.data,manual:p.undo.manual})!==signature)throw Error('A base ativa difere da revisão exportada. Gere nova prévia; nenhuma restauração foi aplicada.');
 return {...(ownedValue?p:clone(p)),restored:true};
}
const api={FILES,CUTOFF,window12,preview:(base,options)=>preview(base,options),previewOwned:(base,options)=>preview(base,options,true),undo,recoverReview:(value,signature)=>recoverReview(value,signature),recoverReviewOwned:(value,signature)=>recoverReview(value,signature,true)};if(typeof module==='object')module.exports=api;else root.CandidateUpdate=api;
})(globalThis);
