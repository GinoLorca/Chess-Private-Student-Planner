/**
 * The screen has just changed by itself. A finger already on its way was meant
 * for what stood there a moment ago: until it's over, taps land nowhere.
 */
export function holdTaps(ms = 800) {
  const cover = document.createElement('div')
  cover.style.cssText = 'position:fixed;inset:0;z-index:70;touch-action:pan-y'
  document.body.append(cover)
  window.setTimeout(() => cover.remove(), ms)
}

/** For a button that goes when it's pressed: the second tap of a double tap would land on what comes up in its place. */
export const andHold = (press: () => void) => () => {
  press()
  holdTaps(450)
}
