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
function installmentKey(value){
 const match=typeof value==='string'&&value.match(/^(\d+)\s*\/\s*(\d+)$/);
 if(!match)return null;
 const [number,total]=match.slice(1).map(Number);
 return Number.isSafeInteger(total)&&number>0&&number<=total?number+'/'+total:null;
}
function comparisonDescription(t){
 const description=t.description||'',suffix=description.match(/\s+(\d+\s*\/\s*\d+)\s*$/);
 const installment=installmentKey(t.installments);
 return Core.normalize(recurrenceKey(t)==='parcelada'&&installment&&suffix&&installmentKey(suffix[1])===installment?
  description.slice(0,suffix.index):description);
}
const installmentIdentity=t=>recurrenceKey(t)==='parcelada'?installmentKey(t.installments)||t.installments||'':t.installments||'';
const business=t=>JSON.stringify([t.kind,t.dueDate,comparisonDescription(t),Core.normalize(t.account),Core.normalize(t.destination)]);
const identity=t=>JSON.stringify([business(t),minor(valueOf(t)),Core.normalize(t.card),Core.normalize(t.category),Core.normalize(t.subcategory),installmentIdentity(t),recurrenceKey(t),t.notes||'',t.tags||'']);
const sourceId=value=>{let a=2166136261,b=2246822507;for(let i=0;i<value.length;i++){a=Math.imul(a^value.charCodeAt(i),16777619);b=Math.imul(b^value.charCodeAt(i),3266489909)}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0')};
const occurrence=t=>JSON.stringify([business(t),Core.normalize(t.card),installmentIdentity(t),recurrenceKey(t)]);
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
 const batch=review?.schema===Observations.SCHEMA;
 if(review&&(!binding?.etag||(batch?review.profileId!==binding.profileId||!Array.isArray(review.details):
    review.schema!=='candidate-excel-decisions-v1'||stable(review.binding)!==stable(binding)||
    !Array.isArray(review.associations)||!Array.isArray(review.acceptLostLinks))))throw Error('As decisões não correspondem à base, aos relatórios, ao período ou ao ETag.');
 const result=preview(base,options,owned,batch?{binding,capture:review}:review||null);
 if(binding)result.evidenceBinding=binding;
 return result;
}
const opaque=value=>typeof value==='string'&&value.length>0;
function readAssociation(entry,profile){
 const req=entry?.request,envelope={},body=Observations.readEnvelope(entry?.payload,envelope),detail=body.data||body,t=detail.transaction;
 if(entry?.tool!=='get_transaction_details'||req?.requestUpdateOpenFinance!==false||
    Observations.identity(detail,req,profile,body.metadata).code!=='DETAIL_IDENTITY_CONFIRMED'||
    [detail,body,body.metadata,envelope.metadata].some(x=>x?.bankRefreshMayBeRequested===true||x?.requestUpdateOpenFinance===true)||
    [body.metadata,envelope.metadata].some(x=>x?.profileId!=null&&x.profileId!==profile))throw Error('Identidade MCP da associação não confirmada.');
 const due=Observations.calendarDue(t.dueDate),context={data:detail,metadata:body.metadata,envelopeMetadata:envelope.metadata};
 if(!due||!Observations.projectionEvidence(t,context,req).proposalAllowed)throw Error('Vencimento ou valor MCP do detalhe não confirmado.');
 return {detail,t,due};
}
function allocations(t){
 if(!Object.hasOwn(t,'categorySplits'))return null;
 const parts=t.categorySplits;
 const p=t.monetaryProjection;
 if(t.splitId!=null||!Array.isArray(parts)||!parts.length||parts.length>1000||
    (t.categoriesCount!=null&&t.categoriesCount!==parts.length)||
    parts.some(x=>!opaque(x?.id)||!opaque(x.description)||x.subcategory!=null&&typeof x.subcategory!=='string'||
     x.monetaryProjection?.baseCurrency!==p.baseCurrency||x.monetaryProjection.baseScale!==p.baseScale||
     x.monetaryProjection.status!=='confirmed'||x.monetaryProjection.pendingReason!==null||
     x.monetaryProjection.hasEstimates!=null&&x.monetaryProjection.hasEstimates!==false||
     x.monetaryProjection.complete!=null&&x.monetaryProjection.complete!==true||
     x.monetaryProjection.pendingNative!=null&&(!Array.isArray(x.monetaryProjection.pendingNative)||x.monetaryProjection.pendingNative.length)||
     typeof x.monetaryProjection.equivalentMinor!=='string'||!/^[-]?\d+$/.test(x.monetaryProjection.equivalentMinor)||
     x.monetaryProjection.finalMinor!=null&&x.monetaryProjection.finalMinor!==x.monetaryProjection.equivalentMinor)||
    new Set(parts.map(x=>x.id)).size!==parts.length||
    parts.reduce((sum,x)=>sum+BigInt(x.monetaryProjection.equivalentMinor),0n)!==BigInt(p.equivalentMinor))
  throw Error('A associação precisa de evidência individual e soma confirmada do rateio.');
 return parts;
}
function excelOriginalDue(row){
 const value=Core.pick(row.sourceFields||{},'Vencimento_Ori');
 const calendar=Observations.calendarDue(value);
 if(calendar)return calendar;
 // A raw XLSX cell can contain a serial or a Brazilian calendar date.
 if(!(Number.isInteger(value)&&value>60&&value<=2958465)&&
    !(typeof value==='string'&&/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(value)))return null;
 const date=Core.excelDate(value);
 return validDate(date)?date:null;
}
const detailKey=(profile,detail,splitId)=>Observations.identityKey(profile,{id:detail.transaction.id,type:detail.type,occurrenceMonth:detail.month,splitId});
function reviewedAssociation(decision,old,row,profile,observed=null){
 const {detail,t,due}=observed||readAssociation(decision.detail,profile);
 const parts=observed?.parts??allocations(t),part=parts?.find(x=>x.id===decision.splitId),split=part?.id??t.splitId??null;
 if(parts&&!part||!parts&&decision.splitId!=null&&decision.splitId!==split)throw Error('Rateio individual não confirmado.');
 const linked=detailKey(profile,detail,split),oldKey=old&&remote(old),expectedInstallment=installmentKey(row.installments);
 const priorDue=old?.candidateImport?.dueEvidence;
 const allowedDue=due===row.dueDate||due===excelOriginalDue(row)||!!oldKey&&
  (due===priorDue?.mcp&&row.dueDate===priorDue.excel||
   !decision.batch&&due===old.dueDate&&nearDates(row.dueDate,due));
 if(remoteTypes[row.kind]!==Observations.normalizeType(detail.type)||old&&old.kind!==row.kind||
    !allowedDue||oldKey&&oldKey!==linked||!oldKey&&old?.minhasFinancas||
    (t.originId!=null&&!opaque(t.originId)||old?.minhasFinancas?.originId&&old.minhasFinancas.originId!==t.originId))
  throw Error('Identidade ou vencimento do detalhe não corresponde à ocorrência.');
 if((recurrenceKey(row)==='parcelada'&&(!expectedInstallment||expectedInstallment!==installmentKey(t.installmentNumber+'/'+t.installmentsCount)))||
    (t.recurrence!=null&&recurrenceKey({...row,recurrence:t.recurrence})!==recurrenceKey(row))||
    (decision.batch||!old)&&(!opaque(t.description)||comparisonDescription({...row,description:t.description})!==comparisonDescription(row)))
  throw Error('Descrição, recorrência ou parcela não corresponde à ocorrência.');
 if(BigInt((part||t).monetaryProjection.equivalentMinor)!==BigInt(requiredMinor(valueOf(row)))||
    part&&(Core.normalize(part.description)!==Core.normalize(row.category)||Core.normalize(part.subcategory)!==Core.normalize(row.subcategory)))
  throw Error('O valor ou a categoria MCP do detalhe não corresponde à linha Excel.');
 const links=decision.links||{};
 const entity=(remoteId,knownId,reviewed,oldName,newName)=>typeof remoteId==='string'&&remoteId.length&&
   (!knownId||remoteId===knownId)&&(remoteId===knownId&&oldName===newName||reviewed?.remoteId===remoteId&&reviewed?.localName===newName);
 const m=old?.minhasFinancas||{},transfer=row.kind==='Transferência',origin=transfer?t.originAccount:t.account;
 if(!entity(origin?.id,m.accountId,links.account,old?.account,row.account)||
    transfer&&(!entity(t.destinationAccount?.id,m.destinationAccountId,links.destination,old?.destination,row.destination)||origin.id===t.destinationAccount.id)||
    row.card&&!entity(t.card?.id,m.cardId,links.card,old?.card,row.card)||
    !row.card&&t.card?.id)throw Error('Conta ou cartão da associação MCP não confirmado.');
 if(['includedInTotals','monthlySavings','consideredInStatistics'].some(field=>Object.hasOwn(t,field)&&
   (t[field]!=null&&(typeof t[field]!=='boolean'||old&&old[field]!=null&&old[field]!==t[field]))))throw Error('Tratamento patrimonial do detalhe conflita com os campos locais.');
 if(transfer){
  const payment=Observations.calendarDue(t.effectiveDate);
  if(t.completed!=null&&typeof t.completed!=='boolean'||t.effectiveDate!=null&&!payment||
     t.completed===false&&(t.effectiveDate!=null||old?.paymentDate||old?.status==='Efetivada'||row.paymentDate||row.status==='Efetivada')||
     t.completed===true&&(row.status==='Pendente'||payment&&[old?.paymentDate,row.paymentDate].some(d=>d&&d!==payment)))
   throw Error('Situação MCP da transferência contradiz a efetivação comprovada.');
 }
 if(split!==null&&!part&&(m.splitId!==split||old?.categoryAllocation&&identity(old)!==identity(row)))throw Error('A associação precisa de evidência individual do rateio.');

 const ref={...clone(m),profileId:profile,remoteId:t.id,occurrenceMonth:detail.month,splitId:split,accountId:origin.id};
 if(t.originId!=null)ref.originId=t.originId;
 if(transfer)ref.destinationAccountId=t.destinationAccount.id;
 if(t.card?.id)ref.cardId=t.card.id;
 // Keep the contractual originals as evidence; only Excel Vencimento governs this replacement.
 const dueEvidence={excel:row.dueDate,mcp:due,mcpRaw:t.dueDate};
 for(const field of ['originalDate','referenceDate','effectiveDate'])if(Object.hasOwn(t,field))dueEvidence[field]=t[field];
 return {ref,dueEvidence,detail:t,allocation:part?{parent:detailKey(profile,detail,null),totalMinor:t.monetaryProjection.equivalentMinor,
  ids:parts.map(x=>x.id).sort(),evidence:stable([...parts].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)),part:clone(part)}:null};
}
const reviewAnchor=t=>JSON.stringify([t.kind,comparisonDescription(t),Core.normalize(t.account),Core.normalize(t.destination),minor(valueOf(t)),
 Core.normalize(t.category),installmentIdentity(t),recurrenceKey(t)]);
