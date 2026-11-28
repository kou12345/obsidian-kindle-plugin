import cheerio, { Root } from 'cheerio';
import { BrowserWindow, remote } from 'electron';

import { currentAmazonRegion } from '~/amazonRegion';
import { ee } from '~/eventEmitter';
import { formatUrlForLog, isAllowedAmazonNavigationUrl } from '~/utils/amazonUrl';

const { BrowserWindow: RemoteBrowserWindow } = remote;

type DomResult = {
  dom: Root;
  didNavigateUrl: string;
};

type LoadRemoteDomOptions = {
  log?: boolean;
  label?: string;
};

export const loadRemoteDom = async (
  targetUrl: string,
  timeout = 0,
  options: LoadRemoteDomOptions = {}
): Promise<DomResult> => {
  const region = currentAmazonRegion();
  if (!isAllowedAmazonNavigationUrl(targetUrl, region)) {
    throw new Error(`Blocked navigation to untrusted URL: ${formatUrlForLog(targetUrl)}`);
  }

  const shouldLog = options.log !== false;
  const labelPrefix = options.label ? `${options.label}: ` : '';

  const window: BrowserWindow = new RemoteBrowserWindow({
    width: 1000,
    height: 600,
    webPreferences: {
      webSecurity: true,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      partition: 'persist:kindle-highlights',
    },
    show: false,
  });

  window.webContents.removeAllListeners('will-navigate');

  window.webContents.on('will-navigate', (event, url) => {
    const nextUrl = url || event.url;
    if (!isAllowedAmazonNavigationUrl(nextUrl, region)) {
      event.preventDefault();
      console.warn('Kindle: Blocked scraper navigation outside Amazon:', formatUrlForLog(nextUrl));
    }
  });

  window.webContents.on('will-redirect', (event, url, _isInPlace, isMainFrame) => {
    const redirectUrl = url || event.url;
    const mainFrame = event.isMainFrame ?? isMainFrame;
    if (mainFrame !== false && !isAllowedAmazonNavigationUrl(redirectUrl, region)) {
      event.preventDefault();
      console.warn('Kindle: Blocked scraper redirect outside Amazon:', formatUrlForLog(redirectUrl));
    }
  });

  if (typeof window.webContents.setWindowOpenHandler === 'function') {
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  }

  return new Promise<DomResult>((resolveWrapper, rejectWrapper) => {
    let didNavigateUrl: string = null;
    let settled = false;
    let loadTimeoutId: ReturnType<typeof setTimeout> | undefined;
    let renderTimeoutId: ReturnType<typeof setTimeout> | undefined;

    const handleCancel = () => {
      fail(new Error('Sync cancelled'));
    };

    const cleanup = () => {
      if (loadTimeoutId !== undefined) {
        clearTimeout(loadTimeoutId);
        loadTimeoutId = undefined;
      }
      if (renderTimeoutId !== undefined) {
        clearTimeout(renderTimeoutId);
        renderTimeoutId = undefined;
      }
      ee.off('syncCancelRequested', handleCancel);
      if (!window.isDestroyed()) {
        window.destroy();
      }
    };

    const fail = (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      rejectWrapper(error);
    };

    const succeed = (result: DomResult) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolveWrapper(result);
    };

    const maxLoadTimeoutMs = Math.max(60000, timeout + 60000);
    loadTimeoutId = setTimeout(() => {
      fail(new Error('Timed out loading Amazon page'));
    }, maxLoadTimeoutMs);

    ee.on('syncCancelRequested', handleCancel);

    window.webContents.on(
      'did-fail-load',
      (_event, errorCode, errorDescription, _validatedURL, isMainFrame) => {
        if (isMainFrame && errorCode !== -3) {
          fail(new Error(`Failed to load Amazon page (${errorCode}: ${errorDescription})`));
        }
      }
    );

    window.webContents.on('did-navigate', (_event, url) => {
      didNavigateUrl = url;

      if (url !== targetUrl) {
        if (shouldLog) {
          ee.emit('syncLog', `${labelPrefix}Navigated to ${formatUrlForLog(url)}`);
        }
      }
    });

    window.webContents.once('did-finish-load', () => {
      if (settled || window.isDestroyed()) {
        return;
      }

      if (shouldLog) {
        ee.emit('syncLog', `${labelPrefix}Page loaded`);
      }

      Promise.resolve()
        .then(() => {
          if (timeout > 0) {
            if (shouldLog) {
              ee.emit(
                'syncLog',
                `${labelPrefix}Waiting ${Math.round(timeout / 1000)}s for content to render…`
              );
            }
            return new Promise<void>((resolve) => {
              renderTimeoutId = setTimeout(() => {
                renderTimeoutId = undefined;
                resolve();
              }, timeout);
            });
          }
        })
        .then(() => {
          if (settled || window.isDestroyed()) {
            return;
          }
          if (shouldLog) {
            ee.emit('syncLog', `${labelPrefix}Extracting page content…`);
          }
          return window.webContents.executeJavaScript(`document.querySelector('body').innerHTML`);
        })
        .then((html) => {
          if (settled) {
            return;
          }
          if (typeof html !== 'string') {
            throw new Error('Failed to extract Amazon page HTML');
          }
          if (shouldLog) {
            ee.emit('syncLog', `${labelPrefix}Parsing HTML…`);
          }
          const $ = cheerio.load(html);

          if (shouldLog) {
            ee.emit('syncLog', `${labelPrefix}Page ready`);
          }

          succeed({
            dom: $,
            didNavigateUrl: didNavigateUrl,
          });
        })
        .catch((error: unknown) => {
          fail(error instanceof Error ? error : new Error(String(error)));
        });
    });

    window.loadURL(targetUrl).catch(() => undefined);
  });
};
