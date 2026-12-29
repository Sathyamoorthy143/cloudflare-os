import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker,{findNotes} from '../src/worker.mjs';

class D1 {
  constructor(){this.raw=new DatabaseSync(':memory:');this.raw.exec('PRAGMA foreign_keys=ON');this.raw.exec(readFileSync(new URL('../migrations/0001_init.sql',import.meta.url),'utf8'));this.raw.exec(readFileSync(new URL('../migrations/0002_gadgets.sql',import.meta.url),'utf8'));this.raw.exec(readFileSync(new URL('../migrations/0003_workspace_plus.sql',import.meta.url),'utf8'));}
  prepare(sql){const raw=this.raw; const make=(args=[])=>({bind(...a){return make(a);},async first(){return raw.prepare(sql).get(...args)??null;},async all(){return {results:raw.prepare(sql).all(...args)};},async run(){return raw.prepare(sql).run(...args);}});return make();}
  async batch(stmts){this.raw.exec('BEGIN');try{const result=[];for(const x of stmts)result.push(await x.run());this.raw.exec('COMMIT');return result;}catch(e){this.raw.exec('ROLLBACK');throw e;}}
}
const TOKEN='abcdefghijklmnopqrstuvwxzy0123456789ABCDEFG';
const ORIGIN='https://orbit.test';
function fixture(limit='2'){
  const env={WORKSPACE_TOKEN:TOKEN,DAILY_AI_CALLS:limit,DB:new D1(),ASSETS:{fetch:()=>new Response('asset')},AI:{calls:[],async run(model,input){this.calls.push({model,input});return {choices:[{message:{content:'Mock answer'}}]};}}};
  let session='';
  async function req(path,method='GET',payload,opts={}){
    const headers={...opts.headers};
    if(session&&!opts.noCookie)headers.cookie=session;
    if(payload!==undefined)headers['content-type']='application/json';
    if(method!=='GET'&&opts.origin!==false)headers.origin=opts.origin??ORIGIN;
    const response=await worker.fetch(new Request(ORIGIN+path,{method,headers,body:payload===undefined?undefined:JSON.stringify(payload)}),env);
    const cookie=response.headers.get('set-cookie');if(cookie&&cookie.includes('Max-Age=28800'))session=cookie.split(';')[0];
    let data;try{data=await response.json();}catch{data=null;}
    return {status:response.status,data,cookie,response};
  }
  async function login(){const r=await req('/api/login','POST',{token:TOKEN});assert.equal(r.status,200);return r;}
  return {env,req,login,get cookie(){return session;}};
}
test('public assets, fail-closed setup and private API',async()=>{
  const f=fixture();assert.equal((await f.req('/')).status,200);
  assert.equal((await f.req('/api/state')).status,401);
  f.env.WORKSPACE_TOKEN='weak';assert.equal((await f.req('/api/login','POST',{token:'weak'})).status,503);
});
test('login verifies token, issues secure session, and rejects cross-origin writes',async()=>{
  const f=fixture();assert.equal((await f.req('/api/login','POST',{token:'wrong'})).status,401);
  const r=await f.login();assert.match(r.cookie,/HttpOnly/);assert.match(r.cookie,/Secure/);assert.match(r.cookie,/SameSite=Strict/);
  assert.equal((await f.req('/api/state')).status,200);
  assert.equal((await f.req('/api/notes','POST',{title:'T',body:'X'},{origin:'https://evil.test'})).status,403);
  assert.equal((await f.req('/api/notes','POST',{title:'T',body:'X'},{origin:false})).status,403);
  assert.equal((await f.req('/api/state','GET',undefined,{noCookie:true,headers:{cookie:f.cookie+'tamper'}})).status,401);
  f.env.WORKSPACE_TOKEN='bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';assert.equal((await f.req('/api/state')).status,401);
});
test('notes CRUD and task CRUD, validation and export',async()=>{
  const f=fixture();await f.login();
  assert.equal((await f.req('/api/notes','POST',{title:'',body:'X'})).status,400);
  assert.equal((await f.req('/api/notes','POST',{title:'T',body:'X'.repeat(4001)})).status,400);
  const n=(await f.req('/api/notes','POST',{title:'Factory',body:'Sewing dashboard'})).data.id;
  assert.equal((await f.req('/api/notes/'+n,'PATCH',{title:'Updated',body:'PPC report'})).status,200);
  const t=(await f.req('/api/tasks','POST',{title:'Finish report',due:'2026-12-30'})).data.id;
  assert.equal((await f.req('/api/tasks','POST',{title:'Bad',due:'2026-02-30'})).status,400);
  assert.equal((await f.req('/api/tasks/'+t,'PATCH',{done:true})).status,200);
  const state=(await f.req('/api/state')).data;assert.equal(state.notes[0].title,'Updated');assert.equal(state.tasks[0].done,1);
  assert.equal((await f.req('/api/export')).data.tasks[0].title,'Finish report');
  assert.equal((await f.req('/api/notes/'+n,'DELETE',{})).status,200);
  assert.equal((await f.req('/api/tasks/'+t,'DELETE',{})).status,200);
  assert.equal((await f.req('/api/state')).data.notes.length,0);
});
test('deterministic note matching favors title and ignores unrelated',()=>{
  const notes=[{title:'Sewing balance',body:'data'},{title:'Other',body:'sewing issue'},{title:'Random',body:'football'}];
  assert.deepEqual(findNotes(notes,'sewing').map(x=>x.title),['Sewing balance','Other']);
});
test('chat history, opt-in note context, model cap and atomic daily quota',async()=>{
  const f=fixture();await f.login();
  await f.req('/api/notes','POST',{title:'Sewing reference',body:'PPC baseline 1000'});
  const c=(await f.req('/api/chats','POST',{title:'Production'})).data.id;
  let r=await f.req('/api/chats/'+c+'/send','POST',{prompt:'Sewing report',useNotes:true});
  assert.equal(r.status,200);assert.equal(r.data.sources[0].title,'Sewing reference');assert.equal(r.data.usage.used,1);
  assert.equal(f.env.AI.calls[0].model,'@cf/zai-org/glm-4.7-flash');
  assert.equal(f.env.AI.calls[0].input.max_completion_tokens,512);
  assert.match(f.env.AI.calls[0].input.messages[0].content,/PPC baseline/);
  r=await f.req('/api/chats/'+c+'/send','POST',{prompt:'Sewing report',useNotes:false});
  assert.equal(r.status,200);assert.deepEqual(r.data.sources,[]);
  assert.doesNotMatch(f.env.AI.calls[1].input.messages[0].content,/PPC baseline/);
  assert.equal((await f.req('/api/chats/'+c)).data.messages.length,4);
  assert.equal((await f.req('/api/chats/'+c+'/send','POST',{prompt:'Third'})).status,429);
  assert.equal(f.env.AI.calls.length,2);
  assert.equal((await f.req('/api/chats/'+c,'DELETE',{})).status,200);
  assert.equal((await f.req('/api/export')).data.messages.length,0);
});
test('failed inference consumes attempted quota and saves no phantom message',async()=>{
  const f=fixture('1');await f.login();f.env.AI.run=async()=>{throw Error('rate limit')};
  const c=(await f.req('/api/chats','POST',{title:'test'})).data.id;
  assert.equal((await f.req('/api/chats/'+c+'/send','POST',{prompt:'test'})).status,503);
  assert.equal((await f.req('/api/chats/'+c)).data.messages.length,0);
  assert.equal((await f.req('/api/chats/'+c+'/send','POST',{prompt:'retry'})).status,429);
});
test('parallel reservations never exceed the cap',async()=>{
  const f=fixture('1');await f.login();const c=(await f.req('/api/chats','POST',{title:'parallel'})).data.id;
  const rs=await Promise.all([f.req('/api/chats/'+c+'/send','POST',{prompt:'1'}),f.req('/api/chats/'+c+'/send','POST',{prompt:'2'})]);
  assert.deepEqual(rs.map(r=>r.status).sort(),[200,429]);assert.equal(f.env.AI.calls.length,1);
});
test('logout clears session cookie and rejects oversized payload',async()=>{
  const f=fixture();await f.login();
  assert.equal((await f.req('/api/notes','POST',{title:'T',body:'x'.repeat(23000)})).status,413);
  const r=await f.req('/api/logout','POST',{});assert.match(r.cookie,/Max-Age=0/);
});

