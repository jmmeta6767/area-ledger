// Project BOQ workbook. All free text is encoded as inline strings.
function exportProjectBoqForm(pid) {
  const project = proj(pid);
  if (!project || S.role === 'foreman') return;
  const items = boqRows(pid);
  if (!items.length) return toast('โครงการนี้ยังไม่มีรายการ BOQ');
  if (items.some(item => !['ค่าของ','ค่าวัสดุ','ค่าแรง','ค่าแรงงาน'].includes(item.category) ||
      item.qty == null || item.unitPrice == null || String(item.unitPrice).trim() === '' ||
      !Number.isFinite(+item.qty) || +item.qty <= 0 || !Number.isFinite(+item.unitPrice) || +item.unitPrice < 0)) {
    return toast('ตรวจจำนวน ราคา และแยกหมวดวัสดุหรือค่าแรงใน BOQ ก่อนส่งออก');
  }
  const sheet = projectBoqSheet(project, items, S.business || {}, S.brand, dstr(today()));
  saveFile(exportFileName(pid,'xlsx').replace('AREA-Ledger-', 'BOQ-'), xlsxBuild([sheet], projectBoqStyles()));
}

function projectBoqSheet(project, items, business, brand, date) {
  const rows = [], merges = [];
  const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const money = (value, formula) => ({value, formula, style:3});
  const percent = value => ({value, style:4});
  function row(cells, style=0, height=22) {
    const number = rows.length + 1;
    const xml = Array.from({length:9}, (_,i) => {
      const cell = cells[i] ?? '';
      const {value, formula, style:format=style} = typeof cell === 'object' ? cell : {value:cell};
      const ref = 'ABCDEFGHI'[i] + number;
      const tag = '<c r="'+ref+'" s="'+format+'"';
      if (value === '') return tag+'/>';
      if (typeof value === 'number') return tag+'>'+(formula?'<f>'+xesc(formula)+'</f>':'')+'<v>'+value+'</v></c>';
      return tag+' t="inlineStr"><is><t xml:space="preserve">'+xesc(value)+'</t></is></c>';
    }).join('');
    rows.push('<row r="'+number+'" ht="'+height+'" customHeight="1">'+xml+'</row>');
    return number;
  }
  function span(a,b) { merges.push(a+':'+b); }
  row([business.legalName || brand || 'ชื่อกิจการ'],1,30); span('A1','I1');
  row([[business.address, business.phone && 'โทร. '+business.phone].filter(Boolean).join('  ')],1,30); span('A2','I2');
  row(['ใบแสดงรายการปริมาณงานและราคา (Bill of Quantities - BOQ)'],1,32); span('A3','I3');
  row(['ลูกค้า',project.client || '',,,,,,'เลขที่','']); span('B4','G4');
  row(['โครงการ',project.name,,,,,,'วันที่',date]); span('B5','G5');
  row(['ลำดับ','รายการ','จำนวน','หน่วย','วัสดุ','','ค่าแรง','','รวมเงิน'],2);
  row(['','','','','หน่วยละ','รวม','หน่วยละ','รวม'],2);
  for (const col of 'ABCDI') span(col+'6',col+'7');
  span('E6','F6'); span('G6','H6');
  let materials=0, labor=0;
  items.forEach((item,index) => {
    const r=rows.length+1, qty=+item.qty, rate=+item.unitPrice;
    const work=['ค่าแรง','ค่าแรงงาน'].includes(item.category);
    const mat=work?0:round(qty*rate), wage=work?round(qty*rate):0;
    materials=round(materials+mat); labor=round(labor+wage);
    row([index+1,item.name,qty,item.unit,work?'':rate,money(mat,'ROUND(C'+r+'*E'+r+',2)'),
      work?rate:'',money(wage,'ROUND(C'+r+'*G'+r+',2)'),money(round(mat+wage),'F'+r+'+H'+r)],0,Math.max(24,Math.min(250,18*Math.ceil(String(item.name).length/34))));
  });
  while (rows.length<25) row([]);
  const end=rows.length, total=round(materials+labor);
  const sub=row(['รวมค่าวัสดุและค่าแรงงานทั้งหมด','','','','',money(materials,'SUM(F8:F'+end+')'),'',money(labor,'SUM(H8:H'+end+')'),money(total,'F'+(end+1)+'+H'+(end+1))]);span('A'+sub,'E'+sub);
  const fee=round(total*0.15), pre=round(total+fee), vatRate=business.vatRegistered===true?0.07:0, vat=round(pre*vatRate);
  function summary(label,rate,value,formula) {
    const r=row([label,'','','','','','',rate,money(value,formula)]);
    span('A'+r,'G'+r); return r;
  }
  const f=summary('ค่าดำเนินการและกำไร (Factor F)',percent(.15),fee,'ROUND(I'+sub+'*H'+(sub+1)+',2)');
  const before=summary('มูลค่ารวมก่อนภาษีมูลค่าเพิ่ม','',pre,'I'+sub+'+I'+f);
  const v=summary('ภาษีมูลค่าเพิ่ม',percent(vatRate),vat,'ROUND(I'+before+'*H'+(before+1)+',2)');
  summary('รวมมูลค่าก่อสร้างทั้งสิ้น','',round(pre+vat),'I'+before+'+I'+v);
  row([]); const sign=row(['','','','','ลงชื่อ','','','','ผู้จัดทำ']);span('F'+sign,'H'+sign);
  const name=row(['','','','','ชื่อผู้จัดทำ']);span('F'+name,'I'+name);
  const position=row(['','','','','ตำแหน่ง']);span('F'+position,'I'+position);
  const widths=[10,48,13,11,16,18,16,18,20];
  const xml='<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols>'+
    widths.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join('')+
    '</cols><sheetData>'+rows.join('')+'</sheetData><mergeCells count="'+merges.length+'">'+merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join('')+
    '</mergeCells><pageMargins left=".25" right=".25" top=".35" bottom=".35" header=".15" footer=".15"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/></worksheet>';
  return {name:'BOQ',xml};
}

