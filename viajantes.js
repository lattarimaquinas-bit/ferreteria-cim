'use strict';

// Stable per-company IDs survive renaming and reassignment. Historical
// documents without an ID remain unassigned, never inferred from today's client.
function salesReps(data=db) { return data.salesReps||[]; }
function salesRep(id,data=db) { return salesReps(data).find(v=>v.id===id); }
function salesRepName(id,data=db) { return salesRep(id,data)?.name||'Sin asignar'; }
function salesRepOptions(current='',data=db,includeInactive=false) {
  return salesReps(data).filter(v=>includeInactive||v.active||v.id===current)
    .slice().sort((a,b)=>a.name.localeCompare(b.name,'es'))
    .map(v=>`<option value="${esc(v.id)}" ${v.id===current?'selected':''}>${esc(v.name)}${v.active?'':' (inactivo)'}</option>`).join('');
}
function salesRepPolicy(data=db) { return data.salesRepCollectionPolicy==='current'?'current':'origin'; }
function validateSalesReps(data) {
  if(data.salesRepCollectionPolicy!==undefined&&!['origin','current'].includes(data.salesRepCollectionPolicy)) return false;
  if(data.salesReps!==undefined&&!Array.isArray(data.salesReps))return false;
  const ids=new Set(), names=new Set();
  for(const v of data.salesReps||[]){
    if(!v||typeof v.id!=='string'||!v.id||ids.has(v.id)||typeof v.name!=='string'||
        !v.name.trim()||v.name!==v.name.trim()||v.name.length>120||typeof v.active!=='boolean')return false;
    const name=v.name.normalize('NFKC').toLocaleLowerCase('es');
    if(names.has(name))return false;
    ids.add(v.id);names.add(name);
  }
  const validId=id=>id===undefined||ids.has(id);
  for(const m of [...data.clients,...data.orders,...(data.invoices||[]),...data.payments]){
    if(!validId(m.salesRepId))return false;
  }
  for(const p of data.payments){
    if(p.salesRepPolicy===undefined&&p.salesRepAllocations===undefined)continue;
    if(!['origin','current'].includes(p.salesRepPolicy)||!Array.isArray(p.salesRepAllocations)||!p.salesRepAllocations.length)return false;
    const seen=new Set();let cents=0;
    for(const a of p.salesRepAllocations){
      if(!a||!(a.salesRepId===null||ids.has(a.salesRepId))||seen.has(a.salesRepId)||
        !Number.isFinite(a.amount)||a.amount<=0||Math.abs(round(a.amount)-a.amount)>.001)return false;
      seen.add(a.salesRepId);cents+=Math.round(a.amount*100);
    }
    if(cents!==Math.round(p.amount*100))return false;
    if(p.salesRepPolicy==='current'&&(p.salesRepAllocations.length!==1||p.salesRepAllocations[0].salesRepId!==(p.salesRepId||null)))return false;
  }
  return true;
}
function allocateSalesRepPayment(data,payment,policy,currentRepId=null) {
  if(policy==='current')return [{salesRepId:currentRepId||null,amount:payment.amount}];
  const invoices=new Map((data.invoices||[]).map(i=>[i.id,i.salesRepId||null]));
  const groups=new Map();let remaining=Math.round(payment.amount*100);
  const add=(id,cents)=>{if(cents>0)groups.set(id,(groups.get(id)||0)+cents);};
  for(const a of payment.receipt?.applications||[]){
    const cents=Math.min(remaining,Math.round(a.amount*100));
    if(cents<=0)continue;
    // Opening balances and unapplied advances have no identified original sale.
    add(a.type==='invoice'?(invoices.get(a.invoiceId)||null):null,cents);remaining-=cents;
  }
  add(null,remaining);
  return [...groups].map(([salesRepId,cents])=>({salesRepId,amount:cents/100}));
}
function snapshotSalesRepPayment(data,payment) {
  if(!salesReps(data).length)return payment;
  const policy=salesRepPolicy(data), customer=data.clients.find(c=>c.id===payment.clientId);
  payment.salesRepPolicy=policy;
  if(policy==='current'&&customer?.salesRepId)payment.salesRepId=customer.salesRepId;
  payment.salesRepAllocations=allocateSalesRepPayment(data,payment,policy,payment.salesRepId);
  return payment;
}
function refreshSalesRepPayment(data,record,previous) {
  // Keep legacy payments as unknown. Explicit edit recalculates applications,
  // but uses the original saved policy and never the client's current seller.
  if(previous&&record.amount===previous.amount)return record;
  if(record.salesRepPolicy)record.salesRepAllocations=allocateSalesRepPayment(data,record,record.salesRepPolicy,record.salesRepId);
  return record;
}
function paymentRepParts(payment) {
  return payment.salesRepAllocations||[{salesRepId:null,amount:payment.amount}];
}
function splitSalesRepCommission(row) {
  const m=row.movement, parts=m.commission.mode==='payment'?paymentRepParts(m):[{salesRepId:m.salesRepId||null,amount:m.amount}];
  const totalCents=Math.round(m.amount*100),feeCents=Math.round(row.fee*100);
  let cumulative=0,allocated=0;
  return parts.map((part,index)=>{
    cumulative+=Math.round(part.amount*100);
    const target=index===parts.length-1?feeCents:Math.round(feeCents*cumulative/totalCents);
    const fee=(target-allocated)/100;allocated=target;
    return {...row,salesRepId:part.salesRepId,movement:{...m,amount:part.amount},fee};
  });
}
function repMatches(id,selected) { return selected==='all'||(selected==='unassigned'?!id:id===selected); }
function salesRepReportRows(data,kind,selected,from,through,mode='all') {
  const within=m=>(!from||m.date>=from)&&(!through||m.date<=through);
  let rows=[];
  if(kind==='commissions'){
    return periodCommissionRows(data,from,through).filter(r=>mode==='all'||r.movement.commission.mode===mode)
      .flatMap(splitSalesRepCommission).filter(r=>repMatches(r.salesRepId,selected));
  }
  if(kind==='orders')rows=data.orders.filter(within).map(m=>({movement:m,salesRepId:m.salesRepId||null,reference:'Pedido #'+m.number,amount:m.total,detail:m.status}));
  if(kind==='invoices')rows=(data.invoices||[]).filter(within).map(m=>({movement:m,salesRepId:m.salesRepId||null,reference:'Factura '+m.number,amount:m.amount,detail:'Vence '+prettyDate(m.due)}));
  if(kind==='payments')rows=data.payments.filter(m=>!m.voidedAt&&within(m)).flatMap(m=>paymentRepParts(m).map(part=>({movement:m,salesRepId:part.salesRepId,reference:'Cobranza '+(m.receipt?.number||''),amount:part.amount,detail:'Importe atribuido'})));
  return rows.filter(r=>repMatches(r.salesRepId,selected)).sort((a,b)=>a.movement.date.localeCompare(b.movement.date));
}
function editSalesRep(id) {
  if(storageBlocked)return alert('El almacenamiento está bloqueado.');
  const original=salesRep(id), owner=companyId,key=KEY,before=JSON.stringify(db),raw=localStorage.getItem(key);
  modal(original?'Editar viajante':'Nuevo viajante',`<form id="rep-form">${field('Nombre del viajante','rep-name',original?.name||'','text','required maxlength="120"')}<label><input type="checkbox" id="rep-active" ${!original||original.active?'checked':''}> Activo</label><p class="help">Desactivar conserva el historial y las asignaciones actuales; no permite nuevas asignaciones a ese viajante. No se eliminan históricos.</p><div class="form-actions"><button type="button" id="rep-cancel">Cancelar</button><button class="primary">Guardar viajante</button></div></form>`);
  $('#rep-cancel').onclick=close;
  $('#rep-form').onsubmit=e=>{
    e.preventDefault();
    const name=$('#rep-name').value.trim();
    if(!name||name.length>120)return alert('Ingresá un nombre de hasta 120 caracteres.');
    if(salesReps().some(v=>v.id!==id&&v.name.normalize('NFKC').toLocaleLowerCase('es')===name.normalize('NFKC').toLocaleLowerCase('es')))return alert('Ya existe un viajante con ese nombre.');
    if(owner!==companyId||KEY!==key||JSON.stringify(db)!==before||localStorage.getItem(key)!==raw)return alert('Los datos cambiaron. Volvé a abrir la ficha.');
    const record={id:original?.id||uid(),name,active:$('#rep-active').checked};
    const next=structuredClone(db);const list=next.salesReps??=[];
    const index=list.findIndex(v=>v.id===record.id);if(index<0)list.push(record);else list[index]=record;
    validateBackup(next);
    if(persist(next)){close();render();toast('Viajante guardado.');}
  };
}
function bulkSalesRepForm() {
  if(storageBlocked)return alert('El almacenamiento está bloqueado.');
  const owner=companyId,key=KEY,before=JSON.stringify(db),raw=localStorage.getItem(key),selected=new Set();
  modal('Asignar viajante a clientes',`<div class="field"><label for="rep-bulk-target">Nuevo viajante</label><select id="rep-bulk-target"><option value="">Sin asignar</option>${salesRepOptions()}</select></div>
    <input id="rep-bulk-search" type="search" placeholder="Buscar cliente o zona" aria-label="Buscar cliente o zona">
    <div class="actions"><button type="button" id="rep-bulk-all">Seleccionar visibles</button><button type="button" id="rep-bulk-clear">Quitar selección</button></div>
    <p id="rep-bulk-count" aria-live="polite">0 clientes seleccionados</p><div id="rep-bulk-list" style="max-height:18rem;overflow:auto"></div>
    <p class="help">Solo cambia la ficha del cliente; los pedidos, facturas y cobros anteriores mantienen su viajante.</p>
    <div class="form-actions"><button type="button" id="rep-bulk-cancel">Cancelar</button><button type="button" class="primary" id="rep-bulk-apply">Asignar seleccionados</button></div>`);
  const visible=()=>db.clients.filter(c=>clientSearch(c).includes($('#rep-bulk-search').value.toLowerCase()));
  const count=()=>{$('#rep-bulk-count').textContent=selected.size+' clientes seleccionados';$('#rep-bulk-apply').disabled=!selected.size;};
  const draw=()=>{$('#rep-bulk-list').innerHTML=visible().map(c=>`<label style="display:block;padding:.45rem"><input type="checkbox" data-rep-customer="${esc(c.id)}" ${selected.has(c.id)?'checked':''}> ${esc(c.name)} · ${esc(salesRepName(c.salesRepId))}</label>`).join('');count();};
  $('#rep-bulk-list').onchange=e=>{const id=e.target.dataset.repCustomer;if(id){if(e.target.checked)selected.add(id);else selected.delete(id);count();}};
  $('#rep-bulk-search').oninput=draw;$('#rep-bulk-all').onclick=()=>{visible().forEach(c=>selected.add(c.id));draw();};$('#rep-bulk-clear').onclick=()=>{selected.clear();draw();};
  $('#rep-bulk-cancel').onclick=close;
  $('#rep-bulk-apply').onclick=()=>{
    const id=$('#rep-bulk-target').value;
    if(id&&!salesRep(id)?.active)return alert('Elegí un viajante activo.');
    if(owner!==companyId||KEY!==key||JSON.stringify(db)!==before||localStorage.getItem(key)!==raw)return alert('Los datos cambiaron. Volvé a abrir la asignación.');
    if(!selected.size||!window.confirm('¿Asignar '+selected.size+' cliente(s) a '+salesRepName(id)+'? El historial no cambia.'))return;
    const next=structuredClone(db);
    for(const c of next.clients)if(selected.has(c.id)){if(id)c.salesRepId=id;else delete c.salesRepId;}
    validateBackup(next);
    if(persist(next)){close();render();toast('Asignaciones guardadas.');}
  };
  draw();
}

