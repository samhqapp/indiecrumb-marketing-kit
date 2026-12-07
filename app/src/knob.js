// Overlay scroll knob size and offset. The bar sits 2 px in from both ends (styles.css .bar), so the knob
// moves in view - 4. Using view put the knob 4 px past the end at the bottom, and the page grew a second,
// native scroll bar.
export const BAR_INSET = 4;
export function knobBox(view, full, at) {
  if (full <= view + 1) return { size: 0, pos: 0 };
  const track = view - BAR_INSET;
  const size = Math.max(48, (view / full) * track);
  return { size, pos: (at / (full - view)) * (track - size) };
}
