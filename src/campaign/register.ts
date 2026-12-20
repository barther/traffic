const filter = document.querySelector<HTMLElement>('.filters');
if (filter) {
  const input = filter.querySelector('input')!;
  const chips = filter.querySelectorAll('button');
  const items = [...document.querySelectorAll<HTMLDetailsElement>('details[data-labels]')];
  let label = 'Open';
  function apply() {
    const query = input.value.trim().toLowerCase();
    let count = 0;
    for (const item of items) {
      const matches = /^ki-\d{2,}$/.test(query) ? item.id === query : item.textContent!.toLowerCase().includes(query);
      item.hidden = !(item.dataset.labels!.split('|').includes(label) || !label) || !matches;
      if (!item.hidden) count++;
    }
    for (const chip of chips) chip.setAttribute('aria-pressed', String(label === chip.dataset.filter));
    filter!.querySelector('output')!.textContent = count + ' of ' + items.length;
  }
  for (const chip of chips)
    chip.onclick = () => {
      label = chip.dataset.filter!;
      apply();
    };
  input.oninput = apply;
  function reveal() {
    const match = items.find((i) => '#' + i.id === location.hash.toLowerCase());
    if (match) {
      input.value = label = '';
      apply();
      match.open = true;
      match.scrollIntoView();
    }
  }
  window.addEventListener('hashchange', reveal);
  apply();
  reveal();
}
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-print]')) b.onclick = () => window.print();
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-copy]'))
  b.onclick = async () => {
    const url = new URL(location.href);
    const item = b.closest('details');
    if (item) url.hash = item.id;
    try {
      await navigator.clipboard.writeText(url.href);
      b.textContent = 'Copied';
    } catch {
      window.prompt('Copy link', url.href);
    }
  };
export {};