test('all safe gadget types persist, update, export and delete', async()=>{
  const f=fixture();await f.login();
  const samples=[
    {kind:'table',data:{columns:['Product','Qty'],rows:[['A','123']]}},
    {kind:'checklist',data:{items:[{label:'Review',done:false}]}},
    {kind:'mindmap',data:{center:'Main',branches:[{label:'Branch',children:['Detail']}]}},
    {kind:'kpi',data:{metrics:[{label:'Output',actual:90,target:100,unit:'pcs'}]}},
    {kind:'document',data:{body:'Draft <script>never executes</script>'}}
  ];
  for(const s of samples){
    const r=await f.req('/api/gadgets','POST',{title:'Test '+s.kind,...s});
    assert.equal(r.status,201);
    const k=r.data.id, g=(await f.req('/api/gadgets/'+k)).data;
    assert.equal(g.kind,s.kind);assert.deepEqual(g.data,s.data);
    assert.equal((await f.req('/api/gadgets/'+k,'PATCH',{title:'Edited '+s.kind,data:s.data})).status,200);
  }
  let state=(await f.req('/api/state')).data;assert.equal(state.gadgets.length,5);
  const exp=(await f.req('/api/export')).data;assert.equal(exp.gadgets.length,5);assert.equal(exp.version,2);
  assert.equal((await f.req('/api/gadgets/'+state.gadgets[0].id,'DELETE',{})).status,200);
  state=(await f.req('/api/state')).data;assert.equal(state.gadgets.length,4);
});
test('gadget schema rejects arbitrary code types and malformed structures',async()=>{
  const f=fixture();await f.login();
  assert.equal((await f.req('/api/gadgets','POST',{kind:'script',title:'Bad',data:{code:'fetch()'}})).status,400);
  assert.equal((await f.req('/api/gadgets','POST',{kind:'table',title:'Bad',data:{columns:['A','B'],rows:[['one']]}})).status,400);
  assert.equal((await f.req('/api/gadgets','POST',{kind:'kpi',title:'Bad',data:{metrics:[{label:'A',target:-1,actual:3}]}})).status,400);
  assert.equal((await f.req('/api/gadgets','POST',{kind:'document',title:'Bad',data:{body:'x'.repeat(7001)}})).status,400);
  const r=await f.req('/api/gadgets','POST',{kind:'document',title:'Text',data:{body:'safe',code:'not persisted'}});
  assert.equal(r.status,201);assert.deepEqual((await f.req('/api/gadgets/'+r.data.id)).data.data,{body:'safe'});
});
test('manual gadgets use zero AI attempts; AI gadget uses shared quota and strict JSON',async()=>{
  const f=fixture('1');await f.login();
  await f.req('/api/gadgets','POST',{kind:'document',title:'Manual',data:{body:'Hi'}});
  assert.equal((await f.req('/api/session')).data.usage.used,0);
  f.env.AI.run=async function(model,input){this.calls.push({model,input});return {choices:[{message:{content:JSON.stringify({center:'Plan',branches:[{label:'Next',children:['Action']}],code:'ignored'})}}]};};
  const r=await f.req('/api/gadgets/generate','POST',{kind:'mindmap',title:'Plan',prompt:'Plan tasks'});
  assert.equal(r.status,201);assert.equal(r.data.usage.used,1);
  assert.equal(f.env.AI.calls[0].input.max_completion_tokens,768);
  assert.deepEqual((await f.req('/api/gadgets/'+r.data.id)).data.data,{center:'Plan',branches:[{label:'Next',children:['Action']}]});
  const c=(await f.req('/api/chats','POST',{title:'Other'})).data.id;
  assert.equal((await f.req('/api/chats/'+c+'/send','POST',{prompt:'No more calls'})).status,429);
});
test('invalid AI gadget output consumes a quota attempt without creating a gadget',async()=>{
  const f=fixture('1');await f.login();f.env.AI.run=async()=>({response:'<script>alert(1)</script>'});
  assert.equal((await f.req('/api/gadgets/generate','POST',{kind:'document',title:'Unsafe',prompt:'Test'})).status,422);
  assert.equal((await f.req('/api/state')).data.gadgets.length,0);
  assert.equal((await f.req('/api/session')).data.usage.used,1);
});

