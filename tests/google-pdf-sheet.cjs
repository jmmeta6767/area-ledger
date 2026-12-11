const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const script=fs.readFileSync('gateway/src/worker.js','utf8');
const html=fs.readFileSync('gateway/public/index.html','utf8');
const tabs=new Map(),folders={a:[{id:'one',name:'a.pdf'}],b:[]};
const w={URLSearchParams,TextDecoder,googleCleanProject:b=>b.project,googleAccessToken:async()=>'test',
  googleEnsureProjectAssets:async(e,h,p)=>({folderId:p.id,spreadsheetId:p.id,sheetUrl:'sheet-'+p.id}),
  googleJson:async(url,opts)=>{
    if(url.includes('drive/v3/files?'))return {files:folders[new URL(url).searchParams.get('q').split("'")[1]]};
    const id=url.match(/spreadsheets\/([ab])/)[1];
    if(url.includes('?fields='))return {sheets:tabs.has(id)?[{properties:{title:'เอกสาร PDF',sheetId:1}}]:[]};
    if(url.includes('/values/'))return {values:tabs.get(id)};
    for(const r of JSON.parse(opts.body).requests){
      if(r.addSheet)tabs.set(id,[]);
      if(r.appendCells)tabs.get(id).push(...r.appendCells.rows.map(row=>row.values.map(v=>v.userEnteredValue.stringValue)));
    }
  }
};
vm.createContext(w);vm.runInContext(script.slice(script.indexOf('async function googleIndexProjectPdfs'),script.indexOf('async function googleProjectFiles')),w);
(async()=>{
  const sync=id=>w.googleIndexProjectPdfs({},'key',{project:{id}});
  assert.equal((await sync('a')).count,1);
  assert.equal((await sync('a')).count,1);
  assert.equal(tabs.get('a').length,2);
  assert.equal((await sync('b')).count,0);
  const posts=[];let target='b';const st={};
  Object.assign(w,{S:{projects:[{id:'a',name:'A'},{id:'b',name:'B'}]},googleWorkspaceState:()=>st,cloudLedgerKey:()=>'k',render:()=>{},document:{getElementById:id=>id==='pdfSheetTarget'?{value:target}:{files:[]}},cloudGateway:async(m,path,body)=>{posts.push(body.project.id);return {ok:true,data:{ok:true,count:1,sheetUrl:'sheet'}}}});
  vm.runInContext(html.slice(html.indexOf('async function sendProjectPdf'),html.indexOf('function googleFileDataUrl')),w);
  await w.sendProjectPdf();assert.deepEqual(posts,['b']);
  posts.length=0;target='__all__';await w.sendProjectPdf();assert.deepEqual(posts,['a','b']);
  w.document.getElementById=id=>id==='pdfSheetTarget'?{value:'a'}:{files:[{name:'test.pdf',size:20}]};
  w.googleFileDataUrl=async()=>'data:application/pdf;base64,JVBERi0=';
  w.cloudGateway=async(m,path,body)=>{assert.equal(body.name,'test.pdf');assert(body.dataUrl.startsWith('data:application/pdf'));return {ok:true,data:{ok:true,count:1}}};
  await w.sendProjectPdf();assert.match(st.pdfResults[0].message,/1/);
  const original={name:'original.pdf',size:20},attempts=[];
  let failedOnce=false;
  w.document.getElementById=id=>id==='pdfSheetTarget'?{value:'__all__'}:{files:[original]};
  w.cloudGateway=async(m,path,body)=>{
    attempts.push([body.project.id,body.name]);
    if(body.project.id==='b'&&!failedOnce){failedOnce=true;throw Error('network');}
    return {ok:true,data:{ok:true,count:1,sheetUrl:'sheet'}};
  };
  await w.sendProjectPdf();
  assert.deepEqual(Array.from(st.pdfRetry.ids),['b']);
  w.document.getElementById=id=>id==='pdfSheetTarget'?{value:'a'}:{files:[]};
  w.cloudLedgerKey=()=>'different';
  await w.sendProjectPdf(true);
  assert.equal(attempts.length,2);
  w.cloudLedgerKey=()=>'k';
  await w.sendProjectPdf(true);
  assert.deepEqual(attempts,[['a','original.pdf'],['b','original.pdf'],['b','original.pdf']]);
  assert.equal(st.pdfRetry,null);
  assert.equal(st.pdfResults.length,2);
  console.log('PASS single/all project selection, local PDF payload, isolated Drive indexes, empty folder and repeated sync');
})().catch(e=>{console.error(e);process.exitCode=1;});
