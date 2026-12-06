import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input } from '@angular/core';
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

  readonly notes = computed(() =>
    RELEASE_NOTES.map((entry) => ({
      version: entry.version,
      date: entry.date,
      title: entry.title['zh-TW'],
      changes: entry.changes['zh-TW'],
    })),
  );

  ngOnInit(): void {
    this.releaseNotes.markCurrentVersionSeen();
  }

  close(): void {
    this.modalService.close();
  }
}
