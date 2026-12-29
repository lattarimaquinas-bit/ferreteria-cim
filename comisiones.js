'use strict';
function commissionAmount(sale) {
  if (sale.kind === 'Porcentaje') return round(sale.amount * sale.rate / 100);
  return sale.kind === 'Monto fijo' ? sale.rate : 0;
}

function validSale(s) {
  return s && typeof s.id === 'string' && s.id && ['customer','description','date','beneficiary','notes','reference','bank','due'].every(k => typeof s[k] === 'string') &&
    s.customer.trim() && s.description.trim() && /^\d{4}-\d{2}-\d{2}$/.test(s.date) &&
    Number.isFinite(s.amount) && s.amount > 0 && Number.isFinite(s.rate) && s.rate >= 0 &&
    ['Sin comisión','Porcentaje','Monto fijo'].includes(s.kind) && (s.kind !== 'Porcentaje' || s.rate <= 100) &&
    commissionAmount(s) <= s.amount && ['Efectivo','Transferencia','Cheque'].includes(s.method) &&
    typeof s.collected === 'boolean' && (s.method !== 'Cheque' || (s.reference.trim() && /^\d{4}-\d{2}-\d{2}$/.test(s.due)));
}

function renderCommissions(root) {
  const sales = db.commissionSales || [];
  const total = sales.reduce((sum,s) => sum+s.amount,0);
  const fees = sales.reduce((sum,s) => sum+commissionAmount(s),0);
  const pending = sales.filter(s => s.method === 'Cheque' && !s.collected);
  const cards = [['Ventas',total],['Comisiones',fees],['Te queda',total-fees],['Cheques sin cobrar',pending.reduce((sum,s)=>sum+s.amount,0)]];
  const rows = sales.slice().reverse().map(s => `<tr><td><button type="button" data-sale-edit="${esc(s.id)}">Editar</button></td><td>${prettyDate(s.date)}<br>${esc(s.customer)}</td><td>${esc(s.description)}<br>${esc(s.notes)}</td><td>${money(s.amount)}</td><td>${money(commissionAmount(s))}<br>${esc(s.beneficiary)}</td><td>${esc(s.method)} ${esc(s.reference)} ${esc(s.bank)} ${s.due ? prettyDate(s.due) : ''} ${s.method==='Cheque' ? (s.collected?'Cobrado':`<button data-settle="${esc(s.id)}">Marcar cobrado</button>`) : ''}</td></tr>`).join('');
  const receipts = db.payments.filter(p=>!p.voidedAt).flatMap(p=>(p.receipt?.tenders||[]).filter(t=>['Cheque','eCheq'].includes(t.method)).map(t=>`<tr><td>${esc(p.receipt.clientName)}</td><td>${esc(t.reference)} · ${esc(t.bank)}</td><td>${t.due?prettyDate(t.due):''}</td><td>${money(t.amount)}</td></tr>`)).join('');
  root.innerHTML = `<div class="cards">${cards.map(([label,n])=>`<div class="card"><small>${label}</small><div class="value">${money(n)}</div></div>`).join('')}</div><section class="panel"><div class="toolbar"><h2>Ventas y comisiones</h2><button class="primary" id="add-sale">Nueva venta</button></div>${table(['','Fecha y cliente','Concepto','Venta','Comisión','Cobro'],rows)}</section><section class="panel"><h2>Cheques de recibos de cuenta corriente</h2>${table(['Cliente','Cheque y banco','Vencimiento','Importe'],receipts)}</section>`;
  renderCommissionPeriod(root);
  $('#add-sale').onclick = () => commissionSaleForm();
  root.querySelectorAll('[data-sale-edit]').forEach(button => {
    button.onclick = () => commissionSaleForm(sales.find(s => s.id === button.dataset.saleEdit));
  });
  root.querySelectorAll('[data-settle]').forEach(b=>b.onclick=()=>{
    if(commit(next=>{next.commissionSales.find(s=>s.id===b.dataset.settle).collected=true;})) render();
  });
}

function saleNumber(value, percent = false) {
  const raw = (percent ? value.replace(/%$/, '') : value).trim();
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(raw)) return Number(raw.replace(/\./g,'').replace(',','.'));
  if (/^\d+(?:[.,]\d{1,2})?$/.test(raw)) return Number(raw.replace(',','.'));
  return NaN;
}

