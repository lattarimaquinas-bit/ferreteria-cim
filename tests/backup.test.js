'use strict';
const assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const {jsPDF} = require('../jspdf.umd.min.js');

const bonfigli = 'ferreteria-crm-v1';
const dimafe = 'ferreteria-crm-v1-company-2';
const empty = {clients:[],products:[],orders:[],payments:[],invoices:[]};
const sample = {...empty,products:[{id:'p1',code:'TEST',name:'Producto de prueba',price:10}]};

function setup(original = JSON.stringify(empty)) {
  const storage = new Map([[bonfigli,original],[dimafe,JSON.stringify(empty)]]);
  const nodes = new Map();
  const warnings = [];
  const writes = [];
  const downloads = [];
  const pdfs = [];
  const localStorage = {
    get length() { return storage.size; },
    key: index => [...storage.keys()][index],
    getItem: key => storage.get(key) ?? null,
    setItem(key,value) {
      if (this.reject?.(key)) throw Error('Sin espacio de prueba');
      writes.push(key);
      storage.set(key,value);
    },
  };
  function node(selector) {
    if (!nodes.has(selector)) nodes.set(selector,{
      options:[],isConnected:true,innerHTML:'',value:'',open:false,
      insertAdjacentHTML() {},addEventListener() {},setAttribute() {},querySelector:node,querySelectorAll:()=>[],closest:node,
      focus() { this.didFocus=true; },select() { this.didSelect=true; },
      showModal() { this.open = true; },close() { this.open = false; },
    });
    return nodes.get(selector);
  }
  const context = vm.createContext({
    localStorage, navigator:{userAgent:'iPad',maxTouchPoints:5}, window:{jspdf:{jsPDF}}, document:{querySelector:node,getElementById:id=>node('#'+id),querySelectorAll:()=>[],addEventListener() {},createElement:()=>({})},
    crypto:webcrypto, TextEncoder, structuredClone, FormData:class {
      constructor(values) { this.values=values; }
      get(key) { return this.values[key] ?? ''; }
    },setTimeout:()=>0,clearTimeout() {},downloads,pdfs,
    alert: message=>warnings.push(message),
  });
  for (const file of ['comisiones.js','viajantes.js','app.js']) {
    vm.runInContext(readFileSync(join(__dirname,'..',file),'utf8'),context,{filename:file});
  }
  vm.runInContext("download = (name,raw) => downloads.push({name,raw}); view = 'datos'; render()",context);
  return {
    storage, localStorage, node, warnings, writes, downloads, pdfs,
    run: source => vm.runInContext(source,context),
    rename: name => { context.testName = name; vm.runInContext('companyNames[companyId] = testName',context); },
    make: (data,company='bonfigli') => vm.runInContext('makeBackup',context)(data,company),
    inspect: value => vm.runInContext('inspectBackup',context)(JSON.stringify(value)),
    preview(value,name='respaldo.json') {
      const input = node('#restore');
      input.files = [{name,text:async ()=>JSON.stringify(value)}];
      return input.onchange({target:input});
    },
    confirm: () => node('#confirm-restore').onclick(),
  };
}

