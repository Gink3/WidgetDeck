// All results are scoped to the signed-in account and the selected variant.
const fields = {
  kills:'Kills', difficulty:'Difficulty', outcome:'Outcome', cause:'Cause or reason', player:'Character', deepest:'Deepest floor',
  depth:'Last floor', gold_gathered:'Gold gathered', gold:'Gold carried', turns:'Turns',
  score:'Score', date:'Date', seed:'Seed', mode:'Mode', level:'Level', place:'Place', rank:'Rank'
};
const columns = {
  brogue:'outcome cause deepest depth gold_gathered gold turns score mode seed date',
  dcss:'outcome cause player level place gold_gathered gold turns score date',
  doomrl:'outcome cause player level depth place difficulty kills turns score date',
  ivan:'outcome cause player level gold turns score date',
  angband:'outcome cause player level depth gold turns score date',
  zangband:'outcome cause player level depth gold turns score date',
  'sil-q':'outcome cause player depth turns score date'
};
const defaults = 'outcome cause player deepest depth gold_gathered gold turns score date';
const outcomes = {died:'Died',quit:'Quit',victory:'Victory',escaped:'Escaped',mastered:'Mastered'};
const won = run => ['victory','mastered'].includes(run.outcome);
const number = n => n.toLocaleString(undefined,{maximumFractionDigits:1});
const dateKey = time => {
  const date = new Date(time);
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
};
const make = (tag, text) => {
  const el=document.createElement(tag);
  el.textContent=text;
  return el;
};

export function normalize(runs, game, title) {
  return runs.filter(r=>Object.hasOwn(outcomes,r.outcome) && (!r.game || r.game===game)).map(r=>({
    ...r, date: Date.parse(r.ended || r.finished || r.started) || 0,
    player: [r.name,r.character].filter(Boolean).join(' · ') || title,
    mode: r.mode || 0
  }));
}

export function stats(runs,game) {
  if (!runs.length) return [];
  const sum = key => runs.reduce((n,r)=>n+(Number(r[key])||0),0);
  const max = key => runs.reduce((n,r)=>Math.max(n,r[key]??0),-Infinity);
  const wins = runs.filter(won).length;
  const sil = game==='sil-q';
  const values = [['Runs',number(runs.length)],['Victories',number(wins)],
    ['Win rate',number(100*wins/runs.length)+'%'],[sil?'Best XP':'Best score',number(max('score'))]];
  const depth = game==='ivan'?'level':game==='dcss'?'deepest':(columns[game]||defaults).includes('deepest')?'deepest':'depth';
  const label = game==='ivan'?'Final level':game==='dcss'?'Final depth':sil?'Depth (ft)':'Depth';
  values.push([depth==='deepest' && game!=='dcss'?'Deepest floor':'Best '+label.toLowerCase(),number(max(depth))],
    ['Average '+label.toLowerCase(),number(sum(depth)/runs.length)],
    ['Average turns',number(sum('turns')/runs.length)]);
  if (game==='doomrl') values.push(['Total kills',number(sum('kills'))]);
  else if (!sil) {
    const gathered=(columns[game]||defaults).includes('gold_gathered');
    values.push([gathered?'Total gold gathered':'Total final gold',number(sum(gathered?'gold_gathered':'gold'))]);
  }
  let streak=0, longest=0;
  for (const r of [...runs].sort((a,b)=>a.date-b.date)) {
    streak=won(r)?streak+1:0;
    longest=Math.max(longest,streak);
  }
  values.push(['Win streak',streak],['Longest win streak',longest]);
  return values;
}

