const $=id=>document.getElementById(id);
const day=()=>new Date(Date.now()+330*60000).toISOString().slice(0,10);
const kindOf=(t,today)=>t.done?'completed':!t.due?'unscheduled':t.due<today?'overdue':t.due===today?'today':'upcoming';
const labels={overdue:'Overdue',today:'Due today',upcoming:'Upcoming',unscheduled:'No due date',completed:'Completed'};
const order={overdue:0,today:1,upcoming:2,unscheduled:3,completed:4};
export function taskBoard({state,render}){
  const filter=$('task-filter'),search=$('task-search');
  function refresh(){
    const today=day(),list=state.tasks.map(t=>({...t,category:kindOf(t,today)}));
    const counts=Object.fromEntries(Object.keys(labels).map(k=>[k,0]));
    list.forEach(t=>counts[t.category]++);
    for(const [k,n] of Object.entries(counts))$('plan-'+k).textContent=n;
    $('planner-day').textContent=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date());
    const percent=list.length?Math.round(100*counts.completed/list.length):0;
    $('plan-progress-title').textContent=percent+'% complete';
    $('plan-progress-sub').textContent=counts.completed+' of '+list.length+' saved tasks completed';
    $('plan-progress').value=percent;
    for(const b of document.querySelectorAll('[data-task-filter]'))b.setAttribute('aria-pressed',String(b.dataset.taskFilter===filter.value));
    const ranks=(a,b)=>order[a.category]-order[b.category]||(a.due||'').localeCompare(b.due||'')||a.title.localeCompare(b.title);
    const q=search.value.toLowerCase().trim(),f=filter.value;
    render($('tasks-list'),list.filter(t=>(f==='all'||f==='open'&&!t.done||f===t.category)&&(!q||t.title.toLowerCase().includes(q)||t.due?.includes(q))).sort(ranks),true);
    render($('recent-tasks'),list.filter(t=>!t.done).sort(ranks).slice(0,4),false);
  }
  filter.onchange=search.oninput=refresh;
  for(const b of document.querySelectorAll('[data-task-filter]'))b.onclick=()=>{filter.value=filter.value===b.dataset.taskFilter?'open':b.dataset.taskFilter;refresh();};
  return {refresh,reset(){search.value='';filter.value='open';refresh();}};
}
export function productivityKeys({api,notice}){
  let epoch=0,selection=null,busy=false;
  const form=$('productivity-key-form'),result=$('productivity-key-result'),proof=$('productivity-proof'),value=$('productivity-key-value');
  const kinds=['report','backup'];
  function clear(){
    epoch++;selection=null;form.classList.add('hidden');result.classList.add('hidden');proof.value=value.value='';
  }
  function render(keys){
    for(const kind of kinds){
      const config=keys.find(k=>k.kind===kind);
      $(kind+'-key-status').textContent=config?'Key active · '+config.scope:'No key configured';
      $(kind+'-revoke').classList.toggle('hidden',!config);
      $(kind+'-key').textContent=config?'Replace key':'Create '+kind+' key';
      if(config)$(kind+'-scope').value=config.scope;
    }
  }
  async function refresh(){
    const turn=epoch;const data=await api('/productivity');if(turn===epoch)render(data.keys);
  }
  function open(kind,action){
    if(busy)return;clear();selection={kind,action,scope:$(kind+'-scope').value};
    $('productivity-key-prompt').textContent=action==='revoke'?'Revoke this '+kind+' key. The scheduled integration will stop.':'Authorize '+selection.scope+' read access via the '+kind+' endpoint. This replaces any existing key.';
    form.classList.remove('hidden');proof.focus();
  }
  for(const kind of kinds){
    $(kind+'-url').textContent=location.origin+'/api/productivity/'+kind;
    $(kind+'-key').onclick=()=>open(kind,'rotate');$(kind+'-revoke').onclick=()=>open(kind,'revoke');
  }
  $('productivity-cancel').onclick=$('productivity-close').onclick=clear;
  $('productivity-copy').onclick=async()=>{try{await navigator.clipboard.writeText(value.value);notice('Bearer value copied. Save it as a private credential.');}catch{notice('Clipboard unavailable. Select the value to copy it.',true);}};
  form.onsubmit=async e=>{
    e.preventDefault();if(busy||!selection)return;busy=true;const turn=epoch;const payload={...selection,token:proof.value};proof.value='';$('productivity-confirm').disabled=true;
    try{
      const reply=await api('/productivity','POST',payload);
      if(turn!==epoch)return;clear();render(reply.keys);
      if(reply.key){value.value='Bearer '+reply.key;result.classList.remove('hidden');}
      notice(reply.key?'Integration key created. Copy it now.':'Integration key revoked.');
    }catch(e){if(turn===epoch)notice(e.message,true);}
    finally{busy=false;$('productivity-confirm').disabled=false;}
  };
  return {refresh,clear,reset(){clear();render([]);}};
}
