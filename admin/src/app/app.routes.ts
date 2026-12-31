import type { Routes } from '@angular/router';
import { adminAuthGuard } from './core/guards/admin-auth.guard';

export const appRoutes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'register',
    loadComponent: () =>
      import('./web/pages/web-account-pages.component').then(
        (m) => m.WebRegisterComponent
      ),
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
        redirectTo: 'news/publishers',
        pathMatch: 'full',
      },
      {
        path: 'news/publishers',
        loadComponent: () =>
          import('./features/news/news-publishers-page.component').then(
            (m) => m.NewsPublishersPageComponent
          ),
      },
      {
        path: 'news/sources',
        loadComponent: () =>
          import('./features/news/news-sources-page.component').then(
            (m) => m.NewsSourcesPageComponent
          ),
      },
      {
        path: 'news/queue',
        loadComponent: () =>
          import('./features/news/news-import-queue-page.component').then(
            (m) => m.NewsImportQueuePageComponent
          ),
      },
      {
        path: 'news/published',
        loadComponent: () =>
          import('./features/news/published-news-page.component').then(
            (m) => m.PublishedNewsPageComponent
          ),
      },
      {
        path: 'news/settings',
        loadComponent: () =>
          import('./features/news/news-settings-page.component').then(
            (m) => m.NewsSettingsPageComponent
          ),
      },
      {
        path: 'news/logs',
        loadComponent: () =>
          import('./features/news/news-logs-page.component').then(
            (m) => m.NewsLogsPageComponent
          ),
      },
      {
        path: 'news/legacy',
        loadComponent: () =>
          import('./features/news/news-publishers.component').then(
            (m) => m.NewsPublishersComponent
          ),
      },
      {
        path: 'reports',
        redirectTo: 'moderation',
        pathMatch: 'full',
      },
      {
        path: 'moderation',
        loadComponent: () =>
          import('./features/moderation/moderation-alerts.component').then(
            (m) => m.ModerationAlertsComponent
          ),
      },
      {
        path: 'app-issues',
        loadComponent: () =>
          import('./features/support/app-issues-page.component').then(
            (m) => m.AppIssuesPageComponent
          ),
      },
      {
        path: 'localities',
        loadComponent: () =>
          import('./features/localities/localities-settings.component').then(
            (m) => m.LocalitiesSettingsComponent
          ),
      },
      {
        path: 'cms/settings',
        loadComponent: () =>
          import('./features/cms/cms-settings-page.component').then(
            (m) => m.CmsSettingsPageComponent
          ),
      },
      {
        path: 'cms/discovery',
        loadComponent: () =>
          import('./features/cms/data-discovery-page.component').then(
            (m) => m.DataDiscoveryPageComponent
          ),
      },
      {
        path: 'cms/content',
        loadComponent: () =>
          import('./features/cms/cms-content-list-page.component').then(
            (m) => m.CmsContentListPageComponent
          ),
      },
      {
        path: 'cms/seeding',
        redirectTo: 'cms/discovery',
        pathMatch: 'full',
      },
      {
        path: 'cms/studio',
        loadComponent: () =>
          import('./features/cms/cms-content-studio-page.component').then(
            (m) => m.CmsContentStudioPageComponent
          ),
      },
      {
        path: 'cms/studio/:id',
        loadComponent: () =>
          import('./features/cms/cms-content-studio-page.component').then(
            (m) => m.CmsContentStudioPageComponent
          ),
      },
      {
        path: 'cms/events',
        loadComponent: () =>
          import('./features/cms/cms-events-page.component').then(
            (m) => m.CmsEventsPageComponent
          ),
      },
      {
        path: 'cms/operations',
        redirectTo: 'cms/content',
        pathMatch: 'full',
      },
      { path: '', redirectTo: 'overview', pathMatch: 'full' },
    ],
  },
  {
    path: '',
    loadComponent: () =>
      import('./web/layout/web-shell.component').then((m) => m.WebShellComponent),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () =>
          import('./web/pages/web-home-feed.component').then(
            (m) => m.WebHomeFeedComponent
          ),
      },
      {
        path: 'marketplace',
        loadComponent: () =>
          import('./web/pages/web-marketplace.component').then(
            (m) => m.WebMarketplaceComponent
          ),
      },
      {
        path: 'marketplace/listing/:listingId',
        loadComponent: () =>
          import('./web/pages/web-marketplace.component').then(
            (m) => m.WebListingDetailComponent
          ),
      },
      {
        path: 'messages',
        loadComponent: () =>
          import('./web/pages/web-messages.component').then(
            (m) => m.WebMessagesComponent
          ),
      },
      {
        path: 'local-faves',
        loadComponent: () =>
          import('./web/pages/web-local-faves.component').then(
            (m) => m.WebLocalFavesComponent
          ),
      },
      {
        path: 'local-faves/:businessId',
        loadComponent: () =>
          import('./web/pages/web-local-faves.component').then(
            (m) => m.WebBusinessDetailComponent
          ),
      },
      {
        path: 'public-agencies',
        loadComponent: () =>
          import('./web/pages/web-public-agencies.component').then(
            (m) => m.WebPublicAgenciesComponent
          ),
      },
      {
        path: 'ask',
        loadComponent: () =>
          import('./web/pages/web-ask-alerts.component').then(
            (m) => m.WebAskComponent
          ),
      },
      {
        path: 'alerts',
        loadComponent: () =>
          import('./web/pages/web-ask-alerts.component').then(
            (m) => m.WebAlertsComponent
          ),
      },
      {
        path: 'groups',
        loadComponent: () =>
          import('./web/pages/web-groups.component').then(
            (m) => m.WebGroupsComponent
          ),
      },
      {
        path: 'explore',
        loadComponent: () =>
          import('./web/pages/web-explore.component').then(
            (m) => m.WebExploreComponent
          ),
      },
      {
        path: 'news',
        loadComponent: () =>
          import('./web/pages/web-news.component').then(
            (m) => m.WebNewsComponent
          ),
      },
      {
        path: 'news/:newsId',
        loadComponent: () =>
          import('./web/pages/web-news.component').then(
            (m) => m.WebNewsDetailComponent
          ),
      },
      {
        path: 'events',
        loadComponent: () =>
          import('./web/pages/web-events.component').then(
            (m) => m.WebEventsComponent
          ),
      },
      {
        path: 'community',
        data: { mode: 'community' },
        loadComponent: () =>
          import('./web/pages/web-home-feed.component').then(
            (m) => m.WebHomeFeedComponent
          ),
      },
      {
        path: 'localities',
        loadComponent: () =>
          import('./web/pages/web-localities.component').then(
            (m) => m.WebLocalitiesComponent
          ),
      },
      {
        path: 'locality/:slug',
        loadComponent: () =>
          import('./web/pages/web-home-feed.component').then(
            (m) => m.WebHomeFeedComponent
          ),
      },
      {
        path: 'post/:postId',
        loadComponent: () =>
          import('./web/pages/web-post-detail.component').then(
            (m) => m.WebPostDetailComponent
          ),
      },
      {
        path: 'search',
        loadComponent: () =>
          import('./web/pages/web-search.component').then(
            (m) => m.WebSearchComponent
          ),
      },
      {
        path: 'notifications',
        loadComponent: () =>
          import('./web/pages/web-account-pages.component').then(
            (m) => m.WebNotificationsComponent
          ),
      },
      {
        path: 'messages',
        loadComponent: () =>
          import('./web/pages/web-account-pages.component').then(
            (m) => m.WebMessagesComponent
          ),
      },
      {
        path: 'help',
        loadComponent: () =>
          import('./web/pages/web-account-pages.component').then(
            (m) => m.WebHelpComponent
          ),
      },
      {
        path: 'profile/:userId',
        loadComponent: () =>
          import('./web/pages/web-account-pages.component').then(
            (m) => m.WebProfileComponent
          ),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./web/pages/web-account-pages.component').then(
            (m) => m.WebSettingsComponent
          ),
      },
      {
        path: 'about',
        loadComponent: () =>
          import('./web/pages/web-account-pages.component').then(
            (m) => m.WebAboutComponent
          ),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
