import test from 'node:test';
import assert from 'node:assert/strict';
import remarkTableCheckboxes from '../frontend/src/wiki-checkboxes.mjs';

function text(value, raw=value) {
  return {type:'text',value,position:{start:{offset:0},end:{offset:raw.length}}};
}
function transform(children, source, type='tableCell') {
  const cell={type,children};
  remarkTableCheckboxes()({type:'root',children:[cell]},{value:source});
  return cell.children;
}
test('renders checked, unchecked and labelled table markers as inert inputs',()=>{
  const input='[ ] Ready [x] Done [X] Also done';
  const result=transform([text(input)],input);
  const boxes=result.filter(n=>n.type==='tableCheckbox');
  assert.deepEqual(boxes.map(n=>n.data.hProperties),[
    {type:'checkbox',disabled:true,checked:false},
    {type:'checkbox',disabled:true,checked:true},
    {type:'checkbox',disabled:true,checked:true},
  ]);
  assert.equal(result.filter(n=>n.type==='text').map(n=>n.value).join(''),' Ready  Done  Also done');
});
test('does not change prose, escaped markers, entities, code, links or HTML',()=>{
  const prose=text('[ ]');assert.deepEqual(transform([prose],'[ ]','paragraph'),[prose]);
  for(const [value,raw] of [['[ ]','\\[ ]'],['[ ]','[ \\]'],['[ ]','&#91; &#93;'],['abc[x]','abc[x]']]){
    const node=text(value,raw);assert.deepEqual(transform([node],raw),[node]);
  }
  for(const type of ['inlineCode','link','linkReference','html','inlineMath']){
    const node={type,value:'[x]',children:[text('[x]')]};assert.deepEqual(transform([node],'[x]'),[node]);
  }
});
test('preserves escaped markers while rendering a later real marker',()=>{
  const result=transform([text('[ ] [x]','\\[ ] [x]')],'\\[ ] [x]');
  assert.equal(result[0].value,'[ ] ');
  assert.equal(result[1].data.hProperties.checked,true);
});
test('supports formatted cell text without changing the saved Markdown',()=>{
  const value='[x]';const strong={type:'strong',children:[text(value)]};
  const result=transform([strong],value);
  assert.equal(result[0].children[0].data.hName,'input');
  assert.equal(value,'[x]');
});
