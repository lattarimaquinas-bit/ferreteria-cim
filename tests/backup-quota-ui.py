"""Exercise actual storage exhaustion, verified archive migration and safe failure."""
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
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CRM_BROWSER_EXECUTABLE'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    ctx=browser.new_context(accept_downloads=True)
    page=ctx.new_page()
    dialogs=[];errors=[]
    page.on('dialog',lambda d:(dialogs.append(d.message),d.accept()))
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url,wait_until='load')
    expect(page.locator('#offline-status')).to_have_attribute('data-ready','true',timeout=20000)
    state=page.evaluate("""async()=>{
       const original={clients:[{id:'c1',name:'Cliente ficticio',phone:'',address:'',notes:'x'.repeat(230000),followup:'',discount:0,opening:0}],products:[],orders:[],payments:[],invoices:[]};
       const other={...original,clients:[]};
       const next={...original,clients:[{...original.clients[0],name:'Cliente nuevo ficticio'}]};
       localStorage.setItem(KEY,JSON.stringify(original));
       localStorage.setItem(companyStorageKey('2'),JSON.stringify(other));
       loadCompany();render();
       const copies={};
       for(let i=0;i<60;i++){
         const createdAt=new Date(Date.UTC(2026,11,10,0,i)).toISOString(),company='bonfigli',raw=JSON.stringify(original);
         const k=recoveryPrefix(KEY)+createdAt+':test'+i;
         const value=JSON.stringify({company,createdAt,raw,checksum:await sha256([company,createdAt,raw])});
         try{localStorage.setItem(k,value);copies[k]=value;}catch(e){if(!isRecoveryQuota(e))throw e;break;}
       }
       return {original,other,next,copies,backup:await makeBackup(next,'bonfigli')};
    }""")
    assert len(state['copies'])>=2
    # The next recovery copy has the same size as the preceding rejected one.
    page.locator('[data-view="datos"]').click()
    page.locator('#restore').set_input_files({'name':'respaldo.json','mimeType':'application/json','buffer':json.dumps(state['backup'],ensure_ascii=False,separators=(',',':')).encode()})
    expect(page.locator('#confirm-restore')).to_be_visible()
    page.locator('#confirm-restore').click()
    expect(page.locator('#modal')).not_to_have_attribute('open','',timeout=15000)
    expect(page.locator('#toast')).to_contain_text('Respaldo restaurado')
    assert not dialogs,dialogs
    assert page.evaluate('JSON.parse(localStorage.getItem(KEY))')==state['next']
    assert page.evaluate("JSON.parse(localStorage.getItem(companyStorageKey('2')))")==state['other']
    archived=page.evaluate("""async()=>Object.fromEntries(await Promise.all((await archiveKeys()).map(async k=>[k,await archiveGet(k)])))""")
    for key,raw in state['copies'].items():assert archived[key]==raw and page.evaluate('k=>localStorage.getItem(k)',key) is None
    assert any(json.loads(raw)['raw']==page.evaluate('d=>JSON.stringify(d)',state['original']) for raw in archived.values())
    expect(page.locator('#recovery-copy option')).to_have_count(len(archived),timeout=10000)
    page.locator('#recovery-copy').select_option(next(iter(state['copies'])))
    with page.expect_download() as f:page.locator('#download-recovery').click()
    recovered=json.loads(Path(f.value.path()).read_text())
    assert recovered['data']==state['original']
    # A failed archive must never replace current records. Simulate quota + IDB failure.
    page.evaluate("""()=>{window.__originalSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.includes(':pre-restore:'))throw new DOMException('The quota has been exceeded.','QuotaExceededError');return window.__originalSet.call(this,k,v)};openRecoveryArchive=async()=>{throw Error('Archive unavailable');};}""")
    page.locator('#restore').set_input_files({'name':'respaldo.json','mimeType':'application/json','buffer':json.dumps(state['backup'],ensure_ascii=False,separators=(',',':')).encode()})
    expect(page.locator('#confirm-restore')).to_be_visible()
    page.locator('#confirm-restore').click()
    expect(page.locator('#modal')).not_to_have_attribute('open','',timeout=10000)
    assert 'Archive unavailable' in dialogs[-1]
    assert page.evaluate('JSON.parse(localStorage.getItem(KEY))')==state['next']
    assert not errors,errors
    print('PASS: actual localStorage quota, restored with verified IndexedDB copies, legacy download, company isolation, archive failure protection.')
    browser.close()
srv.shutdown()
