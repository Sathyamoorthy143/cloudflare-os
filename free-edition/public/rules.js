import {filterTable,headerRow,meetingFile,meetingRules,tableIndex,tablePreview} from './file-chat.js';
const $=id=>document.getElementById(id),fmt=n=>n.toLocaleString('en-IN');
const key='orbit-file-rules-v1';
export function connectRules({el,notice,showParsed,discard,chat}){
  let source,sheet;
  const columns=()=>$('rule-columns').querySelectorAll('input');
  function invalidate(){
    discard();
    $('rule-report').textContent='Apply your rules to preview the new selection.';
  }
  function reset(){
    invalidate();source=sheet=null;
    $('file-rules').classList.add('hidden');
    for(const id of ['header-row','rule-columns','rule-field'])$(id).replaceChildren();
    $('rule-value').value='';$('rule-edit').open=false;
  }
  function setupFields(){
    invalidate();
    const head=sheet.rows[Number($('header-row').value)];
    const width=sheet.rows.reduce((n,r)=>Math.max(n,r.length),0);
    $('rule-field').replaceChildren(new Option('No filter','-1'));
    $('rule-columns').replaceChildren();
    for(let i=0;i<width;i++){
      const name=(i+1)+' · '+(String(head[i]||'').trim().slice(0,100)||'Unnamed');
      $('rule-field').add(new Option(name,String(i)));
      const label=el('label','checkbox'),input=el('input');input.type='checkbox';input.checked=true;
      label.append(input,document.createTextNode(name));$('rule-columns').append(label);
    }
    $('rule-totals').checked=$('rule-duplicates').checked=false;
    $('rule-value').value='';$('rule-action').value='keep';
  }
  function read(){
    return {columns:Array.from(columns()).flatMap((c,i)=>c.checked?[i]:[]),field:Number($('rule-field').value),
      value:$('rule-value').value,omit:$('rule-action').value==='omit',totals:$('rule-totals').checked,duplicates:$('rule-duplicates').checked};
  }
  function fill(r){
    columns().forEach((c,i)=>c.checked=r.columns.includes(i));
    $('rule-field').value=String(r.field);$('rule-action').value=r.omit?'omit':'keep';
    $('rule-value').value=r.value;$('rule-totals').checked=r.totals;$('rule-duplicates').checked=r.duplicates;
  }
  function apply(){
    invalidate();
    const r=read(),h=Number($('header-row').value);
    const result=filterTable(sheet,h,r),c=result.counts,n=result.rows.length-1;
    const label=r.field<0?'All rows':(r.omit?'Omitting ':'Only ')+r.value+' · '+$('rule-field').selectedOptions[0].text;
    $('rule-report').textContent=label+' · '+fmt(n)+' kept · '+r.columns.length+' fields · '+fmt(c.skipped)+' filtered out · '+fmt(c.duplicates)+' duplicates · '+fmt(c.totals)+' totals · '+fmt(c.blank)+' blank';
    if(!n){$('rule-report').textContent+=' · No matching data. Change the rules.';return;}
    let parts=[],indexError='';
    try{parts=tableIndex(result);}catch(e){indexError=e.message;}
    const title=source.title;
    showParsed({title,kind:source.kind,text:tablePreview(result),sheets:[result],parts,indexError,running:result.running});
    chat(result,title+(source.more?' · Selected range only':''));
  }
  function run(fn){
    try{fn();}catch(e){invalidate();$('rule-edit').open=true;$('rule-report').textContent=e.message;}
  }
  function preset(){fill(meetingRules(sheet.rows[Number($('header-row').value)]));apply();}
  function start(p){
    if(p.sheets.length!==1){
      if(p.sheets.length&&meetingFile(p.title)){
        $('parse-feedback').textContent='Choose one worksheet and preview it to apply Overall Meeting rules.';return;
      }
      showParsed(p);return;
    }
    source=p;sheet=p.sheets[0];$('file-rules').classList.remove('hidden');
    const h=headerRow(sheet);
    sheet.rows.slice(0,100).forEach((r,i)=>$('header-row').add(new Option((sheet.rowNumbers?.[i]??i+1)+' · '+r.filter(Boolean).slice(0,5).join(' / ').slice(0,115),String(i))));
    $('header-row').value=String(h);setupFields();
    if(meetingFile(p.title))run(preset);
    else{
      showParsed(p);$('rule-report').textContent='Original preview. Apply rules to keep selected rows and save their row numbers.';
      if(sheet.rows.length>1&&h===0)chat({...sheet,rowNumbers:sheet.rowNumbers||sheet.rows.map((_,i)=>i+1)},p.title+(p.more?' · Selected range only':''));
    }
  }
  $('header-row').onchange=setupFields;
  $('file-rules').oninput=invalidate;
  $('apply-rules').onclick=()=>run(apply);
  $('meeting-preset').onclick=()=>run(preset);
  $('rule-custom').onclick=()=>run(()=>{setupFields();apply();});
  for(const choice of ['all','none'])$('columns-'+choice).onclick=()=>{columns().forEach(c=>c.checked=choice==='all');invalidate();};
  const schema=()=>JSON.stringify([sheet.rows[Number($('header-row').value)],columns().length]);
  $('remember-rules').onclick=()=>run(()=>{
    filterTable(sheet,Number($('header-row').value),read());
    localStorage.setItem(key,JSON.stringify({schema:schema(),rules:read()}));notice('Rules saved in this browser.');
  });
  $('reuse-rules').onclick=()=>run(()=>{
    const saved=JSON.parse(localStorage.getItem(key));
    if(!saved||saved.schema!==schema())throw Error('No saved rules match this header and column order.');
    fill(saved.rules);apply();
  });
  $('forget-rules').onclick=()=>{localStorage.removeItem(key);notice('Saved rules removed.');};
  return {start,reset};
}