function commissionSaleForm(original) {
  const select = (id,label,choices) => `<label class="field">${label}<select id="${id}">${choices.map(v=>`<option>${v}</option>`).join('')}</select></label>`;
  modal(original ? 'Editar venta' : 'Nueva venta',`<form id="sale-form" novalidate><div class="form-grid">${field('A quién le vendiste','customer','','text','required')}${field('Qué vendiste','description','','text','required')}${field('Fecha','sale-date',date(),'date','required')}${field('Importe de la venta','amount','','text','inputmode="decimal" placeholder="1.234,56" required')}${select('kind','Comisión',['Sin comisión','Porcentaje','Monto fijo'])}${field('Porcentaje o monto','rate','','text','inputmode="decimal"')}${field('Le queda a','beneficiary')}${select('method','Cómo lo cobraste',['Efectivo','Transferencia','Cheque'])}</div><div id="sale-cheque">${field('Número de cheque','reference')}${field('Banco','bank')}${field('Vencimiento','due','','date')}</div>${field('Notas','notes')}<p id="sale-preview" aria-live="polite"></p><p id="sale-error" role="alert" hidden></p><button type="submit" class="primary">${original ? 'Guardar cambios' : 'Guardar venta'}</button></form>`);
  if (original) {
    for (const key of ['customer','description','kind','beneficiary','method','reference','bank','due','notes']) {
      $('#'+key).value = original[key];
    }
    $('#sale-date').value = original.date;
    $('#amount').value = String(original.amount).replace('.',',');
    $('#rate').value = String(original.rate).replace('.',',');
  }
  const val=id=>$('#'+id).value.trim();
  const read=()=>({customer:val('customer'),description:val('description'),date:val('sale-date'),amount:saleNumber(val('amount')),kind:val('kind'),rate:val('kind')==='Sin comisión'?0:saleNumber(val('rate'), val('kind')==='Porcentaje'),beneficiary:val('beneficiary'),method:val('method'),reference:val('method')==='Cheque'?val('reference'):'',bank:val('method')==='Cheque'?val('bank'):'',due:val('method')==='Cheque'?val('due'):'',notes:val('notes'),collected:val('method')!=='Cheque'});
  const refresh=()=>{
    const s=read();
    $('#rate').disabled=s.kind==='Sin comisión';
    $('#rate').required=!$('#rate').disabled;
    $('#sale-cheque').hidden=s.method!=='Cheque';
    $('#reference').required=$('#due').required=s.method==='Cheque';
    $('#sale-error').hidden=true;
    $('#sale-preview').hidden=!Number.isFinite(s.amount+commissionAmount(s));
    $('#sale-preview').textContent='Comisión: '+money(commissionAmount(s))+' · Te queda: '+money(s.amount-commissionAmount(s));
  };
  refresh();
  $('#sale-form').oninput=refresh;
  $('#sale-form').onchange=refresh;
  $('#sale-form').onsubmit=e=>{
    e.preventDefault();
    const sale={...original,id:original?.id || uid(),...read()};
    if (sale.method==='Cheque' && original?.method==='Cheque') sale.collected=original.collected;
    function showError(id,message) {
      const error=$('#sale-error');
      $('#'+id).focus();
      error.textContent=message;
      error.hidden=false;
      error.scrollIntoView({block:'nearest'});
    }
    if (!sale.customer) return showError('customer','Escribí a quién le vendiste.');
    if (!sale.description) return showError('description','Completá «Qué vendiste».');
    if (!sale.date) return showError('sale-date','Elegí la fecha de la venta.');
    if (!(sale.amount > 0)) return showError('amount','Ingresá un importe mayor que cero, por ejemplo 1.234,56.');
    if (!Number.isFinite(sale.rate) || sale.rate < 0 || (sale.kind==='Porcentaje' && sale.rate>100) || commissionAmount(sale)>sale.amount)
      return showError('rate','Revisá la comisión: el porcentaje debe estar entre 0 y 100 y el monto fijo no puede superar la venta.');
    if (sale.method==='Cheque' && !sale.reference) return showError('reference','Ingresá el número del cheque.');
    if (sale.method==='Cheque' && !sale.due) return showError('due','Elegí el vencimiento del cheque.');
    if (!validSale(sale)) return showError('amount','Revisá los datos de la venta.');
    if (commit(next => {
      const sales = next.commissionSales ??= [];
      if (original) Object.assign(sales.find(s => s.id === original.id), sale);
      else sales.push(sale);
    })) {
      close();
      render();
      toast(original ? 'Cambios guardados.' : 'Venta guardada.');
    }
  };
}

