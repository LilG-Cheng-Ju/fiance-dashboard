import { Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { UserProfile } from '../../core/models/user.model';
import { UserMenuComponent } from './user-menu';

@Component({
  selector: 'app-mobile-nav',
  standalone: true,
  imports: [CommonModule, UserMenuComponent],
  templateUrl: './mobile-nav.html',
  styleUrls: ['./mobile-nav.scss'],
})
export class MobileNavComponent {
  user = input<UserProfile | null>(null);

  logout = output<void>();
  readonly addAsset = output<void>();

  onAddClick(): void {
    this.addAsset.emit();
  }
}
