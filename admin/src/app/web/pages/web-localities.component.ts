import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { WebDataService } from '../services/web-data.service';

@Component({
  selector: 'app-web-localities',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="stack">
      <div class="card stack">
        <div>
          <h1 class="title">Browse Goa Localities</h1>
          <p class="muted">Explore Goa's official 3-district hierarchy. Follow localities to customize your feed.</p>
        </div>
        <input
          class="search-input"
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
          placeholder="Search taluka, village, town, or ward..."
        />
      </div>

      @if (query().trim()) {
        <div class="card stack">
          <h2 class="sub">Matching Localities ({{ matches().length }})</h2>
          <div class="loc-grid">
            @for (loc of matches(); track loc.id) {
              <div class="loc-card">
                <a [routerLink]="['/locality', data.localitySlug(loc.name)]" class="loc-name">{{ loc.name }}</a>
                <span class="muted small">{{ loc.level }}</span>
                <button
                  type="button"
                  class="btn-chip"
                  [class.active]="data.followedLocalityIds().includes(loc.id)"
                  (click)="data.toggleFollowLocality(loc.id)"
                >
                  {{ data.followedLocalityIds().includes(loc.id) ? 'Following' : 'Follow' }}
                </button>
              </div>
            } @empty {
              <p class="muted">No localities matched "{{ query() }}".</p>
            }
          </div>
        </div>
      } @else {
        @for (dist of data.districts; track dist.id) {
          <div class="card stack">
            <h2 class="sub">{{ dist.name }}</h2>
            <div class="loc-grid">
              @for (tal of data.getChildren(dist.id); track tal.id) {
                <div class="loc-card">
                  <a [routerLink]="['/locality', data.localitySlug(tal.name)]" class="loc-name">{{ tal.name }}</a>
                  <span class="muted small">{{ data.getChildren(tal.id).length }} villages/towns</span>
                  <button
                    type="button"
                    class="btn-chip"
                    [class.active]="data.followedLocalityIds().includes(tal.id)"
                    (click)="data.toggleFollowLocality(tal.id)"
                  >
                    {{ data.followedLocalityIds().includes(tal.id) ? 'Following' : 'Follow' }}
                  </button>
                </div>
              }
            </div>
          </div>
        }
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .title { margin: 0; font-size: 22px; }
      .sub { margin: 0; font-size: 16px; }
      .muted { margin: 4px 0 0; font-size: 13px; color: var(--gc-text-secondary); }
      .small { font-size: 11px; margin: 0; }
      .search-input { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 10px 12px; font-size: 14px; }
      .loc-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; }
      .loc-card { border: 1px solid var(--gc-border); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 6px; }
      .loc-name { font-weight: 700; font-size: 14px; color: inherit; text-decoration: none; }
      .loc-name:hover { color: var(--gc-primary); }
      .btn-chip { align-self: flex-start; border: 1px solid var(--gc-border); background: #f8faf8; border-radius: 999px; padding: 4px 12px; font-size: 12px; cursor: pointer; }
      .btn-chip.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }
    `,
  ],
})
export class WebLocalitiesComponent implements OnInit {
  readonly data = inject(WebDataService);
  readonly query = signal('');

  readonly matches = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return [];
    return this.data.allLocalities
      .filter((l) => l.level !== 'country' && l.name.toLowerCase().includes(q))
      .slice(0, 40);
  });

  ngOnInit(): void {
    this.data.updatePageMeta('Localities', 'Browse districts, talukas, towns, and villages across Goa.');
  }
}
