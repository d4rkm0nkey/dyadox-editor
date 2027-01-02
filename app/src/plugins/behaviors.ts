// Built-in behavior that can be loaded without a browser (registration, attributes, validate).
// Loaded by the app (index.ts) and by `dyadox check` (server/checkComponents.ts), so that both
// know the same types. Add new code plugins here as long as they need no DOM when imported.
import './basic';
import './charts';
import './timeline/plugin';
import './gitGraph/plugin';
import './grid/grid';
import './pageList/pageList';
