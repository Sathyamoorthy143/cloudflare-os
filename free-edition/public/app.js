import {taskBoard,productivityKeys} from '/productivity.js';
import {connectGadgets} from '/gadgets.js';
import {documentChat} from '/document-chat.js';
import {connectPlus} from '/plus.js';
const $=id=>document.getElementById(id);
const login=$('login'),workspace=$('workspace');
const state={notes:[],tasks:[],chats:[],gadgets:[],usage:{used:0,limit:5},chat:null,note:null,view:'home',messages:[]};
let sending=false,noticeTimer;
function el(tag,cls,text){const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;}
function notice(message,error=false){const n=$('notice');n.textContent=message;n.classList.toggle('is-error',error);n.classList.remove('hidden');clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>n.classList.add('hidden'),8000);}
function signIn(message=''){integration.reset();documents.reset();$('studio-code').value='';$('gpu-report').replaceChildren();clearNotebook();$('notebook-mode').checked=false;notebookMode();workspace.classList.add('hidden');login.classList.remove('hidden');$('login-error').textContent=message;state.notes=[];state.tasks=[];state.chats=[];state.gadgets=[];state.messages=[];gadgetUI.reset();plusUI.reset();state.chat=null;state.note=null;$('messages').replaceChildren();$('notes-list').replaceChildren();$('tasks-list').replaceChildren();planner.reset();$('note-title').value='';$('note-body').value='';$('prompt').value='';}
async function api(path,method='GET',payload){
  const opts={method,credentials:'same-origin',headers:{}};
  if(payload!==undefined){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(payload);}
  const response=await fetch('/api'+path,opts);let data;
  try{data=await response.json();}catch{throw Error('Service unavailable. Check Cloudflare free-plan limits.');}
  if(!response.ok){if(response.status===401&&path!=='/login')signIn('Session expired. Sign in again.');throw Error(data.error||'Request failed.');}return data;
}
$('today').textContent=new Date().toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'long'});
function show(view){if(view!=='automation')integration.clear();else integration.refresh().catch(e=>notice(e.message,true));if(view==='settings')studioState().catch(e=>notice(e.message,true));if(view!=='settings')plusUI.clearKey();state.view=view;documents.place(view);for(const item of document.querySelectorAll('.view'))item.classList.toggle('hidden',item.id!=='view-'+view);for(const item of document.querySelectorAll('[data-view]'))item.classList.toggle('active',item.dataset.view===view);$('page-title').textContent={home:'Overview',chat:'AI assistant',notes:'Knowledge',tasks:'Tasks',gadgets:'Gadget studio',documents:'Documents',dashboard:'Analytics',automation:'Automation',settings:'Backup & integrations'}[view];if(['documents','automation','settings'].includes(view))plusUI.refresh().catch(e=>notice(e.message,true));}
function empty(parent,text){parent.replaceChildren(el('p','empty',text));}
function date(s){return s?new Date(s).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'';}
function renderUsage(){const {used,limit}=state.usage;$('side-usage').textContent=used+' / '+limit;$('meter-fill').style.width=Math.min(100,used/limit*100)+'%';$('usage-count').textContent=used+'/'+limit;const external=$('notebook-mode').checked;
  $('chat-quota').textContent=external?'One question · 20 min':Math.max(0,limit-used)+' AI attempts remaining today';
  $('send').disabled=sending||!state.chat||(!external&&used>=limit);
  $('send').textContent=sending?'Working…':external?'Get code':'Send ↑';
  gadgetUI.renderUsage();}
