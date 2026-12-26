// Use synthetic local files only. No restore is confirmed in these browser checks.
const assert=require('node:assert/strict');
module.exports=async function checkRestoreReview(page,width,dir){
  await page.reload();
  const initialBuild=await page.evaluate(()=>APP_BUILD.environment);
  for(const view of ['home','boq','projects','add','profile']){
    await page.evaluate(view=>{
      APP_BUILD.environment='staging';U.view=view;U.sheet=null;
      S=emptyState();S.role='owner';S.ui.wallpaper=false;
      if(view==='add')U.draft=newDraft('out','');
      render();
    },view);
    const label=page.locator('.ledger-test-brand b');
    assert.equal(await label.innerText(),'เว็บทดสอบ');
    assert(await label.evaluate(el=>{
      const l=el.getBoundingClientRect(),bar=el.closest('header');
      const menu=bar.querySelector('.app-topbar-menu').getBoundingClientRect();
      const actions=bar.querySelector('.app-topbar-actions').getBoundingClientRect();
      return l.height>0&&l.left>=menu.right&&l.right<=actions.left&&document.documentElement.scrollWidth<=innerWidth+1;
    }),view+' stage label overlaps controls at '+width);
    if(width===320&&['home','profile'].includes(view))await page.locator('.app-social-topbar').screenshot({path:dir+'/stage-'+view+'.png'});
  }
  await page.reload();
  await page.evaluate(env=>{APP_BUILD.environment=env;},initialBuild);
  const before=await page.evaluate(()=>{
    U.sheet={kind:'backup'};U.confirm=null;U.runtimeActionStamps=Object.create(null);
    S=emptyState();S.ui.wallpaper=false;S.projects=[{id:'p',name:'งานตัวอย่าง',status:'active'}];
    S.tx=[{id:'remains',pid:'p',type:'out',amount:25800,cat:'ค่าแรง',sub:'งานกระจกตัวอย่าง',date:'2026-12-01',
      payments:[{id:'paid1',amount:15000,pay:'transfer',date:'2026-12-01'}]},
      {id:'old',pid:'p',type:'in',amount:100.45,date:'2026-12-01',sub:'รับค่างวด'}];
    committedState=JSON.stringify(S);localStorage.setItem(KEY,committedState);
    Object.defineProperty(navigator,'storage',{configurable:true,value:{estimate:async()=>({usage:98000000,quota:100000000})}});
    render();
    return committedState;
  });
  await page.waitForFunction(()=>document.querySelector('#ledgerQuotaEstimate')?.textContent.includes('ใกล้เต็ม'));
  assert.match(await page.locator('.storage-overview').innerText(),/2 รายการ/);
  await page.locator('[data-act=restoreOpen]').click();
  const payload=await page.evaluate(()=>{
    const state=JSON.parse(JSON.stringify(S));
    state.tx[0].payments[0].amount=10000;
    state.tx[1].id='new';state.tx[1].sub='=1+2';
    return JSON.stringify({backupFormat:2,sourceOrigin:aiGatewayStagingBase(),stateChecksum:backupStateChecksum(state),state});
  });
  const choose=raw=>page.locator('#restoreFile').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(raw)});
  await choose(payload);
  await page.locator('.restore-risk').waitFor({state:'visible'});
  assert.match(await page.locator('.restore-risk').innerText(),/ไฟล์ระบุว่ามาจากเว็บทดสอบ/);
  assert.equal(await page.locator('#rsbox').inputValue(),'');
  assert.deepEqual(await page.locator('.restore-counts b').allTextContents(),['1','1','1']);
  await page.locator('.project-compare summary').click();
  const byProject=await page.locator('.project-compare').innerText();
  assert.match(byProject,/จ่ายแล้ว[\s\S]*15,000\.00 → ฿10,000\.00/);
  assert.match(byProject,/ค้างจ่าย[\s\S]*10,800\.00 → ฿15,800\.00/);
  assert.equal(await page.locator('.project-compare .amount-changed').count(),2);
  assert(await page.locator('.project-compare').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(width===390)await page.locator('.project-compare').screenshot({path:dir+'/compare-payments.png'});
  await page.locator('.project-compare summary').click();
  await page.locator('.restore-diff summary').click();
  assert.match(await page.locator('.restore-row').first().innerText(),/10,800\.00/);
  assert.match(await page.locator('.restore-row').first().innerText(),/15,800\.00/);
  assert(await page.locator('.restore-diff').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.locator('.restore-diff').scrollIntoViewIfNeeded();
  if(width===390)await page.screenshot({path:dir+'/restore-rows.png',animations:'disabled'});
  await page.evaluate(()=>{window.savedReport=null;saveFile=async(name,blob)=>{window.savedReport={name,value:await blob.text()};return true;};});
  await page.locator('[data-act=restoreDiffExport]').click();
  await page.waitForFunction(()=>window.savedReport);
  const report=await page.evaluate(()=>savedReport);
  assert(report.name.endsWith('.csv'));assert.match(report.value,/"'=1\+2"/);
  assert.equal(report.value.split('\r\n').length,4);
  await page.locator('[data-act=doRestore]').click();
  assert.match(await page.locator('#restoreFileStatus').innerText(),/1 รายการในเครื่องจะหายไป/);
  assert.match(await page.locator('#restoreFileStatus').innerText(),/ไฟล์ระบุว่ามาจากเว็บทดสอบ/);
  await choose('not a backup');
  await page.waitForFunction(()=>!U.restoreReading&&!U.rsText&&!U.confirm);
  assert.equal(await page.locator('.restore-diff').count(),0);
  assert.equal(await page.evaluate(()=>JSON.stringify(S)),before);
  assert.equal(await page.evaluate(()=>localStorage.getItem(KEY)),before);
  console.log('PASS file selection, quota warning, equal totals, changed payments, CSV and invalid replacement at',width);
};
