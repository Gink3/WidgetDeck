# Wiki editing and table checkboxes

Save in Edit or Split saves the current page, then shows its rendered Read view
inside the same page workspace. Edit opens the Markdown again. Wiki library is
the separate button for returning to the page list. A failed save leaves the
editor and its draft open; autosave continues without changing the current view.
Saving an unchanged page also removes the edit URL flag, so reload stays in Read.

Table cells support unchecked `[ ]` and checked `[x]` or `[X]` markers, either
alone or followed by a label:

```markdown
| Task | Complete |
| --- | --- |
| Review rules | [x] |
| Write notes | [ ] Pending |
```

Use **Table tools → Insert checkbox**, or find **Checkbox** in the **Insert**
menu, to insert an unchecked marker at the cursor. Change the Markdown marker to
change its state. Rendered checkboxes are read-only, like existing task-list
checkboxes; previewing, reading and sorting do not rewrite the stored Markdown.
Code spans and escaped markers such as `\[ ]` remain literal text. Standard tables
without outer pipes are supported too.
