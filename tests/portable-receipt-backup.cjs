'use strict';
/* Exercise actual app backup functions with synthetic receipt media only. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('gateway/public/index.html','utf8');
const code=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(x=>x[1]).join('\n').replace(/\nboot\(\);/,'\n');
const storage=new Map(),messages=[],elements={};
const node=()=>({style:{setProperty(){}},classList:{add(){},remove(){},toggle(){}},setAttribute(){},getAttribute(){},appendChild(){},focus(){},innerHTML:''});
const ctx={console,Date,Math,JSON,Number,String,Array,Object,Promise,Set,Map,RegExp,URL,Blob,
 parseFloat,isFinite,isNaN,setTimeout:()=>0,clearTimeout(){},navigator:{},
 location:{origin:'https://ledger.test',protocol:'https:',hostname:'ledger.test',reload(){}},
 history:{pushState(){},replaceState(){}},
 window:{addEventListener(){},scrollTo(){}},
 document:{addEventListener(){},getElementById:id=>elements[id]||null,querySelector(){return null},querySelectorAll(){return []},documentElement:node(),body:node(),createElement:node},
 localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
 sessionStorage:{getItem(){return null},setItem(){},removeItem(){}}
};
vm.createContext(ctx);vm.runInContext(code,ctx);ctx.render=()=>{};ctx.toast=x=>messages.push(String(x));
const png='data:image/png;base64,'+Buffer.from('synthetic original evidence').toString('base64');
const jpg='data:image/jpeg;base64,'+Buffer.from('synthetic second receipt').toString('base64');
const cloudApi={cloudSyncEnabled:ctx.cloudSyncEnabled,cloudLedgerKey:ctx.cloudLedgerKey,cloudHeaders:ctx.cloudHeaders,gatewayApiUrl:ctx.gatewayApiUrl};
let originals,downloaded,readCount;
function fixture(referenced=true){
 storage.clear();messages.length=0;downloaded=null;readCount=0;originals=new Map();
 ctx.S=ctx.emptyState();ctx.S.projects=[{id:'p',name:'Synthetic project'}];
 ctx.S.tx=[{id:'r1',pid:'p',type:'out',amount:500,photo:referenced?'':png,
   photoRef:referenced?'r2/ref1':'',photoHash:ctx.expensePhotoFingerprint(png)}];
 ctx.S.auditLog=[{id:'log',action:'keep'}];
 ctx.U.portableBackupBusy=false;ctx.U.storageReadBlocked=false;
 ctx.committedState=JSON.stringify(ctx.S);storage.set(ctx.KEY,ctx.committedState);
 originals.set('receipt-original-v1:r1',png);
 ctx.idbRead=async k=>{readCount++;return originals.get(k)||null;};
 ctx.saveFile=async(name,blob)=>{downloaded={name,blob};return true;};
 ctx.persist=()=>true;
 ctx.doCopy=(id,callback)=>{ctx.lastCopy={id,value:elements[id].value};callback();};
 elements.bkbox={value:'',closest(){return null},focus(){},select(){},setSelectionRange(){}};
}
let n=0;async function check(name,fn){await fn();n++;console.log('PASS',name);}
(async()=>{
 await check('no R2 references preserves normal backup and does not query IDB',async()=>{
  fixture(false);const out=JSON.parse(await ctx.backupPortableJson());assert.equal(out.state.tx[0].photo,png);
  assert.equal(readCount,0);assert.equal(ctx.restoreParse(out).ok,true);
 });
 await check('embedded R2 originals create portable, checksum-valid migration JSON without mutations',async()=>{
  fixture();const before=JSON.stringify(ctx.S),out=JSON.parse(await ctx.backupPortableJson());
  assert.equal(out.portableReceiptImages,1);assert.equal(out.state.tx[0].photo,png);
  assert.equal(out.state.tx[0].photoRef,'r2/ref1');const restored=ctx.restoreParse(out);assert.equal(restored.ok,true);assert.equal(restored.state.tx[0].photo,png);const tampered=JSON.parse(JSON.stringify(out));tampered.state.tx[0].photo=jpg;assert.equal(ctx.restoreParse(tampered).error,'BACKUP_CHECKSUM');
  assert.equal(JSON.stringify(ctx.S),before);assert.equal(storage.get(ctx.KEY),before);
 });
 await check('missing local evidence fails closed',async()=>{
  fixture();originals.clear();await assert.rejects(ctx.backupPortableJson(),/RECEIPT_EVIDENCE_MISSING_OR_CHANGED/);
 });
 await check('tampered evidence fails fingerprint',async()=>{
  fixture();originals.set('receipt-original-v1:r1',jpg);
  await assert.rejects(ctx.backupPortableJson(),/RECEIPT_EVIDENCE_MISSING_OR_CHANGED/);
 });
 await check('remote-only legacy references are not misreported as portable',async()=>{
  fixture();ctx.S.tx[0].photoHash='';ctx.committedState=JSON.stringify(ctx.S);storage.set(ctx.KEY,ctx.committedState);
  await assert.rejects(ctx.backupPortableJson(),/RECEIPT_EVIDENCE_MISSING_OR_CHANGED/);
 });
 await check('other-tab write during IDB read fails without losing state',async()=>{
  fixture();const before=JSON.stringify(ctx.S);
  ctx.idbRead=async k=>{storage.set(ctx.KEY,'newer-tab-data');return originals.get(k);};
  await assert.rejects(ctx.backupPortableJson(),/BACKUP_STATE_CHANGED/);
  assert.equal(JSON.stringify(ctx.S),before);assert.equal(storage.get(ctx.KEY),'newer-tab-data');
 });
 await check('current-tab edit during backup fails without undoing edit',async()=>{
  fixture();ctx.idbRead=async k=>{ctx.S.tx[0].amount=501;return originals.get(k);};
  await assert.rejects(ctx.backupPortableJson(),/BACKUP_STATE_CHANGED/);
  assert.equal(ctx.S.tx[0].amount,501);
 });
 await check('two referenced originals are required before export',async()=>{
  fixture();ctx.S.tx.push({id:'r2',pid:'p',type:'out',amount:250,photo:'',photoRef:'r2/ref2',
    photoHash:ctx.expensePhotoFingerprint(jpg)});
  ctx.committedState=JSON.stringify(ctx.S);storage.set(ctx.KEY,ctx.committedState);
  await assert.rejects(ctx.backupPortableJson(),/RECEIPT_EVIDENCE_MISSING_OR_CHANGED/);
  originals.set('receipt-original-v1:r2',jpg);
  const data=JSON.parse(await ctx.backupPortableJson());assert.equal(data.portableReceiptImages,2);
  assert.equal(data.state.tx[1].photo,jpg);assert.equal(ctx.restoreParse(data).ok,true);
 });
 await check('failed download does not mark last backup or mutate ledger',async()=>{
  fixture();originals.clear();const before=JSON.stringify(ctx.S);
  assert.equal(await ctx.backupPortableAction('download'),false);
  assert.equal(JSON.stringify(ctx.S),before);assert.equal(downloaded,null);
  assert(messages.at(-1).includes('สำรองไม่ได้'));
 });
 await check('successful download includes original image and updates backup metadata only after save',async()=>{
  fixture();const old=ctx.S.tx[0].amount;
  assert.equal(await ctx.backupPortableAction('download'),true);
  assert(downloaded.name.endsWith('.json'));
  const doc=JSON.parse(await downloaded.blob.text());assert.equal(doc.state.tx[0].photo,png);
  assert.equal(doc.state.tx[0].amount,old);assert(ctx.S.lastBackup>0);
 });
 await check('staging exports are clearly named and production names and payload stay compatible',async()=>{
  const env=ctx.APP_BUILD.environment;
  try{
   fixture(false);ctx.APP_BUILD.environment='staging';
   assert.equal(await ctx.backupPortableAction('download'),true);
   assert.equal(downloaded.name,'AREA-Ledger-backup-STAGING-'+ctx.today()+'.json');
   const raw=await downloaded.blob.text();assert(ctx.restoreParse(raw).ok);
   assert.equal(JSON.parse(raw).state.tx[0].photo,png);
   for(const type of ['backup','previous','separate']){
    ctx.APP_BUILD.environment='staging';assert(ctx.ledgerBackupName(type).includes('-STAGING-'));
    ctx.APP_BUILD.environment='production';assert.equal(ctx.ledgerBackupName(type),'AREA-Ledger-'+type+'-'+ctx.today()+'.json');
   }
  }finally{ctx.APP_BUILD.environment=env;}
 });
 await check('clipboard copies the expanded verified portable backup, never stale preview',async()=>{
  fixture();elements.bkbox.value='reference-only incomplete content';
  assert.equal(await ctx.backupPortableAction('copy'),true);
  const doc=JSON.parse(ctx.lastCopy.value);assert.equal(doc.state.tx[0].photo,png);
  assert.equal(ctx.lastCopy.id,'bkbox');assert(ctx.S.lastBackup>0);
 });
 await check('busy guard rejects a simultaneous portable backup',async()=>{
  fixture();ctx.U.portableBackupBusy=true;assert.equal(await ctx.backupPortableAction('download'),false);
  assert.equal(downloaded,null);
 });
 await check('explicit sync permits verified remote original when local copy is missing',async()=>{
  fixture();originals.clear();ctx.cloudSyncEnabled=()=>true;ctx.cloudLedgerKey=()=> 'fixture';ctx.cloudHeaders=()=>({});ctx.gatewayApiUrl=x=>x;ctx.btoa=btoa;
  ctx.fetch=async()=>({ok:true,headers:{get:()=>null},arrayBuffer:async()=>Buffer.from('synthetic original evidence')});
  const out=JSON.parse(await ctx.backupPortableJson());assert.equal(out.state.tx[0].photo,png);assert.equal(ctx.S.tx[0].photo,'');
  ctx.fetch=async()=>({ok:true,headers:{get:()=>null},arrayBuffer:async()=>Buffer.from('wrong receipt')});
  await assert.rejects(ctx.backupPortableJson(),/RECEIPT_EVIDENCE_MISSING/);
 });
 await check('read back linked originals without mutating active ledger, metadata or remote storage',async()=>{
   fixture();const before=JSON.stringify(ctx.S),data=await ctx.backupPortableJson(),beforeDisk=storage.get(ctx.KEY);
   ctx.portableImageOpens=async value=>value===png;
   ctx.fetch=async()=>{throw Error('UNEXPECTED_NETWORK')};
   const read=(raw,valid=()=>true)=>ctx.portableReadback(new Blob([raw]),valid,()=>{});
   const result=await read(data);
   assert.deepEqual([result.projects,result.tx,result.boq,result.images],[1,1,0,1]);assert.equal(readCount,1);
   await assert.rejects(read('bad json'));
   await assert.rejects(read(data.replace('Synthetic project','changed')),/CHECKSUM/);
   await assert.rejects(read(data,()=>false),/STALE/);
   const copy=JSON.parse(data);
   function altered(overrides){
     Object.assign(copy.state.tx[0],overrides);copy.stateChecksum=ctx.backupStateChecksum(copy.state);return JSON.stringify(copy);
   }
   await assert.rejects(read(altered({photo:''})),/PHOTO/);
   await assert.rejects(read(altered({photo:jpg})),/PHOTO/);
   await assert.rejects(read(altered({photo:png,amount:600})),/DIFFERENT/);
   ctx.portableImageOpens=async()=>false;await assert.rejects(read(data),/PHOTO/);
   await assert.rejects(ctx.portableReadback({size:20*1024*1024+1}),/SIZE/);
   assert.equal(JSON.stringify(ctx.S),before);assert.equal(storage.get(ctx.KEY),beforeDisk);
 });
 await check('preview stays empty until requested and does not record a successful backup',async()=>{
   fixture(false);ctx.U.sheet={kind:'backup'};
   assert(!ctx.sheetHtml().includes(png));
   assert.equal(await ctx.backupPortableAction('preview'),true);
   assert.equal(JSON.parse(elements.bkbox.value).state.tx[0].photo,png);assert(!ctx.S.lastBackup);
 });
 await check('a new edit during file sharing cannot mark the current revision as backed up',async()=>{
   fixture(false);ctx.saveFile=async()=>{ctx.S.dataRevision++;return true;};
   assert.equal(await ctx.backupPortableAction('download'),false);assert(!ctx.S.lastBackup);
 });
 Object.assign(ctx,cloudApi,{crypto:require('node:crypto').webcrypto,atob,AbortController,Uint8Array});
 const file=new Blob(['%PDF-1.7\nSample content\n%%EOF'],{type:'application/pdf'});
 const attach=(cloud=false,guard=()=>true)=>ctx.evidenceAttach('p',file,0,cloud,guard);
 function setup(){
   fixture(false);ctx.U.storageConflict=false;ctx.U.primaryWriteBusy=false;ctx.U.saveLock=false;ctx.verifiedDeviceBackup=null;
   Object.assign(ctx.proj('p'),{status:'delivered',deliveryDate:'2025-10-01',handoverRevision:'test'});
   ctx.committedState=JSON.stringify(ctx.S);storage.set(ctx.KEY,ctx.committedState);
   ctx.googleFileDataUrl=async blob=>'data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');
   ctx.idbPut=async (k,v)=>{originals.set(k,v);return true;};
   ctx.fetch=async()=>{throw Error('unexpected network');};
 }
 await check('evidence owner, explicit cloud consent, size, content type and stale edit checks fail closed',async()=>{
   setup();const p=ctx.proj('p');
   await assert.rejects(attach(true),/CONSENT/);
   await assert.rejects(attach(false,()=>false),/STALE/);
   await assert.rejects(ctx.evidenceHash(new Blob(['wrong'],{type:'application/pdf'})),/TYPE/);
   await assert.rejects(ctx.evidenceHash(new Blob([file],{type:'image/jpeg'})),/TYPE/);
   await assert.rejects(ctx.evidenceHash({size:4*1024*1024+1}),/SIZE/);
   ctx.S.role='foreman';assert.equal(ctx.evidencePanel(p),'');await assert.rejects(attach(),/FILE/);
   ctx.S.role='owner';p.status='active';await assert.rejects(attach(),/FILE/);
   assert.equal(p.handoverEvidence,undefined);
 });
 await check('handover original storage quota, readback failure, concurrent edit, rejected save and double taps',async()=>{
   setup();const p=ctx.proj('p'),put=ctx.idbPut,before=JSON.stringify(ctx.S);
   ctx.idbPut=async()=>false;await assert.rejects(attach(),/QUOTA/);
   ctx.idbPut=async()=>true;await assert.rejects(attach(),/QUOTA/);
   ctx.idbPut=async(k,v)=>{ctx.U.storageConflict=true;return put(k,v);};
   await assert.rejects(attach(),/STALE/);ctx.U.storageConflict=false;
   ctx.idbPut=put;ctx.persist=async()=>false;await assert.rejects(attach(),/SAVE/);
   assert.equal(JSON.stringify(ctx.S),before);assert.equal(ctx.U.saveLock,false);
   ctx.persist=async opts=>{assert.equal(opts.skipCloud,true);return true;};
   const first=attach();await assert.rejects(attach(),/STALE/);await first;
   await attach();assert.equal(p.handoverEvidence.length,1);
   p.handoverRevision='next';await attach();assert.equal(p.handoverEvidence.length,2);
   assert.equal(p.status,'delivered');assert.equal(ctx.S.tx[0].amount,500);
   assert(!JSON.stringify(p).includes('base64'));
 });
 await check('backup and confirmed restore verify every distinct original, including separate files',async()=>{
   setup();await attach();ctx.proj('p').handoverRevision='second';await attach();
   const raw=await ctx.backupPortableJson(),data=JSON.parse(raw),verified=()=>true;
   const read=(doc,files=[])=>ctx.portableReadback(new Blob([JSON.stringify(doc)]),verified,()=>{},files);
   ctx.portableImageOpens=async()=>true;
   const sha=ctx.proj('p').handoverEvidence[0].sha256;
   assert.deepEqual(Object.keys(data.handoverFiles),[sha]);
   assert.equal((await read(data)).evidence,1);
   const bad=JSON.parse(raw);bad.handoverFiles[sha]=bad.handoverFiles[sha].replace('U2Ft','U2Fu');
   assert.notEqual(bad.handoverFiles[sha],data.handoverFiles[sha]);
   await assert.rejects(read(bad),/EVIDENCE/);
   originals.delete(ctx.evidenceKey(sha));
   const split=JSON.parse(await ctx.backupPortableJson());assert.equal(split.separateHandoverFiles,1);
   await assert.rejects(read(split),/EVIDENCE/);assert.equal((await read(split,[file])).evidence,1);
   ctx.U.sheet={kind:'restore'};ctx.U.rsText=raw;
   assert.equal(await ctx.restoreEvidenceFiles(raw,ctx.restoreParse(bad)),false);
   assert.equal(await ctx.restoreEvidenceFiles(raw,ctx.restoreParse(raw)),true);
   assert(await ctx.evidenceMatches(originals.get(ctx.evidenceKey(sha)),ctx.proj('p').handoverEvidence[0]));
 });
 await check('rollback exports without an evidence envelope require every verified original',async()=>{
   setup();await attach();const raw=ctx.backupJson(),parsed=ctx.restoreParse(raw);
   assert.equal(parsed.separateHandoverFiles,1);
   const sha=ctx.proj('p').handoverEvidence[0].sha256;
   ctx.U.sheet={kind:'restore'};ctx.U.rsText=raw;
   assert.match(ctx.restoreComparisonHtml(),/id="separateEvidence"/);
   originals.delete(ctx.evidenceKey(sha));
   assert.equal(await ctx.restoreEvidenceFiles(raw,parsed),false);
   ctx.U.restoreFiles=[new Blob(['%PDF-1.7 changed %%EOF'],{type:'application/pdf'})];
   assert.equal(await ctx.restoreEvidenceFiles(raw,parsed),false);
   ctx.U.restoreFiles=[file];
   assert.equal(await ctx.restoreEvidenceFiles(raw,parsed),true);
   assert(await ctx.evidenceMatches(originals.get(ctx.evidenceKey(sha)),ctx.proj('p').handoverEvidence[0]));
   const read=doc=>ctx.portableReadback(new Blob([JSON.stringify(doc)]),()=>true,()=>{},[file]);
   const copy=JSON.parse(raw);assert.equal((await read(copy)).evidence,1);
   copy.handoverFiles={};await assert.rejects(read(copy),/EVIDENCE/);
   ctx.resetRestoreSelection();assert.equal(ctx.chosenEvidence().length,0);
 });
 await check('portable verification accepts old payment rows without changing them and rejects invalid amounts',async()=>{
   fixture(false);ctx.portableImageOpens=async()=>true;
   const t=ctx.S.tx[0];t.payments=[{date:'2026-10-12',pay:'transfer',amount:20}];
   const audit=()=>ctx.portableReadback(new Blob([ctx.backupJson()]),()=>true,()=>{});
   assert.equal((await audit()).tx,1);assert.equal(t.payments[0].id,undefined);
   assert(ctx.migrationDrill(ctx.restoreParse(ctx.backupJson())).ok);
   t.payments[0].amount=501;await assert.rejects(audit(),/HEALTH/);
   t.payments[0].amount=20;t.payments[0].date='bad';await assert.rejects(audit(),/HEALTH/);
 });
 await check('only the owner can share, copy or preview portable evidence, including after a role change',async()=>{
   setup();await attach();ctx.S.role='foreman';elements.bkbox.value='';ctx.lastCopy=null;
   await assert.rejects(ctx.backupPortableJson(),/OWNER/);
   for(const mode of ['download','copy','preview'])assert.equal(await ctx.backupPortableAction(mode),false);
   assert.equal(downloaded,null);assert.equal(ctx.lastCopy,null);assert.equal(elements.bkbox.value,'');
   ctx.S.role='owner';const previous=ctx.backupPortableJson;
   try{
     ctx.backupPortableJson=async()=>{ctx.S.role='foreman';return '{}';};
     assert.equal(await ctx.backupPortableAction('download'),false);assert.equal(downloaded,null);
   }finally{ctx.backupPortableJson=previous;ctx.S.role='owner';}
 });
 await check('private R2 round trip, network failure, retry without duplicate upload and stale backup rejection',async()=>{
   setup();const secret='a'.repeat(48),key='b'.repeat(64)+'/20261001/'+'c'.repeat(32);
   storage.set(ctx.CLOUD_ENABLED_NAME,'1');storage.set(ctx.CLOUD_KEY_NAME,secret);
   ctx.verifiedDeviceBackup={state:ctx.S,at:Date.now(),revision:ctx.S.dataRevision,digest:ctx.migrationBusinessDigest(ctx.S),key:secret};
   const sha=await ctx.evidenceHash(file);let uploads=0,gets=0,valid=false;
   ctx.fetch=async(url,opt)=>{
     assert.equal(opt.headers['X-AREA-Ledger-Key'],secret);assert(!url.includes(secret));
     if(opt.method==='POST'){
       uploads++;assert(!opt.body.includes(secret));assert(!opt.body.includes('Synthetic project'));
       return {ok:true,json:async()=>({ok:true,key,indexed:true,mime:file.type,size:file.size,sha256:sha})};
     }
     gets++;if(gets===1)throw Error('offline');
     return {ok:true,headers:new Headers({'content-type':file.type,'content-length':String(file.size)}),
       blob:async()=>valid?file:new Blob(['%PDF-1.7\nSample changed\n%%EOF'],{type:file.type})};
   };
   await assert.rejects(attach(true),/offline/);assert(!ctx.proj('p').handoverEvidence);
   await assert.rejects(attach(true),/CLOUD/);assert(!ctx.proj('p').handoverEvidence);
   valid=true;await attach(true);
   assert.equal(uploads,1);assert.equal(gets,3);assert.equal(ctx.proj('p').handoverEvidence[0].key,key);
   assert(!JSON.stringify(ctx.S).includes(secret));assert(!ctx.evidencePanel(ctx.proj('p')).includes(key));
   await assert.rejects(attach(true),/CONSENT/);
 });
 await check('ledger diff checks identities and payment changes even when totals coincide, without writing',async()=>{
   fixture(false);
   const t=ctx.S.tx[0];t.sub='=SUM(A1)';t.payments=[{id:'part',date:'2026-10-12',pay:'transfer',amount:20}];
   ctx.S.tx.push({id:'old',type:'in',pid:'p',amount:125.15,sub:'<img src=x>'});
   const before=JSON.stringify(ctx.S),incoming=JSON.parse(before);
   incoming.tx[0].payments[0].date='2026-10-13';
   incoming.tx[1].id='new';
   const other=JSON.stringify(incoming),diff=ctx.restoreEntryDiff(ctx.S,incoming);
   assert.deepEqual([diff.missing,diff.changed,diff.added],[1,1,1]);
   assert.equal(diff.rows[0].fields,'การชำระเงิน');
   const markup=ctx.restoreDiffHtml({state:incoming});
   assert(markup.includes('&lt;img src=x&gt;'));assert(!markup.includes('<img'));
   const csv=ctx.restoreDiffCsv(ctx.S,incoming);
   assert.equal(csv.split('\r\n').length,4);assert(csv.includes('"\'=SUM(A1)"'));
   assert(csv.includes('2026-10-12 20.00'));assert(csv.includes('2026-10-13 20.00'));
   assert(!csv.includes('base64'));assert(!csv.includes('photoRef'));
   assert.equal(JSON.stringify(ctx.S),before);assert.equal(JSON.stringify(incoming),other);
   incoming.tx.push(incoming.tx[0]);assert.throws(()=>ctx.restoreEntryDiff(ctx.S,incoming),/DUPLICATE_ID/);
 });
 await check('expanded verified receipts and migrated defaults compare equal, with no duplicate preview data',async()=>{
   fixture();
   const data=await ctx.backupPortableJson(),parsed=ctx.restoreParse(data);
   assert(parsed.ok);assert.equal(ctx.restoreEntryDiff(ctx.S,parsed.state).rows.length,0);
   assert(!data.includes('\n'));assert(!ctx.restoreDiffHtml(parsed).includes(png));
   parsed.state.tx[0].photo=jpg;assert.equal(ctx.restoreEntryDiff(ctx.S,parsed.state).changed,1);
   assert.equal(ctx.restoreParse({...JSON.parse(data),backupFormat:99}).ok,false);
 });
 await check('restore reads are bound to the latest file and exact sheet, including errors and oversize input',async()=>{
   fixture(false);const initial=JSON.stringify(ctx.S),readers=[];
   ctx.FileReader=class{readAsText(file){this.result=file.raw;readers.push(this);}};
   const choose=amount=>{const s=JSON.parse(initial);s.tx[0].amount=amount;ctx.readRestoreFile({size:123,raw:JSON.stringify(s)});};
   ctx.U.sheet={kind:'restore'};choose(111);choose(222);
   readers[1].onload();readers[0].onload();assert.equal(JSON.parse(ctx.U.rsText).tx[0].amount,222);
   ctx.U.confirm='restore';choose(333);assert.equal(ctx.U.rsText,'');assert(!ctx.U.confirm);
   ctx.readRestoreFile({size:21*1024*1024});readers[2].onload();assert.equal(ctx.U.rsText,'');
   choose(444);readers[3].onerror();assert(!ctx.U.restoreReading);assert.equal(ctx.U.rsText,'');
   choose(555);ctx.U.sheet={kind:'restore'};readers[4].onload();assert.equal(ctx.U.rsText,'');
   ctx.resetRestoreSelection();assert.equal(JSON.stringify(ctx.S),initial);
 });
 await check('legacy payment IDs are optional only on the health copy, amounts and links remain checked',async()=>{
   fixture(false);
   const t=ctx.S.tx[0];t.payments=[{date:'2026-10-12',pay:'transfer',amount:20}];
   const initial=JSON.stringify(ctx.S),h=ctx.restoreHealth(ctx.S);
   assert(h.ok);assert.equal(h.legacy,1);assert.equal(JSON.stringify(ctx.S),initial);
   t.payments[0].amount=501;assert.equal(ctx.restoreHealth(ctx.S).ok,false);
   t.payments[0].amount=20;t.pid='missing';assert.equal(ctx.restoreHealth(ctx.S).ok,false);
   t.payments=[null];assert.equal(ctx.restoreParse(initial.replace('"payments":[{','"payments":[null,{')).ok,false);
 });
 await check('delayed clipboard and failed metadata save cannot certify another ledger as backed up',async()=>{
   fixture(false);let finish;
   ctx.doCopy=(id,cb)=>{finish=cb;};
   await ctx.backupPortableAction('copy');ctx.S=JSON.parse(JSON.stringify(ctx.S));ctx.S.tx[0].amount=222;
   await finish();assert(!ctx.S.lastBackup);assert.equal(ctx.S.tx[0].amount,222);
   fixture(false);const state=JSON.stringify(ctx.S);ctx.persist=()=>false;
   assert.equal(await ctx.backupPortableAction('download'),false);
   assert.equal(JSON.stringify(ctx.S),state);
 });
 await check('quota estimates are advisory and missing browser support is safe',async()=>{
   fixture(false);const initial=JSON.stringify(ctx.S);
   assert.equal(ctx.quotaEstimateText({quota:0,usage:0}),'');assert.equal(ctx.quotaEstimateText(null),'');
   assert(ctx.quotaEstimateText({quota:1e8,usage:95e6}).includes('ใกล้เต็ม'));
   assert(!ctx.quotaEstimateText({quota:1e9,usage:1e6}).includes('ใกล้เต็ม'));
   await ctx.showQuotaEstimate();assert.equal(JSON.stringify(ctx.S),initial);
 });
 console.log(n+' portable receipt backup safety tests passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
