import { TestBed } from '@angular/core/testing';
import { SwUpdate, VersionEvent, VersionReadyEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { vi } from 'vitest';
import { ReleaseNotesModalComponent } from '../../components/modals/release-notes-modal';
import { APP_VERSION } from '../config/app-version';
import { LATEST_RELEASE_NOTE } from '../config/latest-release.generated';
import { ReleaseNotesService } from './release-notes.service';

const LAST_SEEN_KEY = 'finance_dashboard:last_seen_version';

describe('ReleaseNotesService & ReleaseNotesModalComponent', () => {
  let versionUpdates$: Subject<VersionEvent>;
  let activateUpdateSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    versionUpdates$ = new Subject<VersionEvent>();
    activateUpdateSpy = vi.fn(async () => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function configureWithSwUpdate(enabled: boolean): ReleaseNotesService {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SwUpdate,
          useValue: {
            isEnabled: enabled,
            versionUpdates: versionUpdates$.asObservable(),
            activateUpdate: activateUpdateSpy,
          },
        },
      ],
    });
    return TestBed.inject(ReleaseNotesService);
  }

  it('treats first visit (lastSeen === null) as unseen without showing toast', () => {
    const service = configureWithSwUpdate(false);

    expect(service.lastSeenVersion()).toBeNull();
    expect(service.hasUnseenRelease()).toBe(true);
    expect(service.activeNotice()).toBeNull();
  });

  it('shows whats-new notice on returning upgrade and clears it on markCurrentVersionSeen', () => {
    localStorage.setItem(LAST_SEEN_KEY, '0.8.1-beta');
    const service = configureWithSwUpdate(false);

    expect(service.hasUnseenRelease()).toBe(true);
    expect(service.activeNotice()).toEqual({
      mode: 'whats-new',
      note: LATEST_RELEASE_NOTE,
    });

    service.markCurrentVersionSeen();

    expect(localStorage.getItem(LAST_SEEN_KEY)).toBe(APP_VERSION);
    expect(service.lastSeenVersion()).toBe(APP_VERSION);
    expect(service.hasUnseenRelease()).toBe(false);
    expect(service.activeNotice()).toBeNull();
  });

  it('dismissNotice acknowledges whats-new and persists current version', () => {
    localStorage.setItem(LAST_SEEN_KEY, '0.8.1-beta');
    const service = configureWithSwUpdate(false);

    expect(service.activeNotice()?.mode).toBe('whats-new');
    service.dismissNotice();

    expect(service.activeNotice()).toBeNull();
    expect(localStorage.getItem(LAST_SEEN_KEY)).toBe(APP_VERSION);
  });

  it('prioritizes SwUpdate VERSION_READY and pre-records target version in applySwUpdate', async () => {
    localStorage.setItem(LAST_SEEN_KEY, '0.8.1-beta');
    const service = configureWithSwUpdate(true);
    const reloadSpy = vi.fn();
    (service as unknown as { reloadPage: () => void }).reloadPage = reloadSpy;

    let storedVersionDuringActivate: string | null = null;
    activateUpdateSpy.mockImplementation(async () => {
      storedVersionDuringActivate = localStorage.getItem(LAST_SEEN_KEY);
      return true;
    });

    const readyEvent: VersionReadyEvent = {
      type: 'VERSION_READY',
      currentVersion: { hash: 'old-hash' },
      latestVersion: {
        hash: 'new-hash',
        appData: {
          version: '2.2.0',
          date: '2026-12-20',
          title: {
            'zh-TW': '新增預算追蹤功能',
            en: 'Added Budget Tracking',
          },
          changes: {
            'zh-TW': ['可設定每月分類支出上限並即時追蹤進度'],
            en: ['Set monthly category spending caps with live progress'],
          },
        },
      },
    };

    versionUpdates$.next(readyEvent);

    const notice = service.activeNotice();
    expect(notice?.mode).toBe('update-ready');
    expect(notice?.note?.version).toBe('2.2.0');

    await service.applySwUpdate();

    expect(storedVersionDuringActivate).toBe('2.2.0');
    expect(localStorage.getItem(LAST_SEEN_KEY)).toBe('2.2.0');
    expect(activateUpdateSpy).toHaveBeenCalledTimes(1);
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('renders v2.0.0 in ReleaseNotesModalComponent, marks current version seen, and switches language', () => {
    localStorage.setItem(LAST_SEEN_KEY, '0.8.1-beta');
    TestBed.configureTestingModule({
      imports: [ReleaseNotesModalComponent],
      providers: [
        {
          provide: SwUpdate,
          useValue: {
            isEnabled: false,
            versionUpdates: versionUpdates$.asObservable(),
            activateUpdate: activateUpdateSpy,
          },
        },
      ],
    });

    const service = TestBed.inject(ReleaseNotesService);
    const fixture = TestBed.createComponent(ReleaseNotesModalComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('v2.0.0');
    expect(host.textContent).toContain('最新');
    expect(host.textContent).toContain(LATEST_RELEASE_NOTE.title['zh-TW']);
    expect(service.hasUnseenRelease()).toBe(false);
    expect(localStorage.getItem(LAST_SEEN_KEY)).toBe(APP_VERSION);

    const enBtn = Array.from(host.querySelectorAll('.lang-btn')).find(
      (btn) => btn.textContent?.trim() === 'EN',
    ) as HTMLButtonElement | undefined;
    expect(enBtn).toBeDefined();
    enBtn?.click();
    fixture.detectChanges();

    expect(host.textContent).toContain('Latest');
    expect(host.textContent).toContain(LATEST_RELEASE_NOTE.title.en);
  });
});
