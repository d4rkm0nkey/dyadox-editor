# Search

Full-text search across everything the person may see. Permissions filter **in the SQL query**, not afterwards. That way a page can never leak through the hit count, snippet or order.

![Search](Search/flow.viz)

## Query

```sql
WITH q AS (SELECT websearch_to_tsquery('german', @query) AS tsq)
SELECT p."SpaceId", p."Path", p."Title",
       ts_headline('german', p."Body", q.tsq,
                   'StartSel=<mark>, StopSel=</mark>, MaxFragments=2, MaxWords=18') AS snippet,
       ts_rank_cd(p."Search", q.tsq)                                              AS rank
FROM   "Pages" p, q
WHERE  p."Search" @@ q.tsq
  AND  p."SpaceId" = ANY(@visibleSpaces)          -- uuid[]
ORDER  BY rank DESC
LIMIT  @take;
```

- `@visibleSpaces` is a `uuid[]` parameter. This works in one query even with thousands of spaces.
- `websearch_to_tsquery` takes the person's input directly and safely: words, `"exact phrase"`, `-exclude`, `or`. No custom parser is needed.
- German stemming finds "Gutschriften" for "Gutschrift" and "veröffentlicht" for "veröffentlichen".
- `ts_headline` is expensive. Once measurements call for it, it only runs on the `LIMIT` hits (subquery with rank first, snippet afterwards).
- **Suggestions while typing** (titles): `"Title" % @prefix OR "Title" ILIKE @prefix || '%'` via the `pg_trgm` index, sorted by `similarity`. This also finds typos like "Gutschirft".
- Preview and draft spaces are not in `@visibleSpaces`; they should not duplicate hits.
- `space=` in the request narrows the search to one space and its sub-spaces (intersection with the visible ones).

## Indexing

![Indexing](Search/indexing.viz)

| Column in `Pages` | Content | Weight in `Search` |
|---|---|---|
| `Title` | first `#` heading, otherwise file name without extension | A |
| `Headings` | all further headings | B |
| `Body` | prose, tables, short notation in components (`LoanService -> Pulsar: …`), attributes such as `title="…"` and `label="…"` | D |

PostgreSQL generates the `Search` column itself (generated column, see [Data model](../Architecture/Data-model.md#setting-up-postgresql)). The index only writes the three text columns.

The short notation of the diagrams is text on purpose. That is why the search also finds names that only appear in a diagram. For the server it is enough to take the content of component tags as text. It does not have to understand the diagrams.

## Links and backlinks

| Notation | Resolution |
|---|---|
| `[Text](Credit-note.md)` | relative to the page, in the same space |
| `![Title](Returns/context.viz)` | relative, kind `Embed` |
| `[Text](space:retoure-api/Credit-note.md)` | another space by slug |
| `[Text](https://…)` | external, not stored |

- `IsBroken = true` if the target is missing. The UI shows broken links in the space, **but only links to visible targets**. A link into an invisible space is, for the person, simply a link that doesn't open (404).
- When a page is deleted or renamed, the index sets all links to it to `IsBroken`. If it comes back, they become valid again. For this the index looks up `(TargetSpaceId, TargetPath)`.
