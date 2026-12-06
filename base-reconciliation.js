/* Conservative read-only reconciliation; no network or persistence. */
(function(root){'use strict';
const copy=x=>structuredClone(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function stable(x){function encode(v){if(v===undefined)return ['undefined'];if(v===null)return ['null'];if(Array.isArray(v))return ['array',v.map(encode)];if(object(v))return ['object',Object.keys(v).sort().map(k=>[k,encode(v[k])])];return [typeof v,v]}return JSON.stringify(encode(x))}
const present=v=>typeof v==='string'&&v.trim()!=='';
const normal=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
function remote(x){
 const m=x?.minhasFinancas;
 if(!m||!present(m.profileId)||!present(m.remoteId)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(m.occurrenceMonth)||!['Despesa','Receita','Transferência'].includes(x.kind))return null;
 if(m.splitId!=null&&!present(m.splitId))return null;
 return stable([m.profileId,x.kind,m.remoteId,m.occurrenceMonth,m.splitId??null]);
}
function identities(x){
 if(!object(x))return [];
 const remoteKey=remote(x);
 return [...(present(x.id)||Number.isFinite(x.id)?['id:'+stable(x.id)]:[]),...(remoteKey?['remote:'+remoteKey]:[])];
}
function business(x){
 if(!object(x)||!present(x.description)||!present(x.dueDate||x.date)||!Number.isFinite(x.cashAmount??x.amount))return [];
 // A financial match is a review suggestion. Preserve distinctions even between otherwise identical purchases.
 return [stable([x.kind,x.dueDate||x.date,normal(x.description),x.cashAmount??x.amount,normal(x.account),normal(x.destination),normal(x.card),x.invoiceMonth,x.occurrenceMonth,x.competence,x.installments,x.installmentNumber,x.installmentsCount,x.recurrence,x.nature,x.invoiceKind,x.categoryAllocation?.splitId,x.categoryAllocations])];
}
function buckets(rows,keys,available){
 const result=new Map();
 for(let i=0;i<rows.length;i++)if(!available||available(i))for(const key of keys(rows[i])){
  if(!result.has(key))result.set(key,[]);
  result.get(key).push(i);
 }
 return result;
}
function layerRowKey(row){
 if(!object(row)||!(present(row.id)||Number.isFinite(row.id))||!present(row.description)||!present(row.dueDate||row.date)||!Number.isFinite(row.cashAmount??row.amount))return [];
 if(['minhasFinancas','remoteId','profileId','splitId','originId','seriesId','recurringId','templateId','categoryAllocation','categoryAllocations'].some(key=>row[key]!=null))return [];
 const {id,...fields}=row;
 return [stable(fields)];
}
function canKeepLocalInGroup(difference){
 if(difference.type==='grupo-equivalente')return true;
 return ['alterado-ou-conflitante','candidato-financeiro'].includes(difference.type)&&
  /^base\/(?:data\/transactions|data\/transactionImports\/[^/]+\/transactions|transactions)\/\d+$/.test(difference.id)&&
  !!difference.local&&!!difference.cloud;
}
function keepLocalGroup(report,ids,previous){
 const differences=new Map(report.differences.map(d=>[d.id,d]));
 const result={...previous};
 let added=0;
 for(const id of new Set(ids)){
  if(!canKeepLocalInGroup(differences.get(id)||{}))throw Error('O grupo contém decisão que exige revisão individual.');
  if(!result[id]){result[id]='local';added++}
 }
 return {choices:result,added};
}
function summarize(value){
 const rows=new Map();
 for(const [scope,transactions] of [['operacional',value.data?.transactions],['manual',value.manual?.transactions],...Object.entries(value.data?.transactionImports||{}).map(([scope,layer])=>['camada '+scope,layer.transactions])]){
  for(const t of transactions||[]){
   const key=JSON.stringify([scope,t.kind||'Sem tipo',t.account||'Sem conta',String(t.dueDate||t.date||'').slice(0,7)||'Sem competência']);
   if(!rows.has(key))rows.set(key,{key,count:0,minor:0,unknown:0});
   const row=rows.get(key),amount=t.cashAmount??t.amount,minor=Math.round(amount*100);
   row.count++;
   if(typeof amount==='number'&&Number.isSafeInteger(minor)&&minor/100===amount&&Number.isSafeInteger(row.minor+minor))row.minor+=minor;
   else row.unknown++;
  }
 }
 return [...rows.values()];
}
function compare(local,cloud,onProgress=()=>{}){
 const differences=[],shared=[];
 function compareArray(a,b,path){
  const used=new Set(),out=new Array(a.length),resolved=new Set();
  const exact=buckets(b,row=>[stable(row)]),nextExact=new Map();
  const mark=(i,difference)=>{
   const id=path+'/'+i;
   differences.push({id,...difference});
   if(typeof i==='number'){resolved.add(i);out[i]={__review:id}}
   return {__review:id};
  };
  for(let i=0;i<a.length;i++){
   if(i%500===0)onProgress({processed:i,total:a.length});
   const key=stable(a[i]),offset=nextExact.get(key)||0,j=exact.get(key)?.[offset];
   if(j===undefined)continue;
   nextExact.set(key,offset+1);used.add(j);resolved.add(i);out[i]=copy(a[i]);
  }
  function pair(keys,byIdentity){
   const right=buckets(b,keys,j=>!used.has(j));
   const proposals=new Map(),incoming=new Map(),sets=new Map();
   for(let i=0;i<a.length;i++)if(!resolved.has(i)){
    const rowKeys=keys(a[i]),cacheKey=stable(rowKeys);
    if(!sets.has(cacheKey))sets.set(cacheKey,[...new Set(rowKeys.flatMap(key=>right.get(key)||[]))]);
    const matches=sets.get(cacheKey);
    if(!matches.length)continue;
    proposals.set(i,matches);
    if(matches.length===1)incoming.set(matches[0],(incoming.get(matches[0])||0)+1);
   }
   // A cloud row proposed by a multi-candidate neighbor is ambiguous for every neighbor.
   const contested=new Set(),visited=new Set();
   for(const matches of proposals.values())if(matches.length>1&&!visited.has(matches)){
    visited.add(matches);for(const j of matches)contested.add(j);
   }
   const covered=new Set();
   for(const [i,matches] of proposals){
    const j=matches[0],x=a[i],y=b[j],aRemote=remote(x),bRemote=remote(y);
    const conflictingLink=aRemote&&bRemote&&aRemote!==bRemote||present(x.kind)&&present(y.kind)&&x.kind!==y.kind;
    const unique=matches.length===1&&incoming.get(j)===1&&!contested.has(j)&&!conflictingLink;
    if(unique)mark(i,{type:byIdentity?'alterado-ou-conflitante':'candidato-financeiro',local:x,cloud:y});
    else mark(i,{type:'ambiguo',local:x,candidates:matches.slice(0,20).map(index=>b[index]),candidateCount:matches.length,reason:conflictingLink?'Vínculos remotos conflitantes':'Identidade ou candidatos não exclusivos'});
    if(!covered.has(matches)){covered.add(matches);for(const index of matches)used.add(index)}
   }
  }
  // Detect repeated identities even when a matching occurrence was already consumed by the exact phase.
  const allLeft=buckets(a,identities),allRight=buckets(b,identities);
  const duplicateBuckets=new Set();
  for(let i=0;i<a.length;i++)if(!resolved.has(i)){
   const duplicates=identities(a[i]).map(key=>({key,local:allLeft.get(key)||[],cloud:allRight.get(key)||[]})).filter(group=>group.local.length>1||group.cloud.length>1);
   if(!duplicates.length)continue;
   mark(i,{type:'ambiguo',local:a[i],reason:'Identidade repetida'});
   for(const {key,cloud} of duplicates)if(!duplicateBuckets.has(key)){
    duplicateBuckets.add(key);
    for(const j of cloud)if(!used.has(j)){
     out.push(mark('cloud-'+j,{type:'ambiguo',cloud:b[j],reason:'Identidade repetida'}));
     used.add(j);
    }
   }
  }
  pair(identities,true);
  if(/^base\/(?:data\/)?transactionImports\/[^/]+\/transactions$/.test(path)){
   const eligible=(row,index)=>identities(row).length===1&&index.get(identities(row)[0])?.length===1;
   const left=buckets(a,layerRowKey,i=>!resolved.has(i)&&eligible(a[i],allLeft));
   const right=buckets(b,layerRowKey,j=>!used.has(j)&&eligible(b[j],allRight));
   for(const [key,group] of left){
    const matches=right.get(key);
    if(group.length<2||group.length!==matches?.length)continue;
    // A group decision keeps the entire local multiset and never pairs its IDs.
    mark(group[0],{type:'grupo-equivalente',local:a[group[0]],cloud:b[matches[0]],count:group.length});
    for(const i of group.slice(1)){resolved.add(i);out[i]=copy(a[i])}
    for(const j of matches)used.add(j);
   }
  }
  pair(business,false);
  for(let i=0;i<a.length;i++)if(!resolved.has(i))mark(i,{type:'exclusivo-local-ou-exclusao',local:a[i]});
  for(let j=0;j<b.length;j++)if(!used.has(j)){
   const duplicate=identities(b[j]).some(key=>(allLeft.get(key)?.length||0)>1||(allRight.get(key)?.length||0)>1);
   out.push(mark('cloud-'+j,{type:duplicate?'ambiguo':'exclusivo-nuvem-ou-exclusao',cloud:b[j],...(duplicate?{reason:'Identidade repetida'}:{})}));
  }
  return out;
 }
 function walk(a,b,path){
  if(Object.is(a,b)){shared.push(path);return copy(a)}
  if(Array.isArray(a)&&Array.isArray(b))return compareArray(a,b,path);
  if(object(a)&&object(b))return Object.fromEntries([...new Set([...Object.keys(a),...Object.keys(b)])].map(k=>[k,walk(Object.hasOwn(a,k)?a[k]:undefined,Object.hasOwn(b,k)?b[k]:undefined,path+'/'+k.replaceAll('~','~0').replaceAll('/','~1'))]));
  if(stable(a)===stable(b)){shared.push(path);return copy(a)}
  differences.push({id:path,type:'campo-conflitante',local:copy(a),cloud:copy(b)});return {__review:path};
 }
 const draft=walk(local,cloud,'base');
 return {shared,differences,draft};
}
function importDecisions(report,entries){
 if(!Array.isArray(entries)||entries.length>report.differences.length)throw Error('Quantidade inválida de decisões.');
 const known=new Map(report.differences.map(d=>[d.id,d]));
 const choices=new Map();
 for(const entry of entries){
  if(!Array.isArray(entry)||entry.length!==2)throw Error('Decisão malformada.');
  const [id,choice]=entry,diff=known.get(id);
  if(!diff||choices.has(id)||diff.type==='ambiguo'||!['local','cloud'].includes(choice)||diff.type==='grupo-equivalente'&&choice!=='local')throw Error('Decisão sem correspondência válida na comparação.');
  choices.set(id,choice);
 }
 return Object.fromEntries(choices);
}
function consolidate(report,choices,{localReference=false}={}){
 const byId=new Map(report.differences.map(d=>[d.id,d]));
 if(report.differences.some(d=>d.type==='ambiguo'))throw Error('Correspondências ambíguas exigem revisão externa das cópias.');
 function resolve(x){
  if(object(x)&&Object.keys(x).length===1&&byId.has(x.__review)){
   const d=byId.get(x.__review),choice=choices[d.id]||(localReference?'local':'');
   if(!['local','cloud'].includes(choice)||d.type==='grupo-equivalente'&&choice!=='local')throw Error('Existem conflitos não resolvidos.');
   return copy(d[choice]);
  }
  if(Array.isArray(x))return x.map(resolve).filter(x=>x!==undefined);
  if(object(x))return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,resolve(v)]).filter(([,v])=>v!==undefined));
  return x;
 }
 return resolve(report.draft);
}
const api={compare,consolidate,canKeepLocalInGroup,keepLocalGroup,summarize,importDecisions};if(typeof module==='object')module.exports=api;else root.BaseReconciliation=api;
})(globalThis);
