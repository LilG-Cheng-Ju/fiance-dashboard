import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { UserProfile } from '../../core/models/user.model';
import { UserMenuComponent } from './user-menu';

@Component({
  selector: 'app-mobile-nav',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UserMenuComponent],
  templateUrl: './mobile-nav.html',
  styleUrls: ['./mobile-nav.scss'],
})
export class MobileNavComponent {
  readonly user = input<UserProfile | null>(null);

  readonly logout = output<void>();
  readonly addAsset = output<void>();

  onAddClick(): void {
    this.addAsset.emit();
  }
}
