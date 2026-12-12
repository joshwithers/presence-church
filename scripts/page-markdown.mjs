// Convert the rendered main landmark, including Astro components and collection content.
// Keep time-sensitive regions separate so the Worker can apply the same campus clock as HTML.
const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
const hasClass = (node, name) => attr(node, 'class')?.split(/\s+/).includes(name);
const children = node => node.childNodes ?? [];
const block = text => text.trim() ? '\n\n' + text.trim() + '\n\n' : '';
const line = text => text.trim() ? '\n' + text.trim() + '\n' : '';
const flat = text => text.replace(/\s+/g, ' ').trim();
const label = text => text.replace(/([\\[\]])/g, '\\$1');
const omit = new Set(['aside', 'script', 'style', 'template', 'svg', 'canvas', 'dialog', 'input', 'textarea', 'output', 'source']);
const blocks = new Set(['article','section','header','div','p','figure','figcaption','address','fieldset','details','blockquote']);

function find(node, tag) {
  if (node.tagName === tag) return node;
  for (const child of children(node)) {
    const match = find(child, tag);
    if (match) return match;
  }
}
function windowOf(node) {
  return {until:attr(node,'data-event-until'), zone:attr(node,'data-event-zone'),
    after:attr(node,'data-event-state') === 'ended', campus:attr(node,'data-event-campus')};
}

export function compilePage(document, path) {
  const parts = [];
  let campuses = [];
  function marker(part) {
    return block('\u0000' + (parts.push(part) - 1) + '\u0000');
  }
  function render(node) {
    const tag = node.tagName;
    if (node.nodeName === '#text') return node.value.replace(/\s+/gu, ' ');
    if (!tag || omit.has(tag) || attr(node,'aria-hidden') === 'true' || hasClass(node,'breadcrumbs')) return '';
    const contents = () => children(node).map((child, i, list) => {
      const separator = child.tagName === 'a' && list[i - 1]?.tagName === 'a' ? '\n' : '';
      return separator + render(child);
    }).join('');
    if (attr(node,'data-event-until')) return marker({...windowOf(node), text:block(contents())});
    if (attr(node,'hidden') !== undefined) return '';
    if (hasClass(node,'empty-events')) {
      const events = children(node.parentNode).filter(n => attr(n,'data-event-until')).map(windowOf);
      return events.length ? marker({empty:events, text:block(contents())}) : block(contents());
    }
    if (attr(node,'data-locations')) campuses = attr(node,'data-locations').split(' ');
    if (tag === 'img') {
      const alt = attr(node,'alt');
      return alt ? '![' + label(alt) + '](' + attr(node,'src') + ')' : '';
    }
    if (tag === 'a') {
      const href = attr(node,'href');
      const heading = find(node,'h3');
      if (heading && href) {
        const date = find(node,'time');
        const description = children(node).filter(n => n.tagName === 'p' || n.tagName === 'span').map(render).map(text => text.trim().replace(/\n+/g, ' · ')).filter(Boolean);
        return block('### [' + label(flat(children(heading).map(render).join(''))) + '](' + href + ')') +
          block([date && attr(date,'datetime'), ...description].filter(Boolean).join(' · '));
      }
      const content = flat(contents()) || label(attr(node,'aria-label') ?? '');
      if (!href || !content) return content;
      return '[' + content + '](' + (href.startsWith('#') ? path + href : href) + ')';
    }
    if (tag === 'form') {
      const id = attr(node,'id');
      const title = attr(node,'aria-label') ?? (flat(children(find(node,'button') ?? {}).map(render).join('')) || 'Open the form');
      return block('[' + label(title) + '](' + path + (id ? '#' + id : '') + ')') + block(contents());
    }
    if (tag === 'button') return '';
    if (tag === 'table') {
      const rows = [];
      function collect(n) {
        if (n.tagName === 'tr') rows.push(children(n).filter(c => ['td','th'].includes(c.tagName)).map(c => flat(render(c)).replaceAll('|','\\|')));
        else children(n).forEach(collect);
      }
      collect(node);
      if (!rows.length) return '';
      rows.splice(1, 0, rows[0].map(() => '---'));
      return block(rows.map(row => '| ' + row.join(' | ') + ' |').join('\n'));
    }
    if (tag === 'ul' || tag === 'ol') return block(children(node).filter(c => c.tagName === 'li').map((c, i) =>
      (tag === 'ol' ? (Number(attr(node,'start') ?? 1) + i) + '. ' : '- ') + children(c).map(render).join('').trim().replace(/\n+/g, '\n  ')
    ).join('\n'));
    const siblings = children(node).filter(child => child.tagName || child.value?.trim());
    if (tag === 'nav' || hasClass(node,'gallery') || (siblings.length > 1 && siblings.every(child => child.tagName === 'a'))) {
      return block(siblings.map(render).filter(s => s.trim()).join('\n'));
    }
    if (hasClass(node,'banner-meta') || hasClass(node,'poster-meta')) return block(siblings.map(render).map(flat).join(' · '));
    const value = contents();
    if (/^h[1-6]$/.test(tag)) return block('#'.repeat(Number(tag[1])) + ' ' + flat(value));
    if (tag === 'br') return '\n';
    if (tag === 'strong' || tag === 'b') return '**' + value.trim() + '**';
    if (tag === 'em' || tag === 'i') return '*' + value.trim() + '*';
    if (tag === 'code') return '`' + value + '`';
    if (['label','legend','option','summary','small'].includes(tag)) return line(value);
    if (blocks.has(tag)) return block(value);
    return value;
  }
  const main = find(document, 'main');
  if (!main) throw new Error('Missing main content on ' + path);
  const title = flat(children(find(main, 'h1')).map(render).join(''));
  const rendered = render(main);
  // Some poster layouts put a small caption before the title.
  const heading = '# ' + title;
  const text = block(heading) + rendered.replace(block(heading), '\n\n');
  return {text, parts, campuses};
}
