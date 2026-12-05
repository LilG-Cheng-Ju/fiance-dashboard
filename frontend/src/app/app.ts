import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';
import { ModalContainerComponent } from './components/modals/modal-container';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, ModalContainerComponent],
  templateUrl: './app.html',
})
export class AppComponent implements OnInit {
  private swUpdate = inject(SwUpdate);
  private destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    if (this.swUpdate.isEnabled) {
      this.swUpdate.versionUpdates
        .pipe(
          filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe(() => {
          const confirmUpdate = confirm('發現新版本！ 是否立即更新？');
          if (confirmUpdate) {
            document.location.reload();
          }
        });
    }
  }
}
