// Entirely synthetic, isolated page. Never use an owner's ledger or transmit a file.
const assert=require('node:assert/strict');
module.exports=async function purchaseReview(page,width){
  if(width!==390&&width!==320)return;
  await page.reload();
  await page.evaluate(()=>{
    S=emptyState();S.role='owner';S.ui.wallpaper=false;
    S.business={legalName:'กิจการจำลอง',taxId:'0000000000001',address:'ที่อยู่ทดสอบ',branch:'สำนักงานใหญ่',vatRegistered:false};
    S.projects=[{id:'p',name:'ทดสอบงานก่อสร้าง',status:'active'}];
    U.view='docs';U.sheet=null;U.docProjectPid='p';U.navStack=[];render();
    window.written=0;window.toasts=[];toast=x=>toasts.push(x);
    persist=async()=>{written++;return !window.failPosting;};
  });
  const click=async a=>page.locator('[data-act="'+a+'"]:visible').first().click({timeout:4000});
  const field=(name,v)=>page.locator('#'+name).fill(String(v));
  const active=async expected=>assert.equal(await page.evaluate(()=>U.sheet&&U.sheet.kind),expected,await page.evaluate(()=>toasts.at(-1)));
  const home=()=>page.evaluate(()=>{U.view='docs';U.sheet=null;U.docProjectPid='p';render();scrollTo(0,0);});
  const fit=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('.book-panel,.book-queue,.book-actions')].every(x=>x.scrollWidth<=x.clientWidth+1)));
  await fit();
  await click('newOrder');await field('dcust','ผู้ขายตัวอย่าง');await field('ddesc0','วัสดุตัวอย่าง');await field('dqty0',10);await field('dprice0',5000);
  await click('bookDraftReview');await active(null);
  assert.deepEqual(await page.evaluate(()=>[S.documentDrafts[0].status,S.tx.length,docCollection('order').length]),['pending',0,0]);
  await page.locator('.book-queue details summary').first().click();await click('bookDraftOpen');
  assert.equal(await page.locator('#dqty0').inputValue(),'10');
  await field('dprice0',5001);await click('saveBizDoc');await active('bizdoc');
  await field('dprice0',5000);await click('saveBizDoc');await active(null);
  assert.deepEqual(await page.evaluate(()=>[S.documentDrafts[0].status,S.tx.length,docCollection('order').length]),['issued',0,1]);
  if(width===390){
    await page.evaluate(()=>{
      window.sent=[];
      Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});
      Object.defineProperty(navigator,'share',{configurable:true,value:async x=>sent.push([x.files[0].type,navigator.userActivation.isActive])});
    });
    await click('bookShare');
    await page.waitForFunction(()=>document.querySelector('[data-act=bookShare]').textContent.includes('เลือกแอป'),null,{timeout:4000});
    assert.equal(await page.evaluate(()=>sent.length),0);
    await click('bookShare');assert.deepEqual(await page.evaluate(()=>sent),[['application/pdf',true]]);
  }
  await click('bookCopy');await active('bizdoc');
  assert(await page.evaluate(()=>bookValue('dcust')==='ผู้ขายตัวอย่าง'&&bookValue('dno')!==S.purchaseOrders[0].no));
  await click('closeSheet');
  for(const [ref,count] of [['A-1',4],['A-2',6]]){
    await home();await click('newGoods');await click('receiveOrder');
    await field('receivedBy','ทดสอบ');await field('supplierRef',ref);await field('receivedQty0',count);
    await click('issueLinked');await active(null);
  }
  assert.equal(await page.evaluate(()=>S.tx.length),0);
  await click('bookPurchase');await active('bookPurchase');await fit();
  await page.locator('[data-invoice-gr]:enabled').first().check();
  await field('vendorNo','INV-123');await field('vendorTotal','50000.01');await page.locator('#vendorConfirm').check();
  await click('bookPost');assert.equal(await page.evaluate(()=>S.tx.length),0);
  await field('vendorTotal',50000);await page.evaluate(()=>{window.original=JSON.stringify(S);window.failPosting=true;});
  await click('bookPost');await active('bookPurchase');
  assert(await page.evaluate(()=>JSON.stringify(S)===original&&!U.saveLock&&bookValue('vendorNo')==='INV-123'));
  await page.evaluate(()=>{window.failPosting=false;const b=document.querySelector('[data-act=bookPost]');b.click();b.click();});
  await active('tx');
  assert.deepEqual(await page.evaluate(()=>[S.tx.length,txOutstandingNet(S.tx[0]),S.goodsReceipts.every(g=>g.postedTxId===S.tx[0].id),stateHealth(S).issues]),[1,50000,true,[]]);
  if(width===320){console.log('PASS narrow purchase workflow, draft approval, rollback and one posting');return;}
  await click('apPayOpen');await field('apPayAmount','30000');await click('apPaySave');await active('tx');
  assert.deepEqual(await page.evaluate(()=>[S.tx.length,txOutstandingNet(S.tx[0]),txPaidNet(S.tx[0]),trialBalance('','p').rows.find(x=>x.code==='5000').debit,trialBalance('','p').rows.find(x=>x.code==='2000').balance,trialBalance('','p').ok]),[1,20000,30000,50000,-20000,true]);
  assert(await page.evaluate(()=>{
    const ok=restoreHealth(restoreParse(backupJson()).state).ok;
    const corrupt=fn=>{const s=JSON.parse(JSON.stringify(S));fn(s);return !stateHealth(s).ok;};
    return ok&&corrupt(s=>s.goodsReceipts.pop())&&corrupt(s=>s.tx[0].amount+=.01)&&corrupt(s=>s.tx[0].payments[0].amount=50000.01)&&corrupt(s=>s.tx=[]);
  }));
  await click('apPayOpen');await field('apPayAmount','20000.01');await click('apPaySave');await active('apPay');
  await field('apPayAmount',20000);await click('apPaySave');await active('tx');
  assert(await page.evaluate(()=>S.tx.length===1&&trialBalance('','p').rows.find(x=>x.code==='2000').balance===0&&stateHealth(S).ok));
  await page.evaluate(()=>{
    S.tx.push({id:'withheld',type:'out',pid:'p',date:today(),paid:true,pay:'transfer',wht:true,whtRate:3,cat:'ค่าแรง',amount:1000,partner:'คู่ค้าทดสอบ'});
  });
  await home();await click('proofList');await click('proofOpen');await fit();
  await field('proofNo','W-01');await field('proofTaxId','0000000000002');await field('proofAddress','ที่อยู่จำลอง');await field('proofIncome','จ้างทำของ');
  await page.selectOption('#proofForm','53');await page.selectOption('#proofCondition','1');
  await field('proofTax',29.99);await click('proofSave');assert.equal(await page.evaluate(()=>S.withholdingDrafts?.length||0),0);
  await field('proofTax',30);await click('proofSave');
  assert.deepEqual(await page.evaluate(()=>[S.withholdingDrafts?.length,proofWorkbook(proofPeriod()).map(s=>s.rows.length),restoreHealth(restoreParse(backupJson()).state).ok]),[1,[2,3],true]);
  await page.evaluate(()=>{window.files=[];saveFile=(name,blob)=>files.push({name,size:blob.size});});
  await click('proofPdf');await page.waitForFunction(()=>files.length===1,null,{timeout:5000});
  await page.locator('.book-panel [data-act=proofList]').click();await click('proofExcel');
  assert(await page.evaluate(()=>files.length===2&&files[0].name.endsWith('.pdf')&&files[1].name.endsWith('.xlsx')&&files.every(f=>f.size>1000)));
  assert(await page.evaluate(()=>{
    const copy=()=>JSON.parse(JSON.stringify(S));
    const badRate=copy();badRate.withholdingDrafts[0].rate=88;
    const half=copy();half.tx[1].amount=31.5;Object.assign(half.withholdingDrafts[0],{base:3150,tax:95,cash:3055});
    const legacyNet=JSON.parse(JSON.stringify(half));
    legacyNet.tx[1].payments=[{id:'payment',date:today(),pay:'cash',amount:30.56}];
    Object.assign(legacyNet.withholdingDrafts[0],{payment:'payment',tax:94,cash:3056,roundingDifference:-1});
    if(restoreHealth(legacyNet).ok)return false;
    legacyNet.withholdingDrafts[0].roundingChecked=true;
    if(!restoreHealth(legacyNet).ok||txOutstandingNet(legacyNet.tx[1])!==0)return false;
    const split=copy();Object.assign(split.tx[1],{date:'2026-01-01',amount:100,payments:[{id:'a',amount:48.5,date:'2026-01-02',pay:'cash'},{id:'b',amount:48.5,date:'2026-02-01',pay:'transfer'}]});
    split.withholdingDrafts=split.tx[1].payments.map(p=>({...S.withholdingDrafts[0],id:p.id,no:p.id,date:p.date,payment:p.id,cash:4850,base:5000,tax:150}));
    const valid=restoreHealth(split).ok&&restoreHealth(half).ok&&!restoreHealth(badRate).ok;
    Object.assign(split.withholdingDrafts[0],{base:4851,tax:1});
    Object.assign(split.withholdingDrafts[1],{base:5149,tax:299});
    const invalid=!restoreHealth(split).ok;
    split.withholdingDrafts=[];split.tx[1].payments.forEach(x=>delete x.id);
    const old=copy();old.goodsReceipts[0].supplierRef='A B';old.goodsReceipts[1].supplierRef='AB';
    old.tx.shift();old.goodsReceipts.forEach(x=>delete x.postedTxId);
    return valid&&invalid&&restoreHealth(split).ok&&paidExpenses(split).every(e=>e.legacy)&&restoreHealth(old).ok;
  }));
  await home();await click('newOrder');
  await page.locator('.book-catalog summary').click();
  await page.selectOption('#bookPartner','0');await page.selectOption('#bookItem','0');
  assert(await page.evaluate(()=>bookValue('dcust')==='ผู้ขายตัวอย่าง'&&bookValue('ddesc0')==='วัสดุตัวอย่าง'&&bookValue('dprice0')==='5000'));
  await click('saveBizDoc');await active(null);await click('receiveOrder');await field('receivedBy','ตรวจรับ');await field('supplierRef','D-003');await field('receivedQty0',1);await click('issueLinked');
  await click('bookPurchase');await field('vendorNo',' inv-１２３ ');await field('vendorTotal',5000);await page.locator('#vendorConfirm').check();await click('bookPost');
  await active('bookPurchase');assert.match(await page.locator('#bookNotice').innerText(),/ตั้งเจ้าหนี้แล้ว/);
  await page.evaluate(()=>S.tx.push({id:'manual',type:'out',pid:'p',date:today(),amount:5000,cat:'ค่าของ',partner:'ผู้ขายตัวอย่าง',paid:true,pay:'cash'}));
  await click('closeSheet');await click('bookPurchase');await field('vendorNo','INV-124');await field('vendorTotal',5000);
  await page.locator('#vendorConfirm').check();await click('bookPost');await active('bookPurchase');
  await page.selectOption('#vendorLink','manual');await page.locator('#vendorConfirm').check();await click('bookPost');await active('tx');
  assert(await page.evaluate(()=>S.tx.length===3&&S.goodsReceipts.at(-1).postedTxId==='manual'&&restoreHealth(restoreParse(backupJson()).state).ok));
  await home();await click('newBill');
  await field('dcust','ลูกค้า');await field('ddesc0','งาน');await field('dprice0',1);
  await page.evaluate(()=>{S.role='foreman';window.beforeRole=JSON.stringify(S);});await click('bookDraftSave');
  assert(await page.evaluate(()=>JSON.stringify(S)===beforeRole));
  console.log('PASS invoice matching, AP instalments, trial balance, backup tamper, owner scope, WHT review and offline exports');
};
