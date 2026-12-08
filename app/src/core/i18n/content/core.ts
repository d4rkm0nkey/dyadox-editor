// Content that core modules write into the user's documentation: starters for new diagram types, blocks,
// customized built-in types and page templates. It follows the document language, not the UI language
// (see ../docLang.ts). Lives in the i18n folder because the German version is German on purpose.
//
// Keywords of the format have an English canonical form and German aliases (../keywords.ts); every form is
// understood in every language. Each version writes the form of its language: `kind: block` / `kind: block`,
// the block filters direction/arrow/lower/upper, the block placeholder {{content}} (src/plugins/block/block.ts) and
// the template placeholders {{title}}, {{number}}, {{date}}, {{author}} with the filters slug/number/lower/upper
// (core/templates.ts).

export interface CoreContent {
  /** commented starter for a new diagram type */
  graphStarter(name: string, title: string): string;
  /** commented starter for a new block (attributes + HTML + CSS) */
  blockStarter(name: string, title: string): string;
  /** customized built-in type: header comment, note on CSS, "e.g." and heading of the CSS reference */
  extendHead(title: string): string;
  extendCssNote: string;
  extendExample: string;
  extendReference: string;
  /** start content of a new page template */
  templateStarter(title: string): string;
}

export const en: CoreContent = {
  graphStarter: (name, title) => `# Diagram type “${title}”
# Changes take effect immediately, you see the preview on the right.
# Fields: see “Field help” below the preview.

name: ${name}                # tag in the document: <${name}> … </${name}>
title: ${title}
icon: ◇
description: Short description for the picker
useWhen: What is this type good for? One sentence.
direction: tb               # tb = top → bottom, lr = left → right

node:                       # look without a specific kind
  color: surface            # primary, system, person, external, success, warning, danger, surface, plain, dark
  shape: box                # box, pill, circle, hexagon, cylinder, queue, person, document

tags:                       # kinds you set with [name]
  important:
    label: Important
    color: primary
  external:
    label: External
    kind: External          # subtitle in the element
    color: external

arrows:                     # arrows and their meaning
  "->":
    label: Connection
  "-->":
    label: optional
    dashed: true

template: |                 # example for the picker dialog and the preview
  Start [important] -> Middle: next
  Middle -> Partner [external]
  Middle --> End
`,

  blockStarter: (name, title) => `# Block “${title}”
# A block has attributes and an HTML template. Changes take effect immediately, you see the preview on the right.
# Fields: see “Field help” below the preview.

name: ${name}                # tag in the document: <${name} …></${name}>
kind: block
title: ${title}
icon: ▣
description: Short description for the picker
useWhen: What is this block good for? One sentence.

attributes:                 # offered in the properties editor and in autocompletion
  heading:
    label: Heading
    default: Heading
  status:
    label: Status
    values: [open, active, done]   # selection list
    default: open

# Placeholders: {{attribute}}, {{attribute|filter}} (direction, arrow, lower, upper),
# {{#attribute}} … {{/attribute}} only if set, {{content}} = text between the tags (Markdown/HTML)
html: |
  <div class="box {{status}}">
    <div class="head">{{heading}} <span class="status">{{status}}</span></div>
    <div class="content">{{content}}</div>
  </div>

css: |                      # only colors from the theme (--doc-*), then it fits light and dark
  .box { border: 1px solid var(--doc-border); border-radius: var(--doc-radius); padding: 10px 14px; background: var(--doc-surface); }
  .head { font-weight: 650; display: flex; justify-content: space-between; gap: 8px; }
  .status { font-size: 11px; font-weight: 600; border-radius: 999px; padding: 1px 8px; background: var(--doc-surface-2); }
  .active .status { background: var(--doc-primary-fill); color: var(--doc-primary-ink); }
  .done .status { background: var(--doc-success-fill); color: var(--doc-success-ink); }
  .content > :first-child { margin-top: 4px; } .content > :last-child { margin-bottom: 0; }

template: |                 # example for the picker dialog and the preview
  <${name} heading="Example" status="active">
    Content with **Markdown**.
  </${name}>
`,

  extendHead: (title) => `# Customized built-in type “${title}”. Deleting restores the original.
# The behavior (editor, arrangement) stays built in. Texts, example and look can be changed.`,
  extendCssNote: '# Custom CSS is appended after the built-in one and overrides it.',
  extendExample: 'e.g.',
  extendReference: '# Built-in CSS for reference (classes):',

  templateStarter: (title) => `---
template:
  title: ${title}
  description: What is the template for? One sentence.
  folder: ""                  # target folder, e.g. Meetings
  name: "{{date}}-{{title|slug}}"   # file name; numbered sequentially with {{number}}
status: draft
date: "{{date}}"
---
# {{title}}

Text of the new page. Placeholders: {{title}}, {{number}}, {{date}}, {{author}}.
`,
};

