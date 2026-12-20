// Loads the built-in code plugins. Graph diagram types come from description files
// (components/ of the docs; examples in src/plugins/examples), see core/components.ts.
import './behaviors';   // no DOM, also for dyadox check
import './codeFile';    // needs the app's store
import './webPanel';
export { graphPlugins } from './graph/plugins';
