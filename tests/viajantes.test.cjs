'use strict';
const { readFileSync }=require('node:fs');
const { join }=require('node:path');
const { test }=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const ctx=vm.createContext({round:n=>Math.round((n+Number.EPSILON)*100)/100,prettyDate:d=>d});
for(const f of ['comisiones.js','viajantes.js'])vm.runInContext(readFileSync(join(__dirname,'..',f),'utf8'),ctx);
const data={salesReps:[{id:'a',name:'Ana',active:true},{id:'b',name:'Beto',active:true}],clients:[{id:'c',salesRepId:'b'}],orders:[],
 invoices:[{id:'i1',salesRepId:'a'},{id:'i2',salesRepId:'b'},{id:'old'}],payments:[]};
const payment={id:'p',clientId:'c',amount:160,receipt:{applications:[{type:'opening',amount:10},{type:'invoice',invoiceId:'i1',amount:100},{type:'invoice',invoiceId:'i2',amount:40},{type:'advance',amount:10}]}};
const plain=x=>JSON.parse(JSON.stringify(x));
test('atribución de factura original reparte cada cobro, apertura y anticipos sin titular',()=>{
 assert.deepEqual(plain(ctx.allocateSalesRepPayment(data,payment,'origin')), [{salesRepId:null,amount:20},{salesRepId:'a',amount:100},{salesRepId:'b',amount:40}]);
 assert.deepEqual(plain(ctx.allocateSalesRepPayment(data,payment,'current','b')),[{salesRepId:'b',amount:160}]);
 const p=ctx.snapshotSalesRepPayment(data,structuredClone(payment));
 const snapshot=plain(p);
 const later=structuredClone(data);later.clients[0].salesRepId='a';later.salesRepCollectionPolicy='current';
 assert.deepEqual(plain(ctx.refreshSalesRepPayment(later,p)),snapshot);
 const changedApplications={...p,receipt:{applications:[{type:'invoice',invoiceId:'i2',amount:160}]}};
 assert.deepEqual(plain(ctx.refreshSalesRepPayment(later,changedApplications,p).salesRepAllocations),snapshot.salesRepAllocations);
 assert.equal(ctx.validateSalesReps({...data,payments:[p]}),true);
 assert.equal(ctx.validateSalesReps({...data,payments:[{...p,salesRepAllocations:[{salesRepId:'unknown',amount:160}]}]}),false);
 assert.equal(ctx.validateSalesReps({...data,payments:[{...p,salesRepAllocations:[{salesRepId:'a',amount:159}]}]}),false);
});
test('redondeo exacto: la suma de los viajantes iguala la comisión del recibo',()=>{
 const row={movement:{amount:.03,commission:{mode:'payment',rate:50},salesRepAllocations:[{salesRepId:'a',amount:.01},{salesRepId:'b',amount:.01},{salesRepId:null,amount:.01}]},fee:.02};
 const parts=ctx.splitSalesRepCommission(row);
 assert.equal(parts.reduce((n,r)=>n+Math.round(r.fee*100),0),2);
 assert.equal(parts.reduce((n,r)=>n+Math.round(r.movement.amount*100),0),3);
 assert.equal(ctx.splitSalesRepCommission({movement:{amount:50,commission:{mode:'payment',rate:7}},fee:3.5})[0].salesRepId,null);
});
