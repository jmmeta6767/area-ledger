const MAX_BODY_BYTES=3*1024*1024,MAX_PROVIDER_BYTES=256*1024,MAX_LEDGER_BYTES=12*1024*1024,LEDGER_CHUNK_BYTES=64*1024,MAX_FILE_BYTES=4*1024*1024,WINDOW_MS=60_000,PROTOCOL_VERSION='1';
const buckets=new Map(),idempotency=new Map();
function requestId(r){const x=r.headers.get('X-AREA-Request-ID')||'';return /^[A-Za-z0-9._:-]{8,96}$/.test(x)?x:crypto.randomUUID();}
function json(data,status=200,origin='',rid=''){const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin','X-AREA-Gateway-Version':PROTOCOL_VERSION};if(rid)headers['X-AREA-Request-ID']=rid;if(origin){headers['Access-Control-Allow-Origin']=origin;headers['Access-Control-Allow-Methods']='GET, PUT, POST, OPTIONS';headers['Access-Control-Allow-Headers']='Content-Type, X-AREA-Gateway-Version, X-AREA-Request-ID, X-AREA-Ledger-Key';headers['Access-Control-Expose-Headers']='X-AREA-Gateway-Version, X-AREA-Request-ID';headers['Access-Control-Max-Age']='600';}return new Response(status===204?null:JSON.stringify(data),{status,headers});}
function allowedOrigins(env){return String(env.ALLOWED_ORIGINS||'').split(',').map(x=>x.trim()).filter(Boolean);}
function corsOrigin(r,env){const o=r.headers.get('Origin')||'';if(!o)return '';const self=new URL(r.url).origin;return o===self||allowedOrigins(env).includes(o)?o:'';}
function protocolOk(r){return r.headers.get('X-AREA-Gateway-Version')===PROTOCOL_VERSION;}
function ledgerAccessKey(r){const k=String(r.headers.get('X-AREA-Ledger-Key')||'').trim();return /^[A-Za-z0-9_-]{32,128}$/.test(k)?k:'';}
async function sha256Hex(text){const b=new TextEncoder().encode(String(text||'')),h=await crypto.subtle.digest('SHA-256',b);return Array.from(new Uint8Array(h)).map(x=>x.toString(16).padStart(2,'0')).join('');}
const LEDGER_COLLECTIONS=['projects','tx','boq','guarantees','loans','materialApprovals','siteEvents','contractChanges','timeExtensions','accountingPeriods','bankReconciliations','auditLog','manualJournals','chartAccounts','quotes','bills','receipts','inventoryItems','inventoryMovements','businessAssets','leaseContracts'];
function d1Ready(env){return !!(env&&env.LEDGER_DB&&typeof env.LEDGER_DB.prepare==='function'&&typeof env.LEDGER_DB.batch==='function');}
function canonicalValue(v){if(Array.isArray(v))return v.map(canonicalValue);if(v&&typeof v==='object'){const o={};Object.keys(v).sort().forEach(k=>{o[k]=canonicalValue(v[k]);});return o;}return v;}
function d1StateParts(state){const meta={},collections={};Object.keys(state||{}).forEach(k=>{if(LEDGER_COLLECTIONS.indexOf(k)<0)meta[k]=state[k];});LEDGER_COLLECTIONS.forEach(k=>{collections[k]=Array.isArray(state&&state[k])?state[k]:[];});return {meta,collections};}
async function d1SemanticChecksum(state){return sha256Hex(JSON.stringify(canonicalValue(d1StateParts(state))));}
function d1JsonChunks(list,maxBytes){maxBytes=maxBytes||500000;const out=[];let cur=[],bytes=2,enc=new TextEncoder();for(const item of list||[]){const text=JSON.stringify(item),n=enc.encode(text).byteLength+(cur.length?1:0);if(cur.length&&bytes+n>maxBytes){out.push(cur);cur=[];bytes=2;}cur.push(item);bytes+=n;}if(cur.length)out.push(cur);return out;}
async function d1LedgerStatus(env,ledgerHash){
  if(!d1Ready(env))return {ok:false,configured:false,error:'D1_NOT_CONFIGURED'};
  try{const row=await env.LEDGER_DB.prepare('SELECT revision,checksum,semantic_checksum AS semanticChecksum,updated_at AS updatedAt,saved_at AS savedAt,entity_count AS entityCount,schema_version AS schemaVersion FROM ledger_meta WHERE ledger_hash=? LIMIT 1').bind(ledgerHash).first();return {ok:true,configured:true,hit:!!row,meta:row||null};}
  catch(e){return {ok:false,configured:true,error:'D1_SCHEMA_NOT_READY'};}
}
async function d1MirrorLedger(env,ledgerHash,state,sourceMeta){
  if(!d1Ready(env))return {ok:false,configured:false,error:'D1_NOT_CONFIGURED'};
  const parts=d1StateParts(state),semantic=await d1SemanticChecksum(state),entityCount=LEDGER_COLLECTIONS.reduce((n,k)=>n+parts.collections[k].length,0),savedAt=String(sourceMeta&&sourceMeta.savedAt||new Date().toISOString()),revision=Math.max(0,+state.dataRevision||+(sourceMeta&&sourceMeta.revision)||0),updatedAt=Math.max(0,+state.updatedAt||+(sourceMeta&&sourceMeta.updatedAt)||0),sourceChecksum=String(sourceMeta&&sourceMeta.checksum||await sha256Hex(JSON.stringify(state)));
  const stmts=[
    env.LEDGER_DB.prepare('INSERT INTO ledger_meta (ledger_hash,revision,checksum,semantic_checksum,updated_at,saved_at,state_meta_json,entity_count,schema_version) VALUES (?,?,?,?,?,?,?,?,1) ON CONFLICT(ledger_hash) DO UPDATE SET revision=excluded.revision,checksum=excluded.checksum,semantic_checksum=excluded.semantic_checksum,updated_at=excluded.updated_at,saved_at=excluded.saved_at,state_meta_json=excluded.state_meta_json,entity_count=excluded.entity_count,schema_version=excluded.schema_version').bind(ledgerHash,revision,sourceChecksum,semantic,updatedAt,savedAt,JSON.stringify(parts.meta),entityCount),
    env.LEDGER_DB.prepare('DELETE FROM ledger_entities WHERE ledger_hash=?').bind(ledgerHash)
  ];
  for(const kind of LEDGER_COLLECTIONS){let ord=0;for(const chunk of d1JsonChunks(parts.collections[kind],500000)){stmts.push(env.LEDGER_DB.prepare("INSERT INTO ledger_entities (ledger_hash,kind,entity_id,pid,data_json,ord) SELECT ?,?,CAST(json_extract(value,'$.id') AS TEXT),NULLIF(CAST(json_extract(value,'$.pid') AS TEXT),''),value,CAST(key AS INTEGER)+? FROM json_each(?)").bind(ledgerHash,kind,ord,JSON.stringify(chunk)));ord+=chunk.length;}}
  if(stmts.length>48)return {ok:false,configured:true,error:'D1_MIRROR_TOO_MANY_BATCHES',statements:stmts.length,entityCount};
  try{await env.LEDGER_DB.batch(stmts);return {ok:true,configured:true,hit:true,meta:{revision,checksum:sourceChecksum,semanticChecksum:semantic,updatedAt,savedAt,entityCount,schemaVersion:1},statements:stmts.length};}
  catch(e){return {ok:false,configured:true,error:'D1_MIRROR_FAILED'};}
}
async function d1ReadLedger(env,ledgerHash){
  if(!d1Ready(env))return {ok:false,configured:false,error:'D1_NOT_CONFIGURED'};
  try{
    const meta=await env.LEDGER_DB.prepare('SELECT revision,checksum,semantic_checksum AS semanticChecksum,updated_at AS updatedAt,saved_at AS savedAt,state_meta_json AS stateMetaJson,entity_count AS entityCount,schema_version AS schemaVersion FROM ledger_meta WHERE ledger_hash=? LIMIT 1').bind(ledgerHash).first();
    if(!meta)return {ok:true,configured:true,hit:false,state:null,meta:null};
    const q=await env.LEDGER_DB.prepare('SELECT kind,data_json AS dataJson,ord FROM ledger_entities WHERE ledger_hash=? ORDER BY kind,ord').bind(ledgerHash).all(),state=JSON.parse(meta.stateMetaJson||'{}');
    LEDGER_COLLECTIONS.forEach(k=>{state[k]=[];});
    for(const row of (q&&q.results)||[]){if(LEDGER_COLLECTIONS.indexOf(row.kind)<0)continue;state[row.kind].push(JSON.parse(row.dataJson));}
    const semantic=await d1SemanticChecksum(state);if(semantic!==String(meta.semanticChecksum||''))return {ok:false,configured:true,error:'D1_CHECKSUM_MISMATCH',meta:{revision:meta.revision,entityCount:meta.entityCount}};
    return {ok:true,configured:true,hit:true,state,meta:{revision:meta.revision,checksum:meta.checksum,semanticChecksum:meta.semanticChecksum,updatedAt:meta.updatedAt,savedAt:meta.savedAt,entityCount:meta.entityCount,schemaVersion:meta.schemaVersion}};
  }catch(e){return {ok:false,configured:true,error:'D1_READ_FAILED'};}
}
async function d1ReconcileDiff(durableState,d1State){
  const a=d1StateParts(durableState||{}),b=d1StateParts(d1State||{}),collections={};let mismatchCount=0;
  for(const kind of LEDGER_COLLECTIONS){const ac=a.collections[kind].length,bc=b.collections[kind].length,ah=await sha256Hex(JSON.stringify(canonicalValue(a.collections[kind]))),bh=await sha256Hex(JSON.stringify(canonicalValue(b.collections[kind]))),matched=ah===bh;collections[kind]={durableCount:ac,d1Count:bc,matched};if(!matched)mismatchCount++;}
  const am=await sha256Hex(JSON.stringify(canonicalValue(a.meta))),bm=await sha256Hex(JSON.stringify(canonicalValue(b.meta))),metaMatched=am===bm;if(!metaMatched)mismatchCount++;
  return {matched:mismatchCount===0,mismatchCount,metaMatched,collections};
}

function googleConfigured(env){return !!(d1Ready(env)&&String(env.GOOGLE_CLIENT_ID||'').trim()&&String(env.GOOGLE_CLIENT_SECRET||'').trim()&&String(env.GOOGLE_TOKEN_KEY||'').length>=24);}
function b64urlBytes(bytes){let s='';const a=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);for(let i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function b64urlDecode(s){s=String(s||'').replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const b=atob(s),a=new Uint8Array(b.length);for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a;}
async function googleCryptoKey(env){const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(env.GOOGLE_TOKEN_KEY||'')));return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);}
async function googleEncrypt(env,text){const iv=new Uint8Array(12);crypto.getRandomValues(iv);const key=await googleCryptoKey(env),ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(String(text||'')));return b64urlBytes(iv)+'.'+b64urlBytes(ct);}
async function googleDecrypt(env,value){const p=String(value||'').split('.');if(p.length!==2)throw Error('GOOGLE_TOKEN_INVALID');const key=await googleCryptoKey(env),iv=b64urlDecode(p[0]),ct=b64urlDecode(p[1]),plain=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,ct);return new TextDecoder().decode(plain);}
function googleReturnUrl(request,value,env){let u;try{u=new URL(String(value||''),request.url);}catch(_){return '';}const self=new URL(request.url).origin;if(u.origin!==self&&!allowedOrigins(env).includes(u.origin))return '';if(!/^https?:$/.test(u.protocol))return '';return u.toString();}
async function googlePkceChallenge(verifier){const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));return b64urlBytes(h);}
async function googleConnection(env,ledgerHash){if(!d1Ready(env))return null;try{return await env.LEDGER_DB.prepare('SELECT email,refresh_token_enc AS refreshTokenEnc,scopes,root_drive_folder_id AS rootDriveFolderId,connected_at AS connectedAt,updated_at AS updatedAt FROM google_connections WHERE ledger_hash=? LIMIT 1').bind(ledgerHash).first();}catch(_){throw Error('GOOGLE_CONNECTION_READ_FAILED');}}
async function googleProjectLink(env,ledgerHash,pid){try{return await env.LEDGER_DB.prepare('SELECT project_id AS projectId,project_name AS projectName,drive_folder_id AS driveFolderId,spreadsheet_id AS spreadsheetId,drive_url AS driveUrl,sheet_url AS sheetUrl,last_sync_hash AS lastSyncHash,last_sync_at AS lastSyncAt,updated_at AS updatedAt FROM google_project_links WHERE ledger_hash=? AND project_id=? LIMIT 1').bind(ledgerHash,pid).first();}catch(_){return null;}}
async function googleAccessToken(env,ledgerHash){
  const conn=await googleConnection(env,ledgerHash);if(!conn||!conn.refreshTokenEnc)throw Error('GOOGLE_NOT_CONNECTED');
  const refresh=await googleDecrypt(env,conn.refreshTokenEnc),body=new URLSearchParams({client_id:String(env.GOOGLE_CLIENT_ID),client_secret:String(env.GOOGLE_CLIENT_SECRET),refresh_token:refresh,grant_type:'refresh_token'});
  const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});let data={};try{data=await res.json();}catch(_){}
  if(!res.ok||!data.access_token)throw Error('GOOGLE_TOKEN_REFRESH_FAILED');return String(data.access_token);
}
async function googleJson(url,opt){
  const r=await fetch(url,opt||{});let d={};try{d=await r.json();}catch(_){}
  if(!r.ok){const e=new Error('GOOGLE_API_'+r.status);e.data=d;throw e;}return d;
}
async function googleCreateFolder(token,name,parents){
  const body={name:cleanFileMeta(name,120)||'AREA Ledger',mimeType:'application/vnd.google-apps.folder'};if(parents&&parents.length)body.parents=parents;
  return googleJson('https://www.googleapis.com/drive/v3/files?fields=id%2CwebViewLink',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
}
async function googleEnsureRootFolder(env,ledgerHash,conn,token){
  if(conn&&conn.rootDriveFolderId)return conn.rootDriveFolderId;
  const f=await googleCreateFolder(token,'AREA Ledger',[]),now=new Date().toISOString();
  await env.LEDGER_DB.prepare('UPDATE google_connections SET root_drive_folder_id=?,updated_at=? WHERE ledger_hash=?').bind(f.id,now,ledgerHash).run();return f.id;
}
function googleCleanProject(body){
   const p=body&&body.project||{},id=cleanFileMeta(p.id,160),name=cleanFileMeta(p.name,180),scope=body&&body.scope==='organization'?'organization':'project';if(!id||!name||scope==='organization'&&id!=='__organization__'||scope==='project'&&id==='__organization__')throw Error('GOOGLE_PROJECT_INVALID');
   const rows=Array.isArray(body&&body.rows)?body.rows:[];if(rows.length>1500)throw Error('GOOGLE_SYNC_TOO_LARGE');return {id,name,scope,rows,finance:googleCleanFinance(body&&body.finance,scope)};
 }
function googleCleanFinance(finance,scope){
   if(finance===undefined)return null;if(!finance||finance.version!==1)throw Error('GOOGLE_FINANCE_INVALID');const out={version:1};
   for(const [key,width,max] of [['expenses',15,10001],['income',15,10001],['costs',3,1001],['profit',3,1001]]){const rows=finance[key];if(!Array.isArray(rows)||!rows.length||rows.length>max)throw Error(rows&&rows.length>max?'GOOGLE_SYNC_TOO_LARGE':'GOOGLE_FINANCE_INVALID');out[key]=rows.map(row=>{if(!Array.isArray(row)||row.length!==width)throw Error('GOOGLE_FINANCE_INVALID');return row.map(value=>{if(typeof value==='number'&&Number.isFinite(value))return value;if(typeof value==='string'&&value.length<=4000)return value;throw Error('GOOGLE_FINANCE_INVALID');});});}
   if(scope==='organization'){for(const [key,width,max] of [['organizationExpenses',12,10001],['organizationSummary',3,1001]]){const rows=finance[key];if(!Array.isArray(rows)||!rows.length||rows.length>max)throw Error(rows&&rows.length>max?'GOOGLE_SYNC_TOO_LARGE':'GOOGLE_FINANCE_INVALID');out[key]=rows.map(row=>{if(!Array.isArray(row)||row.length!==width)throw Error('GOOGLE_FINANCE_INVALID');return row.map(value=>{if(typeof value==='number'&&Number.isFinite(value))return value;if(typeof value==='string'&&value.length<=4000)return value;throw Error('GOOGLE_FINANCE_INVALID');});});}}
   return out;
 }
// Presentation only. Snapshot values retain their existing accounting owners.
function googlePresentationTabs(project,tabs,at=new Date()){
  const result=tabs.map(tab=>{
    if(!['ค่าใช้จ่าย','รายรับ'].includes(tab.title))return tab;
    const order=[0,1,2,3,4,11,12,9,10,5,6,7,8,13,14];
    return {...tab,values:tab.values.map(row=>order.map(i=>row[i]))};
  });
  if(project.finance){
    const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(at);
    if(project.scope==='organization')result.unshift({title:'ภาพรวมกิจการ',values:[['AREA Ledger','ภาพรวมกิจการ',''],['ขอบเขต','ค่าใช้จ่ายองค์กร','แยกจากต้นทุนโครงการ'],['งวดข้อมูล',project.finance.organizationSummary[1][1]||'',''],['ซิงค์ล่าสุด',time,'เวลาไทย (UTC+7)'],['แหล่งข้อมูล','AREA Ledger','แก้ข้อมูลในแอปแล้วซิงค์ใหม่ ข้อมูลในชีทไม่ส่งกลับเข้าแอป'],...project.finance.organizationSummary]});
    else result.unshift({title:'ภาพรวมโครงการ',values:[['AREA Ledger','ภาพรวมโครงการ',''],['โครงการ',project.name,''],['ซิงค์ล่าสุด',time,'เวลาไทย (UTC+7)'],['แหล่งข้อมูล','AREA Ledger','แก้ข้อมูลในแอปแล้วซิงค์ใหม่ ข้อมูลในชีทไม่ส่งกลับเข้าแอป'],['รายการ','จำนวนเงิน (บาท)','ความหมาย'],...project.finance.profit.slice(1).map(row=>[row[0],row[1]===''?'รอรับรายได้':row[1],row[2]]),['การอ่านต้นทุน','','เงินประกันทั้งหมดเป็นยอดอ้างอิง ไม่ให้นำมาบวกซ้ำกับต้นทุนรวม'],['ดูรายการเงินจริง','ค่าใช้จ่าย / รายรับ','กรองตามวันที่ หมวด ผู้รับเงิน และสถานะ'],['ดูแผนและประมาณการ','BOQ / สรุปหมวด / ค่าวัสดุ / ค่าแรง','BOQ เป็นแผน ไม่ใช่รายจ่ายที่บันทึกจริง']]});
  }
  if(project.finance){const order=project.scope==='organization'?['ภาพรวมกิจการ','กำไร','ต้นทุน','ค่าใช้จ่ายองค์กร','สรุปองค์กร']:['ภาพรวมโครงการ','กำไร','ต้นทุน','ค่าใช้จ่าย','รายรับ','BOQ','สรุปหมวด','ค่าวัสดุ','ค่าแรง'];return result.sort((x,y)=>order.indexOf(x.title)-order.indexOf(y.title)).map((tab,index)=>({...tab,index}));}
  return result;
 }
function googleSheetColor(hex){return {red:parseInt(hex.slice(1,3),16)/255,green:parseInt(hex.slice(3,5),16)/255,blue:parseInt(hex.slice(5,7),16)/255};}
function googleSheetStyleRequests(tab,sheet,detail){
  const id=sheet.sheetId,count=tab.values.length,width=tab.values[0].length,overview=['ภาพรวมโครงการ','ภาพรวมกิจการ'].includes(tab.title),tx=['ค่าใช้จ่าย','รายรับ'].includes(tab.title),orgTx=tab.title==='ค่าใช้จ่ายองค์กร',summary=['ต้นทุน','กำไร','สรุปองค์กร'].includes(tab.title);
  const color=googleSheetColor,navy=color('#083F79'),yellow=color('#FFF7D6'),white=color('#FFFFFF'),text=color('#20242B'),gray=color('#F7F8FA');
  const range=(r0,r1,c0=0,c1=width)=>({sheetId:id,startRowIndex:r0,endRowIndex:r1,startColumnIndex:c0,endColumnIndex:c1}),requests=[];
  const paint=(r,format)=>{
    if(format.backgroundColor){format.backgroundColorStyle={rgbColor:format.backgroundColor};delete format.backgroundColor;}
    if(format.textFormat?.foregroundColor){format.textFormat.foregroundColorStyle={rgbColor:format.textFormat.foregroundColor};delete format.textFormat.foregroundColor;}
    if(r.endRowIndex>r.startRowIndex&&r.endColumnIndex>r.startColumnIndex)requests.push({repeatCell:{range:r,cell:{userEnteredFormat:format},fields:Object.keys(format).map(k=>'userEnteredFormat.'+k).join(',')}});
  };
  const tabColor=overview?'#FFC928':tab.title==='ค่าใช้จ่าย'||orgTx?'#D97706':tab.title==='รายรับ'?'#15803D':summary?'#083F79':'#93B4D7';
  const positioned=Number.isInteger(tab.index);
  requests.push({updateSheetProperties:{properties:{sheetId:id,...(positioned?{index:tab.index}:overview?{index:0}:{}),tabColorStyle:{rgbColor:color(tabColor)},gridProperties:{frozenRowCount:overview?0:1,frozenColumnCount:tx?1:0,hideGridlines:true}},fields:(positioned||overview?'index,':'')+'tabColorStyle,gridProperties.frozenRowCount,gridProperties.frozenColumnCount,gridProperties.hideGridlines'}});
  // Clear stale style only inside the managed table; preserve other columns and tabs.
  paint(range(0,sheet.gridProperties.rowCount),{backgroundColor:white,textFormat:{fontFamily:'Arial',fontSize:11,foregroundColor:text,bold:false},verticalAlignment:'MIDDLE',horizontalAlignment:'LEFT',wrapStrategy:'WRAP',numberFormat:{type:'TEXT',pattern:'@'}});
  paint(range(0,1),{backgroundColor:navy,textFormat:{fontFamily:'Arial',fontSize:11,foregroundColor:white,bold:true},horizontalAlignment:'CENTER'});
  const orgOverview=tab.title==='ภาพรวมกิจการ',header=orgOverview?5:overview?4:0;
  if(overview)paint(range(header,header+1),{backgroundColor:navy,textFormat:{fontFamily:'Arial',fontSize:11,foregroundColor:white,bold:true},horizontalAlignment:'CENTER'});
  const bands=detail.bandedRanges||[],overlap=bands.find(b=>(b.range.startColumnIndex||0)<width&&(b.range.endColumnIndex??width)>0);
  if(!overview&&count>1){
    const band={range:range(0,count),rowProperties:{headerColorStyle:{rgbColor:navy},firstBandColorStyle:{rgbColor:white},secondBandColorStyle:{rgbColor:gray}}};
    if(overlap&&(overlap.range.startColumnIndex||0)===0&&overlap.range.endColumnIndex===width)requests.push({updateBanding:{bandedRange:{...band,bandedRangeId:overlap.bandedRangeId},fields:'range,rowProperties'}});
    else if(!overlap)requests.push({addBanding:{bandedRange:band}});
  }else if(!overview&&overlap&&(overlap.range.startColumnIndex||0)===0&&overlap.range.endColumnIndex===width){requests.push({updateBanding:{bandedRange:{bandedRangeId:overlap.bandedRangeId,range:range(0,1)},fields:'range'}});}
  if(!overview&&!summary){
    let previous=detail.basicFilter||{};
    if(tx&&!(detail.developerMetadata||[]).some(m=>m.metadataKey==='AREA_LEDGER_PRESENTATION'&&m.metadataValue==='1')){
      const order=[0,1,2,3,4,11,12,9,10,5,6,7,8,13,14],column=i=>i<15?order.indexOf(i):i;
      previous={...previous,...(previous.criteria?{criteria:Object.fromEntries(Object.entries(previous.criteria).map(([i,v])=>[column(+i),v]))}:{}),...(previous.sortSpecs?{sortSpecs:previous.sortSpecs.map(v=>({...v,dimensionIndex:column(v.dimensionIndex)}))}:{}),...(previous.filterSpecs?{filterSpecs:previous.filterSpecs.map(v=>({...v,...(v.columnIndex!==undefined?{columnIndex:column(v.columnIndex)}:{})}))}:{})};
      requests.push({createDeveloperMetadata:{developerMetadata:{metadataKey:'AREA_LEDGER_PRESENTATION',metadataValue:'1',location:{sheetId:id},visibility:'DOCUMENT'}}});
    }
    // Retain existing user filters/sorts when growing or shrinking the snapshot.
    requests.push({setBasicFilter:{filter:{...previous,range:range(0,Math.max(2,count),0,Math.max(width,previous.range?.endColumnIndex||0))}}});
  }
  const sizes=overview?[265,220,440]:tx?[120,155,290,210,145,130,120,145,145,145,120,145,145,280,190]:orgTx?[120,180,260,300,240,145,140,120,135,180,280,190]:summary?[275,180,440]:tab.title==='สรุปหมวด'?[110,280,120,150,150,150]:[110,210,300,120,110,90,145,160,260,190];
  sizes.slice(0,width).forEach((pixelSize,i)=>requests.push({updateDimensionProperties:{range:{sheetId:id,dimension:'COLUMNS',startIndex:i,endIndex:i+1},properties:{pixelSize},fields:'pixelSize'}}));
  requests.push({autoResizeDimensions:{dimensions:{sheetId:id,dimension:'ROWS',startIndex:0,endIndex:count}}});
  requests.push({updateDimensionProperties:{range:{sheetId:id,dimension:'ROWS',startIndex:header,endIndex:header+1},properties:{pixelSize:40},fields:'pixelSize'}});
  const money=overview||summary?[1]:tx?[4,7,8,9,10,11,12]:orgTx?[5]:tab.title==='สรุปหมวด'?[3,4,5]:[6,7];
  const moneyStart=orgOverview?7:overview?5:1,moneyEnd=orgOverview?count:overview?count-3:count;
  for(const col of money)if(col<width)paint(range(moneyStart,moneyEnd,col,col+1),{numberFormat:{type:'NUMBER',pattern:'#,##0.00;[Red](#,##0.00)'},horizontalAlignment:'RIGHT'});
  if(!overview&&!summary&&!tx&&width>=6){const col=tab.title==='สรุปหมวด'?2:4;paint(range(1,count,col,col+1),{numberFormat:{type:'NUMBER',pattern:col===2?'#,##0':'#,##0.00'},horizontalAlignment:'RIGHT'});}
  if((tx||orgTx)&&count>1)paint(range(1,count,0,1),{numberFormat:{type:'DATE',pattern:'dd/mm/yyyy'}});
  if(overview)paint(range(0,1),{textFormat:{fontFamily:'Arial',fontSize:15,foregroundColor:white,bold:true}});
  tab.values.forEach((row,i)=>{
    if(i<=header)return;
    if(['ต้นทุนรวม','กำไรคาดการณ์','กำไร/ขาดทุนสุทธิ','กระแสเงินสดสุทธิ'].includes(row[0]))paint(range(i,i+1),{backgroundColor:yellow,textFormat:{fontFamily:'Arial',fontSize:11,foregroundColor:text,bold:true}});
    if(row[0]==='เงินประกันรอคืนทั้งหมด')paint(range(i,i+1),{backgroundColor:gray,textFormat:{fontFamily:'Arial',fontSize:11,foregroundColor:color('#667085'),italic:true}});
  });
  // Only remove our own conditional rules, retaining user-created rules.
  (detail.conditionalFormats||[]).map((r,i)=>({r,i})).filter(x=>JSON.stringify(x.r.booleanRule?.condition||{}).includes('AREA_LEDGER_STYLE_')).reverse().forEach(x=>requests.push({deleteConditionalFormatRule:{sheetId:id,index:x.i}}));
  const rule=(formula,r,bg,fg)=>requests.push({addConditionalFormatRule:{index:0,rule:{ranges:[r],booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:formula}]},format:{backgroundColorStyle:{rgbColor:color(bg)},textFormat:{foregroundColorStyle:{rgbColor:color(fg)},bold:true}}}}}});
  if(tx&&count>1){
    rule('=AND(N("AREA_LEDGER_STYLE_PAID")=0,OR($F2="จ่ายแล้ว",$F2="รับแล้ว"))',range(1,count,5,6),'#E8F5EC','#166534');
    rule('=AND(N("AREA_LEDGER_STYLE_PENDING")=0,OR($F2="ยังค้าง",$F2="ยังไม่รับ",$F2="ค้างรับ",$F2="จ่ายบางส่วน",$F2="รับบางส่วน"))',range(1,count,5,6),'#FFF7D6','#854D0E');
  }
  if((summary||overview)&&count>header+1)rule('=AND(N("AREA_LEDGER_STYLE_NEGATIVE")=0,ISNUMBER($B'+(header+2)+'),$B'+(header+2)+'<0)',range(header+1,count,1,2),'#FEECEC','#B42318');
  const groupStart=tx?7:!summary&&!overview&&width===10?8:null;
  if(groupStart!==null){
    const groups=detail.columnGroups||[],intersection=groups.some(g=>g.range.startIndex<width&&g.range.endIndex>groupStart);
    if(!intersection){
      const groupRange={sheetId:id,dimension:'COLUMNS',startIndex:groupStart,endIndex:width};
      requests.push({addDimensionGroup:{range:groupRange}});
      requests.push({updateDimensionGroup:{dimensionGroup:{range:groupRange,depth:1,collapsed:true},fields:'collapsed'}});
    }
  }
  return requests;
}
function googleProjectChartRequests(resolved){
  const overview=resolved.find(x=>['ภาพรวมโครงการ','ภาพรวมกิจการ'].includes(x.tab.title)),cost=resolved.find(x=>x.tab.title==='ต้นทุน');if(!overview)return [];
  const requests=[],existing=overview.detail.charts||[],owned=existing.filter(c=>String(c.spec?.altText||'').startsWith('AREA_LEDGER_CHART_'));
  const source=(sheetId,start,end,col)=>({sourceRange:{sources:[{sheetId,startRowIndex:start,endRowIndex:end,startColumnIndex:col,endColumnIndex:col+1}]}});
  const definitions=[],rows=overview.tab.values,row=label=>rows.findIndex(r=>r[0]===label);
  function define(key,title,subtitle,sheetId,start,end,type,accent){
    if(start<0||end<=start)return;
    definitions.push({key,spec:{title,subtitle,altText:'AREA_LEDGER_CHART_'+key,fontName:'Arial',backgroundColorStyle:{rgbColor:googleSheetColor('#FFFFFF')},titleTextFormat:{fontSize:14,bold:true,foregroundColorStyle:{rgbColor:googleSheetColor('#083F79')}},basicChart:{chartType:type,legendPosition:'NO_LEGEND',headerCount:0,axis:[{position:'BOTTOM_AXIS',title:type==='BAR'?'จำนวนเงิน (บาท)':''},{position:'LEFT_AXIS',title:type==='BAR'?'หมวดรายจ่าย':'จำนวนเงิน (บาท)'}],domains:[{domain:source(sheetId,start,end,0)}],series:[{series:source(sheetId,start,end,1),targetAxis:type==='BAR'?'BOTTOM_AXIS':'LEFT_AXIS',colorStyle:{rgbColor:googleSheetColor(accent)},dataLabel:{type:'DATA'}}]}}});
  }
  if(overview.tab.title==='ภาพรวมกิจการ'){define('ORGRESULTS','รายได้ ค่าใช้จ่าย และกำไรบริษัท','ผลรวมกิจการในงวด · แยกจากกำไรแต่ละโครงการ',overview.sheet.sheetId,row('รายได้บริษัท'),row('ภาษี / ค่าธรรมเนียมองค์กร'),'COLUMN','#083F79');define('ORGEXPENSES','ค่าใช้จ่ายองค์กรแยกหมวด','ค่าใช้จ่ายภาษี ค่าสนับสนุน และรายการอื่นของงวด',overview.sheet.sheetId,row('ภาษี / ค่าธรรมเนียมองค์กร'),row('ชำระภาษีค้าง'),'COLUMN','#D97706');}
  else{define('FINANCE','มูลค่าสัญญา รายรับจริง และต้นทุน','ยอดจาก AREA Ledger ณ เวลาซิงค์',overview.sheet.sheetId,row('มูลค่าสัญญารวมอนุมัติ'),row('ต้นทุนรวม')+1,'COLUMN','#083F79');define('PROFIT','กำไรคาดการณ์ และกำไรสุทธิ',typeof rows[row('กำไร/ขาดทุนสุทธิ')]?.[1]==='number'?'กำไรสุทธิอ้างอิงรายรับที่ได้รับจริง':'ยังไม่มีรายรับจริง จึงยังไม่แสดงแท่งกำไรสุทธิ',overview.sheet.sheetId,row('กำไรคาดการณ์'),row('กำไร/ขาดทุนสุทธิ')+1,'COLUMN','#D99A00');}
  const categoryEnd=cost?.tab.values.findIndex(r=>r[0]==='รายจ่ายที่บันทึก')??-1;
  if(cost&&categoryEnd>1)define('CATEGORIES','ต้นทุนรายจ่ายแยกตามหมวด','ยอดก่อน VAT รวมรายการที่ยังค้าง ไม่รวมแถวสรุปและเงินประกันอ้างอิง',cost.sheet.sheetId,1,categoryEnd,'BAR','#267A60');
  // Place newly created charts below tables and user charts. Preserve manual positions on resync.
  const base=existing.filter(c=>!owned.includes(c)).reduce((n,c)=>{const p=c.position?.overlayPosition;return p?Math.max(n,(p.anchorCell?.rowIndex||0)+Math.ceil((p.heightPixels||400)/20)+2):n;},rows.length+2);
  definitions.forEach(({key,spec},i)=>{
    const matches=owned.filter(c=>c.spec.altText==='AREA_LEDGER_CHART_'+key),chart=matches[0];
    if(chart)requests.push({updateChartSpec:{chartId:chart.chartId,spec}});
    else requests.push({addChart:{chart:{spec,position:{overlayPosition:{anchorCell:{sheetId:overview.sheet.sheetId,rowIndex:base+i*21,columnIndex:0},widthPixels:880,heightPixels:360}}}}});
    matches.slice(1).forEach(c=>requests.push({deleteEmbeddedObject:{objectId:c.chartId}}));
  });
  owned.filter(c=>!definitions.some(d=>c.spec.altText==='AREA_LEDGER_CHART_'+d.key)).forEach(c=>requests.push({deleteEmbeddedObject:{objectId:c.chartId}}));
  return requests;
}
async function googleWriteProjectSnapshot(token,id,tabs,project){
  const endpoint='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(id),meta=await googleJson(endpoint+'?fields=sheets(properties(sheetId,title,gridProperties),bandedRanges,basicFilter,columnGroups,conditionalFormats,developerMetadata,charts)',{headers:{Authorization:'Bearer '+token}}),details=meta.sheets||[],sheets=details.map(x=>x.properties),requests=[],resolved=[];let next=Math.max(0,...sheets.map(x=>x.sheetId))+1;
  if(project)requests.push({updateSpreadsheetProperties:{properties:{title:'AREA Ledger - '+project.name},fields:'title'}});
  for(const tab of tabs){let sheet=sheets.find(x=>x.title===tab.title),count=tab.values.length,width=tab.values[0].length;
    if(!sheet){sheet={sheetId:next++,title:tab.title,gridProperties:{rowCount:Math.max(1000,count),columnCount:Math.max(26,width)}};requests.push({addSheet:{properties:sheet}});}else{const grid=sheet.gridProperties||{},rows=Math.max(grid.rowCount||1000,count),cols=Math.max(grid.columnCount||26,width);if(rows!==grid.rowCount||cols!==grid.columnCount)requests.push({updateSheetProperties:{properties:{sheetId:sheet.sheetId,gridProperties:{rowCount:rows,columnCount:cols}},fields:'gridProperties.rowCount,gridProperties.columnCount'}});sheet={...sheet,gridProperties:{rowCount:rows,columnCount:cols}};}
    const detail=details.find(d=>d.properties.sheetId===sheet.sheetId)||{};
    if(['ค่าใช้จ่าย','รายรับ'].includes(tab.title)&&detail.properties&&!(detail.developerMetadata||[]).some(m=>m.metadataKey==='AREA_LEDGER_PRESENTATION'&&m.metadataValue==='1')){
      // Move existing columns once so formulas outside the managed range follow their source columns.
      const order=[0,1,2,3,4,11,12,9,10,5,6,7,8,13,14],current=Array.from({length:15},(_,i)=>i);
      order.forEach((value,to)=>{const from=current.indexOf(value);if(from!==to){requests.push({moveDimension:{source:{sheetId:sheet.sheetId,dimension:'COLUMNS',startIndex:from,endIndex:from+1},destinationIndex:to}});current.splice(to,0,current.splice(from,1)[0]);}});
    }
    requests.push({updateCells:{range:{sheetId:sheet.sheetId,startRowIndex:0,endRowIndex:sheet.gridProperties.rowCount,startColumnIndex:0,endColumnIndex:width},rows:tab.values.map((row,r)=>({values:row.map((value,c)=>{
      value=googleStoredCell(tab,r,c,value);
      return {userEnteredValue:typeof value==='number'?{numberValue:value}:{stringValue:String(value??'')}};
    })})),fields:'userEnteredValue'}});
    requests.push(...googleSheetStyleRequests(tab,sheet,detail));
    resolved.push({tab,sheet,detail});
  }
  requests.push(...googleProjectChartRequests(resolved));
  // Atomic values and presentation update; failures never advance successful-sync metadata.
  await googleJson(endpoint+':batchUpdate',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({requests})});
}

