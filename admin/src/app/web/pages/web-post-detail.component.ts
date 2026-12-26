import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { WebAuthService } from '../services/web-auth.service';
import { WebDataService, type WebComment, type WebPost } from '../services/web-data.service';

@Component({
  selector: 'app-web-post-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="stack">
      <a [routerLink]="backRoute()" class="back-link">{{ backLabel() }}</a>
      @if (loading()) {
        <div class="card skeleton"></div>
      } @else if (!post()) {
        <div class="card"><h2>Post not found</h2><p class="muted">This post may have been deleted or hidden.</p></div>
      } @else {
        <article class="card stack">
          <div class="post-head">
            <div class="avatar">{{ (post()!.authorSnapshot?.displayName || 'N').slice(0, 1).toUpperCase() }}</div>
            <div>
              <a [routerLink]="['/profile', post()!.authorId]" class="author">{{ post()!.authorSnapshot?.displayName || 'Neighbour' }}</a>
              <div class="muted small">{{ post()!.localitySnapshot?.name || 'Goa' }} · {{ data.formatRelativeTime(post()!.createdAt) }}</div>
            </div>
          </div>
          <p class="body">{{ post()!.body }}</p>
          @if (post()!.media && post()!.media!.length > 0 && post()!.media![0].url) {
            <img [src]="post()!.media![0].url" alt="Post image" class="post-img" />
          }
          <div class="btn-row">
            <button type="button" class="btn-outline" (click)="like()">Like ({{ post()!.engagement?.likeCount || 0 }})</button>
            <button type="button" class="btn-outline" (click)="share()">Share</button>
            <button type="button" class="btn-outline" (click)="report()">Report</button>
          </div>
        </article>

        <section class="card stack">
          <h2 class="sub">Comments ({{ comments().length }})</h2>
          @if (auth.isRegistered()) {
            <div class="comment-form">
              <input class="input" [(ngModel)]="newComment" placeholder="Write a helpful comment..." />
              <button type="button" class="btn-primary" [disabled]="!newComment.trim()" (click)="submitComment()">Reply</button>
            </div>
          } @else {
            <p class="muted">
              <a routerLink="/register" class="back-link">Create an account</a> or
              <a routerLink="/login" class="back-link">sign in</a> to join the conversation.
            </p>
          }

          @if (feedback()) {
            <p class="feedback">{{ feedback() }}</p>
          }

          @for (c of comments(); track c.id) {
            <div class="comment-item">
              <div class="comment-head">
                <strong>{{ c.authorSnapshot?.displayName || 'Neighbour' }}</strong>
                <span class="muted small">{{ data.formatRelativeTime(c.createdAt) }}</span>
              </div>
              <p class="comment-body">{{ c.body }}</p>
            </div>
          } @empty {
            <p class="muted">No comments yet. Be the first to reply.</p>
          }
        </section>
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .back-link { color: var(--gc-primary); font-weight: 600; font-size: 13px; text-decoration: none; }
      .post-head { display: flex; gap: 10px; align-items: center; }
      .avatar { width: 40px; height: 40px; border-radius: 999px; background: var(--gc-primary-light); color: var(--gc-primary-dark); font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
      .author { font-weight: 700; color: inherit; text-decoration: none; }
      .muted { margin: 0; font-size: 13px; color: var(--gc-text-secondary); }
      .small { font-size: 12px; }
      .body { margin: 0; font-size: 15px; line-height: 1.6; white-space: pre-wrap; }
      .post-img { width: 100%; max-height: 480px; object-fit: cover; border-radius: 10px; }
      .sub { margin: 0; font-size: 16px; }
      .comment-form { display: flex; gap: 8px; }
      .input { flex: 1; border: 1px solid var(--gc-border); border-radius: 10px; padding: 9px 12px; font-size: 14px; }
      .btn-row { display: flex; gap: 8px; }
      .btn-primary, .btn-outline { border-radius: 999px; padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer; }
      .btn-primary { background: var(--gc-primary); color: #fff; border: none; }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
      .feedback { margin: 0; font-size: 12px; color: var(--gc-primary-dark); }
      .comment-item { border-top: 1px solid #f1f4f1; padding-top: 10px; }
      .comment-head { display: flex; justify-content: space-between; font-size: 13px; }
      .comment-body { margin: 4px 0 0; font-size: 14px; }
      .skeleton { height: 180px; background: #eef2ee; }
    `,
  ],
})
export class WebPostDetailComponent implements OnInit {
  readonly data = inject(WebDataService);
  readonly auth = inject(WebAuthService);
  private readonly route = inject(ActivatedRoute);

  readonly post = signal<WebPost | null>(null);
  readonly comments = signal<WebComment[]>([]);
  readonly loading = signal(true);
  readonly feedback = signal('');
  readonly backRoute = signal<string>('/');
  readonly backLabel = signal<string>('← Back to Feed');
  newComment = '';

  async ngOnInit(): Promise<void> {
    const navState =
      typeof window !== 'undefined'
        ? (window.history.state as { backTo?: string; backLabel?: string } | null)
        : null;
    if (navState?.backTo && navState.backTo.startsWith('/')) {
      this.backRoute.set(navState.backTo);
      this.backLabel.set(navState.backLabel || '← Back');
    }
    const postId = this.route.snapshot.paramMap.get('postId') ?? '';
    try {
      if (postId) {
        const [p, c] = await Promise.all([
          this.data.fetchPostById(postId),
          this.data.fetchPostComments(postId).catch(() => []),
        ]);
        this.post.set(p);
        this.comments.set(c);
        if (p) {
          this.data.updatePageMeta(p.body.slice(0, 60), p.body.slice(0, 150));
        }
      }
    } finally {
      this.loading.set(false);
    }
  }

  async like(): Promise<void> {
    const p = this.post();
    if (!p) return;
    try {
      const liked = await this.data.togglePostLike(p);
      this.post.set({
        ...p,
        engagement: {
          ...(p.engagement ?? {}),
          likeCount: Math.max(0, (p.engagement?.likeCount ?? 0) + (liked ? 1 : -1)),
        },
      });
      this.feedback.set(liked ? 'Liked!' : 'Like removed.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Sign in to like.');
    }
  }

  share(): void {
    const p = this.post();
    if (!p) return;
    const url = window.location.href;
    if (navigator.share) {
      void navigator.share({ title: 'Goa Connect', text: p.body.slice(0, 120), url });
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(url);
      this.feedback.set('Post link copied to clipboard.');
    }
  }

  async report(): Promise<void> {
    const p = this.post();
    if (!p) return;
    try {
      await this.data.reportContent('post', p.id, 'Reported from web');
      this.feedback.set('Report submitted for moderation review.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Could not submit report.');
    }
  }

  async submitComment(): Promise<void> {
    const p = this.post();
    if (!p || !this.newComment.trim()) return;
    try {
      await this.data.addPostComment(p.id, this.newComment);
      this.newComment = '';
      this.comments.set(await this.data.fetchPostComments(p.id));
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Could not post comment.');
    }
  }
}
