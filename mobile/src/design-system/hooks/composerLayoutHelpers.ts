/**
 * Computes bottom padding for a docked composer bar so it stays above the Android/iOS
 * system navigation bar when the software keyboard is closed, without leaving a
 * redundant gap when the keyboard is open.
 */
export function computeSafeComposerBottomPadding(params: {
  bottomInset: number;
  basePadding: number;
  keyboardVisible: boolean;
}): number {
  const cleanInset = Math.max(0, params.bottomInset);
  if (params.keyboardVisible) {
    return params.basePadding;
  }
  return cleanInset > 0 ? cleanInset + params.basePadding : params.basePadding;
}

/**
 * Computes native-stack header offset for KeyboardAvoidingView so Android edge-to-edge
 * and iOS viewports align the composer flush with the software keyboard.
 */
export function computeKeyboardVerticalOffset(params: {
  topInset: number;
  platformOS: 'android' | 'ios' | 'windows' | 'macos' | 'web';
}): number {
  const cleanTop = Math.max(0, params.topInset);
  const headerBarHeight = params.platformOS === 'ios' ? 44 : 56;
  return cleanTop + headerBarHeight;
}
