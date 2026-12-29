'use strict';
let companyId = '1';
const COMPANY_LOGOS = {
  '1': 'logos/bonfigli-oscuro.png',
  '2': 'logos/dimafer-oscuro.png',
};
const RECEIPT_ISSUERS = {
  '1': ['Lattari Antonio Osvaldo','CUIT 20-16690464-2','Iguazú 450, Rosario','lattari.maquinas@gmail.com','341-3293217'],
};
let companyNames = {'1':'Bonfigli','2':'Dimafe','3':'Cabos Castelli'};
const BACKUP_COMPANIES = {
  '1': {id:'bonfigli', name:'Bonfigli'},
  '2': {id:'dimafe', name:'Dimafe'},
  '3': {id:'cabos-castelli', name:'Cabos Castelli'},
};
const BACKUP_VERSION = 1;
const CRM_VERSION = '71';
const BACKUP_COLLECTIONS = {
  clients:'Clientes', products:'Productos', orders:'Pedidos', invoices:'Facturas',
  payments:'Pagos', commissionSales:'Ventas de comisiones',
};
const BUILT_IN_COMPANY_IDS = Object.keys(BACKUP_COMPANIES);
const LOCAL_COMPANIES_KEY = 'ferreteria-local-companies-v1';
const isLocalCompanyId = id => typeof id==='string' && /^local-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
const validCompanyName = name => typeof name==='string' && name===name.trim() && name.length>0 && name.length<=80 && !/[\x00-\x1f\x7f]/.test(name);
const companyNameKey = name => name.normalize('NFKC').toLocaleLowerCase('es').trim().replace(/\s+/g,' ');
const companyStorageKey = id => id==='1'?'ferreteria-crm-v1':`ferreteria-crm-v1-company-${id}`;
function readLocalCompanies() {
  const entries = JSON.parse(localStorage.getItem(LOCAL_COMPANIES_KEY) ?? '{}');
  if (!entries || typeof entries!=='object' || Array.isArray(entries) ||
      Object.entries(entries).some(([id,name])=>!isLocalCompanyId(id)||!validCompanyName(name))) throw Error('No se pudo leer la lista local de empresas.');
  return entries;
}
function installLocalCompanies(entries) {
  for(const [id,name] of Object.entries(entries)) {
    if(!Object.hasOwn(BACKUP_COMPANIES,id)) BACKUP_COMPANIES[id]={id,name};
    BACKUP_COMPANIES[id].name=name;
    companyNames[id]=name;
  }
}
function readCompanyPrefs() {return JSON.parse(localStorage.getItem('ferreteria-companies') || 'null');}
try { installLocalCompanies(readLocalCompanies()); } catch {}
try {
  const prefs=readCompanyPrefs();
  if (prefs && Object.hasOwn(BACKUP_COMPANIES,prefs.active)) companyId=prefs.active;
  for(const id of BUILT_IN_COMPANY_IDS)if(validCompanyName(prefs?.names?.[id]))companyNames[id]=prefs.names[id];
} catch {}
let KEY = companyStorageKey(companyId);
const $ = (s, root = document) => root.querySelector(s);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = value => new Intl.NumberFormat('es-AR', {style:'currency',currency:'ARS'}).format(value);
const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const date = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const prettyDate = d => new Date(`${d}T12:00:00`).toLocaleDateString('es-AR');
const DAY_MS = 86400000;
const LAST_INVOICE_DAY = '9999-12-31';
const MAX_PAYMENT_TERM_DAYS = (Date.parse(LAST_INVOICE_DAY)-Date.parse('0001-01-01'))/DAY_MS;
function validPaymentTerm(days) {
  return Number.isInteger(days) && days>=0 && days<=MAX_PAYMENT_TERM_DAYS;
}
function invoiceDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value<'0001-01-01') return NaN;
  const day=Date.parse(value);
  return Number.isFinite(day) && new Date(day).toISOString().slice(0,10)===value ? day : NaN;
}
function suggestedInvoiceDue(issued,days) {
  const due=invoiceDay(issued)+days*DAY_MS;
  return Number.isFinite(due) && due<=Date.parse(LAST_INVOICE_DAY) ? new Date(due).toISOString().slice(0,10) : '';
}
function paymentTermLabel(days) {
  return days===undefined ? 'Sin definir' : days===0 ? 'Contado' : `${days} ${days===1?'día':'días'}`;
}
let db = {clients:[],products:[],orders:[],payments:[],invoices:[]};
let view = 'panel';
let storageBlocked = false;
const PAYMENT_METHODS=['Efectivo','Transferencia','eCheq','Cheque','Retención','Otro'];
function loadCompany() {
  db={clients:[],products:[],orders:[],payments:[],invoices:[]};storageBlocked=false;$('#storage-warning').hidden=true;
  try { const raw = localStorage.getItem(KEY); if (raw) { const data = JSON.parse(raw); validateBackup(data); data.invoices ??= []; db = data; } else if (window.INITIAL_CATALOGS?.[companyId]) { db.products=structuredClone(window.INITIAL_CATALOGS[companyId].products); localStorage.setItem(KEY,JSON.stringify(db)); } }
  catch { storageBlocked = true; $('#storage-warning').hidden = false; $('#storage-warning').textContent = 'No se pudieron leer los datos de esta empresa. Para protegerlos, no se sobrescribirá el almacenamiento. Restaurá un respaldo válido desde Datos.'; }
  const logo = $('#company-logo');
  const logoSrc = COMPANY_LOGOS[companyId];
  logo.hidden = !logoSrc;
  if (logoSrc) logo.src = logoSrc;
  else logo.removeAttribute?.('src');
  const select=$('#company-select');
  select.innerHTML=Object.entries(companyNames).map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('');
  select.value=companyId;
  document.title=`${companyNames[companyId]} · CRM`;
}
function savePreferences(){try{localStorage.setItem('ferreteria-companies',JSON.stringify({active:companyId,names:companyNames}));return true;}catch{toast('No se pudieron guardar las preferencias de empresas.');return false;}}
loadCompany();
function companyNameInUse(name,entries,exceptId) {
  const prefs=readCompanyPrefs();
  const same=value=>typeof value==='string' && companyNameKey(value)===companyNameKey(name);
  return BUILT_IN_COMPANY_IDS.some(id=>id!==exceptId && (same(BACKUP_COMPANIES[id].name)||same(prefs?.names?.[id]??companyNames[id]))) ||
    Object.entries(entries).some(([id,label])=>id!==exceptId && same(label));
}
function switchCompany(id) {
  if(!Object.hasOwn(BACKUP_COMPANIES,id)) return;
  close();companyId=id;KEY=companyStorageKey(id);savePreferences();loadCompany();render();
  toast(`Empresa activa: ${companyNames[companyId]}`);
}
function registerLocalCompany(id,name,data) {
  if(!isLocalCompanyId(id)||!validCompanyName(name)) throw Error('Ingresá un nombre válido para la empresa.');
  const entries=readLocalCompanies(),key=companyStorageKey(id);
  if(Object.hasOwn(entries,id)||localStorage.getItem(key)!==null) throw Error('La empresa del respaldo ya existe. Seleccionala para restaurarla allí.');
  if(companyNameInUse(name,entries)) throw Error('Ya existe una empresa con ese nombre.');
  let raw;
  if(data!==undefined) {
    validateBackup(data);
    raw=JSON.stringify({...data,invoices:data.invoices??[]});
    localStorage.setItem(key,raw);
  }
  try { localStorage.setItem(LOCAL_COMPANIES_KEY,JSON.stringify({...entries,[id]:name})); }
  catch(error) {
    if(raw!==undefined && localStorage.getItem(key)===raw) localStorage.removeItem(key);
    throw error;
  }
  installLocalCompanies({...entries,[id]:name});
  switchCompany(id);
}
function newCompany() {
  modal('Nueva empresa',`<form id="new-company-form">
    ${field('Nombre de la empresa','new-company-name','','text','required maxlength="80"')}
    <p class="help">Empieza vacía y se guarda solo en este dispositivo. Las demás empresas no cambian.</p>
    <div class="form-actions"><button type="button" id="cancel-new-company">Cancelar</button><button class="primary">Crear empresa</button></div></form>`);
  $('#cancel-new-company').onclick=close;
  $('#new-company-form').onsubmit=e=>{
    e.preventDefault();
    try { registerLocalCompany(`local-${crypto.randomUUID()}`,$('#new-company-name').value.trim()); }
    catch(error) { alert(`No se pudo crear la empresa. ${error.message}`); }
  };
}
function renameCompany() {
  const id=companyId, before=companyNames[id];
  modal('Nombre de la empresa',`<form id="company-form">${field('Nombre','company-name',before,'text','required maxlength="80"')}<div class="form-actions"><button class="primary">Guardar nombre</button></div></form>`);
  $('#company-form').onsubmit=e=>{
    e.preventDefault();if(id!==companyId)return;
    const name=$('#company-name').value.trim();
    try {
      if(!validCompanyName(name)) throw Error('Ingresá un nombre válido.');
      const entries=readLocalCompanies();
      if(companyNameInUse(name,entries,id)) throw Error('Ya existe una empresa con ese nombre.');
      if(isLocalCompanyId(id)) {
        if(!Object.hasOwn(entries,id)) throw Error('No se encontró la empresa en este dispositivo.');
        const next={...entries,[id]:name};
        localStorage.setItem(LOCAL_COMPANIES_KEY,JSON.stringify(next));installLocalCompanies(next);
      } else {
        companyNames[id]=name;
        if(!savePreferences()){companyNames[id]=before;return;}
      }
      close();loadCompany();render();
    } catch(error) { alert(error.message); }
  };
}
function persist(next = db) {
  if (storageBlocked) { alert('El almacenamiento está bloqueado para proteger los datos anteriores. Restaurá un respaldo válido.'); return false; }
  try { localStorage.setItem(KEY, JSON.stringify(next)); db = next; return true; }
  catch { alert('No se pudo guardar. Puede faltar espacio o estar bloqueado el almacenamiento del navegador.'); return false; }
}
function commit(change) { const next = structuredClone(db); change(next); return persist(next); }
function toast(text) { $('#toast').textContent = text; $('#toast').hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => $('#toast').hidden = true, 3500); }
function modal(title, html) { $('#modal-title').textContent = `${companyNames[companyId]} · ${title}`; $('#modal-body').innerHTML = html; if (!$('#modal').open) $('#modal').showModal(); }
function close() { $('#modal').close(); }
function client(id) { return db.clients.find(c => c.id === id); }
function activePayments(id, excludeId, beforeId) {
  let list=db.payments.filter(p=>p.clientId===id&&!p.voidedAt&&p.id!==excludeId);
  // Al corregir un pago viejo hay que mirar sólo los pagos que ya existían
  // cuando se cargó: los posteriores no pueden cambiar lo que ese pago cubrió.
  if(beforeId){const index=db.payments.findIndex(p=>p.id===beforeId);if(index>=0)list=list.filter(p=>db.payments.indexOf(p)<index);}
  return list;
}
function paymentDetail(p) {return [p.note,...(p.receipt?.tenders||[]).map(t=>`${t.method}${t.reference?` ${t.reference}`:''}${t.bank?` · ${t.bank}`:''}${t.due?` · vence ${prettyDate(t.due)}`:''}: ${money(t.amount)}`)].filter(Boolean).join(' / ');}
function cuitDigits(value) { return String(value??'').replace(/[\s-]/g,''); }
function validCuit(value) { return value===''||/^\d{11}$/.test(value); }
function validEmail(value) { return value===''||(value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)); }
function formatCuit(value) {const digits=cuitDigits(value);return /^\d{11}$/.test(digits)?`${digits.slice(0,2)}-${digits.slice(2,10)}-${digits.slice(10)}`:digits;}
function clientSearch(c) {return `${c.name} ${c.phone} ${c.email||''} ${c.cuit||''} ${formatCuit(c.cuit)} ${c.zone||''}`.toLowerCase();}
function balance(id) { return round((client(id)?.opening || 0) + db.invoices.filter(i => i.clientId === id).reduce((s,i) => s+i.amount,0) - activePayments(id).reduce((s,p) => s+p.amount,0)); }
function daysOverdue(due,today=date()) {
  // Días calendario: UTC evita diferencias por horario de verano.
  return Math.round((Date.parse(`${today}T00:00:00Z`)-Date.parse(`${due}T00:00:00Z`))/DAY_MS);
}
function zoneDebts() {
  const zones=new Map();
  for(const c of db.clients){
    const debt=Math.max(0,balance(c.id));if(!debt)continue;
    const zone=(c.zone||'').trim(),key=zone.toLocaleLowerCase('es');
    const group=zones.get(key)||{zone:zone||'Sin zona',clients:0,total:0};
    group.clients++;group.total=round(group.total+debt);zones.set(key,group);
  }
  return [...zones.values()].sort((a,b)=>a.zone.localeCompare(b.zone,'es'));
}
function zoneDebtPanel() {
  return `<section class="panel" style="margin-top:20px;margin-bottom:20px"><h2>Deuda total por zona</h2><p class="help">Empresa activa · incluye saldo inicial, facturas y pagos. Los saldos a favor de otros clientes no descuentan deuda. Los clientes sin zona se agrupan en «Sin zona». No depende de los filtros de facturas.</p>${table(['Zona','Clientes con deuda','Total por cobrar'],zoneDebts().map(z=>`<tr><td>${esc(z.zone)}</td><td>${z.clients}</td><td>${money(z.total)}</td></tr>`).join(''),'No hay deuda pendiente.')}</section>`;
}
function invoiceRows(invoices,today=date()) {
  return invoices.map(i=>{
    const days=daysOverdue(i.due,today),late=i.pending>0&&days>0, dueToday=i.pending>0&&i.due===today;
    return `<tr class="${late?'invoice-overdue':''}"><td><button data-invoice="${esc(i.id)}">${esc(i.number)}</button>${i.commission ? `<br><small>Comisión ${i.commission.mode==="payment"?"prevista":"sobre factura"}: ${money(round(i.amount*i.commission.rate/100))}</small>` : ""}<br>${esc(client(i.clientId)?.name)}${i.salesRepId?`<br><small>Viajante: ${esc(salesRepName(i.salesRepId))}</small>`:''}</td><td>${money(i.amount)}</td><td>${money(i.pending)}</td><td>${prettyDate(i.date)}</td><td>${prettyDate(i.due)}</td><td>${i.pending===0?'—':`${days} día${Math.abs(days)===1?'':'s'}`}</td><td><span class="badge ${late?'overdue-alert':dueToday?'invoice-due-today':i.pending>0?'invoice-current':''}">${i.pending===0?'Pagada':late?'Vencida':dueToday?'Vence hoy':i.paid>0?'Pago parcial':'Pendiente'}</span></td></tr>`;
  }).join('');
}
const invoiceHeaders=['Factura / cliente','Importe','Pendiente','Emisión','Vencimiento','Días al vencimiento / atraso','Estado'];
function invoiceBalances(id, excludeId, beforeId, through) {
  // Pagos a cuenta: primero saldo inicial, luego facturas por fecha de emisión.
  // `excludeId` sirve al corregir un pago: hay que calcular cómo quedaban las
  // facturas SIN ese pago, para volver a aplicarlo con el importe corregido.
  let credit=round(activePayments(id, excludeId, beforeId).filter(p=>!through||p.date<=through).reduce((s,p)=>s+p.amount,0)-(client(id)?.opening||0));
  credit=Math.max(0,credit);
  return db.invoices.filter(i=>i.clientId===id&&(!through||i.date<=through)).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)).map(i=>{const paid=round(Math.min(credit,i.amount));credit=round(credit-paid);return {...i,paid,pending:round(i.amount-paid)};});
}
function paymentApplications(id,amount,excludeId,beforeId) {
  const applications=[];let remaining=amount;
  const payments=activePayments(id,excludeId,beforeId).reduce((sum,p)=>sum+p.amount,0);
  const openingPending=round(Math.max(0,(client(id)?.opening||0)-payments));
  const openingPaid=round(Math.min(remaining,openingPending));
  if(openingPaid>0){applications.push({type:'opening',number:'Saldo inicial',amount:openingPaid});remaining=round(remaining-openingPaid);}
  for(const invoice of invoiceBalances(id,excludeId,beforeId)){
    const applied=round(Math.min(remaining,invoice.pending));
    if(applied>0){applications.push({type:'invoice',invoiceId:invoice.id,number:invoice.number,amount:applied,invoiceAmount:invoice.amount,pendingAfter:round(invoice.pending-applied)});remaining=round(remaining-applied);}
    if(remaining<=0)break;
  }
  if(remaining>0)applications.push({type:'advance',number:'Pago a cuenta / saldo a favor',amount:remaining});
  return applications;
}
function field(label, name, value = '', type = 'text', extra = '') { return `<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}></div>`; }
function table(headers, rows, empty = 'Todavía no hay registros.') { return `<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}" class="empty">${empty}</td></tr>`}</tbody></table></div>`; }
function clientButton(c) { return `<div><button class="link" data-client="${esc(c.id)}">${esc(c.name)}</button>${c.cuit?`<br><small>CUIT ${esc(formatCuit(c.cuit))}</small>`:''}${c.zone?`<br><small>Zona: ${esc(c.zone)}</small>`:''}${c.email?`<br><small>${esc(c.email)}</small>`:''}<br><div class="actions"><button data-edit-client="${esc(c.id)}">Editar cliente</button><button data-statement="${esc(c.id)}">Estado de cuenta PDF</button><button data-history-client="${esc(c.id)}">Historial del cliente</button><button data-delete-client="${esc(c.id)}">Eliminar cliente</button></div></div>`; }
function paymentRows(payments) {return payments.map(p=>`<tr><td><div class="actions"><button class="primary" data-receipt="${esc(p.id)}">${p.voidedAt?'Recibo anulado':'Recibo PDF'}${p.receipt?` #${p.receipt.number}`:''}</button>${p.voidedAt?'<span class="badge pending">ANULADO · no afecta el saldo</span>':`<button data-edit-payment="${esc(p.id)}">Editar pago</button><button style="color:#a13f2c" data-void-payment="${esc(p.id)}">Borrar pago</button>`}</div>${paymentDetail(p)?`<small>${esc(paymentDetail(p))}</small>`:''}</td><td>${esc(p.receipt?.clientName||client(p.clientId)?.name)}</td><td>${prettyDate(p.date)}</td><td>${money(p.amount)}</td></tr>`).join('');}
function orderRows(orders) { return orders.map(o=>`<tr><td><div class="actions"><button data-order="${esc(o.id)}">Ver #${esc(o.number)}</button><button data-edit-order="${esc(o.id)}">Editar pedido</button><button type="button" style="color:#a13f2c" data-delete-order="${esc(o.id)}">Eliminar pedido</button><button class="primary" data-pdf="${esc(o.id)}">Descargar PDF</button></div></td><td>${esc(client(o.clientId)?.name || 'Cliente')}${o.salesRepId?`<br><small>Viajante: ${esc(salesRepName(o.salesRepId))}</small>`:''}</td><td>${prettyDate(o.date)}</td><td>${money(o.total)}</td><td><span class="badge ${o.status==='Pendiente'?'pending':''}">${esc(o.status)}</span></td></tr>`).join(''); }
function followupPanel(today = date()) {
  const rows = db.clients
    .filter(c => /^\d{4}-\d{2}-\d{2}$/.test(c.followup) && c.followup <= today)
    .sort((a, b) => a.followup.localeCompare(b.followup) || a.name.localeCompare(b.name, 'es'))
    .map(c => {
      const overdue = c.followup < today;
      return `<tr><td><button class="link" data-client="${esc(c.id)}">${esc(c.name)}</button></td><td>${prettyDate(c.followup)}</td><td><span class="badge ${overdue ? 'pending' : ''}">${overdue ? 'Vencido' : 'Hoy'}</span></td><td><button data-edit-client="${esc(c.id)}">Editar seguimiento</button></td></tr>`;
    }).join('');
  return `<section class="panel"><h2>Seguimiento de clientes</h2>${table(['Cliente', 'Fecha', 'Estado', ''], rows, 'No hay seguimientos para hoy ni vencidos.')}</section>`;
}
function render() {
  const titles = {comisiones:'Cheques y Comisiones',viajantes:'Viajantes',panel:'Resumen',clientes:'Clientes',productos:'Productos',pedidos:'Pedidos',cuentas:'Cuenta corriente',datos:'Importar y respaldar'};
  $('#title').textContent = titles[view];
  $('#today').textContent = `${companyNames[companyId]} · ${new Date().toLocaleDateString('es-AR',{day:'numeric',month:'long',year:'numeric'})}`;
  document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
  const root = $('#content');
  if (view === 'panel') {
    const owed = db.clients.reduce((s,c)=>s+Math.max(0,balance(c.id)),0);
    root.innerHTML = `${!db.clients.length?'<div class="intro"><div><h2>Bienvenido a tu ferretería</h2><p>Empezá cargando tus clientes y productos. El descuento de cada cliente se aplica solo.</p></div><button data-action="import">Importar desde Excel ↗</button></div>':''}<div class="cards"><div class="card"><small>CLIENTES</small><div class="value">${db.clients.length}</div><small>Con su descuento personalizado</small></div><div class="card"><small>PEDIDOS PENDIENTES</small><div class="value">${db.orders.filter(o=>o.status==='Pendiente').length}</div><small>Para preparar y entregar</small></div><div class="card accent"><small>TOTAL POR COBRAR</small><div class="value">${money(owed)}</div><small>Saldos de cuentas de clientes</small></div></div><div class="grid"><section class="panel"><div class="section-head"><h2>Últimos pedidos</h2><button class="link" data-action="orders">Ver todos →</button></div>${table(['Pedido','Cliente','Fecha','Total','Estado'],orderRows(db.orders.slice().reverse().slice(0,6)),'Tus pedidos van a aparecer acá.')}</section><section class="panel"><h2>Clientes con saldo pendiente</h2>${table(['Cliente','Saldo'],db.clients.filter(c=>balance(c.id)>0).sort((a,b)=>balance(b.id)-balance(a.id)).slice(0,6).map(c=>`<tr><td>${clientButton(c)}</td><td>${money(balance(c.id))}</td></tr>`).join(''),'No hay saldos pendientes.')}</section></div>`;
  }
  if (view === 'panel') {
    $('.cards', root).insertAdjacentHTML('afterend', followupPanel());
    root.insertAdjacentHTML('beforeend', zoneDebtPanel());
  }
  if (view === 'clientes') {
    root.innerHTML = `<section class="panel"><div class="toolbar"><input id="search" placeholder="Buscar nombre, teléfono, CUIT o zona…" aria-label="Buscar clientes"><button data-action="client">+ Nuevo cliente</button><button type="button" data-action="bulk-commission">Comisión masiva</button></div><div class="field"><label for="zone-filter">Zona</label><select id="zone-filter"><option value="">Todas las zonas</option>${[...new Set(db.clients.map(c=>c.zone||'').filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es')).map(zone=>`<option value="${esc(zone)}">${esc(zone)}</option>`).join('')}</select></div><div class="field"><label for="client-rep-filter">Viajante</label><select id="client-rep-filter"><option value="all">Todos</option><option value="unassigned">Sin asignar</option>${salesRepOptions('',db,true)}</select></div><div id="results"></div></section>`;
    if (companyId==='3' && !db.clients.length && !storageBlocked) {
      $('.toolbar',root).insertAdjacentHTML('beforeend','<button type="button" id="copy-dimafe-clients">Copiar clientes de Dimafe</button>');
      $('#copy-dimafe-clients').onclick=previewDimafeClientCopy;
    }
    const update = () => { const q = $('#search').value.toLowerCase(),zone=$('#zone-filter').value,rep=$('#client-rep-filter').value; const clients = db.clients.filter(c=>clientSearch(c).includes(q)&&(!zone||c.zone===zone)&&repMatches(c.salesRepId,rep)); $('#results').innerHTML = table(['Cliente','Teléfono','Viajante','Descuento','Comisión','Saldo',''],clients.map(c=>`<tr><td>${clientButton(c)}</td><td>${esc(c.phone || '—')}</td><td>${esc(salesRepName(c.salesRepId))}</td><td><span class="badge">${c.discount}%</span></td><td>${isCommissionRate(c.commissionRate)?esc(c.commissionRate)+' %':'Sin definir'}</td><td>${money(balance(c.id))}</td><td><button class="link" data-payment="${esc(c.id)}">Registrar pago</button></td></tr>`).join(''),'No hay clientes para mostrar. Podés agregar uno o importarlo desde Excel.'); }; $('#search').oninput = update;$('#zone-filter').onchange=$('#client-rep-filter').onchange=update; update();
  }
  if (view === 'productos') {
    root.innerHTML = `<section class="panel"><div class="toolbar"><input id="search" placeholder="Buscar por código o descripción…" aria-label="Buscar productos"><button data-action="product">+ Nuevo producto</button></div><div id="results"></div></section>`;
    const update = () => { const q = $('#search').value.toLowerCase(); $('#results').innerHTML = table(['Código','Descripción','Precio de lista',''],db.products.filter(p=>`${p.code} ${p.name}`.toLowerCase().includes(q)).map(p=>`<tr><td>${esc(p.code)}</td><td>${esc(p.name)}</td><td>${money(p.price)}</td><td><button class="link" data-product="${esc(p.id)}">Editar</button></td></tr>`).join(''),'Cargá tus productos a mano o importá tu lista de Excel.'); }; $('#search').oninput = update; update();
  }
  if (view === 'pedidos') root.innerHTML = `<section class="panel"><div class="section-head"><h2>Todos los pedidos</h2><button type="button" data-action="client-history" data-history-kind="orders">Historial del cliente</button></div>${table(['Pedido','Cliente','Fecha','Total','Estado'],orderRows(db.orders.slice().reverse()))}</section>`;
  if (view === 'cuentas') renderAccounts(root);
  if (view === 'comisiones') renderCommissions(root);
  if (view === 'viajantes') renderSalesReps(root);
  if (view === 'datos') renderData(root);
  const omitted=window.INITIAL_CATALOGS?.[companyId]?.omitted;
  if(view==='productos' && omitted?.length)root.insertAdjacentHTML('afterbegin',`<details class="notice"><summary>${omitted.length} producto(s) de la lista original sin precio, no cargados</summary><ul>${omitted.map(p=>`<li>${esc(p.code)} · ${esc(p.name)}</li>`).join('')}</ul></details>`);
}
function previewDimafeClientCopy() {
  if (companyId!=='3' || storageBlocked || db.clients.length) return;
  const destinationKey = companyStorageKey('3'), sourceKey = companyStorageKey('2');
  try {
    const sourceRaw = localStorage.getItem(sourceKey), destinationRaw = localStorage.getItem(destinationKey);
    if (!sourceRaw) return alert('No hay clientes de Dimafe en este dispositivo.');
    const source = JSON.parse(sourceRaw);
    validateBackup(source);
    if (!source.clients.length) return alert('No hay clientes de Dimafe para copiar en este dispositivo.');
    const destination = destinationRaw===null ? {clients:[],products:[],orders:[],payments:[],invoices:[]} : JSON.parse(destinationRaw);
    validateBackup(destination);
    if (destination.clients.length) return alert('Cabos Castelli ya tiene clientes. No se copió nada.');
    const count = source.clients.length;
    modal('Copiar clientes de Dimafe', `<p>Se copiarán <strong>${count}</strong> fichas de <strong>Dimafe</strong> a <strong>Cabos Castelli</strong>. Se conservan las de Dimafe.</p><p>Se copian nombre, datos de contacto, CUIT, zona, direcciones de entrega y transporte. No se copian saldos, descuentos, plazos, notas, pedidos, facturas ni pagos.</p><div class="form-actions"><button id="cancel-client-copy">Cancelar</button><button class="primary" id="confirm-client-copy">Copiar ${count} fichas</button></div>`);
    $('#cancel-client-copy').onclick=close;
    $('#confirm-client-copy').onclick=()=>{
      if (companyId!=='3' || KEY!==destinationKey || storageBlocked) return;
      try {
        if (localStorage.getItem(destinationKey)!==destinationRaw || localStorage.getItem(sourceKey)!==sourceRaw)
          return alert('Cambió una de las empresas. Cerrá la ventana y volvé a revisar la copia.');
        const allowed=['name','cuit','zone','email','phone','address','deliveryAddress','secondDeliveryAddress','transport'];
        const clients=source.clients.map(c=>({
          id:uid(), ...Object.fromEntries(allowed.filter(key=>typeof c[key]==='string').map(key=>[key,c[key]])),
          discount:0,opening:0,notes:'',followup:''
        }));
        const next={...destination,clients};
        validateBackup(next);
        if (persist(next)) { close(); render(); toast(`Se copiaron ${count} fichas de Dimafe.`); }
      } catch { alert('No se pudieron copiar las fichas. No se modificaron las empresas.'); }
    };
  } catch { alert('No se pudieron verificar los datos de las empresas. No se copió nada.'); }
}
function editClient(id) {
  const c = client(id) || {name:'',phone:'',address:'',discount:0,opening:0,notes:'',followup:''};
  modal(id?'Editar cliente':'Nuevo cliente',`<form id="client-form"><div class="form-grid">${field('Nombre *','name',c.name,'text','required maxlength="150"')}${field('CUIT (opcional)','cuit',formatCuit(c.cuit),'text','inputmode="numeric" maxlength="13" placeholder="20-12345678-6"')}${field('Zona','zone',c.zone||'','text','maxlength="100" placeholder="Ej.: Norte, Centro, Ruta 8"')}${field('Teléfono','phone',c.phone,'tel')}${field('Dirección fiscal (facturación)','address',c.address)}${field('Dirección de entrega','delivery-address',c.deliveryAddress || '', 'text', 'maxlength="250" placeholder="Si coincide, dejala vacía"')}${field('Segunda dirección de entrega (opcional)','second-delivery-address',c.secondDeliveryAddress || '', 'text', 'maxlength="250" placeholder="Para otro local del mismo cliente"')}${field('Transporte habitual','transport',c.transport || '', 'text', 'maxlength="150"')}${field('Descuento personal (%)','discount',c.discount,'number','required min="0" max="100" step="0.01"')}${field('Saldo inicial ($)','opening',c.opening,'number','required step="0.01"')}${field('Recordatorio de seguimiento','followup',c.followup,'date')}</div><div class="field"><label for="notes">Notas</label><textarea id="notes" name="notes">${esc(c.notes)}</textarea></div><p class="help">CUIT: 11 dígitos, con o sin guiones. El saldo inicial es la deuda anterior a usar esta app; un valor negativo representa saldo a favor. El descuento solo afecta pedidos nuevos.</p><div class="form-actions"><button class="primary">Guardar cliente</button></div></form>`);
  $('#client-form .form-grid').insertAdjacentHTML('beforeend',`<div class="field"><label for="client-sales-rep">Viajante asignado</label><select id="client-sales-rep" name="client-sales-rep"><option value="">Sin asignar</option>${salesRepOptions(c.salesRepId)}</select></div>`);
  $('#client-form .form-grid').insertAdjacentHTML('beforeend',field('Email (opcional)','email',c.email||'','email','maxlength="254" autocomplete="email" placeholder="cliente@ejemplo.com"'));
  $('#client-form .form-grid').insertAdjacentHTML('beforeend',field('Plazo de pago (días corridos)','payment-term',c.paymentTermDays,'number',`min="0" max="${MAX_PAYMENT_TERM_DAYS}" step="1" aria-describedby="payment-term-help"`));
  $('#client-form .form-grid').insertAdjacentHTML('afterend','<p class="help" id="payment-term-help">0 días indica contado. Dejalo vacío para cargar el vencimiento manualmente.</p>');
  $('#client-form .form-grid').insertAdjacentHTML('beforeend',field('Comisión (%)','client-fee',c.commissionRate ?? '','number','min="0" max="100" step="0.01" aria-describedby="client-fee-help"'));
  $('#client-form .form-grid').insertAdjacentHTML('afterend','<p class="help" id="client-fee-help">La tasa se guarda en los movimientos nuevos; cambiarla no modifica comisiones anteriores. La modalidad se configura en Cheques y Comisiones.</p>');
  $('#client-form').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const record = {id:id||uid(),name:f.get('name').trim(),cuit:cuitDigits(f.get('cuit')),zone:f.get('zone').trim(),email:f.get('email').trim(),phone:f.get('phone').trim(),address:f.get('address').trim(),deliveryAddress:f.get('delivery-address').trim(),transport:f.get('transport').trim(),discount:Number(f.get('discount')),opening:round(Number(f.get('opening'))),notes:f.get('notes').trim(),followup:f.get('followup')};
    const repId=String(f.get('client-sales-rep')||'');
    if(repId){if(!salesRep(repId)||(repId!==c.salesRepId&&!salesRep(repId).active))return alert('Elegí un viajante activo.');record.salesRepId=repId;}
    const feeInput=String(f.get('client-fee')??'').trim();
    if (feeInput !== '') {
      const rate=Number(feeInput);
      if (!isCommissionRate(rate)) return alert('La comisión del cliente debe estar entre 0 y 100 %.');
      record.commissionRate=round(rate);
    }
    const secondAddress = String(f.get('second-delivery-address') || '').trim();
    if (secondAddress.length > 250) return alert('La segunda dirección tiene que tener hasta 250 caracteres.');
    if (secondAddress) record.secondDeliveryAddress = secondAddress;
    const term=f.get('payment-term');
    if (term!=='') {
      const days=Number(term);
      if (!validPaymentTerm(days)) return alert('Ingresá un plazo válido en días enteros, desde 0, o dejalo vacío.');
      record.paymentTermDays=days;
    }
    if (!record.name) return;
    if (!validCuit(record.cuit)) return alert('El CUIT debe tener 11 dígitos, o quedar vacío.');
    if (!validEmail(record.email)) return alert('Revisá el email, por ejemplo cliente@empresa.com, o dejalo vacío.');
    if (commit(n=>{const i=n.clients.findIndex(x=>x.id===id);if(i<0)n.clients.push(record);else n.clients[i]=record;})) {
      close();render();toast('Cliente guardado');
    }
  };
}
function deleteClient(id) {
  const customer = client(id);
  if (!customer) return;
  const companyKey = KEY;
  const hasHistory = data => {
    const record = data.clients.find(item => item.id === id);
    return record?.opening !== 0 || ['orders', 'payments', 'invoices'].some(
      type => data[type]?.some(item => item.clientId === id)
    );
  };
  const blockedMessage = 'Solo se pueden eliminar clientes sin saldo inicial, pedidos, facturas ni pagos registrados.';
  if (hasHistory(db)) return alert(blockedMessage);

  modal('Eliminar cliente', `<p>¿Querés eliminar a <strong>${esc(customer.name)}</strong> de la empresa activa?</p><div class="form-actions"><button id="cancel-delete-client">Cancelar</button><button id="confirm-delete-client" style="background:#a13f2c;color:white">Sí, eliminar cliente</button></div>`);
  $('#cancel-delete-client').onclick = close;
  $('#confirm-delete-client').onclick = () => {
    if (KEY !== companyKey) return;
    loadCompany();
    if (!client(id)) return;
    if (hasHistory(db)) return alert(blockedMessage);
    if (commit(next => {
      next.clients = next.clients.filter(item => item.id !== id);
    })) {
      close();
      render();
      toast('Cliente eliminado.');
    }
  };
}
function showClient(id) {
  const c = client(id); if(!c)return;
  const movements = [...db.invoices.filter(i=>i.clientId===id).map(i=>({date:i.date,detail:`Factura ${i.number} · vence ${prettyDate(i.due)}`,amount:i.amount})),...activePayments(id).map(p=>({date:p.date,detail:`Pago · ${paymentDetail(p)||'Sin detalle'}`,amount:-p.amount}))].sort((a,b)=>a.date.localeCompare(b.date));
  modal(c.name,`<div class="actions"><span class="badge">Descuento: ${c.discount}%</span><button data-edit-client="${esc(id)}">Editar cliente</button><button class="primary" data-payment="${esc(id)}">Registrar pago</button></div><p>${esc(c.phone)}${c.address?` · <strong>Dirección fiscal (facturación):</strong> ${esc(c.address)}`:''}</p><p class="muted">${esc(c.notes)}</p>${c.followup?`<p class="notice">Seguimiento: ${prettyDate(c.followup)}</p>`:''}<small>SALDO ACTUAL · positivo: debe / negativo: a favor</small><div class="balance">${money(balance(id))}</div>${table(['Fecha','Movimiento','Importe'],`<tr><td>—</td><td>Saldo inicial</td><td>${money(c.opening)}</td></tr>`+movements.map(m=>`<tr><td>${prettyDate(m.date)}</td><td>${esc(m.detail)}</td><td>${money(m.amount)}</td></tr>`).join(''))}`);
  $('#modal-body .actions').insertAdjacentHTML('beforeend',`<button data-statement="${esc(id)}">Estado de cuenta PDF</button><button data-history-client="${esc(id)}">Historial del cliente</button>`);
  $('#modal-body .actions').insertAdjacentHTML('beforeend','<button id="client-card-pdf">Imprimir ficha del cliente</button>');
  $('#modal-body .actions').insertAdjacentHTML('afterend',`<p>Plazo de pago: ${paymentTermLabel(c.paymentTermDays)} · Comisión: ${isCommissionRate(c.commissionRate)?esc(c.commissionRate)+' %':'Sin definir'} (${commissionModeLabel(db.commissionMode)})</p>`);
  $('#client-card-pdf').onclick = async () => {
    try {
      const JsPDF = await loadPdfLibrary();
      const doc = new JsPDF({unit:'mm',format:'a4'});
      doc.setFontSize(18);
      doc.text('Ficha del cliente',16,22);
      doc.setFontSize(11);
      let y = 36;
      const fields = [
        ['Nombre', c.name], ['CUIT', c.cuit && formatCuit(c.cuit)],
        ['Teléfono', c.phone], ['Email', c.email], ['Zona', c.zone],
        ['Dirección fiscal (facturación)', c.address], ['Dirección de entrega', c.deliveryAddress || c.address], ['Segunda dirección de entrega', c.secondDeliveryAddress],
        ['Transporte habitual', c.transport], ['Viajante actual',salesRepName(c.salesRepId)], ['Plazo de pago', paymentTermLabel(c.paymentTermDays)]
      ];
      for (const [label, value] of fields) {
        if (!value) continue;
        for (const line of doc.splitTextToSize(label + ': ' + value,176)) {
          if (y > 278) { doc.addPage(); y = 20; }
          doc.text(line,16,y);
          y += 6;
        }
        y += 2;
      }
      presentPdf(doc,'Ficha-' + c.name + '.pdf','Ficha del cliente');
    } catch (error) {
      alert('No se pudo generar la ficha. ' + error.message);
    }
  };
  const deliveryAddress = c.deliveryAddress || c.address;
  if (deliveryAddress || c.secondDeliveryAddress || c.transport) {
    $('#modal-body .actions').insertAdjacentHTML('afterend', `<p><strong>Dirección de entrega</strong> ${esc(deliveryAddress || '—')}${c.secondDeliveryAddress ? `<br><strong>Segunda dirección de entrega</strong> ${esc(c.secondDeliveryAddress)}` : ''}<br><strong>Transporte habitual</strong> ${esc(c.transport || '—')}</p>`);
  }
  if(c.email)$('#modal-body .actions').insertAdjacentHTML('afterend',`<p>Email: ${esc(c.email)}</p>`);
  $('#modal-body .actions').insertAdjacentHTML('afterend',`<p>${c.cuit?`CUIT: ${esc(formatCuit(c.cuit))}`:''}${c.zone?` · Zona: ${esc(c.zone)}`:''}</p>`);
  $('#modal-body').insertAdjacentHTML('beforeend',`<h3 style="margin-top:20px">Pagos y recibos</h3>${table(['Recibo / acciones','Cliente','Fecha','Importe'],paymentRows(db.payments.filter(p=>p.clientId===id).slice().reverse()),'Todavía no hay pagos.')}`);
  $('#modal-body').insertAdjacentHTML('beforeend',`<h3 style="margin-top:20px">Facturas · días desde el vencimiento</h3>${table(invoiceHeaders,invoiceRows(invoiceBalances(id)),'No hay facturas registradas.')}`);
}
// Consulta de solo lectura: los saldos se calculan antes de filtrar por fecha.
// Los pedidos nunca afectan la deuda ni las comisiones.
function historyInvoiceState(i,today) {
  if(i.pending===0)return {key:'paid',label:'Pagada'};
  if(i.due<today)return {key:'overdue',label:'Vencida'};
  if(i.due===today)return {key:'pending',label:'Vence hoy'};
  return {key:'pending',label:i.paid>0?'Pago parcial':'Pendiente'};
}
function clientHistory(id,kind='invoices',from='',through='',status='all',today=date()) {
  const customer=client(id);
  if(!customer) return null;
  if((from&&!Number.isFinite(invoiceDay(from)))||(through&&!Number.isFinite(invoiceDay(through)))||
     (from&&through&&from>through)) throw Error('Revisá el rango de fechas.');
  if(!['invoices','orders'].includes(kind))throw Error('Tipo de historial inválido.');
  let rows;
  if(kind==='invoices'){
    rows=invoiceBalances(id).map(i=>{
      const state=historyInvoiceState(i,today);
      return {number:i.number,date:i.date,due:i.due,amount:i.amount,paid:i.paid,pending:i.pending,status:state.label,statusKey:state.key};
    });
    rows=rows.filter(i=>status==='all'||(status==='pending'?i.pending>0:status===i.statusKey));
  }else{
    rows=db.orders.filter(o=>o.clientId===id).map(o=>({number:String(o.number),date:o.date,amount:o.total,status:o.status,statusKey:o.status}));
    rows=rows.filter(o=>status==='all'||o.statusKey===status);
  }
  rows=rows.filter(i=>(!from||i.date>=from)&&(!through||i.date<=through))
    .sort((a,b)=>b.date.localeCompare(a.date)||b.number.localeCompare(a.number,'es',{numeric:true}));
  const sum=k=>round(rows.reduce((total,row)=>total+(row[k]??0),0));
  return {company:companyNames[companyId],customer:{name:customer.name,cuit:customer.cuit||''},kind,from,through,status,today,rows,
    total:sum('amount'),paid:sum('paid'),pending:sum('pending')};
}
const historyStatusOptions={
  invoices:[['all','Todas las facturas'],['paid','Pagadas'],['pending','Con saldo pendiente'],['overdue','Vencidas']],
  orders:[['all','Todos los pedidos'],['Pendiente','Pendientes'],['Preparado','Preparados'],['Entregado','Entregados']]
};
const historyHeaders={
  invoices:['Factura','Emisión','Vencimiento','Importe','Pagado','Pendiente','Estado'],
  orders:['Pedido','Fecha','Total del pedido','Estado']
};
function historySummary(history){
  const isInvoice=history.kind==='invoices';
  return isInvoice
    ? `Facturas: ${history.rows.length} · Total facturado: ${money(history.total)} · Pagado: ${money(history.paid)} · Pendiente: ${money(history.pending)}`
    : `Pedidos: ${history.rows.length} · Total de pedidos: ${money(history.total)}`;
}
function historyNotes(kind){
  return kind==='invoices'
    ? 'Los importes pagados y pendientes reflejan los pagos registrados al consultar; el período filtra fechas de emisión. No es el saldo total de la cuenta (no incluye saldo inicial ni anticipos fuera de las facturas).'
    : 'Los pedidos son informativos. No representan facturación, deuda ni comisiones.';
}
function showClientHistory(id='',kind='invoices') {
  if(storageBlocked)return toast('No se pudieron leer los datos de esta empresa.');
  if(!db.clients.length)return toast('No hay clientes en la empresa activa.');
  const currentKey=KEY, customers=db.clients.slice().sort((a,b)=>a.name.localeCompare(b.name,'es'));
  modal('Historial del cliente',`<div class="field"><label for="history-client">Cliente</label><div style="display:flex;gap:.4rem"><select style="min-width:0;flex:1" id="history-client"><option value="">Seleccionar…</option>${customers.map(c=>`<option value="${esc(c.id)}" ${c.id===id?'selected':''}>${esc(c.name)}${c.cuit?' · CUIT '+esc(formatCuit(c.cuit)):''}</option>`).join('')}</select><button type="button" id="find-client" aria-controls="client-finder" aria-expanded="false">Buscar</button></div><div id="client-finder" hidden><input id="client-query" aria-label="Buscar cliente" placeholder="Escribí nombre o CUIT…"><div id="client-matches" style="max-height:12rem;overflow:auto"></div></div></div>
  <div class="form-grid"><div class="field"><label for="history-kind">Historial de</label><select id="history-kind"><option value="invoices">Facturas</option><option value="orders">Pedidos</option></select></div><div class="field"><label for="history-status">Estado</label><select id="history-status"></select></div>
  ${field('Desde (opcional)','history-from','','date')}${field('Hasta (opcional)','history-to','','date')}</div>
  <div class="actions"><button type="button" id="history-reset">Limpiar filtros</button><button type="button" class="primary" id="history-pdf" disabled>Generar PDF</button></div>
  <div id="history-results" style="margin-top:16px"></div><p class="help">Consulta de solo lectura · No modifica registros.</p>`);
  const select=$('#history-client'),mode=$('#history-kind'),status=$('#history-status'),
      from=$('#history-from'),through=$('#history-to'),result=$('#history-results'),pdf=$('#history-pdf');
  mode.value=kind==='orders'?'orders':'invoices';
  const filters=()=>{status.innerHTML=historyStatusOptions[mode.value].map(([key,label])=>`<option value="${key}">${label}</option>`).join('');};
  let snapshot=null;
  function update(){
    snapshot=null;pdf.disabled=true;
    if(KEY!==currentKey)return;
    if(!select.value){result.innerHTML='<p class="help">Seleccioná un cliente para ver su historial.</p>';return;}
    try{
      snapshot=clientHistory(select.value,mode.value,from.value,through.value,status.value);
      if(!snapshot){result.innerHTML='<p class="help">No se encontró ese cliente.</p>';return;}
      const isInvoice=snapshot.kind==='invoices';
      const rows=snapshot.rows.map(r=>`<tr><td>${esc(r.number)}</td><td>${prettyDate(r.date)}</td>${isInvoice?`<td>${prettyDate(r.due)}</td>`:''}<td>${money(r.amount)}</td>${isInvoice?`<td>${money(r.paid)}</td><td>${money(r.pending)}</td>`:''}<td><span class="badge ${r.statusKey==='overdue'?'overdue-alert':isInvoice&&r.pending>0?'invoice-current':!isInvoice&&r.statusKey==='Pendiente'?'pending':''}">${esc(r.status)}</span></td></tr>`).join('');
      result.innerHTML=`<h3>${esc(snapshot.customer.name)} · ${isInvoice?'Facturas':'Pedidos'}</h3><p><strong>${esc(historySummary(snapshot))}</strong></p>${table(historyHeaders[snapshot.kind],rows,'No hay registros para estos filtros.')}<p class="help">${esc(historyNotes(snapshot.kind))}</p>`;
      pdf.disabled=!snapshot.rows.length;
    }catch(error){result.innerHTML=`<p class="notice" role="alert">${esc(error.message)}</p>`;}
  }
  bindClientFinder(select,{search:clientSearch,label:c=>c.name+(c.cuit?' · CUIT '+formatCuit(c.cuit):'')});
  select.onchange=update;mode.onchange=()=>{filters();update();};status.onchange=update;
  from.oninput=update;through.oninput=update;
  $('#history-reset').onclick=()=>{from.value='';through.value='';status.value='all';update();};
  pdf.onclick=async()=>{
    if(!snapshot?.rows.length||KEY!==currentKey)return;
    const report=snapshot;pdf.disabled=true;pdf.textContent='Preparando…';
    try{
      const JsPDF=await loadPdfLibrary();
      if(KEY!==currentKey||!pdf.isConnected||!$('#modal').open||snapshot!==report)return;
      const doc=buildClientHistoryPdf(report,JsPDF);
      const safe=value=>String(value).replace(/[^a-zA-Z0-9_-]/g,'-').slice(0,80);
      presentPdf(doc,`${safe(report.company)}-historial-${report.kind==='invoices'?'facturas':'pedidos'}-${safe(report.customer.name)}-${report.today}.pdf`,'Historial del cliente');
    }catch(error){alert('No se pudo generar el historial PDF. '+error.message);}
    finally{if(pdf.isConnected){pdf.textContent='Generar PDF';pdf.disabled=!snapshot?.rows.length;}}
  };
  filters();update();
}
function buildClientHistoryPdf(history,JsPDF) {
  const doc=new JsPDF({unit:'mm',format:'a4',orientation:'landscape'});
  const invoices=history.kind==='invoices', title=invoices?'Historial de facturas':'Historial de pedidos';
  const cols=invoices?[46,27,29,42,42,43,44]:[66,53,79,75];
  const left=12,width=cols.reduce((a,b)=>a+b,0),right=left+width;
  const text=v=>String(v??'').replace(/[  ]/g,' ').replace(/−/g,'-');
  const amountCols=invoices?[3,4,5]:[2];
  const dateRange=[history.from&&'Desde '+prettyDate(history.from),history.through&&'Hasta '+prettyDate(history.through)].filter(Boolean).join(' / ')||'Todas las fechas';
  const status=historyStatusOptions[history.kind].find(([key])=>key===history.status)?.[1]||history.status;
  let y,firstRow;
  const bottom=179,lineHeight=4.2;
  doc.setProperties({title:`${history.company} - ${title} - ${history.customer.name}`,author:history.company});
  const line=(values,at)=>{
    let x=left;
    cols.forEach((w,i)=>{if(values[i])doc.text(values[i],amountCols.includes(i)?x+w-2:x+2,at,{align:amountCols.includes(i)?'right':'left'});x+=w;});
  };
  const block=(value,size,bold=false)=>{
    doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);
    const lines=doc.splitTextToSize(text(value),width);doc.text(lines,left,y);y+=lines.length*(size>11?6:4.5)+2;
  };
  function heading(){
    y=13;
    block(history.company+' · '+title,15,true);
    block('Cliente: '+history.customer.name+(history.customer.cuit?' · CUIT '+formatCuit(history.customer.cuit):''),11,true);
    block(dateRange+' | '+status+' | Consulta: '+prettyDate(history.today),9);
    doc.setFontSize(9);doc.setFont('helvetica','bold');doc.setFillColor(232,239,235);doc.rect(left,y-3.5,width,6.5,'F');
    line(historyHeaders[history.kind],y+1);y+=4.5;firstRow=y;
    doc.setFont('helvetica','normal');
  }
  function nextPage(){doc.addPage();heading();}
  heading();
  for(const [index,row] of history.rows.entries()){
    const values=invoices?[row.number,prettyDate(row.date),prettyDate(row.due),money(row.amount),money(row.paid),money(row.pending),row.status]
      :[row.number,prettyDate(row.date),money(row.amount),row.status];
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
  if(!history.rows.length)block('No hay registros para estos filtros.',10);
  if(y+11>bottom)nextPage();
  doc.setDrawColor(178,195,186);doc.line(left,y+1,right,y+1);y+=7;
  block(historySummary(history),10,true);
  const pages=doc.getNumberOfPages();
  for(let page=1;page<=pages;page++){
    doc.setPage(page);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(90);
    doc.text(doc.splitTextToSize(text(historyNotes(history.kind)),width-20),left,193);
    doc.text(`${page} / ${pages}`,right,203,{align:'right'});
  }
  return doc;
}

