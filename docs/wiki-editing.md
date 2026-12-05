# Wiki editing and table checkboxes

Save in Edit (including its Preview option) saves the current page, then shows its rendered Read view
inside the same page workspace. Edit opens the Markdown again. Wiki library is
the separate button for returning to the page list. A failed save leaves the
editor and its draft open; autosave continues without changing the current view.
Saving an unchanged page also removes the edit URL flag, so reload stays in Read.

The header separates the Wiki/page breadcrumb from page actions. Read has one
primary **Edit** action. Editing has one primary **Save** action, plus a **Preview**
toggle: beside Markdown on desktop, or instead of Markdown on phones. Preview
shows the current draft without changing the selected Edit mode.

The formatting toolbar keeps Undo/Redo, text styles, emphasis and lists together.
**Insert** is the single menu for links, images, tables, checkboxes, equations,
macros and templates. Less-used formatting and word wrap live in **More
formatting**. On phones, text styles and lists also move into that menu.

Table tools appear when the cursor is inside a Markdown table. They include
checkbox insertion, formatting, and row/column commands. They retain the cursor
and draft when used.

Page settings, History, **Export Markdown**, and Editing help live in **More**.
Trash is separated from the other actions. Export downloads the current Markdown
body, including a local draft; use Wiki backups to preserve attachments and full
page metadata. The visible save status stays short, with full details available
through its tooltip and accessible label.

Table cells support unchecked `[ ]` and checked `[x]` or `[X]` markers, either
alone or followed by a label:

```markdown
| Task | Complete |
| --- | --- |
| Review rules | [x] |
| Write notes | [ ] Pending |
```

Place the cursor in a table and use **Table tools → Insert checkbox**, or find
**Checkbox** in the **Insert**
menu, to insert an unchecked marker at the cursor. Change the Markdown marker to
change its state. Rendered checkboxes are read-only, like existing task-list
checkboxes; previewing, reading and sorting do not rewrite the stored Markdown.
Code spans and escaped markers such as `\[ ]` remain literal text. Standard tables
without outer pipes are supported too.

Inline text colors use standard HTML spans:

```html
<span style="color:#e57373">Important text</span>
<span style="color:royalblue">A named color</span>
```

Select text, choose **Text color** in the formatting toolbar, pick a color, and
choose **Apply color** to insert the tags automatically. With no selection, it
inserts a “colored text” placeholder. Edit or remove the span tags to change or
remove the color. Colors work in preview, saved pages and table cells; the saved
Markdown retains the original HTML.

Supported values are CSS named colors, 3/4/6/8-digit hex, and comma-separated
`rgb()`, `rgba()`, `hsl()` or `hsla()` values. RGB channels must be 0–255 or all
percentages; HSL saturation/lightness use percentages. Alpha values use 0–1 or
percentages. Only `color` on `span` is retained; other inline CSS, CSS variables,
URLs and executable attributes remain filtered. Code spans and fenced code are
literal examples and are not colored by their HTML content.
