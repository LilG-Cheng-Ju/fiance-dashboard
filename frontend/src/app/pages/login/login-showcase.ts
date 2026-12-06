import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  signal,
} from '@angular/core';
import {
  formatCurrencyAmount,
  formatSignedNumber,
  getPolaritySymbol,
} from '../../core/utils/format.utils';

interface ShowcaseAllocation {
  readonly label: string;
  readonly percent: number;
  readonly tone: 'stock-1' | 'stock-2' | 'cash' | 'other';
}

interface ShowcaseLedgerRow {
  readonly symbol: string;
  readonly name: string;
  readonly action: string;
  readonly amount: number;
  readonly currency: string;
}

interface ShowcaseSlide {
  readonly code: string;
  readonly label: string;
  readonly currency: string;
  readonly netWorth: number;
  readonly pnl: number;
  readonly pnlPercent: number;
  readonly allocations: readonly ShowcaseAllocation[];
  readonly ledger: readonly ShowcaseLedgerRow[];
}

const SHOWCASE_SLIDES: readonly ShowcaseSlide[] = [
  {
    code: 'TWD',
    label: '台幣總覽',
    currency: 'TWD',
    netWorth: 4862500,
    pnl: 318400,
    pnlPercent: 7.01,
    allocations: [
      { label: '股票', percent: 62, tone: 'stock-1' },
      { label: '現金', percent: 24, tone: 'cash' },
      { label: '加密貨幣', percent: 14, tone: 'other' },
    ],
    ledger: [
      { symbol: '2330.TW', name: '台積電', action: '買入', amount: 105200, currency: 'TWD' },
      { symbol: '0050.TW', name: '元大台灣50', action: '買入', amount: 38400, currency: 'TWD' },
      { symbol: 'TWD', name: '高利活存帳戶', action: '存入', amount: 50000, currency: 'TWD' },
    ],
  },
  {
    code: 'USD',
    label: '美股部位',
    currency: 'USD',
    netWorth: 94280.5,
    pnl: 8412.25,
    pnlPercent: 9.79,
    allocations: [
      { label: '美股 ETF', percent: 58, tone: 'stock-1' },
      { label: '科技個股', percent: 27, tone: 'stock-2' },
      { label: '美元現金', percent: 15, tone: 'cash' },
    ],
    ledger: [
      { symbol: 'VTI', name: 'Vanguard Total Stock', action: '買入', amount: 2840, currency: 'USD' },
      { symbol: 'AAPL', name: 'Apple Inc.', action: '買入', amount: 1420.5, currency: 'USD' },
      { symbol: 'USD', name: '外幣交割戶', action: '存入', amount: 3000, currency: 'USD' },
    ],
  },
  {
    code: 'JPY',
    label: '日圓帳本',
    currency: 'JPY',
    netWorth: 3840000,
    pnl: -64200,
    pnlPercent: -1.64,
    allocations: [
      { label: '日股大型股', percent: 54, tone: 'stock-2' },
      { label: '日圓現金', percent: 46, tone: 'cash' },
    ],
    ledger: [
      { symbol: '7203.T', name: 'Toyota Motor', action: '買入', amount: 485000, currency: 'JPY' },
      { symbol: 'JPY', name: '旅日外幣帳戶', action: '轉帳', amount: 200000, currency: 'JPY' },
      { symbol: '8058.T', name: 'Mitsubishi Corp', action: '賣出', amount: 162400, currency: 'JPY' },
    ],
  },
];

