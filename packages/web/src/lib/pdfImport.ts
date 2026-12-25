/**
 * Reading a PDF songbook locally in the browser.
 *
 * PDF.js is lazy-loaded so it adds nothing to the initial bundle. Each page's
 * text runs carry exact X/Y positions and font sizes, which lets us reconstruct
 * the horizontal column spacing of chords over lyrics and spot larger song
 * headings across a multi-song book.
 */

import { extractMetadata, parseChordPro, splitChordProSongs } from './chordPro';
import { detectAndConvertPastedSong, titleFromFileName } from './importFormats';
import { parseChordName } from './voicings';

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
}

export interface PdfLine {
  text: string;
  y: number;
  x: number;
  fontSize: number;
}

export interface PdfPage {
  pageNumber: number;
  width: number;
  height: number;
  lines: PdfLine[];
  rawTextLength: number;
}

export type PdfSplitMode = 'auto' | 'per-page' | 'single';

export interface ExtractedPdfSong {
  id: string;
  title: string;
  artist: string;
  key?: string;
  chordPro: string;
  startPage: number;
  endPage: number;
  chordCount: number;
}

export interface PdfSongbookResult {
  fileName: string;
  totalPages: number;
  pagesWithText: number;
  isScanned: boolean;
  pages: PdfPage[];
}

export interface PdfReadProgress {
  currentPage: number;
  totalPages: number;
}

const PAGE_NUMBER_LINE = /^(?:page\s*)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i;

const SECTION_HEADER_LINE =
  /^\[?(?:verse|chorus|bridge|intro|outro|interlude|tag|pre-?chorus)\s*\d*\]?:?$/i;

const METADATA_HEADER_LINE = /^(?:title|artist|by|key|capo|tempo|bpm)\s*:/i;

const medianOf = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
};

const isChordLineText = (trimmed: string): boolean => {
  if (!trimmed) return false;
  const tokens = trimmed
    .split(/[\s|]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length === 0) return false;
  return tokens.every((token) => parseChordName(token) !== null);
};

/**
 * Rebuild visual lines from PDF.js text items, keeping the horizontal spacing
 * between chords and the words beneath them.
 */
export const reconstructPageLines = (items: PdfTextItem[]): PdfLine[] => {
  const usable = items.filter((item) => item.str.trim().length > 0);
  if (usable.length === 0) return [];

  // Sort top-to-bottom (PDF y increases upward), then left-to-right.
  const sorted = [...usable].sort((a, b) => {
    const dy = b.y - a.y;
    if (Math.abs(dy) > 1.5) return dy;
    return a.x - b.x;
  });

  // Group runs that sit on the same baseline into visual rows.
  const rows: { y: number; fontSize: number; items: PdfTextItem[] }[] = [];
  for (const item of sorted) {
    const fontSize = Math.max(1, item.fontSize);
    const matchingRow = rows.find(
      (row) => Math.abs(item.y - row.y) <= Math.max(2.5, Math.min(fontSize, row.fontSize) * 0.45)
    );
    if (matchingRow) {
      matchingRow.items.push(item);
      matchingRow.fontSize = Math.max(matchingRow.fontSize, fontSize);
    } else {
      rows.push({ y: item.y, fontSize, items: [item] });
    }
  }

  rows.sort((a, b) => b.y - a.y);
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
  }

  // Use a single page-wide character width and left margin so chords on one
  // row land directly over the matching column on the lyric row below.
  const charWidths: number[] = [];
  for (const item of usable) {
    const len = item.str.length;
    if (len >= 2 && item.width > 0) {
      charWidths.push(item.width / len);
    }
  }
  const medianFontSize = medianOf(usable.map((item) => Math.max(1, item.fontSize))) || 11;
  const charWidth = Math.max(2, medianOf(charWidths) || medianFontSize * 0.52);
  const minX = Math.min(...rows.map((row) => row.items[0].x));

  const lines: PdfLine[] = rows.map((row) => {
    let text = '';
    let prevEndX: number | null = null;

    for (const item of row.items) {
      const targetCol = Math.max(0, Math.round((item.x - minX) / charWidth));
      if (targetCol > text.length) {
        text += ' '.repeat(targetCol - text.length);
      } else if (
        prevEndX !== null &&
        text.length > 0 &&
        !/\s$/.test(text) &&
        !/^\s/.test(item.str) &&
        item.x - prevEndX > charWidth * 0.25
      ) {
        text += ' ';
      }
      text += item.str;
      prevEndX = item.x + Math.max(item.width, item.str.length * charWidth * 0.5);
    }

    // Representative font size for the line (weighted toward longer runs).
    const longest = row.items.reduce(
      (best, item) => (item.str.trim().length > best.str.trim().length ? item : best),
      row.items[0]
    );

    return {
      text: text.replace(/\s+$/, ''),
      y: row.y,
      x: row.items[0].x,
      fontSize: Math.max(1, longest.fontSize),
    };
  });

  // Drop isolated page numbers at the very top or bottom edge of the page.
  while (lines.length > 0 && PAGE_NUMBER_LINE.test(lines[0].text.trim())) {
    lines.shift();
  }
  while (lines.length > 0 && PAGE_NUMBER_LINE.test(lines[lines.length - 1].text.trim())) {
    lines.pop();
  }

  return lines;
};