function isCommissionRate(value) {
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

function commissionModeLabel(mode) {
  return mode==='invoice'?'Sobre facturado':mode==='payment'?'Sobre cobrado':'Modalidad sin definir';
}

function commissionModeLocked(data) {
  return [...(data.invoices||[]),...data.payments.filter(p=>!p.voidedAt)]
    .some(m=>m.commission?.rate>0);
}

// Recalculation is a complete replacement of the accounting basis, never an
// addition to existing commissions. Keep recorded rates; only use current
// customer rates for movements without saved conditions. Voided receipts stay
// untouched and are never counted. This plan is read-only until confirmed.
function planCommissionMode(data,targetMode) {
  if(!['invoice','payment'].includes(targetMode)) throw Error('Modalidad inválida.');
  const next=structuredClone(data), rates=new Map(data.clients.map(c=>[c.id,c.commissionRate]));
  next.commissionMode=targetMode;
  const beforeRows=periodCommissionRows(data,'','');
  let savedRates=0,currentRates=0,missing=0,eligibleCount=0;
  function apply(m,eligible) {
    const saved=isCommissionRate(m.commission?.rate);
    if(!saved&&!eligible)return;
    const rate=saved?m.commission.rate:rates.get(m.clientId);
    if(isCommissionRate(rate)) {
      m.commission={mode:targetMode,rate};
      if(eligible){eligibleCount++;if(saved)savedRates++;else currentRates++;}
    } else if(eligible) missing++;
  }
  for(const i of next.invoices||[]) apply(i,targetMode==='invoice');
  for(const p of next.payments) if(!p.voidedAt) apply(p,targetMode==='payment');
  const afterRows=periodCommissionRows(next,'','');
  const sum=rows=>round(rows.reduce((total,r)=>total+r.fee,0));
  return {next,before:sum(beforeRows),after:sum(afterRows),beforeCount:beforeRows.length,
    eligibleCount,savedRates,currentRates,missing};
}

function previewCommissionMode(targetMode) {
  if(storageBlocked) return alert('El almacenamiento está bloqueado para proteger los datos.');
  const owner=companyId,key=KEY,before=JSON.stringify(db);
  let plan,original;
  try {
    original=localStorage.getItem(key);
    if(!original) throw Error('No se encontró el registro de la empresa.');
    const stored=JSON.parse(original);stored.invoices??=[];
    if(JSON.stringify(stored)!==before) throw Error('Los datos cambiaron en otra ventana. Actualizá la app.');
    plan=planCommissionMode(db,targetMode);
    validateBackup(plan.next);
  } catch(error) { return alert('No se pudo preparar el recálculo. '+error.message); }
  const from=$('#fee-from').value,through=$('#fee-through').value;
  modal('Cambiar modalidad y recalcular',`<p>Empresa: <strong>${esc(companyNames[owner])}</strong></p>
    <p>De <strong>${commissionModeLabel(db.commissionMode)}</strong> a <strong>${commissionModeLabel(targetMode)}</strong>.</p>
    <p>Se recalcularán las comisiones de esta empresa en todas las fechas; no se suman ambas modalidades.</p>
    <div class="cards"><div class="card"><small>Total actual (${plan.beforeCount} movimientos)</small><div class="value">${money(plan.before)}</div></div><div class="card accent"><small>Nuevo total (${plan.eligibleCount} movimientos)</small><div class="value">${money(plan.after)}</div></div></div>
    <p><strong>Diferencia: ${money(round(plan.after-plan.before))}</strong></p>
    <p>Se conserva el porcentaje guardado de ${plan.savedRates} movimiento(s); se usa el porcentaje actual del cliente en ${plan.currentRates} sin tasa anterior. ${plan.missing} sin porcentaje quedan pendientes.</p>
    <p class="notice">Esto sustituye las liquidaciones anteriores del CRM; si alguna ya fue pagada, revisá la diferencia antes de confirmar. No cambia facturas, importes, saldos, recibos ni comisiones de otras empresas. Se guardará una copia recuperable de los datos anteriores en este navegador.</p>
    <div class="form-actions"><button type="button" id="mode-recalc-cancel">Cancelar</button><button type="button" class="primary" id="mode-recalc-confirm">Confirmar cambio y recalcular</button></div>`);
  $('#mode-recalc-cancel').onclick=close;
  const button=$('#mode-recalc-confirm');
  const fresh=()=>button.isConnected&&$('#modal').open&&companyId===owner&&KEY===key&&!storageBlocked&&JSON.stringify(db)===before&&localStorage.getItem(key)===original;
  button.onclick=async()=>{
    button.disabled=true;
    try {
      if(!fresh()) throw Error('Los datos o la empresa cambiaron. Volvé a revisar.');
      // Reuse the existing verified recovery-copy format and download route.
      const createdAt=new Date().toISOString(),company=BACKUP_COMPANIES[owner].id,raw=original;
      const checksum=await sha256([company,createdAt,raw]);
      if(!fresh()) throw Error('Los datos o la empresa cambiaron. Volvé a revisar.');
      const copyKey=recoveryPrefix(key)+createdAt+':'+uid();
      const copy=JSON.stringify({company,createdAt,raw,checksum});
      localStorage.setItem(copyKey,copy);
      if(localStorage.getItem(copyKey)!==copy) throw Error('No se pudo verificar el respaldo previo.');
      if(!fresh()) throw Error('Los datos o la empresa cambiaron. Volvé a revisar.');
      if(!persist(plan.next)) {button.disabled=false;return;}
      close();render();
      if(view==='comisiones'){
        $('#fee-from').value=from;$('#fee-through').value=through;$('#fee-from').oninput();
      }
      toast('Modalidad actualizada. Comisiones recalculadas y copia previa guardada.');
    } catch(error) {
      if(button.isConnected&&$('#modal').open){button.disabled=false;alert('No se aplicó el recálculo. '+error.message);}
    }
  };
}

function commissionTerms(customer) {
  if (!db.commissionMode || !isCommissionRate(customer?.commissionRate)) return undefined;
  return {mode:db.commissionMode, rate:customer.commissionRate};
}

function periodCommissionRows(data, from, through) {
  const rows = [];
  const within = m => (!from || m.date >= from) && (!through || m.date <= through);
  function add(m, reference) {
    rows.push({movement:m, reference, fee:round(m.amount * m.commission.rate / 100)});
  }
  for (const i of data.invoices || []) {
    if (i.commission?.mode === 'invoice' && within(i)) add(i, 'Factura ' + i.number);
  }
  for (const p of data.payments) {
    if (p.commission?.mode === 'payment' && !p.voidedAt && within(p)) add(p, 'Cobranza ' + (p.receipt?.number || ''));
  }
  return rows.sort((a,b) => a.movement.date.localeCompare(b.movement.date));
}

// A movement saved before commission settings were available can be assigned
// once, by explicit confirmation, using the client's current rate.
function pendingCommissionRows(data,from,through) {
  const mode=data.commissionMode;
  if(!['invoice','payment'].includes(mode)) return [];
  const source=mode==='invoice'?(data.invoices||[]):data.payments.filter(p=>!p.voidedAt);
  const clients=new Map(data.clients.map(c=>[c.id,c]));
  return source.filter(m=>!m.commission&&(!from||m.date>=from)&&(!through||m.date<=through)).map(m=>{
    const c=clients.get(m.clientId),rate=c?.commissionRate;
    const reference=mode==='invoice'?'Factura '+m.number:'Cobranza '+(m.receipt?.number?'#'+m.receipt.number:'sin número');
    return {movement:m,reference,customer:c,rate:isCommissionRate(rate)?rate:undefined,
            fee:isCommissionRate(rate)?round(m.amount*rate/100):undefined};
  }).sort((a,b)=>a.movement.date.localeCompare(b.movement.date));
}

function assignPendingCommission(from,through,movementId) {
  if(storageBlocked) return alert('El almacenamiento está bloqueado para proteger los datos.');
  const owner=companyId,key=KEY,mode=db.commissionMode,consultation=$('#fee-report-filter')?.value||'all';
  const source=mode==='invoice'?'invoices':'payments';
  const candidates=pendingCommissionRows(db,from,through).filter(r=>r.rate!==undefined&&(!movementId||r.movement.id===movementId));
  if(!candidates.length) return toast('No hay movimientos con porcentaje disponible para asignar.');
  const before=JSON.stringify(db);
  let original;
  try {
    original=localStorage.getItem(key);
    const stored=JSON.parse(original);
    if(!stored) throw Error();
    stored.invoices??=[];
    if(JSON.stringify(stored)!==before) throw Error();
  } catch {return alert('Los datos cambiaron en otra ventana. Actualizá la app y volvé a revisar.');}
  const total=round(candidates.reduce((sum,r)=>sum+r.fee,0));
  const body=candidates.map(r=>`<tr><td>${prettyDate(r.movement.date)}</td><td>${esc(r.reference)}</td><td>${esc(r.customer?.name||'')}</td><td>${money(r.movement.amount)}</td><td>${esc(r.rate)} %</td><td>${money(r.fee)}</td></tr>`).join('');
  modal('Revisar comisiones sin asignar',`<p>Empresa: <strong>${esc(companyNames[owner])}</strong> · ${commissionModeLabel(mode)}</p>
    <p>Vas a asignar condiciones a <strong>${candidates.length}</strong> movimiento(s) sin comisión guardada, usando la tasa actual de cada cliente.</p>
    ${table(['Fecha','Movimiento','Cliente','Base','Tasa actual','Comisión'],body)}
    <p><strong>Total a incorporar: ${money(total)}</strong></p>
    <p class="notice">Confirmá solo si corresponde aplicar estas tasas y los movimientos todavía no fueron liquidados fuera del CRM. No se crean facturas ni cobros y no se cambian saldos, importes ni comisiones ya guardadas.</p>
    <div class="form-actions"><button type="button" id="pending-fee-cancel">Cancelar</button><button type="button" class="primary" id="pending-fee-confirm">Confirmar comisión</button></div>`);
  $('#pending-fee-cancel').onclick=close;
  $('#pending-fee-confirm').onclick=()=>{
    try {
      if(companyId!==owner||KEY!==key||storageBlocked||JSON.stringify(db)!==before||localStorage.getItem(key)!==original)
        return alert('Los datos o la empresa cambiaron. Volvé a revisar la liquidación.');
      const rates=new Map(candidates.map(r=>[r.movement.id,r.rate]));
      const next=structuredClone(db);
      let saved=0;
      for(const m of next[source]||[]){
        if(!rates.has(m.id)||m.commission||(source==='payments'&&m.voidedAt)) continue;
        m.commission={mode,rate:rates.get(m.id)};
        saved++;
      }
      if(saved!==candidates.length) return alert('Cambió alguno de los movimientos. No se guardaron cambios.');
      validateBackup(next);
      if(persist(next)){
        close();render();
        if(view==='comisiones'){
          $('#fee-report-filter').value=consultation;
          $('#fee-from').value=from;$('#fee-through').value=through;$('#fee-from').oninput();
        }
        toast(`${saved} movimiento(s) con comisión incorporada.`);
      }
    } catch {alert('No se pudo verificar la asignación. Revisá los datos y volvé a intentar.');}
  };
}

// Export exactly the filtered, already-assigned commissions; never write data.
function commissionPeriodReport(rows,from,through,pendingCount,invoiceFees,paymentFees,filter='all') {
  return {company:companyNames[companyId],mode:db.commissionMode,filter,from,through,today:date(),pendingCount,invoiceFees,paymentFees,
    total:round(invoiceFees+paymentFees),base:round(rows.reduce((sum,r)=>sum+r.movement.amount,0)),
    rows:rows.map(({movement:m,reference,fee})=>({date:m.date,reference,customer:client(m.clientId)?.name||m.receipt?.clientName||'',
      base:m.amount,rate:m.commission.rate,fee}))};
}
function buildCommissionPeriodPdf(report,JsPDF) {
  const doc=new JsPDF({unit:'mm',format:'a4',orientation:'landscape'});
  const headers=['Fecha','Movimiento','Cliente','Base','Tasa','Comisión'];
  const cols=[29,48,76,43,25,52],left=12,width=cols.reduce((a,b)=>a+b,0),right=left+width;
  const text=v=>String(v??'').replace(/[\u00a0\u202f]/g,' ').replace(/\u2212/g,'-');
  const period=[report.from&&'Desde '+prettyDate(report.from),report.through&&'Hasta '+prettyDate(report.through)].filter(Boolean).join(' / ')||'Todas las fechas';
  const lineHeight=4.3,bottom=169;let y,firstRow;
  doc.setProperties({title:report.company+' - Liquidación de comisiones',author:report.company});
  function line(values,at) {
    let x=left;
    cols.forEach((w,i)=>{if(values[i])doc.text(values[i],i>=3?x+w-2:x+2,at,{align:i>=3?'right':'left'});x+=w;});
  }
  function block(value,size,bold=false){
    doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);
    const lines=doc.splitTextToSize(text(value),width);doc.text(lines,left,y);y+=lines.length*(size>11?6:4.5)+2;
  }
  function heading(){
    y=13;
    block(report.company+' · Liquidación de comisiones',15,true);
    block(period+' | '+commissionModeLabel(report.mode)+' | Consulta: '+prettyDate(report.today),10);
    if(report.salesRepName)block('Viajante: '+report.salesRepName,10,true);
    if(report.filter&&report.filter!=='all')block('Filtro de informe: '+commissionModeLabel(report.filter),10,true);
    block('Movimientos incluidos: '+report.rows.length+' | Base total: '+money(report.base),9);
    doc.setFontSize(9);doc.setFont('helvetica','bold');doc.setFillColor(232,239,235);doc.rect(left,y-3.5,width,6.5,'F');
    line(headers,y+1);y+=4.5;firstRow=y;doc.setFont('helvetica','normal');
  }
  function nextPage(){doc.addPage();heading();}
  heading();
  for(const [index,row] of report.rows.entries()){
    const values=[prettyDate(row.date),row.reference,row.customer,money(row.base),row.rate+' %',money(row.fee)];
    const cells=values.map((v,i)=>doc.splitTextToSize(text(v),cols[i]-4));
    const count=Math.max(...cells.map(c=>c.length));
    if(y>firstRow&&y+count*lineHeight+1.2>bottom)nextPage();
    for(let offset=0;offset<count;){
      const available=Math.floor((bottom-y-1.2)/lineHeight);
      if(available<1){nextPage();continue;}
      const n=Math.min(available,count-offset),h=n*lineHeight+1.2;
      if(index%2){doc.setFillColor(246,248,247);doc.rect(left,y,width,h,'F');}
      for(let j=0;j<n;j++)line(cells.map(c=>c[offset+j]),y+3.5+j*lineHeight);
      y+=h;offset+=n;
    }
  }
  if(!report.rows.length)block('Sin comisiones asignadas en este período.',10);
  if(y+22>bottom)nextPage();
  doc.setDrawColor(178,195,186);doc.line(left,y+1,right,y+1);y+=7;
  block([report.filter!=='payment'?'Total sobre facturado: '+money(report.invoiceFees):'',report.filter!=='invoice'?'Total sobre cobrado: '+money(report.paymentFees):''].filter(Boolean).join('   |   '),10,true);
  block('TOTAL DEL PERÍODO: '+money(report.total),13,true);
  const pages=doc.getNumberOfPages();
  for(let page=1;page<=pages;page++){
    doc.setPage(page);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(90);
    const warning=report.pendingCount?' No incluye '+report.pendingCount+' movimiento(s) sin comisión asignada.':'';
    const modeWarning=report.mode?'':' Modalidad sin definir.';
    const note='Informe interno en pesos argentinos. Solo comisiones registradas; no acredita su pago.'+warning+modeWarning;
    doc.text(doc.splitTextToSize(text(note),width-20),left,190);
    doc.text(page+' / '+pages,right,203,{align:'right'});
  }
  return doc;
}