function projectBoqStyles() {
  const border=['left','right','top','bottom'].map(side=>'<'+side+' style="thin"><color rgb="FF697789"/></'+side+'>').join('');
  const formats=[[0,0,0,'general'],[0,1,0,'center'],[0,1,2,'center'],[4,0,0,'right'],[10,0,0,'right']];
  return '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2">'+
    ['','<b/>'].map(b=>'<font>'+b+'<sz val="12"/><name val="Tahoma"/></font>').join('')+
    '</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE5F1"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border/><border>'+border+'<diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5">'+
    formats.map(([num,font,fill,align])=>'<xf xfId="0" numFmtId="'+num+'" fontId="'+font+'" fillId="'+fill+'" borderId="1" applyAlignment="1" applyNumberFormat="1"><alignment horizontal="'+align+'" vertical="center" wrapText="1"/></xf>').join('')+
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}

function accountingPage(name,widths){
  const rows = [], merges = [];
  const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const money = (value, formula) => ({value, formula, style:3});
  const percent = value => ({value, style:4});
  function row(cells, style=0, height=22) {
    const number = rows.length + 1;
    const xml = Array.from({length:widths.length}, (_,i) => {
      const cell = cells[i] ?? '';
      const {value, formula, style:format=style} = typeof cell === 'object' ? cell : {value:cell};
      const ref = 'ABCDEFGHIJKLMN'[i] + number;
      const tag = '<c r="'+ref+'" s="'+format+'"';
      if (value === '') return tag+'/>';
      if (typeof value === 'number') return tag+'>'+(formula?'<f>'+xesc(formula)+'</f>':'')+'<v>'+value+'</v></c>';
      return tag+' t="inlineStr"><is><t xml:space="preserve">'+xesc(value)+'</t></is></c>';
    }).join('');
    rows.push('<row r="'+number+'" ht="'+height+'" customHeight="1">'+xml+'</row>');
    return number;
  }
  function span(a,b) { merges.push(a+':'+b); }
  function finish(){
  const xml='<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols>'+
    widths.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join('')+
    '</cols><sheetData>'+rows.join('')+'</sheetData><mergeCells count="'+merges.length+'">'+merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join('')+
    '</mergeCells><pageMargins left=".25" right=".25" top=".35" bottom=".35" header=".15" footer=".15"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
  return {name,xml};
}

  return {row,span,money,finish};
}

