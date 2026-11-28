import { remote } from 'electron';
import EventEmitter from 'events';

import { ee } from '~/eventEmitter';
import { settingsStore } from '~/store';

import AmazonLoginModal from './index';

jest.mock('electron', () => ({
  remote: {
    BrowserWindow: jest.fn(),
    getCurrentWindow: jest.fn(() => ({})),
  },
}));

jest.mock('~/amazonRegion', () => ({
  currentAmazonRegion: jest.fn(() => ({
    name: 'Japan',
    hostname: 'amazon.co.jp',
    kindleReaderUrl: 'https://read.amazon.co.jp',
    notebookUrl: 'https://read.amazon.co.jp/notebook',
  })),
}));

jest.mock('~/store', () => ({
  settingsStore: {
    actions: {
      login: jest.fn(),
    },
  },
}));

type MockBrowserWindowInstance = EventEmitter & {
  webContents: EventEmitter;
  removeAllListenersSpy: jest.SpyInstance;
  setTitle: jest.Mock;
  show: jest.Mock;
  close: jest.Mock;
  isDestroyed: jest.Mock;
  loadURL: jest.Mock;
};

const createMockBrowserWindow = (): MockBrowserWindowInstance => {
  const win = new EventEmitter() as MockBrowserWindowInstance;
  const webContents = new EventEmitter();
  const removeAllListenersSpy = jest.spyOn(webContents, 'removeAllListeners');

  let destroyed = false;
  win.webContents = webContents;
  win.removeAllListenersSpy = removeAllListenersSpy;
  win.setTitle = jest.fn();
  win.show = jest.fn();
  win.isDestroyed = jest.fn(() => destroyed);
  win.close = jest.fn(() => {
    if (!destroyed) {
      destroyed = true;
      win.emit('closed');
    }
  });
  win.loadURL = jest.fn(() => Promise.resolve());

  return win;
};

describe('AmazonLoginModal', () => {
  let createdWindows: MockBrowserWindowInstance[];
  const mockRemote = remote as { BrowserWindow: jest.Mock };
  const loginMock = settingsStore.actions.login as jest.Mock;

  beforeEach(() => {
    createdWindows = [];
    mockRemote.BrowserWindow.mockReset();
    mockRemote.BrowserWindow.mockImplementation(() => {
      const win = createMockBrowserWindow();
      createdWindows.push(win);
      return win;
    });
    loginMock.mockClear();
  });

  afterEach(() => {
    ee.emit('syncCancelRequested');
    ee.removeAllListeners();
    jest.useRealTimers();
  });

  it('removes existing will-navigate listeners during construction', () => {
    new AmazonLoginModal();

    expect(createdWindows).toHaveLength(1);
    expect(createdWindows[0].removeAllListenersSpy).toHaveBeenCalledWith('will-navigate');
  });

  it('logs in, closes modal, and resolves true on navigation to kindleReaderUrl', async () => {
    const modal = new AmazonLoginModal();
    const loginPromise = modal.doLogin();

    const win = createdWindows[0];
    win.webContents.emit('did-navigate', {}, 'https://read.amazon.co.jp/notebook');

    await expect(loginPromise).resolves.toBe(true);
    expect(loginMock).toHaveBeenCalledTimes(1);
    expect(win.close).toHaveBeenCalledTimes(1);
    expect(ee.listenerCount('syncCancelRequested')).toBe(0);
  });

  it('resolves false and removes syncCancelRequested listener when modal is closed', async () => {
    const modal = new AmazonLoginModal();
    const loginPromise = modal.doLogin();

    const win = createdWindows[0];
    win.emit('closed');

    await expect(loginPromise).resolves.toBe(false);
    expect(ee.listenerCount('syncCancelRequested')).toBe(0);
  });

  it('closes modal and resolves false when syncCancelRequested is emitted', async () => {
    const modal = new AmazonLoginModal();
    const loginPromise = modal.doLogin();

    const win = createdWindows[0];
    ee.emit('syncCancelRequested');

    await expect(loginPromise).resolves.toBe(false);
    expect(win.close).toHaveBeenCalledTimes(1);
    expect(ee.listenerCount('syncCancelRequested')).toBe(0);
  });

  it('closes modal, emits syncLog, and resolves false when login times out', async () => {
    jest.useFakeTimers();
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const syncLogHandler = jest.fn();
    ee.on('syncLog', syncLogHandler);

    try {
      const modal = new AmazonLoginModal(1000);
      const loginPromise = modal.doLogin();

      jest.advanceTimersByTime(1000);

      await expect(loginPromise).resolves.toBe(false);
      expect(createdWindows[0].close).toHaveBeenCalledTimes(1);
      expect(syncLogHandler).toHaveBeenCalledWith('Amazon login timed out');
      expect(ee.listenerCount('syncCancelRequested')).toBe(0);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('closes previous active modal and resolves its doLogin as false when constructing a second modal', async () => {
    const firstModal = new AmazonLoginModal();
    const firstPromise = firstModal.doLogin();

    new AmazonLoginModal();

    await expect(firstPromise).resolves.toBe(false);
    expect(createdWindows).toHaveLength(2);
    expect(createdWindows[0].close).toHaveBeenCalledTimes(1);
    expect(createdWindows[1].close).not.toHaveBeenCalled();
  });
});
