"""The PDF uses exactly the filtered commission rows and does not change data."""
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
keys=['ferreteria-crm-v1','ferreteria-crm-v1-company-2']
def customer(name):
    return dict(id='c1',name=name,phone='',address='',notes='',discount=0,opening=0,followup='',commissionRate=7)
def invoice(id,n,amount,date,mode,rate):
    return dict(id=id,clientId='c1',number=n,amount=amount,date=date,due=date,notes='',commission=dict(mode=mode,rate=rate))
def payment(id,amount,date,mode,rate,void=False):
    p=dict(id=id,clientId='c1',amount=amount,date=date,note='')
    if mode:p['commission']=dict(mode=mode,rate=rate)
    if void:p['voidedAt']='2026-12-15T12:00:00Z'
    return p
one=dict(commissionMode='payment',clients=[customer('Cliente ficticio A')],products=[],orders=[],
 invoices=[invoice('f1','FACT-NO-DUPLICA',100000,'2026-12-02','payment',7)],
 payments=[payment('p1',100000,'2026-12-02','payment',7),payment('p2',200000,'2026-12-12','payment',6),
 payment('old',300000,'2026-11-01','payment',8),payment('void',900000,'2026-12-03','payment',7,True),payment('unassigned',400000,'2026-12-10',None,None)])
two=dict(commissionMode='invoice',clients=[customer('Otro cliente ficticio')],products=[],orders=[],
 invoices=[invoice('f2','FACT-OTRA',500000,'2026-12-08','invoice',5)],
 payments=[payment('p6',500000,'2026-12-10','invoice',5)])