test('guarda plazos por empresa y aplica el vencimiento solo al cargar facturas nuevas',async () => {
  const customer = {id:'c1',name:'Cliente sintético',phone:'',address:'',notes:'',followup:'',opening:0,discount:0};
  const historical = {id:'old',clientId:'c1',number:'Anterior',amount:100,date:'2024-01-01',due:'2024-01-10',notes:''};
  const original = {...empty,clients:[customer,{...customer,id:'c2',name:'Otro'}],invoices:[historical]};
  const crm = setup(JSON.stringify(original));
  const submit = (id,target) => crm.node('#'+id).onsubmit({preventDefault() {},target});
  const value = (id,v) => { crm.node('#'+id).value=v; };
  const saveTerm = (customerId,term) => {
    crm.run(`editClient('${customerId}')`);
    submit('client-form',{name:customer.name,'payment-term':term});
  };
  crm.storage.set(dimafe,JSON.stringify({...empty,clients:[customer]}));
  saveTerm('c1','30');
  saveTerm('c2','0');
  for (const bad of ['-1','1.5','abc','99999999']) saveTerm('c1',bad);
  const bonfigliData = JSON.parse(crm.storage.get(bonfigli));
  assert.deepEqual(bonfigliData.clients.map(c=>c.paymentTermDays),[30,0]);
  assert.deepEqual(bonfigliData.invoices,[historical]);
  const backup = await crm.make(bonfigliData);
  assert.deepEqual(JSON.parse(JSON.stringify((await crm.inspect(backup)).backup.data)),bonfigliData);
  assert.throws(()=>crm.run('validateBackup({...db,clients:db.clients.map(c=>({...c,paymentTermDays:"30"}))})'));

  crm.run('loadCompany(); editInvoice()');
  const issued = crm.node('#invoice-date'), due = crm.node('#invoice-due'), select = crm.node('#invoice-client');
  issued.value='2024-01-30';
  select.value='c1'; select.onchange();
  assert.equal(due.value,'2024-02-29');
  issued.value='2024-12-15'; issued.oninput();
  assert.equal(due.value,'2025-01-14');
  select.value='c2'; select.onchange();
  assert.equal(due.value,'2024-12-15');
  select.value='c1'; select.onchange();
  due.value='2025-01-20'; due.oninput();
  issued.value='2024-12-16'; issued.oninput();
  assert.equal(due.value,'2025-01-20');
  value('invoice-number','Nueva');
  value('invoice-amount','100');
  issued.value='2024-02-30';
  submit('invoice-form');
  assert.equal(JSON.parse(crm.storage.get(bonfigli)).invoices.length,1);
  issued.value='2024-12-16';
  submit('invoice-form');
  const saved = JSON.parse(crm.storage.get(bonfigli));
  assert.equal(saved.invoices[1].due,'2025-01-20');
  crm.run("editInvoice('old')");
  assert.match(crm.node('#modal-body').innerHTML,/id="invoice-due"[^>]+value="2024-01-10"/);
  crm.run('$("#invoice-search").value=""; $("#invoice-filter").value="overdue"; $("#invoice-filter").onchange()');
  assert.match(crm.node('#invoice-results').innerHTML,/Vencida/);
  assert.match(crm.run('invoiceRows([{...db.invoices[0],pending:0,paid:100}],"2025-01-01")'),/Pagada/);
  assert.match(crm.run('invoiceRows([{...db.invoices[0],pending:100}],"2024-01-10")'),/Vence hoy/);

  crm.run("companyId='2'; KEY='ferreteria-crm-v1-company-2'; loadCompany(); editInvoice()");
  assert.equal(crm.run("client('c1').paymentTermDays"),undefined);
  assert.match(crm.node('#invoice-due-help').textContent,/manualmente/);
  saveTerm('c1','45');
  assert.equal(JSON.parse(crm.storage.get(dimafe)).clients[0].paymentTermDays,45);
  saveTerm('c1','');
  assert.equal(JSON.parse(crm.storage.get(dimafe)).clients[0].paymentTermDays,undefined);
  assert.deepEqual(JSON.parse(crm.storage.get(bonfigli)),saved);
});

test('exporta metadatos verificables y rechaza datos, conteos o empresa alterados',async () => {
  const crm = setup();
  const backup = await crm.make(sample);
  assert.equal(backup.company,'bonfigli');
  assert.equal(backup.version,1);
  assert.match(backup.appVersion,/^\d+$/);
  assert.equal(new Date(backup.createdAt).toISOString(),backup.createdAt);
  assert.equal(backup.counts.products,1);
  assert.equal(backup.counts.commissionSales,0);
  assert.equal((await crm.inspect(backup)).source.name,'Bonfigli');
  await assert.rejects(crm.inspect({...backup,company:'dimafe'}),/huella/);
  await assert.rejects(crm.inspect({...backup,version:2}),/versión/);
  await assert.rejects(crm.inspect({...backup,counts:{...backup.counts,products:0}}),/conteos/);
  const changed = structuredClone(backup);
  changed.data.products[0].price = 11;
  await assert.rejects(crm.inspect(changed),/huella/);
  await assert.rejects(crm.make({...empty,payments:[{id:'p',clientId:'inexistente'}]}),/Estructura/);
});

test('muestra origen y destino, bloquea otra empresa y legacy aunque el archivo parezca identificado',async () => {
  const crm = setup();
  await crm.preview(await crm.make(sample,'dimafe'));
  assert.match(crm.node('#modal-body').innerHTML,/origen<\/dt><dd>Dimafe/);
  assert.match(crm.node('#modal-body').innerHTML,/destino<\/dt><dd>Bonfigli/);
  assert.doesNotMatch(crm.node('#modal-body').innerHTML,/confirm-restore/);
  await crm.preview(sample,'empresa-1-bonfigli.json');
  assert.match(crm.node('#modal-body').innerHTML,/Sin identificar/);
  assert.doesNotMatch(crm.node('#modal-body').innerHTML,/confirm-restore/);
  assert.deepEqual(crm.writes,[]);
});

test('cancelar conserva los datos y confirmar guarda el original antes de reemplazar',async () => {
  const original = JSON.stringify(empty,null,2);
  const crm = setup(original);
  const backup = await crm.make(sample);
  const source = JSON.stringify(backup);
  await crm.preview(backup);
  crm.node('#cancel-restore').onclick();
  assert.deepEqual(crm.writes,[]);
  await crm.preview(backup);
  await crm.confirm();
  assert.equal(JSON.stringify(backup),source);
  assert.equal(crm.writes.length,2);
  const [copyKey,target] = crm.writes;
  assert.ok(copyKey.startsWith(bonfigli+':pre-restore:'));
  assert.equal(target,bonfigli);
  assert.equal(JSON.parse(crm.storage.get(copyKey)).raw,original);
  assert.deepEqual(JSON.parse(crm.storage.get(bonfigli)),sample);
  assert.deepEqual(JSON.parse(crm.storage.get(dimafe)),empty);
});