/** Presentational finance terminal preview rotating multi-currency portfolio snapshots. */
@Component({
  selector: 'app-login-showcase',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="showcase-stage"
      (mouseenter)="isPaused.set(true)"
      (mouseleave)="isPaused.set(false)"
      (focusin)="isPaused.set(true)"
      (focusout)="onStageFocusOut($event)"
    >
      @for (slide of [activeSlide()]; track slide.code) {
        <div class="terminal-card showcase-fade">
          <div class="terminal-head">
            <div class="terminal-meta">
              <span class="currency-code">{{ slide.currency }}</span>
              <span class="scenario-label">{{ slide.label }}</span>
            </div>
            <span class="terminal-caption">即時折合淨值</span>
          </div>

          <div class="kpi-block tabular-nums">
            <div class="kpi-value">{{ formattedNetWorth() }}</div>
            <div class="kpi-pnl" [class.positive]="slide.pnl >= 0" [class.negative]="slide.pnl < 0">
              <span aria-hidden="true">{{ pnlSymbol() }}</span>
              <span>{{ formattedPnl() }}</span>
              <span>({{ formattedPnlPercent() }}%)</span>
            </div>
          </div>

          <div class="allocation-section">
            <div class="allocation-bar" aria-hidden="true">
              @for (item of slide.allocations; track item.label) {
                <span
                  class="alloc-segment"
                  [class]="'tone-' + item.tone"
                  [style.width.%]="item.percent"
                ></span>
              }
            </div>
            <div class="allocation-legend tabular-nums">
              @for (item of slide.allocations; track item.label) {
                <span class="legend-item">
                  <span class="legend-dot" [class]="'tone-' + item.tone" aria-hidden="true"></span>
                  <span>{{ item.label }} {{ item.percent }}%</span>
                </span>
              }
            </div>
          </div>

          <div class="ledger-preview">
            <div class="ledger-title">最近帳本明細</div>
            <ul class="ledger-list">
              @for (row of formattedLedger(); track row.symbol + row.action) {
                <li class="ledger-row">
                  <div class="row-left">
                    <span class="row-symbol">{{ row.symbol }}</span>
                    <span class="row-name">{{ row.name }}</span>
                  </div>
                  <div class="row-right">
                    <span class="action-pill">{{ row.action }}</span>
                    <span class="row-amount tabular-nums">{{ row.formattedAmount }}</span>
                  </div>
                </li>
              }
            </ul>
          </div>
        </div>
      }

      <div class="showcase-switcher" role="group" aria-label="範例投資組合切換">
        @for (slide of slides; track slide.code; let idx = $index) {
          <button
            type="button"
            class="switch-tab"
            [class.active]="activeSlideIndex() === idx"
            [attr.aria-pressed]="activeSlideIndex() === idx"
            (click)="selectSlide(idx)"
          >
            {{ slide.code }} · {{ slide.label }}
          </button>
        }
      </div>
    </div>
  `,
  styles: `
    .showcase-stage {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      max-width: 440px;
      width: 100%;
    }

    .showcase-fade {
      animation: showcase-enter 200ms cubic-bezier(0.23, 1, 0.32, 1);
    }

    @keyframes showcase-enter {
      from {
        opacity: 0;
        transform: translateY(4px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    .terminal-card {
      padding: var(--space-4);
      border-radius: var(--radius-md);
      background-color: var(--color-surface);
      color: var(--color-text-primary);
      border: 1px solid var(--color-border);
      box-shadow: var(--shadow-float);
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    .terminal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
    }

    .terminal-meta {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
    }

    .currency-code {
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      font-weight: 600;
      padding: 2px 6px;
      border-radius: var(--radius-xs);
      background-color: var(--color-accent-soft);
      color: var(--color-accent-ink);
    }

    .scenario-label {
      font-size: var(--fs-xs);
      font-weight: 600;
      color: var(--color-text-secondary);
    }

    .terminal-caption {
      font-size: var(--fs-xs);
      color: var(--color-text-muted);
    }

    .kpi-block {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
    }

    .kpi-value {
      font-size: var(--fs-kpi);
      font-weight: 600;
      line-height: 1.15;
      letter-spacing: -0.02em;
      color: var(--color-text-primary);
    }

    .kpi-pnl {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      font-size: var(--fs-sm);
      font-weight: 600;
      width: fit-content;
      padding: 2px var(--space-2);
      border-radius: var(--radius-xs);

      &.positive {
        background-color: var(--color-positive-soft);
        color: var(--color-positive-ink);
      }

      &.negative {
        background-color: var(--color-negative-soft);
        color: var(--color-negative-ink);
      }
    }

    .allocation-section {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      padding-top: var(--space-2);
      border-top: 1px solid var(--color-border-soft);
    }

    .allocation-bar {
      display: flex;
      height: 8px;
      border-radius: var(--radius-pill);
      overflow: hidden;
      gap: 2px;
      background-color: var(--color-surface-muted);
    }

    .alloc-segment {
      height: 100%;
    }

    .tone-stock-1 {
      background-color: var(--color-chart-stock-1);
    }

    .tone-stock-2 {
      background-color: var(--color-chart-stock-2);
    }

    .tone-cash {
      background-color: var(--color-chart-cash);
    }

    .tone-other {
      background-color: var(--color-chart-other);
    }

    .allocation-legend {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3);
      font-size: var(--fs-xs);
      color: var(--color-text-secondary);
    }

    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .legend-dot {
      width: 8px;
      height: 8px;
      border-radius: var(--radius-pill);
      flex-shrink: 0;
    }

    .ledger-preview {
      display: none;
      flex-direction: column;
      gap: var(--space-2);
      padding-top: var(--space-2);
      border-top: 1px solid var(--color-border-soft);
    }

    .ledger-title {
      font-size: var(--fs-xs);
      font-weight: 600;
      color: var(--color-text-secondary);
    }

    .ledger-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    .ledger-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      min-width: 0;
    }

    .row-left {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
    }

    .row-symbol {
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      font-weight: 600;
      color: var(--color-text-primary);
      flex-shrink: 0;
    }

    .row-name {
      font-size: var(--fs-xs);
      color: var(--color-text-secondary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .row-right {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      flex-shrink: 0;
    }

    .action-pill {
      font-size: var(--fs-micro);
      font-weight: 500;
      padding: 1px 6px;
      border-radius: var(--radius-xs);
      background-color: var(--color-surface-muted);
      color: var(--color-text-secondary);
    }

    .row-amount {
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      font-weight: 500;
      color: var(--color-text-primary);
    }

    .showcase-switcher {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }

    .switch-tab {
      padding: var(--space-1) var(--space-2);
      border: 1px solid var(--color-border-strong);
      border-radius: var(--radius-xs);
      background-color: var(--color-surface);
      color: var(--color-text-secondary);
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      font-weight: 500;
      cursor: pointer;
      touch-action: manipulation;
      transition:
        background-color 140ms cubic-bezier(0.23, 1, 0.32, 1),
        border-color 140ms cubic-bezier(0.23, 1, 0.32, 1),
        color 140ms cubic-bezier(0.23, 1, 0.32, 1);

      &.active {
        background-color: var(--color-accent-soft);
        border-color: var(--color-accent);
        color: var(--color-accent-ink);
      }

      @media (hover: hover) {
        &:hover:not(.active) {
          background-color: var(--color-surface-muted);
          color: var(--color-text-primary);
        }
      }
    }

    @media (min-width: 900px) {
      .ledger-preview {
        display: flex;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .showcase-fade,
      .switch-tab {
        animation: none;
        transition: none;
      }
    }
  `,
})
export class LoginShowcaseComponent {
  protected readonly slides = SHOWCASE_SLIDES;
  protected readonly activeSlideIndex = signal(0);
  protected readonly rotationStopped = signal(false);
  protected readonly isPaused = signal(false);

  protected readonly activeSlide = computed(
    () => this.slides[this.activeSlideIndex()] ?? this.slides[0],
  );

  protected readonly formattedNetWorth = computed(() => {
    const slide = this.activeSlide();
    return formatCurrencyAmount(slide.netWorth, slide.currency);
  });

  protected readonly formattedPnl = computed(() => {
    const slide = this.activeSlide();
    return formatCurrencyAmount(slide.pnl, slide.currency, { showSign: true });
  });

  protected readonly formattedPnlPercent = computed(() =>
    formatSignedNumber(this.activeSlide().pnlPercent, 2),
  );

  protected readonly pnlSymbol = computed(() => getPolaritySymbol(this.activeSlide().pnl));

  protected readonly formattedLedger = computed(() =>
    this.activeSlide().ledger.map((row) => ({
      ...row,
      formattedAmount: formatCurrencyAmount(row.amount, row.currency),
    })),
  );

  constructor() {
    effect((onCleanup) => {
      if (
        this.rotationStopped() ||
        this.isPaused() ||
        (typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      ) {
        return;
      }

      const timer = setInterval(() => {
        if (this.slides.length > 1) {
          this.activeSlideIndex.update((idx) => (idx + 1) % this.slides.length);
        }
      }, 6000);

      onCleanup(() => clearInterval(timer));
    });
  }

  protected selectSlide(index: number): void {
    this.activeSlideIndex.set(index);
    // Stop auto-rotation permanently once the user explicitly picks a preview.
    this.rotationStopped.set(true);
  }

  protected onStageFocusOut(event: FocusEvent): void {
    const current = event.currentTarget as HTMLElement | null;
    const related = event.relatedTarget as Node | null;
    if (!current || !related || !current.contains(related)) {
      this.isPaused.set(false);
    }
  }
}
