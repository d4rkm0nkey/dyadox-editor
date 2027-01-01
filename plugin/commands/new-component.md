---
description: Create a new diagram type for Dyadox (components/<name>.plugin.yaml) and check it
argument-hint: "<what the type should show>"
allowed-tools: Bash(dyadox:*), Read, Write, Edit, Glob
---

Create a new diagram type for Dyadox: $ARGUMENTS

1. **First check whether something already fits.** Read `AGENTS.md` in the docs folder. If an existing type with its kinds (`[tag]`) or attributes is enough, suggest that and create nothing.
2. **Choose the sort of type:**
   - Boxes and arrows (elements, connections, groups): graph type, a description only, no code.
   - Single building block with attributes and an HTML template (key figure, card): `kind: block`.
3. **Start from an existing type:** find the most similar one in `components/` and copy its structure. Fields of graph types: `name`, `title`, `icon`, `description`, `useWhen`, `direction`, `layout`, `members`, `node`, `tags` (kinds with `label`, `color`, `shape`, `kind`, `badge`, `html`), `arrows`, `template`, `syntax`, `css`.
4. **Rules:**
   - `name` only lowercase letters, digits and hyphens, unique across all subfolders.
   - Colors only as theme names (`primary`, `system`, `person`, `external`, `success`, `warning`, `danger`, `surface`, `plain`) or in CSS as `var(--doc-…)`. No fixed colors.
   - `useWhen` in one sentence: when do you use this type instead of another one?
   - `template` is a small, realistic example that shows all kinds and arrows.
   - Write the texts in the language of the existing types.
5. **Save it** as `components/<category>/<name>.plugin.yaml`, in the same category as similar types.
6. **Check:** the hook reports mistakes in the file. Then run `dyadox docs`, so that `AGENTS.md` knows the type, and `dyadox check` for all docs.
   Draw the `template` as an acceptance test: put it into a file `.dyadox/probe.viz`, run `dyadox render .dyadox/probe.viz` and the same with `--theme dark`, look at both images and fix the findings. Delete the file afterwards.
7. **Show it:** if there is a gallery or overview page with all types, add a section with the example there. Tell the user that the type is in the app under “＋ Diagram”.
