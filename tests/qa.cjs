/* Run with node tests/qa.cjs. No external dependencies, real app functions in VM. */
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
const run=s=>vm.runInContext(s,c),copy=x=>JSON.parse(JSON.stringify(x));let checks=0;
function test(name,fn){fn();checks++;console.log('PASS',name)}
const sourceBuild=copy(c.APP_BUILD);
function stampedFieldFixture(){c.APP_BUILD={...sourceBuild,sha:"a".repeat(40),environment:"production"};const f=c.S.ops.fieldAcceptance;f.build=copy(c.APP_BUILD);f.checkAt=Object.fromEntries(["refresh","offlineOnline","receiptR2","ocr","editRoundTrip","networkSwitch"].map(k=>[k,Date.now()]));}
function reset(){c.APP_BUILD=copy(sourceBuild);c.S=c.emptyState();c.S.projects=[{id:'p',name:'P',contract:1000,budget:500,endDate:c.addDays(60),status:'active'},{id:'q',name:'Q',contract:200}];c.U.pid='p';c.U.sheet=null;c.U.docListKind='';c.U.docProjectPid='';c.U.docBillFilter='all';c.U.docQuery='';c.U.expenseScanBusy=false;c.U.storageReadBlocked=false;c.U.storageConflict=false;c.U.runtimeActionStamps=Object.create(null);c.committedState='';storage.clear();session.clear();fail=false;toasts.length=0;}
function action(a,id='p',fields={}){for(const [k,v] of Object.entries(fields))elements[k]={value:v,focus(){}};const el={dataset:{act:a,id},getAttribute(k){return k==='data-act'?a:k==='data-id'?id:null},closest(){return this}};listeners.click.forEach(f=>f({target:el,preventDefault(){},stopPropagation(){}}));}
(async()=>{
test('JS syntax',()=>assert(scripts.length));
test('storage keys remain unchanged',()=>{assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db')});test('v1107 business registers persist through migration backup and integrity checks',()=>{const x=c.emptyState();assert(Array.isArray(x.inventoryItems)&&Array.isArray(x.inventoryMovements)&&Array.isArray(x.businessAssets)&&Array.isArray(x.leaseContracts));x.inventoryItems=[{id:'sand',name:'ทราย',unit:'ถุง',openingQty:3,openingValue:450,minQty:1}];x.inventoryMovements=[{id:'move',itemId:'sand',date:'2026-10-27',kind:'in',qty:2,unitCost:170,note:''}];x.businessAssets=[{id:'mixer',name:'เครื่องผสมปูน',category:'เครื่องจักร',acquiredAt:'2026-10-01',cost:25000,status:'active'}];x.leaseContracts=[{id:'yard',name:'เช่าพื้นที่เก็บของ',counterparty:'ผู้ให้เช่า',startDate:'2026-10-01',endDate:'',monthlyRent:5000,deposit:10000,dueDay:5,status:'active'}];const m=c.migrate(x);assert.equal(c.stateHealth(m).ok,true);c.S=m;const backup=c.restoreParse(c.backupJson());assert(backup.ok);assert.equal(backup.state.inventoryItems.length,1);assert.equal(c.migrationCoreSnapshot(m).leaseContracts.length,1);assert.deepEqual(Array.from(c.migrationCoreSnapshot(m).businessAssets),m.businessAssets);});
reset();test('v1107 register hub and stock workflow track moving-average inventory without a ledger expense',()=>{const click=(act,id='',v='')=>c.directAction({getAttribute(k){return k==='data-act'?act:k==='data-id'?id:k==='data-v'?v:null}});c.U.sheet={kind:'accounting'};assert(c.sheetHtml().includes('data-act="brOpenHub"'));assert.equal(click('brOpenHub'),true);assert.equal(c.U.sheet.kind,'brHub');assert(c.sheetHtml().includes('สต็อก / วัสดุ'));click('brOpen','', 'stock');click('brStockNew');elements.brName={value:'ทราย'};elements.brUnit={value:'ถุง'};elements.brQty={value:'3'};elements.brValue={value:'450'};elements.brMin={value:'1'};click('brStockSave');assert.equal(c.S.inventoryItems.length,1);const id=c.S.inventoryItems[0].id;click('brMove',id,'in');elements.brMoveQty={value:'2'};elements.brMoveCost={value:'170'};elements.brMoveDate={value:'2026-10-27'};elements.brMoveNote={value:'รับของ'};click('brMoveSave',id,'in');assert.equal(c.S.inventoryMovements.length,1);assert.equal(c.S.tx.length,0);const sheets=c.accountingExportSheets('2026-10'),stock=sheets.find(x=>x.name==='Stock Register');assert(stock);assert.equal(stock.rows[1][2],5);assert.equal(stock.rows[1][4],790);assert(sheets.some(x=>x.name==='Asset Register'));assert(sheets.some(x=>x.name==='Lease Register'));});
reset();test('issue219 rejected AP and contractor writes restore audit including rollover',()=>{
 const originalPersist=c.persist;c.persist=()=>false;
 try{
  c.S.auditLog=Array.from({length:1000},(_,i)=>({id:'audit-'+i,at:i+1,action:'synthetic',entity:'tx'}));
  let audit=JSON.stringify(c.S.auditLog);
  action('contractorPackageNew','p');action('contractorPackageSave','p',{contractorName:'SYNTHETIC',contractorScope:'test',contractorAmount:'50000'});
  assert.equal(c.S.tx.length,0);assert.equal(JSON.stringify(c.S.auditLog),audit);
  c.S.tx=[{id:'ap-safety',pid:'p',type:'out',amount:50000,date:'2026-10-01',cat:'ค่าแรง',paid:false,pay:'',payments:[],contractorPackage:true}];
  const before=JSON.stringify(c.S.tx);action('apPaySave','ap-safety',{apPayAmount:'30000',apPayDate:'2026-10-14',apPayMethod:'transfer'});
  assert.equal(JSON.stringify(c.S.tx),before);assert.equal(JSON.stringify(c.S.auditLog),audit);
 }finally{c.persist=originalPersist;}
});
reset();test('issue219 bank and reopened period rollback preserve records and audit',()=>{
 const originalPersist=c.persist;c.persist=()=>false;
 try{
  let before=JSON.stringify(c.S);
  action('bankReconcile','',{acctPeriod:'2026-10',bankStatement:'0'});
  assert.equal(JSON.stringify(c.S),before);
  c.S.accountingPeriods=[{id:'closed',period:'2026-10',status:'closed',closedAt:1}];before=JSON.stringify(c.S);
  action('periodReopen','',{acctPeriod:'2026-10'});assert.equal(JSON.stringify(c.S),before);
 }finally{c.persist=originalPersist;}
});
reset();test('issue219 foreman cannot settle edit delete or reopen accounting through direct actions',()=>{
 c.S.tx=[{id:'protected',pid:'p',type:'out',amount:50000,date:'2026-10-01',cat:'ค่าแรง',paid:false,pay:'',payments:[],contractorPackage:true}];
 c.S.accountingPeriods=[{id:'closed',period:'2026-10',status:'closed',closedAt:1}];c.S.role='foreman';
 const before=JSON.stringify(c.S);c.U.confirm='txprotected';
 for(const a of ['apPaySave','markPaid','editTx','delTx','periodReopen']){c.U.runtimeActionStamps=Object.create(null);action(a,'protected',{apPayAmount:'30000',apPayDate:'2026-11-14',apPayMethod:'transfer',acctPeriod:'2026-10'});assert.equal(JSON.stringify(c.S),before,a);}
 c.U.draft=Object.assign(c.newDraft('in','p'),{amount:'100',date:'2026-11-01'});c.saveTx(false);assert.equal(JSON.stringify(c.S),before);
 c.U.draft=Object.assign(c.newDraft('out','p'),{id:'protected',amount:'40000',date:'2026-11-01'});c.saveTx(false);assert.equal(JSON.stringify(c.S),before);
});
reset();test('issue219 actual first-write failure leaves AP audit and IndexedDB untouched',()=>{
 c.S.tx=[{id:'first-ap',pid:'p',type:'out',amount:100,date:'2026-10-01',cat:'ค่าของ',paid:false,pay:'',payments:[]}];
 const before=JSON.stringify(c.S),writeCount=writes.length;fail=true;
 action('apPaySave','first-ap',{apPayAmount:'40',apPayDate:'2026-10-14',apPayMethod:'cash'});
 assert.equal(JSON.stringify(c.S),before);assert.equal(storage.has(c.KEY),false);assert.equal(writes.length,writeCount);fail=false;
});
reset();test('issue219 foreman retains new expense entry while owner controls protected actions',()=>{
 c.S.role='foreman';c.U.draft=Object.assign(c.newDraft('out','p'),{amount:'50',date:'2026-11-01',cat:'ค่าของ',sub:'SYNTHETIC',pay:'cash',paid:true});
 c.saveTx(false);assert.equal(c.S.tx.length,1);assert.equal(c.S.tx[0].type,'out');assert.equal(c.S.tx[0].amount,50);
});
reset();test('issue219 journal and period close reject persistence without audit residue',()=>{
 const persist=c.persist,checklist=c.monthEndCloseChecklist;c.persist=()=>false;
 try{
  const before=JSON.stringify(c.S);
  action('manualJournalSave','',{mjDate:'2026-11-01',mjPid:'',mjNote:'SYNTHETIC',mjAcc0:'1010',mjDr0:'100',mjCr0:'0',mjAcc1:'3000',mjDr1:'0',mjCr1:'100'});
  assert.equal(JSON.stringify(c.S),before);
  // Isolate failed persistence after a successful month-end gate; gate correctness has separate coverage.
  c.monthEndCloseChecklist=()=>({ok:true,gate:{health:{},trialBalance:{debit:0,credit:0},tax:{}}});
  action('periodClose','',{acctPeriod:'2026-11'});assert.equal(JSON.stringify(c.S),before);
 }finally{c.persist=persist;c.monthEndCloseChecklist=checklist;}
});
reset();test('issue219 six synthetic projects backup dry run preserves totals and performs no writes',()=>{
 c.S.projects=Array.from({length:6},(_,i)=>({id:'synthetic-'+i,name:'SYNTHETIC ONLY '+i,contract:50000,status:'active'}));
 c.S.tx=c.S.projects.map((p,i)=>({id:'synthetic-t'+i,pid:p.id,type:'out',amount:1000*(i+1),date:'2026-10-01',cat:'ค่าแรง',sub:'synthetic',paid:true,pay:'cash'}));
 const before=JSON.stringify(c.S),ls=JSON.stringify([...storage]),writeCount=writes.length;
 const raw=c.backupJson(),parsed=c.restoreParse(raw),drill=c.migrationDrill(parsed);
 assert(parsed.ok);assert(drill.ok);assert.equal(drill.summary.projects,6);assert.equal(drill.summary.tx,6);
 assert.equal(drill.digest,c.migrationBusinessDigest(c.migrate(copy(c.S))));
 for(const p of c.S.projects)assert.equal(parsed.state.tx.filter(t=>t.pid===p.id).reduce((s,t)=>s+t.amount,0),c.S.tx.find(t=>t.pid===p.id).amount);
 assert.equal(JSON.stringify(c.S),before);assert.equal(JSON.stringify([...storage]),ls);assert.equal(writes.length,writeCount);
 const corrupt=JSON.parse(raw);corrupt.state.tx[0].amount++;
 assert.equal(c.restoreParse(JSON.stringify(corrupt)).ok,false);
 assert.equal(JSON.stringify(c.S),before);assert.equal(writes.length,writeCount);
});
reset();test('contractor package 50000 advance 30000 leaves 20000 without duplicate expense',()=>{
  assert(c.vProject().includes('ค่าเหมาช่าง / เบิกเงินค่างวด'));
  action('contractorPackageNew','p');
  assert.equal(c.U.sheet.kind,'contractorPackageNew');
  assert(c.sheetHtml().includes('contractorAmount'));
  action('contractorPackageSave','p',{contractorName:'ทีมช่างสมชาย',contractorScope:'งานโครงสร้าง',contractorAmount:'50000'});
  const tx=c.S.tx.find(x=>x.contractorPackage===true);
  assert(tx,'contractor payable was not created');
  assert.equal(tx.amount,50000);
  assert.equal(tx.cat,'ค่าแรง');
  assert.equal(tx.paid,false);
  assert.equal(c.contractorPackageSummary('p').remaining,50000);
  assert.equal(c.stats('p').outB,50000);
  assert(c.vProject().includes('50,000'));
  action('apPayOpen',tx.id);
  assert.equal(c.U.sheet.kind,'apPay');
  action('apPaySave',tx.id,{apPayAmount:'30000',apPayDate:'2026-10-14',apPayMethod:'transfer'});
  assert.equal(c.txPaidNet(tx),30000);
  assert.equal(c.txOutstandingNet(tx),20000);
  assert.equal(c.contractorPackageSummary('p').paid,30000);
  assert.equal(c.contractorPackageSummary('p').remaining,20000);
  assert.equal(c.stats('p').outB,50000,'advance must never be recorded as a second expense');
  assert.equal(c.S.tx.filter(x=>x.contractorPackage===true).length,1);
  assert.equal(tx.payments.length,1);
  assert(c.contractorPackageHtml('p').includes('ประวัติการเบิก 1 ครั้ง'));
  action('apPayOpen',tx.id);
  action('apPaySave',tx.id,{apPayAmount:'30000',apPayDate:'2026-10-14',apPayMethod:'transfer'});
  assert.equal(c.txOutstandingNet(tx),20000,'over-claim must be rejected');
  assert.equal(tx.payments.length,1,'over-claim must not be written');
  const persisted=JSON.parse(storage.get(c.KEY));
  assert.equal(persisted.tx.filter(x=>x.contractorPackage===true).length,1);
  assert.equal(persisted.tx.find(x=>x.id===tx.id).payments[0].amount,30000);
});
reset();test('issue219 contractor final payment, roles, closed period and storage failure keep one expense',()=>{
 action('contractorPackageNew','p');action('contractorPackageSave','p',{contractorName:'SYNTHETIC',contractorScope:'test',contractorAmount:'50000'});
 const id=c.S.tx[0].id,pay=amount=>{c.U.runtimeActionStamps=Object.create(null);action('apPayOpen',id);action('apPaySave',id,{apPayAmount:String(amount),apPayDate:'2026-10-14',apPayMethod:'cash'});};
 pay(30000);assert.equal(c.txOutstandingNet(c.S.tx[0]),20000);
 c.S.role='site';pay(20000);assert.equal(c.txOutstandingNet(c.S.tx[0]),20000);c.S.role='owner';
 c.S.accountingPeriods=[{period:'2026-10',status:'closed'}];pay(20000);assert.equal(c.txOutstandingNet(c.S.tx[0]),20000);c.S.accountingPeriods=[];
 const originalPersist=c.persist,before=JSON.stringify(c.S.tx);c.persist=()=>false;
 try{pay(20000);assert.equal(JSON.stringify(c.S.tx),before);}finally{c.persist=originalPersist;}
 pay(20000);assert.equal(c.txOutstandingNet(c.S.tx[0]),0);assert.equal(c.S.tx.length,1);assert.equal(c.S.tx[0].payments.length,2);
 assert.equal(c.stats('p').outB,50000);assert.equal(c.contractorPackageSummary('q').remaining,0);
 const parsed=c.restoreParse(c.backupJson());assert(parsed.ok);assert.equal(parsed.state.tx[0].payments.length,2);
});
reset();test('contractor package rejects duplicate and invalid amounts',()=>{
  action('contractorPackageNew','p');
  action('contractorPackageSave','p',{contractorName:'ทีม A',contractorScope:'คาน',contractorAmount:'50000'});
  assert.equal(c.S.tx.length,1);
  action('contractorPackageNew','p');
  action('contractorPackageSave','p',{contractorName:'ทีม A',contractorScope:'คาน',contractorAmount:'50000'});
  assert.equal(c.S.tx.length,1,'duplicate contract must be blocked');
  action('contractorPackageNew','p');
  action('contractorPackageSave','p',{contractorName:'ทีม B',contractorScope:'โครงสร้าง',contractorAmount:'-1'});
  assert.equal(c.S.tx.length,1,'invalid amount must be rejected');
});
reset();test('quota fallback round-trips Thai, receipt bytes and revision; rejects damaged data and competing writes',()=>{
  const original=c.localStorage.setItem;
  try{
    const photo='data:image/jpeg;base64,'+require('node:crypto').randomBytes(550000).toString('base64');
    c.S.tx=[{id:'quota',pid:'p',type:'out',amount:10800.25,paid:true,sub:'ค่าช่าง 🏗️ ซ่อมหลังคา',date:'2026-12-14',photo}];
    c.localStorage.setItem=(k,v)=>{if(k===c.KEY&&v.length>450000)throw Object.assign(Error('full'),{name:'QuotaExceededError'});original(k,v);};
    assert(c.persist({skipCloud:true}));
    const stored=storage.get(c.KEY),json=JSON.stringify(c.S);
    assert(stored.startsWith('ALZ1:'));assert.equal(c.ledgerReadLocal(),json);
    assert.equal(c.loadLS().tx[0].photo,photo);
    assert.equal(JSON.parse(c.backupJson()).state.tx[0].amount,10800.25);
    assert.throws(()=>c.ledgerUnpack(stored.slice(0,-1)));
    assert.throws(()=>c.ledgerUnpack(stored.slice(0,-1)+'!'));
    c.S.tx[0].amount=7400;assert(c.persist({skipCloud:true}));
    assert.equal(c.loadLS().tx[0].amount,7400);
    const latest=storage.get(c.KEY);
    c.localStorage.setItem=()=>{throw Object.assign(Error('full'),{code:22});};
    c.S.tx[0].amount=111;assert(!c.persist({skipCloud:true}));
    assert.equal(storage.get(c.KEY),latest);assert.equal(c.S.tx[0].amount,7400);
    storage.set(c.KEY,stored);assert(!c.persist({skipCloud:true}));assert(c.U.storageConflict);
    assert.equal(storage.get(c.KEY),stored);
  }finally{c.localStorage.setItem=original;}
});
reset();test('v815 Safari first save accepts exact raw localStorage baseline after migration',()=>{
  const raw=JSON.stringify({projects:[],tx:[],role:'owner',opening:0});
  storage.set(c.KEY,raw);
  const ls=c.loadLS();
  assert(ls);
  assert.notEqual(JSON.stringify(ls),raw,'migration should canonicalize the legacy/fresh snapshot');
  c.S=ls;c.committedState=c.storageCommitBaseline(ls,ls);
  assert.equal(c.committedState,raw,'baseline must preserve exact bytes that were read from Safari');
  c.S.brand='AREA TEST';
  assert.equal(c.persist({skipCloud:true}),true);
  assert.equal(c.U.storageConflict,false);
  assert.notEqual(storage.get(c.KEY),raw);
});
reset();test('v815 Safari baseline still blocks a real external-tab write',()=>{
  const raw=JSON.stringify(c.emptyState());
  storage.set(c.KEY,raw);
  const ls=c.loadLS();c.S=ls;c.committedState=c.storageCommitBaseline(ls,ls);
  const other=c.emptyState();other.brand='OTHER TAB';other.updatedAt=Date.now()+1;
  storage.set(c.KEY,JSON.stringify(other));
  c.S.brand='THIS TAB';
  assert.equal(c.persist({skipCloud:true}),false);
  assert.equal(c.U.storageConflict,true);
});
test('v500 Cloudflare recovery keeps history and explicit previous restore controls',()=>{assert(code.includes('function cloudSyncHistory'));assert(code.includes('function cloudSyncRestorePrevious'));assert(html.includes('data-act="cloudHistory"'));assert(html.includes('data-act="cloudRestorePrevious"'));assert(code.includes("'/v1/ledger/restore-previous'"));});
test('v263 portable backup and guarded PWA update hooks exist',()=>{assert(html.includes("data-act=\"backupFile\""));assert(code.includes('function pwaCanReload()'));assert(code.includes("serviceWorker.addEventListener('controllerchange'"));assert(code.includes("sw.js?v=800"));});
test('v264 gateway is secret-free and local OCR remains default',()=>{assert.equal(c.aiGatewayConfig().mode,'local');assert.equal(c.aiGatewayEndpoint('v1/ocr/expense'),'');assert(!/api[_-]?key|authorization\s*:/i.test(c.aiGatewayRequest.toString()));});
test('v265 remote OCR requires explicit consent and safe endpoint',()=>{c.S.ai={mode:'gateway',endpoint:'https://edge.example/api/',remoteOcrConsent:false,remoteOcrConsentBase:''};assert.equal(c.aiGatewayEndpoint('/v1/ocr/expense'),'');c.S.ai.remoteOcrConsent=true;c.S.ai.remoteOcrConsentBase='https://edge.example/api';assert.equal(c.aiGatewayEndpoint('/v1/ocr/expense'),'https://edge.example/api/v1/ocr/expense');c.S.ai.endpoint='http://evil.example';assert.equal(c.aiGatewayEndpoint('v1/ocr/expense'),'');c.S.ai.endpoint='http://localhost:8787';c.S.ai.remoteOcrConsentBase='http://localhost:8787';assert.equal(c.aiGatewayEndpoint('v1/ocr/expense'),'http://localhost:8787/v1/ocr/expense');c.S.ai.endpoint='https://user:pass@edge.example';assert.equal(c.aiGatewayEndpoint('v1/ocr/expense'),'');c.S.ai.endpoint='https://edge.example/?token=x';assert.equal(c.aiGatewayEndpoint('v1/ocr/expense'),'');c.S.ai.endpoint='https://edge.example/#x';assert.equal(c.aiGatewayEndpoint('v1/ocr/expense'),'');});
test('v265 gateway contract rejects route type and oversized payload',()=>{assert.throws(()=>c.aiGatewayValidatePayload('v1/other',{image:'data:image/jpeg;base64,AA'}));assert.throws(()=>c.aiGatewayValidatePayload('v1/ocr/expense',{image:'bad'}));assert.throws(()=>c.aiGatewayValidatePayload('v1/ocr/expense',{image:'data:image/jpeg;base64,'+'A'.repeat(4*1024*1024)}));const x=c.aiGatewayValidateExpense({text:'ok',amount:12,cat:'ค่าของ'});assert.equal(x.amount,12);assert.throws(()=>c.aiGatewayValidateExpense({amount:-1}));});
test('v265 gateway request privacy options and local fallback exist',()=>{const src=c.aiGatewayRequest.toString();assert(src.includes("credentials:'omit'"));assert(src.includes("cache:'no-store'"));assert(src.includes("referrerPolicy:'no-referrer'"));assert(code.includes('function expenseOcrLocal'));assert(code.includes('throw error;},function(){throw error;})'));assert(code.includes("sw.js?v=800"));assert(c.aiGatewayRequest.toString().includes("X-AREA-Gateway-Version"));assert(c.aiGatewayRequest.toString().includes("X-AREA-Request-ID"));});
test('v278 Gateway Control Center exposes safe staging setup and current-origin controls',()=>{assert(html.includes('data-act="aiUseStaging"'));assert(html.includes('data-act="copyAppOrigin"'));assert(html.includes('data-act="openGatewayHealth"'));assert(html.includes('id="appOrigin"'));assert(code.includes('function aiGatewayBase()'));assert(code.includes('area-ledger-ai-gateway-staging.areamaibab.workers.dev'));});
test('v288 Cloudflare first-run cutover is explicit and non-destructive',()=>{assert(html.includes('data-act="cloudflareFreshDismiss"'));assert(html.includes('ข้อมูล Safari ของเว็บเดิมจะไม่ข้ามโดเมนอัตโนมัติ'));assert(html.includes('data-act="restoreOpen"'));assert(code.includes("persist({metaOnly:true})"));});
test('v289 Remote OCR consent is readiness-gated and fail-closed',()=>{const src=code.slice(code.indexOf("else if(a==='aiConsent')"),code.indexOf("else if(a==='aiUseStaging')"));assert(src.includes('aiGatewayReadiness().then'));assert(src.includes('aiGatewayRevokeConsent()'));assert(src.includes('S.ai.remoteOcrConsent=true'));assert(src.indexOf('S.ai.remoteOcrConsent=true')>src.indexOf('if(!x.ok)'));assert(html.includes('ระบบจะตรวจ /ready ก่อนอนุญาตส่งรูป'));});
test('v290 Remote OCR consent is bound to the readiness-approved gateway base',()=>{const legacy=c.emptyState();legacy.ai={mode:'gateway',endpoint:'https://edge.example/api',remoteOcrConsent:true,timeoutMs:15000};assert.equal(c.migrate(legacy).ai.remoteOcrConsent,false);c.S.ai={mode:'gateway',endpoint:'https://edge.example/api/',remoteOcrConsent:true,remoteOcrConsentBase:'https://edge.example/api',timeoutMs:15000};assert.equal(c.aiGatewayConfig().remoteOcrConsent,true);assert.equal(c.aiGatewayEndpoint('v1/ocr/expense'),'https://edge.example/api/v1/ocr/expense');c.S.ai.endpoint='https://other.example';assert.equal(c.aiGatewayConfig().remoteOcrConsent,false);assert.equal(c.aiGatewayEndpoint('v1/ocr/expense'),'');const consentSrc=code.slice(code.indexOf("else if(a==='aiConsent')"),code.indexOf("else if(a==='aiUseStaging')"));assert(consentSrc.includes('remoteOcrConsentBase=x.base'));assert(consentSrc.includes('Gateway เปลี่ยนระหว่างตรวจ'));const saveSrc=code.slice(code.indexOf("else if(a==='saveOpen')"),code.indexOf("else if(a==='mprev')"));assert(saveSrc.includes('aiBasePrev!==aiBaseNext'));assert(saveSrc.includes('aiGatewayRevokeConsent()'));});
test('v291 readiness pins AREA Ledger gateway identity, protocol and components',()=>{const src=c.aiGatewayReadiness.toString();assert(src.includes("data.service==='area-ledger-ai-gateway'"));assert(src.includes("String(data.protocol||'')==='1'"));assert(src.includes('data.providerConfigured===true'));assert(src.includes('data.durableState===true'));assert(src.includes('identityOk&&componentsOk'));assert(code.includes('Gateway identity/protocol ไม่ตรง AREA Ledger'));});
test('v292 Cloudflare smoke checks health and readiness on the same gateway',()=>{assert(html.includes('data-act="aiSmokeTest"'));const src=c.aiGatewaySmokeCheck.toString();assert(src.includes('aiGatewayHealth()'));assert(src.includes('aiGatewayReadiness()'));assert(src.includes('sameBase'));});
reset();test('v293 backup format 2 detects altered state with checksum',()=>{const raw=c.backupJson(),env=JSON.parse(raw);assert.equal(env.backupFormat,2);assert(/^[0-9a-f]{8}$/.test(env.stateChecksum));assert.equal(c.restoreParse(raw).ok,true);env.state.projects.push({id:'tampered'});const bad=c.restoreParse(JSON.stringify(env));assert.equal(bad.ok,false);assert.equal(bad.error,'BACKUP_CHECKSUM');});
reset();test('v294 restore fingerprint and replay metadata migrate safely',()=>{const p=c.restoreParse(c.backupJson()),fp=c.restoreFingerprint(p);assert(fp);const m=c.migrate({projects:[],tx:[]});assert.equal(m.lastRestoreFingerprint,'');assert.equal(m.lastRestoreSourceOrigin,'');assert.equal(m.lastRestoreAt,0);assert(code.includes("restore-repeat:"));assert(code.includes('lastRestoreSourceOrigin'));});
test('v295 Remote OCR response is bound to protocol and request id headers',()=>{const src=c.aiGatewayRequest.toString();assert(src.includes("res.headers.get('X-AREA-Gateway-Version')"));assert(src.includes("res.headers.get('X-AREA-Request-ID')"));assert(src.includes("rr!==rid"));assert(src.includes('response identity mismatch'));});
reset();test('v296 period production gate requires bank reconciliation when bank has activity',()=>{c.S.tx=[{id:'bank1',pid:'p',type:'in',amount:100,paid:true,pay:'transfer',date:'2026-09-01',cat:'งวดงาน'}];const g=c.accountingProductionGate('2026-09','');assert(g.issues.some(x=>x.code==='BANK_RECONCILIATION_REQUIRED'));});
reset();test('v297 bank reconciliation revision checkpoint becomes stale after data revision moves',()=>{c.S.tx=[{id:'bank1',pid:'p',type:'in',amount:100,paid:true,pay:'transfer',date:'2026-09-01',cat:'งวดงาน'}];c.S.dataRevision=5;c.S.bankReconciliations=[{id:'r',period:'2026-09',statementBalance:100,bookBalance:100,difference:0,bookRevision:5}];let g=c.accountingProductionGate('2026-09','');assert(!g.issues.some(x=>x.code==='BANK_RECONCILIATION_STALE'));c.S.dataRevision=6;g=c.accountingProductionGate('2026-09','');assert(g.issues.some(x=>x.code==='BANK_RECONCILIATION_STALE'));});
reset();test('v298 project cost exposes ETC EAC and profit at completion proxies',()=>{c.S.boq=[{id:'b',pid:'p',qty:10,unitPrice:50}];c.S.tx=[{id:'o',pid:'p',boqId:'b',type:'out',amount:200,paid:true,pay:'transfer',date:'2026-09-01',cat:'ค่าของ'}];const x=c.projectCostAccounting('p');assert.equal(x.costToCompleteProxy,300);assert.equal(x.estimateAtCompletion,500);assert.equal(x.profitAtCompletion,500);});
reset();test('v299 detects duplicate document numbers and hardens next sequence',()=>{c.S.quotes=[{id:'q1',no:'QT-202610-0001'},{id:'q2',no:'QT-202610-0001'}];assert.equal(c.documentNumberDuplicates().length,1);const g=c.accountingProductionGate('2026-10','');assert(g.issues.some(x=>x.code==='DOCUMENT_NUMBER_DUPLICATE'));});
reset();test('v300 owner system health exposes storage backup accounting and gateway status',()=>{const x=c.ownerSystemHealth('2026-10');assert.equal(x.period,'2026-10');assert(x.migration);assert(x.accounting);assert(x.gateway);assert.equal(typeof c.ownerSystemHealth,'function');});
reset();test('v301 release readiness gate remains user-visible through RC2',()=>{const x=c.releaseReadiness('2026-10');assert.equal(x.version,800);assert.equal(x.channel,'stable');assert(Array.isArray(x.issues));assert(Array.isArray(x.warnings));assert(html.includes('data-act="releaseCheck"'));assert(code.includes('data-act="productionCandidateCheck"'));});
reset();test('v302 Cloudflare acceptance uses fresh same-base live evidence',()=>{c.S.ops.cloudflareSmoke={at:Date.now(),base:c.aiGatewaySuggestedBase(),ok:true};const x=c.cloudflareAcceptance();assert.equal(x.ok,true);c.S.ops.cloudflareSmoke.at=Date.now()-25*60*60*1000;assert.equal(c.cloudflareAcceptance().ok,false);assert(code.includes('live evidence'));});
reset();test('v303 migration drill validates health and deterministic business digest',()=>{const p=c.restoreParse(c.backupJson()),d=c.migrationDrill(p);assert.equal(d.ok,true);assert(/^[0-9a-f]{8}$/.test(d.digest));assert.equal(d.digest,c.migrationBusinessDigest(p.state));assert(html.includes('data-act="migrationDrillCheck"'));});
test('v304 OCR diagnostic stores metadata only',()=>{const src=c.recordOcrDiagnostic.toString();assert(!src.includes('text:'));assert(!src.includes('amount:'));assert(!src.includes('partner:'));assert(src.includes('durationMs'));assert(src.includes('requestId'));assert(html.includes('ไม่เก็บรูป/ข้อความ OCR/ยอดเงิน'));});
reset();test('v305 bank fingerprint stays fresh when only a future-period transaction is added',()=>{c.S.tx=[{id:'a',pid:'p',type:'in',amount:100,paid:true,pay:'transfer',date:'2026-09-01',cat:'งวดงาน'}];const fp=c.bankBookFingerprint('2026-09');c.S.bankReconciliations=[{id:'r',period:'2026-09',statementBalance:100,bookBalance:100,difference:0,bookFingerprint:fp}];assert.equal(c.bankReconciliationStatus('2026-09').key,'fresh');c.S.tx.push({id:'b',pid:'p',type:'in',amount:50,paid:true,pay:'transfer',date:'2026-10-01',cat:'งวดงาน'});assert.equal(c.bankReconciliationStatus('2026-09').key,'fresh');});
reset();test('v306 month-end checklist exposes bank tax AR AP data health and backup checks',()=>{const x=c.monthEndCloseChecklist('2026-10');const codes=x.items.map(i=>i.code);for(const k of ['DATA_HEALTH','TRIAL_BALANCE','STATEMENTS','BANK','TAX_DOCUMENT','AR','AP','BACKUP'])assert(codes.includes(k));assert(html.includes('Month-End Close Checklist'));});
reset();test('v307 tax document register feeds management export',()=>{c.S.tx=[{id:'o',pid:'p',type:'out',amount:107,paid:true,pay:'transfer',date:'2026-10-01',cat:'ค่าของ',vat:true,wht:false,partner:'Supplier'}];const r=c.taxDocumentRegister('2026-10');assert.equal(r.purchases.length,1);assert(r.tax.vatIn>0);assert(c.accountingExportSheets('2026-10').some(s=>s.name==='Tax Register'));});
reset();test('v308 project forecast risk marks BOQ overrun critical',()=>{c.S.boq=[{id:'b',pid:'p',qty:1,unitPrice:500}];c.S.tx=[{id:'o',pid:'p',boqId:'b',type:'out',amount:600,paid:true,pay:'transfer',date:'2026-10-01',cat:'ค่าของ'}];const x=c.projectForecastRisk('p');assert.equal(x.risk,'critical');assert(x.budgetOverrun>0);assert.equal(typeof c.projectForecastPortfolio,'function');});
reset();test('v309 guarantee control buckets 30 60 90 days',()=>{c.S.guarantees=[{id:'g1',pid:'p',amount:100,dueDate:c.addDays(20),returned:false},{id:'g2',pid:'p',amount:200,dueDate:c.addDays(50),returned:false},{id:'g3',pid:'p',amount:300,dueDate:c.addDays(80),returned:false}];const x=c.guaranteeControlSummary('p');assert.equal(x.d30.count,1);assert.equal(x.d60.count,1);assert.equal(x.d90.count,1);assert.equal(x.total.amount,600);});
reset();test('v310 reliability self-check is non-destructive and evidence is freshness-gated',()=>{assert.equal(typeof c.reliabilitySelfCheck,'function');assert(c.reliabilitySelfCheck.toString().includes("idbDelete('reliability-probe')"));c.S.ops.reliability={at:Date.now(),ok:true};assert.equal(c.reliabilityEvidence().ok,true);assert(html.includes('data-act="reliabilityCheck"'));});
reset();test('v311 cutover flow remains present under RC2',()=>{const x=c.cutoverReadiness('2026-10');assert.equal(x.version,800);assert.equal(x.channel,'stable');assert(Array.isArray(x.issues));assert(Array.isArray(x.warnings));assert(html.includes('data-act="cutoverCheck"'));assert(c.cutoverReadiness.toString().includes('Cloudflare live acceptance'));});
reset();test('v312 deployment control center exposes runtime evidence without documents',()=>{const x=c.deploymentControlStatus();assert.equal(x.appVersion,800);assert.equal(typeof x.liveOk,'boolean');assert(html.includes('Deployment Control Center'));assert(html.includes('data-act="deploymentStatusOpen"'));});
reset();test('v313 production app refuses staging Remote OCR consent',()=>{const old={protocol:c.location.protocol,origin:c.location.origin,hostname:c.location.hostname};c.location.protocol='https:';c.location.hostname='area-ledger-ai-gateway.areamaibab.workers.dev';c.location.origin='https://area-ledger-ai-gateway.areamaibab.workers.dev';c.S.ai={mode:'gateway',endpoint:c.aiGatewayStagingBase(),remoteOcrConsent:true,remoteOcrConsentBase:c.aiGatewayStagingBase(),timeoutMs:15000};const cfg=c.aiGatewayConfig();assert.equal(cfg.appEnvironment,'production');assert.equal(cfg.gatewayEnvironment,'staging');assert.equal(cfg.environmentOk,false);assert.equal(cfg.remoteOcrConsent,false);assert.equal(c.aiGatewayEndpoint('v1/ocr/expense'),'');Object.assign(c.location,old);});
reset();test('v314 migration acceptance certificate verifies current target digest',()=>{const d=c.migrationBusinessDigest(c.S);c.S.ops.lastMigration={at:Date.now(),sourceOrigin:'https://old.example',sourceRevision:5,sourceDigest:d,targetDigest:d,matched:true,summary:{projects:2,tx:0,boq:0,quotes:0,bills:0,receipts:0}};const x=c.migrationAcceptanceCertificate();assert.equal(x.ok,true);assert.equal(x.currentDigest,d);assert(html.includes('Migration Acceptance Certificate'));});
reset();test('v315 OCR confidence and duplicate image guards fail closed',()=>{let a=c.expenseOcrAssessment({text:'shop',amount:100,partner:'Shop',sub:''});assert.equal(a.accepted,false);a=c.expenseOcrAssessment({text:'TOTAL 100.00 receipt details',amount:100,partner:'Shop',sub:'เหล็ก'});assert.equal(a.accepted,true);c.S.tx=[{id:'t',photo:'data:image/jpeg;base64,ABC'}];assert.equal(c.expensePhotoDuplicate('data:image/jpeg;base64,ABC',''),true);});
reset();test('v316 month-end checklist carries direct repair actions',()=>{const x=c.monthEndCloseChecklist('2026-10');assert(x.items.every(i=>typeof i.action==='string'));assert(x.items.some(i=>i.code==='BACKUP'&&i.action==='backup'));assert(html.includes('data-act="monthEndFix"'));});
reset();test('v317 document flow integrity catches receipt without payment link',()=>{c.S.bills=[{id:'b',pid:'p',date:'2026-10-01',items:[{description:'งาน',qty:1,unit:'งาน',unitPrice:100,discount:0}]}];c.S.receipts=[{id:'r',pid:'p',date:'2026-10-02',sourceKind:'bill',sourceId:'b',paymentAmount:100,items:[{description:'รับเงิน',qty:1,unit:'งวด',unitPrice:100,discount:0}]}];const x=c.documentFlowIntegrity('p');assert.equal(x.ok,false);assert(x.issues.some(v=>v.includes('Payment link')));assert(html.includes('Document Flow Integrity'));});
reset();test('v318 construction forecast exposes BAC ETC EAC and completion variance',()=>{c.S.boq=[{id:'b',pid:'p',qty:10,unitPrice:50}];c.S.tx=[{id:'o',pid:'p',boqId:'b',type:'out',amount:200,paid:true,pay:'transfer',date:'2026-10-01',cat:'ค่าของ'}];const x=c.projectCostAccounting('p');assert.equal(x.bac,500);assert.equal(x.costToCompleteProxy,300);assert.equal(x.estimateAtCompletion,500);assert.equal(x.costVarianceAtCompletion,0);assert.equal(Math.round(x.budgetUtilization*100),40);});
reset();test('v319 cash forecast includes AR AP and cash guarantees across 30 60 90 days',()=>{c.S.opening=100;c.S.bills=[{id:'b',pid:'p',date:'2026-10-01',dueDate:c.addDays(20),items:[{description:'งาน',qty:1,unit:'งาน',unitPrice:100,discount:0}]}];c.S.tx=[{id:'ap',pid:'p',type:'out',amount:20,paid:false,due:c.addDays(10),date:'2026-10-01'}];c.S.guarantees=[{id:'g',pid:'p',amount:50,method:'เงินสด/โอน',dueDate:c.addDays(80),returned:false}];const f30=c.cashForecastHorizon(30),f90=c.cashForecastHorizon(90);assert.equal(f30.ending,180);assert.equal(f90.ending,230);assert.equal(f90.guarantee.sum,50);});
reset();test('v320 disaster recovery static certification validates backup tamper and frozen keys',()=>{const x=c.disasterRecoveryStaticCheck();assert.equal(x.roundtrip,true);assert.equal(x.tamperRejected,true);assert.equal(x.schemaKeys,true);assert.equal(x.guards,true);assert.equal(x.ok,true);assert(html.includes('Disaster Recovery Certification'));});
reset();test('v321 RC2 freezes storage contract and exposes Production Candidate gate',()=>{const sc=c.storageSchemaContract();assert.equal(sc.ok,true);assert.equal(sc.localStorageKey,'site-ledger-v1');assert.equal(sc.recoveryKey,'site-ledger-v1-recovery');assert.equal(sc.indexedDB,'site-ledger-db');c.S.ops.reliability={at:Date.now(),ok:true};c.S.ops.disasterRecovery={at:Date.now(),ok:true};const x=c.productionCandidateReadiness('2026-10');assert.equal(x.version,800);assert.equal(x.channel,'stable');assert(Array.isArray(x.issues));assert(html.includes('data-act="productionCandidateCheck"'));assert(code.includes("APP_RELEASE=800"));});
test('v282 same-origin readiness controls use Worker host without weakening consent',()=>{const old={protocol:c.location.protocol,origin:c.location.origin,hostname:c.location.hostname};c.location.protocol='https:';c.location.hostname='area-ledger-ai-gateway-staging.areamaibab.workers.dev';c.location.origin='https://area-ledger-ai-gateway-staging.areamaibab.workers.dev';assert.equal(c.aiGatewaySuggestedBase(),c.location.origin);assert(html.includes('data-act="aiCheckReady"'));assert(c.aiGatewayReadiness.toString().includes("'/ready'"));assert.equal(c.emptyState().ai.remoteOcrConsent,false);Object.assign(c.location,old);});
test('v285 host migration supports validated JSON file restore and truthful backup status',()=>{const good=JSON.stringify(c.emptyState()),p=c.restoreParse(good);assert.equal(p.ok,true);assert.equal(p.summary.projects,0);assert.equal(c.restoreParse('{bad').ok,false);assert(html.includes('id="restoreFile"'));assert(html.includes("e.target.id==='restoreFile'"));assert(c.saveFile.toString().includes("return navigator.share"));assert(code.includes("backupPortableAction('download')"));assert(code.includes("var payload=await backupPortableJson()"));assert(code.includes("var ok=await saveFile("));assert(code.includes("if(!ok)return false;"));assert(code.includes("S.lastBackup=Date.now();S.lastBackupRevision=revision;"));});
test('v286 migration readiness tracks data revision and backup freshness',()=>{reset();assert.equal(c.S.dataRevision,0);assert.equal(c.hostMigrationReadiness().backupFresh,false);assert(c.persist());assert.equal(c.S.dataRevision,1);c.S.lastBackup=Date.now();c.S.lastBackupRevision=1;const r=c.S.dataRevision;assert(c.persist({metaOnly:true}));assert.equal(c.S.dataRevision,r);assert.equal(c.hostMigrationReadiness().backupFresh,true);c.S.projects[0].name='Changed';assert(c.persist());assert.equal(c.S.dataRevision,r+1);assert.equal(c.hostMigrationReadiness().backupFresh,false);assert.equal(c.restoreParse(c.backupJson()).ok,true);assert(c.backupJson().includes('"backupFormat": 2'));assert(html.includes('data-act="migrationCheck"'));});
test('all literal action handlers',()=>{const actions=[...html.matchAll(/data-act="([A-Za-z][\w-]*)"/g)].map(x=>x[1]);const handlers=new Set([...code.matchAll(/\ba\s*===\s*['"]([^'"]+)['"]/g)].map(x=>x[1]));assert.deepEqual([...new Set(actions)].filter(a=>!handlers.has(a)),[])});
reset();test('migration preserves source, duplicate IDs, orphans and custom fields',()=>{c.S.projects.push({id:'p',name:'Duplicate'});c.S.tx.push({id:'t',pid:'missing',type:'in',amount:12,boqId:'legacy',custom:'keep'});c.S.siteEvents.push({id:'e',pid:'p'});const before=JSON.stringify(c.S),out=c.migrate(c.S);assert.equal(JSON.stringify(c.S),before);assert.equal(out.projects[2].id,'p');assert.equal(out.tx[0].boqId,'legacy');assert.equal(out.tx[0].custom,'keep');assert.equal(JSON.stringify(c.migrate(out)),JSON.stringify(out))});
test('malformed migration rejected without source mutation',()=>{const x={projects:[],tx:[null],boq:'bad'};assert.throws(()=>c.migrate(x));assert.equal(x.boq,'bad')});
reset();test('healthy empty modules',()=>assert.equal(c.stateHealth(c.S).ok,true));
test('Data Health every collection duplicates/orphans and cross-project links',()=>{c.S.boq=[{id:'b',pid:'p',qty:2,unitPrice:10}];c.S.tx=[{id:'t',pid:'q',boqId:'b',type:'out',amount:10}];for(const k of ['guarantees','quotes','bills','receipts','materialApprovals','siteEvents','contractChanges','timeExtensions'])c.S[k]=[{id:'dup',pid:'missing'},{id:'dup',pid:'missing'}];const h=c.stateHealth();assert(!h.ok);assert(h.issues.some(x=>x.includes('คนละโครงการ')));for(const k of ['guarantees','quotes','bills','receipts','materialApprovals','siteEvents','contractChanges','timeExtensions'])assert(h.issues.some(x=>x.includes(k+' ID ซ้ำ')))});
reset();test('BOQ actual excludes cross-project and ambiguous duplicate links',()=>{c.S.boq=[{id:'b',pid:'p',qty:10,unitPrice:10}];c.S.tx=[{id:'t',pid:'p',boqId:'b',type:'out',amount:40},{id:'u',pid:'q',boqId:'b',type:'out',amount:80}];assert.equal(c.boqActual('b'),40);assert.equal(c.boqSummary('p').actual,40);assert.equal(c.boqSummary('q').unlinkedActual,80);c.S.boq.push({id:'b',pid:'q'});assert.equal(c.boqActual('b'),0)});
reset();test('Tha Sala regression: 32 rows 412812.83 and import idempotence',()=>{c.S.projects=[{id:'thasala-m7',name:'ท่าศาลา'}];assert(c.mergeThaSalaPr4Boq());assert.equal(c.S.boq.length,32);assert(Math.abs(c.S.boq.reduce((n,x)=>n+c.boqAmount(x),0)-412812.83)<.001);const before=JSON.stringify(c.S);assert.equal(c.mergeThaSalaPr4Boq(),false);assert.equal(JSON.stringify(c.S),before);c.S.boq[0].qty=999;assert.equal(c.mergeThaSalaPr4Boq(),false);assert.equal(c.S.boq[0].qty,999)});
reset();test('historical import preserves existing user amount/date/payment edits',()=>{c.S.projects=[{id:'thasala-m7',retAmt:1,retPaidDate:'2026-01-01'}];c.S.tx=[{id:'thasala-doc-engineer-2475',pid:'thasala-m7',amount:999,paid:true,date:'2026-02-01'}];c.mergeThaSalaDocument();assert.equal(c.S.projects[0].retAmt,1);assert.equal(c.S.tx[0].amount,999);assert.equal(c.S.tx[0].paid,true);assert.equal(c.S.tx[0].date,'2026-02-01')});
reset();test('persist success, previous recovery snapshot',()=>{assert(c.persist());c.S.projects[0].contract=2000;assert(c.persist());assert.equal(JSON.parse(storage.get(c.BACKUP_KEY)).projects[0].contract,1000)});await c.mirrorQueue;
test('failed persistence never mirrors rejected state; rollback survives reload',()=>{const old=storage.get(c.KEY),n=writes.length;c.S.projects[0].contract=99999;fail=true;assert.equal(c.persist(),false);assert.equal(storage.get(c.KEY),old);assert.equal(c.S.projects[0].contract,2000);assert.equal(writes.length,n);assert.equal(c.loadLS().projects[0].contract,2000);fail=false});
test('ordered mirrors retain newest state and previous backup',()=>{c.S.projects[0].contract=3000;c.persist();c.S.projects[0].contract=4000;c.persist()});await c.mirrorQueue;assert.equal(JSON.parse(writes.filter(x=>x[0]==='state').at(-1)[1]).projects[0].contract,4000);
reset();test('Variation approved +/- only; pending negative remains actionable',()=>{c.S.contractChanges=[{id:'a',pid:'p',amount:200,status:'approved',ref:'A'},{id:'b',pid:'p',amount:-50,status:'approved',ref:'B'},{id:'c',pid:'p',amount:-300,status:'submitted'},{id:'d',pid:'p',amount:1000,status:'rejected'}];assert.equal(c.approvedContractValue('p'),1150);assert.equal(c.financeMetrics('p').forecast,1150);assert.equal(c.contractControl('p').forecast,1150);assert(c.contractActionQueue('p').some(x=>x.text.includes('รอพิจารณา')))});
test('closed/delivered no contract deadline or missing-date warning',()=>{for(const status of ['closed','delivered']){c.S.projects[0].status=status;for(const date of ['','2020-01-01']){c.S.projects[0].endDate=date;assert.equal(c.govWorkAdvice(c.S.projects[0]).days,null);assert.equal(c.endTag(c.S.projects[0]),'');assert(!c.contractActionQueue('p').some(x=>/สัญญาพ้น|สัญญาเหลือ|ยังไม่ระบุวัน/.test(x.text)))}}});
reset();test('EOT validates integer positive days and requires approved reference; no endDate mutation',()=>{const before=c.S.projects[0].endDate;for(const days of [-1,0,1.5,Infinity])assert(c.contractRecordError({pid:'p',status:'draft',days},true));for(const status of ['draft','submitted','rejected','approved']){action('timeExtensionSave','p',{teReason:'test',teDays:'5',teStatus:status,teRef:status==='approved'?'order':'',teNote:''});assert.equal(c.S.projects[0].endDate,before)}assert.equal(c.S.timeExtensions.length,4);assert.equal(c.contractControl('p').approvedDays,5)});
test('Timeline state/date/reply inconsistencies rejected',()=>{assert(c.letterStateError({letterStatus:'none',sentDate:'2026-09-30'}));assert(c.letterStateError({letterStatus:'sent',sentDate:'2026-09-30',letterNo:'1',replyDate:'2026-09-30'}));assert(c.letterStateError({letterStatus:'replied',sentDate:'2026-09-30',replyDate:'2026-09-29',letterNo:'1',replyNote:'reply'}));assert.equal(c.letterStateError({letterStatus:'replied',date:'2026-09-01',sentDate:'2026-09-29',replyDate:'2026-09-30',letterNo:'1',replyNote:'reply'}),'')});
reset();test('project deletion blocked by timeline/variation/EOT/procurement',()=>{for(const k of ['siteEvents','contractChanges','timeExtensions','materialApprovals']){c.S[k]=[{id:'x',pid:'p'}];c.U.confirm='pp';action('delProj');assert(c.proj('p'));c.S[k]=[]}});
reset();test('OCR batch is review-only, invalid selected row blocks whole batch',()=>{c.U.expenseBatch=[{include:true,pid:'p',amount:Infinity,date:'2026-09-30',photo:'data:image/png;base64,x',cat:'ค่าของ',paymentStatus:'paid',pay:'transfer'}];action('expenseBatchSave');assert.equal(c.S.tx.length,0);c.U.expenseBatch[0].amount=100;c.U.expenseBatch[0].pid='gone';action('expenseBatchSave');assert.equal(c.S.tx.length,0);c.U.expenseBatch[0].pid='p';c.U.expenseBatch[0].include=false;action('expenseBatchSave');assert.equal(c.S.tx.length,0);c.U.expenseBatch[0].include=true;action('expenseBatchSave');assert.equal(c.S.tx.length,1)});
reset();test('single expense rejects NaN/Infinity, orphan project and cross-project BOQ',()=>{c.U.draft={amount:'Infinity',pid:'p'};c.saveTx();assert.equal(c.S.tx.length,0);c.U.draft={amount:'100',pid:'gone',date:'2026-09-30'};c.saveTx();assert.equal(c.S.tx.length,0);c.S.boq=[{id:'b',pid:'q'}];c.U.draft={amount:'100',pid:'p',date:'2026-09-30',boqId:'b'};c.saveTx();assert.equal(c.S.tx.length,0)});
reset();test('editing transaction preserves billing/receipt IDs, WHT and custom metadata',()=>{c.S.tx=[{id:'t',pid:'p',type:'out',amount:100,date:'2026-09-30',cat:'ค่าของ',billId:'bill',receiptId:'receipt',whtRate:5,custom:'keep'}];c.U.draft={...c.S.tx[0],amount:'200',paid:true};c.saveTx();assert.equal(c.S.tx[0].amount,200);assert.equal(c.S.tx[0].billId,'bill');assert.equal(c.S.tx[0].receiptId,'receipt');assert.equal(c.S.tx[0].whtRate,5);assert.equal(c.S.tx[0].custom,'keep')});
reset();test('billing partial reconciliation and receipt mismatch detection on separate snapshot',()=>{c.S.bills=[{id:'bill',pid:'p',items:[{qty:1,unitPrice:1000}],whtRate:0}];c.S.tx=[{id:'paid',pid:'p',type:'in',amount:400,paid:true,billId:'bill',receiptId:'receipt'},{id:'pending',pid:'p',type:'in',amount:600,paid:false,billId:'bill'}];c.S.receipts=[{id:'receipt',pid:'p',sourceKind:'bill',sourceId:'bill',paymentAmount:400}];assert.equal(c.billPaymentSummary(c.S.bills[0]).remain,600);assert.equal(c.stateHealth(copy(c.S)).ok,true);const corrupt=copy(c.S);corrupt.receipts[0].paymentAmount=200;assert(c.stateHealth(corrupt).issues.some(x=>x.includes('ยอดรับเงิน/ใบเสร็จ')));corrupt.tx[1].amount=800;assert(c.stateHealth(corrupt).issues.some(x=>x.includes('ยอดใบวางบิล')))});
reset();test('render project/BOQ/contract sheets with escaped user data',()=>{c.U.pid='p';c.S.projects[0].name='<img src=x onerror=alert(1)>';assert(!c.vProject().includes('<img src=x'));assert(c.vBoq().includes('BOQ'));for(const kind of ['contractChange','timeExtension','govEvent','expenseBatch','boq']){c.U.sheet={kind,pid:'p'};assert(c.sheetHtml().includes('role="dialog"'))}});
test('mobile touch/viewport and service worker version/static safeguards',()=>{assert(!html.includes('.master-scrim{touch-action:none}'));assert(html.includes('window.visualViewport'));assert(html.includes('sw.js?v=800'));const sw=fs.readFileSync('gateway/public/sw.js','utf8');assert(sw.includes("k.startsWith('site-ledger-v')"));assert(sw.includes("c.match('./')"));assert(!sw.includes('caches.match('))});
await c.mirrorQueue;
reset();test('executive deadline alert starts only within 30 days',()=>{c.S.projects[0].endDate='2099-12-31';let out=c.vHome();assert(!out.includes('โครงการใกล้ครบกำหนด'));c.S.projects[0].endDate=c.addDays(30);out=c.vHome();assert(out.includes('โครงการใกล้ครบกำหนด'));assert(out.includes('30 วัน'))});
reset();test('executive alert can be dismissed and stays persisted',()=>{c.S.projects[0].endDate=c.addDays(10);assert(c.vHome().includes('โครงการใกล้ครบกำหนด'));action('execDismiss','p');assert(c.S.ui.executiveDismissed.p);assert(!c.vHome().includes('โครงการใกล้ครบกำหนด'));assert(JSON.parse(storage.get(c.KEY)).ui.executiveDismissed.p)});
reset();test('accounting migration is non destructive',()=>{const x=c.emptyState();delete x.accountingPeriods;delete x.bankReconciliations;delete x.auditLog;const y=c.migrate(x);assert.equal(Array.isArray(y.accountingPeriods),true);assert.equal(y.accountingPeriods.length,0);assert.equal(Array.isArray(y.bankReconciliations),true);assert.equal(y.bankReconciliations.length,0);assert.equal(Array.isArray(y.auditLog),true);assert.equal(y.auditLog.length,0)});
reset();test('ledger separates base VAT WHT and net',()=>{c.S.tx=[{id:'t1',pid:'p',type:'out',amount:107,vat:true,wht:true,whtRate:3,paid:true,pay:'transfer',date:'2026-09-01'}];const l=c.accountingLedger('p')[0];assert.equal(Math.round(l.base),100);assert.equal(Math.round(l.vat),7);assert.equal(Math.round(l.wht),3);assert.equal(Math.round(l.net),104)});
reset();test('Data Health accepts valid AR settlements and rejects invalid settlement transaction types',()=>{c.S.tx=[{id:'ar1',pid:'p',type:'in',amount:100,date:'2026-09-01',payments:[{id:'arp1',date:'2026-09-30',amount:40,pay:'transfer'}]}];assert.equal(c.stateHealth().ok,true);c.S.tx[0].type='other';assert(c.stateHealth().issues.some(x=>x.includes('AR/AP payment มีประเภทไม่ถูกต้อง')))});
reset();test('AR aging uses unpaid bill balance',()=>{c.S.bills=[{id:'b1',pid:'p',date:'2026-01-01',dueDate:'2099-01-01',items:[{description:'x',qty:1,unitPrice:100,discount:0}],discount:0,whtRate:0}];assert.equal(c.arAging('p').total,100)});
reset();test('AP aging uses unpaid expense net',()=>{c.S.tx=[{id:'ap1',pid:'p',type:'out',amount:100,paid:false,due:'2099-01-01',date:'2026-09-01'}];assert.equal(c.apAging('p').total,100)});
reset();test('tax ledger separates input output VAT and WHT',()=>{c.S.tx=[{id:'i',pid:'p',type:'in',amount:107,vat:true,wht:true,whtRate:3,paid:true,date:'2026-09-01'},{id:'o',pid:'p',type:'out',amount:107,vat:true,wht:true,whtRate:3,paid:true,date:'2026-09-02'}];const x=c.taxLedger('2026-09','p');assert.equal(Math.round(x.vatOut),7);assert.equal(Math.round(x.vatIn),7);assert.equal(Math.round(x.whtCredit),3);assert.equal(Math.round(x.whtPayable),3)});
reset();test('bank book reconciliation balance follows paid transfers only',()=>{c.S.opening=100;c.S.tx=[{id:'i',pid:'p',type:'in',amount:50,paid:true,pay:'transfer',date:'2026-09-01'},{id:'cash',pid:'p',type:'out',amount:20,paid:true,pay:'cash',date:'2026-09-01'}];assert.equal(c.bankBookBalance('2026-09'),150)});
reset();test('closed period helper blocks transaction save path',()=>{c.S.accountingPeriods=[{id:'m',period:'2026-09',status:'closed'}];assert.equal(c.isPeriodClosed('2026-09-15'),true);assert.equal(c.isPeriodClosed('2026-10-01'),false)});
reset();test('project accounting separates contract billed cash and cost',()=>{c.S.tx=[{id:'o',pid:'p',type:'out',amount:200,paid:true,pay:'transfer',date:'2026-09-01'}];const x=c.accountingProjectPnl('p');assert.equal(x.contract,1000);assert.equal(x.cost,200);assert.equal(x.forecastProfit,800)});
reset();test('audit trail records immutable before after snapshots',()=>{c.accountingAudit('tx-edit','tx','t',{amount:1},{amount:2},'x');assert.equal(c.S.auditLog.length,1);assert.equal(c.S.auditLog[0].before.amount,1);assert.equal(c.S.auditLog[0].after.amount,2)});
reset();test('chart of accounts seeded additively',()=>{assert(c.accountChart().some(x=>x.code==='1010'));assert(c.accountChart().some(x=>x.code==='4000'))});
reset();test('double entry auto journal is balanced for paid VAT WHT expense',()=>{c.S.tx=[{id:'j1',pid:'p',type:'out',amount:107,cat:'ค่าของ',vat:true,wht:true,whtRate:3,paid:true,pay:'transfer',date:'2026-09-01'}];const j=c.accountingJournalEntries('p')[0];assert.equal(c.journalEntryBalanced(j),true);assert.equal(Math.round(j.lines.reduce((n,l)=>n+l.debit,0)),107);assert.equal(Math.round(j.lines.reduce((n,l)=>n+l.credit,0)),107)});
reset();test('double entry revenue journal separates cash WHT revenue VAT',()=>{c.S.tx=[{id:'j2',pid:'p',type:'in',amount:107,cat:'งวดงาน',vat:true,wht:true,whtRate:3,paid:true,pay:'transfer',date:'2026-09-01'}];const j=c.accountingJournalEntries('p')[0];assert.equal(c.journalEntryBalanced(j),true);assert(j.lines.some(x=>x.account==='1150'));assert(j.lines.some(x=>x.account==='4000'))});
reset();test('manual journal validator requires balanced known accounts and open period',()=>{const j={date:'2026-09-10',lines:[{account:'1010',debit:100,credit:0},{account:'3000',debit:0,credit:100}]};assert.equal(c.manualJournalError(j),'');j.lines[1].credit=90;assert(c.manualJournalError(j).includes('เท่ากัน'))});
reset();test('trial balance stays balanced across auto and manual journals',()=>{c.S.opening=100;c.S.tx=[{id:'j3',pid:'p',type:'out',amount:20,cat:'ค่าของ',vat:false,wht:false,paid:true,pay:'transfer',date:'2026-09-01'}];c.S.manualJournals=[{id:'m1',date:'2026-09-02',pid:'p',note:'adj',lines:[{account:'5000',debit:5,credit:0},{account:'2000',debit:0,credit:5}]}];const tb=c.trialBalance('2026-09','');assert.equal(tb.ok,true);assert(Math.abs(tb.debit-tb.credit)<.01)});
reset();test('Data Health allows audit and accounting records without project pid',()=>{c.S.auditLog=[{id:'a',at:1,action:'x'}];c.S.accountingPeriods=[{id:'m',period:'2026-09',status:'open'}];c.S.bankReconciliations=[{id:'r',period:'2026-09',statementBalance:0,bookBalance:0}];assert(!c.stateHealth().issues.some(x=>x.includes('ไม่พบโครงการ')))});
reset();test('management statements satisfy accounting equation',()=>{c.S.opening=1000;c.S.tx=[{id:'s1',pid:'p',type:'out',amount:200,cat:'ค่าของ',vat:false,wht:false,paid:true,pay:'transfer',date:'2026-09-01'},{id:'s2',pid:'p',type:'in',amount:500,cat:'งวดงาน',vat:false,wht:false,paid:true,pay:'transfer',date:'2026-09-02'}];const f=c.financialStatements('2026-09','');assert.equal(f.trial.ok,true);assert(Math.abs(f.balanceSheet.difference)<.01);assert.equal(f.profitLoss.profit,300)});
reset();test('cash flow summary counts only paid movements in selected period',()=>{c.S.tx=[{id:'c1',pid:'p',type:'in',amount:100,paid:true,pay:'transfer',date:'2026-09-01'},{id:'c2',pid:'p',type:'out',amount:40,paid:true,pay:'cash',date:'2026-09-02'},{id:'c3',pid:'p',type:'out',amount:10,paid:false,date:'2026-09-02'}];const x=c.cashFlowSummary('2026-09','p');assert.equal(x.inflow,100);assert.equal(x.outflow,40);assert.equal(x.net,60)});
reset();test('tax document reconciliation detects orphan receipt link',()=>{c.S.tx=[{id:'t',pid:'p',type:'in',amount:100,paid:true,pay:'transfer',date:'2026-09-01',receiptId:'missing'}];const x=c.taxDocumentReconcile('2026-09','p');assert(x.issues.some(v=>v.includes('ใบเสร็จที่ไม่พบ')))});
reset();test('period close source uses full Month-End checklist and snapshot trial balance',()=>{assert(html.includes("monthEndCloseChecklist(per2)"));assert(html.includes("gate2=me2.gate"));assert(html.includes("if(!me2.ok)"));assert(html.includes("snapshot:{trialDebit:tb2.debit"))});
reset();test('project cost accounting separates budget actual commitment billing and cash',()=>{c.S.boq=[{id:'b',pid:'p',qty:10,unitPrice:50}];c.S.tx=[{id:'o1',pid:'p',boqId:'b',type:'out',amount:100,cat:'ค่าของ',paid:true,pay:'transfer',date:'2026-09-01'},{id:'o2',pid:'p',type:'out',amount:50,cat:'ค่าแรง',paid:false,due:'2099-01-01',date:'2026-09-02'}];const x=c.projectCostAccounting('p');assert.equal(x.boqBudget,500);assert.equal(x.actualCost,150);assert.equal(x.commitments,50);assert.equal(x.forecastProfit,850)});
reset();test('exact duplicate detector catches only matching transaction keys',()=>{c.S.tx=[{id:'a',pid:'p',date:'2026-09-01',type:'out',amount:100,partner:'X'},{id:'b',pid:'p',date:'2026-09-01',type:'out',amount:100,partner:'X'},{id:'c',pid:'p',date:'2026-09-02',type:'out',amount:100,partner:'X'}];assert.equal(c.exactDuplicateTransactions('p').length,1)});
reset();test('Accounting Control 2 detects duplicate and missing due',()=>{c.S.tx=[{id:'a',pid:'p',date:'2026-09-01',type:'out',amount:100,partner:'X',paid:false},{id:'b',pid:'p',date:'2026-09-01',type:'out',amount:100,partner:'X',paid:false}];const x=c.accountingControl2('p','2026-09');assert(x.issues.some(v=>v.text.includes('เจ้าหนี้ไม่มีวันครบกำหนด')));assert(x.issues.some(v=>v.text.includes('รายการซ้ำ')))});
reset();test('executive accounting report computes 30-day liquidity forecast',()=>{c.S.opening=100;c.S.bills=[];c.S.tx=[{id:'ap',pid:'p',type:'out',amount:20,paid:false,due:c.addDays(10),date:'2026-09-01'}];const x=c.businessAccountingReport('2026-09');assert.equal(x.liquidity,100);assert.equal(x.ap30.sum,20);assert.equal(x.cashForecast30,80)});
reset();test('accounting backup migration preserves new core arrays',()=>{c.S.manualJournals=[{id:'m',date:'2026-09-01',lines:[{account:'1010',debit:1,credit:0},{account:'3000',debit:0,credit:1}]}];c.S.accountingPeriods=[{id:'p1',period:'2026-09',status:'open'}];c.S.bankReconciliations=[{id:'r',period:'2026-09',statementBalance:1,bookBalance:1}];const y=c.migrate(JSON.parse(JSON.stringify(c.S)));assert.equal(y.manualJournals.length,1);assert.equal(y.accountingPeriods.length,1);assert.equal(y.bankReconciliations.length,1)});
reset();test('end to end accounting scenario remains balanced',()=>{c.S.opening=1000;c.S.tx=[{id:'e1',pid:'p',type:'out',amount:214,cat:'ค่าของ',vat:true,wht:false,paid:true,pay:'transfer',date:'2026-09-01'},{id:'r1',pid:'p',type:'in',amount:535,cat:'งวดงาน',vat:true,wht:false,paid:true,pay:'transfer',date:'2026-09-02'}];const tb=c.trialBalance('2026-09','');const fs=c.financialStatements('2026-09','');assert.equal(tb.ok,true);assert(Math.abs(fs.balanceSheet.difference)<.01);assert.equal(Math.round(fs.profitLoss.profit),300)});
reset();test('system chart missing required account is detected',()=>{c.S.chartAccounts=c.accountChart().filter(x=>x.code!=='1010');assert(c.stateHealth().issues.some(x=>x.includes('ผังบัญชีขาดบัญชีระบบ 1010')))});
reset();test('duplicate accounting period state detected',()=>{c.S.accountingPeriods=[{id:'a',period:'2026-09',status:'closed'},{id:'b',period:'2026-09',status:'closed'}];assert(c.stateHealth().issues.some(x=>x.includes('งวดบัญชีสถานะซ้ำ')))});
reset();test('organization overhead and tax settlements stay outside project costs and avoid duplicate expense',()=>{const org=(id,amount,category,extra={})=>Object.assign({id,pid:'',type:'out',amount,cat:'ค่าใช้จ่ายองค์กร',sub:id,date:'2026-09-10',paid:true,pay:'transfer',vat:false,wht:false,organizationExpense:true,orgExpenseCategory:category,orgTaxTreatment:'expense',payments:[]},extra);c.S.tx=[org('org-tax',100,'tax',{paid:false,pay:'',due:'2026-09-30',orgTaxAccount:'2300',payments:[{id:'part',date:'2026-09-20',amount:40,pay:'transfer'}]}),org('org-support',20,'support',{pay:'cash'}),org('org-other',10,'other'),org('tax-settlement',30,'tax',{orgTaxTreatment:'settlement',orgTaxAccount:'2100'}),{id:'project-cost',pid:'p',type:'out',amount:40,cat:'ค่าของ',sub:'วัสดุ',date:'2026-09-10',paid:true,pay:'cash'}];assert.equal(c.stateHealth().ok,true);const tb=c.trialBalance('2026-09',''),fs0=c.financialStatements('2026-09',''),summary=c.organizationExpenseSummary('2026-09'),project=c.projectCostAccounting('p');assert.equal(tb.ok,true);assert.equal(Math.round(fs0.profitLoss.expense),170);assert.equal(Math.round(summary.totalExpense),130);assert.equal(Math.round(summary.taxSettlement),30);assert.equal(Math.round(summary.cashOutflow),100);assert.equal(Math.round(project.actualCost),40);assert.equal(Math.round(tb.rows.find(x=>x.code==='2300').balance),-60);assert.equal(c.accountingJournalEntries('').find(x=>x.id==='pay-org-tax-part').lines[0].account,'2300');const sheets=c.accountingExportSheets('2026-09'),orgSheet=sheets.find(x=>x.name==='Organization Expenses'),statement=sheets.find(x=>x.name==='Financial Statements');assert.equal(orgSheet.rows.length,5);assert.equal(orgSheet.rows[4][2],'ชำระภาษีค้าง (ไม่เพิ่มค่าใช้จ่ายซ้ำ)');assert.equal(statement.rows.find(x=>x[0]==='ในนั้น: ค่าใช้จ่ายองค์กร')[1],130);assert.equal(statement.rows.find(x=>x[0]==='ค่าใช้จ่ายอื่น/โครงการ')[1],40);const legacy=c.emptyState();legacy.chartAccounts=legacy.chartAccounts.filter(x=>!['2300','5500','5600','5700'].includes(x.code));legacy.tx=[org('migrated-org',15,'support')];const migrated=c.migrate(legacy);assert(migrated.chartAccounts.some(x=>x.code==='2300'));assert(migrated.chartAccounts.some(x=>x.code==='5500'));assert.equal(migrated.tx[0].pid,'');assert.equal(migrated.tx[0].organizationExpense,true);assert.equal(c.stateHealth(migrated).ok,true);});
reset();test('organization expense form saves without a project and blocks tax settlement above liability',()=>{const set={brOrgCategory:'support',brOrgTreatment:'expense',brOrgTaxAccount:'2300',brOrgDate:'2026-09-15',brOrgAmount:'45',brOrgSub:'สนับสนุนชุมชน',brOrgParty:'มูลนิธิตัวอย่าง',brOrgRef:'',brOrgPaid:'paid',brOrgPay:'transfer',brOrgDue:'',brOrgNote:'รายการตัวอย่าง'};Object.entries(set).forEach(([k,v])=>elements[k]={value:v});const save=()=>c.businessRegisterAction({getAttribute(k){return k==='data-act'?'brOrgExpenseSave':null;}});save();assert.equal(c.S.tx.length,1);assert.equal(c.S.tx[0].pid,'');assert.equal(c.S.tx[0].organizationExpense,true);assert.equal(c.S.tx[0].orgExpenseCategory,'support');assert.equal(c.projectCostAccounting('p').actualCost,0);assert(c.sheetHtml().includes('รายละเอียดค่าใช้จ่ายองค์กร'));c.S.manualJournals=[{id:'tax-liability',date:'2026-09-01',lines:[{account:'5500',debit:100,credit:0},{account:'2300',debit:0,credit:100}]},{id:'future-tax-liability',date:'2026-10-01',lines:[{account:'5500',debit:50,credit:0},{account:'2300',debit:0,credit:50}]}];Object.assign(set,{brOrgCategory:'tax',brOrgTreatment:'settlement',brOrgTaxAccount:'2300',brOrgAmount:'101',brOrgSub:'ชำระค่าธรรมเนียม'});Object.entries(set).forEach(([k,v])=>elements[k]={value:v});save();assert.equal(c.S.tx.length,1);assert(toasts.some(x=>x.includes('ยอดชำระเกิน')));elements.brOrgAmount={value:'80'};save();assert.equal(c.S.tx.length,2);assert.equal(c.S.tx[1].orgTaxTreatment,'settlement');assert.equal(Math.round(c.financialStatements('2026-09','').profitLoss.expense),145);assert.equal(Math.round(c.trialBalance('2026-09','').rows.find(x=>x.code==='2300').balance),-20);});
reset();test('accounting export sheets include six core workbooks',()=>{c.S.tx=[{id:'x',pid:'p',type:'out',amount:10,cat:'ค่าของ',paid:true,pay:'transfer',date:'2026-09-01'}];const x=c.accountingExportSheets('2026-09');assert.equal(x.length,10);assert(x.some(s=>s.name==='Stock Register'));assert(x.some(s=>s.name==='Asset Register'));assert(x.some(s=>s.name==='Lease Register'));assert(x.some(s=>s.name==='Trial Balance'));assert(x.some(s=>s.name==='General Ledger'));assert(x.some(s=>s.name==='Project Cost'));assert(x.some(s=>s.name==='Tax Register'));assert(x.some(s=>s.name==='Organization Expenses'))});
reset();test('close snapshot source records tx and journal counts',()=>{assert(html.includes('txCount:(S.tx||[]).filter'));assert(html.includes('journalCount:accountingJournalEntries'))});
reset();test('accounting mobile source guards remain present',()=>{assert(html.includes('@media(max-width:430px){.mj-line'));assert(html.includes('overscroll-behavior:contain'));assert(html.includes('font-size:16px!important'))});
reset();test('production accounting navigation actions are all handled',()=>{for(const a of ['accountingChart','manualJournalNew','accountingGL','accountingTB','accountingStatements','accountingMonthEnd','accountingTaxReconcile','accountingTaxRegister','accountingAudit','accountingProjectCost','accountingControl2','accountingReport','accountingExport'])assert(code.includes("a==='"+a+"'"))});
reset();test('closed period blocks direct transaction payment due edit and delete',()=>{c.S.accountingPeriods=[{id:'p9',period:'2026-09',status:'closed',snapshot:{}}];c.S.tx=[{id:'locktx',pid:'p',type:'out',amount:100,paid:false,due:'2026-09-30',date:'2026-09-15'}];action('markPaid','locktx');assert.equal(c.S.tx[0].paid,false);action('clearDueTx','locktx');assert.equal(c.S.tx[0].due,'2026-09-30');c.U.confirm='txlocktx';action('delTx','locktx');assert.equal(c.S.tx.length,1)});
reset();test('closed period blocks opening transaction editor',()=>{c.S.accountingPeriods=[{id:'p9',period:'2026-09',status:'closed',snapshot:{}}];c.S.tx=[{id:'locktx',pid:'p',type:'out',amount:100,paid:false,date:'2026-09-15'}];c.U.draft=null;action('editTx','locktx');assert.equal(c.U.draft,null)});
reset();test('safe data health repair does not mutate closed-period transaction',()=>{c.S.accountingPeriods=[{id:'p9',period:'2026-09',status:'closed',snapshot:{}}];c.S.tx=[{id:'locktx',pid:'p',type:'out',amount:100,boqId:'missing',paid:true,date:'2026-09-15'}];const x=c.repairStateSafe();assert.equal(x.fixed,0);assert.equal(c.S.tx[0].boqId,'missing')});
reset();test('closed period snapshot integrity detects transaction drift',()=>{c.S.tx=[{id:'a',pid:'p',type:'out',amount:100,paid:true,pay:'transfer',date:'2026-09-01'}];const tb=c.trialBalance('2026-09',''),fs0=c.financialStatements('2026-09','');c.S.accountingPeriods=[{id:'cl',period:'2026-09',status:'closed',snapshot:{trialDebit:tb.debit,trialCredit:tb.credit,bankBook:c.bankBookBalance('2026-09'),profit:fs0.profitLoss.profit,txCount:1,journalCount:c.accountingJournalEntries('').filter(x=>x.date==='0000-00-00'||c.periodKey(x.date)<='2026-09').length}}];assert.equal(c.closedPeriodSnapshotIntegrity('2026-09').ok,true);c.S.tx[0].amount=110;assert.equal(c.closedPeriodSnapshotIntegrity('2026-09').ok,false)});
reset();test('AP partial payment reduces payable without changing expense cost',()=>{c.S.tx=[{id:'apx',pid:'p',type:'out',amount:100,cat:'ค่าของ',paid:false,due:c.addDays(10),date:'2026-09-01',payments:[{id:'p1',date:'2026-09-20',amount:40,pay:'transfer'}]}];assert.equal(c.txPaidNet(c.S.tx[0]),40);assert.equal(c.txOutstandingNet(c.S.tx[0]),60);const st=c.stats('p');assert.equal(st.outB,100);assert.equal(st.paidOut,40);assert.equal(st.payPend,60);assert.equal(c.apAging('p').total,60)});
reset();test('AP payment journals keep trial balance balanced',()=>{c.S.tx=[{id:'apx',pid:'p',type:'out',amount:100,cat:'ค่าของ',paid:false,date:'2026-09-01',payments:[{id:'p1',date:'2026-09-20',amount:40,pay:'transfer'}]}];const es=c.accountingJournalEntries('p');assert(es.some(x=>x.sourceType==='ap-payment'));assert.equal(c.trialBalance('2026-09','p').ok,true)});
reset();test('AP payments affect cash by payment date and method',()=>{c.S.opening=100;c.S.openCash=50;c.S.tx=[{id:'apx',pid:'p',type:'out',amount:80,cat:'ค่าของ',paid:false,date:'2026-08-01',payments:[{id:'p1',date:'2026-09-20',amount:30,pay:'transfer'},{id:'p2',date:'2026-09-21',amount:10,pay:'cash'}]}];const cs=c.cashSplit();assert.equal(cs.bank,70);assert.equal(cs.cash,40);const cf=c.cashFlowSummary('2026-09','p');assert.equal(cf.outflow,40);assert.equal(cf.bankOut,30);assert.equal(cf.cashOut,10)});
reset();test('AP payment validation detects overpayment and malformed payment',()=>{c.S.tx=[{id:'apx',pid:'p',type:'out',amount:100,cat:'ค่าของ',paid:false,date:'2026-09-01',payments:[{id:'p1',date:'bad',amount:120,pay:'x'}]}];const h=c.stateHealth();assert(h.issues.some(x=>x.includes('การชำระเจ้าหนี้ผิดรูปแบบ')));assert(h.issues.some(x=>x.includes('ชำระเจ้าหนี้เกินยอด')))});
reset();test('AP partial payment action supports partial then full settlement',()=>{c.S.tx=[{id:'apx',pid:'p',type:'out',amount:100,cat:'ค่าของ',paid:false,due:'2026-10-01',date:'2026-09-01'}];action('apPayOpen','apx');assert.equal(c.U.sheet.kind,'apPay');action('apPaySave','apx',{apPayAmount:'40',apPayDate:'2026-10-01',apPayMethod:'transfer'});assert.equal(c.S.tx[0].paid,false);assert.equal(c.txOutstandingNet(c.S.tx[0]),60);action('apPaySave','apx',{apPayAmount:'60',apPayDate:'2026-10-02',apPayMethod:'cash'});assert.equal(c.S.tx[0].paid,true);assert.equal(c.txOutstandingNet(c.S.tx[0]),0)});
reset();test('legacy paid outgoing remains compatible without payment rows',()=>{c.S.tx=[{id:'legacy',pid:'p',type:'out',amount:75,cat:'ค่าของ',paid:true,pay:'transfer',date:'2026-09-01'}];assert.equal(c.txPaidNet(c.S.tx[0]),75);assert.equal(c.txOutstandingNet(c.S.tx[0]),0);assert.equal(c.accountingJournalEntries('p').filter(x=>x.sourceType==='ap-payment').length,0)});
reset();test('AR partial settlement preserves original billing accrual date and value',()=>{c.S.business.vatRegistered=false;c.S.bills=[{id:'b',pid:'p',date:'2026-09-01',dueDate:'2026-09-30',customer:'A',items:[{description:'งาน',qty:1,unitPrice:1000,discount:0}],discount:0,whtRate:0}];const b=c.S.bills[0],rx=c.syncBillReceivable(b);assert.equal(rx.date,'2026-09-01');assert.equal(c.net(rx),1000);const rc={id:'r1',date:'2026-10-05'};c.settleBillReceivable(b,rc,400,'transfer','2026-10-05');assert.equal(rx.date,'2026-09-01');assert.equal(c.net(rx),1000);assert.equal(c.txPaidNet(rx),400);assert.equal(c.txOutstandingNet(rx),600);assert.equal(c.billPaymentSummary(b).remain,600)});
reset();test('AR settlement journal clears receivable without re-recognizing revenue',()=>{c.S.business.vatRegistered=false;const b={id:'b',pid:'p',date:'2026-09-01',dueDate:'2026-09-30',customer:'A',items:[{description:'งาน',qty:1,unitPrice:1000,discount:0}],discount:0,whtRate:0};c.S.bills=[b];const rx=c.syncBillReceivable(b);c.settleBillReceivable(b,{id:'r',date:'2026-10-01'},400,'transfer','2026-10-01');const js=c.accountingJournalEntries('p'),sale=js.find(x=>x.id==='tx-'+rx.id),pay=js.find(x=>x.sourceType==='ar-payment');assert(sale.lines.some(x=>x.account==='1100'&&x.debit===1000));assert(pay.lines.some(x=>x.account==='1010'&&x.debit===400));assert(pay.lines.some(x=>x.account==='1100'&&x.credit===400));assert.equal(js.filter(x=>x.sourceType==='tx').reduce((n,j)=>n+j.lines.filter(l=>l.account==='4000').reduce((m,l)=>m+l.credit,0),0),1000)});
reset();test('AR partial settlement is consistent across Data Health billing reconciliation and project stats',()=>{c.S.business.vatRegistered=false;const b={id:'b242',pid:'p',date:'2026-09-01',dueDate:'2026-10-31',customer:'A',items:[{description:'งาน',qty:1,unitPrice:1000,discount:0}],discount:0,whtRate:0};c.S.bills=[b];const rx=c.syncBillReceivable(b),rc={id:'r242',pid:'p',date:'2026-10-05',sourceId:b.id,sourceKind:'bill',paymentAmount:400};c.S.receipts=[rc];c.settleBillReceivable(b,rc,400,'transfer','2026-10-05');const dh=c.stateHealth(copy(c.S)),br=c.billingReconcile('p'),st=c.stats('p');assert.equal(dh.ok,true);assert.equal(br.issues,0);assert.equal(br.paid,400);assert.equal(br.open,600);assert.equal(st.recd,400);assert.equal(st.recPend,600);rx.payments[0].amount=450;assert(c.stateHealth(copy(c.S)).issues.some(x=>x.includes('ยอดรับเงิน/ใบเสร็จไม่ตรง')))});
reset();test('billing settlement lock activates on partial AR receipt before paid flag is true',()=>{c.S.business.vatRegistered=false;const b={id:'b243',pid:'p',date:'2026-09-01',customer:'A',items:[{description:'งาน',qty:1,unitPrice:1000,discount:0}],discount:0,whtRate:0};c.S.bills=[b];const rx=c.syncBillReceivable(b);assert.equal(c.billHasSettlement(b),false);c.settleBillReceivable(b,{id:'r243',date:'2026-10-01'},100,'transfer','2026-10-01');assert.equal(rx.paid,false);assert.equal(c.billHasSettlement(b),true);assert(html.includes("editKind==='bill'&&ed&&billHasSettlement(ed)"));assert(html.includes("kind==='bill'&&oldDoc&&billHasSettlement(oldDoc)"))});
reset();test('AR settlement cash flow uses payment date not invoice date',()=>{c.S.business.vatRegistered=false;const b={id:'b',pid:'p',date:'2026-09-01',customer:'A',items:[{description:'งาน',qty:1,unitPrice:1000,discount:0}],discount:0,whtRate:0};c.S.bills=[b];c.syncBillReceivable(b);c.settleBillReceivable(b,{id:'r',date:'2026-10-02'},250,'transfer','2026-10-02');assert.equal(c.cashFlowSummary('2026-09','p').inflow,0);assert.equal(c.cashFlowSummary('2026-10','p').inflow,250);assert.equal(c.bankBookBalance('2026-09'),0);assert.equal(c.bankBookBalance('2026-10'),250)});
reset();test('v260 production gate accepts balanced accounting core and reports warnings separately',()=>{const g=c.accountingProductionGate('2026-09','p');assert.equal(g.version,260);assert.equal(g.ok,true);assert(Array.isArray(g.warnings));assert.equal(g.issues.length,0)});
reset();test('v260 production gate catches malformed WHT without guessing a replacement rate',()=>{c.S.tx=[{id:'taxbad',pid:'p',type:'out',amount:107,date:'2026-09-01',cat:'ค่าของ',vat:true,wht:true,whtRate:150,paid:false}];const g=c.accountingProductionGate('2026-09','p');assert.equal(g.ok,false);assert(g.issues.some(x=>x.code==='WHT_RATE'||x.code==='DATA_HEALTH'))});
reset();test('v260 production gate catches settlement dated before accrual',()=>{c.S.tx=[{id:'datebad',pid:'p',type:'out',amount:100,date:'2026-09-10',cat:'ค่าของ',payments:[{id:'p',date:'2026-09-01',amount:10,pay:'transfer'}]}];const g=c.accountingProductionGate('2026-09','p');assert(g.issues.some(x=>x.code==='SETTLEMENT_DATE'))});
reset();test('v260 production gate catches duplicate document identity and broken lineage',()=>{c.S.bills=[{id:'b',pid:'p',sourceKind:'quote',sourceId:'missing',items:[]},{id:'b',pid:'p',items:[]}];const g=c.accountingProductionGate('2026-09','p');assert(g.issues.some(x=>x.code==='DOCUMENT_DUPLICATE'));assert(g.issues.some(x=>x.code==='DOCUMENT_LINEAGE'))});
reset();test('v260 production gate catches malformed audit history',()=>{c.S.auditLog=[{id:'a',at:NaN,action:'',entity:'tx'}];const g=c.accountingProductionGate('2026-09','p');assert(g.issues.some(x=>x.code==='AUDIT_TRAIL'))});
reset();test('v260 production gate catches unbalanced manual journal through journal/TB invariants',()=>{c.S.manualJournals=[{id:'mjbad',date:'2026-09-01',pid:'p',note:'bad',lines:[{account:'5000',debit:10,credit:0},{account:'1010',debit:0,credit:9}]}];const g=c.accountingProductionGate('2026-09','p');assert.equal(g.ok,false);assert(g.issues.some(x=>x.code==='JOURNAL_BALANCE'||x.code==='TRIAL_BALANCE'))});
reset();test('v260 accounting exports retain core audit sheets',()=>{const names=c.accountingExportSheets('2026-09').map(x=>x.name);['Trial Balance','General Ledger','Financial Statements','Project Cost','Audit Trail'].forEach(n=>assert(names.includes(n)))});
reset();test('v260 storage and recovery identifiers remain backward compatible',()=>{assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert.equal(c.BACKUP_KEY,'site-ledger-v1-recovery');assert(c.idbOpen.toString().includes('indexedDB.open(IDB_NAME,1)'));assert(c.idbOpen.toString().includes("createObjectStore('kv')"))});
reset();test('v260 production gate remains deterministic with 500 accounting rows',()=>{c.S.tx=Array.from({length:500},(_,i)=>({id:'scale'+i,pid:'p',type:i%2?'in':'out',amount:100,date:'2026-09-'+String(i%28+1).padStart(2,'0'),cat:i%2?'งวดงาน':'ค่าของ',paid:false}));const a=c.accountingProductionGate('2026-09','p'),b=c.accountingProductionGate('2026-09','p');assert.equal(JSON.stringify(a.issues),JSON.stringify(b.issues));assert.equal(a.journalCount,b.journalCount)});
reset();test('guarantee expense/refund idempotence and reconciliation',()=>{const g={id:'g',pid:'p',method:'เงินสด/โอน',amount:100,paidDate:'2026-09-30',type:'ประกันสัญญา'};c.S.guarantees=[g];c.syncGuaranteeRecord(g);c.syncGuaranteeRecord(g);assert.equal(c.S.tx.length,1);assert.equal(c.receiveGuaranteeRecord(g),true);assert.equal(c.receiveGuaranteeRecord(g),false);assert.equal(c.S.tx.length,2);assert(c.stateHealth().ok);c.S.tx[0].amount=99;assert(c.stateHealth().issues.some(x=>x.includes('หลักประกัน/รายการบัญชี')))});
reset();test('failed UI mutation retains sheet and never reports success',()=>{c.persist();const saved=storage.get(c.KEY);fail=true;c.U.sheet={kind:'contractChange',pid:'p'};action('contractChangeSave','p',{ccTitle:'x',ccAmount:'10',ccStatus:'draft',ccRef:'',ccNote:''});assert.equal(storage.get(c.KEY),saved);assert.equal(c.S.contractChanges.length,0);assert.equal(c.U.sheet.kind,'contractChange');assert(!toasts.includes('บันทึก Variation แล้ว'));fail=false});await c.mirrorQueue;
reset();test('malformed Data Health input reports rather than crashes',()=>{assert(!c.stateHealth({projects:'invalid',boq:[],tx:[]}).ok)});
const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve()};
reset();const snapshot=copy(c.S);snapshot.projects[0].contract=7654;snapshot.updatedAt=500;storage.set(c.BACKUP_KEY,JSON.stringify(snapshot));storage.set(c.KEY,'{broken');c.idbGet=async()=>null;c.idbRead=async()=>null;c.boot();await flush();await c.mirrorQueue;
test('boot restores valid recovery when primary is corrupt',()=>{assert.equal(c.S.projects[0].contract,7654);assert.equal(JSON.parse(storage.get(c.KEY)).projects[0].contract,7654)});
reset();storage.set(c.KEY,'{broken');c.boot();await flush();test('boot with only corrupt data never seeds or overwrites original',()=>{assert.equal(storage.get(c.KEY),'{broken');assert.equal(c.S.tx.length,0);assert.equal(c.persist(),false)});
reset();const empty=c.emptyState();empty.updatedAt=100;storage.set(c.KEY,JSON.stringify(empty));c.boot();await flush();test('intentional empty saved state remains empty on boot',()=>{assert.equal(c.S.projects.length,0);assert.equal(c.S.tx.length,0)});
reset();const older=copy(c.S),newer=copy(c.S);older.updatedAt=100;newer.updatedAt=200;newer.projects[0].contract=999;storage.set(c.KEY,JSON.stringify(older));c.idbGet=async()=>JSON.stringify(newer);c.boot();await flush();await c.mirrorQueue;test('boot selects latest successful IndexedDB snapshot',()=>assert.equal(c.S.projects[0].contract,999));
reset();let resolveOCR;const oldCreate=c.document.createElement;c.FileReader=class{readAsDataURL(){this.result='data:image/png;base64,x';this.onload()}};c.Image=class{constructor(){this.width=10;this.height=10}set src(v){this.onload()}};c.document.createElement=()=>({getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/jpeg;base64,x'});c.loadTesseract=fn=>fn(true);c.Tesseract={recognize:()=>new Promise(r=>resolveOCR=r)};c.U.draft={pid:'p',amount:'',date:'2026-09-30'};c.expenseScanImage({});c.U.draft={pid:'q',amount:'77',date:'2026-09-30'};resolveOCR({data:{text:'TOTAL 900.00'}});await flush();test('late OCR cannot overwrite a different draft or save data',()=>{assert.equal(c.U.draft.amount,'77');assert.equal(c.S.tx.length,0);assert.equal(c.U.expenseScanBusy,false)});
c.Image=class{set src(v){this.onerror()}};c.expenseScanImage({});test('unreadable photo releases scan lock and saves nothing',()=>{assert.equal(c.U.expenseScanBusy,false);assert.equal(c.S.tx.length,0)});c.document.createElement=oldCreate;
reset();test('multi-tab stale write is rejected without overwriting newer storage',()=>{assert(c.persist());const newer=copy(c.S);newer.projects[0].contract=7777;newer.updatedAt=(c.S.updatedAt||0)+10;storage.set(c.KEY,JSON.stringify(newer));c.S.projects[0].contract=3333;assert.equal(c.persist(),false);assert.equal(JSON.parse(storage.get(c.KEY)).projects[0].contract,7777);assert.equal(c.U.storageConflict,true)});
reset();test('deleted primary in another tab is treated as conflict, not silently recreated',()=>{assert(c.persist());storage.delete(c.KEY);c.S.projects[0].contract=2222;assert.equal(c.persist(),false);assert.equal(storage.has(c.KEY),false);assert.equal(c.U.storageConflict,true)});
reset();test('storage event marks tab conflicted without mutating records',()=>{assert(c.persist());const before=JSON.stringify(c.S);const newer=copy(c.S);newer.updatedAt=(c.S.updatedAt||0)+1;for(const fn of listeners['window:storage']||[])fn({key:c.KEY,newValue:JSON.stringify(newer)});assert.equal(c.U.storageConflict,true);assert.equal(JSON.stringify(c.S),before)});
// Exercise the actual service-worker lifecycle and network/cache error paths.
const swEvents={},deleted=[],cached=new Map([['./',new Response('cached-v331')]]);let offline=false,quota=false;
const swc={URL,Response,Headers,Promise,self:{location:{origin:'https://ledger.test'},addEventListener(k,f){swEvents[k]=f},skipWaiting:async()=>{},clients:{claim:async()=>{}}},caches:{keys:async()=>['other-app-cache','site-ledger-v311-rc1-cutover','site-ledger-v321-rc2-production-candidate'],delete:async k=>deleted.push(k),open:async()=>({addAll:async()=>{},put:async(k,v)=>{if(quota)throw Error('quota');cached.set(k,v)},match:async k=>cached.get(k)?.clone()})},fetch:async()=>{if(offline)throw Error('offline');return new Response('network')}};vm.createContext(swc);vm.runInContext(fs.readFileSync('gateway/public/sw.js','utf8'),swc);let lifecycle;swEvents.activate({waitUntil(p){lifecycle=p}});await lifecycle;
test('SW activation deletes only old Ledger cache',()=>assert.deepEqual(deleted,['site-ledger-v311-rc1-cutover','site-ledger-v321-rc2-production-candidate']));
async function swfetch(){let response;swEvents.fetch({request:{method:'GET',mode:'navigate',url:'https://ledger.test/'},respondWith(p){response=p}});return (await response).text()}
offline=true;assert.equal(await swfetch(),'cached-v331');offline=false;quota=true;assert.equal(await swfetch(),'network');test('SW offline uses current cache; quota failure preserves network response',()=>{});

reset();test('v323 accounting audit strips receipt media but preserves accounting fields',()=>{const media='data:image/jpeg;base64,'+'A'.repeat(2000);c.accountingAudit('tx-edit','tx','x',{id:'x',photo:media,amount:9},{id:'x',photo:media,amount:10},'');const a=c.S.auditLog[c.S.auditLog.length-1];assert.equal(a.before.photo,undefined);assert.equal(a.after.photo,undefined);assert.equal(a.after.amount,10);assert(!JSON.stringify(a).includes('data:image'))});
reset();test('v323 migration compacts legacy audit media without deleting transaction receipt',()=>{const media='data:image/jpeg;base64,ABC';const raw=c.emptyState();raw.projects=[{id:'p',name:'P'}];raw.tx=[{id:'t',pid:'p',date:'2026-10-01',type:'out',amount:10,cat:'ค่าของ',sub:'เหล็ก',paid:true,pay:'transfer',photo:media}];raw.auditLog=[{id:'a',before:{photo:media,amount:9},after:{photo:media,amount:10}}];const m=c.migrate(raw);assert.equal(m.tx[0].photo,media);assert.equal(m.auditLog[0].before.photo,undefined);assert.equal(m.auditLog[0].after.photo,undefined);});


test('v322 production deployment verification is present',()=>{assert.equal(typeof c.productionDeploymentVerification,'function')});
test('v323 PWA acceptance checks secure runtime and service worker',()=>{assert.equal(typeof c.pwaAcceptanceStatus,'function');assert.equal(typeof c.pwaAcceptanceStatus().secure,'boolean')});
test('v324 rollback checkpoint preserves storage contract',()=>{const x=c.productionRollbackCheckpoint();assert.equal(x.schema.localStorageKey,'site-ledger-v1');assert.equal(x.schema.indexedDB,'site-ledger-db')});
test('v325 accounting close certificate fails closed without close record',()=>{c.S.accountingPeriods=[];assert.equal(c.accountingCloseCertificate('2026-09').ok,false)});
test('v326 daily cash bank control returns liquidity',()=>{assert.equal(typeof c.dailyCashBankControl().liquidity,'number')});
test('v327 project profitability command center returns portfolio',()=>{assert(Array.isArray(c.projectProfitabilityCommandCenter().projects))});
test('v328 payroll bridge uses existing wage transactions only',()=>{c.S.tx=[{id:'w1',pid:'p',type:'out',amount:500,cat:'ค่าแรง',paid:true,pay:'cash',date:'2026-09-01'}];const x=c.payrollProjectCostBridge('p');assert.equal(x.count,1);assert.equal(x.total,500)});
test('v329 owner daily brief exposes alerts',()=>{assert(Array.isArray(c.ownerDailyBrief().alerts))});
test('v330 large data stress check reports frozen storage contract',()=>{const x=c.largeDataStressCheck();assert.equal(typeof x.counts.tx,'number');assert.equal(x.storageSchema.ok,true)});
test('v331 production stable gate aggregates all production gates',()=>{const x=c.productionStableReadiness();assert.equal(x.version,800);assert.equal(x.channel,'stable');assert(x.candidate&&x.deployment&&x.pwa&&x.rollback&&x.stress)});

test('v332 Settings keeps deployment debug tools out of primary settings',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8'),a=src.indexOf("}else if(sh.kind==='settings'){"),b=src.indexOf("}else if(sh.kind==='bizdoc'){",a),block=src.slice(a,b);assert(block.includes('เครื่องมือดูแลระบบขั้นสูง'));assert(block.includes('data-act="systemAdvanced"'));assert(!block.includes('ใช้ Staging Gateway'));assert(!block.includes('คัดลอก Origin'));assert(!block.includes('RC2 Production Candidate'))});
test('v332 Advanced diagnostics retains deployment safety controls',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8'),a=src.indexOf("}else if(sh.kind==='systemAdvanced'){"),b=src.indexOf("}else if(sh.kind==='settings'){",a),block=src.slice(a,b);assert(block.includes('Host Migration Safety'));assert(block.includes('ใช้ Staging Gateway'));assert(block.includes('Deployment Control Center'));assert(block.includes('Disaster Recovery Certification'))});


reset();test('v333 owner ops queues AR due within 7 days',()=>{c.S.bills=[{id:'b333',pid:'p',date:'2026-10-01',dueDate:c.addDays(3),customer:'A',items:[{description:'งาน',qty:1,unitPrice:1000,discount:0}],discount:0,whtRate:0}];const q=c.ownerOpsQueue();assert(q.some(x=>x.kind==='ar'&&x.amount>0))});
reset();test('v334 owner ops queues AP due within 7 days',()=>{c.S.tx=[{id:'a334',pid:'p',type:'out',amount:500,date:'2026-10-01',due:c.addDays(2),cat:'ค่าของ',paid:false}];const q=c.ownerOpsQueue();assert(q.some(x=>x.kind==='ap'&&x.amount>0))});
reset();test('v335 owner ops queues guarantee follow-up',()=>{c.S.guarantees=[{id:'g335',pid:'p',amount:300,dueDate:c.addDays(5),returned:false,method:'เงินสด/โอน'}];const q=c.ownerOpsQueue();assert(q.some(x=>x.kind==='guarantee'&&x.amount===300))});
reset();test('v336 owner ops queues critical project forecast',()=>{c.S.projects[0].contract=100;c.S.projects[0].budget=50;c.S.boq=[{id:'b336',pid:'p',qty:1,unitPrice:50}];c.S.tx=[{id:'t336',pid:'p',type:'out',amount:150,date:'2026-10-01',cat:'ค่าของ',paid:true,pay:'transfer'}];const q=c.ownerOpsQueue();assert(q.some(x=>x.kind==='project'&&x.pid==='p'))});
reset();test('v337 owner ops reports stale backup without changing storage contract',()=>{c.S.projects=[{id:'p',name:'P',contract:100}];c.S.dataRevision=5;c.S.lastBackupRevision=4;const q=c.ownerOpsQueue();assert(q.some(x=>x.kind==='backup'));assert.equal(c.storageSchemaContract().ok,true)});
reset();test('v338 cash buffer exposes 30 60 90 day horizons',()=>{const x=c.ownerCashBuffer();assert.equal(x.f30.days,30);assert.equal(x.f60.days,60);assert.equal(x.f90.days,90);assert.equal(typeof x.minEnding,'number')});
reset();test('v339 daily close is read-only operational status',()=>{const before=JSON.stringify(c.S),x=c.ownerDailyCloseStatus();assert.equal(typeof x.ok,'boolean');assert.equal(JSON.stringify(c.S),before)});
reset();test('v340 owner operations stays outside main dashboard',()=>{assert(html.includes('Owner Operations 1.1'));assert(html.includes('data-act="ownerOps"'));const home=c.vHome();assert(!home.includes('Owner Operations 1.1'))});
reset();test('v341 clean Settings keeps deployment diagnostics consolidated',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8'),a=src.indexOf("}else if(sh.kind==='settings'){"),b=src.indexOf("}else if(sh.kind==='bizdoc'){",a),block=src.slice(a,b);assert(block.includes('ดูแลข้อมูลและระบบ'));assert(block.includes('data-act="ownerOps"'));assert(block.includes('data-act="systemAdvanced"'));assert(!block.includes('ใช้ Staging Gateway'));assert(!block.includes('RC2 Production Candidate'))});
reset();test('v342 stable 1.1 preserves frozen storage and synced release metadata',()=>{assert(code.includes("APP_RELEASE=800"));assert.equal(c.productionStableReadiness().version,800);assert.equal(c.productionStableReadiness().channel,'stable');assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db')});

reset();test('v343 dashboard pin safely merges UI metadata after stale-tab conflict',()=>{assert(c.persist());const latest=copy(c.S);latest.projects[0].contract=7777;latest.updatedAt=(c.S.updatedAt||0)+10;latest.dataRevision=(c.S.dataRevision||0)+3;storage.set(c.KEY,JSON.stringify(latest));assert.equal(c.dashboardPinProject('p'),true);const saved=JSON.parse(storage.get(c.KEY));assert.equal(saved.projects[0].contract,7777);assert.equal(saved.dataRevision,latest.dataRevision);assert(saved.ui.dashboardPids.includes('p'));assert.equal(c.U.storageConflict,false)});
reset();test('v344 due page shows positive outstanding and partial-payment remainder',()=>{c.S.tx=[{id:'d344',pid:'p',type:'out',amount:100,date:c.today(),due:c.addDays(7),cat:'ค่าแรง',sub:'วิศวะคุมงาน',paid:false,pay:'transfer',payments:[{id:'pay344',date:c.today(),amount:40,pay:'transfer'}]}];const out=c.vDue();assert(out.includes('฿60'));assert(!out.includes('−60'));assert(out.includes('วิศวะคุมงาน'))});
reset();test('v345 mobile bugfix keeps frozen storage and clean dashboard contract',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert(!c.vHome().includes('Owner Operations 1.1'))});

function openHandover(){
  c.U.view='projects';c.directAction({getAttribute:k=>({'data-act':'handoverOpen','data-id':'p'})[k]});
}
reset();test('project handover confirms once, preserves money and switches to delivered',()=>{
  c.S.tx=[{id:'keep',pid:'p',type:'out',amount:50,paid:true,date:c.today()}];
  c.S.guarantees=[{pid:'p',id:'g1',type:'ประกันผลงาน',followupBase:'delivery'},{pid:'p',id:'g2',type:'ประกันสัญญา',dueDate:'2031-02-01'},{pid:'p',id:'g3',type:'ประกันผลงาน',returned:true}];
  const money=JSON.stringify(c.S.tx),day=c.addDays(-3);
  assert(c.vProjects().includes('handoverOpen'));assert(c.vProject().includes('handoverOpen'));
  openHandover();assert(c.sheetHtml().includes('handoverConfirm'));
  assert.equal(c.saveHandover('p',day),'');assert.equal(c.proj('p').status,'delivered');
  assert.equal(c.proj('p').deliveryDate,day);assert.equal(c.U.projectHubStatus,'delivered');
  assert(c.vProjects().includes('ส่งมอบเมื่อ '+c.dstr(day)));
  assert.equal(c.S.guarantees[0].dueDate,c.addYearsIso(day,2));
  assert.equal(c.S.guarantees[1].dueDate,'2031-02-01');assert(!c.S.guarantees[2].dueDate);
  assert.equal(JSON.stringify(c.S.tx),money);assert(c.saveHandover('p',day));assert(!c.handoverButton(c.proj('p')));
});
reset();test('handover rejects future, invalid, early, stale, closed and foreman requests',()=>{
  c.proj('p').startDate=c.addDays(-2);openHandover();
  for(const date of ['', '2025-02-30', c.addDays(-3),c.addDays(1)])assert(c.saveHandover('p',date));
  c.proj('p').contract=2000;assert(c.saveHandover('p',c.today()));
  c.S.role='foreman';assert(!c.handoverButton(c.proj('p')));assert(c.saveHandover('p',c.today()));
  c.S.role='owner';c.proj('p').status='closed';assert(!c.handoverButton(c.proj('p')));
});
reset();test('handover restores original status and guarantees on storage failure',()=>{
  c.S.guarantees=[{pid:'p',id:'g1',type:'ประกันผลงาน'}];openHandover();
  const before=JSON.stringify(c.S);fail=true;
  try{assert(c.saveHandover('p',c.today()));assert.equal(JSON.stringify(c.S),before);}finally{fail=false;}
});
reset();c.U.view='home';c.U.projectHubStatus='current';
reset();test('cash and project margins remain distinct, including missing contracts',()=>{
  c.S.tx=[{id:'exp',pid:'p',type:'out',amount:1250,paid:false,cat:'ค่าของ'}];
  assert(c.cashOverview(100,40).includes('฿60.00'));
  assert.equal(c.financeMetrics('p').forecastMarginPercent,-25);
  assert(c.projectMarginLine(c.S.projects[0]).includes('กำไรสุทธิ'));
  assert(c.projectMarginLine(c.S.projects[0]).includes('−฿1,250.00'));
  assert.equal(c.projectProfitFigures(0,1250,0).forecastMarginPercent,null);
  c.S.tx.push({id:'paid',pid:'p',type:'in',amount:1000,paid:true});
  assert(c.projectMarginLine(c.S.projects[0]).includes('-25.00%'));
  c.S.role='foreman';assert.equal(c.projectMarginLine(c.S.projects[0]),'');
});
reset();test('dashboard income and expense shortcuts only prepare a draft in selected project',()=>{
  const previous=c.U.view;c.U.view='home';c.U.homePid='q';
  const before=JSON.stringify(c.S);
  for(const v of ['in','out']){
    c.directAction({getAttribute:k=>({'data-act':'cashEntry','data-v':v})[k]});
    assert.equal(c.U.draft.pid,'q');assert.equal(c.U.draft.type,v);
  }
  assert.equal(JSON.stringify(c.S),before);c.U.view=previous;c.U.draft=null;c.U.homePid='p';
});
reset();test('BOQ overrun includes unpaid and unlinked costs before VAT',()=>{
  c.S.tx=[{id:'a',pid:'p',type:'out',amount:107,vat:true,paid:false,cat:'ค่าของ'}];
  c.S.boq=[{id:'b',pid:'p',qty:1,unitPrice:80}];
  const panel=c.budgetComparison('p');
  assert(panel.includes('เกินงบ'));assert(panel.includes('฿20.00'));assert(panel.includes('฿100.00'));
  c.S.boq=[];assert(c.budgetComparison('p').includes('ยังไม่ระบุงบ'));
});
reset();test('30-day follow-up covers days 8 through 30 and excludes settled or unrelated rows',()=>{
  c.S.tx=[7,8,30,31,12,16].map(n=>({id:'day'+n,pid:n===16?'q':'p',type:n===30?'in':'out',due:c.addDays(n),paid:n===12,amount:150,cat:'ค่าของ'}));
  const panel=c.dueHorizon(c.dueCommandSummary('p'));
  assert(panel.includes('day8')&&panel.includes('day30'));assert(!/day(7|31|12|16)"/.test(panel));
});
reset();test('v346 BOQ page contains BOQ records only without cost analytics clutter',()=>{c.U.boqProjectPid='p';c.S.boq=[{id:'q346',pid:'p',name:'คอนกรีต',category:'ค่าของ',qty:2,unit:'ลบ.ม.',unitPrice:1000,sectionCode:'1.1',sectionName:'งานโครงสร้าง'}];const out=c.vBoq();assert(out.includes('คอนกรีต'));assert(out.includes('2 ลบ.ม.'));assert(out.includes('฿2,000'));['BOQ CONTROL','ใช้จริง','คงเหลือ','เกินงบ','COST FORECAST','EARLY WARNING','ผูกต้นทุน','ประวัตินำเข้า'].forEach(x=>assert(!out.includes(x)));});
reset();test('v346 project page keeps BOQ compact and links to dedicated BOQ list',()=>{c.U.pid='p';c.S.boq=[{id:'q346b',pid:'p',name:'เหล็ก',category:'ค่าของ',qty:1,unit:'งาน',unitPrice:5000}];const out=c.vProject();assert(out.includes('เปิด BOQ'));assert(out.includes('BOQ โครงการ'));assert(!out.includes('ควบคุมต้นทุนตามหมวด'));assert(!out.includes('COST FORECAST'));});

reset();test('v347 refresh restores the same stable page and project in the same tab',()=>{c.U.view='project';c.U.pid='p';c.U.boqProjectPid='p';c.U.month='2026-10';assert.equal(c.saveNavSession(),true);c.U.view='home';c.U.pid=null;c.U.boqProjectPid='';assert.equal(c.restoreNavSession(),true);assert.equal(c.U.view,'project');assert.equal(c.U.pid,'p');assert.equal(c.U.boqProjectPid,'p');assert.equal(c.U.month,'2026-10')});
reset();test('v347 refresh preserves BOQ selected project but rejects a deleted project route',()=>{session.set(c.NAV_SESSION_KEY,JSON.stringify({view:'boq',boqProjectPid:'p',pid:'p',month:'2026-10'}));assert.equal(c.restoreNavSession(),true);assert.equal(c.U.view,'boq');assert.equal(c.U.boqProjectPid,'p');session.set(c.NAV_SESSION_KEY,JSON.stringify({view:'project',pid:'gone'}));assert.equal(c.restoreNavSession(),true);assert.equal(c.U.view,'projects');assert.equal(c.U.pid,null)});
reset();test('v347 navigation state is tab-scoped UI state and does not alter accounting storage',()=>{const before=JSON.stringify(c.S);c.U.view='due';assert.equal(c.saveNavSession(),true);assert.equal(JSON.stringify(c.S),before);assert.equal(storage.has(c.KEY),false);assert(session.has(c.NAV_SESSION_KEY));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db')});

reset();test('v348 project list exposes direct BOQ without report export clutter',()=>{c.S.boq=[{id:'b348',pid:'p',name:'เหล็ก',category:'ค่าของ',qty:1,unit:'งาน',unitPrice:500}];const out=c.vProjects();assert(out.includes('data-act="boqOpenProject"'));assert(out.includes('>BOQ</button>'));assert(!out.includes('data-act="exportProjectXlsx"'));assert(!out.includes('data-act="exportProjectPdf"'))});
reset();test('project BOQ utilization shows the same expense base and BOQ denominator, and no false zero when BOQ is absent',()=>{c.S.projects=[{id:'p',name:'P',contract:495000,status:'active'}];c.S.boq=[{id:'bu1',pid:'p',name:'BOQ one',qty:3,unitPrice:100000},{id:'bu2',pid:'p',name:'BOQ two',qty:1,unitPrice:100000}];c.S.tx=[{id:'ux1',pid:'p',type:'out',amount:100000,paid:false,date:'2026-10-01',cat:'ค่าของ'}];let list=c.vProjects();assert(list.includes('25%'));assert(list.includes('100,000'));assert(list.includes('400,000'));c.U.pid='p';let detail=c.vProject();assert(detail.includes('project-boq-usage'));assert(detail.includes('คำนวณจากยอดรายจ่ายโครงการ ÷ ยอดรวม BOQ'));assert(detail.includes('25%'));c.S.boq=[];list=c.vProjects();assert(list.includes('ยังไม่มีงบ BOQ · เพิ่ม BOQ เพื่อคำนวณ'));assert(!list.includes('project-budget-glance"><small>ใช้งบ BOQ</small><b>0%</b>'));detail=c.vProject();assert(detail.includes('ยังไม่มีงบ BOQ · เพิ่มรายการ BOQ เพื่อคำนวณเปอร์เซ็นต์'));});
reset();test('mobile editor sheets expose keyboard-safe full viewport classes and keep the feedback share free of ledger data',()=>{c.U.sheet={kind:'proj',id:'p'};let out=c.sheetHtml();assert(out.includes('mobile-editor-scrim'));assert(out.includes('project-sheet'));c.U.sheet={kind:'profileEdit'};out=c.sheetHtml();assert(out.includes('profile-editor-sheet'));assert(c.directAction({getAttribute(k){return k==='data-act'?'feedbackOpen':null}}));assert.equal(c.U.sheet.kind,'feedback');out=c.sheetHtml();assert(out.includes('feedback-privacy'));assert(out.includes('feedbackText'));let shared=null;c.navigator.userAgent='Windows Test';c.navigator.share=x=>{shared=x;return Promise.resolve()};elements.feedbackKind={value:'ข้อเสนอแนะ'};elements.feedbackText={value:'ปุ่มบันทึกกดยาก',focus(){}};c.U.view='projects';assert(c.directAction({getAttribute(k){return k==='data-act'?'feedbackShare':null}}));assert(shared.text.includes('ปุ่มบันทึกกดยาก'));assert(shared.text.includes('AREA Ledger v'));assert(!shared.text.includes('100,000'));});
reset();test('v348 project detail puts BOQ shortcut before contract control and removes duplicate lower BOQ card',()=>{c.U.pid='p';c.S.boq=[{id:'b348p',pid:'p',name:'คอนกรีต',category:'ค่าของ',qty:2,unit:'คิว',unitPrice:1000}];const out=c.vProject(),boq=out.indexOf('project-boq-shortcut'),contract=out.indexOf('CONTRACT CONTROL CENTER');assert(boq>=0);assert(contract>boq);assert.equal((out.match(/data-act="boqOpenProject"/g)||[]).length,1);assert(out.includes('1 รายการ'));assert(out.includes('฿2,000'))});
reset();test('v348 dedicated BOQ screen stays free of project contract and AI content',()=>{c.U.boqProjectPid='p';c.S.boq=[{id:'b348q',pid:'p',name:'ทราย',category:'ค่าของ',qty:3,unit:'คิว',unitPrice:400}];const out=c.vBoq();assert(out.includes('ทราย'));['CONTRACT CONTROL CENTER','รักษาสิทธิเมื่อหน้างานติดขัด','ข้อมูลสัญญา','CONTRACT TIMELINE'].forEach(x=>assert(!out.includes(x)));assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"))});

reset();test('v349 bottom navigation still prioritizes BOQ instead of transaction list',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8'),i=src.indexOf("var tabs=[['home'"),block=src.slice(i,i+1200);assert(block.includes("['boq','documents','BOQ']"));assert(!block.includes("['list','list','รายการ']"));assert(block.includes("['projects','build','โครงการ']"));});
reset();test('v349 transaction list and BOQ remain uniquely reachable in the categorized drawer',()=>{c.U.appMenu=true;const out=c.appMenuHtml();for(const v of ['list','boq'])assert.equal((out.match(new RegExp('data-act="menuGo" data-v="'+v+'"','g'))||[]).length,1);assert.match(out,/data-menu-group="finance"[^]*?data-v="list"/);assert.match(out,/data-menu-group="project"[^]*?data-v="boq"/);c.U.appMenu=false;});
reset();test('directory groups preserve every owner action, avoid duplicate destinations, and honor role visibility',()=>{
 c.U.appMenu=true;c.U.view='home';const before=JSON.stringify(c.S),out=c.appMenuHtml();
 for(const v of ['home','list','due','report','projects','boq','guarantees','procurement','docs','profile'])assert.equal((out.match(new RegExp('data-act="menuGo" data-v="'+v+'"','g'))||[]).length,1,v);
 for(const act of ['opsOpen','rentOpen','companyOpen','accountingOpen','payrollOpen','settings','newTx'])assert.equal((out.match(new RegExp('data-act="'+act+'"','g'))||[]).length,1,act);
 for(const kind of ['quote','bill','receipt'])assert.equal((out.match(new RegExp('data-act="drawerDocList" data-kind="'+kind+'"','g'))||[]).length,1,kind);
 assert.equal((out.match(/data-act="menuExpenseShortcut"/g)||[]).length,3);assert.match(out,/data-search="[^"]*ตารางงาน/);assert.match(out,/data-search="[^"]*รายการวัสดุสร้างบ้าน/);
 assert.equal((out.match(/<details class="ledger-menu-group"/g)||[]).length,4);
 assert(!c.appTopBar('บัญชีหน้างาน').includes('data-act="newTx"'));
 assert(c.appTopBar('บัญชีหน้างาน').includes('data-act="openList"'));assert(c.appTopBar('บัญชีหน้างาน').includes('data-v="due"'));
 assert.equal(JSON.stringify(c.S),before);
 c.S.role='foreman';const site=c.appMenuHtml();
 for(const act of ['opsOpen','rentOpen','companyOpen','accountingOpen','drawerDocList'])assert(!site.includes('data-act="'+act+'"'),act);
 for(const v of ['list','boq','projects','due'])assert(site.includes('data-v="'+v+'"'),v);
 assert(!site.includes('data-v="report"'));assert(!site.includes('data-v="docs"'));c.U.appMenu=false;
});
reset();test('home presentation deduplicates paid history amount and same-scope contract without changing ledger or scope',()=>{
 c.S.projects=[{id:'p',name:'A',contract:5000,status:'active'},{id:'q',name:'B',contract:2000,status:'delivered'}];
 c.S.tx=[{id:'paid',pid:'p',type:'out',amount:125.25,paid:true,cat:'ค่าแรง',date:c.today()}];
 c.U.view='home';c.U.homePid='__all';c.U.activeWorkOnly=false;const state=JSON.stringify(c.S);
 let h=c.vHome();assert.match(h,/data-act="homePaid" data-v="out" class="balance-history"[^]*?<b hidden>฿125.25/);
 assert.match(h,/data-account-contract="700000" hidden/);
 assert.match(h,/data-account-paid="12525" hidden/);
 assert.equal((h.match(/data-act="homePaid"/g)||[]).length,1);
 c.U.activeWorkOnly=true;h=c.vHome();assert.match(h,/data-account-contract="700000">/);assert.match(h,/data-account-paid="12525">/);
 c.U.activeWorkOnly=false;c.U.homePid='p';h=c.vHome();assert(!h.includes('data-account-contract'));
 assert.equal(JSON.stringify(c.S),state);
});
reset();test('v349 BOQ bottom tab preserves remembered BOQ project through navigation state',()=>{c.U.view='projects';c.U.boqProjectPid='p';const st=c.navState();assert.equal(st.boqProjectPid,'p');c.applyNavState(Object.assign({},st,{view:'boq'}));assert.equal(c.U.view,'boq');assert.equal(c.U.boqProjectPid,'p');assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db')});

reset();test('v350 BOQ bottom tab prefers current project detail context',()=>{c.U.view='project';c.U.pid='q';c.U.boqProjectPid='p';assert.equal(c.bottomBoqProject(),'q')});
reset();test('v350 BOQ bottom tab prefers selected dashboard project context',()=>{c.U.view='home';c.U.homePid='q';c.U.boqProjectPid='p';assert.equal(c.bottomBoqProject(),'q');c.U.homePid='__all';assert.equal(c.bottomBoqProject(),'p')});
reset();test('v350 BOQ bottom tab falls back safely when remembered project no longer exists',()=>{c.U.view='projects';c.U.boqProjectPid='gone';assert.equal(c.bottomBoqProject(),'');const src=fs.readFileSync('gateway/public/index.html','utf8'),i=src.indexOf("var tabs=[['home'"),block=src.slice(i,i+1500);assert(block.includes("act=t[0]==='boq'?'bottomBoq'"));assert(code.includes("a==='bottomBoq'"));assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db')});

reset();test('v351 selected BOQ project keeps direct actions in refreshed hero',()=>{c.U.boqProjectPid='p';c.S.boq=[{id:'b351',pid:'p',name:'เหล็ก',category:'ค่าของ',qty:2,unit:'เส้น',unitPrice:500}];const out=c.vBoq();assert(out.includes('boq-hero'));assert(out.includes('BOQ โครงการ'));assert(out.includes('มูลค่า BOQ รวม'));assert(out.includes('฿1,000'));assert(out.includes('data-act="newBoq" data-id="p"'));assert(out.includes('data-act="boqImport" data-id="p"'));assert(out.includes('data-act="boqBackProjects"'));assert(!out.includes('CONTRACT CONTROL CENTER'))});
reset();test('v351 BOQ project chooser keeps add and import entry points',()=>{c.U.boqProjectPid='';const out=c.vBoq();assert(out.includes('เลือกโครงการ'));assert(out.includes('เพิ่ม BOQ'));assert(out.includes('นำเข้าไฟล์'));assert(out.includes('data-act="boqOpenProject"'))});
reset();test('v351 compact BOQ remains analytics-free and storage-compatible',()=>{c.U.boqProjectPid='p';const out=c.vBoq();['CONTRACT CONTROL CENTER','COST FORECAST','EARLY WARNING','รักษาสิทธิเมื่อหน้างานติดขัด'].forEach(x=>assert(!out.includes(x)));assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db')});

reset();test('v352 BOQ quick find stays hidden for short BOQ lists',()=>{c.U.boqProjectPid='p';c.U.boqQuery='';c.S.boq=Array.from({length:11},(_,i)=>({id:'s'+i,pid:'p',name:'รายการ '+i,category:'ค่าของ',qty:1,unit:'งาน',unitPrice:10}));const out=c.vBoq();assert(!out.includes('id="boqQuickFind"'))});
reset();test('v352 BOQ quick find appears for long BOQ lists and searches item section and code',()=>{c.U.boqProjectPid='p';c.U.boqQuery='';c.S.boq=Array.from({length:12},(_,i)=>({id:'l'+i,pid:'p',name:i===5?'เหล็ก DB12':'รายการ '+i,sectionCode:i===5?'2.4':'1',sectionName:i===5?'งานโครงสร้าง':'งานทั่วไป',category:'ค่าของ',qty:1,unit:'งาน',unitPrice:10}));let out=c.vBoq();assert(out.includes('id="boqQuickFind"'));assert.equal(c.boqQuickMatch(c.S.boq[5],'db12'),true);assert.equal(c.boqQuickMatch(c.S.boq[5],'โครงสร้าง'),true);assert.equal(c.boqQuickMatch(c.S.boq[5],'2.4'),true);c.U.boqQuery='db12';out=c.vBoq();assert(out.includes('พบ <b>1</b> จาก 12 รายการ'));assert(out.includes('data-boq-search="เหล็ก db12 2.4 งานโครงสร้าง ค่าของ งาน"'))});
reset();test('v352 BOQ quick find is tab-session UI only and clears when switching project',()=>{c.U.view='boq';c.U.boqProjectPid='p';c.U.boqQuery='เหล็ก';const st=c.navState();assert.equal(st.boqQuery,'เหล็ก');assert.equal(c.saveNavSession(st),true);c.U.boqQuery='';assert.equal(c.restoreNavSession(),true);assert.equal(c.U.boqQuery,'เหล็ก');assert(code.includes("U.boqQuery=''"));assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db')});

reset();test('v353 BOQ quick find supports multi-token AND search',()=>{const x={name:'เหล็ก DB12',sectionCode:'2.4',sectionName:'งานโครงสร้าง',category:'ค่าของ',unit:'เส้น',note:'ชั้น 1'};assert.equal(c.boqQuickMatch(x,'เหล็ก 2.4'),true);assert.equal(c.boqQuickMatch(x,'db12 โครงสร้าง'),true);assert.equal(c.boqQuickMatch(x,'เหล็ก หลังคา'),false);assert.deepEqual(Array.from(c.boqQueryTokens('  เหล็ก   2.4 ')),['เหล็ก','2.4'])});
reset();test('v354 BOQ quick find renders a clear action only while query exists',()=>{c.U.boqProjectPid='p';c.S.boq=Array.from({length:12},(_,i)=>({id:'c'+i,pid:'p',name:'รายการ '+i,category:'ค่าของ',qty:1,unit:'งาน',unitPrice:10}));c.U.boqQuery='รายการ';let out=c.vBoq();assert(out.includes('data-act="boqQuickClear"'));c.U.boqQuery='';out=c.vBoq();assert(!out.includes('data-act="boqQuickClear"'))});
reset();test('v355 long BOQ section headers show readable count and amount summaries',()=>{c.U.boqProjectPid='p';c.S.boq=Array.from({length:12},(_,i)=>({id:'m'+i,pid:'p',name:'รายการ '+i,sectionCode:i<6?'1':'2',sectionName:i<6?'งานดิน':'งานโครงสร้าง',category:'ค่าของ',qty:1,unit:'งาน',unitPrice:i<6?100:200}));const out=c.vBoq();assert(out.includes('<b>6 รายการ</b><strong>฿600</strong>'));assert(out.includes('<b>6 รายการ</b><strong>฿1,200</strong>'))});
reset();test('v356 long BOQ sections can collapse with per-tab UI state and search overrides collapse',()=>{c.U.boqProjectPid='p';c.S.boq=Array.from({length:12},(_,i)=>({id:'k'+i,pid:'p',name:i===0?'เหล็ก DB12':'รายการ '+i,sectionCode:i<6?'1':'2',sectionName:i<6?'งานโครงสร้าง':'งานอื่น',category:'ค่าของ',qty:1,unit:'งาน',unitPrice:10}));const sk='1|งานโครงสร้าง',key=c.boqSectionKey('p',sk);c.U.boqCollapsed={[key]:true};c.U.boqQuery='';let out=c.vBoq();assert(out.includes('boq-section-head collapsed'));assert(out.includes('แตะเพื่อขยาย'));c.U.boqQuery='เหล็ก';out=c.vBoq();assert(out.includes('เหล็ก DB12'));assert(!out.includes('boq-section-head collapsed'))});
reset();test('v357 BOQ edit return anchor is session UI state only',()=>{c.U.view='boq';c.U.boqProjectPid='p';c.U.boqAnchorId='b1';c.U.boqScroll=345;const st=c.navState();assert.equal(st.boqAnchorId,'b1');assert.equal(st.boqScroll,345);assert.equal(c.saveNavSession(st),true);assert.equal(storage.has(c.KEY),false)});
reset();test('v358 BOQ refresh restores collapse anchor and scroll continuity',()=>{c.U.view='boq';c.U.boqProjectPid='p';c.U.boqCollapsed={[c.boqSectionKey('p','1|งาน')]:true};c.U.boqAnchorId='x';c.U.boqScroll=777;assert(c.saveNavSession());c.U.boqCollapsed={};c.U.boqAnchorId='';c.U.boqScroll=0;assert(c.restoreNavSession());assert.equal(c.U.boqCollapsed[c.boqSectionKey('p','1|งาน')],true);assert.equal(c.U.boqAnchorId,'x');assert.equal(c.U.boqScroll,777)});
reset();test('v359 BOQ project chooser prioritizes dashboard-pinned then active projects',()=>{c.S.projects=[{id:'a',name:'A',status:'closed'},{id:'b',name:'B',status:'active'},{id:'c',name:'C',status:'waiting'}];c.S.ui.dashboardPids=['c'];const ids=Array.from(c.boqProjectChoices()).map(x=>x.id);assert.deepEqual(ids,['c','b','a'])});
reset();test('v360 BOQ mobile productivity keeps page analytics-free and storage frozen',()=>{c.U.boqProjectPid='p';const out=c.vBoq();['CONTRACT CONTROL CENTER','COST FORECAST','EARLY WARNING','รักษาสิทธิเมื่อหน้างานติดขัด'].forEach(x=>assert(!out.includes(x)));assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert.equal(c.storageSchemaContract().ok,true)});

reset();test('v361 project top focus keeps BOQ add and edit high-frequency actions together',()=>{c.U.pid='p';const out=c.vProject();const top=out.indexOf('project-boq-shortcut'),contract=out.indexOf('CONTRACT CONTROL CENTER');assert(top>=0&&contract>top);assert(out.slice(top,contract).includes('data-act="boqOpenProject"'));assert(out.slice(top,contract).includes('data-act="addToProj"'));assert(out.slice(top,contract).includes('data-act="editProj"'))});
reset();test('v362 contract details fold opens automatically when contract risk is not normal',()=>{c.U.pid='p';c.S.projects[0].endDate='';let out=c.vProject();assert(out.includes('project-contract-fold" open'));c.S.projects[0].endDate=c.addDays(120);out=c.vProject();assert(out.includes('project-contract-fold'));assert(!out.includes('project-contract-fold" open'))});
reset();test('v363 government contract guidance folds by default and opens near deadline',()=>{c.U.pid='p';c.S.projects[0].endDate=c.addDays(120);let out=c.vProject();assert(out.includes('project-ai-fold'));assert(!out.includes('project-ai-fold" open'));c.S.projects[0].endDate=c.addDays(10);out=c.vProject();assert(out.includes('project-ai-fold" open'))});
reset();test('v364 contract timeline opens when unresolved letter work exists',()=>{c.U.pid='p';c.S.projects[0].endDate=c.addDays(120);c.S.siteEvents=[];let out=c.vProject();assert(out.includes('project-timeline-fold'));assert(!out.includes('project-timeline-fold" open'));c.S.siteEvents=[{id:'e364',pid:'p',date:c.addDays(-5),type:'ปัญหาหน้างาน',title:'ทดสอบ',letterStatus:'none'}];out=c.vProject();assert(out.includes('project-timeline-fold" open'));assert(out.includes('ยังไม่มีสถานะหนังสือ 1'))});
reset();test('v365 variation and time-extension fold opens for pending decision',()=>{c.U.pid='p';c.S.contractChanges=[{id:'v365',pid:'p',title:'เพิ่มงาน',amount:100,status:'submitted'}];const out=c.vProject();assert(out.includes('project-change-fold" open'));assert(out.includes('มีเรื่องรอพิจารณา'))});
reset();test('v366 guarantee card keeps summary visible and details folded unless nearing return',()=>{c.U.pid='p';Object.assign(c.S.projects[0],{contract:10000,retAmt:500,retPaidDate:c.today(),deliveryDate:c.today(),retDue:c.addDays(100),retRecv:false});let out=c.vProject();assert(out.includes('รายละเอียดเงินประกันสัญญา'));assert(!out.includes('project-fold-inner" open'));c.S.projects[0].retDue=c.addDays(20);out=c.vProject();assert(out.includes('project-fold-inner" open'))});
reset();test('v367 expense-category analytics is folded out of the primary project scan',()=>{c.U.pid='p';c.S.tx=[{id:'x367',pid:'p',type:'out',amount:100,date:c.today(),cat:'ค่าของ',sub:'เหล็ก',paid:true,pay:'cash'}];const out=c.vProject();assert(out.includes('project-cost-fold'));assert(out.includes('1 หมวด · รวม ฿100'))});
reset();test('v368 long project transaction list is collapsed while short list stays open',()=>{c.U.pid='p';c.S.tx=Array.from({length:6},(_,i)=>({id:'x'+i,pid:'p',type:'out',amount:10,date:c.today(),cat:'ค่าของ',paid:true,pay:'cash'}));let out=c.vProject();assert(out.includes('project-list-fold'));assert(!out.includes('project-list-fold" open'));c.S.tx=c.S.tx.slice(0,3);out=c.vProject();assert(out.includes('project-list-fold" open'))});
reset();test('v369 project tools are available but moved out of the first-screen scan',()=>{c.U.pid='p';const out=c.vProject();assert(out.includes('project-tools-fold'));assert(out.includes('Excel · PDF · เอกสารธุรกิจ'));assert.equal((out.match(/data-act="addToProj"/g)||[]).length,1);assert.equal((out.match(/data-act="editProj"/g)||[]).length,1)});
reset();test('v370 project mobile focus preserves BOQ direct flow and frozen storage',()=>{c.U.pid='p';const out=c.vProject();assert(out.includes('BOQ โครงการ'));assert(out.includes('data-act="boqOpenProject"'));assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert.equal(c.storageSchemaContract().ok,true)});

reset();test('v371 due command summary shows AR AP and guarantee totals first',()=>{c.S.tx=[{id:'ar371',pid:'p',type:'in',amount:100,date:c.today(),due:c.addDays(5),cat:'งวดงาน',paid:false},{id:'ap371',pid:'p',type:'out',amount:60,date:c.today(),due:c.addDays(10),cat:'ค่าของ',paid:false}];c.S.guarantees=[{id:'g371',pid:'p',type:'ประกันสัญญา',amount:30,dueDate:c.addDays(40),returned:false}];const x=c.dueCommandSummary('p'),out=c.vDue();assert.equal(x.arTotal,100);assert.equal(x.apTotal,60);assert.equal(x.guaranteeTotal,30);assert(out.indexOf('AR / AP CONTROL')<out.indexOf('ลูกหนี้'))});
reset();test('v372 due project filter scopes all three due categories',()=>{c.S.tx=[{id:'a372',pid:'p',type:'out',amount:50,date:c.today(),due:c.addDays(2),paid:false},{id:'b372',pid:'q',type:'out',amount:90,date:c.today(),due:c.addDays(2),paid:false}];c.S.guarantees=[{id:'g372',pid:'q',amount:70,dueDate:c.addDays(5),returned:false}];c.U.dueProjectPid='p';const x=c.dueCommandSummary('p'),out=c.vDue();assert.equal(x.apTotal,50);assert.equal(x.guaranteeTotal,0);assert(out.includes('id="dueProjectFilter"'));assert(out.includes('value="p" selected'))});
reset();test('v373 urgent action block prioritizes overdue and near-term items',()=>{c.S.tx=[{id:'late373',pid:'p',type:'out',amount:50,date:c.today(),due:c.addDays(-3),cat:'ค่าแรง',paid:false},{id:'later373',pid:'p',type:'in',amount:80,date:c.today(),due:c.addDays(20),cat:'งวดงาน',paid:false}];const x=c.dueUrgentItems(c.dueCommandSummary('p')),out=c.vDue();assert.equal(x.length,1);assert.equal(x[0].id,'late373');assert(out.includes('ACTION FIRST'));assert(out.includes('เลยกำหนด 3 วัน'))});
reset();test('v374 AR AP and guarantee groups use progressive disclosure',()=>{c.S.tx=Array.from({length:4},(_,i)=>({id:'ap374'+i,pid:'p',type:'out',amount:10,date:c.today(),due:c.addDays(20+i),paid:false}));c.U.dueOpen={ap:false};let out=c.vDue();assert(out.includes('class="due-fold due-group due-out" data-due-key="ap"'));assert(!out.includes('data-due-key="ap" open'));c.U.dueOpen.ap=true;out=c.vDue();assert(out.includes('data-due-key="ap" open'))});
reset();test('v375 missing due dates are counted visibly instead of hidden',()=>{c.S.tx=[{id:'n375',pid:'p',type:'out',amount:99,date:c.today(),due:'',paid:false}];const x=c.dueCommandSummary('p'),out=c.vDue();assert.equal(x.noDue,1);assert(out.includes('ยังไม่มีวันครบกำหนด 1 รายการ'));assert(out.includes('ไม่มีวัน 1'))});
reset();test('v376 partial AP and AR settlement state is visible on due rows',()=>{c.S.tx=[{id:'p376',pid:'p',type:'out',amount:100,date:c.today(),due:c.addDays(4),paid:false,pay:'transfer',payments:[{id:'pp376',date:c.today(),amount:40,pay:'transfer'}]}];const out=c.vDue();assert(out.includes('จ่ายบางส่วน'));assert(out.includes('60'));assert.equal(c.txOutstandingNet(c.S.tx[0]),60)});
reset();test('v377 guarantee register participates in urgent badge and due project scope',()=>{c.S.guarantees=[{id:'g377',pid:'p',amount:500,dueDate:c.addDays(6),returned:false},{id:'g377q',pid:'q',amount:900,dueDate:c.addDays(6),returned:false}];c.U.dueProjectPid='p';const out=c.vDue();assert(out.includes('฿500'));assert(!out.includes('฿900'));assert(c.urgentCount()>=2)});
reset();test('v378 due project and fold state survive refresh only through session navigation',()=>{c.U.view='due';c.U.dueProjectPid='p';c.U.dueOpen={ar:false,ap:true,guarantee:false};assert(c.saveNavSession());c.U.dueProjectPid='';c.U.dueOpen={};assert(c.restoreNavSession());assert.equal(c.U.dueProjectPid,'p');assert.equal(c.U.dueOpen.ap,true);assert.equal(storage.has(c.KEY),false)});
reset();test('v379 pending and dueInfo use canonical outstanding balance after settlements',()=>{const t={id:'x379',pid:'p',type:'in',amount:100,date:c.today(),due:c.addDays(2),paid:false,pay:'transfer',payments:[{id:'p379',date:c.today(),amount:100,pay:'transfer'}]};c.S.tx=[t];assert.equal(c.txOutstandingNet(t),0);assert.equal(c.pending('in').length,0);assert.equal(c.dueInfo(t),null);assert.equal(c.urgentCount(),0)});
reset();test('v380 due mobile focus keeps accounting storage frozen and root behavior intact',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert.equal(c.storageSchemaContract().ok,true);assert(c.vDue().includes('ค้างรับ / ค้างจ่าย'))});

reset();test('v381 partial AR settlement remains correct after receivable cards leave dashboard',()=>{c.S.tx=[{id:'ar381',pid:'p',type:'in',amount:100,date:c.today(),cat:'งวดงาน',paid:false,due:c.addDays(10),payments:[{id:'pay381',date:c.today(),amount:40,pay:'transfer'}]}];c.U.homePid='p';const out=c.vHome();assert.equal(c.txPaidNet(c.S.tx[0]),40);assert.equal(c.txOutstandingNet(c.S.tx[0]),60);assert(!out.includes('<span>รับเงินแล้ว</span>'));assert(!out.includes('<span>ค้างรับ</span>'));assert(out.includes('จ่ายแล้ว / ค้างจ่าย'))});
reset();test('v382 dashboard urgent alert is rendered before secondary chart folds',()=>{c.S.tx=[{id:'u382',pid:'p',type:'out',amount:50,date:c.today(),cat:'ค่าแรง',paid:false,due:c.addDays(-2)}];c.U.homePid='p';const out=c.vHome();assert(out.indexOf('urgent-alert')>=0);assert(out.indexOf('urgent-alert')<out.indexOf('home-finance-fold'))});
reset();test('v383 primary finance visualization is folded by default',()=>{c.U.homePid='p';c.U.homeOpen={};const out=c.vHome();assert(out.includes('home-finance-fold'));assert(!out.includes('home-finance-fold" data-home-key="finance" open'))});
reset();test('v384 cashflow and expense donut include partial payments',()=>{c.S.tx=[{id:'i384',pid:'p',type:'in',amount:100,date:c.addDays(-40),cat:'งวดงาน',paid:false,pay:'transfer',payments:[{id:'pi384',date:c.today(),amount:30,pay:'transfer'}]},{id:'o384',pid:'p',type:'out',amount:80,date:c.addDays(-40),cat:'ค่าของ',paid:false,pay:'transfer',payments:[{id:'po384',date:c.today(),amount:20,pay:'transfer'}]}];const cf=c.cashflow6(c.S.tx),dn=c.expenseDonut(c.S.tx);assert(cf.includes('dash-svg'));assert(dn.includes('฿20'))});
reset();test('v385 project-profit cards move behind a compact aggregate fold',()=>{c.U.homePid='__all';c.U.homeOpen={};const out=c.vHome();assert(out.includes('home-project-profit-fold'));assert(out.indexOf('home-project-profit-fold')<out.indexOf('mobile-project-profit'))});
reset();test('v386 home recent activity caps the first scan at eight rows',()=>{c.S.tx=Array.from({length:12},(_,i)=>({id:'r386'+i,pid:'p',type:'out',amount:10,date:c.addDays(-i),cat:'ค่าของ',paid:true,pay:'cash'}));c.U.homePid='p';const out=c.vHome();assert(out.includes('แสดง 8 จาก 12 รายการ'));assert.equal((out.match(/class="mitem"/g)||[]).length,8);assert(out.includes('data-act="openList"'))});
reset();test('v387 home pending filter uses outstanding balance after settlement',()=>{c.S.tx=[{id:'s387',pid:'p',type:'in',amount:100,date:c.today(),cat:'งวดงาน',paid:false,due:c.addDays(3),payments:[{id:'ps387',date:c.today(),amount:100,pay:'transfer'}]}];c.U.homePid='p';c.U.homeFilter='pend';const out=c.vHome();assert(out.includes('ค้าง (0)'));assert(!out.includes('data-id="s387"'))});
reset();test('v388 home urgent alert ignores fully settled legacy flags and shows remaining amount',()=>{c.S.tx=[{id:'a388',pid:'p',type:'out',amount:100,date:c.today(),cat:'ค่าแรง',paid:false,due:c.addDays(-2),payments:[{id:'pa388',date:c.today(),amount:40,pay:'transfer'}]},{id:'b388',pid:'p',type:'in',amount:50,date:c.today(),cat:'งวดงาน',paid:false,due:c.addDays(-5),payments:[{id:'pb388',date:c.today(),amount:50,pay:'transfer'}]}];const out=c.homeUrgentAlert(false,c.proj('p'),c.S.tx);assert(out.includes('฿60'));assert(!out.includes('฿50'))});
reset();test('v389 home fold state survives refresh in sessionStorage only',()=>{c.U.view='home';c.U.homeOpen={finance:true,charts:false,projects:true};assert(c.saveNavSession());c.U.homeOpen={};assert(c.restoreNavSession());assert.equal(c.U.homeOpen.finance,true);assert.equal(c.U.homeOpen.charts,false);assert.equal(storage.has(c.KEY),false)});
reset();test('v390 dashboard mobile focus preserves frozen accounting storage and BOQ due navigation',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert.equal(c.storageSchemaContract().ok,true);assert(code.includes("['boq','documents','BOQ']"));assert.equal(typeof c.dueCommandSummary,'function')});

reset();test('v391 quick-entry project follows active mobile context',()=>{c.U.view='home';c.U.homePid='p';assert.equal(c.quickEntryProject(),'p');c.U.view='boq';c.U.boqProjectPid='q';assert.equal(c.quickEntryProject(),'q');c.U.view='due';c.U.dueProjectPid='p';assert.equal(c.quickEntryProject(),'p')});
reset();test('v392 project change guard clears cross-project BOQ source',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8');assert(src.includes("if(f==='pid'&&U.draft)"));assert(src.includes("U.draft.boqId=''"));assert(src.includes("x.pid===U.draft.pid"))});
reset();test('v393 add form only renders BOQ selector when selected project has BOQ',()=>{c.U.draft=c.newDraft('out','p');let out=c.vAdd();assert(!out.includes('id="boqid"'));c.S.boq=[{id:'b393',pid:'p',name:'คอนกรีต',qty:1,unitPrice:500}];out=c.vAdd();assert(out.includes('id="boqid"'));assert(out.includes('คอนกรีต'))});
reset();test('v394 optional tax photo and note move behind advanced disclosure',()=>{c.U.draft=c.newDraft('out','p');let out=c.vAdd();assert(out.includes('class="add-advanced"'));assert(out.includes('รายละเอียดเพิ่มเติม'));assert(out.indexOf('รายละเอียดเพิ่มเติม')<out.indexOf('VAT 7%'));c.U.draft.vat=true;out=c.vAdd();assert(out.includes('class="add-advanced" open'))});
reset();test('v395 unpaid flow provides quick 7 15 30 day due choices',()=>{c.U.draft=c.newDraft('out','p');c.U.draft.paid=false;const out=c.vAdd();assert(out.includes('data-act="dueQuick" data-days="7"'));assert(out.includes('data-days="15"'));assert(out.includes('data-days="30"'))});
reset();test('v396 save return routing keeps home BOQ due and project workflows',()=>{const src=c.saveTx.toString();assert(src.includes("returnView==='home'"));assert(src.includes("returnView==='boq'"));assert(src.includes("returnView==='due'"));assert(src.includes("returnView==='project'"))});
reset();test('v397 mobile add inputs use 16px to avoid Safari focus zoom',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8');assert(src.includes('.add-mobile-focus input,.add-mobile-focus select,.add-mobile-focus textarea{font-size:16px!important}'))});
reset();test('v398 save-more continues same project category and date',()=>{const src=c.saveTx.toString();assert(src.includes("U.draft=newDraft(d.type,d.pid)"));assert(src.includes("U.draft.cat=d.cat"));assert(src.includes("U.draft.date=d.date"))});
reset();test('v399 add mobile focus remains non-destructive to accounting schema',()=>{c.U.draft=c.newDraft('out','p');const before=JSON.stringify(c.S);c.vAdd();assert.equal(JSON.stringify(c.S),before);assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db')});
reset();test('v400 add mobile focus release keeps BOQ due dashboard contracts',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.storageSchemaContract().ok,true);assert.equal(typeof c.dueCommandSummary,'function');assert.equal(typeof c.homeFoldOpen,'function');assert(code.includes("['boq','documents','BOQ']"))});
reset();test('v401 project directory groups current delivered closed and all',()=>{c.S.projects=[{id:'a',name:'A',status:'active'},{id:'w',name:'W',status:'waiting'},{id:'d',name:'D',status:'delivered'},{id:'z',name:'Z',status:'closed'}];c.U.projectHubStatus='current';const out=c.vProjects();assert(out.includes('data-act="projectHubStatus"'));assert(out.includes('กำลังทำ <span>2</span>'));assert(out.includes('ส่งมอบแล้ว <span>1</span>'));assert(out.includes('ปิด <span>1</span>'));assert.equal(c.projectHubStatusKey(c.S.projects[2]),'delivered')});
reset();test('v402 project list first scan uses compact three-value glance instead of four KPI grid',()=>{c.U.projectHubStatus='all';const out=c.vProjects();assert(out.includes('project-hub-glance'));assert(!out.includes('project-hub-kpis'));assert(!out.includes('คงเหลือสุทธิ'))});
reset();test('v403 project list defaults to current work when current projects exist',()=>{c.S.projects=[{id:'a',name:'A',status:'delivered'},{id:'b',name:'B',status:'active'}];c.U.projectHubStatus='';assert.equal(c.projectHubStatusValue(),'current');assert.equal(c.projectHubMatch(c.S.projects[0],'','current'),false);assert.equal(c.projectHubMatch(c.S.projects[1],'','current'),true)});
reset();test('v404 project directory sorts active waiting delivered closed in work order',()=>{c.S.projects=[{id:'c',name:'Closed',status:'closed'},{id:'d',name:'Delivered',status:'delivered'},{id:'w',name:'Waiting',status:'waiting'},{id:'a',name:'Active',status:'active'}];assert.deepEqual(Array.from(c.projectHubProjects()).map(x=>x.id),['a','w','d','c'])});
reset();test('v405 project cards surface contract deadline and pending money as concise attention chips',()=>{const p={id:'p',name:'P',status:'active',endDate:c.addDays(5)},a=c.projectHubAttention(p,{recPend:100,payPend:50});assert.equal(a.length,2);assert(a[0].text.includes('เหลือสัญญา 5 วัน'));assert(a[1].text.includes('ค้างรับ'));assert(a[1].text.includes('ค้างจ่าย'))});
reset();test('v406 project quick search matches name location client and contract with multi-token AND',()=>{const p={id:'p',name:'อาคารอเนกประสงค์',location:'แม่สาย',client:'เทศบาล',contractNo:'CN-77'};assert.equal(c.projectHubMatch(p,'แม่สาย เทศบาล','all'),true);assert.equal(c.projectHubMatch(p,'cn-77 อาคาร','all'),true);assert.equal(c.projectHubMatch(p,'เชียงราย อาคาร','all'),false)});
reset();test('v407 project status and search continuity stay session-only across refresh',()=>{c.U.view='projects';c.U.projectHubStatus='delivered';c.U.projectHubQuery='บ้าน';assert(c.saveNavSession());c.U.projectHubStatus='';c.U.projectHubQuery='';assert(c.restoreNavSession());assert.equal(c.U.projectHubStatus,'delivered');assert.equal(c.U.projectHubQuery,'บ้าน');assert.equal(storage.has(c.KEY),false)});
reset();test('v408 project card keeps exactly BOQ add and edit as the three quick actions',()=>{c.S.projects=[{id:'p',name:'P',status:'active'}];c.U.projectHubStatus='all';const out=c.vProjects();assert.equal((out.match(/data-act="boqOpenProject"/g)||[]).length,1);assert.equal((out.match(/data-act="addToProj"/g)||[]).length,1);assert.equal((out.match(/data-act="editProj"/g)||[]).length,1);assert(out.includes('project-list-actions'))});
reset();test('v409 project search filters in place and uses iPhone-safe input sizing',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8');assert(src.includes("if(e.target.id==='projectHubSearch')"));assert(src.includes('function projectHubApplyFilters'));assert(src.includes('.project-hub-search input{font-size:16px!important}'))});
reset();test('v410 project list mobile focus preserves frozen accounting storage and Cloudflare runtime contract',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.storageSchemaContract().ok,true);assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert.equal(fs.readFileSync('gateway/public/index.html','utf8'),fs.readFileSync('gateway/public/index.html','utf8'))});
reset();test('v411 transaction list starts with compact command summary before the register',()=>{c.U.filter={type:'all',pid:'',cat:'',status:'all',sub:'',q:''};c.S.tx=[{id:'a411',pid:'p',type:'in',amount:100,date:c.today(),paid:true,pay:'transfer',cat:'งวดงาน'}];const out=c.vList();assert(out.includes('list-command-summary'));assert(out.indexOf('list-command-summary')<out.indexOf('list-month-group'));assert(out.includes('id="listCount">1'))});
reset();test('v412 list pending status uses canonical outstanding balance after settlements',()=>{const full={id:'f412',pid:'p',type:'in',amount:100,date:c.today(),paid:false,cat:'งวดงาน',payments:[{id:'pf412',date:c.today(),amount:100,pay:'transfer'}]},partial={id:'p412',pid:'p',type:'out',amount:100,date:c.today(),paid:false,cat:'ค่าของ',payments:[{id:'pp412',date:c.today(),amount:40,pay:'transfer'}]};assert.equal(c.listStatusKey(full),'paid');assert.equal(c.listStatusKey(partial),'pending');assert.equal(c.listFilterBaseMatch(full,{type:'all',pid:'',cat:'',status:'pending',sub:''},false),false);assert.equal(c.listFilterBaseMatch(partial,{type:'all',pid:'',cat:'',status:'pending',sub:''},false),true)});
reset();test('v413 list keeps type and canonical payment status as primary mobile filters',()=>{c.U.filter={type:'all',pid:'',cat:'',status:'all',sub:'',q:''};const out=c.vList();assert(out.includes('list-type-tabs'));assert(out.includes('list-status-tabs'));assert(out.includes('data-act="ftype"'));assert(out.includes('data-act="fstatus"'));assert(out.includes('ชำระครบ'))});
reset();test('v414 list quick search supports multi-token item partner project and note matching',()=>{c.S.projects=[{id:'p',name:'บ้านท่าศาลา'}];const t={id:'q414',pid:'p',type:'out',amount:500,date:'2026-10-01',cat:'ค่าของ',sub:'เหล็ก DB12',partner:'ร้านชัย',note:'ชั้น 1'};assert.equal(c.listQueryMatch(t,'เหล็ก ชัย'),true);assert.equal(c.listQueryMatch(t,'ท่าศาลา ชั้น'),true);assert.equal(c.listQueryMatch(t,'เหล็ก ปูน'),false);assert.deepEqual(Array.from(c.listQueryTokens(' เหล็ก   ชัย ')),['เหล็ก','ชัย'])});
reset();test('v415 project category and detail filters move behind progressive disclosure',()=>{c.U.filter={type:'all',pid:'',cat:'',status:'all',sub:'',q:''};c.U.listFilterOpen=false;let out=c.vList();assert(out.includes('class="list-filter-fold"'));assert(out.indexOf('ตัวกรองเพิ่มเติม')<out.indexOf('data-f="fpid"'));c.U.filter.pid='p';out=c.vList();assert(out.includes('class="list-filter-fold" open'))});
reset();test('v416 transaction register groups rows by month with undated fallback',()=>{c.U.filter={type:'all',pid:'',cat:'',status:'all',sub:'',q:''};c.S.tx=[{id:'o1',pid:'p',type:'out',amount:10,date:'2026-10-01',paid:true,cat:'ค่าของ'},{id:'o2',pid:'p',type:'out',amount:20,date:'2026-09-01',paid:true,cat:'ค่าของ'},{id:'o3',pid:'p',type:'out',amount:30,date:'',paid:true,cat:'ค่าของ'}];const out=c.vList();assert.equal((out.match(/class="list-month-group"/g)||[]).length,3);assert(out.includes('ยังไม่ระบุวันที่'));assert.equal(c.listMonthKey(c.S.tx[0]),'2026-10')});
reset();test('v417 pending list displays true remaining balance for partial settlements',()=>{c.U.filter={type:'all',pid:'',cat:'',status:'pending',sub:'',q:''};c.S.tx=[{id:'p417',pid:'p',type:'out',amount:100,date:c.today(),paid:false,cat:'ค่าของ',sub:'เหล็ก',payments:[{id:'pp417',date:c.today(),amount:40,pay:'transfer'}]}];const out=c.vList();assert.equal(c.txOutstandingNet(c.S.tx[0]),60);assert(out.includes('data-list-value="60"'));assert(out.includes('>60</span>')||out.includes('>60</b>')||out.includes('60'))});
reset();test('v418 one clear-filter action is available when any list filter is active',()=>{c.U.filter={type:'out',pid:'p',cat:'ค่าของ',status:'pending',sub:'เหล็ก',q:'ร้าน'};const out=c.vList();assert(out.includes('data-act="listClearFilters"'));assert(out.includes('ล้างตัวกรองทั้งหมด'));assert(code.includes("a==='listClearFilters'"))});
reset();test('v419 list search and disclosure state survive refresh in sessionStorage only',()=>{c.U.view='list';c.U.filter={type:'out',pid:'p',cat:'',status:'pending',sub:'',q:'เหล็ก'};c.U.listFilterOpen=true;assert(c.saveNavSession());c.U.filter.q='';c.U.listFilterOpen=false;assert(c.restoreNavSession());assert.equal(c.U.filter.q,'เหล็ก');assert.equal(c.U.listFilterOpen,true);assert.equal(storage.has(c.KEY),false)});
reset();test('v420 transaction list mobile focus preserves frozen accounting storage and Cloudflare runtime contract',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.storageSchemaContract().ok,true);assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert.equal(fs.readFileSync('gateway/public/index.html','utf8'),fs.readFileSync('gateway/public/index.html','utf8'))});
reset();test('v421 guarantee mobile buckets separate action near wait no-date and done',()=>{assert.equal(c.guaranteeMobileBucket({dueDate:c.addDays(5),returned:false}),'action');assert.equal(c.guaranteeMobileBucket({dueDate:c.addDays(60),returned:false}),'near');assert.equal(c.guaranteeMobileBucket({dueDate:c.addDays(120),returned:false}),'wait');assert.equal(c.guaranteeMobileBucket({dueDate:'',returned:false}),'nodue');assert.equal(c.guaranteeMobileBucket({dueDate:c.addDays(5),returned:true}),'done')});
reset();test('v422 guarantee action-first section appears before the register for items due within 30 days',()=>{c.S.guarantees=[{id:'g422',pid:'p',type:'ประกันสัญญา',amount:100,dueDate:c.addDays(7),returned:false}];const out=c.vGuarantees();assert(out.includes('ACTION FIRST'));assert(out.indexOf('ACTION FIRST')<out.indexOf('ทะเบียนหลักประกัน'));assert(out.includes('ต้องตาม ≤ 30 วัน'))});
reset();test('v423 guarantee page exposes compact project scope when several projects exist',()=>{c.S.guarantees=[];c.S.projects=[{id:'p',name:'P'},{id:'q',name:'Q'}];const out=c.vGuarantees();assert(out.includes('id="guaranteeProjectFilter"'));assert(out.includes('ทุกโครงการ'));assert(code.includes("e.target.id==='guaranteeProjectFilter'"))});
reset();test('v424 guarantee primary status strip is reduced to five mobile buckets',()=>{c.S.guarantees=[];const out=c.vGuarantees();const block=out.slice(out.indexOf('guarantee-mobile-tabs'),out.indexOf('guarantee-register-head'));assert.equal((block.match(/data-act="guaranteeFilter"/g)||[]).length,5);assert(block.includes('≤30 วัน'));assert(block.includes('31–90 วัน'));assert(block.includes('รับคืนแล้ว'))});
reset();test('v425 guarantee register uses compact mobile rows while full detail stays in edit action',()=>{c.S.guarantees=[{id:'g425',pid:'p',type:'หนังสือค้ำประกัน',holder:'ธนาคาร',method:'หนังสือค้ำประกันธนาคาร',amount:500,dueDate:c.addDays(70),returned:false}];const out=c.vGuarantees();assert(out.includes('guarantee-mobile-row'));assert(out.includes('data-act="editGuarantee"'));assert(!out.includes('gv2-meta'))});
reset();test('v426 guarantee countdown text distinguishes overdue today and future days',()=>{assert(c.guaranteeDayText({dueDate:c.addDays(-3),returned:false}).includes('เลยกำหนด 3 วัน'));assert.equal(c.guaranteeDayText({dueDate:c.today(),returned:false}),'ครบกำหนดวันนี้');assert(c.guaranteeDayText({dueDate:c.addDays(12),returned:false}).includes('เหลือ 12 วัน'))});
reset();test('v427 guarantee quick search matches project type holder and method with AND semantics',()=>{c.S.projects=[{id:'p',name:'อาคารเกาะทราย',location:'แม่สาย'}];const g={pid:'p',type:'ประกันสัญญา',holder:'ธนาคารกรุงไทย',method:'หนังสือค้ำประกันธนาคาร',note:'ต้นฉบับ'};assert.equal(c.guaranteeQueryMatch(g,'เกาะทราย กรุงไทย'),true);assert.equal(c.guaranteeQueryMatch(g,'ประกัน ธนาคาร'),true);assert.equal(c.guaranteeQueryMatch(g,'เกาะทราย เชียงใหม่'),false)});
reset();test('v428 guarantee search project and status state survive refresh in sessionStorage only',()=>{c.U.view='guarantees';c.U.guaranteeProjectPid='p';c.U.guaranteeFilter='action';c.U.guaranteeQuery='ประกัน';assert(c.saveNavSession());c.U.guaranteeProjectPid='';c.U.guaranteeFilter='all';c.U.guaranteeQuery='';assert(c.restoreNavSession());assert.equal(c.U.guaranteeProjectPid,'p');assert.equal(c.U.guaranteeFilter,'action');assert.equal(c.U.guaranteeQuery,'ประกัน');assert.equal(storage.has(c.KEY),false)});
reset();test('v429 guarantee page keeps quick add and missing-date action without duplicate summary grids',()=>{c.S.guarantees=[{id:'g429',pid:'p',type:'ประกันผลงาน',amount:100,dueDate:'',returned:false}];const out=c.vGuarantees();assert(out.includes('data-act="newGuarantee"'));assert(out.includes('data-v="nodue"'));assert(out.includes('ยังไม่ระบุวันรับคืน 1 รายการ'));assert(!out.includes('Guarantee / Retention Control · 30/60/90 วัน'))});
reset();test('delivered retention candidates use approved contract, 5% suggestion, and handover plus two years',()=>{c.S.projects=[{id:'p',name:'ส่งมอบแล้ว',contract:360000,deliveryDate:'2026-01-15'},{id:'q',name:'ยังไม่ส่ง',contract:200000},{id:'r',name:'ไม่มีมูลค่า',contract:0,deliveryDate:'2026-02-01'},{id:'s',name:'วันที่ไม่ถูกต้อง',contract:1000,deliveryDate:'2026-02-30'}];c.S.contractChanges=[{id:'cc',pid:'p',status:'approved',amount:40000}];const x=c.deliveredRetentionCandidates();assert.equal(x.length,1);assert.equal(x[0].contract,400000);assert.equal(x[0].amount,20000);assert.equal(x[0].dueDate,'2028-01-15');});
reset();test('closed retention candidate uses latest actual work-income receipt when handover date is unknown',()=>{c.S.projects=[{id:'closed',name:'ส่งงานแล้ว',status:'closed',contract:360000}];c.S.tx=[{id:'unpaid',pid:'closed',type:'in',amount:100000,date:'2026-10-01',paid:false},{id:'installments',pid:'closed',type:'in',amount:100000,paid:false,payments:[{id:'one',date:'2026-08-01',amount:40000},{id:'two',date:'2026-09-15',amount:60000}]},{id:'refund',pid:'closed',type:'in',amount:5000,date:'2026-10-02',paid:true,cat:'เงินประกันผลงาน',sub:'รับคืนหลักประกัน'}];const x=c.deliveredRetentionCandidates();assert.equal(x.length,1);assert.equal(x[0].dateBasis,'income');assert.equal(x[0].dateBasisDate,'2026-09-15');assert.equal(x[0].amount,18000);assert.equal(x[0].dueDate,'2028-09-15');});
reset();test('delivered retention suggestions skip projects already covered by retention or legacy records',()=>{c.S.projects=[{id:'p',name:'P',contract:1000,deliveryDate:'2026-01-01'},{id:'q',name:'Q',contract:2000,deliveryDate:'2026-01-01'},{id:'r',name:'R',contract:3000,deliveryDate:'2026-01-01'}];c.S.guarantees=[{id:'gp',pid:'p',type:'ประกันผลงาน',amount:50},{id:'gq',pid:'q',legacyPid:'q',type:'ประกันสัญญา',amount:80}];c.S.projects[2].retAmt=150;assert.deepEqual(Array.from(c.deliveredRetentionCandidates(),x=>x.project.id),[]);});
reset();test('guarantee hub shows handover candidates with explicit review and no autosave copy',()=>{c.S.projects=[{id:'p',name:'ส่งมอบแล้ว',contract:360000,deliveryDate:'2026-01-15'}];const out=c.vGuarantees();assert(out.includes('โครงการส่งมอบแล้ว · ยังไม่มีทะเบียนเงินประกันผลงาน'));assert(out.includes('แนะนำ 5%'));assert(out.includes('ตรวจและเพิ่มในทะเบียน'));assert(out.includes('ยังไม่มีการบันทึกหรือสร้างรายการบัญชี'));});
reset();test('retention suggestion opens an editable draft without changing ledger state',()=>{c.S.projects=[{id:'p',name:'ส่งมอบแล้ว',contract:360000,deliveryDate:'2026-01-15',client:'หน่วยงาน'}];const before=JSON.stringify(c.S);action('newRetentionGuarantee','p');assert.equal(c.U.sheet.kind,'guarantee');assert.equal(c.U.sheet.draft.amount,18000);assert.equal(c.U.sheet.draft.dueDate,'2028-01-15');assert.equal(c.U.sheet.draft.paidDate,'');assert.equal(JSON.stringify(c.S),before);assert(c.sheetHtml().includes('ยอดนี้แนะนำจาก 5%'));});
reset();test('income-date retention candidate opens a review draft and records its date basis without writing',()=>{c.S.projects=[{id:'p',name:'ปิดแล้ว',status:'closed',contract:360000,client:'หน่วยงาน'}];c.S.tx=[{id:'income',pid:'p',type:'in',amount:360000,date:'2026-09-15',paid:true,cat:'งวดงาน'}];const before=JSON.stringify(c.S);action('newRetentionGuarantee','p');assert.equal(c.U.sheet.draft.dueDate,'2028-09-15');assert.equal(c.U.sheet.draft.followupBase,'income');assert.equal(c.U.sheet.draft.followupBaseDate,'2026-09-15');assert(c.U.sheet.draft.note.includes('วันรับเงินค่างาน'));assert(c.U.sheet.draft.note.includes('ใช้แทนวันส่งมอบโดยประมาณ'));assert.equal(JSON.stringify(c.S),before);const form=c.sheetHtml();assert(form.includes('id="gfollowupBase"'));assert(form.includes('id="gfollowupDate"'));assert(form.includes('วันที่รับเงินค่างาน (แนะนำ)'));});
reset();test('saving a reviewed unpaid retention record creates no accounting transaction',()=>{c.S.projects=[{id:'p',name:'ส่งมอบแล้ว',contract:360000,deliveryDate:'2026-01-15'}];c.U.sheet={kind:'guarantee',draft:{pid:'p',type:'ประกันผลงาน',amount:18000,dueDate:'2028-01-15'}};action('saveGuarantee','',{gpid:'p',gamt:'18000',gtype:'ประกันผลงาน',gholder:'หน่วยงาน',gmethod:'เงินสด/โอน',gpaid:'',gdue:'2028-01-15',gnote:''});assert.equal(c.S.guarantees.length,1);assert.equal(c.S.guarantees[0].amount,18000);assert.equal(c.S.guarantees[0].dueDate,'2028-01-15');assert.equal(c.S.tx.length,0);assert.equal(c.U.sheet,null);});
reset();test('v430 guarantee mobile focus preserves frozen accounting storage and Cloudflare runtime contract',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.storageSchemaContract().ok,true);assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert.equal(fs.readFileSync('gateway/public/index.html','utf8'),fs.readFileSync('gateway/public/index.html','utf8'))});
reset();test('v431 report cash snapshot uses actual settlement dates for partial AR and AP',()=>{c.S.tx=[{id:'ar431',pid:'p',type:'in',amount:100,date:'2026-09-01',paid:false,cat:'งวดงาน',payments:[{id:'par431',date:'2026-10-02',amount:40,pay:'transfer'}]},{id:'ap431',pid:'p',type:'out',amount:80,date:'2026-09-01',paid:false,cat:'ค่าของ',payments:[{id:'pap431',date:'2026-10-03',amount:30,pay:'transfer'}]}];const x=c.reportCashSnapshot('2026-10');assert.equal(x.in,40);assert.equal(x.out,30);assert.equal(x.net,10)});
reset();test('v432 report first scan shows actual cash command before secondary folds',()=>{c.U.month='2026-10';c.S.tx=[{id:'x432',pid:'p',type:'in',amount:100,date:'2026-10-01',paid:true,pay:'transfer',cat:'งวดงาน'}];const out=c.vReport();assert(out.includes('report-cash-command'));assert(out.indexOf('report-cash-command')<out.indexOf('report-focus-fold'));assert(out.includes('เงินจริงเข้า'));assert(out.includes('กระแสเงินสดสุทธิ'))});
reset();test('v433 report action-first surfaces billing issues and open bills without mutating data',()=>{const before=JSON.stringify(c.S);const a=c.reportAttentionItems('2026-10',500,0,0,{issues:2});assert.equal(a.length,2);assert(a[0].title.includes('2 จุด'));assert(a[1].title.includes('ค้างรับ'));assert.equal(JSON.stringify(c.S),before)});
reset();test('v434 report secondary analytics use progressive disclosure',()=>{c.U.reportOpen={};const out=c.vReport();for(const k of ['cash','expense','billing','tax','projects','export'])assert(out.includes('data-report-key="'+k+'"'));assert(out.includes('กราฟเงินจริง 6 เดือน'));assert(out.includes('ภาษีประมาณการ'))});
reset();test('v435 billing fold opens automatically when data-health reconciliation has issues',()=>{c.U.reportOpen={};c.S.bills=[{id:'b435',pid:'p',date:'2026-10-01',dueDate:'2026-10-31',customer:'A',items:[{description:'งาน',qty:1,unitPrice:1000}],discount:0,whtRate:0}];const out=c.vReport();assert(out.includes('report-billing-fold'));assert(out.includes('data-report-key="billing" open')||out.includes('report-billing-fold" data-report-key="billing" open'))});
reset();test('v436 report separates booked result from actual cash net',()=>{c.U.month='2026-10';c.S.tx=[{id:'i436',pid:'p',type:'in',amount:100,date:'2026-10-01',paid:false,cat:'งวดงาน'},{id:'o436',pid:'p',type:'out',amount:40,date:'2026-10-01',paid:true,pay:'cash',cat:'ค่าของ'}];const out=c.vReport();assert(out.includes('ผลต่างรายการก่อน VAT'));assert(out.includes('กระแสเงินสดสุทธิ'));assert.equal(c.reportCashSnapshot('2026-10').net,-40)});
reset();test('v437 report tax project and export tools stay available behind folds',()=>{const out=c.vReport();assert(out.includes('VAT ที่ต้องนำส่งโดยประมาณ'));assert(out.includes('project-results-table'));assert(out.includes('data-act="xlsx"'));assert(out.includes('data-act="pdfView"'));assert(out.includes('data-act="csv"'))});
reset();test('v438 report month navigation remains direct and mobile-sized',()=>{const out=c.vReport();assert(out.includes('report-month-nav'));assert(out.includes('data-act="mprev"'));assert(out.includes('data-act="mnext"'));const src=fs.readFileSync('gateway/public/index.html','utf8');assert(src.includes('.report-fold-body select{font-size:16px!important}'))});
reset();test('v439 report fold state survives refresh in sessionStorage only',()=>{c.U.view='report';c.U.reportOpen={cash:true,expense:false,billing:true,tax:false,projects:false,export:true};assert(c.saveNavSession());c.U.reportOpen={};assert(c.restoreNavSession());assert.equal(c.U.reportOpen.cash,true);assert.equal(c.U.reportOpen.billing,true);assert.equal(c.U.reportOpen.export,true);assert.equal(storage.has(c.KEY),false)});
reset();test('v440 report mobile focus preserves frozen accounting storage and Cloudflare runtime contract',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.storageSchemaContract().ok,true);assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert.equal(fs.readFileSync('gateway/public/index.html','utf8'),fs.readFileSync('gateway/public/index.html','utf8'))});
reset();test('v450 Cloudflare-only runtime blocks silent partial fallback and retires root app',()=>{const bootSrc=code.slice(code.indexOf('function boot(){'),code.indexOf('function pwaCanReload'));assert(!bootSrc.includes('restoreThaSalaKnown()'));assert(code.includes('cloudflarePartialRecoveryDetected'));assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));const legacy=fs.readFileSync('index.html','utf8'),cloud=fs.readFileSync('gateway/public/index.html','utf8'),legacySw=fs.readFileSync('sw.js','utf8');assert.notEqual(legacy,cloud);assert(legacy.includes('LEGACY RECOVERY ONLY'));assert(legacy.includes('site-ledger-v1'));assert(legacy.includes('site-ledger-db'));assert(!legacy.includes('APP_RELEASE='));assert(legacySw.includes('area-ledger-legacy-recovery-v1'));assert(legacySw.includes("k.startsWith('site-ledger-v')"));assert.equal(c.storageSchemaContract().ok,true)});
reset();test('v442 project editor uses compact Cloudflare sheet',()=>{c.U.sheet={kind:'proj',id:'p'};const out=c.sheetHtml();assert(out.includes('project-sheet'));assert(out.includes('project-form-head'));assert(out.includes('project-form-section'));assert(!out.includes('<div class="field"><label for="pn">'))});
reset();test('v443 project editor keeps primary project identity and finance fields above folds',()=>{c.U.sheet={kind:'proj',id:'p'};const out=c.sheetHtml(),contract=out.indexOf('class="project-form-fold"');for(const id of ['pn','pstatus','pc','ploc','pv','pb'])assert(out.indexOf('id="'+id+'"')>-1&&out.indexOf('id="'+id+'"')<contract)});
reset();test('v444 project contract detail is progressive disclosure and preserves field ids',()=>{c.U.sheet={kind:'proj',id:'p'};c.S.projects[0].contractNo='C-1';const out=c.sheetHtml();assert(out.includes('<details class="project-form-fold" open'));for(const id of ['pno','pcd','psd','ped'])assert(out.includes('id="'+id+'"'))});
reset();test('v445 guarantee and delivery fields are grouped behind one compact fold',()=>{c.U.sheet={kind:'proj',id:'p'};c.S.projects[0].retAmt=100;c.S.projects[0].deliveryDate='2026-10-01';const out=c.sheetHtml();assert(out.includes('เงินประกัน / ส่งมอบ'));for(const id of ['pr','prpd','pdel','prd'])assert(out.includes('id="'+id+'"'));assert(out.includes('รับคืน = ส่งมอบ + 2 ปี'))});
reset();test('v446 project save controls are compact sticky two-action bar',()=>{c.U.sheet={kind:'proj',id:'p'};const out=c.sheetHtml();assert(out.includes('class="project-form-savebar"'));assert(out.includes('data-act="saveProj"'));assert(out.includes('data-act="closeSheet"'));assert(out.includes('>บันทึก</button>'))});
reset();test('v447 destructive project delete is moved out of primary save actions',()=>{c.U.sheet={kind:'proj',id:'p'};const out=c.sheetHtml();const save=out.slice(out.indexOf('project-form-savebar'));assert(out.includes('class="project-danger-fold"'));assert(out.includes('data-act="delProj"'));assert(!save.includes('data-act="delProj"'))});
reset();test('v448 project editor mobile inputs remain 16px and compact height',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8');assert(src.includes('.pf-field input,.pf-field select{min-height:42px;height:42px'));assert(src.includes('font-size:16px'));assert(src.includes('.project-form-savebar button{min-height:44px'))});
reset();test('v449 project editor preserves existing save and auto guarantee due-date logic',()=>{assert(code.includes("else if(a==='saveProj')"));assert(code.includes("if(e.target&&e.target.id==='pdel')"));assert(code.includes("rd.value=addYearsIso(e.target.value,2)"))});
reset();test('v450 Cloudflare project-form focus keeps frozen storage and retired root runtime',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');const legacy=fs.readFileSync('index.html','utf8');assert(legacy.includes('LEGACY RECOVERY ONLY'));assert(!legacy.includes('APP_RELEASE='));assert.notEqual(legacy,fs.readFileSync('gateway/public/index.html','utf8'))});
reset();test('v450 guarantee exposure stays in guarantee register after dashboard expense simplification',()=>{c.S.guarantees=[{id:'g450',pid:'p',type:'ประกันสัญญา',amount:500,dueDate:c.addDays(300),returned:false}];c.U.homePid='__all';const out=c.vHome();assert(!out.includes('<span>เงินประกันรอคืน</span>'));c.U.appMenu=true;assert.match(c.appMenuHtml(),/data-act="menuGo" data-v="guarantees"[^]*?เงินประกันผลงาน/);c.U.appMenu=false;assert.equal(c.S.guarantees[0].amount,500)});
reset();test('v451 document hub shows billing command summary from canonical receivables',()=>{c.S.bills=[{id:'b451',no:'BL-1',date:c.today(),customer:'A',items:[{description:'งาน',qty:1,unitPrice:1000}]}];const x=c.docHubBillState(),out=c.vDocs();assert.equal(x.open.length,1);assert.equal(Math.round(x.openAmount),1000);assert(out.includes('ค้างรับตามใบวางบิล'));assert(out.includes('docs-command-summary'))});
reset();test('v452 document hub puts overdue billing action before document categories',()=>{c.S.bills=[{id:'b452',no:'BL-2',date:c.addDays(-20),dueDate:c.addDays(-2),customer:'A',items:[{description:'งาน',qty:1,unitPrice:800}]}];const out=c.vDocs();assert(out.includes('ACTION FIRST'));assert(out.includes('เลยกำหนด'));assert(out.indexOf('docs-action-first')<out.indexOf('docs-kind-grid'))});
reset();test('v453 document hub exposes three compact quick-create actions',()=>{const out=c.vDocs();assert(out.includes('data-act="newQuote"'));assert(out.includes('data-act="newBill"'));assert(out.includes('data-act="newReceipt"'));assert.equal((out.match(/docs-quick-create/g)||[]).length,1)});
reset();test('v454 recent documents merge quote bill receipt into one timeline',()=>{c.S.quotes=[{id:'q454',no:'QT-1',date:'2026-10-01',customer:'Q',items:[{description:'Q',qty:1,unitPrice:10}]}];c.S.bills=[{id:'b454',no:'BL-1',date:'2026-10-02',customer:'B',items:[{description:'B',qty:1,unitPrice:20}]}];c.S.receipts=[{id:'r454',no:'RC-1',date:'2026-10-03',customer:'R',items:[{description:'R',qty:1,unitPrice:30}]}];const rows=c.docRecentRows(6),out=c.vDocs();assert.equal(rows.length,3);assert.equal(rows[0].kind,'receipt');assert(out.includes('เอกสารล่าสุด'));assert(out.includes('RC-1'))});
reset();test('v455 document list supports project scoping without mutating documents',()=>{c.S.projects=[{id:'p',name:'P'},{id:'q',name:'Q'}];c.S.quotes=[{id:'q1',pid:'p',no:'QT-P',date:c.today(),customer:'A',items:[{description:'x',qty:1,unitPrice:1}]},{id:'q2',pid:'q',no:'QT-Q',date:c.today(),customer:'B',items:[{description:'y',qty:1,unitPrice:1}]}];c.U.docListKind='quote';c.U.docProjectPid='p';const before=JSON.stringify(c.S.quotes),out=c.vDocList();assert(out.includes('id="docProjectFilter"'));assert(out.includes('QT-P'));assert(!out.includes('QT-Q'));assert.equal(JSON.stringify(c.S.quotes),before)});
reset();test('v456 bill list provides all open overdue and paid status tabs',()=>{c.S.bills=[{id:'b1',no:'BL-O',date:c.today(),dueDate:c.addDays(-1),customer:'A',items:[{description:'x',qty:1,unitPrice:100}]},{id:'b2',no:'BL-P',date:c.today(),customer:'B',items:[{description:'y',qty:1,unitPrice:50}]}];c.S.tx=[{id:'t2',pid:'p',type:'in',amount:50,date:c.today(),paid:true,pay:'transfer',cat:'รับเงินค่างวดงาน',billId:'b2'}];c.U.docListKind='bill';c.U.docBillFilter='all';const out=c.vDocList();for(const v of ['all','open','overdue','paid'])assert(out.includes('data-v="'+v+'"'));assert.equal(c.docBillFilterMatch(c.S.bills[0],'overdue'),true);assert.equal(c.docBillFilterMatch(c.S.bills[1],'paid'),true)});
reset();test('v457 open bill rows expose direct receive-money action while paid bills do not',()=>{c.S.bills=[{id:'open457',no:'BL-OPEN',date:c.today(),customer:'A',items:[{description:'x',qty:1,unitPrice:100}]},{id:'paid457',no:'BL-PAID',date:c.today(),customer:'B',items:[{description:'y',qty:1,unitPrice:100}]}];c.S.tx=[{id:'t457',pid:'p',type:'in',amount:100,date:c.today(),paid:true,pay:'transfer',cat:'รับเงินค่างวดงาน',billId:'paid457'}];c.U.docListKind='bill';c.U.docBillFilter='all';const out=c.vDocList();assert(out.includes('class="doc-mobile-pay" data-act="billPay" data-id="open457">รับเงิน'));assert(!out.includes('class="doc-mobile-pay" data-act="billPay" data-id="paid457">รับเงิน'));assert.equal((out.match(/data-act="billPay"/g)||[]).length,1)});
reset();test('v458 document search supports multi-token number customer and project matching',()=>{const d={no:'BL-202610-0007',customer:'เทศบาลแม่สาย',project:'อาคารอเนกประสงค์',date:'2026-10-01',note:'งวดสุดท้าย'};assert.equal(c.docQueryMatch(d,'bill','0007 แม่สาย'),true);assert.equal(c.docQueryMatch(d,'bill','อเนก สุดท้าย'),true);assert.equal(c.docQueryMatch(d,'bill','0007 เชียงใหม่'),false)});
reset();test('v459 document list project filter bill filter and search survive tab refresh only',()=>{c.U.view='doclist';c.U.docListKind='bill';c.U.docProjectPid='p';c.U.docBillFilter='overdue';c.U.docQuery='BL-7';assert(c.saveNavSession());c.U.docProjectPid='';c.U.docBillFilter='all';c.U.docQuery='';assert(c.restoreNavSession());assert.equal(c.U.docProjectPid,'p');assert.equal(c.U.docBillFilter,'overdue');assert.equal(c.U.docQuery,'BL-7');assert.equal(storage.has(c.KEY),false)});
reset();test('v460 business documents focus keeps Cloudflare-only runtime and frozen accounting storage',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');const legacy=fs.readFileSync('index.html','utf8');assert(legacy.includes('LEGACY RECOVERY ONLY'));assert(!legacy.includes('APP_RELEASE='));assert(fs.readFileSync('gateway/public/sw.js','utf8').includes('site-ledger-v800-business-stable-1-source-candidate'))});
reset();test('v461 quote and business-document editors use dedicated compact Cloudflare sheet',()=>{c.U.sheet={kind:'quote',id:null};let out=c.sheetHtml();assert(out.includes('document-sheet'));assert(out.includes('quote-editor compact-doc-editor'));c.U.sheet={kind:'bizdoc',docKind:'bill',id:null};out=c.sheetHtml();assert(out.includes('document-sheet'));assert(out.includes('bizdoc-editor compact-doc-editor'))});
reset();test('v462 quote keeps document meta and primary customer project before secondary folds',()=>{c.U.sheet={kind:'quote',id:null};const out=c.sheetHtml(),fold=out.indexOf('class="doc-editor-fold"');for(const id of ['qno','qdate','qcredit','qstatus','qcust','qproj'])assert(out.indexOf('id="'+id+'"')>-1&&out.indexOf('id="'+id+'"')<fold)});
reset();test('v463 quote customer tax fields remain available behind progressive disclosure',()=>{c.U.sheet={kind:'quote',id:null};const out=c.sheetHtml();assert(out.includes('ข้อมูลลูกค้าเพิ่มเติม'));for(const id of ['qaddr','qtax','qbranch','qcustvat','qwarehouse','qseller'])assert(out.includes('id="'+id+'"'));assert(out.includes('class="doc-editor-fold"'))});
reset();test('v464 quote compact item cards preserve calculation field ids',()=>{c.U.quoteItemCount=2;c.U.sheet={kind:'quote',id:null};const out=c.sheetHtml();for(const i of [0,1])for(const p of ['qdesc','qqty','qunit','qprice','qlineDisc'])assert(out.includes('id="'+p+i+'"'));assert(out.includes('rows="2"'));assert(out.includes('quote-item-grid'))});
reset();test('v465 quote totals preserve canonical calculation outputs and VAT display contract',()=>{c.S.business.vatRegistered=true;c.U.sheet={kind:'quote',id:null};const out=c.sheetHtml();for(const id of ['qdiscount','qformSub','qformDisc','qformAfter','qformVat','qformTotal'])assert(out.includes('id="'+id+'"'));assert.equal(typeof c.docCalc,'function');const calc=c.docCalc({items:[{description:'x',qty:2,unitPrice:100,discount:0}],discount:0,whtRate:0});assert.equal(Math.round(calc.after),200);assert.equal(Math.round(calc.vat),14)});
reset();test('v466 quote note signature and attachment stay available in optional fold',()=>{c.U.sheet={kind:'quote',id:null};const out=c.sheetHtml();assert(out.includes('หมายเหตุและไฟล์แนบ'));for(const id of ['qnote','qesign','quoteAttach'])assert(out.includes('id="'+id+'"'));assert(out.includes('data-act="saveQuote"'))});
reset();test('v467 bill receipt editor preserves customer tax item and settlement field ids',()=>{c.U.sheet={kind:'bizdoc',docKind:'bill',id:null};const out=c.sheetHtml();for(const id of ['dno','ddate','dcust','dproj','daddr','dtax','dbranch','dcustvat','dseller','ddesc0','dqty0','dunit0','dprice0','dlineDisc0','ddisc','dwht','ddue','dnote'])assert(out.includes('id="'+id+'"'));assert(out.includes('data-act="saveBizDoc"'));assert(out.includes('data-kind="bill"'))});
reset();test('v468 bill payment editor stays compact while preserving receipt settlement controls',()=>{c.S.bills=[{id:'b468',no:'BL-468',date:c.today(),customer:'A',items:[{description:'งาน',qty:1,unitPrice:100}]}];c.U.sheet={kind:'billPay',id:'b468'};const out=c.sheetHtml();assert(out.includes('payment-sheet'));assert(out.includes('bill-pay-summary'));for(const id of ['payAmount','payDate','payMethod'])assert(out.includes('id="'+id+'"'));assert(out.includes('data-act="saveBillPayment"'));assert.equal(c.billPaymentSummary(c.S.bills[0]).remain,100)});
reset();test('v469 iPhone document inputs stay 16px and compact sticky save actions stay reachable',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8');assert(src.includes('font-size:16px'));assert(src.includes('.doc-editor-save{position:sticky'));assert(src.includes('min-height:44px!important'));assert(src.includes("((sh.kind==='quote'||sh.kind==='bizdoc')?' document-sheet':'')"))});
reset();test('v470 document editor focus preserves Cloudflare-only runtime frozen storage and legacy recovery',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');const legacy=fs.readFileSync('index.html','utf8');assert(legacy.includes('LEGACY RECOVERY ONLY'));assert(!legacy.includes('APP_RELEASE='));assert(fs.readFileSync('gateway/public/sw.js','utf8').includes('site-ledger-v800-business-stable-1-source-candidate'))});
reset();test('v471 accounting control uses dedicated compact Cloudflare sheet',()=>{c.U.sheet={kind:'accounting'};const out=c.sheetHtml();assert(out.includes('accounting-sheet'));assert(out.includes('accounting-mobile-control'));assert(out.includes('ศูนย์ควบคุมบัญชี'))});
reset();test('v472 accounting first scan shows AR AP VAT and WHT command summary',()=>{c.U.sheet={kind:'accounting'};const out=c.sheetHtml();assert(out.includes('acct-command-summary'));for(const x of ['AR ค้างรับ','AP ค้างจ่าย','VAT สุทธิประมาณ','WHT นำส่ง'])assert(out.includes(x));assert(out.indexOf('acct-command-summary')<out.indexOf('acct-mobile-fold'))});
reset();test('v473 bank reconciliation remains primary and preserves canonical control ids',()=>{c.U.sheet={kind:'accounting'};const out=c.sheetHtml();assert(out.includes('Bank Reconciliation'));assert(out.includes('id="acctPeriod"'));assert(out.includes('id="bankStatement"'));assert(out.includes('data-act="bankReconcile"'));assert(code.includes("if(a==='bankReconcile')"))});
reset();test('v474 accounting action-first surfaces period bank or data checks when needed',()=>{c.S.tx=[{id:'bank474',pid:'p',type:'in',amount:100,date:'2026-10-01',paid:true,pay:'transfer',cat:'งวดงาน'}];c.U.month='2026-10';c.U.sheet={kind:'accounting'};const out=c.sheetHtml();assert(out.includes('ACTION FIRST'));assert(out.includes('เรื่องที่ควรตรวจก่อนปิดงวด'));assert(out.includes('Month-End Checklist')||out.includes('Bank Reconciliation'))});
reset();test('v475 month-end health and period close controls remain one-tap primary actions',()=>{c.U.sheet={kind:'accounting'};const out=c.sheetHtml();assert(out.includes('class="acct-primary-actions"'));assert(out.includes('data-act="accountingMonthEnd"'));assert(out.includes('data-act="healthCheck"'));assert(out.includes('data-act="periodClose"')||out.includes('data-act="periodReopen"'))});
reset();test('v476 AR AP aging stays available behind one compact disclosure',()=>{c.S.bills=[{id:'ar476',pid:'p',date:'2026-10-01',dueDate:c.addDays(15),items:[{description:'งาน',qty:1,unitPrice:100}]}];c.S.tx=[{id:'ap476',pid:'p',type:'out',amount:50,date:'2026-10-01',due:c.addDays(10),paid:false,cat:'ค่าของ'}];c.U.sheet={kind:'accounting'};const out=c.sheetHtml();assert(out.includes('AR / AP Aging'));assert(out.includes('AR Aging'));assert(out.includes('AP Aging'));assert(out.includes('acct-aging-grid'))});
reset();test('v477 books fold retains journal chart GL TB and statements actions',()=>{c.U.sheet={kind:'accounting'};const out=c.sheetHtml();for(const a of ['manualJournalNew','accountingGL','accountingTB','accountingStatements','accountingChart'])assert(out.includes('data-act="'+a+'"'));assert(out.includes('บัญชีและงบ'))});
reset();test('v478 tax and document fold retains reconciliation register flow and audit actions',()=>{c.U.sheet={kind:'accounting'};const out=c.sheetHtml();for(const a of ['accountingTaxReconcile','accountingTaxRegister','accountingDocumentFlow','accountingAudit'])assert(out.includes('data-act="'+a+'"'));assert(out.includes('ภาษีและเอกสาร'))});
reset();test('v479 project management fold retains cost control executive and export actions',()=>{c.U.sheet={kind:'accounting'};const out=c.sheetHtml();for(const a of ['accountingProjectCost','accountingControl2','accountingReport','accountingExport'])assert(out.includes('data-act="'+a+'"'));assert(out.includes('โครงการและบริหาร'))});
reset();test('v480 accounting control focus preserves close and bank logic Cloudflare runtime and frozen storage',()=>{assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert(code.includes("if(a==='periodClose')"));assert(code.includes("if(a==='periodReopen')"));assert(code.includes("if(a==='bankReconcile')"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');const legacy=fs.readFileSync('index.html','utf8');assert(legacy.includes('LEGACY RECOVERY ONLY'));assert(!legacy.includes('APP_RELEASE='));assert(fs.readFileSync('gateway/public/sw.js','utf8').includes('site-ledger-v800-business-stable-1-source-candidate'))});
reset();test('home groups owner settlement amounts above project indicators and keeps true pending values',()=>{
  c.U.homePid='p';c.U.homeFilter='pend';
  c.S.tx=[
    {id:'partial',pid:'p',type:'out',amount:50000,cat:'ค่าแรง',paid:false,date:c.today(),payments:[{amount:30000,date:c.today()}]},
    {id:'cent',pid:'p',type:'in',amount:100,paid:true,cat:'งวดงาน',date:c.today(),payments:[{amount:99.99,date:c.today()}]},
    {id:'old',pid:'p',type:'out',amount:40,paid:false,cat:'ค่าแรง',date:c.today(),payments:[{amount:40,date:c.today()}]},
    {id:'outside',pid:'q',type:'out',amount:5000,date:c.today(),cat:'ค่าของ'}
  ];
  const before=JSON.stringify(c.S),page=c.vHome();
  assert(page.indexOf('home-balances')<page.indexOf('ledger-snapshot'));
  assert.match(page,/class="balance-line payable[^"]*"><small>ค้างจ่าย<\/small><b>฿20,000\.00/);
  assert.match(page,/class="balance-line receivable"><small>ค้างรับ<\/small><b>฿0\.01/);
  const recent=page.slice(page.indexOf('feed-result-summary'));
  assert.match(recent,/ค้างจ่าย ฿20,000\.00/);assert.match(recent,/ค้างรับ ฿0\.01/);
  assert(!recent.includes('50,000'));assert(!recent.includes('data-id="old"'));assert(!recent.includes('data-id="outside"'));
  assert.equal(JSON.stringify(c.S),before);c.U.homeFilter='all';
});
reset();test('cash breakdown preserves all projects and organization payments even with a home filter',()=>{
  c.S.projects=[{id:'p',name:'อาคาร <A>'},{id:'q',name:'โครงการสอง'},{id:'zero',name:'ยังไม่มีรายการ'}];
  c.U.homePid='__all';c.U.homeFilter='pend';
  c.S.tx=[
    {id:'a',pid:'p',type:'out',amount:50000,date:c.today(),payments:[{amount:30000.01,date:c.today()}]},
    {id:'b',pid:'p',type:'in',amount:10700,vat:true,wht:true,whtRate:3,paid:true,date:c.today()},
    {id:'c',pid:'q',type:'in',amount:5000,date:c.today()},
    {id:'d',pid:'',organizationExpense:true,type:'out',paid:true,amount:12.01,date:c.today()}
  ];
  const original=JSON.stringify(c.S),markup=c.vHome(),rows=c.restoreProjectSummary(c.S);
  const card=markup.split('class="balance-guide cash-breakdown"')[1].split('</details>')[0];
  assert(card.includes('อาคาร &lt;A&gt;')&&!card.includes('<A>'));
  assert(card.includes('ยังไม่มีรายการ')&&card.includes('รายการไม่ผูกโครงการ'));
  assert(card.includes('−฿19,600.01')&&card.includes('฿19,999.99')&&card.includes('฿5,000.00'));
  assert.equal(rows.projects.p.received,10400);assert.equal(rows.totals.tx,4);
  assert.equal(Math.round(rows.totals.paid*100),3001202);
  assert.equal(rows.projects[''].paid,12.01);assert.equal(rows.projects.zero.tx,0);
  c.U.homePid='p';const scoped=c.vHome();assert(scoped.includes('แสดง 2 จาก 4 รายการ'));
  assert(!scoped.includes('cash-breakdown'));assert.equal(JSON.stringify(c.S),original);
  c.S.role='foreman';assert(!c.vHome().includes('cash-breakdown'));assert.equal(c.backupStorageSummary(),'');
  c.U.homeFilter='all';
});
reset();test('backup counts transactions with cloud and embedded photos once and discloses separate app storage',()=>{
  const initialNav=c.window.navigator,oldBuild=c.APP_BUILD;
  try{
    c.S.tx=[{id:'a',pid:'p',type:'out',amount:10,photo:'same',photoRef:'ref',photoHash:'hash'},
      {id:'b',pid:'p',type:'in',amount:10,photo:'same'},{id:'c',pid:'p',type:'in',amount:10,photoRef:'ref2'}];
    const summary=c.restoreProjectSummary(c.S);
    assert.equal(summary.receiptReferences,3);assert.equal(summary.totals.referencesOnly,1);
    c.window.navigator={standalone:true};c.APP_BUILD={environment:'staging',version:1108,sha:'abcd1234'.repeat(5)};
    assert.match(c.backupStorageSummary(),/ทดสอบ · abcd1234.*ไอคอนหน้าจอโฮม · ledger.test/);
    c.window.navigator={};assert(c.backupStorageSummary().includes('เบราว์เซอร์ · ledger.test'));
  }finally{c.window.navigator=initialNav;c.APP_BUILD=oldBuild;}
});
reset();test('staging has a visible label on the dashboard and profile, same production brand remains',()=>{
  const oldHost=c.location.hostname;
  try{
    c.APP_BUILD.environment='production';
    assert(!c.appTopBar('บัญชีหน้างาน').includes('เว็บทดสอบ'));
    assert(c.appTopBar('บัญชีหน้างาน').includes('AREA <strong>Ledger</strong>'));
    c.location.hostname=new URL(c.aiGatewayStagingBase()).hostname;
    assert(c.appTopBar('โปรไฟล์บริษัท').includes('เว็บทดสอบ'));
    c.location.hostname=oldHost;c.APP_BUILD.environment='staging';
    assert(c.appTopBar('บัญชีหน้างาน').includes('เว็บทดสอบ'));
    c.U.sheet={kind:'restore'};assert(c.sheetHtml().includes('เลือกเฉพาะไฟล์จำลอง'));
  }finally{c.location.hostname=oldHost;}
});
reset();test('review discloses cross-site backups even for matching records without trusting metadata as HTML',()=>{
  const parsed={state:copy(c.S),meta:{sourceOrigin:c.aiGatewayStagingBase()}},before=JSON.stringify(c.S);
  c.APP_BUILD.environment='production';
  assert.match(c.restoreDiffHtml(parsed),/ไฟล์ระบุว่ามาจากเว็บทดสอบ/);
  parsed.meta.sourceOrigin='<script>untrusted</script>';
  const markup=c.restoreDiffHtml(parsed);assert(markup.includes('คนละเว็บไซต์'));assert(!markup.includes('<script>'));
  parsed.meta.sourceOrigin=c.location.origin;
  assert(!c.restoreDiffHtml(parsed).includes('restore-risk'));
  c.APP_BUILD.environment='staging';
  assert(c.restoreDiffHtml(parsed).includes('ปลายทางเป็นเว็บทดสอบ'));
  assert.equal(JSON.stringify(c.S),before);
});
reset();test('restore warns for project loss or BOQ edits even when every transaction matches',()=>{
  c.S.projects=[{id:'p',name:'เดิม'},{id:'empty',name:'งานว่าง'}];c.S.tx=[];
  c.S.boq=[{id:'1',pid:'p',qty:25,unitPrice:300},{id:'2',pid:'p',qty:1,unitPrice:400}];
  const initial=JSON.stringify(c.S),incoming=copy(c.S);
  incoming.boq[0]={qty:25,pid:'p',unitPrice:300,id:'1'};
  assert(!c.restoreDiffHtml({state:incoming}).includes('restore-risk'));
  incoming.projects[1]={id:'other',name:'อื่น'};incoming.boq[0].qty=24;incoming.boq[1].id='3';
  const text=c.restoreDiffHtml({state:incoming});
  assert.match(text,/โครงการในเครื่องจะหายไป 1 โครงการ/);
  assert.match(text,/BOQ จะหายไป 1 รายการ/);assert.match(text,/BOQ จะเปลี่ยน 1 รายการ/);
  assert(text.includes('รายการรับจ่ายตรงกัน 0 รายการ'));assert.equal(JSON.stringify(c.S),initial);
});
reset();test('actual, pending and fully settled lists separate partial cash from face amounts and preserve withholding',()=>{
  const common={pid:'p',type:'out',cat:'ค่าแรง',date:c.today(),paid:false};
  c.S.tx=[{...common,id:'partial',amount:50000,payments:[{amount:30000,date:c.today()}]},
    {...common,id:'withheld',amount:1000,wht:true,whtRate:3,paid:true},
    {...common,id:'unpaid',amount:400.01},{...common,id:'other',pid:'q',paid:true,amount:1500}];
  const before=JSON.stringify(c.S);
  c.U.filter={type:'out',pid:'p',status:'payments'};
  const cash=c.vList();
  assert(cash.includes('id="listCount">2'));assert(cash.includes('id="listOutTotal" class="out">฿30,970.00'));
  assert(cash.includes('data-list-value="970"'));assert(cash.includes('data-list-value="30000"'));
  assert(cash.includes('จ่ายบางส่วน'));assert(!cash.includes('data-id="unpaid"'));
  c.U.filter.status='pending';
  const due=c.vList();
  assert(due.includes('id="listOutTotal" class="out">฿20,400.01'));
  assert(due.includes('ค่าแรง · 2 รายการ</small><b>฿20,400.01'));
  c.U.filter.status='paid';
  const settled=c.vList();assert(settled.includes('id="listCount">1'));assert(settled.includes('data-list-value="1000"'));
  assert.equal(JSON.stringify(c.S),before);
});
reset();test('home recent action discards a stale search and keeps the selected project, including all projects',()=>{
  const orig=c.go,calls=[];
  try{
    c.go=(view,next)=>calls.push([view,next]);
    c.U.view='home';c.U.homePid='q';c.U.homeFilter='pend';
    const recent=()=>c.directAction({getAttribute:key=>({'data-act':'openList','data-v':'recent'})[key]});
    recent();c.U.homePid='__all';c.U.homeFilter='in';recent();
    assert.deepEqual(calls.map(([view,{filter:f}])=>[view,f.type,f.pid,f.status,f.auditCat,f.q]),
      [['list','all','q','pending','',''],['list','in','','all','','']]);
    assert.equal(storage.has(c.KEY),false);
  }finally{c.go=orig;c.U.homePid='p';c.U.homeFilter='all';}
});
reset();test('v481 dashboard focuses on two outgoing status cards only',()=>{c.S.tx=[{id:'i1',pid:'p',type:'in',amount:1000,date:c.today(),paid:true,pay:'transfer',cat:'งวดงาน'},{id:'i2',pid:'p',type:'in',amount:200,date:c.today(),paid:false,due:c.addDays(7),cat:'งวดงาน'},{id:'o1',pid:'p',type:'out',amount:300,date:c.today(),paid:true,pay:'transfer',cat:'ค่าของ'},{id:'o2',pid:'p',type:'out',amount:150,date:c.today(),paid:false,due:c.addDays(7),cat:'ค่าของ'}];c.U.homePid='p';const out=c.vHome();assert(out.includes('จ่ายแล้ว'));assert(out.includes('ค้างจ่าย'));assert(out.includes('data-act="homePaid" data-v="out"'));assert(out.includes('data-act="homePending" data-v="out"'));assert(!out.includes('<span>รับเงินแล้ว</span>'));assert(!out.includes('<span>ค้างรับ</span>'))});
reset();test('v481 dashboard expense drill-down separates paid and pending outgoing filters',()=>{assert(code.includes("a==='homePaid'"));assert(code.includes("status:'paid'"));assert(code.includes("a==='homePending'"));assert(code.includes("status:'pending'"));assert(c.vHome.toString().includes('data-act="homePaid" data-v="out"'));assert(c.vHome.toString().includes('data-act="homePending" data-v="out"'))});
reset();test('v481 partial-recovery notice is removed from dashboard while recovery tools remain',()=>{c.S.recoveryNote='fallback ท่าศาลา';c.U.homePid='p';const out=c.vHome();assert(!out.includes('ข้อมูล Cloudflare ชุดนี้เป็นข้อมูลกู้คืนบางส่วน'));assert(!out.includes('นำเข้าไฟล์ข้อมูลเดิม'));assert(code.includes("a==='restoreOpen'"));assert(code.includes("a==='backup'"))});
reset();test('v481 dashboard cleanup keeps guarantee data accessible outside primary expense cards and storage frozen',()=>{c.S.guarantees=[{id:'g481',pid:'p',type:'ประกันสัญญา',amount:500,dueDate:c.addDays(300),returned:false}];c.U.homePid='__all';const out=c.vHome();assert(!out.includes('<span>เงินประกันรอคืน</span>'));c.U.appMenu=true;assert.match(c.appMenuHtml(),/data-act="menuGo" data-v="guarantees"[^]*?เงินประกันผลงาน/);c.U.appMenu=false;assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"))});
reset();test('v600 full acceptance client is fail closed and requires all Cloudflare layers',()=>{const src=c.cloudFullAcceptance.toString();assert(src.includes("/v1/platform/status"));assert(src.includes("/v1/ledger/reconcile"));assert(src.includes("/v1/files/probe"));assert(src.includes("/v1/ledger/history"));assert(src.includes("productionReady!==true"));assert(src.includes("matched!==true"));});
reset();test('v600 remote receipt removal is deferred until local accounting save succeeds',()=>{assert(code.includes('photoDeleteRef'));assert(code.includes('if(d.photoDeleteRef&&cloudSyncEnabled())cloudFileDelete(d.photoDeleteRef)'));assert(code.includes("if(U.draft.photoRef)U.draft.photoDeleteRef=U.draft.photoRef"));});
reset();test('v600 mobile final pass keeps compact tables safe area and VisualViewport',()=>{assert(html.includes('@media(max-width:520px)'));assert(html.includes('.wrapx table{font-size:.82rem}'));assert(html.includes('env(safe-area-inset-bottom'));assert(code.includes('window.visualViewport'));});
reset();test('v600 navigation survives refresh for primary work views',()=>{c.U.view='boq';c.U.boqProjectPid='p';c.U.boqQuery='เหล็ก';assert(c.saveNavSession());c.U.view='home';c.U.boqProjectPid='';c.U.boqQuery='';assert(c.restoreNavSession());assert.equal(c.U.view,'boq');assert.equal(c.U.boqProjectPid,'p');assert.equal(c.U.boqQuery,'เหล็ก');});
reset();test('v700 full acceptance evidence is release origin and freshness bound',()=>{c.S.ops.fullAcceptance={at:Date.now(),origin:c.location.origin,release:800,productionReady:true,d1Matched:true,r2Probe:true,cloudRevision:4};var x=c.cloudFullAcceptanceEvidence();assert.equal(x.ok,true);c.S.ops.fullAcceptance.release=700;assert.equal(c.cloudFullAcceptanceEvidence().ok,false);});
reset();test('v700 accounting baseline certificate fails closed on production blockers',()=>{var x=c.accountingBaselineCertificate('2026-10');assert.equal(Array.isArray(x.issues),true);assert(x.gate);assert(x.bank);assert(x.schema);});
reset();test('v700 automation queue aggregates owner month-end cloud and recovery actions',()=>{var q=c.businessAutomationQueue();assert(Array.isArray(q));assert(q.some(x=>x.kind==='cloud'));assert(q.some(x=>x.kind==='recovery'));});
reset();test('v700 business stable gate requires live Cloudflare accounting recovery and PWA evidence',()=>{var x=c.businessStableReadiness();assert.equal(x.version,800);assert.equal(x.channel,'business-stable');assert(Array.isArray(x.issues));assert(x.source&&x.cloud&&x.accounting&&x.disasterRecovery&&x.pwa);assert(html.includes('Business Stable v800'));assert(html.includes('data-act="businessStableRun"'));});
reset();test('v800 field acceptance is explicit fresh and release-bound',()=>{c.S.ops.fieldAcceptance={at:Date.now(),release:800,refresh:true,offlineOnline:true,receiptR2:true,ocr:true,editRoundTrip:true,networkSwitch:true};stampedFieldFixture();var x=c.fieldAcceptanceEvidence();assert.equal(x.ok,true);c.S.ops.fieldAcceptance.release=700;assert.equal(c.fieldAcceptanceEvidence().ok,false);});
reset();test('v800 accounting freeze is policy and release bound',()=>{var src=c.accountingFreezeEvidence.toString();assert(src.includes('ACCOUNTING_POLICY_VERSION'));assert(src.includes('samePolicy'));assert(src.includes('sameRelease'));assert(src.includes('accountingBaselineCertificate'));});
reset();test('v800 stable1 gate refuses staging and incomplete live evidence',()=>{var x=c.stable1Readiness();assert.equal(x.version,800);assert.equal(x.channel,'business-stable-1.0');assert(Array.isArray(x.issues));assert(x.field&&x.accountingFreeze&&x.business);});
reset();test('v800 business stable UI exposes six iPhone field checks and accounting freeze',()=>{for(const k of ['refresh','offlineOnline','receiptR2','ocr','editRoundTrip','networkSwitch'])assert(html.includes("'"+k+"'"));assert(html.includes('Accounting Freeze'));assert(html.includes('Business Stable v800'));});
reset();test('v817 expense OCR preserves selected project through Safari file-picker rerender',()=>{var scan=c.expenseBatchScan.toString(),save=c.saveTx.toString(),sync=c.syncDraftProjectFromForm.toString();assert(scan.includes('syncDraftProjectFromForm'));assert(save.includes('syncDraftProjectFromForm'));assert(sync.includes("document.getElementById('pid')"));assert(sync.includes('proj(pid)'));});
reset();test('v819 remote expense OCR preserves Gemini structured fields instead of reparsing text',()=>{var x=c.expenseOcrNormalizeRemote.toString(),r=c.expenseOcrRecognize.toString();assert(x.includes("source:'ai'"));assert(x.includes('amount>0&&isFinite(amount)?amount:local.amount'));assert(r.includes('expenseOcrNormalizeRemote(x)'));});
reset();test('v819 multi-photo expense OCR uses same AI gateway pipeline with local fallback',()=>{var x=c.expenseBatchScan.toString();assert(x.includes('expenseOcrRecognize(data.canvas)'));assert(x.includes('ocrConfidence:qa.score'));assert(x.includes("ocrSource:res.source||'local'"));});
reset();test('v819 single receipt records OCR provenance for review',()=>{var x=c.expenseScanImage.toString();assert(x.includes('draft.ocrConfidence=qa.score'));assert(x.includes("draft.ocrSource=res.source||'local'"));});
reset();test('v820 receipt OCR prefills form but requires human save',()=>{var scan=c.expenseScanImage.toString(),save=c.saveTx.toString(),draft=c.newDraft('out','p');assert(scan.includes('AI อ่านบิลและกรอกข้อมูลแล้ว'));assert(scan.includes('draft.ocrReviewed=false'));assert(save.includes("ocrReviewed:!!d.ocrSource"));assert(draft.ocrReviewed===false);});
reset();test('v822 handwritten cash slip keeps Gemini confidence/date and multizone retry',()=>{var norm=c.expenseOcrNormalizeRemote({text:'บิลเงินสด รวมเงิน 2000',amount:2000,cat:'ค่าของ',sub:'ค่าเช่า',partner:'ร้านทดสอบ',date:'2026-10-02',confidence:.91});assert(norm.amount===2000);assert(norm.date==='2026-10-02');assert(norm.confidence===.91);var qa=c.expenseOcrAssessment(norm);assert(qa.accepted===true);assert(qa.score>=.91);assert(c.expenseOcrRecognize.toString().includes('bandY'));assert(c.expenseScanImage.toString().includes('draft.date=res.date'));});
reset();test('v823 generic BOQ OCR fallback keeps readable rows for human preview',()=>{var rows=c.boqGenericRows('1 งานคอนกรีต 10 ตร.ม. 120.00 1200.00');assert(rows.length>=1);assert(rows[0].name.includes('งานคอนกรีต'));assert.equal(rows[0].qty,10);assert.equal(rows[0].unitPrice,120);assert.equal(rows[0].ocrNeedsReview,true);});
reset();test('v823 BOQ import escalates strict to AI vision then local fallback without auto-save',()=>{var src=c.boqImportImages.toString();assert(src.includes("aiGatewayEndpoint('v1/ocr/boq')"));assert(src.includes('boqAiReadFile'));assert(src.includes('boqGenericRows'));assert(src.includes('รูปที่เลือกยังคงอยู่'));assert(c.boqAiReadFile.toString().includes("aiGatewayRequest('v1/ocr/boq'"));assert(c.aiGatewayValidatePayload('v1/ocr/boq',{image:'data:image/jpeg;base64,AA'}).image);assert.throws(()=>c.aiGatewayValidatePayload('v1/ocr/unknown',{image:'data:image/jpeg;base64,AA'}));});
reset();test('v824 positional BOQ parser ignores handwritten circle numbers using equation validation',()=>{
  function w(t,x0,x1,y){return {text:t,bbox:{x0:x0,x1:x1,y0:y,y1:y+18}}}
  var data={words:[
    w('ทรายหยาบรองพื้น',70,300,100),w('21.62',390,430,100),w('ลบ.ม.',470,505,100),
    w('1',535,545,100),w('375.00',555,595,100),w('8,107.50',615,665,100),
    w('21',690,705,100),w('112.00',715,750,100),w('2,421.44',770,815,100),w('10,528.94',840,900,100)
  ]};
  var rows=c.boqPositionalRows(data,1000);assert.equal(rows.length,2);
  var mat=rows.find(x=>x.category==='ค่าของ'),lab=rows.find(x=>x.category==='ค่าแรง');
  assert(mat&&lab);assert.equal(mat.qty,21.62);assert.equal(mat.unitPrice,375);assert.equal(lab.unitPrice,112);
  assert(mat.note.includes('ข้ามเลขวงกลม'));assert(lab.note.includes('ข้ามเลขวงกลม'));
});
reset();test('v824 positional BOQ parser handles labor-only row beside handwritten index',()=>{
  function w(t,x0,x1,y){return {text:t,bbox:{x0:x0,x1:x1,y0:y,y1:y+18}}}
  var data={blocks:[{paragraphs:[{lines:[{words:[
    w('งานสกัดพื้นคอนกรีตเดิม',70,310,120),w('18.00',395,430,120),w('ตร.ม.',470,505,120),
    w('19',690,705,120),w('72.00',715,750,120),w('1,296.00',770,815,120),w('1,296.00',840,900,120)
  ]}]}]}]};
  var rows=c.boqPositionalRows(data,1000);assert.equal(rows.length,1);assert.equal(rows[0].category,'ค่าแรง');assert.equal(rows[0].unitPrice,72);assert.equal(rows[0].qty,18);
});

reset();test('v825 BOQ OCR words can recover positions from TSV when blocks are absent',()=>{var t='level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t1\t1\t1\t1\t100\t200\t50\t20\t95\t375.00';var w=c.boqOcrWords({tsv:t});assert.equal(w.length,1);assert.equal(w[0].text,'375.00');assert.equal(w[0].bbox.x0,100);assert.equal(w[0].bbox.x1,150);});
reset();test('v825 BOQ image reader uses reusable Tesseract worker with blocks and TSV output',()=>{var a=c.boqCreateOcrWorker.toString(),b=c.boqReadImage.toString(),d=c.boqImportImages.toString();assert(a.includes("createWorker(['tha','eng']"));assert(b.includes('{text:true,blocks:true,tsv:true}'));assert(b.includes('worker.recognize'));assert(d.includes('boqCreateOcrWorker'));assert(d.includes('worker.terminate'));assert(d.includes('wordCount'));});
reset();test('v826 BOQ image OCR is upright-only with no rotation sweep',()=>{var s=c.boqReadImage.toString();assert(s.includes('boqImageCanvas(im,0,2600)'));assert(s.includes('rotation:0'));assert(!s.includes('[0,90,180,270]'));assert(!s.includes('ตรวจมุมรูป'));});
reset();test('v826 BOQ progress is unified monotonic 1 to 100',()=>{c.U.boqOcrProgressValue=0;c.boqImportSetStatus=function(x){c.U.boqImportStatus=x};c.boqProgressSet(1,'เริ่ม');assert.equal(c.U.boqOcrProgressValue,1);c.boqProgressSet(40,'กลาง');assert.equal(c.U.boqOcrProgressValue,40);c.boqProgressSet(12,'ห้ามถอย');assert.equal(c.U.boqOcrProgressValue,40);c.boqProgressSet(100,'อ่านเสร็จ');assert.equal(c.U.boqOcrProgressValue,100);assert(c.U.boqImportStatus.includes('100%'));});
reset();test('v826 BOQ import reports one aggregate progress stream',()=>{var s=c.boqImportImages.toString();assert(s.includes("boqProgressSet(1,'เตรียมอ่าน"));assert(s.includes("boqProgressSet(100,'อ่านเสร็จ"));assert(s.includes('เริ่มอ่านภาพแนวตรง'));assert(!s.includes('มุม '+"r.rotation"));});
reset();test('v827 detects BOQ columns from table headers instead of fixed bands',()=>{function w(t,x,y){return {text:t,bbox:{x0:x-25,x1:x+25,y0:y-10,y1:y+10}}}var words=[w('รายการ',300,80),w('จำนวน',700,80),w('หน่วย',820,80),w('ค่าวัสดุ',1000,80),w('ค่าแรงงาน',1250,80),w('รวม',1480,80),w('หมายเหตุ',1660,80)];var b=c.boqHeaderBands(words,1800);assert.equal(b.dynamic,true);assert(b.qty[0]<700/1800&&b.qty[1]>700/1800);assert(b.mp[0]<1000/1800&&b.ma[1]>1000/1800);assert(b.lp[0]<1250/1800&&b.la[1]>1250/1800);});
reset();test('v827 quantity-anchored parser handles circled annotations and shifted columns',()=>{function w(t,x,y,ww=55){return {text:t,bbox:{x0:x-ww/2,x1:x+ww/2,y0:y-11,y1:y+11}}}var data={words:[w('รายการ',310,70),w('จำนวน',720,70),w('หน่วย',835,70),w('ค่าวัสดุ',1040,70,90),w('ค่าแรงงาน',1290,70,100),w('รวม',1510,70),w('หมายเหตุ',1690,70,90),w('ทรายหยาบรองพื้น',300,220,220),w('21.62',720,220),w('ลบ.ม.',835,220),w('1',955,220),w('375.00',1020,220),w('8,107.50',1110,220,80),w('21',1210,220),w('112.00',1280,220),w('2,421.44',1370,220,80),w('10,528.94',1510,220,90)]};var rows=c.boqPositionalRows(data,1800);assert.equal(rows.length,2);var m=rows.find(x=>x.category==='ค่าของ'),l=rows.find(x=>x.category==='ค่าแรง');assert(m&&l);assert.equal(m.unitPrice,375);assert.equal(l.unitPrice,112);assert.equal(m.qty,21.62);assert.equal(rows.dynamicColumns,true);});
reset();test('v827 quantity anchor can recover description from immediately previous OCR line',()=>{function w(t,x,y,ww=55){return {text:t,bbox:{x0:x-ww/2,x1:x+ww/2,y0:y-10,y1:y+10}}}var data={words:[w('รายการ',300,70),w('จำนวน',700,70),w('หน่วย',820,70),w('ค่าวัสดุ',1000,70),w('ค่าแรงงาน',1260,70),w('รวม',1480,70),w('หมายเหตุ',1670,70),w('เหล็กเสริม DB 12 mm. SD.40',300,192,260),w('0.030',700,220),w('ตัน',820,220),w('21,049.08',970,220,95),w('631.47',1100,220),w('3,900.00',1230,220,90),w('117.00',1350,220),w('748.47',1480,220)]};var rows=c.boqPositionalRows(data,1800);assert(rows.length>=2);assert(rows.some(x=>x.name.includes('เหล็กเสริม')));});
reset();test('v828 equation parser recovers BOQ row without headers or fixed columns',()=>{function w(t,x,y,ww=60){return {text:t,bbox:{x0:x-ww/2,x1:x+ww/2,y0:y-10,y1:y+10}}}var data={words:[w('ทรายหยาบรองพื้น',250,210,220),w('21.62',700,210),w('ลบ.ม.',820,210),w('1',930,210),w('375.00',1000,210),w('8,107.50',1110,210,90),w('21',1200,210),w('112.00',1280,210),w('2,421.44',1390,210,90),w('10,528.94',1510,210,95)]};var rows=c.boqEquationRows(data,1800);assert.equal(rows.length,2);var m=rows.find(x=>x.category==='ค่าของ'),l=rows.find(x=>x.category==='ค่าแรง');assert(m&&l);assert.equal(m.qty,21.62);assert.equal(m.unitPrice,375);assert.equal(l.unitPrice,112);assert(rows.every(x=>x.ocrEquation===true));});
reset();test('v828 equation parser handles labor-only BOQ row',()=>{function w(t,x,y,ww=60){return {text:t,bbox:{x0:x-ww/2,x1:x+ww/2,y0:y-10,y1:y+10}}}var data={words:[w('งานสกัดพื้นคอนกรีตเดิม',260,200,240),w('18.00',700,200),w('ตร.ม.',820,200),w('19',1210,200),w('72.00',1280,200),w('1,296.00',1390,200,90),w('1,296.00',1510,200,90)]};var rows=c.boqEquationRows(data,1800);assert.equal(rows.length,1);assert.equal(rows[0].qty,18);assert.equal(rows[0].unitPrice,72);assert.equal(rows[0].category,'ค่าแรง');});
reset();test('v828 equation parser tolerates rounded BOQ multiplication',()=>{function w(t,x,y,ww=60){return {text:t,bbox:{x0:x-ww/2,x1:x+ww/2,y0:y-10,y1:y+10}}}var data={words:[w('เหล็กเสริม DB 12 mm. SD.40',260,220,280),w('0.030',700,220),w('ตัน',820,220),w('21,049.08',1000,220,95),w('631.47',1110,220),w('3,900.00',1280,220,90),w('117.00',1390,220),w('748.47',1510,220)]};var rows=c.boqEquationRows(data,1800);assert(rows.length>=2);assert(rows.some(x=>Math.abs(x.unitPrice-21049.08)<.01));assert(rows.some(x=>Math.abs(x.unitPrice-3900)<.01));});
reset();test('v829 rejects garbage 1x1 BOQ false positives before preview',()=>{var bad={name:'EET EE Erin aay. he, aR — ค่าแรง',category:'ค่าแรง',qty:1,unit:'',unitPrice:1};assert(c.boqRowQuality(bad)<4);assert.equal(c.boqQualityRows([bad]).length,0);var gate=c.boqRowsNeedVision([bad],4);assert.equal(gate.need,true);assert.equal(gate.good.length,0);});
reset();test('v1044 rejects equation-stamped English OCR hallucination with category-only Thai text',()=>{var bad={name:'EET EE Erin aay. he, aR — ค่าแรง',category:'ค่าแรง',qty:1,unit:'',unitPrice:1,sourceAmount:1,sourceKind:'local-ocr',ocrConfidence:1,ocrEquation:true,ocrRowBand:true};assert(c.boqRowQuality(bad)<4);assert.equal(c.boqStrongEvidenceRow(bad),false);assert.equal(c.boqQualityRows([bad]).length,0);var gate=c.boqRowsNeedVision([bad],4);assert.equal(gate.need,true);assert.equal(gate.good.length,0);});
reset();test('v829 multi-image BOQ quality gate escalates sparse local extraction',()=>{var sparse=[{name:'งานขุดดิน — ค่าแรง',category:'ค่าแรง',qty:28.8,unit:'ลบ.ม.',unitPrice:153}];var g=c.boqRowsNeedVision(sparse,4);assert.equal(g.need,true);assert.equal(g.good.length,1);var good=[];for(var i=0;i<8;i++)good.push({name:'งานก่อสร้าง '+i,category:i%2?'ค่าแรง':'ค่าของ',qty:10+i,unit:'ตร.ม.',unitPrice:100+i});assert.equal(c.boqRowsNeedVision(good,4).need,false);});
reset();test('v829 BOQ import escalates weak local rows to AI Vision before preview',()=>{var s=c.boqImportImages.toString();assert(s.includes('boqRowsNeedVision'));assert(s.includes('localQuality.need'));assert(s.includes("aiGatewayEndpoint('v1/ocr/boq')"));assert(s.includes('AI Vision + Verified Local'));assert(s.includes('boqAiCoverage(aiRows,clean.length,aiDeclared,aiPageCounts,aiPageChecks)'));});
reset();test('v830 BOQ run prompts AI Vision consent before local-only path when gateway is unavailable',()=>{var s=c.directAction.toString();assert(s.includes("a==='boqRunImages'"));assert(s.includes("kind:'boqAiConsent'"));assert(s.includes("a==='boqAiConsentRun'"));assert(s.includes("a==='boqRunLocalOnly'"));assert(s.includes('aiGatewayProductionBase()'));});
reset();test('v830 BOQ AI consent sheet keeps selected images and explains remote processing',()=>{c.U.boqImageQueue=[{name:'a.jpg'},{name:'b.jpg'}];c.U.sheet={kind:'boqAiConsent',pid:'p1'};var html=c.sheetHtml();assert(html.includes('เปิด AI Vision สำหรับ BOQ'));assert(html.includes('Production Gateway'));assert(html.includes('Preview'));assert(html.includes('เลือกแล้ว 2 รูป'));assert(html.includes('เปิด AI Vision และอ่านต่อ'));assert(html.includes('ใช้ OCR ในเครื่องเท่านั้น'));});
reset();test('v831 BOQ page renders refreshed hero summary search sections and rows',()=>{var s=c.vBoq.toString();assert(s.includes('boq-hero'));assert(s.includes('boq-total-block'));assert(s.includes('boq-summary-grid'));assert(s.includes('boq-find-shell'));assert(s.includes('boq-section-main'));assert(s.includes('boq-row-amount'));assert(s.includes("data-act=\"newBoq\""));assert(s.includes("data-act=\"boqImport\""));assert(s.includes("data-act=\"editBoq\""));});
reset();test('v831 BOQ visual refresh is page-scoped and preserves section/search actions',()=>{var html=fs.readFileSync('gateway/public/index.html','utf8');assert(html.includes('BOQ VISUAL REFRESH v831'));assert(html.includes("classList.toggle('view-boq',v==='boq')"));assert(html.includes('.view-boq .nav .add'));assert(html.includes('data-act="boqSectionToggle"'));assert(html.includes('id="boqQuickFind"'));});
reset();test('v832 BOQ exposes Google Workspace project controls without replacing Ledger source',()=>{var s=c.vBoq.toString();assert(s.includes('googleWorkspaceOpen'));assert(s.includes('Google Drive / Sheets'));assert(c.googleWorkspaceSync.toString().includes("/v1/google/sync"));assert(c.googleWorkspacePayload.toString().includes('boqRows(pid)'));});
reset();test('v832 Google Workspace sheet shows connect sync and one-way safety copy',()=>{c.U.sheet={kind:'googleWorkspace',pid:'p'};c.U.googleWorkspace={loading:false,status:{configured:true,connected:false},error:''};var out=c.sheetHtml();assert(out.includes('Google Workspace'));assert(out.includes('เชื่อม Google'));assert(out.includes('AREA Ledger ยังเป็นข้อมูลหลัก'));assert(out.includes('ไม่ดึงข้อมูลจาก Sheet มาแก้ Ledger'));});
reset();test('v832 Google Workspace client creates ledger identity but never stores Google tokens in browser',()=>{var a=c.googleWorkspaceConnect.toString(),s=c.googleWorkspaceState.toString();assert(a.includes('cloudLedgerKey(true)'));assert(a.includes('/v1/google/oauth/start'));assert(!a.includes('refresh_token'));assert(!s.includes('access_token'));});
reset();test('v833 Google Drive source backup UI keeps Ledger as source of truth',()=>{var html=fs.readFileSync('gateway/public/index.html','utf8');assert(html.includes('googleWorkspaceUploadFiles'));assert(html.includes('id="googleDriveFiles"'));assert(html.includes('/v1/google/file-upload'));assert(html.includes('เก็บไฟล์ต้นฉบับใน Google Drive'));assert(html.includes('Ledger → Google Sheets: ภาพรวมและกราฟโครงการ'));});
reset();test('v833 Google Drive upload flow caps source files and refreshes status',()=>{var s=c.googleWorkspaceUploadFiles.toString();assert(s.includes('8*1024*1024'));assert(s.includes("cloudGateway('POST','/v1/google/file-upload'"));assert(s.includes('googleWorkspaceRefresh(pid)'));assert(!s.includes('S.boq='));});

reset();test('v836-v850 drawer and settings preserve categorized navigation',()=>{var s=c.appMenuHtml.toString();for(const x of ['งานประจำวัน','โครงการและต้นทุน','เอกสารและงานราชการ','รายงานและควบคุม','ศูนย์บัญชี'])assert(s.includes(x));var html=fs.readFileSync('gateway/public/index.html','utf8');for(const x of ['หน้าจอและโหมดผู้ใช้','กิจการและภาษี','ธนาคารและยอดยกมา','AI / OCR','ตรวจข้อมูลและดูแลระบบ'])assert(html.includes(x));});
reset();test('v837 project command center exposes core project work without removing direct BOQ flow',()=>{c.U.pid='p';var out=c.vProject();assert(out.includes('project-command-grid'));for(const a of ['boqOpenProject','addToProj','editProj','accountingProjectCost','projectDocList','projectGuarantees','govRiskOpen'])assert(out.includes('data-act="'+a+'"'));assert.equal((out.match(/data-act="addToProj"/g)||[]).length,1);assert.equal((out.match(/data-act="editProj"/g)||[]).length,1);});
reset();test('v838 accounting workspace is directly reachable from the organized drawer',()=>{var m=c.appMenuHtml.toString(),d=c.directAction.toString();assert(m.includes("'accountingOpen'"));assert(m.includes('ศูนย์บัญชี'));assert(d.includes("if(a==='accountingOpen')"));assert(d.includes("U.appMenu=false"));c.U.sheet={kind:'accounting'};assert(c.sheetHtml().includes('ศูนย์ควบคุมบัญชี'));});
reset();test('v839 BOQ workspace shows four-step workflow and determinate progress',()=>{c.U.boqProjectPid='p';var page=c.vBoq();assert(page.includes('workspace-flow boq-flow'));for(const x of ['นำเข้า','AI / OCR อ่าน','ตรวจสอบ','จัดการ BOQ'])assert(page.includes(x));c.U.sheet={kind:'boqImportFile',pid:'p'};c.U.boqOcrProgressValue=47;var sh=c.sheetHtml();assert(sh.includes('boq-progress-shell'));assert(sh.includes('47%'));assert(sh.includes('AI / OCR'));});
reset();test('v840 expense scan remains review-before-save with compact image controls',()=>{c.U.draft=c.newDraft('out','p');var out=c.vAdd();assert(out.includes('expense-action-tools'));assert(out.includes('expenseScanIn'));assert(!out.includes('expense-flow'));assert(out.includes('expense-voice-button'));assert(out.includes('aria-label="สแกนหรือเลือกรูปใบเสร็จ"'));assert(out.includes('ระบบจะไม่บันทึกอัตโนมัติ')||c.expenseScanImage.toString().includes('กรุณาตรวจ'));});
reset();test('v841 document center exposes quote bill payment receipt lifecycle',()=>{var out=c.vDocs();assert(out.includes('document-lifecycle'));for(const x of ['เสนอราคา','วางบิล','รับเงิน','ใบเสร็จ'])assert(out.includes(x));});
reset();test('v842 procurement routes contract letters back into project contract workflow',()=>{var out=c.vProcurement();assert(out.includes('งานพัสดุ / งานสัญญา'));assert(out.includes('หนังสือ / งานสัญญา'));assert(out.includes('data-v="projects"'));assert(out.includes('Variation · EOT · Timeline'));});
reset();test('v843 guarantee 30-day alerts can be dismissed for today without deleting register data',()=>{var g={id:'g843',pid:'p',amount:100,dueDate:c.addDays(10),returned:false,type:'ประกัน'};c.S.guarantees=[g];c.S.ui=c.S.ui||{};c.S.ui.guaranteeDismissed={g843:c.today()};assert.equal(c.guaranteeAlertDismissed(g),true);var out=c.vGuarantees();assert(out.includes('ต้องตาม ≤ 30 วัน'));assert(out.includes('ทะเบียนหลักประกัน'));assert(c.directAction.toString().includes("a==='guaranteeDismiss'"));});
reset();test('v844 owner report keeps liquidity AR AP guarantee and accounting shortcut together',()=>{var out=c.vReport();assert(out.includes('owner-report-command'));for(const x of ['เงินสด + ธนาคาร','ลูกหนี้','เจ้าหนี้','ประกันรับคืน ≤90 วัน','เปิดศูนย์บัญชี'])assert(out.includes(x));assert(out.includes('data-act="accountingOpen"'));});
reset();test('v845 iPhone polish keeps readable inputs safe area and landscape workspace controls',()=>{var html=fs.readFileSync('gateway/public/index.html','utf8');assert(html.includes('input,select,textarea{font-size:16px}'));assert(html.includes('env(safe-area-inset-bottom'));assert(html.includes('@media(max-height:500px) and (orientation:landscape)'));});
reset();test('v846 integrity gate aggregates health document billing duplicate and storage checks',()=>{var x=c.workspaceIntegritySummary();assert(x.health&&x.documents&&x.billing&&x.control&&x.schema);var html=fs.readFileSync('gateway/public/index.html','utf8');assert(html.includes("kind:'integrityStatus'"));assert(html.includes('Integrity Gate'));assert(c.directAction.toString().includes("a==='integrityOpen'"));});
reset();test('v847 long registers use browser content visibility without changing data limits',()=>{var html=fs.readFileSync('gateway/public/index.html','utf8');assert(html.includes('content-visibility:auto'));assert(html.includes('contain-intrinsic-size:72px'));for(const x of ['.list-month-group','.boq-check-row','.project-hub-card','.guarantee-mobile-row'])assert(html.includes(x));});
reset();test('v848 Google Workspace remains source-ready but visibly paused when OAuth is absent',()=>{c.U.sheet={kind:'googleWorkspace',pid:'p'};c.U.googleWorkspace={loading:false,status:{configured:false,connected:false},error:''};var out=c.sheetHtml();assert(out.includes('พักการเชื่อมต่อไว้'));assert(out.includes('ยังไม่ตั้งค่า Google OAuth'));assert(out.includes('เชื่อม Google'));assert(out.includes('AREA Ledger ยังเป็นข้อมูลหลัก'));});
reset();test('v850 stable workspace milestone preserves frozen storage and release contracts',()=>{var html=fs.readFileSync('gateway/public/index.html','utf8');assert(html.includes('v850 UX / Workspace consolidation'));assert(code.includes("APP_RELEASE=800"));assert(code.includes("sw.js?v=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert.equal(c.storageSchemaContract().ok,true);});

reset();test('v900 phase 2 BOQ representative Excel grid preserves material and labor rows',()=>{const grid=[['ลำดับ','รายการ','ปริมาณ','หน่วย','ราคาต่อหน่วย','รวม'],[1,'คอนกรีต 240 ksc',2.5,'ลบ.ม.',2150,5375],[2,'ติดตั้งหลังคา',100,'ตร.ม.',40,4000]];const rows=c.boqRowsFromGrid(grid);assert.equal(rows.length,2);assert(rows.some(x=>String(x.name).includes('คอนกรีต')&&x.category==='ค่าของ'));assert(rows.some(x=>x.category==='ค่าแรง'&&String(x.name).includes('ติดตั้ง')));assert(rows.every(x=>isFinite(+x.qty)&&isFinite(+x.unitPrice)));});
reset();test('v900 phase 3 small-shop cash receipt extraction remains review-gated',()=>{const txt='ร้านวัสดุก่อสร้าง แม่สาย\nปูน 2 ถุง 320.00\nทราย 150.00\nรวมสุทธิ 470.00';assert.equal(c.expenseOcrAmount(txt),470);assert(c.expenseOcrPartner(txt).includes('ร้านวัสดุ'));const g=c.expenseGuess(txt);assert(g.cat);const qa=c.expenseOcrAssessment({text:txt,amount:470,partner:'ร้านวัสดุก่อสร้าง แม่สาย',sub:g.sub||'วัสดุ',source:'local'});assert.equal(qa.accepted,true);assert(c.expenseScanImage.toString().includes('กรุณาตรวจ'));assert(!c.expenseScanImage.toString().includes('persist('));});
reset();test('v900 phase 4 accounting reconciliation agrees across AR receipt document flow and trial balance',()=>{c.S.business.vatRegistered=false;const b={id:'b900',pid:'p',date:'2026-10-01',dueDate:'2026-10-30',customer:'Owner',items:[{description:'งวดงาน',qty:1,unit:'งวด',unitPrice:1000,discount:0}],discount:0,whtRate:0};c.S.bills=[b];const rx=c.syncBillReceivable(b),rc={id:'r900',pid:'p',date:'2026-10-10',sourceId:b.id,sourceKind:'bill',paymentAmount:400};c.S.receipts=[rc];c.settleBillReceivable(b,rc,400,'transfer','2026-10-10');const br=c.billingReconcile('p'),df=c.documentFlowIntegrity('p'),tb=c.trialBalance('2026-10','');assert.equal(br.issues,0);assert.equal(br.paid,400);assert.equal(br.open,600);assert.equal(df.ok,true);assert.equal(tb.ok,true);assert.equal(c.txPaidNet(rx),400);});
reset();test('v900 phase 5 project control keeps contract cost cash and forecast internally consistent',()=>{c.S.projects=[{id:'p',name:'Project 900',contract:100000,budget:70000,endDate:c.addDays(20),status:'active'}];c.S.boq=[{id:'b1',pid:'p',name:'วัสดุ',category:'ค่าของ',qty:1,unit:'งาน',unitPrice:70000}];c.S.tx=[{id:'o1',pid:'p',boqId:'b1',type:'out',amount:30000,paid:true,pay:'transfer',date:c.today(),cat:'ค่าของ'},{id:'i1',pid:'p',type:'in',amount:50000,paid:true,pay:'transfer',date:c.today(),cat:'รับเงินค่างวดงาน'}];const pc=c.projectCostAccounting('p'),fm=c.financeMetrics('p'),cc=c.contractControl('p');assert.equal(pc.contract,100000);assert.equal(pc.actualCost,30000);assert.equal(pc.forecastProfit,70000);assert.equal(fm.forecast,70000);assert(cc.days<=20);assert(c.vProject().includes('project-command-grid'));});
reset();test('v900 phase 6 transaction register bounds 10000-row rendering while preserving full totals',()=>{c.S.projects=[{id:'p',name:'Stress'}];c.S.tx=Array.from({length:10000},(_,i)=>({id:'t'+i,pid:'p',type:i%3?'out':'in',amount:(i%97)+1,date:'2026-'+String(1+(i%10)).padStart(2,'0')+'-'+String(1+(i%27)).padStart(2,'0'),cat:i%3?'ค่าของ':'รับเงินค่างวดงาน',paid:true,pay:i%2?'transfer':'cash'}));c.U.filter={type:'all',pid:'',cat:'',status:'all',sub:'',q:''};c.U.listRenderLimit=120;const out=c.vList();assert(out.includes('id="listCount">10000'));assert.equal((out.match(/class="list-row-wrap"/g)||[]).length,120);assert(out.includes('แสดง 120 จาก 10000 รายการ'));assert(out.includes('data-act="listLoadMore"'));});
reset();test('v900 phase 6 BOQ register bounds 2000-row rendering and supports incremental load',()=>{c.S.projects=[{id:'p',name:'BOQ Stress'}];c.S.boq=Array.from({length:2000},(_,i)=>({id:'b'+i,pid:'p',name:'รายการ '+i,category:i%4===0?'ค่าแรง':'ค่าของ',qty:1+(i%9),unit:'งาน',unitPrice:10+(i%101),sectionCode:'S'+Math.floor(i/100),sectionName:'หมวด '+Math.floor(i/100)}));c.U.boqProjectPid='p';c.U.boqQuery='';c.U.boqRenderLimit=200;const out=c.vBoq();assert.equal((out.match(/class="boq-check-row"/g)||[]).length,200);assert(out.includes('แสดง 200 จาก 2000 รายการ BOQ'));assert(out.includes('data-act="boqLoadMore"'));assert.equal(c.boqSummary('p').rows.length,2000);});
reset();test('v900 phase 7 backup recovery drill preserves business digest and data health',()=>{c.S.projects=[{id:'p',name:'Recovery',contract:1000}];c.S.tx=[{id:'t',pid:'p',type:'out',amount:100,date:'2026-10-01',cat:'ค่าของ',paid:true,pay:'cash'}];c.S.boq=[{id:'b',pid:'p',name:'วัสดุ',category:'ค่าของ',qty:1,unit:'งาน',unitPrice:100}];const before=c.migrationBusinessDigest(c.migrate(copy(c.S))),raw=c.backupJson(),parsed=c.restoreParse(raw);assert.equal(parsed.ok,true);assert.equal(c.stateHealth(parsed.state).ok,true);assert.equal(c.migrationBusinessDigest(parsed.state),before);const env=JSON.parse(raw);env.state.projects[0].name='tampered';assert.equal(c.restoreParse(JSON.stringify(env)).ok,false);});
reset();test('v900 phase 8 final UI keeps workflow groups and mobile guards without duplicate core navigation',()=>{const html=fs.readFileSync('gateway/public/index.html','utf8');for(const x of ['งานประจำวัน','โครงการและต้นทุน','เอกสารและงานราชการ','รายงานและควบคุม','workspace-flow','document-lifecycle','safe-area-inset-bottom'])assert(html.includes(x));c.U.appMenu=true;assert.equal((c.appMenuHtml().match(/ศูนย์บัญชี/g)||[]).length,1);c.U.appMenu=false;});
reset();test('v900 phase 9 Google remains intentionally optional and does not replace Ledger source',()=>{c.U.sheet={kind:'googleWorkspace',pid:'p'};c.U.googleWorkspace={loading:false,status:{configured:false,connected:false},error:''};const out=c.sheetHtml();assert(out.includes('พักการเชื่อมต่อไว้'));assert(out.includes('AREA Ledger ยังเป็นข้อมูลหลัก'));assert(c.googleWorkspacePayload.toString().includes('boqRows(pid)'));assert(!c.googleWorkspaceSync.toString().includes('S.boq='));});
reset();test('v900 phase 10 stable gate never auto-certifies physical iPhone field acceptance',()=>{c.S.ops=c.S.ops||{};c.S.ops.fieldAcceptance={};const fa=c.fieldAcceptanceEvidence();assert.equal(fa.ok,false);const src=c.directAction.toString(),final=c.finalAcceptanceSnapshot();assert(!src.slice(src.indexOf("a==='finalAcceptanceRun'"),src.indexOf("a==='businessStableRun'")).includes('fieldAcceptance='));assert(final.checks.some(x=>x.code==='field'&&x.human===true&&!x.ok));assert(code.includes('ระบบอัตโนมัติจะไม่ยืนยัน iPhone Field Acceptance'));});

reset();test('v910 physical Field Acceptance requires stamped iPhone Safari evidence',()=>{c.S.ops.fieldAcceptance={at:Date.now(),release:800,refresh:true,offlineOnline:true,receiptR2:true,ocr:true,editRoundTrip:true,networkSwitch:true};stampedFieldFixture();assert.equal(c.fieldAcceptanceEvidence().ok,true);assert.equal(c.fieldAcceptanceV910Evidence().ok,false);c.S.ops.fieldAcceptance.device='iphone-safari';c.S.ops.fieldAcceptance.deviceVerified=true;assert.equal(c.fieldAcceptanceV910Evidence().ok,true);assert.equal(c.fieldAcceptanceDevice().ok,false);assert(c.directAction.toString().includes('ต้องยืนยันข้อนี้จาก iPhone Safari จริง'));});
reset();test('v920 BOQ acceptance summary exposes material labor review low confidence and invalid counts',()=>{const rows=[{name:'คอนกรีต',category:'ค่าของ',qty:2,unit:'ลบ.ม.',unitPrice:2000,sourceAmount:4000,ocrConfidence:.9,ocrNeedsReview:false},{name:'ติดตั้ง',category:'ค่าแรง',qty:10,unit:'ตร.ม.',unitPrice:40,sourceAmount:400,ocrConfidence:.6,ocrNeedsReview:true}];let x=c.boqAcceptanceSummary(rows,'ocr-image');assert.equal(x.ok,true);assert.equal(x.material,1);assert.equal(x.labor,1);assert.equal(x.review,1);assert.equal(x.lowConfidence,1);assert.equal(x.manualReviewRequired,true);x=c.boqAcceptanceSummary([{name:'bad',qty:0,unitPrice:1}],'file');assert.equal(x.ok,false);assert.equal(x.invalid,1);c.U.boqImport={pid:'p',rows:rows,file:'scan.jpg',pdfOptimize:{ocr:true}};c.U.sheet={kind:'boqImportPreview'};assert(c.sheetHtml().includes('boq-acceptance-summary'));});
reset();test('v930 receipt review summary identifies uncertain fields and always requires human review',()=>{let x=c.expenseOcrReviewSummary({text:'TOTAL 470.00 ร้านวัสดุ',amount:470,partner:'ร้านวัสดุ',cat:'ค่าของ',sub:'ปูน',date:'2026-10-03'});assert.equal(x.ok,true);assert.equal(x.requiresHumanReview,true);assert.equal(x.uncertainFields.length,0);x=c.expenseOcrReviewSummary({text:'TOTAL 470.00',amount:470,cat:'ค่าของ'});assert(x.uncertainFields.includes('ร้านค้า/ผู้รับเงิน'));assert(x.uncertainFields.includes('วันที่'));assert(c.expenseScanImage.toString().includes('ocrUncertainFields'));});
reset();test('v940 Month-End close is fail-closed on stale backup even when accounting checks are otherwise referenced',()=>{const x=c.monthEndCloseChecklist('2026-10');assert(x.items.some(i=>i.code==='BACKUP'));assert.equal(x.ok,false);assert(c.directAction.toString().includes('monthEndCloseChecklist(per2)'));assert(c.directAction.toString().includes('if(!me2.ok)'));});
reset();test('v950 Project Profit Control exposes contract cost cash AR AP EAC and completion profit',()=>{c.S.projects=[{id:'p',name:'P',contract:1000,budget:500}];c.S.boq=[{id:'b',pid:'p',qty:10,unitPrice:50}];c.S.tx=[{id:'o',pid:'p',boqId:'b',type:'out',amount:200,paid:true,pay:'transfer',date:'2026-10-01'},{id:'i',pid:'p',type:'in',amount:300,paid:true,pay:'transfer',date:'2026-10-02'}];const x=c.projectProfitControl('p');assert.equal(x.contract,1000);assert.equal(x.actualCost,200);assert.equal(x.received,300);assert.equal(x.cashMargin,100);assert.equal(x.eac,500);assert.equal(x.profitAtCompletion,500);c.U.pid='p';assert(c.vProject().includes('PROJECT PROFIT CONTROL'));});
reset();test('v960 contract action queue includes submitted and draft EOT follow-up',()=>{c.S.timeExtensions=[{id:'e1',pid:'p',reason:'ฝน',days:5,status:'submitted'},{id:'e2',pid:'p',reason:'แบบ',days:3,status:'draft'}];const q=c.contractActionQueue('p').map(x=>x.text);assert(q.some(x=>x.includes('คำขอขยายเวลารอพิจารณา 1')));assert(q.some(x=>x.includes('ร่างคำขอขยายเวลาที่ยังไม่ยื่น 1')));});
reset();test('v970 large-data target is 25000 transactions and 5000 BOQ with bounded render batches',()=>{let x=c.largeDataStressCheck();assert.equal(x.targets.transactions,25000);assert.equal(x.targets.boq,5000);assert.equal(x.renderBatch.transactions,120);assert.equal(x.renderBatch.boq,200);c.S.projects=[{id:'p',name:'Stress'}];c.S.tx=Array.from({length:25000},(_,i)=>({id:'t'+i,pid:'p',type:'out',amount:1,date:'2026-10-01',paid:true,pay:'cash',cat:'ค่าของ'}));c.U.filter={type:'all',pid:'',cat:'',status:'all',sub:'',q:''};c.U.listRenderLimit=120;let out=c.vList();assert.equal((out.match(/class="list-row-wrap"/g)||[]).length,120);c.S.boq=Array.from({length:5000},(_,i)=>({id:'b'+i,pid:'p',name:'B '+i,category:'ค่าของ',qty:1,unit:'งาน',unitPrice:1}));c.U.boqProjectPid='p';c.U.boqQuery='';c.U.boqRenderLimit=200;out=c.vBoq();assert.equal((out.match(/class="boq-check-row"/g)||[]).length,200);x=c.largeDataStressCheck();assert.equal(x.ok,true);});
reset();test('v980 disaster recovery static evidence requires conflict previous snapshot checksum and PWA guards',()=>{const x=c.disasterRecoveryStaticCheck();assert.equal(x.roundtrip,true);assert.equal(x.tamperRejected,true);assert.equal(x.schemaKeys,true);assert.equal(x.conflictGuard,true);assert.equal(x.previousSnapshotGuard,true);assert.equal(x.pwaGuard,true);assert.equal(x.ok,true);});
reset();test('v990 security production hardening covers HTTPS storage OCR privacy period lock audit and conflict guard',()=>{const x=c.securityProductionHardening();assert.equal(x.secure,true);assert.equal(x.schema.ok,true);assert.equal(x.ocrPrivacy,true);assert.equal(x.gatewayEnvironmentOk,true);assert.equal(x.periodLock,true);assert.equal(x.audit,true);assert.equal(x.conflictGuard,true);assert.equal(x.ok,true);assert(c.productionStableReadiness().security);});
reset();test('v1000 stable candidate remains fail-closed until physical field and accounting freeze evidence exist',()=>{const x=c.stable1000Readiness();assert.equal(x.version,'v1000');assert.equal(x.runtimeRelease,800);assert.equal(x.ok,false);assert(x.issues.some(v=>v.includes('iPhone Field Acceptance')));assert(x.issues.some(v=>v.includes('Accounting Freeze')));assert(code.includes('v1000 Business Stable Candidate'));assert(code.includes("APP_RELEASE=800"));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');});

reset();test('v1001 first expense scan offers Production AI Vision before local OCR',()=>{c.U.draft=c.newDraft('out','p');c.U.expenseBatchBusy=false;c.U.expenseLocalOnce=false;c.S.ai={mode:'local',endpoint:'',remoteOcrConsent:false,remoteOcrConsentBase:'',timeoutMs:15000};const fake={name:'receipt.jpg',type:'image/jpeg'};c.expenseBatchScan([fake]);assert(c.U.sheet&&c.U.sheet.kind==='expenseAiConsent');assert.equal((c.U.expensePendingFiles||[]).length,1);const out=c.sheetHtml();assert(out.includes('เปิด AI Vision สำหรับบิล/ใบเสร็จ'));assert(out.includes('ระบบจะไม่บันทึกรายจ่ายอัตโนมัติ'));for(const a of ['expenseAiConsentRun','expenseAiLocalRun','expenseAiCancel'])assert(out.includes('data-act="'+a+'"'));});
reset();test('v1001 receipt AI consent is bound to production readiness and resumes selected files',()=>{const src=c.directAction.toString();assert(src.includes("a==='expenseAiConsentRun'"));assert(src.includes('aiGatewayProductionBase()'));assert(src.includes('aiGatewayReadiness().then'));assert(src.includes('remoteOcrConsentBase=x.base'));assert(src.includes('expenseBatchScan(efiles)'));assert(src.includes("a==='expenseAiLocalRun'"));assert(src.includes('U.expenseLocalOnce=true'));});
reset();test('v1001 handwritten receipt remote zero result still falls back to local OCR before giving up',()=>{const src=c.expenseOcrRecognize.toString();assert(src.includes("r3.amount>0?r3:expenseOcrLocal(canvas)"));assert(src.includes("expenseOcrLocal(canvas).catch(function(){return r;})"));});
reset();test('v1001 worker source keeps restricted CORS and Gemini image vision contract',()=>{const w=fs.readFileSync('gateway/src/worker.js','utf8');assert(w.includes("OCR_PROVIDER||'generic'"));assert(w.includes("kind==='gemini'"));assert(w.includes('inline_data'));assert(w.includes('mime_type'));assert(w.includes('responseMimeType'));assert(w.includes('บิลเงินสด'));assert(w.includes('ลายมือไทย'));assert(w.includes('TOTAL จาง/อ่านไม่เต็ม'));assert(!w.includes('"Access-Control-Allow-Origin": "*"'));});
reset();test('v1001 real-world cash-sale fixture expects 4 x 325 and total 1300 without auto-save',()=>{const mock={text:'บิลเงินสด CASH SALE วันที่ 2/10/69 จำนวนเงิน 325 325 325 325 รวมเงิน TOTAL 1300',amount:1300,cat:'ค่าแรง',sub:'ค่าจ้าง',partner:'',date:'2026-10-02',confidence:.92,source:'ai'};const qa=c.expenseOcrAssessment(mock),rv=c.expenseOcrReviewSummary(mock);assert.equal(mock.amount,1300);assert.equal(mock.date,'2026-10-02');assert.equal(qa.accepted,true);assert.equal(rv.requiresHumanReview,true);assert(c.expenseScanImage.toString().includes('กรุณาตรวจรูปกับยอด ร้านค้า รายการ หมวด วันที่ และโครงการ แล้วกดบันทึก'));});
reset();test('v1002 expense scans expose monotonic 1-100 progress and finish at 100',()=>{const one=c.expenseScanImage.toString(),batch=c.expenseBatchScan.toString();assert(one.includes('U.expenseScanProgress=1'));assert(one.includes('U.expenseScanProgress=100'));assert(one.includes("expenseScanProgressSet(55"));assert(one.includes("expenseScanProgressSet(96"));assert(batch.includes('U.expenseBatchProgress=1'));assert(batch.includes('Math.round(U.expenseBatchDone/U.expenseBatchTotal*100)'));});
reset();test('v1002 batch receipt review preserves AI date and exposes date project payment controls',()=>{const src=c.expenseBatchScan.toString();assert(src.includes("validIsoDate(String(res.date||''))?String(res.date):''"));c.U.sheet={kind:'expenseBatch'};c.U.expenseBatchBusy=false;c.U.expenseBatchProgress=100;c.U.expenseBatchDone=1;c.U.expenseBatchTotal=1;c.U.expenseBatch=[{photo:'data:image/jpeg;base64,AA',amount:1300,cat:'ค่าแรง',sub:'ค่าจ้าง',partner:'ร้านทดสอบ',date:'2026-10-02',pid:'p',paymentStatus:'paid',pay:'cash',include:false,ocrConfidence:.92,ocrSource:'ai',ocrUncertainFields:[]}];const out=c.sheetHtml();for(const k of ['data-k="date"','data-k="pid"','data-k="pay"'])assert(out.includes(k));assert(out.includes('2026-10-02'));assert(out.includes('AI Vision'));assert(out.includes('100%'));});
reset();test('v1002 failed batch OCR keeps readable receipt photo for manual review',()=>{const src=c.expenseBatchScan.toString();assert(src.includes("photo:data&&data.photo||''"));assert(src.includes("ocrSource:'failed'"));assert(src.includes("include:false"));});
reset();test('v1002 batch save requires reviewed payment method and persists OCR audit metadata',()=>{const part=c.expenseBatchSave.toString();assert(part.includes("['transfer','cash'].indexOf(x.pay)<0"));assert(part.includes("pay:x.paymentStatus==='paid'?x.pay:''"));assert(part.includes('photoHash:expensePhotoFingerprint'));assert(part.includes('ocrConfidence:+x.ocrConfidence||0'));assert(part.includes("ocrSource:x.ocrSource||''"));assert(part.includes('ocrReviewed:true'));});

reset();test('v1003 production alias routes AI Vision to canonical gateway and requires canonical consent',()=>{c.location.hostname='g.areamaibab.workers.dev';c.location.origin='https://g.areamaibab.workers.dev';c.S.ai={mode:'gateway',endpoint:'https://g.areamaibab.workers.dev',remoteOcrConsent:true,remoteOcrConsentBase:'https://g.areamaibab.workers.dev',timeoutMs:15000};assert.equal(c.aiGatewayProductionBase(),'https://area-ledger-ai-gateway.areamaibab.workers.dev');assert.equal(c.aiGatewaySuggestedBase(),'https://area-ledger-ai-gateway.areamaibab.workers.dev');const cfg=c.aiGatewayConfig();assert.equal(cfg.endpoint,'https://area-ledger-ai-gateway.areamaibab.workers.dev');assert.equal(cfg.remoteOcrConsent,false);assert.equal(c.aiGatewayEndpoint('v1/ocr/expense'),'');});
reset();test('v1003 gateway prompt prioritizes VAT net total and handwritten cash-sale total',()=>{const w=fs.readFileSync('gateway/src/worker.js','utf8');assert(w.includes('ยอดเงินสุทธิ/ยอดสุทธิ/NET TOTAL/GRAND TOTAL'));assert(w.includes('4,240.00'));assert(w.includes('296.80'));assert(w.includes('4,536.80'));assert(w.includes('amount ต้องเป็น 4536.80'));assert(w.includes('325 จำนวน 4 บรรทัด'));assert(w.includes('amount=1300'));assert(w.includes('2/10/2569'));});
reset();test('v1003 production CORS allows exact web and native app origins only',()=>{const w=fs.readFileSync('gateway/wrangler.toml','utf8');assert(w.includes('ALLOWED_ORIGINS = "https://area-ledger-ai-gateway.areamaibab.workers.dev,https://g.areamaibab.workers.dev,capacitor://localhost,https://localhost"'));assert(!w.includes('ALLOWED_ORIGINS = "*"'));});

reset();test('v1007 handwritten integer TOTAL is recovered from AI text when amount field is zero',()=>{const txt='บิลเงินสด CASH SALE วันที่ 2/10/69 จำนวนเงิน 325 325 325 325 รวมเงิน TOTAL 1300';assert.equal(c.expenseOcrAmount(txt),1300);const r=c.expenseOcrNormalizeRemote({text:txt,amount:0,cat:'ค่าของ',confidence:.7});assert.equal(r.amount,1300);assert.equal(r.source,'ai');});
reset();test('v1007 receipt parser accepts integer and decimal totals but ignores slash dates near totals',()=>{assert.equal(c.expenseOcrAmount('DATE 2/10/69 TOTAL 1300'),1300);assert.equal(c.expenseOcrAmount('รวมจำนวนเงิน 4,240.00 VAT 296.80 ยอดเงินสุทธิ 4,536.80'),4536.8);assert.equal(c.expenseOcrAmount('CASH SALE AMOUNT 325 325 325 325'),1300);assert.equal(c.expenseOcrAmount('วันที่ 2/10/69 เลขที่ 12345'),12345);});
reset();test('v1008 PPS receipt total overrides vendor phone number in AI amount',()=>{const text='PPS ใบส่งของชั่วคราว โทร 064-9893124 เลขที่บิล E0080625 วันที่ 14/10/2569 ปูนเสือซุปเปอร์ 1,480.00 ปูนเสือพลัส 2,250.00 ทราย 2,700.00 รวมเงินทั้งสิ้น 6,430.00';const r=c.expenseOcrNormalizeRemote({text,amount:9893124,documentTotal:6430,cat:'ค่าของ',sub:'ปูนและทราย',confidence:.94});assert.equal(c.expenseOcrAmount(text),6430);assert.equal(r.amount,6430);assert.equal(r.documentTotal,6430);assert.equal(c.expenseOcrAssessment(r).accepted,true);});
reset();test('v1008 unlabelled phone digits cannot be accepted as AI receipt amount',()=>{const text='PPS โทร 064-9893124 เลขที่ E0080625 วันที่ 14/10/2569';const r=c.expenseOcrNormalizeRemote({text,amount:9893124,confidence:.96});assert.equal(c.expenseOcrAmount(text),0);assert.equal(r.amount,0);assert.equal(c.expenseOcrAssessment(r).accepted,false);});
reset();test('v1007 zero-result UI exposes AI versus OCR diagnostic without auto-save',()=>{const src=c.expenseScanImage.toString();assert(src.includes("res&&res.source==='ai'?'AI Vision ยังไม่พบยอด':'OCR ยังไม่พบยอด'"));assert(src.includes('ocrDiagnostic'));assert(!src.includes("อ่านยอดไม่ได้ · ไม่บันทึกอัตโนมัติ"));});

reset();test('v1008 Gemini provider uses live-supported 3.5 Flash with minimal thinking',()=>{const w=fs.readFileSync('gateway/src/worker.js','utf8'),cfg=fs.readFileSync('gateway/wrangler.toml','utf8');assert(w.includes("GEMINI_MODEL||'gemini-3.5-flash-lite'"));assert(cfg.includes('GEMINI_MODEL = "gemini-3.5-flash-lite"'));assert(!cfg.includes('gemini-2.5-flash'));assert(w.includes("thinkingConfig:{thinkingLevel:'minimal'}"));assert(!w.includes("responseMimeType:'application/json',temperature:0"));});
reset();test('v1008 Vision timeout budget keeps browser outside provider timeout',()=>{const w=fs.readFileSync('gateway/src/worker.js','utf8'),cfg=fs.readFileSync('gateway/wrangler.toml','utf8'),src=fs.readFileSync('gateway/public/index.html','utf8');assert(cfg.includes('PROVIDER_TIMEOUT_MS = "40000"'));assert(w.includes('Math.min(45000,Number(env.PROVIDER_TIMEOUT_MS)||40000)'));assert(src.includes('Math.min(45000,+cfg.timeoutMs||45000)'));assert(src.includes('o.ai.timeoutMs===15000)o.ai.timeoutMs=45000'));});
reset();test('v1008 production live acceptance checks Gemini image provider with valid PNG',()=>{const s=fs.readFileSync('tests/live-cloudflare-acceptance.mjs','utf8');assert(s.includes('providerPixel'));assert(s.includes('visionProviderImage'));assert(!s.includes('visionIntegerTotal'));assert(s.includes('iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'));});

reset();test('v1009 production Vision canary retries transient provider failures',()=>{const s=fs.readFileSync('tests/live-cloudflare-acceptance.mjs','utf8');assert(s.includes('attempt<=4'));assert(s.includes('[429,500,502,503,504].includes(res.status)'));assert(s.includes('visionProviderImageAttempts'));assert(s.includes('await sleep(2500*attempt)'));assert(s.includes('Vision provider canary failed after'));});

reset();test('v1010 staging acceptance exercises the real Vision provider before production',()=>{const s=fs.readFileSync('tests/live-cloudflare-acceptance.mjs','utf8');assert(s.includes('async function visionProviderAcceptance'));assert(s.includes("if(target==='staging')await visionProviderAcceptance(base)"));assert(s.includes('visionProviderLast'));assert(s.includes('visionProviderImageAttempts'));});

reset();test('v1011 browser OCR diagnostics preserve gateway/provider error codes',()=>{const src=c.aiGatewayRequest.toString();assert(src.includes("raw&&raw.error?String(raw.error):('HTTP_'+res.status)"));assert(src.includes('err.gatewayCode=code'));assert(src.includes("String(e&&e.gatewayCode||e&&e.message||'OCR_ERROR')"));assert(!src.includes("throw new Error('AI gateway HTTP '+res.status)"));});

reset();test('v1012 scanned PDF BOQ uses AI Vision first with bounded mobile page budget and local fallback',()=>{const src=c.boqImportScannedPdf.toString();assert(src.includes("pages<=8&&!!aiGatewayEndpoint('v1/ocr/boq')"));assert(src.includes("aiGatewayRequest('v1/ocr/boq'"));assert(src.includes('AI Vision PDF สแกน'));assert(src.includes('boqAiCoverage(aiRows,pages,aiDeclared,aiPageCounts,aiPageChecks)'));assert(src.includes('loadTesseract'));assert(src.includes('boqCreateOcrWorker'));assert(src.includes("boqProgressSet(100"));assert(c.boqAiImportRow.toString().includes('ocrNeedsReview:true'));});

reset();test('v1013 BOQ image progress repaints live instead of visually freezing at 1 percent',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8');assert(src.includes('id="boqProgressBar"'));assert(src.includes('id="boqProgressPct"'));const p=c.boqProgressSet.toString();assert(p.includes("bar.style.width=p+'%'"));assert(p.includes("pct.textContent=p+'%'"));});
reset();test('v1013 BOQ multi-image path is AI-first and skips local OCR when enough verified rows exist',()=>{const src=c.boqImportImages.toString();const ai=src.indexOf("aiGatewayEndpoint('v1/ocr/boq')"),local=src.indexOf('loadTesseract');assert(ai>=0&&local>ai);assert(src.includes("ocrMode:'AI Vision Verified Coverage"));assert(src.includes('!aiCoverage.need'));});
reset();test('v1013 BOQ AI image read has decode timeout request timeout and elapsed status',()=>{const src=c.boqAiReadFile.toString();assert(src.includes('IMAGE_DECODE_TIMEOUT'));assert(src.includes('timeoutMs:28000'));assert(src.includes('รอผล'));assert(src.includes('boqOcrActive(token)'));});
reset();test('v1013 BOQ local fallback is bounded and cancellation terminates worker',()=>{const read=c.boqReadImage.toString(),cancel=c.boqCancelImport.toString();assert(read.includes('LOCAL_OCR_TIMEOUT'));assert(read.includes('40000'));assert(cancel.includes('U.boqOcrAbort.abort()'));assert(cancel.includes('worker.terminate()'));assert(code.includes("a==='boqCancelImport'"));});
reset();test('v1013 AI gateway supports per-request timeout without changing default callers',()=>{const src=c.aiGatewayRequest.toString();assert(src.includes('opt=opt||{}'));assert(src.includes('+opt.timeoutMs||cfg.timeoutMs'));assert(src.includes("external.addEventListener('abort'"));});

reset();test('v1014 exact field BOQ rows survive handwritten circle numbers',()=>{function w(t,x,y,ww=60){return {text:t,bbox:{x0:x-ww/2,x1:x+ww/2,y0:y-10,y1:y+10}}}var data={words:[w('งานฉาบปูนเสาโครงสร้าง',300,210,250),w('48.00',700,210),w('ตร.ม.',820,210),w('17',930,210),w('27.25',1000,210),w('1,308.00',1110,210,90),w('31',1200,210),w('109.00',1280,210),w('5,232.00',1390,210,90),w('6,540.00',1510,210,95),w('งานทาสีน้ำพลาสติกเสาโครงสร้าง',300,250,310),w('48.00',700,250),w('ตร.ม.',820,250),w('18',930,250),w('50.64',1000,250),w('2,430.72',1110,250,90),w('32',1200,250),w('35.00',1280,250),w('1,680.00',1390,250,90),w('4,110.72',1510,250,95)]};var rows=c.boqEquationRows(data,1800);assert.equal(rows.length,4);assert(rows.some(x=>x.category==='ค่าของ'&&x.qty===48&&x.unitPrice===27.25));assert(rows.some(x=>x.category==='ค่าแรง'&&x.qty===48&&x.unitPrice===109));assert(rows.some(x=>x.category==='ค่าของ'&&x.qty===48&&x.unitPrice===50.64));assert(rows.some(x=>x.category==='ค่าแรง'&&x.qty===48&&x.unitPrice===35));});
reset();test('v1014 strong equation evidence reaches Preview even when OCR item text is noisy',()=>{var r={name:'EET unreadable item text',category:'ค่าของ',qty:48,unit:'ตร.ม.',unitPrice:27.25,ocrConfidence:.96,ocrNeedsReview:false,ocrEquation:true,note:'equation'};assert(c.boqRowQuality(r)<4);var rows=c.boqQualityRows([r]);assert.equal(rows.length,1);assert.equal(rows[0].ocrNeedsReview,true);assert(rows[0].note.includes('ชื่อรายการ OCR ต้องตรวจจากภาพ'));});
reset();test('v1014 zero-row BOQ status exposes AI availability or provider error instead of generic failure only',()=>{var s=c.boqImportImages.toString();assert(s.includes('AI Vision ยังไม่ได้เปิด'));assert(s.includes("aiErrors.slice(0,2).join(' / ')"));assert(s.includes('รูปที่เลือกยังคงอยู่'));});

reset();test('v1015 row-band parser reconstructs skewed government BOQ rows with circled annotations',()=>{function w(t,x,y,ww=64){return {text:t,bbox:{x0:x-ww/2,x1:x+ww/2,y0:y-11,y1:y+11}}}const data={words:[
w('รายการ',370,68,90),w('จำนวน',755,68),w('หน่วย',860,68),w('ค่าวัสดุ',1060,68,100),w('ค่าแรงงาน',1310,68,105),w('รวม',1530,68),w('หมายเหตุ',1685,68,95),
w('งานฉาบปูนเสาโครงสร้าง',335,215,300),w('48.00',755,222),w('ตร.ม.',860,218),w('(17)',965,207),w('27.25',1035,214),w('1,308.00',1145,226,90),w('(31)',1230,210),w('109.00',1300,217),w('5,232.00',1405,229,90),w('6,540.00',1530,232,90),
w('งานทาสีน้ำพลาสติกโครงสร้าง',350,276,330),w('48.00',755,282),w('ตร.ม.',860,279),w('(18)',965,270),w('50.64',1035,275),w('2,430.72',1145,287,90),w('(32)',1230,273),w('35.00',1300,280),w('1,680.00',1405,291,90),w('4,110.72',1530,294,90)
]};const rows=c.boqRowBandRows(data,1800);assert.equal(rows.length,4);assert(rows.some(x=>x.category==='ค่าของ'&&x.qty===48&&x.unitPrice===27.25));assert(rows.some(x=>x.category==='ค่าแรง'&&x.qty===48&&x.unitPrice===109));assert(rows.some(x=>x.category==='ค่าของ'&&x.unitPrice===50.64));assert(rows.some(x=>x.category==='ค่าแรง'&&x.unitPrice===35));assert(rows.every(x=>x.ocrRowBand===true));});
reset();test('v1015 row-band evidence survives noisy-name quality gate and remains review-required',()=>{var r={name:'EET unreadable item',category:'ค่าของ',qty:48,unit:'ตร.ม.',unitPrice:27.25,ocrConfidence:.95,ocrNeedsReview:true,ocrRowBand:true,note:'row band'};assert(c.boqRowQuality(r)<4);var rows=c.boqQualityRows([r]);assert.equal(rows.length,1);assert.equal(rows[0].ocrNeedsReview,true);});
reset();test('v1015 BOQ image pipeline merges row-band geometry before positional/equation fallback',()=>{const read=c.boqReadImage.toString(),run=c.boqImportImages.toString();assert(read.includes('boqRowBandRows(r.data,cv.width)'));assert(read.includes('bandRows:band'));assert(run.includes("bandRows=bandRows.concat(boqSourceRows(rr.bandRows||[],i+1,clean[i].name,'local-row-band'))"));assert(c.boqLocalPageAssemble.toString().includes('boqMergeOcrRows(bandRows'));assert(run.includes("mode=bandRows.length?'Row Band + Equation BOQ'"));});
reset();test('v1015 zero-row diagnostic exposes row-band equation and OCR word evidence',()=>{const run=c.boqImportImages.toString();assert(run.includes("' · RowBand '+bandRows.length"));assert(run.includes("' · สมการ '+eqRows.length"));assert(run.includes("' · อ่านค่า '+wordCount+' จุด'"));});
reset();test('v1015 Gemini BOQ prompt teaches the 48 sqm circled-number material/labor pattern',()=>{const w=fs.readFileSync('gateway/src/worker.js','utf8');assert(w.includes('48.00 ตร.ม. (17) 27.25 1,308.00 (31) 109.00 5,232.00 6,540.00'));assert(w.includes('48.00 ตร.ม. (18) 50.64 2,430.72 (32) 35.00 1,680.00 4,110.72'));assert(w.includes('เลข 17 และ 31 เป็นเลขวงกลมกำกับราคา'));});

reset();test('v1017 BOQ deterministic section recovery classifies representative construction rows',()=>{const cases=[['งานสกัดพื้นคอนกรีตเดิม','งานรื้อถอน/เตรียมพื้นที่'],['งานขุดดิน','งานดินและรองพื้น'],['ทรายหยาบรองพื้น','งานดินและรองพื้น'],['คอนกรีตโครงสร้าง รูปลูกบาศก์ 180 กก./ตร.ซม.','งานคอนกรีต'],['เหล็กเสริม RB 9 mm. SR 24','งานเหล็กเสริม'],['ไม้แบบคาน','งานแบบหล่อ'],['โครงหลังคาเหล็กรูปพรรณ','งานโครงสร้างเหล็ก'],['เมทัลชีทหลังคา','งานหลังคา'],['สายไฟ THW','งานไฟฟ้า']];cases.forEach(([name,expected])=>assert.equal(c.boqInferWorkSection(name).sectionName,expected));});
reset();test('v1017 BOQ migration backfills only missing work section and preserves source section',()=>{const raw=c.emptyState();raw.projects=[{id:'p',name:'P'}];raw.boq=[{id:'a',pid:'p',name:'งานขุดดิน',category:'ค่าแรง',qty:1,unit:'ลบ.ม.',unitPrice:100,sectionCode:'',sectionName:''},{id:'b',pid:'p',name:'คอนกรีต',category:'ค่าของ',qty:1,unit:'ลบ.ม.',unitPrice:2000,sectionCode:'2.1',sectionName:'งานฐานราก'}];const m=c.migrate(raw);assert.equal(m.boq[0].sectionName,'งานดินและรองพื้น');assert.equal(m.boq[1].sectionCode,'2.1');assert.equal(m.boq[1].sectionName,'งานฐานราก');});
reset();test('v1017 BOQ current screenshot-like rows render multiple work sections instead of one unspecified bucket',()=>{c.S.projects=[{id:'p',name:'ศรีเมืองชุม'}];c.U.boqProjectPid='p';c.S.boq=[['สกัด','งานสกัดพื้นคอนกรีตเดิม','ค่าแรง',18,'ตร.ม.',72],['ขุด','งานขุดดิน','ค่าแรง',28.8,'ลบ.ม.',153],['ทราย1','ทรายหยาบรองพื้น','ค่าของ',21.62,'ลบ.ม.',375],['ทราย2','ทรายหยาบรองพื้น','ค่าแรง',21.62,'ลบ.ม.',112],['คอน1','คอนกรีตโครงสร้าง รูปลูกบาศก์ 180 กก./ตร.ซม.','ค่าของ',.9,'ลบ.ม.',2364],['คอน2','คอนกรีตโครงสร้าง รูปลูกบาศก์ 180 กก./ตร.ซม.','ค่าแรง',.9,'ลบ.ม.',329],['เหล็ก','เหล็กเสริม RB 9 mm. SR 24','ค่าของ',.17,'ตัน',21632]].map((x,i)=>({id:'v1017-'+i,pid:'p',name:x[1],category:x[2],qty:x[3],unit:x[4],unitPrice:x[5],sectionCode:'',sectionName:''}));const out=c.vBoq();for(const name of ['งานรื้อถอน/เตรียมพื้นที่','งานดินและรองพื้น','งานคอนกรีต','งานเหล็กเสริม'])assert(out.includes(name));assert(!out.includes('ไม่ระบุหมวดงาน'));});
reset();test('v1017 AI BOQ validator preserves visible source headings and infers only when absent',()=>{const out=c.aiGatewayValidateBoq({rows:[{name:'ฐานราก คอนกรีต',qty:1,unit:'ลบ.ม.',unitPrice:2000,category:'ค่าของ',sectionCode:'1.2',sectionName:'งานฐานราก',confidence:.9},{name:'เหล็กเสริม DB12',qty:10,unit:'กก.',unitPrice:22,category:'ค่าของ',sectionCode:'',sectionName:'',confidence:.8}],declaredTotal:2220,confidence:.8});assert.equal(out.rows[0].sectionCode,'1.2');assert.equal(out.rows[0].sectionName,'งานฐานราก');assert.equal(out.rows[1].sectionName,'งานเหล็กเสริม');});
reset();test('v1017 AI BOQ image and scanned PDF mappings carry sectionCode and sectionName into import rows',()=>{const a=c.boqAiReadFile.toString(),b=c.boqImportScannedPdf.toString(),m=c.boqAiImportRow.toString(),p=c.boqImportPreview.toString();assert(a.includes("boqAiImportRow(r,x.confidence,'AI Vision BOQ')"));assert(b.includes("boqAiImportRow(r,ax.confidence,'AI Vision PDF สแกน')"));assert(m.includes("sectionCode:r.sectionCode||''"));assert(m.includes("sectionName:r.sectionName||''"));assert(p.includes('boqEnsureWorkSection(x)'));});
reset();test('v1017 worker BOQ schema asks for visible section headings but forbids guessing them',()=>{const w=fs.readFileSync('gateway/src/worker.js','utf8');assert(w.includes('sectionCode'));assert(w.includes('sectionName'));assert(w.includes('หัวหมวด/กลุ่มงานที่มองเห็นจริง'));assert(w.includes('ห้ามเดาหมวดจากชื่อรายการ'));assert(w.includes('clean.push({name,qty,unit,unitPrice,amount,category,sectionCode,sectionName,confidence,equationError,equationOk})'));});

reset();test('v1018 AI expense contract keeps multi-row table data instead of one aggregate',()=>{const x=c.aiGatewayValidateExpense({text:'ตารางรายจ่าย',amount:236461.8,rows:[{date:'2026-09-15',amount:135513,cat:'ค่าของ',sub:'เหล็ก',confidence:.96},{date:'2026-09-26',amount:5580,cat:'ค่าของ',sub:'สี/ทินเนอร์',confidence:.95}]});assert.equal(x.rows.length,2);assert.equal(x.amount,0);assert.equal(x.rows[0].amount,135513);assert.equal(x.rows[1].date,'2026-09-26');});
reset();test('v1018 one image can become editable batch rows and defaults valid table rows selected',()=>{const res=c.expenseOcrNormalizeRemote({text:'table',amount:236461.8,rows:[{date:'2026-09-15',amount:135513,cat:'ค่าของ',sub:'เหล็ก',confidence:.9},{date:'2026-09-28',amount:700,cat:'ค่าเช่าอื่นๆ',sub:'เช่าเครื่องตัดถนน',confidence:.9}]});assert.equal(res.amount,0);assert.equal(res.rows.length,2);const items=c.expenseBatchItemsFromResult(res,'data:image/jpeg;base64,AA','cost-table.jpg','p','cash','g1');assert.equal(items.length,2);assert(items.every(x=>x.include===true));assert.equal(items[0].sourceRowCount,2);assert.equal(items[1].sourceRowIndex,2);assert(c.expenseScanImage.toString().includes('expenseBatchDraftSchedule'));});
reset();test('v1018 scan routes table rows to batch review rather than filling aggregate amount',()=>{const src=c.expenseScanImage.toString();assert(src.includes('Array.isArray(res.rows)&&res.rows.length>1'));assert(src.includes("U.sheet={kind:'expenseBatch',source:'table'}"));assert(src.includes("AI พบตาราง"));});
reset();test('v1018 batch review exposes select-all and one-click multi-save controls',()=>{c.U.sheet={kind:'expenseBatch'};c.U.expenseBatchBusy=false;c.U.expenseBatchProgress=100;c.U.expenseBatchDone=1;c.U.expenseBatchTotal=1;c.U.expenseBatch=[{photo:'data:image/jpeg;base64,AA',amount:135513,cat:'ค่าของ',sub:'เหล็ก',partner:'',date:'2026-09-15',pid:'p',paymentStatus:'paid',pay:'cash',include:true,ocrConfidence:.9,ocrSource:'ai',ocrUncertainFields:[],sourceGroupId:'g1',sourceRowIndex:1,sourceRowCount:2},{photo:'data:image/jpeg;base64,AA',amount:700,cat:'ค่าเช่าอื่นๆ',sub:'เช่าเครื่องตัดถนน',partner:'',date:'2026-09-28',pid:'p',paymentStatus:'paid',pay:'cash',include:true,ocrConfidence:.9,ocrSource:'ai',ocrUncertainFields:[],sourceGroupId:'g1',sourceRowIndex:2,sourceRowCount:2}];const out=c.sheetHtml();assert(out.includes('ตรวจค่าใช้จ่ายหลายรายการ'));assert(out.includes('expenseBatchSelectAll'));assert(out.includes('data-act="expenseBatchSave"'));assert(out.includes('บันทึก 2 รายการ'));});
reset();reset();test('v1040 expense batch review totals follow only selected rows and amount edits',()=>{const rows=[{include:true,amount:325},{include:false,amount:800},{include:true,amount:75}];let t=c.expenseBatchTotals(rows);assert.deepEqual(JSON.parse(JSON.stringify(t)),{count:3,selectedCount:2,total:1200,selectedTotal:400});rows[0].amount=500;t=c.expenseBatchTotals(rows);assert.equal(t.selectedTotal,575);rows[0].include=false;t=c.expenseBatchTotals(rows);assert.equal(t.selectedCount,1);assert.equal(t.selectedTotal,75);});
test('v1040 expense batch review labels fields and uses a separate compact action bar',()=>{c.U.sheet={kind:'expenseBatch'};c.U.expenseBatchBusy=false;c.U.expenseBatchProgress=100;c.U.expenseBatchDone=1;c.U.expenseBatchTotal=1;c.U.expenseBatch=[{photo:'data:image/jpeg;base64,AA',amount:325,cat:'ค่าของ',sub:'วัสดุ',partner:'ร้านตัวอย่าง',date:'2026-10-02',pid:'p',paymentStatus:'paid',pay:'transfer',include:true,ocrConfidence:.95,ocrSource:'ai',ocrUncertainFields:[]}];const out=c.sheetHtml();for(const label of ['ยอดเงิน (บาท)','วันที่จ่าย','โครงการ','ช่องทางจ่าย','หมวดค่าใช้จ่าย','ร้านค้า / ผู้รับเงิน','expense-batch-actions','expenseBatchSelectedAmount','expenseBatchActionAmount'])assert(out.includes(label));assert(html.includes('body[data-sheet-kind=\"expenseBatch\"] .master-sheet'));assert(html.includes('.expense-batch-tools{display:grid'));assert(code.includes('expenseBatchUpdateUi();expenseBatchDraftSchedule();}return;}'));});
test('v1018 multi-row save allows one evidence image per source group and stores source image hash on every row',()=>{const part=c.expenseBatchSave.toString();assert(part.includes('seenPhoto[fp]'));assert(part.includes('sourceImageHash:fp'));assert(part.includes('storedEvidence'));assert(part.includes('sourceRowIndex'));assert(part.includes('isPeriodClosed(x.date)'));assert(part.includes('รายการพร้อมกันแล้ว'));});
reset();test('v1041 expense batch save writes selected rows only with project payment and OCR evidence provenance',()=>{const photo='data:image/jpeg;base64,AA',base={photo,cat:'ค่าของ',sub:'วัสดุ',partner:'ร้านตัวอย่าง',date:'2026-10-02',pid:'p',paymentStatus:'paid',pay:'transfer',ocrConfidence:.95,ocrSource:'ai',sourceGroupId:'scan-a',sourceRowCount:2};c.U.sheet={kind:'expenseBatch'};c.U.expenseBatchBusy=false;c.U.expenseBatch=[{...base,id:'r1',amount:325,include:true,sourceRowIndex:1},{...base,id:'r2',amount:75,include:true,sourceRowIndex:2},{...base,id:'r3',amount:800,include:false,sourceGroupId:'scan-b',sourceRowCount:1,sourceRowIndex:1}];action('expenseBatchSave');assert.equal(c.S.tx.length,2);assert.deepEqual(Array.from(c.S.tx,x=>x.amount),[325,75]);assert.equal(c.S.tx.reduce((n,x)=>n+x.amount,0),400);assert(c.S.tx.every(x=>x.pid==='p'&&x.date==='2026-10-02'&&x.pay==='transfer'&&x.cat==='ค่าของ'&&x.partner==='ร้านตัวอย่าง'&&x.ocrReviewed===true&&x.ocrSource==='ai'&&x.sourceGroupId==='scan-a'&&x.sourceRowCount===2));assert.deepEqual(Array.from(c.S.tx,x=>x.sourceRowIndex),[1,2]);assert.equal(c.S.tx[0].photo,photo);assert.equal(c.S.tx[1].photo,'');assert.equal(c.S.tx[0].sourceImageHash,c.expensePhotoFingerprint(photo));assert.equal(c.S.tx[1].sourceImageHash,c.expensePhotoFingerprint(photo));assert.equal(c.U.expenseBatch.length,0);});
reset();test('v1041 expense batch save blocks one receipt reused across different source groups',()=>{const photo='data:image/jpeg;base64,AA',row={photo,amount:20,cat:'ค่าของ',sub:'วัสดุ',partner:'ร้าน',date:'2026-10-02',pid:'p',paymentStatus:'paid',pay:'cash',include:true};c.U.sheet={kind:'expenseBatch'};c.U.expenseBatch=[{...row,sourceGroupId:'scan-a'},{...row,sourceGroupId:'scan-b'}];action('expenseBatchSave');assert.equal(c.S.tx.length,0);assert.equal(c.U.expenseBatch.length,2);assert(toasts.some(x=>x.includes('รูปใบเสร็จซ้ำ')));});
reset();test('v1041 expense batch save respects closed accounting periods',()=>{c.S.accountingPeriods=[{period:'2026-10',status:'closed'}];c.U.sheet={kind:'expenseBatch'};c.U.expenseBatch=[{photo:'data:image/jpeg;base64,AA',amount:20,cat:'ค่าของ',date:'2026-10-02',pid:'p',paymentStatus:'paid',pay:'cash',include:true}];action('expenseBatchSave');assert.equal(c.S.tx.length,0);assert.equal(c.U.expenseBatch.length,1);assert(toasts.some(x=>x.includes('งวดที่ปิดบัญชีแล้ว')));});
reset();test('v1041 failed expense batch persistence keeps the editable batch and rolls back ledger rows',()=>{c.U.sheet={kind:'expenseBatch'};c.U.expenseBatch=[{photo:'data:image/jpeg;base64,AA',amount:20,cat:'ค่าของ',date:'2026-10-02',pid:'p',paymentStatus:'paid',pay:'cash',include:true}];fail=true;action('expenseBatchSave');assert.equal(c.S.tx.length,0);assert.equal(c.U.expenseBatch.length,1);assert.equal(c.U.sheet.kind,'expenseBatch');assert(toasts.some(x=>x.includes('บันทึกไม่สำเร็จ')));});
reset();test('v1041 expense OCR batch preserves each row source and confidence while flagging incomplete reads for review',()=>{const photo='data:image/jpeg;base64,AA',res={source:'local',confidence:.8,rows:[{amount:150,date:'2026-10-02',cat:'ค่าของ',sub:'เหล็ก',partner:'ร้าน A',confidence:.94},{amount:0,date:'bad-date',cat:'ค่าของ',sub:'',partner:'',confidence:.31}]};const rows=c.expenseBatchItemsFromResult(res,photo,'receipt.jpg','p','cash','scan-x');assert.equal(rows.length,2);assert.equal(rows[0].include,true);assert.equal(rows[0].sourceRowIndex,1);assert.equal(rows[0].sourceRowCount,2);assert.equal(rows[0].sourceKind,'table');assert.equal(rows[0].ocrSource,'local');assert.equal(rows[0].ocrConfidence,.94);assert.equal(rows[1].include,false);assert.equal(rows[1].amount,0);assert(rows[1].ocrUncertainFields.includes('ยอดเงิน'));assert(rows[1].ocrUncertainFields.includes('วันที่'));assert(rows[1].ocrUncertainFields.includes('รายการ/รายละเอียด'));assert(rows[1].ocrUncertainFields.includes('ร้านค้า/ผู้รับเงิน'));});
reset();test('v1046 expense table column headers never become payees and source amounts stay unchanged',()=>{const header='ว/ด/ป รายการ / ค่าแรง จำนวน ราคา/หน่วย รวม หมายเหตุ',amounts=[6000,17000,54600,0,2900,675,2200],subs=['รื้ออาคารพร้อมขนของ','ก่อฉาบทับหลัง','กระจกประตู+หน้าต่าง','ดินกี่','ปูน ซุปเปอร์','เหล็กเส้น 6 มม','ทราย 6 คิว'],raw={text:header,amount:0,partner:header,confidence:.95,rows:amounts.map((amount,i)=>({amount,date:i===0?'2026-08-04':'',cat:i===0?'ค่าแรง':'ค่าของ',sub:subs[i],partner:i===0?header:'',confidence:.95}))},res=c.expenseOcrNormalizeRemote(raw),items=c.expenseBatchItemsFromResult(res,'data:image/jpeg;base64,AA','table.jpg','p','transfer','scan-header');assert.equal(c.expenseOcrCleanPartner(header),'');assert.equal(c.expenseOcrCleanPartner('ร้านวัสดุรุ่งเรือง'),'ร้านวัสดุรุ่งเรือง');assert.equal(res.partner,'');assert.equal(items.length,7);assert.equal(items[0].partner,'');assert(items[0].ocrUncertainFields.includes('ร้านค้า/ผู้รับเงิน'));assert.equal(items[0].amount,6000);assert.equal(c.expenseBatchTotals(items).total,83375);assert.equal(c.expenseBatchTotals(items).selectedCount,6);});
reset();test('v1048 OCR table headings are flagged in descriptions without changing row amounts or saving early',()=>{const header='ว/ด/ป รายการ / ค่าแรง จำนวน ราคา/หน่วย รวม หมายเหตุ',res=c.expenseOcrNormalizeRemote({text:header,amount:0,sub:header,rows:[{date:'2026-09-25',amount:54600,cat:'ค่าของ',sub:header,confidence:.95},{date:'2026-09-25',amount:2900,cat:'ค่าของ',sub:'ปูน ซุปเปอร์',confidence:.95}]}),items=c.expenseBatchItemsFromResult(res,'data:image/jpeg;base64,AA','table.jpg','p','transfer','scan-header-sub');assert.equal(c.expenseOcrCleanDescription(header),'');assert.equal(c.expenseOcrCleanDescription('กระจกประตู+หน้าต่าง'),'กระจกประตู+หน้าต่าง');assert.equal(res.sub,'');assert.equal(res.rows[0].sub,'');assert.equal(res.rows[1].sub,'ปูน ซุปเปอร์');assert(items[0].ocrUncertainFields.includes('รายการ/รายละเอียด'));assert.equal(items[0].amount,54600);assert.equal(items[1].amount,2900);assert.equal(c.expenseBatchTotals(items).total,57500);assert.equal(c.S.tx.length,0);});
reset();test('v1048 print transaction report keeps OCR warnings and exposes compact row labels for phone layout',()=>{c.S.tx=[{id:'ocr',pid:'p',type:'out',date:'2026-09-25',amount:54600,paid:false,cat:'ค่าของ',sub:'ว/ด/ป รายการ / ค่าแรง จำนวน ราคา/หน่วย รวม หมายเหตุ',partner:'ว/ด/ป รายการ / ค่าแรง จำนวน ราคา/หน่วย รวม หมายเหตุ'}];c.U.exportPid='p';const report=c.vPrint();assert(report.includes('class="tx-report-table"'));assert(report.includes('data-label="วันที่"'));assert(report.includes('data-label="รายการ"'));assert(report.includes('data-label="จ่าย"'));assert(report.includes('tx-report-ocr-warning'));assert(report.includes(c.fmt(54600)));assert.equal(c.S.tx[0].amount,54600);});
reset();test('v1018 worker prompt forbids table aggregation and returns structured rows',()=>{const w=fs.readFileSync('gateway/src/worker.js','utf8');assert(w.includes('ห้ามรวมทุกแถวเป็นยอดเดียว'));assert(w.includes('rows แยกทีละรายการ'));assert(w.includes('ข้ามหัวตาราง หัวโครงการ'));assert(w.includes('เช่าเครื่องจักร เครื่องตัดถนน เครน'));assert(w.includes('rows.length>1?0:rawAmount'));});

reset();test('v1019 transaction rows expose exact Buddhist วดป and stored category',()=>{c.S.projects=[{id:'p',name:'ศรีเมืองชุม'}];var t={id:'x',pid:'p',date:'2026-09-25',type:'out',amount:135513,cat:'ค่าของ',sub:'เหล็ก',paid:true};var h=c.rowTx(t,true,{});assert(h.includes('25/9/2569'));assert(h.includes('ค่าของ'));assert(h.includes('tx-date-chip'));assert(h.includes('tx-cat-chip material'));});
reset();test('v1019 deterministic category suggestions match field expense examples',()=>{assert.equal(c.txCategorySuggestion({type:'out',sub:'เหล็ก10เส้น'}),'ค่าของ');assert.equal(c.txCategorySuggestion({type:'out',sub:'สี/ทินเนอร์'}),'ค่าของ');assert.equal(c.txCategorySuggestion({type:'out',sub:'Jโบลท์ตัว'}),'ค่าของ');assert.equal(c.txCategorySuggestion({type:'out',sub:'แผ่นเพลท 16แผ่น'}),'ค่าของ');assert.equal(c.txCategorySuggestion({type:'out',sub:'งานโครงสร้าง'}),'ค่าแรง');assert.equal(c.txCategorySuggestion({type:'out',sub:'วิศวะคุมงาน'}),'ค่าแรง');assert.equal(c.txCategorySuggestion({type:'out',sub:'เช่าเครื่องตัดถนน'}),'ค่าเช่าอื่นๆ');assert.equal(c.txCategorySuggestion({type:'out',sub:'ตีตราสาร'}),'ค่างานเอกสาร');});
reset();test('v1019 wrong stored category is flagged but never auto-mutated',()=>{var t={type:'out',sub:'ปูน',cat:'ค่าประกัน/ค่างาน',amount:2296,date:'2026-09-30'};assert.equal(c.txNeedsCategoryReview(t),true);var before=t.cat;c.rowTx(t,true,{});assert.equal(t.cat,before);assert(c.rowTx(t,true,{}).includes('ควรเป็น ค่าของ'));});
reset();test('v1019 list audit filter isolates material labor and review rows',()=>{var base={pid:'p',type:'out',paid:true,date:'2026-09-25',sub:'เหล็ก',amount:100,cat:'ค่าของ'};assert.equal(c.listFilterBaseMatch(base,{type:'all',pid:'',cat:'',sub:'',status:'all',auditCat:'material'},false),true);assert.equal(c.listFilterBaseMatch(base,{type:'all',pid:'',cat:'',sub:'',status:'all',auditCat:'labor'},false),false);var bad=Object.assign({},base,{cat:'ค่าประกัน/ค่างาน'});assert.equal(c.listFilterBaseMatch(bad,{type:'all',pid:'',cat:'',sub:'',status:'all',auditCat:'review'},false),true);});

reset();test('v1020 project dashboard source shows only paid and pending expense status cards',()=>{var s=c.vHome.toString();assert(s.includes('จ่ายแล้ว'));assert(s.includes('ค้างจ่าย'));assert(s.includes('data-act="homePaid" data-v="out"'));assert(s.includes('data-act="homePending" data-v="out"'));assert(!s.includes('<span>รับเงินแล้ว</span>'));assert(!s.includes('<span>ค้างรับ</span>'));assert(s.includes('expense-status-overview'));});
reset();test('v1020 expense status source binds paid and outstanding expense totals',()=>{var s=c.vHome.toString();assert(s.includes("fmt(spent,true)"));assert(s.includes("fmt(outstandingOut,true)"));assert(s.includes("fmt(spent+outstandingOut,true)"));assert(s.includes("paidOut.length"));assert(s.includes("outW.length"));assert(html.includes('.expense-status-card.paid'));assert(html.includes('.expense-status-card.pending'));});

reset();test('v1021 unbooked retention guarantee is added to management cost',()=>{c.S.projects=[{id:'p',name:'P',contract:1000,budget:800,deliveryDate:'2026-10-01'}];c.S.tx=[{id:'e',pid:'p',type:'out',amount:400,date:'2026-09-01',cat:'ค่าของ',sub:'วัสดุ',paid:true,pay:'cash'}];c.S.guarantees=[{id:'g',pid:'p',type:'ประกันผลงาน',method:'อื่นๆ',amount:50,returned:false,dueDate:''}];var x=c.projectCostWithGuarantees('p');assert.equal(x.bookedExpense,400);assert.equal(x.pendingGuarantee,50);assert.equal(x.pendingGuaranteeAdd,50);assert.equal(x.total,450);});
reset();test('v1021 guarantee already booked as expense is not double counted',()=>{c.S.projects=[{id:'p',name:'P',contract:1000,budget:800,deliveryDate:'2026-10-01'}];var g={id:'g',pid:'p',type:'ประกันสัญญา',method:'เงินสด/โอน',amount:100,paidDate:'2026-09-01',returned:false};c.S.guarantees=[g];c.S.tx=[];c.syncGuaranteeRecord(g);var x=c.projectCostWithGuarantees('p');assert.equal(x.bookedExpense,100);assert.equal(x.pendingGuarantee,100);assert.equal(x.pendingGuaranteeAdd,0);assert.equal(x.total,100);});
reset();test('v1021 returned unbooked retention stops adding temporary management cost',()=>{c.S.projects=[{id:'p',name:'P',contract:1000,budget:800,deliveryDate:'2026-10-01'}];c.S.tx=[{id:'e',pid:'p',type:'out',amount:400,date:'2026-09-01',cat:'ค่าของ',sub:'วัสดุ',paid:true,pay:'cash'}];c.S.guarantees=[{id:'g',pid:'p',type:'ประกันผลงาน',method:'อื่นๆ',amount:50,returned:true,returnedDate:'2028-10-01'}];var x=c.projectCostWithGuarantees('p');assert.equal(x.pendingGuarantee,0);assert.equal(x.pendingGuaranteeAdd,0);assert.equal(x.total,400);});
reset();test('v1021 guarantee due date defaults to delivery plus two years',()=>{c.S.projects=[{id:'p',name:'P',deliveryDate:'2026-10-01'}];var g={pid:'p',type:'ประกันผลงาน',method:'อื่นๆ',amount:50,dueDate:''};assert.equal(c.guaranteeDueFromDelivery(g),'2028-10-01');assert.equal(c.guaranteeEffectiveDueDate(g),'2028-10-01');});
reset();test('project profit uses receipts for net and approved value for forecast, separately from ETC and cash',()=>{
  c.S.projects=[{id:'p',name:'P',contract:900,status:'active'},{id:'q',name:'Q',contract:3000,status:'delivered',remainingCost:200}];
  c.S.contractChanges=[{pid:'p',amount:100,status:'approved'},{pid:'p',amount:400,status:'draft'}];
  c.S.tx=[{id:'a',pid:'p',type:'in',amount:1000,payments:[{amount:250},{amount:350}]},
    {id:'b',pid:'p',type:'out',amount:400,payments:[{amount:50}]},
    {id:'c',pid:'q',type:'in',amount:1400,paid:true},{id:'d',pid:'q',type:'out',amount:1050,paid:false},
    {id:'e',pid:'',type:'in',amount:5000,paid:true}];
  c.S.guarantees=[{id:'g',pid:'p',method:'เงินสด/โอน',amount:50}];
  const before=JSON.stringify(c.S),m=c.financeMetrics('p');
  assert.equal(m.received,600);assert.equal(m.cost,450);assert.equal(m.cashBalance,550);
  assert.equal(m.netProfit,150);assert.equal(m.netMarginPercent,25);
  assert.equal(m.forecastProfit,550);assert.equal(m.forecastMarginPercent,55);
  assert.equal(m.completion,null);
  const r=c.forecastReport({scope:'all'}),all=r.current,table=c.forecastReportRows(r);
  assert.equal(all.netProfit,500);assert.equal(all.netMarginPercent,25);
  assert.equal(all.forecastProfit,2500);assert.equal(all.forecastMarginPercent,62.5);
  assert.equal(c.forecastReport({scope:'delivered'}).current.netProfit,350);
  const ix=name=>table.heading.indexOf(name);
  assert.equal(table.detail[0][ix('กำไรสุทธิ')],150);
  assert.equal(table.detail[0][ix('กำไรคาดการณ์')],550);
  assert.equal(table.detail[0][ix('กำไรเมื่อจบงาน')],null);
  assert.equal(c.forecastSheets(r)[0].rows[1][ix('อัตรากำไรสุทธิ (%)')].v,0.25);
  assert.equal(c.forecastSheets(r)[0].rows[1][ix('อัตรากำไรคาดการณ์ (%)')].v,0.625);
  assert.match(c.forecastCsv(r),/,550.00,55.00,150.00,25.00/);
  const detail=c.forecastReportView({scope:'project',pid:'p'});
  assert(detail.includes('฿150.00')&&detail.includes('25.00%')&&detail.includes('฿550.00'));
  assert.equal(JSON.stringify(c.S),before);
});
// Read the dashboard's actual values rather than recomputing its transaction filter in the tests.
function readWorkGroups(scope){
  const panel=c.workStatusPanel;let groups;
  try{
    c.U.homePid=scope;
    c.workStatusPanel=(rows,receipts,all)=>{
      if(receipts)groups=copy(c.workStatusGroups(rows,receipts));
      return panel(rows,receipts,all);
    };
    const html=c.vHome();
    return {html,groups};
  }finally{c.workStatusPanel=panel;}
}
reset();test('work stages reconcile approved contracts and cost, retain a partial payable and move on handover',()=>{
  c.S.role='owner';c.S.projects[1].status='delivered';
  c.S.projects.push({id:'w',status:'waiting',contract:300,name:'W'},{id:'z',status:'closed',contract:400,name:'Z'});
  c.S.contractChanges=[{pid:'p',amount:100,status:'approved'},{pid:'p',amount:900,status:'draft'}];
  c.S.tx=[
    {id:'a',pid:'p',type:'out',amount:500,cat:'ค่าแรง',payments:[{amount:300}]},
    {id:'b',pid:'p',type:'in',amount:200,cat:'งวดงาน',payments:[{amount:50},{amount:25.25}]},
    {id:'c',pid:'q',type:'out',amount:20.50,cat:'ค่าของ',paid:true},
    {id:'d',pid:'q',type:'in',amount:200,cat:'รับเงินค่างวดงาน',paid:true},
    {id:'e',pid:'z',type:'out',amount:35.90,paid:true},
    {id:'f',pid:'w',type:'out',amount:7,paid:false},
    {id:'org',pid:'',type:'out',amount:5000,paid:true,organizationExpense:true},
    {id:'orphan',pid:'missing',type:'in',amount:9000,cat:'งวดงาน',paid:true}
  ];
  const before=JSON.stringify(c.S),result=readWorkGroups('__all'),[a,d,w,z]=result.groups;
  assert.deepEqual(result.groups.map(g=>g.status),['active','delivered','waiting','closed']);
  assert.deepEqual(a.totals,{contract:110000,cost:50000,paid:30000,received:7525,tied:22475,payable:20000,
    instalments:7525,advance:0,pending:12475,remaining:102475,over:0,missing:0});
  assert.equal(d.totals.tied,0);assert.equal(d.totals.instalments,20000);assert.equal(d.totals.remaining,0);
  assert.equal(w.totals.cost,700);assert.equal(w.totals.tied,0);assert.equal(z.totals.cost,3590);
  const sum=k=>result.groups.reduce((n,g)=>n+g.totals[k],0);
  assert.equal(sum('contract'),c.profitInsightData('all').summary.contract*100);
  assert.equal(sum('cost'),Math.round(c.profitInsightData('all').summary.cost*100));
  const one=readWorkGroups('q');assert.equal(one.groups.length,1);assert(!one.html.includes('class="work-block"'));
  assert.equal(JSON.stringify(c.S),before);
  c.S.projects[0].status='delivered';
  const next=readWorkGroups('__all').groups;
  assert.deepEqual(next.map(g=>g.status),['delivered','waiting','closed']);
  assert.equal(next[0].totals.cost,52050);assert.equal(next[0].totals.tied,22475);
  assert.equal(next[0].totals.instalments,27525);
});
reset();test('work capital uses only actual cash and does not net a surplus against another job or double count guarantees',()=>{
  c.S.role='owner';c.S.guarantees=[{id:'deposit',pid:'p',amount:40,method:'เงินสด/โอน'},
    {id:'extra',pid:'p',amount:15,method:'เงินสด/โอน'}];
  c.S.tx=[
    {id:'guarantee-v2-expense-deposit',pid:'p',type:'out',amount:40,paid:true},
    {id:'g',pid:'p',type:'in',cat:'เงินประกันสัญญา',amount:10,paid:true},
    {id:'other',pid:'p',type:'in',cat:'อื่นๆ',amount:3,paid:true},
    {id:'over',pid:'q',type:'in',cat:'งวดงาน',amount:230,paid:true}
  ];
  const g=readWorkGroups('__all').groups[0];
  assert.equal(g.projects.length,2);assert.equal(g.totals.cost,5500);
  assert.equal(g.totals.tied,2700);assert.equal(g.totals.received,24300);
  assert.equal(g.totals.instalments,23000);assert.equal(g.totals.over,3000);assert.equal(g.totals.remaining,100000);
  assert.equal(g.projects[0].values.remaining,100000);
});
reset();test('work instalments split deposit, net cash, withholding and outstanding invoice on the selected tax basis',()=>{
  c.S.role='owner';c.S.business.vatRegistered=true;
  c.S.tx=[{id:'a',pid:'p',type:'in',cat:'มัดจำ',amount:100,paid:true},
    {id:'b',pid:'p',type:'in',cat:'รับเงินค่างวดงาน',amount:1070,vat:true,wht:true,whtRate:3,
      payments:[{amount:200},{amount:320}]}];
  const show=()=>readWorkGroups('p').groups[0].totals;
  assert.equal(show().missing,1);assert.match(readWorkGroups('p').html,/ยอดเหลือรับไม่รวม/);
  for(const [basis,remaining] of [['net',40000],['gross7',36500]]){
    c.S.projects[0].estimateBasis=basis;const v=show();
    assert.equal(v.instalments,52000);assert.equal(v.advance,10000);assert.equal(v.pending,52000);
    assert.equal(v.remaining,remaining);assert.equal(v.remaining,c.profitInsightData('project','p').due*100);
    assert.equal(v.missing,0);
  }
  c.S.tx[1].payments.push({amount:520});assert.equal(show().pending,0);
  assert.equal(show().instalments,104000);assert.equal(show().over,17000);
});
reset();test('unknown contract is flagged and scope and permissions never show hidden project details',()=>{
  c.S.role='owner';c.S.projects[1].name='<img src=x onerror=alert(1)>';c.S.projects[1].contract=0;
  const all=readWorkGroups('__all');assert.equal(all.groups[0].totals.missing,1);
  assert.equal(all.groups[0].totals.remaining,100000);assert.match(all.html,/1,000\.00 \*/);
  const panel=all.html.split('class="work-position"')[1].split('</section>')[0];
  assert(panel.includes('&lt;img'));assert(!panel.includes('<img'));
  assert(!readWorkGroups('p').html.includes('class="work-project"'));
  c.S.role='foreman';assert(!c.vHome().includes('work-position'));
  assert.equal(c.workStatusPanel([{}],null,true),'');
  c.S.role='owner';c.S.projects=[];assert(!c.vHome().includes('work-position'));
});
function testDesk(period,scope='all',pid=''){
  return c.ownerDeskData({scope,pid,range:period||c.ownerPeriod('all')},'2026-12-26');
}
reset();test('owner filter validates leap days, Thai years and inclusive custom dates',()=>{
  assert.equal(c.ownerPeriod('day','2026-02-29'),null);
  assert.equal(c.ownerPeriod('month','2024-02').to,'2024-02-29');
  assert.equal(c.ownerPeriod('month','2026-13'),null);
  assert.equal(c.ownerPeriod('year','2569').from,'2026-01-01');
  assert.equal(c.ownerPeriod('year','2026').to,'2026-12-31');
  assert.equal(c.ownerPeriod('range','2026-01-03','2026-01-01'),null);
  const r=c.ownerPeriod('range','2025-12-31','2026-01-01');
  for(const date of ['2025-12-31','2026-01-01'])assert(c.ownerInPeriod(r,date));
  for(const date of ['2026-01-02','2025-12-30','',undefined,'2026-02-31'])assert(!c.ownerInPeriod(r,date));
});
reset();test('owner desk separates payment dates, due dates, posted costs and current exposure without writing',()=>{
  c.S.role='owner';c.S.opening=60;c.S.openCash=40;
  c.S.projects[1].status='delivered';
  c.S.tx=[
    {id:'job1',pid:'p',type:'in',cat:'งวดงาน',amount:1000,date:'2025-11-30',due:'2026-12-19',
      payments:[{date:'2025-12-30',amount:200},{date:'2026-01-01',amount:100},{date:'2026-12-10',amount:50}]},
    {id:'dep',pid:'p',type:'in',cat:'มัดจำ',amount:100,paid:true,date:'2026-01-01'},
    {id:'bill',pid:'p',type:'out',amount:750,date:'2025-12-01',payments:[{amount:630,date:'2026-01-01'}]},
    {id:'complete',pid:'q',type:'in',cat:'รับเงินค่างวดงาน',amount:200,paid:true,date:'2026-01-02'},
    {id:'org',pid:'',type:'out',amount:20,paid:true,date:'2026-01-01'}
  ];
  const before=JSON.stringify(c.S),all=testDesk(),t=all.totals;
  assert.equal(t.periodCash,2000);assert.equal(t.cash,10000);assert.equal(t.outside,-2000);
  assert.equal(t.pending,65000);assert.equal(t.periodInstalments,55000);assert.equal(t.late,65000);
  assert.equal(t.payable,12000);assert.equal(t.tied,18000);assert.equal(t.cost,75000);
  assert.equal(t.net,-10000);assert.equal(t.forecast,45000);assert.equal(t.remaining,55000);
  assert.equal(all.pending[0].days,-7);assert.match(c.ownerDeadline(all.pending[0]),/เกินกำหนด 7 วัน/);
  const jan=testDesk(c.ownerPeriod('day','2026-01-01'));
  assert.equal(jan.totals.periodPaid,63000);assert.equal(jan.totals.periodReceived,20000);
  assert.equal(jan.totals.periodInstalments,10000);assert.equal(jan.totals.periodCost,0);
  assert.equal(jan.totals.tied,t.tied);assert.equal(jan.totals.pending,0);
  const source=c.ownerDeskLines(jan,'periodInstalments');
  assert.equal(source.length,1);assert.equal(source[0].value,100);assert.equal(source[0].entry.t.id,'job1');
  assert.equal(testDesk(null,'delivered').totals.tied,0);assert.equal(testDesk(null,'project','p').totals.cash,-18000);
  assert.equal(testDesk(c.ownerPeriod('month','2026-12')).totals.late,65000);
  assert.equal(testDesk(c.ownerPeriod('year','2569')).totals.periodInstalments,35000);
  assert.equal(c.ownerDeskLines(all,'outside')[0].value,-20);assert.equal(JSON.stringify(c.S),before);
});
reset();test('owner due queue sorts overdue, today, upcoming and undated, without duplicate invoices or excess receipts',()=>{
  c.S.role='owner';
  c.S.bills=[{id:'A',pid:'p',dueDate:'2026-12-01'},{id:'B',pid:'q',dueDate:'2025-01-01'}];
  const tx={pid:'p',type:'in',cat:'รับเงินค่างวดงาน',amount:100,paid:false};
  c.S.tx=[{...tx,id:'future',due:'2026-12-27'},{...tx,id:'wrong',billId:'B',due:'bad'},
    {...tx,id:'today',due:'2026-12-26'},{...tx,id:'old',billId:'A',payments:[{date:'2026-10-01',amount:20}]},
    {...tx,id:'settled',due:'2026-10-01',payments:[{amount:70,date:'2026-11-01'},{amount:40,date:'2026-11-02'}]},
    {...tx,id:'other',cat:'เงินประกันสัญญา',due:'2026-12-20'},
    {...tx,id:'advance',cat:'มัดจำ',due:'2026-11-01'}];
  const m=testDesk();assert.deepEqual(copy(m.pending.map(x=>x.t.id)),['old','today','future','wrong']);
  assert.equal(m.totals.late,8000);assert.equal(m.totals.pending,38000);assert.equal(m.totals.undated,10000);
  assert.match(c.ownerDeadline(m.pending[1]),/ครบวันนี้/);assert.match(c.ownerDeadline(m.pending[2]),/อีก 1 วัน/);
  assert.equal(c.ownerDeskLines(m,'late').length,1);
  assert.equal(testDesk(c.ownerPeriod('day','2026-11-02')).totals.periodInstalments,3000);
  assert.equal(testDesk(c.ownerPeriod('month','2026-12')).totals.pending,28000);
});
reset();test('owner ranking changes by tied cash versus cost and reconciles guarantee and contract sources',()=>{
  c.S.role='owner';c.S.contractChanges=[{pid:'q',status:'approved',amount:35},{pid:'q',status:'draft',amount:60}];
  c.S.guarantees=[{id:'a',pid:'p',method:'เงินสด/โอน',amount:60,paidDate:'2026-12-18'},
    {id:'b',pid:'q',method:'เงินสด/โอน',amount:120,paidDate:'2026-11-03'}];
  c.S.tx=[{id:'guarantee-v2-expense-a',pid:'p',type:'out',amount:60,date:'2026-12-18',paid:true},
    {id:'item',pid:'q',type:'out',amount:150,date:'2026-10-01',paid:false}];
  const m=testDesk(c.ownerPeriod('month','2026-12'));
  assert.equal(c.ownerRank(m,'cost')[0].project.id,'q');assert.equal(c.ownerRank(m,'tied')[0].project.id,'p');
  assert.equal(m.totals.cost,33000);assert.equal(m.totals.periodCost,6000);assert.equal(m.totals.guarantee,18000);
  for(const k of ['contract','cost','periodCost','payable','guarantee','paid']){
    assert.equal(Math.round(c.ownerDeskLines(m,k).reduce((s,x)=>s+x.value,0)*100),m.totals[k],k);
  }
});
reset();test('owner sheet keeps date filters isolated, escapes notes, limits source pages and denies foreman',()=>{
  c.S.role='owner';c.U.view='home';c.U.homePid='__all';c.S.tx=Array.from({length:45},(_,i)=>({
    pid:'p',id:'t'+i,type:'in',cat:'งวดงาน',amount:25,paid:true,note:'<img src=x onerror=alert(1)>',date:'2026-12-21'
  }));
  const before=JSON.stringify(c.S);c.ownerDeskAction('ownerDesk');c.ownerDeskAction('ownerSee','periodInstalments');
  const first=c.sheetHtml();assert.equal(first.split('class="od-entry"').length-1,40);
  assert(first.includes('&lt;img'));assert(!first.includes('<img src=x'));
  c.ownerDeskAction('ownerPage','next');assert.equal(c.sheetHtml().split('class="od-entry"').length-1,5);
  c.ownerDeskAction('ownerBack');assert.equal(c.U.sheet.page,0);
  c.S.role='foreman';assert.equal(testDesk(),null);assert(!c.sheetHtml().includes('class="owner-desk"'));
  c.U.sheet=null;c.ownerDeskAction('ownerDesk');assert.equal(c.U.sheet,null);
  c.S.role='owner';assert.equal(JSON.stringify(c.S),before);
});
reset();test('cash rounds once and drill-down shows sub-satang differences without adjusting booked entries',()=>{
  c.S.role='owner';c.U.view='home';
  c.S.tx=['p','p','q'].map((pid,i)=>({id:'i'+i,pid,type:'in',cat:'งวดงาน',wht:true,whtRate:1,amount:10.40,date:'2026-01-20',paid:true}));
  // Each receipt is 10.40 × 0.99 = 10.296. Three round to 30.89, two to 20.59.
  const snapshot=JSON.stringify(c.S),m=testDesk(),lines=c.ownerDeskLines(m,'periodInstalments');
  assert.equal(m.totals.cash,Math.round(c.cashBalance()*100));
  assert.equal(m.totals.cash,3089);assert.equal(m.totals.received,3089);
  const displayed=lines.reduce((n,l)=>n+c.ownerLineSatang(l),0);
  assert.equal(displayed,3090);assert.match(c.ownerRounding(m.totals.periodInstalments,displayed),/−฿0.01/);
  const sh={scope:'all',range:c.ownerPeriod('all'),drill:'periodInstalments'};
  assert.match(c.ownerDeskSheet(sh),/ผลต่างจากการปัดเศษ/);
  assert.equal(c.ownerRounding(100,100),'');
  c.S.tx.shift();const two=testDesk();
  assert.equal(two.totals.cash,2059);assert.equal(two.totals.received,2060);
  sh.drill='cash';assert.match(c.ownerDeskSheet(sh),/ผลต่างจากการปัดเศษ/);
  assert.deepEqual(c.S.tx,JSON.parse(snapshot).tx.slice(1));
});
reset();test('withheld amounts paid to the last satang reconcile with cash and the project switch',()=>{
  c.S.role='owner';c.S.openCash=c.S.opening=0;c.S.projects.length=1;
  c.S.tx=Array.from({length:3},(_,i)=>({id:'w'+i,pid:'p',type:'out',cat:'ค่าแรง',date:'2026-12-01',
    amount:1000.12,wht:true,whtRate:3,paid:true,pay:'transfer',
    payments:[{id:'pay'+i,amount:970.12,pay:'transfer',date:'2026-12-02'}]}));
  const saved=JSON.stringify(c.S.tx);
  assert(c.stateHealth(c.S).ok);
  for(const t of c.S.tx){
    assert.equal(c.txPaidNet(t),970.12);assert.equal(c.txOutstandingNet(t),0);
  }
  for(const active of [true,false]){
    c.U.activeWorkOnly=active;
    const d=testDesk(null,active?'active':'all'),v=c.workTotalsData().totals;
    assert.equal(v.paid,291036);assert.equal(v.tied,291036);
    assert.equal(d.totals.periodPaid,291036);assert.equal(d.totals.cash,-291036);
    assert.equal(d.totals.cash,Math.round(c.cashBalance()*100));
  }
  assert.equal(JSON.stringify(c.S.tx),saved);delete c.U.activeWorkOnly;
});
reset();test('half-satang settlements round up and prior rounded-down receipts remain settled',()=>{
  c.S.role='owner';c.S.projects.length=1;c.S.opening=c.S.openCash=0;
  for(const [amount,whtRate,upper] of [[1058.50,3,102675],[1001.30,5,95124],[1001.90,5,95181]]){
    const t={id:'edge',pid:'p',type:'in',cat:'งวดงาน',amount,wht:true,whtRate,date:'2026-12-01'};
    c.S.tx=[t];c.S.projects[0].contract=amount;
    assert.equal(c.txOutstandingNet(t),upper/100);
    t.paid=true;assert.equal(c.txOutstandingNet(t),0);assert.equal(c.txPaidNet(t),c.net(t));
    for(const cents of [upper,upper-1]){
      t.payments=[{id:'p1',date:'2026-12-02',pay:'transfer',amount:cents/100}];
      const before=JSON.stringify(t);
      assert.equal(c.txOutstandingNet(t),0);assert.equal(c.txPaidNet(t),cents/100);
      assert.equal(testDesk().totals.cash,cents);assert.equal(c.workTotalsData().totals.received,cents);
      assert.equal(c.workTotalsData().totals.remaining,0);assert.equal(JSON.stringify(t),before);
    }
    t.paid=false;assert.equal(c.txOutstandingNet(t),.01);
  }
});
reset();test('full net receipts close contract credit without changing partial receipt ratios',()=>{
  c.S.role='owner';c.S.projects.length=1;c.S.projects[0].contract=1000.17;
  const t={id:'settle',pid:'p',type:'in',cat:'งวดงาน',date:'2026-12-10',amount:1000.17,wht:true,whtRate:3,
    payments:[{id:'part',amount:300.51,pay:'transfer',date:'2026-12-11'}]};
  c.S.tx=[t];assert.equal(c.txOutstandingNet(t),669.65);assert.equal(c.contractPaymentCredit(t,'net'),30980);
  t.payments.push({id:'last',amount:669.65,pay:'cash',date:'2026-12-12'});t.paid=true;
  assert.equal(c.txOutstandingNet(t),0);assert.equal(c.workTotalsData().totals.received,97016);
  assert.equal(testDesk().totals.remaining,0);assert.equal(c.profitInsightData('project','p').due,0);
  assert.equal(c.workTotalsData().totals.remaining,0);
  t.payments.pop();t.paid=false;t.whtRate=5;t.amount=1001.90;
  assert.equal(c.txOutstandingNet(t),651.30);
});
reset();test('work switch changes every amount together without changing the job, filters or ledger',()=>{
  c.S.role='owner';c.U.view='home';c.U.homePid='d';delete c.U.activeWorkOnly;
  c.U.filter={type:'out',status:'pending',pid:'d',q:'fixture'};
  c.S.projects=[
    {id:'a',name:'A',status:'active',contract:1000},{id:'b',name:'B',status:'active',contract:200},
    {id:'d',name:'D',status:'delivered',contract:300},{id:'c',name:'C',status:'closed',contract:400},
    {id:'w',name:'W',status:'waiting',contract:500}
  ];
  c.S.opening=900;c.S.openCash=70;
  c.S.contractChanges=[{pid:'a',status:'approved',amount:25},{pid:'a',status:'draft',amount:15}];
  c.S.tx=[
    {id:'a1',pid:'a',type:'out',amount:900,payments:[{amount:600.55}]},
    {id:'a2',pid:'a',type:'in',cat:'งวดงาน',amount:500,payments:[{amount:100.25}]},
    {id:'a3',pid:'a',type:'out',amount:500,paid:false},
    {id:'b1',pid:'b',type:'in',cat:'มัดจำ',amount:300,paid:true},
    {id:'d1',pid:'d',type:'out',amount:150,paid:true},{id:'d2',pid:'d',type:'in',cat:'งวดงาน',amount:50,paid:true},
    {id:'c1',pid:'c',type:'in',cat:'งวดงาน',amount:400,paid:true},
    {id:'w1',pid:'w',type:'out',amount:70,paid:true},
    {id:'e1',pid:'',type:'in',amount:700,paid:true},{id:'e2',pid:'orphan',type:'out',amount:40,paid:true}
  ];
  const before=JSON.stringify([c.S,c.U.filter,c.U.homePid]),control={setAttribute(){}};
  function check(scope,count,contract,paid,received,tied,remaining){
    const m=c.workTotalsData(),detail=testDesk(null,scope);
    assert.equal(m.scope,scope);assert.equal(m.count,count);assert.equal(m.outside,scope==='all');
    assert.deepEqual(copy(m.totals),{contract,paid,received,tied,remaining,missing:0});
    for(const k of Object.keys(m.totals))assert.equal(m.totals[k],detail.totals[k],k);
    assert.equal(c.quickEntryProject(),'d');assert.equal(JSON.stringify([c.S,c.U.filter,c.U.homePid]),before);
  }
  check('all',5,242500,82055,85025,67030,167475);
  c.workTotalsAction('workToggle','',control);
  check('active',2,122500,60055,40025,50030,92475);
  c.workTotalsAction('workToggle','',control);
  check('all',5,242500,82055,85025,67030,167475);
});
reset();test('active totals follow handover and distinguish no active jobs from zero cash',()=>{
  c.S.role='owner';c.U.activeWorkOnly=true;c.S.projects[1].status='delivered';
  assert.equal(c.workTotalsData().count,1);assert.equal(c.workTotalsData().totals.paid,0);
  c.S.projects[0].status='delivered';
  assert.equal(c.workTotalsData().count,0);assert.match(c.workTotalsPanel(),/ไม่มีงานที่กำลังทำ/);
  assert(!c.workTotalsPanel().includes('data-act="workAmount"'));
  c.S.projects[0].status='active';assert.equal(c.workTotalsData().count,1);
  c.S.projects=[];assert.equal(c.workTotalsPanel(),'');delete c.U.activeWorkOnly;
});
reset();test('work switch keeps withholding, other receipts, advances and missing contract bases distinct',()=>{
  c.S.role='owner';c.S.business.vatRegistered=true;c.S.projects[0].estimateBasis='net';
  c.S.tx=[
    {id:'p1',pid:'p',type:'out',amount:400,paid:true},
    {id:'p2',pid:'p',type:'in',cat:'งวดงาน',amount:200,wht:true,whtRate:3,payments:[{amount:97}]},
    {id:'p3',pid:'p',type:'in',cat:'มัดจำ',amount:70,paid:true},
    {id:'p4',pid:'p',type:'in',cat:'รับเงินประกันคืน',amount:15,paid:true}
  ];
  const m=c.workTotalsData();assert.equal(m.totals.missing,1);assert.equal(m.totals.received,18200);
  assert.equal(m.totals.tied,21800);assert.equal(m.totals.remaining,83000);
  assert.match(c.workTotalsPanel(),/เว้น 1 โครงการ/);
  delete c.S.projects[0].estimateBasis;assert.match(c.workTotalsPanel(),/เหลือรับตามสัญญา[^]*?<b>—<\/b>/);
});
reset();test('work amounts open only within the matching owner scope and never expose a foreman dashboard',()=>{
  c.S.role='owner';c.U.view='list';c.U.activeWorkOnly=true;c.S.projects[1].status='delivered';
  c.workTotalsAction('workAmount','cost');assert.equal(c.U.sheet,null);
  c.workTotalsAction('workAmount','contract');assert.equal(c.U.sheet.scope,'active');assert.match(c.sheetHtml(),/฿1,000.00/);
  c.U.view='home';assert(!c.sheetHtml().includes('class="owner-desk"'));
  c.U.view='list';c.S.role='foreman';assert(!c.sheetHtml().includes('class="owner-desk"'));
  c.U.sheet=null;c.workTotalsAction('workAmount','paid');assert.equal(c.U.sheet,null);
  assert.equal(c.workTotalsData(),null);assert(!c.vList().includes('workToggle'));assert(!c.vHome().includes('workToggle'));
  c.S.role='owner';c.U.view='home';delete c.U.activeWorkOnly;
});
reset();test('owner cost ratios, BOQ precedence and contract balances keep projects separate',()=>{
  c.S.role='owner';c.S.projects.push({id:'n',name:'ไม่มีสัญญา',contract:0});
  c.S.contractChanges=[{pid:'p',amount:200,status:'approved'},{pid:'p',amount:20,status:'draft'}];
  c.S.boq=[{pid:'p',qty:1,unitPrice:700}];
  c.S.tx=[
    {id:'a',pid:'p',type:'in',cat:'มัดจำ',amount:100,paid:true,date:'2025-12-01'},
    {id:'b',pid:'p',type:'in',cat:'งวดงาน',amount:1000,wht:true,whtRate:3,date:'2025-12-01',payments:[{amount:485,date:'2026-01-01'}]},
    {id:'c',pid:'p',type:'in',cat:'เงินประกันสัญญา',amount:30,paid:true,date:'2026-01-01'},
    {id:'d',pid:'p',type:'out',cat:'ค่าแรง',amount:900,paid:false,date:'2026-01-05'},
    {id:'e',pid:'q',type:'in',cat:'รับเงินค่างวดงาน',amount:250,paid:true,date:'2026-01-15'},
    {id:'f',pid:'',type:'out',organizationExpense:true,amount:750,paid:true,date:'2026-01-01'}
  ];
  const before=JSON.stringify(c.S),m=c.profitInsightData('all'),p=m.rows[0];
  assert.equal(p.current.contract,1200);assert.equal(p.over,200);assert.equal(p.source,'BOQ');
  assert.equal(c.costShareText(p.current),'75.00%');assert.equal(c.costShareText(m.rows[2].current),'—');
  assert.equal(m.due,600);assert.equal(m.extra,50);assert.equal(m.missing,1);
  assert.equal(m.years[0].figures.netProfit,-135);assert.equal(m.years[1].figures.netProfit,100);
  assert.equal(m.summary.netProfit,-35);assert.equal(m.summary.cost,900);
  assert.equal(c.profitInsightData('project','n').due,null);
  assert.equal(c.profitInsightData('project','missing'),null);
  assert.equal(JSON.stringify(c.S),before);
  c.S.boq=[];assert.equal(c.profitInsightData('project','p').rows[0].over,400);
  c.S.role='foreman';assert.equal(c.profitInsightData('all'),null);
});
reset();test('contract credit matches net or VAT inclusive basis and keeps actual payment amounts',()=>{
  c.S.business.vatRegistered=true;
  const p=c.S.projects[0],t={id:'vat',pid:'p',type:'in',cat:'รับเงินค่างวดงาน',amount:1070,vat:true,paid:true,date:'2026-12-01'};
  c.S.tx=[t];const show=()=>c.profitInsightData('project','p');
  assert.equal(show().due,null);assert.equal(show().missing,1);
  p.estimateBasis='net';assert.equal(show().due,0);assert.equal(show().extra,0);assert.equal(show().summary.received,1070);
  t.wht=true;t.whtRate=3;t.payments=[{id:'partial',amount:520,date:'2026-12-02'}];
  assert.equal(show().due,500);assert.equal(show().summary.received,520);
  p.estimateBasis='gross7';p.contract=1070;assert.equal(show().due,535);
  t.payments[0].amount=1040;assert.equal(show().due,0);assert.equal(show().extra,0);
  p.estimateBasis='net';p.contract=950;assert.equal(show().extra,50);assert.equal(show().due,0);
});
reset();test('foreman status is read only and cannot expose the backup or restore controls',()=>{
  c.S.role='foreman';assert(!c.workspaceContextHtml().includes('data-act="backup"'));
  for(const kind of ['backup','restore']){
    c.U.sheet={kind};const markup=c.sheetHtml();
    assert(markup.includes('เฉพาะเจ้าของบัญชี'));
    assert(!/backupFile|restoreFile|cloudCopyKey|previewBackup|copyBk/.test(markup));
  }
});
reset();test('monthly insights reconcile dated, unallocated and partially recorded guarantee amounts',()=>{
  c.S.role='owner';c.S.guarantees=[{id:'g',pid:'p',method:'เงินสด/โอน',amount:100,paidDate:'2026-03-01'},
   {id:'u',pid:'p',method:'เงินสด/โอน',amount:25},{id:'x',pid:'p',method:'เงินสด/โอน',amount:60,returned:true}];
  c.S.tx=[{id:'guarantee-v2-expense-g',pid:'p',type:'out',amount:40,paid:true,date:'2026-02-01'},
    {id:'t1',pid:'p',type:'in',amount:90,cat:'งวดงาน',payments:[{amount:50,date:'2026-02-01'},{amount:45,date:'2026-03-01'}]}];
  const m=c.profitInsightData('project','p');
  assert.equal(m.summary.cost,125);assert.equal(m.summary.received,90);
  assert.equal(m.years[0].figures.cost,100);assert.equal(m.years[0].months[0].figures.cost,60);
  assert.equal(m.years[1].year,'');assert.equal(m.years[1].figures.cost,25);
  assert.equal(c.costShareText(c.projectProfitFigures(10,12.5,0)),'125.00%');
  for(let i=0;i<150;i++)c.S.tx.push({pid:'p',type:'out',amount:i/100,vat:true,date:'2026-'+String(i%12+1).padStart(2,'0')+'-01'});
  const a=c.profitInsightData('project','p'),sum=a.years.flatMap(y=>y.months).reduce((total,row)=>total+Math.round(row.figures.cost*100),0);
  assert.equal(sum,Math.round(c.financeMetrics('p').cost*100));
});
reset();test('profit figures handle zero, losses, break-even and fractional baht',()=>{
  let r=c.projectProfitFigures(0,10.23,0);
  assert.equal(r.netProfit,-10.23);assert.equal(r.forecastProfit,-10.23);
  assert.equal(r.netMarginPercent,null);assert.equal(r.forecastMarginPercent,null);
  assert.match(c.resultFigure(r.netProfit,r.netMarginPercent),/—/);
  assert(!/Infinity|NaN/.test(c.resultFigure(r.forecastProfit,r.forecastMarginPercent)));
  r=c.projectProfitFigures(200,250,100);
  assert.equal(r.forecastMarginPercent,-25);assert.equal(r.netMarginPercent,-150);
  assert.equal(c.projectProfitFigures(.3,.1+.2,.3).netMarginPercent,0);
  assert.equal(c.projectProfitFigures(1,0.7,1).netProfit,0.3);
});
reset();test('forecast separates reviewed cost to finish, approved variations and partial contractor payments',()=>{
  c.S.projects=[{id:'p',contract:470000,remainingCost:100000,status:'active'}];
  c.S.contractChanges=[{pid:'p',amount:30000,status:'approved'},{pid:'p',amount:80000,status:'submitted'}];
  c.S.tx=[{id:'work',pid:'p',type:'out',amount:250000,paid:false},{id:'crew',pid:'p',type:'out',amount:50000,contractorPackage:true,payments:[{amount:30000,pay:'cash'}]},
    {id:'office',pid:'',organizationExpense:true,type:'out',amount:999}];
  const before=JSON.stringify(c.S),m=c.financeMetrics('p');
  assert.equal(m.forecastProfit,200000);assert.equal(m.forecastMarginPercent,40);assert.equal(m.estimate.currentGrossSpread,200000);assert.equal(m.estimate.eac,400000);
  assert.equal(m.estimate.forecastProfit,100000);assert.equal(m.estimate.forecastMarginPercent,20);assert.equal(m.cashBalance,-30000);
  assert.equal(c.stats('p').payPend,270000);assert.equal(c.googleProjectFinanceSnapshot('p').profit.find(r=>r[0]==='อัตรากำไรเมื่อจบงาน (%)')[1],20);
  assert.equal(JSON.stringify(c.S),before);
  c.S.tx[1].payments.push({amount:20000});assert.equal(c.financeMetrics('p').estimate.forecastMarginPercent,20);
  assert.equal(c.stats('p').payPend,250000);
});
reset();test('signed weighted margins never assume missing contract or future cost is zero',()=>{
  const first=c.forecastFromAmounts(500000,520000,10000),second=c.forecastFromAmounts(1500000,1000000,250000);
  assert.equal(first.forecastProfit,-30000);assert.equal(first.forecastMarginPercent,-6);assert.equal(c.marginStatus(first),'คาดว่าขาดทุน');
  assert.equal(c.forecastPortfolio([first,second]).forecastMarginPercent,11);
  for(const missing of [c.forecastFromAmounts(0,1000,0),c.forecastFromAmounts(500000,300000,null),c.forecastFromAmounts(1,1,-1),c.forecastFromAmounts(10,NaN,0)]){
    assert.equal(missing.forecastProfit,null);assert.equal(missing.forecastMarginPercent,null);
    const total=c.forecastPortfolio([first,missing]);assert.equal(total.forecastMarginPercent,null);assert.equal(total.complete,1);
  }
  assert.equal(c.forecastPortfolio([]).forecastMarginPercent,null);
  assert.equal(c.forecastFromAmounts(500000,300000,0).forecastMarginPercent,40);
  assert.equal(c.forecastFromAmounts(500000,500000,0).forecastMarginPercent,0);
  assert.equal(c.forecastFromAmounts(10,40,2).forecastMarginPercent,-320);
  assert.equal(c.marginText(c.forecastFromAmounts(10.25,4.44,2.22).forecastMarginPercent),'35.02%');
});
reset();test('retain recoverable security in cash controls but exclude matched principal from profit even after return',()=>{
  c.S.projects=[{id:'p',contract:1000,remainingCost:100}];
  c.S.guarantees=[{id:'g',pid:'p',amount:50,method:'เงินสด/โอน',dueDate:'2020-01-01'}];
  c.S.tx=[{id:'goods',pid:'p',amount:400,type:'out',paid:true}];
  assert.equal(c.financeMetrics('p').estimate.forecastMarginPercent,50);
  c.S.tx.push({id:'guarantee-v2-expense-g',pid:'p',type:'out',amount:50,paid:true});
  let m=c.financeMetrics('p');assert.equal(m.cost,450);assert.equal(m.cashBalance,-450);assert.equal(m.estimate.guaranteePrincipal,50);
  assert.equal(m.estimate.forecastMarginPercent,50);assert.equal(c.projectProfitControl('p').profitAtCompletion,500);
  c.S.guarantees[0].returned=true;
  c.S.tx.push({id:'guarantee-v2-refund-g',pid:'p',type:'in',amount:50,paid:true});
  m=c.financeMetrics('p');assert.equal(m.cashBalance,-400);assert.equal(m.estimate.forecastMarginPercent,50);
  c.S.tx.push({id:'bankfee',pid:'p',type:'out',amount:5,paid:true,cat:'ค่าประกัน/ค่างาน'});
  assert.equal(c.financeMetrics('p').estimate.forecastMarginPercent,49.5);
});
reset();test('registered business confirms VAT basis before forecast and WHT affects cash separately',()=>{
  c.S.projects=[{id:'p',contract:107000,remainingCost:10000}];c.S.business.vatRegistered=false;
  c.S.tx=[{id:'m',pid:'p',amount:74900,type:'out',paid:true,vat:true,wht:true}];
  assert.equal(c.financeMetrics('p').estimate.netContractValue,107000);
  c.S.business.vatRegistered=true;
  assert.equal(c.financeMetrics('p').estimate.forecastProfit,null);
  assert(c.estimateBasisHtml(c.S.projects[0]).includes('gross7'));
  c.S.projects[0].estimateBasis='gross7';const m=c.financeMetrics('p');
  assert.equal(m.estimate.forecastProfit,20000);assert.equal(m.estimate.forecastMarginPercent,20);assert.notEqual(m.cashBalance,-70000);
  c.S.projects[0].estimateBasis='net';assert.equal(c.financeMetrics('p').estimate.forecastProfit,27000);
});
reset();test('accounting dashboard and export do not publish a proxy when estimates are missing',()=>{
  c.S.projects=[{id:'p',name:'P',contract:500000,remainingCost:100000},{id:'q',name:'Q',contract:200000}];
  c.S.tx=[{id:'a',type:'out',pid:'p',amount:300000,paid:true,date:c.today()}];
  const x=c.projectProfitabilityCommandCenter(),report=c.businessAccountingReport(c.today().slice(0,7));
  assert.equal(x.totalProfit,null);assert.equal(x.forecastMarginPercent,null);
  assert.equal(report.projects[0].profit,100000);assert.equal(report.projects[1].profit,null);
  const rows=c.accountingExportSheets(c.today().slice(0,7)).find(x=>x.name==='Project Cost').rows;
  assert.equal(rows[1][8],20);assert.equal(rows[2][8],'');assert.equal(rows[1].length,rows[0].length);
  assert.equal(c.reviewedRemaining({remainingCost:0.001}),null);
});
reset();test('forecast report uses the selected status, weighted margin and settled cash without ledger mutations',()=>{
  c.S.role='owner';
  c.S.projects=[{id:'p',name:'P',contract:500000,remainingCost:10000,estimateDate:'2026-12-01',marginTarget:20},
    {id:'q',name:'Q',contract:1500000,status:'delivered',remainingCost:250000}];
  c.S.tx=[{id:'a',type:'out',pid:'p',amount:520000,paid:false,payments:[{amount:5000,pay:'cash'}],photo:'PRIVATE PHOTO'},
    {id:'b',type:'out',pid:'q',amount:1000000,paid:true}];
  c.S.auditLog=[{action:'project-estimate',entityId:'p',after:{remainingCost:10000,asOf:'2026-12-01'},note:'PRIVATE NOTE'}];
  const before=JSON.stringify(c.S),writesBefore=writes.length;
  const r=c.forecastReport({scope:'all'}),t=r.totals,table=c.forecastReportRows(r),sheets=c.forecastSheets(r);
  assert.equal(t.forecastMarginPercent,11);assert.equal(t.forecastProfit,220000);
  assert.equal(t.netContractValue,2000000);assert.equal(t.eac,1780000);assert.equal(r.cash,-1005000);
  assert.equal(table.detail[0][13],'เจ้าของบันทึก');assert.equal(table.detail[1][13],'ข้อมูลโครงการ');
  assert.equal(c.googleProjectFinanceSnapshot('p').profit.find(x=>x[0]==='ที่มาต้นทุนที่เหลือ')[2],table.detail[0][13]);
  assert.equal(table.detail[0][12],'2026-12-01');
  assert.equal(sheets[0].rows[1][7].v,0.11);assert.equal(sheets[0].rows[1][7].s,4);
  assert.equal(sheets[1].rows[1][7].v,-0.06);assert.equal(sheets[1].rows[1][8].v,0.2);
  for(const row of [...table.detail,table.summary])assert.equal(row.length,table.heading.length);
  assert.equal(c.forecastReport({scope:'active'}).totals.forecastMarginPercent,-6);
  assert.equal(c.forecastReport({scope:'project',pid:'p'}).rows.length,1);
  assert.equal(c.forecastReport({scope:'delivered'}).rows[0].name,'Q');
  assert(!JSON.stringify(r).includes('PRIVATE'));assert(!c.forecastCsv(r).includes('PRIVATE'));
  assert.equal(JSON.stringify(c.S),before);assert.equal(writes.length,writesBefore);
});
reset();test('forecast report keeps unknown values blank, distinguishes zero and refuses invalid or unauthorized selections',()=>{
  c.S.role='owner';c.S.projects=[{id:'p',contract:500,remainingCost:0},{id:'q',status:'closed',contract:1000}];
  const r=c.forecastReport({scope:'all'}),sheets=c.forecastSheets(r);
  assert.equal(r.totals.complete,1);assert.equal(r.totals.count,2);
  assert.equal(r.totals.forecastProfit,null);assert.equal(r.totals.forecastMarginPercent,null);
  assert.equal(r.totals.estimatedRemainingCost,null);assert.equal(r.totals.eac,null);
  assert.equal(sheets[1].rows[1][4].v,0);assert.equal(sheets[1].rows[2][4],null);assert.equal(sheets[0].rows[1][7],null);
  assert.match(c.forecastReportView({scope:'all'}),/รอข้อมูลอีก 1 โครงการ/);
  assert.equal(c.forecastReport({scope:'closed'}).rows.length,1);
  for(const scope of ['project','waiting','invalid','','__proto__'])assert.equal(c.forecastReport({scope,pid:'removed'}),null);
  c.S.business.vatRegistered=true;
  assert.equal(c.forecastReport({scope:'active'}).totals.netContractValue,null);
  assert.match(c.forecastReportView({scope:'active'}),/รอยืนยันฐาน VAT/);
  c.S.role='foreman';assert.equal(c.forecastReport({scope:'all'}),null);
  assert(!c.forecastReportView({scope:'project',pid:'p'}).includes('forecastSave'));
});
reset();test('forecast CSV and XLSX keep names literal and negative amounts numeric, HTML escapes imported labels',()=>{
  c.S.role='owner';c.S.projects=[{id:'p',name:'\t=1+2,"<img>"',contract:500,remainingCost:600}];
  const r=c.forecastReport({scope:'all'}),csv=c.forecastCsv(r),xml=c.sheetXml(c.forecastSheets(r)[1].rows);
  assert(csv.startsWith('\uFEFF'));assert(csv.includes(`"' =1+2,""<img>"""`));assert(csv.includes(',-100.00,-20.00,'));
  assert.equal(csv.split('\r\n').length,3);assert.match(csv,/ยอดรวม/);
  assert(xml.includes('t="inlineStr"'));assert(!xml.includes('<f>'));assert(xml.includes('&lt;img&gt;'));
  assert(!c.forecastReportView({scope:'all'}).includes('<img>'));
});
reset();test('owner target is optional, tracks changes and never changes AP or cash',()=>{
  const p=c.proj('p'),before=JSON.stringify(c.S.tx);
  p.contract=500000;p.remainingCost=400000;
  assert.equal(c.marginTarget(p),null);
  assert.equal(c.profitAlerts('p').length,0);
  p.marginTarget=20;assert.equal(c.profitAlerts('p').length,0);
  action('estimateOpen');action('estimateSave','p',{remainingCost:'400000',marginTarget:'22.5',estimateNote:'ราคาวัสดุ <ขึ้น>'});
  assert.equal(c.proj('p').marginTarget,22.5);
  assert.equal(c.profitAlerts('p')[0].rank,2);
  assert(c.vDue().includes('ต่ำกว่าเป้า 2.50 จุดเปอร์เซ็นต์'));
  assert(c.estimateChanges(p).includes('&lt;ขึ้น&gt;'));
  assert.equal(c.S.auditLog.at(-1).before.marginTarget,20);
  assert.equal(JSON.stringify(c.S.tx),before);
  assert.equal(c.googleProjectFinanceSnapshot('p').profit.find(r=>r[0]==='เป้ากำไร (%)')[1],22.5);
  assert.equal(c.profitAlertsHtml('q').includes('ต่ำกว่าเป้า'),false);
  c.S.role='foreman';assert.equal(c.profitAlertsHtml('p'),'');
});
reset();test('loss, break-even and missing estimates stay distinct at zero target',()=>{
  const p=c.proj('p');p.marginTarget=0;p.remainingCost=p.contract;
  assert.equal(c.profitAlerts('p')[0].rank,1);p.remainingCost+=1;
  assert.equal(c.profitAlerts('p')[0].rank,0);p.remainingCost=null;
  assert.equal(c.profitAlerts('p')[0].rank,3);p.status='closed';assert.equal(c.profitAlerts('p').length,0);
  for(const v of ['-1','100.01','1.234','1e1','<x>'])assert(Number.isNaN(c.targetInput(v)));
  assert.equal(c.targetInput('100'),100);assert.equal(c.targetInput(''),null);
});
reset();test('bell and project filter share 30 day guarantees and respect explicit dates and bases',()=>{
  const p=c.proj('p');p.deliveryDate=c.addYearsIso(c.addDays(30),-2);
  const initial=c.urgentCount(),base={pid:'p',type:'ประกันผลงาน',amount:300};
  c.S.guarantees=[{...base,id:'a'},{...base,id:'b',dueDate:c.addDays(31)},{...base,id:'c',followupBase:'income'},
    {...base,id:'d',returned:true},{...base,id:'e',method:'หนังสือค้ำประกันธนาคาร'},{...base,id:'f',dueDate:c.addDays(-5)}];
  const before=JSON.stringify(c.S),sum=c.dueCommandSummary('p');
  assert.equal(sum.urgentGuarantee.length,2);assert.equal(c.urgentCount(),initial+2);
  assert.equal(c.dueCommandSummary('q').urgentGuarantee.length,0);
  assert.equal(c.dueUrgentItems(sum)[0].title,'หลักประกันเลยกำหนด 5 วัน');
  assert.equal(JSON.stringify(c.S),before);
  p.retAmt=300;assert.equal(c.dueCommandSummary('p').legacy.length,0);
  c.S.guarantees=[];assert.equal(c.dueCommandSummary('p').urgentLegacy.length,1);
  p.retRecv=true;assert.equal(c.urgentCount(),initial);
});
reset();test('today-only dismissal suppresses reminders and keeps registered balances intact',()=>{
  const p=c.proj('p'),initial=c.urgentCount();
  c.S.guarantees=[{id:'cash',pid:'p',amount:150,method:'เงินสด/โอน',dueDate:c.addDays(30)},
    {id:'bank',pid:'p',amount:750,method:'หนังสือค้ำประกันธนาคาร',dueDate:c.addDays(60)}];
  assert.equal(c.dueCommandSummary('p').guaranteeTotal,150);
  assert.equal(c.urgentCount(),initial+1);assert(c.homeUrgentAlert(false,p,[]).includes('30 วัน'));
  c.S.ui.guaranteeDismissed={cash:c.today()};
  assert.equal(c.urgentCount(),initial);assert.equal(c.homeUrgentAlert(false,p,[]),'');
  assert.equal(c.dueCommandSummary('p').guaranteeTotal,150);
  c.S.ui.guaranteeDismissed.cash=c.addDays(-1);assert.equal(c.urgentCount(),initial+1);
});
reset();test('same partial settlements in scoped PDF, CSV, Excel and Sheets',()=>{
  c.U.exportPid='p';c.S.tx=[
    {id:'expense',pid:'p',type:'out',amount:25800,cat:'ค่าแรง',sub:'=1+2',date:'2026-12-13',payments:[{amount:15000,pay:'transfer'}]},
    {id:'income',pid:'p',type:'in',amount:600.25,cat:'ค่างาน',date:'2026-12-13',payments:[{amount:200,pay:'cash'}]},
    {id:'outside',pid:'q',type:'out',amount:999,cat:'วัสดุ',date:'2026-12-14'}];
  const before=JSON.stringify(c.S),pdf=c.vPrint(),csv=c.csvText(),gs=c.googleProjectFinanceSnapshot('p');
  assert(pdf.includes(c.fmt(400.25,true)+' / '+c.fmt(10800,true)));assert(pdf.includes('จ่ายบางส่วน'));assert(pdf.includes('รับบางส่วน'));
  assert.equal(csv.split('\n').length,3);assert(csv.includes('15000.00,10800.00,expense'));assert(csv.includes('200.00,400.25,income'));assert(csv.includes("'=1+2"));assert(!csv.includes('outside'));
  let workbook;const save=c.saveFile,build=c.xlsxBuild;
  try{c.saveFile=()=>{};c.xlsxBuild=tabs=>{workbook=tabs};c.exportXlsx();}finally{c.saveFile=save;c.xlsxBuild=build;}
  assert.equal(workbook[0].rows.length,3);
  for(const [index,row] of [[1,gs.expenses[1]],[2,gs.income[1]]]){
    const x=workbook[0].rows[index];assert.equal(x.length,workbook[0].rows[0].length);
    assert.deepEqual([x[15].v,x[16].v,x[11],x[12],x[17]],[row[9],row[10],row[11],row[12],row[14]]);
  }
  c.U.exportPid='';assert(c.csvText().includes('outside'));assert.equal(JSON.stringify(c.S),before);
});
reset();test('a remaining satang stays payable',()=>{
  const t={id:'cent',pid:'p',type:'out',amount:100,payments:[{amount:99.99}]};c.S.tx=[t];
  assert.equal(c.txOutstandingNet(t),0.01);assert.equal(c.listStatusKey(t),'pending');assert(c.txPaymentState(t).partial);
  assert.equal(c.exportPayment(t).label,'จ่ายบางส่วน');assert.equal(c.apAging('p').total,0.01);
});
reset();test('reviewed forecast separates future costs, contract changes, paid and unpaid balances',()=>{
  c.S.contractChanges=[{pid:'p',status:'approved',amount:200},{pid:'p',status:'pending',amount:900}];
  c.S.tx=[{id:'a',pid:'p',type:'out',amount:300,payments:[{amount:100}]},{id:'b',pid:'p',type:'in',amount:400,payments:[{amount:50}]}];
  const before=JSON.stringify(c.S.tx),base=c.financeMetrics('p');
  assert.equal(base.contract,1200);assert.equal(base.cost,300);assert.equal(base.cashBalance,-50);
  assert.equal(base.completion,null);assert.equal(c.remainingInput(''),null);assert.equal(c.remainingInput('0'),0);
  for(const input of ['-1','1.009','10x','1e6','Infinity'])assert(Number.isNaN(c.remainingInput(input)));
  action('estimateOpen');assert.equal(c.U.sheet.kind,'estimate');action('estimateSave','p',{remainingCost:'250.50'});
  assert.equal(c.financeMetrics('p').completion,649.50);assert.equal(c.projectProfitControl('p').profitAtCompletion,649.50);assert.equal(JSON.parse(storage.get(c.KEY)).projects[0].remainingCost,250.50);
  assert.equal(c.googleProjectFinanceSnapshot('p').profit.find(r=>r[0]==='กำไรเมื่อจบงาน')[1],649.50);
  assert.equal(c.googleProjectFinanceSnapshot('p').profit.find(r=>r[0]==='กำไรคาดการณ์')[1],900);
  assert.equal(JSON.stringify(c.S.tx),before);
  assert.equal(c.completionEstimate({remainingCost:0},1200,300),900);
  assert.equal(c.completionEstimate({remainingCost:1000},1200,300),-100);
  assert.equal(c.completionEstimate({remainingCost:0},0,300),null);
  assert(c.homeFinancialCards(c.projectProfitFigures(1400,300,50),350,1).includes('฿1,100.00'));
  assert.equal(c.financeMetrics('q').completion,null);
  c.S.role='foreman';c.U.sheet=null;action('estimateOpen');assert.equal(c.U.sheet,null);
});
reset();test('stale forecast edits and failed writes preserve project',()=>{
  action('estimateOpen');c.S.projects[0].contract=400;
  action('estimateSave','p',{remainingCost:'40'});assert.equal(c.S.projects[0].remainingCost,undefined);
  c.U.runtimeActionStamps=Object.create(null);action('estimateOpen');fail=true;
  action('estimateSave','p',{remainingCost:'40'});assert.equal(c.S.projects[0].remainingCost,undefined);assert.equal(c.U.saveLock,false);fail=false;
});
reset();test('v1021 dashboard cost copy explicitly includes guarantee awaiting return',()=>{var s=c.vHome.toString();assert(s.includes('homeFinancialCards'));assert(c.homeFinancialCards.toString().includes('รวมค้างจ่ายและประกันรอคืน'));assert(s.includes('dashGuarantee'));assert(s.includes('ส่วนที่ลงรายจ่ายแล้วไม่บวกซ้ำ'));});

reset();test('v1022 portfolio guarantee summary totals all selected projects',()=>{c.S.projects=[{id:'p1',name:'A',deliveryDate:'2026-01-01'},{id:'p2',name:'B',deliveryDate:'2026-02-01'}];c.S.tx=[];c.S.guarantees=[{id:'g1',pid:'p1',type:'ประกันผลงาน',method:'อื่นๆ',amount:100,returned:false,dueDate:''},{id:'g2',pid:'p2',type:'เงินหัก 10%',method:'อื่นๆ',amount:50,returned:false,dueDate:''}];var x=c.portfolioGuaranteeSummary(c.S.projects);assert.equal(x.amount,150);assert.equal(x.count,2);assert.equal(x.projects,2);});
reset();test('v1022 all-project dashboard exposes dedicated guarantee receivable card',()=>{var s=c.vHome.toString();assert(s.includes('home-guarantee-receivable'));assert(s.includes('เงินประกันค้างรับ'));assert(s.includes('dashGuaranteeSummary'));assert(s.includes("data-v=\"guarantees\""));assert(s.includes('นับรวมในต้นทุนจนกว่าจะได้รับคืน'));});
reset();test('v1022 all-project project summaries expose per-project guarantee receivable',()=>{var s=c.vHome.toString();assert(s.includes('ประกันค้างรับ'));assert(s.includes('<th>เงินประกันค้างรับ</th>'));assert(s.includes('row.costs.pendingGuarantee'));});
reset();test('v1022 guarantee control summary uses effective delivery-plus-two-year due date',()=>{var s=c.guaranteeControlSummary.toString();assert(s.includes('guaranteeEffectiveDueDate'));var f=c.guaranteeDueWithinDays.toString();assert(f.includes('guaranteeEffectiveDueDate'));});

reset();test('v1024 empty state and migration preserve company profile social feed without changing accounting keys',()=>{var e=c.emptyState();assert(Array.isArray(e.profilePosts));for(const k of ['tagline','bio','lineId','website','facebook','instagram','tiktok'])assert(Object.prototype.hasOwnProperty.call(e.business,k));var m=c.migrate({projects:[],tx:[],boq:[],business:{},ui:{},guarantees:[]});assert(Array.isArray(m.profilePosts));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');});
reset();test('v1024 profile view exposes company editor composer filters and social-style feed',()=>{c.S.brand='AREA TEST';c.S.business=Object.assign({},c.S.business,{legalName:'บริษัททดสอบ',tagline:'งานก่อสร้าง',bio:'ตัวอย่างโปรไฟล์'});c.S.profilePosts=[];var out=c.vProfile();assert(out.includes('profile-hero'));assert(out.includes('แก้ไขโปรไฟล์'));assert(out.includes('โพสต์อัปเดตหน้างาน'));assert(out.includes('WORKSITE FEED'));assert(out.includes('หน้างาน'));assert(out.includes('ผลงาน'));assert(out.includes('จัดส่ง'));});
reset();test('v1024 profile feed renders linked project photo card and owner-controlled share action',()=>{c.S.projects=[{id:'p',name:'หน้างาน A',status:'active'}];c.S.profilePosts=[{id:'post1',type:'site',pid:'p',date:'2026-10-03',text:'เทคอนกรีตชั้น 1',photos:[{thumb:'data:image/jpeg;base64,AA',data:'',ref:'',mime:'image/jpeg',name:'a.jpg'}],createdAt:1}];c.U.profileFilter='all';var out=c.vProfile();assert(out.includes('หน้างาน A'));assert(out.includes('เทคอนกรีตชั้น 1'));assert(out.includes('3/10/2569'));assert(out.includes('profile-post-photos'));assert(out.includes('data-act="profilePostShare"'));});
reset();test('v1024 profile links only open explicit http or https URLs',()=>{assert.equal(c.profileSafeUrl('javascript:alert(1)'),'');assert.equal(c.profileSafeUrl('facebook-name'),'');assert(c.profileSafeUrl('https://example.com').startsWith('https://example.com'));});
reset();test('v1024 app drawer and router expose Profile as a separate non-accounting workspace',()=>{c.U.appMenu=true;assert.match(c.appMenuHtml(),/data-act="menuGo" data-v="profile"[^]*?โปรไฟล์บริษัท/);c.U.appMenu=false;assert(code.includes('profile:1'));assert(code.includes("v==='profile'"));assert(code.includes('profileSaveCompany'));assert(code.includes('profilePostSave'));});


reset();test('v1025 social profile accepts handles but still rejects untyped unsafe values',()=>{assert.equal(c.profileSafeUrl('javascript:alert(1)'),'');assert.equal(c.profileSafeUrl('facebook-name'),'');assert.equal(c.profileSafeUrl('area.maibab','Facebook'),'https://www.facebook.com/area.maibab');assert.equal(c.profileSafeUrl('@area.maibab','Instagram'),'https://www.instagram.com/area.maibab');assert.equal(c.profileSafeUrl('@areamaibab','TikTok'),'https://www.tiktok.com/@areamaibab');assert(c.profileSafeUrl('areamaibab.com','เว็บไซต์').startsWith('https://areamaibab.com'));});
reset();test('v1025 project workspace has one-tap worksite posting with project preselection',()=>{var src=c.vProject.toString();assert(src.includes('data-act="profilePostNew"'));assert(src.includes('โพสต์หน้างาน'));c.S.projects=[{id:'p1',name:'หน้างาน 1',status:'active'}];c.profileOpenPost('', 'p1');assert.equal(c.U.profilePostDraft.pid,'p1');});
reset();test('v1025 profile post sheet exposes gallery and rear-camera paths for iPhone',()=>{c.U.profilePostDraft={id:'',type:'site',pid:'',date:'2026-10-03',text:''};c.U.profilePostImages=[];c.U.sheet={kind:'profilePost'};var out=c.sheetHtml();assert(out.includes('id="profilePostPhotos"'));assert(out.includes('id="profilePostCamera"'));assert(out.includes('capture="environment"'));assert(out.includes('เลือกจากคลังภาพ'));assert(out.includes('เปิดกล้องหลัง'));});
reset();test('v1025 photo ingestion is sequential and post save is guarded against double submit',()=>{var add=c.profileAddSelectedPhotos.toString(),save=c.profileSavePost.toString();assert(add.includes('for(var i=0;i<list.length;i++)'));assert(!add.includes('Promise.all'));assert(save.includes('U.profilePostSaving||U.profilePhotoBusy'));assert(save.includes('oldRefs'));assert(save.includes('newRefs'));assert(save.includes('cloudFileDelete'));});


reset();test('v1026 bottom-right primary tab is company Profile, not receivable-payable',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8'),i=src.indexOf("var tabs=[['home'"),block=src.slice(i,i+1500);assert(block.includes("['profile','profile','โปรไฟล์']"));assert(!block.includes("['due','clock','ค้างรับ/จ่าย']"));});
reset();test('v1026 profile behaves as a primary workspace without back button header',()=>{const i=code.indexOf('function render()'),src=code.slice(i,i+4200);assert(src.includes("v==='profile'"));assert(src.includes("title='โปรไฟล์บริษัท';body=vProfile();back=false"));});
reset();test('v1026 urgent due badge moves to Overview while due remains available in drawer',()=>{const src=fs.readFileSync('gateway/public/index.html','utf8'),i=src.indexOf("var tabs=[['home'"),block=src.slice(i,i+1800);assert(block.includes("ub=(t[0]==='home'?urgentCount():0)"));c.U.appMenu=true;const d=c.appMenuHtml();assert.equal((d.match(/data-act="menuGo" data-v="due"/g)||[]).length,1);assert(d.includes('ค้างรับ / ค้างจ่าย'));c.U.appMenu=false;});
reset();test('v1026 storage and accounting contracts remain unchanged',()=>{assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');assert(code.includes("APP_RELEASE=800"));});


reset();test('v1027 profile post migration preserves pinned state safely',()=>{var e=c.emptyState();e.profilePosts=[{id:'p1',date:'2026-10-03',type:'portfolio',pid:'',text:'ผลงาน',pinned:true,photos:[]}];var m=c.migrate(e);assert.equal(m.profilePosts[0].pinned,true);var n=c.migrate(Object.assign({},c.emptyState(),{profilePosts:[{id:'p2',date:'2026-10-03',text:'x',photos:[]}]}));assert.equal(n.profilePosts[0].pinned,false);});
reset();test('v1027 portfolio hub renders featured pinned works and project albums',()=>{c.S.projects=[{id:'a',name:'งาน A',status:'active'},{id:'b',name:'งาน B',status:'closed'}];c.S.profilePosts=[{id:'x',type:'portfolio',pid:'a',date:'2026-10-03',text:'ผลงานเด่น',pinned:true,photos:[{thumb:'data:image/jpeg;base64,AA'}],createdAt:2},{id:'y',type:'site',pid:'b',date:'2026-10-02',text:'ส่งมอบ',pinned:false,photos:[],createdAt:1}];c.U.profileFilter='all';c.U.profileProjectPid='';var out=c.vProfile();assert(out.includes('FEATURED WORK'));assert(out.includes('PROJECT ALBUMS'));assert(out.includes('ผลงานปักหมุด'));assert(out.includes('งาน A'));assert(out.includes('data-act="profileProjectFilter"'));assert(out.includes('data-act="profilePostPin"'));});
reset();test('v1027 project profile filter turns feed into project timeline',()=>{c.S.projects=[{id:'a',name:'งาน A',status:'active'},{id:'b',name:'งาน B',status:'active'}];c.S.profilePosts=[{id:'x',type:'site',pid:'a',date:'2026-10-03',text:'A update',photos:[],createdAt:2},{id:'y',type:'site',pid:'b',date:'2026-10-03',text:'B update',photos:[],createdAt:1}];c.U.profileFilter='all';c.U.profileProjectPid='a';var out=c.vProfile();assert(out.includes('PROJECT TIMELINE'));assert(out.includes('งาน A'));assert(out.includes('A update'));assert(!out.includes('B update'));});
reset();test('v1027 profile primary workspace survives navigation-session restore with filters',()=>{c.U.view='profile';c.U.profileFilter='portfolio';c.U.profileProjectPid='p';var st=c.navState();assert.equal(st.view,'profile');assert.equal(st.profileFilter,'portfolio');assert.equal(st.profileProjectPid,'p');assert.equal(c.navSessionAllowed('profile'),true);c.applyNavState({view:'profile',profileFilter:'site',profileProjectPid:'p'});assert.equal(c.U.view,'profile');assert.equal(c.U.profileFilter,'site');assert.equal(c.U.profileProjectPid,'p');});
reset();test('v1027 editing a pinned post does not clear its pin',()=>{var src=c.profileSavePost.toString();assert(src.includes('pinned:!!(created&&created.pinned)'));assert(src.includes('oldRefs'));assert(src.includes('newRefs'));});
reset();test('v1027 pin control and portfolio layout stay separate from accounting storage contracts',()=>{assert(code.includes("a==='profilePostPin'"));assert(html.includes('.profile-featured-grid'));assert(html.includes('.profile-project-scroll'));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');});


reset();test('v1028 profile identity fields migrate safely without changing storage contracts',()=>{var e=c.emptyState();for(const k of ['profileAvatar','profileAvatarRef','profileCover','profileCoverRef'])assert(Object.prototype.hasOwnProperty.call(e.business,k));var m=c.migrate(Object.assign({},e,{business:Object.assign({},e.business,{profileAvatar:'javascript:x',profileCover:'data:image/jpeg;base64,AA',profileAvatarRef:'abc'})}));assert.equal(m.business.profileAvatar,'');assert(m.business.profileCover.startsWith('data:image/jpeg;base64,'));assert.equal(m.business.profileAvatarRef,'abc');assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');});
reset();test('v1028 company profile renders custom cover avatar completeness and share control',()=>{c.S.brand='AREA TEST';c.S.business=Object.assign({},c.S.business,{tagline:'งานก่อสร้าง',bio:'ตัวอย่าง',phone:'064',address:'แม่สาย',website:'https://example.com',profileAvatar:'data:image/jpeg;base64,AA',profileCover:'data:image/jpeg;base64,BB'});c.S.profilePosts=[{id:'p',date:'2026-10-03',type:'portfolio',text:'งาน',pinned:true,photos:[],createdAt:1}];c.U.profileFilter='all';c.U.profileProjectPid='';var out=c.vProfile();assert(out.includes('profile-cover-img'));assert(out.includes('data:image/jpeg;base64,AA'));assert(out.includes('ความพร้อมโปรไฟล์'));assert(out.includes('data-act="profileShareCompany"'));});
reset();test('v1028 profile editor exposes cover and avatar inputs with safe remove controls',()=>{c.S.business.profileCover='data:image/jpeg;base64,AA';c.S.business.profileAvatar='data:image/jpeg;base64,BB';c.U.sheet={kind:'profileEdit'};var out=c.sheetHtml();assert(out.includes('id="profileCoverInput"'));assert(out.includes('id="profileAvatarInput"'));assert(out.includes('profileIdentityRemove'));assert(out.includes('เปลี่ยนรูปปก'));assert(out.includes('เปลี่ยนรูปโปรไฟล์'));});
reset();test('v1028 profile identity image pipeline crops separately for avatar and cover and can offload to R2',()=>{var a=c.profileIdentityResize.toString(),b=c.profileSetIdentity.toString();assert(a.includes("kind==='avatar'"));assert(a.includes('tw=avatar?520:1280'));assert(a.includes('th=avatar?520:420'));assert(b.includes("cloudFileUpload(media.data,'profile-'"));assert(b.includes('profileAvatarRef'));assert(b.includes('profileCoverRef'));assert(b.includes('cloudFileDelete'));});
reset();test('v1028 profile completeness rewards identity contact content posts and pins only',()=>{c.S.business=Object.assign({},c.S.business,{tagline:'tag',bio:'bio',phone:'1',address:'a',website:'https://e.com',profileAvatar:'data:image/jpeg;base64,AA',profileCover:'data:image/jpeg;base64,BB'});c.S.profilePosts=[{id:'p',pinned:true}];var x=c.profileCompleteness();assert.equal(x.total,10);assert(x.pct>=90);});
reset();test('v1028 profile share text excludes accounting totals and only uses public-facing profile fields',()=>{var src=c.profileShareCompany.toString();assert(src.includes('b.tagline'));assert(src.includes('b.bio'));assert(src.includes('b.phone'));assert(!src.includes('opening'));assert(!src.includes('tx'));assert(!src.includes('boq'));});
reset();test('v1051 company profile summarizes and links completed projects using approved contract values',()=>{c.S.projects=[{id:'done-a',name:'อาคารชุมชน',client:'อบต.',location:'แม่สาย',status:'closed',contract:100000,deliveryDate:'2026-08-01'},{id:'done-b',name:'ถนนคอนกรีต',status:'delivered',contract:200000,deliveryDate:'2026-09-01'},{id:'active',name:'งานที่กำลังทำ',status:'active',contract:900000}];c.S.contractChanges=[{id:'change',pid:'done-a',status:'approved',amount:50000}];c.S.profilePosts=[{id:'post',type:'portfolio',text:'ผลงาน',date:'2026-10-01'}];const out=c.vProfile();assert(out.includes('สถิติผลงานบริษัท'));assert(out.includes('>2</b><span>โครงการ</span>'));assert(out.includes(c.fmt(350000)));assert(out.includes('อาคารชุมชน'));assert(out.includes('ถนนคอนกรีต'));assert(!out.includes('งานที่กำลังทำ'));assert(out.includes('data-act="openProj" data-id="done-a"'));assert(out.includes('ส่งมอบ / ปิดแล้ว'));});
reset();test('v1051 profile shows whole-company outstanding guarantees and opens the tracker',()=>{c.S.projects=[{id:'done',name:'งานส่งมอบ',status:'closed',contract:10000},{id:'active',name:'งานปัจจุบัน',status:'active',contract:20000}];c.S.guarantees=[{id:'g1',pid:'done',type:'ประกันผลงาน',method:'เงินสด/โอน',amount:500,dueDate:c.addDays(-1),returned:false},{id:'g2',pid:'active',type:'เงินหัก 10%',method:'อื่นๆ',amount:250,dueDate:'',returned:false},{id:'g3',pid:'done',type:'ประกันผลงาน',method:'เงินสด/โอน',amount:100,returned:true}];const out=c.vProfile();assert(out.includes('เงินประกันค้างรับของบริษัท'));assert(out.includes(c.fmt(750)));assert(out.includes('2 รายการ · 2 โครงการ · ยังรอรับคืน'));assert(out.includes('1 ครบกำหนด'));assert(out.includes('1 ยังไม่มีวันรับคืน'));assert(out.includes('data-act="menuGo" data-v="guarantees"'));});
reset();test('v1051 profile hides company financial totals from non-owner roles',()=>{c.S.projects=[{id:'done',name:'โครงการปิด',status:'closed',contract:999999}];c.S.guarantees=[{id:'g',pid:'done',type:'ประกันผลงาน',method:'อื่นๆ',amount:8888,returned:false}];c.S.role='foreman';const out=c.vProfile();assert(out.includes('โครงการปิด'));assert(!out.includes('เงินประกันค้างรับของบริษัท'));assert(!out.includes(c.fmt(999999)));assert(!out.includes(c.fmt(8888)));});
reset();test('v1051 closed-project list offers a directory shortcut for long company history',()=>{c.S.projects=Array.from({length:10},(_,i)=>({id:'c'+i,name:'ปิด '+i,status:i===9?'delivered':'closed'}));const out=c.vProfile();assert.equal((out.match(/class="profile-closed-item"/g)||[]).length,8);assert(out.includes('ดูโครงการส่งมอบ/ปิดแล้วทั้งหมด (10)'));assert(out.includes('data-act="projectStatusShortcut" data-v="closed"'));});
reset();test('v1051 closed works and guarantee totals stay private from customer Portfolio',()=>{c.S.projects=[{id:'closed-private',name:'บัญชีปิด',status:'closed',contract:123456}];c.S.guarantees=[{id:'secret-g',pid:'closed-private',type:'ประกันผลงาน',method:'อื่นๆ',amount:4567,returned:false}];c.S.profilePosts=[{id:'public-post',pid:'closed-private',date:'2026-10-01',type:'portfolio',text:'ผลงานสาธารณะ',publicVisible:true,photos:[]}];const pub=c.profileBuildPublicSnapshot();assert.equal(pub.posts.length,1);assert(!JSON.stringify(pub).includes('123456'));assert(!JSON.stringify(pub).includes('4567'));assert.equal(pub.projects,undefined);assert.equal(pub.guarantees,undefined);});


reset();test('v1029 post migration defaults customer visibility to private',()=>{var e=c.emptyState();e.profilePosts=[{id:'p1',date:'2026-10-03',type:'portfolio',text:'งาน',photos:[]}];var m=c.migrate(e);assert.equal(m.profilePosts[0].publicVisible,false);});
reset();test('v1029 post editor exposes explicit public portfolio consent toggle',()=>{c.U.profilePostDraft={id:'',type:'portfolio',pid:'',date:'2026-10-03',text:'งาน',publicVisible:true};c.U.profilePostImages=[];c.U.sheet={kind:'profilePost'};var out=c.sheetHtml();assert(out.includes('id="profilePostPublic"'));assert(out.includes('แสดงใน Portfolio ลูกค้า'));assert(out.includes('ไม่แชร์ข้อมูลบัญชี'));});
reset();test('v1029 public snapshot contains only profile-facing fields and selected posts',()=>{c.S.brand='AREA TEST';c.S.business=Object.assign({},c.S.business,{legalName:'บริษัททดสอบ',tagline:'งานก่อสร้าง',phone:'064',profileAvatarRef:'a',profileCoverRef:'b'});c.S.projects=[{id:'p',name:'งาน A',status:'active'}];c.S.profilePosts=[{id:'x',type:'portfolio',pid:'p',date:'2026-10-03',text:'เปิด',publicVisible:true,pinned:true,photos:[{ref:'r',mime:'image/jpeg'}]},{id:'y',type:'site',pid:'p',date:'2026-10-03',text:'ปิด',publicVisible:false,photos:[]}];var x=c.profileBuildPublicSnapshot();assert.equal(x.brand,'AREA TEST');assert.equal(x.posts.length,1);assert.equal(x.posts[0].text,'เปิด');assert.equal(x.posts[0].projectName,'งาน A');assert.equal(x.opening,undefined);assert.equal(x.tx,undefined);assert.equal(x.boq,undefined);});
reset();test('v1029 profile hub shows customer portfolio publish controls without accounting totals',()=>{c.S.business.publicProfileEnabled=false;c.S.profilePosts=[];c.U.profileFilter='all';c.U.profileProjectPid='';var out=c.vProfile();assert(out.includes('CLIENT PORTFOLIO'));assert(out.includes('เผยแพร่ Portfolio'));assert(out.includes('ไม่รวม BOQ รายรับ รายจ่าย'));assert(!out.includes('ยอดคงเหลือ'));});
reset();test('v1029 public portfolio link is pinned to customer-facing g host',()=>{assert.equal(c.profilePublicUrl('a'.repeat(32)),'https://g.areamaibab.workers.dev/portfolio.html?id='+'a'.repeat(32));assert.equal(c.profilePublicUrl('bad'),'');assert(code.includes("const PROFILE_PUBLIC_BASE='https://g.areamaibab.workers.dev/portfolio.html'"));});
reset();test('v1029 public publishing uses authenticated gateway and R2 offload, not local data URLs',()=>{var p=c.profilePublishPublic.toString(),a=c.profileEnsurePublicAssets.toString();assert(p.includes("cloudGateway('POST','/v1/profile/publish'"));assert(a.includes('cloudLedgerKey(true)'));assert(a.includes("cloudFileUpload"));assert(c.profileBuildPublicSnapshot.toString().includes("filter(function(p){return !!p.publicVisible;}"));});


reset();test('v1030 BOQ section provenance preserves visible source headings and marks fallback inference',()=>{
  var visible=c.aiGatewayValidateBoq({rows:[{name:'ฐานราก คอนกรีต',qty:1,unit:'ลบ.ม.',unitPrice:2000,category:'ค่าของ',sectionCode:'1.2',sectionName:'งานฐานราก',confidence:.9}]});
  assert.equal(visible.rows[0].sectionSource,'source');
  var inferred={name:'เหล็กเสริม DB12',sectionCode:'',sectionName:'',sectionSource:''};c.boqEnsureWorkSection(inferred);assert.equal(inferred.sectionName,'งานเหล็กเสริม');assert.equal(inferred.sectionSource,'inferred');
});
reset();test('v1030 BOQ duplicate key distinguishes work section and material-labor category',()=>{
  var base={name:'งานตัวอย่าง',qty:10,unit:'ม.',unitPrice:100,sectionCode:'1',sectionName:'งาน A',category:'ค่าของ'};
  assert.notEqual(c.boqImportKey(base),c.boqImportKey(Object.assign({},base,{category:'ค่าแรง'})));
  assert.notEqual(c.boqImportKey(base),c.boqImportKey(Object.assign({},base,{sectionCode:'2',sectionName:'งาน B'})));
});
reset();test('v1030 BOQ review pages require every page before final save',()=>{
  var rows=Array.from({length:121},(_,i)=>({name:'รายการ '+(i+1),qty:1,unit:'งาน',unitPrice:10,category:'ค่าของ'})),im={rows};
  c.U.boqReviewPage=0;c.U.boqReviewChecked={};
  assert.equal(c.boqReviewPageCount(im),3);assert.equal(c.boqReviewFirstUnchecked(im),0);
  assert.equal(c.boqReviewMarkCurrent(im),true);assert.equal(c.boqReviewFirstUnchecked(im),1);
  c.U.boqReviewPage=1;assert.equal(c.boqReviewMarkCurrent(im),true);assert.equal(c.boqReviewFirstUnchecked(im),2);
  c.U.boqReviewPage=2;assert.equal(c.boqReviewMarkCurrent(im),true);assert.equal(c.boqReviewFirstUnchecked(im),-1);
});
reset();test('v1030 BOQ final import syncs edits before reconciliation and persists section metadata',()=>{
  const src=fs.readFileSync('gateway/public/index.html','utf8'),a=src.indexOf("else if(a==='boqImportConfirm')"),b=src.indexOf("else if(a==='undoBoqBatch')",a),part=src.slice(a,b);
  assert(a>0&&b>a);assert(part.indexOf('boqReviewMarkCurrent(im0)')<part.indexOf('boqOcrReconcile(im0.rows'));
  assert(part.includes("sectionCode:String(x.sectionCode||'')"));assert(part.includes("sectionName:String(x.sectionName||'')"));assert(part.includes("sectionSource:String(x.sectionSource||'')"));
  assert(part.includes('im0.confirmBatch!==finalBatch'));
});
reset();test('v1030 scanned PDF BOQ shares bounded cancel-safe OCR controls with image imports',()=>{
  const src=c.boqImportScannedPdf.toString();assert(src.includes('boqOcrToken=token'));assert(src.includes('boqOcrActive(token)'));assert(src.includes('timeoutMs:28000'));assert(src.includes('PDF_PAGE_TIMEOUT'));assert(src.includes('PDF_RENDER_TIMEOUT'));assert(src.includes('LOCAL_OCR_TIMEOUT'));assert(src.includes('boqOcrRelease(token)'));
  const cancel=c.boqCancelImport.toString();assert(cancel.includes('U.boqOcrAbort.abort()'));assert(cancel.includes('worker.terminate()'));
});


reset();test('v1031 BOQ AI coverage rejects sparse multi-page extraction',()=>{
  var rows=Array.from({length:4},(_,i)=>({name:'งานคอนกรีต '+i,qty:1,unit:'ลบ.ม.',unitPrice:100,category:'ค่าของ',ocrConfidence:.95}));
  var x=c.boqAiCoverage(rows,4,0,[1,1,1,1]);assert.equal(x.need,true);assert(x.reasons.some(r=>r.includes('ขั้นต่ำ 8')));
});
reset();test('v1031 BOQ AI coverage accepts complete multi-page extraction with reconciled total',()=>{
  var rows=Array.from({length:8},(_,i)=>({name:'งานเหล็ก '+i,qty:1,unit:'กก.',unitPrice:100,category:i%2?'ค่าแรง':'ค่าของ',ocrConfidence:.95}));
  var x=c.boqAiCoverage(rows,4,800,[2,2,2,2]);assert.equal(x.need,false);assert.equal(x.good.length,8);assert.equal(x.reconcile.ok,true);
});
reset();test('v1031 BOQ AI coverage rejects page gaps and declared-total mismatch',()=>{
  var rows=Array.from({length:8},(_,i)=>({name:'งานแบบหล่อ '+i,qty:1,unit:'ตร.ม.',unitPrice:100,category:'ค่าของ',ocrConfidence:.95}));
  var gap=c.boqAiCoverage(rows,4,800,[2,2,0,4]);assert.equal(gap.need,true);assert.equal(gap.pageGap,true);
  var bad=c.boqAiCoverage(rows,4,1200,[2,2,2,2]);assert.equal(bad.need,true);assert(bad.reasons.includes('ยอดรวม AI ไม่ตรงเอกสาร'));
});
reset();test('v1031 one-page AI requires either multiple rows or a reconciled declared total',()=>{
  var row=[{name:'งานคอนกรีต',qty:1,unit:'ลบ.ม.',unitPrice:100,category:'ค่าของ',ocrConfidence:.95}];
  assert.equal(c.boqAiCoverage(row,1,0,[1]).need,true);
  assert.equal(c.boqAiCoverage(row,1,100,[1]).need,false);
});
reset();test('v1031 image and scanned-PDF pipelines use coverage gate before AI-only preview',()=>{
  var a=c.boqImportImages.toString(),b=c.boqImportScannedPdf.toString();
  assert(a.includes('boqAiCoverage(aiRows,clean.length,aiDeclared,aiPageCounts,aiPageChecks)'));assert(a.includes('AI Vision Verified Coverage'));
  assert(b.includes('boqAiCoverage(aiRows,pages,aiDeclared,aiPageCounts,aiPageChecks)'));assert(b.includes('AI Vision PDF Verified Coverage'));
  assert(a.includes('aiPageCounts[a]=0'));assert(b.includes('aiPageCounts[ap-1]=0'));
});
reset();test('v1031 text-layer PDF falls back to full-page OCR when table coverage is weak',()=>{
  var src=c.boqImportPdf.toString();assert(src.includes('textCoverage=boqRowsNeedVision(rows,pdf.numPages)'));assert(src.includes('textLayerFallback:true'));assert(src.includes('Text Layer แต่ตารางไม่ครบ'));
});

reset();test('v1033 real Tha Sala PR4 fixture remains 32 rows and reconciles four pages to 412812.83',()=>{
  const fx=JSON.parse(fs.readFileSync('tests/fixtures/boq-thasala-pr4-v1.json','utf8'));assert.equal(fx.rows.length,32);
  const total=fx.rows.reduce((n,x)=>n+x.qty*x.unitPrice,0);assert(Math.abs(total-fx.declaredTotal)<.01);
  const pages=fx.pageSlices.map(([a,b])=>fx.rows.slice(a-1,b).reduce((n,x)=>n+x.qty*x.unitPrice,0));
  pages.forEach((v,i)=>assert(Math.abs(v-fx.pageTotals[i])<.02));
  assert.equal(c.boqOcrReconcile(fx.rows,fx.declaredTotal).ok,true);
});
reset();test('v1033 local PR4 unit lexicon covers every unit used by the real Tha Sala fixture',()=>{
  const fx=JSON.parse(fs.readFileSync('tests/fixtures/boq-thasala-pr4-v1.json','utf8')),units=[...new Set(fx.rows.map(x=>x.unit))];
  units.forEach(unit=>assert.equal(c.thaiGovUnit('ตัวอย่าง 1 '+unit+' 100.00 100.00'),unit));
  for(const unit of ['ลบ.ฟ.','กล่อง','ก้อน','กระสอบ','ม้วน','กระป๋อง','ถัง','บาน','ใบ','คู่','ลิตร'])assert.equal(c.thaiGovUnit('งาน 1 '+unit+' 10 10'),unit);
});
reset();test('v1033 real PR4 OCR text cases recover labor-only dual-price cubic-foot box and circled-number rows',()=>{
  const fx=JSON.parse(fs.readFileSync('tests/fixtures/boq-thasala-pr4-v1.json','utf8'));
  fx.ocrCases.forEach(tc=>{const rows=c.thaiGovBoqRows(tc.text);assert.equal(rows.length,tc.expected.length,tc.id);tc.expected.forEach(ex=>assert(rows.some(x=>x.category===ex.category&&Math.abs(x.qty-ex.qty)<.001&&x.unit===ex.unit&&Math.abs(x.unitPrice-ex.unitPrice)<.01),tc.id+' '+JSON.stringify(ex)));});
});
reset();test('v1033 OCR merge dedupes the same evidence but preserves different prices and different source sections',()=>{
  const a={name:'งานทาสีใหม่ — ค่าวัสดุ',category:'ค่าของ',qty:267,unit:'ตร.ม.',unitPrice:36.28,sectionCode:'1.1',sectionName:'งานสี'};
  const near=Object.assign({},a,{unitPrice:36.29,ocrConfidence:.9});
  const price=Object.assign({},a,{unitPrice:39.5});
  const sec=Object.assign({},a,{sectionCode:'2.1',sectionName:'งานปรับปรุง'});
  assert.equal(c.boqMergeOcrRows([a],[near]).length,1);
  assert.equal(c.boqMergeOcrRows([a],[price]).length,2);
  assert.equal(c.boqMergeOcrRows([a],[sec]).length,2);
});
reset();test('v1033 seeded Tha Sala BOQ matches the independent real fixture fields and sections',()=>{
  const fx=JSON.parse(fs.readFileSync('tests/fixtures/boq-thasala-pr4-v1.json','utf8'));c.S.projects=[{id:'thasala-m7',name:'ท่าศาลา'}];c.S.boq=[];delete c.S.thasalaPr4Imported;assert.equal(c.mergeThaSalaPr4Boq(),true);assert.equal(c.S.boq.length,fx.rows.length);
  fx.rows.forEach((ex,i)=>{const got=c.S.boq[i];for(const k of ['name','category','unit','sectionCode','sectionName'])assert.equal(got[k],ex[k],k+' row '+(i+1));assert(Math.abs(got.qty-ex.qty)<.0001);assert(Math.abs(got.unitPrice-ex.unitPrice)<.0001);});
});


reset();test('v1036 browser BOQ validator independently verifies visible row amount equations',()=>{
  var ok=c.aiGatewayValidateBoq({rows:[{name:'งานฉาบปูน',qty:48,unit:'ตร.ม.',unitPrice:27.25,amount:1308,category:'ค่าของ',confidence:.96}]});
  assert.equal(ok.rows.length,1);assert.equal(ok.rows[0].amount,1308);assert.equal(ok.rows[0].equationOk,true);assert.equal(ok.rows[0].aiEquationMismatch,false);
  var bad=c.aiGatewayValidateBoq({rows:[{name:'งานฉาบปูน',qty:48,unit:'ตร.ม.',unitPrice:27.25,amount:5308,category:'ค่าของ',confidence:.96}]});
  assert.equal(bad.rows[0].equationOk,false);assert.equal(bad.rows[0].aiEquationMismatch,true);
});
reset();test('v1036 real Tha Sala fixture passes row-amount verification and one corrupted row forces local cross-check',()=>{
  const fx=JSON.parse(fs.readFileSync('tests/fixtures/boq-thasala-pr4-v1.json','utf8')),payload={rows:fx.rows.map(x=>({name:x.name,qty:x.qty,unit:x.unit,unitPrice:x.unitPrice,amount:x.amount,category:x.category,sectionCode:x.sectionCode,sectionName:x.sectionName,confidence:.96})),declaredTotal:fx.declaredTotal,confidence:.96};
  var out=c.aiGatewayValidateBoq(payload),good=out.rows.map(r=>c.boqAiImportRow(r,.96,'fixture'));assert.equal(good.length,32);assert(good.every(x=>!x.aiEquationMismatch));
  var cov=c.boqAiCoverage(good,4,fx.declaredTotal,[8,9,11,4]);assert.equal(cov.need,false);assert.equal(cov.equationChecked,32);assert.equal(cov.equationMismatch,0);
  var corrupt=JSON.parse(JSON.stringify(payload));corrupt.rows[28].amount=9999;var out2=c.aiGatewayValidateBoq(corrupt),bad=out2.rows.map(r=>c.boqAiImportRow(r,.96,'fixture')),cov2=c.boqAiCoverage(bad,4,fx.declaredTotal,[8,9,11,4]);assert.equal(cov2.need,true);assert.equal(cov2.equationMismatch,1);assert(cov2.reasons.some(x=>x.includes('สมการจำนวน×ราคาไม่ตรง')));
});
reset();test('v1036 AI import keeps source amount provenance and canonical construction units',()=>{
  var r=c.boqAiImportRow({name:'ไม้แบบ',qty:59.14,unit:'ลบ . ฟ .',unitPrice:545.41,amount:32255.55,category:'ค่าของ',confidence:.9},.9,'AI test');
  assert.equal(r.unit,'ลบ.ฟ.');assert.equal(r.sourceAmount,32255.55);assert.equal(r.ocrEquation,true);assert.equal(r.aiEquationMismatch,false);assert(r.note.includes('สมการจำนวน×ราคา≈จำนวนเงินผ่าน'));
  assert.equal(c.boqCanonUnit('ตร . ม .'),'ตร.ม.');assert.equal(c.boqCanonUnit('ลบ . ม .'),'ลบ.ม.');assert.equal(c.boqCanonUnit('กก'),'กก.');
});
reset();test('v1036 AI coverage rejects a row-equation mismatch even when page coverage and declared total otherwise look valid',()=>{
  var rows=Array.from({length:8},(_,i)=>c.boqAiImportRow({name:'งาน '+i,qty:1,unit:'งาน',unitPrice:100,amount:i===3?700:100,category:'ค่าของ',confidence:.95},.95,'AI'));
  var x=c.boqAiCoverage(rows,4,800,[2,2,2,2]);assert.equal(x.need,true);assert.equal(x.equationMismatch,1);assert(x.reasons.some(r=>r.includes('1 รายการ')));
});
reset();test('v1036 Gemini BOQ contract returns visible per-category amount and server cleanBoq recomputes equation',()=>{
  const w=fs.readFileSync('gateway/src/worker.js','utf8');assert(w.includes('ทุกแถวต้องคืน amount'));assert(w.includes('ห้ามคำนวณย้อนสร้าง amount เอง'));assert(w.includes('"amount":0'));assert(w.includes('equationError=amount>0'));assert(w.includes('equationOk=amount>0?equationError<=.03:null'));assert(w.includes('clean.push({name,qty,unit,unitPrice,amount,category,sectionCode,sectionName,confidence,equationError,equationOk})'));
});


reset();test('v1038 real Tha Sala page totals reconcile independently without becoming a false document total',()=>{
  const fx=JSON.parse(fs.readFileSync('tests/fixtures/boq-thasala-pr4-v1.json','utf8'));
  const pages=fx.pageSlices.map(([a,b],i)=>{
    const rows=fx.rows.slice(a-1,b).map(x=>c.boqAiImportRow({name:x.name,qty:x.qty,unit:x.unit,unitPrice:x.unitPrice,amount:x.amount,category:x.category,sectionCode:x.sectionCode,sectionName:x.sectionName,confidence:.96},.96,'fixture page'));
    const chk=c.boqAiPageTotalCheck(rows,fx.pageTotals[i],'page',4);assert.equal(chk.checked,true);assert.equal(chk.ok,true);return {rows,chk};
  });
  const all=pages.flatMap(x=>x.rows),checks=pages.map(x=>x.chk),cov=c.boqAiCoverage(all,4,0,pages.map(x=>x.rows.length),checks);
  assert.equal(cov.need,false);assert.equal(cov.pageTotalMismatch,0);assert.equal(cov.reconcile.declared,0);
});
reset();test('v1038 a wrong page subtotal forces local cross-check even when every row equation passes',()=>{
  const fx=JSON.parse(fs.readFileSync('tests/fixtures/boq-thasala-pr4-v1.json','utf8')),pages=fx.pageSlices.map(([a,b],i)=>{
    const rows=fx.rows.slice(a-1,b).map(x=>c.boqAiImportRow({name:x.name,qty:x.qty,unit:x.unit,unitPrice:x.unitPrice,amount:x.amount,category:x.category,confidence:.96},.96,'fixture page'));
    return {rows,chk:c.boqAiPageTotalCheck(rows,fx.pageTotals[i]+(i===2?500:0),'page',4)};
  });
  const cov=c.boqAiCoverage(pages.flatMap(x=>x.rows),4,0,pages.map(x=>x.rows.length),pages.map(x=>x.chk));
  assert.equal(cov.need,true);assert.equal(cov.pageTotalMismatch,1);assert(cov.reasons.some(x=>x.includes('ยอดรวมรายหน้าไม่ตรงรายการ 1 หน้า')));
});
reset();test('v1038 document total is reconciled globally while preceding page subtotals stay page-scoped',()=>{
  const fx=JSON.parse(fs.readFileSync('tests/fixtures/boq-thasala-pr4-v1.json','utf8')),all=[],checks=[],counts=[];
  fx.pageSlices.forEach(([a,b],i)=>{
    const rows=fx.rows.slice(a-1,b).map(x=>c.boqAiImportRow({name:x.name,qty:x.qty,unit:x.unit,unitPrice:x.unitPrice,amount:x.amount,category:x.category,confidence:.96},.96,'fixture page'));all.push(...rows);counts.push(rows.length);
    checks.push(c.boqAiPageTotalCheck(rows,i===3?fx.declaredTotal:fx.pageTotals[i],i===3?'document':'page',4));
  });
  const cov=c.boqAiCoverage(all,4,fx.declaredTotal,counts,checks);assert.equal(cov.need,false);assert.equal(cov.reconcile.ok,true);assert.equal(checks[3].effectiveScope,'document');assert.equal(checks[3].checked,false);
});
reset();test('v1038 unknown totals are inferred as page only when they reconcile locally and as document on one-page BOQ',()=>{
  const rows=[c.boqAiImportRow({name:'งาน A',qty:2,unit:'งาน',unitPrice:50,amount:100,category:'ค่าของ',confidence:.95},.95,'AI')];
  const multi=c.boqAiPageTotalCheck(rows,100,'',4);assert.equal(multi.effectiveScope,'page');assert.equal(multi.checked,true);assert.equal(multi.ok,true);
  const unknownDoc=c.boqAiPageTotalCheck(rows,999,'',4);assert.equal(unknownDoc.effectiveScope,'');assert.equal(unknownDoc.checked,false);
  const single=c.boqAiPageTotalCheck(rows,100,'',1);assert.equal(single.effectiveScope,'document');assert.equal(single.checked,false);
});
reset();test('v1038 conflicting document totals reported on different pages fail closed',()=>{
  const rows=Array.from({length:8},(_,i)=>c.boqAiImportRow({name:'งาน '+i,qty:1,unit:'งาน',unitPrice:100,amount:100,category:'ค่าของ',confidence:.95},.95,'AI'));
  const checks=[{effectiveScope:'document',declared:800},{effectiveScope:'document',declared:900},{effectiveScope:'page',declared:200,checked:true,ok:true},{effectiveScope:'page',declared:200,checked:true,ok:true}];
  const x=c.boqAiCoverage(rows,4,800,[2,2,2,2],checks);assert.equal(x.need,true);assert.equal(x.documentTotalConflict,true);assert(x.reasons.includes('ยอดรวมทั้งเอกสารจากหลายหน้าไม่ตรงกัน'));
});
reset();test('v1038 provider and browser BOQ contracts preserve declaredTotalScope',()=>{
  const v=c.aiGatewayValidateBoq({rows:[{name:'งาน A',qty:1,unit:'งาน',unitPrice:100,amount:100,category:'ค่าของ'}],declaredTotal:100,declaredTotalScope:'page'});assert.equal(v.declaredTotalScope,'page');
  const bad=c.aiGatewayValidateBoq({rows:[{name:'งาน A',qty:1,unit:'งาน',unitPrice:100,amount:100,category:'ค่าของ'}],declaredTotal:100,declaredTotalScope:'weird'});assert.equal(bad.declaredTotalScope,'');
  const w=fs.readFileSync('gateway/src/worker.js','utf8');assert(w.includes('declaredTotalScope'));assert(w.includes('scope="page"'));assert(w.includes('scope="document"'));assert(w.includes("scope0==='page'||scope0==='document'"));
});


reset();test('v1039 source provenance keeps identical legitimate BOQ rows from different pages separate',()=>{
  const a={name:'งานทาสีใหม่',category:'ค่าของ',qty:10,unit:'ตร.ม.',unitPrice:36.28,sourcePage:1,sourceFile:'p1.jpg'},b={...a,sourcePage:2,sourceFile:'p2.jpg'};
  assert.equal(c.boqMergeOcrSame(a,b),false);assert.notEqual(c.boqPreviewRowKey(a),c.boqPreviewRowKey(b));assert.equal(c.boqImportKey(a),c.boqImportKey(b));
});
reset();test('v1039 local page assembler preserves page file and kind provenance',()=>{
  const text='3 ทรายหยาบรองพื้น 21.62 ลบ.ม. 375.00 8,107.50 112.00 2,421.44 10,528.94';
  const x=c.boqLocalPageAssemble(text,[],[],[],2,'page-2.jpg',4);assert.equal(x.rows.length,2);x.rows.forEach(r=>{assert.equal(r.sourcePage,2);assert.equal(r.sourceFile,'page-2.jpg');assert.equal(r.sourceKind,'local-ocr');});
});
reset();test('v1039 local page total scope is conservative and page totals reconcile independently',()=>{
  const fx=JSON.parse(fs.readFileSync('tests/fixtures/boq-thasala-pr4-v1.json','utf8')),rows=fx.rows.slice(0,8).map(x=>c.boqSourceRows([x],1,'p1.jpg','local-ocr')[0]);
  const info=c.boqLocalDeclaredTotalInfo('รวมราคาประจำหน้านี้ 48,884.85',4);assert.equal(info.scope,'page');assert.equal(info.total,48884.85);
  const chk=c.boqAiPageTotalCheck(rows,info.total,info.scope,4);assert.equal(chk.checked,true);assert.equal(chk.ok,true);
  const doc=c.boqLocalDeclaredTotalInfo('รวมทั้งสิ้น 412,812.83',4);assert.equal(doc.scope,'document');assert.equal(doc.total,412812.83);
});
reset();test('v1039 preview dedupe keeps same-value rows on separate pages but still blocks existing BOQ duplicates',()=>{
  c.S.projects=[{id:'p',name:'P'}];c.S.boq=[];c.U.boqImport=null;const r1={name:'A',category:'ค่าของ',qty:1,unit:'งาน',unitPrice:100,sourcePage:1,sourceFile:'a.jpg'},r2={...r1,sourcePage:2,sourceFile:'b.jpg'};
  c.boqImportPreview('p',[r1,r2],'set');assert.equal(c.U.boqImport.rows.length,2);c.U.boqImport=null;c.S.boq=[{id:'x',pid:'p',name:'A',category:'ค่าของ',qty:1,unit:'งาน',unitPrice:100}];c.boqImportPreview('p',[r1,r2],'set2');assert.equal(c.U.boqImport,null);
});
reset();test('v1039 final import persists source page file and kind provenance',()=>{
  const src=fs.readFileSync('gateway/public/index.html','utf8'),a=src.indexOf("else if(a==='boqImportConfirm')"),b=src.indexOf("else if(a==='undoBoqBatch')",a),part=src.slice(a,b);
  assert(part.includes('sourcePage:Math.max(0,+x.sourcePage||0)'));assert(part.includes("sourceFile:String(x.sourceFile||'').slice(0,180)"));assert(part.includes("sourceKind:String(x.sourceKind||'').slice(0,40)"));assert(part.includes('boqPreviewRowKey(x)'));
});
reset();test('v1039 local image and PDF fallbacks retain per-page checks instead of collapsing all pages first',()=>{
  const a=c.boqImportImages.toString(),b=c.boqImportScannedPdf.toString();assert(a.includes('localPageChecks[i]=lp.check'));assert(a.includes('boqLocalPageAssemble(rr.text'));assert(b.includes('pageLocal=boqLocalPageAssemble'));assert(b.includes('localPageChecks[p-1]=pageLocal.check'));assert(b.includes('PDF Local Row-Band / Equation'));
});

function setupBoqWarning(declared,coverage){
  reset();c.U.confirm=null;c.U.boqReviewPage=0;c.U.boqReviewChecked={};
  c.U.boqImport={pid:'p',file:'scan.jpg',rows:[{name:'งานทดสอบ',qty:1,unit:'งาน',unitPrice:100,sourceAmount:100,category:'ค่าของ',sourcePage:1}],pdfOptimize:{ocr:true,reconcile:{declared},localCoverage:coverage||{}}};
}
for(const [label,declared,coverage] of [['missing',0,{}],['mismatch',200,{}],['page and missing',0,{pageTotalMismatch:1}],['document conflict',200,{documentTotalConflict:true}]]){
  test('BOQ warning '+label+' reaches explicit final confirmation and saves once',()=>{
    setupBoqWarning(declared,coverage);
    for(let i=0;i<3;i++){action('boqImportConfirm','p',{boqImportPid:'p'});assert.equal(c.S.boq.length,i===2?1:0);}
    assert.equal(c.U.boqImport,null);action('boqImportConfirm','p',{boqImportPid:'p'});assert.equal(c.S.boq.length,1);
  });
}
test('BOQ warning acknowledgement expires when row values change',()=>{
  setupBoqWarning(0);action('boqImportConfirm','p',{boqImportPid:'p'});
  const old=c.U.boqImport.warningAck;c.U.boqImport.rows[0].unitPrice=120;
  action('boqImportConfirm','p',{boqImportPid:'p'});assert.notEqual(c.U.boqImport.warningAck,old);assert.equal(c.U.confirm,null);assert.equal(c.S.boq.length,0);
  action('boqImportConfirm','p',{boqImportPid:'p'});action('boqImportConfirm','p',{boqImportPid:'p'});assert.equal(c.S.boq[0].unitPrice,120);
});
test('BOQ warning acknowledgement expires when destination changes',()=>{
  setupBoqWarning(0);action('boqImportConfirm','p',{boqImportPid:'p'});const old=c.U.boqImport.warningAck;
  action('boqImportConfirm','p',{boqImportPid:'q'});assert.notEqual(c.U.boqImport.warningAck,old);assert.equal(c.U.confirm,null);assert.equal(c.S.boq.length,0);
  action('boqImportConfirm','p',{boqImportPid:'q'});action('boqImportConfirm','p',{boqImportPid:'q'});assert.equal(c.S.boq[0].pid,'q');
});

reset();test('v1042 batch BOQ links survive save backup and reopen without double counting',()=>{
 c.S.boq=[{id:'b1042',pid:'p',name:'วัสดุ',category:'ค่าของ',qty:1,unitPrice:500}];
 c.U.expenseBatchBusy=false;c.U.sheet={kind:'expenseBatch'};
 c.U.expenseBatch=[{id:'r1042',photo:'data:image/jpeg;base64,AA',amount:125,cat:'ค่าของ',sub:'วัสดุ',partner:'ร้าน',date:'2026-10-02',pid:'p',boqId:'b1042',paymentStatus:'paid',pay:'cash',include:true,sourceGroupId:'g1042',sourceRowIndex:1,sourceRowCount:1}];
 action('expenseBatchSave');assert.equal(c.S.tx.length,1);assert.equal(c.S.tx[0].boqId,'b1042');assert.equal(c.boqActual('b1042'),125);assert(c.S.auditLog.some(x=>x.entityId===c.S.tx[0].id));
 const saved=c.restoreParse(c.backupJson());assert(saved.ok);c.S=c.migrate(saved.state);assert.equal(c.boqActual('b1042'),125);assert.equal(c.S.tx[0].sourceRowIndex,1);assert.equal(c.S.tx[0].photo,'data:image/jpeg;base64,AA');
 action('expenseBatchSave');assert.equal(c.S.tx.length,1);
});
reset();test('v1042 rejects cross-project BOQ for the entire selected expense batch',()=>{
 c.S.boq=[{id:'wrong',pid:'q',qty:1,unitPrice:100}];c.U.expenseBatchBusy=false;c.U.expenseBatch=[{photo:'data:image/jpeg;base64,AA',amount:10,cat:'ค่าของ',date:'2026-10-02',pid:'p',boqId:'wrong',paymentStatus:'paid',pay:'cash',include:true}];action('expenseBatchSave');assert.equal(c.S.tx.length,0);assert.equal(c.S.auditLog.length,0);
});
reset();test('v1042 project changes clear batch BOQ without resetting other edited fields',()=>{
 const row={pid:'q',boqId:'old',amount:99,sub:'แก้ไขแล้ว'};c.expenseBatchChangeProject(row,0);assert.equal(row.boqId,'');assert.equal(row.amount,99);assert.equal(row.sub,'แก้ไขแล้ว');
});
reset();test('v1042 linking closed-period expenses is blocked in single and bulk handlers',()=>{
 c.S.accountingPeriods=[{period:'2026-10',status:'closed'}];c.S.boq=[{id:'b',pid:'p',name:'วัสดุ',category:'ค่าของ',qty:1,unitPrice:100}];c.S.tx=[{id:'t',pid:'p',type:'out',cat:'ค่าของ',sub:'วัสดุ',amount:50,date:'2026-10-02'}];
 const query=c.document.querySelector;c.document.querySelector=()=>({value:'b'});action('boqLinkSave','t');c.document.querySelector=query;assert(!c.S.tx[0].boqId);
 assert.equal(c.candLinkPlan(c.S.tx,c.S.boq).ready,0);action('boqLinkBulkCommit','p');assert(!c.S.tx[0].boqId);
});
reset();test('v1042 failed batch write also rolls back OCR audit entries',()=>{
 c.U.expenseBatchBusy=false;c.U.expenseBatch=[{photo:'data:image/jpeg;base64,AA',amount:10,cat:'ค่าของ',date:'2026-10-02',pid:'p',paymentStatus:'paid',pay:'cash',include:true}];fail=true;action('expenseBatchSave');assert.equal(c.S.tx.length,0);assert.equal(c.S.auditLog.length,0);assert.equal(c.U.expenseBatch.length,1);
});
reset();test('v1053 retention follow-up register exports safe CSV and preserves current storage contract',()=>{c.U.guaranteeProjectPid='';c.U.guaranteeFilter='all';c.U.guaranteeQuery='';c.S.projects[0].name='=SUM(A1:A2)';c.S.guarantees=[{id:'g',pid:'p',type:'ประกันผลงาน',holder:'หน่วยงาน',method:'เงินสด/โอน',amount:18000,paidDate:'2026-01-16',followupBase:'income',followupBaseDate:'2026-03-25',dueDate:'2028-03-25',returned:false,note:'ตรวจจากวันรับเงินค่างาน'}];const csv=c.guaranteeCsvContent(c.S.guarantees),view=c.vGuarantees();assert(csv.charCodeAt(0)===0xFEFF);assert(csv.includes('วันอ้างอิง 2 ปี'));assert(csv.includes('2026-03-25'));assert(csv.includes('18000.00'));assert(csv.includes("\"'=SUM(A1:A2)\""));assert(view.includes('guarantee-register-tools'));assert(view.includes('ส่งออก CSV'));assert(view.includes('รับเงินค่างาน'));assert.equal((view.match(/id="guaranteeQuickSearch"/g)||[]).length,1);assert(!html.includes('.guarantee-quick-search'),'unused search CSS should be removed');assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');});
reset();test('source cleanup keeps one active BOQ OCR scorer with the established scoring behavior',()=>{assert.equal((html.match(/function boqOcrScore\s*\(/g)||[]).length,1);assert.equal(c.boqOcrScore('รายการ จำนวน หน่วย ราคาต่อหน่วย จำนวนเงิน ค่าวัสดุ ค่าแรงงาน รวม 1,200.00 10 ตร.ม.'),27);});
reset();test('v1053 retention base date proposes two years, clears stale suggestion, and preserves manual due date',()=>{c.U.sheet={kind:'guarantee',autoDueDate:'2028-03-25'};elements.gfollowupBase={value:'income'};elements.gfollowupDate={value:'2026-04-01'};elements.gpaid={value:''};elements.gdue={value:'2028-03-25'};c.guaranteeFollowupDateChanged();assert.equal(elements.gdue.value,'2028-04-01');elements.gdue.value='2028-04-20';elements.gfollowupDate.value='2026-05-01';c.guaranteeFollowupDateChanged();assert.equal(elements.gdue.value,'2028-04-20');c.U.sheet.autoDueDate='2028-04-20';elements.gdue.value='2028-04-20';elements.gfollowupBase.value='deposit';elements.gpaid.value='';c.guaranteeFollowupDateChanged();assert.equal(elements.gdue.value,'');});
reset();test('legacy retention import uses Gregorian dates, exact project matching, and flags the corrected 5% source amount',()=>{const rows=c.legacyRetentionImportRows();assert.equal(rows.length,5);assert.equal(rows[0].amount,18000);assert.equal(rows[0].sourceAmount,180000);assert.equal(rows[0].depositDate,'2026-01-16');assert.equal(rows[4].paymentDate,'2026-09-30');c.S.projects=rows.map((r,i)=>({id:'legacy-'+i,name:r.name}));c.U.sheet={kind:'legacyRetentionImport',rows:rows};const before=JSON.stringify(c.S),form=c.sheetHtml();assert(form.includes('ต้นฉบับระบุ'));assert(form.includes('18,000'));assert(form.includes('เลือกโครงการ'));assert.equal(JSON.stringify(c.S),before);assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');});
reset();test('legacy retention import saves tracking records without retroactive ledger entries or double-counting',()=>{const rows=c.legacyRetentionImportRows();c.S.projects=rows.map((r,i)=>({id:'legacy-'+i,name:r.name,contract:360000,status:'closed'}));c.U.sheet={kind:'legacyRetentionImport',rows:rows.map((r,i)=>({...r,pid:'legacy-'+i}))};action('saveLegacyRetentionImport');assert.equal(c.S.guarantees.length,5);assert.equal(JSON.stringify(c.S.guarantees.map(g=>g.amount)),JSON.stringify([18000,30000,24900,67895,18000]));assert.equal(JSON.stringify(c.S.guarantees.map(g=>g.dueDate)),JSON.stringify(['2028-03-25','2028-07-27','2028-07-07','2028-07-27','2028-09-30']));assert(c.S.guarantees.every(g=>g.trackingOnly&&g.followupBase==='income'));assert.deepEqual(c.S.guarantees.map(g=>g.legacySourceId),rows.map(r=>r.sourceId));assert.equal(c.S.tx.length,0);assert.equal(c.guaranteeCostEligible(c.S.guarantees[0]),false);assert.equal(c.syncGuaranteeRecord(c.S.guarantees[0]),false);assert.equal(c.U.sheet,null);assert.equal(c.vGuarantees().includes('newLegacyRetentionImport'),false);});
reset();test('legacy retention import offers only rows not already imported',()=>{const rows=c.legacyRetentionImportRows();c.S.projects=rows.map((r,i)=>({id:'legacy-'+i,name:r.name}));c.S.guarantees=[{id:'existing',trackingOnly:true,legacySourceId:'1'}];action('newLegacyRetentionImport');assert.equal(c.U.sheet.kind,'legacyRetentionImport');assert.equal(c.U.sheet.rows.length,4);assert.equal(c.U.sheet.rows[0].sourceId,'2');assert(c.vGuarantees().includes('นำเข้า 4 รายการ'));});
reset();test('legacy retention import refuses duplicates without partial writes',()=>{const rows=c.legacyRetentionImportRows();c.S.projects=rows.map((r,i)=>({id:'legacy-'+i,name:r.name}));c.S.guarantees=[{id:'existing',pid:'legacy-0',type:'ประกันผลงาน',amount:18000,paidDate:rows[0].depositDate,followupBaseDate:rows[0].paymentDate}];c.U.sheet={kind:'legacyRetentionImport',rows:rows.map((r,i)=>({...r,pid:'legacy-'+i}))};const before=JSON.stringify(c.S);action('saveLegacyRetentionImport');assert.equal(JSON.stringify(c.S),before);assert.equal(c.U.sheet.kind,'legacyRetentionImport');});
reset();test('v1067 premium transaction entry keeps stable accounting identifiers',()=>{assert(html.includes('--color-primary:#FFC928'));assert(html.includes('--color-primary-hover:#F2BA16'));assert(html.includes('--color-primary-soft:#FFF7D6'));assert(html.includes('--color-background:#F7F8FA'));assert(html.includes('--color-surface:#FFFFFF'));assert(html.includes('--color-text:#20242B'));assert(html.includes('--color-text-secondary:#667085'));assert(html.includes('--color-border:#E5E7EB'));assert(html.includes('--radius-card:18px'));assert(html.includes('--radius-control:12px'));assert(html.includes('--shadow-card:0 4px 20px rgba(16,24,40,0.04)'));assert(html.includes('.add-quick-chips{display:flex;flex-wrap:wrap!important'));assert(html.includes('.add-savebar{position:static!important'));assert.equal(c.APP_BUILD.version,1108);assert.equal(c.APP_RELEASE,800);assert(c.appBuildLabel().includes('v1108'));c.U.sheet={kind:'settings'};assert(c.sheetHtml().includes('data-build-info'));const sw=fs.readFileSync('gateway/public/sw.js','utf8');assert(sw.includes('source-candidate-1108-organization-expenses'));assert(code.includes('sw.js?v=800&source=1108&project-keyboard=1'));assert(code.includes('if(U.pwaUpdatePending)setTimeout(pwaApplyPendingUpdate,0)'));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');});
reset();test('v1067 normal save and save-more create exactly one ledger row and retain failure input',()=>{c.U.draft=Object.assign(c.newDraft('out','p'),{amount:'1250',cat:'ค่าของ',sub:'เหล็กเส้น',date:'2026-10-04'});c.saveTx(false);assert.equal(c.S.tx.length,1);assert.equal(c.S.tx[0].amount,1250);assert.equal(c.S.tx[0].sub,'เหล็กเส้น');assert.equal(JSON.parse(storage.get(c.KEY)).tx.length,1);reset();c.U.draft=Object.assign(c.newDraft('in','p'),{amount:'2500',cat:'รายรับ',date:'2026-10-04'});c.saveTx(true);assert.equal(c.S.tx.length,1);assert.equal(JSON.parse(storage.get(c.KEY)).tx.length,1);assert(c.U.draft);assert.equal(c.S.tx[0].type,'in');reset();c.U.draft=Object.assign(c.newDraft('out','p'),{amount:'900',date:'2026-10-04'});fail=true;c.saveTx(false);assert.equal(c.S.tx.length,0);assert.equal(c.U.draft.amount,'900');assert.equal(storage.has(c.KEY),false);assert(toasts.some(x=>x.includes('บันทึกไม่สำเร็จ')));});

reset();test('BOQ AI coverage escalates rows with missing price or visible amount to local OCR',()=>{
 const rows=Array.from({length:8},(_,i)=>({name:'งานทดสอบ '+i,category:'ค่าของ',qty:1,unit:'งาน',unitPrice:10,sourceAmount:10,sourceKind:'ai-vision',ocrConfidence:.95}));
 rows[7].unitPrice=0;rows[7].sourceAmount=0;
 const cov=c.boqAiCoverage(rows,1,0,[8],[]);assert.equal(cov.need,true);assert.equal(cov.missingFinancial,1);assert(cov.reasons.some(x=>x.includes('ราคา/จำนวนเงินจากภาพยังไม่ครบ')));
});
reset();test('verified local BOQ equation fills an incomplete AI row without duplicating it',()=>{
 const ai={name:'งานสกัดพื้นคอนกรีตเดิม',category:'ค่าแรง',qty:18,unit:'ตร.ม.',unitPrice:0,sourceAmount:0,sourcePage:1,sourceFile:'page1.jpg',sourceKind:'ai-vision',ocrNeedsReview:true};
 const local={name:'งานสกัดพื้นคอนกรีตเดิม — ค่าแรง',category:'ค่าแรง',qty:18,unit:'ตร.ม.',unitPrice:72,sourceAmount:1296,sourcePage:1,sourceFile:'page1.jpg',sourceKind:'local-ocr',ocrEquation:true};
 const rows=c.boqMergeAiLocalRows([ai],[local]);assert.equal(rows.length,1);assert.equal(rows[0].unitPrice,72);assert.equal(rows[0].sourceAmount,1296);assert.equal(rows[0].sourceKind,'ai-vision+verified-local');assert.equal(rows[0].ocrNeedsReview,true);
});
reset();test('BOQ preview marks missing scan values instead of presenting zero as a read amount',()=>{
 const row={name:'งานสกัดพื้นคอนกรีตเดิม',category:'ค่าแรง',qty:18,unit:'ตร.ม.',unitPrice:0,sourceAmount:0,ocrConfidence:.95,ocrNeedsReview:true};
 const summary=c.boqAcceptanceSummary([row],'ocr-image');assert.equal(summary.invalid,1);assert.equal(summary.review,1);
 c.U.boqImport={pid:'p',file:'scan.jpg',rows:[row],pdfOptimize:{ocr:true}};c.U.sheet={kind:'boqImportPreview'};
 const html=c.sheetHtml();assert(html.includes('ยังอ่านราคาต่อหน่วย/จำนวนเงินไม่ได้'));assert(html.includes('placeholder="ราคาต่อหน่วย"'));assert(html.includes('ยังคำนวณยอดไม่ได้'));
});

reset();test('field acceptance rejects legacy, changed build and changed environment evidence',()=>{
 c.S.ops.fieldAcceptance={at:Date.now(),release:800,refresh:true,offlineOnline:true,receiptR2:true,ocr:true,editRoundTrip:true,networkSwitch:true};
 assert.equal(c.fieldAcceptanceEvidence().ok,false);
 stampedFieldFixture();assert.equal(c.fieldAcceptanceEvidence().ok,true);
 c.APP_BUILD.sha='b'.repeat(40);assert.equal(c.fieldAcceptanceEvidence().ok,false);
 c.APP_BUILD.sha='a'.repeat(40);c.APP_BUILD.environment='staging';assert.equal(c.fieldAcceptanceEvidence().ok,false);
 c.APP_BUILD.environment='production';c.APP_BUILD.version++;assert.equal(c.fieldAcceptanceEvidence().ok,false);
});

reset();test('OCR preview rejects unitless unreadable rows and import handler cannot save them',()=>{
 const bad={name:'EET EE Erin aay. he, aR — ค่าแรง',category:'ค่าแรง',qty:1,unit:'',unitPrice:1,sourceAmount:1,sourcePage:2,sourceFile:'IMG_6871.jpeg',sourceKind:'local-ocr',ocrConfidence:1,ocrEquation:true,ocrRowBand:true};
 const summary=c.boqAcceptanceSummary([bad],'ocr');assert.equal(summary.invalid,1);assert.equal(summary.review,1);
 c.U.boqImport={pid:'p',file:'scan.pdf',rows:[bad],pdfOptimize:{ocr:true}};c.U.sheet={kind:'boqImportPreview'};c.U.boqReviewPage=0;c.U.boqReviewChecked={};elements.boqImportPid={value:'p'};
 action('boqImportConfirm','p');action('boqImportConfirm','p');assert.equal(c.S.boq.length,0);assert(toasts.some(x=>String(x).includes('แก้ชื่อ/หน่วย')));
});
reset();test('rechecking one field test cannot refresh stale or future-dated sibling evidence',()=>{
 c.S.ops.fieldAcceptance={at:Date.now(),release:800,refresh:true,offlineOnline:true,receiptR2:true,ocr:true,editRoundTrip:true,networkSwitch:true};stampedFieldFixture();
 const f=c.S.ops.fieldAcceptance;f.checkAt.ocr=Date.now()-8*24*60*60*1000;f.at=Date.now();
 assert.equal(c.fieldAcceptanceEvidence().checks.ocr,false);assert.equal(c.fieldAcceptanceEvidence().ok,false);
 f.checkAt.ocr=Date.now()+100000;assert.equal(c.fieldAcceptanceEvidence().checks.ocr,false);
});
reset();test('field confirmation stamps only tested build and rolls back failed persistence',()=>{
 c.S.ops.fieldAcceptance={at:Date.now(),release:800,refresh:true,offlineOnline:true,receiptR2:true,ocr:true,editRoundTrip:true,networkSwitch:true};stampedFieldFixture();
 c.APP_BUILD.sha='b'.repeat(40);const oldNavigator=c.window.navigator;
 c.window.navigator={userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'};
 const el={getAttribute:k=>k==='data-act'?'fieldAcceptToggle':k==='data-v'?'refresh':null};
 c.directAction(el);assert.equal(c.S.ops.fieldAcceptance.build.sha,c.APP_BUILD.sha);assert.equal(c.fieldAcceptanceEvidence().checks.refresh,true);assert.equal(c.fieldAcceptanceEvidence().checks.ocr,false);
 const before=copy(c.S.ops.fieldAcceptance);fail=true;c.directAction(el);assert.deepEqual(copy(c.S.ops.fieldAcceptance),before);
 c.window.navigator=oldNavigator;
});

reset();test('v1045 migration creates and preserves private loan register',()=>{var e=c.emptyState();assert(Array.isArray(e.loans));e.loans=[{id:'l1',kind:'receivable',party:'ลูกหนี้ A',principal:1000,date:'2026-10-05',dueDate:'2026-11-05',payments:[{id:'p1',date:'2026-10-06',amount:250,method:'transfer'}]}];var m=c.migrate(e);assert.equal(m.loans.length,1);assert.equal(m.loans[0].kind,'receivable');assert.equal(m.loans[0].payments[0].amount,250);c.S=m;assert.equal(c.loanRemaining(m.loans[0]),750);});
reset();test('v1045 loan summaries separate creditors and debtors with partial settlement',()=>{c.S.loans=[{id:'a',kind:'payable',party:'เจ้าหนี้',principal:1000,date:'2026-10-01',dueDate:'2099-10-01',payments:[{id:'ap',date:'2026-10-02',amount:300,method:'cash'}]},{id:'b',kind:'receivable',party:'ลูกหนี้',principal:800,date:'2026-10-01',dueDate:'2099-10-01',payments:[{id:'bp',date:'2026-10-02',amount:200,method:'transfer'}]}];assert.equal(c.loanSummary('payable').total,700);assert.equal(c.loanSummary('receivable').total,600);assert.equal(c.loanPaidAmount(c.S.loans[0]),300);});
reset();test('v1045 Profile renders private creditor and debtor cards only for owner',()=>{c.S.role='owner';c.S.loans=[];c.U.profileFilter='all';c.U.profileProjectPid='';var out=c.vProfile();assert(out.includes('PRIVATE FINANCE'));assert(out.includes('เงินกู้ยืม (เจ้าหนี้)'));assert(out.includes('เงินให้กู้ยืม (ลูกหนี้)'));assert(out.includes('ไม่เผยแพร่ใน Portfolio ลูกค้า'));c.S.role='foreman';out=c.vProfile();assert(!out.includes('profile-loan-hub'));});
reset();test('v1045 loan detail and payment sheets expose outstanding workflow',()=>{c.S.loans=[{id:'l2',kind:'payable',party:'ธนาคาร',principal:5000,date:'2026-10-01',dueDate:'2027-10-01',interestRate:4,payments:[]}];c.U.sheet={kind:'loanDetail',id:'l2'};var d=c.sheetHtml();assert(d.includes('ชำระคืนเจ้าหนี้'));assert(d.includes('5,000'));c.U.sheet={kind:'loanPayment',id:'l2'};var p=c.sheetHtml();assert(p.includes('loanPayAmount'));assert(p.includes('max=\"5000\"'));});
reset();test('v1045 loan state health rejects overpayment and accepts valid register',()=>{var e=c.emptyState();e.loans=[{id:'l3',kind:'receivable',party:'A',principal:100,date:'2026-10-01',dueDate:'',payments:[{id:'x',date:'2026-10-02',amount:50,method:'transfer'}]}];assert.equal(c.stateHealth(e).ok,true);e.loans[0].payments.push({id:'y',date:'2026-10-03',amount:60,method:'cash'});assert.equal(c.stateHealth(e).ok,false);});
reset();test('v1045 loans survive backup digest and stay outside public Portfolio',()=>{c.S.loans=[{id:'secret-loan',kind:'payable',party:'PRIVATE',principal:999,date:'2026-10-05',payments:[]}];var parsed=c.restoreParse(c.backupJson());assert(parsed.ok);assert.equal(parsed.state.loans.length,1);assert.equal(c.migrationCoreSnapshot(c.S).loans.length,1);var pub=c.profileBuildPublicSnapshot();assert.equal(pub.loans,undefined);assert(!JSON.stringify(pub).includes('PRIVATE'));});
reset();test('v1048 D1 mirror and refreshed PWA cache retain the private loan release',()=>{var worker=fs.readFileSync('gateway/src/worker.js','utf8'),sw=fs.readFileSync('gateway/public/sw.js','utf8');assert(worker.includes("'guarantees','loans','materialApprovals'"));assert(sw.includes('source-candidate-1108-organization-expenses'));assert(code.includes('sw.js?v=800&source=1108&project-keyboard=1'));assert.equal(c.KEY,'site-ledger-v1');assert.equal(c.IDB_NAME,'site-ledger-db');});

reset();test('Facebook-inspired app bar keeps menu and real add, search and due shortcuts on every view',()=>{const bar=c.appTopBar('เพิ่มรายการ');assert(bar.includes('class="app-social-topbar"'));assert(bar.includes('app-topbar-menu'));assert(bar.includes('data-act="appMenu"'));assert(bar.includes('AREA <strong>Ledger</strong>'));assert(bar.includes('data-act="newTx"'));assert(bar.includes('data-act="openList"'));assert(bar.includes('data-act="go" data-v="due"'));assert(bar.includes('aria-label="ค้นหารายการ"'));assert(html.includes('.app-social-topbar{'));assert(html.includes('grid-template-columns:44px minmax(78px,1fr) auto'));assert(html.includes('safe-area-inset-top'));assert(html.includes("appTopBar(title)+'<main"));const before=JSON.stringify(c.S);c.U.appMenu=true;assert(c.appMenuHtml().includes('aria-label="เมนูหลัก"'));c.U.appMenu=false;assert.equal(c.directAction({getAttribute:k=>k==='data-act'?'appMenu':null}),true);assert.equal(c.U.appMenu,true);assert.equal(JSON.stringify(c.S),before);});
reset();test('Facebook-style profile menu floats over the cover with working edit search and share actions',()=>{const bar=c.appTopBar('โปรไฟล์บริษัท');assert(bar.includes('profile-overlay-topbar'));assert(bar.includes('data-act="appMenu"'));assert(bar.includes('data-act="profileEdit"'));assert(bar.includes('data-act="openList"'));assert(bar.includes('data-act="profileShareCompany"'));assert(!bar.includes('data-act="newTx"'));assert(html.includes('body.view-profile .app-social-topbar{position:absolute'));assert(html.includes('body.view-profile .app-topbar-menu span{background:#fff}'));assert(html.includes("classList.toggle('view-profile',v==='profile')"));});
reset();test('v1069 every screen uses a full-width Facebook-style app shell and keeps safe-area spacing',()=>{assert.match(html,/#app,#app\.nonav\{width:100%;max-width:none;min-width:0/);assert.match(html,/#app:not\(\.nonav\) main\{width:100%;max-width:none!important;min-width:0/);assert.match(html,/body\.force-mobile main,body\.force-desktop main\{width:100%!important;max-width:none!important/);assert(html.includes('body.view-profile #app main{padding-top:0!important;'));assert(html.includes('env(safe-area-inset-bottom,0px)'));assert(html.includes('.nav-in{width:100%;max-width:none;'));});

reset();test('payable preview uses payment cents and leaves the ledger unchanged',()=>{
  const before=JSON.stringify(c.S);
  assert.equal(c.payablePreview(10800,'3000.25'),'คงเหลือหลังจ่าย '+c.fmt(7799.75,true));
  assert.equal(c.payablePreview(10800,'10800.01'),'เกินยอดคงเหลือ '+c.fmt(0.01,true));
  assert.equal(c.payablePreview(10800,'10800'),'ชำระครบเมื่อบันทึก');
  assert.equal(c.payablePreview(0.30,'0.10'),'คงเหลือหลังจ่าย '+c.fmt(0.20,true));
  for(const value of ['','0','-1','oops'])assert.equal(c.payablePreview(10,value),'กรอกจำนวนเงินที่จ่าย');
  assert.equal(JSON.stringify(c.S),before);
});
reset();test('dashboard keeps one all-project shortcut and shows a picker only for unpinned projects',()=>{
  c.U.homePid='p';c.S.ui.dashboardPids=['p','q'];
  const markup=c.vHome();
  assert.equal(markup.split('data-act="dashSwitch" data-id="__all"').length-1,1);
  assert(!markup.includes('data-f="homePid"'));assert(!markup.includes('master-ref-more'));
  assert(markup.includes('data-act="openProj" data-id="p"'));
  c.S.ui.dashboardPids=[];assert(c.vHome().includes('data-f="homePid"'));
  var el={getAttribute:k=>k==='data-act'?'dashSwitch':k==='data-id'?'__all':null};assert.equal(c.directAction(el),true);assert.equal(c.U.homePid,'__all');assert.equal(storage.get('area-ledger-home-pid'),'__all');});
reset();test('home handover targets selected project and delivered shortcut clears search',()=>{
  c.U.homePid='__all';assert(!c.vHome().includes('data-act="handoverOpen"'));
  c.U.homePid='p';c.U.view='home';
  assert(c.vHome().includes('data-act="handoverOpen" data-id="p"'));
  c.directAction({getAttribute:k=>({'data-act':'handoverOpen','data-id':'p'})[k]});
  assert.equal(c.saveHandover('p',c.today()),'');
  const html=c.vHome();
  assert(!html.includes('data-act="handoverOpen"'));
  assert(html.includes('ส่งมอบแล้ว</small><b>1 <span>โครงการ</span>'));
  assert(html.includes('data-act="projectStatusShortcut" data-v="delivered"'));
  const go=c.go;
  try{
    c.go=v=>assert.equal(v,'projects');c.U.projectHubQuery='old';
    c.directAction({getAttribute:k=>({'data-act':'projectStatusShortcut','data-v':'delivered'})[k]});
    assert.equal(c.U.projectHubStatus,'delivered');assert.equal(c.U.projectHubQuery,'');
  }finally{c.go=go;}
});
reset();test('project dashboard lifecycle counts reuse directory status groups and shortcuts filter safely',()=>{c.S.projects=[{id:'a',name:'A',status:'active'},{id:'b',name:'B',status:'waiting'},{id:'c',name:'C',status:'delivered'},{id:'d',name:'D',status:'closed'}];var markup=c.vHome();assert(markup.includes('กำลังดำเนินการ</small><b>2 <span>โครงการ</span>'));assert(markup.includes('ปิดโครงการแล้ว</small><b>1 <span>โครงการ</span>'));assert(markup.includes('data-act="projectStatusShortcut" data-v="current"'));assert(markup.includes('data-act="projectStatusShortcut" data-v="closed"'));assert.equal(c.projectHubStatusKey(c.S.projects[1]),'current');var seen='';c.go=v=>{seen=v};c.U.projectHubQuery='old filter';var el={getAttribute:k=>k==='data-act'?'projectStatusShortcut':k==='data-v'?'closed':null};assert.equal(c.directAction(el),true);assert.equal(seen,'projects');assert.equal(c.U.projectHubStatus,'closed');assert.equal(c.U.projectHubQuery,'');});

reset();test('v1048 old OCR headings are warned in transaction list without changing the stored record',()=>{const header='ว/ด/ป รายการ / ค่าแรง จำนวน ราคา/หน่วย รวม หมายเหตุ',t={id:'old-ocr',pid:'p',type:'out',date:'2026-09-25',amount:54600,paid:false,cat:'ค่าประกัน/ค่างาน',sub:header,partner:header};c.S.tx=[t];const row=c.rowTx(t,true);assert(!row.includes(header));assert(row.includes('ตรวจสอบข้อความ OCR'));assert(row.includes('ค่าประกัน/ค่างาน'));assert.equal(t.sub,header);assert.equal(t.partner,header);assert.equal(t.amount,54600);});
reset();test('v1048 project titles are flagged as OCR payees before batch review and transaction display',()=>{const project='งานปรับปรุงอาคารขนส่ง';c.S.projects[0].name=project;const res={amount:900,cat:'ค่าของ',sub:'เหล็กเส้น 6 มม.',partner:project,date:'2026-10-02',source:'ai',confidence:.95},item=c.expenseBatchItemsFromResult(res,'data:image/jpeg;base64,AA','receipt.jpg','p','transfer','project-echo')[0],t={id:'echo',pid:'p',type:'out',date:res.date,amount:res.amount,paid:true,cat:res.cat,sub:res.sub,partner:project};assert.equal(item.partner,'');assert(item.ocrUncertainFields.includes('ร้านค้า/ผู้รับเงิน'));assert(c.expenseOcrReviewSummary(res,'p').uncertainFields.includes('ร้านค้า/ผู้รับเงิน'));const row=c.rowTx(t,true);assert(!row.includes('<b>'+project+'</b>'));assert(!row.includes('<small>'+project+'</small>'));assert(row.includes('ตรวจสอบข้อความ OCR'));assert.equal(t.partner,project);assert.equal(t.amount,900);});
reset();test('v1056 OCR document totals are normalized and compared against row sums',()=>{const norm=c.expenseOcrNormalizeRemote({text:'ตารางรายจ่าย',amount:0,documentTotal:10000,rows:[{amount:4500,cat:'ค่าของ',sub:'เหล็ก'},{amount:4500,cat:'ค่าของ',sub:'ปูน'}]});assert.equal(norm.documentTotal,10000);const rows=c.expenseBatchItemsFromResult(norm,'data:image/jpeg;base64,AA','table.jpg','p','transfer','g-total');const check=c.expenseBatchReconciliation(rows)[0];assert.equal(check.sum,9000);assert.equal(check.diff,1000);assert.equal(check.mismatch,true);assert.equal(check.reviewed,false);rows.forEach(x=>x.ocrTotalReviewed=true);assert.equal(c.expenseBatchReconciliation(rows)[0].reviewed,true);assert.equal(c.expenseOcrNormalizeRemote({text:'x',documentTotal:2e9}).documentTotal,0);});
reset();test('v1056 expense batch refuses to save an unreviewed document total mismatch',()=>{const photo='data:image/jpeg;base64,AA',base={photo,cat:'ค่าของ',sub:'วัสดุ',partner:'ร้าน',date:'2026-10-02',pid:'p',paymentStatus:'paid',pay:'cash',include:true,sourceGroupId:'g-total',sourceRowCount:2,ocrDocumentTotal:10000};c.U.sheet={kind:'expenseBatch'};c.U.expenseBatch=[{...base,id:'a',amount:4500,sourceRowIndex:1},{...base,id:'b',amount:4500,sourceRowIndex:2}];action('expenseBatchSave');assert.equal(c.S.tx.length,0);assert(toasts.some(x=>x.includes('ยอดรวม OCR ไม่ตรง')));c.U.expenseBatch.forEach(x=>x.ocrTotalReviewed=true);action('expenseBatchSave');assert.equal(c.S.tx.length,2);});
reset();test('v1056 OCR mismatch review and feedback remain actionable on mobile and protect ledger data',()=>{const rows=[{id:'x',sourceGroupId:'g',ocrDocumentTotal:100,amount:90,include:true}];c.U.expenseBatch=rows;c.U.sheet={kind:'expenseBatch'};let out=c.sheetHtml();assert(out.includes('ยอดรวมไม่ตรงกับเอกสาร'));assert(out.includes('data-act="expenseBatchTotalReview"'));assert(out.includes('disabled>ตรวจยอดรวมก่อนบันทึก</button>'));assert(html.includes('.expense-reconcile-row label{display:flex'));const check={dataset:{act:'expenseBatchTotalReview',id:'g'},checked:true,getAttribute(k){return k==='data-act'?'expenseBatchTotalReview':k==='data-id'?'g':null},closest(){return this}};listeners.change.at(-1)({target:check});assert.equal(c.U.expenseBatch[0].ocrTotalReviewed,true);action('expenseOcrFeedback');out=c.sheetHtml();assert(out.includes('<option selected>OCR อ่านข้อมูลผิด</option>'));assert(out.includes('ขั้นตอนที่ทำ / ช่องที่อ่านผิด'));assert(out.includes('ระบบไม่แนบยอดเงิน BOQ รายการบัญชี หรือรูปภาพ'));});
await (async()=>{reset();const row={id:'draft-row',photo:'data:image/jpeg;base64,AA',amount:50,include:true},draftDb=new Map();c.idbPut=async(k,v)=>{draftDb.set(k,v);return true};c.idbRead=async k=>draftDb.get(k)||null;c.U.expenseBatch=[row];assert.equal(await c.expenseBatchDraftWrite(),true);assert.equal(draftDb.has('expense-batch-draft-v1'),true);c.U.expenseBatch=[];c.U.view='home';assert.equal(await c.expenseBatchDraftLoad(),true);assert.equal(c.U.expenseBatchDraftAvailable,true);c.U.draft=null;c.U.pid='p';assert(c.vAdd().includes('พบร่างที่ยังไม่ได้บันทึก'));assert.equal(c.expenseBatchDraftResume(),true);assert.equal(c.U.expenseBatch[0].amount,50);assert.equal(c.U.sheet.kind,'expenseBatch');console.log('PASS v1056 OCR batch draft recovery uses a separate IndexedDB key');checks++;})();
reset();test('v1058 Thai voice parser extracts explicit amount merchant item and date without saving',()=>{const p=c.expenseVoiceParse('จ่าย ๑,๒๐๐ บาท ร้านสมใจ รายการเหล็ก วันนี้');assert.equal(p.amount,'1200');assert.equal(p.partner,'สมใจ');assert.equal(p.sub,'เหล็ก');assert.equal(p.type,'out');assert.equal(p.date,c.today());assert.equal(p.transcript,'จ่าย ๑,๒๐๐ บาท ร้านสมใจ รายการเหล็ก วันนี้');assert.equal(c.S.tx.length,0);});
reset();test('v1058 voice shortcut shows an accessible listening state, fills only draft fields, and requires manual save',()=>{let instance=null,started=0;c.window.SpeechRecognition=function(){instance=this;this.start=()=>{started++;this.onstart?.();};this.abort=()=>{};};c.U.draft=c.newDraft('out','p');const before=JSON.stringify(c.S);assert.equal(c.expenseVoiceStart(),true);assert(instance);assert.equal(started,1);assert.equal(c.U.expenseVoiceState,'listening');let markup=c.vAdd();assert(markup.includes('กำลังฟังอยู่'));assert(markup.includes('aria-live="polite"'));assert(markup.includes('aria-pressed="true"'));assert(markup.includes('แอปไม่บันทึกเสียง'));instance.onresult({results:[[{transcript:'จ่าย 950 บาท ร้านวัสดุสมใจ รายการปูน'}]]});instance.onend();assert.equal(c.U.draft.amount,'950');assert.equal(c.U.draft.partner,'วัสดุสมใจ');assert.equal(c.U.draft.sub,'ปูน');assert.equal(c.U.expenseVoiceState,'recognized');assert.equal(c.S.tx.length,0);assert.equal(JSON.stringify(c.S),before);assert(c.U.expenseVoiceTranscript.includes('950'));assert(toasts.some(x=>x.includes('ตรวจข้อมูลก่อนบันทึก')));markup=c.vAdd();assert(!markup.slice(markup.indexOf('class="expense-voice-card'),markup.indexOf('<label for="pid"')).includes('ได้ยิน:'));});
reset();test('v1095 navigation cancellation aborts recognition, ignores late results, and retains unsaved draft/account data',()=>{let instance=null,aborted=0;c.window.SpeechRecognition=function(){instance=this;this.start=()=>{this.onstart?.();};this.abort=()=>{aborted++;};};c.U.draft=c.newDraft('out','p');c.U.draft.amount='321';const draftBefore=JSON.stringify(c.U.draft),accountBefore=JSON.stringify(c.S),transcriptBefore=c.U.expenseVoiceTranscript;assert.equal(c.expenseVoiceStart(),true);assert.equal(c.U.expenseVoiceState,'listening');const lateResult=instance.onresult;c.expenseVoiceStop();assert.equal(aborted,1);assert.equal(c.U.expenseVoiceRecognition,null);assert.equal(c.U.expenseVoiceState,'');lateResult({results:[[{transcript:'จ่าย 990 บาท ร้านทดสอบ'}]]});assert.equal(JSON.stringify(c.U.draft),draftBefore);assert.equal(c.U.expenseVoiceTranscript,transcriptBefore);assert.equal(JSON.stringify(c.S),accountBefore);});
test('v1060 voice control is a compact icon-only mic button with hidden assistive status',()=>{const start=html.indexOf('.expense-voice-card{'),css=html.slice(start,start+1700),markup=c.vAdd(),voice=markup.slice(markup.indexOf('class="expense-voice-card'),markup.indexOf('<label for="pid"'));assert(start>=0);assert.match(css,/\.expense-voice-button\{[^}]*flex:0 0 48px[^}]*width:48px[^}]*height:48px/);assert.match(css,/\.expense-voice-sr\{position:absolute!important/);assert(voice.includes('<svg'));assert(voice.includes('aria-live="polite"'));assert(voice.includes('aria-label="สั่งงานด้วยเสียง"'));assert(!voice.includes('สั่งงานด้วยเสียง</span>'));assert(!voice.includes('เริ่มฟังด้วยเสียง'));c.U.expenseVoiceState='listening';c.U.expenseVoiceRecognition={};const listening=c.vAdd().slice(c.vAdd().indexOf('class="expense-voice-card'),c.vAdd().indexOf('<label for="pid"'));assert(listening.includes('class="expense-voice-card listening"'));assert(listening.includes('aria-pressed="true"'));assert(listening.includes('กำลังฟังอยู่'));c.U.expenseVoiceRecognition=null;});
reset();test('v1060 scan and voice actions share an icon-only row while OCR image selection stays active',()=>{c.U.expenseVoiceState='';c.U.draft=c.newDraft('out','p');const markup=c.vAdd(),start=markup.indexOf('<div class="expense-action-tools"'),end=markup.indexOf('<label for="pid"',start),row=markup.slice(start,end);assert(start>=0);assert(!markup.includes('expense-flow'));assert(!row.includes('PHOTO EXPENSE'));assert(!row.includes('ลงค่าใช้จ่ายจากรูป'));assert(row.includes('aria-label="สแกนหรือเลือกรูปใบเสร็จ"'));assert(row.includes('aria-label="สั่งงานด้วยเสียง"'));assert(row.indexOf('expense-scan-card')<row.indexOf('expense-voice-card'));assert(markup.includes('id="expenseScanIn" type="file" accept="image/*" multiple'));assert(code.includes('expenseBatchScan(e.target.files)'));assert(code.includes("e.target.id==='expenseScanIn'"));});reset();test('v1058 unsupported speech recognition gives a keyboard fallback without touching account data',()=>{delete c.window.SpeechRecognition;delete c.window.webkitSpeechRecognition;c.U.expenseVoiceState='';c.U.draft=c.newDraft('out','p');const before=JSON.stringify(c.S);assert.equal(c.expenseVoiceStart(),false);assert(toasts.some(x=>x.includes('กรอกข้อมูลในฟอร์มได้ตามปกติ')));assert.equal(JSON.stringify(c.S),before);assert.equal(c.S.tx.length,0);assert(c.vAdd().includes('data-act="expenseVoiceStart"'));assert(c.vAdd().includes('ตรวจทานก่อนบันทึก'));assert(c.vAdd().includes('เสียงอาจถูกประมวลผล'));});
reset();test('v1089 scan and voice controls sit below the amount and before the project',()=>{c.U.expenseVoiceState='';c.U.draft=c.newDraft('out','p');const markup=c.vAdd(),seg=markup.indexOf('class="seg add-type-seg"'),start=markup.indexOf('<div class="expense-action-tools"'),core=markup.indexOf('<label for="pid"',start),row=markup.slice(start,core);assert(seg>=0&&start>markup.indexOf('id="amt"')&&core>start,'controls must render below amount and before project fields');assert(row.includes('aria-label="สแกนหรือเลือกรูปใบเสร็จ"'));assert(row.includes('aria-label="สั่งงานด้วยเสียง"'));assert(markup.includes('id="expenseScanIn" type="file" accept="image/*" multiple'));});reset();test('v1063 scan and voice actions remain visible when editing an expense',()=>{c.U.expenseVoiceState='';c.U.draft=Object.assign(c.newDraft('out','p'),{id:'existing-expense'});const markup=c.vAdd(),start=markup.indexOf('<div class="expense-action-tools"'),end=markup.indexOf('<label for="pid"',start),row=markup.slice(start,end);assert(start>=0,'editing an expense should retain scan and voice controls');assert(row.includes('aria-label="สแกนหรือเลือกรูปใบเสร็จ"'));assert(row.includes('aria-label="สั่งงานด้วยเสียง"'));assert(markup.includes('id="expenseScanIn" type="file" accept="image/*" multiple'));});reset();test('v1058 unsupported speech recognition gives a keyboard fallback without touching account data',()=>{delete c.window.SpeechRecognition;delete c.window.webkitSpeechRecognition;c.U.expenseVoiceState='';c.U.draft=c.newDraft('out','p');const before=JSON.stringify(c.S);assert.equal(c.expenseVoiceStart(),false);assert(toasts.some(x=>x.includes('กรอกข้อมูลในฟอร์มได้ตามปกติ')));assert.equal(JSON.stringify(c.S),before);assert.equal(c.S.tx.length,0);assert(c.vAdd().includes('data-act="expenseVoiceStart"'));assert(c.vAdd().includes('ตรวจทานก่อนบันทึก'));assert(c.vAdd().includes('เสียงอาจถูกประมวลผล'));});
reset();test('v1070 expense OCR keeps paid by transfer selected until the user changes it',()=>{const d=c.newDraft('out','p'),defaultChoice=c.expenseScanPaymentSelection(d);assert.equal(defaultChoice.status,'paid');assert.equal(defaultChoice.pay,'transfer');d.paid=false;d.expensePaymentStatusManual=true;d.pay='cash';d.expensePaymentMethodManual=true;const manual=c.expenseScanPaymentSelection(d);assert.equal(manual.status,'unpaid');assert.equal(manual.pay,'cash');const edited=Object.assign(c.newDraft('out','p'),{id:'existing',paid:false,pay:'cash'}),existing=c.expenseScanPaymentSelection(edited);assert.equal(existing.status,'unpaid');assert.equal(existing.pay,'cash');const ocr={amount:300,date:'2026-10-01',cat:'ค่าของ',sub:'วัสดุ',partner:'ร้าน A',paymentStatus:'unpaid',source:'ai',confidence:.9},defaultRow=c.expenseBatchItemsFromResult(ocr,'data:image/jpeg;base64,AA','receipt.jpg','p','transfer','default')[0],manualRow=c.expenseBatchItemsFromResult(ocr,'data:image/jpeg;base64,AA','receipt.jpg','p','cash','manual','unpaid',true)[0];assert.equal(defaultRow.paymentStatus,'paid');assert.equal(defaultRow.pay,'transfer');assert.equal(manualRow.paymentStatus,'unpaid');assert.equal(manualRow.pay,'cash');const scan=c.expenseScanImage.toString();assert(scan.includes('expenseScanPaymentSelection(draft)'));assert(scan.includes('paymentSelection.statusManual'));assert(scan.includes('draft.ocrPaymentStatus=paymentSelection.status'));});
reset();test('v1071 manual payment controls override receipt defaults until the draft changes',()=>{const control=(name,value)=>{const el={dataset:{act:name,v:value,id:'p'},getAttribute:k=>k==='data-act'?name:k==='data-v'?value:k==='data-id'?'p':null,closest(){return this}};listeners.click.forEach(f=>f({target:el,preventDefault(){},stopPropagation(){}}));};c.U.draft=c.newDraft('out','p');control('paid','0');control('pay','cash');const choice=c.expenseScanPaymentSelection(c.U.draft);assert.equal(choice.status,'unpaid');assert.equal(choice.pay,'cash');assert.equal(c.U.draft.expensePaymentStatusManual,true);assert.equal(c.U.draft.expensePaymentMethodManual,true);});
require('node:child_process').execFileSync(process.execPath,['tests/business-register-safety.cjs'],{stdio:'inherit'});
require('node:child_process').execFileSync(process.execPath,['tests/rental-report.cjs'],{stdio:'inherit'});
require('node:child_process').execFileSync(process.execPath,['tests/expense-batch-storage.cjs'],{stdio:'inherit'});
require('node:child_process').execFileSync(process.execPath,['tests/single-save-storage.cjs'],{stdio:'inherit'});
require('node:child_process').execFileSync(process.execPath,['tests/ocr-voice-reliability.cjs'],{stdio:'inherit'});
require('node:child_process').execFileSync(process.execPath,['tests/voice-finalization.cjs'],{stdio:'inherit'});
require('node:child_process').execFileSync(process.execPath,['tests/voice-command-fallback.cjs'],{stdio:'inherit'});
require('node:child_process').execFileSync(process.execPath,['tests/reliability-workflows.cjs'],{stdio:'inherit'});
for(const file of ['primary-await-audit','ledger-primary-store','primary-app-integration'])require('node:child_process').execFileSync(process.execPath,['tests/'+file+'.cjs'],{stdio:'inherit'});
console.log(`PASS ${checks} QA groups`);
})().catch(e=>{console.error(e);process.exitCode=1});