test('si falta espacio para la copia o cambia el destino pendiente se cancela el reemplazo',async () => {
  const crm = setup();
  const backup = await crm.make(sample);
  await crm.preview(backup);
  crm.localStorage.reject = key=>key.includes(':pre-restore:');
  await crm.confirm();
  assert.deepEqual(crm.writes,[]);
  assert.match(crm.warnings.at(-1),/cancelada/);
  crm.localStorage.reject = null;
  await crm.preview(backup);
  crm.storage.set(bonfigli,JSON.stringify({...empty,otherTab:true}));
  await crm.confirm();
  assert.deepEqual(crm.writes,[]);
  assert.match(crm.warnings.at(-1),/datos de destino cambiaron/);
});

test('conserva el texto original ilegible y retiene la copia si falla el reemplazo',async () => {
  const original = '{registro truncado';
  const crm = setup(original);
  await crm.preview(await crm.make(sample));
  crm.localStorage.reject = key=>key===bonfigli;
  await crm.confirm();
  assert.equal(crm.writes.length,1);
  assert.equal(crm.storage.get(bonfigli),original);
  assert.equal(JSON.parse(crm.storage.get(crm.writes[0])).raw,original);
});

test('exporta con el ID estable tras renombrar y permite descargar la copia previa',async () => {
  const crm = setup();
  crm.rename('Nombre alternativo');
  await crm.node('#backup').onclick();
  const exported = JSON.parse(crm.downloads.at(-1).raw);
  assert.equal(exported.company,'bonfigli');
  await crm.preview(await crm.make(sample));
  assert.match(crm.node('#modal-body').innerHTML,/Bonfigli \(Nombre alternativo\)/);
  await crm.confirm();
  crm.node('#recovery-copy').value = crm.writes[0];
  await crm.node('#download-recovery').onclick();
  const recovered = JSON.parse(crm.downloads.at(-1).raw);
  assert.equal((await crm.inspect(recovered)).source.id,'bonfigli');
  assert.deepEqual(recovered.data,empty);
});

test('genera el PDF de todas las facturas con saldo de la empresa activa sin cambiar los datos', async () => {
  const customer = {id:'c1',name:'Alfa <Centro> & Cía',phone:'',address:'',notes:'',followup:'',opening:25,discount:0};
  const invoice = {id:'1',clientId:'c1',number:'PAGADA-1',amount:100,date:'2024-01-01',due:'2024-02-01',notes:''};
  const original = {...empty,
    clients:[customer,{...customer,id:'c2',name:'Beta',opening:0},{...customer,id:'c3',name:'Sin facturas'}],
    invoices:[invoice,{...invoice,id:'2',number:'PARCIAL-2',date:'2024-01-02',due:'2024-02-02'},
      {...invoice,id:'3',clientId:'c2',number:'PENDIENTE-3',amount:200,due:'2099-12-31'}],
    payments:[{id:'p1',clientId:'c1',amount:150,date:'2024-02-01',note:''},
      {id:'p2',clientId:'c2',amount:200,date:'2024-02-01',note:'',voidedAt:'2024-02-02T00:00:00Z'}],
  };
  const crm = setup(JSON.stringify(original));
  crm.run("presentPdf = (doc,name,title) => pdfs.push({doc,name,title}); view='cuentas'; render()");
  crm.node('#invoice-search').value='PAGADA';
  crm.node('#invoice-filter').value='paid';
  crm.node('#invoice-filter').onchange();
  assert.match(crm.node('#invoice-results').innerHTML,/PAGADA-1/);
  await crm.node('#print-pending-invoices').onclick();
  assert.equal(crm.pdfs.length,1);
  const {doc,name,title} = crm.pdfs[0];
  assert.equal(title,'Facturas pendientes');
  assert.match(name,/^Bonfigli-facturas-pendientes-.*\.pdf$/);
  const pdf=doc.output();
  assert.match(pdf,/Total pendiente: \$ 275,00/);
  assert.match(pdf,/Alfa <Centro> & Cía/);
  assert.match(pdf,/PARCIAL-2[\s\S]*PENDIENTE-3/);
  assert.doesNotMatch(pdf,/PAGADA-1|Sin facturas/);
  assert.deepEqual(JSON.parse(JSON.stringify(crm.run('companyPendingInvoices().map(i=>i.pending)'))),[75,200]);
  assert.deepEqual(crm.writes,[]);

  crm.run("close(); companyId='2'; KEY='ferreteria-crm-v1-company-2'; loadCompany(); render()");
  await crm.node('#print-pending-invoices').onclick();
  assert.equal(crm.pdfs.length,1);
  assert.match(crm.node('#toast').textContent,/No hay facturas pendientes/);
  assert.deepEqual(crm.writes,[]);
});