function renderCommissionPeriod(root) {
  root.insertAdjacentHTML('afterbegin', `<section class="panel"><div class="toolbar"><h2>Liquidación por período</h2><button type="button" data-action="bulk-commission">Comisión masiva</button></div>
    <label>Modalidad de esta empresa <select id="fee-mode"><option value="" disabled>Seleccionar…</option><option value="invoice">Sobre facturado</option><option value="payment">Sobre cobrado</option></select></label>
    <p class="help">Configurá la modalidad de la empresa y el porcentaje en la ficha de cada cliente. Se conserva la tasa de cada factura o pago nuevo. Al cambiar la modalidad podrás revisar y confirmar el recálculo histórico.</p>
    <p class="help" id="fee-mode-help"></p>
    <label>Consultar comisiones <select id="fee-report-filter"><option value="all">Todas</option><option value="invoice">Sobre facturado</option><option value="payment">Sobre cobrado</option></select></label>
    <p class="help">Este filtro solo consulta comisiones ya registradas; no cambia la modalidad de la empresa ni recalcula movimientos.</p>
    <div class="form-grid">${field('Desde','fee-from',date().slice(0,8)+'01','date')}${field('Hasta','fee-through',date(),'date')}</div>
    <div class="actions"><button type="button" id="fee-all-dates">Todas las fechas</button><button type="button" class="primary" id="fee-pdf">PDF de comisiones</button></div><div id="fee-results" aria-live="polite"></div></section>`);
  const mode = $('#fee-mode'), filter=$('#fee-report-filter'), pdf=$('#fee-pdf'), reportKey=KEY;
  let currentReport=null;
  mode.value = db.commissionMode || '';
  mode.disabled = storageBlocked;
  $('#fee-mode-help').textContent='Sobre facturado: fecha de emisión. Sobre cobrado: fecha de recepción del pago. El cambio de una modalidad ya elegida requiere confirmación y respaldo, y recalcula el histórico sin duplicar comisiones.';
  mode.onchange = () => {
    const selected=mode.value;
    mode.value=db.commissionMode||'';
    if(storageBlocked||!['invoice','payment'].includes(selected)||selected===db.commissionMode)return;
    // Initial setup retains the existing manual-assignment workflow.
    if(!db.commissionMode&&!commissionModeLocked(db)){
      if(commit(next=>{next.commissionMode=selected;}))mode.value=selected;
      refresh();
    } else previewCommissionMode(selected);
  };
  function refresh() {
    const from = $('#fee-from').value, through = $('#fee-through').value;
    const target = $('#fee-results');
    currentReport=null;pdf.disabled=true;
    if (storageBlocked) {target.textContent='No se pudieron leer los datos de esta empresa.';return;}
    if (from && through && from > through) {
      target.textContent = 'La fecha desde debe ser anterior o igual a la fecha hasta.';
      return;
    }
    const selected=filter.value;
    const matches=r=>selected==='all'||r.movement.commission.mode===selected;
    const rows = periodCommissionRows(db,from,through).filter(matches);
    const body = rows.map(({movement:m,reference,fee}) => `<tr><td>${prettyDate(m.date)}</td><td>${esc(reference)}</td><td>${esc(client(m.clientId)?.name || m.receipt?.clientName || '')}</td><td>${money(m.amount)}</td><td>${m.commission.rate}%</td><td>${money(fee)}</td></tr>`).join('');
    const invoiceFees=round(rows.filter(r=>r.movement.commission.mode==='invoice').reduce((sum,r)=>sum+r.fee,0));
    const paymentFees=round(rows.filter(r=>r.movement.commission.mode==='payment').reduce((sum,r)=>sum+r.fee,0));
    const pending=selected==='all'||selected===db.commissionMode?pendingCommissionRows(db,from,through):[];
    const eligible=pending.filter(r=>r.rate!==undefined);
    const unconfigured=pending.length;
    currentReport=commissionPeriodReport(rows,from,through,unconfigured,invoiceFees,paymentFees,selected);pdf.disabled=false;
    const allRows=periodCommissionRows(db,'','').filter(matches);
    const outside=allRows.length-rows.length;
    const modeSet=['invoice','payment'].includes(db.commissionMode);
    const pendingBody=pending.map(r=>`<tr><td>${prettyDate(r.movement.date)}</td><td>${esc(r.reference)}</td><td>${esc(r.customer?.name||'')}</td><td>${money(r.movement.amount)}</td><td>${r.rate===undefined?'Sin definir':esc(r.rate)+' %'}</td><td>${r.fee===undefined?'—':money(r.fee)}</td><td>${r.rate===undefined?`<button type="button" data-edit-client="${esc(r.movement.clientId)}">Editar cliente</button>`:`<button type="button" data-assign-fee="${esc(r.movement.id)}">Asignar comisión</button>`}</td></tr>`).join('');
    target.innerHTML = `<div class="cards">${selected!=='payment'?`<div class="card"><small>Comisión sobre facturado</small><div class="value">${money(invoiceFees)}</div></div>`: ''}${selected!=='invoice'?`<div class="card"><small>Comisión sobre cobrado</small><div class="value">${money(paymentFees)}</div></div>`: ''}<div class="card accent"><small>Total del período</small><div class="value">${money(round(invoiceFees+paymentFees))}</div></div></div>`
      + table(['Fecha','Movimiento','Cliente','Base','Tasa','Comisión'],body,selected==='all'?'Sin comisiones en este período.':'Sin comisiones registradas '+(selected==='invoice'?'sobre facturado':'sobre cobrado')+' en este período.')
      + (!modeSet?'<p class="notice">Elegí primero la modalidad de esta empresa para calcular las comisiones.</p>':'')
      + (outside>0?`<p class="help">Hay ${outside} comisión(es) fuera del período. Tocá «Todas las fechas» para verlas.</p>`:'')
      + (unconfigured ? `<section class="panel"><h3>Movimientos sin comisión asignada</h3><p class="help">${unconfigured} movimiento(s) del período sin condiciones de comisión guardadas. No se suman hasta confirmarlos. Se muestra la tasa actual y la comisión estimada de cada cliente.</p>
        ${eligible.length?`<button type="button" class="primary" id="assign-all-fees">Revisar ${eligible.length} pendiente(s) con tasa</button>`:''}
        ${table(['Fecha','Movimiento','Cliente','Base','Tasa actual','Estimación','Acción'],pendingBody)}</section>` : '');
    target.querySelectorAll('[data-assign-fee]').forEach(b=>b.onclick=()=>assignPendingCommission(from,through,b.dataset.assignFee));
    const assignAll=$('#assign-all-fees',target);
    if(assignAll) assignAll.onclick=()=>assignPendingCommission(from,through);

  }
  pdf.onclick=async()=>{
    if(!currentReport||KEY!==reportKey)return;
    const report=currentReport;pdf.disabled=true;pdf.textContent='Preparando…';
    try{
      const JsPDF=await loadPdfLibrary();
      if(!pdf.isConnected||KEY!==reportKey||currentReport!==report)return;
      const doc=buildCommissionPeriodPdf(report,JsPDF);
      const safe=report.company.replace(/[^a-zA-Z0-9_-]/g,'-').slice(0,80);
      presentPdf(doc,safe+'-comisiones-'+(report.filter==='invoice'?'facturado-':report.filter==='payment'?'cobrado-':'')+(report.from||'inicio')+'-'+(report.through||'todas')+'.pdf','Liquidación de comisiones');
    }catch(error){alert('No se pudo generar el PDF de comisiones. '+error.message);}
    finally{if(pdf.isConnected){pdf.textContent='PDF de comisiones';pdf.disabled=!currentReport;}}
  };
  $('#fee-all-dates').onclick=()=>{ $('#fee-from').value=''; $('#fee-through').value=''; refresh(); };
  $('#fee-from').oninput = $('#fee-through').oninput = filter.onchange = refresh;
  refresh();
}


