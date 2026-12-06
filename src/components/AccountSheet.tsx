import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Switch, Platform, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { Ionicons } from '@expo/vector-icons';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Colors, typography, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { useAppContext } from '../context/AppContext';
import { syncStatusText } from '../sync/syncStatus';

// Same slide and swipe feel as PurchaseSheet.
const SLIDE_MS = 250;
const INITIAL_SHEET_HEIGHT = 420;
const HIDDEN_MARGIN = 40;
const SWIPE_CLOSE_DISTANCE = 80;
const SWIPE_CLOSE_VELOCITY = 800;
// Keeps "2 min ago" current while the sheet stays open.
const CLOCK_TICK_MS = 30 * 1000;
const BUTTON_HEIGHT = 46;
const BUTTON_RADIUS = 12;

const SIGN_IN_FAILED = "Couldn't sign in. Try again.";
const OFFLINE_FAILED = "Couldn't reach the server. Try again when you're online.";
const DELETE_WARNING =
  'This permanently deletes your synced purchases from our server. Purchases on this device will be cleared too.';

// Which inline confirmation (if any) replaces the account buttons.
type Confirm = { kind: 'none' } | { kind: 'signOut'; pending: number } | { kind: 'delete' };
const NO_CONFIRM: Confirm = { kind: 'none' };

interface AccountSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

