// The Markdown editor parses GFM like markdown-it in core/render.ts: strikethrough, tables, task lists, bare URLs
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { langExt } from '../src/editors/cm';

const doc = ['Some ~~old~~ text, see https://example.com.', '', '- [x] done', '', '| a | b |', '|---|---|', '| 1 | 2 |'].join('\n');
const state = EditorState.create({ doc, extensions: langExt('md') });
const nodes: string[] = [];
ensureSyntaxTree(state, doc.length, 5000)!.iterate({ enter: (n) => { nodes.push(`${n.name} ${doc.slice(n.from, n.to)}`); } });

assert.ok(nodes.includes('Strikethrough ~~old~~'));
assert.ok(nodes.includes('URL https://example.com'));
assert.ok(nodes.includes('TaskMarker [x]'));
assert.ok(nodes.some((n) => n.startsWith('Table ')));

console.log('gfm: ok');
