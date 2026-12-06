import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ModalService } from '../../core/services/modal.service';
import { ReleaseNotesService } from '../../core/services/release-notes.service';
import { ReleaseNotesModalComponent } from './release-notes-modal';

describe('ReleaseNotesModalComponent', () => {
  let markCurrentVersionSeen: ReturnType<typeof vi.fn>;
  let close: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    markCurrentVersionSeen = vi.fn();
    close = vi.fn();

    TestBed.configureTestingModule({
      imports: [ReleaseNotesModalComponent],
      providers: [
        { provide: ReleaseNotesService, useValue: { markCurrentVersionSeen } },
        { provide: ModalService, useValue: { close } },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('renders unified zh-TW release notes without an orphan language switcher and marks seen on init', () => {
    const fixture = TestBed.createComponent(ReleaseNotesModalComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(markCurrentVersionSeen).toHaveBeenCalledTimes(1);
    expect(host.querySelector('h3')?.textContent?.trim()).toBe('版本更新紀錄');
    expect(host.querySelector('.lang-pill')).toBeNull();
    expect(host.querySelector('.latest-badge')?.textContent?.trim()).toBe('最新');
    expect(host.querySelectorAll('.release-entry').length).toBeGreaterThan(0);

    host.querySelector<HTMLButtonElement>('.close-btn')?.click();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
