/**
 * Native-app features (Capacitor). Every function is a safe no-op or a web fallback in the
 * browser, so callers never branch on platform themselves.
 */
import { Capacitor } from '@capacitor/core';

export const isNative = () => Capacitor.isNativePlatform();

/** A light tap on reserve/confirm (no-op on the web). */
export async function haptic(kind: 'success' | 'light' = 'light') {
  if (!isNative()) return;
  const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics');
  await (
    kind === 'success'
      ? Haptics.notification({ type: NotificationType.Success })
      : Haptics.impact({ style: ImpactStyle.Light })
  ).catch(() => undefined);
}

/** Native share sheet; on the web, the Web Share API, else false (caller copies the link). */
export async function shareLink(title: string, url: string): Promise<boolean> {
  if (isNative()) {
    const { Share } = await import('@capacitor/share');
    await Share.share({ title, url, dialogTitle: title });
    return true;
  }
  if (typeof navigator !== 'undefined' && 'share' in navigator) {
    await navigator.share({ title, url });
    return true;
  }
  return false;
}

/** Current position (native: Capacitor Geolocation with its permission prompt; web: browser). */
export async function currentPosition(): Promise<{ lat: number; lng: number }> {
  if (isNative()) {
    const { Geolocation } = await import('@capacitor/geolocation');
    const p = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10_000 });
    return { lat: p.coords.latitude, lng: p.coords.longitude };
  }
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      reject,
      { enableHighAccuracy: true, timeout: 10_000 },
    ),
  );
}
