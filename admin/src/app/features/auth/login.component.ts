import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import {
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { FirebaseService } from '../../core/firebase/firebase.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <div class="login-page">
      <mat-card class="login-card">
        <div class="brand-header">
          <div class="brand-mark">GC</div>
          <div>
            <h1>Goa Connect Admin</h1>
            <p class="subtitle">Moderation, verification & civic operations portal</p>
          </div>
        </div>

        <form (ngSubmit)="signInWithEmail()" class="login-form">
          <mat-form-field appearance="outline" class="full-width">
            <mat-label>Staff Email</mat-label>
            <input
              matInput
              type="email"
              [(ngModel)]="email"
              name="email"
              required
              autocomplete="email"
            />
          </mat-form-field>

          <mat-form-field appearance="outline" class="full-width">
            <mat-label>Password</mat-label>
            <input
              matInput
              type="password"
              [(ngModel)]="password"
              name="password"
              required
              autocomplete="current-password"
            />
          </mat-form-field>

          @if (errorMsg) {
            <div class="error-banner">{{ errorMsg }}</div>
          }

          <button
            mat-flat-button
            color="primary"
            type="submit"
            class="full-width submit-btn"
            [disabled]="loading"
          >
            @if (loading) {
              <mat-spinner diameter="18"></mat-spinner>
            } @else {
              Sign in with Email
            }
          </button>
        </form>

        <div class="divider"><span>or</span></div>

        <button
          mat-stroked-button
          type="button"
          class="full-width submit-btn"
          [disabled]="loading"
          (click)="signInWithGoogle()"
        >
          <mat-icon>login</mat-icon>
          <span>Sign in with Google</span>
        </button>

        <p class="footnote">
          Access requires Firebase Custom Claims (<code>role: 'admin'</code> or
          <code>'moderator'</code>). Client-side accounts without staff claims are rejected.
        </p>
      </mat-card>
    </div>
  `,
  styles: [
    `
      .login-page {
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background: var(--gc-bg);
      }
      .login-card {
        width: 100%;
        max-width: 420px;
        padding: 28px;
        border-radius: 16px;
        border: 1px solid var(--gc-border);
      }
      .brand-header {
        display: flex;
        align-items: center;
        gap: 14px;
        margin-bottom: 24px;
      }
      .brand-mark {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        background: var(--gc-primary);
        color: #ffffff;
        display: grid;
        place-items: center;
        font-weight: 700;
        font-size: 16px;
      }
      .brand-header h1 {
        margin: 0;
        font-size: 20px;
        font-weight: 600;
      }
      .subtitle {
        margin: 2px 0 0;
        font-size: 13px;
        color: var(--gc-text-secondary);
      }
      .login-form {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .full-width {
        width: 100%;
      }
      .submit-btn {
        height: 44px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }
      .error-banner {
        background: #fdecec;
        color: #b71c1c;
        border: 1px solid #f5c2c2;
        border-radius: 8px;
        padding: 10px 12px;
        font-size: 13px;
        margin-bottom: 8px;
      }
      .divider {
        display: flex;
        align-items: center;
        text-align: center;
        margin: 18px 0;
        color: var(--gc-text-secondary);
        font-size: 12px;
      }
      .divider::before,
      .divider::after {
        content: '';
        flex: 1;
        border-bottom: 1px solid var(--gc-border);
      }
      .divider span {
        padding: 0 10px;
      }
      .footnote {
        margin: 18px 0 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--gc-text-secondary);
      }
    `,
  ],
})
export class LoginComponent implements OnInit {
  private readonly fb = inject(FirebaseService);
  private readonly router = inject(Router);

  email = '';
  password = '';
  loading = false;
  errorMsg = '';

  async ngOnInit(): Promise<void> {
    const role = await this.fb.getCurrentStaffRole(false);
    if (role) {
      await this.router.navigate(['/dashboard']);
    }
  }

  private async verifyStaffAndRedirect(): Promise<void> {
    const role = await this.fb.getCurrentStaffRole(true);
    if (!role) {
      await signOut(this.fb.auth);
      this.errorMsg =
        'Access denied: this account does not have active Admin or Moderator custom claims.';
      return;
    }
    await this.router.navigate(['/dashboard']);
  }

  async signInWithEmail(): Promise<void> {
    if (!this.email.trim() || !this.password) {
      this.errorMsg = 'Enter both email and password.';
      return;
    }
    this.loading = true;
    this.errorMsg = '';
    try {
      await signInWithEmailAndPassword(this.fb.auth, this.email.trim(), this.password);
      await this.verifyStaffAndRedirect();
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : 'Unable to sign in.';
    } finally {
      this.loading = false;
    }
  }

  async signInWithGoogle(): Promise<void> {
    this.loading = true;
    this.errorMsg = '';
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(this.fb.auth, provider);
      await this.verifyStaffAndRedirect();
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : 'Google sign-in failed.';
    } finally {
      this.loading = false;
    }
  }
}
