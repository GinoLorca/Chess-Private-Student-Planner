/**
 * The screen has just changed by itself. A finger already on its way was meant
 * for what stood there a moment ago: until it's over, taps land nowhere.
 */
export function holdTaps(ms = 800) {
  const cover = document.createElement('div')
  cover.style.cssText = 'position:fixed;inset:0;z-index:70'
  document.body.append(cover)
  window.setTimeout(() => cover.remove(), ms)
}
