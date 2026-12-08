// Sequence shorthand (plugins/charts.ts): frames alt/opt/loop/par with else and end, in every language; the text changes
// of the editor (moving a message or participant, a new label).
import assert from 'node:assert/strict';
import { setLocale } from '../src/core/i18n/index';
import { parseSequence, moveLine, moveParticipant, setMessageLabel } from '../src/plugins/charts';

setLocale('en');

{
  const r = parseSequence('A -> B: call\nloop: every minute\n  alt paid\n    B --> A: ok\n  else\n    B --> A: no\n  end\nend\nLoop Service -> A: still a message');
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.steps.map((s) => (s.kind === 'msg' ? s.n : s.kind === 'block' ? `${s.op}:${s.label}` : s.kind === 'else' ? `else:${s.label}` : s.kind)),
    [1, 'loop:every minute', 'alt:paid', 2, 'else:', 3, 'end', 'end', 4]);
  assert.deepEqual(r.participants.map((p) => p.name), ['A', 'B', 'Loop Service']);
}
{
  // German aliases, the frame keeps the UML operator
  const r = parseSequence('Schleife: jede Minute\n  A -> B: x\nEnde\nalternative: bezahlt\n  A -> B: y\nsonst: offen\nende');
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.steps.filter((s) => s.kind === 'block').map((s) => s.kind === 'block' && s.op), ['loop', 'alt']);
}
{
  // else only in alt and par, end needs an open frame, an open frame is closed at the end
  const r = parseSequence('opt: x\n  A -> B\nelse\nend\nend\npar\n  A -> B');
  assert.deepEqual(r.problems.map((p) => `${p.line} ${p.message}`), ['2 "else" only inside alt or par', '4 "end" without an open frame', '5 frame not closed with "end"']);
  assert.equal(r.steps.filter((s) => s.kind === 'end').length, 2);
}
{
  // a message moves into a frame and out again, the "end" stays
  const raw = 'A -> B: one\nopt: x\n  B --> A: two\nend\nA -> C: three';
  assert.equal(moveLine(raw, 4, 3), 'A -> B: one\nopt: x\n  B --> A: two\nA -> C: three\nend');
  assert.equal(moveLine(raw, 2, 5), 'A -> B: one\nopt: x\nend\nA -> C: three\n  B --> A: two');
}
{
  // columns follow the first mention: a line that only declares moves, otherwise a line with the name is added
  const order = (raw: string) => parseSequence(raw).participants.map((p) => p.name).join(' ');
  const raw = '  Shop [person]: web\n  Shop -> API: call\n  API -> DB: read';
  assert.equal(moveParticipant(raw, 2, 0), '  DB\n  Shop [person]: web\n  Shop -> API: call\n  API -> DB: read');
  assert.equal(moveParticipant(raw, 0, 1), '  API\n  Shop [person]: web\n  Shop -> API: call\n  API -> DB: read');
  assert.equal(order(moveParticipant(raw, 0, 2)), 'API DB Shop');
  assert.equal(moveParticipant('A -> B\nC: later', 2, 0), 'C: later\nA -> B', 'the declaration itself moves');
}
{
  assert.equal(setMessageLabel('  A -> B: old\n  B --> A', 0, 'new: with colon'), '  A -> B: new: with colon\n  B --> A');
  assert.equal(setMessageLabel('A -> B\nB --> A: x', 1, ''), 'A -> B\nB --> A');
  assert.equal(setMessageLabel('A -> B', 0, 'call'), 'A -> B: call');
}