test('el PDF mantiene 24 facturas legibles en una hoja y pagina listados más largos', () => {
  const build = setup().run('buildPendingInvoicesPdf');
  const invoices = Array.from({length:140},(_,i)=>({
    customerName:i%7===0?'Cooperativa de Insumos y Herramientas Agrícolas del Centro y del Sur':'Casa de Herramientas Modelo del Centro',
    number:`TEST-${1000+i}`,due:'2026-12-01',amount:123456.78,paid:1,pending:123455.78,
  }));
  const compact = build(invoices.slice(0,24),'Bonfigli de prueba','2026-12-10',jsPDF);
  assert.equal(compact.getNumberOfPages(),1);
  assert.match(compact.output(),/Total pendiente: \$ 2\.962\.938,72/);

  const long = build(invoices,'Bonfigli de prueba','2026-12-10',jsPDF);
  assert.ok(long.getNumberOfPages()>1);
  const pdf = long.output();
  for (const {number} of invoices) assert.equal(pdf.split(`(${number})`).length,2,number);
  assert.equal(pdf.split('(Cliente)').length-1,long.getNumberOfPages());
  const lastPage = long.internal.pages.at(-1).join('\n');
  assert.match(lastPage,/TEST-1139/);
  assert.match(lastPage,/Total pendiente: \$ 17\.283\.809,20/);
});

test('Cabos Castelli copia solo fichas de Dimafe y conserva ambos orígenes', async () => {
  const crm = setup();
  const cabos = 'ferreteria-crm-v1-company-3';
  const source = {...empty, clients:[{
    id:'d1', name:'Prueba Dimafe', phone:'123', address:'Calle de prueba 1',
    cuit:'', zone:'Sur', email:'test@example.com', deliveryAddress:'Depósito',
    transport:'Transporte de prueba', notes:'Nota interna', followup:'2026-12-20',
    opening:100, discount:8, paymentTermDays:30
  }], products:[{id:'p1',code:'TEST',name:'No copiar',price:10}],
  payments:[{id:'cobro',clientId:'d1',amount:10,date:'2026-12-15',note:'No copiar'}]};
  const dimafeRaw = JSON.stringify(source), bonfigliRaw=crm.storage.get(bonfigli);
  crm.storage.set(dimafe,dimafeRaw);

  crm.run('previewDimafeClientCopy()');
  assert.equal(crm.storage.get(cabos),undefined);
  crm.node('#company-select').onchange({target:{value:'3'}});
  assert.equal(crm.run('KEY'),cabos);
  crm.run('previewDimafeClientCopy()');
  assert.match(crm.node('#modal-body').innerHTML,/Se copiarán <strong>1<\/strong>/);
  crm.node('#cancel-client-copy').onclick();
  assert.equal(crm.storage.get(cabos),undefined);

  crm.run('previewDimafeClientCopy()');
  crm.storage.set(cabos, JSON.stringify({...empty,products:[{id:'cab-p',code:'CAB',name:'Existente',price:5}]}));
  crm.node('#confirm-client-copy').onclick();
  assert.equal(JSON.parse(crm.storage.get(cabos)).clients.length,0);
  assert.match(crm.warnings.at(-1),/Cambió una de las empresas/);

  crm.run('previewDimafeClientCopy()');
  crm.node('#confirm-client-copy').onclick();
  const outcome=JSON.parse(crm.storage.get(cabos));
  const [copied] = outcome.clients;
  assert.notEqual(copied.id,'d1');
  const {id,...fields} = copied;
  assert.deepEqual(fields,{
    name:'Prueba Dimafe', cuit:'', zone:'Sur', email:'test@example.com', phone:'123',
    address:'Calle de prueba 1', deliveryAddress:'Depósito', transport:'Transporte de prueba',
    opening:0,discount:0,notes:'',followup:''
  });
  assert.equal(outcome.products[0].id,'cab-p');
  for(const type of ['orders','payments','invoices']) assert.deepEqual(outcome[type],[]);
  assert.equal(crm.storage.get(dimafe),dimafeRaw);
  assert.equal(crm.storage.get(bonfigli),bonfigliRaw);
  crm.run('previewDimafeClientCopy()');
  crm.node('#confirm-client-copy').onclick();
  assert.equal(JSON.parse(crm.storage.get(cabos)).clients.length,1);
  crm.run("view='datos'; render()");
  await crm.node('#backup').onclick();
  const saved=JSON.parse(crm.downloads.at(-1).raw);
  assert.equal(saved.company,'cabos-castelli');
  assert.equal((await crm.inspect(saved)).source.name,'Cabos Castelli');
  await crm.preview(await crm.make(source,'dimafe'));
  assert.match(crm.node('#modal-body').innerHTML,/pertenece a otra empresa/i);
  const logo = await crm.run("loadCompanyLogo('3')");
  assert.equal(logo,null);
  assert.equal(crm.run('drawPdfCompanyLogo(null,null)'),18);
});

