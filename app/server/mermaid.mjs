// Mermaid's parser, for `dyadox check`. A file of its own, also in the build (npm run build:cli → dist-cli/mermaid.mjs):
// it is as large as half the command line, and only docs with Mermaid blocks load it (checkMermaid.ts).
export { parse } from 'mermaid';