function exportAccountingBoq(pid) {
  const p=proj(pid);
  if(!p || S.role==='foreman') return;
  const list=S.tx.filter(t=>t.pid===pid);
  if(!list.length) return toast('ยังไม่มีรายรับหรือรายจ่ายในโครงการ');
  if(list.some(t=>!['in','out'].includes(t.type)||t.amount==null||String(t.amount).trim()===''||!Number.isFinite(+t.amount)))
    return toast('ตรวจประเภทและจำนวนเงินของรายการก่อนส่งออก');
  const sheets=accountingBoq(p,list,S.business?.legalName||S.brand,dstr(today()));
  saveFile(exportFileName(pid,'xlsx').replace('AREA-Ledger-','BOQ-บัญชี-'),xlsxBuild(sheets,projectBoqStyles()));
}

function accountingBoq(p,list,company,date) {
  const title=[company,p.name,date].filter(Boolean).join('  •  ');
  const summary=accountingPage('สรุปบัญชี',[42,21,55]);
  const detail=accountingPage('BOQ ต้นทุน',[15,22,42,18,18,18,18,18,18]);
  const income=accountingPage('รายรับ',[16,28,42,20,18,18,18,18]);
  const {money}=summary;
  for(const page of [detail,income]){
    const cost=page===detail;
    page.row([title],1,32);page.span('A1',cost?'I1':'H1');
    page.row(['วันที่','หมวด','รายการ / คู่ค้า',...(cost?['วัสดุ','ค่าแรง','อื่น ๆ']:['ก่อน VAT','VAT']),'รวมก่อน VAT','ชำระสุทธิ','ค้างสุทธิ'].map((x,i)=>!cost&&i===5?'หัก ณ ที่จ่าย':x),2,32);
  }
  const totals=Array(6).fill(0);
  let n=0,k=0;
  for(const t of list.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)))){
    const line=[t.date||'',t.cat||'ไม่ระบุ',[t.sub,t.partner,t.note].filter(Boolean).join(' • ')];
    const amount=+base(t), paid=txPaidNet(t), pending=txOutstandingNet(t);
    if(t.type==='in'){
      income.row([...line,...[amount,vatOf(t),whtOf(t),paid,pending].map(v=>money(v))],0,48);
      totals[0]+=amount; totals[2]+=paid; totals[4]+=pending; k++;
    }else{
      const group=['ค่าของ','ค่าวัสดุ'].includes(t.cat)?0:['ค่าแรง','ค่าแรงงาน'].includes(t.cat)?1:2;
      const i=3+n++;
      detail.row([...line,...[0,1,2].map(j=>j===group?money(amount):''),money(amount,'SUM(D'+i+':F'+i+')'),money(paid),money(pending)],0,48);
      totals[1]+=amount; totals[3]+=paid; totals[5]+=pending;
    }
  }
  const sum=(j,col)=>{const end=2+(j%2?n:k);
    return money(totals[j],end>2?"SUM('"+(j%2?'BOQ ต้นทุน':'รายรับ')+"'!"+col+"3:"+col+end+")":'0');};
  const {row,span}=summary;
  row(['BOQ ส่งบัญชี • '+title],2,36);span('A1','C1');
  row(['ยอดตามรายการทั้งโครงการ','บาท','วิธีอ่าน'],2);
  row(['รายรับก่อน VAT',sum(0,'D'),k+' รายการ']);
  row(['รายจ่ายก่อน VAT',sum(1,'G'),n+' รายการ รวมทุกหมวด']);
  row(['กำไร / ขาดทุนตามยอดบันทึก',money(totals[0]-totals[1],'B3-B4'),'รายรับลบรายจ่ายก่อน VAT'],2,30);
  row(['มูลค่าสัญญา',money(+p.contract||0),'ตามข้อมูลโครงการ']);
  row(['กำไรคาดการณ์',money((+p.contract||0)-totals[1],'B6-B4'),'มูลค่าสัญญาลบรายจ่ายก่อน VAT']);
  row(['รับสุทธิแล้ว',sum(2,'G'),'รวมงวดที่รับแล้ว']);
  row(['จ่ายสุทธิแล้ว',sum(3,'H'),'รวมงวดที่จ่ายแล้ว']);
  row(['ค้างรับสุทธิ',sum(4,'H'),'ยอดหลังหักการชำระ']);
  row(['ค้างจ่ายสุทธิ',sum(5,'I'),'ยอดหลังหักการชำระ']);
  row(['ต้นทุนตามบันทึก • ไม่บวกกำไรเพิ่ม • เงินประกันที่ลงเป็นรายจ่ายรวมอยู่ในยอดแล้ว ให้บัญชีตรวจการจัดประเภท'],1,42);span('A12','C12');
  return [summary.finish(),detail.finish(),income.finish()];
}
