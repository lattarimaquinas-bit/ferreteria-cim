"""Browser regression: bulk commission rates affect only selected company-client cards."""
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
def c(cid,rate=None):
    result=dict(id=cid,name='Cliente ficticio '+cid,phone='',address='',notes='',discount=15,opening=100,followup='')
    if rate is not None:result['commissionRate']=rate
    return result
def data(prefix,mode):
    return dict(commissionMode=mode,clients=[c(prefix+'1',5),c(prefix+'2'),c(prefix+'3',6)],
      products=[],orders=[],invoices=[dict(id=prefix+'f',clientId=prefix+'1',number='FC1',amount=1000000,date='2026-12-01',due='2027-01-01',notes='',commission=dict(mode=mode,rate=5))],
      payments=[dict(id=prefix+'p',clientId=prefix+'1',amount=100000,date='2026-12-02',note='',commission=dict(mode=mode,rate=5))])
initial=[data('b','invoice'),data('d','payment'),data('c','payment')]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CRM_BROWSER_EXECUTABLE'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    ctx=browser.new_context(viewport={'width':1024,'height':768})
    fixture=dict(zip(keys,initial))
    ctx.add_init_script(f"""if(location.origin.startsWith('http://127.0.0.1')&&!localStorage.getItem('bulk-test')) {{
        Object.entries({json.dumps(fixture)}).forEach(([key,value])=>localStorage.setItem(key,JSON.stringify(value)));
        localStorage.setItem('bulk-test','1');
    }}""")
    page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url,wait_until='load')
    expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    def records(i):return page.evaluate('k=>JSON.parse(localStorage.getItem(k))',keys[i])
    def nav(view):page.locator(f'[data-view="{view}"]').click()
    def set_company(i):page.locator('#company-select').select_option(str(i+1))
    def preview(rate,scope='all'):
        page.locator('[data-action="bulk-commission"]').click()
        page.locator('#bulk-fee-rate').fill(str(rate));page.locator('#bulk-fee-scope').select_option(scope)
        page.locator('#bulk-fee-form button.primary').click()
    def confirm(): page.locator('#bulk-fee-confirm').click()
    def assert_rates(i,rates):
        current=records(i)
        assert [x.get('commissionRate') for x in current['clients']]==rates
        assert current['invoices']==initial[i]['invoices'] and current['payments']==initial[i]['payments']
        assert current['commissionMode']==initial[i]['commissionMode']
        for orig,updated in zip(initial[i]['clients'],current['clients']):
            assert {k:v for k,v in orig.items() if k!='commissionRate'}=={k:v for k,v in updated.items() if k!='commissionRate'}
    set_company(1);nav('clientes');preview(12)
    expect(page.locator('#modal-title')).to_contain_text('Confirmar comisión masiva')
    expect(page.locator('#modal-body')).to_contain_text('se aplicará')
    expect(page.locator('#modal-body')).to_contain_text('Sin porcentaje previo: 1')
    assert records(1)==initial[1]
    page.locator('#close-modal').click()
    assert records(1)==initial[1]
    preview(12);confirm();assert_rates(1,[12,12,12])
    assert records(0)==initial[0] and records(2)==initial[2]
    expect(page.locator('#results')).to_contain_text('12 %')
    print('PASS: preview/cancel, apply active company only, preserve past commission rates, payments, invoices and other fields.')
    set_company(0);nav('comisiones')
    preview(14);confirm();assert_rates(0,[14,14,14]);assert_rates(1,[12,12,12]);assert records(2)==initial[2]
    set_company(2);nav('clientes');preview(16,'missing');confirm();assert_rates(2,[5,16,6])
    preview(16);confirm();assert_rates(2,[16,16,16]);assert_rates(0,[14,14,14]);assert_rates(1,[12,12,12])
    print('PASS: rates by company, missing-only scope and all scope.')
    page.locator('[data-action="bulk-commission"]').click()
    page.locator('#bulk-fee-rate').fill('101')
    page.locator('#bulk-fee-form button.primary').click()
    expect(page.locator('#bulk-fee-form')).to_be_visible()
    expect(page.locator('#bulk-fee-feedback')).to_contain_text('Ingresá un porcentaje válido')
    assert_rates(2,[16,16,16]);page.locator('#close-modal').click()
    # No-op and missing-only feedback must be visible in the dialog.
    preview(16)
    expect(page.locator('#bulk-fee-feedback')).to_contain_text('ya tienen 16 %')
    page.locator('#close-modal').click()
    preview(17,'missing')
    expect(page.locator('#bulk-fee-feedback')).to_contain_text('No hay clientes sin porcentaje')
    page.locator('#close-modal').click()
    # Localized text entry and Enter run the same preview as the explicit button.
    page.locator('[data-action="bulk-commission"]').click()
    page.locator('#bulk-fee-rate').fill('11,25 %')
    page.locator('#bulk-fee-rate').press('Enter')
    expect(page.locator('#bulk-fee-confirm')).to_contain_text('11.25 %')
    confirm();assert_rates(2,[11.25,11.25,11.25])
    # A change made by another tab after the preview must not be overwritten.
    preview(9)
    external=records(2);external['clients'][0]['notes']='Cambio de otra ventana'
    page.evaluate('([key,data])=>localStorage.setItem(key,JSON.stringify(data))',[keys[2],external])
    confirm();expect(page.locator('#bulk-fee-confirm-feedback')).to_contain_text('cambiaron')
    assert records(2)==external
    page.locator('#close-modal').click();page.reload(wait_until='load')
    assert_rates(0,[14,14,14]);assert_rates(1,[12,12,12]);assert records(2)==external
    assert page.evaluate('(()=>{validateBackup(db);return true})()')
    result=page.evaluate('async()=>{const b=await makeBackup(db,BACKUP_COMPANIES[companyId].id);return (await inspectBackup(JSON.stringify(b))).backup.data}')
    assert result==external
    expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    ctx.set_offline(True);page.reload(wait_until='load');nav('clientes')
    expect(page.locator('#results')).to_contain_text('11.25 %')
    assert records(2)==external and not errors,errors
    print('PASS: invalid rate blocked, concurrent change preserved, backup checksum and offline reload.')
    browser.close()
srv.shutdown()
