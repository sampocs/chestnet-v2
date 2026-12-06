jest.mock('react-native', () => ({
  AppState: { addEventListener: jest.fn() },
  Platform: { OS: 'ios', select: (options: Record<string, unknown>) => options.ios },
}));
jest.mock('expo-network', () => ({ addNetworkStateListener: jest.fn() }));
// Only the trigger helpers are under test; keep the controller, transport and config modules (and their native deps) out.
jest.mock('../apiUrl', () => ({ getApiUrl: jest.fn() }));
jest.mock('../session', () => ({ getSessionKey: jest.fn() }));
jest.mock('../syncController', () => ({ createSyncController: jest.fn() }));
jest.mock('../transport', () => ({ createHttpTransport: jest.fn() }));

import { AppState } from 'react-native';
import * as Network from 'expo-network';
import { attachSyncTriggers, createOutboxDebouncer, requestOnLaunch } from '../useSync';

const addAppState = AppState.addEventListener as jest.Mock;
const addNetwork = Network.addNetworkStateListener as jest.Mock;

describe('requestOnLaunch', () => {
  it('requests only when loaded and signed in', () => {
    const controller = { request: jest.fn() };

    requestOnLaunch({ controller, isLoaded: false, isSignedIn: true });
    requestOnLaunch({ controller, isLoaded: true, isSignedIn: false });
    expect(controller.request).not.toHaveBeenCalled();

    requestOnLaunch({ controller, isLoaded: true, isSignedIn: true });
    expect(controller.request).toHaveBeenCalledTimes(1);
  });
});

describe('attachSyncTriggers', () => {
  it('requests on foreground and on reconnect, and detaches both listeners', () => {
    const appStateRemove = jest.fn();
    const networkRemove = jest.fn();
    addAppState.mockReturnValue({ remove: appStateRemove });
    addNetwork.mockReturnValue({ remove: networkRemove });
    const controller = { request: jest.fn() };

    const detach = attachSyncTriggers(controller);
    const onAppState = addAppState.mock.calls[0][1];
    const onNetwork = addNetwork.mock.calls[0][0];

    onAppState('background');
    onNetwork({ isConnected: false });
    expect(controller.request).not.toHaveBeenCalled();

    onAppState('active');
    onNetwork({ isConnected: true });
    expect(controller.request).toHaveBeenCalledTimes(2);

    detach();
    expect(appStateRemove).toHaveBeenCalled();
    expect(networkRemove).toHaveBeenCalled();
  });
});

describe('createOutboxDebouncer', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('fires once, 1s after the outbox grows', () => {
    const onFire = jest.fn();
    const debouncer = createOutboxDebouncer(onFire);
    debouncer.update(0);

    debouncer.update(1);
    jest.advanceTimersByTime(999);
    expect(onFire).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onFire).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(5000);
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('restarts the timer on further growth', () => {
    const onFire = jest.fn();
    const debouncer = createOutboxDebouncer(onFire);
    debouncer.update(0);

    debouncer.update(1);
    jest.advanceTimersByTime(600);
    debouncer.update(2);
    jest.advanceTimersByTime(600);
    expect(onFire).not.toHaveBeenCalled();

    jest.advanceTimersByTime(400);
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('is not cancelled by shrinkage, and does not start on it', () => {
    const onFire = jest.fn();
    const debouncer = createOutboxDebouncer(onFire);
    debouncer.update(2);

    debouncer.update(3);
    jest.advanceTimersByTime(500);
    debouncer.update(1);
    jest.advanceTimersByTime(500);
    expect(onFire).toHaveBeenCalledTimes(1);

    debouncer.update(0);
    jest.advanceTimersByTime(5000);
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('cancel drops a pending upload', () => {
    const onFire = jest.fn();
    const debouncer = createOutboxDebouncer(onFire);
    debouncer.update(0);
    debouncer.update(1);

    debouncer.cancel();
    jest.advanceTimersByTime(2000);
    expect(onFire).not.toHaveBeenCalled();
  });
});
