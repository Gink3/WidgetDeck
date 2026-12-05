import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { templates } from "./wiki-utils.mjs";
import "./wiki-toolbar.css";

const paths = {
  bold: "M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z",
  italic: "M10 4h8M6 20h8M14 4 10 20",
  strike: "M17 6c-2-3-10-3-10 2 0 2 2 3 5 4m-8 0h16m-3 4c0 5-8 5-10 2",
  link: "m10 13 4-4M8 15l-2 2a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m4 1 2-2a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0",
  bullet: "M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1",
  numbered: "M10 6h11M10 12h11M10 18h11M3 3h2v6M3 9h4M3 14c4-3 5 1 1 3l-1 3h4",
  task: "M9 6h12M9 12h12M9 18h12M2 5l2 2 3-4M2 11h4v4H2zM2 18h4",
  code: "m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18",
  image: "M3 3h18v18H3zM3 17l6-7 5 6 3-3 4 5M16 7h.01",
  table: "M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18",
  plus: "M12 4v16M4 12h16",
  chevron: "m7 10 5 5 5-5",
  quote: "M4 6h6v7H5c0 3 1 4 3 5M14 6h6v7h-5c0 3 1 4 3 5",
  undo: "m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12",
  redo: "m16 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12",
};
export function EditorIcon({ name }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] || paths.plus} /></svg>;
}
export function EditorToolbar({ inTable, insert, block, formatTable, editTable, wordWrap, toggleWordWrap, macros, uploadImage, undo, redo, canUndo, canRedo }) {
  const [menu, setMenu] = useState(""), [search, setSearch] = useState(""), [textColor, setTextColor] = useState("#e57373");
  const [tableToolsOpen, setTableToolsOpen] = useState(inTable);
  useEffect(() => { setTableToolsOpen(inTable); }, [inTable]);
  const root = useRef(null), file = useRef(null);
  const imageMode = useRef("inline");
  const chooseImage = mode => { imageMode.current = mode; file.current.click(); };
  useEffect(() => {
    const close = e => { if ((e.type === "keydown" && e.key === "Escape") || (e.type === "pointerdown" && !root.current?.contains(e.target))) setMenu(""); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, []);
  useLayoutEffect(()=>{
    if(!menu)return;
    const position=()=>{
      const popup=root.current?.querySelector('.wiki-format-menu'),anchor=root.current?.querySelector('button[aria-expanded=true]');
      if(!popup || !anchor)return;
      if(!matchMedia('(max-width:900px)').matches){for(const name of ['position','left','right','top','max-height','width','box-sizing'])popup.style.removeProperty(name);return;}
      const viewport=window.visualViewport,top=viewport?.offsetTop||0,left=viewport?.offsetLeft||0,width=viewport?.width||innerWidth,height=viewport?.height||innerHeight,rect=anchor.getBoundingClientRect();
      const popupWidth=Math.min(popup.getBoundingClientRect().width,width-16),below=top+height-rect.bottom-8,above=rect.top-top-8;
      const down=below>=160 || below>=above,available=Math.max(44,Math.min(340,down?below:above));
      Object.assign(popup.style,{position:'fixed',boxSizing:'border-box',width:popupWidth+'px',left:Math.max(left+8,Math.min(rect.left,left+width-popupWidth-8))+'px',right:'auto',top:(down?rect.bottom+6:Math.max(top+8,rect.top-available-6))+'px',maxHeight:available+'px'});
    };
    position();window.addEventListener('resize',position);window.addEventListener('scroll',position,true);window.visualViewport?.addEventListener('resize',position);window.visualViewport?.addEventListener('scroll',position);
    return()=>{window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true);window.visualViewport?.removeEventListener('resize',position);window.visualViewport?.removeEventListener('scroll',position);};
  },[menu]);
  const action = fn => { fn(); setMenu(""); setSearch(""); };
  const button = (name, label, fn, disabled = false) => <button type="button" title={label} aria-label={label} disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={fn}><EditorIcon name={name} /></button>;
  const entries = [
    { name: "Link", group: "Elements", ariaLabel:"Insert link", run: () => insert("[", "](https://)", "Link text") },
    { name: "Image", group: "Elements", ariaLabel:"Insert image", run: () => chooseImage("inline") },
    { name: "Table", group: "Elements", ariaLabel:"Insert table", run: () => insert("\n\n| Column 1 | Column 2 |\n| --- | --- |\n|  |  |\n\n") },
    { name: "Inline equation", group: "Math", run: () => insert("$", "$", "E = mc^2") },
    { name: "Display equation", group: "Math", run: () => insert("\n\n$$\n", "\n$$\n\n", "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}") },
    { name: "Captioned image", group: "Elements", run: () => chooseImage("captioned") },
    { name: "Page link", group: "Wiki", run: () => insert("[[", "]]", "Page title") },
    { name: "Source citation", group: "Wiki", run: () => insert("[@", "]", "source-id") },
    { name: "Checkbox", group: "Elements", run: () => insert("[ ] ") },
    { name: "Code block", group: "Elements", run: () => insert("\n```\n", "\n```\n", "code") },
    { name: "Quote", group: "Elements", run: () => block("> ") },
    { name: "Divider", group: "Elements", run: () => insert("\n\n---\n\n") },
    ...macros.macros.map(m => ({ name: m.name, group: macros.custom.some(c => c.name === m.name) ? "Custom macros / templates" : "Macros", run: () => insert("\n" + m.content + "\n") })),
    ...Object.entries(templates).map(([name, content]) => ({ name, group: "Page templates", run: () => insert("\n" + content + "\n") })),
  ];
  return <div className="wiki-format-toolbar" data-menu-open={Boolean(menu)} ref={root} role="toolbar" aria-label="Text formatting">
    <div className="wiki-format-group">{button("undo", "Undo", undo, !canUndo)}{button("redo", "Redo", redo, !canRedo)}</div>
    <div className="wiki-format-menu-anchor wiki-desktop-format">
      <button type="button" className="wiki-format-text" aria-expanded={menu === "style"} onMouseDown={e => e.preventDefault()} onClick={() => setMenu(menu === "style" ? "" : "style")}>Normal text<EditorIcon name="chevron" /></button>
      {menu === "style" && <div className="wiki-format-menu" aria-label="Text styles">{[["Normal text", ""], ["Heading 1", "# "], ["Heading 2", "## "], ["Heading 3", "### "], ["Heading 4", "#### "]].map(([name, prefix]) => <button key={name} onMouseDown={e => e.preventDefault()} onClick={() => action(() => block(prefix))}>{name}</button>)}</div>}
    </div>
    <div className="wiki-format-group" data-format-group="emphasis">{button("bold", "Bold", () => insert("**", "**", "bold text"))}{button("italic", "Italic", () => insert("_", "_", "italic text"))}</div>
    <div className="wiki-format-menu-anchor">
      <button type="button" className="wiki-format-text" aria-label="Text color" title="Color selected text" aria-expanded={menu === "color"} onMouseDown={e => e.preventDefault()} onClick={() => setMenu(menu === "color" ? "" : "color")}>Text color<EditorIcon name="chevron" /></button>
      {menu === "color" && <div className="wiki-format-menu wiki-color-menu" aria-label="Text color options">
        <label>Choose text color<input type="color" value={textColor} onChange={e => setTextColor(e.target.value)} /></label>
        <span className="wiki-color-value">{textColor}</span>
        <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => action(() => insert(`<span style="color:${textColor}">`, "</span>", "colored text"))}>Apply color</button>
      </div>}
    </div>
    <div className="wiki-format-menu-anchor wiki-desktop-format">
      <button type="button" className="wiki-format-text" aria-expanded={menu === "lists"} onMouseDown={e => e.preventDefault()} onClick={() => setMenu(menu === "lists" ? "" : "lists")}>Lists<EditorIcon name="chevron" /></button>
      {menu === "lists" && <div className="wiki-format-menu" aria-label="Lists">{[["Bulleted list","- "],["Numbered list","1. "],["Task list","- [ ] "]].map(([name,prefix]) => <button key={name} onMouseDown={e => e.preventDefault()} onClick={() => action(() => block(prefix))}>{name}</button>)}</div>}
    </div>
    {inTable && <button type="button" className="wiki-format-text wiki-context-tools" aria-label="Table tools" aria-controls="wiki-table-tools" aria-expanded={tableToolsOpen} onMouseDown={e => e.preventDefault()} onClick={() => setTableToolsOpen(!tableToolsOpen)}><EditorIcon name="table" /><span>Table tools</span></button>}
    <div className="wiki-format-menu-anchor wiki-format-overflow">
      <button type="button" className="wiki-format-text" aria-label="More formatting" title="More formatting" aria-expanded={menu === "format"} onMouseDown={e => e.preventDefault()} onClick={() => setMenu(menu === "format" ? "" : "format")}>⋯</button>
      {menu === "format" && <div className="wiki-format-menu" aria-label="More formatting">
        <div className="wiki-mobile-format">{[["Normal text",""],["Heading 1","# "],["Heading 2","## "],["Heading 3","### "],["Heading 4","#### "],["Bulleted list","- "],["Numbered list","1. "],["Task list","- [ ] "]].map(([name,prefix]) => <button key={name} onMouseDown={e => e.preventDefault()} onClick={() => action(() => block(prefix))}>{name}</button>)}</div>
        <button onMouseDown={e => e.preventDefault()} onClick={() => action(() => insert("~~","~~","text"))}>Strikethrough</button>
        <button onMouseDown={e => e.preventDefault()} onClick={() => action(() => insert("`","`","code"))}>Inline code</button>
        <button aria-pressed={wordWrap} onMouseDown={e => e.preventDefault()} onClick={toggleWordWrap}>Word wrap</button>
      </div>}
    </div>
    <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp,image/avif" aria-label="Upload image" onChange={e => {
      const captioned = imageMode.current === "captioned";
      imageMode.current = "inline";
      uploadImage(e, { captioned });
    }} />
    <div className="wiki-format-menu-anchor">
      <button type="button" className="wiki-format-text wiki-insert-trigger" title="Insert elements, macros, and templates" aria-expanded={menu === "insert"} onMouseDown={e => e.preventDefault()} onClick={() => { setMenu(menu === "insert" ? "" : "insert"); setSearch(""); }}><EditorIcon name="plus" />Insert<EditorIcon name="chevron" /></button>
      {menu === "insert" && <div className="wiki-format-menu wiki-insert-menu" aria-label="Insert elements"><input autoFocus aria-label="Find an element, macro, or template" placeholder="Search elements, macros, templates…" value={search} onChange={e => setSearch(e.target.value)} />{entries.filter(e => (e.name + " " + e.group).toLowerCase().includes(search.toLowerCase())).map(e => <button key={e.group + e.name} aria-label={e.ariaLabel} onMouseDown={event => event.preventDefault()} onClick={() => action(e.run)}><span>{e.name}</span><small>{e.group}</small></button>)}{macros.error && <p role="alert">{macros.error}</p>}</div>}
    </div>
    {inTable && tableToolsOpen && <div id="wiki-table-tools" className="wiki-table-tools" role="group" aria-label="Table tools">
      <span className="wiki-table-context">Table</span>
      <button type="button" onMouseDown={e => e.preventDefault()} onClick={formatTable}>Format table</button>
      <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => insert("[ ] ")}>Insert checkbox</button>
      {[["row-before","Insert row above"],["row-after","Insert row below"],["delete-row","Delete row"],["column-before","Insert column left"],["column-after","Insert column right"],["delete-column","Delete column"]].map(([command,label]) => <button type="button" key={command} onMouseDown={e => e.preventDefault()} onClick={() => editTable(command)}>{label}</button>)}
    </div>}

  </div>;
}
