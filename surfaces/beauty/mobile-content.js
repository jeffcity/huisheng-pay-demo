// Preserve each business control and its original handler while changing the narrow layout.
export function adaptBusinessPage(doc) {
  const viewport = doc.defaultView.matchMedia('(max-width: 680px)');
  let expandedFilters = false;
  function refresh() {
    for (const filters of doc.querySelectorAll('#listView > .filters, #app .card > .filters')) {
      const disclosure = doc.createElement('details');
      disclosure.className = 'filter-disclosure';
      disclosure.open = !viewport.matches || expandedFilters;
      const summary = doc.createElement('summary');
      summary.textContent = '筛选条件';
      filters.before(disclosure);
      disclosure.append(summary, filters);
      disclosure.ontoggle = () => { if (viewport.matches) expandedFilters = disclosure.open; };
    }
    for (const table of doc.querySelectorAll('#listView table, #app .card > .table-wrap > table')) {
      const labels = Array.from(table.tHead?.rows[0]?.cells || [], cell => cell.textContent.trim());
      for (const row of table.tBodies[0]?.rows || []) {
        if (row.dataset.card || row.cells.length !== labels.length) continue;
        row.dataset.card = 'true';
        Array.from(row.cells).forEach((cell, i) => { cell.dataset.label = labels[i]; });
        if (row.parentNode.id !== 'rows') continue;
        const toggle = doc.createElement('button');
        toggle.type = 'button';
        toggle.className = 'more-fields';
        toggle.textContent = '详情';
        toggle.setAttribute('aria-expanded', 'false');
        toggle.onclick = () => {
          const expanded = row.classList.toggle('expanded');
          toggle.setAttribute('aria-expanded', String(expanded));
          toggle.textContent = expanded ? '收起' : '详情';
        };
        row.cells[row.cells.length - 1].prepend(toggle);
      }
    }
  }
  const resize = () => {
    for (const details of doc.querySelectorAll('.filter-disclosure')) details.open = !viewport.matches || expandedFilters;
  };
  refresh();
  const observer = new doc.defaultView.MutationObserver(refresh);
  observer.observe(doc.querySelector('#app, #listView') || doc.body, { childList: true, subtree: true });
  viewport.addEventListener('change', resize);
  return () => { observer.disconnect(); viewport.removeEventListener('change', resize); };
}
