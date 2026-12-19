import { useMemo } from "react";
import { useColorScheme } from "react-native";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { NavigationContainer, DarkTheme, DefaultTheme, type Theme } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { initialWindowMetrics, SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { enableScreens } from "react-native-screens";
import PortalWebViewScreen, { type PortalWebViewRouteParams } from "./screens/PortalWebViewScreen";

enableScreens();

type RootTabParamList = {
  Today: PortalWebViewRouteParams;
  Messages: PortalWebViewRouteParams;
  Calendar: PortalWebViewRouteParams;
  Jobs: PortalWebViewRouteParams;
  Settings: PortalWebViewRouteParams;
};

const Tab = createBottomTabNavigator<RootTabParamList>();

const TAB_CONFIG: Array<{
  name: keyof RootTabParamList;
  title: string;
  path: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}> = [
  {
    name: "Today",
    title: "Today",
    path: "/app/today?mobile=1",
    icon: "home-outline",
    activeIcon: "home",
  },
  {
    name: "Messages",
    title: "Inbox",
    path: "/app/messages?mobile=1",
    icon: "file-tray-outline",
    activeIcon: "file-tray",
  },
  {
    name: "Calendar",
    title: "Calendar",
    path: "/app/calendar?mobile=1",
    icon: "calendar-outline",
    activeIcon: "calendar",
  },
  {
    name: "Jobs",
    title: "Leads",
    path: "/app/jobs?mobile=1",
    icon: "person-add-outline",
    activeIcon: "person-add",
  },
  {
    name: "Settings",
    title: "Settings",
    path: "/app/settings?mobile=1",
    icon: "settings-outline",
    activeIcon: "settings",
  },
];

function makeTheme(isDark: boolean): Theme {
  const base = isDark ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: {
      ...base.colors,
      background: isDark ? "#17201e" : "#ffffff",
      card: isDark ? "#17201e" : "#ffffff",
      border: isDark ? "#33433d" : "#e0e7e3",
      text: isDark ? "#ebf2ed" : "#172722",
      primary: isDark ? "#8ed4b1" : "#115c45",
      notification: isDark ? "#ffac82" : "#a33d13",
    },
  };
}

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <DailyTabs />
    </SafeAreaProvider>
  );
}

function DailyTabs() {
  const { bottom } = useSafeAreaInsets();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = useMemo(() => makeTheme(isDark), [isDark]);

  return (
    <NavigationContainer theme={theme}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Tab.Navigator
        detachInactiveScreens={false}
        screenOptions={({ route }) => {
          const config = TAB_CONFIG.find((tab) => tab.name === route.name);
          return {
            headerShown: false,
            lazy: false,
            sceneStyle: { backgroundColor: theme.colors.background },
            tabBarHideOnKeyboard: true,
            tabBarLabelPosition: "below-icon",
            tabBarActiveTintColor: theme.colors.primary,
            tabBarInactiveTintColor: isDark ? "#adbbb4" : "#5e6e67",
            tabBarStyle: {
              // Custom heights include the inset. The navigator supplies the padding.
              height: 58 + bottom,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
              backgroundColor: theme.colors.card,
              paddingTop: 4,
              elevation: 0,
              shadowOpacity: 0,
            },
            tabBarLabelStyle: {
              fontSize: 11,
              fontWeight: "600",
              marginBottom: 4,
            },
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons
                name={focused ? config?.activeIcon ?? "ellipse" : config?.icon ?? "ellipse-outline"}
                size={Math.min(size, 22)}
                color={color}
              />
            ),
          };
        }}
      >
        {TAB_CONFIG.map((tab) => (
          <Tab.Screen
            key={tab.name}
            name={tab.name}
            component={PortalWebViewScreen}
            initialParams={{ path: tab.path, title: tab.title }}
            options={{
              title: tab.title,
              tabBarAccessibilityLabel: `${tab.title} tab`,
            }}
          />
        ))}
      </Tab.Navigator>
    </NavigationContainer>
  );
}
