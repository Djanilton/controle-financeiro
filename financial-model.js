(function(root){
'use strict';
const C=root.FinanceCore||(typeof require==='function'?require('./app-core.js'):null);
const month=v=>C.excelDate(v).slice(0,7),sum=(a,k)=>a.reduce((s,x)=>s+(Number(x[k])||0),0);
function months(from,to){const a=[];for(let d=from;d&&d<=to;){a.push(d);const [y,m]=d.split('-').map(Number);d=(m===12?y+1:y)+'-'+String(m===12?1:m+1).padStart(2,'0')}return a}
function enrich(transactions,tables={}){
 const expenseTypes=new Map([['fixa','Fixa'],['fixo','Fixa'],['parcelada','Parcelada'],['parcelado','Parcelada'],['variavel','Variável']]);
 const noCard=v=>/^<\s*>$/.test(String(v??'').trim()),cardLabel=v=>noCard(v)?'':String(v??'').trim();
 const rules=(tables.Configurações||[]).filter(r=>C.pick(r,'Descrição')).map(r=>{const pattern=C.normalize(C.pick(r,'Descrição')).split('*').map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('.*');return {regex:new RegExp('^'+pattern+'$'),type:C.pick(r,'Tipo de Despesa'),card:cardLabel(C.pick(r,'Cartão'))}});
 const names=Object.fromEntries(["account","destination","category","subcategory","description","card"].map(k=>[k,C.labels(transactions.map(t=>t[k]))]));names.account=names.destination=C.labels(transactions.flatMap(t=>[t.account,t.destination]));
 return transactions.map(source=>{const t={...source};for(const k of Object.keys(names))t[k]=names[k].get(C.normalize(source[k]))||source[k]||"";const description=C.normalize(t.description),match=rules.find(r=>r.regex.test(description)),recurrence=C.normalize(t.recurrence),explicit=C.normalize(t.expenseType),expenseType=explicit?(expenseTypes.get(explicit)??t.expenseType):match?.type||(recurrence.includes('parc')||/\d+\s*\/\s*\d+/.test(t.installments)?'Parcelada':recurrence.includes('fix')?'Fixa':t.kind==='Despesa'?'Variável':'');const considered=C.normalize(t.considerExpense);return {...t,expenseType,considerExpense:considered==='nao'?'Não':considered==='sim'?'Sim':considered?t.considerExpense:t.kind==='Despesa'?'Sim':'',card:noCard(source.card)?'':cardLabel(t.card)||match?.card||''}})
}
function benefitRows(kind,tables){const raw=(tables[kind]||[]).filter(r=>month(C.pick(r,'Mês','Data'))&&(kind!=='Neos Prev'||['Perfil','Valor Contribuição (R$)','Saldo (R$)'].some(k=>C.pick(r,k)!==''))).sort((a,b)=>C.excelDate(C.pick(a,'Mês','Data')).localeCompare(C.excelDate(C.pick(b,'Mês','Data'))));let balance=0;return raw.map(r=>{const row={...r},date=C.excelDate(C.pick(r,'Data','Mês')),opening=balance;if(kind==='Neos Prev'){const contribution=C.number(C.pick(r,'Valor Contribuição (R$)')),rate=C.number(C.pick(r,'Rentab. Cota (%)'))/100,earnings=r._earningsActual?C.number(r['Rentab. (R$)']):opening*rate,adjustment=C.number(C.pick(r,'Ajuste Bater Neos'));balance=r._balanceActual?C.number(r['Saldo (R$)']):opening+contribution+earnings+adjustment;row['Rentab. (R$)']=earnings;row['Saldo (R$)']=balance;return {date,month:date.slice(0,7),opening,contribution,rate,earnings,adjustment,closing:balance,row}}const contribution=r._contributionExcluded?0:C.number(C.pick(r,kind==='INSS'?'Contribuição INSS':'Contribuição'));balance=r._balanceActual?C.number(r.Saldo):balance+contribution;row.Saldo=balance;return {date,month:month(C.pick(r,'Mês','Data')),opening,contribution,earnings:0,closing:balance,row}})}
function benefitMonthly(kind,tables,from,to,asOf,transactions=[]){
 const detail=benefitRows(kind,tables).filter(x=>!asOf||x.month<=asOf),latest=detail.at(-1),lastMonth=latest?.month,out=[],flows=new Map();
 const belongs=account=>kind==='FGTS'?C.normalize(account)==='fgts':/^(?:neos(?: previdencia| prev)?|previdencia neos)$/.test(C.normalize(account));
 if(kind!=='INSS')for(const t of transactions){const m=(t.dueDate||t.date||'').slice(0,7);if(!m||!lastMonth||m<=lastMonth||m>to)continue;const f=flows.get(m)||{contribution:0,earnings:0,expenses:0,transfers:0};let used=false;if(t.kind==='Transferência'){if(belongs(t.account)){f.transfers-=t.amount;used=true}if(belongs(t.destination)){f.transfers+=t.amount;used=true}}else if(belongs(t.account)){used=true;if(t.kind==='Despesa')f.expenses+=t.amount;else if(t.kind==='Receita'){if(/rendimento|rentabilidade|juros/.test(C.normalize(t.description)))f.earnings+=t.amount;else f.contribution+=t.amount}}if(used)flows.set(m,f)}
 let previous=latest?.closing??null;
 // Start immediately after the authoritative statement, including missing past
 // months. Compute before the selected range so filters never reset the balance.
 const start=lastMonth&&lastMonth<from?months(lastMonth,to)[1]||from:from;
 for(const m of months(start,to)){const entries=detail.filter(x=>x.month===m),before=detail.filter(x=>x.month<m).at(-1);let row;
  if(lastMonth&&m>lastMonth){const f=kind==='INSS'?{contribution:latest.contribution,earnings:0,expenses:0,transfers:0}:flows.get(m)||{contribution:0,earnings:0,expenses:0,transfers:0},projected=kind==='INSS'||flows.has(m);row={month:m,opening:previous,...f,closing:previous+f.contribution+f.earnings-f.expenses+f.transfers,phase:projected?'Projeção':'Último saldo conhecido',available:true,projectionSource:kind==='INSS'?'Último desconto INSS':projected?'Transações previstas':'Sem previsão de transações'};previous=row.closing}
  else{row={month:m,opening:entries[0]?.opening??before?.closing??null,contribution:sum(entries,'contribution'),earnings:sum(entries,'earnings'),expenses:0,transfers:0,closing:entries.at(-1)?.closing??before?.closing??null,phase:entries.length?'Realizado':before?'Último saldo conhecido':'Sem relatório',available:!!before||!!entries.length};previous=row.closing}
  if(m>=from)out.push(row)
 }
 return out
}
function investmentRows(transactions,initial,tables,options){
 const {from,to,asOf,asOfDate=null,monthEnd=false,computedCdi=false,cdi=[],annualCdi=null}=options;
 const specs=[{name:'Itaú',account:'Investimento Itaú',share:options.itauCdiShare??1},{name:'Sofisa',account:'Sofisa',share:options.cdbShare??1.05}],rows=[];
 const cutoff=asOfDate||asOf+'-'+String(new Date(Number(asOf.slice(0,4)),Number(asOf.slice(5,7)),0).getDate()).padStart(2,'0');
 const yieldForecast=t=>t.kind==='Receita'&&/rendimento|rentabilidade|juros/.test(C.normalize([t.description,t.category].join(' ')))&&(t.dueDate||t.date||'')>cutoff;
 const ledger=computedCdi?transactions.filter(t=>!yieldForecast(t)):transactions;
 const start=computedCdi&&from>asOf?asOf:from;
 const incomeMonths=new Set(ledger.filter(t=>t.kind==='Receita').map(t=>C.normalize(t.account)+'|'+(t.dueDate||t.date||'').slice(0,7)));
 const all=C.balanceRows(asOfDate&&!monthEnd?ledger.filter(t=>{const d=t.dueDate||t.date||'';return d.slice(0,7)!==asOf||d<=asOfDate}):ledger,initial,{from:start,to});
 const current=computedCdi?C.balanceRows(ledger.filter(t=>(t.dueDate||t.date||'')<=cutoff),initial,{from:asOf,to:asOf}):[];
 for(const spec of specs){
  const cash=all.filter(x=>C.normalize(x.account)===C.normalize(spec.account));let prior=null;
  for(const m of months(start,to)){
   const x=cash.find(x=>x.month===m)||{opening:0,income:0,expenses:0,transfers:0,closing:0};
   const future=m>asOf,annual=annualCdi??cdi.find(x=>x.year===Number(m.slice(0,4)))?.annual??null,rate=annual===null?null:Math.pow(1+annual*spec.share,1/12)-1;
   const opening=future?(prior??x.opening):x.opening,reportedIncome=incomeMonths.has(C.normalize(spec.account)+'|'+m);
   let income=future?(reportedIncome?x.income:rate===null?null:Math.max(0,opening)*rate):x.income;
   if(computedCdi&&(future||monthEnd&&m===asOf)){
    const days=new Date(Number(m.slice(0,4)),Number(m.slice(5,7)),0).getDate(),fraction=future?1:Math.max(0,(days-Number(cutoff.slice(8,10)))/days);
    const base=future?opening:current.find(v=>C.normalize(v.account)===C.normalize(spec.account))?.closing??0;
    income=rate===null&&fraction>0?null:x.income+Math.max(0,base)*(Math.pow(1+(rate??0),fraction)-1);
   }
   const closing=income===null?null:opening+income-x.expenses+x.transfers;
   if(m>=from)rows.push({institution:spec.name,month:m,opening,income,earnings:income,expenses:x.expenses,transfers:x.transfers,closing,cdiShare:spec.share,annualCdi:annual,monthlyRate:rate,phase:future||monthEnd&&m===asOf?'Projeção':'Realizado',sourceAvailable:cash.length>0,available:income!==null,projectionSource:computedCdi&&m>=asOf?'CDI previsto + fluxos não relacionados a rendimentos':'Relatórios'});
   prior=closing??opening;
  }
 }
 for(const [kind,name] of [['Neos Prev','Néos'],['INSS','INSS'],['FGTS','FGTS']])for(const x of benefitMonthly(kind,tables,from,to,asOf,transactions))rows.push({institution:name,...x,income:x.contribution+x.earnings,redeemable:kind!=='INSS',assetEligible:kind!=='INSS'});
 return rows
}
function financingTransactions(transactions){return transactions.filter(x=>x.kind==='Despesa'&&/financiamento.*(?:caixa|casa)|caixa.*financiamento/.test(C.normalize(x.description))&&(/\/\s*(?:401|411)\b/.test(x.installments+' '+x.description)||/construcao/.test(C.normalize(x.description))&&/\/\s*12\b/.test(x.installments+' '+x.description)))}
function currentLoanBalance(config,transactions,rows,asOf){if(!config)return null;const paid=financingTransactions(transactions).filter(x=>{const date=x.paymentDate||(/efetivad|pago|paga/.test(C.normalize(x.status))?x.date:'');return date&&date.slice(0,7)<=asOf});if(!paid.length)return config.principal;const current=rows.find(x=>x.month===asOf);return current?.closing??config.principal}
function presentLoanRows(rows,config,transactions,asOf){const noPayments=!financingTransactions(transactions).some(x=>{const date=x.paymentDate||(/efetivad|pago|paga/.test(C.normalize(x.status))?x.date:'');return date&&date.slice(0,7)<=asOf});const staged=rows.some(x=>x.phase==='Construção'&&Number.isFinite(x.release));let released=0;const forecast=rows.map(x=>{released+=x.release||0;const unreleased=staged?Math.max(0,config.principal-released):0;return {...x,releasedClosing:x.closing,unreleased,opening:x.opening+unreleased,closing:x.closing+unreleased}}),balance=currentLoanBalance(config,transactions,forecast,asOf);return forecast.map(x=>x.month===asOf&&noPayments&&balance===config?.principal?{...x,projectedClosing:x.closing,opening:config.principal,closing:balance,phase:'Contratado — sem parcela paga'}:x)}
function loanRows(config,transactions,engine){if(!config)return [];const model=engine.calculate(config),tx=financingTransactions(transactions),byMonth=new Map();for(const x of tx){const m=(x.paymentDate||x.dueDate||x.date).slice(0,7);const v=byMonth.get(m)||{scheduled:0,paid:0};v.scheduled+=x.amount;if(x.paymentDate||C.normalize(x.status)==='efetivada')v.paid+=x.amount;byMonth.set(m,v)}return model.sac.map(x=>({institution:'Caixa',month:x.A,number:x.B,opening:x.C,tr:x.D,interest:x.E,amortization:x.F,mip:x.G,dfi:x.H,admin:x.I,insurance:x.J,extra:x.K,installment:x.L,closing:x.M,phase:x.phase,release:x.release,paid:byMonth.get(x.A)?.paid||0,reportedInstallment:byMonth.get(x.A)?.scheduled??null,available:true}))}
function summaryRows(transactions,initial,tables,investments,loans,from,to){
 const keys=['Mês','BB','Itaú','Investimento Itaú','Despesas','Neos Prev','Prev INSS','FGTS','Casa','Carros','XP','Clear','Toro(PI)','Avenue','BTG Pactual','Binance','RCI','Sofisa','Empréstimos','Total','Prev','Invest','Passivo','Teto INSS','Depósito Investimento','Saque Investimento','Salário Liq','Remuneração'];
 const bankIndex=new Map(),positions=new Map(),debt=new Map(),sources=new Map(),flows=new Map(),modeled=new Set(financingTransactions(transactions));
 for(const x of C.balanceRows(transactions,initial,{from,to})){const key=x.month+'|'+C.normalize(x.account);bankIndex.set(key,(bankIndex.get(key)||0)+x.closing)}
 for(const x of investments){const key=x.month+'|'+x.institution;if(!positions.has(key))positions.set(key,x)}
 for(const x of loans)if(!debt.has(x.month))debt.set(x.month,x);
 for(const x of tables.Resumo||[]){const m=month(C.pick(x,'Mês'));if(!sources.has(m))sources.set(m,x)}
 // One pass through the ledger instead of scanning every transaction for every month.
 for(const x of transactions){const m=(x.dueDate||x.date||'').slice(0,7);if(m<from||m>to)continue;let f=flows.get(m);if(!f)flows.set(m,f={expenses:0,modeled:0,salary:0,deposit:0,withdrawal:0});if(x.kind==='Despesa'&&C.normalize(x.considerExpense)!=='nao'){f.expenses+=x.amount;if(modeled.has(x))f.modeled+=x.amount}if(x.kind==='Receita'&&/salario/.test(C.normalize(x.category+' '+x.description)))f.salary+=x.amount;if(x.kind==='Transferência'){if(/sofisa|investimento/.test(C.normalize(x.destination)))f.deposit+=x.amount;if(/sofisa|investimento/.test(C.normalize(x.account)))f.withdrawal+=x.amount}}
 return months(from,to).map(m=>{const source=sources.get(m)||{},row=Object.fromEntries(keys.map(k=>[k,k==='Mês'?m:C.pick(source,k)])),bank=n=>bankIndex.get(m+'|'+C.normalize(n))||0,position=n=>positions.get(m+'|'+n)?.closing,loan=debt.get(m),f=flows.get(m)||{};
 row.BB=bank('Banco do Brasil');row.Itaú=bank('Itaú');row['Investimento Itaú']=position('Itaú')??bank('Investimento Itaú');row.Sofisa=position('Sofisa')??null;row['Neos Prev']=position('Néos')??null;row['Prev INSS']=position('INSS')??null;row.FGTS=position('FGTS')??null;
 row.Despesas=-(f.expenses||0)+(loan?f.modeled||0:0)-(loan?.installment||0);row.Empréstimos=loan?-loan.closing:Object.keys(source).length?C.number(C.pick(source,'Empréstimos')):null;
 row.Prev=['Neos Prev','FGTS'].reduce((s,k)=>s+(Number(row[k])||0),0);row.Invest=['Investimento Itaú','XP','Clear','Toro(PI)','Avenue','BTG Pactual','Binance','RCI','Sofisa'].reduce((s,k)=>s+C.number(row[k]),0);row.Ativos=row.Prev+row.Invest+['Casa','Carros','BB','Itaú'].reduce((s,k)=>s+C.number(row[k]),0);row.Passivo=C.number(row.Empréstimos);row.Total=row.Ativos+row.Passivo;row['Saldos não informados']=['Neos Prev','Prev INSS','FGTS','Sofisa'].filter(k=>row[k]===null).join(', ');row['Salário Liq']=f.salary||0;row['Depósito Investimento']=f.deposit||0;row['Saque Investimento']=f.withdrawal||0;return row});
}
root.FinancialModel={months,enrich,benefitRows,benefitMonthly,investmentRows,financingTransactions,currentLoanBalance,presentLoanRows,loanRows,summaryRows};if(typeof module!=='undefined')module.exports=root.FinancialModel;
})(typeof globalThis!=='undefined'?globalThis:this);