test('crea una empresa vacía desde el menú y no modifica a las tres existentes', () => {
  const crm=setup(JSON.stringify(sample));
  const legacyKeys=[bonfigli,dimafe,'ferreteria-crm-v1-company-3'];
  crm.storage.set(legacyKeys[2],JSON.stringify(sample));
  const original=legacyKeys.map(key=>crm.storage.get(key));
  const create=name=>{
    crm.node('#new-company-button').onclick();
    crm.node('#new-company-name').value=name;
    crm.node('#new-company-form').onsubmit({preventDefault(){}});
  };
  create('  dimafe  ');
  assert.match(crm.warnings.at(-1),/Ya existe/);
  assert.equal(crm.storage.get('ferreteria-local-companies-v1'),undefined);
  create('Nueva & <Empresa>');
  const id=crm.run('companyId'), key=crm.run('KEY');
  assert.match(id,/^local-/);
  assert.match(crm.node('#company-select').innerHTML,/Nueva &amp; &lt;Empresa&gt;/);
  assert.equal(crm.run('JSON.stringify(db)'),JSON.stringify(empty));
  crm.run("persist({...db,products:[{id:'new',name:'Nuevo',code:'NEW',price:5}]})");
  crm.node('#rename-company').onclick();
  crm.node('#company-name').value='Nombre actualizado';
  crm.node('#company-form').onsubmit({preventDefault(){}});
  assert.equal(crm.run('KEY'),key);
  assert.equal(JSON.parse(crm.storage.get(key)).products[0].id,'new');
  assert.equal(JSON.parse(crm.storage.get('ferreteria-local-companies-v1'))[id],'Nombre actualizado');
  crm.node('#company-select').onchange({target:{value:'1'}});
  crm.node('#company-select').onchange({target:{value:id}});
  assert.equal(crm.run('db.products[0].code'),'NEW');
  assert.deepEqual(legacyKeys.map(key=>crm.storage.get(key)),original);
});

test('respaldo de empresa creada manualmente se recupera como empresa separada', async () => {
  const sender=setup(), receiver=setup(JSON.stringify(sample));
  const id='local-00000000-0000-4000-8000-000000000015';
  sender.run(`registerLocalCompany('${id}','Empresa prueba')`);
  const backup=await sender.make(sample,id);
  assert.equal(backup.companyName,'Empresa prueba');
  await assert.rejects(sender.inspect({...backup,companyName:'Otro nombre'}),/huella/);
  await receiver.preview(backup);
  assert.match(receiver.node('#modal-body').innerHTML,/sin reemplazar Bonfigli/);
  const newKey=`ferreteria-crm-v1-company-${id}`;
  assert.equal(receiver.storage.get(newKey),undefined);
  receiver.node('#create-company-from-backup').onclick();
  assert.equal(receiver.run('companyId'),id);
  assert.equal(receiver.storage.get(bonfigli),JSON.stringify(sample));
  assert.equal(receiver.storage.get(newKey),JSON.stringify(sample));
  assert.equal(JSON.parse(receiver.storage.get('ferreteria-local-companies-v1'))[id],'Empresa prueba');
  receiver.node('#company-select').onchange({target:{value:'2'}});
  await receiver.preview(backup);
  assert.match(receiver.node('#modal-body').innerHTML,/pertenece a otra empresa/);
});

test('pedidos: 5.076 productos, selector acotado y código exacto con Enter', () => {
  const n=5076;
  const products=Array.from({length:n},(_,i)=>({id:'sku-'+i,code:'CAB'+String(i).padStart(5,'0'),name:'Artículo '+i,price:1+i}));
  products[n-4].code='000123';
  products[n-3].code='DUP';
  products[n-2].code=' dup ';
  const buyer={id:'c1',name:'Cliente sintético',phone:'',address:'',notes:'',followup:'',opening:0,discount:0};
  const crm=setup(JSON.stringify({...empty,products,clients:[buyer]}));
  const enter=()=>({key:'Enter',preventDefault(){}});
  crm.run('newOrder()');
  const select=crm.node('#add-product');
  const options=()=>[...select.innerHTML.matchAll(/<option /g)].length;
  assert.equal(options(),61);
  assert.match(crm.node('#order-product-count').textContent,/1 a 60 de 5076/);
  crm.node('#order-products-next').onclick();
  assert.equal(options(),61);
  assert.match(crm.node('#order-product-count').textContent,/61 a 120 de 5076/);
  const search=crm.node('#product-search');
  search.value='000123';search.oninput();
  assert.equal(options(),2);
  assert.match(crm.node('#exact-product').textContent,/000123/);
  assert.equal(crm.node('#order-product-pages').hidden,true);
  search.onkeydown(enter());
  assert.match(crm.node('#order-lines').innerHTML,/Artículo 5072/);
  assert.equal(crm.node('[data-qty="0"]').didFocus,true);
  assert.equal(crm.node('[data-qty="0"]').didSelect,true);
  const qty=crm.node('[data-qty="0"]');
  Object.assign(qty,{dataset:{qty:'0'},valueAsNumber:4,reportValidity:()=>true});
  crm.node('#order-lines').onkeydown({...enter(),target:qty});
  assert.equal(search.value,'');
  assert.equal(search.didFocus,true);
  assert.equal(options(),61);
  assert.match(crm.node('#order-product-count').textContent,/1 a 60 de 5076/);
  search.value='DUP';search.oninput();
  assert.equal(options(),3);
  assert.equal(crm.node('#exact-product').hidden,true);
  search.onkeydown(enter());
  assert.match(crm.warnings.at(-1),/código exacto/);
  assert.match(crm.node('#order-lines').innerHTML,/Artículo 5072/);
  assert.doesNotMatch(crm.node('#order-lines').innerHTML,/Artículo 5073/);
  select.onchange({target:{value:'sku-5073'}});
  assert.match(crm.node('#order-lines').innerHTML,/Artículo 5073/);
  assert.equal(crm.writes.length,0);
});

