// Sequence shorthand (plugins/charts.ts): frames alt/opt/loop/par with else and end, in every language.
import assert from 'node:assert/strict';
import { setLocale } from '../src/core/i18n/index';
import { parseSequence } from '../src/plugins/charts';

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
