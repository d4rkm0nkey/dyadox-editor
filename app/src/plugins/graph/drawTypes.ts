// Types shared by the graph drawing (draw.ts) and its parts: style of a diagram type, interaction, options.
import type { GNode } from './model';
import type { Positions } from '../../core/store';
import type { GraphLayout, GraphLook, Marker } from './spec';
import type { labelSize, Run } from './route';

export interface GraphStyle {
  nodeClass(n: GNode): string;
  /** Fills the node. `body` is set when a <part> provides the content. */
  renderNode(n: GNode, el: HTMLElement, body: HTMLElement | null): void;
  edge(arrow: string): { dashed?: boolean; start?: Marker; end?: Marker };
  direction: 'DOWN' | 'RIGHT';
  /** Arrangement: layered (layers, default), tree (right-angled lines), radial (mind map: branches right and left of the root) */
  layout?: GraphLayout;
  /** Top-level groups as continuous lanes (swimlanes) */
  lanes?: boolean;
  /** Fixed look (attribute look): mono for print, sketch for a draft; clear or none is the default */
  look?: GraphLook;
  /** A number at the start of a connection label is a step and drawn as a circle (steps.ts) */
  numbered?: boolean;
  /** Connection labels are transitions "event [guard] / action", each part drawn in its own style */
  transitions?: boolean;
  /** `rank` of the element's kind: first or last layer, or beside its parent in a tree (spec.ts) */
  rank?(n: GNode): 'first' | 'last' | 'side' | undefined;
  /** `shape` of the element; one of NODE_SHAPES is drawn as SVG behind the text */
  shape?(n: GNode): string | undefined;
  /** `kind` of a group's tags, shown as a mark next to its title */
  groupKind?(tags: string[]): string | undefined;
  /** Member row at which an edge to `other` attaches (ERD: the foreign key), marked with data-row in the node */
  row?(n: GNode, other: GNode): number | undefined;
  /** Names for the legend below the drawing: arrows, and kinds whose boxes do not name them. Without it no legend. */
  legend?: { arrows: Record<string, string>; kinds: Record<string, string> };
}

export type Selection = { kind: 'node'; id: string } | { kind: 'edge'; line: number } | { kind: 'group'; id: string } | null;

export interface Interaction {
  selected: Selection;              // edge/group (for the panel)
  selectedNodes: string[];          // all selected nodes
  onSelect(sel: Selection): void;
  /** Select nodes; additive = add to / toggle in the selection */
  onSelectNodes(ids: string[], additive: boolean): void;
  onMove(moves: Record<string, { x: number; y: number }>): void;
  onConnect(from: string, to: string): void;
  /**
   * Preview in the HTML editor: drag, click, connect via the dot. No selection rectangle, no selection
   * of groups; a button "＋ Element".
   */
  moveOnly?: boolean;
  /**
   * Double-click on an empty area: new element. Position (top left corner) and group under the pointer.
   * `from`: dragged from this element's handle onto the empty area, the new element is connected to it.
   */
  onAddAt?(pos: { x: number; y: number }, group: string | undefined, from?: string): void;
  /** An end of the selected connection was dragged onto another element. */
  onReconnect?(line: number, end: 'from' | 'to', id: string): void;
  /** Swimlanes: elements were dragged into another lane (id → lane). */
  onLane?(moves: Record<string, string>): void;
  /** Double-click on an element: edit its name. */
  onEditNode?(id: string): void;
  /** Double-click on a connection or its label: edit the label. */
  onEditEdge?(line: number): void;
}

export interface DrawOptions {
  positions?: Positions;
  renderPart?(container: HTMLElement, html: string, offsetInRaw: number): void;
  interaction?: Interaction;
  /** Name of the figure for screen readers, e.g. the title of the diagram type ("C4 context"). */
  label?: string;
  /** Attributes of a link "[Name](target)" at an element or group (href, data-sd-link …). Without it, or while editing, the name is only marked. */
  link?(target: string): Record<string, string>;
}

export interface Rect { x: number; y: number; w: number; h: number }

export type LabelLayout = ReturnType<typeof labelSize> & { runs?: Run[][] };