test('cambia la dirección de un pedido sin tocar el otro local, el cliente ni los importes', () => {
  const customer = {id:'c1',name:'Cliente sintético',phone:'',address:'Domicilio fiscal',deliveryAddress:'Local habitual',transport:'Transporte habitual',notes:'',followup:'',opening:0,discount:15};
  const order = {id:'o1',number:1,clientId:customer.id,date:'2026-12-10',status:'Preparado',notes:'Original',transport:'Otro transporte',
    lines:[{productId:'p1',code:'PRUEBA',name:'Artículo de prueba',price:100,qty:2}],subtotal:200,discount:10,discountAmount:20,total:180};
  const initial = {...empty,clients:[customer],orders:[order,{...order,id:'o2',number:2,deliveryAddress:'Segundo local'}]};
  const crm = setup(JSON.stringify(initial));
  const current = () => JSON.parse(crm.storage.get(bonfigli));
  const field = crm.node('#change-order-delivery-address');
  const submit = () => crm.node('#change-order-delivery-form').onsubmit({preventDefault() {}});
  crm.run("changeOrderDelivery('o1')");
  assert.match(crm.node('#modal-body').innerHTML,/value="Local habitual"/);
  field.value = '  Tercer local & depósito  ';
  crm.node('#cancel-order-delivery').onclick();
  assert.deepEqual(current(),initial);
  crm.run("changeOrderDelivery('o1')");
  field.value = '  Tercer local & depósito  ';
  submit();
  assert.deepEqual(current(),{...initial,orders:[{...order,deliveryAddress:'Tercer local & depósito'},initial.orders[1]]});
  assert.match(crm.node('#modal-body').innerHTML,/Tercer local &amp; depósito/);
  const pdf = crm.run("buildOrderPdf(db.orders[0], db.clients[0], 'Bonfigli', window.jspdf.jsPDF, null).output()");
  assert.match(pdf,/Tercer local & dep/);
  assert.doesNotMatch(pdf,/Local habitual|Segundo local/);
  crm.run("changeOrderDelivery('o1')");
  field.value = 'x'.repeat(251);
  submit();
  assert.equal(current().orders[0].deliveryAddress,'Tercer local & depósito');
  field.value = ' ';
  submit();
  assert.equal(current().orders[0].deliveryAddress,'Local habitual');
  assert.equal(crm.run("deliveryForOrder({}, {address:'Dirección principal'})"),'Dirección principal');
  crm.run("changeOrderDelivery('o1'); switchCompany('2')");
  field.value = 'No debe guardarse';
  submit();
  assert.equal(current().orders[0].deliveryAddress,'Local habitual');
  assert.deepEqual(JSON.parse(crm.storage.get(dimafe)),empty);
});

