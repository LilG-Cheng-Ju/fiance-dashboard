import type { ChartSeriesType } from './snapshot-chart.utils';

/** Runtime chart color and typography tokens resolved from CSS custom properties. */
export interface ChartTokens {
  text: string;
  textPrimary: string;
  muted: string;
  border: string;
  surface: string;
  surfaceMuted: string;
  accent: string;
  accentInk: string;
  positive: string;
  negative: string;
  netWorth: string;
  stock1: string;
  stock2: string;
  stock3: string;
  cash: string;
  liability: string;
  creditCard: string;
  other: string;
  gold: string;
}

const LIGHT_FALLBACKS: ChartTokens = {
  text: '#526075',
  textPrimary: '#141C2B',
  muted: '#5E6D82',
  border: 'rgba(15, 40, 78, 0.11)',
  surface: '#FFFFFF',
  surfaceMuted: '#EEF2F7',
  accent: '#1D5FA7',
  accentInk: '#174B87',
  positive: '#C83E3B',
  negative: '#157A5B',
  netWorth: '#0F284E',
  stock1: '#0F284E',
  stock2: '#1D5FA7',
  stock3: '#4B7FB8',
  cash: '#64748B',
  liability: '#9A5B25',
  creditCard: '#B57C47',
  other: '#7C6A9E',
  gold: '#8C7851',
};

const DARK_FALLBACKS: ChartTokens = {
  text: '#9BA8BC',
  textPrimary: 'rgba(241, 245, 249, 0.90)',
  muted: '#8494AB',
  border: 'rgba(226, 232, 240, 0.12)',
  surface: '#171E29',
  surfaceMuted: '#1F2836',
  accent: '#60A5FA',
  accentInk: '#93C5FD',
  positive: '#F87171',
  negative: '#34D399',
  netWorth: '#E2EBF6',
  stock1: '#93C5FD',
  stock2: '#60A5FA',
  stock3: '#3B82F6',
  cash: '#94A3B8',
  liability: '#D99B5E',
  creditCard: '#E2B07E',
  other: '#B2A1D1',
  gold: '#C2AD7E',
};

/**
 * Read active CSS custom properties from the root element for Canvas/ECharts renderers.
 * Provides safe fallbacks in non-browser/JSDOM environments where stylesheets are absent.
 */
export function readChartTokens(root?: HTMLElement | null): ChartTokens {
  const target = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  const isDark = target?.dataset?.['theme'] === 'dark';
  const fallbacks = isDark ? DARK_FALLBACKS : LIGHT_FALLBACKS;

  if (!target || typeof getComputedStyle !== 'function') {
    return { ...fallbacks };
  }

  const cs = getComputedStyle(target);
  const token = (name: string, fallback: string): string => {
    const value = cs.getPropertyValue(name).trim();
    return value || fallback;
  };

  return {
    text: token('--color-text-secondary', fallbacks.text),
    textPrimary: token('--color-text-primary', fallbacks.textPrimary),
    muted: token('--color-text-muted', fallbacks.muted),
    border: token('--color-border', fallbacks.border),
    surface: token('--color-surface', fallbacks.surface),
    surfaceMuted: token('--color-surface-muted', fallbacks.surfaceMuted),
    accent: token('--color-accent', fallbacks.accent),
    accentInk: token('--color-accent-ink', fallbacks.accentInk),
    positive: token('--color-positive', fallbacks.positive),
    negative: token('--color-negative', fallbacks.negative),
    netWorth: token('--color-chart-net-worth', fallbacks.netWorth),
    stock1: token('--color-chart-stock-1', fallbacks.stock1),
    stock2: token('--color-chart-stock-2', fallbacks.stock2),
    stock3: token('--color-chart-stock-3', fallbacks.stock3),
    cash: token('--color-chart-cash', fallbacks.cash),
    liability: token('--color-chart-liability', fallbacks.liability),
    creditCard: token('--color-chart-credit-card', fallbacks.creditCard),
    other: token('--color-chart-other', fallbacks.other),
    gold: token('--color-chart-gold', fallbacks.gold),
  };
}

/** Resolve the categorical chart color for a trend series type. */
export function resolveChartSeriesColor(type: ChartSeriesType, tokens: ChartTokens): string {
  switch (type) {
    case 'NET_WORTH':
      return tokens.netWorth;
    case 'STOCK':
      return tokens.stock1;
    case 'CASH':
      return tokens.cash;
    case 'CRYPTO':
      return tokens.other;
    case 'GOLD':
      return tokens.gold;
    case 'LIABILITY':
      return tokens.liability;
    case 'CREDIT_CARD':
      return tokens.creditCard;
  }
}

/** Resolve the categorical chart color for an asset category key. */
export function resolveAssetCategoryColor(assetType: string, tokens: ChartTokens): string {
  switch (assetType.toUpperCase()) {
    case 'STOCK':
      return tokens.stock1;
    case 'CASH':
      return tokens.cash;
    case 'LIABILITY':
      return tokens.liability;
    case 'CREDIT_CARD':
      return tokens.creditCard;
    case 'GOLD':
      return tokens.gold;
    case 'CRYPTO':
    case 'PENDING':
    default:
      return tokens.other;
  }
}

/** Return ordered Steel Blue categorical steps for multi-slice stock/holdings donuts. */
export function getStockPaletteSteps(tokens: ChartTokens): readonly string[] {
  return [tokens.stock1, tokens.stock2, tokens.stock3, tokens.cash, tokens.other];
}

/** Convert a hex or rgb(...) color string into rgba(...) with the requested alpha. */
export function withColorAlpha(color: string, alpha: number): string {
  const trimmed = color.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (hexMatch) {
    const raw = hexMatch[1];
    const full =
      raw.length === 3
        ? raw
            .split('')
            .map((ch) => ch + ch)
            .join('')
        : raw;
    const r = Number.parseInt(full.slice(0, 2), 16);
    const g = Number.parseInt(full.slice(2, 4), 16);
    const b = Number.parseInt(full.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(trimmed);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }

  return trimmed;
}
