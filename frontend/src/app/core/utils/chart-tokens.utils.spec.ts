import {
  getStockPaletteSteps,
  readChartTokens,
  resolveAssetCategoryColor,
  resolveChartSeriesColor,
  withColorAlpha,
} from './chart-tokens.utils';

describe('chart-tokens.utils', () => {
  it('reads CSS custom properties from the provided root element', () => {
    const el = document.createElement('div');
    el.style.setProperty('--color-text-secondary', '#123456');
    el.style.setProperty('--color-chart-net-worth', '#0F284E');
    el.style.setProperty('--color-chart-stock-2', '#1D5FA7');
    document.body.appendChild(el);

    try {
      const tokens = readChartTokens(el);
      expect(tokens.text).toBe('#123456');
      expect(tokens.netWorth).toBe('#0F284E');
      expect(tokens.stock2).toBe('#1D5FA7');
    } finally {
      el.remove();
    }
  });

  it('returns dark-mode fallback palette when data-theme is dark', () => {
    const el = document.createElement('div');
    el.dataset['theme'] = 'dark';

    const tokens = readChartTokens(el);
    expect(tokens.netWorth).toBe('#E2EBF6');
    expect(tokens.surface).toBe('#171E29');
    expect(tokens.liability).toBe('#D99B5E');
  });

  it('resolves categorical colors decoupled from polarity hues', () => {
    const tokens = readChartTokens(document.createElement('div'));
    expect(resolveChartSeriesColor('NET_WORTH', tokens)).toBe(tokens.netWorth);
    expect(resolveChartSeriesColor('CASH', tokens)).toBe(tokens.cash);
    expect(resolveChartSeriesColor('LIABILITY', tokens)).toBe(tokens.liability);
    expect(resolveAssetCategoryColor('STOCK', tokens)).toBe(tokens.stock1);
    expect(resolveAssetCategoryColor('CREDIT_CARD', tokens)).toBe(tokens.creditCard);
    expect(getStockPaletteSteps(tokens)).toEqual([
      tokens.stock1,
      tokens.stock2,
      tokens.stock3,
      tokens.cash,
      tokens.other,
    ]);
  });

  it('converts hex and rgb colors into rgba with alpha', () => {
    expect(withColorAlpha('#0F284E', 0.2)).toBe('rgba(15, 40, 78, 0.2)');
    expect(withColorAlpha('#abc', 0.5)).toBe('rgba(170, 187, 204, 0.5)');
    expect(withColorAlpha('rgb(10, 20, 30)', 0.1)).toBe('rgba(10, 20, 30, 0.1)');
  });
});
