// Browser fixture with no account, real uploads or writes to the ledger.
const assert=require('node:assert/strict');
module.exports=async function checkForecastReport(page,width){
  await page.reload();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{
    S=emptyState();S.role='owner';S.ui.wallpaper=false;
    S.projects=[{id:'a',name:'โครงการทดสอบชื่อยาว'.repeat(5),contract:500000,status:'active',remainingCost:10000},
      {id:'b',name:'โครงการนอกขอบเขต',contract:1500000,status:'delivered',remainingCost:250000}];
    S.tx=[{id:'one',pid:'a',type:'out',amount:520000,paid:false,date:today(),cat:'ค่าแรง'},
      {id:'two',pid:'b',type:'out',amount:1000000,paid:true,date:today(),cat:'ค่าของ'}];
    U.view='home';U.sheet=null;U.homePid='__all';U.homeOpen={projects:true};U.exportPid='b';render();
    window.beforeReport=JSON.stringify(S);window.saves=[];
    saveFile=async(name,blob)=>{saves.push([name,await blob.text()]);return true;};
    window.print=()=>saves.push(['print','']);
  });
  const net=page.locator('.ledger-snapshot .realized-profit'),forecast=page.locator('.ledger-snapshot .job-forecast');
  assert.match(await net.innerText(),/กำไรสุทธิ[\s\S]*−฿1,520,000.00[\s\S]*—/);
  assert.match(await forecast.innerText(),/กำไรคาดการณ์[\s\S]*฿480,000.00[\s\S]*24.00%/);
  assert(await page.locator('.ledger-snapshot').evaluate(el=>[el,...el.querySelectorAll('b, .profit-rate')].every(n=>n.scrollWidth<=n.clientWidth+1)));
  const open=page.locator('[data-act=forecastOpen]'),report=page.locator('.forecast-report');
  const button=fmt=>page.locator('[data-act=forecastSave][data-v='+fmt+']');
  await page.locator('[data-act=marginScope][data-v=active]').click();
  await open.click();await report.waitFor();
  assert.equal(await report.locator('article').count(),1);
  assert.match(await report.innerText(),/-6[.]00%/);
  assert.match(await report.locator('article .report-profit-pair').innerText(),/กำไรคาดการณ์[\s\S]*−฿20,000.00[\s\S]*-4.00%/);
  assert(!(await report.innerText()).includes('โครงการนอกขอบเขต'));
  assert(await report.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1&&
    Array.from(el.querySelectorAll('button')).every(b=>b.getBoundingClientRect().height>=44&&b.scrollWidth<=b.clientWidth+1)));
  for(const fmt of ['xlsx','csv','print'])await button(fmt).click();
  await page.waitForFunction(()=>saves.length===3);
  const files=await page.evaluate(()=>saves.map(([name,data])=>[name,data.includes('โครงการนอกขอบเขต'),data.startsWith('PK'),data.includes(',-6.00,')]));
  assert.match(files[0][0],/active-.*\.xlsx$/);assert(files[0][2]);
  assert.match(files[1][0],/active-.*\.csv$/);assert(files[1][3]);assert.equal(files[2][0],'print');
  assert(files.every(row=>!row[1]));
  assert(await page.evaluate(()=>JSON.stringify(S)===beforeReport&&U.exportPid==='b'));
  await page.emulateMedia({media:'print'});assert(!await button('csv').isVisible());
  assert(await report.locator('article').isVisible());await page.emulateMedia({media:'screen'});
  await page.locator('[data-act=forecastBack]').click();
  assert(await page.evaluate(()=>U.view==='home'&&!U.forecastPrint&&U.marginScope==='active'));
  await page.evaluate(()=>go('project',{pid:'b'}));
  await page.locator('.ledger-estimate [data-act=forecastOpen]').click();
  assert.equal(await report.locator('article').count(),1);
  assert.match(await report.innerText(),/โครงการนอกขอบเขต/);
  assert.equal(await report.locator('.forecast-total').count(),0);
  assert(await page.evaluate(()=>JSON.stringify(S)===beforeReport));
  await page.evaluate(()=>{proj('b').remainingCost=null;});
  await button('csv').click();
  await page.waitForFunction(()=>document.querySelector('.forecast-report .missing'));
  assert.equal(await page.evaluate(()=>saves.length),3,'stale preview must not trigger download');
  await page.evaluate(()=>{S.role='foreman';saveForecastReport('print');render();});
  assert.equal(await report.count(),0);assert.equal(await page.evaluate(()=>saves.length),3);
  console.log('PASS owner forecast preview, selected scope, Excel / CSV / print and stale view at',width);
};
