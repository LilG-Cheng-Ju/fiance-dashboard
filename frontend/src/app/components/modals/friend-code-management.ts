import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ModalService } from '../../core/services/modal.service';
import { FriendCodeAdminStore } from '../../core/store/friend-code-admin.store';

@Component({
  selector: 'app-friend-code-management-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  providers: [FriendCodeAdminStore],
  templateUrl: './friend-code-management.html',
  styleUrls: ['./friend-code-management.scss'],
})
export class FriendCodeManagementModalComponent implements OnInit {
  readonly store = inject(FriendCodeAdminStore);
  private readonly modalService = inject(ModalService);

  readonly copiedCode = signal<string | null>(null);

  ngOnInit(): void {
    this.store.loadCodes();
  }

  createCodes(): void {
    this.store.addCodes(1);
  }

  copyCode(code: string): void {
    void navigator.clipboard.writeText(code).then(() => {
      this.copiedCode.set(code);
      setTimeout(() => this.copiedCode.set(null), 2000);
    });
  }

  close(): void {
    this.modalService.close();
  }
}
