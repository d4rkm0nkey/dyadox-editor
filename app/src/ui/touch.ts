// Is the device used by touch (phone, tablet) rather than with a mouse? Decides behaviour, not layout: the layout follows
// the width. On touch, opening an editor does not put the focus into a text field, so the keyboard does not cover the screen.
export function touchFirst(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
}
