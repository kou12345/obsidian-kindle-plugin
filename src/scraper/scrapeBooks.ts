import type { Root } from 'cheerio';
import moment from 'moment';
import { get } from 'svelte/store';

import { currentAmazonRegion } from '~/amazonRegion';
import { ee } from '~/eventEmitter';
import type { AmazonAccountRegion, Book } from '~/models';
import { settingsStore } from '~/store';
import { hash } from '~/utils';

import { loadRemoteDom } from './loadRemoteDom';

/**
 * Amazon dates in the Kindle notebook looks like "Sunday October 24, 2021"
 * This method will parse this string and return a valid Date object
 */
export const parseToDateString = (kindleDate: string, region: AmazonAccountRegion): Date | null => {
  const trimmed = kindleDate?.trim();
  if (!trimmed) {
    return null;
  }

  switch (region) {
    case 'japan': {
      const jpMatch = /(\d{4})\s*[年/\-.]\s*(\d{1,2})\s*[月/\-.]\s*(\d{1,2})/.exec(trimmed);
      if (jpMatch) {
        const parsed = new Date(
          Number(jpMatch[1]),
          Number(jpMatch[2]) - 1,
          Number(jpMatch[3])
        );
        return Number.isNaN(parsed.getTime()) ? null : parsed;
      }

      const spaceIndex = trimmed.indexOf(' ');
      const candidates = spaceIndex >= 0 ? [trimmed.substring(spaceIndex + 1), trimmed] : [trimmed];
      for (const candidate of candidates) {
        const parsed = moment(
          candidate,
          ['MMMM D, YYYY', 'MMM DD, YYYY', 'YYYY-MM-DD'],
          'en'
        );
        if (parsed.isValid()) {
          return parsed.toDate();
        }
      }
      return null;
    }
    case 'france': {
      const parsed = moment(trimmed, 'MMMM D, YYYY', 'fr');
      return parsed.isValid() ? parsed.toDate() : null;
    }
    default: {
      const amazonDateString = trimmed.substr(trimmed.indexOf(' ') + 1);
      const parsed = moment(amazonDateString, 'MMM DD, YYYY');
      return parsed.isValid() ? parsed.toDate() : null;
    }
  }
};

export const parseAuthor = (scrapedAuthor: string): string => {
  return scrapedAuthor.replace(/.*: /, '')?.trim();
};

export const parseImageUrl = (scrapedImageUrl: string): string => {
  return scrapedImageUrl.replace(/\._SY\d+\./, '._SX1024.')?.trim();
};

export const parseBooks = ($: Root): Book[] => {
  const region = currentAmazonRegion();
  const domainURL = `https://${region.hostname}`;
  const booksEl = $('.kp-notebook-library-each-book').toArray();
  const seenKeys = new Set<string>();
  const books: Book[] = [];

  for (const bookEl of booksEl) {
    const title = $('h2.kp-notebook-searchable', bookEl).text()?.trim();
    const asin = $(bookEl).attr('id')?.trim();
    const id = hash(title);
    const dedupeKey = asin || id;

    if (seenKeys.has(dedupeKey)) {
      continue;
    }
    seenKeys.add(dedupeKey);

    const scrapedLastAnnotatedDate = $('[id^="kp-notebook-annotated-date"]', bookEl).val();
    const scrapedAuthor = $('p.kp-notebook-searchable', bookEl).text();
    const scrapedImageUrl = $('.kp-notebook-cover-image', bookEl).attr('src');

    books.push({
      id,
      asin,
      title,
      author: parseAuthor(scrapedAuthor),
      url: asin ? `${domainURL}/dp/${encodeURIComponent(asin)}` : domainURL,
      imageUrl: parseImageUrl(scrapedImageUrl),
      lastAnnotatedDate: parseToDateString(
        scrapedLastAnnotatedDate,
        get(settingsStore).amazonRegion
      ),
    });
  }

  return books;
};

const scrapeBooks = async (): Promise<Book[]> => {
  const region = currentAmazonRegion();
  ee.emit('syncLog', `Loading Kindle notebook from ${region.hostname}…`);
  const { dom } = await loadRemoteDom(region.notebookUrl, 30000, { mode: 'kindle-library' });
  const books = parseBooks(dom);

  ee.emit('syncLog', `Found ${books.length} book${books.length === 1 ? '' : 's'} in Kindle notebook`);

  return books;
};

export default scrapeBooks;
