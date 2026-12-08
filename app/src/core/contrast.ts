// Contrast according to WCAG 2: reads colors the way getComputedStyle returns them – rgb()/rgba(), color(srgb r g b / a)
// with values from 0 to 1 (color-mix() in srgb) and oklch()/oklab() (the theme). Purely computational, so testable.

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
  m = c.match(/^okl(ab|ch)\(([^)]+)\)$/);
  if (m) {
    const p = m[2].split(/[\s/]+/).filter(Boolean).map((v) => (v === 'none' ? 0 : Number(v)));
    if (p.length < 3 || !p.slice(0, 3).every(Number.isFinite)) return null;
    const [L, a, b] = m[1] === 'ch' ? [p[0], p[1] * Math.cos(p[2] * Math.PI / 180), p[1] * Math.sin(p[2] * Math.PI / 180)] : p;
    // OKLab → linear sRGB (matrices from the OKLab definition), gamma encoded and clipped to the sRGB gamut
    const [l, M, S] = [[0.3963377774, 0.2158037573], [-0.1055613458, -0.0638541728], [-0.0894841775, -1.291485548]].map(([x, y]) => (L + x * a + y * b) ** 3);
    const rgb = [[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965], [-0.0041960863, -0.7034186147, 1.707614701]]
      .map(([x, y, z]) => { const v = Math.min(1, Math.max(0, x * l + y * M + z * S)); return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055); });
    return [rgb[0], rgb[1], rgb[2], p[3] ?? 1];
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
