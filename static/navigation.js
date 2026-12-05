/* Group menus follow the same account-owned categories as the launcher. */
(() => {
  const menus = [...document.querySelectorAll('nav .nav-menu')];
  for (const menu of menus) {
    const search = menu.querySelector('[data-utility-menu-search]');
    if (search) search.addEventListener('input', () => {
      const words = search.value.trim().toLocaleLowerCase().split(/\s+/);
      const links = [...menu.querySelectorAll('.utility-menu-group a')];
      for (const link of links) link.hidden = !words.every(word => link.dataset.search.toLocaleLowerCase().includes(word));
      menu.querySelector('[data-utility-menu-empty]').hidden = links.some(link => !link.hidden);
    });
  }
  function position(menu) {
    const panel = menu.querySelector('.utility-menu-list');
    if (!panel) return;
    for (const name of ['position', 'left', 'right', 'top', 'width', 'max-height']) panel.style.removeProperty(name);
    if (matchMedia('(max-width:720px)').matches) return;
    const rect = menu.querySelector('summary').getBoundingClientRect();
    const width = Math.min(300, innerWidth - 16);
    Object.assign(panel.style, {position:'fixed', width:width+'px', left:Math.max(8,Math.min(rect.left,innerWidth-width-8))+'px', right:'auto', top:rect.bottom+'px', maxHeight:Math.max(80,innerHeight-rect.bottom-12)+'px'});
  }
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const active = event.target.closest('nav .nav-menu[open]');
    menus.forEach(menu => { menu.open = false; });
    if (active) { event.preventDefault(); active.querySelector('summary')?.focus(); }
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('.nav-menu')) menus.forEach(menu => { menu.open = false; });
  });
  menus.forEach(menu => {
    menu.addEventListener('toggle', () => {
      if (!menu.open) return;
      menus.forEach(other => { if (other !== menu) other.open = false; });
      position(menu);
    });
  });
  const reposition = () => menus.filter(menu => menu.open).forEach(position);
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition);
})();
