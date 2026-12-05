// Built-in behavior that can be loaded without a browser (registration, attributes, validate).
// Loaded by the app (index.ts) and by `superdoc check` (server/checkComponents.ts), so that both
// know the same types. Add new code plugins here as long as they need no DOM when imported.
import './basic';
import './charts';
import './timeline/timeline';
import './grid/grid';
import './pageList/pageList';
