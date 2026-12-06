import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  viewChildren,
} from '@angular/core';
import { ModalService } from '../../core/services/modal.service';
import { isImeComposing } from '../../core/utils/ime.utils';

@Component({
  selector: 'app-modal-container',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, CdkTrapFocus],
  templateUrl: './modal-container.html',
  styleUrls: ['./modal-container.scss'],
  host: {
    '(document:keydown.escape)': 'onEscapeKeydown($event)',
  },
})
export class ModalContainerComponent {
  readonly modalService = inject(ModalService);
  private readonly dialogWrappers = viewChildren<ElementRef<HTMLElement>>('dialogWrapper');

  constructor() {
    afterRenderEffect(() => {
      const stack = this.modalService.stack();
      const wrappers = this.dialogWrappers();

      wrappers.forEach((wrapperRef, index) => {
        const modal = stack[index];
        const wrapper = wrapperRef.nativeElement;
        if (!modal) {
          return;
        }

        if (modal.ariaLabel) {
          wrapper.removeAttribute('aria-labelledby');
          wrapper.setAttribute('aria-label', modal.ariaLabel);
          return;
        }

        const heading = wrapper.querySelector('h1, h2, h3, h4');
        if (heading) {
          if (!heading.id) {
            heading.id = `modal-title-${modal.id}`;
          }
          wrapper.removeAttribute('aria-label');
          wrapper.setAttribute('aria-labelledby', heading.id);
        } else {
          wrapper.removeAttribute('aria-labelledby');
          wrapper.setAttribute('aria-label', '對話框');
        }
      });
    });
  }

  close(): void {
    void this.modalService.requestClose();
  }

  protected onEscapeKeydown(event: Event): void {
    if (!this.modalService.isOpen() || event.defaultPrevented) {
      return;
    }
    if (event instanceof KeyboardEvent && isImeComposing(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void this.modalService.requestClose();
  }
}
