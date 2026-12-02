// GFM recognizes task lists, but not checkbox markers in table cells.
// Use AST nodes so code, links, HTML and Markdown outside tables stay unchanged.
export default function remarkTableCheckboxes() {
  return (tree, file) => {
    const source = String(file.value || "");
    function inline(parent) {
      parent.children = (parent.children || []).flatMap(node => {
        if (["emphasis", "strong", "delete"].includes(node.type)) inline(node);
        if (node.type !== "text") return [node];
        const markers = [...node.value.matchAll(/\[[ xX]\]/g)];
        if (!markers.length) return [node];
        // Source spelling distinguishes escaped brackets from real markers.
        const start = node.position?.start?.offset, end = node.position?.end?.offset;
        if (!Number.isInteger(start) || !Number.isInteger(end)) return [node];
        const raw = source.slice(start, end);
        const spellings = [...raw.matchAll(/\\?\[[ xX]\\?\]/g)];
        // Entities may decode into bracket text; they are not checkbox syntax.
        if (spellings.length !== markers.length) return [node];
        const result = [];
        let cursor = 0;
        markers.forEach((match, index) => {
          const at = match.index, after = at + match[0].length;
          const spelling = spellings[index][0];
          if (spelling.includes("\\") || (at && !/\s/.test(node.value[at - 1])) ||
              (after < node.value.length && !/\s/.test(node.value[after]))) return;
          if (at > cursor) result.push({ type: "text", value: node.value.slice(cursor, at) });
          const checked = match[0][1].toLowerCase() === "x";
          result.push({ type: "tableCheckbox", data: { hName: "input", hProperties: {
            type: "checkbox", disabled: true, checked,
          } } });
          cursor = after;
        });
        if (!cursor) return [node];
        if (cursor < node.value.length) result.push({ type: "text", value: node.value.slice(cursor) });
        return result;
      });
    }
    function visit(node) {
      if (node.type === "tableCell") inline(node);
      else for (const child of node.children || []) visit(child);
    }
    visit(tree);
  };
}
