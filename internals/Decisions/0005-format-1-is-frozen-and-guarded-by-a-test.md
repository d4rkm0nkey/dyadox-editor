---
status: proposed
date: 2026-12-05
recovered: 2027-01-01
covers:
  - app/FORMAT.md
  - app/tests/format.test.ts
---
# 5. Format 1 is frozen and guarded by a test

## Context and problem

Docs live longer than the version of the tool that wrote them. If an update reads an old diagram a little differently, nobody notices until somebody trusts a wrong picture.

## Options

1. **Change the format when needed** and ship a migration. FORMAT.md keeps this way open for a Format 2.
2. **Freeze it.** Add, but never remove, rename or change the meaning.

## Decision

Chosen: option 2, as a promise in [FORMAT.md](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/app/FORMAT.md): every future version reads Format 1 unchanged and with the same meaning. New types, attributes and fields are allowed, because old files do not contain them.

A promise needs a guard. [format.test.ts](../../app/tests/format.test.ts) reads sample docs, writes down what it understood (components, boxes, connections, code blocks) and compares that with a stored reading. Every difference makes it fail. The samples are meant to contain every rule, but some that came later are missing, for example variants and teams.

## Consequences

- Good, because the code behind can be rewritten: for boxes and connections the test notices a changed meaning at once.
- Good, because no team has to migrate its docs as long as Format 1 holds.
- Bad, because the guard has a gap. For types with their own shorthand, such as sequences and timelines, it compares only the tag and its attributes. If you change how their content is read, this test does not notice it.
- Bad, because everything old is read forever. This explains oddities such as `type#2` as a key in `layout.json`, and German and English keywords side by side.
- Bad, because the test compares meaning, not looks. A new version of the layout engine may still draw the same file differently.

## When to reconsider

When something important cannot be added without changing a meaning. Then new files say `format: 2`, and `dyadox check` of an older version reports an error. The editor does not look at this line.

## More information

In effect since the first commit (`1f1b80d`, 2026-12-05), with one exception on the same day: when the product got its name, the settings file became `dyadox.yaml` (`f5e0410`).

<!-- verify: ignore f5e0410 -->