test('guarda un segundo local y ofrece las direcciones del cliente activo sin cambiar su domicilio', async () => {
  const customer = {id:'c1',name:'Cliente sintético',phone:'',address:'Domicilio fiscal',deliveryAddress:'Local habitual',notes:'',followup:'',opening:0,discount:15};
  const crm = setup(JSON.stringify({...empty,clients:[customer]}));
  const form = values => crm.node('#client-form').onsubmit({preventDefault(){},target:values});
  crm.run("editClient('c1')");
  assert.match(crm.node('#modal-body').innerHTML,/Segunda dirección de entrega/);
  form({name:customer.name,address:customer.address,'delivery-address':customer.deliveryAddress,'second-delivery-address':' Local alternativo & depósito ',discount:'15',opening:'0'});
  const data = JSON.parse(crm.storage.get(bonfigli));
  assert.equal(data.clients[0].address,'Domicilio fiscal');
  assert.equal(data.clients[0].deliveryAddress,'Local habitual');
  assert.equal(data.clients[0].secondDeliveryAddress,'Local alternativo & depósito');
  const backup = await crm.make(data);
  assert.equal(backup.data.clients[0].secondDeliveryAddress,'Local alternativo & depósito');
  assert.throws(() => crm.run("validateBackup({...db,clients:[{...db.clients[0],secondDeliveryAddress:42}]})"));
  assert.throws(() => crm.run("validateBackup({...db,clients:[{...db.clients[0],secondDeliveryAddress:'x'.repeat(251)}]})"));
  crm.run("changeOrderDelivery('no-existe')");
  crm.run("const testPicker = bindDeliveryLocationPicker($('#order-delivery-location'), $('#order-delivery-address')); testPicker(db.clients[0]);");
  const sel = crm.node('#order-delivery-location');
  const field = crm.node('#order-delivery-address');
  assert.match(sel.innerHTML,/Local alternativo &amp; depósito/);
  sel.value = 'second';
  sel.onchange();
  assert.equal(field.value,'Local alternativo & depósito');
  assert.equal(JSON.parse(crm.storage.get(bonfigli)).orders.length,0);
  crm.run("testPicker({address:'Otro cliente'});");
  assert.doesNotMatch(sel.innerHTML,/Local alternativo/);
});

test('dictado admite la puntuación de Siri sin adivinar códigos ni cantidades', () => {
  const crm=setup();
  const parse=crm.run('parseSpokenOrder');
  const parsed=s=>JSON.parse(JSON.stringify(parse(s)));
  for(const [phrase,code,qty] of [
    ['Código 123, cantidad 2.','123',2],
    ['Código: 000123; cantidad: dos.','000123',2],
    ['artículo A-12, cantidad de 1,5','a-12',1.5],
    ['producto ABC cantidad veinte','abc',20],
    ['ABC x 3','abc',3],
    ['ABC por 2.125','abc',2.125],
    ['¿Código ABC, cantidad 4?','abc',4]
  ]) assert.deepEqual(parsed(phrase),{code,qty},phrase);
  for(const phrase of ['ABC cantidad 0','ABC cantidad -2','ABC cantidad 1,2345','ABC cantidad 1000001','ABC cantidad 1e3','ABC cantidad dos cajas','ABC cantidad 2 ABC cantidad 3','A B C cantidad 2','ABC cantidad cien']) assert.equal(parse(phrase),null,phrase);
  const lookup=crm.run('buildOrderProductLookup')([{id:'1',code:'ABC'},{id:'2',code:'abc'}]);
  assert.equal(lookup.exact(parse('ABC, cantidad 2').code),null);
});

test('dictado procesa resultado móvil, no modifica memoria hasta guardar y rechaza duplicados', () => {
  const products=[{id:'p1',code:'123',name:'Artículo ficticio',price:10},{id:'p2',code:'DUP',name:'Duplicado A',price:20},{id:'p3',code:'dup',name:'Duplicado B',price:30}];
  const buyer={id:'c1',name:'Cliente ficticio',phone:'',address:'',notes:'',followup:'',opening:0,discount:0};
  const initial=JSON.stringify({...empty,products,clients:[buyer]});
  const crm=setup(initial);
  crm.run('window.SpeechRecognition=class {constructor(){window.testRecognition=this;} start(){} stop(){this.onend?.();}}; newOrder()');
  const button=crm.node('#dictate-order'), status=crm.node('#voice-order-status'), lines=crm.node('#order-lines');
  function dictate(text) {button.onclick();const recognition=crm.run('window.testRecognition');recognition.onresult({results:[[{transcript:text}]]});recognition.onend();}
  dictate('Código 123, cantidad 2.');
  assert.match(lines.innerHTML,/value="2" data-qty="0"/);
  assert.match(status.textContent,/Agregado: 123/);
  dictate('código 123 cantidad dos');
  assert.match(lines.innerHTML,/value="4" data-qty="0"/);
  dictate('DUP, cantidad 8');
  assert.match(status.textContent,/No encontré un código único/);
  assert.doesNotMatch(lines.innerHTML,/Duplicado/);
  dictate('123, cantidad cero');
  assert.match(lines.innerHTML,/value="4" data-qty="0"/);
  button.isConnected=false;
  dictate('123, cantidad 5');
  assert.match(lines.innerHTML,/value="4" data-qty="0"/);
  assert.equal(crm.storage.get(bonfigli),initial);
});

