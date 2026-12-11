// Hands icons and the full screen view to the diagram types (core/uiHost.ts). Imported for its effect.
import { provideUiHost } from '../core/uiHost';
import { iconEl } from './iconDom';
import { showFullscreen } from './fullscreen';

provideUiHost({ iconEl, showFullscreen });
