import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  addEdge, applyEdgeChanges, applyNodeChanges, Background, Controls, Handle, MarkerType,
  MiniMap, Position, ReactFlow, ReactFlowProvider,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './mindmaps.css';
import './mindmaps-phone.css';
import { usePhone } from './use-phone.mjs';
import { connectionKind, mapFingerprint } from './mindmap-state.mjs';

const API = '/tools/mindmaps/api';
const types = ['topic', 'idea', 'question', 'note', 'reference', 'task'];
const typeLabels = { topic: 'Topic', idea: 'Idea', question: 'Question', note: 'Note', reference: 'Reference', task: 'Task' };
const typeColors = { topic: '#a875ff', idea: '#a875ff', question: '#87cefa', note: '#d69bf2', reference: '#ff6464', task: '#79d2c7' };
const builtins = types.map(id => ({ id, name: typeLabels[id], color: typeColors[id] }));
const mapTypes = graph => [...builtins, ...(graph.settings?.node_types || [])];
const uid = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');

function typeIndex(graph) {
  return new Map(mapTypes(graph).map(item => [item.id, item]));
}
function nodeColor(node, definition) {
  return node.style_override?.accent || definition.color;
}
const blankViewport = { x: 0, y: 0, zoom: 1 };

async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error=new Error(body.error || 'Something went wrong.');error.status=response.status;throw error;
  }
  return response.status === 204 ? null : response.json();
}

function newNode(title = 'New idea', x = 0, y = 0, type = 'idea') {
  return { id: uid(), title, description: '', x, y, width: 180, height: 44, type, collapsed: false, metadata: {}, style_override: {} };
}

function graphTemplate(kind) {
  const root = newNode(kind === 'Blank' ? 'Central idea' : kind, 0, 0, 'topic');
  const make = (title, x, y, type = 'idea') => newNode(title, x, y, type);
  const samples = {
    Blank: [],
    Brainstorm: [make('What if…', 290, -160, 'question'), make('Possibilities', 290, -50), make('Wild ideas', 290, 60), make('Next steps', 290, 170, 'task')],
    'Project Planning': [make('Goals', 290, -150, 'topic'), make('Scope', 290, -50), make('Milestones', 290, 50, 'task'), make('Risks', 290, 150, 'question')],
    Research: [make('Question', 290, -150, 'question'), make('Sources', 290, -50, 'reference'), make('Evidence', 290, 50, 'note'), make('Open threads', 290, 150, 'question')],
    'Decision Map': [make('Option A', 290, -100), make('Option B', 290, 0), make('Option C', 290, 100), make('Decision criteria', -300, 0, 'question')],
    'Concept Map': [make('Related concept', 290, -100), make('Example', 290, 50, 'reference'), make('Context', -290, 0, 'note')],
  };
  const nodes = [root, ...(samples[kind] || [])];
  const edges = nodes.slice(1).map((node) => ({ id: uid(), source_id: root.id, target_id: node.id, kind: 'hierarchy', label: '', directed: true }));
  if (kind === 'Decision Map') edges.push({ id: uid(), source_id: nodes[1].id, target_id: nodes[2].id, kind: 'relation', label: 'compare', directed: false });
  return { name: kind === 'Blank' ? 'Untitled mind map' : kind, description: '', viewport: blankViewport, layout_mode: 'freeform', settings: {}, nodes, edges };
}

function MindNode({ data, selected }) {
  const accent = nodeColor(data, data.definition);
  return <div className={`mind-node type-${data.type} ${selected ? 'selected' : ''} ${data.dim ? 'dim' : ''}`} style={accent ? { '--node-accent': accent } : {}}>
    <Handle type="target" position={Position.Left} className="mind-handle" />
    {data.hasChildren && (
      <button type="button" className="node-collapse nodrag nopan"
        aria-expanded={!data.collapsed}
        aria-label={data.collapsed ? 'Expand branch' : 'Collapse branch'}
        title={data.collapsed ? 'Expand branch' : 'Collapse branch'}
        onClick={event => { event.stopPropagation(); data.onCollapse(data.id); }}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <path d={data.collapsed ? 'M6 3l5 5-5 5' : 'M3 6l5 5 5-5'}
            fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    )}
    <div className="node-kind">{data.definition.name}</div><div className="node-title">{data.title}</div>
    {data.hiddenCount ? <div className="hidden-count">+ {data.hiddenCount} hidden</div> : null}
    <Handle type="source" position={Position.Right} className="mind-handle" />
  </div>;
}

const nodeTypes = { mind: MindNode };

function descendants(graph, seedIds) {
  const children=new Map();for(const edge of graph.edges){if(edge.kind!=='hierarchy')continue;if(!children.has(edge.source_id))children.set(edge.source_id,[]);children.get(edge.source_id).push(edge.target_id);}
  const found=new Set(seedIds),pending=[...seedIds];for(let i=0;i<pending.length;i++)for(const child of children.get(pending[i])||[])if(!found.has(child)){found.add(child);pending.push(child);}return found;
}

function toFlow(graph, search, onCollapse, revealed = new Set()) {
  const children = new Map();
  graph.edges.filter((edge) => edge.kind === 'hierarchy').forEach((edge) => {
    if (!children.has(edge.source_id)) children.set(edge.source_id, []);
    children.get(edge.source_id).push(edge.target_id);
  });
  const hidden = new Set(); const hiddenCount = {};
  const hideDescendants = (id, ancestor) => (children.get(id) || []).forEach((child) => { if (revealed.has(child)) { hideDescendants(child, ancestor); return; } hidden.add(child); hiddenCount[ancestor] = (hiddenCount[ancestor] || 0) + 1; hideDescendants(child, ancestor); });
  graph.nodes.filter((node) => node.collapsed).forEach((node) => hideDescendants(node.id, node.id));
  const definitions = typeIndex(graph);
  const term = search.trim().toLowerCase();
  const nodes = graph.nodes.filter((node) => !hidden.has(node.id)).map((node) => ({
    id: node.id, type: 'mind', initialWidth:node.width, initialHeight:node.height, position: { x: node.x, y: node.y }, style: { width: node.width, minHeight: node.height },
    data: { ...node, definition: definitions.get(node.type) || builtins[0], hasChildren: children.has(node.id), hiddenCount: hiddenCount[node.id], dim: Boolean(term && !`${node.title} ${node.description} ${node.metadata?.url || ''}`.toLowerCase().includes(term)), onCollapse },
  }));
  const visible = new Set(nodes.map((node) => node.id));
  const edges = graph.edges.filter((edge) => visible.has(edge.source_id) && visible.has(edge.target_id)).map((edge) => ({
    id: edge.id, source: edge.source_id, target: edge.target_id, label: edge.label, animated: edge.kind === 'relation' && edge.directed,
    type: 'smoothstep', markerEnd: edge.directed ? { type: MarkerType.ArrowClosed } : undefined,
    className: edge.kind === 'hierarchy' ? 'hierarchy-edge' : 'relation-edge', data: edge,
  }));
  return { nodes, edges };
}

