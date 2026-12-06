import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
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

  close(): void {
    this.modalService.close();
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
    this.close();
  }
}