function renderSalesReps(root) {
  const repList=salesReps(), key=KEY;
  root.innerHTML=`<section class="panel"><div class="toolbar"><h2>Equipo de viajantes</h2><button type="button" class="primary" id="rep-new">+ Nuevo viajante</button><button type="button" id="rep-bulk">Asignar clientes</button></div>
    <p class="help">Cada empresa tiene su equipo. Asigná un viajante en la ficha del cliente; los nuevos pedidos y facturas guardan su viajante. Las operaciones viejas sin asignación quedan como «Sin asignar».</p>
    ${table(['Viajante','Clientes actuales','Estado',''],repList.map(v=>`<tr><td>${esc(v.name)}</td><td>${db.clients.filter(c=>c.salesRepId===v.id).length}</td><td>${v.active?'Activo':'Inactivo'}</td><td><button type="button" data-rep-edit="${esc(v.id)}">Editar</button></td></tr>`).join(''),'Todavía no hay viajantes.')}`
    +`<div class="field"><label for="rep-policy">Atribuir nuevas cobranzas</label><select id="rep-policy"><option value="origin">Al viajante de la factura original</option><option value="current">Al viajante actual del cliente</option></select></div>
    <p class="help">La empresa elige la regla. Solo aplica a nuevos cobros; los registrados conservan su atribución. Con la regla original, si un pago cancela facturas de varios viajantes se divide por importe; saldo inicial, anticipos o facturas sin viajante quedan sin asignar.</p></section>`
    +`<section class="panel" style="margin-top:20px"><h2>Historial y liquidación por viajante</h2>
    <div class="form-grid"><div class="field"><label for="rep-report">Viajante</label><select id="rep-report"><option value="all">Todos</option><option value="unassigned">Sin asignar</option>${salesRepOptions('',db,true)}</select></div>
    <div class="field"><label for="rep-kind">Consultar</label><select id="rep-kind"><option value="commissions">Comisiones</option><option value="clients">Clientes actuales</option><option value="orders">Pedidos</option><option value="invoices">Facturas</option><option value="payments">Cobranzas</option></select></div></div>
    <div id="rep-report-period"><div class="form-grid">${field('Desde','rep-from',date().slice(0,8)+'01','date')}${field('Hasta','rep-through',date(),'date')}</div><button type="button" id="rep-all-dates">Todas las fechas</button></div>
    <div id="rep-mode-field" class="field"><label for="rep-mode">Tipo de comisión</label><select id="rep-mode"><option value="all">Todas</option><option value="invoice">Sobre facturado</option><option value="payment">Sobre cobrado</option></select></div>
    <div class="actions"><button type="button" class="primary" id="rep-pdf">PDF de liquidación</button></div><div id="rep-results" aria-live="polite"></div></section>`;
  const policy=$('#rep-policy'), pdf=$('#rep-pdf');let policyRaw;try{policyRaw=localStorage.getItem(key);}catch{}policy.value=salesRepPolicy();policy.disabled=storageBlocked;
  policy.onchange=()=>{
    const selected=policy.value;policy.value=salesRepPolicy();
    if(!['origin','current'].includes(selected)||selected===salesRepPolicy()||storageBlocked)return;
    if(!window.confirm('¿Cambiar la regla de atribución para los próximos cobros? Los anteriores no cambian.'))return;
    if(KEY!==key||localStorage.getItem(key)!==policyRaw)return alert('Los datos cambiaron. Volvé a abrir esta sección.');
    if(commit(n=>{n.salesRepCollectionPolicy=selected;})){policyRaw=localStorage.getItem(key);policy.value=selected;toast('Regla de la empresa guardada.');}
  };
  $('#rep-new').onclick=()=>editSalesRep();
  $('#rep-bulk').onclick=bulkSalesRepForm;
  root.querySelectorAll('[data-rep-edit]').forEach(b=>b.onclick=()=>editSalesRep(b.dataset.repEdit));
  let current=null;
  function draw(){
    const selected=$('#rep-report').value,kind=$('#rep-kind').value,from=$('#rep-from').value,through=$('#rep-through').value,mode=$('#rep-mode').value;
    const results=$('#rep-results'),isCommission=kind==='commissions';
    $('#rep-report-period').hidden=kind==='clients';$('#rep-mode-field').hidden=!isCommission;pdf.hidden=!isCommission;
    current=null;pdf.disabled=true;
    if(storageBlocked){results.textContent='No se pudieron leer los datos de esta empresa.';return;}
    if(kind==='clients'){
      const clients=db.clients.filter(c=>repMatches(c.salesRepId,selected));
      results.innerHTML=`<p><strong>${clients.length} cliente(s)</strong></p>`+table(['Cliente','Viajante','Zona'],clients.map(c=>`<tr><td>${clientButton(c)}</td><td>${esc(salesRepName(c.salesRepId))}</td><td>${esc(c.zone||'')}</td></tr>`).join(''),'Sin clientes.');
      return;
    }
    if(from&&through&&from>through){results.textContent='La fecha desde debe ser anterior o igual a la fecha hasta.';return;}
    const rows=salesRepReportRows(db,kind,selected,from,through,mode);
    if(isCommission){
      const inv=round(rows.filter(r=>r.movement.commission.mode==='invoice').reduce((n,r)=>n+r.fee,0)),pay=round(rows.filter(r=>r.movement.commission.mode==='payment').reduce((n,r)=>n+r.fee,0));
      const pending=selected==='all'&&(mode==='all'||mode===db.commissionMode)?pendingCommissionRows(db,from,through).length:0;
      current=commissionPeriodReport(rows,from,through,pending,inv,pay,mode);
      current.salesRepName=selected==='all'?'Todos los viajantes':selected==='unassigned'?'Sin asignar':salesRepName(selected);
      // Include the owner in the PDF's customer cell for combined reporting.
      if(selected==='all')current.rows.forEach((r,i)=>{r.customer+=' · '+salesRepName(rows[i].salesRepId);});
      const groups=new Map();
      for(const r of rows){const id=r.salesRepId;groups.set(id,round((groups.get(id)||0)+r.fee));}
      results.innerHTML=`<div class="cards"><div class="card"><small>Facturado</small><div class="value">${money(inv)}</div></div><div class="card"><small>Cobrado</small><div class="value">${money(pay)}</div></div><div class="card accent"><small>Total de comisiones</small><div class="value">${money(round(inv+pay))}</div></div></div>`
        + (selected==='all'?table(['Viajante','Comisión'],[...groups].map(([id,n])=>`<tr><td>${esc(salesRepName(id))}</td><td>${money(n)}</td></tr>`).join(''),'Sin comisiones asignadas.'):'')
        +table(['Fecha','Movimiento','Cliente','Viajante','Base','Tasa','Comisión'],rows.map(r=>`<tr><td>${prettyDate(r.movement.date)}</td><td>${esc(r.reference)}</td><td>${esc(client(r.movement.clientId)?.name||r.movement.receipt?.clientName||'')}</td><td>${esc(salesRepName(r.salesRepId))}</td><td>${money(r.movement.amount)}</td><td>${r.movement.commission.rate}%</td><td>${money(r.fee)}</td></tr>`).join(''),'Sin comisiones registradas para esta consulta.')
        +'<p class="help">Solo comisiones registradas. Los pagos divididos conservan el total exacto del recibo; no se suman comisiones de ambas modalidades.</p>';
      pdf.disabled=false;
    } else {
      results.innerHTML=`<div class="cards"><div class="card"><small>Registros</small><div class="value">${rows.length}</div></div><div class="card accent"><small>Total del período</small><div class="value">${money(round(rows.reduce((n,r)=>n+r.amount,0)))}</div></div></div>`
        +table(['Fecha','Movimiento','Cliente','Viajante','Importe','Detalle'],rows.map(r=>`<tr><td>${prettyDate(r.movement.date)}</td><td>${esc(r.reference)}</td><td>${esc(client(r.movement.clientId)?.name||r.movement.receipt?.clientName||'')}</td><td>${esc(salesRepName(r.salesRepId))}</td><td>${money(r.amount)}</td><td>${esc(r.detail)}</td></tr>`).join(''),'Sin operaciones para esta consulta.');
    }
  }
  for(const id of ['rep-report','rep-kind','rep-mode'])$( '#'+id).onchange=draw;
  $('#rep-from').oninput=$('#rep-through').oninput=draw;
  $('#rep-all-dates').onclick=()=>{$('#rep-from').value='';$('#rep-through').value='';draw();};
  pdf.onclick=async()=>{
    if(!current||KEY!==key)return;const report=current;pdf.disabled=true;pdf.textContent='Preparando…';
    try{
      const JsPDF=await loadPdfLibrary();
      if(!pdf.isConnected||KEY!==key||report!==current)return;
      const safe=(report.company+'-'+report.salesRepName).replace(/[^a-zA-Z0-9_-]/g,'-').slice(0,100);
      presentPdf(buildCommissionPeriodPdf(report,JsPDF),safe+'-comisiones-'+(report.from||'inicio')+'-'+(report.through||'todas')+'.pdf','Liquidación por viajante');
    }catch(error){alert('No se pudo generar el PDF. '+error.message);}
    finally{if(pdf.isConnected){pdf.textContent='PDF de liquidación';pdf.disabled=!current;}}
  };
  draw();
}