function exportSvg(graph) {
  const pad = 70; const xs = graph.nodes.map((node) => node.x); const ys = graph.nodes.map((node) => node.y);
  const left = Math.min(0, ...xs) - pad, top = Math.min(0, ...ys) - pad;
  const right = Math.max(300, ...graph.nodes.map((node) => node.x + node.width)) + pad;
  const bottom = Math.max(200, ...graph.nodes.map((node) => node.y + node.height)) + pad;
  const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]));
  const byId = Object.fromEntries(graph.nodes.map((node) => [node.id, node]));
  const edges = graph.edges.map((edge) => { const a = byId[edge.source_id], b = byId[edge.target_id]; if (!a || !b) return ''; const x1 = a.x + a.width / 2, y1 = a.y + a.height / 2, x2 = b.x + b.width / 2, y2 = b.y + b.height / 2; return `<path d="M ${x1} ${y1} L ${x2} ${y2}" stroke="${edge.kind === 'hierarchy' ? '#a875ff' : '#79d2c7'}" stroke-width="2" fill="none" ${edge.directed ? 'marker-end="url(#arrow)"' : ''}/>${edge.label ? `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 6}" text-anchor="middle" fill="#aaa4ba" font-size="12">${esc(edge.label)}</text>` : ''}`; }).join('');
  const definitions = typeIndex(graph);
  const nodes = graph.nodes.map((node) => {
    const definition = definitions.get(node.type) || builtins[0];
    const color = esc(nodeColor(node, definition));
    return `<g><rect x="${node.x}" y="${node.y}" rx="7" width="${node.width}" height="${node.height}" fill="#211c2b" stroke="${color}"/><text x="${node.x + 14}" y="${node.y + 25}" fill="#eeeafa" font-family="Arial" font-size="14">${esc(node.title)}</text><text x="${node.x + 14}" y="${node.y + 40}" fill="${color}" font-family="Arial" font-size="9">${esc(definition.name.toUpperCase())}</text></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${right - left} ${bottom - top}" width="${right - left}" height="${bottom - top}"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#79d2c7"/></marker></defs><rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" fill="#17141f"/>${edges}${nodes}</svg>`;
}

function download(name, content, mime) { const url = URL.createObjectURL(new Blob([content], { type: mime })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 500); }

function Layout({ graph, mode }) {
  const byId = Object.fromEntries(graph.nodes.map((node) => [node.id, node]));
  const children = {}; const childIds = new Set();
  graph.edges.filter((edge) => edge.kind === 'hierarchy').forEach((edge) => { (children[edge.source_id] ||= []).push(edge.target_id); childIds.add(edge.target_id); });
  const roots = graph.nodes.filter((node) => !childIds.has(node.id)); if (!roots.length) return graph;
  const nodes = graph.nodes.map((node) => ({ ...node })); const result = Object.fromEntries(nodes.map((node) => [node.id, node]));
  if (mode === 'radial') {
    const root = roots[0]; result[root.id].x = 0; result[root.id].y = 0; const queue = [{ id: root.id, depth: 0 }]; const levels = {};
    while (queue.length) { const item = queue.shift(); (levels[item.depth] ||= []).push(item.id); (children[item.id] || []).forEach((id) => queue.push({ id, depth: item.depth + 1 })); }
    Object.entries(levels).forEach(([depthText, ids]) => { const depth = Number(depthText); if (!depth) return; ids.forEach((id, index) => { const angle = (Math.PI * 2 * index) / ids.length - Math.PI / 2; result[id].x = Math.cos(angle) * depth * 280; result[id].y = Math.sin(angle) * depth * 210; }); });
  } else {
    let cursor = 0;
    const place = (id, depth) => { const kids = children[id] || []; if (!kids.length) { result[id].y = cursor * 100; cursor += 1; } else { kids.forEach((child) => place(child, depth + 1)); result[id].y = (result[kids[0]].y + result[kids[kids.length - 1]].y) / 2; } result[id].x = depth * 280; };
    roots.forEach((root) => { place(root.id, 0); cursor += 1; });
  }
  return { ...graph, nodes };
}

function Library() {
  const [maps, setMaps] = useState([]); const [librarySearch,setLibrarySearch]=useState(''); const [error, setError] = useState(''); const inputRef = useRef();
  const load = useCallback(() => api('/maps').then(async ({ maps: items }) => {setMaps(items);const recent=await window.launcherLast?.('mind-maps');if(recent&&items.some(item=>item.id===recent.id)){location.replace(recent.url);return;}if(!location.search){try{const last=JSON.parse(localStorage.getItem('dashboard.workspace.last.v1.'+document.body.dataset.owner)||'{}')['/tools/mindmaps'];if(items.some(item=>item.id===last))location.replace('/tools/mindmaps/'+last);}catch(_){}}}).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const create = (kind = 'Blank') => { location.href='/tools/mindmaps/new?template='+encodeURIComponent(kind); };
  const remove = async (map) => { if (confirm(`Delete “${map.name}”? This cannot be undone.`)) { await api(`/maps/${map.id}`, { method: 'DELETE' }); load(); } };
  const duplicate = async (map) => { const { map: copy } = await api(`/maps/${map.id}/duplicate`, { method: 'POST' }); location.href = `/tools/mindmaps/${copy.id}`; };
  const importMap = async (event) => { const file = event.target.files?.[0]; if (!file) return; try { const document = JSON.parse(await file.text()); const { map } = await api('/maps/import', { method: 'POST', body: JSON.stringify({ map: document.map || document }) }); location.href = `/tools/mindmaps/${map.id}`; } catch (e) { setError(`Could not import that map: ${e.message}`); } finally { event.target.value = ''; } };
  return <main className="mind-library"><div className="library-heading"><div><h1 className="sr-only">Mind Maps</h1></div><div className="library-actions"><button className="primary" onClick={() => create()}>+ New map</button><details className="workspace-more"><summary>More</summary><div><button className="secondary" onClick={() => inputRef.current.click()}>Import JSON</button></div></details><input ref={inputRef} type="file" accept="application/json,.json,.mindmap" hidden onChange={importMap} /></div></div>{error ? <p className="error">{error}</p> : null}<details className="template-section"><summary>Start from a template</summary><div className="templates">{['Blank', 'Brainstorm', 'Project Planning', 'Research', 'Decision Map', 'Concept Map'].map((kind) => <button key={kind} className="template" onClick={() => create(kind)}><span>⌘</span><strong>{kind}</strong><small>{kind === 'Blank' ? 'A clean canvas' : 'A focused starting structure'}</small></button>)}</div></details><section className="map-section"><h2>Your maps</h2><input type="search" aria-label="Find a map" placeholder="Find a map" value={librarySearch} onChange={e=>setLibrarySearch(e.target.value)}/>{maps.length ? <div className="map-grid">{maps.filter(map=>(map.name+' '+map.description).toLowerCase().includes(librarySearch.toLowerCase())).map((map) => <article className="map-card" key={map.id}><a href={`/tools/mindmaps/${map.id}`}><p className="eyebrow">{map.layout_mode}</p><h3>{map.name}</h3><p>{map.description || 'No description yet.'}</p><small>Updated {new Date(map.updated_at).toLocaleString()}</small></a><details className="workspace-more"><summary>More</summary><div><button onClick={() => duplicate(map)}>Duplicate</button><a href={`/tools/mindmaps/api/maps/${map.id}/export`}>JSON</a><button className="danger-link" onClick={() => remove(map)}>Delete</button></div></details></article>)}</div> : <div className="empty-map"><h3>No maps yet</h3><p>Start a blank map or choose a template above.</p></div>}</section></main>;
}

function Editor() {
  const root = document.getElementById('mindmap-root'); const initialId = root.dataset.mapId;
  const [measured,setMeasured]=useState({});const flowRef=useRef(null);
  const touchPrimary = usePhone('(pointer: coarse)');
  const phone=usePhone(),[detailsOpen,setDetailsOpen]=useState(false),[connecting,setConnecting]=useState(null),[clipboardReady,setClipboardReady]=useState(false);
  const closeDetails=()=>{setDetailsOpen(false);document.querySelector('.mind-details-toggle')?.focus();};
  useEffect(()=>{
    if(!phone)return;
    const header=document.querySelector('body>header');
    const size=()=>{const height=Math.abs((visualViewport?.scale||1)-1)<.01?(visualViewport?.height||innerHeight):innerHeight;document.body.classList.toggle('mind-short-viewport',height<500);root.style.setProperty('--mind-site-header-height',(header?.getBoundingClientRect().height||0)+'px');};
    const observer=new ResizeObserver(size);if(header)observer.observe(header);visualViewport?.addEventListener('resize',size);window.addEventListener('resize',size);size();
    return()=>{observer.disconnect();visualViewport?.removeEventListener('resize',size);window.removeEventListener('resize',size);document.body.classList.remove('mind-short-viewport');root.style.removeProperty('--mind-site-header-height');};
  },[phone]);
  const [publishing,setPublishing]=useState(false),publishingRef=useRef(false);
  const [mapId, setMapId] = useState(initialId); const [graph, setGraph] = useState(null); const [selection, setSelection] = useState({ nodes: [], edges: [] }); const [search, setSearch] = useState(''); const [revealed, setRevealed] = useState(new Set()); const [connectKind, setConnectKind] = useState('auto'); const [status, setStatus] = useState('Loading…'); const [error, setError] = useState(''); const [settings, setSettings] = useState({ minimap: true, grid: true, snap: false, default_node_type: 'idea' }); const [settingsOpen, setSettingsOpen] = useState(root.dataset.openSettings === 'true'); const [context, setContext] = useState(null); const [flow, setFlow] = useState(null);
  useEffect(()=>{if(settingsOpen)setDetailsOpen(true);},[settingsOpen]);
  useEffect(()=>{if(!mapId||mapId==='new')return;try{const key='dashboard.workspace.last.v1.'+document.body.dataset.owner,last=JSON.parse(localStorage.getItem(key)||'{}');last['/tools/mindmaps']=mapId;localStorage.setItem(key,JSON.stringify(last));}catch(_){}},[mapId]);
  useEffect(()=>{if(mapId&&mapId!=='new')window.recordLauncherVisit?.('mind-maps',mapId);},[mapId]);
  useEffect(()=>{
    if(!phone||!flow)return;
    const canvas=root.querySelector('.react-flow');if(!canvas)return;let prior=canvas.getBoundingClientRect();
    const observer=new ResizeObserver(()=>{const next=canvas.getBoundingClientRect();if(prior.width&&prior.height&&next.width&&next.height&&(prior.width!==next.width||prior.height!==next.height)){const viewport=flow.getViewport();flow.setViewport({...viewport,x:viewport.x+(next.width-prior.width)/2,y:viewport.y+(next.height-prior.height)/2});}prior=next;});observer.observe(canvas);return()=>observer.disconnect();
  },[phone,flow]);
  const savedFingerprint=useRef(''),saveQueue=useRef(Promise.resolve()),savingRef=useRef(false),serverRevision=useRef(null),conflictRef=useRef(false),resumeRef=useRef(null),resumeHost=useRef(null);
  const [conflict,setConflict]=useState(false),[saveAttempt,setSaveAttempt]=useState(0);
  const fingerprint=mapFingerprint;
  const recoveryRef=useRef(null),draftHost=useRef(null),recoveryHoldRef=useRef(false),initialDraftFingerprint=useRef(''),retiredRecovery=useRef([]);
  const [recoveryHold,setRecoveryHold]=useState(false);
  const graphVersion=useMemo(()=>graph?fingerprint(graph):'',[graph]);
  const graphRef = useRef(graph); const history = useRef({ past: [], future: [] }); const loaded = useRef(false); const dragStart = useRef(null); const clipboard = useRef(null);
  useEffect(() => { graphRef.current = graph; }, [graph]);
  const load = useCallback(async () => { try { const [settingsResult, mapResult] = await Promise.all([api('/settings'), initialId === 'new' ? Promise.resolve({map:graphTemplate(new URLSearchParams(location.search).get('template')||'Blank')}) : api(`/maps/${initialId}`)]); setSettings({ minimap: true, grid: true, snap: false, default_node_type: 'idea', ...settingsResult.settings }); const item = mapResult.map;serverRevision.current=item.revision??null;conflictRef.current=false;setConflict(false); setMapId(item.id||'new'); savedFingerprint.current=item.id?fingerprint(item):''; initialDraftFingerprint.current=fingerprint(item); setGraph(item); setStatus(item.id?'Saved':'Unsaved draft'); loaded.current = true; } catch (e) { setError(e.message); setStatus('Offline'); } }, [initialId]);
  useEffect(() => { load(); }, [load]);
  useEffect(()=>{
    if(!graph || !loaded.current || !draftHost.current)return;
    const recovery=window.WidgetDeckDrafts?.create({id:'mind-map',resource:String(mapId),host:draftHost.current,title:'Recover map edits',
      canRestore:()=>!savingRef.current && !publishingRef.current,
      base:()=>savedFingerprint.current,read:()=>graphRef.current,
      dirty:()=>fingerprint(graphRef.current)!==(mapId==='new'?initialDraftFingerprint.current:savedFingerprint.current),
      validate:value=>typeof value?.name==='string' && Array.isArray(value.nodes) && value.nodes.every(node=>node && typeof node.id==='string' && typeof node.title==='string' && Number.isFinite(node.x) && Number.isFinite(node.y)) && Array.isArray(value.edges) && value.edges.every(edge=>edge && typeof edge.id==='string' && typeof edge.source_id==='string' && typeof edge.target_id==='string'),
      restore:value=>{recoveryHoldRef.current=true;setRecoveryHold(true);setGraph(value);requestAnimationFrame(()=>flowRef.current?.fitView({padding:.2,duration:0}));setStatus('Recovered draft — review before saving');}
    });
    recoveryRef.current=recovery;
    return()=>{recovery?.dispose();if(recoveryRef.current===recovery)recoveryRef.current=null;};
  },[mapId,Boolean(graph)]);
  useEffect(()=>{if(graph && loaded.current)recoveryRef.current?.changed();},[graphVersion,mapId]);
  useEffect(()=>{
    if(!graph || !loaded.current || mapId==='new' || !resumeHost.current)return;
    const registration=window.WidgetDeckRuntime?.registerResume?.({id:'mind-map',title:'Mind map',host:resumeHost.current,
      identity:()=>mapId,version:()=>serverRevision.current,
      isDirty:()=>savingRef.current || publishingRef.current || recoveryHoldRef.current || conflictRef.current || fingerprint(graphRef.current)!==savedFingerprint.current,
      load:({signal})=>api(`/maps/${mapId}`,{signal}),
      apply:({map})=>{
        const next=fingerprint(map),changed=next!==savedFingerprint.current;
        serverRevision.current=map.revision??null;savedFingerprint.current=next;graphRef.current=map;setGraph(map);
        if(changed)history.current={past:[],future:[]};
        conflictRef.current=false;setConflict(false);setError('');setStatus('Saved');recoveryRef.current?.refresh();
      }
    });
    resumeRef.current=registration;
    return()=>{registration?.dispose();if(resumeRef.current===registration)resumeRef.current=null;};
  },[mapId,Boolean(graph)]);
  useEffect(()=>{const warn=e=>{if(loaded.current&&(savingRef.current||fingerprint(graphRef.current)!==savedFingerprint.current)){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[]);
  const publish=async()=>{if(publishingRef.current)return;publishingRef.current=true;setPublishing(true);try{const snapshot=graphRef.current;const {map}=await api('/maps',{method:'POST',body:JSON.stringify(snapshot)});serverRevision.current=map.revision??null;conflictRef.current=false;setConflict(false);savedFingerprint.current=fingerprint(snapshot);initialDraftFingerprint.current=savedFingerprint.current;if(fingerprint(graphRef.current)===savedFingerprint.current)recoveryRef.current?.clear();else{if(recoveryRef.current)retiredRecovery.current.push(recoveryRef.current);recoveryRef.current?.capture();}recoveryHoldRef.current=false;setRecoveryHold(false);setMapId(map.id);window.history.replaceState(null,'','/tools/mindmaps/'+map.id);setStatus('Saved');}catch(e){setError(e.message);}finally{publishingRef.current=false;setPublishing(false);}};
  const record = useCallback((before, after) => { history.current.past.push(before); if (history.current.past.length > 100) history.current.past.shift(); history.current.future = []; setGraph(after); }, []);
  const mutate = useCallback((fn) => { const before = structuredClone(graphRef.current); const after = fn(structuredClone(before)); record(before, after); }, [record]);
  const createType = (definition, nodeId) => mutate(current => {
    current.settings = { ...current.settings, node_types: [...(current.settings?.node_types || []), definition] };
    const node = current.nodes.find(item => item.id === nodeId);
    if (node) node.type = definition.id;
    return current;
  });
  const updateNode = (id, changes) => mutate((current) => ({ ...current, nodes: current.nodes.map((node) => node.id === id ? { ...node, ...changes } : node) }));
  const addNode = useCallback((parentId = null, position = null) => { mutate((current) => { const parent = current.nodes.find((node) => node.id === parentId); const node = newNode('New idea', position?.x ?? ((parent?.x || 0) + 280), position?.y ?? ((parent?.y || 0) + 100), settings.default_node_type || 'idea'); setSelection({nodes:[{id:node.id}],edges:[]});if(phone)flowRef.current?.setCenter(node.x+node.width/2,node.y+node.height/2,{zoom:1,duration:0}); return { ...current, nodes: [...current.nodes, node], edges: parent ? [...current.edges, { id: uid(), source_id: parent.id, target_id: node.id, kind: 'hierarchy', label: '', directed: true }] : current.edges }; }); }, [mutate, settings.default_node_type,phone]);
  const addFromToolbar = () => {
    const pane = root.querySelector('.react-flow__pane')?.getBoundingClientRect();
    if (!pane || !flow) return addNode();
    const center = flow.screenToFlowPosition({ x: pane.left + pane.width / 2, y: pane.top + pane.height / 2 });
    const width = 180, height = 44;
    const position = { x: center.x - width / 2, y: center.y - height / 2 };
    const occupied = graphRef.current.nodes.filter(node =>
      node.x < position.x + width + 12 && node.x + node.width + 12 > position.x);
    // Try rows alternately below and above the center before panning to a new row.
    for (let row = 0; ; row++) {
      position.y = center.y - height / 2 + Math.ceil(row / 2) * (row % 2 ? 80 : -80);
      if (!occupied.some(node => node.y < position.y + height + 12 &&
          node.y + (measured[node.id]?.height || node.height) + 12 > position.y)) break;
    }
    addNode(null, position);
    if (!phone && Math.abs(position.y - center.y) + height > pane.height / (2 * flow.getZoom())) {
      flow.setCenter(center.x, position.y + height / 2, { zoom: flow.getZoom() });
    }
  };
  const parentFor = (id) => graphRef.current.edges.find((edge) => edge.kind === 'hierarchy' && edge.target_id === id)?.source_id;
  const addSibling = (id=selection.nodes[0]?.id) => { const selected = graphRef.current.nodes.find(node=>node.id===id); if (!selected) return addNode(); const parent = parentFor(selected.id); addNode(parent, { x: selected.x, y: selected.y + 100 }); };
  const toggleCollapse = useCallback((id) => updateNode(id, { collapsed: !graphRef.current.nodes.find((node) => node.id === id)?.collapsed }), []);
  const removeSelection = () => mutate((current) => { const ids = descendants(current, selection.nodes.map((node) => node.id)); const edgeIds = new Set(selection.edges.map((edge) => edge.id)); return { ...current, nodes: current.nodes.filter((node) => !ids.has(node.id)), edges: current.edges.filter((edge) => !ids.has(edge.source_id) && !ids.has(edge.target_id) && !edgeIds.has(edge.id)) }; });
  const undo = useCallback(() => { const state = history.current; if (!state.past.length) return; const prior = state.past.pop(); state.future.push(structuredClone(graphRef.current)); setGraph(prior); }, []);
  const redo = useCallback(() => { const state = history.current; if (!state.future.length) return; const next = state.future.pop(); state.past.push(structuredClone(graphRef.current)); setGraph(next); }, []);
  const copySelection=()=>{const ids=descendants(graphRef.current,selection.nodes.map(node=>node.id));if(!ids.size)return;clipboard.current=structuredClone({nodes:graphRef.current.nodes.filter(node=>ids.has(node.id)),edges:graphRef.current.edges.filter(edge=>ids.has(edge.source_id)&&ids.has(edge.target_id))});setClipboardReady(true);};
  const pasteSelection=()=>{if(!clipboard.current?.nodes.length)return;mutate(current=>{const ids=Object.fromEntries(clipboard.current.nodes.map(node=>[node.id,uid()]));setSelection({nodes:clipboard.current.nodes.map(node=>({id:ids[node.id]})),edges:[]});return {...current,nodes:[...current.nodes,...clipboard.current.nodes.map(node=>({...node,id:ids[node.id],x:node.x+45,y:node.y+45}))],edges:[...current.edges,...clipboard.current.edges.map(edge=>({...edge,id:uid(),source_id:ids[edge.source_id],target_id:ids[edge.target_id]}))]};});};
  useEffect(()=>{const copy=event=>{if(!(event.metaKey||event.ctrlKey)||event.key.toLowerCase()!=='c'||event.target.matches('input,textarea,select,[contenteditable="true"]'))return;if(!selection.nodes.length)return;copySelection();event.preventDefault();event.stopImmediatePropagation();};window.addEventListener('keydown',copy,true);return()=>window.removeEventListener('keydown',copy,true);},[selection]);
  useEffect(() => { const keydown = (event) => { const target = event.target; if (target.matches('input, textarea, select, [contenteditable="true"], button, a, summary')||!target.closest('.canvas')) return; const modifier = event.metaKey || event.ctrlKey; if (modifier && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); } else if (modifier && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); } else if (modifier && event.key.toLowerCase() === 'c') { const ids = new Set(selection.nodes.map((node) => node.id)); clipboard.current = { nodes: graphRef.current.nodes.filter((node) => ids.has(node.id)), edges: graphRef.current.edges.filter((edge) => ids.has(edge.source_id) && ids.has(edge.target_id)) }; } else if (modifier && event.key.toLowerCase() === 'v' && clipboard.current?.nodes.length) { event.preventDefault(); pasteSelection(); } else if (event.key === 'Enter') { event.preventDefault(); addSibling(); } else if (event.key === 'Tab') { event.preventDefault(); if (event.shiftKey) { const parent = selection.nodes[0] && parentFor(selection.nodes[0].id); if (parent) setSelection({ nodes: [{ id: parent }], edges: [] }); } else addNode(selection.nodes[0]?.id); } else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); removeSelection(); } else if (event.key === 'F2') { event.preventDefault(); document.querySelector('.detail-title')?.focus(); } }; window.addEventListener('keydown', keydown); return () => window.removeEventListener('keydown', keydown); }, [addNode, addSibling, mutate, redo, removeSelection, selection, undo]);
  useEffect(() => {
    if(!graph||!loaded.current||mapId==='new'||recoveryHoldRef.current||conflictRef.current||fingerprint(graph)===savedFingerprint.current)return;
    setStatus('Unsaved changes');
    const timer=setTimeout(()=>{
      saveQueue.current=saveQueue.current.then(async()=>{
        if(recoveryHoldRef.current||conflictRef.current)return;
        const snapshot=graphRef.current,version=fingerprint(snapshot);
        if(version===savedFingerprint.current)return;
        savingRef.current=true;setStatus('Saving…');
        try{const result=await api(`/maps/${mapId}`,{method:'PUT',body:JSON.stringify({...snapshot,...(serverRevision.current===null?{}:{revision:serverRevision.current})})});serverRevision.current=result.map.revision??null;savedFingerprint.current=version;if(fingerprint(graphRef.current)===version){recoveryRef.current?.clear();retiredRecovery.current.forEach(recovery=>recovery.clear());retiredRecovery.current=[];resumeRef.current?.fresh();}else recoveryRef.current?.capture();setStatus(fingerprint(graphRef.current)===version?'Saved':'Unsaved changes');setError('');}
        catch(e){setError(e.message);if(e.status===409){conflictRef.current=true;setConflict(true);setStatus('Conflict');recoveryRef.current?.capture();}else setStatus('Offline');}
        finally{savingRef.current=false;}
      });
    },700);
    return()=>clearTimeout(timer);
  },[graphVersion,mapId,recoveryHold,saveAttempt]);
  const onNodesChange = useCallback((changes) => { const selected=changes.filter(change=>change.type==='select');if(selected.length)setSelection(current=>{const ids=new Set(current.nodes.map(node=>node.id));for(const change of selected)change.selected?ids.add(change.id):ids.delete(change.id);return {...current,nodes:[...ids].map(id=>({id}))};}); const sizes=changes.filter(change=>change.type==='dimensions');if(sizes.length)setMeasured(current=>({...current,...Object.fromEntries(sizes.map(change=>[change.id,change.dimensions]))})); if(!changes.some(change=>['position','remove'].includes(change.type)))return;setGraph((current) => { if (!current) return current; const flowNodes = current.nodes.map((node) => ({ id: node.id, position: { x: node.x, y: node.y }, selected: selection.nodes.some((selected) => selected.id === node.id) })); const changed = applyNodeChanges(changes, flowNodes); return { ...current, nodes: current.nodes.map((node) => { const found = changed.find((item) => item.id === node.id); return found ? { ...node, x: found.position.x, y: found.position.y } : node; }).filter((node) => !changes.some((change) => change.type === 'remove' && change.id === node.id)), edges: current.edges.filter((edge) => !changes.some((change) => change.type === 'remove' && (change.id === edge.source_id || change.id === edge.target_id))) }; }); }, [selection]);
  const onEdgesChange = useCallback((changes) => { const selected=changes.filter(change=>change.type==='select');if(selected.length)setSelection(current=>{const ids=new Set(current.edges.map(edge=>edge.id));for(const change of selected)change.selected?ids.add(change.id):ids.delete(change.id);return {...current,edges:[...ids].map(id=>({id}))};}); if(!changes.some(change=>change.type==='remove'))return;setGraph((current) => { const flowEdges = current.edges.map((edge) => ({ id: edge.id, source: edge.source_id, target: edge.target_id, selected: selection.edges.some((selected) => selected.id === edge.id) })); const changed = applyEdgeChanges(changes, flowEdges); return { ...current, edges: current.edges.filter((edge) => changed.some((item) => item.id === edge.id)) }; }); }, [selection]);
  const onConnect = useCallback(({ source, target }) => {
    if (!source || !target || source === target) return;
    const edges = graphRef.current.edges;
    if (connectKind === 'auto' && edges.some(edge => edge.source_id === source && edge.target_id === target)) return;
    try {
      const kind = connectionKind(edges, source, target, connectKind);
      const edge = { id: uid(), source_id: source, target_id: target, kind, label: '', directed: connectKind !== 'relation' };
      mutate(current => ({ ...current, edges: [...current.edges, edge] }));
    } catch (error) { setError(error.message); }
  }, [connectKind, mutate]);

  const finishConnection = useCallback((event, state) => {
    // React Flow already handled a drop on a compatible handle.
    if (state.isValid || !state.fromNode) return;
    const point = event.changedTouches?.[0] ?? event;
    const target = document.elementFromPoint(point.clientX, point.clientY)?.closest('.react-flow__node')?.dataset.id;
    if (!target) return;
    const start = state.fromNode.id;
    onConnect(state.fromHandle?.type === 'target'
      ? { source: target, target: start } : { source: start, target });
  }, [onConnect]);

  const updateEdge = (edge, changes) => {
    if (changes.kind === 'hierarchy' && edge.kind !== 'hierarchy') {
      try {
        connectionKind(graphRef.current.edges, edge.source_id, edge.target_id, 'hierarchy');
      } catch (error) { setError(error.message); return; }
    }
    mutate(current => ({ ...current, edges: current.edges.map(item =>
      item.id === edge.id ? { ...item, ...changes } : item) }));
  };
  const applyLayout = (mode) => { if (mode === 'freeform') return mutate((current) => ({ ...current, layout_mode: 'freeform' })); mutate((current) => ({ ...Layout({ ...current, layout_mode: mode }, mode), layout_mode: mode })); setTimeout(() => flow?.fitView({ padding: .2, duration: 250 }), 0); };
  const find = () => { const term = search.trim().toLowerCase(); const target = graph.nodes.find((node) => `${node.title} ${node.description} ${node.metadata?.url || ''}`.toLowerCase().includes(term)); if (!target) return; const parents = {}; graph.edges.filter((edge) => edge.kind === 'hierarchy').forEach((edge) => parents[edge.target_id] = edge.source_id); const path = new Set([target.id]); let cursor = target.id; while (parents[cursor]) { cursor = parents[cursor]; path.add(cursor); } setRevealed(path); flow?.setCenter(target.x + target.width / 2, target.y + target.height / 2, { zoom: 1.15, duration: 250 }); };
  const exportMap = (kind) => { const svg = exportSvg(graph); if (kind === 'svg') return download(`${graph.name || 'mind-map'}.svg`, svg, 'image/svg+xml'); const image = new Image(); const blob = new Blob([svg], { type: 'image/svg+xml' }); const url = URL.createObjectURL(blob); image.onload = () => { const canvas = document.createElement('canvas'); canvas.width = image.width * 2; canvas.height = image.height * 2; canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height); canvas.toBlob((png) => { download(`${graph.name || 'mind-map'}.png`, png, 'image/png'); URL.revokeObjectURL(url); }); }; image.src = url; };
  const saveSettings = async (next) => { setSettings(next); try { await api('/settings', { method: 'PUT', body: JSON.stringify(next) }); } catch (e) { setError(e.message); } };
  const visible=useMemo(()=>graph?toFlow(graph,search,toggleCollapse,revealed):{nodes:[],edges:[]},[graph,search,toggleCollapse,revealed]);
  if (!graph) return <main className="mind-loading">{error || 'Loading mind map…'}</main>;
  const flowNodes=visible.nodes.map(node=>({...node,measured:measured[node.id],selected:selection.nodes.some(selected=>selected.id===node.id)}));const flowEdges=visible.edges.map(edge=>({...edge,selected:selection.edges.some(selected=>selected.id===edge.id)})); const selectedId = selection.nodes[0]?.id; const selectedNode = graph.nodes.find((node) => node.id === selectedId); const selectedEdge = selection.edges[0] && graph.edges.find((edge) => edge.id === selection.edges[0].id);
  return <main className={`mind-editor ${phone?'mind-phone':''}`} onClick={() => context && setContext(null)}><header className="editor-toolbar"><a className="back-link" href="/tools/mindmaps?library=1">← Maps</a><input className="map-name" value={graph.name} onChange={(event) => mutate((current) => ({ ...current, name: event.target.value }))} aria-label="Map name" /><span role="status" aria-live="polite" className={`save-status ${status === 'Offline' ? 'offline' : ''}`}>{status}</span><div className="tool-actions">
      <button className="primary" onClick={addFromToolbar}>Add node</button>
      {status==='Offline' && !conflict && mapId!=='new'?<button className="primary" onClick={()=>setSaveAttempt(value=>value+1)}>Retry save</button>:null}{conflict?<a className="secondary" href={'/tools/mindmaps/'+mapId} target="_blank" rel="noopener noreferrer">Open saved version</a>:null}{recoveryHold && mapId!=='new'?<button className="primary" onClick={()=>{recoveryHoldRef.current=false;setRecoveryHold(false);}}>Save recovered changes</button>:null}{mapId==='new'?<button className="primary" disabled={publishing} onClick={publish}>Save new map</button>:null}<button className="mind-details-toggle" aria-expanded={detailsOpen} onClick={()=>setDetailsOpen(value=>!value)}>Details</button><button onClick={undo} disabled={!history.current.past.length}>Undo</button><button onClick={redo} disabled={!history.current.future.length}>Redo</button><details className="workspace-more"><summary>More</summary><div><button onClick={() => applyLayout('mindmap')}>Arrange tree</button><button onClick={() => applyLayout('radial')}>Arrange radial</button><button onClick={() => applyLayout('freeform')}>Freeform</button><button onClick={() => exportMap('svg')}>SVG</button><button onClick={() => exportMap('png')}>PNG</button><button onClick={() => setSettingsOpen(!settingsOpen)}>Settings</button></div></details></div></header><div ref={draftHost} className="mind-recovery-host" /><div ref={resumeHost} className="mind-resume-host" />{error ? <div className="editor-error">{error}<button onClick={() => setError('')}>×</button></div> : null}<div className="editor-body"><aside className={`detail-panel ${detailsOpen?'is-open':''}`} aria-label="Map details"><button className="mind-detail-close" onClick={closeDetails}>Done</button><div className="search-box"><input value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && find()} placeholder="Search this map…" /><button onClick={find}>Find</button></div><div className="connection-mode" role="group" aria-label="Draw connections">
      <span>Draw</span>
      {['auto', 'hierarchy', 'relation'].map(kind =>
        <button key={kind} aria-pressed={connectKind === kind} className={connectKind === kind ? 'selected' : ''}
          onClick={() => setConnectKind(kind)}>{kind[0].toUpperCase() + kind.slice(1)}</button>)}
    </div>{selectedNode ? <NodeDetail key={selectedNode.id} node={selectedNode} graph={graph} createType={createType} updateNode={updateNode} deleteNode={removeSelection} /> : selectedEdge ? <EdgeDetail edge={selectedEdge} update={changes => updateEdge(selectedEdge, changes)} remove={removeSelection} /> : <div className="panel-empty"><h2>Start mapping</h2><p>Drag a connector to another node. Auto creates a parent link when possible and a reference otherwise.</p>{!touchPrimary && <p>Left-drag the canvas to select an area. Right-drag to pan.</p>}<p>Select a node for its details. Press <kbd>Tab</kbd> to create a child or double-click the canvas for a new idea. Escape returns keyboard focus to the toolbar.</p><NewType graph={graph} createType={createType} /></div>}{settingsOpen ? <SettingsPanel settings={settings} save={saveSettings} close={() => setSettingsOpen(false)} /> : null}</aside><section className="canvas" tabIndex={0} aria-label="Mind map canvas" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();document.querySelector('.back-link')?.focus();}}}>{phone?<div className="mind-touch-actions" aria-label="Selection actions"><button onClick={()=>addNode(selectedId)}>Add child</button><button onClick={()=>addSibling()}>Add sibling</button><button disabled={!selectedId} onClick={()=>{setConnecting(selectedId);setDetailsOpen(false);}}>Connect</button><button disabled={!flowNodes.some(node=>node.id===selectedId && node.data.hasChildren)} onClick={()=>toggleCollapse(selectedId)}>{selectedNode?.collapsed?'Expand':'Collapse'}</button><button disabled={!selectedId} onClick={copySelection}>Copy</button><button disabled={!clipboardReady} onClick={pasteSelection}>Paste</button><button disabled={!selectedId&&!selectedEdge} onClick={removeSelection}>Delete selection</button></div>:null}{connecting?<div className="mind-connect-prompt" role="status">Tap a target node. <select aria-label="Connection kind" value={connectKind} onChange={event=>setConnectKind(event.target.value)}><option value="auto">Auto</option><option value="hierarchy">Hierarchy</option><option value="relation">Relation</option></select><button onClick={()=>setConnecting(null)}>Cancel connection</button></div>:null}<ReactFlowProvider><ReactFlow
    selectionOnDrag={!touchPrimary}
    panOnDrag={touchPrimary ? true : [1, 2]}
    onPaneContextMenu={event => event.preventDefault()}
    onlyRenderVisibleElements nodes={flowNodes} edges={flowEdges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onConnectEnd={finishConnection} onInit={instance=>{flowRef.current=instance;setFlow(instance);}} onEdgeClick={(_,edge)=>{if(phone)setSelection({nodes:[],edges:[edge]});}} onPaneClick={()=>{if(phone&&!connecting)setSelection({nodes:[],edges:[]});}} onNodeClick={(_,node)=>{if(connecting){onConnect({source:connecting,target:node.id});setConnecting(null);}else if(phone)setSelection({nodes:[node],edges:[]});}} onNodeDragStart={() => { dragStart.current = structuredClone(graphRef.current); }} onNodeDragStop={() => { if (dragStart.current) { history.current.past.push(dragStart.current); if (history.current.past.length > 100) history.current.past.shift(); history.current.future = []; dragStart.current = null; } }} onNodeDoubleClick={(_, node) => {setSelection({ nodes: [node], edges: [] });setDetailsOpen(true);}} onNodeContextMenu={(event, node) => { event.preventDefault(); setContext({ x: event.clientX, y: event.clientY, node }); }} onPaneDoubleClick={(event) => { const point = flow?.screenToFlowPosition({ x: event.clientX, y: event.clientY }); addNode(null, point); }} fitView snapToGrid={settings.snap} snapGrid={[20, 20]} deleteKeyCode={null} panOnScroll><Background gap={20} size={1} color="#514861" style={{ opacity: settings.grid ? 1 : 0 }} /><Controls showInteractive={false} />{settings.minimap && !phone ? <MiniMap nodeColor={(node) => nodeColor(node.data, node.data.definition)} /> : null}</ReactFlow></ReactFlowProvider></section></div>{context ? <div className="node-menu" style={{ left: context.x, top: context.y }} onClick={(event) => event.stopPropagation()}><button onClick={() => { addNode(context.node.id); setContext(null); }}>Add child</button><button onClick={() => { setSelection({ nodes: [context.node], edges: [] }); addSibling(context.node.id); setContext(null); }}>Add sibling</button>{context.node.data.hasChildren && <button onClick={() => { toggleCollapse(context.node.id); setContext(null); }}>{context.node.data.collapsed ? 'Expand branch' : 'Collapse branch'}</button>}<button className="danger-link" onClick={() => { setSelection({ nodes: [context.node], edges: [] }); removeSelection(); setContext(null); }}>Delete node</button></div> : null}</main>;
}

