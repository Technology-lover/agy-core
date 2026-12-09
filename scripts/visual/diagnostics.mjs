// Sent to a CDP isolated world; page text is never interpreted as instructions.
export function layout(selectors) {
  const round = value => Math.round(value * 10) / 10;
  const box = element => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return [x, y, width, height].map(round);
  };
  const viewport = document.documentElement;
  const nodes = document.querySelectorAll('body *');
  const inspected = Array.from({ length: Math.min(nodes.length, 1800) }, (_, index) => nodes[index]);
  const images = Array.from({ length: Math.min(document.images.length, 300) }, (_, index) => document.images[index]);
  const measured = selectors.map(selector => {
    const element = document.querySelector(selector);
    if (!element) return { selector, box: null };
    const style = getComputedStyle(element);
    const { fontSize, lineHeight, display, visibility } = style;
    return { selector, box: box(element), fontSize, lineHeight, display, visibility };
  });
  const overlaps = [];
  for (let i = 0; i < measured.length; i++) {
    const a = measured[i];
    if (!a.box || a.display === 'none' || a.visibility !== 'visible') continue;
    for (const b of measured.slice(i + 1)) {
      if (!b.box || b.display === 'none' || b.visibility !== 'visible') continue;
      const first = document.querySelector(a.selector), second = document.querySelector(b.selector);
      if (first.contains(second) || second.contains(first)) continue;
      const [x, y, w, h] = a.box, [u, v, q, r] = b.box;
      if (w && h && q && r && Math.min(x + w, u + q) - Math.max(x, u) > 1 &&
          Math.min(y + h, v + r) - Math.max(y, v) > 1) overlaps.push([a.selector, b.selector]);
    }
  }
  const clipped = [];
  for (const element of inspected) {
    if (clipped.length >= 12) break;
    const style = getComputedStyle(element);
    if (element.clientWidth && /^(?:hidden|clip)$/.test(style.overflowX) &&
        element.scrollWidth > element.clientWidth + 1) clipped.push({ box: box(element) });
  }
  const unnamed = [...document.querySelectorAll('button, input:not([type="hidden"]), select, textarea, a[href]')]
    .slice(0, 300).filter(element => element.getClientRects().length &&
      !element.hasAttribute('aria-label') && !element.hasAttribute('aria-labelledby') &&
      !element.hasAttribute('title') && !element.labels?.length &&
      !element.textContent.trim() && !element.querySelector('img[alt]') &&
      !(element instanceof HTMLInputElement && /^(submit|reset|button|image)$/.test(element.type))).length;
  return { viewport: [viewport.clientWidth, viewport.clientHeight], documentWidth: viewport.scrollWidth,
    overflow: Math.max(0, viewport.scrollWidth - viewport.clientWidth),
    brokenImages: images.filter(image => image.complete && !image.naturalWidth &&
      (image.getAttribute('src') || image.getAttribute('srcset'))).length,
    pendingImages: images.filter(image => !image.complete).length,
    missingAlt: images.filter(image => !image.hasAttribute('alt')).length,
    unnamedControlLeads: unnamed, measured, overlaps: overlaps.slice(0, 16), clipped,
    truncated: nodes.length > inspected.length || document.images.length > images.length ||
      clipped.length >= 12 || overlaps.length > 16 };
}

export function inspect(selector, state) {
  const element = document.querySelector(selector);
  const rect = element?.getBoundingClientRect();
  const visible = Boolean(rect?.width && rect.height && getComputedStyle(element).visibility === 'visible');
  if (state === 'visible') return visible;
  if (state === 'hidden') return !visible;
  if (state === 'focus') return Boolean(element && document.activeElement === element);
  if (state === 'checked') return Boolean(element && (element.checked || element.getAttribute('aria-checked') === 'true'));
  if (state === 'enabled') return Boolean(element && !element.matches(':disabled,[aria-disabled="true"]'));
  if (!visible) return null;
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const point = element.getBoundingClientRect();
  const x = point.left + point.width / 2, y = point.top + point.height / 2;
  return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
}
