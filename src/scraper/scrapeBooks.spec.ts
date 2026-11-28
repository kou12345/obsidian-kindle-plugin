import cheerio from 'cheerio';

import { parseAuthor, parseBooks, parseToDateString } from './scrapeBooks';

jest.mock('electron', () => ({
  BrowserWindow: {},
  remote: {},
}));

jest.mock('~/amazonRegion', () => ({
  currentAmazonRegion: jest.fn(() => ({
    name: 'Japan',
    hostname: 'amazon.co.jp',
    kindleReaderUrl: 'https://read.amazon.co.jp',
    notebookUrl: 'https://read.amazon.co.jp/notebook',
  })),
}));

jest.mock('~/store', () => ({
  settingsStore: {
    subscribe: jest.fn((run: (value: { amazonRegion: string }) => void) => {
      run({ amazonRegion: 'japan' });
      return () => undefined;
    }),
  },
}));

describe('parseToDateString', () => {
  it('Parses English last annotated date', () => {
    const lastAnnotatedDate = parseToDateString('Monday November 15, 2021', 'global');
    expect(lastAnnotatedDate).toEqual(new Date(2021, 10, 15));
  });

  it('Parses Japanese last annotated date', () => {
    const lastAnnotatedDate = parseToDateString('2021年11月15日 月曜日', 'japan');
    expect(lastAnnotatedDate).toEqual(new Date(2021, 10, 15));
  });

  it('Parses Japanese date variants without spaces or with English fallback', () => {
    expect(parseToDateString('2026年11月28日土曜日', 'japan')).toEqual(new Date(2026, 10, 28));
    expect(parseToDateString('2026年11月28日', 'japan')).toEqual(new Date(2026, 10, 28));
    expect(parseToDateString('2026年11月28日　土曜日', 'japan')).toEqual(new Date(2026, 10, 28));
    expect(parseToDateString('土曜日 2026年11月28日', 'japan')).toEqual(new Date(2026, 10, 28));
    expect(parseToDateString('Saturday November 28, 2026', 'japan')).toEqual(
      new Date(2026, 10, 28)
    );
    expect(parseToDateString('', 'japan')).toBeNull();
    expect(parseToDateString('invalid', 'japan')).toBeNull();
  });

  it('Parses French last annotated date', () => {
    const lastAnnotatedDate = parseToDateString('mardi août 30, 2022', 'france');
    expect(lastAnnotatedDate).toEqual(new Date(2022, 7, 30));
  });
});

describe('parseAuthor', () => {
  it('Parses scraped author (English)', () => {
    const scrapedAuthor = parseAuthor('By: John Doe');
    expect(scrapedAuthor).toEqual('John Doe');
  });

  it('Parses scraped author (French)', () => {
    const scrapedAuthor = parseAuthor('Par: John Doe');
    expect(scrapedAuthor).toEqual('John Doe');
  });

  it('Parses scraped author without a prefix (theoretical only)', () => {
    const scrapedAuthor = parseAuthor('John Doe');
    expect(scrapedAuthor).toEqual('John Doe');
  });
});

describe('parseBooks', () => {
  it('deduplicates book entries with the same ASIN id', () => {
    const html = `
      <div id="B08XYZ1234" class="kp-notebook-library-each-book">
        <h2 class="kp-notebook-searchable">Test Book</h2>
        <p class="kp-notebook-searchable">著者: テスト著者</p>
        <input id="kp-notebook-annotated-date-B08XYZ1234" value="2026年11月28日 土曜日" />
        <img class="kp-notebook-cover-image" src="https://example.com/cover._SY160_.jpg" />
      </div>
      <div id="B08XYZ1234" class="kp-notebook-library-each-book">
        <h2 class="kp-notebook-searchable">Test Book</h2>
        <p class="kp-notebook-searchable">著者: テスト著者</p>
        <input id="kp-notebook-annotated-date-B08XYZ1234" value="2026年11月28日 土曜日" />
        <img class="kp-notebook-cover-image" src="https://example.com/cover._SY160_.jpg" />
      </div>
    `;
    const books = parseBooks(cheerio.load(html));
    expect(books).toHaveLength(1);
    expect(books[0].asin).toBe('B08XYZ1234');
    expect(books[0].url).toBe('https://amazon.co.jp/dp/B08XYZ1234');
  });
});
