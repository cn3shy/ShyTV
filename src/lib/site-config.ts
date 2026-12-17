/**
 * 站点品牌配置：通过环境变量在运行时配置网站名称与主题主色。
 *
 * - SITE_NAME：网站名称（默认 LibreTV）
 * - SITE_ACCENT_COLOR：整体主色（#RGB 或 #RRGGBB），自动推导 hover / 对比文字色 / 品牌渐变
 *
 * Logo 与默认亮暗模式（dark）保持固定。
 */

export interface SiteConfig {
  name: string;
  logo: string;
  /** 规范化后的主色（#rrggbb）；未配置或取值无效时为 null（使用内置配色） */
  accentColor: string | null;
  /** 注入到 <head> 的主题 CSS 变量覆盖（仅配置了有效主色时非空） */
  themeCss: string;
  /** 浏览器地址栏 / PWA 主题色 */
  themeColor: string;
}

/** 传给客户端组件的站点配置 */
export interface PublicSiteConfig {
  name: string;
  logo: string;
  accentColor: string | null;
}

export const DEFAULT_SITE_NAME = 'LibreTV';
export const DEFAULT_SITE_LOGO = '/icons/icon-512.png';

type RGB = [number, number, number];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 解析 #RGB / #RRGGBB 颜色，非法返回 null */
export function parseHexColor(input: string | undefined | null): RGB | null {
  if (!input) return null;
  let raw = input.trim();
  if (raw.startsWith('#')) raw = raw.slice(1);
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    return raw.split('').map((c) => parseInt(c + c, 16)) as RGB;
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
    ];
  }
  return null;
}

function toHex([r, g, b]: RGB): string {
  return (
    '#' +
    [r, g, b]
      .map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0'))
      .join('')
  );
}

/** 与目标色混合（weight 为目标色占比 0~1） */
function mix(a: RGB, b: RGB, weight: number): RGB {
  return [a[0] + (b[0] - a[0]) * weight, a[1] + (b[1] - a[1]) * weight, a[2] + (b[2] - a[2]) * weight];
}

function relativeLuminance([r, g, b]: RGB): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a: RGB, b: RGB): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

const WHITE: RGB = [255, 255, 255];
const DARK_ON_ACCENT: RGB = [8, 19, 31];
const BLACK: RGB = [0, 0, 0];

/** 主色实心底上的文字色：在白与深色之间选对比度更高者 */
function pickOnAccent(accent: RGB): RGB {
  const whiteContrast = contrastRatio(accent, WHITE);
  const darkContrast = contrastRatio(accent, DARK_ON_ACCENT);
  return whiteContrast >= darkContrast ? WHITE : DARK_ON_ACCENT;
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let rgb: [number, number, number];
  if (hue < 60) rgb = [c, x, 0];
  else if (hue < 120) rgb = [x, c, 0];
  else if (hue < 180) rgb = [0, c, x];
  else if (hue < 240) rgb = [0, x, c];
  else if (hue < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return [(rgb[0] + m) * 255, (rgb[1] + m) * 255, (rgb[2] + m) * 255];
}

/** 品牌渐变终色：主色色相偏移 +45°，稍提亮 */
function deriveBrandTo(accent: RGB): RGB {
  const [h, s, l] = rgbToHsl(accent);
  return hslToRgb(h + 45, clamp(s, 0.35, 1), clamp(l + 0.08, 0.4, 0.72));
}

function cssTriplet(rgb: RGB): string {
  return rgb
    .map((c) => clamp(Math.round(c), 0, 255))
    .join(' ');
}

function sanitizeName(raw: string | undefined): string {
  const name = raw?.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80);
  return name || DEFAULT_SITE_NAME;
}

function buildThemeCss(accent: RGB): string {
  const accentVar = cssTriplet(accent);
  const lightHoverVar = cssTriplet(mix(accent, BLACK, 0.12));
  const darkHoverVar = cssTriplet(mix(accent, WHITE, 0.15));
  const onAccentVar = cssTriplet(pickOnAccent(accent));
  const brandToVar = cssTriplet(deriveBrandTo(accent));
  // 用 html:root / html.dark 提高优先级，确保覆盖 globals.css 中的默认变量
  return [
    `html:root{--c-accent:${accentVar};--c-accent-hover:${lightHoverVar};--c-on-accent:${onAccentVar};--c-brand-from:${accentVar};--c-brand-to:${brandToVar}}`,
    `html.dark{--c-accent:${accentVar};--c-accent-hover:${darkHoverVar};--c-on-accent:${onAccentVar}}`,
  ].join('');
}

export function getSiteConfig(env: Record<string, string | undefined> = process.env): SiteConfig {
  const name = sanitizeName(env.SITE_NAME);

  const rawAccent = env.SITE_ACCENT_COLOR?.trim();
  const accent = parseHexColor(rawAccent);
  if (rawAccent && !accent) {
    console.warn('[LibreTV] SITE_ACCENT_COLOR 取值无效，已忽略（需为 #RGB 或 #RRGGBB）：', rawAccent);
  }

  return {
    name,
    logo: DEFAULT_SITE_LOGO,
    accentColor: accent ? toHex(accent) : null,
    themeCss: accent ? buildThemeCss(accent) : '',
    themeColor: accent ? toHex(accent) : '#0b101a',
  };
}

export function toPublicSiteConfig(config: SiteConfig): PublicSiteConfig {
  return {
    name: config.name,
    logo: config.logo,
    accentColor: config.accentColor,
  };
}
