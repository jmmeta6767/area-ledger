'use strict';
/* Structural guard for presentation-only banking UI update.
   Browser geometry, axe and interaction checks remain in iphone-layout/payroll-layout. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const css=read('gateway/public/assets/ledger-reliability.css');
const index=read('gateway/public/index.html');
const payroll=read('gateway/public/payroll.html');
const sw=read('gateway/public/sw.js');

assert.match(index, /href="assets\/ledger-reliability\.css"/);
assert.match(css,/AREA Ledger banking UI finish/);
assert.match(css, /@media screen/);
assert.match(css, /:root:not\(\[data-theme="dark"\]\)/);
// Real view coverage, geometry and interactions are exercised by full-system-ux.
for(const selector of ['.app-social-topbar','.nav button.on','.project-finance-kpis',
  '.master-form-page','.system-dialog','.boq-summary-grid']){
  assert.ok(css.includes(selector),'Missing scoped styling for '+selector);
}
assert.ok(!css.includes('@media print'),'UI layer may not alter A4 print output');
assert.ok(!css.includes('localStorage')&&!css.includes('indexedDB'),'UI layer may not manipulate storage');
assert.match(payroll,/Banking UI consistency pass/);
assert.match(payroll, /@media print/);
assert.match(payroll, /@media screen/);
assert.match(payroll, /const KEY='area-ledger-payroll-v1'/);
const version=JSON.parse(index.match(/var APP_BUILD=(\{[^\n]+\});/)[1]).version;
assert.ok(sw.includes('source-candidate-'+version+'-'),'cache and source versions agree');
assert.match(css,/v1100: touch, focus and financial-error visibility/);
assert.match(css,/min-height:44px/);
assert.match(css,/font-size:16px/);
assert.match(css,/prefers-reduced-motion:reduce/);
const iphone=read('tests/iphone-layout.cjs');
assert.match(iphone,/data-ledger-ui-real/);
assert.match(iphone,/actualBankingCss/);
assert.match(iphone,/Banking CSS must be applied/);
assert.match(sw, /'assets\/ledger-reliability\.css'/);
assert.match(sw, /'payroll\.html'/);
// Verify that the release shell also works when a device caches last week's CSS.
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ledger-ui-'));
try {
  const dir=path.join(tmp,'gateway/public');
  fs.mkdirSync(path.join(dir,'assets'),{recursive:true});
  fs.writeFileSync(path.join(dir,'index.html'),index);
  fs.writeFileSync(path.join(dir,'assets/ledger-reliability.css'),css);
  const stamp=path.join(__dirname,'stamp-build.mjs');
  for(const target of ['staging','production']){
    require('node:child_process').execFileSync(process.execPath,[stamp,'a'.repeat(40),target],{cwd:tmp});
    const emitted=fs.readFileSync(path.join(dir,'index.html'),'utf8');
    assert(emitted.includes('<style data-ledger-banking>'+css+'</style>'));
    assert(!emitted.includes('href="assets/ledger-reliability.css"'));
    assert.equal(emitted.split('<style data-ledger-banking>').length,2);
    assert.equal(JSON.parse(emitted.match(/var APP_BUILD=(\{[^\n]+\});/)[1]).environment,target);
  }
} finally {fs.rmSync(tmp,{recursive:true,force:true});}
console.log('PASS banking UI layer: main views, payroll, print, dark opt-out and PWA cache');
