'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),C=require('../card-invoice-core.js');
const clone=structuredClone;
function pair(){return C.demo()}
function one(){const d=pair();d.bank.rows=d.bank.rows.slice(0,1);d.application.rows=d.application.rows.slice(0,1);return d}
function run(d){return C.reconcile(d.bank,d.application)}
function codes(d){return run(d).results.map(r=>r.code)}
test('revisão independente bidirecional inclui valores, parcelas, especiais e pagamentos sem escrita',()=>{const d=pair(),before=clone(d),r=run(d);assert.deepEqual(d,before);assert.equal(r.applyAllowed,false);assert.equal(r.syncAllowed,false);assert.equal(r.replacementAllowed,false);assert.equal(r.snapshot,false);for(const k of ['MATCH','VALUE_DIVERGENT','INSTALLMENTS_DIVERGENT','BANK_ONLY','APP_ONLY','SPECIAL_UNRECONCILED','PAYMENT_EXCLUDED'])assert.equal(r.counts[k],1);assert.equal(r.bankMovementsMinor,22500);assert.equal(r.appMovementsMinor,24000);assert.equal(r.differenceMinor,-1500);assert.equal(r.installmentIssues.length,1)});
test('compra, processamento, vencimento e mês não são intercambiáveis',()=>{const d=one();d.application.rows[0].purchaseDate='2026-10-11';d.application.rows[0].processingDate='2026-10-10';assert.ok(codes(d).includes('DATE_OR_MONTH_DIVERGENT'));d.application.rows[0].invoiceMonth='2026-12';assert.ok(run(d).results[0].reasons.includes('DATE_OR_MONTH_DIVERGENT'));assert.ok(run(d).results[0].reasons.includes('FIELDS_UNCONFIRMED'))});
test('meses de fechamento não inferem mês da fatura ou vencimento',()=>{const d=one();d.bank.closingDate='2026-10-25';d.bank.dueDate='2026-11-10';assert.equal(run(d).invoiceMonth,'2026-11');delete d.bank.rows[0].dueDate;assert.equal(run(d).results[0].bank.dueDate,null);assert.equal(run(d).results[0].bank.fields.dueDate,'ABSENT')});
test('campos ausentes, nulos e inválidos permanecem distintos, valor nunca vira zero',()=>{for(const [v,presence] of [[undefined,'ABSENT'],[null,'NULL'],['abc','INVALID']]){const d=one();if(v===undefined)delete d.bank.rows[0].amountMinor;else d.bank.rows[0].amountMinor=v;const r=run(d);assert.equal(r.results[0].bank.fields.amountMinor,presence);assert.equal(r.bankMovementsMinor,null);assert.equal(r.differenceMinor,null);assert.equal(r.results[0].bank.sourceFields.amountMinor,v)}});
test('não aceita moeda ou escala desconhecida, nem soma moedas distintas',()=>{for(const mutate of [d=>delete d.bank.currency,d=>d.application.currency='USD',d=>d.application.scale=0,d=>delete d.bank.amountSemantics]){const d=one();mutate(d);assert.throws(()=>run(d),/CURRENCY_OR_SCALE/)}const d=one();d.bank.rows[0].currency='USD';assert.equal(run(d).bankMovementsMinor,null)});
test('sinais, parcelas impossíveis e status desconhecido não são corrigidos por aproximação',()=>{const d=one();d.bank.rows[0].amountMinor=-100;d.bank.rows[0].installmentNumber=4;d.bank.rows[0].installmentsCount=3;const r=run(d);assert.equal(r.bankMovementsMinor,null);assert.ok(r.results[0].bank.issues.includes('SIGN_CONTRADICTORY'));assert.ok(r.results[0].bank.issues.includes('INSTALLMENTS_INVALID'))});
test('sem identificador compartilhado, critérios compostos únicos são somente prováveis',()=>{const d=one();d.bank.sharedIdentityReviewed=false;d.application.sharedIdentityReviewed=false;assert.equal(codes(d)[0],'PROBABLE_MATCH');delete d.bank.rows[0].purchaseDate;assert.deepEqual(codes(d).sort(),['APP_ONLY','BANK_ONLY']);d.bank.rows[0].purchaseDate=d.application.rows[0].purchaseDate;delete d.bank.rows[0].sharedId;delete d.application.rows[0].sharedId;assert.equal(codes(d)[0],'PROBABLE_MATCH')});
test('duas compras idênticas legítimas não são fundidas nem arbitrariamente pareadas',()=>{const d=one();d.bank.sharedIdentityReviewed=false;d.application.sharedIdentityReviewed=false;d.bank.rows.push({...d.bank.rows[0],id:'different'});d.application.rows.push({...d.application.rows[0],id:'other'});const r=run(d);assert.equal(r.counts.AMBIGUOUS,4);assert.equal(r.results.length,4);assert.equal(r.bankMovementsMinor,24000);assert.equal(r.appMovementsMinor,24000)});
test('IDs repetidos ou compartilhados conflitantes não recebem match',()=>{const d=one();d.bank.rows.push(clone(d.bank.rows[0]));assert.ok(!codes(d).includes('MATCH'));const e=one();e.application.rows[0].sharedId='another-purchase';assert.deepEqual(codes(e).sort(),['APP_ONLY','BANK_ONLY'])});
test('ausência não é exclusão ou parcela futura inferida; diferenças nos dois sentidos',()=>{const d=one();d.bank.rows[0].installmentNumber=2;d.bank.rows[0].installmentsCount=12;d.application.rows=[];const r=run(d);assert.equal(r.counts.INSTALLMENT_BANK_ONLY,1);assert.ok(r.results[0].reasons.some(x=>x.includes('não observado')));assert.equal(r.results.length,1);assert.ok(r.warnings.includes('SINGLE_INVOICE_NOT_FUTURE_SERIES'));const e=one();e.bank.rows=[];e.application.rows[0].installmentNumber=3;assert.equal(run(e).counts.INSTALLMENT_APP_ONLY,1)});
test('tarifa, IOF, juros, estorno, crédito e ajuste não são confundidos com pagamentos',()=>{for(const kind of ['fee','interest','iof','refund','credit','adjustment']){const d=one();d.application.rows=[];Object.assign(d.bank.rows[0],{kind,amountMinor:['refund','credit'].includes(kind)?-500:500});assert.equal(run(d).counts.SPECIAL_UNRECONCILED,1)}const d=one();d.bank.declaredPayableMinor=10000;assert.equal(run(d).bankPayableMinor,10000);assert.equal(run(d).payableDifferenceMinor,-2000)});
test('parcelas documentadas não geram cronograma por declaredCount',()=>{const d=one(),p={tool:'get_installment_series',request:{transactionId:'observed',profileId:'synthetic',type:'despesa',month:'2026-11'},mappingReviewed:true,recorded:d.bank.rows,declaredCount:12};const r=C.installmentEvidence(p);assert.equal(r.recorded.length,1);assert.equal(r.notASchedule,true);assert.equal(r.complete,false);delete p.request.transactionId;assert.throws(()=>C.installmentEvidence(p),/EVIDENCE_INVALID/)});
test('CSV com aspas, vírgulas, linhas internas e decimais exige mapeamento explícito',()=>{const table=C.csv('Descrição;Valor;Natureza;Data da compra\r\n"Loja; fictícia";"1.234,56";purchase;2026-10-10');const packet=C.fromTable(table,{mapping:{description:'Descrição',amountMinor:'Valor',kind:'Natureza',purchaseDate:'Data da compra'},cardId:'x',invoiceMonth:'2026-11',currency:'BRL',format:'decimal-comma'});assert.equal(packet.rows[0].amountMinor,123456);assert.equal(packet.rows[0].description,'Loja; fictícia');assert.equal(packet.rows[0].dueDate,undefined);assert.throws(()=>C.csv('"incompleto'),/INVALID/);assert.deepEqual(C.csv('a,b\n"x\ny","z"',','),[['a','b'],['x\ny','z']]);assert.throws(()=>C.fromTable([['Valor','Valor'],[1,2]],{}),/AMBIGUOUS/)});
test('tabela XLSX normalizada usa o mesmo leitor; valores inválidos não viram null ou zero',()=>{const packet=C.fromTable([['Descrição','Valor','Natureza'],['Teste','abc','purchase'],['Vazio',null,'purchase']],{mapping:{description:'Descrição',amountMinor:'Valor',kind:'Natureza'},cardId:'x',invoiceMonth:'2026-11',currency:'BRL'});const r=C.source(packet,'bank');assert.equal(r.rows[0].fields.amountMinor,'INVALID');assert.equal(r.rows[1].fields.amountMinor,'NULL');assert.equal(r.rows[0].sourceFields.Valor,'abc')});
test('OFX exclusivo de cartão, sinal revisado, crédito ambíguo e data de processamento preservados',()=>{const s='<OFX><CREDITCARDMSGSRSV1><CCSTMTRS><CCACCTFROM><ACCTID>synthetic-card</CCACCTFROM><CURDEF>BRL<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261010120000[-3:BRT]<TRNAMT>-12.34<FITID>synthetic-id<NAME>Fictícia</STMTTRN><STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261011<TRNAMT>5.00<FITID>synthetic-credit</STMTTRN></CCSTMTRS></CREDITCARDMSGSRSV1></OFX>',opts={cardId:'x',invoiceMonth:'2026-11',currency:'BRL',ofxChargeSign:'negative',ofxAccountId:'synthetic-card',ofxKinds:{DEBIT:'purchase'}};const p=C.ofx(s,opts);assert.equal(p.rows[0].amountMinor,1234);assert.equal(p.rows[0].processingDate,'2026-10-10');assert.equal(p.rows[0].purchaseDate,undefined);assert.equal(p.rows[1].kind,'unknown');assert.throws(()=>C.ofx(s,{...opts,ofxChargeSign:undefined}),/SIGN/);assert.throws(()=>C.ofx(s.replace('</STMTTRN>',''),opts),/TRUNCATED/);assert.throws(()=>C.ofx(s.replace('BRL','USD'),opts),/CURRENCY/);assert.throws(()=>C.ofx(s.replace('CREDITCARDMSGSRSV1','BANKMSGSRSV1'),opts),/CREDIT_CARD/);assert.throws(()=>C.ofx('<!DOCTYPE x>'+s,opts),/REQUIRED/)});
function captured(){return {schema:'card-invoice-capture-v1',profileId:'p',remoteCardId:'r',cardId:'x',invoiceMonth:'2026-11',currency:'BRL',scale:2,pages:[{request:{name:'get_credit_card_transactions',arguments:{profileId:'p',cardId:'r',month:'2026-11',limit:2,offset:0}},response:{structuredContent:{data:{items:[{id:'i',amountMinor:100,description:'Synthetic',kind:'purchase'}],pagination:{hasMore:false,totalCount:1}}}}}]}}
const mapping=()=>({reviewed:true,amountSemantics:'signed-invoice-minor',itemsPath:'data.items',paginationPath:'data.pagination',fields:{id:'id',description:'description',amountMinor:'amountMinor',kind:'kind'}});
test('adaptador de captura só lê páginas realmente recebidas, sem garantia de snapshot',()=>{const c=captured(),r=C.fromCapture(c,mapping());assert.equal(r.rows.length,1);assert.equal(r.complete,false);assert.equal(r.snapshot,false);assert.equal(r.paginationObservedEnd,true);assert.equal(r.rows[0].sourceFields.id,'i');assert.equal(r.rows[0].dueDate,undefined);const text=clone(c);text.pages[0].response={content:[{type:'text',text:JSON.stringify(c.pages[0].response.structuredContent)}]};assert.deepEqual(C.fromCapture(text,mapping()).rows,r.rows)});
test('páginas ausentes, duplicadas, metadados contraditórios, erro e envelopes distintos bloqueiam',()=>{for(const mutate of [c=>c.pages[0].request.arguments.offset=2,c=>c.pages.push(clone(c.pages[0])),c=>c.pages[0].response.structuredContent.data.pagination.totalCount=2,c=>c.pages[0].response.isError=true,c=>c.pages[0].response.content=[{type:'text',text:'{"different":true}'}],c=>c.pages[0].response.structuredContent.data.items.push(clone(c.pages[0].response.structuredContent.data.items[0]))]){const c=captured();mutate(c);assert.throws(()=>C.fromCapture(c,mapping()))}});
test('captura parcial e ausência de paginação são evidência local, nunca completude',()=>{const c=captured();c.pages[0].response.structuredContent.data.pagination={hasMore:true,nextOffset:1,totalCount:203};assert.equal(C.fromCapture(c,mapping()).complete,false);delete c.pages[0].response.structuredContent.data.pagination;assert.equal(C.fromCapture(c,mapping()).paginationObservedEnd,false);const m=mapping();m.fields.id='__proto__.id';assert.throws(()=>C.fromCapture(c,m),/MAPPING_PATH/)});
test('contrato esclarecido não habilita transporte nem envia parâmetro não suportado',()=>{assert.equal(C.CONTRACTS.get_credit_card_transactions.noBankRefreshGuaranteed,true);assert.equal(C.CONTRACTS.get_credit_card_transactions.limit,200);assert.equal(C.CONTRACTS.get_installment_series.bankAccess,false);assert.equal(typeof C.fetch,'undefined')});
test('datas impossíveis e valores não comprovados são rejeitados sem arredondamento',()=>{for(const d of ['2026-02-30','2026-11-01T00:00:00Z','01/11/2026'])assert.equal(C.date(d),null);for(const v of [null,undefined,'',true,'1.001','Infinity'])assert.equal(C.minor(v),null);assert.equal(C.minor('0'),0);assert.equal(C.minor('-1,20','decimal-comma'),-120)});
test('divergência provável sem ID compartilhado exige candidato único e revisão, nunca aplicação',()=>{for(const [field,value,code] of [['amountMinor',12100,'VALUE_DIVERGENT'],['purchaseDate','2026-10-12','DATE_OR_MONTH_DIVERGENT'],['installmentNumber',2,'INSTALLMENTS_DIVERGENT']]){const d=one();d.bank.sharedIdentityReviewed=false;d.application.sharedIdentityReviewed=false;d.application.rows[0][field]=value;const r=run(d);assert.equal(r.results[0].code,code);assert.ok(r.results[0].reasons.includes('PROBABLE_ASSOCIATION_REVIEW_REQUIRED'));assert.equal(r.applyAllowed,false)}const d=one();d.bank.sharedIdentityReviewed=false;d.application.sharedIdentityReviewed=false;d.application.rows[0].amountMinor=12100;d.application.rows.push({...d.application.rows[0],id:'second'});assert.ok(!codes(d).includes('VALUE_DIVERGENT'))});
test('captura encadeada compara linhas reais, não flags ou count inventado',()=>{const c=captured();const p=clone(c.pages[0]);c.pages[0].response.structuredContent.data.pagination={hasMore:true,nextOffset:1,totalCount:2};p.request.arguments.offset=1;p.response.structuredContent.data.items[0].id='second';p.response.structuredContent.data.pagination={hasMore:false,totalCount:2};c.pages.push(p);assert.equal(C.fromCapture(c,mapping()).rows.length,2);c.pages[1].response.structuredContent.data.items=[];assert.throws(()=>C.fromCapture(c,mapping()),/PAGINATION_CONTRADICTORY/)});
test('capturas/relatórios não aceitam cabeçalhos OAuth, PIN, recuperação ou credenciais',()=>{for(const key of ['accessToken','refresh_token','pin','authorization','recovery','clientSecret']){const c=captured();c.pages[0].response[key]='synthetic-secret';assert.throws(()=>C.fromCapture(c,mapping()),/SECRET_FIELD_REJECTED/);const d=one();d.bank[key]='synthetic-secret';assert.throws(()=>run(d),/SECRET_FIELD_REJECTED/)}});
test('descontos e antecipações ficam separados do total a pagar sem dupla contabilização',()=>{const d=one();d.application.rows=[];d.bank.rows.push({...d.bank.rows[0],id:'discount',sharedId:'discount',kind:'credit',amountMinor:-1000},{...d.bank.rows[0],id:'advance',sharedId:'advance',kind:'payment',amountMinor:-5000});d.bank.declaredPayableMinor=6000;const r=run(d);assert.equal(r.bankMovementsMinor,11000);assert.equal(r.bankPayableMinor,6000);assert.equal(r.counts.PAYMENT_EXCLUDED,1);assert.equal(r.counts.SPECIAL_UNRECONCILED,1)});
test('OFX de múltiplos cartões ou sem conta revisada é bloqueado',()=>{const input='<CREDITCARDMSGSRSV1><CCSTMTRS><CCACCTFROM><ACCTID>synthetic-card</CCACCTFROM><CURDEF>BRL</CCSTMTRS></CREDITCARDMSGSRSV1>',opts={cardId:'x',invoiceMonth:'2026-11',currency:'BRL',ofxAccountId:'synthetic-card',ofxChargeSign:'negative'};assert.equal(C.ofx(input,opts).rows.length,0);assert.throws(()=>C.ofx(input,{...opts,ofxAccountId:'other'}),/IDENTITY/);assert.throws(()=>C.ofx(input.replace('</CREDITCARDMSGSRSV1>','<CCSTMTRS></CCSTMTRS></CREDITCARDMSGSRSV1>'),opts),/IDENTITY/)});
test('muitos candidatos iguais continuam ambíguos sem comparação quadrática ou fusão',()=>{const d=one();d.bank.sharedIdentityReviewed=false;d.application.sharedIdentityReviewed=false;d.bank.rows=Array.from({length:1000},(_,i)=>({...d.bank.rows[0],id:'bank-'+i,amountMinor:100+i}));d.application.rows=Array.from({length:1000},(_,i)=>({...d.application.rows[0],id:'app-'+i,amountMinor:2000+i}));const r=run(d);assert.equal(r.results.length,2000);assert.equal(r.counts.AMBIGUOUS,2000);assert.equal(r.applyAllowed,false)});
test('captura não permite promover date genérico a dueDate',()=>{const c=captured(),m=mapping();m.fields.dueDate='date';assert.throws(()=>C.fromCapture(c,m),/DUE_DATE_MAPPING_UNCONFIRMED/);m.fields.dueDate='dueDate';assert.equal(C.fromCapture(c,m).rows[0].dueDate,undefined)});
test('evidência de série valida limites oficiais e não inclui segredos',()=>{const p={tool:'get_installment_series',request:{transactionId:'observed',profileId:'synthetic',type:'despesa',month:'2026-11',limit:201},mappingReviewed:true,recorded:[]};assert.throws(()=>C.installmentEvidence(p),/LIMIT/);p.request.limit=200;p.request.offset=-1;assert.throws(()=>C.installmentEvidence(p),/LIMIT/);p.request.offset=0;assert.equal(C.installmentEvidence(p).recorded.length,0)});
test('referência compartilhada repetida apenas no aplicativo também é ambígua',()=>{const d=one();d.bank.rows=[];d.application.rows.push({...d.application.rows[0],id:'second-local'});const r=run(d);assert.equal(r.counts.AMBIGUOUS,2);assert.equal(r.results.length,2)});

