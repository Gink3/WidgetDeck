import test from 'node:test';
import assert from 'node:assert/strict';
import { unified } from '../frontend/node_modules/unified/index.js';
import rehypeSanitize from '../frontend/node_modules/rehype-sanitize/index.js';
import rehypeTextColors, { textColor, textColorSchema } from '../frontend/src/wiki-colors.mjs';
const span = (style,extra={}) => ({type:'element',tagName:'span',properties:{style,...extra},children:[{type:'text',value:'Keep this text'}]});
const clean = element => unified().use(rehypeTextColors).use(rehypeSanitize,textColorSchema).runSync({type:'root',children:[element]});

test('normalizes named, short/long hex, alpha, RGB and HSL text colors',()=>{
  for(const [input,expected] of [[' RED ','red'],['RebeccaPurple','rebeccapurple'],['#AbC','#abc'],['#abcd','#abcd'],['#E57373','#e57373'],['#e5737380','#e5737380'],['rgb(255,0, 12)','rgb(255, 0, 12)'],['rgba(100%, 0%, 0%, 50%)','rgba(100%, 0%, 0%, 0.5)'],['hsl(-120deg,100%,50%)','hsl(240, 100%, 50%)'],['hsla(120, 50%, 10%, .25)','hsla(120, 50%, 10%, 0.25)']])assert.equal(textColor(input),expected,input);
  for(const input of ['#12','#12345','unknowncolor','var(--evil)','url(https://example.invalid)','expression(alert(1))','red;position:fixed','rgb(256,0,0)','rgb(-1,0,0)','rgba(0,0,0,2)','rgb(1%,2,3)','hsl(0,101%,50%)','hsl(0,50,50)','red!important','r\\65 d',null,{},'red/*x*/'])assert.equal(textColor(input),null,String(input));
});
test('retains only a validated color property on spans and keeps all other sanitization',()=>{
  const tree=clean(span('position:fixed; color: RED; background:url(https://example.invalid/x); font-size:90px',{onClick:'alert(1)',id:'location'})),node=tree.children[0];
  assert.equal(node.properties.style,'color: red');assert.equal(node.properties.onClick,undefined);assert.equal(node.properties.id,'user-content-location');assert.equal(node.children[0].value,'Keep this text');
  for(const bad of ['color:url(javascript:alert(1))','color:expression(alert(1))','color:var(--custom)','background:red','color:red !important'])assert.equal(clean(span(bad)).children[0].properties.style,undefined,bad);
  const div=span('color:red');div.tagName='div';assert.equal(clean(div).children[0].properties.style,undefined);
  assert.equal(clean(span('color: red; color:#00ff00')).children[0].properties.style,'color: #00ff00');
  assert.equal(clean(span('color:rgba(0,0,0,0.000000001)')).children[0].properties.style,'color: rgba(0, 0, 0, 1e-9)');
});
test('nested colored spans and table cells retain text without mutating input',()=>{
  const node={type:'element',tagName:'table',properties:{},children:[{type:'element',tagName:'tbody',properties:{},children:[{type:'element',tagName:'tr',properties:{},children:[{type:'element',tagName:'td',properties:{},children:[{...span('color:#e57373'),children:[span('color:blue')]}]}]}]}]};
  const input=structuredClone(node),out=clean(structuredClone(node));
  const cell=out.children[0].children[0].children[0].children[0];assert.equal(cell.children[0].properties.style,'color: #e57373');assert.equal(cell.children[0].children[0].properties.style,'color: blue');assert.deepEqual(node,input);
});
