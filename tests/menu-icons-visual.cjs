/* Visual navigation smoke test with synthetic data only.
   Uses real CSS/WebP from repository, no network, no ledger writes. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..'),web=path.join(root,'gateway/public');
const html=fs.readFileSync(path.join(web,'index.html'),'utf8').replace(/\nboot\(\);/,'\n');
const css=fs.readFileSync(path.join(web,'assets/area-ledger-menu-icons.css'),'utf8');
const image=fs.readFileSync(path.join(web,'assets/area-ledger-menu-icons.webp'));
// All 15 entries remain checked in menu-icons.cjs; the drawer now renders 12
// unique domain sprites because three duplicate navigation routes are aliases.
const canonical=['accounting','documents','boq','overview','projects','transactions','due','guarantee','equipment','scaffolding','materials','procurement'];
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
 try{
  for(const width of [320,375,390,430,768]){
   const ctx=await browser.newContext({viewport:{width,height:850},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
   const page=await ctx.newPage();
   await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.hostname!=='ledger-icons.test')return route.abort();
    if(u.pathname==='/')return route.fulfill({status:200,contentType:'text/html;charset=utf-8',body:html});
    if(u.pathname==='/assets/ledger-reliability.css')return route.fulfill({status:200,contentType:'text/css',body:fs.readFileSync(path.join(web,'assets/ledger-reliability.css'),'utf8')});
    if(u.pathname==='/assets/area-ledger-menu-icons.css')return route.fulfill({status:200,contentType:'text/css',body:css});
    if(u.pathname==='/assets/area-ledger-menu-icons.webp')return route.fulfill({status:200,contentType:'image/webp',body:image});
    return route.abort();
   });
   await page.goto('https://ledger-icons.test/',{waitUntil:'domcontentloaded'});
   await page.evaluate(()=>{S=emptyState();S.ui.wallpaper=false;U.view='home';U.appMenu=true;render();document.querySelectorAll('.ledger-menu-group').forEach(g=>g.open=true);});
   await page.waitForFunction(()=>performance.getEntriesByType('resource').some(x=>x.name.includes('area-ledger-menu-icons.webp')),null,{timeout:15000});
   // Existing drawer animation translates the panel off-screen for 180ms.
   // Measure only after the CSS transition finishes, not during its entrance.
   await page.waitForFunction(()=>{const d=document.querySelector('.app-drawer');return d&&d.getAnimations().every(a=>a.playState==='finished');},null,{timeout:3000});
   const state=await page.evaluate(()=>{
    const list=[...document.querySelectorAll('.app-drawer .area-menu-art')],names=new Set(list.map(el=>[...el.classList].find(x=>x.startsWith('area-menu-art--')).replace('area-menu-art--',''))),sprite=getComputedStyle(list[0],'::after');
    const drawer=document.querySelector('.app-drawer'),rect=drawer.getBoundingClientRect();
    return {names:[...names],count:list.length,sprite:sprite.backgroundImage,drawerRight:rect.right,drawerLeft:rect.left,client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,shortcuts:[...document.querySelectorAll('.app-drawer [data-act=menuExpenseShortcut]')].length,groups:document.querySelectorAll('.ledger-menu-group').length};
   });
   assert.equal(state.shortcuts,3);assert.equal(state.groups,4);
   assert(state.count>=canonical.length,'main navigation must contain canonical icon art');
   for(const icon of canonical)assert(state.names.includes(icon),'missing artwork '+icon);
   assert(state.sprite.includes('area-ledger-menu-icons.webp'),'real WebP must be loaded via CSS');
   assert(state.scroll<=state.client+1,'page must not overflow '+width+': '+JSON.stringify(state));
   assert(state.drawerRight<=width+2&&state.drawerLeft>=-2,'menu fits device '+width);
   const search=page.locator('#ledgerMenuSearch');
   await search.fill('ค่าแรง');
   assert(await page.locator('.app-drawer [data-act="payrollOpen"]').isVisible());
   await search.fill('สำรองข้อมูล');
   assert(await page.locator('.app-drawer [data-act="settings"]').isVisible());
   await search.fill('xyz12345');
   assert.equal(await page.locator('.app-drawer-menu button:visible').count(),0);
   assert.match(await page.locator('.ledger-menu-search [role=status]').innerText(),/ไม่พบ/);
   await search.fill('นั่งร้าน');
   assert(await page.locator('.app-drawer [data-act=menuExpenseShortcut][data-q="นั่งร้าน"]').isVisible());
   await search.fill('ตารางงาน');
   assert(await page.locator('.app-drawer [data-v=projects]').isVisible());
   await search.fill('รายการวัสดุสร้างบ้าน');
   assert(await page.locator('.app-drawer [data-v=boq]').isVisible());
   await search.fill('');
   assert.equal(await page.locator('.ledger-menu-group[open]').count(),4,'clearing search restores open groups');
   await page.locator('[data-act="menuExpenseShortcut"][data-cat="ค่าเช่าอื่นๆ"]').first().click();
   const nav=await page.evaluate(()=>({view:U.view,cat:U.filter.cat,type:U.filter.type,open:U.appMenu}));
   assert.deepEqual(nav,{view:'list',cat:'ค่าเช่าอื่นๆ',type:'out',open:false},'equipment shortcut routes to existing expense filter');
   const out=path.resolve(process.env.LAYOUT_OUTPUT||path.join(root,'layout-evidence'));
   fs.mkdirSync(out,{recursive:true});
   if(width===390){await page.evaluate(()=>{U.appMenu=true;render();});await page.waitForFunction(()=>{const d=document.querySelector('.app-drawer');if(!d)return false;const r=d.getBoundingClientRect();return r.width>0&&r.left>=-2&&r.right<=innerWidth+2&&d.getAnimations().every(a=>a.playState==='finished');},null,{timeout:3000});await page.screenshot({path:path.join(out,'area-ledger-icons-drawer-390.png')});}
   await ctx.close();
  }
  // A missing bitmap must leave labelled navigation and its native SVG usable.
  const fallbackCtx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  const fallbackPage=await fallbackCtx.newPage();let failedImage=false;
  await fallbackPage.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.hostname!=='ledger-icons.test')return route.abort();
   if(u.pathname==='/')return route.fulfill({status:200,contentType:'text/html;charset=utf-8',body:html});
   if(u.pathname==='/assets/area-ledger-menu-icons.css')return route.fulfill({status:200,contentType:'text/css',body:css});
   if(u.pathname.endsWith('.webp'))failedImage=true;
   return route.abort();
  });
  await fallbackPage.goto('https://ledger-icons.test/',{waitUntil:'domcontentloaded'});
  await fallbackPage.evaluate(()=>{S=emptyState();U.view='home';U.appMenu=true;render();});
  const fallback=fallbackPage.locator('.app-drawer .area-menu-art svg').first();
  assert(await fallback.isVisible(),'native SVG remains visible if bitmap cannot load');
  await fallbackPage.locator('[data-menu-group=project] > summary').click();
  await fallbackPage.locator('.app-drawer-menu [data-act="menuGo"][data-v="projects"]').click();
  assert.equal(await fallbackPage.evaluate(()=>U.view),'projects');
  assert(failedImage,'fallback must exercise a failed image request');
  await fallbackCtx.close();
  console.log('PASS real canonical sprites render and route on 320/375/390/430/768px');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
