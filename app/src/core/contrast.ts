// Contrast according to WCAG 2: reads colors the way getComputedStyle returns them – rgb()/rgba() and, for
// color-mix() and color spaces, color(srgb r g b / a) with values from 0 to 1. Purely computational, so testable.

/** [r, g, b, a] with r, g, b in 0–255 and a in 0–1, or null if the format is unknown. */
export function parseColor(c: string): [number, number, number, number] | null {
  let m = c.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return p.length >= 3 && p.slice(0, 3).every(Number.isFinite) ? [p[0], p[1], p[2], p[3] ?? 1] : null;
  }
  m = c.match(/^color\(srgb\s+([^)]+)\)$/);
  if (m) {
    const p = m[1].split(/[\s/]+/).filter(Boolean).map(Number);
    return p.length >= 3 && p.slice(0, 3).every(Number.isFinite) ? [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1] : null;
  }
  return null;
}

/** Relative luminance 0 (black) to 1 (white). */
export function luminance([r, g, b]: number[]): number {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(a: number[], b: number[]): number {
  const l1 = luminance(a), l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** White or near-black – whichever is more readable on this background. */
export function readableOn(bg: number[]): '#fff' | '#16181d' {
  return contrastRatio([255, 255, 255], bg) >= contrastRatio([22, 24, 29], bg) ? '#fff' : '#16181d';
}
