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
    // A fixed child of the translucent masthead can be trapped by its
    // containing block/stacking context (especially Safari). Native modal
    // dialogs are painted in the browser top layer and make the page inert.
    const dialog = document.createElement('dialog');
    if (typeof dialog.showModal !== 'function') continue; // Native disclosure fallback.
    dialog.className = 'admin-directory admin-sidebar-dialog sidebar-enhanced';
    dialog.id = 'admin-sidebar-dialog-' + (document.querySelectorAll('.admin-sidebar-dialog').length + 1);
    dialog.setAttribute('aria-label', 'Master Admin menu');
    dialog.setAttribute('data-admin-sidebar-dialog', '');
    document.body.append(dialog);
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', dialog.id);
    trigger.setAttribute('aria-expanded', 'false');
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
    function restoreFocus() {
      if (trigger.isConnected && trigger.getClientRects().length) trigger.focus({preventScroll:true});
    }
    function dismiss() {
      if (dialog.open) dialog.close();
      directory.append(panel);
      directory.open = false;
      trigger.setAttribute('aria-expanded', 'false');
      document.documentElement.classList.remove('admin-drawer-open');
      search.value = '';
      reset();
      restoreFocus();
    }
    function showDrawer() {
      if (dialog.open) return;
      directory.open = true;
      dialog.append(panel);
      try {
        dialog.showModal();
      } catch {
        // Keep a usable native disclosure if modal setup fails.
        directory.append(panel);
        directory.classList.remove('sidebar-enhanced');
        trigger.removeAttribute('aria-haspopup');
        trigger.removeAttribute('aria-controls');
        trigger.setAttribute('aria-expanded', 'true');
        return;
      }
      trigger.setAttribute('aria-expanded', 'true');
      document.documentElement.classList.add('admin-drawer-open');
      panel.scrollTop = 0;
      close.focus({preventScroll:true});
    }
    directory.classList.add('sidebar-enhanced');
    directory.querySelector('[data-admin-nav-enhancement]').hidden = false;
    close.hidden = false;
    search.addEventListener('input', filter);
    close.addEventListener('click', dismiss);
    trigger.addEventListener('click', event => {
      event.preventDefault();
      if (dialog.open || directory.open) dismiss();
      else showDrawer();
    });
    // Some assistive technology toggles the native disclosure directly.
    directory.addEventListener('toggle', () => {
      if (directory.open && !dialog.open && directory.classList.contains('sidebar-enhanced')) showDrawer();
      else if (!directory.open && dialog.open) dismiss();
    });
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      dismiss();
    });
    dialog.addEventListener('close', () => {
      if (!dialog.open && directory.open) dismiss();
    });
    // Only a true backdrop hit dismisses. A click inside the panel may be
    // a link, input, or scroll gesture and must not propagate to the page.
    let backdropPress = false;
    dialog.addEventListener('pointerdown', event => { backdropPress = event.target === dialog; });
    dialog.addEventListener('click', event => {
      if (backdropPress && event.target === dialog) dismiss();
      backdropPress = false;
    });
  }
})();
