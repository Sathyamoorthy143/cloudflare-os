import {analyze,columns,dates,fmt} from './analytics.js';
import {comparisons,operations,statuses,validatePlan} from './query-plan.js';
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const action=(label,fn,cls='border')=>{const b=el('button',label,cls);b.type='button';b.onclick=fn;return b;};
const names={all:'All matching orders',ready:'Ready to ship',open:'Not fully shipped',shipped:'Fully shipped',partial:'Partly shipped',overdue:'Overdue',eq:'equals',neq:'does not equal',contains:'contains',gt:'>',gte:'≥',lt:'<',lte:'≤',blank:'is blank',filled:'is filled'};
const label=k=>names[k]||k[0].toUpperCase()+k.slice(1);
const options=(sel,choices,value)=>{sel.replaceChildren(...choices.map(x=>new Option(label(x),x)));sel.value=value;};
const col=(h,i)=>i+' · '+h;
function fields(sel,head,chosen,empty='None'){
  sel.replaceChildren(new Option(empty,''),...head.map((v,i)=>new Option(col(v,i+1),i)));
  sel.value=chosen??'';
}
const id=sel=>sel.value===''?null:Number(sel.value);
export function builder(source,submit,root=document){
  const $=id=>root.getElementById(id);
  const table=source(),head=table.rows[0],c=columns(head);
  function condition(f={column:0,op:'eq'}){
    if($('conditions').children.length>=8)return;
    const row=el('div',null,'row');
    const field=el('select'),op=el('select'),value=el('input');
    fields(field,head,f.column);options(op,comparisons,f.op);value.value=f.value??'';value.maxLength=150;
    const update=()=>{value.disabled=['blank','filled'].includes(op.value);};
    op.onchange=update;update();
    for(const [title,control] of [['Column',field],['Match',op],['Value',value]]){
      const l=el('label',title);l.append(control);row.append(l);
    }
    row.append(action('Remove',()=>row.remove(),'quiet'));
    row.read=()=>({column:id(field),op:op.value,value:value.disabled?'':value.value.trim()});
    $('conditions').append(row);
  }
  function fill(p={}){
    $('plan-error').textContent='';
    options($('operation'),operations,p.operation||'list');
    fields($('measure'),head,p.column);
    fields($('group'),head,p.group,'No grouping');
    fields($('period-field'),head,p.date??(c.shipment>=0?c.shipment:null));
    options($('ship-state'),statuses,p.status||'all');
    $('start-day').value=p.from||'';$('end-day').value=p.to||'';
    $('rank').value=p.sort||'none';$('how-many').value=p.limit??'';
    $('conditions').replaceChildren();for(const f of p.filters||[])condition(f);
  }
  $('more-filter').onclick=()=>condition();
  $('clear-plan').onclick=()=>fill();
  $('build-form').onsubmit=e=>{
    e.preventDefault();
    const p={operation:$('operation').value,column:id($('measure')),group:id($('group')),filters:[...$('conditions').children].map(r=>r.read()),date:id($('period-field')),from:$('start-day').value||null,to:$('end-day').value||null,status:$('ship-state').value,sort:$('rank').value,limit:id($('how-many'))};
    if(!validatePlan(p,head.length)){$('plan-error').textContent='Check the calculation column, filter values and dates.';return;}
    $('builder').close();submit(p);
  };
  return p=>{fill(p);$('builder').showModal();};
}
export function renderReport({article,table,plan,style,edit,sourceRows,remember,mode}){
  const head=table.rows[0];
  const report=el('div',null,'report');
  function render(p){
    const result=analyze(table,p);
    const {columns:c,groups,indices}=result;
    remember(p);report.replaceChildren();
    report.append(el('div',result.message,'answer'));
    const scope=[mode,p.status==='all'&&c.order<0?'All matching rows':label(p.status)];
    if(p.from||p.to)scope.push(head[p.date]+' · '+(p.from||'Start')+' to '+(p.to||'End'));
    for(const f of p.filters)scope.push(head[f.column]+' '+label(f.op)+' '+(f.value??''));
    if(p.group!==null)scope.push('Grouped by '+head[p.group]);
    if(p.limit||p.sort!=='none')scope.push((p.sort==='desc'?'Highest first':p.sort==='asc'?'Lowest first':'Default order')+(p.limit?' · '+p.limit+' shown at most':''));
    report.append(el('small',scope.join(' · ')));
    for(const note of result.notes)report.append(el('small',note));
    const tools=el('div',null,'row');
    if(p.from||p.to){
      const sel=el('select');sel.setAttribute('aria-label','Change date column');
      const fields=[...new Set([p.date,...dates(head)])];
      sel.replaceChildren(...fields.map(i=>new Option(head[i],i)));sel.value=p.date;
      sel.onchange=()=>render({...p,date:Number(sel.value)});tools.append(sel);
    }
    if(p.status!=='all')tools.append(action('Show all orders',()=>render({...p,status:'all'})));
    if(p.status==='all'&&c.order>=0&&c.ready>=0&&p.operation==='list')tools.append(action('Ready to ship',()=>render({...p,status:'ready'})));
    tools.append(action('Edit calculation',()=>edit(p),'quiet'));
    report.append(tools);
    if(indices.length&&style!=='short'){
      const detail=el('details'),body=el('div');
      const first=[p.date,c.buyer,c.order,p.column,p.group,c.po,...(p.status!=='all'?[c.ready,c.ship,c.shipBal]:[])].filter(i=>Number.isInteger(i)&&i>=0);
      function drill(ids,name,open=true){
        detail.replaceChildren(el('summary',name+' · '+fmt(ids.length)+' source rows'),body);
        body.replaceChildren();
        detail.ontoggle=()=>{if(detail.open&&!body.childElementCount)sourceRows(body,ids,table,first);};
        if(open)sourceRows(body,ids,table,first);
        detail.open=open;
      }
      if(groups.length){
        const box=el('div',null,'grid'),grid=el('table'),nav=el('div',null,'row');
        let offset=0;
        const prev=action('Previous',()=>{offset-=20;draw();},'quiet'),next=action('Next',()=>{offset+=20;draw();},'quiet'),page=el('small');
        function draw(){
          const cols=[[head[p.group],g=>g.label]];
          if(p.group===c.order&&c.buyer>=0)cols.push(['Buyer',g=>g.buyer]);
          if(p.date!==null&&p.group!==p.date)cols.push([head[p.date],g=>g.date]);
          if(p.status==='ready'&&p.date!==c.ready)cols.push(['Goods Ready Date',g=>g.readyDay]);
          if(c.po>=0&&p.operation==='list')cols.push(['PO qty',g=>fmt(g.po)]);
          if(p.operation!=='list')cols.push([label(p.operation)+' '+(p.operation==='count'?'rows':head[p.column]),g=>fmt(g.value)]);
          const titles=el('tr');for(const [name] of cols)titles.append(el('th',name));
          titles.append(el('th','Source'));grid.replaceChildren(titles);
          for(const g of groups.slice(offset,offset+20)){
            const row=el('tr');
            for(const [,get] of cols)row.append(el('td',get(g)||'—'));
            const link=el('td');
            link.append(action(fmt(g.ids.length)+(g.ids.length===1?' row':' rows'),()=>{drill(g.ids,g.label);detail.scrollIntoView({block:'nearest'});},'quiet'));
            row.append(link);grid.append(row);
          }
          page.textContent=fmt(offset+1)+'–'+fmt(Math.min(offset+20,groups.length))+' of '+fmt(groups.length);
          prev.disabled=offset===0;next.disabled=offset+20>=groups.length;box.scrollTop=0;
        }
        box.append(grid);report.append(box);nav.append(prev,page,next,action('All source rows',()=>drill(indices,table.name),'quiet'));
        if(groups.length<=20){prev.hidden=next.hidden=page.hidden=true;}
        report.append(nav);draw();
      }
      drill(indices,table.name,style==='table'||(!groups.length&&p.operation==='list'));report.append(detail);
    }
  }
  render(plan);article.append(report);
}
