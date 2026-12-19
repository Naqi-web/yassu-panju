/**
 * art.js — every picture in the game, drawn as inline SVG in code.
 * No image files, so the site loads fast on phones and works offline.
 *
 *   Art.jalebi(size)        the spiral sweet (loader, background, logo)
 *   Art.hand(n, opts)       a hand showing n fingers (1..5), with bangles
 *   Art.food(name, size)    a logo: jalebi, samosa, lassi, ladoo, chai, paratha, golgappa, kulfi
 */
(function () {
  const NS = 'http://www.w3.org/2000/svg';

  /** Archimedean spiral path: r grows linearly with angle. That's a jalebi. */
  function spiralPath(cx, cy, turns, maxR, steps = 160) {
    let d = '';
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = t * turns * Math.PI * 2;
      const r = 2 + t * maxR;
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);
      d += (i === 0 ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2) + ' ';
    }
    return d;
  }

  function jalebi(size = 64) {
    const p = spiralPath(50, 50, 3.2, 40);
    return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
      <path d="${p}" fill="none" stroke="#b45309" stroke-width="13" stroke-linecap="round"/>
      <path d="${p}" fill="none" stroke="#f59e0b" stroke-width="9" stroke-linecap="round"/>
      <path d="${p}" fill="none" stroke="#fde68a" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="6 10" opacity=".85"/>
    </svg>`;
  }

  /**
   * A hand from the back, wrist at the bottom.
   * n = how many fingers are up: 1 index, 2 +middle, 3 +ring, 4 +little, 5 +thumb.
   */
  function hand(n = 5, { size = 80, skin = '#e8b48a', line = '#8a5a3b', bangle = '#dc2626' } = {}) {
    // finger: [x, width, full height, which count raises it]
    const fingers = [
      { x: 30, w: 13, h: 46, upAt: 1 }, // index
      { x: 45, w: 13, h: 50, upAt: 2 }, // middle
      { x: 60, w: 12, h: 46, upAt: 3 }, // ring
      { x: 74, w: 11, h: 36, upAt: 4 }, // little
    ];
    const palmTop = 62;
    let parts = '';
    for (const f of fingers) {
      const up = n >= f.upAt;
      const h = up ? f.h : 12;            // folded fingers are short knuckles
      const y = palmTop - h + 8;
      parts += `<rect x="${f.x}" y="${y}" width="${f.w}" height="${h}" rx="${f.w / 2}" fill="${skin}" stroke="${line}" stroke-width="2.2"/>`;
      if (up) parts += `<path d="M${f.x + 3} ${y + 9} h${f.w - 6}" stroke="${line}" stroke-width="1.4" opacity=".5"/>`;
    }
    // thumb: sticks out to the left when up, tucked across the palm when down
    const thumb = n >= 5
      ? `<rect x="20" y="58" width="14" height="42" rx="7" transform="rotate(-38 27 100)" fill="${skin}" stroke="${line}" stroke-width="2.2"/>`
      : `<rect x="24" y="76" width="30" height="12" rx="6" transform="rotate(-12 30 82)" fill="${skin}" stroke="${line}" stroke-width="2.2"/>`;
    return `<svg viewBox="0 0 100 140" width="${size}" height="${size * 1.4}" aria-hidden="true" class="hand-svg">
      ${n >= 5 ? thumb : ''}
      ${parts}
      <path d="M26 58 Q26 112 40 116 L72 116 Q88 112 87 58 Z" fill="${skin}" stroke="${line}" stroke-width="2.2"/>
      ${n < 5 ? thumb : ''}
      <rect x="38" y="112" width="38" height="28" fill="${skin}" stroke="${line}" stroke-width="2.2"/>
      <rect x="35" y="118" width="44" height="6" rx="3" fill="${bangle}"/>
      <rect x="35" y="126" width="44" height="5" rx="2.5" fill="#facc15"/>
      <rect x="35" y="133" width="44" height="5" rx="2.5" fill="#16a34a"/>
    </svg>`;
  }

  const foods = {
    jalebi: (s) => jalebi(s),
    samosa: (s) => `<svg viewBox="0 0 100 100" width="${s}" height="${s}" aria-hidden="true">
      <path d="M50 12 L90 84 Q50 94 10 84 Z" fill="#d97706" stroke="#78350f" stroke-width="4" stroke-linejoin="round"/>
      <path d="M50 12 L60 86" stroke="#92400e" stroke-width="3" opacity=".6"/>
      <circle cx="35" cy="66" r="3" fill="#fde68a"/><circle cx="66" cy="58" r="2.5" fill="#fde68a"/><circle cx="48" cy="44" r="2.5" fill="#fde68a"/>
      <path d="M10 84 Q50 94 90 84" fill="none" stroke="#fbbf24" stroke-width="3" stroke-dasharray="4 5"/>
    </svg>`,
    ladoo: (s) => `<svg viewBox="0 0 100 100" width="${s}" height="${s}" aria-hidden="true">
      <ellipse cx="50" cy="86" rx="38" ry="7" fill="#65a30d"/>
      <circle cx="50" cy="52" r="34" fill="#f59e0b" stroke="#b45309" stroke-width="4"/>
      ${[[38, 40], [58, 34], [64, 56], [44, 62], [52, 48], [32, 56], [62, 70]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#fcd34d"/>`).join('')}
      <circle cx="40" cy="36" r="6" fill="#fff7ed" opacity=".5"/>
    </svg>`,
    golgappa: (s) => `<svg viewBox="0 0 100 100" width="${s}" height="${s}" aria-hidden="true">
      <circle cx="50" cy="54" r="34" fill="#fbbf24" stroke="#a16207" stroke-width="4"/>
      <ellipse cx="50" cy="38" rx="16" ry="8" fill="#713f12"/>
      <ellipse cx="50" cy="37" rx="12" ry="5" fill="#22c55e"/>
      <circle cx="30" cy="62" r="2.5" fill="#a16207"/><circle cx="66" cy="68" r="2.5" fill="#a16207"/><circle cx="56" cy="76" r="2" fill="#a16207"/>
    </svg>`,
    lassi: (s) => `<svg viewBox="0 0 100 100" width="${s}" height="${s}" aria-hidden="true">
      <path d="M24 22 L76 22 L68 90 L32 90 Z" fill="#fff7ed" stroke="#9a3412" stroke-width="4" stroke-linejoin="round"/>
      <path d="M26 36 L74 36" stroke="#fdba74" stroke-width="3"/>
      <ellipse cx="50" cy="22" rx="28" ry="8" fill="#fef3c7" stroke="#9a3412" stroke-width="3"/>
      <rect x="56" y="4" width="6" height="30" rx="3" transform="rotate(18 59 19)" fill="#dc2626"/>
      <circle cx="44" cy="20" r="3" fill="#f472b6"/>
    </svg>`,
    chai: (s) => `<svg viewBox="0 0 100 100" width="${s}" height="${s}" aria-hidden="true">
      <path d="M36 14 q-6 8 0 14 q6 6 0 14" fill="none" stroke="#a8a29e" stroke-width="3" stroke-linecap="round" opacity=".8"/>
      <path d="M56 10 q-6 8 0 14 q6 6 0 14" fill="none" stroke="#a8a29e" stroke-width="3" stroke-linecap="round" opacity=".8"/>
      <path d="M24 44 L76 44 L70 86 L30 86 Z" fill="#c2410c" stroke="#7c2d12" stroke-width="4" stroke-linejoin="round"/>
      <ellipse cx="50" cy="44" rx="26" ry="6" fill="#b45309" stroke="#7c2d12" stroke-width="3"/>
      <path d="M76 52 q14 2 10 16 q-3 8 -12 8" fill="none" stroke="#7c2d12" stroke-width="5"/>
      <path d="M30 64 h40" stroke="#fde68a" stroke-width="3" stroke-dasharray="2 5"/>
    </svg>`,
    paratha: (s) => `<svg viewBox="0 0 100 100" width="${s}" height="${s}" aria-hidden="true">
      <circle cx="50" cy="50" r="40" fill="#fcd34d" stroke="#a16207" stroke-width="4"/>
      <circle cx="50" cy="50" r="28" fill="none" stroke="#d97706" stroke-width="2" opacity=".6"/>
      <circle cx="50" cy="50" r="16" fill="none" stroke="#d97706" stroke-width="2" opacity=".6"/>
      ${[[36, 34], [64, 40], [40, 64], [62, 64], [50, 24], [26, 52], [74, 54]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="4" ry="2.5" fill="#92400e" opacity=".55"/>`).join('')}
      <rect x="58" y="22" width="16" height="12" rx="3" fill="#fef9c3" stroke="#ca8a04" stroke-width="2"/>
    </svg>`,
    kulfi: (s) => `<svg viewBox="0 0 100 100" width="${s}" height="${s}" aria-hidden="true">
      <rect x="45" y="66" width="10" height="30" rx="4" fill="#d6a46b" stroke="#92400e" stroke-width="2.5"/>
      <path d="M32 24 Q32 8 50 8 Q68 8 68 24 L64 70 Q50 76 36 70 Z" fill="#fde68a" stroke="#b45309" stroke-width="4" stroke-linejoin="round"/>
      <path d="M33 40 Q50 48 67 40" fill="none" stroke="#16a34a" stroke-width="5" stroke-linecap="round"/>
      <circle cx="42" cy="56" r="2.5" fill="#16a34a"/><circle cx="56" cy="60" r="2.5" fill="#16a34a"/><circle cx="50" cy="26" r="2.5" fill="#f472b6"/>
    </svg>`,
  };

  function food(name, size = 48) {
    return (foods[name] || foods.jalebi)(size);
  }

  const labels = {
    jalebi: 'Jalebi', samosa: 'Samosa', lassi: 'Lassi', ladoo: 'Ladoo',
    chai: 'Chai', paratha: 'Paratha', golgappa: 'Golgappa', kulfi: 'Kulfi',
  };

  window.Art = { jalebi, hand, food, labels, NS };
})();
