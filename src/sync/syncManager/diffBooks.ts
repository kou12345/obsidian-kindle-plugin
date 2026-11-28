import _ from 'lodash';
import moment from 'moment';

import type { Book } from '~/models';

const isEqual = (book1: Book, book2: Book): boolean => {
  return book1.id === book2.id;
};

const toValidTime = (date: Date | null | undefined): number | undefined => {
  if (!date) {
    return undefined;
  }
  const time = date.getTime();
  return Number.isNaN(time) ? undefined : time;
};

const isSameDate = (date1: Date | undefined, date2: Date | undefined): boolean => {
  return toValidTime(date1) === toValidTime(date2);
};

const updatedSince = (book: Book, lastSyncDate: Date): boolean => {
  if (toValidTime(book.lastAnnotatedDate) !== undefined) {
    return moment(lastSyncDate)
      .startOf('day')
      .subtract(1, 'd')
      .isSameOrBefore(book.lastAnnotatedDate);
  }
  return false;
};

export const diffBooks = (
  remoteBooks: Book[],
  vaultBooks: Book[],
  lastSyncDate: Date
): Book[] => {
  const newBooks = remoteBooks.filter((remote) => !vaultBooks.some((v) => isEqual(v, remote)));

  const diffAnnotatedDates = remoteBooks.filter((remote) =>
    vaultBooks.some(
      (v) => isEqual(v, remote) && !isSameDate(remote.lastAnnotatedDate, v.lastAnnotatedDate)
    )
  );

  const updatedBooks = remoteBooks.filter((remote) =>
    vaultBooks.some((v) => isEqual(v, remote) && updatedSince(remote, lastSyncDate))
  );

  return _.uniqBy([...newBooks, ...diffAnnotatedDates, ...updatedBooks], (book) => book.id);
};
