/* Browser layout regression; synthetic data only, no live ledger writes.
 * PLAYWRIGHT_MODULE and BROWSER_EXECUTABLE may point to a local runtime.
 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),cp=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.env.LAYOUT_OUTPUT||path.join(root,'layout-evidence'));
fs.mkdirSync(out,{recursive:true});
const current=fs.readFileSync(path.join(root,'gateway/public/index.html'),'utf8');
const before=cp.execFileSync('git',['show','86af4a50134191618ecc63eec2a14e95c01c33fd:gateway/public/index.html'],{cwd:root,encoding:'utf8',maxBuffer:8e6});
const actualBankingCss=fs.readFileSync(path.join(root,'gateway/public/assets/ledger-reliability.css'),'utf8');
const prepare=(html,loadBankingCss=false)=>{
 let prepared=html.replace(/<script\b[^>]*src=[^>]*><\/script>/g,'').replace(/\nboot\(\);/,'\n');
 if(loadBankingCss){
  const link=/<link\b[^>]*href=["']assets\/ledger-reliability\.css["'][^>]*>/i;
  assert.match(prepared,link,'The production app must link the actual banking stylesheet');
  prepared=prepared.replace(link,'<style data-ledger-ui-real>'+actualBankingCss+'</style>');
 }
 return prepared;
};
async function fixture(page,view,count){
 await page.evaluate(({view,count})=>{
  S=emptyState();S.ui.wallpaper=false;S.projects=[{id:'p',name:'โครงการก่อสร้างอาคารอเนกประสงค์และปรับปรุงภูมิทัศน์ ชื่อโครงการยาวสำหรับตรวจจอเล็ก',contract:99999999.99,budget:329236.80,status:'active',endDate:'2027-10-31'}];
  S.tx=[{id:'t',pid:'p',type:'in',amount:329236.80,paid:true,date:'2026-10-04',cat:'รายรับ',sub:'รายรับทดสอบ',pay:'transfer'},{id:'paid-fixture',pid:'p',type:'out',amount:237711.80,paid:true,date:'2026-10-04',cat:'ค่าของ',sub:'ทดสอบยอดจ่ายแล้ว',pay:'transfer'},{id:'pending-fixture',pid:'p',type:'out',amount:66775.00,paid:false,date:'2026-10-04',cat:'ค่าของ',sub:'ทดสอบยอดค้างจ่าย',pay:'transfer'}];
  S.boq=[{id:'b',pid:'p',name:'รายการก่อสร้างสำหรับทดสอบรายละเอียดข้อความยาว',qty:10,unit:'ตร.ม.',price:32923.68,cat:'ค่าของ'}];
  U.view=view;U.pid='p';U.boqProjectPid='p';U.homePid='__all';U.sheet=null;render();
  if(view==='print'){const header='ว/ด/ป รายการ / ค่าแรง จำนวน ราคา/หน่วย รวม หมายเหตุ';S.tx=Array.from({length:17},(_,i)=>({id:'report-'+i,pid:'p',type:'out',amount:54600+i*125.50,paid:i%2===0,date:'2026-09-'+String(15+i).padStart(2,'0'),cat:'ค่าประกัน/ค่างาน',sub:i===0?header:'รายละเอียดรายการวัสดุก่อสร้างที่มีข้อความยาวเพื่อยืนยันว่าการ์ดไม่ล้นขอบจอ',partner:i===0?header:'ร้านวัสดุก่อสร้างทดสอบชื่อยาว',pay:'transfer'}));U.exportPid='';render();}
  if(count){U.expenseScanBusy=false;U.expenseBatchBusy=false;U.expenseBatchProgress=100;U.expenseBatchDone=count;U.expenseBatchTotal=count;U.expenseBatch=Array.from({length:count},(_,i)=>({include:true,amount:329236.80,date:'2026-10-04',pid:'p',pay:'transfer',cat:'ค่าของ',sub:'รายละเอียดวัสดุก่อสร้างยาวมาก '.repeat(12),partner:'ร้านค้าทดสอบ',photo:'data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="56" height="58"><rect width="56" height="58" fill="#eee"/><text x="4" y="30" font-size="10">TEST</text></svg>'),ocrConfidence:.8,ocrSource:'local'}));U.sheet={kind:'expenseBatch'};render();}
 },{view,count});
}
(async()=>{
 cp.execFileSync(process.execPath,['tests/ledger-primary-store-browser.cjs'],{stdio:'inherit'});
 cp.execFileSync(process.execPath,['tests/home-balances.cjs'],{stdio:'inherit'});
 const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
 const evidence=[];
 try{
 for(const version of ['before','after']){
  for(const mode of ['browser','safe-area-simulation'])for(const [width,height] of [[320,640],[375,812],[390,844],[430,932],[768,1024],[844,390]]){
   const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
   const page=await context.newPage();await page.route('**/*',r=>r.abort());let html=prepare(version==='before'?before:current,version==='after');
   if(mode==='safe-area-simulation')html=html.replace(/env\(safe-area-inset-top(?:,\s*0px)?\)/g,'44px').replace(/env\(safe-area-inset-bottom(?:,\s*0px)?\)/g,'34px');
   await page.setContent(html);
   for(const [view,count] of [['home',0],['projects',0],['boq',0],['print',0],['add',0],['add',1],['add',11],['add',60]]){
    await fixture(page,view,count);
    const result=await page.evaluate(()=>({width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.right>innerWidth+1&&!e.closest('.wrapx,.acct-table');}).slice(0,12).map(e=>e.className),handles:document.querySelectorAll('.master-sheet-handle').length}));
    evidence.push({version,mode,width,height,view,count,...result});
    if(version==='after'){
     assert(result.scrollWidth<=result.width+1,JSON.stringify(evidence.at(-1)));
     if(view==='add'&&!count){
      const amount=await page.locator('.add-amount .amt').evaluate(el=>{const s=getComputedStyle(el),i=getComputedStyle(el.querySelector('input')),r=el.getBoundingClientRect();return {height:r.height,outlineStyle:s.outlineStyle,borderWidth:s.borderTopWidth,boxShadow:s.boxShadow,inputOutlineStyle:i.outlineStyle,inputBoxShadow:i.boxShadow};});
      assert(amount.height<=72&&amount.outlineStyle==='none'&&amount.borderWidth==='2px'&&amount.boxShadow==='none'&&amount.inputOutlineStyle==='none'&&amount.inputBoxShadow==='none',JSON.stringify(amount));
      const entry=await page.evaluate(()=>({title:document.querySelector('.add-form-head h1')?.textContent.trim(),actions:[...document.querySelectorAll('.expense-scan-card label,.expense-voice-button')].map(e=>({text:e.innerText.trim(),width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height})),categoryColumns:getComputedStyle(document.querySelector('.add-core-card .grp')).gridTemplateColumns.split(' ').length,savePosition:getComputedStyle(document.querySelector('.add-savebar')).position,amountFont:parseFloat(getComputedStyle(document.querySelector('.add-amount .amt input')).fontSize),typePressed:[...document.querySelectorAll('.add-type-seg button')].map(x=>x.getAttribute('aria-pressed'))}));
      assert.equal(entry.title,'เพิ่มรายการ');assert.deepEqual(entry.actions.map(x=>x.text).filter(Boolean),['สแกนบิล','พูดรายการ']);assert(entry.actions.every(x=>x.width>=44&&x.height>=44));assert.equal(entry.categoryColumns,2);assert.equal(entry.savePosition,'static');assert(entry.amountFont>=32&&entry.amountFont<=40);assert.deepEqual(entry.typePressed,['true','false']);
     }
     if(view==='home'){
      const finance=await page.evaluate(()=>({innerWidth,media:matchMedia('(max-width:600px)').matches,view:document.body.dataset.view,columns:getComputedStyle(document.querySelector('.expense-status-grid')).gridTemplateColumns,labels:[...document.querySelectorAll('.expense-status-copy small')].map(e=>e.textContent.trim()),amounts:[...document.querySelectorAll('.expense-status-copy>b')].map(e=>({text:e.textContent,hidden:e.hidden,whiteSpace:getComputedStyle(e).whiteSpace,rects:(()=>{const r=document.createRange();r.selectNodeContents(e);return r.getClientRects().length;})()})),visiblePaid:[...document.querySelectorAll('.work-totals [data-v=paid] b,.ledger-cash .ledger-pair>span>b')].filter(e=>e.getClientRects().length&&e.textContent==='฿237,711.80').length,paidAction:!!document.querySelector('.balance-history[data-act=homePaid]')}));
      if(width<=960)assert.equal(finance.columns.split(' ').length,1,JSON.stringify(finance));
      assert.deepEqual(finance.labels,['ค้างจ่าย','ดูรายการจ่ายแล้ว']);
      assert.deepEqual(finance.amounts.map(x=>x.text),['฿66,775.00','฿237,711.80']);
      assert.equal(finance.visiblePaid,1,'show paid amount once in the cash or project totals');assert(finance.paidAction,'keep the paid-register drill-down');
      assert.equal(finance.amounts[1].hidden,true);assert.equal(finance.amounts[1].rects,0);
      assert((width>960||finance.amounts[0].whiteSpace==='nowrap')&&finance.amounts[0].rects===1,JSON.stringify(finance));
     }
     if(view==='print'&&width===390&&mode==='browser'){
      await page.emulateMedia({media:'print'});
      const table=page.locator('.tx-report-table');
      assert(await table.isVisible(),'Transaction table must appear in the PDF');
      assert(await table.locator('tbody tr').last().isVisible(),'Final transaction must print');
      assert.equal(await table.locator('thead').evaluate(el=>getComputedStyle(el).display),'table-header-group');
      await page.emulateMedia({media:'screen'});
     }
     if(view==='print'&&width<=900){
      const report=await page.evaluate(()=>{const table=document.querySelector('.tx-report-table'),rows=table?[...table.querySelectorAll('tbody tr')]:[],first=rows[0],date=first&&first.querySelector('.tx-report-date'),item=first&&first.querySelector('.tx-report-item'),amount=first&&first.querySelector('.tx-report-paid:not(.tx-report-empty)'),textRects=el=>{const r=document.createRange();r.selectNodeContents(el);return r.getClientRects().length};return {tableExists:!!table,tableWidth:table?.getBoundingClientRect().width,appWidth:document.querySelector('#app')?.getBoundingClientRect().width,columns:first?getComputedStyle(first).gridTemplateColumns.split(' ').length:0,rows:rows.length,dateLines:date?textRects(date):0,dateWhiteSpace:date?getComputedStyle(date).whiteSpace:'',itemFits:!!item&&item.getBoundingClientRect().right<=first.getBoundingClientRect().right+1,amountFits:!!amount&&amount.getBoundingClientRect().right<=first.getBoundingClientRect().right+1,warning:document.querySelector('.tx-report-ocr-warning')?.textContent||''};});
      assert.equal(report.rows,17);assert(report.tableWidth<=report.appWidth+1,JSON.stringify(report));assert.equal(report.columns,2);assert.equal(report.dateLines,1);assert.equal(report.dateWhiteSpace,'nowrap');assert(report.itemFits&&report.amountFits,JSON.stringify(report));assert(report.warning.includes('ควรตรวจสอบ'));
     }
     if(view==='projects')assert(await page.evaluate(()=>[...document.querySelectorAll('.project-hub-actions button')].every(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44;})));
     assert(await page.evaluate(()=>[...document.querySelectorAll('.project-finance-kpis b,.project-hub-glance b,.expense-batch-summary b,.expense-batch-actions-summary b')].every(e=>!e.textContent.includes('฿')||getComputedStyle(e).whiteSpace==='nowrap')));
     if(count){
      const checks=await page.evaluate(()=>{
       const sheet=document.querySelector('.master-sheet'),last=document.querySelectorAll('.expense-batch-row');sheet.scrollTop=sheet.scrollHeight;
       const action=document.querySelector('.expense-batch-actions'),date=last[last.length-1].querySelector('[type=date]'),row=date.closest('.expense-batch-row');
       const evidence=[...sheet.querySelectorAll('.expense-batch-evidence')];
       return {dateFits:date.getBoundingClientRect().right<=row.getBoundingClientRect().right,actionFits:action.getBoundingClientRect().bottom<=sheet.getBoundingClientRect().bottom+1,oneHandle:getComputedStyle(sheet,'::before').display==='none',font:parseFloat(getComputedStyle(date).fontSize),evidenceCount:evidence.length,evidenceImages:evidence.every(x=>x.querySelector('img')?.src.startsWith('data:image/')),evidenceTargets:evidence.every(x=>x.querySelector('summary').getBoundingClientRect().height>=44)};
      });assert(checks.dateFits&&checks.actionFits&&checks.oneHandle&&checks.font>=16&&checks.evidenceCount===count&&checks.evidenceImages&&checks.evidenceTargets,JSON.stringify(checks));
      await page.locator('[data-exp-batch="0"][data-k="sub"]').fill('แก้ไขรายละเอียด');
      await page.locator('[data-exp-batch="0"][data-k="include"]').uncheck();
      assert.equal(await page.evaluate(()=>U.expenseBatch[0].sub),'แก้ไขรายละเอียด');assert.equal(await page.evaluate(()=>U.expenseBatch[0].include),false);
     }
    }
    if(width===390&&view==='home'){
     await page.locator('.expense-status-overview').evaluate(el=>el.scrollIntoView({block:'start'}));
     await page.locator('.expense-status-overview').screenshot({animations:'disabled',path:path.join(out,`${version}-${mode}-dashboard-expenses-390.png`)});
    }
    if(width===390||width===320){
     if(version==='after'&&mode==='browser'&&width===390&&view==='add'&&!count){await page.screenshot({path:path.join(out,'after-browser-390-add-amount.png'),fullPage:true});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(out,'after-browser-390-add-form-top.png')});await page.locator('.add-savebar').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'after-browser-390-add-form-bottom.png')});}
     if(count){await page.evaluate(()=>document.querySelector('.master-sheet').scrollTop=0);await page.screenshot({path:path.join(out,`${version}-${mode}-${width}-${view}-${count}-top.png`)});await page.evaluate(()=>{const s=document.querySelector('.master-sheet');s.scrollTop=s.scrollHeight;});}
     if(version==='after'&&mode==='browser'&&width===390&&view==='add'&&count===11){const summary=page.locator('.expense-batch-evidence summary').first();await summary.click();const image=page.locator('.expense-batch-evidence img').first();assert(await image.isVisible());assert(await image.evaluate(el=>el.src.startsWith('data:image/')));assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));await page.screenshot({path:path.join(out,'after-browser-390-add-11-evidence-open.png')});await summary.click();}
     if(view==='print'){await page.evaluate(()=>{const table=document.querySelector('.tx-report-table')||[...document.querySelectorAll('.pv table')].at(-1);if(table)table.scrollIntoView({block:'start'});});await page.screenshot({path:path.join(out,`${version}-${mode}-${width}-print-list-viewport.png`)});}
     await page.screenshot({path:path.join(out,`${version}-${mode}-${width}-${view}-${count}.png`),fullPage:!count});
    }
   }
    if(version==='after'&&width===390&&mode==='browser'){
      const hasRealCss=await page.evaluate(()=>({
        injected:!!document.querySelector('style[data-ledger-ui-real]'),
        theme:getComputedStyle(document.body).getPropertyValue('--area-ui-navy').trim()
      }));
      assert(hasRealCss.injected&&hasRealCss.theme,'Banking CSS must be applied to browser layout tests');
      for(const v of ['home','list','add','projects','project','boq','due','guarantees','report','print','docs','procurement','doclist','quoteprint','profile']){
        await fixture(page,v,0);
        const x=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
        assert(x<=1,'real banking CSS overflow at '+v+': '+x);
      }
      await fixture(page,'add',0);
      const touch=await page.evaluate(()=>{
        const nav=document.querySelector('.nav button');
        return nav?parseFloat(getComputedStyle(nav).minHeight):0;
      });
      assert(touch>=44,'Mobile navigation needs a 44px target with loaded banking CSS');
    }
    if(version==='after'){
    if(width===390&&mode==='browser'){
     await page.unroute('**/*');await page.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({status:200,contentType:'text/html',body:prepare(current,true)}):r.abort());await page.goto('http://area-ledger.test/');
      // Dedicated test origin. Trigger the real browser quota without changing the layout fixtures.
      await page.goto('http://ledger-quota.test/');
      const proof=await page.evaluate(async()=>{
        S=emptyState();S.projects=[{id:'p',name:'งานทดสอบ'}];
        const blocks=[];
        for(let i=0;i<94;i++)blocks.push(btoa(String.fromCharCode.apply(null,crypto.getRandomValues(new Uint8Array(45000)))));
        S.tx=[{id:'proof',pid:'p',type:'out',amount:123.45,paid:true,date:'2026-12-14',sub:'ใบเสร็จ',photo:'data:image/jpeg;base64,'+blocks.join('')}];
        if(!persist({skipCloud:true}))throw Error('quota fallback failed');
        await mirrorQueue;
        const saved=localStorage.getItem(KEY);
        return {packed:saved.startsWith('ALZ1:'),hash:backupChecksumText(S.tx[0].photo),exact:ledgerReadLocal()===JSON.stringify(S)};
      });
      assert(proof.packed&&proof.exact);
      await page.reload();
      assert.deepEqual(await page.evaluate(()=>{const t=loadLS().tx[0];return [t.amount,backupChecksumText(t.photo)];}),[123.45,proof.hash]);
      await page.goto('http://area-ledger.test/');
      await fixture(page,'projects',0);
      await page.evaluate(()=>{U.view='home';U.homePid='p';render()});
      const send=page.locator('.scope-actions [data-act="handoverOpen"]');
      assert.equal(await send.innerText(),'ส่งมอบงาน');
      assert.equal(await send.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(17, 101, 80)');
      await send.click();
      assert(await page.locator('#handoverError').isHidden());
      await page.locator('#handoverDate').fill('');
      await page.locator('[data-act="handoverConfirm"]').click();
      assert(await page.locator('#handoverError').isVisible());
      await page.evaluate(()=>{U.sheet={kind:'apPay',id:'pending-fixture'};render()});
      await page.locator('[data-act="apPaySave"]').scrollIntoViewIfNeeded();
      assert(await page.locator('[data-act="apPaySave"]').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1));
      await fixture(page,'projects',0);
      const beforeDelivery=await page.evaluate(()=>JSON.stringify(S));
      await page.locator('.project-hub-actions [data-act="handoverOpen"]').first().click();
      assert(await page.locator('#handoverDate').isVisible());
      assert(await page.evaluate(()=>document.querySelector('.handover-sheet').scrollWidth<=document.querySelector('.handover-sheet').clientWidth+1));
      await page.locator('.handover-sheet [data-act="closeSheet"]').click();
      assert.equal(await page.evaluate(()=>JSON.stringify(S)),beforeDelivery);
      await fixture(page,'project',0);
      await page.locator('[data-act="estimateOpen"]').click();
      await page.locator('#remainingCost').fill('250.50');
      assert.match(await page.locator('#estimatePreview').innerText(),/คาดว่ามีกำไรเมื่อจบงาน/);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.screenshot({animations:'disabled',path:path.join(out,'project-estimate.png')});
      await page.locator('[data-act="estimateSave"]').click();
      assert.equal(await page.evaluate(()=>proj('p').remainingCost),250.50);
      assert.equal(await page.evaluate(()=>financeMetrics('p').completion),99695262.69);
      await page.locator('[data-act="handoverOpen"]').first().click();
      await page.locator('#handoverDate').fill('2026-01-01');
      await page.locator('[data-act="handoverConfirm"]').click();
      assert.equal(await page.evaluate(()=>proj('p').status),'delivered');
      assert.equal(await page.evaluate(()=>proj('p').deliveryDate),'2026-01-01');
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem(KEY)).projects[0].status),'delivered');
      await page.reload();
     await page.evaluate(()=>{S=emptyState();S.ui.wallpaper=false;S.projects=[{id:'p',name:'โครงการทดสอบ A'},{id:'p2',name:'โครงการทดสอบ B'}];S.bank='บัญชีทดสอบจริง';S.tx=[];U.storageReadBlocked=false;U.view='add';U.pid='p';U.from='home';U.draft=newDraft('out','p');render();committedState=JSON.stringify(S);localStorage.setItem(KEY,committedState);});
     await page.locator('#pid').selectOption('p2');
     await page.locator('#amt').fill('1234.56');await page.locator('#par').fill('ร้านทดสอบ');await page.locator('#dt').fill('2026-10-13');
     await page.locator('[data-act="cat"][data-v="ค่าแรง"]').click();
     await page.locator('#subc').fill('เหล็กเส้นทดสอบ');
     await page.locator('.add-advanced summary').click();
     await page.locator('[data-act="tog"][data-v="vat"]').click();await page.locator('[data-act="tog"][data-v="wht"]').click();
     await page.locator('[data-act="paid"][data-v="1"]').click();
     assert((await page.locator('[data-act="pay"][data-v="transfer"]').innerText()).includes('บัญชีทดสอบจริง'));
     await page.locator('[data-act="pay"][data-v="transfer"]').click();await page.locator('[data-act="saveMore"]').click();
     const expense=await page.evaluate(()=>({rows:S.tx.length,stored:JSON.parse(localStorage.getItem(KEY)).tx.length,tx:S.tx[0],draft:U.draft}));
     assert.equal(expense.rows,1);assert.equal(expense.stored,1);assert.equal(expense.tx.pid,'p2');assert.equal(expense.tx.type,'out');assert.equal(expense.tx.amount,1234.56);assert.equal(expense.tx.cat,'ค่าแรง');assert.equal(expense.tx.sub,'เหล็กเส้นทดสอบ');assert.equal(expense.tx.partner,'ร้านทดสอบ');assert.equal(expense.tx.date,'2026-10-13');assert.equal(expense.tx.pay,'transfer');assert.equal(expense.tx.paid,true);assert.equal(expense.tx.vat,true);assert.equal(expense.tx.wht,true);assert.equal(expense.draft.type,'out');assert.equal(expense.draft.pid,'p2');assert.equal(expense.draft.cat,'ค่าแรง');assert.equal(expense.draft.date,'2026-10-13');
     await page.locator('[data-act="setType"][data-v="in"]').click();await page.locator('#amt').fill('2500');await page.locator('#par').fill('ลูกค้าทดสอบ');await page.locator('#dt').fill('2026-10-14');
     await page.locator('[data-act="cat"][data-v="เงินประกันผลงาน"]').click();await page.locator('[data-act="paid"][data-v="0"]').click();
     assert.equal(await page.locator('[data-act="paid"][data-v="0"]').getAttribute('aria-pressed'),'true');assert(await page.locator('#due').count());
     await page.locator('[data-act="save"]').click();
     const final=await page.evaluate(()=>({rows:S.tx.length,stored:JSON.parse(localStorage.getItem(KEY)).tx.length,expense:S.tx.find(t=>t.type==='out'),income:S.tx.find(t=>t.type==='in'),pendingReceivable:stats('p2').recPend}));
     assert.equal(final.rows,2);assert.equal(final.stored,2);assert.equal(final.expense.amount,1234.56);assert.equal(final.income.amount,2500);assert.equal(final.income.pid,'p2');assert.equal(final.income.cat,'เงินประกันผลงาน');assert.equal(final.income.partner,'ลูกค้าทดสอบ');assert.equal(final.income.date,'2026-10-14');assert.equal(final.income.paid,false);assert.equal(final.income.pay,'');assert.equal(final.pendingReceivable,2500);
     evidence.push({version,mode,width,height,view:'add-interaction',count:2,storedRows:final.stored,expense:final.expense.amount,income:final.income.amount,pendingReceivable:final.pendingReceivable});
    }
    if(width===390&&mode==='browser'){
     await fixture(page,'add',2);
     await page.evaluate(()=>{U.expenseBatch.forEach((x,i)=>{x.sourceGroupId='reconcile-fixture';x.sourceRowCount=2;x.sourceRowIndex=i+1;x.ocrDocumentTotal=10000;x.amount=i?4500:4500;x.include=true;});render();expenseBatchUpdateUi();});
     assert(await page.locator('.expense-reconcile-row.mismatch').isVisible());assert(!(await page.locator('[data-act="expenseBatchSave"]').isEnabled()));
     await page.locator('[data-act="expenseBatchTotalReview"]').check();assert(await page.locator('[data-act="expenseBatchSave"]').isEnabled());
     await page.screenshot({path:path.join(out,'after-browser-390-ocr-total-review.png')});
     await page.locator('[data-act="expenseOcrFeedback"]').click();assert(await page.locator('#feedbackKind').inputValue()==='OCR อ่านข้อมูลผิด');
     const privacy=await page.locator('.feedback-privacy').innerText();assert(!privacy.includes('฿')&&!privacy.includes('data:image'));assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    }
    await fixture(page,'projects',0);await page.evaluate(()=>{S.projects=Array.from({length:20},(_,i)=>({...S.projects[0],id:'p'+i}));render();window.scrollTo({left:0,top:400,behavior:'instant'});});
    const y=await page.evaluate(()=>scrollY);assert.equal(y,400);await page.evaluate(()=>{U.sheet={kind:'settings'};render();});
    assert.equal(await page.evaluate(()=>sheetScrollLock.y),y);await page.evaluate(()=>{U.sheet=null;render();});assert.equal(await page.evaluate(()=>scrollY),y);
    await fixture(page,'add',11);await page.setViewportSize({width,height:Math.min(height,360)});
    await page.waitForFunction(()=>Math.abs(parseFloat(document.documentElement.style.getPropertyValue('--ledger-vvh'))-visualViewport.height)<1);
    await page.locator('[data-exp-batch="10"][data-k="partner"]').focus();
    assert(await page.evaluate(()=>document.querySelector('.master-sheet').getBoundingClientRect().height<=visualViewport.height));
    assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.master-sheet')).touchAction),'auto');
    const draft=await page.evaluate(()=>JSON.stringify(U.expenseBatch));
    await page.setViewportSize({width:height,height:width});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    await page.setViewportSize({width,height});assert.equal(await page.evaluate(()=>JSON.stringify(U.expenseBatch)),draft);
   }
   await context.close();
  }
 }
 fs.writeFileSync(path.join(out,'layout-results.json'),JSON.stringify(evidence,null,2));console.log('PASS Chromium layout: 5 viewports, browser/safe-area simulation, 4 screens, batches 1/11/60, edit/selection, viewport shrink and scroll restoration');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

