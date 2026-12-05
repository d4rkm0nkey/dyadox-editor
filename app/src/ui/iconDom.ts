// Icons for places that build DOM directly (CodeMirror widgets, tooltips): renders Icon.vue into a <span>.
import { h, render } from 'vue';
import Icon from './Icon.vue';

export function iconEl(name: string, size = 16): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'sd-icon-wrap';
  span.style.display = 'inline-flex';
  render(h(Icon, { name, size }), span);
  return span;
}
