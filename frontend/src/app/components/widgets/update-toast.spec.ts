import { TestBed } from '@angular/core/testing';
import { ReleaseNoteEntry } from '../../core/config/release-notes.generated';
import { UpdateToastComponent } from './update-toast';

describe('UpdateToastComponent', () => {
  const sampleNote: ReleaseNoteEntry = {
    version: '2.2.0',
    date: '2026-12-06',
    title: {
      'zh-TW': '交易紀錄搜尋與分類篩選',
      en: 'Transaction search & filtering',
    },
    changes: {
      'zh-TW': ['交易紀錄依月份分組，快速回顧各期收支'],
      en: ['Group ledger entries by month for easier review'],
    },
  };

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('renders unified zh-TW copy for whats-new and update-ready modes and emits user actions', () => {
    TestBed.configureTestingModule({ imports: [UpdateToastComponent] });
    const fixture = TestBed.createComponent(UpdateToastComponent);

    fixture.componentRef.setInput('mode', 'whats-new');
    fixture.componentRef.setInput('note', sampleNote);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('已更新至新版');
    expect(host.textContent).toContain('交易紀錄搜尋與分類篩選');
    expect(host.textContent).toContain('查看更新紀錄');

    const events: string[] = [];
    fixture.componentInstance.changelogRequested.subscribe(() => events.push('changelog'));
    fixture.componentInstance.reloadRequested.subscribe(() => events.push('reload'));
    fixture.componentInstance.dismissed.subscribe(() => events.push('dismiss'));

    host.querySelector<HTMLButtonElement>('.btn-ghost')?.click();
    expect(events).toEqual(['changelog']);

    fixture.componentRef.setInput('mode', 'update-ready');
    fixture.detectChanges();
    expect(host.textContent).toContain('發現新版本');
    host.querySelector<HTMLButtonElement>('.btn-primary')?.click();
    expect(events).toEqual(['changelog', 'reload']);
  });
});
