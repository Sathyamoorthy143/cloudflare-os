import {renderReport,builder} from './reports.js';
import {localPlan} from './questions.js';
import {validatePlan} from './query-plan.js';
import {parseFile,documentParts,splitDocument} from './imports.js';
import {filterTable,headerRow,meetingFile,meetingRules,restoreTable,keyOf} from './file-chat.js';
import {groundedTable,passages,textQuestion,groupFiles,missing} from './grounding.js';

// Standalone page and workspace share a controller, each scoped to its own DOM.
if(document.getElementById('landscape'))mountRag(document);
export function mountRag(root,workspace){
const $=id=>root.getElementById(id);
const surface=workspace?root.querySelector('.embedded'):document;
const body=workspace?surface:document.body;
const el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!=null)x.textContent=text;if(cls)x.className=cls;return x;};
const fmt=n=>n.toLocaleString('en-IN');
for(const [i,art] of [...root.querySelectorAll('.art')].entries()){
  const svg=$('landscape').content.firstElementChild.cloneNode(true);
  for(const x of svg.querySelectorAll('[id]'))x.id+=i;
  for(const x of svg.querySelectorAll('[clip-path],[fill]'))for(const a of ['clip-path','fill']){
    const value=x.getAttribute(a);
    if(value?.startsWith('url('))x.setAttribute(a,value.slice(0,-1)+i+')');
  }
  art.append(svg);
}
let active=null,sourceFile=null,raw=null,settings=null,context='',groups=[],epoch=0,busy=false,signed=false,usage;
let toast,lastPlan=null;
const updateUsage=value=>{usage=value;workspace?.onUsage(value);};
function status(message='',temporary=false){
  clearTimeout(toast);$('status').textContent=message;
  if(temporary)toast=setTimeout(()=>status(),5500);
}
function screen(id){
  for(const key of ['welcome','chat'])$(key).hidden=key!==id;
  if(workspace)body.classList.toggle('reading',id==='chat');
  else $('login').hidden=id!=='login';
  $('tools').hidden=id==='login';
}
function newChat(){
  context='';lastPlan=null;$('reset').hidden=true;$('question').value='';$('turns').replaceChildren();$('intro').hidden=false;
}
function clearSource(){
  active=sourceFile=raw=settings=null;newChat();
  $('interpret').checked=false;$('builder').close();$('conditions').replaceChildren();
  for(const id of ['measure','group','period-field'])$(id).replaceChildren();
  $('build-form').onsubmit=$('more-filter').onclick=$('clear-plan').onclick=null;$('file').value='';
  for(const id of ['filename','scope','privacy','guide','selection','examples','fields','column','head','sheet','warning'])$(id).replaceChildren();
  $('values').value='';
}
function signIn(message=''){
  if(workspace){if(signed)workspace.onExpire(message);return;}
  signed=false;epoch++;groups=[];clearSource();$('documents').replaceChildren();
  $('saved-count').textContent='From your Orbit library';$('token').value='';$('options').close();$('sources').close();
  screen('login');status(message,!!message);
}
async function api(path,payload){
  const response=await fetch('/api/'+path,payload===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if(response.status===401&&path!=='login'){signIn('Sign in to continue.');throw Error('Sign in to continue.');}
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'Request failed. Try again.');
  return data;
}
async function run(fn,message=''){
  if(busy)return;
  busy=true;const turn=epoch;
  const controls=[...root.querySelectorAll('button:not(:disabled)')];
  controls.forEach(b=>b.disabled=true);status(message);
  try{await fn(turn);if(turn===epoch)status();}
  catch(e){if(turn===epoch){if($('options').open)$('warning').textContent=e.message;else status(e.message,true);}}
  finally{busy=false;controls.forEach(b=>b.disabled=false);}
}
async function refresh(){
  const turn=epoch;
  const data=await api('rag/sources');
  if(turn!==epoch)return;
  groups=groupFiles(data.documents);updateUsage(data.usage);
  $('saved-count').textContent=groups.length?fmt(groups.length)+' in your Orbit library':'Browse your Orbit library';
}
async function enter(){
  await refresh();signed=true;screen('welcome');
}
if(!workspace)$('auth').onsubmit=e=>{
  e.preventDefault();
  run(async()=>{const token=$('token').value;$('token').value='';await api('login',{token});await enter();},'Signing in…');
};
if(!workspace)$('out').onclick=()=>run(async()=>{await api('logout',{});signIn();});
$('new').onclick=()=>{if(active){newChat();$('question').focus();}else $('pick').click();};
$('change').onclick=()=>{clearSource();screen('welcome');};
$('reset').onclick=()=>{context='';lastPlan=null;$('reset').hidden=true;$('question').focus();status('Next question starts without previous filters.',true);};
for(const close of root.querySelectorAll('.close'))close.onclick=()=>close.closest('dialog').close();
for(const dialog of root.querySelectorAll('dialog'))dialog.oncancel=e=>{if(busy)e.preventDefault();};
function footer(){
  $('privacy').textContent=active.table?($('interpret').checked?'AI assist · Unfamiliar questions and headings go to Workers AI. Rows stay on device. '+Math.max(0,usage.limit-usage.used)+' attempts left.':'Local mode · Rows stay on this device. Enable AI assist to send unfamiliar questions and column headings only.'): active.docId?
    'Saved text · Workers AI can select a quote · '+Math.max(0,usage.limit-usage.used)+' AI calls left today. Direct matches work after the limit.':
    'Local text search · Only matching passages are shown. Your file stays on this device.';
}
function openSource(next){
  active=next;newChat();screen('chat');
  $('filename').textContent=active.name;
  $('scope').textContent=active.scope;
  $('rules').hidden=!raw;
  $('use-model').hidden=$('analyze').hidden=$('format').hidden=!active.table;
  $('examples').replaceChildren();
  const table=active.table;
  if(table){
    const types=table.rows[0].map(keyOf),order=types.indexOf('order');
    const hints=order>=0?['How many orders?']:[];
    if(order>=0&&table.rows[0].some(v=>/^shipment$/i.test(v))){
      const month=new Intl.DateTimeFormat('en-IN',{month:'long',timeZone:'Asia/Kolkata'}).format(new Date());
      hints.push(month+' orders',month+' orders ready to ship');
    }
    if(types.includes('sewBal')){
      hints.push('Total sewing balance');
      if(table.rows[0].some(v=>/^(EX FACTORY|SHIPMENT|SEW ACTUAL DATE|PP MEETING DATE)/i.test(v)))hints.push('Total sewing balance last Sunday');
    }
    if(order>=0&&table.rows[1][order])hints.push('Order '+table.rows[1][order]);
    if(!hints.length&&types.some(Boolean))hints.push('Production summary');
    $('guide').textContent=types.some(Boolean)?'Ask about orders, months, readiness or rankings. Use Analyze to choose any field.':'Search for an exact name or value to see matching rows.';
    for(const q of hints){const b=el('button',q);b.onclick=()=>ask(q);$('examples').append(b);}
  }else $('guide').textContent='Use words from the document to find matching passages and their sources.';
  $('question').placeholder=table?'Ask about the selected rows…':'Ask about the selected document…';
  footer();$('question').focus();
}
$('library').onclick=()=>run(async()=>{
  await refresh();if(!signed)return;$('documents').replaceChildren();
  if(!groups.length)$('documents').append(el('p','No saved documents yet. Open a file from this device to start.'));
  for(const group of groups){
    const b=el('button',group.name,'border');
    b.append(el('small',group.complete?group.parts[0].kind.toUpperCase()+' · '+group.count+' part(s) · '+group.parts[0].created_at.slice(0,10):'Missing parts. Reopen the original file.'));
    b.disabled=!group.complete;
    b.onclick=()=>{
      $('sources').close();run(async turn=>{
        const chunks=[];
        for(const part of group.parts){
          if(turn!==epoch)return;
          const doc=await api('documents/'+part.id);
          if(!doc.ready||doc.chunks.length!==part.chunks)throw Error('This source changed. Select it again.');
          chunks.push(...doc.chunks.map(c=>c.body));
        }
        if(turn!==epoch)return;
        const name=group.name;
        if(group.count>1||/^Sheet: .+\n[^\n]+\n\[Row \d+\] /.test(chunks[0])){
          const table=restoreTable(chunks);table.running=group.running;
          openSource({name,table,scope:'Saved · '+table.name+' · '+fmt(table.rows.length-1)+' rows'+(table.running?' · RUNNING':'')});
        }else if(meetingFile(name)&&['xlsx','csv','drive'].includes(group.parts[0].kind)){
          throw Error('This older workbook lacks row labels. Open it locally to apply your RUNNING rules.');
        }else openSource({name,chunks,docId:group.parts[0].id,scope:'Saved · '+chunks.length+' passages · Exact quotes'});
      },'Opening saved source…');
    };
    $('documents').append(b);
  }
  $('sources').showModal();
},'Loading your library…');

