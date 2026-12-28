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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import {
  GoogleAuthProvider,
  getRedirectResult,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { environment } from '../../../environments/environment';
import { FirebaseService } from '../../core/firebase/firebase.service';
import { WebAppSettingsService } from '../../web/services/web-app-settings.service';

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
    RouterLink,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <div class="login-shell">
      <header class="top-bar">
        <div class="top-spacer"></div>
        <a routerLink="/" class="top-brand">
          <mat-icon class="brand-house">home</mat-icon>
          <span>{{ appSettings.appDisplayName() }}</span>
        </a>
        <div class="top-right">
          <a routerLink="/register" class="top-signup">Sign up</a>
        </div>
      </header>

      <main class="login-main">
        <div class="login-container">
          <h1 class="welcome-title">
            {{ isAdminIntent ? appSettings.appDisplayName() + ' Admin' : 'Welcome back' }}
          </h1>
          @if (isAdminIntent) {
            <p class="admin-sub">Moderation, verification &amp; civic operations portal</p>
          }

          <form (ngSubmit)="signInWithEmail()" class="login-form">
            <input
              class="clean-input"
              type="email"
              [(ngModel)]="email"
              name="email"
              [placeholder]="isAdminIntent ? 'Staff email address' : 'Email address'"
              required
              autocomplete="email"
            />

            <div class="password-wrap">
              <input
                class="clean-input password-input"
                [type]="showPassword ? 'text' : 'password'"
                [(ngModel)]="password"
                name="password"
                placeholder="Password"
                required
                autocomplete="current-password"
              />
              <button
                type="button"
                class="eye-btn"
                (click)="showPassword = !showPassword"
                [attr.aria-label]="showPassword ? 'Hide password' : 'Show password'"
              >
                <mat-icon>{{ showPassword ? 'visibility' : 'visibility_off' }}</mat-icon>
              </button>
            </div>

            <div class="forgot-row">
              <button
                type="button"
                class="forgot-link"
                [disabled]="loading"
                (click)="forgotPassword()"
              >
                Forgot my password
              </button>
            </div>

            @if (infoMsg) {
              <div class="info-banner">{{ infoMsg }}</div>
            }

            @if (errorMsg) {
              <div class="error-banner">
                <div>{{ errorMsg }}</div>
                @if (signedInNonAdmin) {
                  <a routerLink="/" class="inline-link" style="display: inline-block; margin-top: 6px;">
                    Continue to Goa Connect Feed →
                  </a>
                }
              </div>
            }

            <button
              type="submit"
              class="pill-btn primary-pill"
              [disabled]="loading"
            >
              @if (loading) {
                <mat-spinner diameter="18"></mat-spinner>
              } @else {
                Log in
              }
            </button>
          </form>

          <div class="divider"><span>or</span></div>

          @if (hasGoogleClientId) {
            <div #gisContainer class="gis-slot"></div>
          }

          <div class="social-stack">
            <button
              type="button"
              class="pill-btn gray-pill"
              [disabled]="loading"
              (click)="signInWithGooglePopup()"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"/>
                <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.14H1.03v3.14C3.05 21.18 7.21 24 12 24Z"/>
                <path fill="#FBBC05" d="M5.03 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.03C.37 7.49 0 8.98 0 10.67c0 1.69.37 3.18 1.03 4.5l4-1.14Z"/>
                <path fill="#EA4335" d="M12 4.75c1.79 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.82 1.03 6.83l4 3.14c.98-2.95 3.73-5.22 6.97-5.22Z"/>
              </svg>
              <span>Continue with Google</span>
            </button>

            <button
              type="button"
              class="pill-btn gray-pill"
              [disabled]="loading"
              (click)="signInWithGoogleRedirect()"
            >
              <span>Sign in with Google (Redirect)</span>
            </button>

            @if (!isAdminIntent && appSettings.guestAccess().guestAccessEnabled) {
              <button
                type="button"
                class="pill-btn gray-pill"
                [disabled]="loading"
                (click)="continueAsGuest()"
              >
                <mat-icon style="font-size: 18px; width: 18px; height: 18px;">person_outline</mat-icon>
                <span>Continue as Guest</span>
              </button>
            }
          </div>

          <p class="footnote">
            @if (isAdminIntent) {
              Admin CMS requires Firebase Custom Claims. <a routerLink="/" class="inline-link">Go to public feed</a>
            } @else {
              <a routerLink="/" class="inline-link">Back to {{ appSettings.appDisplayName() }} Feed</a>
            }
          </p>
        </div>
      </main>
    </div>
  `,
  styles: [
    `
      .login-shell {
        min-height: 100vh;
        background: #ffffff;
        display: flex;
        flex-direction: column;
      }
      .top-bar {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        padding: 18px 28px;
      }
      .top-brand {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        text-decoration: none;
        color: #16834a;
        font-size: 20px;
        font-weight: 800;
        letter-spacing: -0.02em;
      }
      .brand-house {
        font-size: 24px;
        width: 24px;
        height: 24px;
        color: #16834a;
      }
      .top-right {
        display: flex;
        justify-content: flex-end;
      }
      .top-signup {
        text-decoration: none;
        color: #111827;
        font-size: 14px;
        font-weight: 600;
      }
      .top-signup:hover {
        text-decoration: underline;
      }
      .login-main {
        flex: 1;
        display: flex;
        align-items: flex-start;
        justify-content: center;
        padding: 36px 20px 48px;
      }
      .login-container {
        width: 100%;
        max-width: 380px;
      }
      .welcome-title {
        margin: 0 0 18px;
        font-size: 24px;
        font-weight: 700;
        color: #111827;
        letter-spacing: -0.01em;
      }
      .admin-sub {
        margin: -10px 0 18px;
        font-size: 13px;
        color: #6b7280;
      }
      .login-form {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .clean-input {
        width: 100%;
        box-sizing: border-box;
        height: 48px;
        border: 1px solid #d1d5db;
        border-radius: 10px;
        padding: 0 14px;
        font-size: 15px;
        font-family: inherit;
        color: #111827;
        background: #ffffff;
        outline: none;
        transition: border-color 0.15s ease;
      }
      .clean-input:focus {
        border-color: #16834a;
      }
      .password-wrap {
        position: relative;
        display: flex;
        align-items: center;
      }
      .password-input {
        padding-right: 44px;
      }
      .eye-btn {
        position: absolute;
        right: 10px;
        background: transparent;
        border: none;
        color: #374151;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 4px;
      }
      .eye-btn mat-icon {
        font-size: 20px;
        width: 20px;
        height: 20px;
      }
      .forgot-row {
        display: flex;
        justify-content: flex-start;
        margin: 2px 0 6px;
      }
      .forgot-link {
        background: transparent;
        border: none;
        padding: 0;
        font-size: 13px;
        font-weight: 500;
        color: #1f2937;
        text-decoration: underline;
        cursor: pointer;
      }
      .pill-btn {
        width: 100%;
        height: 46px;
        border-radius: 999px;
        border: none;
        font-size: 15px;
        font-weight: 600;
        font-family: inherit;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        cursor: pointer;
        transition: background 0.15s ease;
      }
      .pill-btn:disabled {
        opacity: 0.65;
        cursor: not-allowed;
      }
      .primary-pill {
        background: #16834a;
        color: #ffffff;
      }
      .primary-pill:hover:not(:disabled) {
        background: #126b3c;
      }
      .gray-pill {
        background: #f1f3f5;
        color: #111827;
      }
      .gray-pill:hover:not(:disabled) {
        background: #e5e7eb;
      }
      .subtle-pill {
        background: transparent;
        color: #4b5563;
        font-size: 13px;
        height: 36px;
      }
      .gis-slot {
        display: flex;
        justify-content: center;
        min-height: 42px;
        margin-bottom: 10px;
      }
      .social-stack {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .info-banner {
        background: #e6f4eb;
        color: #0d6538;
        border: 1px solid #b7e1c7;
        border-radius: 8px;
        padding: 10px 12px;
        font-size: 13px;
      }
      .error-banner {
        background: #fdecec;
        color: #b71c1c;
        border: 1px solid #f5c2c2;
        border-radius: 8px;
        padding: 10px 12px;
        font-size: 13px;
        line-height: 1.45;
      }
      .divider {
        display: flex;
        align-items: center;
        text-align: center;
        margin: 20px 0;
        color: #6b7280;
        font-size: 13px;
      }
      .divider::before,
      .divider::after {
        content: '';
        flex: 1;
        border-bottom: 1px solid #e5e7eb;
      }
      .divider span {
        padding: 0 12px;
      }
      .footnote {
        margin: 20px 0 0;
        font-size: 12px;
        text-align: center;
        color: #6b7280;
      }
      .inline-link {
        color: #16834a;
        font-weight: 600;
        text-decoration: none;
      }
    `,
  ],
})
export class LoginComponent implements OnInit, AfterViewInit {
  private readonly fb = inject(FirebaseService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly ngZone = inject(NgZone);
  private readonly cdr = inject(ChangeDetectorRef);
  readonly appSettings = inject(WebAppSettingsService);

  @ViewChild('gisContainer') gisContainer?: ElementRef<HTMLDivElement>;

  readonly hasGoogleClientId = Boolean(environment.googleWebClientId);

  get isAdminIntent(): boolean {
    const next = this.route.snapshot.queryParamMap.get('next') ?? '';
    const reason = this.route.snapshot.queryParamMap.get('reason') ?? '';
    return reason === 'admin' || next.startsWith('/dashboard');
  }

  email = '';
  password = '';
  showPassword = false;
  loading = false;
  errorMsg = '';
  infoMsg = '';
  signedInNonAdmin = false;

  async ngOnInit(): Promise<void> {
    this.loading = true;
    void this.appSettings.syncIfAuthenticated();
    try {
      const redirectCred = await getRedirectResult(this.fb.auth).catch((err) => {
        this.errorMsg = this.formatAuthError(err);
        return null;
      });
      if (redirectCred?.user) {
        await this.verifyStaffAndRedirect();
        return;
      }

      if (this.fb.auth.currentUser && !this.fb.auth.currentUser.isAnonymous) {
        const role = await this.fb.getCurrentStaffRole(false);
        if (role && this.isAdminIntent) {
          await this.router.navigate(['/dashboard']);
        } else if (!this.isAdminIntent) {
          await this.router.navigate([role ? '/dashboard' : '/']);
        }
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
    if (this.isAdminIntent) {
      if (!role) {
        this.signedInNonAdmin = true;
        const uidNote = currentUser?.uid ? ` (UID: ${currentUser.uid})` : '';
        this.errorMsg = `Signed in as ${currentUser?.email || 'this account'}${uidNote}. This account does not have Admin/Moderator access for /dashboard, but you can continue to the public Goa Connect feed.`;
        this.cdr.detectChanges();
        return;
      }
      await this.router.navigate(['/dashboard']);
      return;
    }

    // Public web login: allow all valid users; staff land on /dashboard, residents land on /
    const next = this.route.snapshot.queryParamMap.get('next');
    if (next && next.startsWith('/') && !next.startsWith('/dashboard')) {
      await this.router.navigateByUrl(next);
      return;
    }
    await this.router.navigate([role ? '/dashboard' : '/']);
  }

  async forgotPassword(): Promise<void> {
    if (!this.email.trim()) {
      this.errorMsg = 'Enter your email address above first, then click Forgot my password.';
      this.infoMsg = '';
      return;
    }
    this.loading = true;
    this.errorMsg = '';
    this.infoMsg = '';
    try {
      await sendPasswordResetEmail(this.fb.auth, this.email.trim());
      this.infoMsg = `Password reset link sent to ${this.email.trim()}.`;
    } catch (err) {
      this.errorMsg = this.formatAuthError(err);
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async continueAsGuest(): Promise<void> {
    if (!this.appSettings.guestAccess().guestAccessEnabled) {
      this.errorMsg = 'Guest access is currently disabled by the administrator.';
      this.cdr.detectChanges();
      return;
    }
    this.loading = true;
    this.errorMsg = '';
    try {
      await signInAnonymously(this.fb.auth);
      await this.router.navigate(['/']);
    } catch (err) {
      this.errorMsg = this.formatAuthError(err);
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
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
