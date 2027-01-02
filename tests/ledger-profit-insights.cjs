// Read-only owner analytics, using synthetic ledger values only.
const assert=require('node:assert/strict');
module.exports=async function checkInsights(page,width,out){
  await page.reload();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{
    S=emptyState();S.role='owner';S.ui.wallpaper=false;
    S.projects=[{id:'p',name:'โครงการทดสอบชื่อยาว'.repeat(4),contract:2000,status:'active',budget:1800},
      {id:'q',name:'โครงการส่งมอบ',contract:1000,status:'delivered'}];
    S.tx=[{id:'a',pid:'p',type:'out',amount:1500,paid:false,date:'2026-01-05',cat:'ค่าแรง'},
      {id:'b',pid:'p',type:'in',amount:1200,paid:false,date:'2025-10-05',cat:'งวดงาน',
       payments:[{id:'b1',amount:300,date:'2025-12-30'},{id:'b2',amount:400,date:'2026-01-02'}]},
      {id:'c',pid:'q',type:'in',amount:1000,paid:true,date:'2026-02-04',cat:'รับเงินค่างวดงาน'}];
    S.boq=[{id:'test',pid:'p',qty:2,unitPrice:600}];
    U.view='home';U.sheet=null;U.homePid='__all';U.pid='p';render();window.beforeInsights=JSON.stringify(S);
  });
  const trigger=page.locator('[data-act="profitInsights"]'),sheet=page.locator('.profit-insights');
  assert.match(await trigger.innerText(),/เกินงบ 1 โครงการ/);
  assert.match(await page.locator('.ledger-snapshot').innerText(),/50.00% ของมูลค่างาน/);
  await trigger.click();await sheet.waitFor();
  assert.match(await sheet.innerText(),/฿200.00[\s\S]*11.76%[\s\S]*฿1,300.00/);
  assert.equal(await sheet.locator('.pi-year').count(),2);
  assert.equal(await sheet.locator('.pi-project').count(),2);
  assert.equal(await sheet.locator('.pi-track .out').count(),1);
  await sheet.locator('.pi-project summary').first().click();
  await sheet.locator('.pi-year summary').first().click();
  assert.match(await sheet.locator('.pi-project').first().innerText(),/เกินงบ ฿300.00[\s\S]*BOQ[\s\S]*฿1,200.00/);
  assert.match(await sheet.locator('.pi-year').first().innerText(),/2569[\s\S]*−฿100.00[\s\S]*฿1,000.00[\s\S]*−฿1,100.00/);
  assert(await sheet.evaluate(el=>document.documentElement.scrollWidth<=innerWidth+1&&
    [el,el.closest('.master-sheet'),...el.querySelectorAll('summary,.pi-pair,button')].every(e=>e.scrollWidth<=e.clientWidth+1)&&
    [...el.querySelectorAll('summary,button')].every(e=>e.getBoundingClientRect().height>=44)));
  if(out&&width===390){await sheet.evaluate(el=>{el.closest('.master-sheet').scrollTop=0;});await page.screenshot({path:out+'/profit-insights.png'});}
  await sheet.locator('[data-act=closeSheet]').click();
  assert(await page.evaluate(()=>JSON.stringify(S)===beforeInsights));
  await page.evaluate(()=>{U.homePid='q';render();});await trigger.click();
  assert.equal(await sheet.locator('.pi-project').count(),1);
  assert(!/โครงการทดสอบ/.test(await sheet.innerText()));
  await page.evaluate(()=>{S.role='foreman';render();});
  assert.equal(await trigger.count(),0);assert.equal(await sheet.count(),0);
  console.log('PASS costs, budget alert, remaining contract, cross-year payments and role change at',width);
};
