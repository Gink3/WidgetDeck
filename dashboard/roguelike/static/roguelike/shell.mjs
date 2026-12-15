import {mountRecords} from './records.mjs';

const bar=document.querySelector('.rg-bar');
const view=bar.parentElement, root=bar.closest('main');
const q=selector=>root.querySelector(selector), canvas=q('canvas');
const game=bar.dataset.variant;
const focus=()=>{if(!canvas.hidden && !q('dialog[open]'))canvas.focus({preventScroll:true});};
const menus=[...bar.querySelectorAll(':scope > details')];
const full=q('[data-fullscreen]');
const smooth=q('[data-smooth]'),compact=q('[data-compact]'),hide=q('[data-autohide]'),zoom=q('[data-zoom]');
const pref='rogue:'+bar.dataset.player+':'+game+':';
function read(name,fallback) {
  try { return localStorage.getItem(pref+name) ?? fallback; } catch { return fallback; }
}
function write(name,value) {
  try { localStorage.setItem(pref+name,value); } catch { /* private browsing */ }
}
function close(except) {
  for(const menu of menus)if(menu!==except&&!(except&&menu.contains(except)))menu.open=false;
}
function reveal() {
  bar.classList.add('rg-visible');
  clearTimeout(reveal.timer);
  reveal.timer=setTimeout(()=>bar.classList.remove('rg-visible'),1900);
}
function expand(on) {
  view.classList.toggle('expanded',on);
  full.setAttribute('aria-pressed',String(on));
  full.textContent=on?'Exit fullscreen':'Fullscreen';
  close();
  if (on)reveal();
  if(canvas.hidden)full.blur();
  focus();
}
view.classList.add('rg-view');
root.classList.add('rg-shell');
full.onclick=()=>expand(!view.classList.contains('expanded'));
window.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  if(event.ctrlKey && view.classList.contains('expanded'))expand(false);
  else if(menus.some(m=>m.open)) {close();focus();}
  else return;
  event.preventDefault();event.stopImmediatePropagation();
},true);
view.addEventListener('pointermove',e=>{
  if(e.clientY<24&&view.classList.contains('expanded'))reveal();
});
for(const menu of menus) {
  menu.querySelector('summary').addEventListener('click',()=>close(menu));
  menu.addEventListener('toggle',()=>{
    if(menu.open)close(menu);
    else if(menu.contains(document.activeElement))focus();
  });
}
document.addEventListener('pointerdown',e=>{if(!bar.contains(e.target))close();});
bar.addEventListener('click',e=>{
  if(e.target.closest('.rg-help,[data-fresh],[data-keyboard],[data-save]'))close();
});
q('dialog')?.addEventListener('close',focus);
const mobile=matchMedia('(max-width:719px)');
const settings=q('[data-settings]'), saves=q('[data-saves]'),help=q('.rg-help');
function layout(){
  const more=settings.querySelector('div');
  if(mobile.matches)more.prepend(saves,help);
  else settings.before(saves,help);
  close();
}
mobile.addEventListener('change',layout);
layout();
function applyZoom(){
  const scale=Number(zoom.value);
  if (!scale) {
    for(const key of ['width','height','max-width','max-height'])canvas.style.removeProperty(key);
    return;
  }
  const factor=scale/(game==='angband'&&canvas.height===1536?2:1);
  canvas.style.setProperty('width',canvas.width*factor+'px','important');
  canvas.style.setProperty('height',canvas.height*factor+'px','important');
  canvas.style.maxWidth=canvas.style.maxHeight='none';
}
zoom.value=read('zoom','fit');
if(!zoom.value)zoom.value='fit';
zoom.onchange=()=>{write('zoom',zoom.value);applyZoom();close();focus();};
applyZoom();
new MutationObserver(applyZoom).observe(canvas,{attributes:true,attributeFilter:['width','height']});
for(const [box,key] of [[smooth,'smooth'],[compact,'compact'],[hide,'autohide']]) {
  box.checked=read(key,String(box.checked))==='true';
  const apply=()=>root.classList.toggle('rg-'+key,box.checked);
  box.onchange=()=>{write(key,String(box.checked));apply();close();focus();};
  apply();
}
q('[data-display]')?.addEventListener('change',()=>{close();focus();});
const saveInfo=q('[data-checkpoint]');
document.addEventListener('rogue-sync',e=>{
  const {state,message}=e.detail;
  saves.dataset.rgSync=state;
  saveInfo.textContent=message;
});
mountRecords(q('[data-records]'),game);
