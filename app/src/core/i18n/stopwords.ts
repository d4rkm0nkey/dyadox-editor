// Stop words per document language: ignored by the full-text search and used to detect the
// language of a page (./docLang.ts). Lower case, ß already folded to ss where the search does so.

export const STOPWORDS: Record<string, readonly string[]> = {
  de: ('der die das den dem des ein eine einer eines einem einen und oder aber nicht ist sind war wird werden ' +
    'wie was wer wo wann warum welche welcher welches mit von zu zum zur im in am an auf aus bei für fur über uber unter ' +
    'nach vor es er sie wir ich du ihr man sich auch noch nur so dann wenn als da dass ob kann können muss müssen soll ' +
    'gibt hat haben habe sein bitte mir mich uns').split(' '),
  // Without words that can be search terms of their own: it (IT), will, may, can, must, do, no, us (US) …
  en: ('the a an of to is are was were be been being and or but not in on at by for with from as into about ' +
    'how what where when why which who whom this that these those he she we you they i me my our your their ' +
    'has have had if then than so also only there here please').split(' '),
};

/** All stop words of the given languages (default: all known), for the search. */
export function stopwordSet(langs: readonly string[] = Object.keys(STOPWORDS)): Set<string> {
  return new Set(langs.flatMap((l) => STOPWORDS[l] ?? []));
}
