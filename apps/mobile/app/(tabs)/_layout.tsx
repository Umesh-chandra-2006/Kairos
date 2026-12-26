import type { ReactNode } from "react";
import { Redirect, Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";
import { needsSetup } from "@kairos/shared";
import { useSession } from "../../src/session";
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
  const { user } = useSession();
  // Signed out, or the session ran out: back to the sign-in screen.
  if (!user || needsSetup(user)) return <Redirect href="/" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: t.bg },
        tabBarStyle: {
          height: 62 + insets.bottom,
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
  );
}
