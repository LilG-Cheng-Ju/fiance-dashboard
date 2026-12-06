import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { UserProfile } from '../../core/models/user.model';
import { UserMenuComponent } from './user-menu';

@Component({
  selector: 'app-desktop-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UserMenuComponent],
  templateUrl: './desktop-header.html',
  styleUrls: ['./desktop-header.scss'],
})
export class DesktopHeaderComponent {
  readonly user = input<UserProfile | null>(null);

  readonly addAsset = output<void>();
  readonly logout = output<void>();

  onAddClick(): void {
    this.addAsset.emit();
  }
}
