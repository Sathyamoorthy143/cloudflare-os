import {cellDay,resolveDay} from './date-chat.js';
import {keyOf} from './file-chat.js';
import {validatePlan} from './query-plan.js';
export const clean=v=>String(v??'').trim().toLowerCase().replace(/\s+/g,' ');
export const fmt=n=>n==null?'—':n.toLocaleString('en-IN',{maximumFractionDigits:3});
export const dates=head=>head.flatMap((v,i)=>/\bdate\b|^ex[ -]?factory$|^shipment$/i.test(String(v).trim())?[i]:[]);
export function columns(head){
  const byKey=k=>head.findIndex(h=>keyOf(h)===k);
  const named=re=>head.findIndex(h=>re.test(clean(h)));
  return {order:byKey('order'),buyer:byKey('buyer'),design:byKey('design'),po:byKey('po'),ship:byKey('ship'),shipBal:byKey('shipBal'),
    ready:named(/^goods ready date$/),shipment:named(/^(?:planned )?shipment(?: date)?$/),actual:named(/^actual shipped date$/),
    ex:named(/^ex[ -]?factory(?: date)?$/),sewDate:named(/^sew(?:ing)? actual date$/),pp:named(/^pp meeting date$/)};
}
function number(v){
  const s=clean(v);
  if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.\d+)?$/.test(s))return null;
  const n=Number(s.replaceAll(',',''));return Number.isFinite(n)&&Math.abs(n)<=1e14?n:null;
}
function check(row,f){
  const v=clean(row[f.column]),target=clean(f.value);
  if(f.op==='blank')return !v;
  if(f.op==='filled')return !!v;
  if(f.op==='eq')return v===target;
  if(f.op==='neq')return v!==target;
  if(f.op==='contains')return v.includes(target);
  const n=number(v),x=Number(target);
  if(n==null)return false;
  return f.op==='gt'?n>x:f.op==='gte'?n>=x:f.op==='lt'?n<x:n<=x;
}
const sum=xs=>xs.reduce((a,b)=>a+b,0);
function summarize(rows,ids,column,operation){
  if(operation==='count'||operation==='list')return {value:ids.length,skipped:0};
  if(operation==='distinct'){
    const values=ids.map(i=>clean(rows[i][column])).filter(Boolean);
    return {value:new Set(values).size,skipped:ids.length-values.length};
  }
  const xs=ids.map(i=>number(rows[i][column])).filter(n=>n!=null);
  if(!xs.length)return {value:null,skipped:ids.length};
  let value=sum(xs);
  if(operation==='average')value/=xs.length;
  if(operation==='min')value=Math.min(...xs);
  if(operation==='max')value=Math.max(...xs);
  if(operation==='median'){
    xs.sort((a,b)=>a-b);const mid=Math.floor(xs.length/2);
    value=xs.length%2?xs[mid]:(xs[mid-1]+xs[mid])/2;
  }
  return {value,skipped:ids.length-xs.length};
}
function orderKey(row,c,i){
  return clean(row[c.order])?JSON.stringify([clean(row[c.buyer]),clean(row[c.order])]):'missing-'+i;
}
// Check the entire buyer/order across retained lines, even if only one shipment is in the question period.
function orderState(rows,ids,c){
  const lines=ids.map(i=>rows[i]);
  const pos=lines.map(r=>number(r[c.po])),sent=lines.map(r=>number(r[c.ship]));
  const balances=lines.map(r=>number(r[c.shipBal]));
  const hasPO=pos.every(n=>n!=null&&n>=0)&&sum(pos)>0;
  const recorded=sent.filter(n=>n!=null);
  const negative=recorded.some(n=>n<0);
  const delivered=sum(recorded);
  const settled=hasPO&&!negative&&delivered>=sum(pos);
  // Overall Meeting calculates signed balance as shipped minus PO.
  const signed=balances.every(n=>n!=null);
  const full=settled||(!negative&&signed&&balances.every(n=>n>=0)&&!(hasPO&&recorded.length===ids.length&&delivered<sum(pos)));
  const open=!full&&!negative&&((hasPO&&recorded.length===ids.length&&delivered<sum(pos))||(signed&&sum(balances)<0));
  return {full,open,partial:open&&delivered>0,unknown:!full&&!open};
}
export function analyze(table,plan,now=Date.now()){
  const rows=table.rows,head=rows[0],c=columns(head);
  const p=validatePlan(plan,head.length);
  if(!p)throw Error('Check the selected columns, date range and filter values.');
  if(p.status!=='all'&&c.order<0)throw Error('Select Order No in File rules to check shipping status.');
  if(p.status==='ready'&&c.ready<0)throw Error('Select Goods Ready Date in File rules. Packing quantities alone cannot confirm readiness.');
  if(p.status!=='all'&&c.shipBal<0&&(c.ship<0||c.po<0))throw Error('Include PO Qty and Shipped Qty or Balance to Ship Qty in File rules to check shipment completion.');
  if(p.status==='overdue'&&c.shipment<0)throw Error('Include the planned Shipment date to check overdue orders.');
  const allOrders=new Map(),scoped=[],indices=[],today=resolveDay('today',now);
  let missingDates=0;
  for(let i=1;i<rows.length;i++){
    const r=rows[i],k=orderKey(r,c,i);
    if(!allOrders.has(k))allOrders.set(k,[]);
    allOrders.get(k).push(i);
    if(!p.filters.every(f=>check(r,f)))continue;
    if(p.from||p.to){
      const d=cellDay(r[p.date]);
      if(!d){missingDates++;continue;}
      if((p.from&&d<p.from)||(p.to&&d>p.to))continue;
    }
    scoped.push(i);
  }
  const states=new Map(),unknown=new Set(),full=new Set();
  let dated=0,invalid=0;
  for(const i of scoped){
    const r=rows[i],k=orderKey(r,c,i);
    if(p.status==='all'){indices.push(i);continue;}
    if(p.status==='ready'){
      if(!cellDay(r[c.ready])){if(clean(r[c.ready]))invalid++;continue;}
      dated++;
    }
    if(!clean(r[c.order])){unknown.add(k);continue;}
    if(!states.has(k))states.set(k,orderState(rows,allOrders.get(k),c));
    const s=states.get(k);
    if(s.unknown){unknown.add(k);continue;}
    if(s.full)full.add(k);
    const shipDay=cellDay(r[c.shipment]);
    if(p.status==='shipped'?s.full:p.status==='partial'?s.partial:p.status==='overdue'?s.open&&shipDay&&shipDay<today:s.open)indices.push(i);
  }
  const buckets=new Map(),orders=new Set();
  for(const i of indices){
    const r=rows[i];
    if(clean(r[c.order]))orders.add(orderKey(r,c,i));
    if(p.group===null)continue;
    const key=p.group===c.order?orderKey(r,c,i):clean(r[p.group]);
    if(!buckets.has(key))buckets.set(key,{label:String(r[p.group]||'Unspecified'),ids:[]});
    buckets.get(key).ids.push(i);
  }
  const grouped=[...buckets.values()].map(g=>{
    const r=rows[g.ids[0]];
    const dates=p.date===null?[]:[...new Set(g.ids.map(i=>cellDay(rows[i][p.date])).filter(Boolean))].sort();
    const readyDays=p.status==='ready'?[...new Set(g.ids.map(i=>cellDay(rows[i][c.ready])).filter(Boolean))].sort():[];
    return {...g,...summarize(rows,g.ids,p.column,p.operation),readyDay:readyDays.length>1?readyDays[0]+' … '+readyDays.at(-1):readyDays[0],buyer:r[c.buyer],date:dates.length>1?dates[0]+' … '+dates.at(-1):dates[0],
      po:c.po>=0?summarize(rows,g.ids,c.po,'sum').value:null};
  });
  const dir=p.sort==='desc'?-1:1;
  const cmp=(a,b)=>a==null?(b==null?0:1):b==null?-1:dir*(a-b);
  if(p.sort!=='none'){
    if(p.group!==null)grouped.sort((a,b)=>cmp(a.value,b.value));
    else if(p.column!==null)indices.sort((i,j)=>cmp(number(rows[i][p.column]),number(rows[j][p.column])));
  }else if(p.date!==null)grouped.sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const shown=p.limit&&p.group!==null?grouped.slice(0,p.limit):grouped;
  const source=p.limit?(p.group!==null?shown.flatMap(g=>g.ids):indices.slice(0,p.limit)):indices;
  const overall=summarize(rows,indices,p.column,p.operation);
  const notes=[];
  const period=[p.from,p.to].filter(Boolean).join(' – ');
  if(missingDates)notes.push(fmt(missingDates)+' rows with missing or invalid '+head[p.date]+' excluded.');
  if(p.status==='ready'){
    notes.push('Requires a valid Goods Ready Date. Fully shipped orders are excluded.');
    if(invalid)notes.push(fmt(invalid)+' invalid ready dates skipped.');
    if(full.size)notes.push(fmt(full.size)+' fully shipped buyer/order pairs excluded.');
  }
  if(unknown.size)notes.push(fmt(unknown.size)+' buyer/order pairs need shipment verification. They are excluded.');
  const orderCount=orders.size;
  const scopeCount=new Set(scoped.filter(i=>clean(rows[i][c.order])).map(i=>orderKey(rows[i],c,i))).size;
  let message=c.order>=0?fmt(orderCount)+' order'+(orderCount===1?'':'s')+' · '+fmt(indices.length)+' matching row'+(indices.length===1?'':'s'):fmt(indices.length)+' matching row'+(indices.length===1?'':'s');
  if(!scoped.length)message='No rows match the selected dates and filters.';
  else if(!indices.length&&p.status==='ready'&&!dated)message='Readiness unconfirmed. No valid Goods Ready Date was recorded for the '+fmt(scopeCount)+' matching orders.';
  else if(!indices.length&&p.status==='ready')message='No confirmed ready-to-ship orders among '+fmt(scopeCount)+' matching orders.';
  else if(!indices.length)message='No orders matched the shipment status.';
  if(indices.length&&!['list','count'].includes(p.operation)){
    const label=head[p.column];
    message=(p.group===null?'':'All matches · ')+p.operation+' '+label+' · '+(overall.value===null?'No numeric values':fmt(overall.value))+'\n'+message;
    if(overall.skipped)notes.push(fmt(overall.skipped)+' missing or invalid values skipped.');
  }
  if(p.limit&&indices.length)notes.push('Ranked results show up to '+p.limit+'. Totals cover all matching rows.');
  return {plan:p,period,message,notes,indices:source,groups:shown,overall,scopeCount,orderCount,matched:indices.length,columns:c};
}