function fields(){
  const h=+ $('head').value;
  const width=raw.rows.reduce((m,row)=>Math.max(m,row.length),0);
  $('fields').replaceChildren();$('column').replaceChildren(new Option('All rows','-1'));
  for(let i=0;i<width;i++){
    const title=(i+1)+' · '+(String(raw.rows[h][i]||'').trim().slice(0,100)||'Unnamed');
    const label=el('label',null,'tick'),input=el('input');input.type='checkbox';input.checked=true;
    label.append(input,document.createTextNode(title));$('fields').append(label);
    $('column').add(new Option(title,i));
  }
  $('action').value='keep';$('values').value='';$('totals').checked=$('dedup').checked=true;
  countFields();
}
const checks=()=>[...$('fields').querySelectorAll('input')];
function countFields(){$('field-count').textContent=checks().filter(x=>x.checked).length+' of '+checks().length+' fields selected';}
function fill(r){
  if(!$('column').querySelector('option[value="'+Number(r.field)+'"]'))throw Error('Choose a valid filter column.');
  checks().forEach((b,i)=>b.checked=r.columns.includes(i));countFields();
  $('column').value=r.field;$('action').value=r.omit?'omit':'keep';$('values').value=r.value;
  $('totals').checked=r.totals;$('dedup').checked=r.duplicates;
}
function read(){
  return {field:+$('column').value,value:$('values').value.trim(),omit:$('action').value==='omit',
    totals:$('totals').checked,duplicates:$('dedup').checked,columns:checks().flatMap((b,i)=>b.checked?[i]:[])};
}
function apply(){
  const rules=read(),table=filterTable(raw,+$('head').value,rules),n=table.rows.length-1;
  if(!n)throw Error('No rows match. Review the sheet, header and filter.');
  const c=table.counts;
  const info=[table.name===sourceFile.name?"Local":table.name,table.running?'RUNNING':rules.field>=0?(rules.omit?'Excluding ':'Only ')+rules.value:'All statuses',fmt(n)+' rows',rules.columns.length+' fields'];
  if(c.duplicates)info.push(fmt(c.duplicates)+' duplicates removed');
  if(c.totals)info.push(fmt(c.totals)+' totals removed');
  if(settings)info.push('Range '+settings.from+'–'+settings.to+(settings.more?' · Later rows excluded':''));
  $('options').close();openSource({table,name:sourceFile.name,scope:info.join(' · ')});
}
function displaySettings(){
  $('excel').hidden=!settings;
  if(settings){
    $('sheet').replaceChildren(...settings.tabs.map((name,i)=>new Option(name,i)));
    $('sheet').value=settings.sheet;$('from').value=settings.from;$('to').value=settings.to;
  }
  $('selection').textContent=raw.name+' · '+fmt(raw.rows.length)+' source rows. Values separated by commas match exactly.';
  $('warning').textContent='';
}
function config(fn){try{$('warning').textContent='';fn();}catch(e){$('warning').textContent=e.message;}}
$('filters').onsubmit=e=>{e.preventDefault();config(()=>{
  if(settings&&['sheet','from','to'].some(id=>+$(id).value!==settings[id]))throw Error('Read the changed range before applying rules.');
  apply();
});};
$('head').onchange=fields;
$('fields').onchange=countFields;
for(const id of ['all','none'])$(id).onclick=()=>{checks().forEach(b=>b.checked=id==='all');countFields();};
$('preset').onclick=()=>config(()=>fill(meetingRules(raw.rows[+$('head').value])));
$('reuse').onclick=()=>config(()=>{
  const saved=JSON.parse(localStorage.getItem('orbit-file-rules-v1'));
  if(saved?.schema!==JSON.stringify([raw.rows[+$('head').value],checks().length]))throw Error('No rules saved in Orbit Documents match these headings.');
  fill(saved.rules);
});
$('rules').onclick=()=>{displaySettings();$('options').showModal();};
async function loadFile(file,range,turn){
  const isXlsx=/\.xlsx$/i.test(file.name);
  // Read one sheet at a time even for small workbooks.
  let configData=null;
  const parse=r=>parseFile(file,r,s=>{configData=s;});
  let p;
  try{p=await parse(range||(isXlsx?{meeting:true,to:meetingFile(file.name)?10000:5000}:undefined));}
  catch(e){
    if(!range&&isXlsx&&meetingFile(file.name)&&/Too much data|Choose fewer rows/.test(e.message))p=await parse({meeting:true,to:5000});
    else throw e;
  }
  if(turn!==epoch)return;
  if(!p.sheets.length&&/\.(csv|tsv|xlsx)$/i.test(file.name))throw Error('This spreadsheet has no readable rows.');
  if(!p.sheets.length){
    const parts=documentParts(p.text);
    if(!parts.length)throw Error('No readable text in this file.');
    const chunks=parts.flatMap(splitDocument);
    openSource({name:file.name,chunks,scope:'Local · '+fmt(chunks.length)+' passages · Exact quotes'});return;
  }
  sourceFile=file;raw=p.sheets[0];settings=configData?{...configData,more:p.more}:null;
  if(range){active=null;newChat();screen('welcome');}
  displaySettings();
  $('head').replaceChildren(...raw.rows.slice(0,100).map((r,i)=>new Option((raw.rowNumbers?.[i]??i+1)+' · '+r.filter(Boolean).slice(0,5).join(' / ').slice(0,110),i)));
  $('head').value=headerRow(raw);fields();
  try{
    if(meetingFile(file.name)||raw.rows[+$('head').value].some(v=>/^current\s+status$/i.test(String(v).trim())))fill(meetingRules(raw.rows[+$('head').value]));
    if(range)return;
    apply();
  }catch(e){$('warning').textContent=e.message;if(!$('options').open)$('options').showModal();}
}
$('options').onclose=()=>{if(!active)clearSource();};
$('range').onclick=()=>run(turn=>loadFile(sourceFile,{sheet:+$('sheet').value,from:+$('from').value,to:+$('to').value},turn),'Reading worksheet…');
function selectFile(file){
  if(!file||busy||!signed)return;
  clearSource();run(turn=>loadFile(file,null,turn),'Reading on this device…');
}
$('pick').onclick=()=>$('file').click();
$('file').onchange=()=>selectFile($('file').files[0]);
surface.ondragover=e=>{e.preventDefault();if(!$('welcome').hidden)body.classList.add('drag');};
surface.ondragleave=()=>body.classList.remove('drag');
surface.ondrop=e=>{e.preventDefault();body.classList.remove('drag');if(!$('welcome').hidden&&!root.querySelector('dialog[open]'))selectFile(e.dataTransfer.files[0]);};