// Update only current customer rates. Existing invoices, payments and other
// companies are not modified by this operation.
function bulkCommissionPlan(customers, rate, scope) {
  if (!isCommissionRate(rate) || !['all','missing'].includes(scope)) throw Error('Porcentaje o alcance inválido.');
  const value=round(rate);
  const eligible=customers.filter(c=>scope==='all'||c.commissionRate===undefined);
  const changing=eligible.filter(c=>c.commissionRate!==value);
  const added=changing.filter(c=>c.commissionRate===undefined).length;
  return {value,eligible:eligible.length,changing:changing.length,added,replaced:changing.length-added,ids:new Set(changing.map(c=>c.id))};
}

function parseBulkCommissionRate(value) {
  const raw=String(value??'').trim().replace(/\s*%$/,'').trim();
  if(!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(raw)) return NaN;
  const rate=Number(raw.replace(',','.'));
  return isCommissionRate(rate)?rate:NaN;
}
function bulkCommissionForm(initialRate='',initialScope='all') {
  if(storageBlocked) return alert('El almacenamiento está bloqueado. Restaurá un respaldo válido antes de modificar clientes.');
  if(!db.clients.length) return toast('La empresa activa no tiene clientes.');
  const owner=companyId,key=KEY;
  const ownerName=companyNames[owner];
  let original;
  try {
    original=localStorage.getItem(key);
    const stored=JSON.parse(original);
    if(!stored) throw Error();
    stored.invoices??=[];
    if(JSON.stringify(stored)!==JSON.stringify(db)) throw Error();
  } catch {
    return alert('Los datos de esta empresa cambiaron en otra ventana. Actualizá la app antes de modificar los clientes.');
  }
  const before=JSON.stringify(db);
  const total=db.clients.length;
  modal('Comisión masiva',`<form id="bulk-fee-form" novalidate><p>Empresa: <strong>${esc(ownerName)}</strong> · ${total} cliente(s).</p>
    ${field('Porcentaje de comisión (%)','bulk-fee-rate',initialRate,'text','inputmode="decimal" autocomplete="off" maxlength="8" placeholder="Ej.: 5 o 7,5"')}
    <div class="field"><label for="bulk-fee-scope">Aplicar a</label><select id="bulk-fee-scope"><option value="all">Todos los clientes de esta empresa</option><option value="missing">Solo clientes sin comisión definida</option></select></div>
    <p class="help">Solo cambia la tasa de la ficha para movimientos futuros. No cambia descuentos, saldos, facturas, pagos ni las demás empresas.</p>
    <p id="bulk-fee-feedback" class="notice" role="status" aria-live="polite" hidden></p>
    <div class="form-actions"><button type="button" id="bulk-fee-cancel">Cancelar</button><button type="button" id="bulk-fee-review" class="primary">Revisar cambios</button></div></form>`);
  $('#bulk-fee-scope').value=initialScope;
  $('#bulk-fee-cancel').onclick=close;
  const current=()=>{
    try { return companyId===owner&&KEY===key&&!storageBlocked&&JSON.stringify(db)===before&&localStorage.getItem(key)===original; }
    catch { return false; }
  };
  const feedback=message=>{
    const target=$('#bulk-fee-feedback');
    if(target){ target.hidden=false;target.textContent=message;target.scrollIntoView?.({block:'nearest'}); }
  };
  const showPreview=()=>{
    if(!current()) return feedback('Los datos o la empresa activa cambiaron. Cerrá y volvé a abrir Comisión masiva.');
    const raw=$('#bulk-fee-rate').value.trim();
    const rate=parseBulkCommissionRate(raw),scope=$('#bulk-fee-scope').value;
    if(!isCommissionRate(rate)) {
      feedback('Ingresá un porcentaje válido entre 0 y 100, por ejemplo 5 o 7,5.');
      $('#bulk-fee-rate').focus();return;
    }
    const plan=bulkCommissionPlan(db.clients,rate,scope);
    if(!plan.changing) {
      return feedback(scope==='all'?`Todos los ${total} clientes ya tienen ${plan.value} %. No hace falta guardar de nuevo.`:'No hay clientes sin porcentaje definido.');
    }
    modal('Confirmar comisión masiva',`<p>En <strong>${esc(ownerName)}</strong> se aplicará <strong>${esc(plan.value)} %</strong> a ${plan.changing} cliente(s).</p>
      <p>Sin porcentaje previo: ${plan.added} · Porcentaje a reemplazar: ${plan.replaced} · Sin cambios: ${total-plan.changing}.</p>
      <p class="notice">Se mantiene el porcentaje que ya quedó guardado en cada factura o cobranza anterior. Las otras empresas no se modifican.</p>
      <p id="bulk-fee-confirm-feedback" class="notice" role="alert" hidden></p>
      <div class="form-actions"><button type="button" id="bulk-fee-back">Volver</button><button type="button" id="bulk-fee-confirm" class="primary">Confirmar ${esc(plan.value)} % en ${esc(ownerName)}</button></div>`);
    $('#bulk-fee-back').onclick=()=>bulkCommissionForm(raw,scope);
    $('#bulk-fee-confirm').onclick=()=>{
      const error=message=>{const target=$('#bulk-fee-confirm-feedback');target.hidden=false;target.textContent=message;};
      if(!current()) return error('Los datos o la empresa activa cambiaron. Volvé a abrir la carga masiva.');
      if(commit(next=>{
        for(const c of next.clients) if(plan.ids.has(c.id)) c.commissionRate=plan.value;
      })){
        close();render();toast(`${plan.changing} cliente(s) de ${ownerName}: comisión ${plan.value} % guardada.`);
      } else error('No se guardaron cambios. Revisá si hay espacio disponible o si el almacenamiento está bloqueado.');
    };
  };
  // Do not depend on a native submit event or localized number-field validation.
  $('#bulk-fee-review').onclick=showPreview;
  $('#bulk-fee-form').onsubmit=e=>{e.preventDefault();showPreview();};
  $('#bulk-fee-rate').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();showPreview();}};
  $('#bulk-fee-rate').oninput=()=>{$('#bulk-fee-feedback').hidden=true;};
  $('#bulk-fee-scope').onchange=()=>{$('#bulk-fee-feedback').hidden=true;};
  $('#bulk-fee-rate').focus();
}
