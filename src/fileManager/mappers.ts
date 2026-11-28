import moment from 'moment';
import path from 'path';
import { get } from 'svelte/store';

import type { Book, BookMetadata, KindleFrontmatter } from '~/models';
import { getRenderers } from '~/rendering';
import { settingsStore } from '~/store';

/**
 * Returns a file path for a given book relative to the current Obsidian
 * vault directory.
 */
export const bookFilePath = (book: Book, metadata: BookMetadata): string => {
  const fileName = getRenderers().fileNameRenderer.render(book, metadata);
  return path.join(get(settingsStore).highlightsFolder, fileName);
};

export const bookToFrontMatter = (book: Book, highlightsCount: number): KindleFrontmatter => {
  const lastAnnotatedMoment = book.lastAnnotatedDate ? moment(book.lastAnnotatedDate) : null;

  return {
    bookId: book.id,
    title: book.title,
    author: book.author,
    asin: book.asin,
    lastAnnotatedDate: lastAnnotatedMoment?.isValid()
      ? lastAnnotatedMoment.format('YYYY-MM-DD')
      : null,
    bookImageUrl: book.imageUrl,
    highlightsCount,
  };
};

const parseFrontmatterDate = (raw: string | undefined): Date | null => {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.toLowerCase() === 'invalid date') {
    return null;
  }

  const formats = ['YYYY-MM-DD', 'MMM DD, YYYY'];
  const strictParsed = moment(trimmed, formats, true);
  if (strictParsed.isValid()) {
    return strictParsed.toDate();
  }

  const looseParsed = moment(trimmed, formats);
  return looseParsed.isValid() ? looseParsed.toDate() : null;
};

export const frontMatterToBook = (frontmatter: KindleFrontmatter): Book => {
  return {
    id: frontmatter.bookId,
    title: frontmatter.title,
    author: frontmatter.author,
    asin: frontmatter.asin,
    lastAnnotatedDate: parseFrontmatterDate(frontmatter.lastAnnotatedDate),
    imageUrl: frontmatter.bookImageUrl,
  };
};
