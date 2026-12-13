import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5';

type Node = DefaultTreeAdapterTypes.ChildNode;
type Rule = { until: string; zone: string; after: boolean; campus?: string };
type Candidate = { url: string; alt: string; width?: string; height?: string; rules: Rule[] };

function previewUrl(src: string, canonical: string) {
  const url = URL.parse(src, canonical);
  if (!url || !['https:', 'http:'].includes(url.protocol)) return;
  if (url.origin === new URL(canonical).origin) {
    if (url.pathname === '/_image') url.searchParams.set('f', 'jpeg');
    else if (/\.(webp|avif)$/i.test(url.pathname)) {
      url.pathname += '.jpg';
    }
  }
  return url.href;
}

// Read the rendered page body so Markdown images, gallery items and component
// photos follow the same document order. Stop at the first permanent image.
export function pageImageCandidates(content: string, canonical: string): Candidate[] {
  const candidates: Candidate[] = [];
  function visit(node: Node, rules: Rule[], videoTitle?: string): boolean {
    if (!('tagName' in node)) return false;
    const attr = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
    if (['nav', 'script', 'style', 'template', 'svg', 'dialog'].includes(node.tagName) ||
        attr['aria-hidden'] === 'true' || ('hidden' in attr && !attr['data-event-until'])) return false;
    if (attr['data-event-until']) {
      rules = [...rules, { until: attr['data-event-until'], zone: attr['data-event-zone'],
        after: attr['data-event-state'] === 'ended', campus: attr['data-event-campus'] }];
    }
    if (node.tagName === 'img' && attr.src && attr.role !== 'presentation' && attr.role !== 'none') {
      const url = previewUrl(attr.src, canonical);
      if (url && !/\.svgz?(?:[?#]|$)/i.test(url) && attr.width !== '1' && attr.height !== '1') {
        candidates.push({ url, alt: attr.alt || videoTitle || '', width: attr.width, height: attr.height, rules });
        return rules.length === 0;
      }
    }
    return node.childNodes.some(child => visit(child, rules, attr['data-title'] || videoTitle));
  }
  if (!parseFragment(content).childNodes.some(node => visit(node, []))) {
    candidates.push({ url: new URL('/social.jpg', canonical).href, alt: 'Presence Church, Gold Coast, Toowoomba and Philippines',
      width: '1200', height: '630', rules: [] });
  }
  return candidates;
}
