import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  NgZone,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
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
  getRedirectResult,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { environment } from '../../../environments/environment';
import { FirebaseService } from '../../core/firebase/firebase.service';

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleAccountsIdApi {
  initialize: (config: {
    client_id: string;
    use_fedcm_for_prompt?: boolean;
    callback: (response: GoogleCredentialResponse) => void;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      type?: 'standard' | 'icon';
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill';
      width?: number;
    }
  ) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsIdApi;
      };
    };
  }
}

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

        <div class="divider"><span>or continue with Google</span></div>

        @if (hasGoogleClientId) {
          <div #gisContainer class="gis-slot"></div>
        }

        <div class="google-fallbacks">
          <button
            mat-stroked-button
            type="button"
            class="full-width submit-btn"
            [disabled]="loading"
            (click)="signInWithGoogleRedirect()"
          >
            <mat-icon>open_in_new</mat-icon>
            <span>Sign in with Google (Redirect)</span>
          </button>

          <button
            mat-button
            type="button"
            class="full-width secondary-btn"
            [disabled]="loading"
            (click)="signInWithGooglePopup()"
          >
            Try Firebase Google Popup
          </button>
        </div>

        <p class="footnote">
          Access requires Firebase Custom Claims (<code>role: 'admin'</code> or
          <code>'moderator'</code>). If browser COOP blocks popups, use the Google button above,
          Google Redirect, or Email & Password.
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
        max-width: 440px;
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
      .secondary-btn {
        font-size: 12px;
        color: var(--gc-text-secondary);
      }
      .gis-slot {
        display: flex;
        justify-content: center;
        min-height: 42px;
        margin-bottom: 10px;
      }
      .google-fallbacks {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .error-banner {
        background: #fdecec;
        color: #b71c1c;
        border: 1px solid #f5c2c2;
        border-radius: 8px;
        padding: 10px 12px;
        font-size: 13px;
        line-height: 1.45;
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
        margin: 16px 0 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--gc-text-secondary);
      }
    `,
  ],
})
export class LoginComponent implements OnInit, AfterViewInit {
  private readonly fb = inject(FirebaseService);
  private readonly router = inject(Router);
  private readonly ngZone = inject(NgZone);
  private readonly cdr = inject(ChangeDetectorRef);

  @ViewChild('gisContainer') gisContainer?: ElementRef<HTMLDivElement>;

  readonly hasGoogleClientId = Boolean(environment.googleWebClientId);

  email = '';
  password = '';
  loading = false;
  errorMsg = '';

  async ngOnInit(): Promise<void> {
    this.loading = true;
    try {
      const redirectCred = await getRedirectResult(this.fb.auth).catch((err) => {
        this.errorMsg = this.formatAuthError(err);
        return null;
      });
      if (redirectCred?.user) {
        await this.verifyStaffAndRedirect();
        return;
      }

      const role = await this.fb.getCurrentStaffRole(false);
      if (role) {
        await this.router.navigate(['/dashboard']);
      }
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  ngAfterViewInit(): void {
    this.initGoogleIdentityButton();
  }

  private initGoogleIdentityButton(attempt = 0): void {
    const clientId = environment.googleWebClientId?.trim();
    const container = this.gisContainer?.nativeElement;
    if (!clientId || !container) return;

    const gis = window.google?.accounts?.id;
    if (!gis) {
      if (attempt < 20) {
        setTimeout(() => this.initGoogleIdentityButton(attempt + 1), 200);
      }
      return;
    }

    gis.initialize({
      client_id: clientId,
      use_fedcm_for_prompt: true,
      callback: (response) => {
        void this.ngZone.run(async () => {
          if (!response.credential) {
            this.errorMsg = 'Google did not return a credential token.';
            this.cdr.detectChanges();
            return;
          }
          this.loading = true;
          this.errorMsg = '';
          this.cdr.detectChanges();
          try {
            const cred = GoogleAuthProvider.credential(response.credential);
            await signInWithCredential(this.fb.auth, cred);
            await this.verifyStaffAndRedirect();
          } catch (err) {
            this.errorMsg = this.formatAuthError(err);
          } finally {
            this.loading = false;
            this.cdr.detectChanges();
          }
        });
      },
    });

    container.innerHTML = '';
    gis.renderButton(container, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'rectangular',
      width: 360,
    });
  }

  private async verifyStaffAndRedirect(): Promise<void> {
    const currentUser = this.fb.auth.currentUser;
    const role = await this.fb.getCurrentStaffRole(true);
    if (!role) {
      const uidNote = currentUser?.uid ? ` (UID: ${currentUser.uid})` : '';
      await signOut(this.fb.auth);
      this.errorMsg = `Access denied: ${currentUser?.email || 'this account'}${uidNote} does not have active Admin or Moderator custom claims.`;
      this.cdr.detectChanges();
      return;
    }
    await this.router.navigate(['/dashboard']);
  }

  private formatAuthError(err: unknown): string {
    const raw = err instanceof Error ? err.message : String(err ?? 'Sign-in failed.');
    if (raw.includes('auth/unauthorized-domain')) {
      return `Domain "${window.location.hostname}" is not authorized in Firebase Auth. Add it under Firebase Console -> Authentication -> Settings -> Authorized domains.`;
    }
    if (
      raw.includes('auth/popup-closed-by-user') ||
      raw.includes('auth/popup-blocked') ||
      raw.includes('auth/cancelled-popup-request')
    ) {
      return 'Browser popup was closed or blocked (Cross-Origin-Opener-Policy). Use the Google Identity button above, "Sign in with Google (Redirect)", or Email & Password.';
    }
    if (raw.includes('auth/operation-not-allowed')) {
      return 'This sign-in method is disabled in Firebase Console -> Authentication -> Sign-in method.';
    }
    return raw;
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
      this.errorMsg = this.formatAuthError(err);
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async signInWithGoogleRedirect(): Promise<void> {
    this.loading = true;
    this.errorMsg = '';
    try {
      const provider = new GoogleAuthProvider();
      await signInWithRedirect(this.fb.auth, provider);
    } catch (err) {
      this.errorMsg = this.formatAuthError(err);
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async signInWithGooglePopup(): Promise<void> {
    this.loading = true;
    this.errorMsg = '';
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(this.fb.auth, provider);
      await this.verifyStaffAndRedirect();
    } catch (err) {
      this.errorMsg = this.formatAuthError(err);
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }
}
