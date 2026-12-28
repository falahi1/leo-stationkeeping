// Small helpers for the page.  Text always goes in as text, never as HTML.
export const $ = id => document.getElementById(id);
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;     // no movement by itself
export const isWide = () => innerWidth > 900;   // as in style.css

function build(node, attributes, children) {
  for (const [name, value] of Object.entries(attributes)) if (value !== undefined) node.setAttribute(name, value);
  node.append(...children);
  return node;
}
export const el = (tag, attributes = {}, ...children) => build(document.createElement(tag), attributes, children);
export const svg = (tag, attributes = {}, ...children) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), attributes, children);

export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/** Text with links in it, from strings and [words, address]. */
export const withLinks = parts => parts.map(part => Array.isArray(part) ? el('a', { href: part[1] }, part[0]) : part);

const icon = (...children) => svg('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' }, ...children);
export const playIcon = () => icon(svg('path', { d: 'M6.5 4l9.5 6-9.5 6z', fill: 'currentColor' }));
export const pauseIcon = () => icon(svg('path', { d: 'M7 4.5v11M13 4.5v11' }));

/** A label such as Real or Calculated.  Real ones are filled in. */
export const tag = text => el('span', { class: text === 'Real' ? 'tag real' : 'tag' }, text);

/** [label, words] pairs as they stand under a chart: each label, then what it covers. */
export const labelled = pairs => pairs.flatMap(([label, words]) => [tag(label), ` ${words} `]);
