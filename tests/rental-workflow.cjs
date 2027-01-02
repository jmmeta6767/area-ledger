// Routed fixture only. Exercise real buttons with isolated synthetic data.
const assert=require('node:assert/strict');
module.exports=async function rentalWorkflow(page,width){
  if(width!==390&&width!==320)return;
  await page.reload();
  await page.evaluate(()=>{
    S=emptyState();S.role='owner';S.brand='บริษัททดสอบ ก';U.view='home';U.sheet=null;
    render();window.initialBackup=backupJson();companyReload=()=>{};
    window.failRent=false;persist=async()=>!failRent;
  });
  const click=async a=>page.locator('[data-act="'+a+'"]:visible').last().click({timeout:4500});
  const fill=(id,v)=>page.locator('#rent'+id).fill(String(v));
  const check=async()=>assert.ok(await page.evaluate(()=>Array.from(document.querySelectorAll('.book-panel,.rent-card,.rent-bar,.rent-summary')).every(n=>n.scrollWidth<=n.clientWidth+2)));
  const snapshot=()=>page.evaluate(()=>{
    const model=rentModel(S),m=Array.from(model.orders.values())[0],s=Array.from(model.stock.values())[0];
    return [s.available,s.booked,s.out,s.damage,s.lost,m?.balance,m?.hold,model.open,model.late];
  });
  await click('rentOpen');await check();await click('rentItem');
  await fill('Code','F-20');await fill('Name','ไม้แบบ 20 × 120 ซม.');await fill('Unit','แผ่น');
  await fill('Qty',6);await fill('Rate','10.25');await check();
  await page.evaluate(()=>window.failRent=true);await click('rentSaveItem');
  assert.equal(await page.evaluate(()=>!!S.rentalItems),false);
  await page.evaluate(()=>window.failRent=false);await click('rentSaveItem');
  await click('rentItem');await page.selectOption('#rentGroup','เครื่องมือช่าง');
  await fill('Code','E-01');await fill('Name','สว่าน');await fill('Serial','SN01');
  await fill('Unit','เครื่อง');await fill('Rate','20');await fill('Qty',2);await click('rentSaveItem');
  assert.equal(await page.evaluate(()=>S.rentalItems.length),1);
  await fill('Qty',1);await click('rentSaveItem');
  await click('rentNew');await fill('Customer','ผู้เช่าจำลอง');await fill('Site','หน้างานสมมติ');
  const [x,y,day1,day2]=await page.evaluate(()=>[...S.rentalItems.map(x=>x.id),addDays(-2),addDays(-1)]);
  await fill('Start',day1);await fill('Due',day2);await fill('Take'+x,7);await fill('Take'+y,1);
  await fill('Delivery','50');await fill('Deposit',200);await click('rentReserve');
  assert.equal(await page.evaluate(()=>!!S.rentals?.length),false);
  await fill('Take'+x,5);await fill('Search','SN01');
  assert.equal(await page.locator('#rentTake'+x).isVisible(),true);
  assert.equal(await page.inputValue('#rentTake'+x),'5');
  await check();await click('rentReserve');
  assert.deepEqual(await snapshot(),[1,5,0,0,0,0,20000,1,1]);
  await fill('Sent',day1);await click('rentDispatch');await click('rentReturn');
  await fill('Returned',day2);await fill('Good'+x,6);await click('rentReceive');
  assert.deepEqual(await snapshot(),[1,0,5,0,0,26375,20000,1,1]);
  await fill('Good'+x,2);await fill('Damage'+x,1);await fill('Lost'+x,1);await fill('Charge','75');await check();
  await click('rentReceive');
  // Four boards x 2 days, one x 3 days, one drill x 3 days, delivery and damages.
  assert.deepEqual(await snapshot(),[3,0,1,1,1,29775,20000,1,1]);
  await click('rentReturn');await fill('Good'+x,1);await fill('Good'+y,1);await click('rentReceive');
  await fill('Payment','201');await click('rentApply');assert.equal((await snapshot())[6],20000);
  await fill('Payment','150');await click('rentApply');await fill('Payment','147.75');await click('rentPaid');
  await fill('Payment','50');await click('rentRefund');await check();
  assert.deepEqual(await snapshot(),[4,0,0,1,1,0,0,0,0]);
  await click('rentPdf');await page.waitForFunction(()=>document.querySelector('[data-act=rentPdf]')?.rentBlob?.size>5000);
  await click('rentOpen');await click('rentStock');await fill('Search','SN01');
  assert.equal(await page.locator('[data-act=rentManage]:visible').count(),1);await fill('Search','');
  await page.locator('[data-act=rentManage]').first().click();await fill('Fixed',1);await fill('Rate',15);await click('rentAdjust');
  assert.deepEqual(await snapshot(),[5,0,0,0,1,0,0,0,0]);
  const guards=await page.evaluate(()=>{
    const copy=()=>JSON.parse(JSON.stringify(S));
    const future=copy();future.rentals[0].returns[1].date=addDays(1);
    const funds=copy();funds.rentals[0].payments[0].date=addDays(1);
    const clash=copy(),prior=clash.rentals[0];
    clash.rentals.push({...prior,id:'other',no:'R-00002',lines:[prior.lines[1]],payments:[],returns:[]});
    const free=JSON.parse(JSON.stringify(clash));free.rentals[1].sent=today();free.rentals[1].due=today();
    const sent=copy();sent.rentals=[{...prior,lines:[prior.lines[1]],returns:[],payments:[],due:addDays(3),sent:addDays(1)}];sent.rentalItems=[sent.rentalItems[1]];
    return [future,funds,clash,free,sent].map(o=>restoreParse(o).ok);
  });
  assert.deepEqual(guards,[false,false,false,true,false]);
  const backup=await page.evaluate(()=>{
    const ok=restoreParse(backupJson()),copy=JSON.parse(JSON.stringify(S));
    copy.rentals[0].returns[0].lines[0].good=40;
    return [ok.ok,restoreParse(copy).ok,stateHealth(S).ok,S.tx.length,rentModel(S).orders.get(S.rentals[0].id).amount];
  });
  assert.deepEqual(backup,[true,false,true,0,29775]);
  await click('rentNew');await fill('Customer','ยกเลิกจำลอง');await fill('Take'+x,1);await click('rentReserve');
  await page.locator('.book-panel details summary').first().click();await click('rentCancel');
  assert.deepEqual(await snapshot(),[5,0,0,0,1,0,0,0,0]);
  await click('closeSheet');await click('companyOpen');await check();
  await page.locator('#companyNew').fill('บริษัททดสอบ ข');await click('companyCreate');
  const result=await page.evaluate(()=>{
    const id=companyCurrent(),o=JSON.parse(localStorage.getItem('site-ledger-v1-'+id));
    sessionStorage.removeItem(companySession);
    return [companyValidId(id),o.ledgerCompanyId===id,o.business.legalName,o.tx.length,o.business.taxId,!!o.rentals,restoreParse(o).error,companyMatches(S)];
  });
  assert.deepEqual(result,[true,true,'บริษัททดสอบ ข',0,'',false,'BACKUP_COMPANY',true]);
  if(width===390)await companyRoundtrip(page.context().browser());
  console.log('PASS rental lifecycle, deposits, integrity, rollback, company isolation',width);
};

