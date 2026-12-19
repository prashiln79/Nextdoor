import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  WebDataService,
  type WebEventItem,
  type WebNewsItem,
  type WebPost,
} from '../services/web-data.service';

@Component({
  selector: 'app-web-search',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="stack">
      <div class="card stack">
        <h1 class="title">Search Goa Connect</h1>
        <input
          class="search-input"
          [ngModel]="query()"
          (ngModelChange)="onQueryChange($event)"
          placeholder="Search local news, posts, events, or Goa villages..."
        />
        @if (recent().length > 0 && !query().trim()) {
          <div class="chips">
            @for (term of recent(); track term) {
              <button type="button" class="chip" (click)="query.set(term)">{{ term }}</button>
            }
          </div>
        }
      </div>

      @if (matchedLocalities().length > 0) {
        <div class="card stack">
          <h2 class="sub">Localities ({{ matchedLocalities().length }})</h2>
          <div class="chips">
            @for (loc of matchedLocalities(); track loc.id) {
              <a [routerLink]="['/locality', data.localitySlug(loc.name)]" class="chip link-chip">
                {{ loc.name }} ({{ loc.level }})
              </a>
            }
          </div>
        </div>
      }

      @if (matchedNews().length > 0) {
        <div class="card stack">
          <h2 class="sub">News &amp; Notices ({{ matchedNews().length }})</h2>
          @for (item of matchedNews(); track item.id) {
            <a [routerLink]="['/news', item.id]" class="result-row">
              <strong>{{ item.headline }}</strong>
              <span class="muted small">{{ item.publisherSnapshot?.name || item.sourceName || 'Goa Connect' }} · {{ item.category }}</span>
            </a>
          }
        </div>
      }

      @if (matchedEvents().length > 0) {
        <div class="card stack">
          <h2 class="sub">Events ({{ matchedEvents().length }})</h2>
          @for (ev of matchedEvents(); track ev.id) {
            <a routerLink="/events" class="result-row">
              <strong>{{ ev.title }}</strong>
              <span class="muted small">{{ ev.venue || 'Goa' }}</span>
            </a>
          }
        </div>
      }

      @if (matchedPosts().length > 0) {
        <div class="card stack">
          <h2 class="sub">Community Posts ({{ matchedPosts().length }})</h2>
          @for (p of matchedPosts(); track p.id) {
            <a [routerLink]="['/post', p.id]" class="result-row">
              <strong>{{ p.body.slice(0, 120) }}</strong>
              <span class="muted small">{{ p.authorSnapshot?.displayName || 'Neighbour' }} · {{ p.localitySnapshot?.name || 'Goa' }}</span>
            </a>
          }
        </div>
      }

      @if (!loading() && query().trim() && totalMatches() === 0) {
        <div class="card empty">
          <h3>No matching results</h3>
          <p class="muted">No news, events, posts, or localities matched "{{ query() }}".</p>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .title { margin: 0; font-size: 22px; }
      .sub { margin: 0; font-size: 16px; }
      .muted { margin: 0; font-size: 13px; color: var(--gc-text-secondary); }
      .small { font-size: 12px; }
      .search-input { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 10px 12px; font-size: 14px; }
      .chips { display: flex; flex-wrap: wrap; gap: 8px; }
      .chip { border: 1px solid var(--gc-border); background: #f8faf8; border-radius: 999px; padding: 5px 12px; font-size: 12px; cursor: pointer; text-decoration: none; color: inherit; }
      .result-row { display: flex; flex-direction: column; gap: 3px; padding: 8px 0; border-bottom: 1px solid #f1f4f1; text-decoration: none; color: inherit; }
      .empty { text-align: center; padding: 28px; }
    `,
  ],
})
export class WebSearchComponent implements OnInit {
  readonly data = inject(WebDataService);
  readonly query = signal('');
  readonly loading = signal(true);
  readonly recent = signal<string[]>([]);

  private readonly posts = signal<WebPost[]>([]);
  private readonly news = signal<WebNewsItem[]>([]);
  private readonly events = signal<WebEventItem[]>([]);

  readonly matchedLocalities = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return [];
    return this.data.allLocalities
      .filter((l) => l.level !== 'country' && l.name.toLowerCase().includes(q))
      .slice(0, 10);
  });

  readonly matchedNews = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.news().slice(0, 5);
    return this.news()
      .filter(
        (n) =>
          (n.headline || '').toLowerCase().includes(q) ||
          (n.excerpt || '').toLowerCase().includes(q) ||
          (n.category || '').toLowerCase().includes(q)
      )
      .slice(0, 10);
  });

  readonly matchedEvents = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.events().slice(0, 4);
    return this.events()
      .filter(
        (e) =>
          (e.title || '').toLowerCase().includes(q) ||
          (e.venue || '').toLowerCase().includes(q)
      )
      .slice(0, 8);
  });

  readonly matchedPosts = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.posts().slice(0, 5);
    return this.posts()
      .filter(
        (p) =>
          (p.body || '').toLowerCase().includes(q) ||
          (p.categoryTag || '').toLowerCase().includes(q) ||
          (p.localitySnapshot?.name || '').toLowerCase().includes(q)
      )
      .slice(0, 12);
  });

  readonly totalMatches = computed(
    () =>
      this.matchedLocalities().length +
      this.matchedNews().length +
      this.matchedEvents().length +
      this.matchedPosts().length
  );

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta('Search', 'Search Goa Connect news, posts, events, and localities.');
    this.recent.set(this.data.getRecentSearches());
    try {
      const [postPage, newsPage, events] = await Promise.all([
        this.data.fetchPostsPage({ localityId: 'loc_in_ga', pageSize: 40 }),
        this.data.fetchNewsPage({ localityId: 'loc_in_ga', pageSize: 40 }),
        this.data.fetchUpcomingEvents(20),
      ]);
      this.posts.set(postPage.items);
      this.news.set(newsPage.items);
      this.events.set(events);
    } finally {
      this.loading.set(false);
    }
  }

  onQueryChange(val: string): void {
    this.query.set(val);
    if (val.trim().length >= 3) {
      this.data.saveRecentSearch(val);
    }
  }
}
