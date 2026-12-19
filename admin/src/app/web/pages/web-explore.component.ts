import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { WebDataService } from '../services/web-data.service';

@Component({
  selector: 'app-web-explore',
  standalone: true,
  imports: [CommonModule, RouterLink, MatIconModule],
  template: `
    <div class="stack">
      <div class="card">
        <h1 class="title">Explore Goa</h1>
        <p class="muted">Discover districts, talukas, local news categories, events, and civic services across Goa.</p>
      </div>

      <div class="grid">
        <a routerLink="/news" class="card tile">
          <mat-icon>newspaper</mat-icon>
          <strong>Local News</strong>
          <span class="muted">Verified publisher news &amp; notices</span>
        </a>
        <a routerLink="/community" class="card tile">
          <mat-icon>forum</mat-icon>
          <strong>Community Discussions</strong>
          <span class="muted">Questions, tips &amp; updates from neighbours</span>
        </a>
        <a routerLink="/events" class="card tile">
          <mat-icon>event</mat-icon>
          <strong>Events &amp; Festivals</strong>
          <span class="muted">Zatras, feasts, culture &amp; meetups</span>
        </a>
        <a routerLink="/localities" class="card tile">
          <mat-icon>location_on</mat-icon>
          <strong>Browse Localities</strong>
          <span class="muted">Explore all 3 Goa districts &amp; 12 talukas</span>
        </a>
      </div>

      <div class="card stack">
        <h2 class="sub">Goa Districts</h2>
        <div class="grid">
          @for (d of data.districts; track d.id) {
            <a [routerLink]="['/locality', data.localitySlug(d.name)]" class="dist-card">
              <strong>{{ d.name }}</strong>
              <span class="muted">{{ data.getChildren(d.id).length }} talukas</span>
            </a>
          }
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 14px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .title { margin: 0; font-size: 22px; }
      .sub { margin: 0; font-size: 16px; }
      .muted { margin: 4px 0 0; font-size: 13px; color: var(--gc-text-secondary); }
      .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
      .tile { text-decoration: none; color: inherit; display: flex; flex-direction: column; gap: 6px; }
      .tile mat-icon { color: var(--gc-primary); font-size: 26px; width: 26px; height: 26px; }
      .dist-card { border: 1px solid var(--gc-border); border-radius: 12px; padding: 12px; text-decoration: none; color: inherit; display: flex; flex-direction: column; }
    `,
  ],
})
export class WebExploreComponent implements OnInit {
  readonly data = inject(WebDataService);
  ngOnInit(): void {
    this.data.updatePageMeta('Explore Goa', 'Browse Goa districts, local news, events, and community discussions.');
  }
}