function NewType({ graph, createType, nodeId }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#79d2c7');
  const trimmed = name.trim();
  const duplicate = mapTypes(graph).some(item => item.name.trim().toLowerCase() === trimmed.toLowerCase());
  if (!open) return <button type="button" className="new-type" onClick={() => setOpen(true)}>+ New node type</button>;
  return <form className="type-form" onSubmit={event => {
    event.preventDefault();
    if (!trimmed || duplicate) return;
    createType({ id: 'custom-' + uid(), name: trimmed, color }, nodeId);
    setName('');
    setOpen(false);
  }}>
    <strong>New type for this map</strong>
    <label>Type name<input autoFocus required maxLength={40} value={name} onChange={event => setName(event.target.value)} /></label>
    {duplicate && <span role="alert">That type name is already in use.</span>}
    <label>Type color<input type="color" value={color} onChange={event => setColor(event.target.value)} /></label>
    <div><button className="primary" disabled={!trimmed || duplicate}>{nodeId ? 'Create and apply' : 'Create type'}</button>
      <button type="button" onClick={() => { setName(''); setOpen(false); }}>Cancel</button></div>
  </form>;
}

function NodeDetail({ node, graph, createType, updateNode, deleteNode }) {
  const metadata = node.metadata || {};
  const definitions = mapTypes(graph);
  const definition = definitions.find(item => item.id === node.type) || builtins[0];
  const resetAccent = () => {
    const style_override = { ...node.style_override };
    delete style_override.accent;
    updateNode(node.id, { style_override });
  };
  return <div className="node-detail">
    <p className="eyebrow">NODE DETAILS</p>
    <label>Title<input className="detail-title" value={node.title} onChange={event => updateNode(node.id, { title: event.target.value })} /></label>
    <label>Type<select value={node.type} onChange={event => updateNode(node.id, { type: event.target.value })}>
      {definitions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <NewType graph={graph} createType={createType} nodeId={node.id} />
    <label>Notes<textarea aria-label="Notes" value={node.description} onChange={event => updateNode(node.id, { description: event.target.value })} placeholder="A little context, not a whole document." /></label>
    <label>Link<input value={metadata.url || ''} placeholder="https://…" onChange={event => updateNode(node.id, { metadata: { ...metadata, url: event.target.value } })} /></label>
    <label>Accent color<input type="color" value={nodeColor(node, definition)} onChange={event => updateNode(node.id, { style_override: { ...node.style_override, accent: event.target.value } })} /></label>
    {node.style_override?.accent && <button onClick={resetAccent}>Use type color</button>}
    <button className="danger-button" onClick={deleteNode}>Delete node</button>
  </div>;
}

function EdgeDetail({ edge, update, remove }) { return <div className="node-detail"><p className="eyebrow">CONNECTION</p><label>Kind<select value={edge.kind} onChange={(event) => update({ kind: event.target.value, directed: event.target.value === 'hierarchy' ? true : edge.directed })}><option value="hierarchy">Hierarchy</option><option value="relation">Relation</option></select></label><label>Label<input value={edge.label} onChange={(event) => update({ label: event.target.value })} placeholder="Optional label" /></label>{edge.kind === 'relation' ? <label className="check-label"><input type="checkbox" checked={edge.directed} onChange={(event) => update({ directed: event.target.checked })} /> Directional</label> : null}<button className="danger-button" onClick={remove}>Delete connection</button></div>; }

function SettingsPanel({ settings, save, close }) { const set = (key, value) => save({ ...settings, [key]: value }); return <div className="settings-panel"><div><p className="eyebrow">MIND MAP SETTINGS</p><button onClick={close}>×</button></div><label>Default layout<select value={settings.default_layout || 'freeform'} onChange={(event) => set('default_layout', event.target.value)}><option value="freeform">Freeform</option><option value="mindmap">Mind map</option><option value="radial">Radial</option></select></label><label>Default node type<select value={settings.default_node_type || 'idea'} onChange={(event) => set('default_node_type', event.target.value)}>{types.map((type) => <option key={type} value={type}>{typeLabels[type]}</option>)}</select></label>{[['minimap', 'Show minimap'], ['grid', 'Show grid'], ['snap', 'Snap to grid']].map(([key, label]) => <label className="check-label" key={key}><input type="checkbox" checked={Boolean(settings[key])} onChange={(event) => set(key, event.target.checked)} /> {label}</label>)}</div>; }

function App() { return document.getElementById('mindmap-root').dataset.page === 'library' ? <Library /> : <Editor />; }
createRoot(document.getElementById('mindmap-root')).render(<App />);
