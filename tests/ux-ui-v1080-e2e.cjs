/* Synthetic ledger, mocked speech, isolated browser contexts; never connects to a live ledger. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const html=fs.readFileSync('gateway/public/index.html','utf8').replace(/<script\b[^>]*src=[^>]*><\/script>/g,'').replace(/\nboot\(\);/,'\n');
const out=path.resolve(process.env.LAYOUT_OUTPUT||'layout-evidence');fs.mkdirSync(out,{recursive:true});const {fixtureRoute}=require('./helpers/ui-fixture-assets.cjs');const origin='https://ui-ux.test';
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});try{
 for(const width of [320,375,390,430,768,1280]){const context=await browser.newContext({viewport:{width,height:844},isMobile:width<768,hasTouch:true,serviceWorkers:'block'}),page=await context.newPage();await page.route('**/*',fixtureRoute(origin,html));await page.goto(origin);await page.evaluate(()=>{S=emptyState();S.ui.wallpaper=false;S.projects=[{id:'p',name:'โครงการทดสอบข้อความยาวสำหรับตรวจทุกหน้าของระบบ',status:'active',contract:90000,budget:60000}];S.tx=[{id:'qa',pid:'p',type:'out',amount:54000,date:'2026-10-17',cat:'ค่าแรง',sub:'ค่าแรงงานหลังคา',partner:'ช่างทดสอบ',paid:true,pay:'transfer'}];S.boq=[{id:'b',pid:'p',name:'งานโครงหลังคา',qty:1,price:54000,unit:'งาน',cat:'ค่าแรง'}];U.draft=newDraft('out','p');});
 for(const view of ['home','list','add','projects','project','boq','due','guarantees','report','print','docs','procurement','doclist','quoteprint','profile']){await page.evaluate(view=>{U.view=view;U.pid='p';U.boqProjectPid='p';U.sheet=null;render();scrollTo(0,0);},view);assert.equal(await page.evaluate(()=>document.body.dataset.view),view);const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);assert(overflow<=1,`${view} ${width}: horizontal overflow ${overflow}`);if(view==='profile'){assert.equal(await page.locator('.app-social-topbar').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)',view+' profile controls float over the cover');}else assert.equal(await page.locator('.app-social-topbar').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(8, 63, 121)',view);if(width===390)await page.screenshot({path:path.join(out,'v1080-'+view+'.png')});}
 await page.evaluate(()=>{U.view='add';U.sheet=null;U.draft=newDraft('out','p');U.draft.date='2026-10-17';U.draft.partner='ช่างทดสอบ';delete window.SpeechRecognition;window.testSpeechConstructed=0;window.webkitSpeechRecognition=function(){window.testSpeechConstructed++;window.testRecognition=this;this.active=false;this.start=()=>{if(this.active)throw Error('recognizer still connected');this.active=true;this.onstart?.();};this.stop=()=>setTimeout(()=>{this.active=false;this.onend?.();},150);this.abort=()=>{this.active=false;};};render();});
 for(const text of ['ค่าทราย 500','ค่าทราย 650','ค่าแรงงานโครงหลังคา 54,000','แก้ยอดเป็น 53,000','เปลี่ยนรายการเป็น ค่าแรงติดตั้งหลังคา']){await page.waitForFunction(()=>!U.expenseVoiceEnding);await page.locator('[data-act=expenseVoiceStart]').click();await page.waitForFunction(()=>!!U.expenseVoiceRecognition);await page.evaluate(text=>{testRecognition.onresult({results:[[{transcript:text}]]});setTimeout(()=>{testRecognition.active=false;testRecognition.onend?.();},150);},text);await page.waitForFunction(()=>!U.expenseVoiceEnding);assert.equal(await page.evaluate(()=>!!U.expenseVoiceRecognition),false);if(text==='ค่าทราย 500'||text==='ค่าทราย 650'){assert.equal(await page.locator('#amt').inputValue(),text.endsWith('500')?'500':'650');assert.equal(await page.evaluate(()=>U.draft.sub),'ทราย');assert.equal(await page.evaluate(()=>U.draft.cat),'ค่าของ');}}
 await page.locator('#amt').focus();await page.waitForFunction(()=>!U.expenseVoiceEnding);assert.equal(await page.evaluate(()=>document.activeElement.id),'amt','late end must not rerender and steal field focus');assert.equal(await page.evaluate(()=>testSpeechConstructed),5);
 assert.equal(await page.locator('#amt').inputValue(),'53000');assert.equal(await page.evaluate(()=>U.draft.sub),'ค่าแรงติดตั้งหลังคา');assert.equal(await page.evaluate(()=>U.draft.partner),'ช่างทดสอบ');assert.equal(await page.evaluate(()=>S.tx.length),1);assert(await page.getByText('เปลี่ยนรายการเป็น ค่าแรงติดตั้งหลังคา',{exact:true}).isVisible());
 const rects=await page.evaluate(()=>{const a=document.querySelector('#amt').getBoundingClientRect(),m=document.querySelector('[data-act=expenseVoiceStart]').getBoundingClientRect();return {amountBottom:a.bottom,micTop:m.top,width:m.width,height:m.height};});assert(rects.micTop>=rects.amountBottom);assert(rects.width>=44&&rects.height>=44);
 if(width===390){await page.waitForFunction(()=>!document.querySelector('.toast'));await page.screenshot({path:path.join(out,'v1080-voice-edited.png')});}
 await page.evaluate(()=>{window.previousDraft=U.draft;U.draft=newDraft('out','p');render();});
 for(const amount of [800,900]){await page.waitForFunction(()=>!U.expenseVoiceEnding);await page.locator('[data-act=expenseVoiceStart]').click();await page.waitForFunction(()=>U.expenseVoiceState==='listening');await page.evaluate(amount=>{testRecognition.onresult({results:[[{transcript:'ค่าทราย '+amount}]]});setTimeout(()=>{testRecognition.active=false;testRecognition.onend?.();},150);},amount);await page.waitForFunction(()=>!U.expenseVoiceEnding);assert.equal(await page.locator('#amt').inputValue(),String(amount));}
 await page.waitForFunction(()=>!U.expenseVoiceEnding);assert.equal(await page.evaluate(()=>testSpeechConstructed),7);await page.evaluate(()=>{U.draft=previousDraft;render();});
 for(const enabled of [false,true]){await page.evaluate(enabled=>{U.sheet={kind:'backup'};cloudSyncInfo=()=>({enabled,label:enabled?'ซิงก์แล้ว':'ปิด',key:'',meta:{hit:enabled,revision:2,savedAt:'2026-10-17'}});render();},enabled);assert.equal(await page.locator('.backup-section').count(),4);assert.equal(await page.locator('[data-act=storagePrepare]').count(),1);assert.equal(await page.locator('#bkbox').count(),1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert(await page.locator('[data-act=backupFile]').isVisible());await page.locator('[data-act=restoreOpen]').scrollIntoViewIfNeeded();assert(await page.locator('[data-act=restoreOpen]').isVisible());if(width===390){await page.locator('.master-sheet').evaluate(el=>{el.scrollTop=0;});await page.screenshot({path:path.join(out,'v1080-backup-'+enabled+'.png')});}}
 await page.evaluate(()=>{document.execCommand=()=>false;Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true});});await page.locator('[data-act=copyBk]').click();assert(await page.locator('#bkbox').isVisible(),'manual clipboard fallback must expose the backup text');assert.equal(JSON.parse(await page.locator('#bkbox').inputValue()).state.tx.length,1);await page.locator('[data-act=restoreOpen]').click();assert.equal(await page.locator('#restoreFile').count(),1);assert(await page.locator('label[for=restoreFile]').isVisible());assert.equal(await page.evaluate(()=>S.tx.length),1);
 await page.evaluate(()=>{U.sheet={kind:'googleWorkspace',pid:'p'};U.googleWorkspace={loading:false,status:{configured:true,connected:false},error:''};window.googleStateBefore=JSON.stringify(S);window.googleCalls=0;window.googleKeyBefore=cloudLedgerKey(true);cloudGateway=async(method,path)=>{if(path.startsWith('/v1/google/status')){googleCalls++;return {ok:true,data:{configured:true,connected:true,email:'synthetic@example.test'}};}throw Error('Unexpected mutation');};sessionStorage.setItem('area-ledger-google-return-pid','p');render();window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
 await page.waitForFunction(()=>U.googleWorkspace.status?.connected&&!U.googleWorkspace.loading);assert.equal(await page.evaluate(()=>sessionStorage.getItem('area-ledger-google-return-pid')),null);assert.equal(await page.evaluate(()=>cloudLedgerKey(false)===googleKeyBefore&&JSON.stringify(S)===googleStateBefore),true);assert(await page.getByText('เชื่อมแล้ว',{exact:true}).isVisible());await page.locator('[data-act=googleWorkspaceRefresh]').click();await page.waitForFunction(()=>googleCalls>=2&&!U.googleWorkspaceReturnBusy);assert.equal(await page.evaluate(()=>U.sheet.pid),'p');
 await page.evaluate(()=>{cloudGateway=async(method,path,body)=>{if(path==='/v1/google/sync'){window.financialSyncPayload=body;return {ok:true,data:{verification:{matched:true,counts:{boq:1,expenses:1,income:0}},lastSyncAt:'2026-10-17T09:00:00Z',sheetUrl:'https://docs.google.com/spreadsheets/d/synthetic/edit',driveUrl:'https://drive.google.com/drive/folders/synthetic'}};}return {ok:true,data:U.googleWorkspace.status};};});
 await page.locator('[data-act=googleWorkspaceSync]').click();await page.waitForFunction(()=>!!window.financialSyncPayload&&!U.googleWorkspace.syncBusy);assert.equal(await page.evaluate(()=>financialSyncPayload.rows.length),1);assert.equal(await page.evaluate(()=>U.googleWorkspace.error),'');assert(await page.locator('.google-sync-receipt:not(.pending)').isVisible());assert.equal(await page.evaluate(()=>financialSyncPayload.finance.expenses.length),2);assert.equal(await page.evaluate(()=>financialSyncPayload.finance.costs.find(r=>r[0]==='ต้นทุนรวม')[1]),54000);assert.equal(await page.evaluate(()=>JSON.stringify(S)===googleStateBefore),true);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);if(width===390){await page.locator('.master-sheet').evaluate(el=>{el.scrollTop=0;});await page.screenshot({path:path.join(out,'v1084-google-finance.png')});}
 await page.evaluate(()=>{S.projects.push({id:'q',name:'โครงการสอง',status:'active'},{id:'waiting',name:'รอเริ่ม',status:'waiting'},{id:'delivered',name:'ส่งมอบ',status:'delivered'},{id:'closed',name:'ปิด',status:'closed'});window.bulkLedgerBefore=JSON.stringify(S);window.bulkCalls=[];window.failSecond=true;cloudGateway=async(method,path,body)=>{bulkCalls.push(body.project.id);if(body.project.id==='q'&&failSecond)return {ok:false,data:{error:'GOOGLE_API_503'}};return {ok:true,data:{verification:{matched:true,counts:{boq:body.rows.length,expenses:body.finance.expenses.length-1,income:body.finance.income.length-1,organizationExpenses:(body.finance.organizationExpenses||[[]]).length-1}},sheetUrl:'https://docs.google.com/spreadsheets/d/'+body.project.id+'/edit',lastSyncAt:'synthetic'}};};render();});
  await page.locator('[data-act=googleWorkspaceScope][data-v=active]').click();assert.equal(await page.locator('[data-act=googleWorkspaceScope][data-v=active]').getAttribute('aria-pressed'),'true');await page.locator('[data-act=googleWorkspaceSync]').click();await page.waitForFunction(()=>!U.googleWorkspace.bulkSyncBusy&&U.googleWorkspace.bulkSyncResults?.length===3);assert.deepEqual(await page.evaluate(()=>bulkCalls),['p','q','__organization__']);assert(await page.locator('[data-act=googleWorkspaceRetryFailed]').isVisible());await page.evaluate(()=>{failSecond=false;});await page.locator('[data-act=googleWorkspaceRetryFailed]').click();await page.waitForFunction(()=>!U.googleWorkspace.bulkSyncBusy&&U.googleWorkspace.bulkSyncResults.every(x=>x.state==='success'));assert.deepEqual(await page.evaluate(()=>bulkCalls),['p','q','__organization__','q']);assert.equal(await page.evaluate(()=>JSON.stringify(S)===bulkLedgerBefore),true);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.equal(await page.locator('.google-workspace-sheet .stack').evaluate(el=>getComputedStyle(el).position),'static');if(width===390){await page.locator('.google-sync-results').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'v1085-all-active.png')});}
 await page.evaluate(()=>{bulkCalls=[];});await page.locator('[data-act=googleWorkspaceScope][data-v=all]').click();
 assert.equal(await page.locator('.sheet-scope-grid button').count(),6);
 assert.match(await page.locator('.google-sync-scope').innerText(),/5 โครงการ/);
 if(width===390){await page.locator('.sheet-scope-grid').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'sheets-scope.png')});}
 await page.locator('[data-act=googleWorkspaceSync]').click();
 await page.waitForFunction(()=>!U.googleWorkspace.bulkSyncBusy&&U.googleWorkspace.bulkSyncResults?.length===6&&U.googleWorkspace.bulkSyncResults.every(x=>x.state==='success'));
 assert.deepEqual(await page.evaluate(()=>bulkCalls.slice().sort()),['__organization__','closed','delivered','p','q','waiting']);
 assert(await page.evaluate(()=>JSON.stringify(S)===bulkLedgerBefore&&document.documentElement.scrollWidth<=innerWidth+1));
 await page.evaluate(()=>{U.sheet=null;U.view='home';U.homePid='__all';U.homeOpen={projects:true};
   S.projects=[{id:'p',name:'สัญญาแรก',contract:500000,status:'active',remainingCost:10000},{id:'q',name:'ส่งมอบแล้ว',contract:1500000,status:'delivered',remainingCost:250000}];
   S.tx=[{id:'one',pid:'p',type:'out',amount:520000,paid:false},{id:'two',pid:'q',type:'out',amount:1000000,paid:true}];
   window.marginBefore=JSON.stringify(S);render();});
 const panel=page.locator('.margin-panel');
 // Open summaries can be outside the viewport after changing from the Sheets dialog.
 await panel.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await page.waitForFunction(()=>document.querySelector('.margin-panel')?.getBoundingClientRect().height>0);
 assert.match(await panel.innerText(),/11[.]00%/);
 await page.locator('[data-act=marginScope][data-v=active]').click();assert.match(await panel.innerText(),/-6[.]00%/);
 await page.locator('[data-act=marginScope][data-v=waiting]').click();assert.match(await panel.innerText(),/ยังประเมินไม่ได้/);
 await page.locator('[data-act=marginScope][data-v=all]').click();
 assert(await page.evaluate(()=>JSON.stringify(S)===marginBefore&&document.documentElement.scrollWidth<=innerWidth+1));
 if(width===390){await panel.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await page.screenshot({path:path.join(out,'forecast-weighted.png'),animations:'disabled'});}
 // Isolate all uploads and storage from the cloud and from earlier fixture edits.
 await page.reload();
 await page.evaluate(()=>{
   localStorage.clear();committedState='';S=emptyState();S.ui.wallpaper=false;
   S.projects=[{id:'p',name:'งานส่งมอบสำหรับทดสอบ',contract:500000,status:'active'}];
   S.tx=[{id:'ap',pid:'p',type:'out',amount:300000,paid:false,date:today(),cat:'ค่าแรง'}];
   U.pid='p';U.view='project';U.sheet=null;render();
 });
 await page.locator('[data-act=estimateOpen]').click();
 await page.locator('#remainingCost').fill('100000');
 await page.locator('#marginTarget').fill('25');
 await page.locator('#estimateNote').fill('ราคาวัสดุล่าสุด');
 assert.match(await page.locator('#estimatePreview').innerText(),/ต่ำกว่าเป้า 5.00/);
 await page.locator('[data-act=estimateSave]').click();
 await page.waitForFunction(()=>!U.sheet&&proj('p').marginTarget===25);
 await page.locator('[data-act=handoverOpen]').click();
 await page.locator('[data-act=handoverConfirm]').click();
 await page.locator('.ledger-evidence summary').click();
 const file={name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n%Synthetic\n%%EOF')};
 await page.locator('#evidenceFile').setInputFiles(file);
 await page.locator('[data-act=evidenceSave]').click();
 await page.waitForFunction(()=>document.querySelector('#evidenceStatus')?.textContent.includes('ในเครื่อง'),null,{timeout:6000}).catch(async e=>{throw new Error((await page.locator('#evidenceStatus').textContent())+' '+e.message);});
 assert.equal(await page.locator('[data-act=evidenceDownload]').count(),1);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 if(width===390){
   await page.locator('.ledger-evidence').scrollIntoViewIfNeeded();
   await page.screenshot({path:path.join(out,'handover-evidence.png'),animations:'disabled'});
   await page.evaluate(async()=>{
     const canvas=document.createElement('canvas');canvas.width=20;canvas.height=20;
     const png=await new Promise(r=>canvas.toBlob(r,'image/png'));
     await evidenceAttach('p',png,2,false,()=>true);
   });
 }
 await page.reload();
 const checked=await page.evaluate(async()=>{
   committedState=localStorage.getItem(KEY);S=JSON.parse(committedState);
   const raw=await backupPortableJson(),parsed=restoreParse(raw);
   const count=await portableReadback(new Blob([raw]),()=>true,()=>{});
   const ref=evidenceRows(proj('p'))[0],key=evidenceKey(ref.sha256);
   await idbDelete(key);
   U.sheet={kind:'restore'};U.rsText=raw;
   const restored=await restoreEvidenceFiles(raw,parsed);
   return [count.evidence,restored,await evidenceMatches(await idbRead(key),ref),S.tx[0].amount,proj('p').status,committedState.includes('base64,')];
 });
 assert.deepEqual(checked,[width===390?2:1,true,true,300000,'delivered',false]);
 console.log('PASS target, handover, IndexedDB, reload, portable evidence and restore at',width);
 await require('./ledger-mobile-tasks.cjs')(page,width,out);
 await require('./ledger-restore-review.cjs')(page,width,out);
 await require('./ledger-profit-insights.cjs')(page,width,out);
 await require('./ledger-forecast-report.cjs')(page,width);
 await require('./income-report-pdf.cjs')(page,width);
 await require('./document-workflow.cjs')(page,width);
 await require('./purchase-review.cjs')(page,width);
 await require('./company-operations.cjs')(page,width,out);
 await require('./rental-workflow.cjs')(page,width);
 await require('./rental-report-ui.cjs')(page,width,out);
 await require('./ledger-navigation-directory.cjs')(page,width,out);
 await context.close();console.log('PASS v1080 all 15 views, repeat field edits, scan/mic placement and backup at',width);
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
