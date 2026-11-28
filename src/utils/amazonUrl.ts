import type { AmazonAccount } from '~/models';

const ASIN_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Check whether a URL is an HTTPS navigation target within the configured
 * Amazon region or shared Amazon auth/storefront domains.
 */
export const isAllowedAmazonNavigationUrl = (rawUrl: string, region: AmazonAccount): boolean => {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();
  const allowedRoots = new Set<string>([region.hostname.toLowerCase(), 'amazon.com']);

  try {
    allowedRoots.add(new URL(region.kindleReaderUrl).hostname.toLowerCase());
  } catch {
    // Ignore malformed region config
  }

  for (const root of allowedRoots) {
    if (hostname === root || hostname.endsWith(`.${root}`)) {
      return true;
    }
  }

  return false;
};

/**
 * Strictly verify that a URL matches the HTTPS origin of the region's Kindle Reader.
 */
export const isKindleReaderUrl = (rawUrl: string, kindleReaderUrl: string): boolean => {
  try {
    const target = new URL(rawUrl);
    const expected = new URL(kindleReaderUrl);
    return target.protocol === 'https:' && target.origin === expected.origin;
  } catch {
    return false;
  }
};

/**
 * Validate an Amazon ASIN or Kindle personal document identifier before interpolating into URLs.
 */
export const sanitizeAsin = (asin: string | undefined): string => {
  const trimmed = asin?.trim() ?? '';
  if (!ASIN_PATTERN.test(trimmed)) {
    throw new Error('Invalid Amazon book identifier (ASIN)');
  }
  return trimmed;
};

/**
 * Build a validated HTTPS Amazon product URL for a book.
 */
export const buildAmazonBookUrl = (region: AmazonAccount, asin: string | undefined): string => {
  const safeAsin = sanitizeAsin(asin);
  return new URL(`/dp/${encodeURIComponent(safeAsin)}`, `https://${region.hostname}`).toString();
};

/**
 * Build a validated HTTPS Kindle notebook highlights URL with encoded pagination parameters.
 */
export const buildHighlightsUrl = (
  region: AmazonAccount,
  asin: string | undefined,
  state?: { contentLimitState?: string; token?: string }
): string => {
  const safeAsin = sanitizeAsin(asin);
  const url = new URL(region.notebookUrl);
  url.searchParams.set('asin', safeAsin);
  url.searchParams.set('contentLimitState', state?.contentLimitState ?? '');
  url.searchParams.set('token', state?.token ?? '');
  return url.toString();
};

/**
 * Strip query parameters and fragments from a URL before logging.
 */
export const formatUrlForLog = (rawUrl: string): string => {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '[invalid-url]';
  }
};
