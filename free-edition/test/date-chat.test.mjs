import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveDay,cellDay} from '../public/date-chat.js';
import {groundedTable} from '../public/grounding.js';
const now=Date.parse('2026-12-29T01:00:00Z');
const data={running:true,rows:[
 ['PP MEETING DATE','BUYER NO','EX FACTORY','SHIPMENT','SEW ACTUAL DATE','ORDER NO','SEW BLANCE QTY','PACKED BAL QTY'],
 ['27-Dec-26','55UK','2026-12-27','26/12/2026','2026-12-27','12019','-7','-1'],
 ['27/12/2026','39','27.12.2026','27/12/2026','2026-12-01','120190','7','-2'],
 ['26/12/2026','55UK','-1','27 December 2026','2026-12-01','12054','-1','-3'],
 ['26/12/2026','55UK','-1','26/12/2026','2026-12-27','12054','','-4']
]};
const ask=(q,prev='')=>groundedTable(data,q,prev,now);
test('last Sunday is strictly previous, even on Sunday, and crosses the IST day boundary',()=>{
  assert.equal(resolveDay('last sunday',now),'2026-12-27');
  assert.equal(resolveDay('last Sunday',Date.parse('2026-12-27T18:29:59Z')),'2026-12-20');
  assert.equal(resolveDay('last Sunday',Date.parse('2026-12-27T18:30:00Z')),'2026-12-27');
  assert.equal(resolveDay('yesterday',Date.parse('2026-12-31T19:00:00Z')),'2026-12-31');
  assert.equal(resolveDay('previous Friday',Date.parse('2027-01-01T10:00:00Z')),'2026-12-25');
  assert.equal(cellDay('29-02-2025'),null);
  assert.equal(cellDay('29.02.2024'),'2024-02-29');
  assert.equal(cellDay('27/12/2026 06:12:00'),'2026-12-27');
  assert.equal(cellDay(46023),'2026-01-01');
});
test('the screenshot query compares four independent dates, real zero, skipped cells and original row positions',()=>{
  const a=ask('total sewing balance of  last sunday');
  assert.equal(a.day,'2026-12-27');assert.equal(a.groups.length,4);
  assert.deepEqual(a.groups.map(g=>g.indices),[[1,2],[2,3],[1,4],[1,2]]);
  assert.deepEqual(a.groups.map(g=>g.answer),['SEW BLANCE QTY · 0','SEW BLANCE QTY · 6','SEW BLANCE QTY · -7 (1 skipped)','SEW BLANCE QTY · 0']);
  assert.equal(a.groups[0].invalid,2);
  assert.match(a.title,/Sunday.*27 December 2026/);
  assert.match(ask('total sewing balance of last Sunday for buyer 55UK').groups[1].answer,/-1$/);
  assert.equal(ask('Sewing balance 27/12/2026 for order 12019').groups[1].answer,'No matching rows');
});
test('date follow-ups retain stage, buyer and day or use the new day',()=>{
  const a=ask('Sewing balance for buyer 55UK on last Sunday');
  const b=ask('What about packing?',a.query);
  assert.equal(b.day,a.day);
  assert.equal(b.groups[1].answer,'PACKED BAL QTY · -3');
  assert.deepEqual(b.groups[0].indices,[1]);
  const c=ask('And last Saturday?',b.query);
  assert.equal(c.day,'2026-12-26');assert.deepEqual(c.groups[1].indices,[1,4]);
  assert.equal(ask('Total PO quantity',c.query).day,undefined);
  assert.equal(ask('Sewing balance for ex factory last Sunday').groups.length,1);
  assert.equal(ask('Sewing balance by shipment on 27 Dec 2026').groups[0].label,'Shipment');
});
test('absent data, invalid questions and historical requests never fall back to a full total',()=>{
  assert.ok(ask('Sewing balance yesterday').groups.every(g=>g.answer==='No matching rows'));
  assert.match(ask('Sewing balance as of last Sunday').message,/snapshot/);
  assert.match(ask('Sewing balance on 31.02.2026').message,/Invalid date/);
  assert.match(ask('Sewing balance before last Sunday').message,/one day/);
  const r=groundedTable({rows:[['SHIPMENT','SEW BLANCE QTY'],['2026-12-27','-1']]},'sewing balance last Sunday','',now);
  assert.equal(r.groups.filter(g=>g.answer==='Column missing').length,3);
});
