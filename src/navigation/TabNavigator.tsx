import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import PurchasesScreen from '../screens/PurchasesScreen';
import ExtraneousScreen from '../screens/ExtraneousScreen';
import HistoryScreen from '../screens/HistoryScreen';
import { typography } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';

const Tab = createBottomTabNavigator();

export default function TabNavigator() {
  const { colors } = useTheme();

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarStyle: {
          backgroundColor: colors.tabBarBg,
          borderTopColor: colors.hairline,
          borderTopWidth: 0.5,
          height: 88,
          paddingBottom: 28,
          paddingTop: 12,
        },
        tabBarLabelStyle: typography.tab,
      }}
    >
      {/* Route stays "Purchases" (History navigates to it by name); the tab reads "Everyday". */}
      <Tab.Screen
        name="Purchases"
        component={PurchasesScreen}
        options={{
          tabBarLabel: 'Everyday',
          tabBarButtonTestID: 'tab-everyday',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="wallet-outline" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Extraneous"
        component={ExtraneousScreen}
        options={{
          tabBarButtonTestID: 'tab-extraneous',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="airplane-outline" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="History"
        component={HistoryScreen}
        options={{
          title: 'Trends',
          tabBarButtonTestID: 'tab-history',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="stats-chart-outline" size={size} color={color} />
          ),
        }}
      />
    </Tab.Navigator>
  );
}
