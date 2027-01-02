// Synthetic entries only. No live origin, user account, remote PDF renderer or real share.
const assert=require('node:assert/strict'),fs=require('node:fs');
function checkPdf(bytes){
  const content=bytes.toString('latin1');
  assert(content.startsWith('%PDF-1.4'));
  const start=Number(content.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  const lines=content.slice(start).split('\n');
  assert.equal(lines[0],'xref');
  const size=Number(lines[1].split(' ')[1]);
  const count=Number(content.match(/\/Type \/Pages \/Count (\d+)/)[1]);
  assert(count>1);assert.equal(size,count*3+3);
  for(let i=1;i<size;i++){
    const offset=Number(lines[i+2].slice(0,10));
    assert(content.startsWith(i+' 0 obj\n',offset));
    if(i%3===2&&i>2){
      const first=content.indexOf('stream\n',offset)+7;
      const length=Number(content.slice(offset,first).match(/\/Length (\d+)/)[1]);
      assert.equal(bytes.readUInt16BE(first),0xffd8);
      assert.equal(bytes.readUInt16BE(first+length-2),0xffd9);
      assert(content.startsWith('\nendstream',first+length));
    }
  }
}
module.exports=async function checkIncomeReport(page,width){
  await page.reload();
  await page.evaluate(()=>{
    S=emptyState();S.role='owner';S.ui.wallpaper=false;
    S.projects=[{id:'a',name:'โครงการทดสอบชื่อยาว'.repeat(4),status:'delivered',contract:2345678.12,retAmt:12345.67,deliveryDate:'2026-12-01'},
      {id:'b',name:'นอกขอบเขต',status:'active',contract:15000}];
    S.tx=[{id:'t',pid:'a',type:'in',amount:1050000.35,date:today(),cat:'เงินงวด',paid:true},
      {id:'p',pid:'a',type:'out',amount:12500.75,date:today(),cat:'วัสดุ',boqId:'one',payments:[{id:'pm',date:today(),amount:2500.50}],paid:false},
      ...Array.from({length:28},(_,i)=>({id:'e'+i,pid:'a',date:today(),type:'out',amount:100,cat:'ค่าแรง',sub:'งานทดสอบ '+i,paid:true})),
      {id:'z',pid:'b',type:'in',amount:999,date:today(),cat:'นอกขอบเขต',paid:true}];
    S.boq=[{id:'one',pid:'a',name:'ทดสอบ'.repeat(10),category:'โครงสร้าง',qty:6,unit:'ชุด',unitPrice:2000.5}];
    U.view='report';U.exportPid='a';U.sheet=null;U.navStack=[];render();
    window.ledgerBeforePdf=JSON.stringify(S);
    window.printCalls=0;window.print=()=>printCalls++;
    Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false});
  });
  const save=page.locator('.ir-save'),ready=page.locator('.ir-save[href]'),preview=page.locator('.income-report');
  await page.locator('[data-report-key=export]').evaluate(e=>e.open=true);
  await page.locator('[data-act=pdfView]').click();await ready.waitFor();
  await page.evaluate(()=>window.scrollTo({top:900,behavior:'instant'}));
  assert(await save.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return scrollY>500&&r.top>=0&&r.bottom<innerHeight&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  }),'PDF save stays tappable after scrolling at '+width);
  const source=await preview.evaluate(el=>JSON.stringify([...incomeReportBlocks(el)]));
  for(const s of ['฿1,050,000.35','฿15,300.75','฿10,000.25','จ่ายบางส่วน','฿2,345,678.12','BOQ','งานทดสอบ 27'])assert(source.includes(s),s);
  assert(!source.includes('NaN'));
  assert(!source.includes('นอกขอบเขต'));assert.equal(await preview.locator('article').count(),1);
  assert(await page.evaluate(()=>[...document.querySelectorAll('.ir-tools,.ir-actions>*,.income-report,.ir-summary *,.ir-projects *,.ir-boq *')].every(el=>el.scrollWidth<=el.clientWidth+1)&&
    document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('.ir-actions>*')].every(el=>el.getBoundingClientRect().height>=44)));
  if(width===390){
    const download=page.waitForEvent('download');
    await save.click();
    const pdf=await download;
    assert.match(pdf.suggestedFilename(),/^AREA-Ledger-Project-.*\.pdf$/);
    checkPdf(fs.readFileSync(await pdf.path()));
  }
  assert.equal(await page.evaluate(()=>printCalls),0);
  await page.locator('.ir-actions [data-act=doPrint]').click();
  assert.equal(await page.evaluate(()=>printCalls),1);
  await page.emulateMedia({media:'print'});assert(!await save.isVisible());assert(await preview.isVisible());
  await page.emulateMedia({media:'screen'});
  const href=await save.getAttribute('href');
  await page.locator('.ir-actions [data-act=navBack]').click();await preview.waitFor({state:'detached'});
  assert(await page.evaluate(async url=>U.view==='report'&&U.exportPid==='a'&&await fetch(url).then(()=>false,()=>true),href));
  if(width===390){
    await page.evaluate(()=>{
      window.shared=[];
      Object.defineProperty(navigator,'canShare',{value:()=>true});
      Object.defineProperty(navigator,'share',{value:async({files:[file]})=>{
        shared.push([file.name,file.type,file.size,navigator.userActivation.isActive]);
        if(shared.length===1)throw new DOMException('cancel','AbortError');
        if(shared.length===2)throw new Error('unavailable');
      }});
      const original=HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob=function(cb){HTMLCanvasElement.prototype.toBlob=original;cb(null);};
      U.exportPid='';go('print');
    });
    const retry=page.locator('.ir-retry'),direct=page.locator('.ir-direct');
    await retry.waitFor();assert.equal(await save.getAttribute('href'),null);
    await retry.click();await ready.waitFor();assert(await direct.isVisible());
    assert.equal(await preview.locator('article').count(),2);
    await save.click();assert.match(await page.locator('#ir-feedback').innerText(),/ยกเลิก/);
    await save.click();assert.match(await page.locator('#ir-feedback').innerText(),/แชร์ไม่ได้/);
    const download=page.waitForEvent('download');await direct.click();
    const pdf=await download;checkPdf(fs.readFileSync(await pdf.path()));
    await save.click();
    const attempts=await page.evaluate(()=>shared);
    assert.equal(attempts.length,3);assert(attempts.every(([name,type,size,active])=>name.startsWith('AREA-Ledger-All-')&&type==='application/pdf'&&size>1000&&active));
  }
  assert(await page.evaluate(()=>JSON.stringify(S)===ledgerBeforePdf));
  console.log('PASS income report PDF, scope, amounts, mobile and print',width);
};