// Signed out: an invitation to back up. Signed in: who, sync status, and the ways out. Dark mode lives here in both.
export function AccountSheet({ isOpen, onClose }: AccountSheetProps) {
  const { colors, isDark, toggleTheme } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { data, dispatch, sync } = useAppContext();
  const account = data.account;

  const [confirm, setConfirm] = useState<Confirm>(NO_CONFIRM);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());

  // Async results can land after the sheet closed; they must not repopulate state the close just cleared.
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  // progress: 0 = parked below the screen, 1 = open. dragY: swipe-down offset.
  const progress = useSharedValue(0);
  const dragY = useSharedValue(0);
  const sheetHeight = useSharedValue(INITIAL_SHEET_HEIGHT);

  // Opening slides in with a fresh clock; closing slides out and forgets any half-finished confirmation.
  useEffect(() => {
    progress.value = withTiming(isOpen ? 1 : 0, { duration: SLIDE_MS });
    if (!isOpen) {
      setConfirm(NO_CONFIRM);
      setError(null);
      return;
    }
    dragY.value = 0;
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, [isOpen, progress, dragY]);

  // Runs one account action with the buttons disabled; a failure shows `failureMessage` inline.
  const runAction = async (action: () => Promise<void>, failureMessage: string) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      if (isOpenRef.current) setError(failureMessage);
    } finally {
      setIsBusy(false);
    }
  };

  const handleSignInWithApple = () => runAction(sync.signInWithApple, SIGN_IN_FAILED);
  const handleDevSignIn = () => runAction(sync.signInDev, SIGN_IN_FAILED);

  // Unsynced changes would be lost, so the first tap may turn into a confirmation instead.
  const handleSignOut = (force: boolean) =>
    runAction(async () => {
      const { blockedBy } = await sync.signOut(force);
      if (!isOpenRef.current) return;
      setConfirm(blockedBy > 0 ? { kind: 'signOut', pending: blockedBy } : NO_CONFIRM);
    }, OFFLINE_FAILED);

  const handleDeleteAccount = () =>
    runAction(async () => {
      await sync.deleteAccount();
      setConfirm(NO_CONFIRM);
    }, OFFLINE_FAILED);

  const dismissNotice = () => dispatch({ type: 'SET_SYNC_STATUS', notice: null });

  const handleSheetLayout = (event: LayoutChangeEvent) => {
    sheetHeight.value = event.nativeEvent.layout.height;
  };

  // Swipe down past a threshold (or flick) closes; otherwise snap back.
  const swipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY(8)
        .failOffsetX([-20, 20])
        .onUpdate((event) => {
          dragY.value = Math.max(event.translationY, 0);
        })
        .onEnd((event) => {
          if (event.translationY > SWIPE_CLOSE_DISTANCE || event.velocityY > SWIPE_CLOSE_VELOCITY) {
            scheduleOnRN(onClose);
            return;
          }
          dragY.value = withTiming(0, { duration: SLIDE_MS });
        }),
    [onClose, dragY],
  );

  const sheetStyle = useAnimatedStyle(() => {
    const parkedOffset = sheetHeight.value + HIDDEN_MARGIN;
    return { transform: [{ translateY: (1 - progress.value) * parkedOffset + dragY.value }] };
  });
  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.value }));

  const darkModeRow = (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>Dark mode</Text>
      <Switch
        testID="dark-mode-switch"
        value={isDark}
        onValueChange={toggleTheme}
        trackColor={{ true: colors.primary, false: colors.textTertiary }}
        ios_backgroundColor={colors.textTertiary}
      />
    </View>
  );

  const signedOutBody = (
    <>
      <Text style={styles.body}>
        Sign in to keep your purchases safe and see them on your other devices. Chestnut works fine without an
        account.
      </Text>
      {Platform.OS === 'ios' && (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
          buttonStyle={
            isDark
              ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
              : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
          }
          cornerRadius={BUTTON_RADIUS}
          style={[styles.appleButton, isBusy && styles.disabled]}
          onPress={() => {
            if (!isBusy) handleSignInWithApple();
          }}
        />
      )}
      {__DEV__ && (
        <Pressable
          testID="dev-sign-in"
          onPress={handleDevSignIn}
          disabled={isBusy}
          style={({ pressed }) => [styles.button, (pressed || isBusy) && styles.disabled]}
        >
          <Text style={styles.buttonText}>Dev sign in</Text>
        </Pressable>
      )}
      <View style={styles.group}>{darkModeRow}</View>
    </>
  );

  const signedInActions =
    confirm.kind === 'signOut' ? (
      <View style={styles.confirm}>
        <Text style={styles.confirmText}>
          {confirm.pending} {confirm.pending === 1 ? "change hasn't" : "changes haven't"} synced and will be lost. Sign out anyway?
        </Text>
        <View style={styles.confirmButtons}>
          <Pressable
            onPress={() => setConfirm(NO_CONFIRM)}
            disabled={isBusy}
            style={({ pressed }) => [styles.button, styles.confirmButton, pressed && styles.disabled]}
          >
            <Text style={styles.buttonText}>Cancel</Text>
          </Pressable>
          <Pressable
            testID="sign-out-confirm"
            onPress={() => handleSignOut(true)}
            disabled={isBusy}
            style={({ pressed }) => [styles.button, styles.confirmButton, (pressed || isBusy) && styles.disabled]}
          >
            <Text style={[styles.buttonText, styles.dangerText]}>Sign out anyway</Text>
          </Pressable>
        </View>
      </View>
    ) : confirm.kind === 'delete' ? (
      <View style={styles.confirm}>
        <Text style={styles.confirmText}>{DELETE_WARNING}</Text>
        <View style={styles.confirmButtons}>
          <Pressable
            onPress={() => setConfirm(NO_CONFIRM)}
            disabled={isBusy}
            style={({ pressed }) => [styles.button, styles.confirmButton, pressed && styles.disabled]}
          >
            <Text style={styles.buttonText}>Cancel</Text>
          </Pressable>
          <Pressable
            testID="delete-account-confirm"
            onPress={handleDeleteAccount}
            disabled={isBusy}
            style={({ pressed }) => [
              styles.button,
              styles.confirmButton,
              styles.dangerButton,
              (pressed || isBusy) && styles.disabled,
            ]}
          >
            <Text style={[styles.buttonText, styles.dangerButtonText]}>Delete</Text>
          </Pressable>
        </View>
      </View>
    ) : (
      <>
        <Pressable
          testID="sign-out"
          onPress={() => handleSignOut(false)}
          disabled={isBusy}
          style={({ pressed }) => [styles.button, (pressed || isBusy) && styles.disabled]}
        >
          <Text style={styles.buttonText}>{isBusy ? 'Signing out…' : 'Sign out'}</Text>
        </Pressable>
        <Pressable
          testID="delete-account"
          onPress={() => {
            setError(null);
            setConfirm({ kind: 'delete' });
          }}
          disabled={isBusy}
          hitSlop={8}
          style={({ pressed }) => [styles.deleteLink, pressed && styles.disabled]}
        >
          <Text style={styles.dangerText}>Delete account</Text>
        </Pressable>
      </>
    );

  const signedInBody = account && (
    <>
      <View style={styles.group}>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Signed in with Apple</Text>
          <Text style={styles.rowValue} numberOfLines={1}>
            {account.email ?? 'Hidden email'}
          </Text>
        </View>
        <View style={[styles.row, styles.rowDivider]}>
          <Text style={styles.rowLabel}>Sync</Text>
          <Text testID="sync-status" style={styles.rowValue} numberOfLines={1}>
            {syncStatusText(data.sync, now)}
          </Text>
        </View>
        <View style={styles.rowDivider}>{darkModeRow}</View>
      </View>
      {signedInActions}
    </>
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[styles.scrim, scrimStyle]} pointerEvents={isOpen ? 'auto' : 'none'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>

      <GestureDetector gesture={swipeGesture}>
        <Animated.View
          testID="account-sheet"
          style={[styles.sheet, sheetStyle]}
          onLayout={handleSheetLayout}
          pointerEvents={isOpen ? 'auto' : 'none'}
        >
          <View style={styles.grabber} />

          <View style={styles.titleRow}>
            <Text style={styles.title}>{account ? 'Account' : 'Back up and sync'}</Text>
            <Pressable
              testID="account-close"
              onPress={onClose}
              hitSlop={12}
              style={({ pressed }) => pressed && styles.disabled}
            >
              <Ionicons name="close" size={22} color={colors.textTertiary} />
            </Pressable>
          </View>

          {data.sync.notice && (
            <View style={styles.notice}>
              <Text style={styles.noticeText}>{data.sync.notice}</Text>
              <Pressable onPress={dismissNotice} hitSlop={12}>
                <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
              </Pressable>
            </View>
          )}

          {account ? signedInBody : signedOutBody}

          {error && <Text style={styles.error}>{error}</Text>}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    scrim: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.scrim,
    },
    sheet: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: colors.surface,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingTop: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.lg,
      gap: 12,
    },
    grabber: {
      alignSelf: 'center',
      width: 36,
      height: 5,
      borderRadius: 3,
      backgroundColor: colors.track,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    title: {
      ...typography.headline,
      color: colors.textPrimary,
    },
    body: {
      ...typography.body,
      fontSize: 15,
      lineHeight: 21,
      color: colors.textSecondary,
    },
    notice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: 12,
      borderRadius: BUTTON_RADIUS,
      backgroundColor: colors.dangerMuted,
    },
    noticeText: {
      ...typography.caption,
      flex: 1,
      color: colors.textPrimary,
    },
    group: {
      borderRadius: BUTTON_RADIUS,
      paddingHorizontal: 14,
      backgroundColor: colors.inputBg,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: BUTTON_HEIGHT + 2,
    },
    rowDivider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.divider,
    },
    rowLabel: {
      ...typography.body,
      fontSize: 15,
      color: colors.textPrimary,
    },
    rowValue: {
      ...typography.caption,
      flexShrink: 1,
      color: colors.textSecondary,
    },
    appleButton: {
      height: BUTTON_HEIGHT,
    },
    button: {
      height: BUTTON_HEIGHT,
      borderRadius: BUTTON_RADIUS,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.inputBg,
    },
    buttonText: {
      ...typography.bodyStrong,
      fontSize: 15,
      color: colors.textPrimary,
    },
    disabled: {
      opacity: 0.6,
    },
    deleteLink: {
      alignSelf: 'center',
      paddingVertical: spacing.xs,
    },
    dangerText: {
      ...typography.bodyStrong,
      fontSize: 15,
      color: colors.danger,
    },
    dangerButton: {
      backgroundColor: colors.danger,
    },
    dangerButtonText: {
      color: '#FFFFFF',
    },
    confirm: {
      gap: 12,
    },
    confirmText: {
      ...typography.body,
      fontSize: 15,
      lineHeight: 21,
      color: colors.textPrimary,
    },
    confirmButtons: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    confirmButton: {
      flex: 1,
    },
    error: {
      ...typography.caption,
      color: colors.danger,
      textAlign: 'center',
    },
  });
}