test('JSON local também preserva o campo original inválido apenas na revisão privada',()=>{const d=one();d.bank.rows[0].dueDate='data-invalida';const r=run(d);assert.equal(r.results[0].bank.dueDate,null);assert.equal(r.results[0].bank.fields.dueDate,'INVALID');assert.equal(r.results[0].bank.sourceFields.dueDate,'data-invalida');assert.equal(d.bank.rows[0].dueDate,'data-invalida')});

test('releitura rejeita conflito explícito no escopo e segredos no JSON textual',()=>{
 const c=captured(),response=c.pages[0].response,payload=response.structuredContent;
 for(const [key,value] of Object.entries({profileId:'other',cardId:'other',month:'2026-10',currency:'USD',scale:3})){
  payload.data[key]=value;
  assert.throws(()=>C.fromCapture(c,mapping()),/CAPTURE_RESPONSE_SCOPE_MISMATCH/);
  delete payload.data[key];
 }
 payload.data.pagination.nextOffset=1;
 assert.throws(()=>C.fromCapture(c,mapping()),/PAGINATION_CONTRADICTORY/);
 delete payload.data.pagination.nextOffset;
 delete response.structuredContent;
 response.content=[{type:'text',text:JSON.stringify({...payload,pin:'synthetic-secret'})}];
 assert.throws(()=>C.fromCapture(c,mapping()),/SECRET_FIELD_REJECTED/);
});

