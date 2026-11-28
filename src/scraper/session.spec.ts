import { remote } from 'electron';

import clearSessionData from './session';

jest.mock('electron', () => ({
  remote: {
    BrowserWindow: jest.fn(),
    session: {
      fromPartition: jest.fn(),
    },
  },
}));

type MockRemoteSession = {
  BrowserWindow: jest.Mock;
  session: {
    fromPartition: jest.Mock;
  };
};

describe('clearSessionData', () => {
  const mockRemote = remote as unknown as MockRemoteSession;

  beforeEach(() => {
    mockRemote.BrowserWindow.mockReset();
    mockRemote.session.fromPartition.mockReset();
  });

  it('clears storage, cache, and auth cache directly from partition without creating a window', async () => {
    const clearStorageData = jest.fn(() => Promise.resolve());
    const clearCache = jest.fn(() => Promise.resolve());
    const clearAuthCache = jest.fn(() => Promise.resolve());
    mockRemote.session.fromPartition.mockReturnValue({
      clearStorageData,
      clearCache,
      clearAuthCache,
    });

    const result = await clearSessionData();

    expect(result).toBe(true);
    expect(mockRemote.session.fromPartition).toHaveBeenCalledWith('persist:kindle-highlights');
    expect(clearStorageData).toHaveBeenCalledTimes(1);
    expect(clearCache).toHaveBeenCalledTimes(1);
    expect(clearAuthCache).toHaveBeenCalledTimes(1);
    expect(mockRemote.BrowserWindow).not.toHaveBeenCalled();
  });

  it('returns false when clearing session storage fails', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockRemote.session.fromPartition.mockReturnValue({
      clearStorageData: jest.fn(() => Promise.reject(new Error('storage failure'))),
    });

    try {
      const result = await clearSessionData();
      expect(result).toBe(false);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