test('dictado de código completo: 100 15 significa 10015 y la cantidad queda seleccionada', () => {
  const products=[{id:'p1',code:'100',name:'Artículo 100',price:10},{id:'p2',code:'10015',name:'Acople ficticio',price:99},{id:'p3',code:'50069',name:'Segundo acople ficticio',price:20},{id:'p4',code:'DUP',name:'Duplicado A',price:1},{id:'p5',code:'dup',name:'Duplicado B',price:2}];
  const buyer={id:'c1',name:'Cliente ficticio',phone:'',address:'',notes:'',followup:'',opening:0,discount:0};
  const initial=JSON.stringify({...empty,products,clients:[buyer]});
  const crm=setup(initial);
  const parse=crm.run('parseSpokenOrder');
  assert.equal(parse('100 15'),null);
  const lookup=crm.run('buildOrderProductLookup')(products);
  const resolve=crm.run('resolveSpokenCode');
  assert.equal(resolve('100 15',lookup.exact).code,'10015');
  assert.equal(resolve('Código 500 69.',lookup.exact).code,'50069');
  assert.equal(resolve('10015',lookup.exact).code,'10015');
  assert.equal(resolve('D U P',lookup.exact),null);
  assert.equal(resolve('100 28',lookup.exact),null);
  assert.equal(resolve('100 cantidad cero',lookup.exact),null);
  const amb=crm.run('buildOrderProductLookup')([{id:'r1',code:'100 15'},{id:'r2',code:'10015'}]);
  assert.equal(resolve('100 15',amb.exact),null);
  crm.run('window.SpeechRecognition=class {constructor(){window.testRecognition=this;} start(){} stop(){this.onend?.();}}; newOrder()');
  const button=crm.node('#dictate-order'), status=crm.node('#voice-order-status'), lines=crm.node('#order-lines'), editor=crm.node('#voice-order-editor'), input=crm.node('#voice-order-text'), add=crm.node('#voice-order-add');
  function dictate(text) {button.onclick();const recognition=crm.run('window.testRecognition');recognition.onresult({results:[[{transcript:text}]]});recognition.onend();}
  dictate('100 15');
  assert.match(status.textContent,/Agregado: 10015/);
  assert.match(lines.innerHTML,/Acople ficticio/);
  assert.match(lines.innerHTML,/value="1" data-qty="0"/);
  assert.equal(crm.node('[data-qty="0"]').didFocus,true);
  assert.equal(crm.node('[data-qty="0"]').didSelect,true);
  assert.equal(editor.hidden,true);
  add.onclick(); assert.equal((lines.innerHTML.match(/data-qty=/g)||[]).length,1);
  dictate('500 69');
  assert.match(lines.innerHTML,/Segundo acople ficticio/);
  assert.match(lines.innerHTML,/value="1" data-qty="1"/);
  assert.equal(crm.node('[data-qty="1"]').didFocus,true);
  dictate('no reconocido');
  assert.equal(editor.hidden,false); assert.equal(input.value,'no reconocido');
  input.value='código 100 cantidad 15';add.onclick();
  assert.match(lines.innerHTML,/value="15" data-qty="2"/);
  assert.equal(editor.hidden,true);
  button.onclick();crm.run('window.testRecognition').onend();
  assert.equal(editor.hidden,false);
  assert.match(status.textContent,/No llegó ningún texto/);
  assert.equal(crm.storage.get(bonfigli),initial);
});

test('cada dictado inicia un reconocedor nuevo y descarta eventos tardíos', () => {
  const products=[{id:'p1',code:'100',name:'Artículo 100',price:10},{id:'p2',code:'101',name:'Artículo 101',price:20}];
  const buyer={id:'c1',name:'Cliente ficticio',phone:'',address:'',notes:'',followup:'',opening:0,discount:0};
  const initial=JSON.stringify({...empty,products,clients:[buyer]});
  const crm=setup(initial);
  crm.run('window.SpeechRecognition=class{constructor(){window.testRecognition=this;} start(){} stop(){}};newOrder()');
  const button=crm.node('#dictate-order'),lines=crm.node('#order-lines'),status=crm.node('#voice-order-status');
  button.onclick();
  const first=crm.run('window.testRecognition');
  first.onresult({results:[[{transcript:'100 cantidad 15'}]]});
  assert.match(lines.innerHTML,/value="15" data-qty="0"/);
  assert.match(button.textContent,/Dictar otro/);
  button.onclick();
  const second=crm.run('window.testRecognition');
  assert.notEqual(first,second);
  // Old end/result callbacks must not reset or mutate the new session.
  first.onend();first.onresult({results:[[{transcript:'100 cantidad 15'}]]});
  assert.equal(button.textContent,'Detener dictado');
  assert.match(lines.innerHTML,/value="15" data-qty="0"/);
  second.onresult({results:[[{transcript:'100 cantidad 15'}]]});
  assert.match(lines.innerHTML,/value="30" data-qty="0"/);
  assert.match(status.textContent,/total en línea: 30/);
  button.onclick();
  crm.run('window.testRecognition').onresult({results:[[{transcript:'101 cantidad 5'}]]});
  assert.match(lines.innerHTML,/value="5" data-qty="1"/);
  assert.equal(crm.storage.get(bonfigli),initial);
});
