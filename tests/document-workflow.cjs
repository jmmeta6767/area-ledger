// Isolated Thai document flow. Use a fresh ledger, never submit documents externally.
const assert=require('node:assert/strict');
module.exports=async function(page,width){
  await page.reload();
  await page.evaluate(()=>{
    S=emptyState();S.role='owner';S.ui.wallpaper=false;
    S.business={legalName:'กิจการตัวอย่าง',address:'ที่อยู่จำลอง',taxId:'0000000000001',branch:'สำนักงานใหญ่',vatRegistered:false};
    U.view='docs';U.sheet=null;U.docProjectPid='';U.navStack=[];render();
    window.docCode=0;
    persist=async()=>{docCode++;return !window.failDoc;};
    window.docMessages=[];toast=s=>docMessages.push(s);
  });
  const click=async selector=>page.locator(selector).first().click();
  const act=a=>click('[data-act="'+a+'"]');
  const home=()=>page.evaluate(()=>{U.sheet=null;U.view='docs';render();scrollTo(0,0);});
  const fill=(id,v)=>page.locator('#'+id).fill(String(v));
  const draft=async(a,qty,price)=>{
    await act(a);await fill('dcust','คู่ค้าทดสอบ');await fill('ddesc0','สินค้า ก');
    await fill('dqty0',qty);await fill('dprice0',price);
  };
  const save=async()=>{
    await act('saveBizDoc');
    assert.equal(await page.evaluate(()=>U.view),'quoteprint',await page.evaluate(()=>docMessages.at(-1)));
  };
  const grid=page.locator('.ledger-doc-tiles');
  assert.equal(await grid.locator('button').count(),7);
  assert(await grid.evaluate(el=>[...el.querySelectorAll('button')].every(b=>b.clientWidth+1>=b.scrollWidth&&b.getBoundingClientRect().height>=44)&&document.documentElement.scrollWidth<=innerWidth+1));
  if(width!==390)return;
  await draft('newBill',2,150.75);await save();
  assert.deepEqual(await page.evaluate(()=>[S.bills.length,S.tx.length,billPaymentSummary(S.bills[0]).remain]),[1,1,301.5]);
  await home();await act('newInvoice');await act('invoiceReview');await act('issueLinked');
  assert.deepEqual(await page.evaluate(()=>[docCollection('invoice').length,S.tx.length,S.salesInvoices[0].sourceId===S.bills[0].id]),[1,1,true]);
  assert.match(await page.locator('.rd-dochead').innerText(),/ใบแจ้งหนี้/);
  assert(!await page.locator('.rd-tax-flag').count());
  await home();await act('newReceipt');await click('.doc-picker [data-act=billPay]');
  await fill('payAmount','301.51');await act('saveBillPayment');
  assert.equal(await page.evaluate(()=>S.receipts.length),0);
  await fill('payAmount','100.10');await act('saveBillPayment');
  assert.deepEqual(await page.evaluate(()=>[S.tx.length,S.receipts.length,billPaymentSummary(S.bills[0]).remain]),[1,1,201.4]);
  assert.equal(await page.locator('.rd-paper [data-act=editDoc]').count(),0);
  await home();await draft('newCash',2,20.01);await act('saveBizDoc');
  assert.equal(await page.evaluate(()=>S.tx.length),1);
  await page.locator('#cashReceived').check();
  await page.evaluate(()=>{window.failDoc=true;window.beforeFailure=JSON.stringify(S);});
  await page.evaluate(()=>document.querySelector('[data-act=saveBizDoc]').click());
  await page.waitForFunction(()=>!U.saveLock&&docMessages.at(-1).includes('ยังไม่ได้บันทึก'));
  assert(await page.evaluate(()=>beforeFailure===JSON.stringify(S)&&!!document.querySelector('#cashReceived:checked')));
  await page.evaluate(()=>window.failDoc=false);
  await page.waitForTimeout(1100);await save();
  assert.deepEqual(await page.evaluate(()=>[S.tx.length,S.receipts.length,S.tx[1].amount,txPaidNet(S.tx[1]),S.tx[1].receiptId===S.receipts[1].id]),[2,2,40.02,40.02,true]);
  await page.evaluate(()=>{S.business.vatRegistered=true;S.business.legalName='เปลี่ยนภายหลัง';render();});
  assert(await page.evaluate(()=>docCalc(S.receipts[1]).vat===0&&document.querySelector('.rd-company').innerText.includes('กิจการตัวอย่าง')&&!document.querySelector('.rd-tax-flag')));
  await page.evaluate(()=>{S.business.vatRegistered=false;});
  await home();await draft('newOrder',5,125.25);await save();
  const receive=async(ref,qty)=>{
    await home();await act('newGoods');await act('receiveOrder');await fill('supplierRef',ref);await fill('receivedBy','ผู้ตรวจตัวอย่าง');await fill('receivedQty0',qty);await act('issueLinked');
  };
  await receive('DL-01',6);assert.equal(await page.evaluate(()=>docCollection('goods').length),0);
  await receive('DL-01',2);assert.deepEqual(await page.evaluate(()=>remainingGoods(S.purchaseOrders[0])),[3]);
  await receive('dl-01',1);assert.equal(await page.evaluate(()=>S.goodsReceipts.length),1);
  await receive('DL-02',3);
  assert.deepEqual(await page.evaluate(()=>[remainingGoods(S.purchaseOrders[0])[0],S.goodsReceipts.length,S.tx.length,S.inventoryMovements.length]),[0,2,2,0]);
  await page.emulateMedia({media:'print'});
  assert(await page.evaluate(()=>{
    const paper=document.querySelector('.rd-paper');
    return getComputedStyle(paper).visibility==='visible'&&getComputedStyle(paper).position==='relative'&&
      paper.clientHeight>250&&paper.querySelector('.grand').innerText.includes('375.75')&&
      document.querySelector('.system-document-preview').clientHeight>=paper.clientHeight-1;
  }));
  await page.emulateMedia({media:'screen'});
  const checked=await page.evaluate(()=>{
    const parsed=restoreParse(backupJson());
    return [parsed.ok,parsed.state?.salesInvoices.length,parsed.state?.purchaseOrders.length,parsed.state?.goodsReceipts.length,documentFlowIntegrity('').issues.length];
  });
  assert.deepEqual(checked,[true,1,1,2,0]);
  const validity=await page.evaluate(()=>{
    const parsed=restoreParse(backupJson()),orphan=JSON.parse(JSON.stringify(S)),wrong=JSON.parse(JSON.stringify(S));
    orphan.tx[1].receiptId='unknown';wrong.tx[0].amount+=0.01;
    return [stateHealth(S).ok,restoreHealth(parsed.state).ok,stateHealth(orphan).ok,stateHealth(wrong).ok];
  });
  assert.deepEqual(validity,[true,true,false,false]);
  assert(await page.evaluate(()=>{
    const bad=JSON.parse(JSON.stringify(S));
    bad.goodsReceipts[0].items[0].qty=20;
    const missing=Object.assign({},S,{salesInvoices:[]});
    return !stateHealth(bad).ok&&restoreDiffWarning({},S,missing).includes('เอกสารธุรกิจ')&&
      !documentInputError('receipt',S.receipts[0])&&docCalc(S.receipts[0]).total===100.10;
  }));
  await page.evaluate(()=>{S.projects.push({id:'example',name:'โครงการทดสอบ',status:'active',contract:1200});});
  await home();await act('newQuote');
  await page.locator('#qprojectId').selectOption('example');
  assert.equal(await page.locator('#qproj').inputValue(),'โครงการทดสอบ');
  await fill('qcust','ผู้ซื้อทดสอบ');await fill('qdesc0','งานตัวอย่าง');await fill('qqty0',2);await fill('qprice0',15.75);
  await act('saveQuote');assert.equal(await page.evaluate(()=>S.quotes.length),1);
  await act('convertDoc');assert.equal(await page.evaluate(()=>S.bills.length),2);
  await page.locator('.system-document-toolbar [data-act=billPay]').click();await fill('payAmount','31.50');await act('saveBillPayment');
  assert.deepEqual(await page.evaluate(()=>[S.receipts.length,billPaymentSummary(S.bills[1]).remain,S.receipts.at(-1).items[0].description]),[3,0,'งานตัวอย่าง']);
  assert(await page.evaluate(()=>S.bills[1].pid==='example'&&S.tx[2].pid==='example'&&S.receipts[2].pid==='example'&&restoreHealth(restoreParse(backupJson()).state).ok));
  assert(await page.evaluate(()=>{
    const base=S.bills[1],copy=Object.assign({},base,{issuer:{...base.issuer,vatRegistered:true},whtRate:3});
    const v=docCalc(copy);
    return v.after===31.5&&v.vat===2.21&&v.wht===0.95&&v.total===32.76&&docCalc(base).vat===0&&!!taxDocValidate('receipt',copy);
  }));
  await home();await draft('newBill',1,999);
  assert(await page.evaluate(()=>document.querySelector('#dno').value!==S.bills[0].no));
  await page.evaluate(()=>{S.role='foreman';});await act('saveBizDoc');
  assert.equal(await page.evaluate(()=>S.bills.length),2);
  await page.evaluate(()=>{
    S=emptyState();S.role='owner';S.ui.wallpaper=false;
    S.business={legalName:'กิจการทดสอบ',taxId:'0000000000001',branch:'สำนักงานใหญ่',address:'ที่อยู่จำลอง',vatRegistered:false};
    U.docProjectPid='';U.view='docs';U.sheet=null;render();
  });
  await draft('newBill',1,31.50);await fill('dwht',3);await save();
  assert.deepEqual(await page.evaluate(()=>[docCalc(S.bills[0]).wht,txOutstandingNet(S.tx[0]),whtOf(S.tx[0])]),[0.95,30.55,0.95]);
  await page.evaluate(()=>{S.business.vatRegistered=true;});
  assert(await page.evaluate(()=>stateHealth(S).ok&&restoreHealth(restoreParse(backupJson()).state).ok));
  for(const [vat,rate,instalments,totals] of [[false,3,[1,5,91],[10000,0,300,9700]],[true,0,[10.47,96.53],[10000,700,0,10700]]]){
    await page.evaluate(v=>{S.business.vatRegistered=v;},vat);
    await home();await draft('newBill',1,100);
    await page.locator('.bizdoc-editor details').first().evaluate(el=>el.open=true);
    await fill('daddr','ที่อยู่ลูกค้าจำลอง');await fill('dwht',rate);await save();
    for(const amount of instalments){
      await home();await act('newReceipt');await click('.doc-picker [data-act=billPay]');
      await fill('payAmount',amount);await act('saveBillPayment');
      assert.equal(await page.evaluate(()=>U.view),'quoteprint',await page.evaluate(()=>docMessages.at(-1)));
    }
    assert.deepEqual(await page.evaluate(()=>{
      const bill=S.bills.at(-1),r=S.receipts.filter(x=>x.sourceId===bill.id).map(docCalc);
      return ['after','vat','wht','total'].map(k=>r.reduce((s,x)=>s+Math.round(x[k]*100),0));
    }),totals);
    assert(await page.evaluate(()=>billingReconcile('').mismatch===0&&billPaymentSummary(S.bills.at(-1)).remain===0&&restoreHealth(restoreParse(backupJson()).state).ok));
  }
  assert(await page.evaluate(()=>{
    const change=JSON.parse(JSON.stringify(S)),rc=change.receipts.at(-1);
    rc.portion.base++;
    if(stateHealth(change).ok||restoreHealth(change).ok)return false;
    rc.portion.vat--; // same cash, different tax
    return !stateHealth(change).ok&&stateHealth(S).ok;
  }));
  await page.evaluate(()=>{S.business.vatRegistered=false;});
  await home();await draft('newBill',1,104);await save();
  for(let i=0;i<2;i++){
    await home();await act('newReceipt');await click('.doc-picker [data-act=billPay]');
    await fill('payAmount','52');
    if(i===1)await page.waitForTimeout(800);
    await act('saveBillPayment');
  }
  const repeat=page.locator('#payAgain');
  assert(await repeat.isVisible());
  assert.equal(await page.evaluate(()=>billPaymentSummary(S.bills.at(-1)).remain),52);
  await repeat.check();await fill('payAmount','51');
  assert(!await repeat.isChecked());
  await fill('payAmount','52');await page.waitForTimeout(800);await act('saveBillPayment');
  await repeat.check();
  await page.evaluate(()=>{const btn=document.querySelector('[data-act=saveBillPayment]');btn.click();btn.click();});
  await page.waitForFunction(()=>U.sheet===null);
  assert(await page.evaluate(()=>{
    const b=S.bills.at(-1),r=S.receipts.filter(x=>x.sourceId===b.id);
    return r.length===2&&r[1].confirmedRepeatOf===r[0].id&&r[1].no!==r[0].no&&
      billPaymentSummary(b).remain===0&&stateHealth(S).ok&&restoreHealth(restoreParse(backupJson()).state).ok;
  }));
  console.log('PASS explicit second payment, double-tap guard and printed receipt checks');
  assert(await page.evaluate(()=>!issuerIdReady({taxId:'0000000000000'})&&!!documentInputError('cash',{...S.receipts[0],issuer:{...S.business,address:''}})));
  console.log('PASS cumulative VAT and withholding, half-satang settlement, historical tax settings and reconciliation');
  console.log('PASS seven document actions, invoice reuses AR, partial receipt, cash rollback, issuer snapshot, partial goods, backup and permissions');
};
