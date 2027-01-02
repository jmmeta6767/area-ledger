// Menu, dashboard deduplication and role/scope regression on synthetic data.
const assert=require('node:assert/strict'),path=require('node:path');
module.exports=async function ledgerNavigationDirectory(page,width,out){
  await page.reload();
  await page.evaluate(()=>{
    S=emptyState();S.role='owner';S.ui.wallpaper=false;
    S.business.legalName='กิจการทดสอบชื่อยาวหลายบริษัท';
    S.projects=[{id:'p',name:'โครงการก่อสร้างทดสอบ',contract:3000000,status:'active'},{id:'q',name:'งานส่งมอบทดสอบ',contract:700000,status:'delivered'}];
    S.tx=[{id:'a',pid:'p',type:'out',cat:'ค่าแรง',amount:1234567.89,paid:true,date:'2026-12-20'},
      {id:'b',pid:'p',type:'in',cat:'รับเงินค่างวดงาน',amount:987654.32,paid:true,date:'2026-12-20'},
      {id:'c',pid:'q',type:'out',cat:'ค่าของ',amount:24600.21,paid:false,date:'2026-12-20',due:'2027-01-05'}];
    U.view='home';U.homePid='__all';U.homeFilter='all';U.activeWorkOnly=false;U.sheet=null;U.appMenu=false;U.navStack=[];
    render();window.navFixture=JSON.stringify(S);
  });
  const paid=page.locator('.home-balances .balance-history');
  const contract=page.locator('.ledger-snapshot [data-account-contract]');
  const pair=page.locator('.ledger-cash [data-account-received]');
  assert(await paid.isVisible());assert(await paid.locator('b').isHidden());
  assert.match(await paid.getAttribute('aria-label'),/1,234,567.89/);
  assert(await contract.isHidden());assert(await pair.isHidden());
  assert.equal(await page.locator('.app-social-topbar [data-act=newTx]').count(),0);
  assert.equal(await page.locator('.nav [data-act=newTx]').count(),1);
  assert.equal(await page.locator('.ledger-cash [data-act=cashEntry]').count(),2);
  assert.match(await page.locator('.scope-current').innerText(),/ทั้งบัญชี/);
  assert(await page.locator('.home-recent-head').isVisible());
  if(width===390&&out)await page.screenshot({path:path.join(out,'ledger-directory-home-390.png'),animations:'disabled'});
  await page.locator('[data-act=workToggle]').click();
  assert(await contract.isVisible(),'all-project contract is distinct from active-only aggregate');
  // Both payment/contract totals are identical for this particular cash fixture
  // except the delivered project contract; active filter deliberately shows the
  // full cash pair rather than relying on coincidental equality.
  assert(await pair.isVisible());await page.locator('[data-act=workToggle]').click();
  assert(await contract.isHidden());assert(await pair.isHidden());
  await page.evaluate(()=>{S.tx.push({id:'unassigned',pid:'',type:'out',cat:'ค่าของ',amount:12.34,paid:true,date:'2026-12-20'});render();});
  assert(await pair.isVisible(),'unassigned payment must not be hidden');assert(await paid.isVisible());
  await page.evaluate(()=>{S.tx.pop();U.homePid='p';render();});
  assert.equal(await page.locator('[data-account-contract]').count(),0);
  assert(await page.locator('.ledger-snapshot').getByText('มูลค่างาน',{exact:true}).isVisible());
  await paid.click();assert.equal(await page.evaluate(()=>U.filter.status),'payments');
  assert.equal(await page.evaluate(()=>U.filter.pid),'p');assert.match(await page.locator('#listOutTotal').innerText(),/1,234,567.89/);
  await page.evaluate(()=>{navHome();U.homePid='__all';render();});
  await page.locator('.app-social-topbar [data-act=appMenu]').click();
  const drawer=page.locator('.ledger-menu-directory'),groups=drawer.locator('.ledger-menu-group'),search=drawer.locator('#ledgerMenuSearch');
  assert(await drawer.isVisible());assert(await page.getByRole('dialog',{name:'เมนูหลัก',exact:true}).isVisible());assert.equal(await drawer.getAttribute('aria-labelledby'),null);await page.waitForFunction(()=>{const d=document.querySelector('.app-drawer');return d&&d.getAnimations().every(a=>a.playState==='finished');});assert.equal(await groups.count(),4);assert.equal(await drawer.locator('.ledger-menu-group[open]').count(),0);
  assert.equal(await drawer.locator('[data-act=rentOpen]').count(),1);assert.equal(await drawer.locator('[data-act=opsOpen]').count(),1);
  // Tab must remain inside the dialog when collapsed children report layout
  // boxes; also check reverse wrap and keyboard traversal after expansion.
  const close=drawer.locator('.app-drawer-head button');
  const companySummary=drawer.locator('[data-menu-group=company] summary');
  await close.focus();await page.keyboard.press('Shift+Tab');
  assert(await companySummary.evaluate(el=>el===document.activeElement),'reverse wrap skips collapsed menu controls');
  await page.keyboard.press('Tab');assert(await close.evaluate(el=>el===document.activeElement),'forward wrap stays in menu');
  for(let i=0;i<25;i++){
    await page.keyboard.press('Tab');
    assert(await drawer.evaluate(el=>el.contains(document.activeElement)),'focus must remain in dialog');
  }
  await companySummary.focus();await page.keyboard.press('Enter');
  assert(await companySummary.evaluate(el=>el.parentElement.open),'keyboard expands category');
  await page.keyboard.press('Tab');
  assert(await drawer.locator('[data-act=companyOpen]').evaluate(el=>el===document.activeElement),'expanded category enters first action');
  await companySummary.focus();await page.keyboard.press('Enter');
  assert(!(await companySummary.evaluate(el=>el.parentElement.open)));
  const fit=async()=>{
    const bad=await drawer.evaluate(el=>Array.from(el.querySelectorAll('summary,button,input')).filter(n=>{
      const r=n.getBoundingClientRect();return r.width>0&&(r.left<-1||r.right>innerWidth+1||r.height<44||n.scrollWidth>n.clientWidth+2);
    }).map(n=>[n.textContent,n.scrollWidth,n.clientWidth]));
    assert.deepEqual(bad,[],'directory layout at '+width);
  };
  await fit();
  if(width===390&&out)await page.screenshot({path:path.join(out,'ledger-directory-menu-390.png'),animations:'disabled'});
  const finance=drawer.locator('[data-menu-group=finance]'),project=drawer.locator('[data-menu-group=project]');
  await finance.locator('summary').click();assert.equal(await finance.evaluate(e=>e.open),true);
  await search.fill('รายการวัสดุสร้างบ้าน');assert(await project.locator('[data-v=boq]').isVisible());
  assert(await finance.isHidden());assert.equal(await drawer.locator('.app-drawer-menu>button:visible').count(),1);await fit();
  await search.fill('ค่าแรง');assert(await drawer.locator('[data-act=payrollOpen]').isVisible());assert.equal(await drawer.locator('.app-drawer-menu>button:visible').count(),1);
  await search.fill('นั่งร้าน');assert(await drawer.locator('[data-act=rentOpen]').isVisible());assert(await drawer.locator('[data-act=menuExpenseShortcut][data-q=นั่งร้าน]').isVisible());await fit();
  await search.fill('สร้างเอกสารด่วน');assert.equal(await drawer.locator('[data-act=drawerDocList]:visible').count(),3);await fit();
  await search.fill('ไม่มีเมนูทดสอบ');assert.match(await drawer.locator('[role=status]').innerText(),/ไม่พบเมนู/);
  assert.equal(await drawer.locator('.app-drawer-menu>button:visible').count(),0);
  await search.fill('');assert.equal(await finance.evaluate(e=>e.open),true);assert.equal(await project.evaluate(e=>e.open),false);
  if(width===390&&out)await page.screenshot({path:path.join(out,'ledger-directory-finance-390.png'),animations:'disabled'});
  await drawer.locator('[data-act=menuGo][data-v=list]').click();assert.equal(await page.evaluate(()=>U.view),'list');
  await page.evaluate(()=>{U.view='home';U.sheet=null;U.appMenu=false;render();});
  await page.locator('.app-social-topbar [data-act=appMenu]').click();
  await drawer.locator('[data-act=rentOpen]').click();assert.equal(await page.evaluate(()=>U.sheet.kind),'rentals');
  await page.evaluate(()=>{U.sheet=null;U.appMenu=false;render();});assert.equal(await page.evaluate(()=>JSON.stringify(S)),await page.evaluate(()=>navFixture));
  await page.evaluate(()=>{S.role='foreman';U.appMenu=true;render();});
  assert.equal(await drawer.locator('[data-act=companyOpen],[data-act=rentOpen],[data-act=accountingOpen],[data-act=drawerDocList]').count(),0);
  await search.fill('ค่าแรง');assert(await drawer.locator('[data-act=payrollOpen]').isVisible());await fit();
  await page.evaluate(()=>{S.role='owner';U.appMenu=true;document.documentElement.dataset.theme='dark';render();});await page.waitForFunction(()=>{const d=document.querySelector('.app-drawer');return d&&d.getAnimations().every(a=>a.playState==='finished');});await fit();
  if(width===390&&out)await page.screenshot({path:path.join(out,'ledger-directory-dark-390.png'),animations:'disabled'});
  await page.evaluate(()=>{document.documentElement.dataset.theme='light';U.appMenu=false;render();});
  console.log('PASS directory groups, alias search, role boundaries, open-state restore, scoped deduplication, ledger unchanged',width);
};
