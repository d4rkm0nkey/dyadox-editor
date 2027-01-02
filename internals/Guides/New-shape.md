---
title: Add a shape for a box
covers:
  - app/src/plugins/graph/look.ts
---
# Add a shape for a box

The boxes of a diagram type can have nine shapes, from `box` to `document`. If you need another one, it takes two small changes in the code. It reaches your docs with the next version of Dyadox.

This cloud is an example. It was made with the two steps below and is not part of Dyadox:

![A cloud as a shape: the line begins at its edge](New-shape/cloud.png)

## Draw it

1. Add the name to the type of `shape` and to the list `SHAPES`, both in [spec.ts](../../app/src/plugins/graph/spec.ts). The app and `dyadox check` use this list.
2. Add the outline to `NODE_SHAPES` in [look.ts](../../app/src/plugins/graph/look.ts): a function from width and height to an SVG path, and the padding that keeps the text inside.

   ```ts
   cloud: {
     pad: '22px 30px 12px',
     path: (w, h) => `M${w * .2},${h - .5}H${w * .82}`                  // the flat base
       + `A${w * .16},${h * .28} 0 0 0 ${w * .84},${h * .42}`           // right
       + `A${w * .2},${h * .3} 0 0 0 ${w * .52},${h * .2}`              // top right
       + `A${w * .18},${h * .26} 0 0 0 ${w * .2},${h * .42}`            // top left
       + `A${w * .18},${h * .29} 0 0 0 ${w * .2},${h - .5}Z`,           // left
   },
   ```

Size, colors, the legend and the ends of the lines follow from this. The padding is set before the box is measured, and lines go on until they meet the path.

## Tell people about it

The shapes are listed in these places:

- [content/core.ts](../../app/src/core/i18n/content/core.ts), once per language
- `wsFieldShape` in [diagramEditor.ts](../../app/src/core/i18n/messages/diagramEditor.ts)
- `app/FORMAT.md` and, in German, `app/FORMAT.de.md`
- the page about own types in both handbooks (`Customizing.md` and `Anpassen.md`)

## Think of older versions

Unlike an unknown field, an unknown shape is an error, and an older Dyadox does not load the type at all. In place of each diagram the page says “Unknown type”, and `check` reports `"shape" must be one of: box, rounded, pill, …` at the type file. Neither tells people what to do. So write `requires:` with the version that knows the shape into the type file. Then `check` says “This type needs Dyadox … or newer”. The page still says only “Unknown type”.

## Check

In a docs folder with a type that uses the shape:

```bash
npm run build
node dist-cli/dyadox.mjs render <page>
```

Look at a box with one word and at one with a long name. An outline that fits both is the difficult part.