test('document lifecycle, retrieval, protected routes and model allowlist',async()=>{
  const f=fixture('3');assert.equal((await f.req('/api/plus')).status,401);await f.login();
  const d=(await f.req('/api/documents','POST',{title:'Factory SOP',kind:'pdf'})).data.id;
  assert.equal((await f.req('/api/documents/'+d+'/chunks','POST',{start:1,chunks:['oops']})).status,409);
  assert.equal((await f.req('/api/documents/'+d+'/chunks','POST',{start:0,chunks:['Cutting baseline 500 units.','Packing quality and shipment.']})).status,200);
  assert.equal((await f.req('/api/documents/search','POST',{q:'cutting'})).data.results.length,0);
  assert.equal((await f.req('/api/documents/'+d+'/finish','POST',{})).status,200);
  assert.equal((await f.req('/api/documents/'+d+'/chunks','POST',{start:2,chunks:['tamper']})).status,409);
  assert.equal((await f.req('/api/documents/search','POST',{q:'cutting'})).data.results[0].title,'Factory SOP');
  const c=(await f.req('/api/chats','POST',{title:'Retrieval'})).data.id;
  assert.equal((await f.req('/api/chats/'+c+'/send','POST',{prompt:'Cutting?',model:'paid-provider'})).status,400);
  const r=await f.req('/api/chats/'+c+'/send','POST',{prompt:'Cutting?',useDocuments:true,model:'@cf/google/gemma-4-26b-a4b-it'});
  assert.equal(r.status,200);assert.equal(r.data.sources[0].kind,'document');assert.match(f.env.AI.calls[0].input.messages[0].content,/500 units/);
  assert.equal(f.env.AI.calls[0].model,'@cf/google/gemma-4-26b-a4b-it');
  assert.equal((await f.req('/api/documents/'+d,'DELETE',{})).status,200);
  assert.equal((await f.req('/api/documents/search','POST',{q:'cutting'})).data.results.length,0);
});

