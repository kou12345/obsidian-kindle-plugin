import { BrowserWindow, remote } from 'electron';

import { currentAmazonRegion } from '~/amazonRegion';
import { ee } from '~/eventEmitter';
import type { AmazonAccount } from '~/models';
import { settingsStore } from '~/store';
import {
  formatUrlForLog,
  isAllowedAmazonNavigationUrl,
  isKindleReaderUrl,
} from '~/utils/amazonUrl';

const { BrowserWindow: RemoteBrowserWindow } = remote;

const DEFAULT_LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

export default class AmazonLoginModal {
  private static activeModal: AmazonLoginModal | null = null;

  private modal: BrowserWindow;
  private waitForSignIn: Promise<boolean>;
  private resolvePromise!: (success: boolean) => void;
  private region: AmazonAccount;
  private settled = false;
  private timeoutId: ReturnType<typeof setTimeout> | undefined;
  private timeoutMs: number;

  constructor(timeoutMs = DEFAULT_LOGIN_TIMEOUT_MS) {
    this.timeoutMs = timeoutMs;

    if (AmazonLoginModal.activeModal) {
      AmazonLoginModal.activeModal.close();
    }

    this.region = currentAmazonRegion();

    this.waitForSignIn = new Promise(
      (resolve: (success: boolean) => void) => (this.resolvePromise = resolve)
    );

    this.modal = new RemoteBrowserWindow({
      parent: remote.getCurrentWindow(),
      width: 450,
      height: 730,
      webPreferences: {
        partition: 'persist:kindle-highlights',
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
      show: false,
    });

    // Obsidian cancels http(s) navigations in every window it creates and reopens them in the
    // system browser, ejecting the Amazon login flow. Drop that listener on the window we own,
    // and replace it with an explicit Amazon-only allowlist.
    this.modal.webContents.removeAllListeners('will-navigate');

    this.modal.webContents.on('will-navigate', (event, url) => {
      const targetUrl = url || event.url;
      if (!isAllowedAmazonNavigationUrl(targetUrl, this.region)) {
        event.preventDefault();
        console.warn('Kindle: Blocked navigation outside Amazon:', formatUrlForLog(targetUrl));
        ee.emit('syncLog', 'Blocked navigation outside Amazon');
      }
    });

    this.modal.webContents.on('will-redirect', (event, url, _isInPlace, isMainFrame) => {
      const redirectUrl = url || event.url;
      const mainFrame = event.isMainFrame ?? isMainFrame;
      if (mainFrame !== false && !isAllowedAmazonNavigationUrl(redirectUrl, this.region)) {
        event.preventDefault();
        console.warn('Kindle: Blocked redirect outside Amazon:', formatUrlForLog(redirectUrl));
        ee.emit('syncLog', 'Blocked redirect outside Amazon');
      }
    });

    if (typeof this.modal.webContents.setWindowOpenHandler === 'function') {
      this.modal.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    }

    AmazonLoginModal.activeModal = this;

    // We can only change title after page is loaded since HTML page has its own title
    this.modal.once('ready-to-show', () => {
      if (!this.modal.isDestroyed()) {
        this.modal.setTitle('Connect your Amazon account to Obsidian');
        this.modal.show();
      }
    });

    // If user is on the read.amazon.com url, we can safely assume they are logged in
    this.modal.webContents.on('did-navigate', (_event, url) => {
      if (isKindleReaderUrl(url, this.region.kindleReaderUrl)) {
        settingsStore.actions.login();
        this.finish(true);
      }
    });

    this.modal.on('closed', () => {
      this.finish(false);
    });

    ee.on('syncCancelRequested', this.handleCancelDuringLogin);
  }

  private handleCancelDuringLogin = (): void => {
    this.finish(false);
  };

  public close(): void {
    this.finish(false);
  }

  private finish(success: boolean): void {
    if (this.settled) {
      return;
    }
    this.settled = true;

    if (this.timeoutId !== undefined) {
      clearTimeout(this.timeoutId);
      this.timeoutId = undefined;
    }

    ee.off('syncCancelRequested', this.handleCancelDuringLogin);

    if (AmazonLoginModal.activeModal === this) {
      AmazonLoginModal.activeModal = null;
    }

    if (!this.modal.isDestroyed()) {
      this.modal.close();
    }

    this.resolvePromise(success);
  }

  async doLogin(): Promise<boolean> {
    if (this.settled) {
      return this.waitForSignIn;
    }

    if (this.timeoutMs > 0) {
      this.timeoutId = setTimeout(() => {
        console.warn('Kindle: Amazon login timed out');
        ee.emit('syncLog', 'Amazon login timed out');
        this.finish(false);
      }, this.timeoutMs);
    }

    try {
      await this.modal.loadURL(this.region.notebookUrl);
    } catch (error) {
      // Swallow error. `loadUrl` is interrupted on successful
      // login as we immediately redirect if user is logged in
    }

    return this.waitForSignIn;
  }
}