// Full offline app including storage drivers and payroll, no mocked reload.
async function companyRoundtrip(b){
 const fs=require('node:fs'),path=require('node:path'),www='https://sample-only.workers.dev';
 for(const primary of [false,true]){
 const ctx=await b.newContext({isMobile:true,hasTouch:true,serviceWorkers:'block',offline:true,viewport:{width:390,height:844}});
 try{
 const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==www||r.request().method()!=='GET'||u.pathname.includes('ledger-reliability'))return r.abort();
   const file=path.join(process.cwd(),'gateway/public',u.pathname==='/'?'index.html':u.pathname.slice(1));
   return fs.existsSync(file)&&fs.statSync(file).isFile()?r.fulfill({path:file}):r.abort();
 });
 await p.goto(www+'/');await p.locator('[data-act=restoreOpen]').waitFor();
 await p.evaluate(async primary=>{
   S.brand='บริษัทเอ';S.business.legalName=S.brand;S.business.taxId='0000000000001';S.projects=[{id:'pa',name:'งาน ก'}];
   localStorage.setItem('area-ledger-payroll-v1',JSON.stringify({version:1,employees:[{id:'id-employee0001',name:'พนักงาน ก',rate:350,active:true}],attendance:{},advances:[]}));
   if(!await persist({skipCloud:true}))throw Error('save');
   if(primary&&!primaryActive&&!await primaryEnable())throw Error('enable');
   await mirrorQueue;render();
 },primary);
 const click=async a=>p.locator('[data-act="'+a+'"]:visible').last().click({timeout:10000});
 const before=await p.evaluate(()=>[localStorage.getItem(KEY),localStorage.getItem('area-ledger-payroll-v1'),backupJson()]);
 const switchTo=async function(name,id){
   await click('companyOpen');
   if(name)await p.fill('#companyNew',name);
   const selector=name?'[data-act=companyCreate]':'[data-act=companySelect][data-id="'+id+'"]';
   await Promise.all([p.waitForEvent('load'),p.locator(selector).click()]);
   await p.locator('[data-act=companyOpen]').first().waitFor();
   return p.evaluate(()=>[companyId,companyName(),S.projects.length,S.tx.length,S.rentalItems?.length||0,primaryActive,!!U.storageReadBlocked,KEY,IDB_NAME]);
 };
 const bb=await switchTo('บริษัทบี');
 console.log('primary',primary,'new',bb.slice(1,7));assert.deepEqual(bb.slice(1),['บริษัทบี',0,0,0,false,false,'site-ledger-v1-'+bb[0],'site-ledger-db-'+bb[0]]);
 assert.equal(await p.evaluate(s=>restoreParse(s).error,before[2]),'BACKUP_COMPANY');
 await p.evaluate(async primary=>{
   if(!companyId||!companyMatches(S)||cloudLedgerKey(true)||S.business.taxId||S.business.phone||S.business.address)throw Error('cross company');
   if(primary&&!primaryActive&&!await primaryEnable())throw Error('secondary enable');
   U.sheet={kind:'settings'};render();
 },primary);
 for(const field of ['btax','bphone','baddr'])assert.equal(await p.inputValue('#'+field),'');
 await p.evaluate(()=>{U.sheet=null;render();});await click('rentOpen');await click('rentItem');
 for(const [name,v] of Object.entries({Name:'นั่งร้านครบชุด',Code:'SC-01',Qty:'10',Unit:'ชุด',Rate:'20'}))await p.fill('#rent'+name,v);
 await p.selectOption('#rentGroup','นั่งร้าน');await click('rentSaveItem');await p.waitForFunction(()=>U.sheet?.page==='stock');await click('closeSheet');
 await p.evaluate(async()=>{await mirrorQueue;});
 const backupB=await p.evaluate(()=>backupJson());
 await p.goto(www+'/payroll.html');await p.locator('#dailyWorkers').waitFor();
 await p.locator('.payroll-company').waitFor({state:'visible'});
 const payroll=await p.evaluate(()=>{
   const id=sessionStorage.getItem('area-ledger-active-company-v1');
   const row=JSON.parse(localStorage.getItem('area-ledger-payroll-monthly-snapshots-v1-'+id)).months[0];
   return [row.ledgerCompanyId,row.employees.length];
 });
 assert.deepEqual(payroll,[bb[0],0]);
 // Simulate a suspended payroll page restored after the tab switched companies.
 await Promise.all([p.waitForEvent('load'),p.evaluate(()=>{
   sessionStorage.removeItem('area-ledger-active-company-v1');
   dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
 })]);
 assert.equal(await p.locator('.payroll-company').innerText().then(x=>x.includes('บริษัทเอ')),true);
 await p.evaluate(id=>sessionStorage.setItem('area-ledger-active-company-v1',id),bb[0]);
 await p.goto(www+'/');await p.locator('[data-act=companyOpen]').first().waitFor();
 const cc=await switchTo('บริษัทซี');assert.notEqual(cc[0],bb[0]);assert.equal(cc[4],0);
 assert.equal(await p.evaluate(s=>restoreParse(s).error,backupB),'BACKUP_COMPANY');
 const b2=await switchTo('',bb[0]);assert.deepEqual(b2.slice(1,7),['บริษัทบี',0,0,1,primary,false]);
 assert.equal(await p.evaluate(s=>restoreParse(s).ok,backupB),true);
 const a2=await switchTo('','');assert.deepEqual(a2.slice(1,7),['บริษัทเอ',1,0,0,primary,false]);
 assert.deepEqual(await p.evaluate(()=>[localStorage.getItem(KEY),localStorage.getItem('area-ledger-payroll-v1')]),before.slice(0,2));
 const stale=await p.evaluate(async id=>{
   const old=localStorage.getItem(KEY);
   sessionStorage.setItem(companySession,id);
   const ok=await persist({skipCloud:true});
   const untouched=localStorage.getItem(KEY)===old;
   sessionStorage.removeItem(companySession);
   return [ok,untouched];
 },bb[0]);
 assert.deepEqual(stale,[false,true]);
 assert.deepEqual(errors,[]);console.log('PASS three companies, reload, cross restore, payroll, settings, rental and byte preservation',primary);
 }finally{await ctx.close();}
 }
}
