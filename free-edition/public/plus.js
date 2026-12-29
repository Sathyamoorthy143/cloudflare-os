import {connectRules} from '/rules.js';
import {meetingFile,restoreTable} from '/file-chat.js';
import {documentParts,parseFile,splitDocument,summarizeColumns} from '/imports.js';
import {prepareDrive,chooseDrive,resetDrive} from '/drive.js';
const $=id=>document.getElementById(id);
const fmt=n=>Number(n).toLocaleString(undefined,{maximumFractionDigits:2});
export function connectPlus({api,notice,el,button,empty,load,state,show,documents}){
  let doc=null,parsed=null,plus=null,busy=false,driveReady=false,generation=0;
  let action,epochKey=0;
  function clearKey(){
    epochKey++;
    $('key-form').classList.add('hidden');
    $('key-result').classList.add('hidden');
    $('key-value').value=$('owner-proof').value='';
    $('copy-key').textContent='Copy header';
  }
  function keyPrompt(kind){
    clearKey();action=kind;
    $('confirm-key').textContent=kind==='revoke'?'Revoke access':plus?.automation.mcpWrite?'Replace existing key':'Create key';
    $('key-form').classList.remove('hidden');$('owner-proof').focus();
  }
  $('issue-key').onclick=()=>keyPrompt('rotate');
  $('revoke-key').onclick=()=>keyPrompt('revoke');
  $('cancel-key').onclick=$('hide-key').onclick=clearKey;
  $('copy-key').onclick=async()=>{
    try{await navigator.clipboard.writeText($('key-value').value);$('copy-key').textContent='Copied';}
    catch{$('key-value').select();notice('Copy the selected header manually.',true);}
  };
  $('key-form').onsubmit=async e=>{
    e.preventDefault();
    const epoch=epochKey, token=$('owner-proof').value;
    $('owner-proof').value='';
    const buttons=['issue-key','revoke-key','confirm-key','cancel-key'];
    buttons.forEach(id=>$(id).disabled=true);
    try{
      const result=await api('/plus','POST',{action,token});
      if(epoch!==epochKey)return;
      clearKey();
      if(result.key){
        $('key-value').value='Authorization: Bearer '+result.key;
        $('key-result').classList.remove('hidden');
      }
      await refresh();
    }catch(err){notice(err.message,true);}
    finally{buttons.forEach(id=>$(id).disabled=false);}
  };
  const setBusy=v=>{busy=v;for(const id of ['doc-parse','doc-save','file-rules','open-table','apply-range','workbook-sheet','first-row','last-row','document-file','restore-run','backup-run','automation-run','dashboard-save','drive-choose'])$(id).disabled=v;};
  const guarded=fn=>async()=>{if(busy)return;setBusy(true);try{await fn();}catch(e){notice(e.message,true);}finally{setBusy(false);}};
  const download=(data,name)=>{const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  const groupPattern=/ · ([a-f0-9]{12})(R?) · (\d+) of (\d+)$/;
  $('open-table').onclick=guarded(async()=>{
    const epoch=generation,d=plus.documents.find(x=>x.id===doc);
    if(!d?.ready)return;
    const tag=d.title.match(groupPattern);
    let parts=[d];
    if(tag){
      parts=plus.documents.filter(x=>x.ready&&x.title.match(groupPattern)?.[1]===tag[1])
        .sort((a,b)=>Number(a.title.match(groupPattern)[3])-Number(b.title.match(groupPattern)[3]));
      if(parts.length!==Number(tag[4])||parts.some((x,i)=>Number(x.title.match(groupPattern)[3])!==i+1))throw Error('Some parts are missing. Open the original file to get complete totals.');
    }
    const chunks=[];
    for(const part of parts){
      if(epoch!==generation)return;
      const r=await api('/documents/'+part.id);
      chunks.push(...r.chunks.map(x=>x.body));
    }
    if(epoch!==generation)return;
    const table=restoreTable(chunks);
    table.running=!!tag?.[2];
    if(parsed&&!confirm('Replace the local preview with this saved table?'))return;
    forgetFile();$('document-file').value='';
    await documents.open(table,d.title.replace(groupPattern,'')+' · Saved selection');
  });
  function showDocs(){
    const scope=$('doc-scope'),chosen=scope.value;
    scope.replaceChildren(new Option('All indexed documents',''));
    for(const d of plus?.documents||[])if(d.ready)scope.add(new Option(d.title,d.id));
    if(chosen&&Array.from(scope.options).some(x=>x.value===chosen))scope.value=chosen;
    else if(chosen){$('use-documents').checked=false;$('use-documents').onchange();}
    const parent=$('documents-list');parent.replaceChildren();
    if(!plus?.documents.length){empty(parent,'No imported documents yet.');return;}
    for(const d of plus.documents){
      const b=button(d.title,'item-button'+(doc===d.id?' selected':''),async()=>{try{const epoch=generation,r=await api('/documents/'+d.id);if(epoch!==generation)return;doc=d.id;$('open-table').classList.toggle('hidden',!r.ready||!/^Sheet: .+\n[^\n]+\n\[Row \d+\] /.test(r.chunks[0]?.body));$('doc-detail-title').textContent=r.title;$('doc-content').textContent=r.chunks.map(x=>x.body).join('\n\n');$('doc-delete').classList.remove('hidden');showDocs();}catch(e){notice(e.message,true);}});
      b.append(el('div','row-sub',d.kind.toUpperCase()+' · '+d.chunks+' chunks · '+(d.ready?'Ready':'Incomplete')));parent.append(b);
    }
  }
  function renderAutomation(){
    if(!plus)return;const a=plus.automation;
    $('auto-enabled').checked=!!a.enabled;$('auto-telegram').checked=!!a.telegram;
    $('auto-telegram').disabled=!a.telegramConfigured;$('telegram-status').textContent=a.telegramConfigured?'Telegram configured; choose whether to send counts.':'Optional: configure TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID as Worker secrets.';
    $('mcp-status').textContent=(a.mcpWrite?'Read/write key active':'No read/write key')+(a.mcpConfigured?' · Read-only access enabled':'');
    $('issue-key').textContent=a.mcpWrite?'Replace read/write key':'Create read/write key';
    $('revoke-key').classList.toggle('hidden',!a.mcpWrite);
    $('mcp-url').textContent=location.origin+'/mcp';
    $('auto-open').textContent=a.today.open_count;$('auto-due').textContent=a.today.due_count;
    const runs=$('auto-history');runs.replaceChildren();
    for(const r of a.runs){const line=el('div','list-row');line.append(el('span','grow',r.day+' · '+r.due_count+' due / '+r.open_count+' open'),el('small','',r.status));runs.append(line);}
    if(!a.runs.length)empty(runs,'No automation runs recorded yet.');
  }
  async function refresh(){
    const epoch=generation;const data=await api('/plus');if(epoch!==generation)return;plus=data;
    $('doc-count').textContent=plus.documents.filter(d=>d.ready).length;const select=$('ai-model'),value=select.value;select.replaceChildren();
    for(const m of plus.models){const option=el('option','',m.label);option.value=m.id;select.append(option);}
    if(plus.models.some(m=>m.id===value))select.value=value;
    showDocs();renderAutomation();
  }
  let workbook=null,driveSource=false;
  const rules=connectRules({el,notice,showParsed,discard,chat(table,title){
    const ask=$('ask-selection');
    ask.classList.remove('hidden');
    ask.onclick=guarded(()=>documents.open(table,title));
  }});
  function clearPreview(){rules.reset();}
  function discard(){
    documents.discard();
    $('ask-selection').classList.add('hidden');$('ask-selection').onclick=null;
    parsed=null;$('import-title').textContent=$('import-info').textContent='';
    for(const id of ['dashboard-sheet','dashboard-plan','dashboard-actual'])$(id).replaceChildren();
    for(const id of ['dash-plan','dash-actual','dash-percent','dash-gap','dashboard-summary'])$(id).textContent='—';
    $('import-preview-wrap').classList.add('hidden');
    $('dashboard-data').classList.add('hidden');
    $('import-status').textContent=$('import-preview').textContent='';
    $('dashboard-preview').replaceChildren();
  }
  function forgetFile(){
    clearPreview();$('parse-feedback').textContent='';workbook=null;driveSource=false;
    $('workbook-controls').classList.add('hidden');$('workbook-sheet').replaceChildren();
  }
  function configure(settings){
    const sel=$('workbook-sheet');sel.replaceChildren();
    sel.add(new Option('All visible sheets','-1'));
    settings.tabs.forEach((name,i)=>sel.add(new Option(name,String(i))));
    sel.value=String(settings.sheet);$('first-row').value=settings.from;$('last-row').value=settings.to;
    $('workbook-controls').classList.remove('hidden');
  }
  async function preview(file,drive=false,range){
    if(!file)throw Error('Choose a file first.');
    if(!range)forgetFile();else clearPreview();
    const epoch=generation;
    if(/\.xlsx$/i.test(file.name)){workbook=file;driveSource=drive;}
    $('parse-feedback').textContent='Reading locally…';
    try{
      const read=selection=>parseFile(file,selection,s=>{if(epoch===generation)configure(s);});
      const meeting=!range&&meetingFile(file.name);
      let p;
      try{p=await read(meeting?{meeting:true}:range);}
      catch(e){
        if(!meeting||epoch!==generation||!/(Too much data in this selection|Choose fewer rows to reduce text size)/.test(e.message))throw e;
        p=await read({meeting:true,to:5000});
      }
      if(epoch!==generation)return;
      if(drive)p.kind='drive';
      $('parse-feedback').textContent=p.rowsRead?fmt(p.rowsRead)+' rows from '+p.sheets.map(s=>s.name).join(', ')+(p.more?' · Later rows exist. Change the range to include them.':''):'Ready for review.';
      rules.start(p);
    }catch(e){if(epoch===generation)$('parse-feedback').textContent=e.message;throw e;}
  }
  $('document-file').onchange=forgetFile;
  for(const id of ['workbook-sheet','first-row','last-row'])$(id).oninput=clearPreview;
  $('apply-range').onclick=guarded(()=>preview(workbook,driveSource,{sheet:Number($('workbook-sheet').value),from:Number($('first-row').value),to:Number($('last-row').value)}));
  function showParsed(p){
    parsed=p;$('import-title').textContent=p.title;$('import-preview').textContent=p.text.slice(0,3500);
    $('import-preview-wrap').classList.remove('hidden');$('import-info').textContent=fmt(p.text.length)+' extracted characters'+' · '+(p.parts?.length??documentParts(p.text).length)+' library part(s) · Preview shows the first 3,500 characters.';
    if(p.indexError)$('import-info').textContent=p.indexError;
    const sheets=$('dashboard-sheet');sheets.replaceChildren();
    for(let i=0;i<p.sheets.length;i++){const o=el('option','',p.sheets[i].name);o.value=String(i);sheets.append(o);}
    $('dashboard-data').classList.toggle('hidden',!p.sheets.length);if(p.sheets.length)selectSheet();
  }
  function selectSheet(){
    const rows=parsed?.sheets[Number($('dashboard-sheet').value)]?.rows||[];
    const head=rows[0]||[];for(const id of ['dashboard-plan','dashboard-actual']){$(id).replaceChildren();head.forEach((name,i)=>{const o=el('option','',name||'Column '+(i+1));o.value=String(i);$(id).append(o);});}
    if(head.length>1)$('dashboard-actual').value='1';
    const table=$('dashboard-preview');table.replaceChildren();for(const [i,row] of rows.slice(0,8).entries()){const tr=el('tr');for(const value of row.slice(0,10))tr.append(el(i?'td':'th','',value));table.append(tr);}
    $('dashboard-summary').textContent=fmt(Math.max(0,rows.length-1))+' data rows. Select planned and actual columns.';
  }
  async function upload(title,kind,chunks,restoreId){
    const start=await api('/documents','POST',{title,kind,...(restoreId?{restoreId}:{})});if(start.skipped)return false;
    try{for(let i=0;i<chunks.length;i+=5){await api('/documents/'+start.id+'/chunks','POST',{start:i,chunks:chunks.slice(i,i+5)});$('import-status').textContent='Saved '+Math.min(i+5,chunks.length)+' / '+chunks.length+' chunks';}
      await api('/documents/'+start.id+'/finish','POST',{});return true;
    }catch(e){try{await api('/documents/'+start.id,'DELETE',{});}catch{}throw e;}
  }
  $('doc-parse').onclick=guarded(()=>preview($('document-file').files[0]));
  $('doc-save').onclick=guarded(async()=>{
    if(!parsed)throw Error('Preview the selection first.');
    const p=parsed,parts=p.parts??documentParts(p.text),epoch=generation;
    if(p.indexError)throw Error(p.indexError);
    if(p.parts&&parts.length>1)p.group??=crypto.randomUUID().replaceAll('-','').slice(0,12);
    if(!parts.length)throw Error('No text to save.');
    if(parts.length-(p.saved||0)>100-(plus?.documents.length||0))throw Error('Not enough library space for '+parts.length+' parts. Choose fewer rows.');
    if(parts.length>1&&!p.saved&&!confirm('Save this selection as '+parts.length+' numbered documents?'))return;
    p.saved??=0;
    try{
      while(p.saved<parts.length){
        if(epoch!==generation)return;
        const suffix=parts.length>1?(p.group?' · '+p.group+(p.running?'R':''):'')+' · '+(p.saved+1)+' of '+parts.length:'';
        await upload(p.title.slice(0,120-suffix.length)+suffix,p.kind,p.parts?parts[p.saved]:splitDocument(parts[p.saved]));
        p.saved++;
      }
    }catch(err){$('import-status').textContent=p.saved+' parts saved. Click Save to resume the remaining parts.';throw err;}
    if(epoch!==generation)return;
    await refresh();notice('Document indexed and ready for retrieval.');$('import-status').textContent='Import complete. '+p.saved+' part(s) saved.';
  });
  $('doc-delete').addEventListener('click',guarded(async()=>{if(!doc||!confirm('Delete this imported document?'))return;await api('/documents/'+doc,'DELETE',{});doc=null;$('open-table').classList.add('hidden');$('doc-delete').classList.add('hidden');$('doc-detail-title').textContent='Select a document';$('doc-content').textContent='';await refresh();notice('Document deleted.');}));
  $('doc-search-form').addEventListener('submit',async e=>{e.preventDefault();try{const r=await api('/documents/search','POST',{q:$('doc-search').value});const p=$('doc-results');p.replaceChildren();for(const x of r.results){const section=el('article','search-result');section.append(el('strong','',x.title+' · chunk '+(x.position+1)),el('p','',x.body));p.append(section);}if(!r.results.length)empty(p,'No matching excerpts. Try a different keyword.');}catch(e){notice(e.message,true);}});
  $('drive-prepare').addEventListener('click',guarded(async()=>{await prepareDrive();driveReady=true;$('drive-prepare').textContent='Google Picker loaded';$('drive-choose').classList.remove('hidden');notice('Google Picker ready. Choose one file.');}));
  $('drive-choose').addEventListener('click',()=>{if(busy||!driveReady)return;chooseDrive({clientId:$('drive-client').value.trim(),apiKey:$('drive-key').value.trim(),project:$('drive-project').value.trim()},async file=>{if(busy)throw Error('Finish the active import first.');setBusy(true);try{await preview(file,true);}finally{setBusy(false);}},e=>notice(e,true));});
  $('dashboard-sheet').addEventListener('change',selectSheet);
  function calculate(){
    const sheet=parsed?.sheets[Number($('dashboard-sheet').value)];if(!sheet)throw Error('Import a spreadsheet or CSV in Documents first.');
    const p=Number($('dashboard-plan').value),a=Number($('dashboard-actual').value);if(p===a)throw Error('Select two different columns.');
    const s=summarizeColumns(sheet.rows,p,a);
    $('dash-plan').textContent=fmt(s.plan);$('dash-actual').textContent=fmt(s.actual);$('dash-gap').textContent=fmt(s.gap);$('dash-percent').textContent=s.percent===null?'N/A':fmt(s.percent)+'%';
    $('dashboard-summary').textContent=fmt(s.count)+' valid rows; '+fmt(s.skipped)+' rows skipped (blank or non-numeric).';return {s,sheet};
  }
  $('dashboard-calculate').addEventListener('click',()=>{try{calculate();}catch(e){notice(e.message,true);}});
  $('dashboard-save').addEventListener('click',guarded(async()=>{const {s,sheet}=calculate();await api('/gadgets','POST',{title:('Plan vs actual — '+sheet.name).slice(0,120),kind:'kpi',data:{metrics:[{label:'Production',actual:s.actual,target:s.plan,unit:'qty'}]}});await load();notice('Saved KPI gadget. Open Gadget studio to edit it.');}));
  $('auto-save').addEventListener('click',guarded(async()=>{await api('/automation','PATCH',{enabled:$('auto-enabled').checked,telegram:$('auto-telegram').checked});await refresh();notice('Automation preferences saved.');}));
  $('automation-run').addEventListener('click',guarded(async()=>{if($('auto-telegram').checked&&!confirm('Run today’s digest and send aggregate counts to your configured Telegram chat if not already sent?'))return;const r=await api('/automation/run','POST',{});await refresh();notice('Automation: '+r.status);}));
  async function backup(){
    const base=await api('/export'),data=await api('/plus');const documents=[];
    for(const d of data.documents.filter(d=>d.ready))documents.push(await api('/documents/'+d.id));
    download({...base,version:3,documents},'orbit-backup-'+new Date().toISOString().slice(0,10)+'.json');notice('Full workspace backup downloaded. Keep it private.');
  }
  $('backup-run').addEventListener('click',guarded(backup));
  $('auto-backup').checked=localStorage.getItem('orbit-auto-backup')==='1';
  $('auto-backup').addEventListener('change',()=>{localStorage.setItem('orbit-auto-backup',$('auto-backup').checked?'1':'0');notice('Daily-on-login browser download '+($('auto-backup').checked?'enabled.':'disabled.'));});
  async function onEnter(){
    await refresh();if(localStorage.getItem('orbit-auto-backup')==='1'){const day=new Date().toISOString().slice(0,10);if(localStorage.getItem('orbit-backup-day')!==day){try{await backup();localStorage.setItem('orbit-backup-day',day);}catch(e){notice('Automatic backup failed: '+e.message,true);}}}
  }
  $('restore-run').addEventListener('click',guarded(async()=>{
    const file=$('restore-file').files[0];if(!file||file.size>30*1024*1024)throw Error('Choose a workspace JSON backup up to 30 MB.');
    const data=JSON.parse(await file.text());if(![2,3].includes(data.version)||!Array.isArray(data.notes)||!Array.isArray(data.tasks)||!Array.isArray(data.chats)||!Array.isArray(data.messages)||!Array.isArray(data.gadgets))throw Error('Unsupported Orbit backup format.');
    if(!confirm('Merge this backup into your workspace? Existing records are skipped, never overwritten. This may take several minutes.'))return;
    let done=0,skipped=0,failed=0;
    for(const [table,max] of [['notes',100],['tasks',200],['chats',30],['gadgets',50],['messages',3000]]){
      if(data[table].length>max)throw Error('Backup contains too many '+table+'.');
    }
    if(data.documents!==undefined&&(!Array.isArray(data.documents)||data.documents.length>100))throw Error('Invalid document backup.');
    for(const table of ['notes','tasks','chats','gadgets','messages'])for(const record of data[table]){try{const r=await api('/restore/item','POST',{table,record});r.skipped?skipped++:done++;}catch{failed++;} $('restore-status').textContent=done+' restored / '+skipped+' skipped / '+failed+' failed';}
    for(const d of data.documents||[]){try{if(d.ready!==1||!Array.isArray(d.chunks)||d.chunks.length>60)throw Error('Invalid document.');const chunks=d.chunks.map(c=>c.body);const ok=await upload(d.title,d.kind,chunks,d.id);ok?done++:skipped++;}catch{failed++;}$('restore-status').textContent=done+' restored / '+skipped+' skipped / '+failed+' failed';}
    await load();await refresh();notice('Restore finished: '+done+' restored, '+skipped+' skipped, '+failed+' failed.',!!failed);
  }));
  function reset(){forgetFile();$('open-table').classList.add('hidden');$('use-documents').checked=false;$('use-documents').onchange();$('doc-scope').replaceChildren();$('doc-search').value='';$('doc-detail-title').textContent='Select a document';clearKey();generation++;resetDrive();plus=null;parsed=null;doc=null;$('doc-content').textContent='';$('doc-results').replaceChildren();$('documents-list').replaceChildren();$('import-preview-wrap').classList.add('hidden');$('dashboard-data').classList.add('hidden');$('doc-delete').classList.add('hidden');$('document-file').value='';$('restore-file').value='';$('drive-client').value='';$('drive-key').value='';$('drive-project').value='';$('doc-count').textContent='0';}
  return {refresh,onEnter,reset,backup,clearKey};
}
