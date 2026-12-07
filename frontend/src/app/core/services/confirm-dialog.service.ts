import { Dialog } from '@angular/cdk/dialog';
import { Overlay } from '@angular/cdk/overlay';
import { Injectable, inject } from '@angular/core';
import { defaultIfEmpty, firstValueFrom } from 'rxjs';
import {
  ConfirmDialogComponent,
  ConfirmDialogOptions,
} from '../../components/modals/confirm-dialog';

export type { ConfirmDialogOptions, ConfirmDialogTone } from '../../components/modals/confirm-dialog';

/** Accessible in-app confirmation dialog service backed by @angular/cdk/dialog. */
@Injectable({
  providedIn: 'root',
})
export class ConfirmDialogService {
  private readonly dialog = inject(Dialog);
  private readonly overlay = inject(Overlay);

  /** Open an accessible alertdialog and resolve true when accepted, false otherwise. */
  async openConfirm(options: ConfirmDialogOptions): Promise<boolean> {
    const dialogRef = this.dialog.open<boolean, ConfirmDialogOptions>(ConfirmDialogComponent, {
      data: options,
      role: 'alertdialog',
      ariaModal: true,
      ariaLabelledBy: 'confirm-dialog-title',
      ariaDescribedBy: 'confirm-dialog-message',
      autoFocus: 'first-tabbable',
      restoreFocus: true,
      hasBackdrop: true,
      backdropClass: 'growpilot-dialog-backdrop',
      panelClass: 'growpilot-dialog-panel',
      disableClose: false,
      scrollStrategy: this.overlay.scrollStrategies.block(),
    });

    const result = await firstValueFrom(dialogRef.closed.pipe(defaultIfEmpty(false)));
    return Boolean(result);
  }
}
