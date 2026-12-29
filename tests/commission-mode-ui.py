"""Mode changes explicitly replace historical commissions, with recoverable snapshot."""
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
def customer(id,rate=None):
    c=dict(id=id,name='Cliente ficticio '+id,phone='',address='',notes='',followup='',opening=0,discount=0)
    if rate is not None:c['commissionRate']=rate
    return c
def movement(id,c,amount,mode=None,rate=None,invoice=False,void=False):
    m=dict(id=id,clientId=c,amount=amount,date='2026-12-01')
    if invoice:m.update(number=id,due='2026-12-31',notes='')
    else:m.update(note='')
    if mode:m['commission']=dict(mode=mode,rate=rate)
    if void:m['voidedAt']='2026-12-15T12:00:00Z'
    return m
one=dict(commissionMode='payment',clients=[customer('A',7),customer('B')],products=[],orders=[],
  invoices=[movement('F1','A',100000,'payment',5,invoice=True),movement('F2','A',200000,invoice=True),movement('F3','B',300000,invoice=True)],
  payments=[movement('P1','A',40000,'payment',6),movement('P2','A',30000),movement('P3','A',50000,'payment',7,void=True),movement('P4','B',10000)])
two=dict(commissionMode='invoice',clients=[customer('C',8)],products=[],orders=[],invoices=[movement('F4','C',100000,'invoice',8,invoice=True)],payments=[])
initial=[one,two]
def strip_terms(db):
    data=json.loads(json.dumps(db))
    data.pop('commissionMode',None)
    for m in data['invoices']+data['payments']:m.pop('commission',None)
    return data
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CRM_BROWSER_EXECUTABLE'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    ctx=browser.new_context(viewport={'width':390,'height':844},accept_downloads=True)
    ctx.add_init_script(f"""if(!localStorage.getItem('mode-test')) {{
        Object.entries({json.dumps(dict(zip(keys,initial)))}).forEach(([key,value])=>localStorage.setItem(key,JSON.stringify(value)));
        localStorage.setItem('mode-test','1');
    }}""")
    page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url,wait_until='load');expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    def nav(view):page.locator('[data-view="'+view+'"]').click()
    def stored():return page.evaluate('ks=>ks.map(k=>JSON.parse(localStorage.getItem(k)))',keys)
    def copies():return page.evaluate('k=>Object.keys(localStorage).filter(x=>x.startsWith(recoveryPrefix(k))).map(x=>JSON.parse(localStorage.getItem(x)))',keys[0])
    def total(n):expect(page.locator('#fee-results .card.accent .value')).to_have_text(page.evaluate('money('+str(n)+')'))
    def choose(mode):page.locator('#fee-mode').select_option(mode);expect(page.locator('#modal-title')).to_contain_text('Cambiar modalidad y recalcular')
    def confirm():page.locator('#mode-recalc-confirm').click();expect(page.locator('#modal')).not_to_have_attribute('open','')
    def assert_pdf(expected,not_expected):
        page.locator('#fee-pdf').click();expect(page.get_by_role('link',name='Guardar PDF')).to_be_visible()
        with page.expect_download() as event:page.get_by_role('link',name='Guardar PDF').click()
        t=subprocess.check_output(['pdftotext','-layout',event.value.path(),'-'],text=True)
        assert expected in t and not_expected not in t,t
        page.locator('#close-modal').click()
    nav('comisiones');page.locator('#fee-all-dates').click();total(2400)
    choose('invoice')
    expect(page.locator('#modal-body')).to_contain_text('19.000,00')
    expect(page.locator('#modal-body')).to_contain_text('2.400,00')
    expect(page.locator('#modal-body')).to_contain_text('1 sin porcentaje quedan pendientes')
    assert stored()==initial and not copies()
    page.locator('#mode-recalc-cancel').click()
    expect(page.locator('#fee-mode')).to_have_value('payment');total(2400)
    assert stored()==initial and not copies()
    choose('invoice');confirm();total(19000)
    changed=stored()[0]
    assert changed['commissionMode']=='invoice' and strip_terms(changed)==strip_terms(one) and stored()[1]==two
    assert changed['invoices'][0]['commission']==dict(mode='invoice',rate=5)
    assert changed['invoices'][1]['commission']==dict(mode='invoice',rate=7)
    assert 'commission' not in changed['invoices'][2]
    assert changed['payments'][0]['commission']==dict(mode='invoice',rate=6)
    assert changed['payments'][2]==one['payments'][2]
    assert len(copies())==1 and json.loads(copies()[0]['raw'])==one
    assert page.evaluate('async c=>c.checksum===await sha256([c.company,c.createdAt,c.raw])',copies()[0])
    page.locator('#fee-report-filter').select_option('payment');total(0)
    page.locator('#fee-report-filter').select_option('invoice');total(19000)
    assert_pdf('19.000,00','2.400,00')
    # Download prior snapshot via the application's existing recovery interface.
    nav('datos');expect(page.locator('#recovery-copy')).to_be_visible()
    with page.expect_download() as event:page.locator('#download-recovery').click()
    backup=json.loads(Path(event.value.path()).read_text());assert backup['data']==one
    assert page.evaluate('async b=>(await inspectBackup(JSON.stringify(b))).backup.data.commissionMode',backup)=='payment'
    print('PASS: preview/cancel, historical recalculation, stored rates, missing rates, other company unchanged, recoverable backup and PDF.')
    # Switch back, now includes previously unassigned with known rate, not voided.
    nav('comisiones');page.locator('#fee-all-dates').click();choose('payment')
    expect(page.locator('#modal-body')).to_contain_text('4.500,00')
    confirm();total(4500)
    assert len(copies())==2
    after=stored()[0]
    assert strip_terms(after)==strip_terms(one) and stored()[1]==two
    assert after['payments'][2]==one['payments'][2]
    assert after['payments'][1]['commission']==dict(mode='payment',rate=7)
    # Stale preview cannot overwrite another window's edit.
    choose('invoice')
    page.evaluate('''k=>{const d=JSON.parse(localStorage.getItem(k));d.clients[0].notes="Cambio externo";localStorage.setItem(k,JSON.stringify(d));}''',keys[0])
    dialogs=[]
    page.on('dialog',lambda d:(dialogs.append(d.message),d.accept()))
    page.locator('#mode-recalc-confirm').click()
    assert dialogs and 'cambiaron' in dialogs[-1]
    assert stored()[0]['commissionMode']=='payment' and stored()[0]['clients'][0]['notes']=='Cambio externo' and len(copies())==2
    page.locator('#mode-recalc-cancel').click()
    page.reload(wait_until='load');nav('comisiones');page.locator('#fee-all-dates').click();total(4500)
    # No write if backup cannot be saved.
    choose('invoice')
    page.evaluate("""()=>{const orig=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.includes(':pre-restore:'))throw Error('Sin espacio');return orig.call(this,k,v);};}""")
    page.locator('#mode-recalc-confirm').click()
    expect(page.locator('#mode-recalc-confirm')).to_be_enabled()
    assert dialogs and 'Sin espacio' in dialogs[-1] and stored()[0]['commissionMode']=='payment' and len(copies())==2
    page.locator('#mode-recalc-cancel').click()
    page.reload(wait_until='load');nav('comisiones');page.locator('#fee-all-dates').click();total(4500)
    expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    ctx.set_offline(True);page.reload(wait_until='load');nav('comisiones');page.locator('#fee-all-dates').click()
    choose('invoice');confirm();total(19000)
    assert stored()[0]['commissionMode']=='invoice' and stored()[1]==two and len(copies())==3 and not errors,errors
    # New invoice uses new mode; new payment in invoice mode does not duplicate.
    nav('cuentas');page.locator('[data-action="invoice"]').click()
    page.locator('#invoice-client').select_option('A')
    page.locator('#invoice-number').fill('F-NEW');page.locator('#invoice-amount').fill('10000')
    page.locator('#invoice-date').fill('2026-12-29');page.locator('#invoice-due').fill('2027-01-29')
    page.locator('#invoice-form button.primary').click()
    expect(page.locator('#modal')).not_to_have_attribute('open','')
    assert stored()[0]['invoices'][-1]['commission']==dict(mode='invoice',rate=7)
    nav('comisiones');page.locator('#fee-all-dates').click();total(19700)
    nav('cuentas');page.locator('[data-payment="A"]').click()
    page.locator('#method-0').select_option('Transferencia');page.locator('#amount').fill('15000')
    page.locator('#date').fill('2026-12-29');page.locator('#payment-form button.primary').click()
    expect(page.locator('#modal-title')).to_contain_text('Pago registrado')
    page.locator('#close-modal').click()
    assert stored()[0]['payments'][-1]['commission']==dict(mode='invoice',rate=7)
    nav('comisiones');page.locator('#fee-all-dates').click();total(19700)
    choose('payment');confirm();total(5550)
    assert stored()[1]==two and len(copies())==4 and not errors,errors
    print('PASS: repeated switch, stale data and storage quota guarded, offline, new invoice and payment use modality without duplication.')
    browser.close()