function row(parent,title,sub,button){const r=el('div','list-row');const g=el('div','grow');g.append(el('div','row-title',title));if(sub)g.append(el('div','row-sub',sub));r.append(g);if(button)r.append(button);parent.append(r);}
function button(text,cls,fn){const b=el('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;}
function taskRows(parent,items,manage){if(!items.length){empty(parent,manage?'No tasks yet. Add one above.':'You are all caught up.');return;}parent.replaceChildren();for(const t of items){const r=el('div','list-row'+(t.done?' done':''));const ch=el('input','task-check');ch.type='checkbox';ch.checked=!!t.done;ch.setAttribute('aria-label','Complete '+t.title);ch.addEventListener('change',async()=>{ch.disabled=true;try{await api('/tasks/'+t.id,'PATCH',{done:ch.checked});await load();}catch(e){notice(e.message,true);ch.checked=!ch.checked;ch.disabled=false;}});r.append(ch);const g=el('div','grow');g.append(el('div','row-title',t.title));if(t.due)g.append(el('div','row-sub','Due '+t.due));if(t.category&&t.category!=='completed')g.append(el('small','task-status '+t.category,{overdue:'Overdue',today:'Due today',upcoming:'Upcoming',unscheduled:'No due date'}[t.category]));r.append(g);if(manage)r.append(button('Edit','secondary small',async()=>{
  const title=prompt('Edit task title',t.title);if(title===null)return;
  const due=prompt('Due date (YYYY-MM-DD), blank for no due date',t.due||'');if(due===null)return;
  try{await api('/tasks/'+t.id,'PATCH',{title,due});await load();}catch(e){notice(e.message,true);}
}));if(manage)r.append(button('Delete','danger small',async()=>{if(!confirm('Delete this task?'))return;try{await api('/tasks/'+t.id,'DELETE',{});await load();}catch(e){notice(e.message,true);}}));parent.append(r);}}
function renderNotes(){const p=$('notes-list');const q=$('note-search').value.toLowerCase().trim();const notes=state.notes.filter(n=>!q||(n.title+' '+n.body).toLowerCase().includes(q));if(!notes.length){empty(p,q?'No matching notes.':'Create your first note.');return;}p.replaceChildren();for(const n of notes){const b=button(n.title,'item-button'+(n.id===state.note?' selected':''),()=>selectNote(n));b.append(el('div','row-sub',date(n.updated_at)));p.append(b);}}
function selectNote(n){state.note=n?.id||null;$('note-heading').textContent=n?'Edit note':'New note';$('note-title').value=n?.title||'';$('note-body').value=n?.body||'';$('delete-note').classList.toggle('hidden',!n);renderNotes();}
function renderChats(){const list=$('chat-list'),recent=$('recent-chats');list.replaceChildren();recent.replaceChildren();if(!state.chats.length){empty(list,'No conversations yet.');empty(recent,'Start a conversation to see it here.');return;}for(const c of state.chats){const open=()=>{show('chat');selectChat(c.id).catch(e=>notice(e.message,true));};const b=button(c.title,'item-button'+(c.id===state.chat?' selected':''),open);b.append(el('div','row-sub',date(c.updated_at)));list.append(b);if(recent.children.length<4)row(recent,c.title,date(c.updated_at),button('Open →','link',open));}}
function renderMessages(){const p=$('messages');p.replaceChildren();const c=state.chats.find(x=>x.id===state.chat);$('chat-title').textContent=c?.title||'Choose a conversation';$('delete-chat').classList.toggle('hidden',!c);if(!state.messages.length)empty(p,c?'Ask your first question.':'Create or choose a conversation to start.');
  for(const m of state.messages){const b=el('div','message '+m.role);b.append(el('div','role',m.role==='assistant'?'Orbit AI':'You'),el('div','',m.content));let sources=[];try{sources=JSON.parse(m.sources||'[]');}catch{}if(sources.length)b.append(el('div','sources',(sources.some(x=>x.kind==='document')?'Retrieved context: ':'Notes used: ')+sources.map(x=>x.title+(x.chunk?' (chunk '+x.chunk+')':'')).join(', ')));p.append(b);}p.scrollTop=p.scrollHeight;renderUsage();}
async function selectChat(id){if(id!==state.chat)clearNotebook();state.chat=id;state.messages=[];renderChats();renderMessages();const data=await api('/chats/'+id);if(state.chat===id){state.messages=data.messages;renderMessages();}}
async function load(){const data=await api('/state');Object.assign(state,data);$('note-count').textContent=state.notes.length;$('task-count').textContent=state.tasks.filter(t=>!t.done).length;$('gadget-count').textContent=state.gadgets.length;gadgetUI.refresh();renderUsage();renderChats();renderNotes();planner.refresh();}
async function enter(){login.classList.add('hidden');workspace.classList.remove('hidden');show('home');await load();await plusUI.onEnter();showGpuReport();}
$('login-form').addEventListener('submit',async(e)=>{e.preventDefault();$('login-error').textContent='';const b=e.target.querySelector('button');b.disabled=true;try{await api('/login','POST',{token:$('token').value});$('token').value='';await enter();}catch(err){signIn(err.message);}finally{b.disabled=false;}});
$('logout').addEventListener('click',async()=>{try{await api('/logout','POST',{});signIn();}catch(e){notice(e.message,true);}});
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>show(b.dataset.view)));
document.querySelectorAll('[data-jump]').forEach(b=>b.addEventListener('click',()=>show(b.dataset.jump)));
async function createChat(title){const res=await api('/chats','POST',{title});await load();show('chat');await selectChat(res.id);}
$('new-chat').addEventListener('click',async()=>{const title=prompt('Conversation name','New conversation');if(!title?.trim())return;try{await createChat(title.trim().slice(0,120));}catch(e){notice(e.message,true);}});
document.querySelectorAll('[data-prompt]').forEach(b=>b.addEventListener('click',async()=>{try{await createChat(b.textContent.trim().slice(0,120));$('prompt').value=b.dataset.prompt;$('prompt').focus();}catch(e){notice(e.message,true);}}));
$('delete-chat').addEventListener('click',async()=>{if(sending||!state.chat||!confirm('Delete this conversation and its messages?'))return;try{await api('/chats/'+state.chat,'DELETE',{});clearNotebook();state.chat=null;state.messages=[];await load();renderMessages();}catch(e){notice(e.message,true);}});
function clearNotebook(){
  $('notebook-code').value='';
  $('notebook-result').classList.add('hidden');
  $('copy-notebook').textContent='Copy code';
}
$('use-documents').onchange=()=>$('scope-wrap').classList.toggle('hidden',!$('use-documents').checked||$('notebook-mode').checked);
function notebookMode(){
  $('use-documents').onchange();
  const active=$('notebook-mode').checked;
  for(const id of ['ai-model','use-notes','use-documents'])$(id).disabled=active;
  $('notebook-info').classList.toggle('hidden',!active);
  renderUsage();
}
$('notebook-mode').onchange=notebookMode;
$('copy-notebook').onclick=async()=>{
  try{await navigator.clipboard.writeText($('notebook-code').value);$('copy-notebook').textContent='Copied';}
  catch{$('notebook-code').select();notice('Copy the selected code manually.');}
};
$('check-notebook').onclick=async()=>{
  try{
    const chat=state.chat;await selectChat(chat);
    if(state.chat!==chat)return;
    if(state.messages.at(-1)?.role==='assistant'){clearNotebook();await load();}
    else notice('No reply yet. Run the last notebook cell and confirm the answer.');
  }catch(err){notice(err.message,true);}
};
$('chat-form').addEventListener('submit',async e=>{
  e.preventDefault();
  if(sending||!state.chat)return;
  const prompt=$('prompt').value.trim(),chat=state.chat,external=$('notebook-mode').checked;
  if(!prompt)return;
  if($('notebook-code').value&&!confirm('A new message will invalidate the previous Colab code. Continue?'))return;
  sending=true;renderUsage();
  try{
    const result=await api('/chats/'+chat+'/send','POST',{prompt,useNotes:!external&&$('use-notes').checked,
      useDocuments:!external&&$('use-documents').checked,documentId:!external&&$('use-documents').checked?$('doc-scope').value||null:null,model:external?'colab':$('ai-model').value});
    if(state.chat===chat){
      clearNotebook();$('prompt').value='';
      if(result.code){
        $('notebook-code').value=result.code;
        $('notebook-result').classList.remove('hidden');
      }
      await selectChat(chat);
    }
    await load();
  }catch(err){notice(err.message,true);try{await load();}catch{}}
  finally{sending=false;renderUsage();}
});
$('new-note').addEventListener('click',()=>{selectNote(null);$('note-title').focus();});
$('note-search').addEventListener('input',renderNotes);
$('note-form').addEventListener('submit',async e=>{e.preventDefault();try{const b={title:$('note-title').value,body:$('note-body').value};const res=state.note?await api('/notes/'+state.note,'PATCH',b):await api('/notes','POST',b);const k=state.note||res.id;await load();selectNote(state.notes.find(n=>n.id===k));notice('Note saved.');}catch(err){notice(err.message,true);}});
$('delete-note').addEventListener('click',async()=>{if(!state.note||!confirm('Delete this note?'))return;try{await api('/notes/'+state.note,'DELETE',{});await load();selectNote(null);notice('Note deleted.');}catch(err){notice(err.message,true);}});
$('task-form').addEventListener('submit',async e=>{e.preventDefault();try{await api('/tasks','POST',{title:$('task-title').value,due:$('task-date').value});e.target.reset();await load();}catch(err){notice(err.message,true);}});
$('export').addEventListener('click',()=>plusUI.backup().catch(e=>notice(e.message,true)));
const gadgetUI=connectGadgets({state,api,notice,load,el,button,empty});
const documents=documentChat({
  usage:()=>state.usage,onUsage:value=>{state.usage=value;renderUsage();},
  onExpire:signIn,checkSession:()=>api('/session').catch(e=>notice(e.message,true))
});
const plusUI=connectPlus({documents,state,api,notice,load,el,button,empty,show});
const planner=taskBoard({state,render:taskRows});
const integration=productivityKeys({api,notice});
(async()=>{try{await api('/session');await enter();}catch(e){signIn(e.message==='Sign in required.'?'':e.message);}})();