function googleSheetRows(project,rows){
  const header=['รหัสหมวด','หมวดงาน','รายการ','ประเภท','จำนวน','หน่วย','ราคาต่อหน่วย','รวม','หมายเหตุ','Ledger ID'],all=[header],mat=[header],lab=[header],summaryMap={};
  for(const x of rows){if(!x||typeof x!=='object')continue;const qty=Number(x.qty)||0,price=Number(x.unitPrice)||0,cat=String(x.category||'')==='ค่าแรง'?'ค่าแรง':'ค่าวัสดุ',amt=Math.round(qty*price*100)/100,row=[String(x.sectionCode||''),String(x.sectionName||''),String(x.name||''),cat,qty,String(x.unit||''),price,amt,String(x.note||''),String(x.id||'')];all.push(row);(cat==='ค่าแรง'?lab:mat).push(row);const k=row[0]+'|'+row[1],m=summaryMap[k]||(summaryMap[k]={code:row[0],name:row[1],count:0,material:0,labor:0});m.count++;if(cat==='ค่าแรง')m.labor+=amt;else m.material+=amt;}
  const sum=[['รหัสหมวด','หมวดงาน','จำนวนรายการ','ค่าวัสดุ','ค่าแรง','รวม']];Object.values(summaryMap).forEach(m=>sum.push([m.code,m.name,m.count,Math.round(m.material*100)/100,Math.round(m.labor*100)/100,Math.round((m.material+m.labor)*100)/100]));
  return {boq:all,material:mat,labor:lab,summary:sum};
}
async function googleEnsureProjectAssets(env,ledgerHash,project,token){
  let link=await googleProjectLink(env,ledgerHash,project.id),conn=await googleConnection(env,ledgerHash),root=await googleEnsureRootFolder(env,ledgerHash,conn,token),now=new Date().toISOString(),folderId=link&&link.driveFolderId,spreadsheetId=link&&link.spreadsheetId;
  if(!folderId){const f=await googleCreateFolder(token,project.name,[root]);folderId=f.id;}
  if(!spreadsheetId){
    const created=await googleJson('https://sheets.googleapis.com/v4/spreadsheets',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({properties:{title:'AREA Ledger - '+project.name},sheets:[{properties:{title:'BOQ'}},{properties:{title:'สรุปหมวด'}},{properties:{title:'ค่าวัสดุ'}},{properties:{title:'ค่าแรง'}}]})});spreadsheetId=created.spreadsheetId;
    let parents=[];try{const d=await googleJson('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(spreadsheetId)+'?fields=parents',{headers:{Authorization:'Bearer '+token}});parents=Array.isArray(d.parents)?d.parents:[];}catch(_){}
    const qs=new URLSearchParams({addParents:folderId,fields:'id,parents,webViewLink'});if(parents.length)qs.set('removeParents',parents.join(','));
    try{await googleJson('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(spreadsheetId)+'?'+qs.toString(),{method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});}catch(_){}
  }
  const driveUrl='https://drive.google.com/drive/folders/'+folderId,sheetUrl='https://docs.google.com/spreadsheets/d/'+spreadsheetId+'/edit';
  await env.LEDGER_DB.prepare('INSERT INTO google_project_links (ledger_hash,project_id,project_name,drive_folder_id,spreadsheet_id,drive_url,sheet_url,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(ledger_hash,project_id) DO UPDATE SET project_name=excluded.project_name,drive_folder_id=excluded.drive_folder_id,spreadsheet_id=excluded.spreadsheet_id,drive_url=excluded.drive_url,sheet_url=excluded.sheet_url,updated_at=excluded.updated_at').bind(ledgerHash,project.id,project.name,folderId,spreadsheetId,driveUrl,sheetUrl,now,now).run();
  return {folderId,spreadsheetId,driveUrl,sheetUrl};
}
async function googleWriteRange(token,id,range,values){await googleJson('https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(id)+'/values/'+encodeURIComponent(range)+':clear',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});return googleJson('https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(id)+'/values/'+encodeURIComponent(range)+'?valueInputOption=RAW',{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({majorDimension:'ROWS',values})});}
function googleColumnName(index){let name='';for(let n=index;n>0;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;return name;}
function googleStoredCell(tab,row,col,value){
  if(row>0&&col===0&&['ค่าใช้จ่าย','รายรับ'].includes(tab.title)&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value)return Date.parse(value)/86400000+25569;
  return value??'';
}
async function googleVerifyProjectSnapshot(token,spreadsheetId,tabs,checkTrailingRows=false){
 const query=new URLSearchParams({majorDimension:'ROWS',valueRenderOption:'UNFORMATTED_VALUE',dateTimeRenderOption:'SERIAL_NUMBER'});
 for(const tab of tabs){const width=Math.max(...tab.values.map(row=>row.length));query.append('ranges',"'"+tab.title.replace(/'/g,"''")+"'!A1:"+googleColumnName(width)+(checkTrailingRows?'':tab.values.length));}
 const result=await googleJson('https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(spreadsheetId)+'/values:batchGet?'+query.toString(),{headers:{Authorization:'Bearer '+token}}),ranges=result.valueRanges;
 if(!Array.isArray(ranges)||ranges.length!==tabs.length)throw Error('GOOGLE_SYNC_VERIFY_FAILED');
 for(let i=0;i<tabs.length;i++){const expected=tabs[i].values,actual=ranges[i].values||[];if(checkTrailingRows&&actual.length>expected.length)throw Error('GOOGLE_SYNC_VERIFY_FAILED');for(let row=0;row<expected.length;row++)for(let col=0;col<expected[row].length;col++){const a=(actual[row]||[])[col]??'',e=googleStoredCell(tabs[i],row,col,expected[row][col]);if(typeof e==='number'?typeof a!=='number'||!Number.isFinite(a)||Math.abs(a-e)>0.000001:String(a)!==String(e))throw Error('GOOGLE_SYNC_VERIFY_FAILED');}}
 const count=title=>Math.max(0,(tabs.find(tab=>tab.title===title)?.values.length||1)-1);
 return {matched:true,counts:{boq:count('BOQ'),expenses:count('ค่าใช้จ่าย'),income:count('รายรับ'),organizationExpenses:count('ค่าใช้จ่ายองค์กร')}};
}
async function googleSyncProject(env,ledgerHash,body){
  if(body && body.scope==='workValue'){
    const rows=body.reportRows;
    if(!Array.isArray(rows)||rows.length<4||rows.length>1500||rows.some(row=>!Array.isArray(row)||row.length<1||row.length>6||row.some(v=>!(typeof v==='string'&&v.length<=4000)&&!Number.isFinite(v))))throw Error('GOOGLE_FINANCE_INVALID');
    const project={id:'__work_value_report__',name:'รายงานมูลค่างาน',rows:[]};
    const entries=body.entryRows;
    const tabs=[{title:'มูลค่างาน',values:rows}];
    if(entries!==undefined){
      if(!Array.isArray(entries)||!entries.length||entries.length>10001||entries.some(row=>!Array.isArray(row)||row.length!==7||row.some(v=>!(typeof v==='string'&&v.length<=4000)&&!Number.isFinite(v))))throw Error('GOOGLE_FINANCE_INVALID');
      tabs.push({title:'รายการบันทึก',values:entries});
    }
    const token=await googleAccessToken(env,ledgerHash);
    const asset=await googleEnsureProjectAssets(env,ledgerHash,project,token);
    await googleWriteProjectSnapshot(token,asset.spreadsheetId,tabs,project);
    const verification=await googleVerifyProjectSnapshot(token,asset.spreadsheetId,tabs,true);
    return {ok:true,verification,sheetUrl:asset.sheetUrl};
  }

  const project=googleCleanProject(body),token=await googleAccessToken(env,ledgerHash),asset=await googleEnsureProjectAssets(env,ledgerHash,project,token),data=googleSheetRows(project,project.rows);
  const organizationScope=project.scope==='organization',tabs=organizationScope?[]:[{title:'BOQ',values:data.boq},{title:'สรุปหมวด',values:data.summary},{title:'ค่าวัสดุ',values:data.material},{title:'ค่าแรง',values:data.labor}];
   if(project.finance&&organizationScope){tabs.push({title:'ต้นทุน',values:project.finance.costs},{title:'กำไร',values:project.finance.profit},{title:'ค่าใช้จ่ายองค์กร',values:project.finance.organizationExpenses},{title:'สรุปองค์กร',values:project.finance.organizationSummary});}
   else if(project.finance)for(const [key,title] of [['expenses','ค่าใช้จ่าย'],['income','รายรับ'],['costs','ต้นทุน'],['profit','กำไร']])tabs.push({title,values:project.finance[key]});
   const presentedTabs=googlePresentationTabs(project,tabs);
  await googleWriteProjectSnapshot(token,asset.spreadsheetId,presentedTabs,project);
  const verification=body&&body.verify===true?await googleVerifyProjectSnapshot(token,asset.spreadsheetId,presentedTabs):null;
  const hash=await sha256Hex(JSON.stringify({id:project.id,name:project.name,rows:project.rows,finance:project.finance})),now=new Date().toISOString();await env.LEDGER_DB.prepare('UPDATE google_project_links SET last_sync_hash=?,last_sync_at=?,updated_at=? WHERE ledger_hash=? AND project_id=?').bind(hash,now,now,ledgerHash,project.id).run();
  return {ok:true,verification,projectId:project.id,rows:organizationScope?0:data.boq.length-1,expenseRows:organizationScope?0:project.finance?project.finance.expenses.length-1:0,organizationExpenseRows:organizationScope&&project.finance?Math.max(0,project.finance.organizationExpenses.length-1):0,financeSynced:!!project.finance,summaryRows:organizationScope?0:data.summary.length-1,lastSyncAt:now,...asset};
}

function parseGoogleUploadDataUrl(value){
  const m=/^data:(application\/pdf|application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|application\/vnd\.ms-excel|text\/csv|image\/(?:jpeg|png|webp|heic|heif));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(String(value||''));if(!m)throw Error('GOOGLE_FILE_TYPE_UNSUPPORTED');
  let bin;try{bin=atob(m[2].replace(/\s+/g,''));}catch(_){throw Error('GOOGLE_FILE_BASE64_INVALID');}
  if(bin.length<1||bin.length>8*1024*1024)throw Error(bin.length>8*1024*1024?'GOOGLE_FILE_TOO_LARGE':'GOOGLE_FILE_EMPTY');
  const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return {mime:m[1].toLowerCase(),bytes:out};
}
async function googleUploadProjectFile(env,ledgerHash,body){
  const project=googleCleanProject({project:body&&body.project,rows:[]}),name=cleanFileMeta(body&&body.name,180)||'BOQ-source',parsed=parseGoogleUploadDataUrl(body&&body.dataUrl),token=await googleAccessToken(env,ledgerHash),asset=await googleEnsureProjectAssets(env,ledgerHash,project,token),boundary='area_'+randomHex(12);
  const meta={name,parents:[asset.folderId],appProperties:{areaLedger:'1',projectId:project.id}},head='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(meta)+'\r\n--'+boundary+'\r\nContent-Type: '+parsed.mime+'\r\n\r\n',tail='\r\n--'+boundary+'--';
  const blob=new Blob([head,parsed.bytes,tail],{type:'multipart/related; boundary='+boundary}),d=await googleJson('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id%2Cname%2CmimeType%2Csize%2CwebViewLink',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'multipart/related; boundary='+boundary},body:blob}),now=new Date().toISOString(),view=String(d.webViewLink||('https://drive.google.com/file/d/'+d.id+'/view'));
  await env.LEDGER_DB.prepare('INSERT INTO google_drive_files (ledger_hash,project_id,drive_file_id,file_name,mime,size_bytes,web_view_link,created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(ledger_hash,project_id,drive_file_id) DO UPDATE SET file_name=excluded.file_name,mime=excluded.mime,size_bytes=excluded.size_bytes,web_view_link=excluded.web_view_link').bind(ledgerHash,project.id,String(d.id||''),name,String(d.mimeType||parsed.mime),Math.max(0,+d.size||parsed.bytes.byteLength),view,now).run();
  return {ok:true,projectId:project.id,file:{id:String(d.id||''),name:name,mime:String(d.mimeType||parsed.mime),size:Math.max(0,+d.size||parsed.bytes.byteLength),webViewLink:view,createdAt:now},driveUrl:asset.driveUrl,sheetUrl:asset.sheetUrl};
}
async function googleIndexProjectPdfs(env,ledgerHash,body){
  const project=googleCleanProject({project:body.project,rows:[]});
  const token=await googleAccessToken(env,ledgerHash);
  const asset=await googleEnsureProjectAssets(env,ledgerHash,project,token);
  const headers={Authorization:'Bearer '+token};
  const query=new URLSearchParams({
    q:"'"+asset.folderId+"' in parents and mimeType='application/pdf' and trashed=false",
    fields:'nextPageToken,files(id,name,webViewLink,sha256Checksum)',pageSize:'1000'
  });
  const files=[];
  let page;
  do{
    if(page)query.set('pageToken',page);
    const result=await googleJson('https://www.googleapis.com/drive/v3/files?'+query,{headers});
    files.push(...(result.files||[]));
    page=result.nextPageToken;
  }while(page);
  let selected=files;
  if(body.dataUrl){
    const parsed=parseGoogleUploadDataUrl(body.dataUrl);
    if(parsed.mime!=='application/pdf'||new TextDecoder().decode(parsed.bytes.slice(0,5))!=='%PDF-')throw Error('GOOGLE_FILE_TYPE_UNSUPPORTED');
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',parsed.bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    const name=cleanFileMeta(body.name,180)||'document.pdf';
    let file=files.find(f=>f.name===name&&f.sha256Checksum===digest);
    if(!file){
      const uploaded=await googleUploadProjectFile(env,ledgerHash,body);
      file=uploaded.file;
    }
    selected=[file];
  }
  if(!selected.length)return {ok:true,count:0,sheetUrl:asset.sheetUrl};
  const endpoint='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(asset.spreadsheetId);
  const tab='เอกสาร PDF';
  const range=encodeURIComponent("'"+tab+"'!A:C");
  const meta=await googleJson(endpoint+'?fields=sheets(properties(sheetId,title))',{headers});
  let sheet=(meta.sheets||[]).find(s=>s.properties.title===tab);
  const batch=async requests=>googleJson(endpoint+':batchUpdate',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({requests})});
  const cells=row=>({values:row.map(value=>({userEnteredValue:{stringValue:value}}))});
  const heading=['รหัสไฟล์','ชื่อ PDF','เปิดไฟล์ใน Google Drive'];
  if(!sheet){
    const id=Math.max(0,...meta.sheets.map(s=>s.properties.sheetId))+1;
    await batch([{addSheet:{properties:{sheetId:id,title:tab,gridProperties:{frozenRowCount:1}}}},
      {appendCells:{sheetId:id,rows:[cells(heading)],fields:'userEnteredValue'}}]);
    sheet={properties:{sheetId:id}};
  }
  const read=async()=> (await googleJson(endpoint+'/values/'+range,{headers})).values||[];
  const previous=await read();
  if(!heading.every((name,i)=>previous[0]?.[i]===name))throw Error('GOOGLE_PDF_TAB_CONFLICT');
  const matches=(rows,file)=>rows.some(row=>row[0]===file.id&&row[2]===file.webViewLink);
  const docs=selected.map(f=>({...f,webViewLink:f.webViewLink||'https://drive.google.com/file/d/'+f.id+'/view'}));
  const missing=docs.filter(f=>!matches(previous,f));
  if(missing.length)await batch([{appendCells:{sheetId:sheet.properties.sheetId,rows:missing.map(f=>cells([f.id,f.name,f.webViewLink])),fields:'userEnteredValue'}}]);
  const verified=missing.length?await read():previous;
  if(!docs.every(f=>matches(verified,f)))throw Error('GOOGLE_SYNC_VERIFY_FAILED');
  return {ok:true,count:docs.length,sheetUrl:asset.sheetUrl+'#gid='+sheet.properties.sheetId};
}
async function googleProjectFiles(env,ledgerHash,pid){
  if(!d1Ready(env))return [];try{const q=await env.LEDGER_DB.prepare('SELECT drive_file_id AS id,file_name AS name,mime,size_bytes AS size,web_view_link AS webViewLink,created_at AS createdAt FROM google_drive_files WHERE ledger_hash=? AND project_id=? ORDER BY created_at DESC LIMIT 100').bind(ledgerHash,pid).all();return q&&q.results||[];}catch(_){return [];}
}
function r2Ready(env){return !!(env&&env.LEDGER_FILES&&typeof env.LEDGER_FILES.put==='function'&&typeof env.LEDGER_FILES.get==='function'&&typeof env.LEDGER_FILES.delete==='function');}
function productionComponents(env){const providerConfigured=providerReady(env),durableState=!!env.GATEWAY_STATE,d1Ledger=d1Ready(env),r2Files=r2Ready(env),exactOrigins=allowedOrigins(env).length;return {providerConfigured,durableState,d1Ledger,r2Files,exactOrigins,ready:providerConfigured&&durableState&&d1Ledger&&r2Files};}
async function d1SchemaReady(env){if(!d1Ready(env))return false;try{await env.LEDGER_DB.prepare('SELECT schema_version FROM ledger_meta LIMIT 1').all();await env.LEDGER_DB.prepare('SELECT object_key FROM ledger_files LIMIT 1').all();await env.LEDGER_DB.prepare('SELECT ledger_hash FROM google_connections LIMIT 1').all();await env.LEDGER_DB.prepare('SELECT project_id FROM google_project_links LIMIT 1').all();await env.LEDGER_DB.prepare('SELECT drive_file_id FROM google_drive_files LIMIT 1').all();await env.LEDGER_DB.prepare('SELECT public_id FROM public_profiles LIMIT 1').all();return true;}catch(_){return false;}}
async function productionPlatformStatus(env){const c=productionComponents(env);c.d1Schema=await d1SchemaReady(env);c.googleWorkspace=googleConfigured(env);c.ready=!!(c.ready&&c.d1Schema);return c;}

function cleanFileMeta(v,max){return String(v||'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max||120);}
function randomHex(bytes){const a=new Uint8Array(bytes||16);crypto.getRandomValues(a);return Array.from(a).map(x=>x.toString(16).padStart(2,'0')).join('');}
async function sha256Bytes(bytes){const h=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(h)).map(x=>x.toString(16).padStart(2,'0')).join('');}
function parseFileDataUrl(value){
  const m=/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(String(value||''));if(!m)throw Error('FILE_TYPE_UNSUPPORTED');
  let bin;try{bin=atob(m[2].replace(/\s+/g,''));}catch(_){throw Error('FILE_BASE64_INVALID');}
  if(bin.length<1||bin.length>MAX_FILE_BYTES)throw Error(bin.length>MAX_FILE_BYTES?'FILE_TOO_LARGE':'FILE_EMPTY');
  const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return {mime:m[1].toLowerCase(),bytes:out};
}
function fileObjectPrefix(ledgerHash){return String(ledgerHash||'')+'/';}
function fileObjectAllowed(ledgerHash,key){key=String(key||'');return /^[0-9a-f]{64}\/[0-9]{8}\/[0-9a-f]{32}$/.test(key)&&key.startsWith(fileObjectPrefix(ledgerHash));}
async function d1IndexFile(env,row){
  if(!d1Ready(env))return false;try{await env.LEDGER_DB.prepare('INSERT INTO ledger_files (object_key,ledger_hash,entity_type,entity_id,file_name,mime,size_bytes,sha256,created_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(object_key) DO UPDATE SET entity_type=excluded.entity_type,entity_id=excluded.entity_id,file_name=excluded.file_name,mime=excluded.mime,size_bytes=excluded.size_bytes,sha256=excluded.sha256').bind(row.key,row.ledgerHash,row.entityType,row.entityId,row.name,row.mime,row.size,row.sha256,row.createdAt).run();return true;}catch(_){return false;}
}
async function d1DeleteFileIndex(env,key,ledgerHash){if(!d1Ready(env))return false;try{await env.LEDGER_DB.prepare('DELETE FROM ledger_files WHERE object_key=? AND ledger_hash=?').bind(key,ledgerHash).run();return true;}catch(_){return false;}}
async function r2Upload(env,ledgerHash,body){
  if(!r2Ready(env))return {ok:false,error:'R2_NOT_CONFIGURED'};
  const parsed=parseFileDataUrl(body&&body.dataUrl),entityType=cleanFileMeta(body&&body.entityType,40)||'attachment',entityId=cleanFileMeta(body&&body.entityId,160),name=cleanFileMeta(body&&body.name,120)||'attachment',date=new Date().toISOString().slice(0,10).replace(/-/g,''),key=ledgerHash+'/'+date+'/'+randomHex(16),sha=await sha256Bytes(parsed.bytes.buffer),createdAt=new Date().toISOString();
  await env.LEDGER_FILES.put(key,parsed.bytes,{httpMetadata:{contentType:parsed.mime},customMetadata:{ledgerHash,entityType,entityId,name,sha256:sha,createdAt}});
  const indexed=await d1IndexFile(env,{key,ledgerHash,entityType,entityId,name,mime:parsed.mime,size:parsed.bytes.byteLength,sha256:sha,createdAt});
  return {ok:true,key,mime:parsed.mime,size:parsed.bytes.byteLength,sha256:sha,createdAt,indexed};
}
async function r2Get(env,ledgerHash,key){
  if(!r2Ready(env))return {ok:false,error:'R2_NOT_CONFIGURED',status:501};if(!fileObjectAllowed(ledgerHash,key))return {ok:false,error:'FILE_KEY_DENIED',status:403};
  const obj=await env.LEDGER_FILES.get(key);if(!obj)return {ok:false,error:'FILE_NOT_FOUND',status:404};
  const mime=String(obj.httpMetadata&&obj.httpMetadata.contentType||obj.customMetadata&&obj.customMetadata.mime||'application/octet-stream');
  return {ok:true,obj,mime,size:+obj.size||0,etag:String(obj.httpEtag||obj.etag||'')};
}
async function r2Delete(env,ledgerHash,key){
  if(!r2Ready(env))return {ok:false,error:'R2_NOT_CONFIGURED',status:501};if(!fileObjectAllowed(ledgerHash,key))return {ok:false,error:'FILE_KEY_DENIED',status:403};
  await env.LEDGER_FILES.delete(key);await d1DeleteFileIndex(env,key,ledgerHash);return {ok:true};
}
async function r2Probe(env,ledgerHash){
  if(!r2Ready(env))return {ok:false,error:'R2_NOT_CONFIGURED',status:501};
  const date=new Date().toISOString().slice(0,10).replace(/-/g,''),key=ledgerHash+'/'+date+'/'+randomHex(16),bytes=new Uint8Array([65,82,69,65]);
  let wrote=false;
  try{
    await env.LEDGER_FILES.put(key,bytes,{httpMetadata:{contentType:'application/octet-stream'},customMetadata:{ledgerHash,probe:'1',createdAt:new Date().toISOString()}});wrote=true;
    const obj=await env.LEDGER_FILES.get(key);if(!obj)return {ok:false,error:'R2_PROBE_READ_FAILED',status:503};
    const ab=await new Response(obj.body).arrayBuffer();if(new Uint8Array(ab).byteLength!==bytes.byteLength)return {ok:false,error:'R2_PROBE_VERIFY_FAILED',status:503};
    return {ok:true,wrote:true,read:true,deleted:true};
  }catch(_){return {ok:false,error:'R2_PROBE_FAILED',status:503};}
  finally{if(wrote){try{await env.LEDGER_FILES.delete(key);}catch(_){}}}
}

function cleanPublicText(v,max){
  return String(v==null?'':v).replace(/\r/g,'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim().slice(0,max||500);
}
function publicIdOk(v){return /^[0-9a-f]{32}$/.test(String(v||''));}
function publicProfileRefAllowed(ledgerHash,key){return !!key&&fileObjectAllowed(ledgerHash,String(key));}
function sanitizePublicProfileSnapshot(raw,ledgerHash){
  raw=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
  const posts=Array.isArray(raw.posts)?raw.posts.slice(0,60):[],safePosts=[];
  for(const p0 of posts){
    const p=p0&&typeof p0==='object'?p0:{},type=['site','portfolio','delivery','announce'].includes(p.type)?p.type:'portfolio',photos=[];
    for(const ph0 of (Array.isArray(p.photos)?p.photos.slice(0,4):[])){
      const ph=ph0&&typeof ph0==='object'?ph0:{},ref=String(ph.ref||'');
      if(!publicProfileRefAllowed(ledgerHash,ref))continue;
      const mime=/^image\/(?:jpeg|png|webp)$/i.test(String(ph.mime||''))?String(ph.mime).toLowerCase():'image/jpeg';
      photos.push({ref,mime});
    }
    safePosts.push({
      id:cleanFileMeta(p.id,120)||randomHex(8),
      type,
      projectName:cleanPublicText(p.projectName,180),
      date:/^\d{4}-\d{2}-\d{2}$/.test(String(p.date||''))?String(p.date):'',
      text:cleanPublicText(p.text,2000),
      pinned:!!p.pinned,
      photos
    });
  }
  const stats=raw.stats&&typeof raw.stats==='object'?raw.stats:{},avatarRef=String(raw.avatarRef||''),coverRef=String(raw.coverRef||'');
  return {
    version:1,
    brand:cleanPublicText(raw.brand,120),
    legalName:cleanPublicText(raw.legalName,180),
    businessType:cleanPublicText(raw.businessType,100),
    tagline:cleanPublicText(raw.tagline,180),
    bio:cleanPublicText(raw.bio,1200),
    phone:cleanPublicText(raw.phone,80),
    email:cleanPublicText(raw.email,160),
    address:cleanPublicText(raw.address,600),
    lineId:cleanPublicText(raw.lineId,160),
    website:cleanPublicText(raw.website,300),
    facebook:cleanPublicText(raw.facebook,300),
    instagram:cleanPublicText(raw.instagram,300),
    tiktok:cleanPublicText(raw.tiktok,300),
    avatarRef:publicProfileRefAllowed(ledgerHash,avatarRef)?avatarRef:'',
    coverRef:publicProfileRefAllowed(ledgerHash,coverRef)?coverRef:'',
    stats:{
      activeProjects:Math.max(0,Math.min(9999,Number(stats.activeProjects)||0)),
      deliveredProjects:Math.max(0,Math.min(9999,Number(stats.deliveredProjects)||0)),
      posts:safePosts.length
    },
    posts:safePosts
  };
}
function publicProfileRefs(snapshot){
  const out=new Set();if(snapshot&&snapshot.avatarRef)out.add(snapshot.avatarRef);if(snapshot&&snapshot.coverRef)out.add(snapshot.coverRef);
  for(const p of (snapshot&&snapshot.posts)||[])for(const ph of (p.photos||[]))if(ph&&ph.ref)out.add(ph.ref);
  return out;
}
async function publicProfileRowById(env,id,activeOnly){
  if(!d1Ready(env)||!publicIdOk(id))return null;
  const sql='SELECT public_id AS publicId,ledger_hash AS ledgerHash,snapshot_json AS snapshotJson,active,published_at AS publishedAt,updated_at AS updatedAt FROM public_profiles WHERE public_id=?'+(activeOnly?' AND active=1':'')+' LIMIT 1';
  try{return await env.LEDGER_DB.prepare(sql).bind(id).first();}catch(_){return null;}
}
async function publicProfileStatus(env,ledgerHash){
  if(!d1Ready(env))return {ok:false,error:'D1_NOT_CONFIGURED'};
  try{const row=await env.LEDGER_DB.prepare('SELECT public_id AS publicId,active,published_at AS publishedAt,updated_at AS updatedAt FROM public_profiles WHERE ledger_hash=? LIMIT 1').bind(ledgerHash).first();return {ok:true,published:!!(row&&+row.active===1),profile:row||null};}
  catch(_){return {ok:false,error:'PUBLIC_PROFILE_SCHEMA_NOT_READY'};}
}
async function publicProfilePublish(env,ledgerHash,body){
  if(!d1Ready(env))return {ok:false,error:'D1_NOT_CONFIGURED'};
  const snapshot=sanitizePublicProfileSnapshot(body&&body.snapshot,ledgerHash),encoded=JSON.stringify(snapshot),bytes=new TextEncoder().encode(encoded).byteLength;
  if(bytes>700000)return {ok:false,error:'PUBLIC_PROFILE_TOO_LARGE'};
  const now=new Date().toISOString();
  try{
    const old=await env.LEDGER_DB.prepare('SELECT public_id AS publicId,published_at AS publishedAt FROM public_profiles WHERE ledger_hash=? LIMIT 1').bind(ledgerHash).first(),id=old&&publicIdOk(old.publicId)?old.publicId:randomHex(16),publishedAt=old&&old.publishedAt||now;
    await env.LEDGER_DB.prepare('INSERT INTO public_profiles (public_id,ledger_hash,snapshot_json,active,published_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(ledger_hash) DO UPDATE SET snapshot_json=excluded.snapshot_json,active=1,updated_at=excluded.updated_at').bind(id,ledgerHash,encoded,1,publishedAt,now).run();
    return {ok:true,publicId:id,published:true,publishedAt,updatedAt:now,urlPath:'/portfolio.html?id='+id,postCount:snapshot.posts.length};
  }catch(_){return {ok:false,error:'PUBLIC_PROFILE_PUBLISH_FAILED'};}
}
async function publicProfileRevoke(env,ledgerHash){
  if(!d1Ready(env))return {ok:false,error:'D1_NOT_CONFIGURED'};
  const now=new Date().toISOString();
  try{const row=await env.LEDGER_DB.prepare('SELECT public_id AS publicId FROM public_profiles WHERE ledger_hash=? LIMIT 1').bind(ledgerHash).first();if(!row)return {ok:true,published:false,publicId:''};await env.LEDGER_DB.prepare('UPDATE public_profiles SET active=0,updated_at=? WHERE ledger_hash=?').bind(now,ledgerHash).run();return {ok:true,published:false,publicId:String(row.publicId||''),updatedAt:now};}
  catch(_){return {ok:false,error:'PUBLIC_PROFILE_REVOKE_FAILED'};}
}

async function ledgerStub(env,key){if(!env.GATEWAY_STATE)return null;const name='ledger:'+await sha256Hex(key),id=env.GATEWAY_STATE.idFromName(name);return env.GATEWAY_STATE.get(id);}
async function ledgerCall(env,key,path,body){const stub=await ledgerStub(env,key);if(!stub)return null;return stub.fetch('https://internal/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})});}
async function readLedgerJson(r){const len=Number(r.headers.get('Content-Length')||0);if(len&&len>MAX_LEDGER_BYTES)throw Error('LEDGER_PAYLOAD_TOO_LARGE');const text=await r.text();if(new TextEncoder().encode(text).byteLength>MAX_LEDGER_BYTES)throw Error('LEDGER_PAYLOAD_TOO_LARGE');try{return JSON.parse(text);}catch(_){throw Error('LEDGER_JSON_INVALID');}}
function normalizeLedgerStateBody(body){const state=body&&body.state;if(!state||typeof state!=='object'||Array.isArray(state)||!Array.isArray(state.projects)||!Array.isArray(state.tx))throw Error('LEDGER_STATE_INVALID');const revision=Math.max(0,Number(state.dataRevision)||0),updatedAt=Math.max(0,Number(state.updatedAt)||0),expectedRevision=body.expectedRevision==null?null:Math.max(0,Number(body.expectedRevision)||0),expectedChecksum=String(body.expectedChecksum||'').toLowerCase();if(expectedChecksum&&!/^[0-9a-f]{64}$/.test(expectedChecksum))throw Error('LEDGER_EXPECTED_CHECKSUM_INVALID');return {state,revision,updatedAt,expectedRevision,expectedChecksum};}
function clientKey(r){return r.headers.get('CF-Connecting-IP')||'unknown';}
async function durableCall(binding,path,body){if(!binding)return null;const id=binding.idFromName(body.key),stub=binding.get(id),res=await stub.fetch('https://internal/'+path,{method:'POST',body:JSON.stringify(body)});return res.ok?res.json():null;}
async function rateAllowed(r,env){const limit=Math.max(1,Math.min(120,Number(env.RATE_LIMIT_PER_MINUTE)||20)),key=clientKey(r);if(String(env.REQUIRE_DURABLE_STATE||'').toLowerCase()==='true'&&!env.GATEWAY_STATE)return null;const durable=await durableCall(env.GATEWAY_STATE,'rate',{key,limit,windowMs:WINDOW_MS});if(durable)return durable.allowed===true;const now=Date.now(),old=buckets.get(key);if(!old||now-old.start>=WINDOW_MS){buckets.set(key,{start:now,count:1});return true;}old.count++;return old.count<=limit;}
async function ledgerRateAllowed(r,env){const limit=Math.max(5,Math.min(240,Number(env.LEDGER_RATE_LIMIT_PER_MINUTE)||60)),key='ledger:'+clientKey(r);if(!env.GATEWAY_STATE)return null;const durable=await durableCall(env.GATEWAY_STATE,'rate',{key,limit,windowMs:WINDOW_MS});return durable?durable.allowed===true:null;}
async function readJson(r){const len=Number(r.headers.get('Content-Length')||0);if(len&&len>MAX_BODY_BYTES)throw Error('PAYLOAD_TOO_LARGE');const text=await r.text();if(text.length>MAX_BODY_BYTES)throw Error('PAYLOAD_TOO_LARGE');return JSON.parse(text);}
function validateOcrImage(b,kind){
  const image=b&&b.image;
  if(typeof image!=='string'||!/^data:image\/(jpeg|png|webp);base64,/i.test(image))throw Error('INVALID_IMAGE');
  return {image,lang:'tha+eng',kind:kind==='boq'?'boq':'expense'};
}
function safeProviderUrl(raw){raw=String(raw||'').trim();if(!raw)return '';try{const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error();return u.href;}catch(_){throw Error('PROVIDER_URL_INVALID');}}
function providerConfig(env){const kind=String(env.OCR_PROVIDER||'generic').toLowerCase();if(!['generic','gemini'].includes(kind))throw Error('PROVIDER_UNSUPPORTED');const model=String(env.GEMINI_MODEL||'gemini-3.5-flash-lite').trim();return {kind,model,url:kind==='gemini'?'https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent':safeProviderUrl(env.OCR_UPSTREAM_URL),key:String(env.OCR_API_KEY||''),timeout:Math.max(5000,Math.min(45000,Number(env.PROVIDER_TIMEOUT_MS)||40000)),retries:env.PROVIDER_RETRIES===undefined||env.PROVIDER_RETRIES===''?1:Math.max(0,Math.min(1,Number(env.PROVIDER_RETRIES)||0))};}
function providerReady(env){try{const p=providerConfig(env);return !!p.key&&(p.kind==='gemini'||!!p.url);}catch(_){return false;}}
function providerRequest(p,payload,rid){
  if(p.kind==='gemini'){
    const m=String(payload.image||'').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);if(!m)throw Error('INVALID_IMAGE');
    const expensePrompt='คุณเป็นระบบอ่านหลักฐานค่าใช้จ่ายสำหรับบัญชีก่อสร้างด้วย vision โดยตรง รองรับทั้งบิล/ใบเสร็จ 1 รายการ บิลเงินสดลายมือไทย และภาพตารางหรือสรุปรายจ่ายที่มีหลายแถว. กรณี TOTAL จาง/อ่านไม่เต็ม ให้ใช้โครงสร้างตารางและตัวเลขในคอลัมน์จำนวนเงินช่วยตรวจ แต่ห้ามสร้างยอดที่มองไม่เห็น. กฎแรก: ถ้าภาพมีตารางรายจ่ายตั้งแต่ 2 แถวขึ้นไป ห้ามรวมทุกแถวเป็นยอดเดียว ให้คืน rows แยกทีละรายการตามแถวจริง และตั้ง amount ระดับบนสุดเป็น 0. rows แต่ละแถวต้องมี {"date":"YYYY-MM-DD หรือค่าว่าง","amount":0,"cat":"ค่าของ|ค่าแรง|ค่าประกัน/ค่างาน|ค่างานเอกสาร|ค่าเช่าอื่นๆ","sub":"รายละเอียดรายการ","partner":"ชื่อร้าน/ผู้รับเงินถ้ามี","confidence":0.0}. ข้ามหัวตาราง หัวโครงการ แถวว่าง แถวรวม subtotal/total และยอดรวมท้ายตาราง เพราะไม่ใช่ธุรกรรมใหม่. ใช้ยอดในคอลัมน์ รวม/จำนวนเงิน ของแถวนั้นเป็น amount; ถ้ามี จำนวน × ราคา/หน่วย × รวม ให้ตรวจความสัมพันธ์แต่บันทึกเฉพาะยอดรวมของแถว. วันที่ไทย พ.ศ. 2569 ให้แปลงเป็น ค.ศ. 2026 เช่น 25/9/2569 = 2026-09-25 และ 2/10/69 = 2026-10-02; ถ้าอ่านวันไม่ได้ให้ค่าว่าง ห้ามเดา. การจัดหมวด: เหล็ก ปูน ทราย สี ทินเนอร์ โบลท์ ลวดเชื่อม แผ่นเพลท และวัสดุ = ค่าของ; ค่าแรง/ช่าง = ค่าแรง; ประกันสัญญา เงินประกัน หรือเปอร์เซ็นต์ประกัน = ค่าประกัน/ค่างาน; ตราสาร อากร เอกสาร ค่าธรรมเนียม = ค่างานเอกสาร; เช่าเครื่องจักร เครื่องตัดถนน เครน รถขุด และค่าเช่า = ค่าเช่าอื่นๆ. ถ้าเป็นบิล/ใบเสร็จรายการเดียว ให้ใช้กฎเดิม: amount คือยอดที่ต้องจ่ายสุดท้าย โดย ยอดเงินสุทธิ/ยอดสุทธิ/NET TOTAL/GRAND TOTAL > รวมเงิน/TOTAL > รวมจำนวนเงิน/AMOUNT. ถ้ามี subtotal + VAT + net total ให้ใช้ยอดสุทธิหลัง VAT. ตัวอย่างบิลพิมพ์: 16 แผ่น × 265.00 = 4,240.00, VAT 7% = 296.80, ยอดเงินสุทธิ = 4,536.80 ดังนั้น amount ต้องเป็น 4536.80. บิลเงินสดลายมือ 325 จำนวน 4 บรรทัดและ TOTAL 1300 ให้ amount=1300. วันที่ 2/10/2569 หรือ 2/10/69 ให้คืน 2026-10-02 เมื่ออ่านได้ชัด. ตัวอย่างใบ PPS: เบอร์โทร 064-9893124 และเลขบิล E0080625 อยู่ส่วนหัว, มีรายการ 1,480.00 + 2,250.00 + 2,700.00 และยอดเงินทั้งสิ้น 6,430.00; ต้องอ่านเป็น rows 3 รายการกับ documentTotal=6430, ห้ามใช้ 9893124 หรือ 800625 เป็นยอดเงิน. ตัวเลข BOOK NO, BILL NO, TAX ID, เบอร์โทร วันที่ จำนวนสินค้า และ UNIT PRICE ห้ามนำมาเป็นยอดจ่าย. ชื่อลูกค้าใน CUSTOMER/NAME ไม่ใช่ partner. สำหรับตารางที่มีหลายแถว documentTotal ให้คืนเฉพาะยอดรวมสุดท้ายที่ระบุชัดว่าเป็นยอดรวมทั้งเอกสารและครอบคลุมทุกรายการ ไม่ใช้ subtotal/ยอดรวมหมวด/ยอดยกมา หากไม่ชัดเจนให้คืน null. ฟิลด์ documentTotal เป็นตัวเลขหรือ null. แถวส่วนลด VAT ภาษี และยอดชำระ/คงค้างเป็นองค์ประกอบยอด ไม่ใช่รายการซื้อใหม่. เอกสารรายการเดียวให้ amount เป็นยอดสุทธิหลังส่วนลดและ VAT. ถ้าเห็นเลขหน้า เช่น Page 1 of 2 หรือ หน้า 2/2 ให้ partialDocument=true เพราะกำลังเห็นเอกสารเพียงหน้าเดียว ห้ามถือยอดรวมท้ายเอกสารเป็นยอดของหน้านั้น; amount=0 และ documentTotal=null ต้องคืน rows แยกตามรายการซื้อที่เห็นจริงในหน้านั้น แม้มีเพียง 1 รายการ. ถ้าไม่พบการระบุหลายหน้าให้ partialDocument=false. ตอบ JSON เท่านั้น {"partialDocument":false,"text":"ข้อความที่มองเห็นทั้งหมด","documentTotal":null,"amount":0,"cat":"ค่าของ","sub":"","partner":"","date":"","confidence":0.0,"rows":[{"date":"2026-09-25","amount":24750,"cat":"ค่าประกัน/ค่างาน","sub":"ประกันสัญญา","partner":"","confidence":0.95}]}. สำหรับเอกสารรายการเดียว rows ให้เป็น [] และใช้ฟิลด์บนสุดตามปกติ. อ่านเฉพาะสิ่งที่มองเห็น ห้ามสร้างข้อมูล';
    const boqPrompt='คุณเป็นระบบอ่าน BOQ/ปร.4 งานก่อสร้างภาษาไทยจากภาพตาราง ใช้ vision ดูเส้นตาราง ตำแหน่งคอลัมน์ และตัวเลขที่พิมพ์จริง ไม่ใช่อ่านข้อความเรียงอย่างเดียว. รูปแบบหลักมีคอลัมน์ รายการ | จำนวน | หน่วย | ค่าวัสดุ(ราคาต่อหน่วย,จำนวนเงิน) | ค่าแรงงาน(ราคาต่อหน่วย,จำนวนเงิน) | รวมค่าวัสดุและแรงงาน | หมายเหตุ. สำคัญมาก: เอกสารอาจมีเลขวงกลมเขียนมือ 1-99 วางอยู่หน้าราคาต่อหน่วย เช่น วงกลม 1 แล้วตามด้วย 375.00 หรือวงกลม 21 แล้วตามด้วย 112.00; เลขวงกลมเป็นเลขกำกับ ห้ามใช้เป็น qty, unitPrice หรือ amount. ตัวอย่างแถว BOQ ราชการที่พบบ่อย: 48.00 ตร.ม. (17) 27.25 1,308.00 (31) 109.00 5,232.00 6,540.00 ต้องคืน 2 แถวของรายการเดียวกัน: qty=48, unit=ตร.ม., unitPrice=27.25, category=ค่าของ และ qty=48, unit=ตร.ม., unitPrice=109, category=ค่าแรง; เลข 17 และ 31 เป็นเลขวงกลมกำกับราคา ห้ามใช้. อีกตัวอย่าง 48.00 ตร.ม. (18) 50.64 2,430.72 (32) 35.00 1,680.00 4,110.72 ต้องคืนราคาวัสดุ 50.64 และราคาแรงงาน 35.00. ใช้เฉพาะตัวเลขพิมพ์ในช่องตาราง. ตรวจทุกแถวด้วย qty × unitPrice ≈ จำนวนเงิน โดยยอมคลาดเคลื่อนจากการปัดเศษเล็กน้อย. ถ้าหนึ่งรายการมีทั้งวัสดุและแรงงาน ให้แตกเป็น 2 แถว category "ค่าของ" และ "ค่าแรง" โดยใช้ qty/unit เดียวกัน. ถ้ามีเฉพาะวัสดุหรือเฉพาะแรงงาน ให้คืนเฉพาะแถวนั้น. แถวหัวหมวด เช่น งานโครงสร้างวิศวกรรม/งานเหล็กเสริม/งานหลังคา ไม่ใช่รายการราคา. แถว ยอดยกมา, รวมยอดยกไป, รวมราคาค่างานต้นทุน ไม่ใช่รายการ. สำหรับยอดรวมที่มองเห็น ให้คืน declaredTotal พร้อม declaredTotalScope: ถ้าเป็นยอดรวม/ยอดยกไปของ "หน้านี้" ให้ scope="page"; ถ้าเป็นยอดรวมสุดท้ายของ BOQ ทั้งเอกสารให้ scope="document"; ถ้าแยกไม่ได้ให้ scope="". ถ้าเห็นทั้งยอดหน้าและยอดทั้งเอกสาร ให้เลือกยอดทั้งเอกสาร. ห้ามเอายอดยกมาจากหน้าก่อนมาเป็น declaredTotal. ถ้าชื่อรายการต่อเนื่องลงบรรทัดถัดไปแต่ qty/ราคาอยู่บรรทัดแรก ให้รวมข้อความเป็นชื่อเดียว. อ่านเฉพาะสิ่งที่มองเห็นจริง ห้ามเดา. ถ้า unitPrice ไม่ชัดแต่ amount ชัด ห้ามคำนวณย้อนเพื่อสร้างราคา. หน่วยที่พบบ่อย: ตร.ม., ลบ.ม., ลบ.ฟ., เมตร, ม., กก., ตัน, ชุด, อัน, ตัว, แผ่น, เส้น, ท่อน, ถุง, ลูก, กล่อง, เที่ยว, งาน, หลัง, จุด, บ่อ, ต้น, เครื่อง, วัน, เดือน, ชั่วโมง. ทุกแถวให้คืน sectionCode และ sectionName จากหัวหมวด/กลุ่มงานที่มองเห็นจริงซึ่งครอบรายการนั้น เช่น "1.1" / "งานโครงสร้าง" หากหัวหมวดไม่เห็นชัดหรือไม่แน่ใจให้คืนค่าว่างทั้งสองช่อง ห้ามเดาหมวดจากชื่อรายการ. ทุกแถวต้องคืน amount เป็น "จำนวนเงิน" ที่มองเห็นในช่องของ category นั้นด้วย เพื่อใช้ตรวจสมการ qty × unitPrice ≈ amount; ถ้าจำนวนเงินของแถวนั้นอ่านไม่ชัดให้ amount=0 และห้ามคำนวณย้อนสร้าง amount เอง. ถ้ามีทั้งวัสดุและแรงงาน ให้แถวค่าของใช้จำนวนเงินวัสดุ และแถวค่าแรงใช้จำนวนเงินค่าแรง ห้ามใช้ยอดรวมวัสดุ+แรงงานแทน amount ของแต่ละแถว. ตอบ JSON เท่านั้น {"text":"ข้อความที่มองเห็น","rows":[{"name":"ชื่อรายการ","qty":1,"unit":"หน่วย","unitPrice":0,"amount":0,"category":"ค่าของ","sectionCode":"","sectionName":"","confidence":0.0}],"declaredTotal":0,"declaredTotalScope":"","confidence":0.0}. จำกัดไม่เกิน 300 แถวต่อภาพ และห้ามสร้างข้อมูลที่มองไม่เห็น'
    const prompt=payload.kind==='boq'?boqPrompt:expensePrompt+' คืน paymentStatus ในทุกแถวและระดับบนสุด เป็น paid เฉพาะเมื่อเห็นชำระแล้ว/จ่ายแล้ว, unpaid เมื่อเห็นค้างชำระ/ยังไม่ชำระ, unknown เมื่อไม่มีหลักฐานชัดเจน ห้ามเดาสถานะจากยอดหรือสีเพียงอย่างเดียว ห้ามเดาวันที่จากแถวข้างเคียง ช่องทางโอนหรือเงินสดให้ผู้ใช้ยืนยัน. ชื่อร้านค้า/ผู้รับเงินต้องเป็นชื่อผู้ขายหรือผู้รับเงินจริงที่เห็นชัดในเอกสารเท่านั้น หากไม่มีให้คืนค่าว่าง ห้ามคัดลอกหัวคอลัมน์ เช่น ว/ด/ป รายการ/ค่าแรง จำนวน ราคา/หน่วย รวม หมายเหตุ, หัวตาราง, ชื่อโครงการ, ป้ายหมวด หรือชื่อรายการมาเป็น partner; สำหรับตารางห้ามใช้ข้อความหัวแถวหรือแถวข้างเคียงเป็นผู้รับเงิน. ฟิลด์ sub ต้องเป็นรายละเอียดจากแถวรายการจริงเท่านั้น ห้ามใส่หัวคอลัมน์ หัวโครงการ แถวรวม หรือคำกำกับคอลัมน์ลงใน sub หากแยกไม่ชัดให้คืนค่าว่างเพื่อให้ผู้ใช้ตรวจสอบ.';
    return {url:p.url,headers:{'Content-Type':'application/json','x-goog-api-key':p.key,'X-AREA-Request-ID':rid},body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt},{inline_data:{mime_type:m[1].toLowerCase(),data:m[2]}}]}],generationConfig:{responseMimeType:'application/json',thinkingConfig:{thinkingLevel:'minimal'}}})};
  }
  return {url:p.url,headers:{'Content-Type':'application/json','Authorization':'Bearer '+p.key,'X-AREA-Request-ID':rid},body:JSON.stringify(payload)};
}
function cleanExpensePartner(value){
  const partner=String(value||'').replace(/\s+/g,' ').trim().slice(0,160);if(!partner)return '';
  const signals=[/ว\s*\/\s*ด\s*\/\s*ป/i,/วันที่/i,/รายการ/i,/ค่าของ|ค่าแรง/,/จำนวน/,/ราคา\s*\/\s*หน่วย/i,/รวม/,/หมายเหตุ/],hits=signals.reduce((n,re)=>n+(re.test(partner)?1:0),0),compact=partner.toLowerCase().replace(/[\s/|,;:：.·()_\-–]+/g,'');
  if(hits>=3||new Set(['ร้านค้า','ผู้รับเงิน','ร้านค้าผู้รับเงิน','ผู้รับเงินร้านค้า','ชื่อร้านค้า','ชื่อผู้รับเงิน','วดป','วันที่','รายการ','รายการค่าแรง','รายการค่าของ','ค่าแรง','ค่าของ','จำนวน','ราคาหน่วย','รวม','หมายเหตุ']).has(compact))return '';
  return partner;
}
function cleanExpenseDescription(value){
  const sub=String(value||'').replace(/\s+/g,' ').trim().slice(0,160);if(!sub)return '';
  const signals=[/ว\s*\/\s*ด\s*\/\s*ป/i,/วันที่/i,/รายการ\s*\/\s*(?:ค่า)?(?:แรง|ของ)/i,/จำนวน(?:\s*เงิน)?/i,/ราคา\s*\/\s*หน่วย/i,/หมายเหตุ/i],hits=signals.reduce((n,re)=>n+(re.test(sub)?1:0),0),compact=sub.toLowerCase().replace(/[\s/|,;:：.·()_\-–]+/g,'');
  if(hits>=3||new Set(['ว/ด/ป','วันที่','รายการ','รายการค่าแรง','รายการค่าของ','จำนวน','จำนวนเงิน','ราคาหน่วย','หมายเหตุ'].map(x=>x.replace(/[\s/|,;:：.·()_\-–]+/g,''))).has(compact))return '';
  return sub;
}
function cleanExpense(data){
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('PROVIDER_INVALID_RESPONSE');
  const cats=new Set(['ค่าของ','ค่าแรง','ค่าประกัน/ค่างาน','ค่างานเอกสาร','ค่าเช่าอื่นๆ']),rawRows=Array.isArray(data.rows)?data.rows.slice(0,80):[],rows=[];
  for(const row of rawRows){
    if(!row||typeof row!=='object')continue;
    const amount=Number(row.amount)||0;if(!isFinite(amount)||amount<0)continue;
    const date=String(row.date||'').slice(0,10),sub=cleanExpenseDescription(row.sub||row.description),partner=cleanExpensePartner(row.partner),cat0=String(row.cat||'ค่าของ'),cat=cats.has(cat0)?cat0:'ค่าของ',confidence=Math.max(0,Math.min(1,Number(row.confidence)||0));
    if(!(amount>0)&&!date&&!sub)continue;
    rows.push({date,amount,cat,sub,partner,confidence});
  }
  const rawAmount=Number(data.amount)||0;if(!isFinite(rawAmount)||rawAmount<0)throw Error('PROVIDER_INVALID_RESPONSE');
  const rawDocumentTotal=data.documentTotal==null||data.documentTotal===''?null:Number(data.documentTotal);
  if(rawDocumentTotal!==null&&(!isFinite(rawDocumentTotal)||rawDocumentTotal<0||rawDocumentTotal>1000000000))throw Error('PROVIDER_INVALID_RESPONSE');
  const partialDocument=data.partialDocument===true||/\bpage\s*\d+\s*(?:of|\/)\s*(?:[2-9]|[1-9]\d+)\b|หน้า\s*\d+\s*(?:\/|จาก|ของ)\s*(?:[2-9]|[1-9]\d+)(?!\d)/i.test(String(data.text||'').replace(/[๐-๙]/g,x=>String('๐๑๒๓๔๕๖๗๘๙'.indexOf(x))));
  const amount=partialDocument||rows.length>1?0:rawAmount;
  return {text:String(data.text||'').slice(0,20000),amount,partialDocument,documentTotal:partialDocument?null:rawDocumentTotal,cat:String(data.cat||'ค่าของ').slice(0,80),sub:cleanExpenseDescription(data.sub),partner:cleanExpensePartner(data.partner),date:String(data.date||'').slice(0,10),confidence:Math.max(0,Math.min(1,Number(data.confidence)||0)),rows};
}
function cleanBoq(data){
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('PROVIDER_INVALID_RESPONSE');
  const rows=Array.isArray(data.rows)?data.rows.slice(0,300):[],clean=[];
  for(const row of rows){
    if(!row||typeof row!=='object')continue;
    const name=String(row.name||'').replace(/\s+/g,' ').trim().slice(0,180),qty=Number(row.qty),unit=String(row.unit||'').replace(/\s+/g,' ').trim().slice(0,40),unitPrice=Number(row.unitPrice),rawAmount=Number(row.amount),amount=isFinite(rawAmount)&&rawAmount>0?rawAmount:0,category=String(row.category||'ค่าของ')==='ค่าแรง'?'ค่าแรง':'ค่าของ',sectionCode=String(row.sectionCode||'').replace(/\s+/g,' ').trim().slice(0,60),sectionName=String(row.sectionName||'').replace(/\s+/g,' ').trim().slice(0,120),confidence=Math.max(0,Math.min(1,Number(row.confidence)||0));
    if(name.length<2||!(qty>0)||!isFinite(qty)||qty>1000000||!(unitPrice>=0)||!isFinite(unitPrice)||unitPrice>1000000000)continue;
    const equationError=amount>0?Math.abs(qty*unitPrice-amount)/Math.max(1,amount):0,equationOk=amount>0?equationError<=.03:null;
    clean.push({name,qty,unit,unitPrice,amount,category,sectionCode,sectionName,confidence,equationError,equationOk});
  }
  const declaredTotal=Number(data.declaredTotal)||0,scope0=String(data.declaredTotalScope||'').toLowerCase(),declaredTotalScope=scope0==='page'||scope0==='document'?scope0:'';
  return {text:String(data.text||'').slice(0,30000),rows:clean,declaredTotal:isFinite(declaredTotal)&&declaredTotal>0?declaredTotal:0,declaredTotalScope,confidence:Math.max(0,Math.min(1,Number(data.confidence)||0))};
}
function geminiJson(data){
  const parts=data&&data.candidates&&data.candidates[0]&&data.candidates[0].content&&data.candidates[0].content.parts,text=Array.isArray(parts)?parts.map(x=>x&&x.text||'').join('').trim():'';
  if(!text)throw Error('PROVIDER_INVALID_RESPONSE');
  try{return JSON.parse(text.replace(/^\`\`\`(?:json)?\s*/i,'').replace(/\s*\`\`\`$/,''));}catch(_){throw Error('PROVIDER_INVALID_RESPONSE');}
}
function geminiExpense(data){return cleanExpense(geminiJson(data));}
function geminiBoq(data){return cleanBoq(geminiJson(data));}
function retryableStatus(s){return s===408||s===429||s>=500;}
async function providerError(res){
  const error=Error('PROVIDER_HTTP_'+res.status);error.providerStatus=res.status;
  if(res.status!==400&&res.status!==401&&res.status!==403)return error;
  let body='',reader;
  try{reader=res.body&&res.body.getReader();if(reader){const decoder=new TextDecoder();let size=0;while(size<8192){const part=await reader.read();if(part.done)break;const bytes=part.value.subarray(0,8192-size);size+=bytes.length;body+=decoder.decode(bytes,{stream:true});}reader.cancel().catch(()=>{});}else body=(await res.text()).slice(0,8192);}catch(_){}
  let message='';try{const data=JSON.parse(body);message=String(data.error&&data.error.message||data.message||'');}catch(_){}
  if(res.status===401||res.status===403||/api.?key.{0,40}(?:invalid|expired|not valid)|(?:invalid|expired).{0,40}api.?key|unauthenticated/i.test(message))error.message='PROVIDER_AUTH_FAILED';
  else if(/(?:image|inline.?data).{0,100}(?:decode|invalid|corrupt|unsupported|processing)|(?:decode|invalid|corrupt|unsupported).{0,100}image/i.test(message))error.message='PROVIDER_IMAGE_INVALID';
  else if(/unknown name|unknown field|unsupported.{0,50}(?:parameter|config|field)|(?:generationconfig|thinkingconfig).{0,60}(?:invalid|unsupported)/i.test(message))error.message='PROVIDER_REQUEST_INVALID';
  return error;
}
async function providerFetch(p,payload,rid){let last;for(let attempt=0;attempt<=p.retries;attempt++){const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),p.timeout);try{const rq=providerRequest(p,payload,rid),res=await fetch(rq.url,{method:'POST',headers:rq.headers,body:rq.body,signal:ctrl.signal});if(res.ok)return res;last=await providerError(res);if(!retryableStatus(res.status)||attempt>=p.retries)throw last;}catch(e){last=e;if(attempt>=p.retries||e.providerStatus&&!retryableStatus(e.providerStatus)||String(e&&e.message||'').startsWith('PROVIDER_HTTP_')&&!retryableStatus(Number(String(e.message).split('_').pop())))throw e;}finally{clearTimeout(timer);}}throw last||Error('PROVIDER_FAILED');}
async function readProviderJson(res){const len=Number(res.headers.get('Content-Length')||0);if(len&&len>MAX_PROVIDER_BYTES)throw Error('PROVIDER_RESPONSE_TOO_LARGE');const text=await res.text();if(new TextEncoder().encode(text).byteLength>MAX_PROVIDER_BYTES)throw Error('PROVIDER_RESPONSE_TOO_LARGE');try{return JSON.parse(text);}catch(_){throw Error('PROVIDER_INVALID_RESPONSE');}}
async function expenseOcr(payload,env,rid){
  const p=providerConfig(env);if(!p.key||(p.kind==='generic'&&!p.url))throw Error('PROVIDER_NOT_CONFIGURED');
  const res=await providerFetch(p,payload,rid),data=await readProviderJson(res);return p.kind==='gemini'?geminiExpense(data):cleanExpense(data);
}
async function boqOcr(payload,env,rid){
  const p=providerConfig(env);if(!p.key||(p.kind==='generic'&&!p.url))throw Error('PROVIDER_NOT_CONFIGURED');
  const res=await providerFetch(p,payload,rid),data=await readProviderJson(res);return p.kind==='gemini'?geminiBoq(data):cleanBoq(data);
}
async function idemGet(env,key){const d=await durableCall(env.GATEWAY_STATE,'idem-get',{key,windowMs:WINDOW_MS});if(d)return d.hit?d.value:null;const x=idempotency.get(key);if(!x)return null;if(Date.now()-x.at>WINDOW_MS){idempotency.delete(key);return null;}return x.value;}
async function idemSet(env,key,value){const d=await durableCall(env.GATEWAY_STATE,'idem-set',{key,windowMs:WINDOW_MS,value});if(d)return;idempotency.set(key,{at:Date.now(),value});if(idempotency.size>500)idempotency.delete(idempotency.keys().next().value);}
function auditMeta(rid,origin,status,started,provider){return {requestId:rid,origin,status,provider,durationMs:Date.now()-started,at:new Date().toISOString()};}
async function audit(env,meta){if(!env.GATEWAY_AUDIT)return;try{await env.GATEWAY_AUDIT.put('audit/'+meta.at+'/'+meta.requestId+'.json',JSON.stringify(meta),{httpMetadata:{contentType:'application/json'}});}catch(_){}}
export class GatewayState {
  constructor(state){this.state=state;}
  async fetch(request){
    const path=new URL(request.url).pathname,body=await request.json(),now=Date.now(),storage=this.state.storage;
    if(path==='/rate'){
      const k='rate:'+body.key,old=await storage.get(k),windowMs=Math.max(1000,+body.windowMs||WINDOW_MS),limit=Math.max(1,+body.limit||20);
      const next=!old||now-old.start>=windowMs?{start:now,count:1}:{start:old.start,count:old.count+1};
      await storage.put(k,next);await storage.setAlarm(now+windowMs*2);
      return json({allowed:next.count<=limit});
    }
    if(path==='/idem-get'){
      const ik='idem:'+body.key,x=await storage.get(ik),windowMs=Math.max(1000,+body.windowMs||WINDOW_MS);if(!x)return json({hit:false});if(now-x.at>windowMs){await storage.delete(ik);return json({hit:false});}
      return json({hit:true,value:x.value});
    }
    if(path==='/idem-set'){
      const windowMs=Math.max(1000,+body.windowMs||WINDOW_MS);await storage.put('idem:'+body.key,{at:now,value:body.value});await storage.setAlarm(now+windowMs);return json({ok:true});
    }
    if(path==='/ledger-meta'){
      const m=await storage.get('ledger:manifest');return json(m?{hit:true,meta:m}:{hit:false});
    }
    if(path==='/ledger-get'){
      const m=await storage.get('ledger:manifest');if(!m)return json({hit:false});
      const parts=[];let total=0;
      for(let i=0;i<m.chunks;i++){const v=await storage.get('ledger:chunk:'+m.generation+':'+i);if(v==null)return json({error:'LEDGER_CHUNK_MISSING'},500);const u=v instanceof Uint8Array?v:new Uint8Array(v);parts.push(u);total+=u.byteLength;}
      const all=new Uint8Array(total);let off=0;for(const p of parts){all.set(p,off);off+=p.byteLength;}
      const payload=new TextDecoder().decode(all);return json({hit:true,meta:m,payload});
    }
    if(path==='/ledger-history'){
      const current=await storage.get('ledger:manifest'),previous=await storage.get('ledger:previous');
      const pub=m=>m?{revision:m.revision,updatedAt:m.updatedAt,checksum:m.checksum,bytes:m.bytes,savedAt:m.savedAt}:null;
      return json({ok:true,current:pub(current),previous:pub(previous)});
    }
    if(path==='/ledger-put'){
      const payload=String(body.payload||''),bytes=new TextEncoder().encode(payload);if(!payload||bytes.byteLength>MAX_LEDGER_BYTES)return json({error:'LEDGER_PAYLOAD_TOO_LARGE'},413);
      let parsed;try{parsed=JSON.parse(payload);}catch(_){return json({error:'LEDGER_JSON_INVALID'},400);}
      if(!parsed||typeof parsed!=='object'||!Array.isArray(parsed.projects)||!Array.isArray(parsed.tx)||!Array.isArray(parsed.boq))return json({error:'LEDGER_STATE_INVALID'},400);
      const current=await storage.get('ledger:manifest'),olderPrevious=await storage.get('ledger:previous'),expected=body.expectedRevision==null?null:Math.max(0,+body.expectedRevision||0),incoming=Math.max(0,+body.revision||0);
      if(current&&expected!==null&&expected!==current.revision)return json({error:'LEDGER_REVISION_CONFLICT',current:{revision:current.revision,updatedAt:current.updatedAt,checksum:current.checksum}},409);
      if(current&&!body.expectedChecksum)return json({error:'LEDGER_REVISION_CONFLICT',current:{revision:current.revision,updatedAt:current.updatedAt,checksum:current.checksum}},409);
      if(current&&String(body.expectedChecksum).toLowerCase()!==String(current.checksum||'').toLowerCase())return json({error:'LEDGER_REVISION_CONFLICT',current:{revision:current.revision,updatedAt:current.updatedAt,checksum:current.checksum}},409);
      if(!current&&expected!==null&&expected!==0)return json({error:'LEDGER_REVISION_CONFLICT',current:null},409);
      if(current&&incoming<current.revision)return json({error:'LEDGER_REVISION_CONFLICT',current:{revision:current.revision,updatedAt:current.updatedAt,checksum:current.checksum}},409);
      const generation=crypto.randomUUID(),chunks=Math.max(1,Math.ceil(bytes.byteLength/LEDGER_CHUNK_BYTES)),checksum=await sha256Hex(payload);
      for(let i=0;i<chunks;i++){const part=bytes.slice(i*LEDGER_CHUNK_BYTES,Math.min(bytes.byteLength,(i+1)*LEDGER_CHUNK_BYTES));await storage.put('ledger:chunk:'+generation+':'+i,part);}
      const manifest={revision:incoming,updatedAt:Math.max(0,+body.updatedAt||0),checksum,bytes:bytes.byteLength,chunks,generation,savedAt:new Date().toISOString()};
      if(current)await storage.put('ledger:previous',current);else await storage.delete('ledger:previous');
      await storage.put('ledger:manifest',manifest);
      if(olderPrevious&&olderPrevious.generation&&(!current||olderPrevious.generation!==current.generation)&&olderPrevious.generation!==generation){for(let i=0;i<(olderPrevious.chunks||0);i++)await storage.delete('ledger:chunk:'+olderPrevious.generation+':'+i);}
      return json({ok:true,meta:manifest,previous:current?{revision:current.revision,updatedAt:current.updatedAt,checksum:current.checksum,bytes:current.bytes,savedAt:current.savedAt}:null});
    }
    if(path==='/ledger-restore-previous'){
      const current=await storage.get('ledger:manifest'),previous=await storage.get('ledger:previous');if(!current||!previous)return json({error:'LEDGER_PREVIOUS_NOT_FOUND'},404);
      const parts=[];let total=0;for(let i=0;i<previous.chunks;i++){const v=await storage.get('ledger:chunk:'+previous.generation+':'+i);if(v==null)return json({error:'LEDGER_CHUNK_MISSING'},500);const u=v instanceof Uint8Array?v:new Uint8Array(v);parts.push(u);total+=u.byteLength;}
      const all=new Uint8Array(total);let off=0;for(const p of parts){all.set(p,off);off+=p.byteLength;}
      let restored;try{restored=JSON.parse(new TextDecoder().decode(all));}catch(_){return json({error:'LEDGER_JSON_INVALID'},500);}
      if(!restored||!Array.isArray(restored.projects)||!Array.isArray(restored.tx)||!Array.isArray(restored.boq))return json({error:'LEDGER_STATE_INVALID'},500);
      restored.dataRevision=Math.max(+current.revision||0,+restored.dataRevision||0)+1;restored.updatedAt=Math.max(Date.now(),(+restored.updatedAt||0)+1);
      const payload=JSON.stringify(restored),bytes=new TextEncoder().encode(payload);if(bytes.byteLength>MAX_LEDGER_BYTES)return json({error:'LEDGER_PAYLOAD_TOO_LARGE'},413);
      const generation=crypto.randomUUID(),chunks=Math.max(1,Math.ceil(bytes.byteLength/LEDGER_CHUNK_BYTES)),checksum=await sha256Hex(payload);
      for(let i=0;i<chunks;i++){const part=bytes.slice(i*LEDGER_CHUNK_BYTES,Math.min(bytes.byteLength,(i+1)*LEDGER_CHUNK_BYTES));await storage.put('ledger:chunk:'+generation+':'+i,part);}
      const manifest={revision:restored.dataRevision,updatedAt:restored.updatedAt,checksum,bytes:bytes.byteLength,chunks,generation,savedAt:new Date().toISOString(),restoredFrom:previous.revision};
      await storage.put('ledger:previous',current);await storage.put('ledger:manifest',manifest);
      if(previous.generation&&previous.generation!==current.generation&&previous.generation!==generation){for(let i=0;i<(previous.chunks||0);i++)await storage.delete('ledger:chunk:'+previous.generation+':'+i);}
      return json({ok:true,meta:{revision:manifest.revision,updatedAt:manifest.updatedAt,checksum:manifest.checksum,bytes:manifest.bytes,savedAt:manifest.savedAt,restoredFrom:manifest.restoredFrom},previous:{revision:current.revision,updatedAt:current.updatedAt,checksum:current.checksum,bytes:current.bytes,savedAt:current.savedAt}});
    }
    return json({error:'STATE_ROUTE_NOT_FOUND'},404);
  }
  async alarm(){await this.state.storage.deleteAll();}
}
export default{async fetch(request,env){
  const started=Date.now(),url=new URL(request.url),rid=requestId(request),origin=corsOrigin(request,env),sentOrigin=request.headers.get('Origin')||'';
  if((url.pathname==='/'||url.pathname==='/index.html')&&(request.method==='GET'||request.method==='HEAD')){
    if(!env.ASSETS||typeof env.ASSETS.fetch!=='function')return json({error:'APP_SHELL_UNAVAILABLE'},503,'',rid);
    const shell=await env.ASSETS.fetch(request),headers=new Headers(shell.headers);headers.set('Cache-Control','no-store');headers.set('Pragma','no-cache');
    return new Response(shell.body,{status:shell.status,statusText:shell.statusText,headers});
  }
  if(url.pathname==='/health'&&request.method==='GET'){if(sentOrigin&&!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);const c=await productionPlatformStatus(env);return json({ok:true,service:'area-ledger-ai-gateway',protocol:PROTOCOL_VERSION,providerConfigured:c.providerConfigured,durableState:c.durableState,cloudLedger:c.durableState,cloudLedgerBackup:c.durableState,d1Ledger:c.d1Ledger,d1Schema:c.d1Schema,r2Files:c.r2Files,productionReady:c.ready,auditSink:!!env.GATEWAY_AUDIT},200,origin,rid);}
  if(url.pathname==='/ready'&&request.method==='GET'){if(sentOrigin&&!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);const providerConfigured=providerReady(env),durableState=!!env.GATEWAY_STATE,allowedOriginCount=allowedOrigins(env).length,ready=providerConfigured&&durableState;return json({ok:ready,service:'area-ledger-ai-gateway',protocol:PROTOCOL_VERSION,providerConfigured,durableState,cloudLedger:durableState,d1Ledger:d1Ready(env),r2Files:r2Ready(env),sameOriginAllowed:true,allowedOriginCount,auditSink:!!env.GATEWAY_AUDIT},ready?200:503,origin,rid);}
  if(url.pathname==='/v1/public/profile'&&request.method==='GET'){
    if(sentOrigin&&!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);
    const id=String(url.searchParams.get('id')||'').toLowerCase();if(!publicIdOk(id))return json({error:'PUBLIC_PROFILE_ID_INVALID'},400,origin,rid);
    const row=await publicProfileRowById(env,id,true);if(!row)return json({error:'PUBLIC_PROFILE_NOT_FOUND'},404,origin,rid);
    let snapshot;try{snapshot=JSON.parse(row.snapshotJson||'{}');}catch(_){return json({error:'PUBLIC_PROFILE_CORRUPT'},500,origin,rid);}
    return json({ok:true,publicId:id,updatedAt:row.updatedAt,snapshot},200,origin,rid);
  }
  if(url.pathname==='/v1/public/profile-media'&&request.method==='GET'){
    if(sentOrigin&&!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);
    const id=String(url.searchParams.get('id')||'').toLowerCase(),key=String(url.searchParams.get('key')||'');if(!publicIdOk(id))return json({error:'PUBLIC_PROFILE_ID_INVALID'},400,origin,rid);
    const row=await publicProfileRowById(env,id,true);if(!row)return json({error:'PUBLIC_PROFILE_NOT_FOUND'},404,origin,rid);
    let snapshot;try{snapshot=JSON.parse(row.snapshotJson||'{}');}catch(_){return json({error:'PUBLIC_PROFILE_CORRUPT'},500,origin,rid);}
    if(!publicProfileRefs(snapshot).has(key))return json({error:'PUBLIC_MEDIA_DENIED'},403,origin,rid);
    const x=await r2Get(env,String(row.ledgerHash||''),key);if(!x.ok)return json({error:x.error},x.status||500,origin,rid);if(!/^image\//i.test(x.mime))return json({error:'PUBLIC_MEDIA_TYPE_DENIED'},403,origin,rid);
    const h=new Headers({'Content-Type':x.mime,'Cache-Control':'public, max-age=3600, stale-while-revalidate=86400','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-AREA-Request-ID':rid});if(origin)h.set('Access-Control-Allow-Origin',origin);if(x.etag)h.set('ETag',x.etag);return new Response(x.obj.body,{status:200,headers:h});
  }
  if(request.method==='OPTIONS')return origin?json({ok:true,protocol:PROTOCOL_VERSION},204,origin,rid):json({error:'ORIGIN_DENIED'},403,'',rid);
  if(url.pathname==='/v1/profile/public-status'||url.pathname==='/v1/profile/publish'||url.pathname==='/v1/profile/revoke'){
    if(sentOrigin&&!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);
    if(!protocolOk(request))return json({error:'PROTOCOL_VERSION_REQUIRED',protocol:PROTOCOL_VERSION},426,origin,rid);
    const access=ledgerAccessKey(request);if(!access)return json({error:'LEDGER_KEY_REQUIRED'},401,origin,rid);
    const ledgerHash=await sha256Hex(access),rate=await ledgerRateAllowed(request,env);if(rate===null)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);if(!rate)return json({error:'RATE_LIMITED'},429,origin,rid);
    if(url.pathname==='/v1/profile/public-status'&&request.method==='GET'){const x=await publicProfileStatus(env,ledgerHash);return json(x,x.ok?200:503,origin,rid);}
    if(url.pathname==='/v1/profile/publish'&&request.method==='POST'){let body;try{body=await readLedgerJson(request);}catch(e){return json({error:String(e&&e.message||'PUBLIC_PROFILE_INVALID')},400,origin,rid);}const x=await publicProfilePublish(env,ledgerHash,body);return json(x,x.ok?200:(x.error==='PUBLIC_PROFILE_TOO_LARGE'?413:500),origin,rid);}
    if(url.pathname==='/v1/profile/revoke'&&request.method==='POST'){const x=await publicProfileRevoke(env,ledgerHash);return json(x,x.ok?200:500,origin,rid);}
    return json({error:'METHOD_NOT_ALLOWED'},405,origin,rid);
  }
  if(url.pathname==='/v1/files/status'||url.pathname==='/v1/files/list'||url.pathname==='/v1/files/probe'||url.pathname==='/v1/files/upload'||url.pathname==='/v1/files/object'||url.pathname==='/v1/files/delete'){
    if(sentOrigin&&!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);
    if(!protocolOk(request))return json({error:'PROTOCOL_VERSION_REQUIRED',protocol:PROTOCOL_VERSION},426,origin,rid);
    const access=ledgerAccessKey(request);if(!access)return json({error:'LEDGER_KEY_REQUIRED'},401,origin,rid);
    const ledgerHash=await sha256Hex(access);
    if(url.pathname==='/v1/files/status'&&request.method==='GET')return json({ok:r2Ready(env),configured:r2Ready(env),maxFileBytes:MAX_FILE_BYTES,d1Index:d1Ready(env)},r2Ready(env)?200:501,origin,rid);
    if(url.pathname==='/v1/files/probe'&&request.method==='POST'){const x=await r2Probe(env,ledgerHash);return json(x,x.ok?200:(x.status||500),origin,rid);}
    if(url.pathname==='/v1/files/list'&&request.method==='GET'){
      if(!d1Ready(env))return json({error:'D1_NOT_CONFIGURED'},501,origin,rid);
      try{const q=await env.LEDGER_DB.prepare('SELECT object_key AS key,entity_type AS entityType,entity_id AS entityId,file_name AS name,mime,size_bytes AS size,sha256,created_at AS createdAt FROM ledger_files WHERE ledger_hash=? ORDER BY created_at DESC LIMIT 500').bind(ledgerHash).all();return json({ok:true,files:(q&&q.results)||[]},200,origin,rid);}
      catch(_){return json({error:'D1_FILE_INDEX_NOT_READY'},503,origin,rid);}
    }
    if(url.pathname==='/v1/files/upload'&&request.method==='POST'){
      try{const b=await readLedgerJson(request),x=await r2Upload(env,ledgerHash,b);return json(x,x.ok?200:(x.error==='R2_NOT_CONFIGURED'?501:400),origin,rid);}
      catch(e){const code=String(e&&e.message||'FILE_UPLOAD_ERROR'),status=code==='FILE_TOO_LARGE'?413:code==='LEDGER_PAYLOAD_TOO_LARGE'?413:400;return json({error:code},status,origin,rid);}
    }
    if(url.pathname==='/v1/files/object'&&request.method==='GET'){
      const x=await r2Get(env,ledgerHash,url.searchParams.get('key')||'');if(!x.ok)return json({error:x.error},x.status||500,origin,rid);
      const h=new Headers({'Content-Type':x.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-AREA-Request-ID':rid});if(origin)h.set('Access-Control-Allow-Origin',origin);if(x.etag)h.set('ETag',x.etag);if(x.size)h.set('Content-Length',String(x.size));return new Response(x.obj.body,{status:200,headers:h});
    }
    if(url.pathname==='/v1/files/delete'&&request.method==='POST'){
      let b;try{b=await readJson(request);}catch(e){return json({error:'FILE_DELETE_INVALID'},400,origin,rid);}const x=await r2Delete(env,ledgerHash,String(b&&b.key||''));return json(x,x.ok?200:(x.status||500),origin,rid);
    }
    return json({error:'METHOD_NOT_ALLOWED'},405,origin,rid);
  }
  if(url.pathname==='/v1/platform/status'&&request.method==='GET'){
    if(sentOrigin&&!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);
    if(!protocolOk(request))return json({error:'PROTOCOL_VERSION_REQUIRED',protocol:PROTOCOL_VERSION},426,origin,rid);
    const c=await productionPlatformStatus(env);return json({ok:true,service:'area-ledger-ai-gateway',protocol:PROTOCOL_VERSION,components:c,productionReady:c.ready,cloudflareOnly:true},200,origin,rid);
  }
  if(url.pathname==='/v1/ledger/d1-status'||url.pathname==='/v1/ledger/d1-migrate'||url.pathname==='/v1/ledger/d1-read'||url.pathname==='/v1/ledger/reconcile'){
    if(sentOrigin&&!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);
    if(!protocolOk(request))return json({error:'PROTOCOL_VERSION_REQUIRED',protocol:PROTOCOL_VERSION},426,origin,rid);
    const access=ledgerAccessKey(request);if(!access)return json({error:'LEDGER_KEY_REQUIRED'},401,origin,rid);
    const ledgerHash=await sha256Hex(access);
    if(url.pathname==='/v1/ledger/d1-status'&&request.method==='GET'){const x=await d1LedgerStatus(env,ledgerHash);return json(x,x.ok?200:(x.configured?503:501),origin,rid);}
    if(url.pathname==='/v1/ledger/d1-read'&&request.method==='GET'){const x=await d1ReadLedger(env,ledgerHash);return json(x,x.ok?200:(x.configured?500:501),origin,rid);}
    if(url.pathname==='/v1/ledger/reconcile'&&(request.method==='GET'||request.method==='POST')){
      if(!d1Ready(env))return json({error:'D1_NOT_CONFIGURED'},501,origin,rid);
      const dr=await ledgerCall(env,access,'ledger-get',{});if(!dr)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);const ds=await dr.json();if(!dr.ok)return json(ds,dr.status,origin,rid);if(!ds.hit)return json({error:'LEDGER_CLOUD_EMPTY'},409,origin,rid);
      let durableState;try{durableState=JSON.parse(ds.payload);}catch(_){return json({error:'LEDGER_CLOUD_CORRUPT'},500,origin,rid);}
      let d1=await d1ReadLedger(env,ledgerHash),durableSemantic=await d1SemanticChecksum(durableState),matched=!!(d1.ok&&d1.hit&&d1.meta&&String(d1.meta.semanticChecksum||'')===durableSemantic);
      if(request.method==='POST'&&!matched){const m=await d1MirrorLedger(env,ledgerHash,durableState,ds.meta||{});if(!m.ok)return json({ok:false,matched:false,repaired:false,error:m.error||'D1_MIRROR_FAILED'},500,origin,rid);d1=await d1ReadLedger(env,ledgerHash);matched=!!(d1.ok&&d1.hit&&d1.meta&&String(d1.meta.semanticChecksum||'')===durableSemantic);}
      const diff=await d1ReconcileDiff(durableState,d1&&d1.state||{});return json({ok:true,matched,repaired:request.method==='POST'&&matched,durable:{revision:ds.meta&&ds.meta.revision||0,semanticChecksum:durableSemantic},d1:d1&&d1.meta||null,diff},matched?200:409,origin,rid);
    }
    if(url.pathname==='/v1/ledger/d1-migrate'&&request.method==='POST'){
      if(!d1Ready(env))return json({error:'D1_NOT_CONFIGURED'},501,origin,rid);
      const r=await ledgerCall(env,access,'ledger-get',{});if(!r)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);const x=await r.json();
      if(!r.ok)return json(x,r.status,origin,rid);if(!x.hit)return json({error:'LEDGER_CLOUD_EMPTY'},409,origin,rid);
      let state;try{state=JSON.parse(x.payload);}catch(_){return json({error:'LEDGER_CLOUD_CORRUPT'},500,origin,rid);}
      const h=await d1MirrorLedger(env,ledgerHash,state,x.meta||{});return json(h,h.ok?200:500,origin,rid);
    }
    return json({error:'METHOD_NOT_ALLOWED'},405,origin,rid);
  }
  if(['/v1/ledger/state','/v1/ledger/status','/v1/ledger/history','/v1/ledger/restore-previous'].includes(url.pathname)){
    if(sentOrigin&&!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);
    if(!protocolOk(request))return json({error:'PROTOCOL_VERSION_REQUIRED',protocol:PROTOCOL_VERSION},426,origin,rid);
    const access=ledgerAccessKey(request);if(!access)return json({error:'LEDGER_KEY_REQUIRED'},401,origin,rid);
    if(!env.GATEWAY_STATE)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);
    const ledgerRate=await ledgerRateAllowed(request,env);if(ledgerRate===null)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);if(!ledgerRate)return json({error:'RATE_LIMITED'},429,origin,rid);
    try{
      if(url.pathname==='/v1/ledger/status'&&request.method==='GET'){const r=await ledgerCall(env,access,'ledger-meta',{});if(!r)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);const x=await r.json();return json({ok:true,hit:!!x.hit,meta:x.meta||null},r.status,origin,rid);}
      if(url.pathname==='/v1/ledger/history'&&request.method==='GET'){const r=await ledgerCall(env,access,'ledger-history',{});if(!r)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);return json(await r.json(),r.status,origin,rid);}
      if(url.pathname==='/v1/ledger/restore-previous'&&request.method==='POST'){const r=await ledgerCall(env,access,'ledger-restore-previous',{});if(!r)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);return json(await r.json(),r.status,origin,rid);}
      if(url.pathname==='/v1/ledger/state'&&request.method==='GET'){const r=await ledgerCall(env,access,'ledger-get',{});if(!r)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);const x=await r.json();if(!r.ok)return json(x,r.status,origin,rid);if(!x.hit)return json({ok:true,hit:false,meta:null,state:null},200,origin,rid);let state;try{state=JSON.parse(x.payload);}catch(_){return json({error:'LEDGER_CLOUD_CORRUPT'},500,origin,rid);}return json({ok:true,hit:true,meta:x.meta,state},200,origin,rid);}
      if(url.pathname==='/v1/ledger/state'&&request.method==='PUT'){const b=normalizeLedgerStateBody(await readLedgerJson(request)),payload=JSON.stringify(b.state);if(new TextEncoder().encode(payload).byteLength>MAX_LEDGER_BYTES)throw Error('LEDGER_PAYLOAD_TOO_LARGE');const r=await ledgerCall(env,access,'ledger-put',{payload,revision:b.revision,updatedAt:b.updatedAt,expectedRevision:b.expectedRevision,expectedChecksum:b.expectedChecksum});if(!r)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);const x=await r.json();return json(x,r.status,origin,rid);}
      return json({error:'METHOD_NOT_ALLOWED'},405,origin,rid);
    }catch(e){const code=String(e&&e.message||'LEDGER_ERROR'),status=code==='LEDGER_PAYLOAD_TOO_LARGE'?413:code==='LEDGER_JSON_INVALID'||code==='LEDGER_STATE_INVALID'?400:500;return json({error:code},status,origin,rid);}
  }
  if(url.pathname==='/v1/google/oauth/callback'&&request.method==='GET'){
    const callbackError=(message,status)=>new Response(message,{status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    let callbackStage='state';
    try{
    if(!googleConfigured(env))return callbackError('GOOGLE_NOT_CONFIGURED',503);
    const state=String(url.searchParams.get('state')||''),code=String(url.searchParams.get('code')||'');if(!state||!code)return callbackError('GOOGLE_CALLBACK_INVALID',400);
    const sh=await sha256Hex(state),row=await env.LEDGER_DB.prepare('SELECT ledger_hash AS ledgerHash,code_verifier AS codeVerifier,return_url AS returnUrl,expires_at AS expiresAt FROM google_oauth_states WHERE state_hash=? LIMIT 1').bind(sh).first();await env.LEDGER_DB.prepare('DELETE FROM google_oauth_states WHERE state_hash=?').bind(sh).run();
    if(!row||+row.expiresAt<Date.now())return callbackError('GOOGLE_STATE_EXPIRED: Start a new Google connection from AREA Ledger.',400);
    const redirectUri=new URL('/v1/google/oauth/callback',request.url).toString(),form=new URLSearchParams({client_id:String(env.GOOGLE_CLIENT_ID),client_secret:String(env.GOOGLE_CLIENT_SECRET),code,code_verifier:String(row.codeVerifier),grant_type:'authorization_code',redirect_uri:redirectUri});
    callbackStage='token';
    const tr=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form});let td={};try{td=await tr.json();}catch(_){}
    if(!tr.ok||!td.refresh_token){const tokenError=['invalid_client','invalid_grant','unauthorized_client','invalid_request','invalid_scope','access_denied'].includes(td.error)?td.error:!td.refresh_token&&tr.ok?'refresh_token_missing':'token_exchange_failed';return callbackError('GOOGLE_TOKEN_EXCHANGE_FAILED: '+tokenError,502);}
    let email='';try{const ui=await googleJson('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+td.access_token}});email=cleanFileMeta(ui.email,160);}catch(_){}
    callbackStage='save';
    const enc=await googleEncrypt(env,td.refresh_token),now=new Date().toISOString();await env.LEDGER_DB.prepare('INSERT INTO google_connections (ledger_hash,email,refresh_token_enc,scopes,connected_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(ledger_hash) DO UPDATE SET email=excluded.email,refresh_token_enc=excluded.refresh_token_enc,scopes=excluded.scopes,updated_at=excluded.updated_at').bind(row.ledgerHash,email,enc,String(td.scope||''),now,now).run();
    const back=new URL(row.returnUrl);back.searchParams.set('google','connected');return new Response(null,{status:302,headers:{Location:back.toString(),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }catch(_){return callbackError(callbackStage==='state'?'GOOGLE_STATE_STORAGE_FAILED':callbackStage==='save'?'GOOGLE_CONNECTION_SAVE_FAILED':'GOOGLE_TOKEN_REQUEST_FAILED',502);}
  }
  if(['/v1/google/status','/v1/google/oauth/start','/v1/google/sync','/v1/google/file-upload','/v1/google/pdf-sheet','/v1/google/disconnect'].includes(url.pathname)){
    if(sentOrigin&&!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);
    if(!protocolOk(request))return json({error:'PROTOCOL_VERSION_REQUIRED',protocol:PROTOCOL_VERSION},426,origin,rid);
    const access=ledgerAccessKey(request);if(!access)return json({error:'LEDGER_KEY_REQUIRED'},401,origin,rid);const ledgerHash=await sha256Hex(access),configured=googleConfigured(env);
    if(url.pathname==='/v1/google/status'&&request.method==='GET'){
      try{
      const conn=configured?await googleConnection(env,ledgerHash):null,pid=cleanFileMeta(url.searchParams.get('pid')||'',160),link=configured&&pid?await googleProjectLink(env,ledgerHash,pid):null,files=configured&&pid?await googleProjectFiles(env,ledgerHash,pid):[];
      return json({ok:true,configured,connected:!!conn,email:conn&&conn.email||'',project:link||null,files:files},200,origin,rid);
      }catch(_){return json({error:'GOOGLE_CONNECTION_READ_FAILED'},503,origin,rid);}
    }
    if(!configured)return json({error:'GOOGLE_NOT_CONFIGURED'},503,origin,rid);
    if(url.pathname==='/v1/google/oauth/start'&&request.method==='POST'){
      const b=await readJson(request),returnUrl=googleReturnUrl(request,b&&b.returnUrl,env);if(!returnUrl)return json({error:'GOOGLE_RETURN_URL_DENIED'},400,origin,rid);
      await env.LEDGER_DB.prepare('DELETE FROM google_oauth_states WHERE expires_at<?').bind(Date.now()).run();const state=randomHex(24),verifier=randomHex(32)+randomHex(16),challenge=await googlePkceChallenge(verifier),stateHash=await sha256Hex(state),now=new Date().toISOString(),expires=Date.now()+10*60*1000,redirectUri=new URL('/v1/google/oauth/callback',request.url).toString();
      await env.LEDGER_DB.prepare('INSERT INTO google_oauth_states (state_hash,ledger_hash,code_verifier,return_url,expires_at,created_at) VALUES (?,?,?,?,?,?)').bind(stateHash,ledgerHash,verifier,returnUrl,expires,now).run();
      const a=new URL('https://accounts.google.com/o/oauth2/v2/auth');a.searchParams.set('client_id',String(env.GOOGLE_CLIENT_ID));a.searchParams.set('redirect_uri',redirectUri);a.searchParams.set('response_type','code');a.searchParams.set('scope','openid email https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/spreadsheets');a.searchParams.set('access_type','offline');a.searchParams.set('prompt','consent');a.searchParams.set('state',state);a.searchParams.set('code_challenge',challenge);a.searchParams.set('code_challenge_method','S256');return json({ok:true,authorizationUrl:a.toString()},200,origin,rid);
    }
    if(url.pathname==='/v1/google/sync'&&request.method==='POST'){try{return json(await googleSyncProject(env,ledgerHash,await readLedgerJson(request)),200,origin,rid);}catch(e){const code=String(e&&e.message||'GOOGLE_SYNC_FAILED');return json({error:code},code==='GOOGLE_NOT_CONNECTED'?409:code==='GOOGLE_SYNC_TOO_LARGE'||code==='LEDGER_PAYLOAD_TOO_LARGE'?413:code==='GOOGLE_FINANCE_INVALID'||code==='GOOGLE_PROJECT_INVALID'?400:502,origin,rid);}}
    if(url.pathname==='/v1/google/pdf-sheet'&&request.method==='POST'){
      try{return json(await googleIndexProjectPdfs(env,ledgerHash,await readLedgerJson(request)),200,origin,rid);}
      catch(e){const code=String(e.message||'GOOGLE_PDF_FAILED');return json({error:code},400,origin,rid);}
    }
    if(url.pathname==='/v1/google/file-upload'&&request.method==='POST'){try{return json(await googleUploadProjectFile(env,ledgerHash,await readLedgerJson(request)),200,origin,rid);}catch(e){const code=String(e&&e.message||'GOOGLE_FILE_UPLOAD_FAILED'),status=code==='GOOGLE_NOT_CONNECTED'?409:code==='GOOGLE_FILE_TOO_LARGE'?413:code==='GOOGLE_FILE_TYPE_UNSUPPORTED'||code==='GOOGLE_FILE_BASE64_INVALID'||code==='GOOGLE_FILE_EMPTY'?400:502;return json({error:code},status,origin,rid);}}
    if(url.pathname==='/v1/google/disconnect'&&request.method==='POST'){await env.LEDGER_DB.prepare('DELETE FROM google_connections WHERE ledger_hash=?').bind(ledgerHash).run();await env.LEDGER_DB.prepare('DELETE FROM google_project_links WHERE ledger_hash=?').bind(ledgerHash).run();return json({ok:true},200,origin,rid);}
    return json({error:'METHOD_NOT_ALLOWED'},405,origin,rid);
  }
  if(!['/v1/ocr/expense','/v1/ocr/boq'].includes(url.pathname)||request.method!=='POST')return json({error:'NOT_FOUND'},404,'',rid);
  if(!origin)return json({error:'ORIGIN_DENIED'},403,'',rid);
  if(!protocolOk(request))return json({error:'PROTOCOL_VERSION_REQUIRED',protocol:PROTOCOL_VERSION},426,origin,rid);
  const rate=await rateAllowed(request,env);if(rate===null)return json({error:'DURABLE_STATE_REQUIRED'},503,origin,rid);if(!rate)return json({error:'RATE_LIMITED'},429,origin,rid);
  const key=origin+'|'+rid,cached=await idemGet(env,key);if(cached)return json(cached,200,origin,rid);
  let status=200;
  try{
    const kind=url.pathname.endsWith('/boq')?'boq':'expense',payload=validateOcrImage(await readJson(request),kind),result=kind==='boq'?await boqOcr(payload,env,rid):await expenseOcr(payload,env,rid);
    await idemSet(env,key,result);return json(result,200,origin,rid);
  }
  catch(e){const code=e&&e.name==='AbortError'?'PROVIDER_TIMEOUT':String(e&&e.message||'GATEWAY_ERROR');status=code==='PAYLOAD_TOO_LARGE'?413:code==='INVALID_IMAGE'?400:code==='PROVIDER_NOT_CONFIGURED'||code==='DURABLE_STATE_REQUIRED'?503:code==='PROVIDER_UNSUPPORTED'?501:code==='PROVIDER_TIMEOUT'?504:502;return json({error:code},status,origin,rid);}
  finally{await audit(env,auditMeta(rid,origin,status,started,String(env.OCR_PROVIDER||'generic')));}
}};
