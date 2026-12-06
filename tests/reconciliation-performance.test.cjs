const test=require('node:test'),assert=require('node:assert/strict'),R=require('../base-reconciliation.js'),old=require('./reconciliation-reference.cjs');
function bases(n){
 const local=Array.from({length:n},(_,i)=>({id:'l'+i,description:'Item '+i,date:'2030-01-01',kind:'Despesa',amount:i}));
 const cloud=local.map((x,i)=>({...x,id:i%3?'c'+i:x.id}));
 cloud.splice(1,1);
 cloud.push({...cloud[6],id:'ambiguous'});
 return {local:{transactions:local},cloud:{transactions:cloud.reverse()}};
}
test('correspondência integral e por ID corrigem a ambiguidade da referência anterior',()=>{
 const a={id:'a',description:'X',date:'2030-01-01',amount:1},b={...a,id:'b',amount:2},changed={...a,description:'Y'};
 assert.ok(old.compare([a,b],[b,a]).differences.some(row=>row.type==='ambiguo'));
 assert.deepEqual(R.compare([a,b],[b,a]).differences,[]);
 const result=R.compare([a,b],[b,changed]);
 assert.equal(result.differences.length,1);
 assert.deepEqual(result.differences[0].cloud,changed);
 assert.throws(()=>R.consolidate(result,{}),/não resolvidos/);
});
for(const n of [30000,50000,100000])test('comparação indexada '+n,()=>{
 const {local,cloud}=bases(n),start=performance.now(),report=R.compare(local,cloud);
 console.log(JSON.stringify({syntheticTransactions:n,ms:Math.round(performance.now()-start),differences:report.differences.length,heapMiB:Math.round(process.memoryUsage().heapUsed/1048576),rssMiB:Math.round(process.memoryUsage().rss/1048576)}));
 assert.equal(report.differences.filter(d=>d.type==='ambiguo').length,1);
 assert.equal(report.differences.filter(d=>d.type==='exclusivo-local-ou-exclusao').length,1);
 assert.ok(report.differences.some(d=>d.type==='candidato-financeiro'));
 assert.equal(local.transactions.length,n);
});
