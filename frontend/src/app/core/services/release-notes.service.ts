import { DOCUMENT, DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';
import { APP_VERSION } from '../config/app-version';
import { LATEST_RELEASE_NOTE } from '../config/latest-release.generated';
import { ReleaseNoteEntry } from '../config/release-notes.generated';

const LAST_SEEN_VERSION_KEY = 'finance_dashboard:last_seen_version';

export interface PendingSwUpdate {
  readonly versionHash: string;
  readonly note: ReleaseNoteEntry | null;
}

export interface UpdateNotice {
  readonly mode: 'update-ready' | 'whats-new';
  readonly note: ReleaseNoteEntry | null;
}

function readLastSeenVersion(): string | null {
  try {
    return typeof localStorage !== 'undefined'
      ? localStorage.getItem(LAST_SEEN_VERSION_KEY)
      : null;
  } catch {
    return null;
  }
}

function writeLastSeenVersion(version: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LAST_SEEN_VERSION_KEY, version);
    }
  } catch {
    // Ignore storage failures in restricted browsing modes.
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isLocalizedPair(value: unknown): value is { 'zh-TW': string; en: string } {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record['zh-TW'] === 'string' && typeof record['en'] === 'string';
}

function isLocalizedChangesPair(value: unknown): value is { 'zh-TW': string[]; en: string[] } {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return isStringArray(record['zh-TW']) && isStringArray(record['en']);
}

export function parseReleaseNoteFromAppData(appData: unknown): ReleaseNoteEntry | null {
  if (!appData || typeof appData !== 'object') {
    return null;
  }
  const record = appData as Record<string, unknown>;
  if (
    typeof record['version'] !== 'string' ||
    record['version'].length === 0 ||
    !isLocalizedPair(record['title']) ||
    !isLocalizedChangesPair(record['changes'])
  ) {
    return null;
  }
  return {
    version: record['version'],
    date: typeof record['date'] === 'string' ? record['date'] : '',
    title: record['title'],
    changes: record['changes'],
  };
}

@Injectable({
  providedIn: 'root',
})
export class ReleaseNotesService {
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  readonly appVersion = APP_VERSION;

  private readonly lastSeenVersionSignal = signal<string | null>(readLastSeenVersion());
  readonly lastSeenVersion = this.lastSeenVersionSignal.asReadonly();

  private readonly pendingUpdateSignal = signal<PendingSwUpdate | null>(null);
  readonly pendingUpdate = this.pendingUpdateSignal.asReadonly();

  private readonly applyingSignal = signal(false);
  readonly applying = this.applyingSignal.asReadonly();

  private readonly dismissedUpdateSignal = signal(false);
  private readonly whatsNewDismissedSignal = signal(false);

  readonly hasUnseenRelease = computed(() => this.lastSeenVersionSignal() !== this.appVersion);

  readonly activeNotice = computed<UpdateNotice | null>(() => {
    const pending = this.pendingUpdateSignal();
    if (pending && !this.dismissedUpdateSignal()) {
      return { mode: 'update-ready', note: pending.note };
    }
    const seen = this.lastSeenVersionSignal();
    if (seen !== null && seen !== this.appVersion && !this.whatsNewDismissedSignal()) {
      return { mode: 'whats-new', note: LATEST_RELEASE_NOTE };
    }
    return null;
  });

  constructor() {
    if (!this.swUpdate?.isEnabled) {
      return;
    }

    this.swUpdate.versionUpdates
      .pipe(
        filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((evt) => {
        this.pendingUpdateSignal.set({
          versionHash: evt.latestVersion.hash,
          note: parseReleaseNoteFromAppData(evt.latestVersion.appData),
        });
        this.dismissedUpdateSignal.set(false);
      });
  }

  markCurrentVersionSeen(): void {
    this.lastSeenVersionSignal.set(this.appVersion);
    writeLastSeenVersion(this.appVersion);
  }

  dismissNotice(): void {
    const notice = this.activeNotice();
    if (notice?.mode === 'update-ready') {
      this.dismissedUpdateSignal.set(true);
      return;
    }
    this.whatsNewDismissedSignal.set(true);
    this.markCurrentVersionSeen();
  }

  async applySwUpdate(): Promise<void> {
    if (this.applyingSignal()) {
      return;
    }
    this.applyingSignal.set(true);
    const targetVersion = this.pendingUpdateSignal()?.note?.version;
    if (targetVersion) {
      this.lastSeenVersionSignal.set(targetVersion);
      writeLastSeenVersion(targetVersion);
    }
    try {
      if (this.swUpdate?.isEnabled) {
        await this.swUpdate.activateUpdate();
      }
    } finally {
      this.reloadPage();
    }
  }

  protected reloadPage(): void {
    this.document.location.reload();
  }
}
