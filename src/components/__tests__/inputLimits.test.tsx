import React from 'react';
import { TextInput } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { Bucket } from '../../types';
import { MAX_AMOUNT_DIGITS, MAX_NAME_LENGTH } from '../../sync/inputLimits';
import { BudgetDisplay } from '../BudgetDisplay';
import { PurchaseSheet } from '../PurchaseSheet';

jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: { View },
    useAnimatedKeyboard: () => ({ height: { value: 0 } }),
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: number) => ({ value }),
    withTiming: (value: number) => value,
  };
});
jest.mock('react-native-gesture-handler', () => ({
  Gesture: {
    // Every builder method returns the builder, so any chain Gesture.Pan().a().b() works.
    Pan: () => {
      const builder: object = new Proxy(() => builder, { get: () => () => builder });
      return builder;
    },
  },
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('react-native-worklets', () => ({ scheduleOnRN: jest.fn() }));
jest.mock('@react-navigation/bottom-tabs', () => ({ useBottomTabBarHeight: () => 0 }));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('../../hooks/useHaptics', () => ({ useHaptics: () => ({}) }));
jest.mock('../../context/ThemeContext', () => ({
  useTheme: () => ({ colors: jest.requireActual('../../constants/theme').lightColors, isDark: false }),
}));

async function render(element: React.ReactElement): Promise<TestRenderer.ReactTestRenderer> {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(element);
  });
  return tree;
}

// The server rejects longer names and larger numbers, and the rejected edit would be lost silently.
describe('input limits mirror the server', () => {
  it('limits the purchase sheet name and amount', async () => {
    const tree = await render(<PurchaseSheet bucket={Bucket.Everyday} onAdd={jest.fn()} onSave={jest.fn()} onDelete={jest.fn()} onAddToOther={jest.fn()} onMoveToOther={jest.fn()} />);

    const inputs = tree.root.findAllByType(TextInput);
    expect(inputs.find((input) => input.props.testID === 'sheet-name')?.props.maxLength).toBe(MAX_NAME_LENGTH);
    expect(inputs.find((input) => input.props.testID === 'sheet-amount')?.props.maxLength).toBe(MAX_AMOUNT_DIGITS);
  });

  it('limits the budget input', async () => {
    const tree = await render(<BudgetDisplay spent={0} budget={100} isEditable onBudgetChange={jest.fn()} />);

    await act(async () => {
      tree.root.findByProps({ hitSlop: 8 }).props.onPress();
    });

    expect(tree.root.findByType(TextInput).props.maxLength).toBe(MAX_AMOUNT_DIGITS);
  });

  it('pins the limits to the server values', () => {
    expect(MAX_NAME_LENGTH).toBe(200);
    expect(10 ** MAX_AMOUNT_DIGITS - 1).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
  });
});
