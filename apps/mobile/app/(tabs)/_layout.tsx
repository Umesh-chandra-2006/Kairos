import { useEffect, type ReactNode } from "react";
import { View } from "react-native";
import { Redirect, Tabs, usePathname, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { needsSetup } from "@kairos/shared";
import { api } from "../../src/api";
import { useSession } from "../../src/session";
import { Tour } from "../../src/Tour";
import { fonts, useTheme } from "../../src/ui";

function Icon({ children }: { children: ReactNode }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      {children}
    </Svg>
  );
}

const line = (stroke: string) => ({ stroke, strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const });

export const TABS: { name: string; title: string; icon: (color: string) => ReactNode }[] = [
  {
    name: "today",
    title: "Today",
    icon: (c) => (
      <Icon>
        <Circle cx={12} cy={12} r={9} {...line(c)} />
        <Path d="M12 7v5l3 3" {...line(c)} />
      </Icon>
    ),
  },
  {
    name: "practice",
    title: "Practice",
    icon: (c) => (
      <Icon>
        <Rect x={9} y={3} width={6} height={11} rx={3} {...line(c)} />
        <Path d="M5 11a7 7 0 0 0 14 0M12 18v3" {...line(c)} />
      </Icon>
    ),
  },
  {
    name: "progress",
    title: "Progress",
    icon: (c) => (
      <Icon>
        <Path d="M3 17l5-5 4 4 5-6 4 3" {...line(c)} />
      </Icon>
    ),
  },
  {
    name: "history",
    title: "History",
    icon: (c) => (
      <Icon>
        <Path d="M12 8v4l3 3" {...line(c)} />
        <Path d="M3.05 11A9 9 0 1 0 4 7.9" {...line(c)} />
        <Path d="M3 4v4h4" {...line(c)} />
      </Icon>
    ),
  },
  {
    name: "profile",
    title: "Profile",
    icon: (c) => (
      <Icon>
        <Circle cx={12} cy={8} r={4} {...line(c)} />
        <Path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" {...line(c)} />
      </Icon>
    ),
  },
];

export default function TabsLayout() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const { user, setUser, path, touring, setTouring } = useSession();

  // The tour opens by itself once for each account, after the first rep, never over another screen.
  const tourDue = user?.tourSeen === false && !needsSetup(user) && !touring && pathname === "/today" && (path?.progress.xp ?? 0) > 0;
  useEffect(() => {
    if (!tourDue) return;
    const timer = setTimeout(() => setTouring(true), 700);
    return () => clearTimeout(timer);
  }, [tourDue, setTouring]);

  // Signed out, or the session ran out: back to the sign-in screen.
  if (!user || needsSetup(user)) return <Redirect href="/" />;
  const barHeight = 62 + insets.bottom;
  const closeTour = () => {
    setTouring(false);
    router.navigate("/today");
    if (user.tourSeen) return;
    setUser({ ...user, tourSeen: true });
    // If this does not arrive, the tour simply shows once more another day.
    void api.updateMe({ tourSeen: true }).catch(() => undefined);
  };
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flex: 1 }} importantForAccessibility={touring ? "no-hide-descendants" : "auto"}>
        <Tabs
          screenOptions={{
            headerShown: false,
            sceneStyle: { backgroundColor: t.bg },
            tabBarStyle: {
              height: barHeight,
              paddingTop: 8,
              paddingBottom: 6 + insets.bottom,
              backgroundColor: t.surface,
              borderTopColor: t.line,
              borderTopWidth: 1,
              elevation: 0,
            },
            tabBarActiveTintColor: t.primary,
            tabBarInactiveTintColor: t.muted,
            tabBarLabelStyle: { fontFamily: fonts.label, fontSize: 9, letterSpacing: 0.5, textTransform: "uppercase", marginTop: 2 },
          }}
        >
          {TABS.map((tab) => (
            <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.title, tabBarIcon: ({ color }) => tab.icon(String(color)) }} />
          ))}
        </Tabs>
      </View>
      {touring && <Tour bottom={barHeight} onTab={(tab) => router.navigate(`/${tab}`)} onClose={closeTour} />}
    </View>
  );
}