test('automation counts, daily idempotence and Telegram opt-in',async()=>{
  const f=fixture();await f.login();await f.req('/api/tasks','POST',{title:'Due test',due:'2020-01-01'});
  assert.equal((await f.req('/api/automation','PATCH',{enabled:true,telegram:true})).status,409);
  const r=await f.req('/api/automation/run','POST',{});assert.equal(r.data.status,'recorded');assert.equal(r.data.due_count,1);
  assert.equal((await f.req('/api/automation/run','POST',{})).data.status,'already recorded');
  assert.equal((await f.req('/api/plus')).data.automation.runs.length,1);
  await f.req('/api/automation','PATCH',{enabled:false,telegram:false});assert.equal((await f.req('/api/automation/run','POST',{})).data.status,'disabled');
});

test('restore merge skips existing IDs, validates payload and does not reset usage',async()=>{
  const f=fixture();await f.login();const id=crypto.randomUUID();
  assert.equal((await f.req('/api/restore/item','POST',{table:'notes',record:{id,title:'Restored note',body:'test'}})).status,200);
  assert.equal((await f.req('/api/restore/item','POST',{table:'notes',record:{id,title:'Overwrite',body:'bad'}})).data.skipped,true);
  assert.equal((await f.req('/api/state')).data.notes[0].title,'Restored note');
  assert.equal((await f.req('/api/restore/item','POST',{table:'ai_usage',record:{id}})).status,400);
});

test('MCP requires separate bearer, rejects foreign Origin, offers read-only tools',async()=>{
  const f=fixture();const payload={jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}};
  assert.equal((await f.req('/mcp','POST',payload,{origin:false})).status,503);
  f.env.MCP_TOKEN='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopq';
  assert.equal((await f.req('/mcp','POST',payload,{origin:false})).status,401);
  const opts={origin:false,headers:{authorization:'Bearer '+f.env.MCP_TOKEN}};
  assert.equal((await f.req('/mcp','POST',payload,opts)).data.result.serverInfo.name,'orbit-workspace');
  assert.equal((await f.req('/mcp','POST',payload,{...opts,origin:'https://evil.test'})).status,403);
  const tools=(await f.req('/mcp','POST',{jsonrpc:'2.0',id:2,method:'tools/list'},opts)).data.result.tools;
  assert.ok(tools.every(t=>t.annotations.readOnlyHint));
  assert.equal((await f.req('/mcp','POST',{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'delete_tasks'}},opts)).data.error.code,-32602);
});

