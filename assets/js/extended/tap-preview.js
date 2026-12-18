// Touch: first tap previews, second tap follows the link, tap elsewhere clears.
export function tapPreview({ root, item, preview, clear, ignore = () => false }) {
  let tapped = null;
  let touch = false;
  const reset = () => {
    tapped = null;
    clear();
  };

  document.addEventListener('pointerdown', e => { touch = e.pointerType === 'touch'; });
  document.addEventListener('click', e => {
    if (!touch || e.defaultPrevented || ignore(e.target)) return;
    const el = root.contains(e.target) && item(e.target);
    if (!el) return reset();
    if (tapped !== el) {
      e.preventDefault();
      tapped = el;
      preview(el);
    }
  });

  // Back-forward cache restores the preview.
  window.addEventListener('pageshow', e => { if (e.persisted) reset(); });

  return { tapped: () => tapped, clear: reset };
}

// Keyboard focus only: mouse focus would leave the preview stuck.
export function onKeyboardFocus(el, show) {
  el.addEventListener('focus', () => { if (el.matches(':focus-visible')) show(); });
}
