const test=require('node:test'),assert=require('node:assert/strict'),R=require('../base-reconciliation.js');
const tx=(id,amount=10)=>({id,description:'Previsão',date:'2030-01-01',kind:'Despesa',amount});
test('IDs divergentes não duplicam previsão equivalente',()=>{const r=R.compare({transactions:[tx('a')]},{transactions:[tx('b')]});assert.equal(r.differences.length,1);assert.equal(R.consolidate(r,{[r.differences[0].id]:'local'}).transactions.length,1)});
test('vínculo remoto identifica alteração de descrição',()=>{const a={...tx('a'),minhasFinancas:{remoteId:'r',profileId:'p',occurrenceMonth:'2030-01'}},b={...a,id:'b',description:'Nova'};assert.equal(R.compare([a],[b]).differences.length,1)});
test('ambiguidades bloqueiam proposta',()=>{const r=R.compare([tx('a')],[tx('b'),tx('c')]);assert.throws(()=>R.consolidate(r,{}),/ambíguas/)});
test('exclusões e campos divergentes exigem decisão; preserva desconhecidos',()=>{const r=R.compare({rows:[tx('a')],private:{history:[1]}},{rows:[],private:{history:[1]}});assert.throws(()=>R.consolidate(r,{}));const choices=Object.fromEntries(r.differences.map(d=>[d.id,'local']));assert.deepEqual(R.consolidate(r,choices),{rows:[tx('a')],private:{history:[1]}})});

test('conteúdo integral precede chaves financeiras e conserva multiplicidade em ordem diferente',()=>{
 const first={...tx('a',10),dueDate:'2030-01-01',account:'Conta',card:'Cartão A'};
 const second={...tx('b',20),dueDate:'2030-01-01',account:'Conta',card:'Cartão B'};
 const local=[first,first,second],cloud=[second,first,first];
 const report=R.compare(local,cloud);
 assert.deepEqual(report.differences,[]);
 assert.deepEqual(R.consolidate(report,{}),local);
 assert.equal(R.compare(local,[second,first]).differences[0].type,'ambiguo');
});

test('identidade inequívoca precede previsões de mesma descrição e detecta vínculos em conflito',()=>{
 const first={...tx('a'),account:'Conta',card:'A',minhasFinancas:{profileId:'p',remoteId:'r',occurrenceMonth:'2030-01'}};
 const second={...tx('b'),account:'Conta',card:'A'};
 const changed={...first,amount:25};
 const result=R.compare([first,second],[second,changed]);
 assert.equal(result.differences.length,1);
 assert.equal(result.differences[0].cloud.amount,25);
 assert.equal(result.differences[0].type,'alterado-ou-conflitante');
 const contradictory={...changed,minhasFinancas:{...first.minhasFinancas,remoteId:'other'}};
 assert.equal(R.compare([first],[contradictory]).differences[0].type,'ambiguo');
 assert.notEqual(R.compare([{...first,minhasFinancas:{remoteId:'partial'}}],[{...changed,id:'c',minhasFinancas:{remoteId:'partial'}}]).differences[0].type,'alterado-ou-conflitante');
});

test('cartão, valor, mês, parcela e natureza separam compras e rateios multicategoria',()=>{
 const first={...tx('a'),account:'Conta',card:'A',invoiceMonth:'2030-01',installments:'1/2',invoiceKind:'purchase'};
 for(const change of [{card:'B'},{amount:9},{invoiceMonth:'2030-02'},{installments:'2/2'},{invoiceKind:'credit'}]){
  const report=R.compare([first],[{...first,id:'b',...change}]);
  assert.equal(report.differences.length,2);
  assert.ok(report.differences.every(row=>row.type.startsWith('exclusivo')));
 }
 const parent={profileId:'p',remoteId:'r',occurrenceMonth:'2030-01'};
 const pieces=['split-a','split-b'].map((splitId,i)=>({...first,id:String(i),categoryAllocation:{splitId},minhasFinancas:{...parent,splitId}}));
 const report=R.compare(pieces,[{...pieces[1],id:'changed-b'},pieces[0]]);
 assert.equal(report.differences.length,1);
 assert.equal(report.differences[0].cloud.minhasFinancas.splitId,'split-b');
});

test('33 mil previsões renumeradas geram propostas sem duplicar ocorrências',()=>{
 const local=Array.from({length:33000},(_,i)=>({...tx('local-'+i,i+1),account:'Conta',recurrence:'Fixa',installments:'1/1'}));
 const cloud=local.map((row,i)=>({...row,id:'remote-'+i})).reverse();
 const report=R.compare(local,cloud);
 assert.equal(report.differences.length,local.length);
 assert.ok(report.differences.every(row=>row.type==='candidato-financeiro'));
 assert.throws(()=>R.consolidate(report,{}),/não resolvidos/);
 assert.deepEqual(R.consolidate(report,Object.fromEntries(report.differences.map(({id})=>[id,'local']))),local);
});
