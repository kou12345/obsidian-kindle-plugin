import type FileManager from '~/fileManager';
import type { Book, Highlight, KindleFile } from '~/models';

import SyncManager from './index';

const mockDiff = jest.fn();
const mockApplyDiffs = jest.fn();

jest.mock('~/scraper', () => ({
  scrapeBookMetadata: jest.fn(),
}));

jest.mock('../diffManager', () => ({
  DiffManager: {
    create: jest.fn(() =>
      Promise.resolve({
        diff: mockDiff,
        applyDiffs: mockApplyDiffs,
      })
    ),
  },
}));

describe('SyncManager.resyncBook', () => {
  const remoteBook: Book = {
    id: '17729',
    title: '宇宙創成（上）',
    author: 'サイモン・シン',
    asin: 'B01N7KP0F5',
    lastAnnotatedDate: new Date(2026, 10, 28),
  };

  const highlights: Highlight[] = [
    {
      id: 'h1',
      text: 'Sample highlight',
    },
  ];

  let readFileMock: jest.Mock;
  let updateFileMock: jest.Mock;
  let fileManager: FileManager;
  let syncManager: SyncManager;

  beforeEach(() => {
    mockDiff.mockReset();
    mockApplyDiffs.mockReset();

    readFileMock = jest.fn(() => Promise.resolve('---\n---\nBody'));
    updateFileMock = jest.fn(() => Promise.resolve());

    fileManager = {
      readFile: readFileMock,
      updateFile: updateFileMock,
      getKindleFiles: jest.fn(() => []),
      getKindleFile: jest.fn(),
      createFile: jest.fn(),
    } as unknown as FileManager;

    syncManager = new SyncManager(fileManager);
  });

  it('heals Invalid date in Vault frontmatter even when diffs are empty and file.book was overwritten with remoteBook', async () => {
    mockDiff.mockReturnValue([]);

    const kindleFile = {
      file: { path: 'kindle/test.md' },
      frontmatter: {
        bookId: '17729',
        title: '宇宙創成（上）',
        author: 'サイモン・シン',
        asin: 'B01N7KP0F5',
        lastAnnotatedDate: 'Invalid date',
      },
      // Matches FileManager.getKindleFile(book) which sets `book: remoteBook`
      book: remoteBook,
    } as unknown as KindleFile;

    await syncManager.resyncBook(kindleFile, remoteBook, highlights);

    expect(mockApplyDiffs).not.toHaveBeenCalled();
    expect(readFileMock).toHaveBeenCalledWith(kindleFile);
    expect(updateFileMock).toHaveBeenCalledWith(kindleFile, remoteBook, '---\n---\nBody', 1);
  });

  it('does not update file when diffs are empty and Vault frontmatter date already matches remoteBook', async () => {
    mockDiff.mockReturnValue([]);

    const kindleFile = {
      file: { path: 'kindle/test.md' },
      frontmatter: {
        bookId: '17729',
        title: '宇宙創成（上）',
        author: 'サイモン・シン',
        asin: 'B01N7KP0F5',
        lastAnnotatedDate: '2026-11-28',
      },
      book: remoteBook,
    } as unknown as KindleFile;

    await syncManager.resyncBook(kindleFile, remoteBook, highlights);

    expect(mockApplyDiffs).not.toHaveBeenCalled();
    expect(updateFileMock).not.toHaveBeenCalled();
  });
});
