// Synthetic ledgers. Never load, approve, post or upload customer data.
const assert=require('node:assert/strict'),path=require('node:path');
module.exports=async function companyOperations(page,width,out){
  await page.reload();
  const act=(name,value)=>page.locator('[data-act="'+name+'"]'+(value!==undefined?'[data-v="'+value+'"]':'')).first();
  const click=(name,value)=>act(name,value).click({timeout:6000});
  const shot=async name=>{if(out){await page.waitForTimeout(220);await page.screenshot({path:path.join(out,'ops-'+name+'-'+width+'.png')});}};
  await page.evaluate(()=>{
    S=emptyState();U.view='home';U.sheet=null;U.navStack=[];U.draft=null;U.homePid='p';U.activeWorkOnly=true;S.role='owner';S.ui.wallpaper=false;
    S.business.legalName='บริษัท โครงการตัวอย่าง จำกัด';
    S.projects=[
      {id:'p',name:'อาคารสำนักงาน',contract:6000000,status:'active',endDate:addDays(7)},
      {id:'q',name:'งานทางระบายน้ำ',contract:4000000,status:'delivered',endDate:addDays(-10)}
    ];
    S.boq=[{id:'m',pid:'p',qty:10,unitPrice:20000,name:'วัสดุ'}];
    const line={description:'งวด 1',qty:1,unitPrice:3200000,unit:'งาน'};
    const bill={id:'b',pid:'p',no:'BL-001',customer:'ลูกค้าตัวอย่าง',date:addDays(-9),dueDate:addDays(-2),items:[line]};
    S.bills=[bill,{...bill,id:'b2',no:'BL-002',customer:'รอตรวจเอกสาร',items:[{...line,unitPrice:100}]}];
    function tx(id,type,pid,amount,due,partner,extra){
      return {id,type,pid,amount,due,partner,date:addDays(-12),paid:false,cat:type==='in'?'รับเงินค่างวดงาน':'ค่าของ',...extra};
    }
    S.tx=[
      tx('t1','in','p',3200000,'','ลูกค้าตัวอย่าง',{billId:'b',payments:[{id:'pay1',date:addDays(-3),amount:1000000}]}),
      tx('t2','out','q',240000.25,today(),'ผู้รับเหมาหลัก',{payments:[{id:'pay2',date:today(),amount:40000}]}),
      tx('t3','out','',9.75,addDays(-8),'สำนักงาน',{organizationExpense:true}),
      tx('t4','in','q',500000,addDays(30),'ลูกค้างานระบายน้ำ'),
      tx('t5','out','p',8000,addDays(7),'ร้านวัสดุ',{boqId:'m'}),
      tx('t6','in','q',999,'','ยังไม่ระบุวัน'),
      tx('t7','out','q',1,addDays(8),'ค่าใช้จ่ายอื่น'),
      tx('t8','in','p',3900,addDays(-1),'ชำระครบ',{paid:true})
    ];
    S.guarantees=[{id:'g',pid:'q',type:'ประกันผลงาน',method:'เงินสด/โอน',amount:150000,dueDate:today()}];
    S.documentDrafts=[{id:'d',status:'pending',kind:'bill',pid:'p',fields:{dcust:'คู่ค้าทดสอบ',ddesc0:'วัสดุ'}}];
    S.rentalItems=[{id:'r1',code:'M-01',group:'นั่งร้าน',name:'นั่งร้าน',unit:'ชุด',qty:4,rate:2000,repaired:0}];
    S.rentals=[{id:'r',no:'R-00001',start:addDays(-2),sent:addDays(-2),due:today(),deposit:100000,delivery:30000,customer:'ผู้เช่าทดสอบ',lines:[{id:'r1',qty:2,rate:2000}],returns:[],payments:[],cancel:false}];
    render();window.opsBaseline=JSON.stringify(S);
  });
  await shot('home');await click('opsOpen');
  await page.locator('#opsResults').waitFor({timeout:4000});
  await shot('today');
  const fit=async()=>assert.deepEqual(await page.evaluate(()=>{
    const broken=Array.from(document.querySelectorAll('.ops-desk,.ops-line,.ops-money b,.ops-main strong,.ops-groups button,.ops-top,.ops-period button')).filter(e=>e.scrollWidth>e.clientWidth+2);
    if(document.documentElement.scrollWidth>innerWidth+1)broken.push(document.body);
    return broken.map(e=>e.className);
  }),[], 'overflow at '+width);
  await fit();
  assert.deepEqual(await page.evaluate(()=>{
    const m=opsModel(),view=period=>opsSlice(m,{kind:'all',period,query:'',page:0});
    return [view('now').sum,view('week').sum,view('month').sum,view('missing').sum,view('all').sum,view('now').tally,m.late,view('now').items.map(x=>x.id)];
  }),[{in:220000000,out:20001000},{in:220000000,out:20801000},{in:270000000,out:20801100},
    {in:99900,out:0},{in:270099900,out:20801100},{all:7,in:1,out:2,rent:1,docs:2,site:1},2,['t3','t1','t2','r','q','b2','d']]);
  if(width!==390&&width!==320)return;
  assert.deepEqual(await page.evaluate(()=>{
    const original=S.tx,extra=(amount,detail)=>({...original[0],billId:'b2',amount,payments:[],...detail});
    function issue(...entries){
      S.tx=original.concat(entries);
      return opsModel().rows.find(x=>x.id==='b2')?.context||'';
    }
    try{
      return [issue(extra(50),extra(50,{id:'t10'})).includes('หลายรายการ'),
        issue(extra(110,{paid:true})).includes('รับเกิน'),
        issue(extra(100,{payments:[{id:'p',amount:110,date:today()}]})).includes('รับเกิน'),
        issue(extra(100,{paid:true})),issue(extra(100))];
    }finally{S.tx=original;}
  }),[true,true,true,'','']);
  await page.evaluate(()=>{opsView.day=addDays(-1);opsView.rows=[];});
  await page.fill('#opsSearch','ระดับบริษัท');
  assert.equal(await page.locator('.ops-line').count(),1);
  assert.equal(await page.evaluate(()=>opsOptions().query),'ระดับบริษัท');
  await page.fill('#opsSearch','');
  await page.evaluate(()=>{opsView.day=addDays(-1);});
  await click('opsPeriod','week');
  assert.equal(await page.evaluate(()=>opsOptions().period),'week');
  await page.evaluate(()=>{opsView.day=addDays(-1);window.dispatchEvent(new Event('pageshow'));});
  assert.equal(await page.evaluate(()=>opsView.day===today()),true);
  const filter=(kind)=>click('opsKind',kind);
  await filter('out');assert.equal(await page.locator('.ops-line').count(),3);
  await page.fill('#opsSearch','ร้านวัสดุ');assert.equal(await page.locator('.ops-line').count(),1);
  await page.locator('.ops-line').click();assert.equal(await page.evaluate(()=>U.sheet.id),'t5');await click('closeSheet');
  assert.equal(await page.inputValue('#opsSearch'),'ร้านวัสดุ');
  await click('opsPeriod','late');assert.equal(await page.locator('.ops-line').count(),2);
  await click('opsPeriod','missing');assert.equal(await page.locator('.ops-line').count(),1);
  await click('opsPeriod','now');await filter('rent');await page.locator('.ops-line').click();
  assert.deepEqual(await page.evaluate(()=>[U.sheet.kind,U.sheet.id]),['rentals','r']);await click('closeSheet');
  await filter('docs');await page.locator('.ops-line[data-id=d]').click();
  assert.equal(await page.evaluate(()=>U.sheet.draftId),'d');await click('closeSheet');
  await filter('in');await page.fill('#opsSearch','BL-001');assert.equal(await page.locator('.ops-line').count(),1);
  await click('opsPdf');await page.waitForFunction(()=>document.querySelector('[data-act=opsPdf]')?.opsFile?.size>3000,null,{timeout:9000});
  await page.fill('#opsSearch','BL-002');assert.equal(await page.locator('.ops-line').count(),0);await click('opsReset');
  assert.equal(await page.evaluate(()=>window.opsBaseline===JSON.stringify(S)),true);
  const checked=await page.evaluate(()=>{
    const orig=JSON.stringify(S),old=stats('p'),ref=boqActual('m');
    let indexed,dupe,after,oldMatch;
    try{
      renderAlerts={};indexed=boqActual('m');oldMatch=JSON.stringify(stats('p'))===JSON.stringify(old);
      S.boq.push({...S.boq[0],pid:'q'});renderAlerts={};dupe=boqActual('m');S.boq.pop();
      S.tx[4].amount+=100;renderAlerts={};after=boqActual('m');S.tx[4].amount-=100;
    }finally{renderAlerts=null;}
    return [ref,indexed,oldMatch,dupe,after,orig===JSON.stringify(S)];
  });
  assert.deepEqual(checked,[8000,8000,true,0,8100,true]);
  await page.evaluate(()=>{
    for(let i=0;i<60;i++)S.tx.push({...S.tx[2],id:'X'+i,amount:1000000.25});
    U.opsFilters=null;render();
  });
  assert.equal(await page.locator('.ops-line').count(),16);await fit();await shot('large');
  await click('opsPage','1');assert.equal(await page.evaluate(()=>opsOptions().page),1);
  await page.fill('#opsSearch','ผู้เช่า');assert.equal(await page.locator('.ops-line').count(),1);
  await page.evaluate(()=>{S.role='foreman';U.view='opsDesk';render();});
  assert.deepEqual(await page.evaluate(()=>[opsModel(),U.view,!!document.querySelector('.ops-desk, [data-act=opsOpen]')]),[null,'home',false]);
  console.log('PASS company operations 10M, due amounts, documents, rentals, filters, PDF, render indexes and permissions',width);
};
