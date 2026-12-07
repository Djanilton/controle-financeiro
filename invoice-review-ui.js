/* Tracking-only persistence and manual re-review; the direct MCP transport remains absent. */
'use strict';
let invoiceHistorySaving=false;
let invoiceHistoryRecords=[],invoiceActiveRevision=null,invoiceHistoryLoaded=false,invoiceHistoryError='';
async function loadInvoiceHistory(){try{invoiceHistoryRecords=await InvoiceReviewStore.all();invoiceHistoryLoaded=true;invoiceHistoryError=''}catch{invoiceHistoryError='Histórico privado indisponível; não foi possível recuperar as marcações.'}if(tab==='cardInvoices')render()}
function invoiceRevisions(){const events=invoiceHistoryRecords.filter(x=>x.schema==='invoice-review-event-v1');return invoiceHistoryRecords.filter(x=>x.schema===InvoiceReviewHistory.SCHEMA).map(r=>InvoiceReviewHistory.project(r,events))}
async function saveInvoiceRevision(report=invoiceWorkspace.report){if(!report)return;if(invoiceHistorySaving)throw Error('REVIEW_SAVE_BUSY');invoiceHistorySaving=true;document.querySelectorAll('#view input,#view button,#view textarea,#view select').forEach(el=>el.disabled=true);try{if(!invoiceHistoryLoaded)await loadInvoiceHistory();if(!invoiceHistoryLoaded)throw Error('REVIEW_HISTORY_NOT_LOADED');const revision=InvoiceReviewHistory.newRevision(report,invoiceRevisions(),new Date().toISOString(),crypto.randomUUID());await InvoiceReviewStore.append(revision);invoiceHistoryRecords.push(revision);invoiceActiveRevision=revision;invoiceWorkspace.report=revision.report;}finally{invoiceHistorySaving=false}}
function invoiceHistoryPanel(){const list=invoiceRevisions().sort((a,b)=>b.createdAt.localeCompare(a.createdAt));return `<article class="card invoice-workspace"><h2>Acompanhamento privado</h2><p>Marcações e revisões são salvas no IndexedDB deste navegador, em histórico separado da base financeira, sem envio ao OneDrive ou Minhas Finanças. Não alteram transações. Marcar corrigida é uma declaração sua; só uma nova comparação inequívoca pode confirmá-la. Compras ambíguas não transferem marcações. Reabrir uma revisão não consulta fontes.</p>${invoiceHistoryError?`<p role="alert">${esc(invoiceHistoryError)}</p>`:''}<label>Reabrir revisão anterior<select id="invoiceHistorySelect"><option value="">Escolha uma revisão privada</option>${list.map(r=>`<option value="${esc(r.id)}">${esc(r.report.cardId)} / ${esc(r.report.invoiceMonth)} — ${esc(r.createdAt)}</option>`).join('')}</select></label><button type="button" id="invoiceLoadRevision" class="secondary">Reabrir revisão salva</button><label>Nova fonte Minhas Finanças do mesmo cartão/mês (captura MCP ou pacote revisado)<input type="file" id="invoiceRecompareFile" accept=".json"></label><label><input type="checkbox" id="invoiceRecompareConsent"> Autorizo ler este novo arquivo e registrar outra revisão privada, preservando a fatura original e o histórico anterior.</label><button type="button" id="invoiceRecompare" class="secondary" ${invoiceWorkspace.bank?'':'disabled'}>Comparar novamente por arquivo</button><button type="button" id="invoiceMcpRetry" data-profile="${esc(invoiceWorkspace.report?.sources?.application?.profileId||'')}" data-remote-card="${esc(invoiceWorkspace.report?.sources?.application?.remoteCardId||'')}" class="secondary" data-card="${esc(invoiceWorkspace.report?.cardId||invoiceWorkspace.form.cardId||'')}" data-month="${esc(invoiceWorkspace.report?.invoiceMonth||invoiceWorkspace.form.month||'')}" disabled>Consultar novamente no Minhas Finanças</button><p>Contrato de leitura esclarecido: get_credit_card_transactions e get_installment_series não solicitam atualização bancária e não recebem requestUpdateOpenFinance. Consulta real bloqueada até validar autenticação e transporte próprios do aplicativo; ferramentas que suportam a opção exigirão false. Sem repetição nem tokens do ChatGPT. Use uma captura local do layout conhecido ou um pacote normalizado. Para layouts alternativos, revise o mapeamento em Opções avançadas.</p></article>`}
function invoiceCurrentTracking(){return invoiceActiveRevision?.report===invoiceWorkspace.report?InvoiceReviewHistory.project(invoiceActiveRevision,invoiceHistoryRecords.filter(x=>x.schema==='invoice-review-event-v1')):null}
function invoiceTrackingMarkup(){if(!invoiceCurrentTracking())return;const r=InvoiceReviewHistory.project(invoiceActiveRevision,invoiceHistoryRecords.filter(x=>x.schema==='invoice-review-event-v1')),counts=InvoiceReviewHistory.counts(r),article=$('invoiceResult');if(!article)return;const p=document.createElement('p');p.id='invoiceTrackingCounts';p.textContent=`Pendentes: ${counts.pending}; marcadas como corrigidas: ${counts.marked}; confirmadas: ${counts.confirmed}; permanecem divergentes: ${counts.persistent}; necessitam revisão: ${counts.review}. Não reencontradas sem prova de correção: ${r.unobserved.length}.`;if(document.body.classList.contains('source-review-mode')){p.title=p.textContent;p.textContent=`Pendentes: ${counts.pending} · marcadas como corrigidas: ${counts.marked} · confirmadas: ${counts.confirmed} · persistentes: ${counts.persistent} · revisão: ${counts.review}${r.unobserved.length?' · não reencontradas: '+r.unobserved.length:''}`;article.querySelector('h2').after(p)}else article.prepend(p);
 const th=document.createElement('th');th.textContent='Acompanhamento';article.querySelector('thead tr').prepend(th);const ordered=InvoiceReviewHistory.sortRows(invoiceWorkspace.report.results);for(const [position,tr] of [...article.querySelectorAll('tbody tr')].entries()){const index=Number(tr.dataset.invoiceRow??ordered[position].index),row=r.rows[index],td=document.createElement('td');if(!['MATCH','PAYMENT_EXCLUDED'].includes(r.report.results[index].code)){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.dataset.invoiceMark=String(index);input.checked=['marked','persistent'].includes(row.state);input.disabled=invoiceWorkspace.busy;label.append(input,document.createTextNode('Marcar corrigida'));td.append(label)}const span=document.createElement('span');span.textContent=(InvoiceReviewHistory.STATES[row.state]||'Conferente nesta revisão — sem correção anterior')+(row.markedAt?' — '+row.markedAt:'');span.title=span.textContent;span.className='invoice-tracking-state';td.append(span);tr.prepend(td)}
}
const invoiceResultsBeforeTracking=invoiceResult;invoiceResult=function(){const report=invoiceWorkspace.report;if(!report)return '';const original=report.results,ordered=InvoiceReviewHistory.sortRows(original);try{report.results=ordered.map(x=>({...x.row,_reviewIndex:x.index}));return invoiceResultsBeforeTracking()}finally{report.results=original}};
const invoiceViewBeforeTracking=invoiceView;invoiceView=function(){return invoiceViewBeforeTracking()+invoiceHistoryPanel()};
function invoiceCaptureKindReview(){
 const application=invoiceWorkspace.application,bank=invoiceWorkspace.bank,report=invoiceWorkspace.report,result=$('invoiceResult');
 if(!result||!report||!bank||!application?.evidence?.length)return;
 const rows=application.rows.map((row,index)=>({row,index})).filter(({row})=>!row.kind||row.kind==='unknown');
 if(!rows.length)return;
 const kinds={purchase:'Compra',refund:'Estorno',credit:'Crédito',fee:'Tarifa',interest:'Juros',iof:'IOF',adjustment:'Ajuste',payment:'Pagamento/adiantamento da fatura'};
 const panel=document.createElement('details');
 panel.id='invoiceReviewKinds';panel.innerHTML='<summary>Revisar natureza de '+rows.length+' movimentos</summary><p>Selecione a natureza com evidência da fatura. Valores e sinal não definem a natureza. São exibidos até 200 movimentos por revisão.</p>'+
  rows.slice(0,200).map(({row,index})=>'<label>'+esc([row.purchaseDate,row.description,invoiceAmount(row.amountMinor),row.invoiceAdvance===true?'Adiantamento indicado pelo MF':''].filter(Boolean).join(' · '))+
   '<select data-invoice-review-kind="'+index+'"><option value="">Manter em revisão</option>'+Object.entries(kinds).map(([key,value])=>'<option value="'+key+'">'+value+'</option>').join('')+'</select></label>').join('')+
  '<button id="saveInvoiceKinds" class="secondary" type="button">Confirmar naturezas selecionadas</button>';
 result.append(panel);
 $('saveInvoiceKinds').addEventListener('click',async()=>{
  if(invoiceWorkspace.busy||invoiceHistorySaving||invoiceWorkspace.report!==report)return;
  invoiceWorkspace.busy=true;
  try{
   const decisions=[...panel.querySelectorAll('select')].filter(el=>el.value).map(el=>({index:Number(el.dataset.invoiceReviewKind),kind:el.value}));
   const proposed=CardInvoice.reviewCaptureKinds(application,decisions);
   const options=JSON.parse(invoiceWorkspace.form.options||'{}');
   await saveInvoiceRevision(CardInvoiceExtras.recurring(CardInvoice.reconcile(bank,proposed),options.recurringAliases||[]));
   invoiceWorkspace.application=proposed;invoiceHistoryError='';
  }catch(error){invoiceHistoryError='Naturezas não salvas. Confira as seleções, o sinal e a referência documental.'}
  finally{invoiceWorkspace.busy=false;render()}
 });
}
const invoiceAttachBeforeTracking=invoiceAttach;invoiceAttach=function(){invoiceAttachBeforeTracking();invoiceTrackingMarkup();invoiceCaptureKindReview();
 $('invoiceDemo')?.addEventListener('click',()=>{if(!invoiceWorkspace.busy&&!invoiceHistorySaving)saveInvoiceRevision().then(()=>render()).catch(()=>{invoiceHistoryError='Falha ao salvar a revisão; marcações não persistidas.';render()})});
 $('invoiceLoadRevision')?.addEventListener('click',()=>{if(invoiceWorkspace.busy||invoiceHistorySaving)return;const r=invoiceRevisions().find(r=>r.id===$('invoiceHistorySelect').value);if(!r)return;invoiceActiveRevision=r;Object.assign(invoiceWorkspace,{bank:r.report.sources.bank,application:r.report.sources.application,report:r.report,form:{cardId:r.report.cardId,month:r.report.invoiceMonth,currency:r.report.currency},message:'Revisão privada reaberta. Nenhuma consulta executada.'});render()});
 document.querySelectorAll('[data-invoice-mark]').forEach(el=>el.addEventListener('change',async()=>{const checked=el.checked;el.disabled=true;try{const event=InvoiceReviewHistory.mark(invoiceActiveRevision,Number(el.dataset.invoiceMark),checked,new Date().toISOString(),crypto.randomUUID());await InvoiceReviewStore.append(event);invoiceHistoryRecords.push(event);invoiceActiveRevision=InvoiceReviewHistory.project(invoiceActiveRevision,[event]);invoiceWorkspace.report=invoiceActiveRevision.report;invoiceHistoryError=''}catch{invoiceHistoryError='Marcação não salva. Histórico anterior preservado.'}render()}));
 $('invoiceRecompare')?.addEventListener('click',async()=>{
  if(invoiceWorkspace.busy||invoiceHistorySaving)return;
  invoiceWorkspace.busy=true;
  try{
   const file=$('invoiceRecompareFile').files[0],bank=invoiceWorkspace.bank;
   if(!$('invoiceRecompareConsent').checked||!file||file.size>30000000||!bank)throw Error('LOCAL_REVIEW_REQUIRED');
   const optionsText=$('invoiceOptions')?.value||invoiceWorkspace.form.options||'{}';
   document.querySelectorAll('#view input,#view button,#view textarea,#view select').forEach(el=>el.disabled=true);
   const packet=JSON.parse(await file.text());
   const options=packet?.schema==='card-invoice-capture-v1'?JSON.parse(optionsText):{};
   const app=normalizeInvoiceApplication(packet,options);
   const previous=invoiceWorkspace.report?.sources?.application;
   for(const key of ['profileId','remoteCardId'])if(previous?.[key]&&app?.[key]&&previous[key]!==app[key])throw Error('COMPARISON_SCOPE_MISMATCH');
   const report=CardInvoiceExtras.recurring(CardInvoice.reconcile(bank,app),options.recurringAliases||[]);
   await saveInvoiceRevision(report);
   invoiceWorkspace.application=app;
   if(packet?.schema==='card-invoice-capture-v1')invoiceWorkspace.form.options=optionsText;
   invoiceHistoryError='';
   invoiceWorkspace.message='Nova revisão salva com a fatura original. Histórico preservado. Nenhuma consulta.';
  }catch(error){
   const safe=/^[A-Z_]+$/.test(error.message)?error.message:'INVALID_LOCAL_SOURCE';
   invoiceHistoryError='Nova comparação bloqueada ou não salva ('+safe+'). Confira o consentimento, o cartão, o mês e o mapeamento da fonte.';
  }finally{invoiceWorkspace.busy=false;render()}
 });
};
const invoiceCompareBeforeHistory=invoiceCompareFiles;invoiceCompareFiles=async function(){if(invoiceHistorySaving)return;await invoiceCompareBeforeHistory();if(invoiceWorkspace.report)try{await saveInvoiceRevision();render()}catch{invoiceHistoryError='Revisão calculada, mas não salva. Não considere marcações persistidas.';render()}};
loadInvoiceHistory();
