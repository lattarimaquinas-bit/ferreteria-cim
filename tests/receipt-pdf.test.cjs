/* Ejecutar con node --test tests/receipt-pdf.test.cjs. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = fs.readFileSync(path.resolve(__dirname,'../app.js'),'utf8');
const {jsPDF} = require('../jspdf.umd.min.js');
const source = ['RECEIPT_ISSUERS','money','prettyDate','formatCuit'].map(name => {
  const declaration = app.match(new RegExp('^const '+name+' = (?:\\{[^]*?^\\};|.*)|^function '+name+'\\(.*','m'));
  return declaration[0];
}).join('\n') + '\n' + app.match(/^function cuitDigits\(.*$/m)[0] + '\n'
  + app.slice(app.indexOf('function buildReceiptPdf('), app.indexOf('async function downloadReceiptPdf('));
const {buildReceiptPdf, RECEIPT_ISSUERS} = vm.runInNewContext(source+'\n({buildReceiptPdf,RECEIPT_ISSUERS})');
const customer = {name:'Cliente de prueba',address:'Domicilio de prueba',phone:'000-000',zone:'Zona de prueba'};
const payment = {
  id:'p-sintetico', date:'2026-11-12', amount:1500.25, note:'Pago de prueba',
  receipt:{
    number:42, issuedAt:'2026-12-02T01:30:00.000Z',
    clientName:customer.name, clientAddress:customer.address, clientPhone:customer.phone,
    balanceBefore:1490.00, balanceAfter:-10.25,
    tenders:[{method:'Transferencia',reference:'TRANSF-001',amount:1250.25},{method:'Cheque',reference:'CHEQUE-002',bank:'Banco de prueba',due:'2026-12-15',amount:250}],
    applications:[
      ...Array.from({length:5},(_,i)=>({type:'invoice',number:'FC-'+(101+i),invoiceAmount:350,amount:298,pendingAfter:52})),
      {type:'advance',number:'Saldo a favor',amount:10.25},
    ],
  },
};
const logos = {1:'bonfigli-oscuro.png',2:'dimafer-oscuro.png'};
const render = (p, company, index, expected, absent=[], statement) => {
  const logo = index ? new Uint8Array(fs.readFileSync(path.join(__dirname,'../logos',logos[index]))) : undefined;
  const snapshot = JSON.stringify(p);
  const doc = buildReceiptPdf(p,customer,company,jsPDF,logo,RECEIPT_ISSUERS[index],statement);
  assert.equal(JSON.stringify(p),snapshot);
  const pdf = doc.output();
  for (const value of expected) assert.ok(pdf.includes(value),value);
  for (const value of absent) assert.ok(!pdf.includes(value),value);
  return doc.getNumberOfPages();
};
assert.equal(render(payment,'Bonfigli',1,['01/12/2026','12/11/2026','FC-105','1.500,25','Saldo a favor del cliente','TRANSF-001','CHEQUE-002']),1);
const dimafe = structuredClone(payment);
dimafe.receipt.balanceBefore = 1600.25;
dimafe.receipt.balanceAfter = 100;
dimafe.receipt.applications = [{type:'invoice',number:'FC-201',invoiceAmount:1600.25,amount:1500.25,pendingAfter:100}];
assert.equal(render(dimafe,'Dimafe',2,['FC-201','1.500,25'],['Saldo a favor del cliente','20-16690464-2']),1);
assert.equal(render({...payment,receipt:undefined},'Dimafe',2,['Sin detalle','saldos hist']),1);
assert.equal(render({...payment,voidedAt:'2026-12-02T02:30:00Z'},'Bonfigli',1,['ANULADO','no acredita un pago vigente']),1);
const large = structuredClone(dimafe);
large.amount = 5000;
large.receipt.tenders = Array.from({length:50},(_,i)=>({method:'Transferencia',reference:'REF-'+String(i+1).padStart(3,'0'),amount:100}));
large.receipt.applications = Array.from({length:50},(_,i)=>({type:'invoice',number:'FACTURA-DE-PRUEBA-'+String(i+1).padStart(3,'0'),invoiceAmount:100,amount:100,pendingAfter:0}));
large.receipt.balanceBefore = large.amount;
large.receipt.balanceAfter = 0;
assert.ok(render(large,'Dimafe',2,['REF-050','FACTURA-DE-PRUEBA-050','5.000,00'])>1);

const clientId = 'cliente-sintetico';
const detailedPayment = {...dimafe, clientId};
const data = {
  clients:[{...customer,id:clientId,opening:100}],
  invoices:[{id:'i1',clientId,number:'FC-201',date:'2026-11-01',due:'2026-11-30',amount:1600.25}],
  payments:[
    {id:'p1',clientId,date:'2026-11-10',amount:100,note:'COBRO-ANTERIOR'},
    detailedPayment,
    {id:'p2',clientId,date:'2026-11-15',amount:50,note:'COBRO-POSTERIOR'},
    {id:'p3',clientId,date:'2026-11-15',amount:999,note:'ANULADO-DE-PRUEBA',voidedAt:'2026-11-16T00:00:00Z'},
  ],
};
const readFunction = name => app.match(new RegExp('^function '+name+'\\([^]*?^}', 'm'))[0];
const accountSource = source + '\n'
  + ['activePayments','invoiceBalances','accountStatement'].map(readFunction).join('\n') + '\n'
  + ['client','paymentDetail'].map(name=>app.match(new RegExp('^function '+name+'\\(.*$', 'm'))[0]).join('\n') + '\n'
  + app.match(/^const round = .*$/m)[0] + '\naccountStatement(clientId)';
const statement = vm.runInNewContext(accountSource,{
  db:data,clientId,structuredClone,companyId:'2',companyNames:{2:'Dimafe'},date:()=> '2026-12-01',
});
assert.equal(statement.balance,50);
assert.equal(statement.paymentTotal,1650.25);
assert.equal(statement.invoiceTotal,1600.25);
assert.equal(statement.rows.find(row=>row.paymentId===detailedPayment.id).balance,100);
render(detailedPayment,'Dimafe',2,[
  'COBRO-ANTERIOR','COBRO-POSTERIOR','este recibo','1.650,25','Saldo pendiente actual: $ 50,00','Saldo restante: $ 100,00',
],['ANULADO-DE-PRUEBA'],statement);
