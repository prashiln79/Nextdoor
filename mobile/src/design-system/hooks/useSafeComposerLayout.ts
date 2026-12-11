import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  computeKeyboardVerticalOffset,
  computeSafeComposerBottomPadding,
} from './composerLayoutHelpers';

export interface SafeComposerLayout {
  bottomSafeInset: number;
  composerPaddingBottom: number;
  keyboardVisible: boolean;
  keyboardBehavior: 'padding';
  keyboardVerticalOffset: number;
}

/**
 * Provides safe bottom inset & keyboard avoidance values for screens with a
 * docked footer composer (e.g. PostDetail, NewsDetail, CitizenReportDetail) or
 * bottom CTA under Android edge-to-edge system navigation bars.
 */
export function useSafeComposerLayout(basePadding = 8): SafeComposerLayout {
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState<boolean>(() => {
    try {
      return typeof Keyboard.isVisible === 'function' ? Keyboard.isVisible() : false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return {
    bottomSafeInset: insets.bottom,
    composerPaddingBottom: computeSafeComposerBottomPadding({
      bottomInset: insets.bottom,
      basePadding,
      keyboardVisible,
    }),
    keyboardVisible,
    keyboardBehavior: 'padding',
    keyboardVerticalOffset: computeKeyboardVerticalOffset({
      topInset: insets.top,
      platformOS: Platform.OS,
    }),
  };
}
