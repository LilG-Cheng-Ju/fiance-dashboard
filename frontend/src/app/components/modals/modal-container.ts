import { DIALOG_DATA } from '@angular/cdk/dialog';
import { NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
} from '@angular/core';
import type { ModalDialogData } from '../../core/services/modal.service';

@Component({
  selector: 'app-modal-container',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgComponentOutlet],
  templateUrl: './modal-container.html',
  styleUrls: ['./modal-container.scss'],
})
export class ModalContainerComponent {
  readonly dialogData = inject<ModalDialogData>(DIALOG_DATA);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly componentInputs = computed(() => ({
    data: this.dialogData.data,
  }));

  constructor() {
    afterRenderEffect(() => {
      const dialogContainer = this.hostEl.nativeElement.closest('[role="dialog"]');
      if (!dialogContainer) {
        return;
      }

      if (this.dialogData.ariaLabel) {
        dialogContainer.removeAttribute('aria-labelledby');
        dialogContainer.setAttribute('aria-label', this.dialogData.ariaLabel);
        return;
      }

      const heading = this.hostEl.nativeElement.querySelector('h1, h2, h3, h4');
      if (heading) {
        if (!heading.id) {
          heading.id = `modal-title-${this.dialogData.id}`;
        }
        dialogContainer.removeAttribute('aria-label');
        dialogContainer.setAttribute('aria-labelledby', heading.id);
      } else {
        dialogContainer.removeAttribute('aria-labelledby');
        dialogContainer.setAttribute('aria-label', '對話框');
      }
    });
  }
}
