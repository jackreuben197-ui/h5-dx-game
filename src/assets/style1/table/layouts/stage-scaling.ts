const zoomSupport = new WeakMap<Document, boolean>();

/** Some iOS WebKit versions accept zoom but counter-scale explicitly sized text. */
export function supportsStageZoom(doc: Document): boolean {
  if (typeof CSS === 'undefined' || !CSS.supports('zoom', '1') || !doc.body) return false;
  const cached = zoomSupport.get(doc);
  if (cached !== undefined) return cached;

  const probe = doc.createElement('div');
  Object.assign(probe.style, {
    position: 'fixed', left: '-10000px', top: '0', width: '1440px',
    visibility: 'hidden', pointerEvents: 'none', whiteSpace: 'nowrap',
    fontFamily: 'Arial, sans-serif', lineHeight: '1',
    webkitTextSizeAdjust: '100%', textSizeAdjust: '100%',
  });
  const samples = ['400', '700'].map(fontWeight => {
    const text = doc.createElement('span');
    Object.assign(text.style, { fontSize: '100px', fontWeight });
    text.textContent = '牌桌123MMMM';
    probe.append(text);
    return text;
  });
  let supported = false;
  try {
    doc.body.append(probe);
    const widths = samples.map(text => text.getBoundingClientRect().width);
    probe.style.zoom = '0.25';
    supported = samples.every((text, index) => {
      const width = widths[index]!;
      return width > 0 && Math.abs(text.getBoundingClientRect().width / width - 0.25) < 0.025;
    });
  } catch {
    supported = false;
  } finally {
    probe.remove();
  }
  zoomSupport.set(doc, supported);
  return supported;
}
