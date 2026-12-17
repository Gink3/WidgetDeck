import assert from 'node:assert/strict';
import test from 'node:test';
import {normalize,stats} from '../dashboard/roguelike/static/roguelike/records.mjs';

test('records exclude other variants and unfinished runs',()=>{
  const rows=normalize([
    {game:'slashem',outcome:'quit'},
    {game:'evilhack',outcome:'active'},
    {game:'evilhack',outcome:'saved'},
    {game:'evilhack',outcome:'victory',character:'A'}
  ],'evilhack','EvilHack');
  assert.equal(rows.length,1);
  assert.equal(rows[0].player,'A');
});

test('lifetime totals and chronological streaks span pages',()=>{
  const rows=Array.from({length:105},(_,date)=>({
    date,outcome:date<2?'victory':date===104?'mastered':'died',
    deepest:date,turns:10,gold_gathered:2,score:date+1
  })).reverse();
  const values=Object.fromEntries(stats(rows,'brogue'));
  assert.equal(values.Runs,'105');
  assert.equal(values.Victories,'3');
  assert.equal(values['Win streak'],1);
  assert.equal(values['Longest win streak'],2);
  assert.equal(values['Total gold gathered'],'210');
  assert.equal(values['Deepest floor'],'104');
});

test('Crawl uses absolute depth and Sil-Q reports XP without invented gold',()=>{
  const rows=[{date:1,outcome:'quit',deepest:7,depth:50,score:37}];
  assert.equal(Object.fromEntries(stats(rows,'dcss'))['Best final depth'],'7');
  const sil=Object.fromEntries(stats(rows,'sil-q'));
  assert.equal(sil['Best XP'],'37');
  assert.equal(sil['Best depth (ft)'],'50');
  assert.equal(Object.keys(sil).some(key=>key.includes('gold')),false);
});

test('DoomRL counts kills and depth without gold',()=>{
  const metrics=Object.fromEntries(stats([{kills:3,depth:1},{kills:5,depth:7}],'doomrl'));
  assert.equal(metrics['Total kills'],'8');
  assert.equal(metrics['Best depth'],'7');
  assert.ok(!Object.keys(metrics).some(label=>label.includes('gold')));
});
