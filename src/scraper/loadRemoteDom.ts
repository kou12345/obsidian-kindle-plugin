import cheerio, { Root } from 'cheerio';
import { BrowserWindow, remote } from 'electron';

import { currentAmazonRegion } from '~/amazonRegion';
import { ee } from '~/eventEmitter';
import { formatUrlForLog, isAllowedAmazonNavigationUrl } from '~/utils/amazonUrl';

const { BrowserWindow: RemoteBrowserWindow } = remote;

const READ_LIBRARY_STATE_SCRIPT = `(() => {
  const books = document.querySelectorAll('.kp-notebook-library-each-book');
  const nextInput = document.querySelector('.kp-notebook-library-next-page-start, #kp-notebook-library-next-page-start');
  const nextToken = nextInput && 'value' in nextInput ? String(nextInput.value || '') : '';
  return { count: books.length, hasNextToken: nextToken.length > 0 };
})()`;

const SCROLL_LIBRARY_SCRIPT = `(() => {
  const books = document.querySelectorAll('.kp-notebook-library-each-book');
  if (books.length > 0) {
    const lastBook = books[books.length - 1];
    if (typeof lastBook.scrollIntoView === 'function') {
      lastBook.scrollIntoView({ block: 'end' });
    }
  }
  const library = document.querySelector('#kp-notebook-library');
  const targets = [
    library,
    library && library.parentElement,
    document.scrollingElement,
    document.documentElement,
    document.body,
  ];
  for (const el of targets) {
    if (el && el.scrollHeight > el.clientHeight) {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event('scroll', { bubbles: true }));
    }
  }
  window.scrollTo(0, document.body ? document.body.scrollHeight : 0);
  window.dispatchEvent(new Event('scroll'));
  const nextInput = document.querySelector('.kp-notebook-library-next-page-start, #kp-notebook-library-next-page-start');
  const nextToken = nextInput && 'value' in nextInput ? String(nextInput.value || '') : '';
  return { count: books.length, hasNextToken: nextToken.length > 0 };
})()`;

type DomResult = {
  dom: Root;
  didNavigateUrl: string;
};

type LibraryState = {
  count: number;
  hasNextToken: boolean;
};

const parseLibraryState = (raw: unknown): LibraryState => {
  if (raw && typeof raw === 'object') {
    const candidate = raw as { count?: unknown; hasNextToken?: unknown };
    return {
      count: typeof candidate.count === 'number' ? candidate.count : 0,
      hasNextToken: Boolean(candidate.hasNextToken),
    };
  }
  return { count: 0, hasNextToken: false };
};

type LoadRemoteDomOptions = {
  log?: boolean;
  label?: string;
  mode?: 'default' | 'kindle-library';
  pollIntervalMs?: number;
  scrollIntervalMs?: number;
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

  const mode = options.mode ?? 'default';

  return new Promise<DomResult>((resolveWrapper, rejectWrapper) => {
    let didNavigateUrl: string = null;
    let settled = false;
    let loadTimeoutId: ReturnType<typeof setTimeout> | undefined;
    let renderTimeoutId: ReturnType<typeof setTimeout> | undefined;
    let resolveRenderDelay: (() => void) | undefined;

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
      if (resolveRenderDelay) {
        const resolve = resolveRenderDelay;
        resolveRenderDelay = undefined;
        resolve();
      }
      ee.off('syncCancelRequested', handleCancel);
      if (!window.isDestroyed()) {
        window.destroy();
      }
    };

    const delay = (ms: number): Promise<void> =>
      new Promise<void>((resolve) => {
        if (settled || window.isDestroyed()) {
          resolve();
          return;
        }
        resolveRenderDelay = resolve;
        renderTimeoutId = setTimeout(() => {
          renderTimeoutId = undefined;
          resolveRenderDelay = undefined;
          resolve();
        }, ms);
      });

    const waitForKindleLibrary = async (): Promise<void> => {
      const pollIntervalMs = options.pollIntervalMs ?? 400;
      const scrollIntervalMs = options.scrollIntervalMs ?? 800;
      const maxInitialWaitMs = timeout > 0 ? timeout : 30000;
      const emptyGraceMs = Math.min(maxInitialWaitMs, 10000);
      const startTime = Date.now();

      let lastCount = 0;
      let stablePolls = 0;
      let lastState: LibraryState = { count: 0, hasNextToken: false };

      if (shouldLog) {
        ee.emit('syncLog', `${labelPrefix}Waiting for book list to load…`);
      }

      while (!settled && !window.isDestroyed() && Date.now() - startTime < maxInitialWaitMs) {
        const state = parseLibraryState(
          await window.webContents.executeJavaScript(READ_LIBRARY_STATE_SCRIPT)
        );
        lastState = state;

        if (state.count > 0) {
          if (state.count === lastCount) {
            stablePolls++;
          } else {
            lastCount = state.count;
            stablePolls = 1;
          }

          if (stablePolls >= 3) {
            break;
          }
        } else if (Date.now() - startTime >= emptyGraceMs) {
          break;
        }

        await delay(pollIntervalMs);
      }

      if (settled || window.isDestroyed()) {
        return;
      }

      if (lastState.count >= 50 || lastState.hasNextToken) {
        if (shouldLog) {
          ee.emit('syncLog', `${labelPrefix}Loaded ${lastState.count} books, checking for more…`);
        }

        const MAX_SCROLL_ROUNDS = 40;
        let previousCount = lastState.count;
        let stagnantRounds = 0;

        try {
          for (let round = 0; round < MAX_SCROLL_ROUNDS && !settled && !window.isDestroyed(); round++) {
            await window.webContents.executeJavaScript(SCROLL_LIBRARY_SCRIPT);
            await delay(scrollIntervalMs);

            if (settled || window.isDestroyed()) {
              break;
            }

            const nextState = parseLibraryState(
              await window.webContents.executeJavaScript(READ_LIBRARY_STATE_SCRIPT)
            );

            if (nextState.count > previousCount) {
              previousCount = nextState.count;
              stagnantRounds = 0;
              if (shouldLog) {
                ee.emit('syncLog', `${labelPrefix}Loaded ${nextState.count} books…`);
              }
            } else {
              stagnantRounds++;
              if ((!nextState.hasNextToken && stagnantRounds >= 2) || stagnantRounds >= 3) {
                break;
              }
            }
          }
        } catch (scrollError) {
          console.warn('Kindle: Book list scroll pagination stopped early', scrollError);
        }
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

    const maxLoadTimeoutMs =
      mode === 'kindle-library' ? Math.max(120000, timeout + 90000) : Math.max(60000, timeout + 60000);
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
        .then(async () => {
          if (mode === 'kindle-library') {
            await waitForKindleLibrary();
            return;
          }

          if (timeout > 0) {
            if (shouldLog) {
              ee.emit(
                'syncLog',
                `${labelPrefix}Waiting ${Math.round(timeout / 1000)}s for content to render…`
              );
            }
            await delay(timeout);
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
