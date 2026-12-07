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
const remoteTypes={Despesa:'expenses',Receita:'incomes','Transferência':'transfers'};
function recurrenceKey(t){
 const value=Core.normalize(t.recurrence);
 if(['fixa','fixa mensal'].includes(value)||t.kind!=='Despesa'&&value==='mensal')return 'fixa';
 if(['parcelada','parcelado','parcelamento','parcelada (mensal)'].includes(value))return 'parcelada';
 if(value==='avulsa'||value==='avulso')return 'avulsa';
 if(/^[fmnp]$/.test(value)){
  try{return Core.normalize(Observations.recurrence({recurrence:value.toUpperCase()},remoteTypes[t.kind]))}catch{return value}
 }
 return value;
}
const business=t=>JSON.stringify([t.kind,t.dueDate,Core.normalize(t.description),Core.normalize(t.account),Core.normalize(t.destination)]);
const identity=t=>JSON.stringify([business(t),minor(valueOf(t)),Core.normalize(t.card),Core.normalize(t.category),Core.normalize(t.subcategory),t.installments||'',recurrenceKey(t),t.notes||'',t.tags||'']);
const sourceId=value=>{let a=2166136261,b=2246822507;for(let i=0;i<value.length;i++){a=Math.imul(a^value.charCodeAt(i),16777619);b=Math.imul(b^value.charCodeAt(i),3266489909)}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0')};
const occurrence=t=>JSON.stringify([business(t),Core.normalize(t.card),t.installments||'',recurrenceKey(t)]);
const excelFields=new Set(['id','kind','date','cashAmount','postedDate','dueDate','paymentDate','description','amount','category','subcategory','account','destination','card','expenseType','considerExpense','status','recurrence','installments','notes','source','sourceFields','sourceDocumentName','tags','effectiveDateKnown','candidateImport','importFieldEvidence']);
const hasPrivateEvidence=t=>Object.keys(t).some(key=>!excelFields.has(key)&&t[key]!=null)||!!t.paymentDate||t.status==='Efetivada'||!!t.expenseType||!!t.notes||!!t.tags||t.considerExpense!=null&&t.considerExpense!=='';
const remote=t=>MF.remoteKey(t);
const inside=(t,p)=>validDate(t.dueDate)&&t.dueDate>=p.from&&t.dueDate<=p.to;
function totals(rows){const groups=new Map();for(const t of rows){if(projection(t)||!validDate(t.dueDate))continue;const key=JSON.stringify([t.dueDate.slice(0,7),t.kind,t.status||'Não informado']);if(!groups.has(key))groups.set(key,{month:t.dueDate.slice(0,7),kind:t.kind,status:t.status||'Não informado',count:0,totalMinor:0,unknownAmounts:0});const g=groups.get(key),amount=minor(valueOf(t));g.count++;if(amount!==null)g.totalMinor+=amount;else g.unknownAmounts++}return [...groups.values()].sort((a,b)=>stable(a).localeCompare(stable(b)))}
function digest(value){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 return root.crypto.subtle.digest('SHA-256',bytes).then(hash=>Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''));
}
async function evidenceBinding(base,{excel,asOf,period:selected,coverage,baseEtag,includeLegacyPlanilha=false}){
 return {baseHash:await digest(base),sourceHash:await digest([...excel].sort((a,b)=>a.name.localeCompare(b.name))),window:period(selected||window12(asOf)),
  profileId:coverage.profileId,etag:baseEtag||null,includeLegacyPlanilha};
}
async function previewReviewed(base,options,owned=false){
 if(!owned){base=clone(base);options=clone(options)}
 if(options.packet){if(options.decisions)throw Error('Decisões de identidade são exclusivas da carga Excel.');return preview(base,options,owned)}
 const binding=options.excel?.length?await evidenceBinding(base,options):null,review=options.decisions;
 if(review&&(review.schema!=='candidate-excel-decisions-v1'||!binding?.etag||stable(review.binding)!==stable(binding)||
   !Array.isArray(review.associations)||!Array.isArray(review.acceptLostLinks)))throw Error('As decisões não correspondem à base, aos relatórios, ao período ou ao ETag.');
 const result=preview(base,options,owned,review||null);
 if(binding)result.evidenceBinding=binding;
 return result;
}
function reviewedAssociation(decision,old,row,profile){
 const entry=decision.detail,req=entry?.request;
 const envelope={},body=Observations.readEnvelope(entry?.payload,envelope),detail=body.data||body,t=detail.transaction;
 if(entry.tool!=='get_transaction_details'||req?.requestUpdateOpenFinance!==false||
    Observations.identity(detail,req,profile,body.metadata).code!=='DETAIL_IDENTITY_CONFIRMED'||
    Observations.normalizeType(req.type)!==remoteTypes[row.kind]||old.kind!==row.kind||
    [detail,body,body.metadata,envelope.metadata].some(x=>x?.bankRefreshMayBeRequested===true||x?.requestUpdateOpenFinance===true))throw Error('Identidade MCP da associação não confirmada.');
 const due=Observations.calendarDue(t.dueDate);
 const linked=Observations.identityKey(profile,{id:t.id,type:detail.type,occurrenceMonth:detail.month,splitId:t.splitId??null});
 if((body.metadata?.profileId!=null&&body.metadata.profileId!==profile)||(envelope.metadata?.profileId!=null&&envelope.metadata.profileId!==profile)||!due||remote(old)&&remote(old)!==linked||!remote(old)&&old.minhasFinancas||
    (!remote(old)&&old.dueDate!==due&&old.dueDate!==row.dueDate)||
    (remote(old)&&old.dueDate!==due&&old.dueDate!==row.dueDate&&old.candidateImport?.dueEvidence?.mcp!==due))throw Error('Identidade ou vencimento do detalhe não corresponde à ocorrência anterior.');
 const context={data:detail,metadata:body.metadata,envelopeMetadata:envelope.metadata};
 if(!Observations.projectionEvidence(t,context,req).proposalAllowed||Number(t.monetaryProjection.equivalentMinor)!==minor(valueOf(row)))throw Error('O valor MCP do detalhe não corresponde à linha Excel.');
 const links=decision.links||{};
 const entity=(remoteId,knownId,reviewed,oldName,newName)=>typeof remoteId==='string'&&remoteId.length&&
   (remoteId===knownId&&oldName===newName||reviewed?.remoteId===remoteId&&reviewed?.localName===newName);
 const m=old.minhasFinancas||{},transfer=row.kind==='Transferência',origin=transfer?t.originAccount:t.account;
 if(!entity(origin?.id,m.accountId,links.account,old.account,row.account)||
    transfer&&(!entity(t.destinationAccount?.id,m.destinationAccountId,links.destination,old.destination,row.destination)||origin.id===t.destinationAccount.id)||
    row.card&&!entity(t.card?.id,m.cardId,links.card,old.card,row.card)||
    !row.card&&t.card?.id)throw Error('Conta ou cartão da associação MCP não confirmado.');
 if(['includedInTotals','monthlySavings','consideredInStatistics'].some(field=>Object.hasOwn(t,field)&&
   (typeof t[field]!=='boolean'||Object.hasOwn(old,field)&&old[field]!==t[field])))throw Error('Tratamento patrimonial do detalhe conflita com os campos locais.');
 if(transfer&&row.status==='Não informado'&&t.completed===false&&(old.paymentDate||old.status==='Efetivada'))throw Error('Situação MCP da transferência contradiz a efetivação preservada.');
 const split=t.splitId??null;
 if(split!==null&&(m.splitId!==split||old.categoryAllocation&&identity(old)!==identity(row))||t.categorySplits?.length>1)throw Error('A associação precisa de evidência individual do rateio.');
 const ref={...clone(m),profileId:profile,remoteId:t.id,occurrenceMonth:detail.month,splitId:split,accountId:origin.id};
 if(transfer)ref.destinationAccountId=t.destinationAccount.id;
 if(t.card?.id)ref.cardId=t.card.id;
 // Keep the contractual originals as evidence; only Excel Vencimento governs this replacement.
 const dueEvidence={excel:row.dueDate,mcp:due,mcpRaw:t.dueDate};
 for(const field of ['originalDate','referenceDate','effectiveDate'])if(Object.hasOwn(t,field))dueEvidence[field]=t[field];
 return {ref,dueEvidence,detail:t};
}
const reviewAnchor=t=>JSON.stringify([t.kind,Core.normalize(t.description),Core.normalize(t.account),Core.normalize(t.destination),minor(valueOf(t)),
 Core.normalize(t.category),t.installments||'',recurrenceKey(t)]);
