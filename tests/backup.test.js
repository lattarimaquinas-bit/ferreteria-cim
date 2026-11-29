'use strict';
const assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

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
      options:[],isConnected:true,innerHTML:'',open:false,
      insertAdjacentHTML() {},querySelector:node,querySelectorAll:()=>[],closest:()=>node('.stack'),
      showModal() { this.open = true; },close() { this.open = false; },
    });
    return nodes.get(selector);
  }
  const context = vm.createContext({
    localStorage, window:{}, document:{querySelector:node,querySelectorAll:()=>[],addEventListener() {}},
    crypto:webcrypto, TextEncoder,setTimeout:()=>0,clearTimeout() {},downloads,
    alert: message=>warnings.push(message),
  });
  for (const file of ['comisiones.js','app.js']) {
    vm.runInContext(readFileSync(join(__dirname,'..',file),'utf8'),context,{filename:file});
  }
  vm.runInContext("download = (name,raw) => downloads.push({name,raw}); view = 'datos'; render()",context);
  return {
    storage, localStorage, node, warnings, writes, downloads,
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
