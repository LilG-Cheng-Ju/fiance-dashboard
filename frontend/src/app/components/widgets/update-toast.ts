import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ReleaseNoteEntry } from '../../core/config/release-notes.generated';

@Component({
  selector: 'app-update-toast',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [],
  templateUrl: './update-toast.html',
  styleUrls: ['./update-toast.scss'],
})
export class UpdateToastComponent {
  readonly mode = input.required<'update-ready' | 'whats-new'>();
  readonly note = input<ReleaseNoteEntry | null>(null);
  readonly applying = input(false);

  readonly reloadRequested = output<void>();
  readonly changelogRequested = output<void>();
  readonly dismissed = output<void>();

  readonly localizedEntry = computed(() => {
    const entry = this.note();
    if (!entry) {
      return null;
    }
    return {
      version: entry.version,
      title: entry.title['zh-TW'],
      changes: entry.changes['zh-TW'].slice(0, 3),
    };
  });
}
