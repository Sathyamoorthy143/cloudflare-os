import test from 'node:test';
import assert from 'node:assert/strict';
import {localPlan} from '../public/questions.js';
import {analyze} from '../public/analytics.js';
import {validatePlan} from '../public/query-plan.js';
const now=Date.parse('2026-12-29T00:00:00Z');
const data={running:true,rows:[
 ['SHIPMENT','EX FACTORY','ORDER NO','BUYER NO','GOODS READY DATE','PO QTY','SHIPPED QTY','SEW BLANCE QTY','PACKED QTY'],
 ['2026-12-01','2026-11-24','101','55UK','01/12/2026','20','10','-2','20'],
 ['2026-12-31','2026-12-21','101','55UK','30/12/2026','10','0','-4','10'],
 ['2026-12-04','2026-12-01','102','39','01/12/2026','80','80','0','80'],
 ['2026-12-29','2026-12-23','103','39','','50','0','-12','50'],
 ['2026-12-31','2026-12-23','104','39','31/12/2026','2','','-2','2'],
 ['2027-01-01','2026-12-31','105','39','31/12/2026','120','0','-18','61'],
 ['2025-12-20','2025-12-13','101','39','19/12/2025','6','0','-4','2']
]};
const plan=(q,prev)=>localPlan(data,q,prev,now);
const answer=(q,prev)=>analyze(data,plan(q,prev),now);
test('user questions resolve the India calendar month, report counts and allow date changes',()=>{
  const orders=answer('december order');
  assert.equal(orders.scopeCount,4);assert.equal(orders.groups.length,4);
  assert.equal(orders.matched,5);assert.equal(orders.groups[0].po,30);
  assert.equal(orders.plan.from,'2026-12-01');assert.equal(orders.plan.to,'2026-12-31');
  assert.deepEqual(analyze(data,{...orders.plan,date:1}).indices,[2,3,4,5,6]);
  assert.deepEqual(answer('December 2025 orders').indices,[7]);
  assert.deepEqual(answer('next month orders').indices,[6]);
  assert.deepEqual(answer('December orders for buyer 55UK').indices,[1,2]);
  assert.deepEqual(answer('Orders from 01/12/2026 to 04/12/2026').indices,[1,3]);
  assert.deepEqual(answer('December orders by ex factory').indices,[2,3,4,5,6]);
});
test('readiness uses dated lines and excludes missing, fully shipped and unverified orders',()=>{
  const a=answer('december month order ready to ship');
  assert.deepEqual(a.indices,[1,2]);
  assert.equal(a.orderCount,1);
  assert.match(a.notes.join(' '),/need shipment verification/);
  assert.deepEqual(answer('only ready to ship',plan('December orders')).indices,[1,2]);
  const empty={...data,rows:data.rows.map((r,i)=>i?r.map((v,j)=>j===4?'':v):r)};
  assert.match(analyze(empty,a.plan).message,/unconfirmed.*4 matching orders/);
  assert.deepEqual(answer('December fully shipped orders').indices,[3]);
  assert.deepEqual(answer('December open orders').indices,[1,2,4]);
  assert.deepEqual(answer('December overdue orders').indices,[1]);
  assert.deepEqual(answer('December partially shipped orders').indices,[1,2]);
});
test('readiness checks all lines before slicing by month and buyer IDs isolate same order numbers',()=>{
  const table={rows:[data.rows[0],['2026-12-01','','1','a','2026-11-30',10,3],['2027-01-01','','1','a','',10,17],['2026-12-20','','1','b','2026-11-30',100,1]]};
  assert.deepEqual(analyze(table,plan('December orders ready to ship')).indices,[3]);
});
test('ranking, totals, filters and domain independent statistics calculate on exact source rows',()=>{
  const ranked=answer('top 1 buyers by sewing balance');
  assert.equal(ranked.groups.length,1);
  assert.equal(ranked.groups[0].label,'55UK');
  assert.equal(ranked.groups[0].value,-6);
  assert.deepEqual(ranked.indices,[1,2]);
  assert.equal(answer('average PO qty by buyer').groups[0].value,15);
  assert.equal(answer('Total sewing balance for December').overall.value,-20);
  assert.equal(answer('December orders PO qty above 40').overall.value,130);
  const generic={rows:[['Name','Revenue'],['A','100'],['B','50'],['C',''],['D','20']]};
  const a=analyze(generic,localPlan(generic,'median revenue'));
  assert.deepEqual(a.overall,{value:50,skipped:1});
  assert.equal(plan('total sewing balance of last sunday'),null);
  assert.equal(plan('December orders from Jupiter'),null);
});
test('query plans reject code, unlisted columns, malformed dates and unknown operators',()=>{
  for(const value of [{operation:'list',sql:'select *'},{operation:'list',group:12},{operation:'sum'},{operation:'count',date:1,from:'2026-02-30'},{operation:'count',filters:[{column:0,op:'exec'}]},{operation:'list',sort:'shuffle'},{operation:'average',column:-1}]){
    assert.equal(validatePlan(value,5),null);
  }
});