// Email links carry a snapshot of elapsed seconds in the fragment. Never
// interpret these numbers as commands, provider balances or billing data.
function showGpuReport(){
  const card=$('gpu-report');
  card.replaceChildren();card.classList.add('hidden');
  if(workspace.classList.contains('hidden'))return;
  if(!location.hash.startsWith('#gpu/')){documents.place(state.view);return;}
  show('automation');
  card.classList.remove('hidden');
  const fields=location.hash.slice(5).split('/');
  if(fields.length!==9||fields.some(x=>!/^\d{1,10}$/.test(x))||![fields[4],fields[8]].every(x=>/^[01]$/.test(x))){
    card.append(el('p','error','Invalid report link. Reply STATUS to your latest usage email.'));return;
  }
  const numbers=fields.map(Number);
  const timestamp=new Date(numbers[0]*1000).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
  const heading=el('div','panel-head');
  heading.append(el('h2','','GPU usage · personal budgets'),button('Document chat ↓','secondary',documents.focus));
  card.append(el('p','eyebrow','EMAIL SNAPSHOT · '+timestamp+' IST'),heading);
  const grid=el('div','split');
  for(const [name,start] of [['Colab',1],['Kaggle',5]]){
    const section=el('div','gpu-section');
    section.append(el('h2','',name+(numbers[start+3]?' · Running at report time':' · Stopped')));
    ['Today','Week from Monday','Month'].forEach((label,i)=>{
      const seconds=numbers[start+i],hours=[2,10,40][i],pct=seconds/(36*hours);
      const line=el('div','gpu-line');
      line.append(el('span','',label),el('strong','',Math.floor(seconds/3600)+'h '+Math.floor(seconds/60%60)+'m / '+hours+'h'));
      const bar=el('progress',pct>=100?'over':pct>=80?'warn':'');
      bar.max=100;bar.value=Math.min(100,pct);
      bar.setAttribute('aria-label',name+' '+label);
      section.append(line,bar);
    });
    grid.append(section);
  }
  card.append(grid,el('p','muted','Based on your START and STOP emails. These are personal timers, not provider quotas. Reply STATUS for a new snapshot.'));
}
window.addEventListener('hashchange',showGpuReport);

async function studioState(payload){
  const data=await api('/studio',payload?'POST':'GET',payload);
  $('studio-base').textContent=location.origin+'/api/v1';
  $('studio-status').textContent=data.model?'Paired model · '+data.model+' · Run cell 6 for each request.':'No API key paired.';
  $('studio-revoke').classList.toggle('hidden',!data.model);
  $('studio-pair').textContent=data.model?'Replace pairing':'Pair notebook';
}
$('studio-form').onsubmit=async e=>{
  e.preventDefault();
  if(!confirm('Pair only your own notebook. This replaces previous Studio keys and allows this notebook to receive API requests.'))return;
  try{await studioState({action:'pair',pair:$('studio-code').value});$('studio-code').value='';notice('Studio paired. Run the verification cell in Colab.');}
  catch(err){notice(err.message,true);}
};
$('studio-revoke').onclick=async()=>{
  if(!confirm('Revoke Studio access and cancel any pending request?'))return;
  try{await studioState({action:'revoke'});notice('Studio access revoked.');}catch(err){notice(err.message,true);}
};