test('MCP owner keys require reauthentication, enforce scopes and support revocation',async()=>{
  const f=fixture();
  const issue=(action='rotate',token=TOKEN)=>f.req('/api/plus','POST',{action,token});
  assert.equal((await issue()).status,401);
  await f.login();
  assert.equal((await issue('rotate','bad')).status,403);
  const key=(await issue()).data.key;
  assert.match(key,/^orbit_rw_[a-f0-9]{64}$/);
  assert.equal((await f.req('/api/plus')).data.automation.mcpWrite,true);
  assert.notEqual(f.env.DB.raw.prepare('SELECT digest FROM orbit_mcp_key').get().digest,key);
  const call=async(name,args={},auth=key)=>(await f.req('/mcp','POST',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},{origin:false,noCookie:true,headers:{authorization:'Bearer '+auth}}));
  const value=async(...args)=>JSON.parse((await call(...args)).data.result.content[0].text);
  f.env.MCP_TOKEN='x'.repeat(43);
  assert.equal((await call('create_task',{title:'Forbidden'},f.env.MCP_TOKEN)).data.error.code,-32602);
  assert.equal((await call('create_task',{title:'Bad',due:'2026-02-30'})).data.error.code,-32602);
  assert.equal((await call('create_note',{title:'Extra',body:'',admin:true})).data.error.code,-32602);
  const task=await value('create_task',{title:'Publish',due:'2026-12-31'});
  assert.equal((await value('list_tasks'))[0].id,task.id);
  await value('set_task_done',{id:task.id,done:true});
  assert.equal((await value('all_tasks'))[0].done,1);
  assert.equal((await value('list_tasks')).length,0);
  await value('set_task_done',{id:task.id,done:false});
  const note=await value('create_note',{title:'Plan',body:'Initial'});
  const edit={...note,title:'Plan',body:'Revised'};
  await value('update_note',edit);
  assert.equal((await call('update_note',edit)).data.result.isError,true);
  assert.equal((await value('get_note',{id:note.id})).body,'Revised');
  const next=(await issue()).data.key;
  assert.equal((await call('list_tasks')).status,401);
  assert.equal((await call('list_tasks',{},next)).status,200);
  await issue('revoke');
  assert.equal((await call('list_tasks',{},next)).status,401);
});

test('Colab codes authorize only the last question, expire and allow one reply',async()=>{
  const f=fixture();await f.login();
  const id=(await f.req('/api/chats','POST',{title:'Notebook'})).data.id;
  const ask=extra=>f.req('/api/chats/'+id+'/send','POST',{prompt:'Plan 100 actual 80',model:'colab',...extra});
  const call=(key,action='read',answer='20 short',origin=false)=>f.req('/api/notebook','POST',{action,answer},{origin,noCookie:true,headers:{authorization:'Bearer '+key}});
  assert.equal((await ask({useNotes:true})).status,400);
  const old=(await ask()).data.code;
  const key=(await ask()).data.code;
  assert.equal((await call(old)).status,409);
  assert.equal((await call(key+'x')).status,401);
  assert.equal((await call(key,'read','','https://other.example')).status,403);
  assert.deepEqual((await call(key)).data,{prompt:'Plan 100 actual 80'});
  assert.equal((await call(key,'reply','')).status,400);
  const real=Date.now;
  try{Date.now=()=>real()+1210000;assert.equal((await call(key)).status,401);}finally{Date.now=real;}
  assert.equal((await call(key,'reply')).status,200);
  assert.equal((await call(key,'reply')).status,409);
  assert.equal((await call(key)).status,409);
  assert.equal((await f.req('/api/chats/'+id)).data.messages.at(-1).content,'[Colab] 20 short');
  assert.equal(f.env.AI.calls.length,0);
});

