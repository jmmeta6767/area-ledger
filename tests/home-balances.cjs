// Browser regressions on isolated synthetic records. All network requests are intercepted.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const read=p=>fs.readFileSync('gateway/public/'+p,'utf8');
const html=read('index.html').replace(/<script\b[^>]*src=[^>]*><\/script>/g,'').replace(/\nboot\(\);/,'\n')
 .replace(/<link\b[^>]*href="assets\/ledger-reliability\.css"[^>]*>/,'<style>'+read('assets/ledger-reliability.css')+'</style>');
async function run(){
 const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
 try{
 const page=await browser.newPage({isMobile:true,hasTouch:true,serviceWorkers:'block'});
 page.setDefaultTimeout(10000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url()==='https://ledger.test/'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await page.goto('https://ledger.test/');
 const act=(key,value)=>page.locator('[data-act="'+key+'"]'+(value?'[data-v="'+value+'"]':''));
 const text=s=>page.locator(s).textContent();
 async function check(name){
   const bad=await page.evaluate(()=>{
     const problems=[];
     if(document.documentElement.scrollWidth>innerWidth+1)problems.push('page');
     for(const el of document.querySelectorAll('.home-balances button,.balance-line b,.ledger-snapshot b,.list-command-summary b,.list-status-tabs button,.tx-modern .num,.ledger-cash b,.mamt')){
       const r=el.getBoundingClientRect();
       if(!r.width)continue;
       if(r.left<0||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+1||(el.tagName==='BUTTON'&&r.height<44))problems.push([el.className,el.textContent,r.width,el.scrollWidth,r.height]);
     }
     return problems;
   });
   assert.deepEqual(bad,[],name);
 }
 async function capture(name){
   if(process.env.BALANCE_OUTPUT)await page.screenshot({path:process.env.BALANCE_OUTPUT+'/'+name+'.png',fullPage:true,animations:'disabled'});
 }
 for(const [width,height,dark] of [[390,844],[320,640],[375,812],[430,932],[768,1024],[844,390],[1280,900],[390,844,true]]){
   const key=width+(dark?'-dark':'');
   await page.setViewportSize({width,height});
   const state=await page.evaluate(dark=>{
     document.documentElement.dataset.theme=dark?'dark':'light';
     S=emptyState();S.role='owner';S.ui.wallpaper=false;
     S.projects=[{id:'p',name:'อาคารอเนกประสงค์ โครงการทดสอบ',contract:1900000,budget:1200000,status:'active'},{id:'q',name:'ถนนทดสอบ',contract:500000,status:'active'}];
     const base={pid:'p',date:'2026-11-12',type:'out',cat:'ค่าแรง',paid:false};
     S.tx=[{...base,id:'partial',sub:'เบิกงวดช่าง',amount:50000,payments:[{date:'2026-11-15',amount:30000,pay:'transfer'}],due:addDays(-2)},
       {...base,id:'income',sub:'ค่างวดที่ 1',type:'in',cat:'งวดงาน',amount:220000,paid:false,payments:[{date:'2026-11-16',amount:200000,pay:'transfer'}]},
       {...base,id:'full',sub:'ทราย',cat:'ค่าของ',amount:900.55,paid:true,pay:'cash'},
       {...base,id:'one',sub:'ค่าแรงปรับพื้นที่',amount:5000.01,payments:[{date:'2026-11-10',amount:5000,pay:'cash'}]},
       {...base,id:'excluded',pid:'q',amount:1212.33}];
     U.view='home';U.homePid='p';U.homeFilter='all';U.sheet=null;U.navStack=[];
     U.filter={pid:'q',type:'out',status:'paid',q:'old',auditCat:'labor'};
     render();return JSON.stringify(S);
   },!!dark);
   await page.evaluate(()=>scrollTo(0,0));await check('home '+key);await capture('home-'+key);
   assert.match(await text('.scope-current small'),/แสดง 4 จาก 5 รายการ/);
   assert.equal(await page.locator('.cash-breakdown').count(),0);
   assert.equal(await page.locator('.work-matrix [data-status]').count(),1);
   assert.equal(await text('.work-matrix [data-work="payable"] td'),'20,000.01');
   assert.equal(await text('.work-matrix [data-work="instalments"] td'),'200,000.00');
   assert.equal(await text('.work-matrix [data-work="pending"] td'),'20,000.00');
   assert.equal(await text('.work-matrix [data-work="remaining"] td'),'1,700,000.00');
   assert.equal(await text('.payable b'),'฿20,000.01');
   assert.equal(await text('.receivable b'),'฿20,000.00');
   assert.equal(await text('.settled b'),'฿35,900.55');
   await act('homePaid','out').click();
   assert.equal(await text('#listOutTotal'),'฿35,900.55');assert.equal(await text('#listCount'),'3');
   assert.match(await text('.list-results [data-id="partial"] .num'),/30,000.00/);
   await check('payments '+key);await capture('payments-'+key);
   await act('fstatus','paid').click();assert.equal(await text('#listCount'),'1');
   await act('fstatus','pending').click();
   assert.equal(await text('#listOutTotal'),'฿20,000.01');
   assert.match(await text('.list-results [data-id="one"] .num'),/0\.01/);
   await page.evaluate(()=>navBack());
   await act('homePending','in').click();assert.equal(await text('#listInTotal'),'฿20,000.00');
   await page.evaluate(()=>navBack());
   await act('homeFilter','pend').click();
   assert.equal(await page.locator('.mitem').count(),3);
   assert.match(await text('.feed-result-summary'),/ค้างจ่าย ฿20,000.01/);
   await act('openList','recent').click();
   assert.equal(await text('#listCount'),'3');assert.equal(await text('#listOutTotal'),'฿20,000.01');
   assert.equal(await page.evaluate(()=>JSON.stringify(S)),state);
   await page.evaluate(()=>{
     U.homePid='__all';U.homeFilter='all';U.view='home';
     S.tx=[{id:'x',type:'out',pid:'p',amount:99999999.99,paid:true,cat:'ค่าแรง',date:'2026-11-12'}];
     S.projects[0].contract=99999999.99;render();
   });
   await check('large figures '+key);
   await page.locator('.cash-breakdown summary').click();
   assert.equal(await page.locator('.cash-breakdown li').count(),2);
   assert.equal(await text('.cash-row-net .cash-out'),'−฿99,999,999.99');
   const clipped=await page.locator('.cash-breakdown, .cash-breakdown li, .cash-row-values b, .cash-row-net b').evaluateAll(
     els=>els.filter(el=>el.scrollWidth>el.clientWidth+1||el.getBoundingClientRect().right>innerWidth+1).map(el=>el.className));
   assert.deepEqual(clipped,[]);
   if(dark){
     const ink=await page.locator('.cash-row-values b').first().evaluate(el=>getComputedStyle(el).color);
     assert(Number(ink.match(/\d+/)[0])>180,'dark mode needs light cash figures');
   }
   if(process.env.BALANCE_OUTPUT)await page.locator('.cash-breakdown').screenshot({path:process.env.BALANCE_OUTPUT+'/cash-'+key+'.png'});
   await page.locator('.cash-breakdown summary').click();
   await page.evaluate(()=>{U.guaranteeProjectPid='q';U.guaranteeQuery='stale';U.guaranteeFilter='ready';});
   await page.locator('.home-guarantee-receivable').click();
   assert.deepEqual(await page.evaluate(()=>[U.view,U.guaranteeProjectPid,U.guaranteeQuery,U.guaranteeFilter]),['guarantees','','','all']);
   await page.evaluate(()=>{
     U.view='home';U.homePid='__all';U.sheet=null;
     S.projects[1].status='delivered';
     S.projects[1].name='โครงการทดสอบชื่อยาว'.repeat(7);
     S.tx.push({id:'over',pid:'q',type:'in',cat:'รับเงินค่างวดงาน',amount:500000,paid:true,date:'2026-11-11'});
     render();
   });
   const beforeReview=await page.evaluate(()=>JSON.stringify(S));
   const toggle=page.getByRole('switch',{name:'รวมทุกโครงการ'});
   const projectTotals=async()=>act('workAmount').locator('b').allTextContents();
   assert.equal(await toggle.getAttribute('aria-checked'),'true');
   assert.deepEqual(await projectTotals(),['฿100,499,999.99','฿99,999,999.99','฿500,000.00','฿99,999,999.99','฿99,999,999.99']);
   const badTotals=await page.locator('.work-totals button,.work-totals button b').evaluateAll(els=>els.filter(el=>{
     const r=el.getBoundingClientRect(),line=parseFloat(getComputedStyle(el).lineHeight);
     return r.left<0||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+1||
       (el.tagName==='BUTTON'?r.height<44:r.height>line+1);
   }).map(el=>el.textContent));
   assert.deepEqual(badTotals,[],'project amounts fit on one line '+key);
   await toggle.focus();await page.keyboard.press('Space');
   assert.equal(await toggle.getAttribute('aria-checked'),'false');
   assert(await toggle.evaluate(el=>el===document.activeElement));
   assert.match(await text('.wt-scope'),/เฉพาะกำลังทำ · 1 โครงการ/);
   assert.deepEqual(await projectTotals(),['฿99,999,999.99','฿99,999,999.99','฿0.00','฿99,999,999.99','฿99,999,999.99']);
   await act('workAmount','tied').click();
   assert.equal(await act('ownerJob').count(),1);assert.equal(await act('ownerJob').getAttribute('data-v'),'p');
   await page.locator('.system-dialog-close').click();
   await toggle.click();
   assert.equal(await toggle.getAttribute('aria-checked'),'true');
   assert.equal(await page.evaluate(()=>U.homePid),'__all');
   const amounts=k=>page.locator('.work-matrix [data-work="'+k+'"] td').allTextContents();
   assert.deepEqual(await amounts('cost'),['99,999,999.99','0.00']);
   assert.deepEqual(await amounts('tied'),['99,999,999.99','0.00']);
   assert.deepEqual(await amounts('instalments'),['0.00','500,000.00']);
   assert.deepEqual(await amounts('remaining'),['99,999,999.99','0.00']);
   const work=page.locator('.work-position');
   await work.locator('.work-list > summary').click();
   assert.equal(await work.locator('.work-project').count(),2);
   await work.locator('.work-project summary').last().click();
   assert.match(await work.locator('.work-project[open] dl').innerText(),/รับค่างวดแล้ว[\s\S]*500,000.00/);
   await work.locator('.work-help summary').click();
   assert(await work.locator('.work-help p').first().isVisible());
   const layout=await work.evaluate(panel=>{
     const bad=[];
     for(const el of panel.querySelectorAll('summary, button, .work-table, th, td, dt, dd, p')){
       const r=el.getBoundingClientRect();
       if(!r.width)continue;
       if(r.left<0||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+1||
          (el.matches('summary,button')&&r.height<44))bad.push(el.tagName+' '+el.className);
       if(el.tagName==='TD'){
         // Measure the amount itself. Selecting the whole cell also counts its new button box.
         const button=el.querySelector('button');if(!button){bad.push('missing drill-down');continue;}
         const range=document.createRange();range.selectNodeContents(button);
         if(range.getClientRects().length>1)bad.push('wrapped amount '+el.textContent);
       }
     }
     return bad;
   });
   assert.deepEqual(layout,[],'work status layout '+key);
   if(dark){
     const colors=await work.locator('[data-work=cost] td').first().evaluate(cell=>
       [getComputedStyle(cell).color,getComputedStyle(cell.parentNode).backgroundColor]);
     assert(Number(colors[0].match(/\d+/)[0])>180&&Number(colors[1].match(/\d+/)[0])<90,'dark work table contrast');
   }
   assert.equal(await page.evaluate(()=>JSON.stringify(S)),beforeReview);
   await page.evaluate(()=>{
     U.view='home';U.homePid='__all';U.sheet=null;
     S.tx.push({id:'part',pid:'p',type:'in',cat:'งวดงาน',amount:30000,sub:'งวดงานทดสอบ',
       date:'2024-12-31',due:'2025-01-12',payments:[{date:'2025-01-02',amount:9000},{date:'2025-02-02',amount:1500}]});
     render();
   });
   const original=await page.evaluate(()=>JSON.stringify(S));
   const desk=page.locator('.owner-desk');
   const command=(a,v)=>desk.locator('[data-act="owner'+a+'"]'+(v?'[data-v="'+v+'"]':''));
   async function fitDesk(name){
     const clipped=await desk.evaluate(panel=>{
       const elements=[panel,panel.closest('.master-sheet'),...panel.querySelectorAll('button, input, summary, .od-row, .od-origin, .od-metric b')];
       return elements.filter(e=>{
         const r=e.getBoundingClientRect();
         return r.width&&(r.left<-1||r.right>innerWidth+1||e.scrollWidth>e.clientWidth+1||
           (e.matches('button,summary,input')&&r.height<44));
       }).map(e=>e.className||e.id);
     });
     assert.deepEqual(clipped,[],key+' '+name);
   }
   await act('ownerGroup','active|pending').click();
   assert.equal(await desk.locator('.od-entry').count(),1);
   assert.match(await desk.innerText(),/19,500.00/);assert(!/โครงการทดสอบชื่อยาว/.test(await desk.innerText()));
   await desk.locator('summary').click();
   assert.match(await desk.innerText(),/ประวัติชำระทั้งรายการ/);
   await fitDesk('entry');await page.locator('.system-dialog-close').click();
   await act('ownerDesk').click();await fitDesk('owner overview');
   await command('Tab','dues').click();await fitDesk('receivables');
   await command('Period','month').click();await desk.locator('#odFrom').fill('2025-01');
   await command('Apply').click();
   assert.match(await command('See','periodInstalments').innerText(),/9,000.00/);
   assert.match(await command('See','pending').innerText(),/19,500.00/);
   await command('See','periodInstalments').click();
   assert.equal(await desk.locator('.od-entry').count(),1);
   await command('Back').click();await command('Tab','rank').click();
   await fitDesk('capital');assert.equal(await command('Job').first().getAttribute('data-v'),'p');
   await command('Sort','cost').click();await command('Job','p').click();
   await command('See','periodProfit').click();await command('See','periodReceived').click();
   assert.match(await desk.innerText(),/9,000.00/);
   await command('Back').click();await command('Back').click();await command('Back').click();
   assert.equal(await command('Period','month').getAttribute('aria-pressed'),'true');
   assert.equal(await command('Sort','cost').getAttribute('aria-pressed'),'true');
   await command('Period','range').click();await fitDesk('date fields');
   await desk.locator('#odFrom').fill('2025-02-02');await desk.locator('#odTo').fill('2025-01-02');
   await command('Apply').click();assert.match(await text('#odError'),/วันเริ่ม/);
   await desk.locator('#odFrom').fill('2025-01-02');await desk.locator('#odTo').fill('2025-02-02');
   await command('Apply').click();await command('Tab','overview').click();
   assert.match(await command('See','periodInstalments').innerText(),/10,500.00/);
   await command('Period','all').click();await command('See','cash').click();
   assert.equal(await command('See','outside').count(),1);
   await page.locator('.system-dialog-close').click();
   assert.equal(await page.evaluate(()=>JSON.stringify(S)),original);
   await page.evaluate(()=>{U.homePid='q';render();});await act('ownerDesk').click();
   assert.equal(await command('See','outside').count(),0);
   await command('Tab','rank').click();assert.equal(await command('Job').count(),1);
   await command('Job','q').click();assert.equal(await command('See','contract').count(),1);
   await page.evaluate(()=>{S.role='foreman';render();});
   assert.equal(await desk.count(),0);assert.equal(await act('ownerDesk').count(),0);
   await page.evaluate(()=>{U.sheet=null;S.role='owner';render();});
   console.log('PASS',key,'owner dashboard, date filters, status comparison, partial payments, drill-down, history and data preservation');
 }
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{
   U.view='home';U.homePid='__all';U.sheet=null;U.activeWorkOnly=false;
   S.projects=[{id:'p',name:'งาน A',contract:4000000,status:'active'},{id:'q',name:'งาน B',contract:100000,status:'delivered'}];
   S.tx=[{id:'x',pid:'p',type:'out',cat:'ค่าแรง',amount:1100000.81,paid:true,date:'2026-12-20'},
     {id:'y',pid:'q',type:'in',cat:'งวดงาน',amount:89000,paid:true,date:'2026-12-20'}];render();
 });
 const accountPair=page.locator('.ledger-cash [data-account-received]');
 assert(await accountPair.isHidden());assert.equal(await act('cashEntry').count(),2);
 await act('workToggle').click();assert(await accountPair.isVisible());
 assert.equal(await act('workAmount','received').locator('b').innerText(),'฿0.00');
 await act('workToggle').click();assert(await accountPair.isHidden());
 await page.evaluate(()=>{S.tx.push({...S.tx[0],id:'other',pid:'',amount:11});render();});
 assert(await accountPair.isVisible(),'do not hide account amounts if a project is missing');
 await page.evaluate(()=>{
   U.homePid='q';U.view='home';U.sheet=null;U.activeWorkOnly=false;
   S.projects=[{id:'p',name:'ใช้งาน',contract:5500,status:'active'},{id:'q',name:'ส่งแล้ว',contract:3000,status:'delivered'}];
   S.tx=[{id:'p1',pid:'p',type:'out',cat:'ค่าแรง',amount:3100,paid:true,date:'2026-12-13'},
     {id:'q1',pid:'q',type:'out',cat:'ค่าแรง',amount:375,paid:true,date:'2026-12-12'},
     {id:'q2',pid:'q',type:'in',cat:'งวดงาน',amount:3000,paid:true,date:'2026-12-14'}];render();
 });
 const saved=await page.evaluate(()=>JSON.stringify(S));
 await act('workToggle').click();assert.equal(await page.evaluate(()=>quickEntryProject()),'q');
 await act('homePaid','out').click();
 assert.equal(await act('workToggle').getAttribute('aria-checked'),'false');
 assert.equal(await text('#listOutTotal'),'฿375.00');
 const originalFilter=await page.evaluate(()=>JSON.stringify(U.filter));
 for(const k of ['paid','contract','received','remaining']){
   await act('workAmount',k).click();
   assert.equal(await text('.owner-desk .od-total strong'),await act('workAmount',k).locator('b').textContent());
   assert.doesNotMatch(await text('.owner-desk'),/ส่งแล้ว/);
   if(k==='paid')assert.equal(await page.locator('.owner-desk .od-entry').count(),1);
   await page.locator('.system-dialog-close').click();
 }
 await act('workToggle').click();assert.equal(await act('workAmount','paid').locator('b').textContent(),'฿3,475.00');
 assert.equal(await text('#listOutTotal'),'฿375.00');
 assert.equal(await page.evaluate(()=>JSON.stringify(U.filter)),originalFilter);
 assert.equal(await page.evaluate(()=>JSON.stringify(S)),saved);
 await page.evaluate(()=>{S.projects[0].status='delivered';render();});
 await act('workToggle').click();assert.equal(await act('workAmount').count(),0);
 assert.match(await text('#workTotals'),/ไม่มีงานที่กำลังทำ/);
 await act('workToggle').click();assert.equal(await act('workAmount').count(),5);
 await page.evaluate(()=>{S.role='foreman';render();});
 assert.equal(await act('workToggle').count(),0);assert.equal(await act('workAmount').count(),0);
 await page.evaluate(()=>{S.role='owner';});
 console.log('PASS work switch, owner sources, unchanged entry project and register, empty active set and role separation');
 await page.evaluate(()=>{
   U.view='list';U.filter={type:'out',pid:'p',status:'pending',q:''};U.listRenderLimit=120;
   S.tx=Array.from({length:145},(_,i)=>({id:'bill'+i,pid:'p',type:'out',cat:'ค่าแรง',sub:i===144?'ปลายทาง':'อื่น',amount:120.25,paid:false,payments:[{amount:20,date:'2026-10-10'}],date:'2026-10-05'}));render();
 });
 const search=page.locator('#listQuickSearch');
 await search.fill('ปลายทาง');
 assert.equal(await act('workAmount','paid').locator('b').textContent(),'฿2,900.00');
 assert.equal(await text('#listCount'),'1');assert.equal(await text('#listOutTotal'),'฿100.25');
 assert.equal(await page.locator('.list-row-wrap [data-id="bill144"]').count(),1);
 assert.equal(await page.locator('.incremental-load').count(),0);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'listQuickSearch');
 await act('listQuickClear').click();assert.equal(await text('#listCount'),'145');
 assert.equal(await text('#listOutTotal'),'฿14,536.25');assert.equal(await page.locator('.list-row-wrap').count(),120);
 await act('listLoadMore').click();assert.equal(await page.locator('.list-row-wrap').count(),145);
 await page.evaluate(()=>{
   S.tx=Array.from({length:1250},(_,i)=>({...S.tx[0],id:'s'+i,sub:i===1249?'วัสดุท้ายเดือน':'อื่น'}));
   U.listRenderLimit=120;render();
 });
 await search.fill('วัสดุ');await search.fill('วัสดุท้ายเดือน');
 await page.locator('.list-row-wrap [data-id="s1249"]').waitFor();
 assert.equal(await text('#listCount'),'1');assert.equal(await text('#listOutTotal'),'฿100.25');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'listQuickSearch');
 await search.fill('ไม่มีรายการ');await act('listQuickClear').click();
 assert.equal(await text('#listCount'),'1250');assert.equal(await page.locator('.list-row-wrap').count(),120);
 await page.evaluate(()=>{S.role='foreman';U.view='home';render();});
 assert.equal(await page.locator('.home-balances,.ledger-snapshot,.profit-insight-trigger,.work-position').count(),0);
 assert.deepEqual(errors,[]);console.log('PASS full-data query, clear, pagination, Thai input focus and foreman exclusion');
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
