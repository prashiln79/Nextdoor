import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { WebDataService, type WebEventItem } from '../services/web-data.service';

@Component({
  selector: 'app-web-events',
  standalone: true,
  imports: [CommonModule, MatIconModule],
  template: `
    <div class="stack">
      <div class="card">
        <h1 class="title">Local Events &amp; Festivals</h1>
        <p class="muted">Verified upcoming events, zatras, feasts, and community gatherings across Goa.</p>
      </div>

      @if (loading()) {
        <div class="card skeleton"></div>
      } @else {
        <div class="grid">
          @for (ev of events(); track ev.id) {
            <article class="card ev-card">
              <div class="ev-top">
                <span class="badge">{{ ev.category || 'Event' }}</span>
                <span class="muted small">{{ ev.confirmationStatus || 'listed' }}</span>
              </div>
              <h2 class="ev-title">{{ ev.title }}</h2>
              @if (ev.description) {
                <p class="muted">{{ ev.description }}</p>
              }
              <div class="ev-meta">
                <mat-icon>place</mat-icon>
                <span>{{ ev.venue || 'Goa' }}</span>
              </div>
              @if (ev.organizerName) {
                <div class="ev-meta">
                  <mat-icon>groups</mat-icon>
                  <span>{{ ev.organizerName }}</span>
                </div>
              }
            </article>
          } @empty {
            <div class="card empty">
              <h3>No events published yet</h3>
              <p class="muted">Events confirmed in the Goa Connect CMS will appear here automatically.</p>
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 14px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .title { margin: 0; font-size: 22px; }
      .muted { margin: 4px 0 0; font-size: 13px; color: var(--gc-text-secondary); }
      .small { font-size: 11px; margin: 0; }
      .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
      .ev-card { display: flex; flex-direction: column; gap: 8px; }
      .ev-top { display: flex; justify-content: space-between; align-items: center; }
      .badge { background: var(--gc-primary-light); color: var(--gc-primary-dark); border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 600; }
      .ev-title { margin: 0; font-size: 16px; }
      .ev-meta { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--gc-text-secondary); }
      .ev-meta mat-icon { font-size: 16px; width: 16px; height: 16px; }
      .skeleton { height: 140px; background: #eef2ee; }
      .empty { text-align: center; padding: 28px; grid-column: 1 / -1; }
    `,
  ],
})
export class WebEventsComponent implements OnInit {
  private readonly data = inject(WebDataService);
  readonly events = signal<WebEventItem[]>([]);
  readonly loading = signal(true);

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta('Events & Festivals', 'Discover upcoming events, zatras, and festivals in Goa.');
    try {
      this.events.set(await this.data.fetchUpcomingEvents(30));
    } finally {
      this.loading.set(false);
    }
  }
}
