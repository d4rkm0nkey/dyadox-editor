// Type declarations for Vite, .vue files and modules without types.
/// <reference types="vite/client" />
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<object, object, unknown>;
  export default component;
}
declare module 'elkjs/lib/elk-api.js' {
  import ELK from 'elkjs';
  export default ELK;
}
