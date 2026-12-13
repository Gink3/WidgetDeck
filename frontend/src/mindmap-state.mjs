// Compare editable content, not server bookkeeping or object insertion order.
export function mapFingerprint(map) {
  if (!map) return '';
  const pick = (value, keys) => Object.fromEntries(keys.map(key=>[key,value[key]]));
  const content = {...pick(map,['name','description','viewport','layout_mode','settings']),
    nodes:map.nodes.map(node=>pick(node,['id','title','description','x','y','width','height','type','collapsed','metadata','style_override'])),
    edges:map.edges.map(edge=>pick(edge,['id','source_id','target_id','kind','label','directed']))};
  return JSON.stringify(content,(_,value)=>value && typeof value==='object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])) : value);
}

// Walk up from the source. A tree edge must neither replace a parent nor close a cycle.
export function connectionKind(edges, source, target, mode = 'auto') {
  if (mode === 'relation') return 'relation';
  const parents = new Map(edges.filter(edge => edge.kind === 'hierarchy')
    .map(edge => [edge.target_id, edge.source_id]));
  if (parents.has(target)) {
    if (mode === 'auto') return 'relation';
    throw new Error('This node already has a parent. Choose Auto or Relation to keep both links.');
  }
  for (let id = source; id; id = parents.get(id)) {
    if (id === target) {
      if (mode === 'auto') return 'relation';
      throw new Error('A hierarchy cannot loop back to an ancestor. Choose Auto or Relation.');
    }
  }
  return 'hierarchy';
}
