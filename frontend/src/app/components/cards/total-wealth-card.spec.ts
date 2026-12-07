import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AssetStatus, AssetType, AssetView } from '../../core/models/asset.model';
import { TotalWealthCard, computeWealthAllocationSlices } from './total-wealth-card';

function makeAssetView(overrides: Partial<AssetView>): AssetView {
  return {
    id: 1,
    name: 'Test Asset',
    asset_type: AssetType.STOCK,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 100,
    book_value: 10000,
    average_cost: 100,
    include_in_net_worth: true,
    marketPrice: 120,
    nativeMarketValue: 12000,
    baseMarketValue: 12000,
    displayCurrency: 'TWD',
    displayAmount: 12000,
    exchangeRate: 1,
    unrealizedPnl: 2000,
    returnRate: 20,
    ...overrides,
  };
}

describe('TotalWealthCard & computeWealthAllocationSlices', () => {
  it('computes proportional category shares summing to 100% while ignoring excluded assets', () => {
    const assets: AssetView[] = [
      makeAssetView({ id: 1, asset_type: AssetType.STOCK, baseMarketValue: 60000 }),
      makeAssetView({ id: 2, asset_type: AssetType.CASH, baseMarketValue: 25000 }),
      makeAssetView({ id: 3, asset_type: AssetType.GOLD, baseMarketValue: 5000 }),
      makeAssetView({ id: 4, asset_type: AssetType.LIABILITY, baseMarketValue: -10000 }),
      makeAssetView({
        id: 5,
        asset_type: AssetType.STOCK,
        baseMarketValue: 999999,
        include_in_net_worth: false,
      }),
    ];

    const slices = computeWealthAllocationSlices(assets);
    expect(slices.map((s) => s.key)).toEqual(['stock', 'cash', 'other', 'liability']);
    expect(slices.map((s) => s.formattedPercent)).toEqual(['60%', '25%', '5%', '10%']);
  });

  it('renders net worth, composition bar, unrealized PnL, and debt summary without fake sparklines', () => {
    TestBed.configureTestingModule({
      imports: [TotalWealthCard],
    });
    const fixture: ComponentFixture<TotalWealthCard> = TestBed.createComponent(TotalWealthCard);
    fixture.componentRef.setInput('assets', [
      makeAssetView({
        id: 1,
        asset_type: AssetType.STOCK,
        baseMarketValue: 120000,
        returnRate: 20,
      }),
      makeAssetView({
        id: 2,
        asset_type: AssetType.CASH,
        baseMarketValue: 60000,
        returnRate: 0,
      }),
      makeAssetView({
        id: 3,
        asset_type: AssetType.CREDIT_CARD,
        baseMarketValue: -20000,
        returnRate: 0,
      }),
    ]);
    fixture.componentRef.setInput('baseCurrency', 'TWD');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('section.wealth-card')?.getAttribute('aria-label')).toBe('總資產淨值');
    expect(host.querySelector('.hero-backdrop[aria-hidden="true"]')).toBeTruthy();
    expect(host.querySelector('.allocation-bar')).toBeTruthy();
    expect(host.querySelectorAll('.allocation-legend .legend-item').length).toBe(3);
    expect(host.textContent).toContain('未實現損益');
    expect(host.textContent).toContain('▲');
    expect(host.textContent).toContain('總負債');
  });

  it('masks monetary amounts while keeping percentage-only composition in privacyMode', () => {
    TestBed.configureTestingModule({
      imports: [TotalWealthCard],
    });
    const fixture: ComponentFixture<TotalWealthCard> = TestBed.createComponent(TotalWealthCard);
    fixture.componentRef.setInput('assets', [
      makeAssetView({ id: 1, asset_type: AssetType.STOCK, baseMarketValue: 80000, returnRate: 10 }),
      makeAssetView({ id: 2, asset_type: AssetType.CASH, baseMarketValue: 20000, returnRate: 0 }),
    ]);
    fixture.componentRef.setInput('privacyMode', true);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.amount-hidden')?.textContent?.trim()).toBe('****');
    expect(host.textContent).toContain('已隱藏');
    expect(host.textContent).toContain('80%');
    expect(host.textContent).toContain('20%');
    expect(host.textContent).not.toContain('100,000');
  });

  it('skips null-FX assets across totals/slices and computes -100% ROI accurately from cost basis', () => {
    TestBed.configureTestingModule({
      imports: [TotalWealthCard],
    });
    const fixture: ComponentFixture<TotalWealthCard> = TestBed.createComponent(TotalWealthCard);
    fixture.componentRef.setInput('assets', [
      makeAssetView({
        id: 1,
        asset_type: AssetType.STOCK,
        book_value: 10000,
        baseBookValue: 10000,
        baseMarketValue: 0,
        unrealizedPnl: -10000,
        returnRate: -100,
      }),
      makeAssetView({
        id: 2,
        asset_type: AssetType.CASH,
        currency: 'USD',
        baseMarketValue: null,
        baseBookValue: null,
        displayAmount: null,
        exchangeRate: null,
        unrealizedPnl: null,
        fxUnavailable: true,
      }),
      makeAssetView({
        id: 3,
        asset_type: AssetType.PENDING,
        currency: 'USD',
        baseMarketValue: null,
        exchangeRate: null,
        fxUnavailable: true,
      }),
      makeAssetView({
        id: 4,
        asset_type: AssetType.LIABILITY,
        currency: 'USD',
        baseMarketValue: null,
        exchangeRate: null,
        fxUnavailable: true,
      }),
    ]);
    fixture.componentRef.setInput('baseCurrency', 'TWD');
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    expect(cmp.netWorth()).toBe(0);
    expect(cmp.netPending()).toBe(0);
    expect(cmp.totalDebt()).toBe(0);
    expect(cmp.totalPnl()).toBe(-10000);
    expect(cmp.totalRoi()).toBe(-100);
    expect(cmp.allocationSlices()).toEqual([]);
  });
});