test('captura de fatura valida critérios internos e converte somente o amount contratual de BRL/2',()=>{
 const c=captured(),p=c.pages[0].response.structuredContent;
 p.metadata={profileId:'p',criteria:{cardId:'r',month:'2026-11'},currency:'BRL',scale:2};
 p.data.cardId='r';
 const item=p.data.items[0];
 delete item.amountMinor;delete item.kind;
 item.amount=13.36;
 assert.equal(C.fromCapture(c).rows[0].amountMinor,1336);
 assert.equal(C.source(C.fromCapture(c),'minhas-financas').rows[0].kind,'unknown');
 item.amount=13;assert.equal(C.fromCapture(c).rows[0].amountMinor,1300);
 item.amount=-13;assert.equal(C.fromCapture(c).rows[0].amountMinor,-1300);
 delete item.amount;assert.equal(C.source(C.fromCapture(c),'minhas-financas').rows[0].fields.amountMinor,'ABSENT');
 item.amount=null;assert.equal(C.source(C.fromCapture(c),'minhas-financas').rows[0].fields.amountMinor,'NULL');
 item.amount=1.001;assert.throws(()=>C.fromCapture(c),/CAPTURE_AMOUNT_INVALID/);
 item.amount=13;
 for(const scope of [{profileId:'wrong'},{criteria:{cardId:'wrong'}},{criteria:{month:'2026-10'}},{currency:'USD'},{scale:3}]){
  const expected=p.metadata;p.metadata={...expected,...scope};
  assert.throws(()=>C.fromCapture(c),/CAPTURE_RESPONSE_SCOPE_MISMATCH/);p.metadata=expected;
 }
 item.monetaryStatus='estimated';assert.throws(()=>C.fromCapture(c),/CAPTURE_MONETARY_STATUS_UNCONFIRMED/);delete item.monetaryStatus;
 item.monetaryProjection={equivalentMinor:'1300',status:'confirmed',baseCurrency:'BRL',baseScale:2,pendingReason:null};
 assert.equal(C.fromCapture(c).rows[0].amountMinor,1300);
 for(const change of [{status:'estimated'},{baseCurrency:'USD'},{baseScale:3},{equivalentMinor:'1299'},{pendingReason:'waiting'}]){
  const projection=item.monetaryProjection;item.monetaryProjection={...projection,...change};
  assert.throws(()=>C.fromCapture(c),/CAPTURE_MONETARY_PROJECTION_CONTRADICTORY/);item.monetaryProjection=projection;
 }
 c.pages[0].response.structuredContent={result:p};
 assert.equal(C.fromCapture(c).rows[0].amountMinor,1300);
 p.success=false;assert.throws(()=>C.fromCapture(c),/CAPTURE_TOOL_ERROR/);delete p.success;
 p.metadata.criteria.cardId='wrong';assert.throws(()=>C.fromCapture(c),/CAPTURE_RESPONSE_SCOPE_MISMATCH/);p.metadata.criteria.cardId='r';
 c.pages[0].response.structuredContent.data=p.data;
 assert.throws(()=>C.fromCapture(c),/CAPTURE_WRAPPER_UNSUPPORTED/);
});

