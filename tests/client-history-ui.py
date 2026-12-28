"""Report history is per-client/per-company, read-only and exportable from the app."""
from pathlib import Path
from functools import partial
import json, os, threading, tempfile, subprocess
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
threading.Thread(target=srv.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{srv.server_port}/'
keys=['ferreteria-crm-v1','ferreteria-crm-v1-company-2','ferreteria-crm-v1-company-3']
def customer(id,name,opening=0):
    return dict(id=id,name=name,phone='',address='',notes='',discount=0,opening=opening,followup='',commissionRate=7)
def invoice(id,client,n,amount,date,due):
    return dict(id=id,clientId=client,number=n,amount=amount,date=date,due=due,notes='',commission=dict(mode='payment',rate=7))
def payment(id,client,amount,void=False):
    p=dict(id=id,clientId=client,amount=amount,date='2025-12-31',note='',commission=dict(mode='payment',rate=7))
    if void: p['voidedAt']='2026-01-01T12:00:00Z'
    return p
def order(id,client,n,amount,date,status):
    return dict(id=id,clientId=client,number=n,date=date,status=status,notes='',subtotal=amount,discount=0,
      discountAmount=0,total=amount,lines=[dict(productId='p',code='P1',name='Producto ficticio',qty=1,price=amount)])
one=dict(commissionMode='payment',clients=[customer('c1','Cliente ficticio A',100),customer('c2','Cliente ficticio B'),customer('c3','Cliente sin movimientos')],
 products=[],invoices=[invoice('f1','c1','F-PAGADA',1000,'2024-10-01','2024-10-31'),
 invoice('f2','c1','F-VENCIDA',500,'2025-01-01','2025-02-01'),
 invoice('f3','c1','F-PENDIENTE',300,'2025-12-01','2099-01-01'),
 invoice('fx','c2','OTRO-CLIENTE',9000,'2025-01-01','2099-01-01')],
 payments=[payment('p1','c1',1250),payment('p2','c1',500,True)],
 orders=[order('o1','c1',101,80,'2024-10-01','Entregado'),order('o2','c1',102,150,'2025-01-01','Preparado'),order('o3','c1',103,200,'2025-12-01','Pendiente'),order('ox','c2',999,5000,'2025-01-01','Pendiente')])
two=dict(commissionMode='invoice',clients=[customer('c1','Cliente ficticio A')],products=[],orders=[],payments=[],
 invoices=[invoice('a1','c1','OTRA-EMPRESA',650,'2025-01-01','2099-01-01')])
three=dict(clients=[],products=[],orders=[],invoices=[],payments=[])
initial=[one,two,three]; fixture=dict(zip(keys,initial))
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CRM_BROWSER_EXECUTABLE'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    ctx=browser.new_context(viewport={'width':1280,'height':800},accept_downloads=True)
    ctx.add_init_script(f"""if(location.origin.startsWith('http://127.0.0.1')&&!localStorage.getItem('history-test')) {{
        Object.entries({json.dumps(fixture)}).forEach(([key,value])=>localStorage.setItem(key,JSON.stringify(value)));
        localStorage.setItem('history-test','1');
    }}""")
    page=ctx.new_page(); errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url,wait_until='load')
    expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    def nav(view): page.locator(f'[data-view="{view}"]').click()
    def results(): return page.locator('#history-results')
    def row_count(n): expect(results().locator('tbody tr')).to_have_count(n)
    def stored(): return page.evaluate('keys=>keys.map(k=>JSON.parse(localStorage.getItem(k)))',keys)
    def read_pdf():
        page.locator('#history-pdf').click()
        expect(page.get_by_role('link',name='Guardar PDF')).to_be_visible()
        with page.expect_download() as event: page.get_by_role('link',name='Guardar PDF').click()
        d=event.value
        assert d.suggested_filename.endswith('.pdf'),d.suggested_filename
        return subprocess.check_output(['pdftotext','-layout',d.path(),'-'],text=True)
    nav('clientes'); page.locator('[data-history-client="c1"]').click()
    expect(page.locator('#modal-title')).to_contain_text('Historial del cliente')
    expect(page.locator('#history-client')).to_have_value('c1')
    row_count(3); expect(results()).to_contain_text('F-PAGADA'); expect(results()).to_contain_text('F-VENCIDA'); expect(results()).to_contain_text('F-PENDIENTE')
    expect(results()).not_to_contain_text('OTRO-CLIENTE')
    summary=page.evaluate("clientHistory('c1','invoices','','','all','2026-12-28')")
    assert (summary['total'],summary['paid'],summary['pending'])==(1800,1150,650),summary
    assert [r['number'] for r in summary['rows']]==['F-PENDIENTE','F-VENCIDA','F-PAGADA']
    assert summary['rows'][1]['pending']==350 and summary['rows'][2]['pending']==0
    page.locator('#history-status').select_option('paid');row_count(1);expect(results()).to_contain_text('F-PAGADA');expect(results()).not_to_contain_text('F-VENCIDA')
    page.locator('#history-status').select_option('pending');row_count(2)
    page.locator('#history-status').select_option('overdue');row_count(1);expect(results()).to_contain_text('F-VENCIDA')
    page.locator('#history-reset').click()
    page.locator('#history-from').fill('2025-01-01'); page.locator('#history-to').fill('2025-12-31');row_count(2)
    assert page.evaluate("clientHistory('c1','invoices','2025-01-01','2025-12-31').paid")==150
    page.locator('#history-from').fill('2026-01-01');expect(results()).to_contain_text('Revisá el rango de fechas');expect(page.locator('#history-pdf')).to_be_disabled()
    page.locator('#history-reset').click(); assert stored()==initial
    report=read_pdf()
    assert all(x in report for x in ['Historial de facturas','Cliente ficticio A','F-PAGADA','F-PENDIENTE','F-VENCIDA','Bonfigli']),report
    assert 'OTRO-CLIENTE' not in report and 'OTRA-EMPRESA' not in report
    print('PASS: all invoice states, FIFO with opening balance/void receipt, range and PDF.')
    page.locator('#close-modal').click();nav('pedidos')
    page.locator('[data-action="client-history"]').click();expect(page.locator('#history-kind')).to_have_value('orders')
    page.locator('#find-client').click();page.locator('#client-query').fill('Cliente ficticio A');page.locator('#client-matches button').click()
    row_count(3);expect(results()).to_contain_text('103');expect(results()).not_to_contain_text('999')
    assert page.evaluate("clientHistory('c1','orders').total")==430
    page.locator('#history-status').select_option('Entregado');row_count(1);expect(results()).to_contain_text('101')
    page.locator('#history-reset').click()
    report=read_pdf()
    assert 'Historial de pedidos' in report and 'Cliente ficticio A' in report and '103' in report and '999' not in report and 'F-PAGADA' not in report,report
    print('PASS: separate order listing, name search, state filter and PDF.')
    # Stress the report with dozens of records and long invoice/customer text.
    pdf_bytes=page.evaluate('''()=>{
      const report=clientHistory('c1','invoices');
      report.customer.name='Cliente ficticio con una razón social extensa '.repeat(3);
      report.rows=Array.from({length:72},(_,i)=>({...report.rows[i%3],number:'F-'+String(i+1000)+'-REFERENCIA-LARGA-DE-FACTURA'}));
      report.total=report.rows.reduce((n,r)=>n+r.amount,0);
      report.paid=report.rows.reduce((n,r)=>n+r.paid,0);
      report.pending=report.rows.reduce((n,r)=>n+r.pending,0);
      return Array.from(new Uint8Array(buildClientHistoryPdf(report,window.jspdf.jsPDF).output('arraybuffer')));
    }''')
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'historial.pdf';path.write_bytes(bytes(pdf_bytes))
        report=subprocess.check_output(['pdftotext','-layout',str(path),'-'],text=True)
        assert 'F-1000-' in report and 'F-1071-' in report and report.count('Historial de facturas')>=2,report
        print('PASS: multipage history with long invoice numbers and repeated headings.')

    page.locator('#close-modal').click();nav('cuentas')
    page.locator('[data-action="client-history"]').click();expect(page.locator('#history-kind')).to_have_value('invoices')
    page.locator('#history-client').select_option('c3');expect(results()).to_contain_text('No hay registros para estos filtros');expect(page.locator('#history-pdf')).to_be_disabled()
    page.locator('#close-modal').click()
    page.locator('#company-select').select_option('2');nav('clientes');page.locator('[data-history-client="c1"]').click()
    expect(results()).to_contain_text('OTRA-EMPRESA');expect(results()).not_to_contain_text('F-PAGADA')
    page.locator('#close-modal').click();page.locator('#company-select').select_option('1')
    assert stored()==initial
    # On mobile-sized viewport and after a fully offline reload, the query works.
    page.set_viewport_size({'width':390,'height':844});ctx.set_offline(True);page.reload(wait_until='load')
    nav('clientes');page.locator('[data-history-client="c1"]').click();row_count(3)
    page.locator('#history-kind').select_option('orders');row_count(3)
    assert stored()==initial and not errors,errors
    print('PASS: company isolation even with same client ID; no writes; mobile-sized offline access.')
    browser.close()
