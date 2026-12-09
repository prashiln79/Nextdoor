import { Component } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [MatCardModule, MatButtonModule, MatIconModule],
  template: `
    <div style="min-height: 100vh; display: grid; place-items: center; padding: 24px;">
      <mat-card style="max-width: 420px; width: 100%; padding: 24px;">
        <h2 style="margin: 0 0 8px; color: var(--gc-primary);">Goa Connect Admin</h2>
        <p style="margin: 0 0 16px; color: var(--gc-text-secondary);">
          Protected moderator and administrator console. Sign-in flow is wired in Step 7.
        </p>
        <button mat-flat-button color="primary" disabled>
          Sign in with Staff Account
        </button>
      </mat-card>
    </div>
  `,
})
export class LoginComponent {}
