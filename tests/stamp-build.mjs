import fs from 'node:fs';
import assert from 'node:assert/strict';
const [sha,environment]=process.argv.slice(2);
assert.match(sha||'',/^[a-f0-9]{40}$/);
assert(['staging','production'].includes(environment));
const path='gateway/public/index.html',html=fs.readFileSync(path,'utf8');
const match=html.match(/var APP_BUILD=(\{[^\n]+\});/);
assert(match,'build identity placeholder missing');
const build={...JSON.parse(match[1]),sha,environment};
// Ship the banking styles with the exact shell, including cached, offline launches.
// No second request can mix an older stylesheet with a new dashboard.
const css=fs.readFileSync('gateway/public/assets/ledger-reliability.css','utf8');
assert(css.includes('.work-totals')&&css.includes('.ledger-test-brand'),'Missing dashboard styles');
assert(!/<\/style|@import|url\s*\(/i.test(css),'Bundled styles must be self-contained');
const styles=/<link rel="stylesheet" href="assets\/ledger-reliability\.css">|<style data-ledger-banking>[^]*?<\/style>/;
assert(styles.test(html),'Missing banking stylesheet');
const stamped=html.replace(match[0],'var APP_BUILD='+JSON.stringify(build)+';')
  .replace(styles,()=>'<style data-ledger-banking>'+css+'</style>');
fs.writeFileSync(path,stamped);
console.log('Build stamped:',build.version,sha,environment);
