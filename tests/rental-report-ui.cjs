// Runs at synthetic mobile and desktop viewport sizes using the isolated app fixture.
const assert=require('node:assert/strict'),path=require('node:path');
module.exports=async function rentalReportUi(page,width,out){
  if(![320,390,768,1280].includes(width))return;
  await page.reload();
  await page.evaluate(()=>{
    S=emptyState();S.role='owner';S.ui.wallpaper=false;S.business.legalName='บริษัททดสอบแยกกิจการ';
    U.view='home';U.sheet=null;U.draft=null;U.navStack=[];U.rentReportMonth=null;today=()=>'2027-02-04';
    S.rentalItems=[
      {id:'a',group:'ไม้แบบพลาสติก',code:'F-01',name:'ไม้แบบทดสอบ',unit:'แผ่น',qty:100,rate:100025,repaired:0},
      {id:'b',group:'เครื่องมือช่าง',code:'G-01',name:'เครื่องปั่นไฟ',unit:'เครื่อง',qty:2,rate:70000,repaired:0}
    ];
    S.rentals=Array.from({length:12},(_,i)=>({id:'r'+i,no:'R-'+String(i+1).padStart(5,'0'),
      customer:'ลูกค้าทดสอบชื่อยาวเพื่อวัดหน้าจอ '+i,site:'หน้างานทดสอบ',start:'2027-02-01',sent:'2027-02-01',due:'2027-02-04',
      deposit:100000,delivery:0,lines:[{id:'a',qty:2,rate:100025}],returns:[],payments:[],cancel:false}));
    window.reportWrites=0;
    persist=()=>{reportWrites++;throw Error('read-only rental report attempted to persist');};
    saveFile=async(name,blob)=>{window.reportExport={name,size:blob.size,signature:Array.from(new Uint8Array(await blob.slice(0,4).arrayBuffer()))};return true;};
    render();window.reportBefore=JSON.stringify(S);
  });
  const click=async (act,v)=>page.locator('.book-panel [data-act="'+act+'"]'+(v===undefined?'':'[data-v="'+v+'"]')).first().click({timeout:5000});
  await page.locator('[data-act=rentOpen]').first().click();await click('rentReport');
  await page.locator('.rent-report').waitFor();
  const fit=async()=>{
    const bad=await page.evaluate(()=>Array.from(document.querySelectorAll('.rent-report,.rent-tabs,.rent-metrics,.rent-metric,.rent-period,.rent-period-input,.rent-followup,.rent-group')).filter(e=>e.getClientRects().length&&e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.scrollWidth,e.clientWidth]));
    assert.deepEqual(bad,[],'overflow on rental report at '+width);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  await fit();assert.equal(await page.locator('.rent-followup').count(),18);
  assert.match(await page.locator('.rent-metrics').innerText(),/96,024\.00/);
  if(out){await page.screenshot({path:path.join(out,'rental-report-'+width+'.png')});}
  await click('rentReportPage','1');assert.equal(await page.locator('.rent-followup').count(),10);await fit();
  await click('rentMonthShift','-1');assert.match(await page.locator('.rent-report').innerText(),/ไม่มีค่าบริการ/);
  assert.equal(await page.evaluate(()=>U.rentReportMonth),'2027-01');await click('rentMonthShift','1');
  assert.equal(await page.evaluate(()=>U.rentReportMonth),'2027-02');
  await page.locator('.rent-report details').last().locator('summary').click();await fit();
  assert.match(await page.locator('.rent-group').first().innerText(),/พร้อมเช่า \/ ทั้งหมด/);
  await click('rentReportExcel');await page.waitForFunction(()=>window.reportExport?.size>1000);
  assert.deepEqual(await page.evaluate(()=>[reportExport.name,reportExport.signature,reportWrites,JSON.stringify(S)===reportBefore]),['AREA-Rental-2027-02.xlsx',[80,75,3,4],0,true]);
  await page.locator('.rent-followup').first().click();assert.equal(await page.evaluate(()=>U.sheet.page),'detail');
  console.log('PASS rental monthly report, pagination, followup, stock summary, Excel and no writes',width);
};
