'use strict';
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const vm=require('node:vm');
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
const ctx=vm.createContext({round,db:{}});
vm.runInContext(readFileSync(join(__dirname,'../comisiones.js'),'utf8'),ctx);
const rows=(data,from='',through='')=>JSON.parse(JSON.stringify(ctx.periodCommissionRows(data,from,through)));
const fc=(id,amount,date,mode,rate)=>({id,number:id,amount,date,commission:{mode,rate}});
const pago=(id,amount,date,mode,rate,extra={})=>({id,amount,date,commission:{mode,rate},...extra});
test('sobre facturado: cobra 50.000 una vez, incluso si el cliente paga después',()=>{
  const data={invoices:[fc('FC-1',1000000,'2026-12-28','invoice',5)],
    payments:[pago('P1',400000,'2027-01-10','invoice',5)]};
  assert.equal(rows(data,'2026-12-01','2026-12-31')[0].fee,50000);
  assert.deepEqual(rows(data,'2027-01-01','2027-01-31'),[]);
});
test('cobranza parcial y medios combinados: se usa un solo importe por recibo',()=>{
  const data={invoices:[fc('FC-2',1000000,'2026-12-28','payment',5)],
    payments:[pago('P1',400000,'2027-01-10','payment',5,{receipt:{number:1,tenders:[{method:'Cheque',amount:300000},{method:'Transferencia',amount:100000}]}}),
      pago('P2',200000,'2027-01-20','payment',7)]};
  assert.deepEqual(rows(data,'2026-12-01','2026-12-31'),[]);
  assert.equal(rows(data,'2027-01-10','2027-01-10')[0].fee,20000);
  assert.deepEqual(rows(data,'2027-01-01','2027-01-31').map(r=>r.fee),[20000,14000]);
  data.payments[0].amount=300000;
  data.payments[1].voidedAt='2027-01-22T00:00:00Z';
  assert.deepEqual(rows(data).map(r=>r.fee),[15000]);
});
test('los movimientos anteriores sin condiciones no se recalculan; no se acepta una tasa inválida',()=>{
  ctx.db={commissionMode:'payment'};
  assert.equal(ctx.commissionTerms({commissionRate:-1}),undefined);
  assert.equal(ctx.commissionTerms({commissionRate:101}),undefined);
  assert.equal(ctx.commissionTerms({commissionRate:'5'}),undefined);
  assert.equal(ctx.commissionTerms({commissionRate:0}).rate,0);
  const data={invoices:[{id:'old-i',date:'2026-12-10',amount:1000000}],
    payments:[{id:'old-p',date:'2026-12-11',amount:400000}]};
  assert.deepEqual(rows(data),[]);
  assert.equal(ctx.commissionModeLocked(data),false);
  data.payments.push(pago('P1',400000,'2026-12-12','payment',5));
  assert.equal(ctx.commissionModeLocked(data),true);
});

test('carga masiva: previsualiza nuevas tasas y reemplazos sin modificar clientes',()=>{
  const clients=[{id:'a',commissionRate:5},{id:'b'},{id:'c',commissionRate:6}];
  const snapshot=JSON.stringify(clients);
  const all=ctx.bulkCommissionPlan(clients,6,'all');
  assert.equal(all.changing,2);assert.equal(all.added,1);assert.equal(all.replaced,1);
  assert.deepEqual([...all.ids],['a','b']);
  const missing=ctx.bulkCommissionPlan(clients,8,'missing');
  assert.deepEqual([...missing.ids],['b']);
  assert.equal(JSON.stringify(clients),snapshot);
  assert.throws(()=>ctx.bulkCommissionPlan(clients,101,'all'));
  assert.throws(()=>ctx.bulkCommissionPlan(clients,5,'invalid'));
});

test('detecta pendientes de la modalidad activa, excluye fechas, anulados y comisiones existentes',()=>{
  const data={commissionMode:'payment',clients:[{id:'c',commissionRate:9},{id:'missing'}],
    invoices:[{id:'i',clientId:'c',amount:1000,date:'2026-12-01'}],
    payments:[{id:'p',clientId:'c',amount:100000,date:'2026-12-01'},
      {id:'old',clientId:'c',amount:100,date:'2026-11-01'},
      {id:'void',clientId:'c',amount:100,date:'2026-12-01',voidedAt:'2026-12-02T00:00:00Z'},
      {id:'assigned',clientId:'c',amount:100,date:'2026-12-02',commission:{mode:'payment',rate:5}},
      {id:'missing',clientId:'missing',amount:100,date:'2026-12-03'}]};
  const snapshot=JSON.stringify(data);
  const rows=ctx.pendingCommissionRows(data,'2026-12-01','2026-12-31');
  assert.deepEqual([...rows].map(r=>r.movement.id),['p','missing']);
  assert.equal(rows[0].fee,9000);assert.equal(rows[1].fee,undefined);
  assert.equal(JSON.stringify(data),snapshot);
  data.commissionMode='invoice';
  assert.equal(ctx.pendingCommissionRows(data,'','')[0].movement.id,'i');
  data.commissionMode=undefined;
  assert.equal(ctx.pendingCommissionRows(data,'','').length,0);
});

test('porcentajes escritos con coma o punto y signo opcional; vacío o fuera de rango se rechaza',()=>{
  for(const [txt,n] of [['7',7],['11,25 %',11.25],['0',0],['100',100],['4.50',4.5]]) assert.equal(ctx.parseBulkCommissionRate(txt),n);
  for(const txt of ['','101','-1','hola','1e1','7,999','2+3']) assert.ok(Number.isNaN(ctx.parseBulkCommissionRate(txt)));
});
