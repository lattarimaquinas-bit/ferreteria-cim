from pathlib import Path
import json, threading, os
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
threading.Thread(target=srv.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{srv.server_port}/'
empty=dict(clients=[],products=[],orders=[],invoices=[],payments=[])
old=dict(id='legacy-c',name='Cliente anterior ficticio',phone='',address='',notes='',followup='',opening=0,discount=0)
legacy=dict(empty,clients=[old],invoices=[dict(id='legacy-i',clientId='legacy-c',number='F-ANTERIOR',amount=120000,date='2026-12-01',due='2027-01-01',notes='')])
keys=['ferreteria-crm-v1','ferreteria-crm-v1-company-2','ferreteria-crm-v1-company-3']
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CRM_BROWSER_EXECUTABLE'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    ctx=browser.new_context(viewport={'width':1024,'height':768},timezone_id='America/Argentina/Cordoba')
    ctx.add_init_script(f"""if(location.origin.startsWith('http://127.0.0.1') && !localStorage.getItem('test-seeded')){{ 
      localStorage.setItem('{keys[0]}',JSON.stringify({json.dumps(legacy)}));
      localStorage.setItem('{keys[1]}',JSON.stringify({json.dumps(empty)}));
      localStorage.setItem('{keys[2]}',JSON.stringify({json.dumps(empty)}));
      localStorage.setItem('test-seeded','1');
    }}""")
    page=ctx.new_page(); errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto(url,wait_until='load')
    expect(page.locator('#storage-warning')).to_be_hidden()
    expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    def nav(view): page.locator(f'[data-view="{view}"]').click()
    def dbdata(key): return page.evaluate('(key)=>JSON.parse(localStorage.getItem(key))',key)
    def choose_mode(mode):
        nav('comisiones')
        page.locator('#fee-mode').select_option(mode)
    def make_client(name,rate):
        nav('clientes');page.locator('[data-action="client"]').click()
        page.locator('#name').fill(name);page.locator('#client-fee').fill(str(rate))
        page.locator('#client-form button.primary').click()
        expect(page.locator('#modal')).not_to_have_attribute('open','')
        return page.evaluate('db.clients.find(c=>c.name=== '+json.dumps(name)+').id')
    def edit_rate(cid,rate):
        nav('clientes')
        page.locator(f'[data-edit-client="{cid}"]').click()
        page.locator('#client-fee').fill(str(rate))
        page.locator('#client-form button.primary').click()
    def invoice(cid,num,amount,issued='2026-12-28'):
        nav('cuentas');page.locator('[data-action="invoice"]').click()
        page.locator('#invoice-client').select_option(cid)
        page.locator('#invoice-number').fill(num);page.locator('#invoice-amount').fill(str(amount))
        page.locator('#invoice-date').fill(issued);page.locator('#invoice-due').fill('2027-02-01')
        page.locator('#invoice-form button.primary').click()
        expect(page.locator('#modal')).not_to_have_attribute('open','')
        return page.evaluate('db.invoices.find(i=>i.number=== '+json.dumps(num)+')')
    def pay(cid,amount,when,split=False):
        nav('cuentas')
        page.locator(f'[data-payment="{cid}"]').click()
        page.locator('#date').fill(when)
        page.locator('#method-0').select_option('Transferencia')
        page.locator('#amount').fill(str(amount if not split else amount//4))
        if split:
            page.locator('#add-tender').click()
            page.locator('#method-1').select_option('Cheque')
            page.locator('#amount-1').fill(str(amount-amount//4))
            page.locator('#reference-1').fill('TEST-CHEQUE')
            page.locator('#due-1').fill('2027-03-01')
        page.locator('#payment-form button.primary').click()
        expect(page.locator('#modal-title')).to_contain_text('Pago registrado')
        page.locator('#close-modal').click()
        return page.evaluate('db.payments.at(-1)')
    def report(fr,to,total,rows):
        nav('comisiones')
        page.locator('#fee-from').fill(fr);page.locator('#fee-through').fill(to)
        expect(page.locator('#fee-results .card.accent .value')).to_have_text(page.evaluate('money('+str(total)+')'))
        actual=page.evaluate('([f,t])=>periodCommissionRows(db,f,t).map(r=>[r.reference,r.fee])',[fr,to])
        assert actual==rows,(actual,rows)
    choose_mode('invoice')
    expect(page.locator('#fee-mode')).to_have_value('invoice')
    cid1=make_client('Cliente prueba facturado',5)
    assert dbdata(keys[0])['clients'][-1]['commissionRate']==5
    fc=invoice(cid1,'F-100',1000000)
    assert fc['commission']=={'mode':'invoice','rate':5}
    expect(page.locator('#invoice-results')).to_contain_text('Comisión sobre factura')
    pay(cid1,400000,'2027-01-10',True)
    report('2026-12-01','2026-12-31',50000,[['Factura F-100',50000]])
    expect(page.locator('#fee-results')).to_contain_text('1 movimiento(s) del período sin condiciones')
    expect(page.locator('#fee-mode')).to_be_enabled()
    report('2027-01-01','2027-01-31',0,[])
    company1=dbdata(keys[0])
    print('PASS: facturación 1M/5%=50k; cobro mixto no duplica; anterior sin tasa excluido; modalidad editable con confirmación.')
    page.locator('#company-select').select_option('2')
    choose_mode('payment')
    cid2=make_client('Cliente prueba cobrado',5)
    fc=invoice(cid2,'F-200',1000000)
    assert fc['commission']=={'mode':'payment','rate':5}
    expect(page.locator('#invoice-results')).to_contain_text('Comisión prevista')
    report('2026-12-01','2026-12-31',0,[])
    first=pay(cid2,400000,'2027-01-10',True)
    assert len(first['receipt']['tenders'])==2 and first['amount']==400000
    report('2027-01-10','2027-01-10',20000,[['Cobranza 1',20000]])
    edit_rate(cid2,7)
    second=pay(cid2,200000,'2027-01-20')
    assert second['commission']['rate']==7
    report('2027-01-01','2027-01-31',34000,[['Cobranza 1',20000],['Cobranza 2',14000]])
    print('PASS: cobranza total 400k/5%=20k, fechas inclusivas, cambio de tasa preserva historial.')
    nav('cuentas')
    page.locator(f'[data-edit-payment="{first["id"]}"]').click()
    page.locator('#amount-0').fill('50000');page.locator('#amount-1').fill('250000')
    page.locator('#payment-edit-form button.primary').click()
    report('2027-01-01','2027-01-31',29000,[['Cobranza 1',15000],['Cobranza 2',14000]])
    nav('cuentas');page.locator(f'[data-void-payment="{second["id"]}"]').click()
    page.locator('#confirm-void-payment').click()
    report('2027-01-01','2027-01-31',15000,[['Cobranza 1',15000]])
    page.locator('#fee-from').fill('2027-02-01')
    expect(page.locator('#fee-results')).to_contain_text('La fecha desde debe ser anterior')
    data2=dbdata(keys[1])
    assert data2['payments'][0]['commission']['rate']==5 and data2['payments'][1].get('voidedAt')
    assert dbdata(keys[0])==company1
    assert dbdata(keys[2])==empty
    assert page.evaluate('(()=>{validateBackup(db);return true})()')
    result=page.evaluate('async()=> { const b=await makeBackup(db,BACKUP_COMPANIES[companyId].id);const result=await inspectBackup(JSON.stringify(b));return result.backup.data; }')
    assert result==data2
    page.reload(wait_until='load')
    expect(page.locator('#storage-warning')).to_be_hidden()
    assert dbdata(keys[1])==data2
    report('2027-01-01','2027-01-31',15000,[['Cobranza 1',15000]])
    expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    ctx.set_offline(True);page.reload(wait_until='load');report('2027-01-01','2027-01-31',15000,[['Cobranza 1',15000]])
    assert not errors,errors
    print('PASS: edición, anulación, límite fechas, empresas aisladas, respaldo, persistencia al recargar y uso sin conexión.')
    browser.close()
srv.shutdown()