test('paired Colab API isolates key scopes, sends one job and revokes cleanly',async()=>{
  const f=fixture(),client='orb_sk_'+'a'.repeat(43),nb='orb_nb_'+'b'.repeat(43);
  const sha=async s=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('hex');
  const pair=[await sha(client),await sha(nb),2].join('.');
  const api=(path,key,payload)=>f.req('/api/v1/'+path,payload?'POST':'GET',payload,{noCookie:true,origin:false,headers:{authorization:'Bearer '+key}});
  const read=()=>api('notebook',nb,{action:'read'});
  assert.equal((await f.req('/api/studio','POST',{action:'pair',pair})).status,401);
  await f.login();
  assert.equal((await f.req('/api/studio','POST',{action:'pair',pair})).status,200);
  const model=(await api('models',client)).data.data[0].id;
  assert.equal(model,'qwen3:1.7b');
  assert.equal((await api('models',nb)).status,401);
  assert.equal((await api('notebook',client,{action:'read'})).status,401);
  const prompt={model,messages:[{role:'user',content:'1000 - 820?'}]};
  assert.equal((await api('chat/completions',client,{...prompt,stream:true})).status,400);
  const waiting=api('chat/completions',client,prompt);
  let job;
  for(let i=0;i<50&&!job;i++){await new Promise(r=>setTimeout(r,20));job=(await read()).data.job;}
  assert.ok(job);
  assert.equal((await api('chat/completions',client,prompt)).status,409);
  const reply=()=>api('notebook',nb,{action:'answer',job,content:'180'});
  assert.equal((await reply()).status,200);
  assert.equal((await reply()).status,409);
  assert.equal((await waiting).data.choices[0].message.content,'180');
  assert.equal((await read()).data.job,null);
  assert.equal(f.env.DB.raw.prepare('SELECT request,answer FROM orbit_studio').get().answer,null);
  assert.equal(f.env.AI.calls.length,0);
  await f.req('/api/studio','POST',{action:'revoke'});
  assert.equal((await api('models',client)).status,401);
});

test('grounded chat restricts document, matches exact identifiers and omits history or unrelated rows',async()=>{
  const f=fixture('3');await f.login();
  async function add(title,value){
    const id=(await f.req('/api/documents','POST',{title,kind:'xlsx'})).data.id;
    await f.req('/api/documents/'+id+'/chunks','POST',{start:0,chunks:['Sheet: Orders\nBuyer | Order | Sewing\n[Row 12] 39 | 12019 | '+value+'\n[Row 13] 55 | 120190 | other']});
    await f.req('/api/documents/'+id+'/finish','POST',{});return id;
  }
  const doc=await add('New','verified');await add('Old','stale');
  const chat=(await f.req('/api/chats','POST',{title:'Checks'})).data.id;
  const send=(prompt,documentId=doc)=>f.req('/api/chats/'+chat+'/send','POST',{prompt,documentId,useDocuments:true});
  assert.equal((await send('test','bad-id')).status,400);
  assert.match((await send('Order 39')).data.response,/No matching/);
  assert.match((await send('Order 1201')).data.response,/No matching/);
  assert.match((await send('Order 12019 buyer 55')).data.response,/No matching/);
  assert.equal(f.env.AI.calls.length,0);
  const reply=await send('What is the sewing for order 12019 buyer 39?');
  assert.equal(reply.data.sources.length,1);assert.equal(reply.data.sources[0].id,doc);
  const messages=f.env.AI.calls[0].input.messages;
  assert.equal(messages.length,2);assert.match(messages[0].content,/verified/);
  assert.doesNotMatch(messages[0].content,/stale|120190/);
});

test('RAG uses one authenticated document and only returns verified source text',async()=>{
  const f=fixture('2');
  assert.equal((await f.req('/api/rag/sources')).status,401);
  assert.equal((await f.req('/api/rag/quote','POST',{})).status,401);
  await f.login();
  const add=async text=>{
    const id=(await f.req('/api/documents','POST',{title:'Delivery',kind:'text'})).data.id;
    await f.req('/api/documents/'+id+'/chunks','POST',{start:0,chunks:[text]});
    await f.req('/api/documents/'+id+'/finish','POST',{});return id;
  };
  const id=await add('Packing ends Friday. Sewing ends Tuesday.');
  await add('Packing ends Sunday. Hidden unrelated text.');
  const sources=(await f.req('/api/rag/sources')).data;
  assert.equal(sources.documents.length,2);assert.equal(sources.notes,undefined);
  const ask=async question=>(await f.req('/api/rag/quote','POST',{id,question})).data;
  assert.deepEqual((await ask('Packing Sunday')).evidence,[]);
  assert.equal(f.env.AI.calls.length,0);
  f.env.AI.run=async(_,args)=>{assert.doesNotMatch(JSON.stringify(args),/Sunday/);return {response:'1'};};
  const answer=await ask('Packing');
  assert.equal(answer.mode,'ranked');assert.equal(answer.evidence[0].text,'Packing ends Friday.');
  f.env.AI.run=async()=>({response:'Invented answer'});
  const fallback=await ask('Sewing');
  assert.equal(fallback.mode,'extract');assert.equal(fallback.evidence[0].text,'Sewing ends Tuesday.');
  assert.equal((await ask('Packing')).usage.used,2);
  assert.equal((await f.req('/api/state')).data.chats.length,0);
});

