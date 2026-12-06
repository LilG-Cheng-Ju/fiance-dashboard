import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { RELEASE_NOTES } from '../../core/config/release-notes.generated';
import { ModalService } from '../../core/services/modal.service';
import { ReleaseNotesService } from '../../core/services/release-notes.service';

@Component({
  selector: 'app-release-notes-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [],
  templateUrl: './release-notes-modal.html',
  styleUrls: ['./release-notes-modal.scss'],
})
export class ReleaseNotesModalComponent implements OnInit {
  readonly data = input<unknown>(null);

  private readonly modalService = inject(ModalService);
  private readonly releaseNotes = inject(ReleaseNotesService);

  readonly locale = signal<'zh-TW' | 'en'>('zh-TW');

  readonly localizedNotes = computed(() => {
    const loc = this.locale();
    return RELEASE_NOTES.map((entry) => ({
      version: entry.version,
      date: entry.date,
      title: entry.title[loc],
      changes: entry.changes[loc],
    }));
  });

  ngOnInit(): void {
    this.releaseNotes.markCurrentVersionSeen();
  }

  setLocale(locale: 'zh-TW' | 'en'): void {
    this.locale.set(locale);
  }

  close(): void {
    this.modalService.close();
  }
}
