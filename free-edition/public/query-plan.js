// This is a data format, never executable SQL or generated JavaScript.
export const operations=['list','count','distinct','sum','average','min','max','median'];
export const comparisons=['eq','neq','contains','gt','gte','lt','lte','blank','filled'];
export const statuses=['all','ready','shipped','open','partial','overdue'];
const allowed=new Set(['operation','column','group','filters','date','from','to','status','sort','limit']);
const validDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v);
export function validatePlan(obj,size){
  const col=x=>Number.isInteger(x)&&x>=0&&x<size;
  if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!allowed.has(k)))return null;
  const p={column:null,group:null,date:null,filters:[],from:null,to:null,status:'all',sort:'none',limit:null,...obj};
  if(!operations.includes(p.operation)||!statuses.includes(p.status)||!['asc','desc','none'].includes(p.sort))return null;
  if([p.column,p.group,p.date].some(v=>v!==null&&!col(v)))return null;
  if(!['count','list'].includes(p.operation)&&!col(p.column))return null;
  if(p.limit!==null&&(!Number.isInteger(p.limit)||p.limit<1||p.limit>500))return null;
  if((p.from!==null||p.to!==null)&&p.date===null)return null;
  if([p.from,p.to].some(v=>v!==null&&!validDay(v))||(p.from&&p.to&&p.from>p.to))return null;
  if(!Array.isArray(p.filters)||p.filters.length>8)return null;
  for(const f of p.filters){
    if(!f||!col(f.column)||!comparisons.includes(f.op)||Object.keys(f).some(k=>!['column','op','value'].includes(k)))return null;
    if(!['blank','filled'].includes(f.op)&&(!['number','string'].includes(typeof f.value)||!String(f.value).trim()||String(f.value).length>150))return null;
    if(['blank','filled'].includes(f.op)&&f.value!=null&&f.value!=='')return null;
    if(['gt','gte','lt','lte'].includes(f.op)&&!Number.isFinite(Number(f.value)))return null;
  }
  return p;
}
