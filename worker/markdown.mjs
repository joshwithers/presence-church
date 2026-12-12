import { ended } from '../src/lib/calendar.mjs';

// Explicitly accepting Markdown opts in. Ordinary browsers and wildcards get HTML.
export function prefersMarkdown(accept) {
  const quality = new Map();
  for (const item of (accept || '').toLowerCase().split(',')) {
    const [type, ...parameters] = item.trim().split(/\s*;\s*/);
    const q = parameters.find(value => value.startsWith('q='));
    const weight = q ? Number(q.slice(2)) : 1;
    quality.set(type, Number.isFinite(weight) && weight >= 0 && weight <= 1 ? weight : 0);
  }
  const markdown = quality.get('text/markdown') || 0;
  return markdown > 0 && markdown >= (quality.get('text/html') ?? quality.get('text/*') ?? quality.get('*/*') ?? 0);
}

export function pageMarkdown(plan, params, now) {
  const requested = params.get('campus')?.trim().toLowerCase();
  const campus = plan.campuses.includes(requested) ? requested : undefined;
  function visible(rule) {
    return (!campus || !rule.campus || campus === rule.campus) && ended(rule.until, rule.zone, now) === rule.after;
  }
  function expand(text) {
    return text.replace(/\u0000(\d+)\u0000/g, (_, index) => {
      const part = plan.parts[index];
      const show = part.empty ? !part.empty.some(visible) : visible(part);
      return show ? expand(part.text) : '';
    });
  }
  return expand(plan.text).replace(/^[ \t]+$|[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