/** Whether a line stands out as a song title heading by its font size. */
const isHeadingLine = (line: PdfLine, bodyFontSize: number): boolean => {
  if (bodyFontSize <= 0) return false;
  if (line.fontSize < bodyFontSize * 1.22) return false;

  const trimmed = line.text.trim();
  if (trimmed.length < 2 || trimmed.length > 90) return false;
  if (PAGE_NUMBER_LINE.test(trimmed)) return false;
  if (SECTION_HEADER_LINE.test(trimmed)) return false;
  if (METADATA_HEADER_LINE.test(trimmed)) return false;
  if (isChordLineText(trimmed)) return false;

  return true;
};

/** Whether the start of a page looks like a new song even in a uniform font. */
const pageStartsLikeNewSong = (page: PdfPage): boolean => {
  if (page.lines.length < 2) return false;
  const first = page.lines[0].text.trim();
  const second = page.lines[1].text.trim();
  if (!first || isChordLineText(first) || SECTION_HEADER_LINE.test(first)) return false;

  if (/^title\s*:/i.test(first) || /^\{title:/i.test(first)) return true;
  if (METADATA_HEADER_LINE.test(second)) return true;
  if (/^(.+?)\s+[-–—]\s+(.+)$/.test(first) && !isChordLineText(first)) return true;

  // Noticeable vertical gap after the first line (e.g. a centered title above the body).
  const gap = page.lines[0].y - page.lines[1].y;
  if (gap > page.lines[0].fontSize * 2.1 && first.length <= 70) return true;

  return false;
};

/** Count parsed chords in a ChordPro song string. */
const countChordsInChordPro = (chordPro: string): number =>
  parseChordPro(chordPro).reduce(
    (sum, line) => sum + line.items.filter((item) => Boolean(item.chord)).length,
    0
  );

/** Turn a sequence of PDF lines into a clean ChordPro song record. */
const buildExtractedSong = (
  lines: PdfLine[],
  startPage: number,
  endPage: number,
  bodyFontSize: number,
  fallbackTitle: string,
  index: number
): ExtractedPdfSong => {
  const preparedLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const current = lines[i];
    const next = i + 1 < lines.length ? lines[i + 1] : undefined;

    // Preserve paragraph breaks when PDF lines have a larger vertical gap.
    if (i > 0) {
      const previous = lines[i - 1];
      const gap = previous.y - current.y;
      const lineStep = Math.max(previous.fontSize, current.fontSize, 10);
      if (gap > lineStep * 1.9 && preparedLines[preparedLines.length - 1] !== '') {
        preparedLines.push('');
      }
    }

    preparedLines.push(current.text);

    // If the first line is a title heading followed directly by chords or words,
    // separate it with a blank line so the converter recognizes it as {title:}.
    if (
      i === 0 &&
      isHeadingLine(current, bodyFontSize) &&
      next &&
      !METADATA_HEADER_LINE.test(next.text.trim()) &&
      !SECTION_HEADER_LINE.test(next.text.trim())
    ) {
      preparedLines.push('');
    }
  }

  const rawText = preparedLines.join('\n').trim();
  const converted = detectAndConvertPastedSong(rawText, fallbackTitle).content;
  const withTitle = /\{title:/i.test(converted)
    ? converted
    : `{title: ${fallbackTitle}}\n${converted}`;

  const metadata = extractMetadata(withTitle);
  const chordCount = countChordsInChordPro(withTitle);

  return {
    id: `pdf-song-${startPage}-${endPage}-${index}`,
    title: metadata.title || fallbackTitle,
    artist: metadata.artist || 'Unknown Artist',
    key: metadata.key,
    chordPro: withTitle,
    startPage,
    endPage,
    chordCount,
  };
};

interface SongChunk {
  lines: PdfLine[];
  startPage: number;
  endPage: number;
}

/**
 * Split extracted PDF pages into one or more ChordPro songs.
 */
export const extractSongsFromPdfPages = (
  pages: PdfPage[],
  fileName: string,
  mode: PdfSplitMode = 'auto'
): ExtractedPdfSong[] => {
  const nonEmptyPages = pages.filter((page) => page.lines.length > 0);
  if (nonEmptyPages.length === 0) return [];

  const baseTitle = titleFromFileName(fileName) || 'Untitled Song';
  const allFontSizes = nonEmptyPages.flatMap((page) => page.lines.map((line) => line.fontSize));
  const bodyFontSize = medianOf(allFontSizes) || 11;

  if (mode === 'per-page') {
    return nonEmptyPages.map((page, index) =>
      buildExtractedSong(
        page.lines,
        page.pageNumber,
        page.pageNumber,
        bodyFontSize,
        nonEmptyPages.length === 1 ? baseTitle : `${baseTitle} (Page ${page.pageNumber})`,
        index
      )
    );
  }

  if (mode === 'single') {
    const allLines = nonEmptyPages.flatMap((page) => page.lines);
    const combinedText = allLines.map((line) => line.text).join('\n');
    if (/\{title:/i.test(combinedText)) {
      const parts = splitChordProSongs(combinedText);
      if (parts.length > 1) {
        return parts.map((part, index) => {
          const metadata = extractMetadata(part);
          return {
            id: `pdf-song-single-${index}`,
            title: metadata.title || `${baseTitle} ${index + 1}`,
            artist: metadata.artist || 'Unknown Artist',
            key: metadata.key,
            chordPro: part,
            startPage: nonEmptyPages[0].pageNumber,
            endPage: nonEmptyPages[nonEmptyPages.length - 1].pageNumber,
            chordCount: countChordsInChordPro(part),
          };
        });
      }
    }

    return [
      buildExtractedSong(
        allLines,
        nonEmptyPages[0].pageNumber,
        nonEmptyPages[nonEmptyPages.length - 1].pageNumber,
        bodyFontSize,
        baseTitle,
        0
      ),
    ];
  }

  // Auto mode:
  // 1. If the PDF already contains explicit ChordPro {title:} directives, split on them.
  const combinedRaw = nonEmptyPages
    .map((page) => page.lines.map((line) => line.text).join('\n'))
    .join('\n\n');
  if (/\{title:/i.test(combinedRaw)) {
    const parts = splitChordProSongs(combinedRaw);
    if (parts.length > 1) {
      return parts.map((part, index) => {
        const metadata = extractMetadata(part);
        return {
          id: `pdf-song-chordpro-${index}`,
          title: metadata.title || `${baseTitle} ${index + 1}`,
          artist: metadata.artist || 'Unknown Artist',
          key: metadata.key,
          chordPro: part,
          startPage: nonEmptyPages[0].pageNumber,
          endPage: nonEmptyPages[nonEmptyPages.length - 1].pageNumber,
          chordCount: countChordsInChordPro(part),
        };
      });
    }
  }

  // 2. Look for larger-font song title headings across the book.
  const chunks: SongChunk[] = [];
  let current: SongChunk | null = null;
  let currentHasBody = false;

  for (const page of nonEmptyPages) {
    for (const line of page.lines) {
      const heading = isHeadingLine(line, bodyFontSize);

      if (heading && (!current || currentHasBody)) {
        if (current) chunks.push(current);
        current = {
          lines: [line],
          startPage: page.pageNumber,
          endPage: page.pageNumber,
        };
        currentHasBody = false;
      } else {
        if (!current) {
          current = {
            lines: [],
            startPage: page.pageNumber,
            endPage: page.pageNumber,
          };
        }
        current.lines.push(line);
        current.endPage = page.pageNumber;
        if (!heading && line.text.trim()) {
          currentHasBody = true;
        }
      }
    }
  }

  if (current && current.lines.length > 0) {
    chunks.push(current);
  }

  // 3. If no font-size headings split a multi-page PDF, check whether pages
  //    individually start with uniform-font song titles.
  if (chunks.length <= 1 && nonEmptyPages.length > 1) {
    const newSongPages = nonEmptyPages.filter(pageStartsLikeNewSong);
    if (newSongPages.length >= 2) {
      const pageChunks: SongChunk[] = [];
      let pageChunk: SongChunk | null = null;
      for (const page of nonEmptyPages) {
        if (!pageChunk || pageStartsLikeNewSong(page)) {
          if (pageChunk) pageChunks.push(pageChunk);
          pageChunk = {
            lines: [...page.lines],
            startPage: page.pageNumber,
            endPage: page.pageNumber,
          };
        } else {
          pageChunk.lines.push(...page.lines);
          pageChunk.endPage = page.pageNumber;
        }
      }
      if (pageChunk) pageChunks.push(pageChunk);
      return pageChunks.map((chunk, index) =>
        buildExtractedSong(
          chunk.lines,
          chunk.startPage,
          chunk.endPage,
          bodyFontSize,
          pageChunks.length === 1 ? baseTitle : `${baseTitle} (Page ${chunk.startPage})`,
          index
        )
      );
    }
  }

  return chunks.map((chunk, index) =>
    buildExtractedSong(
      chunk.lines,
      chunk.startPage,
      chunk.endPage,
      bodyFontSize,
      chunks.length === 1 ? baseTitle : `${baseTitle} (Page ${chunk.startPage})`,
      index
    )
  );
};

let pdfjsConfigured = false;

const loadPdfJs = async () => {
  const [pdfjs, workerUrlModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  if (!pdfjsConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrlModule.default;
    pdfjsConfigured = true;
  }
  return pdfjs;
};

/**
 * Read a PDF File locally in the browser and extract every page's visual lines.
 */
export const readPdfSongbook = async (
  file: File,
  onProgress?: (progress: PdfReadProgress) => void
): Promise<PdfSongbookResult> => {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  const pdf = await loadingTask.promise;

  try {
    const totalPages = pdf.numPages;
    const pages: PdfPage[] = [];
    let pagesWithText = 0;

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
      onProgress?.({ currentPage: pageNumber, totalPages });
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();

      const items: PdfTextItem[] = [];
      for (const rawItem of textContent.items) {
        if (!('str' in rawItem) || typeof rawItem.str !== 'string') continue;
        const transform = rawItem.transform;
        const fontSize = Math.hypot(transform[0], transform[1]) || Math.abs(transform[3]) || 11;
        items.push({
          str: rawItem.str,
          x: transform[4],
          y: transform[5],
          width: rawItem.width,
          fontSize,
        });
      }

      const lines = reconstructPageLines(items);
      const rawTextLength = lines.reduce((sum, line) => sum + line.text.trim().length, 0);
      if (rawTextLength >= 15) {
        pagesWithText += 1;
      }

      pages.push({
        pageNumber,
        width: viewport.width,
        height: viewport.height,
        lines,
        rawTextLength,
      });
    }

    const totalChars = pages.reduce((sum, page) => sum + page.rawTextLength, 0);
    const isScanned = totalPages > 0 && (pagesWithText === 0 || totalChars / totalPages < 15);

    return {
      fileName: file.name,
      totalPages,
      pagesWithText,
      isScanned,
      pages,
    };
  } finally {
    await pdf.destroy();
  }
};
