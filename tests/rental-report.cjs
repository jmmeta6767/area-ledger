// Synthetic-only: actual rental model, reporting, exports and owner action boundary.
const assert=require('node:assert/strict'),{appContext}=require('./helpers/reliability-context.cjs');
const {c,nodes,writes}=appContext();
const clone=x=>JSON.parse(JSON.stringify(x)),day='2027-02-04';
const item=(id,group,unit,qty,rate)=>({id,code:id,name:id,group,unit,qty,rate,repaired:0});
const order=(id,no,fields)=>({id,no,customer:'ลูกค้าทดสอบ',site:'ไซต์ทดสอบ',start:'2027-01-30',due:'2027-02-04',sent:'',cancel:false,deposit:0,delivery:0,lines:[],returns:[],payments:[],...fields});
const line=(id,qty,rate)=>({id,qty,rate});
const fixture={
  rentalItems:[item('board','ไม้แบบพลาสติก','แผ่น',5,1025),item('gen','เครื่องมือช่าง','เครื่อง',1,70000)],
  rentals:[
    order('a','R-00001',{sent:'2027-01-30',deposit:3000,delivery:5000,lines:[line('board',3,1025)],
      returns:[{date:'2027-01-31',charge:0,lines:[{id:'board',good:1,damage:0,lost:0}]},{date:'2027-02-02',charge:2000,lines:[{id:'board',good:1,damage:1,lost:0}]}],
      payments:[{date:'2027-01-31',kind:'paid',cents:4000},{date:'2027-02-02',kind:'paid',cents:8000},{date:'2027-02-02',kind:'applied',cents:2000},{date:'2027-02-02',kind:'refunded',cents:1000}]}),
    order('b','R-00002',{cancel:true,deposit:1200,lines:[line('board',1,1025)],payments:[{date:'2027-02-01',kind:'refunded',cents:1200}]}),
    order('c','R-00003',{start:'2027-02-04',due:'2027-02-08',deposit:500,lines:[line('board',2,1025)]}),
    order('d','R-00004',{sent:'2027-01-31',due:'2027-02-01',lines:[line('gen',1,70000)]})
  ]
};
const fields=x=>[x.fee,x.delivery,x.extra,x.charged,x.paid,x.depositReceived,x.applied,x.refunded];
const test=(name,fn)=>{fn();console.log('PASS',name);};
const dates=(start,end)=>{let a=[];for(let d=Date.parse(start);d<=Date.parse(end);d+=86400000)a.push(new Date(d).toISOString().slice(0,10));return a;};
(async()=>{
  const pristine=JSON.stringify(fixture),m=c.rentModel(fixture,day);
  test('cross-month partial returns inclusive through actual return date',()=>{
    const jan=c.rentPeriodReport(m,'2027-01',day),feb=c.rentPeriodReport(m,'2027-02',day);
    assert.deepEqual(fields(jan.totals),[76150,5000,0,81150,4000,0,0,0]);
    assert.deepEqual(fields(feb.totals),[284100,0,2000,286100,8000,0,2000,2200]);
    assert.equal(jan.rows.length,2);assert.equal(feb.rows.length,3);
    assert.equal(jan.rows.some(r=>r.id==='c'),false);assert.equal(feb.rows.some(r=>r.id==='c'),false);
    assert.equal(jan.totals.charged+feb.totals.charged,Array.from(m.orders.values()).filter(x=>x.order.sent).reduce((n,x)=>n+x.amount,0));
    assert.equal(m.due,353250);assert.equal(m.deposit,500);
    assert.equal(JSON.stringify(fixture),pristine);
  });
  test('stock totals separate different units and current work follows actual dispatch',()=>{
    const g=clone(c.rentStockGroups(m));
    assert.deepEqual(g.map(x=>[x.group,x.unit,x.qty,x.available,x.booked,x.out,x.damage,x.lost]),[
      ['ไม้แบบพลาสติก','แผ่น',5,2,2,0,1,0],['เครื่องมือช่าง','เครื่อง',1,0,0,1,0,0]]);
    const q=clone(c.rentFollowups(m,day));assert.deepEqual(q.map(x=>[x.id,x.kind,x.days]),[['d','รับคืน',-3],['a','เคลียร์ยอด',null],['c','ส่งของ',0]]);
    const multiple=c.rentModel({rentalItems:[...fixture.rentalItems,item('cart','เครื่องมือช่าง','ชุด',3,1000)],rentals:[]},day);
    assert.equal(c.rentStockGroups(multiple).length,3);
  });
  test('dated deposit receipts are separate, legacy dates are unknown, and refund cannot predate receipt',()=>{
    const legacy=c.rentPeriodReport(m,'2027-02',day);
    assert.equal(legacy.undatedDeposit,4700);assert.equal(legacy.undatedDepositCount,3);assert.equal(legacy.totals.depositReceived,0);
    const dated=clone(fixture);dated.rentals[0].depositDate='2027-01-30';dated.rentals[1].depositDate='2027-01-31';dated.rentals[2].depositDate=day;
    const dm=c.rentModel(dated,day),jan=c.rentPeriodReport(dm,'2027-01',day),feb=c.rentPeriodReport(dm,'2027-02',day);
    assert.equal(jan.totals.depositReceived,4200);assert.equal(feb.totals.depositReceived,500);assert.equal(feb.undatedDepositCount,0);
    assert.equal(feb.rows.find(x=>x.id==='c').charged,0);assert.equal(feb.rows.find(x=>x.id==='c').depositReceived,500);
    for(const invalid of ['2027-02-05','2027-02-02','']){
      const bad=clone(dated);bad.rentals[1].depositDate=invalid;assert.throws(()=>c.rentModel(bad,day));
    }
  });
  test('month end, leap year and no future reports',()=>{
    assert.equal(c.rentPeriodBounds('2024-02','2024-03-01').last,'2024-02-29');
    assert.equal(c.rentPeriodBounds('2026-12','2027-01-01').last,'2026-12-31');
    assert.equal(c.rentPeriodBounds('2027-02',day).last,day);
    for(const invalid of ['2027-03','2027-00','2027-2','bad'])assert.throws(()=>c.rentPeriodBounds(invalid,day));
    assert.deepEqual(fields(c.rentPeriodReport(m,'2026-12',day).totals),[0,0,0,0,0,0,0,0]);
  });
  // Independent daily-unit count. Test multiple month/year transitions and rates.
  let seed=123456789;const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  test('240 randomized contracts reconcile exact satang against daily recomputation',()=>{
    const horizon=dates('2026-12-20','2027-03-10'),asOf=horizon.at(-1);
    for(let i=0;i<240;i++){
      const qty=1+rand(20),rate=1+rand(85000),sentAt=rand(horizon.length-1),sent=horizon[sentAt],
        returnedQty=rand(qty+1),returnDate=horizon[sentAt+rand(horizon.length-sentAt)],
        lost=rand(returnedQty+1),delivery=rand(10000),extra=returnedQty?rand(10000):0;
      const record=order('x','R-00001',{start:sent,sent,due:asOf,lines:[line('stock',qty,rate)],delivery,
        returns:returnedQty?[{date:returnDate,charge:extra,lines:[{id:'stock',good:returnedQty-lost,damage:0,lost}]}]:[]});
      const state={rentalItems:[item('stock','นั่งร้าน','ชุด',qty,rate)],rentals:[record]},model=c.rentModel(state,asOf);
      const expected={};
      for(const d of dates(sent,asOf)){const month=d.slice(0,7);expected[month]=(expected[month]||0)+(d<=returnDate?qty:qty-returnedQty)*rate;}
      let sum=0;
      for(const month of ['2026-12','2027-01','2027-02','2027-03']){
        const t=c.rentPeriodReport(model,month,asOf).totals;
        assert.equal(t.fee,expected[month]||0);assert.equal(t.delivery,month===sent.slice(0,7)?delivery:0);
        assert.equal(t.extra,month===returnDate.slice(0,7)?extra:0);sum+=t.charged;
      }
      assert.equal(sum,model.orders.get('x').amount);
    }
  });
  c.S=c.emptyState();Object.assign(c.S,clone(fixture));c.S.role='owner';c.S.business.legalName='กิจการทดสอบ';c.U.draft=null;c.today=()=>day;
  c.Blob=Blob;c.TextEncoder=TextEncoder;
  const before=JSON.stringify(c.S),saved=[];
  c.saveFile=async(name,blob)=>{saved.push({name,blob});return true;};
  const act=async(a,v='')=>await c.directAction({isConnected:true,getAttribute(k){return k==='data-act'?a:k==='data-v'?v:'';}});
  await act('rentReport');assert.equal(c.U.sheet.page,'report');
  const initial=c.rentPanel(c.U.sheet);
  assert.match(initial,/รายงานค่าเช่ารายเดือน/);assert.match(initial,/ไม่ใช่กำไรสุทธิหรือรายงานภาษี/);
  assert.match(initial,/ค้างรับปัจจุบัน/);assert.match(initial,/มัดจำรับครั้งแรก/);
  await act('rentMonthShift','-1');assert.equal(c.U.rentReportMonth,'2027-01');
  nodes.rentPeriod={value:'2027-03'};await act('rentMonthApply');assert.equal(c.U.rentReportMonth,'2027-01');
  nodes.rentPeriod={value:'2027-02'};await act('rentMonthApply');assert.equal(c.U.rentReportMonth,'2027-02');
  await act('rentReportExcel');assert.equal(saved.length,1);assert.equal(saved[0].name,'AREA-Rental-2027-02.xlsx');
  const zip=Buffer.from(await saved[0].blob.arrayBuffer());assert.equal(zip.subarray(0,4).toString('hex'),'504b0304');
  // ZIP writer stores uncompressed data: inspect the actual worksheet content.
  const xml=new Map();let off=0;
  while(zip.readUInt32LE(off)===0x04034b50){
    const n=zip.readUInt16LE(off+26),extra=zip.readUInt16LE(off+28),size=zip.readUInt32LE(off+18),name=zip.subarray(off+30,off+30+n).toString(),start=off+30+n+extra;
    xml.set(name,zip.subarray(start,start+size).toString());off=start+size;
  }
  for(let n=1;n<=4;n++)assert(xml.has('xl/worksheets/sheet'+n+'.xml'));
  assert.match(xml.get('xl/worksheets/sheet1.xml'),/2861/);
  assert.match(xml.get('xl/worksheets/sheet1.xml'),/พื้นที่|กิจการทดสอบ/);
  assert.match(xml.get('xl/worksheets/sheet2.xml'),/R-00004/);assert(!xml.get('xl/worksheets/sheet2.xml').includes('R-00003'));
  assert.match(xml.get('xl/worksheets/sheet3.xml'),/คืนมัดจำ/);
  assert.match(xml.get('xl/worksheets/sheet4.xml'),/เครื่องมือช่าง/);
  assert.equal(JSON.stringify(c.S),before);assert.equal(writes.length,0);
  // Owner-only actions stay closed to foremen, even if a stale report sheet remains.
  c.S.role='foreman';await act('rentReportExcel');assert.equal(saved.length,1);
  console.log('PASS actual report actions, month filtering, owner permission, Excel content and zero writes');
  // New booking explicitly records the actual deposit date; no date is inferred for legacy records.
  c.S.role='owner';c.S.rentalItems=[item('stock','นั่งร้าน','ชุด',3,1000)];c.S.rentals=[];c.persist=async()=>true;
  await act('rentNew');
  for(const [k,value] of Object.entries({rentCustomer:'ทดสอบรับมัดจำ',rentStart:day,rentDue:day,rentTakestock:'1',rentDeposit:'20',rentDelivery:'0',rentDepositDate:''}))nodes[k]={value};
  await act('rentReserve');assert.equal(c.S.rentals.length,0);
  nodes.rentDepositDate={value:'2027-02-03'};
  await act('rentReserve');assert.equal(c.S.rentals[0].depositDate,'2027-02-03');assert.equal(c.S.rentals[0].deposit,2000);
  const restore=c.restoreParse(c.backupJson());assert.equal(restore.ok,true);assert.equal(restore.state.rentals[0].depositDate,'2027-02-03');
  console.log('PASS explicit deposit date validation and backup round-trip');
  console.log('PASS 7 rental-report groups (240 randomized contracts)');
})().catch(e=>{console.error(e);process.exitCode=1});
