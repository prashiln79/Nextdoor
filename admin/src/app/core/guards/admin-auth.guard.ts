import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { FirebaseService } from '../firebase/firebase.service';

/**
 * Protects admin/moderator routes using Firebase Auth custom claims (`admin` | `moderator`).
 * Never grants access based on mutable client state; Firestore Rules and Cloudflare Workers enforce claims server-side.
 */
export const adminAuthGuard: CanActivateFn = async () => {
  const firebase = inject(FirebaseService);
  const router = inject(Router);

  const staffRole = await firebase.getCurrentStaffRole(true);
  if (staffRole === 'admin' || staffRole === 'moderator') {
    return true;
  }
  return router.createUrlTree(['/login'], {
    queryParams: { next: '/dashboard', reason: 'admin' },
  });
};