test('layout de fatura conserva data de compra e adiantamento; natureza exige decisão e pagamento fica fora da soma',()=>{
 const c=captured(),payload=c.pages[0].response.structuredContent.data;
 payload.items=[
  {id:'x',description:'Compra fictícia',date:'2026-11-05',dueDate:'2026-11-10',amount:13.36,installmentNumber:1,installmentsCount:1,invoiceAdvance:false},
  {id:'y',description:'Movimento fictício',date:'2026-11-08',amount:-4,invoiceAdvance:true}
 ];
 payload.pagination.totalCount=2;
 const original=C.fromCapture(c),bank={...one().bank,cardId:'x',rows:[{id:'bank',description:'Compra fictícia',purchaseDate:'2026-11-05',amountMinor:1336,kind:'purchase',cardId:'x',invoiceMonth:'2026-11',installmentNumber:1,installmentsCount:1}]};
 assert.equal(original.rows[0].purchaseDate,'2026-11-05');
 assert.equal(original.rows[0].dueDate,'2026-11-10');
 assert.equal(original.rows[1].invoiceAdvance,true);
 assert.equal(C.reconcile(bank,original).appMovementsMinor,null);
 assert.throws(()=>C.reviewCaptureKinds(original,[{index:1,kind:'purchase'}]),/SIGN/);
 const reviewed=C.reviewCaptureKinds(original,[{index:0,kind:'purchase'},{index:1,kind:'payment'}]);
 const result=C.reconcile(bank,reviewed);
 assert.equal(result.counts.PROBABLE_MATCH,1);
 assert.equal(result.counts.PAYMENT_EXCLUDED,1);
 assert.equal(result.appMovementsMinor,1336);
 assert.equal(result.sources.application.complete,false);
 assert.deepEqual(reviewed.evidence,original.evidence);
 assert.throws(()=>C.reviewCaptureKinds(reviewed,[{index:0,kind:'adjustment'}]),/CONFLICT/);
});
