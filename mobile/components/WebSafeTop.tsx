/**
 * On phone browsers the top of the page sits under the browser's blurred
 * status/address bar, but the browser reports no safe-area inset, so headers
 * ended up in the blur. Give every screen (anything using SafeAreaView or
 * useSafeAreaInsets) a minimum top inset on phone-sized web screens.
 */
import type { ReactNode } from "react";
import { Platform, useWindowDimensions } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

/** Space kept clear at the top on phone-sized web screens. */
export const WEB_MIN_TOP = 16;

export function WebSafeTop({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  if (Platform.OS !== "web" || width >= 768 || insets.top >= WEB_MIN_TOP) return <>{children}</>;
  return (
    <SafeAreaInsetsContext.Provider value={{ ...insets, top: WEB_MIN_TOP }}>
      {children}
    </SafeAreaInsetsContext.Provider>
  );
}