initial=[one,two];fixture=dict(zip(keys,initial))
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CRM_BROWSER_EXECUTABLE'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    ctx=browser.new_context(viewport={'width':1024,'height':768},accept_downloads=True)
    ctx.add_init_script(f"""if(!localStorage.getItem('commission-pdf-test')) {{
        Object.entries({json.dumps(fixture)}).forEach(([key,value])=>localStorage.setItem(key,JSON.stringify(value)));
        localStorage.setItem('commission-pdf-test','1');
    }}""")
    page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url,wait_until='load');expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    page.locator('[data-view="comisiones"]').click()
    def period(from_,to):
        page.locator('#fee-from').fill(from_);page.locator('#fee-through').fill(to)
    def stored():return page.evaluate('keys=>keys.map(k=>JSON.parse(localStorage.getItem(k)))',keys)
    def report():
        page.locator('#fee-pdf').click(); expect(page.get_by_role('link',name='Guardar PDF')).to_be_visible()
        with page.expect_download() as event:page.get_by_role('link',name='Guardar PDF').click()
        d=event.value; assert d.suggested_filename.endswith('.pdf')
        text=subprocess.check_output(['pdftotext','-layout',d.path(),'-'],text=True)
        page.locator('#close-modal').click()
        return text
    period('2026-12-01','2026-12-31')
    expect(page.locator('#fee-results .card.accent')).to_contain_text('19.000,00')
    t=report();assert all(s in t for s in ['Bonfigli','Liquidación de comisiones','Cliente ficticio A','Sobre cobrado','19.000,00','7.000,00','12.000,00','No incluye 1 movimiento(s)']),t
    assert all(s not in t for s in ['63.000,00','24.000,00','28.000,00','FACT-NO-DUPLICA','Otro cliente']),t
    assert stored()==initial
    # Reporting filter stays available independently of the locked accounting mode.
    expect(page.locator('#fee-mode')).to_be_disabled()
    page.locator('#fee-report-filter').select_option('invoice')
    expect(page.locator('#fee-results .card.accent')).to_contain_text('0,00')
    expect(page.locator('#fee-results')).to_contain_text('Sin comisiones registradas sobre facturado')
    expect(page.locator('#fee-results')).not_to_contain_text('Movimientos sin comisión asignada')
    t=report();assert 'Filtro de informe: Sobre facturado' in t and 'Sin comisiones asignadas' in t and '19.000,00' not in t,t
    page.locator('#fee-report-filter').select_option('payment')
    expect(page.locator('#fee-results .card.accent')).to_contain_text('19.000,00')
    t=report();assert 'Filtro de informe: Sobre cobrado' in t and '19.000,00' in t and 'Total sobre facturado:' not in t,t
    assert stored()==initial
    page.locator('#fee-report-filter').select_option('all')
    period('2026-12-12','2026-12-12');t=report();assert '12.000,00' in t and '7.000,00' not in t,t
    period('2026-12-15','2026-12-01');expect(page.locator('#fee-pdf')).to_be_disabled()
    page.locator('#fee-all-dates').click();t=report();assert '43.000,00' in t and '24.000,00' in t and 'Todas las fechas' in t,t
    print('PASS: exact period totals, no duplicated invoice/payment, excluded void/unassigned receipts, invalid and all dates.')
    period('2024-01-01','2024-01-31');t=report();assert 'Sin comisiones asignadas' in t and '0,00' in t and 'Cliente ficticio A' not in t,t
    page.locator('#company-select').select_option('2');period('2026-12-01','2026-12-31')
    expect(page.locator('#fee-results .card.accent')).to_contain_text('25.000,00')
    t=report();assert all(s in t for s in ['Dimafe','Sobre facturado','FACT-OTRA','Otro cliente ficticio','25.000,00']),t
    assert 'Cliente ficticio A' not in t and 'Cobranza' not in t,t
    page.locator('#fee-report-filter').select_option('invoice')
    t=report();assert 'Filtro de informe: Sobre facturado' in t and 'FACT-OTRA' in t and '25.000,00' in t and 'Total sobre cobrado:' not in t,t
    page.locator('#fee-report-filter').select_option('payment')
    t=report();assert 'Filtro de informe: Sobre cobrado' in t and 'FACT-OTRA' not in t and '25.000,00' not in t,t
    assert stored()==initial
    page.locator('#fee-report-filter').select_option('all')
    print('PASS: explicit zero reports, invoice mode, separate company, no data changes.')
    raw=page.evaluate('''()=>{
        const rows=periodCommissionRows(db,'','');
        const report=commissionPeriodReport(rows,'','',0,25000,0);
        report.rows=Array.from({length:66},(_,i)=>({...report.rows[0],reference:'Factura '+(1000+i)+'-REFERENCIA-LARGA',customer:'Cliente ficticio con nombre extenso '.repeat(3)}));
        report.total=report.invoiceFees=report.rows.reduce((s,r)=>s+r.fee,0);
        report.base=report.rows.reduce((s,r)=>s+r.base,0);
        return Array.from(new Uint8Array(buildCommissionPeriodPdf(report,window.jspdf.jsPDF).output('arraybuffer')));
    }''')
    with tempfile.TemporaryDirectory() as tmp:
        f=Path(tmp)/'comisiones.pdf';f.write_bytes(bytes(raw));t=subprocess.check_output(['pdftotext','-layout',str(f),'-'],text=True)
        assert '1000-REFERENCIA-LARGA' in t and '1065-REFERENCIA-LARGA' in t and '1.650.000,00' in t and t.count('Liquidación de comisiones')>=2,t
    page.set_viewport_size({'width':390,'height':844});ctx.set_offline(True);page.reload(wait_until='load')
    page.locator('[data-view="comisiones"]').click();page.locator('#fee-all-dates').click();t=report()
    assert '25.000,00' in t and stored()==initial and not errors,errors
    page.locator('#fee-report-filter').select_option('invoice')
    t=report();assert 'Filtro de informe: Sobre facturado' in t and '25.000,00' in t,t
    assert stored()==initial and not errors,errors
    print('PASS: report filters work in both company modes, including locked mode and offline, matching PDF without data changes.')
    print('PASS: multipage PDF, long rows and mobile-sized offline download.')
    browser.close()