export const de: CoreContent = {
  graphStarter: (name, title) => `# Diagrammtyp „${title}“
# Änderungen wirken sofort, rechts siehst du die Vorschau.
# Felder: siehe „Felder-Hilfe“ unter der Vorschau.

name: ${name}                # Tag im Dokument: <${name}> … </${name}>
title: ${title}
icon: ◇
description: Kurze Beschreibung für die Auswahl
useWhen: Wofür eignet sich der Typ? Ein Satz.
direction: tb               # tb = oben → unten, lr = links → rechts

node:                       # Aussehen ohne besondere Art
  color: surface            # primary, system, person, external, success, warning, danger, surface, plain, dark
  shape: box                # box, pill, circle, hexagon, cylinder, queue, person, document

tags:                       # Arten, die man mit [name] setzt
  wichtig:
    label: Wichtig
    color: primary
  extern:
    label: Extern
    kind: Extern            # Untertitel im Element
    color: external

arrows:                     # Pfeile und ihre Bedeutung
  "->":
    label: Verbindung
  "-->":
    label: optional
    dashed: true

template: |                 # Beispiel für Auswahl-Dialog und Vorschau
  Start [wichtig] -> Mitte: weiter
  Mitte -> Partner [extern]
  Mitte --> Ende
`,

  blockStarter: (name, title) => `# Baustein „${title}“
# Ein Baustein hat Attribute und eine HTML-Vorlage. Änderungen wirken sofort, rechts siehst du die Vorschau.
# Felder: siehe „Felder-Hilfe“ unter der Vorschau.

name: ${name}                # Tag im Dokument: <${name} …></${name}>
kind: baustein
title: ${title}
icon: ▣
description: Kurze Beschreibung für die Auswahl
useWhen: Wofür eignet sich der Baustein? Ein Satz.

attributes:                 # werden im Eigenschaften-Editor und in der Autovervollständigung angeboten
  titel:
    label: Titel
    default: Titel
  status:
    label: Status
    values: [offen, aktiv, fertig]   # Auswahlliste
    default: offen

# Platzhalter: {{attribut}}, {{attribut|filter}} (richtung, pfeil, klein, gross),
# {{#attribut}} … {{/attribut}} nur wenn gesetzt, {{inhalt}} = Text zwischen den Tags (Markdown/HTML)
html: |
  <div class="box {{status}}">
    <div class="kopf">{{titel}} <span class="status">{{status}}</span></div>
    <div class="inhalt">{{inhalt}}</div>
  </div>

css: |                      # nur Farben aus dem Theme (--doc-*), dann passt es hell und dunkel
  .box { border: 1px solid var(--doc-border); border-radius: var(--doc-radius); padding: 10px 14px; background: var(--doc-surface); }
  .kopf { font-weight: 650; display: flex; justify-content: space-between; gap: 8px; }
  .status { font-size: 11px; font-weight: 600; border-radius: 999px; padding: 1px 8px; background: var(--doc-surface-2); }
  .aktiv .status { background: var(--doc-primary-fill); color: var(--doc-primary-ink); }
  .fertig .status { background: var(--doc-success-fill); color: var(--doc-success-ink); }
  .inhalt > :first-child { margin-top: 4px; } .inhalt > :last-child { margin-bottom: 0; }

template: |                 # Beispiel für Auswahl-Dialog und Vorschau
  <${name} titel="Beispiel" status="aktiv">
    Inhalt mit **Markdown**.
  </${name}>
`,

  extendHead: (title) => `# Angepasster eingebauter Typ „${title}“. Löschen stellt das Original wieder her.
# Das Verhalten (Editor, Anordnung) bleibt eingebaut. Ändern lassen sich Texte, Beispiel und Aussehen.`,
  extendCssNote: '# Eigenes CSS wird nach dem eingebauten angehängt und überschreibt es.',
  extendExample: 'z. B.',
  extendReference: '# Eingebautes CSS zum Nachschlagen (Klassen):',

  templateStarter: (title) => `---
template:
  title: ${title}
  description: Wofür ist die Vorlage? Ein Satz.
  folder: ""                  # Zielordner, z. B. Besprechungen
  name: "{{datum}}-{{titel|slug}}"   # Dateiname; mit {{nummer}} fortlaufend nummeriert
status: entwurf
date: "{{datum}}"
---
# {{titel}}

Text der neuen Seite. Platzhalter: {{titel}}, {{nummer}}, {{datum}}, {{autor}}.
`,
};

/** Content for a document language; English unless a version for the language exists. */
export function coreContent(lang: string): CoreContent {
  return lang === 'de' ? de : en;
}
