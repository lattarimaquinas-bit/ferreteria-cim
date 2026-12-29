"""End-to-end salesperson assignment, historical sale ownership, company policy and reports."""
from pathlib import Path
from functools import partial
import json, os, threading, subprocess
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
threading.Thread(target=srv.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{srv.server_port}/'
keys=['ferreteria-crm-v1','ferreteria-crm-v1-company-2']
def customer(id,rate=7):return dict(id=id,name='Cliente ficticio '+id,phone='',address='',notes='',followup='',opening=0,discount=0,commissionRate=rate)
one=dict(commissionMode='payment',clients=[customer('A'),customer('B')],products=[dict(id='p',code='ART1',name='Producto ficticio',price=100)],orders=[],
 invoices=[dict(id='legacy',clientId='B',number='FC-LEGACY',date='2026-12-01',due='2026-12-31',amount=1000,notes='',commission=dict(mode='payment',rate=7))],payments=[])
two=dict(commissionMode='invoice',clients=[customer('C')],products=[],orders=[],invoices=[],payments=[])
initial=[one,two]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CRM_BROWSER_EXECUTABLE'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    ctx=browser.new_context(viewport={'width':1024,'height':768},accept_downloads=True)
    ctx.add_init_script(f"""if(!localStorage.getItem('rep-test')) {{
        Object.entries({json.dumps(dict(zip(keys,initial)))}).forEach(([key,value])=>localStorage.setItem(key,JSON.stringify(value)));
        localStorage.setItem('rep-test','1');
    }}""")
    page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.goto(url,wait_until='load');expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    def nav(view):page.locator('[data-view="'+view+'"]').click()
    def stored():return page.evaluate('ks=>ks.map(k=>JSON.parse(localStorage.getItem(k)))',keys)
    def rep(name):
        nav('viajantes');page.locator('#rep-new').click();page.locator('#rep-name').fill(name);page.locator('#rep-form button.primary').click()
        expect(page.locator('#modal')).not_to_have_attribute('open','')
        return next(v['id'] for v in stored()[0]['salesReps'] if v['name']==name)
    def assign(cid,rep_id):
        nav('clientes');page.locator('[data-edit-client="'+cid+'"]').click();page.locator('#client-sales-rep').select_option(rep_id);page.locator('#client-form button.primary').click()
        expect(page.locator('#modal')).not_to_have_attribute('open','')
    def invoice(cid,num,amount,date):
        nav('cuentas');page.locator('[data-action="invoice"]').click();page.locator('#invoice-client').select_option(cid)
        page.locator('#invoice-number').fill(num);page.locator('#invoice-amount').fill(str(amount));page.locator('#invoice-date').fill(date);page.locator('#invoice-due').fill('2027-01-31')
        page.locator('#invoice-form button.primary').click();expect(page.locator('#modal')).not_to_have_attribute('open','')
        return stored()[0]['invoices'][-1]
    def pay(cid,amount):
        nav('cuentas');page.locator('[data-payment="'+cid+'"]').click();page.locator('#method-0').select_option('Transferencia');page.locator('#amount').fill(str(amount));page.locator('#date').fill('2026-12-29')
        page.locator('#payment-form button.primary').click();expect(page.locator('#modal-title')).to_contain_text('Pago registrado');page.locator('#close-modal').click()
        return stored()[0]['payments'][-1]
    def report(rep_id,kind,n):
        nav('viajantes');page.locator('#rep-all-dates').click();page.locator('#rep-report').select_option(rep_id);page.locator('#rep-kind').select_option(kind)
        expect(page.locator('#rep-results .card.accent .value')).to_have_text(page.evaluate('money('+str(n)+')'))
    def pdf(expected,absent):
        page.locator('#rep-pdf').click();expect(page.get_by_role('link',name='Guardar PDF')).to_be_visible()
        with page.expect_download() as ev:page.get_by_role('link',name='Guardar PDF').click()
        t=subprocess.check_output(['pdftotext','-layout',ev.value.path(),'-'],text=True);assert all(x in t for x in expected) and all(x not in t for x in absent),t
        page.locator('#close-modal').click()
    a=rep('Ana Prueba');b=rep('Beto Prueba')
    assert stored()[0]['invoices']==one['invoices'] and stored()[1]==two
    assign('A',a)
    old=invoice('A','FC-ANA',100000,'2026-12-02');assert old['salesRepId']==a
    page.locator('#new-order').click();page.locator('#order-client').select_option('A');page.locator('#add-product').select_option('p');page.locator('#order-date').fill('2026-12-02');page.locator('#save-order').click()
    expect(page.locator('#modal')).not_to_have_attribute('open','');assert stored()[0]['orders'][0]['salesRepId']==a
    nav('viajantes');page.locator('#rep-bulk').click();page.locator('#rep-bulk-target').select_option(b);page.locator('[data-rep-customer="A"]').check();page.locator('#rep-bulk-apply').click()
    expect(page.locator('#modal')).not_to_have_attribute('open','');assert stored()[0]['clients'][0]['salesRepId']==b
    new=invoice('A','FC-BETO',200000,'2026-12-03');assert new['salesRepId']==b
    assert stored()[0]['invoices'][1]==old
    payment=pay('A',150000)
    assert payment['salesRepPolicy']=='origin' and payment['salesRepAllocations']==[dict(salesRepId=a,amount=100000),dict(salesRepId=b,amount=50000)]
    report(a,'orders',100);report(a,'invoices',100000);report(b,'invoices',200000)
    report(a,'payments',100000);report(b,'payments',50000)
    report(a,'commissions',7000);pdf(['Viajante: Ana Prueba','7.000,00'],['Beto Prueba','3.500,00'])
    report(b,'commissions',3500);report('all','commissions',10500)
    assign('A',a);nav('viajantes');page.locator('#rep-policy').select_option('current')
    assert stored()[0]['salesRepCollectionPolicy']=='current' and stored()[0]['payments'][0]==payment
    second=pay('A',20000);assert second['salesRepAllocations']==[dict(salesRepId=a,amount=20000)]
    assign('A',b)
    nav('cuentas');page.locator('[data-edit-payment="'+second['id']+'"]').click();page.locator('#amount-0').fill('25000');page.locator('#payment-edit-form button.primary').click()
    assert stored()[0]['payments'][1]['salesRepAllocations']==[dict(salesRepId=a,amount=25000)]
    report(a,'commissions',8750);report(b,'commissions',3500);report('all','commissions',12250)
    # Legacy receipt and legacy invoice stay unassigned, no retroactive inference.
    nav('viajantes');page.locator('#rep-policy').select_option('origin');assign('B',b)
    legacy=pay('B',1000);assert legacy['salesRepAllocations']==[dict(salesRepId=None,amount=1000)]
    report('unassigned','commissions',70);report('all','commissions',12320)
    before=stored()[0];nav('comisiones');page.locator('#fee-mode').select_option('invoice');page.locator('#mode-recalc-confirm').click();expect(page.locator('#modal')).not_to_have_attribute('open','')
    report(a,'commissions',7000);report(b,'commissions',14000);report('unassigned','commissions',70);report('all','commissions',21070)
    after=stored()[0];assert [x['salesRepAllocations'] for x in before['payments']]==[x['salesRepAllocations'] for x in after['payments']]
    assert page.evaluate('async()=>{const b=await makeBackup(db,BACKUP_COMPANIES[companyId].id);return (await inspectBackup(JSON.stringify(b))).backup.counts.salesReps}')==2
    nav('viajantes');page.locator('[data-rep-edit="'+a+'"]').click();page.locator('#rep-active').uncheck();page.locator('#rep-form button.primary').click()
    report(a,'commissions',7000)
    nav('clientes');page.locator('#client-rep-filter').select_option(b);expect(page.locator('#results')).to_contain_text('Cliente ficticio A')
    page.locator('#company-select').select_option('2');nav('viajantes');expect(page.locator('#content')).not_to_contain_text('Ana Prueba');assert stored()[1]==two
    page.locator('#company-select').select_option('1');page.set_viewport_size({'width':390,'height':844});ctx.set_offline(True);page.reload(wait_until='load');report(a,'commissions',7000);pdf(['Viajante: Ana Prueba','7.000,00'],['Beto Prueba'])
    assert not errors,errors
    print('PASS: seller assignment, orders/invoices, original split and current policy, edited payment, legacy unknown, mode recalc, PDFs, backup, inactive seller, company isolation and mobile offline.')
    browser.close()
