import type { Routes } from '@angular/router';
import { adminAuthGuard } from './core/guards/admin-auth.guard';

export const appRoutes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'dashboard',
    canActivate: [adminAuthGuard],
    loadComponent: () =>
      import('./features/dashboard/dashboard-shell.component').then(
        (m) => m.DashboardShellComponent
      ),
    children: [
      {
        path: 'overview',
        loadComponent: () =>
          import('./features/dashboard/overview.component').then(
            (m) => m.OverviewComponent
          ),
      },
      {
        path: 'users',
        loadComponent: () =>
          import('./features/users/users-verification.component').then(
            (m) => m.UsersVerificationComponent
          ),
      },
      {
        path: 'news',
        loadComponent: () =>
          import('./features/news/news-publishers.component').then(
            (m) => m.NewsPublishersComponent
          ),
      },
      {
        path: 'reports',
        loadComponent: () =>
          import('./features/reports/citizen-reports.component').then(
            (m) => m.CitizenReportsComponent
          ),
      },
      {
        path: 'moderation',
        loadComponent: () =>
          import('./features/moderation/moderation-alerts.component').then(
            (m) => m.ModerationAlertsComponent
          ),
      },
      {
        path: 'localities',
        loadComponent: () =>
          import('./features/localities/localities-settings.component').then(
            (m) => m.LocalitiesSettingsComponent
          ),
      },
      { path: '', redirectTo: 'overview', pathMatch: 'full' },
    ],
  },
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: '**', redirectTo: 'dashboard' },
];
