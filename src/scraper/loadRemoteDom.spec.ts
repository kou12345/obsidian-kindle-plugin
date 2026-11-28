import { remote } from 'electron';
import EventEmitter from 'events';

import { ee } from '~/eventEmitter';

import { loadRemoteDom } from './loadRemoteDom';

jest.mock('electron', () => ({
  remote: {
    BrowserWindow: jest.fn(),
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

type MockWebContents = EventEmitter & {
  executeJavaScript: jest.Mock;
  setWindowOpenHandler: jest.Mock;
};

type MockWindow = {
  webContents: MockWebContents;
  loadURL: jest.Mock;
  destroy: jest.Mock;
  isDestroyed: jest.Mock;
};

const createMockWindow = (): MockWindow => {
  const webContents = new EventEmitter() as MockWebContents;
  webContents.executeJavaScript = jest.fn(() => Promise.resolve('<p>Hello</p>'));
  webContents.setWindowOpenHandler = jest.fn();

  let destroyed = false;
  return {
    webContents,
    loadURL: jest.fn(() => Promise.resolve()),
    isDestroyed: jest.fn(() => destroyed),
    destroy: jest.fn(() => {
      destroyed = true;
    }),
  };
};

describe('loadRemoteDom', () => {
  const mockRemote = remote as unknown as { BrowserWindow: jest.Mock };
  let createdWindows: MockWindow[];

  beforeEach(() => {
    createdWindows = [];
    ee.removeAllListeners();
    mockRemote.BrowserWindow.mockReset();
    mockRemote.BrowserWindow.mockImplementation(() => {
      const win = createMockWindow();
      createdWindows.push(win);
      return win;
    });
  });

  afterEach(() => {
    ee.removeAllListeners();
  });

  it('rejects untrusted non-Amazon URLs before creating a BrowserWindow', async () => {
    await expect(loadRemoteDom('https://evil.example.com/notebook')).rejects.toThrow(
      'Blocked navigation to untrusted URL'
    );
    expect(mockRemote.BrowserWindow).not.toHaveBeenCalled();
  });

  it('creates BrowserWindow with hardened webPreferences and destroys it on success', async () => {
    const promise = loadRemoteDom('https://read.amazon.co.jp/notebook');
    const win = createdWindows[0];

    expect(mockRemote.BrowserWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        webPreferences: expect.objectContaining({
          webSecurity: true,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          partition: 'persist:kindle-highlights',
        }) as unknown,
      })
    );
    expect(win.webContents.setWindowOpenHandler).toHaveBeenCalledTimes(1);

    win.webContents.emit('did-finish-load');
    const result = await promise;

    expect(result.dom('p').text()).toBe('Hello');
    expect(win.destroy).toHaveBeenCalledTimes(1);
  });

  it('destroys window and rejects on main-frame did-fail-load, ignoring ERR_ABORTED (-3) and subframes', async () => {
    const promise = loadRemoteDom('https://read.amazon.co.jp/notebook');
    const win = createdWindows[0];

    win.webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', '', true);
    win.webContents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', '', false);
    expect(win.destroy).not.toHaveBeenCalled();

    win.webContents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', '', true);
    await expect(promise).rejects.toThrow('Failed to load Amazon page (-105: ERR_NAME_NOT_RESOLVED)');
    expect(win.destroy).toHaveBeenCalledTimes(1);
  });

  it('destroys window and rejects when syncCancelRequested is emitted', async () => {
    const promise = loadRemoteDom('https://read.amazon.co.jp/notebook');
    const win = createdWindows[0];

    ee.emit('syncCancelRequested');

    await expect(promise).rejects.toThrow('Sync cancelled');
    expect(win.destroy).toHaveBeenCalledTimes(1);
  });
});
