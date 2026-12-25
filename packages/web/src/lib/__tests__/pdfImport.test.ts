import { describe, it, expect } from 'vitest';
import {
  extractSongsFromPdfPages,
  reconstructPageLines,
  type PdfPage,
  type PdfTextItem,
} from '../pdfImport';

describe('reconstructing lines from PDF coordinates', () => {
  it('aligns chords over the matching lyric words using X/Y positions', () => {
    // 6pt per character starting at x=50:
    // "Amazing grace how sweet" -> "Amazing" at x=50 (col 0), "how" at x=134 (col 14)
    const items: PdfTextItem[] = [
      { str: 'G', x: 50, y: 700, width: 6, fontSize: 11 },
      { str: 'C', x: 134, y: 700, width: 6, fontSize: 11 },
      { str: 'Amazing grace how sweet', x: 50, y: 685, width: 138, fontSize: 11 },
    ];

    const lines = reconstructPageLines(items);
    expect(lines).toHaveLength(2);
    expect(lines[0].text.indexOf('G')).toBe(0);
    expect(lines[0].text.indexOf('C')).toBe(14);
    expect(lines[1].text.indexOf('how')).toBe(14);
  });

  it('drops isolated page numbers at the top and bottom edges', () => {
    const items: PdfTextItem[] = [
      { str: 'Page 1', x: 280, y: 760, width: 32, fontSize: 9 },
      { str: 'Amazing Grace', x: 50, y: 720, width: 100, fontSize: 18 },
      { str: 'How sweet the sound', x: 50, y: 695, width: 114, fontSize: 11 },
      { str: '1', x: 290, y: 30, width: 6, fontSize: 9 },
    ];

    const lines = reconstructPageLines(items);
    expect(lines.map((line) => line.text.trim())).toEqual(['Amazing Grace', 'How sweet the sound']);
  });
});

describe('extracting songs from PDF songbook pages', () => {
  const sampleBookPages: PdfPage[] = [
    {
      pageNumber: 1,
      width: 612,
      height: 792,
      rawTextLength: 90,
      lines: [
        { text: 'Amazing Grace - Traditional', y: 730, x: 50, fontSize: 18 },
        { text: 'Key: G', y: 705, x: 50, fontSize: 11 },
        { text: 'G             C', y: 675, x: 50, fontSize: 11 },
        { text: 'Amazing grace how sweet', y: 660, x: 50, fontSize: 11 },
      ],
    },
    {
      pageNumber: 2,
      width: 612,
      height: 792,
      rawTextLength: 60,
      lines: [
        { text: '[Verse 2]', y: 730, x: 50, fontSize: 11 },
        { text: 'G              D', y: 705, x: 50, fontSize: 11 },
        { text: 'Twas grace that taught', y: 690, x: 50, fontSize: 11 },
      ],
    },
    {
      pageNumber: 3,
      width: 612,
      height: 792,
      rawTextLength: 95,
      lines: [
        { text: 'House of the Rising Sun', y: 730, x: 50, fontSize: 18 },
        { text: 'Am      C        D', y: 695, x: 50, fontSize: 11 },
        { text: 'There is a house in New Orleans', y: 680, x: 50, fontSize: 11 },
      ],
    },
  ];

  it('splits multi-song books by heading size and keeps multi-page songs together', () => {
    const songs = extractSongsFromPdfPages(sampleBookPages, 'Folk_Book.pdf', 'auto');

    expect(songs).toHaveLength(2);
    expect(songs[0].title).toBe('Amazing Grace');
    expect(songs[0].artist).toBe('Traditional');
    expect(songs[0].key).toBe('G');
    expect(songs[0].startPage).toBe(1);
    expect(songs[0].endPage).toBe(2);
    expect(songs[0].chordPro).toContain('[G]Amazing');
    expect(songs[0].chordPro).toContain('[C]how');
    expect(songs[0].chordPro).toContain('{start_of_verse2}');
    expect(songs[0].chordCount).toBe(4);

    expect(songs[1].title).toBe('House of the Rising Sun');
    expect(songs[1].startPage).toBe(3);
    expect(songs[1].endPage).toBe(3);
    expect(songs[1].chordPro).toContain('[Am]There');
    expect(songs[1].chordCount).toBe(3);
  });

  it('splits one song per page when requested', () => {
    const songs = extractSongsFromPdfPages(sampleBookPages, 'Folk_Book.pdf', 'per-page');

    expect(songs).toHaveLength(3);
    expect(songs.map((song) => song.startPage)).toEqual([1, 2, 3]);
    expect(songs.map((song) => song.endPage)).toEqual([1, 2, 3]);
  });

  it('combines all pages into one song in single mode', () => {
    const songs = extractSongsFromPdfPages(sampleBookPages, 'Folk_Book.pdf', 'single');

    expect(songs).toHaveLength(1);
    expect(songs[0].startPage).toBe(1);
    expect(songs[0].endPage).toBe(3);
    expect(songs[0].chordCount).toBe(7);
  });
});
