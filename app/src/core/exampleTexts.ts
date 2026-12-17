// Texts of the shipped example types (src/plugins/examples), in a module of their own: core/components.ts loads it
// with import() when the examples are needed (dialog, adding, embed bundle), so they stay out of the start of the app.
export const exampleTexts = import.meta.glob('../plugins/examples/**/*.plugin.yaml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
