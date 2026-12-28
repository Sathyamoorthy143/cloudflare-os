// Shared by the Worker and the private local reader. Quotes always come from the source.
import {dateAnswer} from './date-chat.js';
import {answerTable,keyOf} from './file-chat.js';
export const missing='Information not found in the uploaded documents.';
export const groupPattern=/ · ([a-f0-9]{12})(R?) · (\d+) of (\d+)$/;
export function groupFiles(files){
  const groups=new Map();
  for(const file of files.filter(d=>d.ready)){
    const group=file.title.match(groupPattern);
    const key=group?.[1]||file.id;
    if(!groups.has(key))groups.set(key,{name:file.title.replace(groupPattern,''),running:!!group?.[2],count:group?Number(group[4]):1,parts:[]});
    groups.get(key).parts.push({...file,number:group?Number(group[3]):1});
  }
  return [...groups.values()].map(g=>{
    g.parts.sort((a,b)=>a.number-b.number);
    g.complete=g.parts.length===g.count&&g.parts.every((p,i)=>p.number===i+1);
    return g;
  });
}
const noise=new Set('a an the and this that my our is are to in what when how why do does which can you tell me show list about from on for of by give where who please file document say says find with much many i need according should has have it did was will be'.split(' '));
const tokens=s=>s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)||[];
const keywords=q=>[...new Set(tokens(q).filter(t=>!noise.has(t)))];
export function passages(chunks,q){
  const keys=keywords(q);
  if(!keys.length||keys.length>24)return [];
  const found=[];
  for(let i=0;i<chunks.length;i++){
    const text=chunks[i];
    for(const part of text.split(/\n+|(?<=[.!?])\s+/u)){
      const line=part.trim();
      if(!line)continue;
      const words=new Set(tokens(line));
      if(!keys.every(k=>words.has(k)))continue;
      if(found.some(h=>h.text===line))continue;
      found.push({text:line,number:i+1,score:(line.toLowerCase().includes(keys.join(' '))?10:0)+keys.length/Math.max(1,words.size)});
      if(found.length>12)found.sort((a,b)=>b.score-a.score).length=6;
    }
  }
  return found.sort((a,b)=>b.score-a.score).slice(0,5);
}
export function textQuestion(input,previous=''){
  const follow=input.match(/^(?:what about|how about|and|also)\s+(.+)/i);
  if(!follow)return input;
  const subject=keywords(previous).filter(k=>/\d/.test(k));
  return follow[1]+(subject.length&&!/\d/.test(follow[1])?' '+subject.join(' '):'');
}
const subjectPattern=/\b(buyer|design|order|po)\b\s*(?:(?:number|no\.?|id)\s+)?[#:=]?\s*("[^"]+"|[\p{L}\p{M}\p{N}_./-]+)/giu;
function subjects(q){
  const list=[];
  for(const [,label,id] of q.matchAll(subjectPattern)){
    if(/^(?:qty|quantity|balance|for|details|summary|and|is|count|no)$/i.test(id))continue;
    list.push(label+' '+id);
  }
  if(!list.length){
    const id=q.match(/(?:^|\bfor\s+)(\d{4,})\s*$/i);
    if(id)list.push('order '+id[1]);
  }
  return list;
}
const stage=/\b(cut(?:ting)?|sew(?:ing)?|stitched|check(?:ing|ed)?|pack(?:ing|ed)?|pak|ship(?:ping|ped|ment)?)\b/i;
const measure=/\b(balances?|bal|pending|remaining|less|qty|quantity|dates?)\b/i;
export function tableQuestion(input,prev=''){
  const q=input.trim().replace(/[?!]+$/,'');
  const stripped=q.replace(/^(?:and|what about|how about|also|what is their|for the same (?:buyer|order))\s+/i,'');
  if(!prev||/\b(?:all buyers|all orders|overall|everyone)\b/i.test(q))return stripped.replace(/\b(?:all buyers|overall|everyone)\b/ig,'all');
  if(q===stripped&&!/^(?:cutting|sewing|packing|checking|shipping|pending|balance|quantity|how many orders)$/i.test(q))return q;
  const parts=[stripped];
  if(!stage.test(stripped)&&!/\b(po qty|po quantity|count|how many|summary|dates?)\b/i.test(stripped))parts.push(prev.match(stage)?.[0]);
  if(!measure.test(stripped)&&!/\b(count|how many|summary)\b/i.test(stripped))parts.push(prev.match(measure)?.[0]);
  if(!subjects(stripped).length)parts.push(...subjects(prev));
  return parts.filter(Boolean).join(' ');
}
export function groundedTable(table,input,prev='',now=Date.now()){
  const dated=dateAnswer(table,input,prev,tableQuestion,now);
  if(dated)return dated;
  const query=tableQuestion(input,prev);
  const head=table.rows[0],known=head.some(keyOf);
  const result=answerTable(table,query);
  if(known&&result.indices.length&&keywords(query).length){
    if(/^(?:no numeric values|no valid pairs)/.test(result.message.split(' · ')[1]||''))return {message:missing,indices:[],query};
    return {...result,query};
  }
  // Non-production sheets support a literal, same-row lookup. Never compute from a subset of hits.
  const keys=keywords(query);
  if(keys.length&&!/\b(?:total|sum|average|count|how many|pending|balance|order|buyer|design|po)\b/i.test(query)){
    const indices=[];
    for(let i=1;i<table.rows.length;i++){
      const rowWords=new Set(tokens(table.rows[i].join(' ')));
      if(keys.every(k=>rowWords.has(k)))indices.push(i);
    }
    if(indices.length){
      const first=table.rows[indices[0]];
      return {message:indices.length+' matching row'+(indices.length===1?'':'s')+'\n'+head.slice(0,6).map((h,i)=>h+' · '+(first[i]||'—')).join('\n'),indices,query};
    }
  }
  return {message:missing,indices:[],query};
}
