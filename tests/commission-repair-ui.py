"""Browser regression: recover missing commission snapshots without recreating receipts."""
from pathlib import Path
from functools import partial
import json, os, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
threading.Thread(target=srv.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{srv.server_port}/'
keys=['ferreteria-crm-v1','ferreteria-crm-v1-company-2','ferreteria-crm-v1-company-3']
c=dict(id='c',name='Cliente ficticio',phone='',address='',notes='',discount=0,opening=0,followup='')
c2=dict(c,id='c2',name='Cliente sin tasa')
fc=dict(id='f1',clientId='c',number='F001',date='2026-12-01',due='2027-01-01',amount=1000000,notes='')
pold=dict(id='old-p',clientId='c',amount=120000,date='2026-12-05',note='')
voided=dict(id='voided',clientId='c',amount=300000,date='2026-12-05',note='',voidedAt='2026-12-05T16:00:00Z')
no_rate=dict(id='no-rate',clientId='c2',amount=15000,date='2026-12-06',note='')
data=dict(clients=[c,c2],products=[],orders=[],invoices=[fc],payments=[pold,voided,no_rate])
other=dict(clients=[c],products=[],orders=[],invoices=[fc],payments=[pold],commissionMode='invoice')
blank=dict(clients=[],products=[],orders=[],invoices=[],payments=[])
fixture=dict(zip(keys,[data,other,blank]))
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CRM_BROWSER_EXECUTABLE'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    ctx=browser.new_context(viewport={'width':1024,'height':768},timezone_id='America/Argentina/Cordoba')
    ctx.add_init_script(f"""if(location.origin.startsWith('http://127.0.0.1')&&!localStorage.getItem('repair-test')) {{
      Object.entries({json.dumps(fixture)}).forEach(([key,value])=>localStorage.setItem(key,JSON.stringify(value)));
      localStorage.setItem('repair-test','1');
    }}""")
    page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url,wait_until='load')
    expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    def records(i=0):return page.evaluate('k=>JSON.parse(localStorage.getItem(k))',keys[i])
    def nav(view):page.locator(f'[data-view="{view}"]').click()
    def bulk(rate):
        nav('clientes')
        page.locator('[data-action="bulk-commission"]').click()
        page.locator('#bulk-fee-rate').fill(str(rate))
        page.locator('#bulk-fee-form button.primary').click();page.locator('#bulk-fee-confirm').click()
    def pay(amount,when):
        nav('cuentas');page.locator('[data-payment="c"]').click()
        page.locator('#date').fill(when);page.locator('#amount').fill(str(amount))
        page.locator('#payment-form button.primary').click()
        expect(page.locator('#modal-title')).to_contain_text('Pago registrado')
        return page.evaluate('db.payments.at(-1)')
    def amount(n):
        expect(page.locator('#fee-results .card.accent .value')).to_have_text(page.evaluate('money('+str(n)+')'))
    def period(fr,to):
        nav('comisiones')
        page.locator('#fee-from').fill(fr);page.locator('#fee-through').fill(to)
    # Set the rate but forget the company mode: this recreates a zero result.
    bulk(9)
    page.locator('[data-edit-client="c2"]').click();page.locator('#client-fee').fill('');page.locator('#client-form button.primary').click()
    m=pay(100000,'2026-12-27')
    expect(page.locator('#modal-body')).to_contain_text('Este cobro no tiene comisión asignada')
    assert 'commission' not in m
    page.locator('#close-modal').click()
    period('2026-12-01','2026-12-31')
    expect(page.locator('#fee-results')).to_contain_text('Elegí primero la modalidad')
    page.locator('#fee-mode').select_option('payment')
    expect(page.locator('#fee-results')).to_contain_text('3 movimiento(s) del período sin condiciones')
    expect(page.locator('#fee-results')).to_contain_text('Sin definir')
    amount(0)
    b=records()
    page.locator(f'[data-assign-fee="{m["id"]}"]').click()
    expect(page.locator('#modal-body')).to_contain_text('Total a incorporar')
    page.locator('#pending-fee-cancel').click();assert records()==b
    page.locator(f'[data-assign-fee="{m["id"]}"]').click();page.locator('#pending-fee-confirm').click()
    amount(9000)
    after=records();new=next(x for x in after['payments'] if x['id']==m['id'])
    assert new['commission']==dict(mode='payment',rate=9)
    assert {k:v for k,v in new.items() if k!='commission'}==m
    assert records(1)==other and records(2)==blank
    assert records()['invoices']==data['invoices']
    expect(page.locator(f'[data-assign-fee="{m["id"]}"]')).to_have_count(0)
    print('PASS: existing new receipt, missing company mode diagnosed, assign one without duplicate, cancel safe.')
    # Configured mode plus bulk rate already set: new receipt must be automatic.
    second=pay(200000,'2026-11-27')
    expect(page.locator('#modal-body')).to_contain_text('Comisión de esta cobranza (9 %)')
    assert second['commission']==dict(mode='payment',rate=9)
    page.locator('#close-modal').click()
    period('2026-12-01','2026-12-31')
    amount(9000);expect(page.locator('#fee-results')).to_contain_text('fuera del período')
    page.locator('#fee-all-dates').click();amount(27000)
    # Batch preview includes only eligible, not canceled or missing rates.
    page.locator('#assign-all-fees').click()
    expect(page.locator('#modal-body')).to_contain_text('1 movimiento(s)')
    page.locator('#pending-fee-confirm').click();amount(37800)
    after=records()
    assert next(x for x in after['payments'] if x['id']=='old-p')['commission']==dict(mode='payment',rate=9)
    for id in ('voided','no-rate'):
        assert 'commission' not in next(x for x in after['payments'] if x['id']==id)
    expect(page.locator('#assign-all-fees')).to_have_count(0)
    print('PASS: new receipt automatic after bulk, all dates filter, batch preview/exclusions.')
    # Invoice-mode repair uses invoice only, not payments.
    page.locator('#company-select').select_option('2');bulk(11);period('2026-12-01','2026-12-31')
    expect(page.locator('[data-assign-fee="f1"]')).to_be_visible()
    expect(page.locator('[data-assign-fee="old-p"]')).to_have_count(0)
    page.locator('[data-assign-fee="f1"]').click();page.locator('#pending-fee-confirm').click();amount(110000)
    assert 'commission' not in records(1)['payments'][0]
    assert records()==after
    assert page.evaluate('(()=>{validateBackup(db);return true})()')
    assert not errors,errors
    print('PASS: invoice mode isolated; no payment commission duplication; valid backup.')
    browser.close()
srv.shutdown()
