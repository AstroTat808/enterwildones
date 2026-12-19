/* One navigation controller, shared by the static and protected admin surfaces. */
(() => {
  'use strict';
  for (const directory of document.querySelectorAll('[data-admin-directory]')) {
    const trigger = directory.querySelector(':scope > summary');
    const panel = directory.querySelector('.admin-sidebar-panel');
    const search = directory.querySelector('[data-admin-nav-search]');
    const close = directory.querySelector('[data-admin-nav-close]');
    const count = directory.querySelector('[data-admin-nav-count]');
    const groups = Array.from(directory.querySelectorAll('[data-admin-nav-group]'));
    if (!trigger || !panel || !search || !close || !count || !groups.length) continue;
    const initial = new Map(groups.map(group => [group, group.open]));
    let searching = false;
    const terms = value => String(value || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const reset = () => {
      for (const group of groups) {
        group.hidden = false;
        if (searching) group.open = initial.get(group);
        for (const link of group.querySelectorAll('a')) link.hidden = false;
      }
      searching = false;
      count.textContent = '';
    };
    function filter() {
      const query = terms(search.value);
      if (!query.length) { reset(); return; }
      if (!searching) for (const group of groups) initial.set(group, group.open);
      searching = true;
      let matches = 0;
      for (const group of groups) {
        const heading = group.querySelector('summary').textContent;
        let shown = 0;
        for (const link of group.querySelectorAll('a')) {
          const haystack = (heading + ' ' + link.textContent + ' ' + link.getAttribute('href')).toLocaleLowerCase();
          const visible = query.every(term => haystack.includes(term));
          link.hidden = !visible;
          if (visible) shown++;
        }
        group.hidden = !shown;
        if (shown) group.open = true;
        matches += shown;
      }
      count.textContent = matches ? matches + ' matching destinations' : 'No matching destinations. Try another search.';
    }
    function dismiss() {
      directory.open = false;
      search.value = '';
      reset();
      trigger.focus();
    }
    directory.classList.add('sidebar-enhanced');
    directory.querySelector('[data-admin-nav-enhancement]').hidden = false;
    close.hidden = false;
    search.addEventListener('input', filter);
    close.addEventListener('click', dismiss);
    directory.addEventListener('toggle', () => {
      if (!directory.open) { search.value = ''; reset(); }
    });
    directory.addEventListener('keydown', event => {
      if (event.key === 'Escape' && directory.open) {
        event.preventDefault();
        dismiss();
      }
    });
    // Clicking outside the drawer closes it, without invoking an administrative action.
    document.addEventListener('pointerdown', event => {
      if (directory.open && !directory.contains(event.target)) {
        directory.open = false; search.value = ''; reset();
      }
    });
  }
})();
