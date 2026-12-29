// Separate, revocable capabilities for read-only scheduled reports and backups.
// The login token, MCP keys, notebook pairing, and integration secrets never leave D1.
const all=async(db,s,...a)=>(await db.prepare(s).bind(...a).all()).results;
const one=(db,s,...a)=>db.prepare(s).bind(...a).first();
const run=(db,s,...a)=>db.prepare(s).bind(...a).run();
const now=()=>new Date().toISOString();
export const indiaDay=()=>new Date(Date.now()+330*60000).toISOString().slice(0,10);
const hash=async k=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(k))),b=>b.toString(16).padStart(2,'0')).join('');
const scopes={report:['counts','tasks'],backup:['tasks-notes','workspace']};
const supported=kind=>Object.hasOwn(scopes,kind);
async function exists(db){
  return !!await one(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='orbit_productivity_keys'");
}
async function keyRows(db){
  return await exists(db)?all(db,'SELECT kind,scope,created_at FROM orbit_productivity_keys'):[];
}
async function settings(req,env,h){
  const {json,fail,body,sameSecret}=h,db=env.DB;
  if(req.method==='GET')return json({keys:await keyRows(db)});
  if(req.method!=='POST')fail(405,'Method not allowed.');
  const b=await body(req);
  if(!supported(b.kind)||!['rotate','revoke'].includes(b.action))fail(400,'Invalid integration action.');
  if(!await sameSecret(b.token,env.WORKSPACE_TOKEN))fail(403,'Confirm your workspace access token.');
  if(b.action==='revoke'){
    if(await exists(db))await run(db,'DELETE FROM orbit_productivity_keys WHERE kind=?',b.kind);
    return json({keys:await keyRows(db)});
  }
  if(!scopes[b.kind].includes(b.scope))fail(400,'Choose an allowed data scope.');
  await run(db,"CREATE TABLE IF NOT EXISTS orbit_productivity_keys (kind TEXT PRIMARY KEY CHECK(kind IN ('report','backup')),scope TEXT NOT NULL,digest TEXT NOT NULL,created_at TEXT NOT NULL)");
  const key='orbit_'+b.kind+'_'+Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
  await run(db,'INSERT OR REPLACE INTO orbit_productivity_keys(kind,scope,digest,created_at) VALUES(?,?,?,?)',b.kind,b.scope,await hash(key),now());
  return json({keys:await keyRows(db),key});
}
export async function taskReport(db,scope,day=indiaDay()){
  const records=await all(db,'SELECT id,title,done,due FROM tasks ORDER BY done,COALESCE(due,\'9999-12-31\'),created_at,id LIMIT 200');
  const counts={total:records.length,open:0,overdue:0,today:0,upcoming:0,unscheduled:0,completed:0};
  const groups={overdue:[],today:[],upcoming:[],unscheduled:[]};
  for(const t of records){
    if(t.done){counts.completed++;continue;}
    counts.open++;
    const g=!t.due?'unscheduled':t.due<day?'overdue':t.due===day?'today':'upcoming';
    counts[g]++;
    if(scope==='tasks')groups[g].push({title:t.title,due:t.due});
  }
  return {day,timezone:'Asia/Kolkata',counts,...(scope==='tasks'?{groups}:{})};
}
async function snapshot(db,scope,fail){
  const [notes,tasks]=await Promise.all([all(db,'SELECT * FROM notes ORDER BY id LIMIT 101'),all(db,'SELECT * FROM tasks ORDER BY id LIMIT 201')]);
  if(notes.length>100||tasks.length>200)fail(409,'Backup exceeds the supported task or note limits. Use the manual export.');
  const data={version:3,backupId:crypto.randomUUID(),exportedAt:now(),scope,notes,tasks,chats:[],messages:[],gadgets:[],documents:[]};
  if(scope==='workspace'){
    // Bound each query and check every size. Never report a partial snapshot as complete.
    const estimate=await one(db,`SELECT
      (SELECT coalesce(sum(length(CAST(content AS BLOB))+length(CAST(sources AS BLOB))+128),0) FROM messages)+
      (SELECT coalesce(sum(length(CAST(data AS BLOB))+128),0) FROM gadgets)+
      (SELECT coalesce(sum(length(CAST(c.body AS BLOB))+96),0) FROM document_chunks c JOIN documents d ON d.id=c.document_id WHERE d.ready=1) AS bytes`);
    if(Number(estimate?.bytes)>8*1024*1024)fail(413,'Automatic snapshot exceeds 8 MB. Use the manual backup.');
    const [chats,messages,gadgets,docs]=await Promise.all([
      all(db,'SELECT * FROM chats ORDER BY id LIMIT 31'),
      all(db,'SELECT * FROM messages ORDER BY id LIMIT 3001'),
      all(db,'SELECT * FROM gadgets ORDER BY id LIMIT 51'),
      all(db,'SELECT * FROM documents WHERE ready=1 ORDER BY id LIMIT 101')]);
    if(chats.length>30||messages.length>3000||gadgets.length>50||docs.length>100)fail(409,'Backup exceeds the supported workspace limits. Use the manual export.');
    data.chats=chats;data.messages=messages;data.gadgets=gadgets.map(g=>({...g,data:JSON.parse(g.data)}));
    const chunks=await all(db,'SELECT c.document_id,c.position,c.body FROM document_chunks c JOIN documents d ON d.id=c.document_id WHERE d.ready=1 ORDER BY c.document_id,c.position LIMIT 6001');
    if(chunks.length>6000)fail(409,'Document backup exceeds the supported size.');
    const byId=new Map(docs.map(d=>[d.id,{...d,chunks:[]}]));
    for(const c of chunks)byId.get(c.document_id)?.chunks.push({position:c.position,body:c.body});
    data.documents=[...byId.values()];
  }
  // Keep the response within an economical size for free-tier automation.
  // The existing per-document browser export remains available for larger workspaces.
  if(new TextEncoder().encode(JSON.stringify(data)).length>8*1024*1024)fail(413,'Automatic snapshot exceeds 8 MB. Use the manual backup.');
  return data;
}
export async function productivityDispatch(req,env,h,session){
  const {json,fail,sameSecret}=h,db=env.DB,path=new URL(req.url).pathname;
  if(path==='/api/productivity'){
    if(!session)fail(401,'Sign in required.');
    return settings(req,env,h);
  }
  const kind=path.slice('/api/productivity/'.length);
  if(!supported(kind))fail(404,'Unknown productivity endpoint.');
  if(req.method!=='GET')fail(405,'Method not allowed.');
  const token=req.headers.get('Authorization')?.match(/^Bearer (orbit_(?:report|backup)_[0-9a-f]{64})$/)?.[1];
  if(!token||!token.startsWith('orbit_'+kind+'_')||!await exists(db))fail(401,'A dedicated integration key is required.');
  const config=await one(db,'SELECT scope,digest FROM orbit_productivity_keys WHERE kind=?',kind);
  if(!config||!scopes[kind].includes(config.scope)||!await sameSecret(await hash(token),config.digest))fail(401,'Invalid or revoked integration key.');
  return json(kind==='report'?await taskReport(db,config.scope):await snapshot(db,config.scope,fail));
}
