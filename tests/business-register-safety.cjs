/* Run with node tests/business-register-safety.cjs. Synthetic-only host and extension regression. */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('gateway/public/index.html','utf8'),scripts=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(x=>x[1]).filter(Boolean),registerCode=fs.readFileSync('gateway/public/assets/business-registers.js','utf8');
scripts.forEach(s=>new vm.Script(s));new vm.Script(registerCode);new vm.Script(fs.readFileSync('gateway/public/sw.js','utf8'));
let code=scripts.join('\n').replace(/\nboot\(\);/,'\n');
const listeners={},elements={},storage=new Map(),session=new Map(),toasts=[],writes=[];
let fail=false;
const node=()=>({style:{setProperty(){}},classList:{add(){},remove(){},toggle(){}},setAttribute(){},getAttribute(){},appendChild(){},focus(){},innerHTML:''});
const c={console,Date,Math,JSON,Number,String,Array,Object,Promise,Set,Map,RegExp,URL,parseFloat,isFinite,isNaN,setTimeout:()=>0,clearTimeout(){},navigator:{},location:{protocol:'https:',origin:'https://ledger.test',hostname:'ledger.test'},history:{pushState(){},replaceState(){}},window:{addEventListener(k,f){(listeners['window:'+k]??=[]).push(f)},scrollTo(){}},document:{addEventListener(k,f){(listeners[k]??=[]).push(f)},getElementById(id){return elements[id]||null},querySelector(){return null},querySelectorAll(){return []},documentElement:node(),body:node(),head:node(),createElement:node},localStorage:{getItem(k){return storage.get(k)||null},setItem(k,v){if(fail&&k==='site-ledger-v1')throw Error('quota');storage.set(k,v)},removeItem(k){storage.delete(k)}},sessionStorage:{getItem(k){return session.get(k)||null},setItem(k,v){session.set(k,v)},removeItem(k){session.delete(k)}}};
vm.createContext(c);vm.runInContext(code,c);c.toast=x=>toasts.push(x);c.render=()=>{};c.go=()=>{};c.idbPut=async(k,v)=>{writes.push([k,v]);return true};c.idbRead=async()=>null;c.idbDelete=async()=>true;c.idbSet=v=>c.idbPut('state',v);c.window.sheetHtml=c.sheetHtml;c.window.directAction=c.directAction;c.window.accountingExportSheets=c.accountingExportSheets;vm.runInContext(registerCode,c);c.sheetHtml=c.window.sheetHtml;c.businessRegisterAction=c.window.businessRegisterAction;c.accountingExportSheets=c.window.accountingExportSheets;
// Legacy-backend regression: empty new database. Primary adapter is covered separately.
c.AreaLedgerPrimaryStore={create:()=>({load:async()=>null})};
// Synthetic data only. Exercise the real host and extension action chain (no network).
const originalPersist=c.persist,originalAudit=c.accountingAudit;
let checks=0;
function reset(){
  c.S=c.emptyState();c.S.role='owner';c.U.sheet=null;c.U.confirm=null;c.U.saveLock=false;
  c.U.primaryWriteBusy=false;c.U.storageReadBlocked=false;c.U.storageConflict=false;c.primaryStale=false;c.primaryActive=false;
  c.companyId='';c.committedState='';c.persist=originalPersist;c.accountingAudit=originalAudit;
  storage.clear();session.clear();toasts.length=0;writes.length=0;fail=false;
  Object.keys(elements).forEach(k=>delete elements[k]);
}
async function act(a,id='',v='',fields={}){
  for(const [k,value] of Object.entries(fields))elements[k]={value:String(value)};
  return await c.directAction({getAttribute(k){return k==='data-act'?a:k==='data-id'?id:k==='data-v'?v:null;}});
}
const stockFields={brName:'วัสดุจำลอง',brUnit:'ชิ้น',brQty:2,brValue:40,brMin:1};
const moveFields=(qty,date,cost=0)=>({brMoveQty:qty,brMoveDate:date,brMoveCost:cost,brMoveNote:'fixture'});
const expenseFields={brOrgCategory:'other',brOrgTreatment:'expense',brOrgDate:'2026-10-15',brOrgAmount:123.45,brOrgSub:'ค่าใช้จ่ายจำลอง',brOrgParty:'คู่ค้าจำลอง',brOrgRef:'REF',brOrgPaid:'paid',brOrgPay:'transfer'};
const assetFields={brName:'เครื่องมือจำลอง',brCost:100,brDate:'2026-10-15'};
const leaseFields={brName:'พื้นที่จำลอง',brMonthly:100,brDeposit:200,brStart:'2026-10-15',brDueDay:5};
const json=()=>JSON.stringify(c.S);
async function test(name,fn){reset();await fn();checks++;console.log('PASS',name);}
(async()=>{
  // Prove every rejected write leaves the original collection, including before/after audit.
  for(const [name,action,id,v,fields,seed] of [
    ['stock','brStockSave','','',stockFields,()=>{}],
    ['movement','brMoveSave','stock','in',moveFields(3,'2026-10-17',10),()=>{c.S.inventoryItems=[{id:'stock',name:'วัสดุ',openingQty:2,openingValue:40}]}],
    ['assets','brAssetSave','','',assetFields,()=>{}],
    ['retire','brAssetRetire','asset','',{},()=>{c.S.businessAssets=[{id:'asset',name:'เครื่องมือ',status:'active'}]}],
    ['lease','brLeaseSave','','',leaseFields,()=>{}],
    ['end lease','brLeaseEnd','lease','',{},()=>{c.S.leaseContracts=[{id:'lease',name:'พื้นที่',status:'active'}]}],
    ['organization expense','brOrgExpenseSave','','',expenseFields,()=>{}],
    ['edit organization expense','brOrgExpenseSave','org','',expenseFields,()=>{c.S.tx=[{id:'org',type:'out',organizationExpense:true,date:'2026-10-14',amount:100,paid:true,orgTaxTreatment:'expense'}]}],
    ['delete organization expense','brOrgExpenseDelete','org','',{},()=>{c.S.tx=[{id:'org',type:'out',organizationExpense:true,date:'2026-10-14',amount:100,paid:true}];c.U.confirm='orgtxorg';}]
  ]){
    for(const mode of ['false','async rejection','audit exception']){
      await test(name+' rollback '+mode,async()=>{
        seed();c.S.auditLog=Array.from({length:1000},(_,i)=>({id:'a'+i,at:i+1}));
        const before=json();let calls=0;
        c.persist=mode==='async rejection'?async()=>{calls++;throw Error('synthetic storage failure')}:()=>{calls++;return false};
        if(mode==='audit exception')c.accountingAudit=(...args)=>{originalAudit(...args);throw Error('synthetic audit failure')};
        assert.equal(await act(action,id,v,fields),true);
        assert.equal(json(),before);assert.equal(c.U.saveLock,false);
        assert.equal(calls,mode==='audit exception'?0:1);
      });
    }
  }
  await test('real first write quota rejection and retry',async()=>{
    const before=json();fail=true;
    await act('brStockSave','','',stockFields);
    assert.equal(json(),before);assert.equal(storage.has(c.KEY),false);assert.equal(writes.length,0);
    fail=false;await act('brStockSave','','',stockFields);
    assert.equal(c.S.inventoryItems.length,1);assert.equal(c.S.auditLog.length,1);
    assert.equal(JSON.parse(storage.get(c.KEY)).inventoryItems.length,1);
  });
  await test('real failed edit preserves committed state and receipt fields',async()=>{
    await act('brOrgExpenseSave','','',expenseFields);
    const record=c.S.tx[0];record.photoRef='test-ref';record.photoHash='test-hash';
    assert.equal(await c.persist(),true);
    const before=json(),durable=storage.get(c.KEY);fail=true;
    await act('brOrgExpenseSave',record.id,'',{...expenseFields,brOrgAmount:300});
    assert.equal(json(),before);assert.equal(storage.get(c.KEY),durable);
    fail=false;await act('brOrgExpenseSave',record.id,'',{...expenseFields,brOrgAmount:300});
    assert.equal(c.S.tx[0].amount,300);assert.equal(c.S.tx[0].photoRef,'test-ref');assert.equal(c.S.tx[0].photoHash,'test-hash');
  });
  await test('async primary write blocks duplicate taps before storage resolves',async()=>{
    let finish,calls=0;c.persist=()=>{calls++;return new Promise(r=>{finish=r})};
    let first=act('brStockSave','','',stockFields);
    assert.equal(c.U.saveLock,true);await act('brStockSave','','',stockFields);assert.equal(calls,1);
    finish(true);await first;assert.equal(c.S.inventoryItems.length,1);assert.equal(c.S.auditLog.length,1);assert.equal(c.U.saveLock,false);
  });
  await test('rejected stale company and foreman actions cannot open or mutate registers',async()=>{
    let n=0;c.companyReload=()=>n++;c.persist=()=>{throw Error('must not save')};
    const before=json();session.set(c.companySession,'co'+'a'.repeat(32));
    await act('brStockSave','','',stockFields);assert.equal(n,1);assert.equal(json(),before);
    session.clear();c.S.role='foreman';c.U.sheet={kind:'brStockDetail',id:'x'};
    const restricted=json();await act('brStockSave','','',stockFields);await act('brOpenHub');
    assert.equal(json(),restricted);assert.equal(c.U.sheet.kind,'brStockDetail');
    assert.match(c.sheetHtml(),/ไม่สามารถเปิดทะเบียน/);
  });
  await test('secondary company cannot open or use organization Google sync',async()=>{
    const id='co'+'b'.repeat(32);c.companyId=id;session.set(c.companySession,id);c.S.ledgerCompanyId=id;
    let calls=0;c.googleWorkspaceRefresh=()=>calls++;c.googleWorkspaceSyncOrganization=()=>calls++;
    c.U.sheet={kind:'brOrgExpenses'};
    assert.match(c.sheetHtml(),/ซิงก์เฉพาะบริษัทหลัก/);
    await act('brOrgWorkspace');assert.equal(calls,0);assert.equal(c.U.sheet.kind,'brOrgExpenses');
    c.U.sheet={kind:'googleWorkspace',pid:'__organization__'};
    await act('googleWorkspaceSync');assert.equal(calls,0);
  });
  await test('permit normal primary company Google organization navigation without auto-sync',async()=>{
    let refresh=0,sync=0;c.googleWorkspaceRefresh=()=>refresh++;c.googleWorkspaceSyncOrganization=()=>sync++;
    c.U.sheet={kind:'brOrgExpenses'};
    await act('brOrgWorkspace');assert.equal(refresh,1);assert.equal(sync,0);assert.equal(c.U.sheet.pid,'__organization__');
    await act('googleWorkspaceSync');assert.equal(sync,1);
  });
  await test('historical stock issue and counts must not cause negative balance',async()=>{
    c.S.inventoryItems=[{id:'stock',name:'วัสดุ',unit:'ชิ้น',openingQty:2,openingValue:40}];
    c.S.inventoryMovements=[
      {id:'r',itemId:'stock',date:'2026-10-10',createdAt:1,kind:'in',qty:5,unitCost:20},
      {id:'o',itemId:'stock',date:'2026-10-12',createdAt:2,kind:'out',qty:6},
      {id:'r2',itemId:'stock',date:'2026-10-14',createdAt:3,kind:'in',qty:10,unitCost:20}];
    const before=json();
    await act('brMoveSave','stock','out',moveFields(3,'2026-10-09'));assert.equal(json(),before);
    await act('brMoveSave','stock','count',moveFields(5,'2026-10-11'));assert.equal(json(),before);
    await act('brMoveSave','stock','out',moveFields(1,'2026-10-09'));assert.equal(c.S.inventoryMovements.length,4);
    await act('brMoveSave','stock','out',moveFields(10,'2026-10-15'));assert.equal(c.S.inventoryMovements.length,5);
    assert.equal(c.accountingExportSheets('2026-10').find(x=>x.name==='Stock Register').rows[1][2],0);
  });
  await test('reject invalid stock kind and impossible opening valuation',async()=>{
    const before=json();
    await act('brStockSave','','',{...stockFields,brQty:0,brValue:40});assert.equal(json(),before);
    await act('brMoveSave','missing','unknown',moveFields(1,'2026-10-10'));assert.equal(json(),before);
    await act('brOrgExpenseSave','missing','',expenseFields);assert.equal(json(),before);
  });
  await test('user-controlled titles rendered as text and missing stock detail stays safe',async()=>{
    c.S.inventoryItems=[{id:'stock',name:'<img src=x onerror=alert(1)>',openingQty:2,openingValue:40}];
    c.U.sheet={kind:'brStockDetail',id:'stock'};
    const detail=c.sheetHtml();assert(!detail.includes('<img src=x'));assert(detail.includes('&lt;img'));
    c.U.sheet={kind:'brMoveForm',id:'missing',moveKind:'out'};assert.match(c.sheetHtml(),/ไม่พบรายการ/);
  });
  await test('extension reloading cannot wrap sheets or exports twice',async()=>{
    const sheet=c.window.sheetHtml,exporter=c.window.accountingExportSheets;
    vm.runInContext(registerCode,c);assert.equal(c.window.sheetHtml,sheet);assert.equal(c.window.accountingExportSheets,exporter);
  });
  console.log('PASS '+checks+' business register safety groups');
})().catch(e=>{console.error(e);process.exitCode=1});
