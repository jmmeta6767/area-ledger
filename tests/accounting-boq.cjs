const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('gateway/public/index.html','utf8');
eval(html.slice(html.indexOf('function base(t)'),html.indexOf('function txPaymentState(t)'))+
html.slice(html.indexOf('var CRCT='),html.indexOf('function saveFile(name,blob)'))+
fs.readFileSync('gateway/public/assets/project-boq-form.js','utf8'));
const entries=[{type:'in',amount:107,vat:true,payments:[{amount:40}]},{type:'out',amount:50,cat:'ค่าแรง',sub:'=1&2',paid:true}];
const before=JSON.stringify(entries);
const [summary,cost,income]=accountingBoq({name:'test',contract:120},entries,'test','today');
for(const [ref,value] of Object.entries({B3:100,B4:50,B5:50,B7:70,B8:40,B9:50,B10:67,B11:0}))
  assert.ok(summary.xml.split('r="'+ref+'"')[1].split('</c>')[0].includes('<v>'+value+'</v>'),ref);
assert.ok(cost.xml.includes('=1&amp;2'));
assert.ok(income.xml.includes('หัก ณ ที่จ่าย'));
assert.equal(JSON.stringify(entries),before);
const mixed=entries.concat([{type:'out',cat:'ค่าของ',qty:2,unit:'ชุด',amount:80},{type:'out',cat:'เงินประกัน',amount:15}]);
const form=ledgerForm({name:'test'},mixed,'test','today',{});
assert.equal(form.lines.length,3);
assert.equal(form.lines[1][4],40);
assert.equal(form.lines[0][3],'บิล');
assert.equal(form.cost,145);
assert.equal(form.other,15);
assert.ok(form.sheet.xml.includes('orientation="portrait"'));
assert.ok(form.sheet.xml.includes('SUM(I8:I27)'));
