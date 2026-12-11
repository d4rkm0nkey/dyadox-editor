/** `base`, or if that is taken the first free one of "base 2", "base 3" … (names of new elements, entries, lanes). */
export function uniqueName(base: string, taken: (name: string) => boolean): string {
  let name = base;
  for (let i = 2; taken(name); i++) name = `${base} ${i}`;
  return name;
}
