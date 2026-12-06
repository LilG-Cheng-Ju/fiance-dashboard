import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { ModalContainerComponent } from './components/modals/modal-container';
import { ReleaseNotesModalComponent } from './components/modals/release-notes-modal';
import { UpdateToastComponent } from './components/widgets/update-toast';
import { ModalService } from './core/services/modal.service';
import { ReleaseNotesService } from './core/services/release-notes.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, ModalContainerComponent, UpdateToastComponent],
  templateUrl: './app.html',
})
export class AppComponent {
  readonly releaseNotes = inject(ReleaseNotesService);
  private readonly modalService = inject(ModalService);
  private readonly router = inject(Router);

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  readonly activeNotice = computed(() => {
    const url = this.currentUrl();
    if (url.startsWith('/login') || this.modalService.isOpen()) {
      return null;
    }
    return this.releaseNotes.activeNotice();
  });

  onChangelogRequested(): void {
    this.releaseNotes.markCurrentVersionSeen();
    this.modalService.open(ReleaseNotesModalComponent);
  }

  onToastDismissed(): void {
    this.releaseNotes.dismissNotice();
  }

  onReloadRequested(): void {
    void this.releaseNotes.applySwUpdate();
  }
}
