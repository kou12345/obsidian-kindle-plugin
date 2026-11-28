import { AmazonRegions } from '~/amazonRegion';

import {
  buildAmazonBookUrl,
  buildHighlightsUrl,
  formatUrlForLog,
  isAllowedAmazonNavigationUrl,
  isKindleReaderUrl,
  sanitizeAsin,
} from './amazonUrl';

describe('amazonUrl', () => {
  const japanRegion = AmazonRegions.japan;

  describe('isAllowedAmazonNavigationUrl', () => {
    it('allows HTTPS URLs on configured region, reader, and amazon.com domains', () => {
      expect(isAllowedAmazonNavigationUrl('https://read.amazon.co.jp/notebook', japanRegion)).toBe(
        true
      );
      expect(isAllowedAmazonNavigationUrl('https://www.amazon.co.jp/ap/signin', japanRegion)).toBe(
        true
      );
      expect(
        isAllowedAmazonNavigationUrl('https://na.account.amazon.com/ap/signin', japanRegion)
      ).toBe(true);
    });

    it('blocks non-HTTPS, external, and suffix-spoofed URLs', () => {
      expect(isAllowedAmazonNavigationUrl('http://www.amazon.co.jp/ap/signin', japanRegion)).toBe(
        false
      );
      expect(isAllowedAmazonNavigationUrl('file:///etc/passwd', japanRegion)).toBe(false);
      expect(isAllowedAmazonNavigationUrl('javascript:alert(1)', japanRegion)).toBe(false);
      expect(isAllowedAmazonNavigationUrl('https://evil.example.com/ap/signin', japanRegion)).toBe(
        false
      );
      expect(
        isAllowedAmazonNavigationUrl('https://amazon.co.jp.evil.com/ap/signin', japanRegion)
      ).toBe(false);
    });
  });

  describe('isKindleReaderUrl', () => {
    it('allows exact HTTPS origin match', () => {
      expect(
        isKindleReaderUrl('https://read.amazon.co.jp/notebook', japanRegion.kindleReaderUrl)
      ).toBe(true);
    });

    it('blocks prefix spoofing and insecure HTTP scheme', () => {
      expect(
        isKindleReaderUrl(
          'https://read.amazon.co.jp.evil.com/notebook',
          japanRegion.kindleReaderUrl
        )
      ).toBe(false);
      expect(
        isKindleReaderUrl('http://read.amazon.co.jp/notebook', japanRegion.kindleReaderUrl)
      ).toBe(false);
    });
  });

  describe('sanitizeAsin and URL builders', () => {
    it('accepts valid ASINs and personal doc identifiers', () => {
      expect(sanitizeAsin(' B08XYZ1234 ')).toBe('B08XYZ1234');
      expect(sanitizeAsin('DOC_ID-123')).toBe('DOC_ID-123');
      expect(buildAmazonBookUrl(japanRegion, 'B08XYZ1234')).toBe(
        'https://amazon.co.jp/dp/B08XYZ1234'
      );
    });

    it('rejects path traversal and query injection in ASIN', () => {
      expect(() => sanitizeAsin('../../ap/logout')).toThrow(
        'Invalid Amazon book identifier (ASIN)'
      );
      expect(() => sanitizeAsin('B08?foo=bar')).toThrow('Invalid Amazon book identifier (ASIN)');
      expect(() => sanitizeAsin('')).toThrow('Invalid Amazon book identifier (ASIN)');
      expect(() => sanitizeAsin(undefined)).toThrow('Invalid Amazon book identifier (ASIN)');
    });

    it('encodes pagination parameters with URLSearchParams', () => {
      const url = buildHighlightsUrl(japanRegion, 'B08XYZ1234', {
        contentLimitState: 'limit&extra=1',
        token: 'tok+en=2',
      });
      const parsed = new URL(url);
      expect(parsed.origin).toBe('https://read.amazon.co.jp');
      expect(parsed.pathname).toBe('/notebook');
      expect(parsed.searchParams.get('asin')).toBe('B08XYZ1234');
      expect(parsed.searchParams.get('contentLimitState')).toBe('limit&extra=1');
      expect(parsed.searchParams.get('token')).toBe('tok+en=2');
    });
  });

  describe('formatUrlForLog', () => {
    it('strips query parameters and fragments', () => {
      expect(
        formatUrlForLog('https://www.amazon.co.jp/ap/signin?openid.ns=secret&token=abc#frag')
      ).toBe('https://www.amazon.co.jp/ap/signin');
      expect(formatUrlForLog('not-a-url')).toBe('[invalid-url]');
    });
  });
});
