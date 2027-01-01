import { reportNonFatalError } from '../config/firebase';

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  'auth/api-key-not-valid': 'Firebase API key is missing or invalid. Check mobile/.env and restart Expo.',
  'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
    'Firebase API key is missing or invalid. Check mobile/.env and restart Expo.',
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/user-disabled': 'This account has been suspended. Please contact support.',
  'auth/user-not-found': 'No account found with those details.',
  'auth/wrong-password': 'Incorrect password. Please try again.',
  'auth/invalid-credential': 'Incorrect email or password. Please check and try again.',
  'auth/email-already-in-use': 'An account with this email already exists.',
  'auth/credential-already-in-use':
    'This sign-in credential is already linked to another Goa Connect account.',
  'auth/provider-already-linked': 'This sign-in method is already linked to your account.',
  'auth/operation-not-allowed':
    'This sign-in method is not enabled in Firebase Authentication yet.',
  'auth/user-token-expired': 'Your session has expired. Please try again.',
  'auth/id-token-expired': 'Your session has expired. Please try again.',
  'auth/weak-password': 'Choose a stronger password (at least 6 characters).',
  'auth/too-many-requests': 'Too many attempts. Please wait a minute and try again.',
  'auth/network-request-failed': 'Network error. Please check your internet connection.',
  'auth/invalid-verification-code': 'Invalid OTP code. Please check the 6 digits and try again.',
  'auth/code-expired': 'This OTP code has expired. Request a new one.',
  'auth/invalid-phone-number': 'Enter a valid mobile number including country code (e.g. +91).',
  'auth/requires-recent-login': 'For your security, please sign in again before deleting your account.',
};

const FIRESTORE_ERROR_MESSAGES: Record<string, string> = {
  'firestore/permission-denied': 'You do not have permission to perform this action.',
  'permission-denied': 'You do not have permission to perform this action.',
  'firestore/unavailable': 'Service temporarily unavailable. Check your connection and retry.',
  'unavailable': 'Service temporarily unavailable. Check your connection and retry.',
  'firestore/not-found': 'The requested record could not be found.',
  'firestore/resource-exhausted': 'Goa Connect is temporarily busy right now. Please try again in a little while.',
  'resource-exhausted': 'Goa Connect is temporarily busy right now. Please try again in a little while.',
};

const GOOGLE_SIGN_IN_ERROR_MESSAGES: Record<string, string> = {
  '10': 'Google Sign-In configuration mismatch (DEVELOPER_ERROR). Ensure this build’s SHA-1 certificate (including Google Play App Signing SHA-1 for Play Store builds) is registered in Firebase.',
  DEVELOPER_ERROR:
    'Google Sign-In configuration mismatch (DEVELOPER_ERROR). Ensure this build’s SHA-1 certificate (including Google Play App Signing SHA-1 for Play Store builds) is registered in Firebase.',
  PLAY_SERVICES_NOT_AVAILABLE: 'Google Play Services is unavailable or needs updating on this device.',
  ASYNC_OP_IN_PROGRESS: 'A Google Sign-In request is already in progress.',
};

export function getFriendlyErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!error) return fallback;
  const errObj = error as { code?: string | number; message?: string };
  const code =
    typeof errObj.code === 'string'
      ? errObj.code
      : typeof errObj.code === 'number'
        ? String(errObj.code)
        : '';
  const trimmedMessage = typeof errObj.message === 'string' ? errObj.message.trim() : '';

  if (code && AUTH_ERROR_MESSAGES[code]) {
    return AUTH_ERROR_MESSAGES[code];
  }
  if (code && FIRESTORE_ERROR_MESSAGES[code]) {
    return FIRESTORE_ERROR_MESSAGES[code];
  }
  if (/resource[_-]?exhausted|quota exceeded/i.test(trimmedMessage)) {
    return 'Goa Connect is temporarily busy right now. Please try again in a little while.';
  }
  if (code && GOOGLE_SIGN_IN_ERROR_MESSAGES[code]) {
    reportNonFatalError(error, 'getFriendlyErrorMessage');
    return GOOGLE_SIGN_IN_ERROR_MESSAGES[code];
  }
  if (trimmedMessage && GOOGLE_SIGN_IN_ERROR_MESSAGES[trimmedMessage]) {
    reportNonFatalError(error, 'getFriendlyErrorMessage');
    return GOOGLE_SIGN_IN_ERROR_MESSAGES[trimmedMessage];
  }

  reportNonFatalError(error, 'getFriendlyErrorMessage');

  if (trimmedMessage.length > 0) {
    // Strip verbose Firebase prefix brackets for clean UI display
    return trimmedMessage.replace(/^\[[^\]]+\]\s*/, '').trim() || fallback;
  }
  return fallback;
}