const nearDates=(a,b)=>validDate(a)&&validDate(b)&&Math.abs(Date.parse(a)-Date.parse(b))<=7*86400000;
function preview(base,{excel=[],packet=null,asOf,period:selected,coverage=null,accountLinks=[],cardLinks=[],includeLegacyPlanilha=false}={},ownedBase=false,review=null){
 if(!base?.data||!Array.isArray(base.data.transactions)||!base.manual||!Array.isArray(base.manual.transactions))throw Error('Envelope de base inválido.');
 if(!excel.length&&!packet)throw Error('Selecione fonte completa para substituição.');
 const annual=window12(asOf),excelPeriod=period(selected||annual);if(excel.length&&excelPeriod.to>'2044-12-31')throw Error('Excel limitado a dezembro de 2044.');
 if(packet){if(excel.length)throw Error('Não misture substituição Excel e observações MCP.');return observationPreview(base,packet,excelPeriod,accountLinks,cardLinks,ownedBase)}
 const profile=String(coverage?.profileId||'');if(!profile)throw Error('Informe o perfil da fonte.');
 const previousProfile=base.data.candidateUpdate?.profileId||base.data.minhasFinancas?.profileId;if(previousProfile&&String(previousProfile)!==profile)throw Error('Perfil diferente da base gerenciada.');
 if(excel.length){if(excel.length!==3||new Set(excel.map(f=>f.name)).size!==3||excel.some(f=>!FILES[f.name]))throw Error('Exigem-se os três relatórios Excel.');if(coverage?.complete!==true||coverage.dateReference!=='due'||String(coverage.profileId)!==profile||!validDate(coverage.from)||!validDate(coverage.to)||coverage.from>excelPeriod.from||coverage.to<excelPeriod.to||stable([...(coverage.types||[])].sort())!==stable([...TYPES].sort()))throw Error('Completude, perfil, tipos e cobertura do Excel devem ser confirmados.');}
 const candidate=clone(base),conflicts=[],operations=[],associationReview=[],linkTotals=new Map(),dailyImpact=new Map(),manifest=excel.map(f=>f.name);
 const managed=t=>TYPES.includes(t.kind)&&!protectedRow(t)&&(!t.candidateImport?.dataset||t.candidateImport.dataset===DATASET)&&
  (!t.candidateImport?.profileId||String(t.candidateImport.profileId)===profile)&&(!t.minhasFinancas?.profileId||String(t.minhasFinancas.profileId)===profile)&&
  (t.candidateImport?.dataset===DATASET||t.candidateImport?.source==='excel'||Sources.excelReference(t.source)||
    t.source==='Planilha'&&includeLegacyPlanilha||remote(t)&&String(t.minhasFinancas.profileId)===profile);
 const inScope=t=>inside(t,excelPeriod)&&managed(t);
 function replace(rows){
  const prior=candidate.data.transactions,toRemove=prior.filter(inScope),kept=prior.filter(t=>!inScope(t));
  const protectedRows=[...kept,...candidate.manual.transactions];
  const protectedKeys=new Set(protectedRows.filter(t=>inside(t,excelPeriod)).map(occurrence));
  const anchoredProtected=protectedRows.filter(row=>row.candidateImport?.dataset===DATASET&&row.candidateImport.profileId===profile&&
   row.candidateImport.dueEvidence&&inside(row,excelPeriod)&&!projection(row)&&!row.isManual&&!row.manualOverride&&!MF.hasLocalChanges(row));
  const protectedRemote=new Set(protectedRows.map(remote).filter(Boolean)),ids=new Set(protectedRows.map(t=>t.id));
  const group=(values,key)=>{const map=new Map();for(const item of values){const k=key(item);if(!map.has(k))map.set(k,[]);map.get(k).push(item)}return map};
  const summarizeLink=(row,state)=>{
   const month=row.dueDate.slice(0,7),key=JSON.stringify([month,row.kind,state]);
   const group=linkTotals.get(key)||{month,kind:row.kind,state,count:0,totalMinor:0,paymentKnown:0,classificationKnown:0,unknownAmounts:0};
   group.count++;
   const cents=minor(valueOf(row));if(cents===null||!Number.isSafeInteger(group.totalMinor+cents))group.unknownAmounts++;else group.totalMinor+=cents;
   if(row.paymentDate)group.paymentKnown++;
   if(row.expenseType||['includedInTotals','monthlySavings','consideredInStatistics','considerExpense'].some(f=>typeof row[f]==='boolean'))group.classificationKnown++;
   linkTotals.set(key,group);
  };
  const summarizeDay=(row,side)=>{
   for(const [basis,day] of [['vencimento',row.dueDate],['efetivação',row.paymentDate]])if(validDate(day)){
    const key=JSON.stringify([basis,day,row.kind]),entry=dailyImpact.get(key)||{basis,day,kind:row.kind,beforeCount:0,afterCount:0,beforeMinor:0,afterMinor:0,unknownAmounts:0};
    entry[side+'Count']++;
    const cents=minor(valueOf(row));if(cents===null||!Number.isSafeInteger(entry[side+'Minor']+cents))entry.unknownAmounts++;else entry[side+'Minor']+=cents;
    dailyImpact.set(key,entry);
   }
  };
  const incoming=rows.filter(t=>inside(t,excelPeriod)),byExact=group(incoming,identity),previousExact=group(toRemove,identity);
  const protectedExact=group(anchoredProtected,t=>t.candidateImport.excelIdentity||identity(t));
  const matches=new Map(),usedOld=new Set(),conflict=(row,reason)=>conflicts.push({description:row.description,dueDate:row.dueDate,kind:row.kind,reason,key:business(row)});
  const associate=(row,old)=>{matches.set(row,old);usedOld.add(old)};
  const incomingRefs=new Map(incoming.map(row=>[JSON.stringify(row.sourceRef),row]));
  const oldIds=group(prior,row=>row.id);
  const proofs=new Map();
  for(const decision of review?.associations||[]){
   const row=incomingRefs.get(JSON.stringify(decision.sourceRef)),previous=oldIds.get(decision.oldId);
   if(!row||previous?.length!==1||matches.has(row)||usedOld.has(previous[0]))throw Error('Decisão de associação duplicada ou fora da janela.');
   const old=previous[0];
   if(!inScope(old))throw Error('Ocorrência anterior protegida ou fora da janela. Revise o intervalo de vencimento.');
   proofs.set(row,reviewedAssociation(decision,old,row,profile));
   associate(row,old);
  }
  const accepted=new Set(review?.acceptLostLinks||[]);
  if(accepted.size!==(review?.acceptLostLinks?.length||0)||[...accepted].some(id=>oldIds.get(id)?.length!==1||!inScope(oldIds.get(id)[0])||
    !hasPrivateEvidence(oldIds.get(id)[0])||usedOld.has(oldIds.get(id)[0])))throw Error('Decisão de perda de vínculo inválida ou contraditória.');

  for(const [key,list] of byExact){
   const previous=previousExact.get(key)||[];
   if(list.length===1&&previous.length===1&&!accepted.has(previous[0].id)&&!matches.has(list[0])&&!usedOld.has(previous[0]))associate(list[0],previous[0]);
  }
  const remainingOld=group(toRemove.filter(row=>!usedOld.has(row)),occurrence);
  for(const [key,list] of group(incoming.filter(row=>!matches.has(row)),occurrence)){
   const previous=remainingOld.get(key)||[];
   if(list.length===1&&previous.length===1&&!accepted.has(previous[0].id))associate(list[0],previous[0]);
  }
  const ambiguousIds=new Set();
  const incomingBusiness=group(incoming,business),anchors=group(incoming,reviewAnchor);
  for(const previous of prior){
   const historicLinked=validDate(previous.dueDate)&&previous.dueDate<CUTOFF&&previous.minhasFinancas?.profileId===profile&&!!remote(previous);
   if(usedOld.has(previous)||!hasPrivateEvidence(previous)||!managed(previous)&&!historicLinked)continue;
   const peers=[...new Set([...(incomingBusiness.get(business(previous))||[]),...(anchors.get(reviewAnchor(previous))||[]).filter(row=>nearDates(row.dueDate,previous.dueDate))])];
   if(!inside(previous,excelPeriod)&&!peers.length)continue;
   const state=peers.length&&!accepted.has(previous.id)?'ambiguo':'perdido';
   associationReview.push({id:previous.id,remoteIdentity:remote(previous),state,dueDate:previous.dueDate,kind:previous.kind,
    candidates:peers.map(t=>({sourceRef:t.sourceRef,dueDate:t.dueDate,card:t.card,occupied:matches.has(t)})),acceptedLoss:accepted.has(previous.id)});
   if(state==='ambiguo'){
    ambiguousIds.add(previous.id);
    summarizeLink(previous,state);
    conflict(previous,inScope(previous)?'Há metadados em uma ocorrência sem correspondência comprovada. Confira as sugestões privadas.':'Possível ocorrência cruza a borda da janela. Revise os dois vencimentos antes de renovar.');
   }
  }
  // Reserve previously used IDs before allocating identifiers for indistinguishable Excel rows.
  for(const old of matches.values())if(old.id){if(ids.has(old.id))conflict(old,'ID conflita com registro preservado.');ids.add(old.id)}
  const sequence=new Map(),remoteKeys=new Set(),out=[];
  for(const row of incoming){
   const equivalent=protectedExact.get(identity(row));
   if(equivalent?.length===1&&byExact.get(identity(row)).length===1&&!matches.has(row)&&
      (row.status==='Não informado'||equivalent[0].status===row.status)&&(!row.paymentDate||equivalent[0].paymentDate===row.paymentDate)){
    summarizeLink(equivalent[0],'preservado');
    continue;
   }
   if(protectedRow(row)||protectedKeys.has(occurrence(row))){conflict(row,'Operação corresponde a registro privado/não gerenciado protegido.');continue}
   const old=matches.get(row),key=identity(row),proof=proofs.get(row);
   const linked=remote(proof?{...row,minhasFinancas:proof.ref}:old||row);
   if(linked&&(protectedRemote.has(linked)||remoteKeys.has(linked))){conflict(row,'Identidade remota conflita com outra ocorrência.');continue}
   if(linked)remoteKeys.add(linked);
   let id=old?.id;
   if(!id){let n=sequence.get(key)||0;do{id='candidate-excel:'+sourceId(key)+(n?'~'+n:'');n++}while(ids.has(id));sequence.set(key,n);ids.add(id)}
   const {sourceRef,...imported}=row;
   const next={...old,...imported,id};
   if(old?.sourceFields&&row.sourceFields)next.sourceFields={...old.sourceFields,...row.sourceFields};
   if(old?.paymentDate&&!row.paymentDate&&row.status!=='Pendente'){
    next.paymentDate=old.paymentDate;next.effectiveDateKnown=true;next.date=old.paymentDate;
   }
   if(old?.status&&row.status==='Não informado'&&(!row.paymentDate||old.status!=='Pendente'))next.status=old.status;
   if(!row.expenseType&&old?.expenseType)next.expenseType=old.expenseType;
   if((row.considerExpense==null||row.considerExpense==='')&&old?.considerExpense!=null)next.considerExpense=old.considerExpense;
   if(!row.notes&&old?.notes)next.notes=old.notes;
   if(!row.tags&&old?.tags)next.tags=old.tags;
   if(!row.category&&old?.category)next.category=old.category;
   if(!row.subcategory&&old?.subcategory)next.subcategory=old.subcategory;
   next.candidateImport={...old?.candidateImport,dataset:DATASET,profileId:profile,source:'excel',file:row.source,businessKey:business(row),excelIdentity:identity(row)};
   if(proof){
    next.minhasFinancas=proof.ref;
    next.candidateImport.dueEvidence=proof.dueEvidence;
    const detail=proof.detail;
    if(next.kind==='Transferência'&&row.status==='Não informado'&&typeof detail.completed==='boolean'){
     const payment=Observations.calendarDue(detail.effectiveDate);
     if(detail.completed){next.status='Efetivada';if(payment){next.paymentDate=payment;next.effectiveDateKnown=true;next.date=payment}}
     else if(!detail.completed&&detail.effectiveDate===null&&old.status!=='Efetivada'&&!old.paymentDate)next.status='Pendente';
    }
    for(const field of ['includedInTotals','monthlySavings','consideredInStatistics']){
     if(typeof detail[field]==='boolean'&&(!Object.hasOwn(next,field)||next[field]===detail[field]))next[field]=detail[field];
    }
   }else if(old?.minhasFinancas)next.minhasFinancas=clone(old.minhasFinancas);
   if(next.minhasFinancas)MF.rebaseImportFingerprint(next);
   summarizeLink(next,linked?(old&&remote(old)?'preservado':'recuperado'):'sem-vinculo');
   if(linked)associationReview.push({id,remoteIdentity:linked,state:old&&remote(old)?'preservado':'recuperado',sourceRef,previousDueDate:old?.dueDate,dueDate:row.dueDate});
   summarizeDay(next,'after');
   out.push(next);
  }
  for(const row of toRemove){
   summarizeDay(row,'before');
   if(!usedOld.has(row)&&hasPrivateEvidence(row)&&!ambiguousIds.has(row.id))summarizeLink(row,'perdido');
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
 if(excel.length){const rows=[];for(const f of excel){if(f.independentControl!==true)throw Error('Controles independentes do Excel não informados.');if(!Array.isArray(f.transactions)||!Number.isInteger(f.expectedCount)||f.expectedCount!==f.transactions.length||!Number.isSafeInteger(f.expectedTotalMinor)||f.transactions.reduce((sum,t)=>sum+requiredMinor(valueOf(t)),0)!==f.expectedTotalMinor)throw Error('Contagens/totais Excel não conciliados.');if(f.windowControl){const control=f.windowControl,selected=f.transactions.filter(t=>inside(t,excelPeriod));if(control.from!==excelPeriod.from||control.to!==excelPeriod.to||control.expectedCount!==selected.length||control.expectedTotalMinor!==selected.reduce((sum,t)=>sum+requiredMinor(valueOf(t)),0))throw Error('Controles da janela de vencimento não conciliados.')}for(const [rowIndex,t] of f.transactions.entries()){if(!validDate(t.dueDate)||!t.description||!t.account||t.kind!==FILES[f.name]||minor(valueOf(t))===null||t.kind==='Transferência'&&!t.destination)throw Error('Excel sem vencimento/campos obrigatórios válidos.');rows.push({...clone(t),source:f.name,sourceRef:{file:f.name,rowIndex},id:'candidate-excel:'+encodeURIComponent(business(t))})}}replace(rows)}
 if(conflicts.length)candidate.data.transactions=clone(base.data.transactions);
 if(!conflicts.length)candidate.data.candidateUpdate={schema:2,mode:'replace-due-period',dataset:DATASET,profileId:profile,cutoff:CUTOFF,window:annual,excel:manifest.length?manifest:base.data.candidateUpdate?.excel||[],pluginPeriods:base.data.candidateUpdate?.pluginPeriods||[],pluginGeneratedAt:base.data.candidateUpdate?.pluginGeneratedAt||null};
 const lossDetails=new Map(associationReview.filter(row=>row.state==='perdido').map(row=>[row.id,row]));
 const sourcePeriod=excelPeriod,managedBefore=base.data.transactions.filter(inScope),newIds=new Set(candidate.data.transactions.map(t=>t.id));
 let summary={removed:operations[0].removed,included:operations[0].included,preserved:operations[0].preserved,conflicting:conflicts.length};
 if(conflicts.length)summary={removed:0,included:0,preserved:base.data.transactions.length+base.manual.transactions.length,conflicting:conflicts.length};
 return {schema:'controlled-update-preview-v2',passed:!conflicts.length,activeUnchanged:true,window:sourcePeriod,operations,summary,changes:{added:summary.included,updated:0,unchanged:summary.preserved,protected:summary.preserved},pluginChanges:null,conflicts,associationReview,linkTotals:[...linkTotals.values()],dailyImpact:[...dailyImpact.values()],possibleDeletions:(conflicts.length?[]:managedBefore).filter(t=>!newIds.has(t.id)).map(t=>{
 const evidence=lossDetails.get(t.id);
 return {id:t.id,description:t.description,dueDate:t.dueDate,kind:t.kind,remoteIdentity:remote(t),
  reason:evidence?.candidates.length?'ID novo; vínculo/metadados anteriores não reaproveitados após revisão.':'Retirada do conjunto anterior pela renovação Excel completa.'};
 }),before:totals([...base.data.transactions,...base.manual.transactions]),after:totals([...candidate.data.transactions,...candidate.manual.transactions]),undo:ownedBase?base:clone(base),candidate};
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
const api={FILES,CUTOFF,window12,previewReviewed,preview:(base,options)=>{if(options?.decisions)throw Error('Use a prévia com verificação da origem das decisões.');return preview(base,options)},previewOwned:(base,options)=>preview(base,options,true),undo,recoverReview:(value,signature)=>recoverReview(value,signature),recoverReviewOwned:(value,signature)=>recoverReview(value,signature,true)};if(typeof module==='object')module.exports=api;else root.CandidateUpdate=api;
})(globalThis);