function chooseStatementPeriod(id) {
  const customer = client(id);
  if (!customer) return;
  modal('Estado de cuenta PDF', `<form id="statement-period">
    <p><strong>${esc(customer.name)}</strong></p>
    <p class="help">Elegí las fechas de los movimientos. Dejá ambas vacías para incluir el historial completo.</p>
    <div class="form-grid">${field('Desde', 'statement-from', '', 'date')}${field('Hasta', 'statement-to', '', 'date')}</div>
    <div class="form-actions"><button type="button" id="statement-back">Volver</button><button class="primary" type="submit">Generar PDF</button></div>
  </form>`);
  const from = $('#statement-from');
  const to = $('#statement-to');
  from.oninput = () => { to.min = from.value; };
  to.oninput = () => { from.max = to.value; };
  $('#statement-back').onclick = () => showClient(id);
  $('#statement-period').onsubmit = event => {
    event.preventDefault();
    downloadStatementPdf(id, event.submitter, from.value, to.value);
  };
}
function accountStatement(id, from, through) {
  const customer=client(id);if(!customer)return null;
  const invoices=db.invoices.filter(i=>i.clientId===id),payments=activePayments(id);
  const items=[...invoices.map(i=>({date:i.date,detail:`Factura ${i.number} - vence ${prettyDate(i.due)}`,debit:i.amount,credit:0,priority:0})),...payments.map(p=>({date:p.date,detail:`Pago${p.receipt?` / Recibo #${p.receipt.number}`:''}${paymentDetail(p)?` - ${paymentDetail(p)}`:''}`,debit:0,credit:p.amount,priority:1,paymentId:p.id}))].sort((a,b)=>a.date.localeCompare(b.date)||a.priority-b.priority);
  let opening = customer.opening;
  const periodItems = [];
  for (const item of items) {
    if (through && item.date > through) break;
    if (from && item.date < from) opening = round(opening + item.debit - item.credit);
    else periodItems.push(item);
  }
  const openingLabel = from ? 'Saldo anterior al período' : 'Saldo inicial';
  let running = opening;
  const rows = [{date:'', detail:openingLabel, debit:Math.max(0, opening), credit:Math.max(0, -opening), balance:opening}];
  let invoiceTotal = 0, paymentTotal = 0;
  for (const item of periodItems) {
    running = round(running + item.debit - item.credit);
    invoiceTotal += item.debit;
    paymentTotal += item.credit;
    rows.push({...item, balance:running});
  }
  return {
    company: companyNames[companyId],
    customer: structuredClone(customer),
    generatedAt: new Date().toISOString(),
    today: through || date(),
    from, through, opening, openingLabel, rows,
    invoiceTotal: round(invoiceTotal),
    paymentTotal: round(paymentTotal),
    balance: running,
    pending: invoiceBalances(id, undefined, undefined, through).filter(i => i.pending > 0),
  };
}
function buildStatementPdf(statement, JsPDF, logo) {
  const doc=new JsPDF({unit:'mm',format:'a4'});
  const text=value=>String(value??'').replace(/[\u00a0\u202f]/g,' ').replace(/\u2212/g,'-');
  const cash=value=>text(money(value));let y=18,section='movements';
  doc.setProperties({title:`${statement.company} - Estado de cuenta - ${statement.customer.name}`,author:statement.company,subject:'Facturas y pagos de cuenta corriente'});
  const pendingHeading=()=>{doc.setFont('helvetica','bold');doc.setFontSize(9);doc.setFillColor(237,242,232);doc.text('FACTURAS PENDIENTES',14,y);y+=8;doc.rect(14,y-4,182,8,'F');doc.text('Factura',15,y+1);doc.text('Vence',122,y+1,{align:'right'});doc.text('Total factura',158,y+1,{align:'right'});doc.text('Pendiente',196,y+1,{align:'right'});y+=12;doc.setFont('helvetica','normal');};
  const heading=()=>{
    y=drawPdfCompanyLogo(doc, logo);doc.setTextColor(23,62,54);doc.setFont('helvetica','bold');doc.setFontSize(17);
    const company=doc.splitTextToSize(text(statement.company),182);doc.text(company,14,y);y+=company.length*7;
    doc.setFontSize(13);doc.text('ESTADO DE CUENTA',14,y);y+=7;
    doc.setFontSize(11);const customer=doc.splitTextToSize(text(`Cliente: ${statement.customer.name}`),182);doc.text(customer,14,y);y+=customer.length*5+2;
    doc.setFont('helvetica','normal');doc.setFontSize(9);
    if(statement.customer.cuit){doc.text(text(`CUIT: ${formatCuit(statement.customer.cuit)}`),14,y);y+=5;}
    if(statement.customer.zone){const zones=doc.splitTextToSize(text(`Zona: ${statement.customer.zone}`),182);doc.text(zones,14,y);y+=zones.length*4.5;}
    if(statement.customer.email){const emails=doc.splitTextToSize(text(`Email: ${statement.customer.email}`),182);doc.text(emails,14,y);y+=emails.length*4.5;}
    if (statement.from || statement.through) {
      const period = [statement.from && `Desde ${prettyDate(statement.from)}`, statement.through && `Hasta ${prettyDate(statement.through)}`].filter(Boolean).join(' / ');
      doc.text(period, 14, y);
      y += 5;
    }
    doc.setFontSize(8);doc.text(text(`Generado: ${new Date(statement.generatedAt).toLocaleString('es-AR')}`),14,y);y+=7;
    doc.setFont('helvetica','bold');doc.setFontSize(9);doc.setFillColor(237,242,232);
    if(section==='movements'){doc.rect(14,y-4,182,8,'F');doc.text('Fecha',15,y+1);doc.text('Movimiento',39,y+1);doc.text('Debe',126,y+1,{align:'right'});doc.text('Haber',159,y+1,{align:'right'});doc.text('Saldo',196,y+1,{align:'right'});y+=12;}
    if(section==='pending')pendingHeading();
    doc.setFont('helvetica','normal');doc.setFontSize(9);
  };
  const page=()=>{doc.addPage();heading();};
  const row=(description,paint,width,x=39)=>{
    const lines=doc.splitTextToSize(text(description),width);let index=0;
    while(index<lines.length){if(y+7>265)page();const available=Math.max(1,Math.floor((265-y)/4.5));const part=lines.slice(index,index+available);doc.text(part,x,y);if(index===0)paint(y);y+=part.length*4.5;index+=part.length;if(index<lines.length)page();}
    doc.setDrawColor(225,230,222);doc.line(14,y,196,y);y+=6;
  };
  heading();
  for(const movement of statement.rows)row(movement.detail,position=>{
    doc.setFontSize(8);doc.text(movement.date?prettyDate(movement.date):'-',14,position);doc.text(movement.debit?cash(movement.debit):'-',126,position,{align:'right'});doc.text(movement.credit?cash(movement.credit):'-',159,position,{align:'right'});doc.text(cash(movement.balance),196,position,{align:'right'});doc.setFontSize(9);
  },51);
  section='summary';if(y+65>270)page();
  const summary=(label,amount,bold=false)=>{if(y+8>270)page();doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(bold?12:10);doc.text(label,14,y);doc.text(cash(amount),196,y,{align:'right'});y+=8;};
  summary(statement.openingLabel,statement.opening);summary('Total de facturas',statement.invoiceTotal);summary('Total de pagos',statement.paymentTotal);summary(statement.balance<0?'SALDO A FAVOR DEL CLIENTE':'SALDO PENDIENTE',Math.abs(statement.balance),true);
  doc.setFont('helvetica','normal');doc.setFontSize(9);
  const note = statement.from || statement.through
    ? 'El saldo incluye los movimientos anteriores al período. Las facturas pendientes se calculan hasta la fecha de cierre, incluyendo las anteriores al período.'
    : 'Saldo según todos los movimientos registrados. Los pedidos no generan deuda. Los pagos cubren primero saldo inicial y luego facturas por fecha de emisión.';
  for(const line of doc.splitTextToSize(note,180)){if(y+5>270)page();doc.text(line,14,y);y+=5;}
  section='pending';if(y+32>265)page();else{y+=8;pendingHeading();}
  if(!statement.pending.length)doc.text('No hay facturas pendientes.',14,y);
  for(const invoice of statement.pending)row(`${invoice.number}${invoice.due<statement.today?' - VENCIDA':''}`,position=>{doc.setFontSize(8);doc.text(prettyDate(invoice.due),122,position,{align:'right'});doc.text(cash(invoice.amount),158,position,{align:'right'});doc.text(cash(invoice.pending),196,position,{align:'right'});doc.setFontSize(9);},78,14);
  const count=doc.getNumberOfPages();
  for(let i=1;i<=count;i++){doc.setPage(i);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(110);doc.text('Importes en pesos argentinos. Estado de cuenta informativo, no válido como factura ni recibo.',14,282);doc.text(`${i} / ${count}`,196,288,{align:'right'});}
  return doc;
}
async function downloadStatementPdf(id, button, from, through) {
  const snapshot=accountStatement(id, from, through);if(!snapshot)return;
  const original=button?.textContent;if(button){button.disabled=true;button.textContent='Preparando…';}
  try{const [JsPDF, logo] = await Promise.all([loadPdfLibrary(), loadCompanyLogo(companyId)]);const doc=buildStatementPdf(snapshot, JsPDF, logo);const safe=value=>value.replace(/[^a-zA-Z0-9_-]/g,'-');presentPdf(doc,`${safe(snapshot.company)}-estado-de-cuenta-${safe(snapshot.customer.name)}-${snapshot.today}.pdf`,`Estado de cuenta - ${snapshot.company}`);}
  catch(error){alert(`No se pudo generar el estado de cuenta. ${error.message}`);}
  finally{if(button){button.disabled=false;button.textContent=original;}}
}
function companyPendingInvoices() {
  return db.clients
    .flatMap(customer=>invoiceBalances(customer.id)
      .filter(invoice=>invoice.pending>0)
      .map(invoice=>({...invoice,customerName:customer.name})))
    .sort((a,b)=>a.due.localeCompare(b.due)||a.customerName.localeCompare(b.customerName,'es')||a.number.localeCompare(b.number,'es',{numeric:true}));
}
function buildPendingInvoicesPdf(invoices,company,today,JsPDF) {
  const doc=new JsPDF({unit:'mm',format:'a4',orientation:'landscape'});
  const columns=[['Cliente',82],['Factura',43],['Vence',26],['Estado',32],['Importe',44],['Pendiente',46]];
  const left=12, width=columns.reduce((sum,[,w])=>sum+w,0), right=left+width;
  // Dejar sitio para el total en la última página sin reducir la letra.
  const bottom=189, lineHeight=4.25, rowPadding=1.15;
  const text=value=>String(value??'').replace(/[\u00a0\u202f]/g,' ').replace(/\u2212/g,'-');
  let y, firstRow;
  doc.setProperties({title:`${company} - Facturas pendientes`,author:company});
  function printLine(values,baseline) {
    let x=left;
    columns.forEach(([,w],i)=>{
      if(values[i])doc.text(values[i],i>=4?x+w-2:x+2,baseline,{align:i>=4?'right':'left'});
      x+=w;
    });
  }
  function heading() {
    doc.setFont('helvetica','bold');doc.setFontSize(15);
    const title=doc.splitTextToSize(text(company+' - Facturas pendientes'),width);
    doc.text(title,left,14);
    const meta=21+(title.length-1)*6;
    doc.setFont('helvetica','normal');doc.setFontSize(10);
    doc.text('Al '+prettyDate(today)+' | Facturas: '+invoices.length,left,meta);
    doc.setFillColor(232,239,235);doc.rect(left,meta+3,width,6,'F');
    doc.setFont('helvetica','bold');
    printLine(columns.map(([label])=>label),meta+7.2);
    doc.setFont('helvetica','normal');y=firstRow=meta+9;
  }
  function nextPage(){doc.addPage();heading();}
  heading();
  invoices.forEach((invoice,index)=>{
    const state=invoice.due<today?'Vencida':invoice.due===today?'Vence hoy':invoice.paid>0?'Pago parcial':'Por vencer';
    const values=[invoice.customerName,invoice.number,prettyDate(invoice.due),state,money(invoice.amount),money(invoice.pending)];
    const cells=values.map((value,i)=>doc.splitTextToSize(text(value),columns[i][1]-4));
    const lines=Math.max(...cells.map(cell=>cell.length));
    const rowHeight=lines*lineHeight+rowPadding;
    if(y>firstRow && y+rowHeight>bottom)nextPage();
    for(let offset=0;offset<lines;){
      const available=Math.floor((bottom-y-rowPadding)/lineHeight);
      if(available<1){nextPage();continue;}
      const count=Math.min(available,lines-offset), height=count*lineHeight+rowPadding;
      if(index%2===1){doc.setFillColor(246,248,247);doc.rect(left,y,width,height,'F');}
      for(let line=0;line<count;line++)printLine(cells.map(cell=>cell[offset+line]),y+3.7+line*lineHeight);
      y+=height;offset+=count;
    }
  });
  doc.setDrawColor(178,195,186);doc.line(left,y+1,right,y+1);
  doc.setFont('helvetica','bold');doc.setFontSize(11);
  doc.text('Total pendiente: '+text(money(round(invoices.reduce((sum,i)=>sum+i.pending,0)))),right-2,y+6,{align:'right'});
  const pages=doc.getNumberOfPages();
  if(pages>1)for(let page=1;page<=pages;page++){
    doc.setPage(page);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(90);
    doc.text(`${page} / ${pages}`,right-2,201,{align:'right'});
  }
  return doc;
}
async function printPendingInvoices() {
  if(storageBlocked)return toast('No se pudieron leer las facturas de esta empresa.');
  const invoices=companyPendingInvoices();
  if(!invoices.length)return toast('No hay facturas pendientes en la empresa activa.');
  const company=companyNames[companyId], today=date();
  try {
    const JsPDF=await loadPdfLibrary();
    const doc=buildPendingInvoicesPdf(invoices,company,today,JsPDF);
    presentPdf(doc,company+'-facturas-pendientes-'+today+'.pdf','Facturas pendientes');
  } catch(error){alert('No se pudo generar el PDF. '+error.message);}
}
function renderAccounts(root) {
  root.innerHTML=`<div class="notice"><strong>Control de facturas ya emitidas, no facturación.</strong> Los pedidos no suman deuda, incluidos los anteriores. Se conservan los saldos iniciales y pagos registrados. Los pagos se aplican primero al saldo inicial y luego a las facturas más antiguas por fecha de emisión.</div><section class="panel"><div class="toolbar"><input id="invoice-search" placeholder="Buscar factura o cliente…" aria-label="Buscar facturas"><button class="primary" data-action="invoice">+ Cargar factura</button><button data-action="account-payment">Registrar pago</button><button type="button" data-action="client-history">Historial del cliente</button></div><div class="invoice-controls"><div class="field"><label for="invoice-filter">Mostrar</label><select id="invoice-filter"><option value="all">Todas las facturas</option><option value="pending">Pendientes</option><option value="overdue">Vencidas pendientes</option><option value="paid">Pagadas</option></select></div><button type="button" id="print-pending-invoices" aria-describedby="print-pending-scope">PDF de facturas pendientes</button></div><p class="help" id="print-pending-scope">Imprime las facturas con saldo de la empresa activa, sin aplicar la búsqueda ni los filtros.</p><div id="invoice-results"></div></section><section class="panel" style="margin-top:20px"><h2>Saldos por cliente</h2><div id="account-balances"></div></section>`;
  root.insertAdjacentHTML('beforeend','<section class="panel" style="margin-top:20px"><h2>Pagos y recibos</h2><div id="receipt-history"></div></section>');
  root.insertAdjacentHTML('afterbegin',zoneDebtPanel());
  const update=()=>{
    const q=$('#invoice-search').value.toLowerCase(),filter=$('#invoice-filter').value;
    const invoices=db.clients.flatMap(c=>invoiceBalances(c.id)).filter(i=>`${i.number} ${clientSearch(client(i.clientId))}`.toLowerCase().includes(q)).filter(i=>filter==='pending'?i.pending>0:filter==='overdue'?i.pending>0&&i.due<date():filter==='paid'?i.pending===0:true).sort((a,b)=>a.due.localeCompare(b.due));
    $('#invoice-results').innerHTML=table(invoiceHeaders,invoiceRows(invoices),'No hay facturas para mostrar. Cargá una factura ya emitida; los pedidos no se convierten en facturas.');
    $('#account-balances').innerHTML=table(['Cliente','Saldo inicial','Saldo actual',''],db.clients.filter(c=>clientSearch(c).includes(q)).map(c=>`<tr><td>${clientButton(c)}</td><td>${money(c.opening)}</td><td>${money(balance(c.id))}</td><td><button data-payment="${esc(c.id)}">Registrar pago</button></td></tr>`).join(''));
    $('#receipt-history').innerHTML=table(['Recibo / acciones','Cliente','Fecha','Importe'],paymentRows(db.payments.filter(p=>`${clientSearch(client(p.clientId))} ${p.receipt?.number||''} ${paymentDetail(p)}`.toLowerCase().includes(q)).slice().reverse()),'Todavía no hay pagos registrados.');
  };$('#invoice-search').oninput=update;$('#invoice-filter').onchange=update;$('#print-pending-invoices').onclick=printPendingInvoices;update();
}
function editInvoice(id) {
  if(!db.clients.length)return toast('Primero cargá un cliente.');
  const invoice=db.invoices.find(i=>i.id===id)||{clientId:'',number:'',date:date(),due:date(),amount:'',notes:''};
  modal(id?'Editar control de factura':'Cargar factura ya emitida',`<form id="invoice-form"><p class="help">Solo registra una factura existente. No emite comprobantes fiscales ni convierte pedidos en facturas.</p><div class="field"><label for="invoice-client">Cliente</label><div style="display:flex;gap:.4rem"><select style="min-width:0;flex:1" id="invoice-client" required><option value="">Seleccionar…</option>${db.clients.map(c=>`<option value="${esc(c.id)}" ${c.id===invoice.clientId?'selected':''}>${esc(c.name)}</option>`).join('')}</select><button type="button" id="find-client" aria-controls="client-finder" aria-expanded="false">Buscar</button></div><div id="client-finder" hidden><input id="client-query" aria-label="Buscar cliente por nombre" placeholder="Escribí parte del nombre…"><div id="client-matches" style="max-height:12rem;overflow:auto"></div></div></div><div class="form-grid">${field('Número de factura','invoice-number',invoice.number,'text','required maxlength="80"')}${field('Importe total ($)','invoice-amount',invoice.amount,'number','required min="0.01" step="0.01"')}${field('Fecha de emisión','invoice-date',invoice.date,'date','required')}${field('Vencimiento','invoice-due',invoice.due,'date','required')}</div>${field('Notas','invoice-notes',invoice.notes)}<div class="form-actions"><button class="primary">Guardar factura</button>${id?'<button type="button" id="delete-invoice">Eliminar registro</button>':''}</div></form>`);
  const select=$('#invoice-client'), issued=$('#invoice-date'), due=$('#invoice-due');
  const form=$('#invoice-form'), companyKey=KEY;
  bindClientFinder(select);
  if (id) $('#delete-invoice').onclick=()=>deleteInvoice(id,companyKey);
  if (!id) {
    due.closest('.field').insertAdjacentHTML('beforeend','<p class="help" id="invoice-due-help" aria-live="polite"></p>');
    due.setAttribute('aria-describedby','invoice-due-help');
    const help=$('#invoice-due-help');
    let previousClient=select.value, editedDue=false;
    const updateDue=()=>{
      const days=client(select.value)?.paymentTermDays;
      if (days===undefined) {
        help.textContent='Podés ingresar el vencimiento manualmente.';
        if (!editedDue) due.value=invoice.due;
        return;
      }
      const suggestion=suggestedInvoiceDue(issued.value,days);
      if (!editedDue) due.value=suggestion;
      help.textContent=suggestion
        ? `Plazo del cliente: ${paymentTermLabel(days)}. Podés editar el vencimiento.`
        : 'Ingresá una fecha de emisión válida o elegí el vencimiento manualmente si el plazo excede el calendario.';
    };
    select.onchange=()=>{
      if (select.value!==previousClient) {
        previousClient=select.value;
        editedDue=false;
        updateDue();
      }
    };
    issued.oninput=updateDue;
    due.oninput=()=>{editedDue=true;};
    updateDue();
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if (KEY!==companyKey) return;
    const record={id:id||uid(),clientId:select.value,number:$('#invoice-number').value.trim(),amount:round(Number($('#invoice-amount').value)),date:issued.value,due:due.value,notes:$('#invoice-notes').value.trim()};
    const repId=id?invoice.salesRepId:client(record.clientId)?.salesRepId;
    if(repId)record.salesRepId=repId;
    const invoiceFee = invoice.id && invoice.clientId === record.clientId ? invoice.commission : commissionTerms(client(record.clientId));
    if (invoiceFee) record.commission = invoiceFee;
    if(!record.number||!client(record.clientId)||!Number.isFinite(record.amount)||record.amount<=0)return alert('Revisá el cliente, el número y el importe.');
    if ((!id || record.date!==invoice.date || record.due!==invoice.due) &&
        (!Number.isFinite(invoiceDay(record.date)) || !Number.isFinite(invoiceDay(record.due)))) {
      return alert('Ingresá fechas de emisión y vencimiento válidas.');
    }
    if(record.due<record.date)return alert('El vencimiento no puede ser anterior a la emisión.');
    if(db.invoices.some(i=>i.id!==id&&i.clientId===record.clientId&&i.number.toLowerCase()===record.number.toLowerCase()))return alert('Ese cliente ya tiene cargado ese número de factura.');
    if(commit(n=>{const index=n.invoices.findIndex(i=>i.id===id);if(index<0)n.invoices.push(record);else n.invoices[index]=record;})){
      close();view='cuentas';render();toast('Factura registrada para control de cobro');
    }
  };
}
function deleteInvoice(id,companyKey) {
  if (KEY!==companyKey) return;
  const invoice=db.invoices.find(i=>i.id===id);
  if (!invoice) return;
  const linkedReceipt=activePayments(invoice.clientId).some(payment=>
    payment.receipt?.applications?.some(application=>application.type==='invoice'&&application.invoiceId===id)
  );
  if (linkedReceipt) return alert('Esta factura figura en un recibo activo. Revisá ese recibo antes de eliminar el registro.');
  if (!window.confirm(`¿Eliminar del CRM la factura ${invoice.number} de ${client(invoice.clientId)?.name || 'este cliente'} por ${money(invoice.amount)}? El saldo se recalculará. Esta acción no se puede deshacer.`)) return;
  if (commit(next=>{next.invoices=next.invoices.filter(i=>i.id!==id);})) {
    close();
    render();
    toast('Registro de factura eliminado');
  }
}
function chooseAccountPayment() {
  if(!db.clients.length)return toast('Primero cargá un cliente.');
  const owner=companyId;
  const label=c=>[c.name,c.cuit&&'CUIT '+formatCuit(c.cuit),c.zone].filter(Boolean).join(' · ');
  modal('Elegir cliente para registrar pago',`<form id="choose-payment">
    <div class="field">
      <label for="payment-client">Cliente</label>
      <div class="actions"><button type="button" id="find-client" aria-controls="client-finder" aria-expanded="false">Seleccionar cliente</button></div>
      <div id="client-finder" hidden>
        <input type="search" id="client-query" aria-label="Buscar cliente por nombre, CUIT o zona" placeholder="Nombre, CUIT o zona…">
        <div id="client-matches" style="max-height:12rem;overflow:auto"></div>
      </div>
      <select id="payment-client" required><option value="">Elegí un cliente…</option>${db.clients.map(c=>`<option value="${esc(c.id)}">${esc(label(c))} · ${money(balance(c.id))}</option>`).join('')}</select>
    </div>
    <button class="primary">Continuar</button>
  </form>`);
  const select=$('#payment-client');
  bindClientFinder(select,{search:clientSearch,label});
  $('#choose-payment').onsubmit=e=>{
    e.preventDefault();
    if(owner===companyId&&client(select.value))payment(select.value);
  };
}
function editProduct(id) {
  const p = db.products.find(p=>p.id===id) || {code:'',name:'',price:0};
  modal(id?'Editar producto':'Nuevo producto',`<form id="product-form">${field('Código *','code',p.code,'text','required')}${field('Descripción *','name',p.name,'text','required')}${field('Precio de lista ($) *','price',p.price,'number','required min="0" step="0.01"')}<div class="form-actions"><button class="primary">Guardar producto</button></div></form>`);
  $('#product-form').onsubmit = e => {e.preventDefault(); const f=new FormData(e.target);const record={id:id||uid(),code:f.get('code').trim(),name:f.get('name').trim(),price:round(Number(f.get('price')))};if(!record.name||!record.code)return;if(record.code.toLowerCase()!==p.code.toLowerCase() && db.products.some(p=>p.id!==id&&p.code.toLowerCase()===record.code.toLowerCase()))return alert('Ese código ya existe.');if(commit(n=>{const i=n.products.findIndex(x=>x.id===id);if(i<0)n.products.push(record);else n.products[i]=record;})){close();render();toast('Producto guardado');}};
}
function payment(id) {
  const c=client(id);if(!c)return;
  const owner=companyId;let sequence=0;
  modal(`Registrar pago · ${c.name}`,`<p>Saldo actual: <strong>${money(balance(id))}</strong></p><form id="payment-form">${field('Fecha de recepción del pago','date',date(),'date','required')}<h3>Medios de pago del recibo</h3><p class="help">Cargá cada medio por separado. Si hay una retención, elegí Retención e indicá el número de certificado en Referencia. Se suman en un único recibo y se descuentan una sola vez. Registrar un eCheq no controla su acreditación bancaria.</p><div id="payment-tenders"></div><button type="button" id="add-tender">+ Agregar otro medio de pago</button><p class="balance">Total aplicado: <span id="payment-total">${money(0)}</span></p>${field('Observaciones (opcional)','note','','text','placeholder="Detalle del pago…"')}<div class="form-actions"><button class="primary">Guardar pago y recibo</button></div></form>`);
  $('#payment-form').insertAdjacentHTML('afterbegin','<p class="help">Pago a cuenta: se aplica primero al saldo inicial y después a las facturas más antiguas por fecha de emisión. No afecta los pedidos.</p>');
  const total=()=>{$('#payment-total').textContent=money(round([...document.querySelectorAll('#payment-tenders [name="amount"]')].reduce((sum,input)=>sum+(Number(input.value)||0),0)));};
  const add=()=>{
    if(document.querySelectorAll('.payment-tender').length>=50)return toast('Podés incluir hasta 50 medios por recibo.');
    const i=sequence++,input=(label,name,type='text',extra='')=>field(label,`${name}-${i}`,'',type,extra).replace(`name="${name}-${i}"`,`name="${name}"`);
    $('#payment-tenders').insertAdjacentHTML('beforeend',`<section class="panel payment-tender" style="margin-bottom:12px"><div class="form-grid"><div class="field"><label for="method-${i}">Medio de pago</label><select id="method-${i}" name="method">${PAYMENT_METHODS.map(m=>`<option>${m}</option>`).join('')}</select></div>${input('Importe ($)','amount','number','required min="0.01" step="0.01"')}${input('Referencia (cheque, transferencia o certificado de retención)','reference','text','maxlength="150"')}${input('Banco (opcional)','bank','text','maxlength="100"')}${input('Vencimiento del cheque (opcional)','due','date')}</div><button type="button" data-remove-tender>Quitar este medio</button></section>`);
    if(i===0)$('#amount-0').id='amount';total();
  };
  $('#add-tender').onclick=add;
  $('#payment-tenders').oninput=total;
  $('#payment-tenders').onclick=e=>{const b=e.target.closest('[data-remove-tender]');if(!b)return;if(document.querySelectorAll('.payment-tender').length===1)return toast('El recibo necesita al menos un medio de pago.');b.closest('.payment-tender').remove();total();};
  add();
  $('#payment-form').onsubmit=e=>{
    e.preventDefault();if(owner!==companyId)return;const f=new FormData(e.target);
    const methods=f.getAll('method'),references=f.getAll('reference'),banks=f.getAll('bank'),dues=f.getAll('due');
    const tenders=f.getAll('amount').map((v,i)=>({method:methods[i],amount:round(Number(v)),reference:String(references[i]||'').trim(),bank:String(banks[i]||'').trim(),due:String(dues[i]||'')}));
    const amount=round(tenders.reduce((sum,t)=>sum+t.amount,0));
    if(!validTenders(tenders,amount))return alert('Revisá los importes. Cada medio debe ser mayor a cero; los eCheq y cheques necesitan su número o referencia.');
    const before=balance(id),after=round(before-amount);if(!Number.isFinite(before)||!Number.isFinite(after))return alert('Revisá los importes de la cuenta.');
    const record={id:uid(),clientId:id,amount,date:f.get('date'),note:f.get('note').trim(),receipt:{number:Math.max(0,...db.payments.map(p=>p.receipt?.number||0))+1,balanceBefore:before,balanceAfter:after,issuedAt:new Date().toISOString(),companyName:companyNames[companyId],clientName:c.name,clientPhone:c.phone,clientAddress:c.address,clientCuit:c.cuit||'',clientZone:c.zone||'',clientEmail:c.email||'',tenders,applications:paymentApplications(id,amount)}};
    snapshotSalesRepPayment(db,record);
    const paymentFee = commissionTerms(c);
    if (paymentFee) record.commission = paymentFee;
    if(commit(n=>n.payments.push(record))){render();modal('Pago registrado',`<p>Se aplicó <strong>${money(amount)}</strong> a la cuenta de ${esc(c.name)}.</p>${record.commission?.mode==='payment'?`<p class="notice">Comisión de esta cobranza (${esc(record.commission.rate)} %): <strong>${money(round(amount*record.commission.rate/100))}</strong></p>`: db.commissionMode==='invoice'?' <p class="help">Esta empresa liquida sobre factura; el pago no genera otra comisión.</p>':' <p class="notice">Este cobro no tiene comisión asignada. Revisá la modalidad de la empresa y el porcentaje del cliente. Podés asignarla en Cheques y Comisiones sin volver a cargar el pago.</p>'}<div class="order-summary"><div class="summary-row"><span>Saldo anterior</span><span>${money(before)}</span></div><div class="summary-row total"><span>Saldo restante</span><span>${money(after)}</span></div></div><p class="help">Saldo positivo: pendiente de cobro. Saldo negativo: a favor del cliente. Saldos al momento de registrar este pago.</p><button class="primary" data-receipt="${esc(record.id)}">Descargar recibo PDF #${record.receipt.number}</button>`);}
  };
}
function voidPayment(id) {
  const p=db.payments.find(p=>p.id===id);if(!p||p.voidedAt)return;
  const owner=companyId;
  modal('¿Borrar este pago?',`<p>Cliente: <strong>${esc(client(p.clientId)?.name)}</strong><br>Fecha: ${prettyDate(p.date)}<br>Importe: <strong>${money(p.amount)}</strong></p><p class="notice">El pago quedará <strong>anulado</strong> y dejará de descontarse del saldo. Las facturas pendientes se recalcularán. Se conserva el historial y el número del recibo no se reutiliza.</p><p>Saldo actual: ${money(balance(p.clientId))}<br>Saldo después de anular: <strong>${money(round(balance(p.clientId)+p.amount))}</strong></p><p class="help">Si ya entregaste el recibo, informá su anulación al cliente. Los PDF descargados anteriormente no se pueden modificar.</p><div class="form-actions"><button id="cancel-void-payment">Cancelar</button><button id="confirm-void-payment" style="background:#a13f2c;color:white">Sí, borrar pago</button></div>`);
  $('#cancel-void-payment').onclick=close;
  $('#confirm-void-payment').onclick=()=>{
    if(owner!==companyId)return;
    const current=db.payments.find(item=>item.id===id);if(!current||current.voidedAt)return;
    if(commit(next=>{next.payments.find(item=>item.id===id).voidedAt=new Date().toISOString();})){close();view='cuentas';render();toast('Pago anulado. Saldo y facturas recalculados.');}
  };
}
function editPayment(id) {
  const p=db.payments.find(x=>x.id===id);if(!p||p.voidedAt)return;
  const c=client(p.clientId);if(!c)return;
  const owner=companyId;
  const originalTenders=p.receipt?.tenders?.length?structuredClone(p.receipt.tenders):[{method:'Efectivo',amount:p.amount,reference:'',bank:'',due:''}];
  let sequence=originalTenders.length;
  const tenderHtml=(t,i)=>`<section class="panel payment-tender" style="margin-bottom:12px"><div class="form-grid"><div class="field"><label for="method-${i}">Medio de pago</label><select id="method-${i}" name="method">${PAYMENT_METHODS.map(m=>`<option ${m===t.method?'selected':''}>${m}</option>`).join('')}</select></div><div class="field"><label for="amount-${i}">Importe ($)</label><input id="amount-${i}" name="amount" type="number" min="0.01" step="0.01" value="${esc(t.amount)}" required></div><div class="field"><label for="reference-${i}">Referencia (cheque, transferencia o certificado de retención)</label><input id="reference-${i}" name="reference" maxlength="150" value="${esc(t.reference||'')}"></div><div class="field"><label for="bank-${i}">Banco (opcional)</label><input id="bank-${i}" name="bank" maxlength="100" value="${esc(t.bank||'')}"></div><div class="field"><label for="due-${i}">Vencimiento del cheque (opcional)</label><input id="due-${i}" name="due" type="date" value="${esc(t.due||'')}"></div></div><button type="button" data-remove-tender>Quitar este medio</button></section>`;
  modal(`Editar pago · ${c.name}`,`<p>Saldo actual: <strong>${money(balance(id))}</strong>${p.receipt?` · Recibo #${p.receipt.number}`:''}</p><p class="help">Se corrige el mismo pago: no se crea un recibo nuevo. Si ya entregaste el recibo anterior, descargá el corregido.</p><form id="payment-edit-form">${field('Fecha de recepción del pago','date',p.date,'date','required')}<h3>Medios de pago del recibo</h3><p class="help">Cargá cada medio por separado. Si hay una retención, elegí Retención e indicá el número de certificado en Referencia. Se suman en un único recibo y se descuentan una sola vez.</p><div id="payment-tenders">${originalTenders.map(tenderHtml).join('')}</div><button type="button" id="add-tender">+ Agregar otro medio de pago</button><p class="balance">Total aplicado: <span id="payment-total">${money(p.amount)}</span></p>${field('Observaciones (opcional)','note',p.note,'text','placeholder="Detalle del pago…"')}<div class="form-actions"><button class="primary">Guardar cambios</button></div></form>`);
  const total=()=>{$('#payment-total').textContent=money(round([...document.querySelectorAll('#payment-tenders [name="amount"]')].reduce((sum,input)=>sum+(Number(input.value)||0),0)));};
  const add=()=>{
    if(document.querySelectorAll('.payment-tender').length>=50)return toast('Podés incluir hasta 50 medios por recibo.');
    const i=sequence++;
    $('#payment-tenders').insertAdjacentHTML('beforeend',tenderHtml({method:'Efectivo',amount:'',reference:'',bank:'',due:''},i));
    total();
  };
  $('#add-tender').onclick=add;
  $('#payment-tenders').oninput=total;
  $('#payment-tenders').onclick=e=>{const b=e.target.closest('[data-remove-tender]');if(!b)return;if(document.querySelectorAll('.payment-tender').length===1)return toast('El recibo necesita al menos un medio de pago.');b.closest('.payment-tender').remove();total();};
  $('#payment-edit-form').onsubmit=e=>{
    e.preventDefault();if(owner!==companyId)return;const f=new FormData(e.target);
    const methods=f.getAll('method'),references=f.getAll('reference'),banks=f.getAll('bank'),dues=f.getAll('due');
    const tenders=f.getAll('amount').map((v,i)=>({method:methods[i],amount:round(Number(v)),reference:String(references[i]||'').trim(),bank:String(banks[i]||'').trim(),due:String(dues[i]||'')}));
    const amount=round(tenders.reduce((sum,t)=>sum+t.amount,0));
    if(!validTenders(tenders,amount))return alert('Revisá los importes. Cada medio debe ser mayor a cero; los eCheq y cheques necesitan su número o referencia.');
    const current=db.payments.find(x=>x.id===id);if(!current||current.voidedAt)return;
    const record={...current,date:f.get('date'),note:String(f.get('note')||'').trim(),amount};
    if(current.receipt){
      record.receipt={...current.receipt,tenders,applications:paymentApplications(current.clientId,amount,current.id,current.id),balanceAfter:round(current.receipt.balanceBefore-amount),editedAt:new Date().toISOString()};
    }
    refreshSalesRepPayment(db,record,current);
    if(commit(n=>{const index=n.payments.findIndex(x=>x.id===id);if(index>=0)n.payments[index]=record;})){
      close();view='cuentas';render();toast('Pago corregido. Saldos y recibo recalculados.');
    }
  };
}
const ORDER_PRODUCT_PAGE_SIZE = 60;
function buildOrderProductLookup(products) {
  const byCode = new Map(), byId = new Map();
  const searchRows = products.map(product=>{
    const normalizedCode = String(product.code).trim().toLowerCase();
    if(normalizedCode) byCode.set(normalizedCode, byCode.has(normalizedCode) ? null : product);
    byId.set(product.id,product);
    return {product,text:`${product.code} ${product.name}`.toLowerCase()};
  });
  return {
    exact: code=>byCode.get(code),
    byId: id=>byId.get(id),
    search: q=>q ? searchRows.filter(row=>row.text.includes(q)).map(row=>row.product) : products
  };
}
// Web Speech on mobile may insert punctuation without the user saying it.
function parseSpokenOrder(heard) {
  const phrase = String(heard || '').trim().toLowerCase().replace(/^[¿¡]+|[.!?]+$/g, '').trim();
  const explicit = phrase.match(/^(?:(?:c[oó]digo|art[ií]culo|producto)(?:\s*:\s*|\s+))?([a-z0-9_-]+)(?:\s*[,;:]\s*|\s+)(?:cantidad(?:\s+de)?|por|x)(?:\s*:\s*|\s+)([a-záéíóú]+|\d+(?:[.,]\d{1,3})?)$/i);
  const match = explicit;
  if (!match) return null;
  const units = {un:1,uno:1,una:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,once:11,doce:12,trece:13,catorce:14,quince:15,dieciseis:16,dieciséis:16,diecisiete:17,dieciocho:18,diecinueve:19,veinte:20};
  const raw = match[2];
  const qty = /^\d/.test(raw) ? Number(raw.replace(',', '.')) : units[raw];
  if (!Number.isFinite(qty) || qty <= 0 || qty > 1000000) return null;
  return {code:match[1],qty};
}
// A dictated code may be split by the speech engine: "100 15" means 10015.
function resolveSpokenCode(heard, exactProduct) {
  const raw = String(heard || '').trim().toLowerCase().replace(/^[¿¡]+|[.!?]+$/g,'').trim()
    .replace(/^(?:c[oó]digo|art[ií]culo|producto)(?:\s*:\s*|\s+)/i,'');
  if (!/^[a-z0-9_-]+(?:\s+[a-z0-9_-]+)*$/i.test(raw)) return null;
  const parts = raw.split(/\s+/);
  if (parts.length > 1 && parts.some(part => ['cantidad','por','x'].includes(part))) return null;
  const joined = parts.join('');
  const compact = exactProduct(joined);
  if (raw === joined) return compact || null;
  const spaced = exactProduct(raw);
  if (compact === null || spaced === null || (compact && spaced && compact.id !== spaced.id)) return null;
  return compact || spaced || null;
}
function newOrder(id) {
  const original=id?db.orders.find(o=>o.id===id):null;if(id&&!original)return;
  if(!db.clients.length||(!original&&!db.products.length)){toast('Primero cargá al menos un cliente y un producto.');return;}
  const owner=companyId;
  let lines=original?structuredClone(original.lines):[];
  // Android tablets can identify as Linux when Chrome requests the desktop site.
  const platform = navigator.userAgentData?.platform || '';
  const isAndroid = /Android/i.test(navigator.userAgent) ||
    platform === 'Android' ||
    (/Linux/i.test(platform || navigator.userAgent) && navigator.maxTouchPoints > 0 &&
      window.matchMedia('(any-pointer: coarse)').matches);
  const quickFormAttribute = isAndroid ? 'form="quick-order-entry"' : '';
  modal('Nuevo pedido',`${isAndroid ? '<form id="quick-order-entry" hidden><button type="submit" formnovalidate></button></form>' : ''}<form id="order-form"><div class="form-grid"><div class="field"><label for="order-client">Cliente</label><div style="display:flex;gap:.4rem"><select style="min-width:0;flex:1" id="order-client" required><option value="">Seleccionar cliente…</option>${db.clients.map(c=>`<option value="${esc(c.id)}">${esc(c.name)} · ${c.discount}% dto.</option>`).join('')}</select><button type="button" id="find-client" aria-controls="client-finder" aria-expanded="false">Buscar</button></div><div id="client-finder" hidden><input id="client-query" aria-label="Buscar cliente por nombre" placeholder="Escribí parte del nombre…"><div id="client-matches" style="max-height:12rem;overflow:auto"></div></div></div>${field('Fecha','order-date',date(),'date','required')}${deliveryLocationPicker('order-delivery-location')}${field('Dirección de entrega','order-delivery-address','','text','maxlength="250" placeholder="Solo para este pedido"')}${field('Transporte del pedido','order-transport','','text','maxlength="150"')}</div><div class="field"><label for="product-search">Buscar un producto</label><input id="product-search" ${quickFormAttribute} placeholder="Código o descripción…"><div class="actions"><button type="button" id="dictate-order" aria-controls="voice-order-status">🎙 Dictar artículos</button><span class="help" id="voice-order-status" role="status">Decí el código completo, por ejemplo 10015. Después indicá cantidad. También podés decir código 10015, cantidad 2.</span></div><div id="voice-order-editor" hidden><label for="voice-order-text">Texto del dictado (podés corregirlo)</label><div style="display:flex;gap:.4rem;flex-wrap:wrap"><input id="voice-order-text" style="flex:1;min-width:10rem" placeholder="10015" autocomplete="off" maxlength="150"><button type="button" id="voice-order-add">Agregar dictado</button></div></div><button type="button" id="exact-product" hidden></button><select id="add-product" aria-label="Agregar producto" aria-describedby="order-product-count"></select><p id="order-product-count" class="help" role="status" hidden></p><div id="order-product-pages" hidden><div class="actions"><button type="button" id="order-products-prev">Productos anteriores</button><button type="button" id="order-products-next">Ver más productos</button></div></div></div><div id="order-lines"></div><div class="order-summary" id="order-summary"></div>${field('Notas del pedido','order-notes')}<div class="form-actions"><button id="save-order" class="primary">Guardar pedido</button></div></form>`);
  const preview = $('#exact-product');
  const productLookup = buildOrderProductLookup(db.products);
  const exactProduct = productLookup.exact;
  function focusQuantity(index) {
    draw();
    const quantity = $('#order-lines').querySelector('[data-qty="' + index + '"]');
    quantity.focus();
    quantity.select();
  }
  const productSelect=$('#add-product'), countHint=$('#order-product-count');
  const productPages=$('#order-product-pages'), prevProducts=$('#order-products-prev'), nextProducts=$('#order-products-next');
  let lastProductQuery, productMatches=[], productPage=0;
  function options() {
    const query=$('#product-search').value.trim().toLowerCase();
    if(query!==lastProductQuery) {
      lastProductQuery=query;
      productMatches=productLookup.search(query);
      productPage=0;
    }
    const start=productPage*ORDER_PRODUCT_PAGE_SIZE;
    const visible=productMatches.slice(start,start+ORDER_PRODUCT_PAGE_SIZE);
    productSelect.innerHTML='<option value="">+ Elegir producto para agregar…</option>'+
      visible.map(p=>`<option value="${esc(p.id)}">${esc(p.code)} · ${esc(p.name)} · ${money(p.price)}</option>`).join('');
    const showPages=productMatches.length>ORDER_PRODUCT_PAGE_SIZE;
    countHint.hidden=!showPages && productMatches.length!==0;
    countHint.textContent=showPages ? `Resultados ${start+1} a ${start+visible.length} de ${productMatches.length}. También podés buscar por código.`
      : productMatches.length ? '' : 'No hay productos que coincidan.';
    productPages.hidden=!showPages;
    prevProducts.disabled=productPage===0;
    nextProducts.disabled=start+visible.length>=productMatches.length;
    const match=exactProduct(query);
    preview.hidden=!match;
    preview.textContent=match ? `${match.code} · ${match.name} · ${money(match.price)}` : '';
  }
  prevProducts.onclick=()=>{if(productPage>0){productPage--;options();}};
  nextProducts.onclick=()=>{if((productPage+1)*ORDER_PRODUCT_PAGE_SIZE<productMatches.length){productPage++;options();}};
  if(original){$('#modal-title').textContent=`${companyNames[companyId]} · Editar pedido #${original.number}`;$('#order-client').value=original.clientId;$('#order-date').value=original.date;$('#order-notes').value=original.notes;$('#order-form').insertAdjacentHTML('afterbegin','<p class="notice">Se conservan los precios y el descuento originales del pedido. Los productos nuevos usan el precio actual del catálogo. Si cambiás de cliente, se aplica el descuento actual del nuevo cliente. Los PDF ya enviados no se modifican: descargá una nueva copia después de guardar.</p>');}
  const orderClient = $('#order-client');
  const deliveryAddress = $('#order-delivery-address');
  const transport = $('#order-transport');
  let deliveryClientId = orderClient.value;
  if (original) {
    deliveryAddress.value = deliveryForOrder(original, client(original.clientId));
    transport.value = original.transport ?? '';
  }
  const refreshDeliveryLocations = bindDeliveryLocationPicker($('#order-delivery-location'), deliveryAddress);
  refreshDeliveryLocations(client(deliveryClientId));
  function updateDelivery() {
    if (deliveryClientId === orderClient.value) return;
    deliveryClientId = orderClient.value;
    const customer = client(deliveryClientId);
    deliveryAddress.value = defaultDeliveryAddress(customer);
    transport.value = customer?.transport || '';
    refreshDeliveryLocations(customer);
  }
  const totals=()=>{const selected=$('#order-client').value;const discount=original&&selected===original.clientId?original.discount:client(selected)?.discount||0;const subtotal=round(lines.reduce((s,l)=>s+round(l.price*l.qty),0));const discountAmount=round(subtotal*discount/100);return {subtotal,discount,discountAmount,total:round(subtotal-discountAmount)};};
  const summary=()=>{const t=totals();$('#order-summary').innerHTML=`<div class="summary-row"><span>Subtotal de lista</span><span>${money(t.subtotal)}</span></div><div class="summary-row"><span>Descuento del cliente (${t.discount}%)</span><span>− ${money(t.discountAmount)}</span></div><div class="summary-row total"><span>Total</span><span>${money(t.total)}</span></div><p class="help">Este pedido no suma deuda ni genera una factura. Las facturas ya emitidas se cargan por separado en Cuenta corriente.</p>`;};
  const draw=()=>{$('#order-lines').innerHTML=lines.map((l,i)=>`<div class="order-line"><span>${esc(l.name)}</span><input ${isAndroid ? 'type="text" inputmode="decimal" enterkeyhint="go"' : 'type="number" enterkeyhint="next"'} ${quickFormAttribute} aria-label="Cantidad de ${esc(l.name)}" min="0.001" step="0.001" value="${l.qty}" data-qty="${i}" required><span class="line-price">${money(l.price)} c/u</span><button type="button" class="icon" data-remove="${i}" aria-label="Quitar ${esc(l.name)}">✕</button>${isAndroid ? '<button type="button" class="order-next-code" data-next-code>Siguiente código</button>' : ''}</div>`).join('');summary();};
  bindClientFinder($('#order-client'));
  const search = $('#product-search');
  search.setAttribute('enterkeyhint', isAndroid ? 'go' : 'next');
  if (isAndroid) {
    // Re-enable the on-screen keyboard when the user taps the code field.
    search.addEventListener('pointerdown', () => search.removeAttribute('inputmode'));
    search.addEventListener('blur', () => search.removeAttribute('inputmode'));
  }
  // Dictado opcional: jamás guarda ni factura por sí solo.
  // El navegador solicita permiso del micrófono; los resultados pueden contener errores.
  const voiceButton = $('#dictate-order');
  const voiceStatus = $('#voice-order-status');
  const voiceEditor = $('#voice-order-editor'), voiceText = $('#voice-order-text'), voiceAdd = $('#voice-order-add');
  const SpeechEngine = window.SpeechRecognition || window.webkitSpeechRecognition;
  let voiceListening = false, voiceSession = null;
  function revealVoiceText(heard) {
    voiceText.value = heard;
    voiceEditor.hidden = false;
  }
  function acceptVoiceText(heard) {
    if (owner !== companyId || !voiceButton.isConnected || !document.getElementById('order-form')) return;
    const command = parseSpokenOrder(heard);
    if (!command) {
      const bySpokenCode = resolveSpokenCode(heard, exactProduct);
      if (!bySpokenCode) {
        voiceStatus.textContent = 'Escuché: «' + heard + '». No encontré un código único. Corregí el código completo.';
        revealVoiceText(heard);
        return;
      }
      // Same workflow as entering an exact code with Enter: quantity is
      // selected for the user immediately, never inferred from split digits.
      lines.push({productId:bySpokenCode.id,code:bySpokenCode.code,name:bySpokenCode.name,price:bySpokenCode.price,qty:1});
      focusQuantity(lines.length - 1);
      voiceStatus.textContent = 'Escuché: «' + heard + '». Agregado: ' + bySpokenCode.code + ' · ' + bySpokenCode.name + '. Indicá la cantidad.';
      voiceText.value = '';
      voiceEditor.hidden = true;
      return;
    }
    const product = exactProduct(command.code);
    const qty = command.qty;
    if (!product) {
      voiceStatus.textContent = 'Escuché: «' + heard + '». No encontré un código único. No agregué nada.';
      revealVoiceText(heard);
      return;
    }
    const existing = lines.find(line => line.productId === product.id);
    if (existing) existing.qty = Math.round((existing.qty + qty) * 1000) / 1000;
    else lines.push({productId:product.id,code:product.code,name:product.name,price:product.price,qty});
    draw();
    voiceStatus.textContent = 'Escuché: «' + heard + '». Agregado: ' + product.code + ' · ' + product.name + ' · cantidad ' + qty + (existing ? ' (total en línea: ' + existing.qty + ')' : '') + '. Revisá antes de guardar.';
    voiceText.value = '';
    voiceEditor.hidden = true;
  }
  voiceAdd.onclick = () => {
    if (voiceListening || voiceEditor.hidden) return;
    acceptVoiceText(voiceText.value.trim());
  };
  voiceText.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      voiceAdd.onclick();
    }
  };
  if (!SpeechEngine) {
    voiceButton.disabled = true;
    voiceStatus.textContent = 'El micrófono del navegador no está disponible. Podés usar el dictado del teclado en este campo.';
    revealVoiceText('');
  } else {
    // Recreate the recognizer per tap. Some mobile engines do not reliably
    // restart a previous instance or deliver its final end event promptly.
    function finishVoice(session) {
      if (voiceSession !== session) return false;
      clearTimeout(session.timer);
      voiceSession = null;
      voiceListening = false;
      if (voiceButton.isConnected) {
        voiceButton.disabled = false;
        voiceButton.textContent = '🎙 Dictar otro artículo';
      }
      return true;
    }
    function noVoiceText(session, message) {
      if (!finishVoice(session) || !voiceButton.isConnected || owner !== companyId) return;
      voiceStatus.textContent = message;
      revealVoiceText('');
    }
    voiceButton.onclick = () => {
      if (voiceListening && voiceSession) {
        const session = voiceSession;
        voiceButton.textContent = 'Procesando dictado…';
        voiceButton.disabled = true;
        // A stopped recognition can fail to emit end on some mobile engines.
        session.timer = setTimeout(() => {
          noVoiceText(session, 'No llegó ningún texto del micrófono. Probá otro dictado o usá el teclado.');
          try { session.recognition.abort?.(); } catch {}
        }, 10000);
        try { session.recognition.stop(); }
        catch { noVoiceText(session, 'No se pudo terminar el dictado. Probá de nuevo.'); }
        return;
      }
      let recognition;
      try { recognition = new SpeechEngine(); }
      catch { voiceStatus.textContent = 'No se pudo iniciar el micrófono. Usá el dictado del teclado.'; revealVoiceText(''); return; }
      const session = {recognition,timer:null};
      voiceSession = session;
      voiceListening = true;
      voiceEditor.hidden = true;
      voiceText.value = '';
      voiceButton.textContent = 'Detener dictado';
      voiceStatus.textContent = 'Escuchando… Decí el código completo, por ejemplo 10015.';
      recognition.lang = 'es-AR';
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = event => {
        if (voiceSession !== session || owner !== companyId || !voiceButton.isConnected) return;
        const index = event.resultIndex ?? 0;
        const result = event.results?.[index];
        if (result?.isFinal === false) return;
        const heard = result?.[0]?.transcript?.trim() || '';
        // Release the button even if Safari never emits onend.
        if (!finishVoice(session)) return;
        try { recognition.stop(); } catch {}
        acceptVoiceText(heard);
      };
      recognition.onerror = event => {
        const kind = event.error === 'not-allowed' ? 'Permiso del micrófono denegado.' : 'No se pudo reconocer el dictado.';
        noVoiceText(session, kind + ' Podés usar el dictado del teclado en el campo de texto.');
      };
      recognition.onend = () => {
        noVoiceText(session, 'No llegó ningún texto del micrófono. Podés usar el dictado del teclado en el campo.');
      };
      try { recognition.start(); }
      catch { noVoiceText(session, 'No se pudo iniciar el micrófono. Podés usar el dictado del teclado.'); }
    };
  }
  preview.onclick = () => addExactProduct();
  search.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    if (!event.repeat) addExactProduct();
  };
  function addExactProduct() {
    const code = search.value.trim().toLowerCase();
    const product = exactProduct(code);
    if (!product) {
      alert('Ingresá el código exacto o elegí el artículo de la lista.');
      return;
    }
    lines.push({productId:product.id, code:product.code, name:product.name, price:product.price, qty:1});
    focusQuantity(lines.length - 1);
  }
  $('#order-lines').onkeydown = event => {
    const quantity = event.target;
    if (event.key !== 'Enter' || quantity.dataset.qty === undefined) return;
    event.preventDefault();
    if (!event.repeat && !event.isComposing) confirmQuantity(quantity);
  };
  const numericQuantity = document.createElement('input');
  numericQuantity.type = 'number';
  numericQuantity.min = '0.001';
  numericQuantity.step = '0.001';
  numericQuantity.required = true;
  function quantityValue(quantity) {
    if (!isAndroid) return quantity.valueAsNumber;
    numericQuantity.value = quantity.value.trim().replace(',', '.');
    return numericQuantity.validity.valid ? numericQuantity.valueAsNumber : NaN;
  }
  function validQuantity(quantity) {
    if (isAndroid) {
      quantity.setCustomValidity(Number.isFinite(quantityValue(quantity))
        ? '' : 'Ingresá una cantidad mayor que cero con hasta tres decimales.');
    }
    return quantity.reportValidity();
  }
  function confirmQuantity(quantity, openKeyboard = false) {
    if (!validQuantity(quantity)) return false;
    lines[Number(quantity.dataset.qty)].qty = quantityValue(quantity);
    summary();
    search.value = '';
    productPage = 0;
    options();
    if (isAndroid && !openKeyboard) {
      search.setAttribute('inputmode', 'none');
    }
    search.focus();
    return true;
  }
  if (isAndroid) {
    const quickForm = $('#quick-order-entry');
    const orderForm = $('#order-form');
    const notes = $('#order-notes');
    const customer = $('#order-client');
    let manualFocus = false;
    let activeEntry;
    orderForm.addEventListener('pointerdown', () => { manualFocus = true; }, true);
    orderForm.addEventListener('keydown', event => {
      if (event.key === 'Tab') manualFocus = true;
    });
    orderForm.addEventListener('focusin', event => {
      const target = event.target;
      if (target === search || target.dataset.qty !== undefined) {
        activeEntry = target;
        manualFocus = false;
        return;
      }
      // Android can advance focus without an Enter event or a relatedTarget.
      if (!manualFocus && activeEntry?.dataset.qty !== undefined &&
          (target === notes || target === customer)) {
        const quantity = activeEntry;
        requestAnimationFrame(() => {
          const focused = document.activeElement;
          if (manualFocus || activeEntry !== quantity || !quantity.isConnected ||
              (focused !== notes && focused !== customer)) return;
          if (!confirmQuantity(quantity)) quantity.focus();
        });
        return;
      }
      activeEntry = undefined;
    });
    quickForm.addEventListener('submit', event => {
      event.preventDefault();
      if (activeEntry === search) addExactProduct();
      else if (activeEntry?.isConnected) confirmQuantity(activeEntry);
    });
  }
  $('#product-search').oninput=options;options();draw();
  orderClient.onchange = () => {
    updateDelivery();
    summary();
  };
  productSelect.onchange=e=>{const p=productLookup.byId(e.target.value);if(!p)return;const existing=lines.find(l=>l.productId===p.id);if(existing)existing.qty++;else lines.push({productId:p.id,code:p.code,name:p.name,price:p.price,qty:1});e.target.value='';focusQuantity(existing ? lines.indexOf(existing) : lines.length - 1);};
  $('#order-lines').oninput=e=>{if(e.target.dataset.qty!==undefined){e.target.setCustomValidity('');lines[Number(e.target.dataset.qty)].qty=quantityValue(e.target)||0;summary();}};
  $('#order-lines').onclick = event => {
    const next = event.target.closest('[data-next-code]');
    if (next) {
      const quantity = next.closest('.order-line').querySelector('[data-qty]');
      if (!confirmQuantity(quantity, true)) quantity.focus();
      return;
    }
    const remove = event.target.closest('[data-remove]');
    if (remove) {
      lines.splice(Number(remove.dataset.remove), 1);
      draw();
    }
  };
  $('#order-form').onsubmit=e=>{e.preventDefault();if(owner!==companyId)return;if(original&&!db.orders.some(o=>o.id===original.id))return;if(!client($('#order-client').value))return alert('Seleccioná un cliente.');if(!lines.length)return alert('Agregá al menos un producto.');if(isAndroid && Array.from($('#order-lines').querySelectorAll('[data-qty]')).some(quantity => !validQuantity(quantity)))return;if(lines.some(l=>!Number.isFinite(l.qty)||l.qty<=0))return alert('Revisá las cantidades.');const t=totals();if(![t.subtotal,t.discountAmount,t.total].every(Number.isFinite))return alert('El importe es demasiado grande.');const requestedDelivery=deliveryAddress.value.trim();if(requestedDelivery.length>250)return alert('La dirección tiene que tener hasta 250 caracteres.');const record={...(original||{}),id:original?.id||uid(),number:original?.number||Math.max(0,...db.orders.map(o=>o.number))+1,clientId:$('#order-client').value,date:$('#order-date').value,deliveryAddress:requestedDelivery,transport:transport.value.trim(),lines:structuredClone(lines),...t,status:original?.status||'Pendiente',notes:$('#order-notes').value.trim()};if(!original&&client(record.clientId)?.salesRepId)record.salesRepId=client(record.clientId).salesRepId;if(commit(n=>{if(original)n.orders[n.orders.findIndex(o=>o.id===original.id)]=record;else n.orders.push(record);})){close();view='pedidos';render();toast(original?'Pedido actualizado. No afecta la cuenta corriente.':'Pedido guardado. No afecta la cuenta corriente.');}};
}
function defaultDeliveryAddress(customer) {
  return customer?.deliveryAddress?.trim() || customer?.address?.trim() || '';
}
function deliveryLocations(customer) {
  const habitual = defaultDeliveryAddress(customer);
  const second = customer?.secondDeliveryAddress?.trim() || '';
  return {
    habitual,
    second: second && second.toLocaleLowerCase('es') !== habitual.toLocaleLowerCase('es') ? second : '',
  };
}
function deliveryLocationPicker(id) {
  return `<div data-delivery-locations hidden><div class="field"><label for="${id}">Local de entrega</label><select id="${id}"></select></div></div>`;
}
function bindDeliveryLocationPicker(select, input) {
  let locations = {};
  const sync = () => {
    select.value = Object.keys(locations).find(key => locations[key] && locations[key] === input.value.trim()) || '';
  };
  input.addEventListener('input', sync);
  select.onchange = () => {
    if (select.value && locations[select.value]) input.value = locations[select.value];
  };
  return customer => {
    locations = deliveryLocations(customer);
    select.closest('[data-delivery-locations]').hidden = !locations.second;
    select.innerHTML = '<option value="">Otra dirección (escribila abajo)</option>' +
      (locations.habitual ? `<option value="habitual">Habitual: ${esc(locations.habitual)}</option>` : '') +
      (locations.second ? `<option value="second">Segundo local: ${esc(locations.second)}</option>` : '');
    sync();
  };
}
function deliveryForOrder(order, customer) {
  return order?.deliveryAddress?.trim() || defaultDeliveryAddress(customer);
}
function orderAddresses(order, customer) {
  const address = customer?.address?.trim();
  const delivery = deliveryForOrder(order, customer);
  const addresses = [];
  if (address && address !== delivery) addresses.push(['Dirección fiscal (facturación)', address]);
  if (delivery) addresses.push(['Dirección de entrega', delivery]);
  return addresses;
}
function deleteOrder(id) {
  const order = db.orders.find(o => o.id === id);
  if (!order) return;
  const owner = companyId;
  if (!window.confirm(`¿Eliminar el pedido #${order.number} de ${client(order.clientId)?.name || 'este cliente'}? Esta acción no se puede deshacer.`)) return;
  if (owner !== companyId || !db.orders.some(o => o.id === id)) return;
  if (commit(next => { next.orders = next.orders.filter(item => item.id !== id); })) {
    if ($('#modal').open) close();
    render();
    toast('Pedido eliminado.');
  }
}
function changeOrderDelivery(id) {
  const order = db.orders.find(o => o.id === id);
  if (!order) return;
  const owner = companyId;
  const customer = client(order.clientId);
  modal(`Dirección de entrega · Pedido #${order.number}`, `<form id="change-order-delivery-form">
    <p><strong>${esc(customer?.name || 'Cliente')}</strong></p>
    ${deliveryLocationPicker('change-order-delivery-location')}
    ${field('Dirección de entrega', 'change-order-delivery-address', deliveryForOrder(order, customer), 'text', 'maxlength="250" autocomplete="off"')}
    <p class="help">El cambio queda solo en este pedido. Si dejás el campo vacío, se usa la dirección habitual del cliente. Descargá el PDF de nuevo si ya lo habías generado.</p>
    <div class="form-actions"><button type="button" id="cancel-order-delivery">Cancelar</button><button class="primary">Guardar dirección</button></div>
  </form>`);
  const input = $('#change-order-delivery-address');
  bindDeliveryLocationPicker($('#change-order-delivery-location'), input)(customer);
  $('#cancel-order-delivery').onclick = () => showOrder(id);
  $('#change-order-delivery-form').onsubmit = event => {
    event.preventDefault();
    if (owner !== companyId) return;
    const current = db.orders.find(o => o.id === id);
    if (!current) return;
    const value = input.value.trim() || defaultDeliveryAddress(client(current.clientId));
    if (value.length > 250) {
      alert('La dirección tiene que tener hasta 250 caracteres.');
      return;
    }
    if (commit(next => { next.orders.find(o => o.id === id).deliveryAddress = value; })) {
      showOrder(id);
      toast('Dirección de entrega actualizada solo en este pedido.');
    }
  };
}
function showOrder(id) {
  const o=db.orders.find(o=>o.id===id);if(!o)return;
  const customer = client(o.clientId);
  const addresses = orderAddresses(o, customer);
  modal(`Pedido #${o.number}`,`${COMPANY_LOGOS[companyId] ? `<img class="company-logo" src="${COMPANY_LOGOS[companyId]}" alt="">` : ''}<p><strong>${esc(customer?.name)}</strong> · ${prettyDate(o.date)}</p>${addresses.map(([label, value]) => `<p><strong>${label}</strong> ${esc(value)}</p>`).join('')}<div class="actions"><button type="button" id="change-order-delivery">Cambiar dirección de entrega</button></div>${o.transport ? `<p><strong>Transporte</strong> ${esc(o.transport)}</p>` : ''}${table(['Producto','Cantidad','Precio de lista','Importe'],o.lines.map(l=>`<tr><td>${esc(l.code)} · ${esc(l.name)}</td><td>${l.qty}</td><td>${money(l.price)}</td><td>${money(round(l.price*l.qty))}</td></tr>`).join(''))}<div class="order-summary"><div class="summary-row"><span>Subtotal</span><span>${money(o.subtotal)}</span></div><div class="summary-row"><span>Descuento (${o.discount}%)</span><span>− ${money(o.discountAmount)}</span></div><div class="summary-row total"><span>Total</span><span>${money(o.total)}</span></div></div><p>${esc(o.notes)}</p><div class="field"><label for="status">Estado de preparación (no indica si está pagado)</label><select id="status">${['Pendiente','Preparado','Entregado'].map(s=>`<option ${s===o.status?'selected':''}>${s}</option>`).join('')}</select></div><div class="actions"><button id="save-status" class="primary">Guardar estado</button><button id="print-order">Imprimir / PDF</button><button type="button" id="delete-order">Borrar pedido</button></div>`);
  $('#change-order-delivery').onclick = () => changeOrderDelivery(id);
  $('#delete-order').onclick = () => deleteOrder(id);
  $('#save-status').onclick=()=>{const status=$('#status').value;if(commit(n=>n.orders.find(x=>x.id===id).status=status)){close();render();toast('Estado actualizado');}};
  $('#print-order').insertAdjacentHTML('beforebegin',`<button class="primary" data-pdf="${esc(id)}">Descargar PDF</button>`);
  $('#print-order').insertAdjacentHTML('beforebegin',`<button data-edit-order="${esc(id)}">Editar pedido</button>`);
  $('#print-order').textContent='Imprimir';$('#print-order').onclick=()=>window.print();
}
let pdfLibrary;
function loadPdfLibrary() {
  if(window.jspdf?.jsPDF)return Promise.resolve(window.jspdf.jsPDF);
  if(!pdfLibrary)pdfLibrary=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='jspdf.umd.min.js';
    const timer=setTimeout(()=>{script.remove();reject(Error('El lector PDF tardó demasiado. Revisá la conexión y volvé a intentar.'));},20000);
    script.onload=()=>{clearTimeout(timer);if(window.jspdf?.jsPDF)resolve(window.jspdf.jsPDF);else reject(Error('No se pudo iniciar el generador PDF.'));};
    script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error('No se pudo cargar el generador PDF local. Abrí la app con internet hasta que indique que está lista sin conexión.'));};
    document.head.append(script);
  }).catch(error=>{pdfLibrary=undefined;throw error;});
  return pdfLibrary;
}
async function loadCompanyLogo(id) {
  const logoSrc = COMPANY_LOGOS[id];
  if (!logoSrc) return null;
  const response = await fetch(logoSrc);
  if (!response.ok) throw Error('No se pudo cargar el logo de la empresa.');
  return new Uint8Array(await response.arrayBuffer());
}
function drawPdfCompanyLogo(doc, logo) {
  if (!logo) return 18;
  const {width, height} = doc.getImageProperties(logo);
  const logoWidth = 52;
  const logoHeight = logoWidth * height / width;
  doc.addImage(logo, 'PNG', 14, 12, logoWidth, logoHeight, 'company-logo');
  return 12 + logoHeight + 8;
}
function buildOrderPdf(order, customer, company, JsPDF, logo, compact = false) {
  const doc=new JsPDF({unit:'mm',format:'a4'});
  const rowLineHeight = compact ? 4 : 4.5;
  const rowGap = compact ? 2.5 : 6;
  const rowBottom = compact ? 265 - rowGap : 265;
  const rowStartSpace = compact ? rowLineHeight : 6;
  const totalsBottom = 270;
  const totalsHeight = compact ? 16 : 34;
  const text=value=>String(value??'').replace(/[\u00a0\u202f]/g,' ').replace(/\u2212/g,'-');
  const cash=n=>text(money(n));let y=18;
  doc.setProperties({title:`${company} - Pedido ${order.number}`,subject:'Pedido comercial, no válido como factura',author:company});
  const heading=()=>{
    const companyY = drawPdfCompanyLogo(doc, logo);
    doc.setTextColor(23,62,54);doc.setFont('helvetica','bold');doc.setFontSize(17);
    const companyLines=doc.splitTextToSize(text(company),180);doc.text(companyLines,14,companyY);y=companyY+2+companyLines.length*7;
    doc.setFontSize(12);doc.text(`PEDIDO #${order.number}`,14,y);doc.text(prettyDate(order.date),196,y,{align:'right'});y+=8;
    doc.setTextColor(35,55,47);doc.setFont('helvetica','normal');doc.setFontSize(10);
    const customerLines=doc.splitTextToSize(`Cliente: ${text(customer?.name||'Cliente')}`,182);doc.text(customerLines,14,y);y+=customerLines.length*5+3;
    if(customer?.cuit){doc.text(`CUIT: ${formatCuit(customer.cuit)}`,14,y);y+=5;}
    if(customer?.zone){const zones=doc.splitTextToSize(text(`Zona: ${customer.zone}`),182);doc.text(zones,14,y);y+=zones.length*5;}
    if(customer?.email){const emails=doc.splitTextToSize(text(`Email: ${customer.email}`),182);doc.text(emails,14,y);y+=emails.length*5;}
    for (const [label, value] of [...orderAddresses(order, customer), ['Transporte', order.transport]]) {
      if (!value) continue;
      const deliveryLines = doc.splitTextToSize(`${label}: ${text(value)}`, 182);
      doc.text(deliveryLines, 14, y);
      y += deliveryLines.length * 5;
    }
    doc.setFillColor(237,242,232);doc.rect(14,y-4,182,8,'F');doc.setFont('helvetica','bold');doc.setFontSize(9);
    doc.text('Código / descripción',16,y+1);doc.text('Cant.',105,y+1,{align:'right'});doc.text('Precio lista',148,y+1,{align:'right'});doc.text('Importe',194,y+1,{align:'right'});y+=12;
    doc.setFont('helvetica','normal');
  };
  const page=()=>{doc.addPage();heading();};
  heading();
  for(const line of order.lines){
    const description=doc.splitTextToSize(text(`${line.code} - ${line.name}`),78);let index=0;
    while(index<description.length){
      if (y + rowStartSpace > rowBottom) page();
      const available = Math.max(1, Math.floor((rowBottom - y) / rowLineHeight));
      const part = description.slice(index, index + available);
      doc.text(part,14,y);
      if(index===0){doc.setFontSize(8);doc.text(String(line.qty),105,y,{align:'right'});doc.text(cash(line.price),148,y,{align:'right'});doc.text(cash(round(line.price*line.qty)),196,y,{align:'right'});doc.setFontSize(9);}
      y+=part.length*rowLineHeight;index+=part.length;if(index<description.length)page();
    }
    doc.setDrawColor(225,230,222);doc.line(14,y,196,y);y+=rowGap;
  }
  if (compact) y += 3;
  if (y + totalsHeight > totalsBottom) page();
  doc.setFontSize(10);doc.text('Subtotal de lista',110,y);doc.text(cash(order.subtotal),196,y,{align:'right'});y+=7;
  doc.text(`Descuento (${order.discount}%)`,110,y);doc.text(`- ${cash(order.discountAmount)}`,196,y,{align:'right'});y+=9;
  doc.setFont('helvetica','bold');doc.setFontSize(13);doc.text('TOTAL',110,y);doc.text(cash(order.total),196,y,{align:'right'});y+=12;
  doc.setFont('helvetica','normal');doc.setFontSize(9);
  const notes=doc.splitTextToSize(text(order.notes?`Notas: ${order.notes}`:''),180);
  for(const note of notes){if(y+5>totalsBottom)page();doc.text(note,14,y);y+=5;}
  const pages=doc.getNumberOfPages();
  if (!compact && pages > 1) {
    const compactDoc = buildOrderPdf(order, customer, company, JsPDF, logo, true);
    if (compactDoc.getNumberOfPages() === 1) return compactDoc;
  }
  for(let i=1;i<=pages;i++){doc.setPage(i);doc.setTextColor(110);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.text('Importes en pesos argentinos. Pedido no válido como factura ni recibo de pago.',14,282);doc.text(`${i} / ${pages}`,196,288,{align:'right'});}
  return doc;
}
let orderPdfUrl;
function presentPdf(doc,filename,title) {
  const blob=doc.output('blob');
  if(orderPdfUrl)URL.revokeObjectURL(orderPdfUrl);orderPdfUrl=URL.createObjectURL(blob);
  modal(title,`<p>El PDF está listo. Tocá <strong>Abrir PDF</strong> y, en el iPad, usá <strong>Compartir → Guardar en Archivos</strong> o WhatsApp.</p><div class="actions"><a class="primary" style="display:inline-block;padding:13px 18px;border-radius:9px;text-decoration:none" href="${esc(orderPdfUrl)}" target="_blank" rel="noopener">Abrir PDF</a><a style="display:inline-block;padding:13px 18px;border:1px solid #d5ded5;border-radius:9px;color:#173e36;text-decoration:none" href="${esc(orderPdfUrl)}" download="${esc(filename)}">Guardar PDF</a><button id="share-order-pdf" hidden>Compartir PDF</button></div>`);
  const file=new File([blob],filename,{type:'application/pdf'});
  if(navigator.canShare?.({files:[file]})){$('#share-order-pdf').hidden=false;$('#share-order-pdf').onclick=()=>navigator.share({files:[file],title}).catch(error=>{if(error.name!=='AbortError')alert('No se pudo compartir. Usá Abrir PDF o Guardar PDF.');});}
}
function buildReceiptPdf(payment, customer, company, JsPDF, logo, issuer = [], statement = null) {
  const doc = new JsPDF({unit:'mm', format:'a4'}), r = payment.receipt;
  const left = 15, right = 195, width = right-left, bottom = 272;
  const ink = [29,33,39], muted = [82,94,108], green = [19,111,56], red = [156,31,33];
  const text = value => String(value??'').replace(/[\u00a0\u202f]/g,' ').replace(/\u2212/g,'-');
  const issueDate = value => new Date(value).toLocaleDateString('es-AR', {
    timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit', year:'numeric',
  });
  const title = r ? `Recibo de cobro N° ${r.number}` : 'Constancia de pago registrado';
  const customerName = r?.clientName || customer.name || 'Cliente';
  let y = 16;
  const style = (size, bold = false, color = ink) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const newPage = () => {
    doc.addPage();
    y = 16;
    style(11,true,payment.voidedAt ? red : ink);
    doc.text(payment.voidedAt ? `ANULADO - ${title}` : title,left,y);
    y += 8;
  };
  const line = (value, {size=9, bold=false, color=ink} = {}) => {
    const advance = size*.42+1;
    style(size,bold,color);
    for (const part of doc.splitTextToSize(text(value),width)) {
      if (y+advance > bottom) newPage();
      style(size,bold,color);
      doc.text(part,left,y+advance-1.4);
      y += advance;
    }
  };
  doc.setProperties({title:`${company} - ${payment.voidedAt ? 'ANULADO - ' : ''}${title}`,author:company,subject:'Cuenta corriente - comprobante no fiscal'});
  if (logo) {
    const dimensions = doc.getImageProperties(logo);
    const scale = Math.min(46/dimensions.width, 15/dimensions.height);
    doc.addImage(logo,'PNG',left,y,dimensions.width*scale,dimensions.height*scale);
    y += dimensions.height*scale+3;
  }
  line(company,{size:16,bold:true});
  issuer.forEach(value => line(value,{color:muted}));
  y += 5;
  line(title,{size:19,bold:true});
  if (payment.voidedAt) line(`ANULADO el ${issueDate(payment.voidedAt)}. Este documento no acredita un pago vigente.`,{size:11,bold:true,color:red});
  y += 3;
  line(customerName,{size:12,bold:true});
  const details = [
    ['Domicilio',r ? r.clientAddress : customer.address],
    ['Teléfono',r ? r.clientPhone : customer.phone],
    ['Zona',r?.clientZone ?? customer.zone],
    ['CUIT',r ? r.clientCuit : customer.cuit],
    ['Email',r ? r.clientEmail : customer.email],
  ];
  for (const [label,value] of details) {
    if (value) line(`${label}: ${label==='CUIT' ? formatCuit(value) : value}`,{color:muted});
  }
  y += 3;
  line(`Fecha de emisión: ${issueDate(r?.issuedAt ?? new Date())}   |   Cantidad de pagos: 1`,{bold:true});
  y += 5;

  const tableHeading = (labels, columns, numericFrom) => {
    doc.setFillColor(...ink);
    doc.rect(left,y,width,8,'F');
    style(8,true,[255,255,255]);
    let x = left;
    labels.forEach((label,i) => {
      const amount = i>=numericFrom;
      doc.text(label,amount ? x+columns[i]-2 : x+2,y+5,{align:amount ? 'right' : 'left'});
      x += columns[i];
    });
    y += 8;
  };
  const tableRow = (wrapped, labels, columns, numericFrom) => {
    const lines = Math.max(...wrapped.map(parts => parts.length));
    let offset = 0;
    while (offset<lines) {
      if (y+9>bottom) { newPage(); tableHeading(labels,columns,numericFrom); }
      const count = Math.min(lines-offset,Math.floor((bottom-y-4)/4));
      style(9);
      let x = left;
      wrapped.forEach((parts,j) => {
        const alignRight = j>=numericFrom;
        parts.slice(offset,offset+count).forEach((part,k) => {
          doc.text(part,alignRight ? x+columns[j]-2 : x+2,y+5+k*4,{align:alignRight ? 'right' : 'left'});
        });
        x += columns[j];
      });
      y += count*4+4;
      doc.setDrawColor(218,224,230);
      doc.line(left,y,right,y);
      offset += count;
    }
  };
  const columns = [15,24,27,38,44,32];
  const labels = ['Pago','Fecha del pago','Método','Referencia','Facturas cubiertas','Importe'];
  const applications = r?.applications ?? [];
  const invoices = applications.filter(application => application.type==='invoice').map(application => application.number);
  const tenders = r?.tenders?.length ? r.tenders : [{method:'Sin detalle', amount:payment.amount}];
  if (y+17 > bottom) newPage();
  tableHeading(labels,columns,5);
  tenders.forEach((tender,i) => {
    const reference = [tender.reference,tender.bank,tender.due && `Vence ${prettyDate(tender.due)}`].filter(Boolean).join('\n');
    const cells = [
      i===0 ? (r ? `N° ${r.number}` : 'Sin N°') : '',
      i===0 ? prettyDate(payment.date) : '',
      tender.method, reference || '-',
      i===0 ? (invoices.join(', ') || '-') : '',
      money(tender.amount),
    ];
    style(9);
    const wrapped = cells.map((value,j) => doc.splitTextToSize(text(value),columns[j]-4));
    if (i===0 && invoices.length) {
      const invoiceLines = [];
      let current = '';
      invoices.forEach((number,j) => {
        const entry = text(number)+(j<invoices.length-1 ? ',' : '');
        if (current && doc.getTextWidth(`${current} ${entry}`)>columns[4]-4) {
          invoiceLines.push(current);
          current = '';
        }
        const parts = doc.splitTextToSize(current ? `${current} ${entry}` : entry,columns[4]-4);
        invoiceLines.push(...parts.slice(0,-1));
        current = parts.at(-1);
      });
      wrapped[4] = [...invoiceLines,current];
    }
    tableRow(wrapped,labels,columns,5);
  });

  if (y+(r?.balanceAfter<0 ? 31 : 13)>bottom) newPage();
  style(12,true);
  doc.text(tenders.some(t=>t.method==='Retención')?'Total aplicado':'Total recibido',left+2,y+7);
  doc.text(text(money(payment.amount)),right-2,y+7,{align:'right'});
  y += 13;
  if (r?.balanceAfter<0) {
    doc.setFillColor(...green);
    doc.rect(right-94,y,94,15,'F');
    style(9,true,[255,255,255]);
    doc.text('Saldo a favor del cliente',right-91,y+5.5);
    doc.text(text(money(-r.balanceAfter)),right-3,y+11.5,{align:'right'});
    y += 18;
  }
  if (payment.note) line(`Detalle del pago: ${payment.note}`,{color:muted});
  if (applications.length) {
    if (y+17>bottom) newPage();
    line('Aplicación del pago',{bold:true});
    for (const application of applications) {
      const detail = application.type==='invoice'
        ? `Factura ${application.number} | Total ${money(application.invoiceAmount)} | Aplicado ${money(application.amount)} | Pendiente ${money(application.pendingAfter)}`
        : `${application.number}: ${money(application.amount)}`;
      line(detail,{color:muted});
    }
    line(`Total aplicado: ${money(applications.reduce((sum,a)=>sum+a.amount,0))}`,{bold:true});
  }
  y += 3;
  if (r) {
    line(`Saldo anterior: ${money(r.balanceBefore)}   |   Saldo restante: ${money(r.balanceAfter)}`,{bold:true});
    line('Saldos al registrar el pago. Saldo positivo: pendiente de cobro. Saldo negativo: a favor del cliente.',{size:8,color:muted});
  } else {
    line('Pago anterior a la función de recibos. No se dispone de los saldos históricos.',{color:muted});
  }
  if (payment.id) line(`ID de pago: ${payment.id}`,{size:8,color:muted});
  if (statement) {
    const movements = statement.rows.slice(1);
    const accountLabels = ['Fecha','Movimiento','Importe','Saldo'];
    const accountColumns = [24,92,32,32];
    if (y+32 > bottom) newPage();
    y += 4;
    line(`Movimientos de la cuenta corriente (${movements.length})`,{size:12,bold:true});
    line(`Estado de cuenta al generar esta copia: ${issueDate(statement.generatedAt)}`,{size:8,color:muted});
    y += 2;
    tableHeading(accountLabels,accountColumns,2);
    for (const movement of statement.rows) {
      const isCurrent = movement.paymentId === payment.id && movement.paymentId !== undefined;
      const amount = movement.date
        ? (movement.credit ? `- ${money(movement.credit)}` : `+ ${money(movement.debit)}`)
        : '-';
      const cells = [
        movement.date ? prettyDate(movement.date) : '-',
        isCurrent ? `${movement.detail} (este recibo)` : movement.detail,
        amount,
        money(movement.balance),
      ];
      style(9);
      tableRow(cells.map((value,j) => doc.splitTextToSize(text(value),accountColumns[j]-4)),accountLabels,accountColumns,2);
    }
    if (y+28 > bottom) newPage();
    y += 3;
    const invoiceCount = movements.filter(movement => movement.priority===0).length;
    line(`Total facturado (${invoiceCount}): ${money(statement.invoiceTotal)}`,{bold:true});
    line(`Total cobrado (${movements.length-invoiceCount}): ${money(statement.paymentTotal)}`,{bold:true});
    const balanceLabel = statement.balance<0 ? 'Saldo a favor actual'
      : statement.balance>0 ? 'Saldo pendiente actual' : 'Saldo actual';
    line(`${balanceLabel}: ${money(Math.abs(statement.balance))}`,{size:11,bold:true,color:statement.balance<0 ? green : ink});
  }
  const pages = doc.getNumberOfPages();
  for (let i=1;i<=pages;i++) {
    doc.setPage(i);
    style(8,false,payment.voidedAt ? red : muted);
    doc.text(payment.voidedAt ? 'ANULADO - Este documento no acredita un pago vigente.'
      : 'Comprobante interno de pago. No válido como factura fiscal. Importes en pesos argentinos.',left,283);
    doc.text(`${i} / ${pages}`,right,288,{align:'right'});
  }
  return doc;
}
async function downloadReceiptPdf(id,button) {
  const payment=db.payments.find(p=>p.id===id);if(!payment)return;
  const snapshot=structuredClone(payment),customer=structuredClone(client(payment.clientId)||{}),company=payment.receipt?.companyName||companyNames[companyId];
  const issuerId=companyId;
  const original=button?.textContent;if(button){button.disabled=true;button.textContent='Preparando…';}
  try{const statement=accountStatement(payment.clientId);
    const [JsPDF,logo]=await Promise.all([loadPdfLibrary(),loadCompanyLogo(issuerId).catch(()=>null)]);const doc=buildReceiptPdf(snapshot,customer,company,JsPDF,logo,RECEIPT_ISSUERS[issuerId],statement);const safeCompany=company.replace(/[^a-zA-Z0-9_-]/g,'-');presentPdf(doc,`${safeCompany}-recibo-${snapshot.receipt?.number||snapshot.id}.pdf`,'Recibo de cuenta corriente');}
  catch(error){alert(`No se pudo generar el recibo. ${error.message}`);}
  finally{if(button){button.disabled=false;button.textContent=original;}}
}
async function downloadOrderPdf(id,button) {
  const order=db.orders.find(o=>o.id===id);if(!order)return;
  const snapshot=structuredClone(order),customer=structuredClone(client(order.clientId)||{}),company=companyNames[companyId];
  const original=button?.textContent;if(button){button.disabled=true;button.textContent='Preparando…';}
  try{
    const [JsPDF, logo] = await Promise.all([loadPdfLibrary(), loadCompanyLogo(companyId)]);
    const doc = buildOrderPdf(snapshot, customer, company, JsPDF, logo);
    const safeCompany=company.replace(/[^a-zA-Z0-9_-]/g,'-');
    const filename=`${safeCompany}-pedido-${snapshot.number}.pdf`;
    presentPdf(doc,filename,`PDF del pedido #${snapshot.number}`);
  }catch(error){alert(`No se pudo generar el PDF. ${error.message}`);}
  finally{if(button){button.disabled=false;button.textContent=original;}}
}
function download(name,content,type) {const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=`empresa-${companyId}-${name}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function backupCounts(data) {
  const counts=Object.fromEntries(Object.keys(BACKUP_COLLECTIONS).map(key=>[key,data[key]?.length ?? 0]));
  if(data.salesReps!==undefined)counts.salesReps=data.salesReps.length;
  return counts;
}
async function sha256(value) {
  if (!globalThis.crypto?.subtle) throw Error('Abrí el CRM por HTTPS o localhost para verificar el respaldo.');
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function backupDigest({format,version,appVersion,company,companyName,createdAt,counts,data}) {
  const fields=[format,version,appVersion,company,createdAt,counts,data];
  if(isLocalCompanyId(company))fields.push(companyName);
  return sha256(fields);
}
async function makeBackup(data,company,createdAt = new Date().toISOString()) {
  validateBackup(data);
  const backup = {format:'cim-crm',version:BACKUP_VERSION,appVersion:CRM_VERSION,company,createdAt,counts:backupCounts(data),data};
  if(isLocalCompanyId(company)) {
    if(!validCompanyName(companyNames[company])) throw Error('No se encontró el nombre de la empresa.');
    backup.companyName=companyNames[company];
  }
  const checksum = await backupDigest(backup);
  return {...backup,checksum};
}
async function inspectBackup(raw) {
  const backup = JSON.parse(raw.replace(/^\uFEFF/,''));
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) throw Error('Estructura de respaldo incorrecta.');
  if (!Object.hasOwn(backup,'company')) {
    let counts;
    try { validateBackup(backup); counts = backupCounts(backup); } catch {}
    return {counts,blocked:'El respaldo no tiene identificación interna de empresa. Su origen requiere validación independiente antes de poder restaurarlo.'};
  }
  const source = Object.values(BACKUP_COMPANIES).find(company=>company.id===backup.company);
  const local = isLocalCompanyId(backup.company);
  if (!source && !local) return {blocked:'El identificador de empresa del respaldo es desconocido.'};
  if (local && !validCompanyName(backup.companyName)) throw Error('Nombre de empresa inválido en el respaldo.');
  if (backup.format!=='cim-crm' || backup.version!==BACKUP_VERSION ||
      typeof backup.appVersion!=='string' || !/^\d+$/.test(backup.appVersion)) throw Error('Formato o versión de respaldo incompatible.');
  const timestamp = new Date(backup.createdAt);
  if (typeof backup.createdAt!=='string' || !Number.isFinite(timestamp.getTime()) ||
      timestamp.toISOString()!==backup.createdAt) throw Error('Fecha de respaldo inválida.');
  validateBackup(backup.data);
  const counts = backupCounts(backup.data);
  if (!backup.counts || Object.keys(backup.counts).length!==Object.keys(counts).length ||
      Object.keys(counts).some(key=>backup.counts[key]!==counts[key])) throw Error('Los conteos del respaldo no coinciden con sus datos.');
  if (backup.checksum!==await backupDigest(backup)) throw Error('La huella de integridad del respaldo no coincide.');
  return {source:source ?? {id:backup.company,name:backup.companyName},backup,counts,newCompany:local&&!source};
}
function recoveryPrefix(key) { return `${key}:pre-restore:`; }
// The small localStorage quota is shared by every company and previous copy.
// Archive exact copies in IndexedDB when that quota is exhausted; never remove
// a local copy until the committed archive has been read back byte-for-byte.
function isRecoveryQuota(error) {
  return error?.name==='QuotaExceededError' || error?.name==='NS_ERROR_DOM_QUOTA_REACHED' || error?.code===22 || error?.code===1014;
}
function recoveryKeys(prefix) {
  const keys=[];
  for(let i=0;i<localStorage.length;i++) {
    const k=localStorage.key(i);
    if(k?.startsWith(prefix))keys.push(k);
  }
  return keys;
}
function openRecoveryArchive() {
  return new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB) return reject(Error('No hay espacio para guardar una copia previa de forma segura.'));
    const req=indexedDB.open('ferreteria-cim-recovery-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('copies');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error || Error('No se pudo abrir el archivo de copias previas.'));
    req.onblocked=()=>reject(Error('Cerrá las otras ventanas del CRM y volvé a intentar.'));
  });
}
async function archiveOperation(mode,operation) {
  const archive=await openRecoveryArchive();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=archive.transaction('copies',mode);
      let result;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=tx.onerror=()=>reject(tx.error || Error('No se pudo guardar la copia previa.'));
      try {
        const request=operation(tx.objectStore('copies'));
        request.onsuccess=()=>{result=request.result;};
        request.onerror=()=>reject(request.error);
      } catch(e){reject(e);}
    });
  } finally {archive.close();}
}
const archiveGet=key=>archiveOperation('readonly',store=>store.get(key));
const archiveKeys=()=>archiveOperation('readonly',store=>store.getAllKeys());
async function archiveCopy(key,raw) {
  const existing=await archiveGet(key);
  if(existing!==undefined && existing!==raw) throw Error('Ya existe otra copia con ese identificador.');
  if(existing===undefined) await archiveOperation('readwrite',store=>store.add(raw,key));
  if(await archiveGet(key)!==raw) throw Error('No se pudo verificar la copia previa archivada.');
}
async function archiveLegacyCopies() {
  // Only CIM recovery keys, never active company data or another app's keys.
  const keys=recoveryKeys('ferreteria-crm-v1').filter(k=>/^ferreteria-crm-v1(?:-company-(?:[23]|local-[a-f0-9-]+))?:pre-restore:/.test(k));
  for(const k of keys) {
    const raw=localStorage.getItem(k);
    if(raw===null)continue;
    await archiveCopy(k,raw);
    if(localStorage.getItem(k)===raw)localStorage.removeItem(k);
  }
}
async function saveRecoveryCopy(key,raw) {
  try {
    localStorage.setItem(key,raw);
    if(localStorage.getItem(key)!==raw) throw Error('No se pudo verificar la copia previa.');
  } catch(error) {
    if(!isRecoveryQuota(error))throw error;
    await archiveCopy(key,raw);
    await archiveLegacyCopies();
  }
}
async function writeWithRecovery(key,original,next,copyKey,copy,fresh) {
  const check=()=>{if(!fresh()) throw Error('Cambió la empresa activa o se cerró la confirmación. Volvé a abrir el respaldo.'); if(localStorage.getItem(key)!==original) throw Error('Los datos de destino cambiaron. Volvé a abrir el respaldo.');};
  check();
  await saveRecoveryCopy(copyKey,copy);
  check();
  try {localStorage.setItem(key,JSON.stringify(next));}
  catch(error) {
    if(!isRecoveryQuota(error))throw error;
    await archiveLegacyCopies();
    check();
    try {localStorage.setItem(key,JSON.stringify(next));}
    catch(e) {
      if(isRecoveryQuota(e))throw Error('El espacio del navegador sigue siendo insuficiente para los datos nuevos. Conservá el respaldo y no borres los datos del navegador.');
      throw e;
    }
  }
}
async function replaceFromBackup(backup,destination,key,original,copy,stillOpen=()=>true) {
  const fresh=()=>stillOpen()&&destination===BACKUP_COMPANIES[companyId]&&key===KEY&&backup.company===destination.id;
  const next = {...backup.data,invoices:backup.data.invoices ?? []};
  const copyKey = `${recoveryPrefix(key)}${copy.createdAt}:${uid()}`;
  await writeWithRecovery(key,original,next,copyKey,JSON.stringify(copy),fresh);
  db = next;
  storageBlocked = false;
}
async function previewRestore(input) {
  const file = input.files[0];
  if (!file) return;
  input.disabled = true;
  const destination = BACKUP_COMPANIES[companyId];
  const key = KEY;
  try {
    const result = await inspectBackup(await file.text());
    if (key!==KEY || !input.isConnected) return;
    const {source,backup,counts} = result;
    const blocked = result.blocked || (source!==destination ? 'El respaldo pertenece a otra empresa.' : '');
    const target = companyNames[companyId]===destination.name ? destination.name : `${destination.name} (${companyNames[companyId]})`;
    const metadata = backup ? `<p>Fecha <strong>${esc(new Date(backup.createdAt).toLocaleString('es-AR'))}</strong> · CRM <strong>v${backup.appVersion}</strong> · Formato <strong>v${backup.version}</strong></p>` : '';
    const records = counts ? table(['Datos','Registros'],Object.entries({...BACKUP_COLLECTIONS,...(counts.salesReps!==undefined?{salesReps:'Viajantes'}:{})}).map(([name,label])=>`<tr><td>${label}</td><td>${counts[name]}</td></tr>`).join('')) : '';
    if (result.newCompany) {
      modal('Recuperar empresa desde respaldo',`<p>Archivo <strong>${esc(file.name)}</strong></p>
        <p>Este respaldo identifica a <strong>${esc(source.name)}</strong>, que no está registrada en este dispositivo. Se creará una empresa aparte, sin reemplazar ${esc(target)} ni ninguna otra empresa.</p>${metadata}${records}
        <div class="form-actions"><button id="cancel-restore">Cancelar</button><button class="primary" id="create-company-from-backup">Crear empresa y recuperar sus datos</button></div>`);
      $('#cancel-restore').onclick=close;
      $('#create-company-from-backup').onclick=()=>{
        if(KEY!==key || !$('#modal').open)return;
        try { registerLocalCompany(source.id,source.name,backup.data); }
        catch(error) { alert(`No se incorporó el respaldo. ${error.message}`); }
      };
      return;
    }
    const original = blocked ? null : localStorage.getItem(key);
    modal('Vista previa de restauración',`
      <p>Archivo <strong>${esc(file.name)}</strong></p>
      <dl><dt>Empresa de origen</dt><dd>${esc(source?.name ?? 'Sin identificar')}</dd>
      <dt>Empresa de destino</dt><dd>${esc(target)}</dd></dl>
      ${metadata}${records}
      ${blocked ? `<p class="notice">${esc(blocked)}</p>` : `
        <p class="notice">Se reemplazarán todos los datos de ${esc(target)}. Antes se guardará una copia recuperable de los datos actuales en este navegador.</p>
        <div class="form-actions"><button id="cancel-restore">Cancelar</button>
        <button id="confirm-restore" class="primary">Confirmar reemplazo</button></div>`}`);
    if (blocked) return;
    $('#cancel-restore').onclick = close;
    const confirmButton = $('#confirm-restore');
    confirmButton.onclick = async () => {
      confirmButton.disabled = true;
      try {
        // Conservar el texto exacto incluso si el CRM no pudo leerlo.
        const raw = original ?? JSON.stringify(db);
        const createdAt = new Date().toISOString();
        const company = destination.id;
        const checksum = await sha256([company,createdAt,raw]);
        if (!confirmButton.isConnected || !$('#modal').open) return;
        await replaceFromBackup(backup,destination,key,original,{company,createdAt,raw,checksum},()=>confirmButton.isConnected&&$('#modal').open);
      } catch (error) {
        if (!confirmButton.isConnected || !$('#modal').open) return;
        close();
        render();
        alert(`Restauración cancelada. No se reemplazaron los datos. ${error.message}`);
        return;
      }
      $('#storage-warning').hidden = true;
      close();
      render();
      toast('Respaldo restaurado. Se guardó la copia previa.');
    };
  } catch (error) {
    if (key===KEY && input.isConnected) alert(`No se pudo verificar el respaldo. ${error.message}`);
  } finally {
    input.value = '';
    input.disabled = false;
  }
}
function renderRecoveryCopies() {
  const owner=companyId, companyKey=KEY, prefix=recoveryPrefix(companyKey), panel=$('#recovery-copies');
  let localKeys=[];
  try {localKeys=recoveryKeys(prefix);} catch {}
  const show=keys=>{
    if(KEY!==companyKey || !panel.isConnected || $('#recovery-copies')!==panel || !keys.length)return;
    const selected=panel.querySelector('#recovery-copy')?.value;
    panel.hidden=false;
    panel.innerHTML = `<label for="recovery-copy">Copias previas de esta empresa</label>
      <select id="recovery-copy">${keys.sort().reverse().map(key=>{
        const stamp = key.slice(prefix.length,prefix.length+24);
        return `<option value="${esc(key)}">${esc(new Date(stamp).toLocaleString('es-AR'))}</option>`;
      }).join('')}</select><button id="download-recovery">Descargar copia previa</button>`;
    if(selected && keys.includes(selected))$('#recovery-copy').value=selected;
    $('#download-recovery').onclick=async()=>{
      try {
        const selectedKey=$('#recovery-copy').value;
        if(!selectedKey.startsWith(prefix))throw Error('La copia pertenece a otra empresa.');
        const stored=localStorage.getItem(selectedKey) ?? await archiveGet(selectedKey);
        const {company,createdAt,raw,checksum}=JSON.parse(stored);
        if(company!==BACKUP_COMPANIES[owner].id||typeof raw!=='string')throw Error('No se pudo leer la copia previa.');
        if(checksum!==await sha256([company,createdAt,raw]))throw Error('La huella de integridad de la copia previa no coincide.');
        if(KEY!==companyKey)return;
        let data;
        try {data=JSON.parse(raw);validateBackup(data);}
        catch {download(`copia-previa-original-${createdAt.slice(0,10)}.txt`,raw,'text/plain');return;}
        const backup=await makeBackup(data,company,createdAt);
        if(KEY===companyKey)download(`copia-previa-${createdAt.slice(0,10)}.json`,JSON.stringify(backup,null,2),'application/json');
      }catch(error){alert(error.message);}
    };
  };
  show(localKeys.slice());
  if(globalThis.indexedDB)archiveKeys().then(keys=>show([...new Set([...recoveryKeys(prefix),...keys.filter(k=>typeof k==='string'&&k.startsWith(prefix))])])).catch(()=>{});
}
function renderData(root) {
  root.innerHTML=`<div class="notice">Los datos se guardan solo en este navegador, no en la nube. Borrar sus datos elimina la información de la app. Descargá un respaldo seguido y guardalo en Archivos.</div><div class="grid"><section class="panel"><h2>Importar desde Excel</h2><p>Productos con código, descripción y precio. Clientes con teléfono, dirección, descuento y saldo inicial. Sin stock.</p><div class="field"><label for="import-type">¿Qué vas a importar?</label><select id="import-type"><option value="products">Productos</option><option value="clients">Clientes</option></select></div><label class="file-button">Elegir Excel o CSV<input id="import-file" type="file" accept=".xlsx,.xls,.csv"></label><p class="help">Elegí una hoja y asociá sus columnas antes de confirmar. Los productos se actualizan por código. Los clientes se actualizan por nombre exacto, sin distinguir mayúsculas; usá nombres únicos.</p><button id="template">Descargar plantilla CSV</button><p class="help">Excel (.xlsx/.xls) requiere conexión para cargar el lector. CSV funciona sin esa biblioteca.</p></section><section class="panel"><h2>Respaldo completo</h2><p>Incluye clientes, descuentos, productos, pedidos y pagos.</p><div class="stack"><button id="backup" class="primary">Descargar respaldo (.json)</button><label class="file-button">Restaurar respaldo<input id="restore" type="file" accept=".json"></label></div><p class="help">Restaurar reemplaza todos los datos actuales, con confirmación previa.</p></section></div>`;
  $('#backup').onclick = async () => {
    const key = KEY;
    try {
      if (storageBlocked) throw Error('Los datos de esta empresa no se pudieron leer.');
      const raw = localStorage.getItem(key);
      const backup = await makeBackup(raw===null ? db : JSON.parse(raw),BACKUP_COMPANIES[companyId].id);
      const filename = backup.companyName ? backup.companyName.replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'') || 'empresa' : backup.company;
      if (KEY===key) download(`ferreteria-respaldo-${filename}-${date()}.json`,JSON.stringify(backup,null,2),'application/json');
    } catch (error) { alert(`No se pudo generar el respaldo. ${error.message}`); }
  };
  $('#restore').closest('.stack').insertAdjacentHTML('afterend','<div id="recovery-copies" class="field" hidden></div>');
  renderRecoveryCopies();
  $('#backup').insertAdjacentHTML('beforebegin','<p class="help">El respaldo también incluye facturas y recibos. Los PDF, las importaciones y los respaldos se pueden generar sin conexión una vez preparada la app. Para enviar por WhatsApp o correo necesitás conexión.</p>');
  $('#content').querySelectorAll('.help').forEach(p=>{if(p.textContent.includes('lector. CSV funciona'))p.textContent='Excel y CSV funcionan sin internet cuando la app indica «Lista para usar sin conexión».';});
  $('#template').onclick=()=>{const products=$('#import-type').value==='products';download(products?'plantilla-productos.csv':'plantilla-clientes.csv','\uFEFF'+(products?'codigo;descripcion;precio\r\nTOR001;Tornillo 6 mm;150,50\r\n':'nombre;cuit;zona;email;telefono;direccion;descuento;saldo\r\nCliente ejemplo;;Centro;cliente@ejemplo.com;1123456789;Calle 123;10;0\r\n'),'text/csv;charset=utf-8');};
  $('#import-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;const type=$('#import-type').value;try{if(/\.csv$/i.test(file.name)){const text=await file.text();mapImport(type,parseCSV(text));}else{if(!globalThis.XLSX)throw Error('No se cargó el lector local de Excel. Conectate y prepará la app para uso sin conexión, o usá CSV.');const book=XLSX.read(await file.arrayBuffer(),{type:'array'});chooseSheet(type,book);}}catch(err){alert(`No se pudo abrir el archivo: ${err.message}`);}finally{e.target.value='';}};
  $('#restore').onchange = e => previewRestore(e.target);
}
function parseCSV(text) {
  text=text.replace(/^\uFEFF/,'');const first=text.split(/\r?\n/)[0];const delimiter=(first.match(/;/g)||[]).length>(first.match(/,/g)||[]).length?';':',';const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===delimiter&&!quoted){row.push(cell);cell='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}else cell+=c;}
  if(quoted)throw Error('Hay comillas sin cerrar en el CSV.');if(cell||row.length){row.push(cell);rows.push(row);}return rows.filter(r=>r.some(v=>String(v).trim()));
}
function chooseSheet(type,book) {modal('Elegir hoja de Excel',`<div class="field"><label for="sheet">Hoja</label><select id="sheet">${book.SheetNames.map((s,i)=>`<option value="${i}">${esc(s)}</option>`).join('')}</select></div><button class="primary" id="select-sheet">Continuar</button>`);$('#select-sheet').onclick=()=>mapImport(type,XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[Number($('#sheet').value)]],{header:1,defval:'',raw:true}).filter(r=>r.some(v=>String(v).trim())));}
const normalize=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[_\s]+/g,' ');
function parseNumber(value,defaultValue=0) {if(value===''||value==null)return defaultValue;if(typeof value==='number')return value;let s=String(value).trim().replace(/[$%\s]/g,'');if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');if(!/^[+-]?\d+(\.\d+)?$/.test(s))return NaN;return Number(s);}
function mapImport(type,rows) {
  // Lista Bonfigli: títulos arriba, A = código, B = descripción, F = pesos.
  if(type==='products' && rows.slice(0,8).some(r=>normalize(r[5]||'')==='precio de lista en pesos')){
    rows=[['codigo','descripcion','precio'],...rows.filter(r=>String(r[0]??'').trim() && String(r[1]??'').trim()).map(r=>[r[0],r[1],r[5]])];
  }
  // Lista Dimafe: filas de título, encabezado en A/B/D y marca en F.
  if(type==='products'){
    const header=rows.slice(0,20).findIndex(r=>normalize(r[0]||'')==='codigo' && normalize(r[1]||'')==='descripcion' && normalize(r[3]||'')==='precio');
    if(header>=0)rows=[['codigo','descripcion','precio'],...rows.slice(header+1).filter(r=>String(r[0]??'').trim() && String(r[1]??'').trim()).map(r=>[r[0],r[1],r[3]])];
  }
  if(rows.length<2)throw Error('El archivo necesita una fila de encabezados y al menos una fila de datos.');
  const headers=rows[0].map(String);
  const fields=type==='products'?[['code','Código *',['codigo','cod','sku']],['name','Descripción *',['descripcion','producto','nombre']],['price','Precio *',['precio','precio de lista','precio lista']]]:[['name','Nombre *',['nombre','cliente','razon social']],['cuit','CUIT',['cuit','cuit/cuil','cuit cuil']],['zone','Zona',['zona','region','sector']],['email','Email',['email','e-mail','mail','correo','correo electronico']],['phone','Teléfono',['telefono','celular']],['address','Dirección',['direccion','domicilio']],['discount','Descuento %',['descuento','descuento %','dto']],['opening','Saldo inicial',['saldo','saldo inicial','deuda']]];
  modal('Asociar columnas',`<p>Se detectaron <strong>${rows.length-1} filas</strong>. La primera fila se usa como encabezado.</p><div class="mapping">${fields.map(([key,label,aliases])=>{const found=headers.findIndex(h=>aliases.includes(normalize(h)));return `<div class="field"><label for="map-${key}">${label}</label><select id="map-${key}"><option value="">No importar</option>${headers.map((h,i)=>`<option value="${i}" ${i===found?'selected':''}>${esc(h||`Columna ${i+1}`)}</option>`).join('')}</select></div>`;}).join('')}</div><p class="help">Vista de las primeras filas:</p>${table(headers.map(esc),rows.slice(1,4).map(r=>`<tr>${headers.map((_,i)=>`<td>${esc(r[i])}</td>`).join('')}</tr>`).join(''))}<p class="notice">Los números con coma se interpretan con formato argentino: 1.250,50. Si no asociás una columna opcional, el valor existente se conserva. El descuento debe estar expresado entre 0 y 100 (10 significa 10%).</p><button id="check-import" class="primary">Revisar importación</button>`);
  $('#check-import').onclick=()=>{
    const mapping=Object.fromEntries(fields.map(([key])=>[key,$(`#map-${key}`).value]));
    const required=type==='products'?['code','name','price']:['name'];if(required.some(k=>mapping[k]===''))return alert('Asociá todas las columnas obligatorias (*).');
    const assigned=Object.values(mapping).filter(v=>v!=='');if(new Set(assigned).size!==assigned.length)return alert('Cada campo debe usar una columna diferente.');
    const next=structuredClone(db);let added=0,updated=0;const errors=[];const seen=new Set();const usedProducts=new Set();const skipped=[];
    rows.slice(1).forEach((r,i)=>{const get=k=>mapping[k]===''?'':r[Number(mapping[k])]??'';const name=String(get('name')).trim();const key=String(type==='products'?get('code'):name).trim();if(!name||!key){errors.push(`Fila ${i+2}: faltan nombre o código.`);return;}const matchKey=key.toLowerCase();if(type==='clients' && seen.has(matchKey)){errors.push(`Fila ${i+2}: ${key} está repetido en el archivo.`);return;}seen.add(matchKey);
      if(type==='products' && ['','-'].includes(String(get('price')).trim())){skipped.push(`${key} · ${name}`);return;}
      const list=next[type];const existing=type==='products'?list.find(x=>x.code.toLowerCase()===matchKey && !usedProducts.has(x.id)):list.find(x=>x.name.toLowerCase()===matchKey);
      const record=existing?{...existing}:type==='products'?{id:uid(),code:key,name,price:0}:{id:uid(),name,cuit:'',zone:'',email:'',phone:'',address:'',discount:0,opening:0,notes:'',followup:''};record.name=name;
      if(type==='products'){record.code=key;record.price=round(parseNumber(get('price'),NaN));if(!Number.isFinite(record.price)||record.price<0){errors.push(`Fila ${i+2}: precio inválido.`);return;}}
      else{for(const k of ['phone','address','zone','email'])if(mapping[k]!=='')record[k]=String(get(k)).trim();if(!validEmail(record.email||'')){errors.push(`Fila ${i+2}: email inválido.`);return;}if(mapping.cuit!=='')record.cuit=cuitDigits(get('cuit'));if(!validCuit(record.cuit||'')||(record.zone||'').length>100){errors.push(`Fila ${i+2}: CUIT debe tener 11 dígitos o quedar vacío; zona admite hasta 100 caracteres.`);return;}for(const k of ['discount','opening'])if(mapping[k]!=='')record[k]=round(parseNumber(get(k)));if(!Number.isFinite(record.discount)||record.discount<0||record.discount>100||!Number.isFinite(record.opening)){errors.push(`Fila ${i+2}: descuento o saldo inválido.`);return;}}
      if(type==='products')usedProducts.add(record.id);
      if(existing){list[list.indexOf(existing)]=record;updated++;}else{list.push(record);added++;}
    });
    if(errors.length)return alert(`No se importó nada. Corregí los siguientes errores:\n${errors.slice(0,15).join('\n')}${errors.length>15?'\nHay más errores…':''}`);
    modal('Confirmar importación',`<p><strong>${added}</strong> registros nuevos y <strong>${updated}</strong> actualizaciones.</p><p>Los pedidos anteriores conservarán sus precios y descuentos.</p>${type==='products'?'<p class="help">Los códigos repetidos se conservan como productos separados, en el orden del archivo. Al actualizar, mantené ese orden. Los precios se guardan en pesos, con dos decimales, sin conversión ni IVA adicional.</p>':''}${skipped.length?`<div class="notice"><strong>${skipped.length} fila(s) sin precio se omitirán; no se cargarán a $0.</strong><ul>${skipped.map(s=>`<li>${esc(s)}</li>`).join('')}</ul></div>`:''}${type==='clients'?'<p class="notice">Si asociás saldo inicial, se reemplaza ese saldo de los clientes existentes. No importes un saldo actual que ya incluya pedidos registrados en esta app.</p>':''}<div class="form-actions"><button id="confirm-import" class="primary">Confirmar importación</button></div>`);$('#confirm-import').onclick=()=>{if(persist(next)){close();view=type==='products'?'productos':'clientes';render();toast('Importación completada');}};
  };
}
function validTenders(tenders,amount) {
  return Array.isArray(tenders)&&tenders.length>0&&tenders.length<=50&&Number.isSafeInteger(Math.round(amount*100))&&amount>0&&tenders.every(t=>t&&PAYMENT_METHODS.includes(t.method)&&typeof t.amount==='number'&&Number.isFinite(t.amount)&&t.amount>0&&Math.abs(round(t.amount)-t.amount)<.001&&typeof t.reference==='string'&&t.reference.length<=150&&(!['eCheq','Cheque'].includes(t.method)||t.reference.trim())&&typeof t.bank==='string'&&t.bank.length<=100&&typeof t.due==='string'&&(!t.due||(/^\d{4}-\d{2}-\d{2}$/.test(t.due)&&!Number.isNaN(new Date(t.due+'T12:00:00').getTime()))))&&Math.abs(round(tenders.reduce((sum,t)=>sum+t.amount,0))-amount)<.001;
}
function validateBackup(data) {
  const fail=()=>{throw Error('Estructura de datos incorrecta.');};const finite=n=>typeof n==='number'&&Number.isFinite(n);const text=v=>typeof v==='string';const validDate=d=>text(d)&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(new Date(d+'T12:00:00').getTime());
  if(!data||!['clients','products','orders','payments'].every(k=>Array.isArray(data[k])))fail();
  if(data.commissionMode!==undefined && !['invoice','payment'].includes(data.commissionMode)) fail();
  if(data.commissionSales!==undefined && (!Array.isArray(data.commissionSales) || !data.commissionSales.every(validSale) || new Set(data.commissionSales.map(s=>s.id)).size!==data.commissionSales.length)) fail();
  if(data.invoices!==undefined&&!Array.isArray(data.invoices))fail();
  for(const key of ['clients','products','orders','payments','invoices']){const ids=new Set();for(const item of data[key]||[]){if(!item||!text(item.id)||!item.id||ids.has(item.id))fail();ids.add(item.id);}}
  for (const c of data.clients) if (c.commissionRate !== undefined && !isCommissionRate(c.commissionRate)) fail();
  for (const movement of [...(data.invoices||[]), ...data.payments]) {
    const terms = movement.commission;
    if (terms !== undefined && (!terms || !['invoice','payment'].includes(terms.mode) || !isCommissionRate(terms.rate))) fail();
  }
  if(!validateSalesReps(data))fail();
  for(const c of data.clients)if(!text(c.name)||!c.name.trim()||!['phone','address','notes','followup'].every(k=>text(c[k]))||!finite(c.discount)||c.discount<0||c.discount>100||!finite(c.opening))fail();
  for(const c of data.clients)if((c.cuit!==undefined&&(!text(c.cuit)||!validCuit(c.cuit)))||(c.zone!==undefined&&(!text(c.zone)||c.zone.length>100)))fail();
  for(const c of data.clients)if(c.email!==undefined&&(!text(c.email)||!validEmail(c.email)))fail();
  for(const c of data.clients)if(c.paymentTermDays!==undefined&&!validPaymentTerm(c.paymentTermDays))fail();
  const optionalText = (value, limit) => value === undefined || (text(value) && value.length <= limit);
  if (data.clients.some(c => !optionalText(c.secondDeliveryAddress, 250))) fail();
  for (const record of [...data.clients, ...data.orders]) {
    if (!optionalText(record.deliveryAddress, 250) || !optionalText(record.transport, 150)) fail();
  }
  for(const p of data.products)if(!text(p.code)||!text(p.name)||!finite(p.price)||p.price<0)fail();
  const clients=new Set(data.clients.map(c=>c.id));const numbers=new Set();
  for(const o of data.orders){if(!clients.has(o.clientId)||!validDate(o.date)||!Number.isInteger(o.number)||o.number<1||numbers.has(o.number)||!['Pendiente','Preparado','Entregado'].includes(o.status)||!text(o.notes)||!Array.isArray(o.lines)||!o.lines.length||!['subtotal','discount','discountAmount','total'].every(k=>finite(o[k])&&o[k]>=0)||o.discount>100)fail();numbers.add(o.number);for(const l of o.lines)if(!text(l.name)||!text(l.code)||!text(l.productId)||!finite(l.qty)||l.qty<=0||!finite(l.price)||l.price<0)fail();const subtotal=round(o.lines.reduce((s,l)=>s+round(l.qty*l.price),0));if(Math.abs(subtotal-o.subtotal)>.001||Math.abs(round(subtotal*o.discount/100)-o.discountAmount)>.001||Math.abs(round(subtotal-o.discountAmount)-o.total)>.001)fail();}
  for(const p of data.payments)if(!clients.has(p.clientId)||!finite(p.amount)||p.amount<=0||!validDate(p.date)||!text(p.note))fail();
  for(const p of data.payments)if(p.voidedAt!==undefined&&(!text(p.voidedAt)||!p.voidedAt||Number.isNaN(new Date(p.voidedAt).getTime())))fail();
  for(const p of data.payments)if(p.receipt?.tenders!==undefined&&!validTenders(p.receipt.tenders,p.amount))fail();
  const receiptNumbers=new Set();
  for(const p of data.payments){if(p.receipt===undefined)continue;const r=p.receipt;if(!r||!Number.isInteger(r.number)||r.number<1||receiptNumbers.has(r.number)||!finite(r.balanceBefore)||!finite(r.balanceAfter)||Math.abs(round(r.balanceBefore-p.amount)-r.balanceAfter)>.001||!['issuedAt','companyName','clientName','clientPhone','clientAddress'].every(k=>text(r[k]))||Number.isNaN(new Date(r.issuedAt).getTime()))fail();receiptNumbers.add(r.number);}
  for(const p of data.payments){const r=p.receipt;if(r&&((r.clientCuit!==undefined&&(!text(r.clientCuit)||!validCuit(r.clientCuit)))||(r.clientZone!==undefined&&(!text(r.clientZone)||r.clientZone.length>100))))fail();}
  for(const p of data.payments){const r=p.receipt;if(r?.clientEmail!==undefined&&(!text(r.clientEmail)||!validEmail(r.clientEmail)))fail();}
  for(const p of data.payments){const applications=p.receipt?.applications;if(applications===undefined)continue;if(!Array.isArray(applications)||!applications.length)fail();for(const a of applications){if(!a||!['invoice','opening','advance'].includes(a.type)||!text(a.number)||!a.number.trim()||!finite(a.amount)||a.amount<=0)fail();if(a.type==='invoice'&&(!text(a.invoiceId)||!a.invoiceId||!finite(a.invoiceAmount)||a.invoiceAmount<=0||!finite(a.pendingAfter)||a.pendingAfter<0||a.pendingAfter>a.invoiceAmount||a.amount>a.invoiceAmount))fail();}if(Math.abs(round(applications.reduce((sum,a)=>sum+a.amount,0))-p.amount)>.001)fail();}
  const invoiceKeys=new Set();
  for(const i of data.invoices||[]){if(!clients.has(i.clientId)||!text(i.number)||!i.number.trim()||!finite(i.amount)||i.amount<=0||!validDate(i.date)||!validDate(i.due)||i.due<i.date||!text(i.notes))fail();const key=JSON.stringify([i.clientId,i.number.trim().toLowerCase()]);if(invoiceKeys.has(key))fail();invoiceKeys.add(key);}
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.view){view=b.dataset.view;render();}
  if(b.dataset.client)showClient(b.dataset.client);
  if(b.dataset.editClient)editClient(b.dataset.editClient);
  if(b.dataset.deleteClient)deleteClient(b.dataset.deleteClient);
  if(b.dataset.product)editProduct(b.dataset.product);
  if(b.dataset.payment)payment(b.dataset.payment);
  if(b.dataset.order)showOrder(b.dataset.order);
  if(b.dataset.editOrder)newOrder(b.dataset.editOrder);
  if(b.dataset.deleteOrder)deleteOrder(b.dataset.deleteOrder);
  if(b.dataset.pdf)downloadOrderPdf(b.dataset.pdf,b);
  if(b.dataset.receipt)downloadReceiptPdf(b.dataset.receipt,b);
  if(b.dataset.statement)chooseStatementPeriod(b.dataset.statement);
  if(b.dataset.historyClient)showClientHistory(b.dataset.historyClient);
  if(b.dataset.action==='client-history')showClientHistory('',b.dataset.historyKind);
  if(b.dataset.editPayment)editPayment(b.dataset.editPayment);
  if(b.dataset.voidPayment)voidPayment(b.dataset.voidPayment);
  if(b.dataset.invoice)editInvoice(b.dataset.invoice);
  if(b.dataset.action==='invoice')editInvoice();
  if(b.dataset.action==='account-payment')chooseAccountPayment();
  const action=b.dataset.action;if(action==='client')editClient();if(action==='bulk-commission')bulkCommissionForm();if(action==='product')editProduct();if(action==='import'){view='datos';render();}if(action==='orders'){view='pedidos';render();}
});
$('#company-select').onchange=e=>switchCompany(e.target.value);
$('#rename-company').onclick=renameCompany;
$('#new-company-button').onclick=newCompany;
$('#new-order').onclick=()=>newOrder();$('#close-modal').onclick=close;
$('#modal').addEventListener('close',()=>{if(!$('#modal').open)$('#pending-invoice-paper').replaceChildren();});
$('#today').textContent=new Date().toLocaleDateString('es-AR',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
render();

function bindClientFinder(select,{search=c=>c.name,label=c=>c.name}={}) {
  const finder = $('#client-finder'), query = $('#client-query'), matches = $('#client-matches');
  const toggleFinder = open => {
    finder.hidden = !open;
    $('#find-client').setAttribute('aria-expanded', String(open));
    if (open) { query.value = ''; matches.replaceChildren(); query.focus(); }
  };
  $('#find-client').onclick = () => toggleFinder(finder.hidden);
  query.oninput = () => {
    const term = normalize(query.value);
    matches.replaceChildren();
    if (!term) return;
    for (const customer of db.clients.filter(c => normalize(search(c)).includes(term))) {
      const button = document.createElement('button');
      button.type = 'button';
      button.style.display = 'block';
      button.textContent = label(customer);
      button.onclick = () => {
        select.value = customer.id;
        select.dispatchEvent(new Event('change'));
        toggleFinder(false);
        $('#find-client').focus();
      };
      matches.append(button);
    }
    if (!matches.childElementCount) matches.textContent = 'Sin coincidencias';
  };
  query.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); matches.querySelector('button')?.focus(); } };
}