function addRows(parent,indices,table,first=[]){
  const columns=[...new Set([...first,...table.rows[0].keys()])];
  const box=el('div',null,'grid'),grid=el('table'),nav=el('div',null,'row');
  const prev=el('button','Previous','quiet'),next=el('button','Next','quiet'),page=el('small');
  let offset=0;
  const render=()=>{
    grid.replaceChildren();
    for(const i of [0,...indices.slice(offset,offset+40)]){
      const row=el('tr'),tag=i?'td':'th';
      row.append(el(tag,i?table.rowNumbers[i]:'Row'));
      for(const j of columns)row.append(el(tag,table.rows[i][j]||'—'));
      grid.append(row);
    }
    page.textContent=fmt(offset+1)+'–'+fmt(Math.min(offset+40,indices.length))+' of '+fmt(indices.length);
    prev.disabled=offset===0;next.disabled=offset+40>=indices.length;box.scrollTop=0;
  };
  prev.onclick=()=>{offset-=40;render();};next.onclick=()=>{offset+=40;render();};
  box.append(grid);parent.append(box);nav.append(prev,page,next);
  if(indices.length>40)parent.append(nav);render();
}
const readable=text=>text.replace(/SEW BLANCE QTY/gi,'Sewing balance').replace(/PACKED BAL QTY/gi,'Packing balance');
function dateReport(article,table,result,style){
  const {groups,day,title,base}=result;
  const report=el('section',null,'date-report');
  report.append(el('strong',title),el('small','Question · '+base));
  const matched=groups.filter(g=>g.indices.length);
  if(!matched.length)report.append(el('p','No rows matched this day in the available date columns. Check the file, row range or another date.'));
  const rows=el('div',null,'date-summary'),drill=el('div',null,'date-source');
  const buttons=new Map();
  function show(group){
    drill.replaceChildren();
    for(const [g,button] of buttons)button.setAttribute('aria-expanded',String(g===group));
    if(!group)return;
    const ids=group.indices.slice(0,6).map(i=>table.rowNumbers[i]);
    drill.append(el('strong',group.label+' · '+table.name),el('small','Source rows '+ids.join(', ')+(group.indices.length>6?' …':'')));
    const cols=table.rows[0];
    const first=[group.column,...cols.flatMap((v,i)=>group.answer.includes(v+' · ')?[i]:[]),...cols.flatMap((v,i)=>['buyer','order','design'].includes(keyOf(v))?[i]:[])];
    addRows(drill,group.indices,table,first);
  }
  for(const g of groups){
    const row=el('div',null,'date-line'),label=el('div'),output=el('div',readable(g.answer),'date-value');
    label.append(el('strong',g.label));
    if(g.indices.length){
      const count=fmt(g.indices.length)+(g.indices.length===1?' row':' rows');
      if(style==='short')label.append(el('small',count));
      else{
        const button=el('button','View '+count,'inspect');
        button.setAttribute('aria-label','View '+count+' for '+g.label);
        button.setAttribute('aria-expanded','false');
        button.onclick=()=>show(button.getAttribute('aria-expanded')==='true'?null:g);
        buttons.set(g,button);label.append(button);
      }
    }else row.classList.add('no-match');
    if(g.invalid)label.append(el('small',fmt(g.invalid)+' invalid date values skipped'));
    row.append(label,output);rows.append(row);
  }
  report.append(rows);
  if(style!=='short'){
    report.append(el('small',groups.length>1?'Each date column is checked separately. A row can appear in more than one result. Balances use the values saved in this file.':'Balances use the values saved in this file.'));
    report.append(drill);
    if(style==='table'&&matched.length)show(matched[0]);
  }
  const change=el('div',null,'change-day'),picker=el('input'),button=el('button','Check date','border');
  picker.type='date';picker.value=day;picker.setAttribute('aria-label','Check another date');
  button.onclick=()=>{if(picker.value)ask(result.query.slice(0,-10)+picker.value);};
  change.append(picker,button);report.append(change);article.append(report);
}
function editPlan(plan){
  if(!active?.table)return;
  builder(()=>active.table,p=>ask('Custom calculation',p),root)(plan);
}
$('analyze').onclick=()=>editPlan(lastPlan||undefined);
$('interpret').onchange=footer;
function help(article,q,reason,canAsk){
  article.append(el('div',reason,'answer'));
  const tools=el('div',null,'retry'),edit=el('button','Choose fields','border');
  edit.onclick=()=>editPlan(lastPlan||undefined);tools.append(edit);
  if(canAsk&&usage.used<usage.limit){
    const retry=el('button','Ask AI to interpret','border');
    retry.onclick=()=>ask(q,null,true);tools.append(retry);
    article.append(el('small','AI receives this question and the selected headings only. Uses one daily attempt.'));
  }
  article.append(tools);
}
async function renderTable(article,q,turn,manual,forceAI,progress){
  const {table}=active,style=$('format').value;
  const show=(plan,mode)=>{
    try{
      renderReport({article,table,plan,style,mode,sourceRows:addRows,edit:editPlan,
        remember:p=>{lastPlan=p;context='';$('reset').hidden=false;}});
    }catch(e){help(article,q,e.message,false);}
  };
  const plan=manual||(!forceAI&&localPlan(table,q,lastPlan));
  if(plan?.error){help(article,q,plan.error,false);return;}
  if(plan){show(plan,manual?'Custom':'On device');return;}
  const result=groundedTable(table,q,context);
  if(forceAI||(!result.groups&&!result.indices.length&&(result.message===missing||result.message.startsWith('Try “')))){
    if(forceAI||$('interpret').checked){
      progress.textContent='Interpreting your question with Workers AI. Calculations stay on this device…';
      let data;
      try{
        data=await api('rag/plan',{question:q,headings:table.rows[0].map(h=>String(h).trim().slice(0,100))});
      }catch(e){
        if(turn===epoch)help(article,q,e.message+' You can still calculate on this device.',false);
        return;
      }
      if(turn!==epoch)return;
      if(data.usage)updateUsage(data.usage);
      footer();
      const interpreted=validatePlan(data.plan,table.rows[0].length);
      if(interpreted){show(interpreted,'AI interpretation · check filters');return;}
      help(article,q,'I couldn’t verify a calculation for that question. Choose the fields or filters to run it locally.',false);
    }else{
      const exact=/^(?:order|buyer|po|design)\s+[\w.-]+[?!]?$/i.test(q)||/^\d+$/.test(q);
      help(article,q,exact?missing+' Check the identifier and active file rules.':'I couldn’t match this wording to a calculation. Use Analyze for any selected column, or turn on AI assist for other wording.',true);
    }
    return;
  }
  lastPlan=null;
  if(result.groups){
    context=result.query;
    dateReport(article,table,result,style);
    return;
  }
  const answer=readable(result.message);
  article.append(el('div',answer,'answer'));
  if(!result.indices.length){context='';return;}
  context=result.query;
  if(result.query!==q.replace(/[?!]+$/,''))article.append(el('small','Using · '+result.query));
  if(style==='short')return;
  if(result.summary&&result.summary!==result.message)article.append(el('small',result.summary));
  const ids=result.indices.slice(0,5).map(i=>table.rowNumbers[i]);
  const details=el('details');
  details.append(el('summary',table.name+' · '+(result.indices.length===1?'Row ':'Rows ')+ids.join(', ')+(result.indices.length>5?' …':'')));
  details.ontoggle=()=>{if(details.open&&details.childElementCount===1)addRows(details,result.indices,table);};
  details.open=style==='table';
  article.append(details);
}
async function renderText(article,q,turn){
  const query=textQuestion(q,context);
  let result;
  if(active.docId){
    result=await api('rag/quote',{id:active.docId,question:query});
    if(turn!==epoch)return;
    if(result.usage)updateUsage(result.usage);footer();
  }else result={evidence:passages(active.chunks,query)};
  if(!result.evidence.length){context='';article.append(el('div',missing,'answer'));return;}
  context=query;
  article.append(el('small',result.mode==='ranked'?'Selected passage':'Matching text'));
  for(const item of result.evidence.slice(0,3)){
    article.append(el('div',item.text,'answer'),el('small',active.name+' · Passage '+item.number));
  }
}
function ask(q,manual=null,forceAI=false){
  q=q.trim();if(!q||!active||busy)return;
  run(async turn=>{
    $('intro').hidden=true;$('question').value='';
    const article=el('article');
    article.append(el('div',q,'user'),el('strong','Orbit'));
    $('turns').append(article);
    while($('turns').childElementCount>16)$('turns').firstChild.remove();
    const progress=el('small','Checking the source…');article.append(progress);
    article.scrollIntoView({block:'start'});
    try{
      if(active.table)await renderTable(article,q,turn,manual,forceAI,progress);
      else await renderText(article,q,turn);
    }catch(e){context='';article.append(el('div',e.message,'answer'));}
    finally{progress.remove();}
    if(turn!==epoch)return;
    $('reset').hidden=!context&&!lastPlan;
    article.scrollIntoView({block:'start'});$('question').focus({preventScroll:true});
  });
}
$('composer').onsubmit=e=>{e.preventDefault();ask($('question').value);};
$('question').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();ask(e.currentTarget.value);}};
if(workspace){
  signed=true;usage=workspace.usage();screen('welcome');status();
  return {
    syncUsage(){usage=workspace.usage();if(active)footer();},
    showSelection(table,title){
      if(busy)throw Error('Wait for the current document operation to finish.');
      clearSource();
      const scope=table.name+' · '+fmt(table.rows.length-1)+' rows'+(table.running?' · RUNNING':'');
      openSource({name:title,table,scope,preview:true});
    },
    discardSelection(){
      if(active?.preview){epoch++;clearSource();screen('welcome');status();}
    },
    dispose(){
      signed=false;epoch++;clearTimeout(toast);groups=[];
      for(const dialog of root.querySelectorAll('dialog[open]'))dialog.close();
      clearSource();
    }
  };
}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
document.addEventListener('visibilitychange',()=>{
  if(signed&&!document.hidden)api('session').catch(()=>signIn('Sign in to continue.'));
});
run(async()=>{try{await enter();}catch(e){signIn(e.message==='Sign in to continue.'?'':e.message);}});
}
