import { ee } from '~/eventEmitter';
import type { SyncManager } from '~/sync';
import { syncCancellation } from '~/sync/syncCancellation';

import SyncAmazon from './index';

const mockDoLogin = jest.fn<Promise<boolean>, []>();
const mockAmazonLoginModalConstructor = jest.fn(() => ({
  doLogin: mockDoLogin,
}));

jest.mock('~/components/amazonLoginModal', () => ({
  __esModule: true,
  default: jest.fn(() => mockAmazonLoginModalConstructor()),
}));

jest.mock('~/scraper', () => ({
  scrapeBooks: jest.fn(),
  scrapeHighlightsForBook: jest.fn(),
}));

describe('SyncAmazon', () => {
  let syncManager: SyncManager;
  let syncAmazon: SyncAmazon;

  beforeEach(() => {
    syncCancellation.reset();
    ee.removeAllListeners();
    mockDoLogin.mockReset();
    mockAmazonLoginModalConstructor.mockClear();

    syncManager = {
      filterBooksToSync: jest.fn(() => []),
      syncBook: jest.fn(),
      resyncBook: jest.fn(),
    } as unknown as SyncManager;

    syncAmazon = new SyncAmazon(syncManager);
  });

  afterEach(() => {
    syncCancellation.reset();
    ee.removeAllListeners();
  });

  it('resets syncCancellation.isActive to false when login returns false', async () => {
    mockDoLogin.mockResolvedValue(false);

    await syncAmazon.startSync();

    expect(syncCancellation.isActive).toBe(false);
  });

  it('resets syncCancellation.isActive to false and emits syncSessionFailure when login throws', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const failureHandler = jest.fn();
    ee.on('syncSessionFailure', failureHandler);
    mockDoLogin.mockRejectedValue(new Error('Login failed'));

    try {
      await syncAmazon.startSync();

      expect(syncCancellation.isActive).toBe(false);
      expect(failureHandler).toHaveBeenCalledWith('Error: Login failed');
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('emits syncAlreadyInProgress and skips login when a sync is already active', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const alreadyInProgressHandler = jest.fn();
    ee.on('syncAlreadyInProgress', alreadyInProgressHandler);
    syncCancellation.start('amazon');

    try {
      await syncAmazon.startSync();

      expect(alreadyInProgressHandler).toHaveBeenCalledTimes(1);
      expect(mockAmazonLoginModalConstructor).not.toHaveBeenCalled();
      expect(mockDoLogin).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