const nearDates=(a,b)=>validDate(a)&&validDate(b)&&Math.abs(Date.parse(a)-Date.parse(b))<=7*86400000;
function groupBy(values,key){
 const map=new Map();
 for(const item of values){const k=key(item);if(!map.has(k))map.set(k,[]);map.get(k).push(item)}
 return map;
}
const comparisonAnchor=t=>JSON.stringify([t.kind,comparisonDescription(t),minor(valueOf(t)),installmentIdentity(t),recurrenceKey(t)]);
const detailAnchor=(kind,t,minor)=>comparisonAnchor({kind,description:t.description,amount:minor/100,recurrence:t.recurrence,
 installments:t.installmentNumber!=null&&t.installmentsCount!=null?t.installmentNumber+'/'+t.installmentsCount:''});
function linkLookup(profile,rows,links,fields){
 const entries=[...links.filter(link=>link?.profileId===profile)];
 for(const row of rows){
  if(row.minhasFinancas?.profileId!==profile||!remote(row)||MF.hasLocalChanges(row))continue;
  for(const [field,local] of fields)entries.push({remoteId:row.minhasFinancas[field],localName:row[local]});
 }
 const byId=groupBy(entries.filter(x=>opaque(x.remoteId)&&opaque(x.localName)),x=>x.remoteId);
 const byName=groupBy(entries.filter(x=>opaque(x.remoteId)&&opaque(x.localName)),x=>x.localName);
 return id=>{
  const names=new Set(byId.get(id)?.map(x=>x.localName));
  const localName=names.size===1?[...names][0]:null;
  return localName&&new Set(byName.get(localName).map(x=>x.remoteId)).size===1?{remoteId:id,localName}:null;
 };
}
function prepareAssociations(review,profile,incoming,records,inScope,accountLinks,cardLinks){
 const exact=groupBy(records,remote),prior=groupBy(records,comparisonAnchor),source=groupBy(incoming,comparisonAnchor);
 const accounts=linkLookup(profile,records,accountLinks,[['accountId','account'],['destinationAccountId','destination']]);
 const cards=linkLookup(profile,records,cardLinks,[['cardId','card']]);
 const proposals=[],unresolved=[],blockedOld=new Set();
 for(const [detailIndex,entry] of review.capture.details.entries()){
  let linked=[];
  const reject=(code,options=[])=>{
   unresolved.push({detailIndex,code,candidates:options.map(row=>row.sourceRef)});
   if(options.length)for(const old of linked)if(inScope(old))blockedOld.add(old);
  };
  try{
   const observed=readAssociation(entry,profile),{detail,t,due}=observed,parts=allocations(t);
   observed.parts=parts;
   const kind=TYPES[Object.values(remoteTypes).indexOf(Observations.normalizeType(detail.type))],transfer=kind==='Transferência';
   if(!opaque(t.description)){reject('DESCRIPTION_UNCONFIRMED');continue}
   const links={account:accounts((transfer?t.originAccount:t.account)?.id),destination:accounts(t.destinationAccount?.id),card:cards(t.card?.id)};
   const group=[];
   for(const part of parts||[null]){
    const splitId=part?.id??t.splitId??null,key=detailKey(profile,detail,splitId);
    const anchor=detailAnchor(kind,t,Number((part||t).monetaryProjection.equivalentMinor));
    linked=exact.get(key)||[];
    const possible=source.get(anchor)||[];
    if(!links.account||transfer&&!links.destination||t.card?.id&&!links.card){reject('ENTITY_LINK_UNCONFIRMED',possible);break}
    if(linked.length>1||linked.some(old=>!inScope(old))||parts&&exact.has(detailKey(profile,detail,null))){reject('LOCAL_IDENTITY_CONFLICT',possible);break}
    const matches=[];
    for(const row of possible){
     if(row.account!==links.account.localName||transfer&&row.destination!==links.destination.localName||
        (row.card||'')!==(links.card?.localName||''))continue;
     const peers=(prior.get(anchor)||[]).filter(old=>
      [old.dueDate,excelOriginalDue(old)].some(day=>day===due||day===row.dueDate)||
      nearDates(old.dueDate,row.dueDate)&&old.account===row.account&&old.card===row.card);
     const identical=peers.filter(old=>identity(old)===identity(row));
     const old=linked[0]||identical.length===1&&inScope(identical[0])&&!identical[0].minhasFinancas&&identical[0]||null;
     if(!old&&peers.length)continue;
     const decision={sourceRef:row.sourceRef,detail:entry,links,splitId,batch:true};
     if(old)decision.oldId=old.id;
     try{reviewedAssociation(decision,old,row,profile,observed);matches.push({decision,source:row,key,old})}catch{}
    }
    if(matches.length!==1){reject(matches.length>1?'EXCEL_MATCH_AMBIGUOUS':possible.length?'EXCEL_MATCH_UNCONFIRMED':'EXCEL_ROW_NOT_FOUND',matches.length>1?matches.map(x=>x.source):possible);break}
    group.push(matches[0]);
   }
   if(group.length===(parts?.length||1))proposals.push({detailIndex,group});
  }catch{reject('DETAIL_EVIDENCE_UNCONFIRMED')}
 }
 const all=proposals.flatMap(x=>x.group),byRow=groupBy(all,x=>x.source),byRemote=groupBy(all,x=>x.key);
 const byOld=groupBy(all.filter(x=>x.decision.oldId),x=>x.decision.oldId);
 const associations=[];
 for(const {detailIndex,group} of proposals){
  if(group.some(x=>byRow.get(x.source).length!==1||byRemote.get(x.key).length!==1||x.decision.oldId&&byOld.get(x.decision.oldId).length!==1)){
   unresolved.push({detailIndex,code:'BATCH_ASSOCIATION_CONFLICT',candidates:group.map(x=>x.source.sourceRef)});
   for(const {old} of group)if(old&&remote(old))blockedOld.add(old);
   continue;
  }
  associations.push(...group.map(x=>x.decision));
 }
 return {decisions:{schema:'candidate-excel-decisions-v1',binding:review.binding,associations,acceptLostLinks:[]},unresolved,blockedOld};
}
function preview(base,{excel=[],packet=null,asOf,period:selected,coverage=null,accountLinks=[],cardLinks=[],includeLegacyPlanilha=false}={},ownedBase=false,review=null){
 if(!base?.data||!Array.isArray(base.data.transactions)||!base.manual||!Array.isArray(base.manual.transactions))throw Error('Envelope de base inválido.');
 if(!excel.length&&!packet)throw Error('Selecione fonte completa para substituição.');
 const annual=window12(asOf),excelPeriod=period(selected||annual);if(excel.length&&excelPeriod.to>'2044-12-31')throw Error('Excel limitado a dezembro de 2044.');
 if(packet){if(excel.length)throw Error('Não misture substituição Excel e observações MCP.');return observationPreview(base,packet,excelPeriod,accountLinks,cardLinks,ownedBase)}
 const profile=String(coverage?.profileId||'');if(!profile)throw Error('Informe o perfil da fonte.');
 const previousProfile=base.data.candidateUpdate?.profileId||base.data.minhasFinancas?.profileId;if(previousProfile&&String(previousProfile)!==profile)throw Error('Perfil diferente da base gerenciada.');
 if(excel.length){if(excel.length!==3||new Set(excel.map(f=>f.name)).size!==3||excel.some(f=>!FILES[f.name]))throw Error('Exigem-se os três relatórios Excel.');if(coverage?.complete!==true||coverage.dateReference!=='due'||String(coverage.profileId)!==profile||!validDate(coverage.from)||!validDate(coverage.to)||coverage.from>excelPeriod.from||coverage.to<excelPeriod.to||stable([...(coverage.types||[])].sort())!==stable([...TYPES].sort()))throw Error('Completude, perfil, tipos e cobertura do Excel devem ser confirmados.');}
 let batchResult=null;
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
  const group=groupBy;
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
  const allRows=[...prior,...candidate.manual.transactions],byRemoteIdentity=group(allRows,remote);
  const linkedOccurrences=new Set(allRows.filter(remote).map(occurrence));
  if(review?.capture)batchResult=prepareAssociations(review,profile,incoming,allRows,inScope,accountLinks,cardLinks);
  const decisions=batchResult?.decisions||review;
  for(const old of batchResult?.blockedOld||[])conflict(old,'Evidência MCP do vínculo existente requer revisão antes da substituição.');
  const proofs=new Map(),allocationGroups=new Map();
  for(const decision of decisions?.associations||[]){
   const row=incomingRefs.get(JSON.stringify(decision.sourceRef)),hasOld=decision.oldId!=null,previous=oldIds.get(decision.oldId);
   if(!row||proofs.has(row)||hasOld&&(previous?.length!==1||usedOld.has(previous[0])))throw Error('Decisão de associação duplicada ou fora da janela.');
   const old=hasOld?previous[0]:null;
   if(old&&!inScope(old))throw Error('Ocorrência anterior protegida ou fora da janela. Revise o intervalo de vencimento.');
   const proof=reviewedAssociation(decision,old,row,profile);
   const linked=remote({...row,minhasFinancas:proof.ref}),existing=byRemoteIdentity.get(linked)||[];
   if(existing.some(x=>x!==old)||!old&&(previousExact.get(identity(row))?.length||linkedOccurrences.has(occurrence(row))))
    throw Error('Identidade remota já presente ou linha anterior sem revisão.');
   proofs.set(row,proof);
   if(old)associate(row,old);
   if(proof.allocation){
    const {parent}=proof.allocation;
    if(!allocationGroups.has(parent))allocationGroups.set(parent,[]);
    allocationGroups.get(parent).push([row,proof.allocation]);
   }
  }
  for(const [parent,entries] of allocationGroups){
   const manifest=entries[0][1],parts=entries.map(([,entry])=>entry.part.id).sort();
   if(stable(parts)!==stable(manifest.ids)||entries.some(([,entry])=>entry.totalMinor!==manifest.totalMinor||entry.evidence!==manifest.evidence)||
      byRemoteIdentity.has(parent)||[...proofs].some(([row,proof])=>remote({...row,minhasFinancas:proof.ref})===parent))
    throw Error('Rateio incompleto, contraditório ou já representado pelo lançamento integral.');
  }
  const accepted=new Set(decisions?.acceptLostLinks||[]);
  if(accepted.size!==(decisions?.acceptLostLinks?.length||0)||[...accepted].some(id=>oldIds.get(id)?.length!==1||!inScope(oldIds.get(id)[0])||
    !hasPrivateEvidence(oldIds.get(id)[0])||usedOld.has(oldIds.get(id)[0])))throw Error('Decisão de perda de vínculo inválida ou contraditória.');

  for(const [key,list] of byExact){
   const previous=previousExact.get(key)||[];
   if(list.length===1&&previous.length===1&&!accepted.has(previous[0].id)&&!proofs.has(list[0])&&!matches.has(list[0])&&!usedOld.has(previous[0]))associate(list[0],previous[0]);
  }
  const remainingOld=group(toRemove.filter(row=>!usedOld.has(row)),occurrence);
  for(const [key,list] of group(incoming.filter(row=>!matches.has(row)&&!proofs.has(row)),occurrence)){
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
      (!proofs.has(row)||remote(equivalent[0])===remote({...row,minhasFinancas:proofs.get(row).ref}))&&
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
   if(!id&&linked){id='candidate-excel:mf:'+sourceId(linked);if(ids.has(id)){conflict(row,'ID remoto conflita com registro preservado.');continue}ids.add(id)}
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
    if(proof.allocation){
     const {parent,totalMinor,ids,part}=proof.allocation;
     next.candidateImport.categoryAllocation={parent,totalMinor,ids,part};
    }
    const detail=proof.detail;
    if(next.kind==='Transferência'&&row.status==='Não informado'&&typeof detail.completed==='boolean'){
     const payment=Observations.calendarDue(detail.effectiveDate);
     if(detail.completed){next.status='Efetivada';if(payment){next.paymentDate=payment;next.effectiveDateKnown=true;next.date=payment}}
     else if(!detail.completed&&detail.effectiveDate===null&&old?.status!=='Efetivada'&&!old?.paymentDate)next.status='Pendente';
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
 return {schema:'controlled-update-preview-v2',passed:!conflicts.length,activeUnchanged:true,...(batchResult?{associationBatch:batchResult.unresolved,preparedDecisions:batchResult.decisions}:{}),window:sourcePeriod,operations,summary,changes:{added:summary.included,updated:0,unchanged:summary.preserved,protected:summary.preserved},pluginChanges:null,conflicts,associationReview,linkTotals:[...linkTotals.values()],dailyImpact:[...dailyImpact.values()],possibleDeletions:(conflicts.length?[]:managedBefore).filter(t=>!newIds.has(t.id)).map(t=>{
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
