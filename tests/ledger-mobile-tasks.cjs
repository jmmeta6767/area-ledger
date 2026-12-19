// Reuse the isolated, network-blocked page at the end of each layout run.
const assert=require('node:assert/strict');
const path=require('node:path');

module.exports=async function checkLedgerTasks(page,width,out){
  await page.reload();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{
    S=emptyState();S.role='owner';S.ui.wallpaper=false;
    S.projects=['ก่อสร้างหลังคาคลุมลานอเนกประสงค์ โครงการทดสอบชื่อยาว','งานทดสอบสอง','งานทดสอบสาม']
      .map((name,n)=>({id:'p'+n,name,status:'active',contract:500000,retAmt:25000}));
    S.ui.dashboardPids=['p0','p1'];
    S.tx=[{id:'expense',type:'out',pid:'p0',sub:'งานกระจกทดสอบ',cat:'ค่าแรง',amount:25800,date:today(),
      payments:[{id:'paid',date:today(),amount:15000,pay:'transfer'}]}];
    S.bills=[{id:'bill',pid:'p0',no:'TEST',date:today(),customer:'ทดสอบ',
      items:[{description:'ทดสอบ',qty:1,unit:'งาน',unitPrice:90000,discount:0}]}];
    U.homePid='p0';U.pid='p0';U.view='home';U.sheet=null;U.filter={pid:'p0'};
    render();scrollTo(0,0);
  });
  const ledger=()=>page.evaluate(()=>JSON.stringify([S.projects,S.tx,S.bills]));
  const before=await ledger();
  const openScope=async()=>{
    await page.locator('.scope-switch summary').click();
    await page.locator('.scope-switch[open] .dash-tabs').waitFor({state:'visible'});
  };
  await openScope();
  assert.deepEqual(await page.locator('#scopeOther option').evaluateAll(opts=>opts.map(o=>o.value)),['','p2']);
  await page.locator('#scopeOther').selectOption('p2');
  assert.equal(await page.locator('.scope-current b').innerText(),'งานทดสอบสาม');
  await openScope();
  await page.locator('.scope-picker [data-id="__all"]').click();
  assert.equal(await page.locator('.home-scope [data-act=handoverOpen]').count(),0);
  await openScope();
  await page.locator('.scope-picker [data-act=dashSwitch][data-id=p0]').click();
  assert.equal(await page.locator('.scope-current b').evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1),true);
  const handover=page.locator('.home-scope [data-act=handoverOpen]');
  assert.equal(await handover.innerText(),'ส่งมอบงาน');
  await handover.click();
  assert.equal(await page.locator('#handoverError').isVisible(),false);
  await page.locator('#handoverDate').fill('');
  await page.locator('[data-act=handoverConfirm]').click();
  await page.locator('#handoverError').waitFor({state:'visible'});
  assert.equal(await ledger(),before);
  await page.locator('.ledger-task-actions [data-act=closeSheet]').click();

  // Check actual hit targets as well as geometry. A sticky footer can be
  // inside the viewport but still covered by the navigation bar or a scrim.
  async function reachable(selector,top,bottom){
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))));
    const issues=await page.evaluate(({selector,top,bottom})=>{
      const sheet=document.querySelector('.ledger-task'),body=sheet.querySelector('.ledger-task-body');
      const field=body.querySelector(selector),box=body.getBoundingClientRect();
      const errors=[];
      if(sheet.querySelector('.system-dialog-header').getBoundingClientRect().top<top-1)errors.push('header behind status bar');
      if(body.scrollWidth>body.clientWidth+1||sheet.scrollWidth>sheet.clientWidth+1)errors.push('overflow');
      if(field!==document.activeElement)errors.push('focus');
      const controls=Array.from(sheet.querySelectorAll('.system-dialog-close,.ledger-task-actions button'));
      if(controls.length!==3)errors.push('missing actions');
      for(const el of [field,...controls]){
        const r=el.getBoundingClientRect();
        if(r.top<top-1||r.bottom>bottom+1||r.left<0||r.right>innerWidth+1||r.height<44||
           !el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))||
           (el===field&&(r.top<box.top-1||r.bottom>box.bottom+1))){
          errors.push([el.id||el.dataset.act,r.toJSON(),box.toJSON()]);
        }
      }
      return errors;
    },{selector,top,bottom});
    assert.deepEqual(issues,[],[width,selector,top,bottom,JSON.stringify(issues)].join(' '));
  }
  for(const [kind,id,selector] of [
    ['handover','p0','#handoverDate'],['estimate','p0','#estimateNote'],
    ['contractorPackageNew','p0','#contractorAmount'],['billPay','bill','#payAmount'],['apPay','expense','#apPayAmount']
  ]){
    await page.evaluate(({kind,id})=>{
      U.view=kind==='apPay'?'list':'home';U.sheet={kind,id,pid:'p0'};render();scrollTo(0,0);
    },{kind,id});
    const field=page.locator(selector);
    await field.waitFor({state:'visible'});
    await page.locator('.ledger-task').evaluate(async el=>{await Promise.allSettled(el.getAnimations().map(a=>a.finished));});
    if(width===390&&['handover','apPay'].includes(kind)){
      await page.screenshot({path:path.join(out,'mobile-'+kind+'.png'),animations:'disabled'});
    }
    await field.focus();
    await reachable(selector,0,844);
    for(const height of [336,190]){
      await page.evaluate(height=>{
        Object.defineProperty(window,'visualViewport',{configurable:true,value:{height,width:innerWidth,offsetTop:55,offsetLeft:0}});
        syncProjectViewport();
      },height);
      await reachable(selector,55,55+height);
    }
    await page.evaluate(()=>{delete window.visualViewport;syncProjectViewport();});
    if(kind==='apPay'){
      // Combine the browser's safe-area insets with a shifted keyboard viewport.
      // The tablet's centered dialog must honor the top inset too.
      if(width===430||width===768){
        const [height,top,bottom]=width===430?[245,59,34]:[500,24,20];
        const cdp=await page.context().newCDPSession(page);
        try{
          await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top,bottom,left:0,right:0}});
          await page.evaluate(height=>{
            Object.defineProperty(window,'visualViewport',{configurable:true,value:{height,width:innerWidth,offsetTop:30,offsetLeft:0}});
            syncProjectViewport();
          },height);
          await reachable(selector,30+top,30+height-bottom);
        }finally{
          await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{}});
          await cdp.detach();
          await page.evaluate(()=>{delete window.visualViewport;syncProjectViewport();});
        }
      }
      await page.evaluate(()=>{
        Object.defineProperty(navigator,'standalone',{configurable:true,value:true});
        syncProjectViewport();
      });
      await reachable(selector,0,844-Math.round(844*.36));
      await page.evaluate(()=>{delete navigator.standalone;syncProjectViewport();});
      assert.equal(await field.inputValue(),'10800');
      await field.fill('3000.25');
      assert.match(await page.locator('#apPayPreview').innerText(),/7,799\.75/);
      await field.fill('10801');
      assert.match(await page.locator('#apPayPreview').innerText(),/เกินยอดคงเหลือ/);
      await page.locator('[data-act=apPaySave]').click();
      await page.locator('#system-field-error').waitFor({state:'visible'});
      assert.equal(await page.locator('#system-feedback,.toast:visible,#apPayPreview:visible').count(),0);
      await field.fill('10800');
      assert.equal(await page.locator('#system-field-error').count(),0);
      assert.equal(await page.locator('#apPayPreview').innerText(),'ชำระครบเมื่อบันทึก');
    }
  }
  assert.equal(await ledger(),before);
  console.log('PASS scope, five mobile dialogs, keyboard offset, payment preview and invalid saves at',width);
};
