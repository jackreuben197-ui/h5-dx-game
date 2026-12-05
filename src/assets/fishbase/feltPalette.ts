import type { FeltColorFamily, TableAppearance } from '../../data/TexasGamePersonalSettings.js';

export const fishbaseFeltPalette: readonly FeltColorFamily[] = [
  { shades: ['#04553f', '#036a4f', '#007f5f', '#078e6b', '#0c9872'], swatchIndex: 2,
    previousShades: ['#0b5a45', '#0a6f54', '#0f8769', '#0d9370', '#139b78'], legacyColors: ['#079d80'] },
  { shades: ['#016149', '#017558', '#018a68', '#019b74', '#01ab81'], swatchIndex: 2 },
  { shades: ['#023729', '#0d4f3c', '#0b684c', '#12805a', '#12a05a'], swatchIndex: 4,
    previousShades: ['#167446', '#1a8d55', '#1fa664', '#23ba70', '#25c778'] },
  { shades: ['#0c411a', '#175928', '#237236', '#2f8a45', '#389d4f'], swatchIndex: 3,
    previousShades: ['#296638', '#317b44', '#3a9150', '#41a25a', '#46ae60'] },
  { shades: ['#003b40', '#055057', '#04676e', '#087f87', '#14989f'], swatchIndex: 2,
    previousShades: ['#0d4e53', '#105f65', '#137077', '#157d85', '#17868f'], legacyColors: ['#269fa8'] },
  { shades: ['#132741', '#1f3a5c', '#2b4e7c', '#35639e', '#4079bf'], swatchIndex: 1,
    previousShades: ['#1f3247', '#253c56', '#2c4765', '#314f71', '#355579'], legacyColors: ['#3296d2'] },
  { shades: ['#31214b', '#452f66', '#5a3f82', '#6f509f', '#8462ba'], swatchIndex: 2,
    previousShades: ['#463462', '#553f77', '#644a8c', '#70539d', '#7859a8'], legacyColors: ['#57427f'] },
  { shades: ['#510c22', '#6c142f', '#881d3e', '#a12e4e', '#b94062'], swatchIndex: 2,
    previousShades: ['#641d34', '#7a243f', '#8f2a4a', '#a02f53', '#ac3259'], legacyColors: ['#843f50'] },
  { shades: ['#1d2127', '#2a2f38', '#393f49', '#49505c', '#5a6270'], swatchIndex: 1,
    previousShades: ['#272a30', '#30323a', '#383b44', '#41454f', '#494e59'], legacyColors: ['#78858e', '#34383f'] },
  { shades: ['#0d0d0f', '#171719', '#23211e', '#302d29', '#3e3a34'], swatchIndex: 1,
    previousShades: ['#141416', '#1c1c1e', '#242426', '#2d2d30', '#37373a'] },
];

const emerald = ['#13a77d', '#108b68', '#0c664c', '#084433', '#063024'];
const aquaStops: Record<string, string[]> = {
  '#016149': ['#016f55', '#015c45', '#014433', '#012e22', '#012017'],
  '#017558': ['#028667', '#016f54', '#02523e', '#013729', '#01271c'],
  '#018a68': ['#029e79', '#018363', '#026149', '#014130', '#012e21'],
  '#019b74': ['#02b188', '#01936f', '#026d52', '#014936', '#013425'],
  '#01ab81': ['#02c496', '#01a27b', '#02785b', '#01513c', '#013929'],
};
// Wine and black-gold use separate highlight and shadow inks at each brightness.
const specialInks: Record<string, readonly [string, string]> = {
  '#510c22': ['#681a31', '#29060f'],
  '#6c142f': ['#85213e', '#380b17'],
  '#881d3e': ['#a3294f', '#481123'],
  '#a12e4e': ['#bd3a5e', '#571b2a'],
  '#b94062': ['#d64c73', '#652536'],
  '#0d0d0f': ['#1b1a17', '#040506'],
  '#171719': ['#262522', '#090a0d'],
  '#23211e': ['#31302b', '#0f1113'],
  '#302d29': ['#3e3c37', '#17181c'],
  '#3e3a34': ['#4d4a42', '#1f2127'],
};

function channels(hex: string): number[] {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}
function sum(hex: string): number {
  return channels(hex).reduce((a, b) => a + b, 0);
}
function scale(hex: string, factor: number): string {
  return '#' + channels(hex).map(c => Math.min(255, Math.round(c * factor)).toString(16).padStart(2, '0')).join('');
}

export function feltStops(color: string): string[] {
  const aqua = aquaStops[color];
  if (aqua) return aqua;
  const ink = specialInks[color];
  if (ink) return [ink[0], color, color, ink[1], ink[1]];
  const jade = fishbaseFeltPalette[0]!.shades;
  const reference = sum(jade[2]);
  if (jade.includes(color)) return emerald.map(stop => scale(stop, sum(color) / reference));
  return emerald.map(stop => scale(color, sum(stop) / reference));
}

// The pot uses the second radial stop of the selected felt shade.
export function applyPotTint(style: CSSStyleDeclaration, feltColor: string): void {
  const base = emerald[1]!;
  const tint = feltStops(feltColor)[1]!;
  function ink(original: string, alpha: number): string {
    const rgb = channels(tint === base ? original : scale(tint, sum(original) / sum(base)));
    return `rgba(${rgb.join(',')},${alpha})`;
  }
  style.setProperty('--fish-pot-body', `linear-gradient(${ink('#0c4034', .94)}, ${ink('#114e40', .91)} 40%, ${ink('#1a5e4e', .89)} 78%, ${ink('#347a68', .86)})`);
  style.setProperty('--fish-pot-ear', `linear-gradient(${ink('#062a22', .96)}, ${ink('#0a362c', .94)} 40%, ${ink('#144c3f', .92)} 78%, ${ink('#286858', .90)})`);
  style.setProperty('--fish-pot-crease', ink('#04241d', 1));
}

export function feltSurface(appearance: Readonly<TableAppearance>): string {
  const balanced = appearance.layout === 'balanced';
  const offsets = [0, 30, 55, 80, 100];
  const stops = feltStops(appearance.feltColor).map((color, i) => `<stop offset="${offsets[i]}%" stop-color="${color}"/>`).join('');
  // Match the 880 × 1564 nine-sliced rail artwork. Only the playing surface is painted.
  const grain = balanced ? 0.022 : 0.065;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="1564" viewBox="0 0 880 1564">
    <defs>
      <radialGradient id="felt" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(440 839) scale(${balanced ? '896 890' : '650 805'})">${stops}</radialGradient>
      <pattern id="grain" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M-1 1l2-2 M0 4l4-4 M3 5l2-2" stroke="white" opacity="${grain}" fill="none"/></pattern>
      <filter id="soft"><feGaussianBlur stdDeviation="4"/></filter>
      <mask id="surface"><rect width="880" height="1564" fill="white"/><path d="M-12 1380 Q440 1646 892 1380 V1580 H-12Z" filter="url(#soft)"/></mask>
    </defs>
    <g mask="url(#surface)"><rect width="880" height="1564" fill="url(#felt)"/><rect width="880" height="1564" fill="url(#grain)"/></g>
  </svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