export function mountRecords(root,game) {
  const q=s=>root.querySelector(s), tabs=[...root.querySelectorAll('[role=tab]')];
  const title=q('table').getAttribute('aria-label').replace(/ run history$/,'');
  const names={...fields};
  if (game==='sil-q') Object.assign(names,{depth:'Depth (ft)',score:'XP'});
  if (game==='dcss') names.level='XL';
  if (game==='ivan') names.level='Final level';
  const history=(columns[game]||defaults).split(' ');
  const filter=q('[data-result]'), modes=q('[data-modes] input'), prev=q('[data-prev]'), next=q('[data-next]');
  const metrics=q('[data-metrics]');
  let all=[], tab=0, page=0, sort='date', direction=-1;
  const size=25;
  const format=(run,key)=>{
    const value=run[key];
    if (key==='duration') return number(value)+' s';
    if (key==='date') return value?new Date(value).toLocaleDateString():'—';
    if (key==='outcome') return outcomes[value];
    if (key==='level' && game==='ivan' && !value) return 'Wilderness';
    if (key==='mode' && game==='doomrl') return value || 'Standard';
    if (key==='mode') return ['Normal','Wizard',game==='brogue'?'Easy':'Explore'][value] || String(value);
    return typeof value==='number'?number(value):value||'—';
  };
  function summary(list) {
    const grid=make('dl','');
    for (const [label,value] of stats(list,game)) {
      const box=make('div','');
      box.append(make('dt',label),make('dd',value));
      grid.append(box);
    }
    metrics.append(grid);
    const causes=new Map();
    for (const r of list) if (r.outcome==='died' && r.cause) causes.set(r.cause,(causes.get(r.cause)||0)+1);
    if (causes.size) {
      metrics.append(make('h3','Common causes of death'));
      const top=make('ol','');
      for (const [cause,count] of [...causes].sort((a,b)=>b[1]-a[1]).slice(0,5))
        top.append(make('li',cause+' · '+number(count)));
      metrics.append(top);
    }
    const classes=new Map();
    for(const run of list) {
      const name=run.role || run.background;
      if(!name)continue;
      const entry=classes.get(name) || {runs:0,wins:0};
      entry.runs++;
      if(won(run))entry.wins++;
      classes.set(name,entry);
    }
    if(classes.size) {
      const breakdown=make('ul','');
      for(const [name,entry] of [...classes].sort((a,b)=>b[1].runs-a[1].runs))
        breakdown.append(make('li',name+' · '+entry.wins+' wins in '+entry.runs+' runs'));
      metrics.append(make('h3',game==='dcss'?'Backgrounds':'Roles'),breakdown);
    }
    if (list.length>1) {
      const recent=[...list].sort((a,b)=>a.date-b.date).slice(-25);
      const highest=Math.max(1,...recent.map(r=>r.score));
      const chart=make('div','');
      chart.className='rg-chart';
      for (const run of recent) {
        const bar=make('span','');
        bar.title=format(run,'date')+' · '+format(run,'score');
        bar.style.height=Math.max(1,run.score*100/highest)+'%';
        chart.append(bar);
      }
      metrics.append(make('h3',names.score+' · last '+recent.length+' runs, oldest first'),chart);
    }
  }
  function render() {
    const from=q('[data-from]').value, until=q('[data-until]').value;
    const list=all.filter(r=>(!filter.value||r.outcome===filter.value)
      && (!from||dateKey(r.date)>=from) && (!until||dateKey(r.date)<=until)
      && (tab!==1||modes.checked||!r.mode));
    q('[data-modes]').hidden=tab!==1 || !all.some(r=>r.mode);
    q('[data-total]').textContent=list.length+(list.length===1?' run':' runs');
    q('[data-empty]').hidden=!!list.length;
    q('[data-empty]').textContent=all.length?'No matching runs.':'No completed runs yet.';
    metrics.hidden=tab!==2;
    metrics.replaceChildren();
    q('[data-runs]').hidden=tab===2||!list.length;
    q('[data-pagination]').hidden=tab===2||list.length<=size;
    if(tab===2) { if(list.length)summary(list); return; }
    const keys=tab===1?['rank','score',...history.filter(k=>!['score','cause'].includes(k))]:history;
    if(tab===1) {
      list.sort((a,b)=>b.score-a.score||a.turns-b.turns||a.date-b.date);
      list.forEach((r,i)=>{r.rank=i+1;});
    }
    list.sort((a,b)=>direction*(typeof a[sort]==='number'?a[sort]-b[sort]:
      String(a[sort]||'').localeCompare(String(b[sort]||''),undefined,{numeric:true})));
    const head=make('tr','');
    for(const key of keys) {
      const th=make('th',''), button=make('button',names[key]);
      th.scope='col';
      if(key===sort) th.setAttribute('aria-sort',direction===1?'ascending':'descending');
      button.onclick=()=>{
        direction=key===sort?-direction:['player','cause','rank','outcome'].includes(key)?1:-1;
        sort=key; page=0; render(); q('th[aria-sort] button').focus({preventScroll:true});
      };
      th.append(button);head.append(th);
    }
    q('thead').replaceChildren(head);
    const body=q('tbody');
    body.replaceChildren();
    page=Math.min(page,Math.max(0,Math.ceil(list.length/size)-1));
    for(const run of list.slice(page*size,(page+1)*size)) {
      const row=body.insertRow();
      row.dataset.runId=run.id;
      row.dataset.result=run.outcome;
      const detail=document.createElement('tr');
      detail.hidden=true;
      const extra=detail.insertCell();
      extra.colSpan=keys.length;
      const info=['name','character','role','race','alignment','species','background','god','runes','cause','place','seed','mode','duration'];
      const parts=info.filter(k=>run[k]!=null && run[k]!=='' && (k!=='mode'||run.mode||game==='brogue'))
        .map(k=>(names[k]||k[0].toUpperCase()+k.slice(1))+' · '+format(run,k));
      if (run.date) parts.push(new Date(run.date).toLocaleString());
      extra.textContent=parts.join('   /   ');
      for (const key of keys) {
        const td=row.insertCell();
        td.textContent=format(run,key);
        td.title=td.textContent;
        if (key==='outcome') {
          const toggle=make('button',td.textContent);
          toggle.setAttribute('aria-expanded','false');
          toggle.onclick=()=>{detail.hidden=!detail.hidden;if(detail.hidden)detail.remove();else row.after(detail);toggle.setAttribute('aria-expanded',String(!detail.hidden));};
          td.replaceChildren(toggle);
        } else if(typeof run[key]==='number' && !['mode','date'].includes(key)) td.className='num';
      }
    }
    prev.disabled=!page;
    next.disabled=(page+1)*size>=list.length;
    q('[data-pagination] span').textContent='Page '+(page+1)+' of '+Math.ceil(list.length/size);
  }
  for(const [key,text] of Object.entries(outcomes))filter.add(new Option(text,key));
  tabs.forEach((button,index)=>{
    button.onclick=()=>{
      tab=index;page=0;sort=tab===1?'rank':'date';direction=tab===1?1:-1;
      tabs.forEach(b=>{b.tabIndex=b===button?0:-1;b.setAttribute('aria-selected',String(b===button));});
      q('[role=tabpanel]').setAttribute('aria-labelledby',button.id);
      render();
    };
    button.onkeydown=e=>{
      const step={ArrowLeft:-1,ArrowRight:1,Home:-index,End:2-index}[e.key];
      if(step===undefined)return;
      e.preventDefault();
      const target=tabs[(index+step+3)%3];target.focus();target.click();
    };
  });
  q('.rg-filters').onchange=()=>{page=0;render();};
  prev.onclick=()=>{page--;render();};
  next.onclick=()=>{page++;render();};
  const update=rows=>{all=normalize(rows,game,title);render();};
  update(JSON.parse(q('[data-results]').textContent));
  document.addEventListener('rogue-runs',e=>update(e.detail));
  document.addEventListener('rogue-result',e=>update([e.detail,...all.filter(r=>r.id!==e.detail.id)]));
}
