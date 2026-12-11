import { Component } from '@angular/core';
import { MatCardModule } from '@angular/material/card';

@Component({
  selector: 'app-dashboard-shell',
  standalone: true,
  imports: [MatCardModule],
  template: `
    <div style="padding: 24px;">
      <mat-card style="padding: 20px;">
        <h2 style="margin: 0 0 8px;">Admin Console Ready</h2>
        <p style="margin: 0; color: var(--gc-text-secondary);">
          Verified staff route active. Dashboard KPIs and moderation views arrive in Step 7.
        </p>
      </mat-card>
    </div>
  `,
})
export class DashboardShellComponent {}