test('AI spreadsheet interpretation accepts headings and question only, validates plans and honors the shared quota',async()=>{
  const f=fixture('2'),plan={operation:'sum',column:1,group:0};
  const ask=more=>f.req('/api/rag/plan','POST',{headings:['Buyer','Order Quantity'],question:'Volumes split by buyer',...more});
  assert.equal((await ask()).status,401);
  await f.login();
  assert.equal((await ask({rows:[['private']]})).status,400);
  assert.equal((await ask({headings:['  ']})).status,400);
  assert.equal(f.env.AI.calls.length,0);
  f.env.AI.run=async function(model,input){this.calls.push({input});return {response:JSON.stringify(plan)};};
  const ok=await ask();
  assert.equal(ok.status,200);assert.equal(ok.data.plan.column,1);
  assert.equal(ok.data.usage.used,1);assert.equal(f.env.AI.calls[0].input.store,false);
  assert.deepEqual(Object.keys(JSON.parse(f.env.AI.calls[0].input.messages[1].content)).sort(),['headings','question','todayIST']);
  f.env.AI.run=async()=>({response:'{"operation":"sum","column":0,"code":"alert(1)"}'});
  assert.equal((await ask()).data.plan,null);
  assert.equal((await ask()).status,429);
  assert.deepEqual((await f.req('/api/state')).data.chats,[]);
});

test('planner edits preserve task state, report/backup scopes are separate, and keys are revocable',async()=>{
  const f=fixture();await f.login();
  const t=(await f.req('/api/tasks','POST',{title:'Original',due:'2026-12-30'})).data.id;
  assert.equal((await f.req('/api/tasks/'+t,'PATCH',{title:'Review report',due:'2026-12-31'})).status,200);
  assert.equal((await f.req('/api/tasks/'+t,'PATCH',{due:'2026-02-30'})).status,400);
  assert.equal((await f.req('/api/state')).data.tasks[0].title,'Review report');
  await f.req('/api/notes','POST',{title:'Private note',body:'Keep in backup'});
  assert.equal((await f.req('/api/productivity/report','GET',undefined,{noCookie:true})).status,401);
  assert.deepEqual((await f.req('/api/productivity')).data.keys,[]);
  const issue=async(kind,scope)=>(await f.req('/api/productivity','POST',{kind,scope,action:'rotate',token:TOKEN})).data.key;
  const get=(kind,key)=>f.req('/api/productivity/'+kind,'GET',undefined,{noCookie:true,headers:{Authorization:'Bearer '+key}});
  const counts=await issue('report','counts');
  const r=await get('report',counts);assert.equal(r.status,200);assert.equal(r.data.counts.open,1);assert.equal(r.data.groups,undefined);
  assert.equal((await get('backup',counts)).status,401);
  const report=await issue('report','tasks');
  assert.equal((await get('report',counts)).status,401);
  const detailed=await get('report',report);
  assert.equal(Object.values(detailed.data.groups).flat()[0].title,'Review report');
  assert.doesNotMatch(JSON.stringify(detailed.data),/Private note|Keep in backup/);
  const backup=await issue('backup','tasks-notes');
  const saved=await get('backup',backup);assert.equal(saved.status,200);assert.equal(saved.data.notes[0].body,'Keep in backup');assert.equal(saved.data.tasks[0].due,'2026-12-31');assert.deepEqual(saved.data.documents,[]);
  assert.equal((await get('report',backup)).status,401);
  const workspace=await issue('backup','workspace');const full=await get('backup',workspace);assert.equal(full.status,200);assert.equal(full.data.version,3);assert.doesNotMatch(JSON.stringify(full.data),/orbit_report_|orbit_backup_|WORKSPACE_TOKEN/);
  const status=await f.req('/api/productivity');assert.equal(status.data.keys.length,2);assert.doesNotMatch(JSON.stringify(status.data),/digest|orbit_report_|orbit_backup_/);
  assert.equal((await f.req('/api/productivity','POST',{kind:'backup',action:'revoke',token:'wrong'})).status,403);
  await f.req('/api/productivity','POST',{kind:'backup',action:'revoke',token:TOKEN});assert.equal((await get('backup',workspace)).status,401);
});
