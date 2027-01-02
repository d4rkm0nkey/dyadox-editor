// Drawing with Mermaid itself. Loaded with the first ```mermaid block (mermaidElement.ts): the library is larger than
// the rest of the app. Each diagram type is a chunk of its own, so a page loads only the types it has.
import { createMermaid } from 'mermaid';
import { MERMAID_CSS, PALETTE, RADAR_PALETTE, paletteToTheme } from './mermaidTheme';
import { followTheme } from './colorScheme';

// An instance of its own: a page that embeds Dyadox may use Mermaid too, with other settings.
// strict: no callbacks and no HTML from the diagram. The result is sanitized once more when it is inserted.
const mermaid = createMermaid();
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default', gantt: { fontSize: 12, sectionFontSize: 12 } });

/** Only reads `code`, draws nothing; rejects like drawMermaid. */
export const parseMermaid = (code: string): Promise<unknown> => mermaid.parse(code);

export const mermaidSheet = new CSSStyleSheet();
mermaidSheet.replaceSync(MERMAID_CSS);
followTheme(mermaidSheet);

export interface MermaidDrawing {
  svg: string;
  width: number;
  /** The diagram sets a theme itself: it keeps its colors instead of taking those of the docs. */
  ownTheme: 'light' | 'dark' | null;
}

/**
 * Draws `code`; rejects with a MermaidError (line, shortMessage) if Mermaid cannot read it. `room`: width of the place
 * for it. Only a Gantt chart takes it, as it stretches over any width; all others have a size of their own.
 */
export async function drawMermaid(code: string, fontFamily: string, room: number): Promise<MermaidDrawing> {
  const { config, diagramType } = await mermaid.parse(code);
  const own = config.theme ?? (config.themeVariables ? 'base' : null);
  const options = { config: { fontFamily, ...(own ? {} : diagramType.startsWith('radar') ? RADAR_PALETTE : PALETTE) }, availableWidth: diagramType === 'gantt' ? Math.max(480, Math.floor(room)) : undefined };
  await mermaid.prepare(code, options);
  // Without an id: the ids in the picture come from the text, so the same page always gives the same output
  const { svg, width } = mermaid.renderSync(code, options);
  return { svg: own ? svg : paletteToTheme(svg, diagramType), width, ownTheme: own ? (/dark/.test(own) ? 'dark' : 'light') : null };
}
