// Types for the message catalogs (./messages/*.ts).

/** A text, or plural forms chosen by the parameter `n` (Intl.PluralRules categories). */
export type Msg = string | { zero?: string; one?: string; two?: string; few?: string; many?: string; other: string };

/** English catalog of an area: the reference for all other languages. */
export type Messages = Record<string, Msg>;

/** Translation of an area: must contain every key of the English catalog. */
export type Translation<T extends Messages> = { [K in keyof T]: Msg };
