// ---------------------------------------------------------------------------
// Trusted-Types-Safe DOM Helpers
// ---------------------------------------------------------------------------

export const SVG_NS = 'http://www.w3.org/2000/svg';

export function el(tag, attrs, children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null) continue;
      if (k === 'className') {
        node.className = v;
      } else if (k === 'textContent') {
        node.textContent = v;
      } else if (k === 'style' && typeof v === 'object') {
        Object.assign(node.style, v);
      } else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else {
        node.setAttribute(k, String(v));
      }
    }
  }
  if (children) {
    for (const child of children) {
      if (child === null || child === undefined || child === false) continue;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
  }
  return node;
}

export function createFlowIconSvg(size = 24) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');

  // Speech bubble outline + flowing horizontal comment bars
  const paths = [
    'M4 5.5C4 4.67 4.67 4 5.5 4h13c.83 0 1.5.67 1.5 1.5v10c0 .83-.67 1.5-1.5 1.5H10l-3.8 3.1c-.46.37-1.2.05-1.2-.55V17H5.5C4.67 17 4 16.33 4 15.5v-10zm1.8.3v9.4h1v1.85l2.55-2.05h8.85V5.8H5.8z',
    'M7.2 8.2h7.6v1.5H7.2z',
    'M9.6 11.4h7.2v1.5H9.6z',
  ];
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}
