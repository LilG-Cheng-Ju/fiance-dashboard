import { Routes } from '@angular/router';
import { adminGuard } from './core/guards/admin.guard';
import { authGuard, loginGuard, oauthConsentGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login').then((m) => m.LoginComponent),
    canActivate: [loginGuard],
  },
  {
    path: 'oauth/consent',
    loadComponent: () =>
      import('./pages/oauth-consent/oauth-consent').then((m) => m.OAuthConsentPageComponent),
    canActivate: [oauthConsentGuard],
  },
  {
    path: 'dashboard',
    loadComponent: () => import('./pages/dashboard/dashboard').then((m) => m.DashboardComponent),
    canActivate: [authGuard],
    children: [],
  },
  {
    path: 'admin/users',
    loadComponent: () =>
      import('./pages/user-management/user-management').then((m) => m.UserManagementComponent),
    canActivate: [authGuard, adminGuard],
  },
  {
    path: '',
    redirectTo: 'dashboard',
    pathMatch: 'full',
  },
  {
    path: '**',
    redirectTo: 'dashboard',
  },
];
