// Compare calendar dates independently. Never infer a historical balance from a due date.
import {answerTable} from './file-chat.js';
const DAY=86400000;
const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const weekdays='sun mon tue wed thu fri sat'.split(' ');
const iso=ms=>new Date(ms).toISOString().slice(0,10);
const display=key=>new Intl.DateTimeFormat('en-IN',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date(key+'T00:00:00Z'));
const calendar=/\b(?:today|yesterday|tomorrow|(?:last|previous|next)\s+(?:sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})|\d{1,2}(?:st|nd|rd|th)?[ -](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ -]\d{4})\b/i;
const fields=[
  ['Ex Factory',/^ex factory(?: date)?$/i,/\bex[ -]?factory(?: date)?\b/i],
  ['Shipment',/^ship(?:ment|ping)(?: date)?$/i,/\b(?:shipment|shipping date)(?: date)?\b/i],
  ['Sew Actual Date',/^(?:sew|sewing) actual date$/i,/\bsew(?:ing)? actual date\b/i],
  ['PP Meeting Date',/^p\s*p meeting date$/i,/\bp\s*p meeting(?: date)?\b/i]
];
function checked(y,m,d){
  const year=Number(y)+(String(y).length===2?2000:0);
  if(year<1900||year>9999)return null;
  const dt=new Date(Date.UTC(year,Number(m)-1,Number(d)));
  return dt.getUTCFullYear()===year&&dt.getUTCMonth()+1===+m&&dt.getUTCDate()===+d?iso(dt):null;
}
export function cellDay(value){
  const s=String(value??'').trim().toLowerCase().replace(/(?:t|\s)\d\d?:\d\d.*$/,'');
  let m;
  if((m=s.match(/^(\d{4})[-/.](\d\d?)[-/.](\d\d?)$/)))return checked(m[1],m[2],m[3]);
  if((m=s.match(/^(\d\d?)[-/.](\d\d?)[-/.](\d{4}|\d{2})$/)))return checked(m[3],m[2],m[1]);
  if((m=s.match(/^(\d\d?)(?:st|nd|rd|th)?[ -]([a-z]+)[ -](\d{4}|\d{2})$/)))return checked(m[3],months.indexOf(m[2].slice(0,3))+1,m[1]);
  if(/^\d{5}(?:\.\d+)?$/.test(s))return iso((Math.floor(Number(s))-25569)*DAY);
  return null;
}
export function resolveDay(phrase,now=Date.now()){
  // Asia/Kolkata uses UTC+05:30. Work from local midnight and do all day arithmetic in UTC.
  const midnight=Math.floor((Number(now)+330*60000)/DAY)*DAY;
  const q=phrase.toLowerCase().trim();
  if(q==='today')return iso(midnight);
  if(q==='yesterday')return iso(midnight-DAY);
  if(q==='tomorrow')return iso(midnight+DAY);
  const match=q.match(/^(last|previous|next)\s+([a-z]{3})/);
  if(!match)return cellDay(q);
  const target=weekdays.indexOf(match[2]);
  if(target<0)return null;
  const sign=match[1]==='next'?1:-1;
  const days=((target-new Date(midnight).getUTCDay())*sign+7)%7||7;
  return iso(midnight+sign*days*DAY);
}
function parts(input){
  let q=input.trim().replace(/[?!.]+$/,'').replace(/\s+/g,' ');
  const when=q.match(calendar)?.[0];
  if(when)q=q.replace(calendar,' ');
  const chosen=[];
  for(const [name,,re] of fields){
    if(re.test(q)){
      // Keep shipment as a metric when the user asks for a shipment balance or quantity.
      if(name==='Shipment'&&/\bshipment (balance|qty|quantity|pending)\b/i.test(q))continue;
      q=q.replace(re,' ');chosen.push(name);
    }
  }
  q=q.replace(/\s+/g,' ').trim().replace(/(?:\b(?:of|on|for|by|in|with|and|the|using|based|date|as|per|from)\b[\s,]*)+$/i,'').trim();
  return {q,when,chosen};
}
export function dateAnswer(table,input,prev,tableQuestion,now){
  const cur=parts(input),prior=parts(prev);
  const follow=/^(?:and|also|what about|how about|what is their|for the same)\b/i.test(input.trim())||/^(?:cutting|sewing|checking|packing|shipping|pending|balance|quantity)[?!]?$/i.test(input.trim());
  const when=cur.when||(follow&&prior.when);
  if(!when)return null;
  const error=message=>({indices:[],message,query:''});
  const day=resolveDay(when,now);
  if(!day)return error('Invalid date. Try a calendar date such as 27/12/2026.');
  if(/\b(?:as of|as on|as at|stood on|at the end of)\b/i.test(input))return error('A balance as of '+display(day)+' requires a snapshot from that day. The date columns only filter the balances saved in this file.');
  if(calendar.test(cur.q)||/\b(?:before|after|between|until|since|through|up to|by last|by next)\b/i.test(input))return error('Please specify one day, for example “Sewing balance on 27/12/2026”.');
  const previous=prior.when?prior.q:prev;
  const base=/^(?:what about|how about|and|also)?$/i.test(cur.q)&&previous?previous:tableQuestion(cur.q,previous);
  if(!base||!/(\b(?:balance|balances|bal|qty|quantity|quantities|pending|remaining|less|blance|count|how many|summary|details?|orders?|buyer|design|po|cutting|sewing|packing|checking|shipped)\b)/i.test(base))return error('Name the quantity to check, for example “Sewing balance last Sunday”.');
  const chosen=cur.chosen.length?cur.chosen:follow?prior.chosen:[];
  const query=[base,...chosen,day].join(' ');
  const found=answerTable(table,base);
  if(!found.indices.length)return error(display(day)+' · IST\n'+found.message);
  const groups=[];
  for(const [label,pattern] of fields){
    if(chosen.length&&!chosen.includes(label))continue;
    const matches=table.rows[0].flatMap((h,i)=>pattern.test(String(h).trim().replace(/[._\s-]+/g,' '))?[i]:[]);
    const column=matches[0],indices=[];
    const group={label,column,indices,invalid:0};
    groups.push(group);
    if(!matches.length){group.answer='Column missing';continue;}
    if(matches.length>1){group.answer='Duplicate date columns. Keep one in File rules.';continue;}
    for(const index of found.indices){
      const value=table.rows[index][column],date=cellDay(value);
      if(date===day)indices.push(index);
      else if(!date&&String(value??'').trim())group.invalid++;
    }
    if(!indices.length){group.answer='No matching rows';continue;}
    const subset={...table,rows:[table.rows[0],...indices.map(i=>table.rows[i])]};
    const result=answerTable(subset,base);
    group.answer=result.message;
  }
  const title=display(day)+' · IST';
  const message=[title,...groups.map(g=>g.label+' · '+g.answer)].join('\n');
  return {title,day,groups,base,query,message,indices:[...new Set(groups.flatMap(g=>g.indices))]};
}
