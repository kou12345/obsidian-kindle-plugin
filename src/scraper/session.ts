import { BrowserWindow, remote } from 'electron';

const PARTITION_NAME = 'persist:kindle-highlights';

type PartitionSession = {
  clearStorageData: () => Promise<void>;
  clearCache?: () => Promise<void>;
  clearAuthCache?: () => Promise<void>;
};

type RemoteModule = {
  BrowserWindow: new (options: Electron.BrowserWindowConstructorOptions) => BrowserWindow;
  session?: {
    fromPartition?: (partition: string) => PartitionSession;
  };
};

const clearSessionStorage = async (partitionSession: PartitionSession): Promise<void> => {
  await partitionSession.clearStorageData();
  if (typeof partitionSession.clearCache === 'function') {
    await partitionSession.clearCache();
  }
  if (typeof partitionSession.clearAuthCache === 'function') {
    await partitionSession.clearAuthCache();
  }
};

const clearSessionData = async (): Promise<boolean> => {
  const remoteApi = remote as RemoteModule;

  try {
    const directSession = remoteApi.session?.fromPartition?.(PARTITION_NAME);
    if (directSession) {
      await clearSessionStorage(directSession);
      return true;
    }

    const window: BrowserWindow = new remoteApi.BrowserWindow({
      width: 1000,
      height: 600,
      webPreferences: {
        webSecurity: true,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        partition: PARTITION_NAME,
      },
      show: false,
    });

    try {
      await clearSessionStorage(window.webContents.session as unknown as PartitionSession);
      return true;
    } finally {
      if (!window.isDestroyed()) {
        window.destroy();
      }
    }
  } catch (error) {
    console.error('Error clearing Kindle session data', error);
    return false;
  }
};

export default clearSessionData;
