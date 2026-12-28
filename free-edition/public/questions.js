import {keyOf} from './file-chat.js';
import {cellDay,resolveDay} from './date-chat.js';
import {columns,clean,dates} from './analytics.js';
import {validatePlan} from './query-plan.js';
const monthNames='january february march april may june july august september october november december'.split(' ');
const monthPattern=new RegExp('\\b('+monthNames.map(m=>m.slice(0,3)+'(?:'+m.slice(3)+')?').join('|')+'|sept)(?:[ -]+(20\\d{2}))?\\b','ig');
const datePattern=/\b(?:\d{4}[-/.]\d\d?[-/.]\d\d?|\d\d?[-/.]\d\d?[-/.]\d{4}|\d\d? [a-z]{3,9} 20\d{2})\b/gi;
const iso=ms=>new Date(ms).toISOString().slice(0,10);
const operations=/\b(average|avg|mean|median|minimum|min|maximum|max|sum|total|distinct|unique|count|how many|list|show)\b/;
const triggers=/\b(?:average|avg|mean|median|minimum|min|maximum|max|distinct|unique|top|bottom|highest|lowest|largest|smallest|each|compare|breakdown|wise|group|rank|blank|empty|missing|above|below|more than|less than|at least|at most|greater than|buyers|designs|overdue|late|delayed|shipped|unshipped|orders list|list orders|not shipped|shipments|dispatch|ready|this week|last week|next week|this month|last month|next month|between|month wise)\b|[<>]/;
const periodRange=(y,m)=>[iso(Date.UTC(y,m,1)),iso(Date.UTC(y,m+1,0))];
const aliases=[
  ['ready',/\bgoods ready date\b/],['actual',/\bactual shipped date\b/],['ex',/\bex[ -]?factory(?: date)?\b/],
  ['sewDate',/\bsew(?:ing)? actual date\b/],['pp',/\bpp meeting(?: date)?\b/],['shipment',/\b(?:planned )?shipment(?: date)?\b/]
];
export function localPlan(table,question,previous=null,now=Date.now()){
  const head=table.rows[0],c=columns(head),today=resolveDay('today',now);
  const year=+today.slice(0,4),month=+today.slice(5,7)-1;
  let q=clean(question).replace(/[?!]+$/,'').replace(/[- ]wise\b/g,' wise').replace(/ready[- ]to[- ](?:ship|dispatch)/g,'ready to ship');
  const follow=!!previous&&(/^(?:and |what about |how about |only |same |also |now |show (?:me )?(?:only |those|these)|by )/.test(q)||/^(?:ready to ship|shipped|open|overdue|packing|sewing|[a-z]+ wise)$/.test(q));
  const explicit=[...q.matchAll(datePattern)];
  const months=explicit.length?[]:[...q.matchAll(monthPattern)];
  const relative=q.match(/\b(last|this|next|previous) (week|month|year)\b/);
  const range=explicit.length===2&&/\b(from|between|to|through)\b/.test(q);
  const customMetric=head.findIndex(h=>clean(h).length>=3&&q.includes(clean(h))&&!keyOf(h)&&!dates(head).includes(head.indexOf(h)));
  if(!months.length&&!relative&&!follow&&!range&&!triggers.test(q)&&!/\b(?:by|per) (?:buyer|order|design)\b/.test(q)&&!(customMetric>=0&&operations.test(q)))return null;
  if(/\bas (?:of|on|at)\b/.test(q))return null;
  const p={operation:'list',column:null,group:null,filters:[],status:'all',sort:'none',limit:null,date:null,from:null,to:null};
  if(follow)Object.assign(p,previous,{filters:previous.filters.slice()});
  if(range){
    p.from=cellDay(explicit[0][0]);p.to=cellDay(explicit[1][0]);
    if(!p.from||!p.to)return null;
    q=q.replace(datePattern,' ');
  }else if(months.length===1){
    const [,m,y]=months[0];
    [p.from,p.to]=periodRange(Number(y||year),monthNames.findIndex(x=>x.startsWith(m.slice(0,3))));
    q=q.replace(monthPattern,' ');
  }else if(relative){
    const delta=relative[1]==='this'?0:relative[1]==='next'?1:-1;
    if(relative[2]==='month')[p.from,p.to]=periodRange(year,month+delta);
    if(relative[2]==='year'){p.from=(year+delta)+'-01-01';p.to=(year+delta)+'-12-31';}
    if(relative[2]==='week'){
      const base=Date.parse(today),start=base+(delta*7-(new Date(base).getUTCDay()+6)%7)*86400000;
      p.from=iso(start);p.to=iso(start+6*86400000);
    }
    q=q.replace(relative[0],' ');
  }else if(explicit.length===1){
    if(!/\b(?:ship|ready|dispatch|orders|overdue|shipped)\b/.test(q))return null;
    p.from=p.to=cellDay(explicit[0][0]);if(!p.from)return null;
    q=q.replace(datePattern,' ');
  }else if(months.length||explicit.length)return null;
  if(/\b(?:today|yesterday|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.test(q)){
    if(!/\b(?:ready|overdue|dispatch)\b/.test(q))return null;
    const day=q.match(/\b(?:today|yesterday|tomorrow|(?:last|next|previous) [a-z]+day)\b/);
    if(!day)return null;
    p.from=p.to=resolveDay(day[0],now);q=q.replace(day[0],' ');
  }
  if(/\b(?:ready (?:to|for) (?:ship|shipping|dispatch|shipment)|dispatch ready|ready orders?|ready|dispatchable)\b/.test(q)&&!/\bgoods ready date\b/.test(q)){
    p.status='ready';q=q.replace(/\b(?:ready (?:to|for) (?:ship|shipping|dispatch|shipment)|dispatch ready|dispatchable|ready)\b/,' ');
  }else if(/\b(overdue|delayed|late|past due)\b/.test(q))p.status='overdue';
  else if(/\b(partial|partially shipped)\b/.test(q))p.status='partial';
  else if(/\b(open|not shipped|unshipped|yet to ship|pending shipment|pending orders?)\b/.test(q))p.status='open';
  else if(/\b(?:fully shipped|shipped orders?|orders? shipped|already shipped)\b/.test(q))p.status='shipped';
  if(p.from||p.to){
    const named=aliases.find(([,re])=>re.test(q));
    if(named){p.date=c[named[0]];q=q.replace(named[1],' ');}
    else p.date=p.date??(c.shipment>=0?c.shipment:dates(head).length===1?dates(head)[0]:-1);
    if(p.date<0)return {error:'Select the requested date field in File rules or choose a date column in Analyze.'};
  }
  const rank=q.match(/\b(top|bottom|highest|lowest|largest|smallest)\s*(\d{1,3})?\b/);
  if(rank){p.sort=['lowest','smallest','bottom'].includes(rank[1])?'asc':'desc';p.limit=Number(rank[2]||1);q=q.replace(rank[0],' ');}
  const filterRE=/\b(buyer|design|order|po)\s*(?:no\.?\s+|number\s+|#\s*)?("[^"]+"|[a-z0-9./_-]*\d[a-z0-9./_-]*|[a-z]{2,12})\b/g;
  let invalid=false;
  q=q.replace(filterRE,(whole,type,value)=>{
    const col=c[type==='po'?'order':type];
    const id=value.replaceAll('"','');
    if(!/\d/.test(value)&&!value.startsWith('"')&&!(col>=0&&table.rows.some(r=>clean(r[col])===id)))return whole;
    if(col<0){invalid=true;return whole;}
    p.filters=p.filters.filter(f=>f.column!==col);p.filters.push({column:col,op:'eq',value:id});return ' ';
  });
  if(invalid)return {error:'The filter field is missing. Include it in File rules.'};
  const dimension=q.match(/\b(?:by|per|each|for every|for each|grouped by)\s+(buyer|order|design)s?\b|\b(buyer|order|design)(?:s)?\s+wise\b|\b(buyers|designs)\b/);
  const group=dimension?(dimension[1]||dimension[2]||dimension[3]).replace(/s$/,''):rank&&/\borders?\b/.test(q)?'order':null;
  if(group){p.group=c[group];if(p.group<0)return {error:'Include the '+group+' column in File rules.'};}
  let metric=null;
  const measures=[
    ['po',/\b(?:po|order) (?:qty|quantity|quantities|volume)\b/],
    ['sew',/\b(?:sew|sewing|stitched|stitching)\b/],['cut',/\b(?:cut|cutting)\b/],
    ['pack',/\b(?:packed|pack|packing)\b/],['check',/\b(?:checking|checked)\b/],['ship',/\b(?:ship|shipped|shipping) (?:qty|quantity|balance|bal)\b/]
  ];
  const named=measures.filter(([,re])=>re.test(q));
  if(named.length>1)return null;
  if(named.length){
    const keepBalance=follow&&keyOf(head[previous.column])?.endsWith('Bal')&&!/\b(?:qty|quantity|completed|actual)\b/.test(q);
    const key=named[0][0]+((keepBalance||/\b(?:balance|balances|bal|blance)\b/.test(q))&&named[0][0]!=='po'?'Bal':'');
    metric=head.findIndex(h=>keyOf(h)===key);
    if(metric<0)return {error:'The requested metric is missing. Check File rules.'};
    if(/\b(pending|remaining|shortfall)\b/.test(q)&&p.status==='all')return null;
  }else if(customMetric>=0&&q.includes(clean(head[customMetric]))){
    metric=customMetric;q=q.replace(clean(head[customMetric]),' ');
  }
  const comp=q.match(/(>=|<=|>|<|at least|at most|greater than|more than|above|below|less than|over|under)\s*(-?\d[\d,]*(?:\.\d+)?)/);
  if(comp&&metric!=null){
    const op=comp[1]==='at least'||comp[1]==='>='?'gte':comp[1]==='at most'||comp[1]==='<='?'lte':/^(?:>|more than|greater than|above|over)$/.test(comp[1])?'gt':'lt';
    p.filters.push({column:metric,op,value:Number(comp[2].replaceAll(',',''))});q=q.replace(comp[0],' ');
  }
  if(metric!=null&&/\b(?:blank|empty|missing)\b/.test(q))p.filters.push({column:metric,op:'blank',value:''});
  const op=q.match(/\b(average|avg|mean|median|minimum|min|maximum|max|distinct|unique|count|how many)\b/)?.[1];
  if(metric!==null){
    p.column=metric;
    p.operation=({avg:'average',mean:'average',minimum:'min',maximum:'max',unique:'distinct','how many':'count'})[op]||op||'sum';
    if(!group&&!rank)p.group=null;
  }else if(op==='distinct'||op==='unique'){
    p.operation='distinct';p.column=p.group??c.order;p.group=null;
  }else if(op&&!['count','how many'].includes(op))return null;
  else if(!follow||/\b(?:orders|list|how many|count)\b/.test(q)){
    p.operation='list';p.column=null;
    if(p.group===null&&c.order>=0)p.group=c.order;
  }
  if(p.status!=='all'&&p.group===null&&metric===null&&c.order>=0)p.group=c.order;
  if(/\b(?:blank|empty|missing)\b/.test(q)&&metric===null)return null;
  if(rank&&metric===null&&!/\b(?:count|how many|rows?)\b/.test(q))return null;
  if(/\brunning\b/.test(q)&&!table.running)return {error:'Apply the RUNNING filter in File rules before asking about running orders.'};
  if(/\bclosed\b/.test(q)&&table.running)return {error:'Only RUNNING rows are selected. Change Current Status in File rules to include closed orders.'};
  const leftover=q.replace(/\b(?:the|a|an|any|my|our|which|who|what|what about|about|are|is|will|when|give|me|please|tell|find|show|get|can|you|i|need|want|that|these|those|this|we|there|how|many|much|to|of|on|at|as|it|has|with|have|for|from|between|and|in|all|only|also|now|per|each|every|same|by|wise|grouped|group|breakdown|list|report|summary|details?|number|nos?|orders?|buyers?|designs?|po|month|monthly|year|date|due|scheduled|planned|running|qty|quantity|quantities|volume|total|sum|count|distinct|unique|average|avg|mean|median|minimum|min|maximum|max|balances?|blance|bal|sewing|sew|stitched|stitching|check|checking|checked|packing|pack|packed|cut|cutting|shipped|ship|shipping|shipments?|dispatch|open|partial|partially|unshipped|not shipped|yet to ship|fully|already|overdue|late|delayed|past|pending orders?|pending shipment|blank|empty|missing|rows?|data)\b/g,' ').replace(/[\s,.:]/g,'');
  if(leftover||!p.from&&!p.to&&p.status==='all'&&!group&&metric===null&&!p.filters.length&&p.column===null)return null;
  return validatePlan(p,head.length);
}
