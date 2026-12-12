// The Worker visits streamed HTML. A static Astro preview visits the same
// elements in the DOM. The collection renders the options before the cards.
const fold = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function applyEventFilters(params, visit, setSearchValue) {
  const search = (params.get('q') || '').trim().slice(0,120);
  const requested = {
    type: fold((params.get('type') || '').trim()),
    campus: fold((params.get('campus') || '').trim()),
  };
  if (!search && !requested.type && !requested.campus) return;
  const words = fold(search).split(/\s+/).filter(Boolean);
  const selected = { type:'', campus:'' };
  visit('.event-filters input[name=q]', el => setSearchValue(el,search));
  visit('.event-filters option[data-choice]', el => {
    const field = el.getAttribute('data-choice');
    const value = fold(el.getAttribute('value'));
    if (requested[field] === value) {
      el.setAttribute('selected','');
      selected[field] = value;
    }
  });
  visit('[data-event-name]', el => {
    const title = fold(el.getAttribute('data-event-name'));
    if ((selected.campus && selected.campus !== el.getAttribute('data-event-campus')) ||
        (selected.type && selected.type !== fold(el.getAttribute('data-event-type'))) ||
        !words.every(word => title.includes(word))) el.remove();
  });
  visit('[data-default-empty]', el => { if (search || selected.type || selected.campus) el.remove(); });
  visit('[data-filter-empty]', el => { if (search || selected.type || selected.campus) el.removeAttribute('hidden'); });
}
