/**
 * The formats a song can come in.
 *
 * ChordPro is what the app reads. Everything else is turned into ChordPro
 * first, so that there is only one format to read, one parser, and one set of
 * rules.
 */

import { convertOnSongToChordPro } from '@chorde/shared';
import { parseChordName } from './voicings';

/** The files the app can read. */
export const SUPPORTED_EXTENSIONS = [
  '.txt',
  '.cho',
  '.pro',
  '.chordpro',
  '.chopro',
  '.onsong',
  '.onsongpro',
  '.crd',
  '.pdf',
] as const;

/** Whether a file name is one the app can read. */
export const isSupportedFileName = (name: string): boolean => {
  const lower = name.toLowerCase();
  return SUPPORTED_EXTENSIONS.some((extension) => lower.endsWith(extension));
};

/** The name of a file without its extension, for use as a title. */
export const titleFromFileName = (name: string): string =>
  name
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]/g, ' ')
    .trim();

/**
 * The sections a legacy ChordPro file can have.
 */
const CRD_SECTIONS: Record<string, string> = {
  verse: 'verse',
  chorus: 'chorus',
  bridge: 'bridge',
  intro: 'intro',
  outro: 'outro',
  interlude: 'interlude',
  tag: 'tag',
  'pre-chorus': 'pre_chorus',
  prechorus: 'pre_chorus',
};

const crdSectionOf = (name: string): string | undefined => {
  const cleaned = name
    .trim()
    .replace(/^\[|\]$/g, '')
    .replace(/:\s*$/, '')
    .trim();
  const match = cleaned.match(
    /^(verse|chorus|bridge|intro|outro|interlude|tag|pre-?chorus)\s*(\d*)$/i
  );
  if (!match) return undefined;
  const type = CRD_SECTIONS[match[1].toLowerCase()] ?? 'verse';
  return match[2] ? `${type}${match[2]}` : type;
};

/** Whether a line is a section header in a chord sheet (`Verse 1:` or `[Chorus]`). */
const isCrdSectionLine = (trimmed: string): string | undefined => {
  if (!trimmed) return undefined;
  const isBracketed = /^\[[^\]]+\]$/.test(trimmed);
  const isColon = trimmed.endsWith(':');
  if (!isBracketed && !isColon) return undefined;
  return crdSectionOf(trimmed);
};

/** Whether a word could be a chord. */
const isChordName = (word: string): boolean => parseChordName(word) !== null;

/**
 * Whether a line of a legacy file is a line of chords.
 *
 * A line of chords holds nothing but chords, and the words are under it.
 */
const isChordLine = (line: string): boolean => {
  const trimmed = line.trim();
  if (!trimmed) return false;

  const words = trimmed
    .split(/[\s|]+/)
    .map((word) => word.trim())
    .filter(Boolean);
  if (words.length === 0) return false;
  if (!words.every(isChordName)) return false;

  // A bare "A" at the start of a line is far more often the English word than
  // an A major chord, unless it is indented to align over lyrics.
  if (words.length === 1 && words[0] === 'A' && !/^\s{2,}/.test(line)) return false;

  return true;
};

/**
 * Put the chords of a legacy file over the words they belong to.
 *
 * In a legacy file the chords are written in a line above the words, and they
 * line up with the words by their place in the line. A chord belongs to the
 * first word that starts at or after it.
 */
const mergeCrdLines = (chordLine: string, lyricLine: string): string => {
  const chords: { column: number; name: string }[] = [];
  const chordPattern = /[A-G][#b]?[A-Za-z0-9#b()+\-./]*/g;
  let match: RegExpExecArray | null;

  while ((match = chordPattern.exec(chordLine)) !== null) {
    const name = match[0];
    if (!isChordName(name)) continue;
    chords.push({ column: match.index, name });
  }

  if (chords.length === 0) return lyricLine;

  const words: { start: number }[] = [];
  const wordPattern = /\S+/g;
  while ((match = wordPattern.exec(lyricLine)) !== null) {
    words.push({ start: match.index });
  }

  const parts: string[] = [];
  let cursor = 0;
  let chordIndex = 0;

  for (let wordIndex = 0; wordIndex < words.length; wordIndex++) {
    const word = words[wordIndex];
    const previousEnd = wordIndex === 0 ? -1 : words[wordIndex - 1].start;

    const group: string[] = [];
    while (chordIndex < chords.length && chords[chordIndex].column <= word.start) {
      if (chords[chordIndex].column > previousEnd) {
        group.push(chords[chordIndex].name);
      }
      chordIndex += 1;
    }

    if (group.length === 0) continue;

    parts.push(lyricLine.slice(cursor, word.start));
    parts.push(group.map((chord) => `[${chord}]`).join(''));
    cursor = word.start;
  }

  parts.push(lyricLine.slice(cursor));

  // A chord that is past the end of the words has no word of its own.
  const trailing = chords.slice(chordIndex);
  if (trailing.length > 0) {
    parts.push(trailing.map((chord) => `[${chord}]`).join(''));
  }

  return parts.join('');
};

/** Wrap a standalone chord progression line (e.g. an Intro) in ChordPro brackets. */
const formatStandaloneChordLine = (chordLine: string): string => {
  const words = chordLine
    .trim()
    .split(/[\s|]+/)
    .map((word) => word.trim())
    .filter((word) => word && isChordName(word));
  return words.map((chord) => `[${chord}]`).join(' ');
};

/** Parse common top-of-chart metadata lines (`Title:`, `Artist:`, `Key:`, `Capo:`, `Tempo:`). */
const parseHeaderMetadataLine = (trimmed: string): string | null => {
  const titleMatch = trimmed.match(/^title\s*:\s*(.+)$/i);
  if (titleMatch) return `{title: ${titleMatch[1].trim()}}`;

  const artistMatch = trimmed.match(/^(?:artist|by)\s*:\s*(.+)$/i);
  if (artistMatch) return `{artist: ${artistMatch[1].trim()}}`;

  const keyMatch = trimmed.match(/^key\s*:\s*([A-G][#b]?(?:m|min|maj|major|minor)?)\b/i);
  if (keyMatch) return `{key: ${keyMatch[1].trim()}}`;

  const capoMatch = trimmed.match(/^capo\s*(?::|\bon\b)?\s*(\d+)/i);
  if (capoMatch) return `{capo: ${capoMatch[1]}}`;

  const tempoMatch = trimmed.match(/^(?:tempo|bpm)\s*:\s*(\d+)/i);
  if (tempoMatch) return `{tempo: ${tempoMatch[1]}}`;

  return null;
};

/**
 * Turn a legacy ChordPro file or chords-over-lyrics chart into ChordPro.
 *
 * The old format has no directives for its sections: they are plain lines
 * that end in a colon (or sit in square brackets like `[Chorus]`). The chords
 * are on a line of their own, above the words, and they line up with the words
 * by their place in the line.
 */
export const convertCrdToChordPro = (content: string, filename = ''): string => {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let index = 0;
  let inHeader = true;
  let hasTitle = /\{title:/i.test(content);

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    // A directive is already ChordPro.
    if (/^\{[^{}]*\}$/.test(trimmed)) {
      if (/^\{title:/i.test(trimmed)) hasTitle = true;
      out.push(trimmed);
      index += 1;
      continue;
    }

    if (!trimmed) {
      out.push(line);
      index += 1;
      continue;
    }

    // Header metadata lines before the body begins.
    if (inHeader) {
      const metadataDirective = parseHeaderMetadataLine(trimmed);
      if (metadataDirective) {
        if (metadataDirective.startsWith('{title:')) hasTitle = true;
        out.push(metadataDirective);
        index += 1;
        continue;
      }

      // If no title yet and the first plain line is followed by metadata, a
      // section header, or a blank line, treat it as the song title (optionally
      // `Title - Artist`).
      if (!hasTitle && !isChordLine(line) && !isCrdSectionLine(trimmed)) {
        const nextLine = index + 1 < lines.length ? lines[index + 1].trim() : '';
        const followedByBreakOrHeader =
          nextLine === '' ||
          parseHeaderMetadataLine(nextLine) !== null ||
          isCrdSectionLine(nextLine) !== undefined;
        if (followedByBreakOrHeader && index + 1 < lines.length) {
          const splitMatch = trimmed.match(/^(.+?)\s+[-–—]\s+(.+)$/);
          if (splitMatch) {
            out.push(`{title: ${splitMatch[1].trim()}}`);
            out.push(`{artist: ${splitMatch[2].trim()}}`);
          } else {
            out.push(`{title: ${trimmed}}`);
          }
          hasTitle = true;
          index += 1;
          continue;
        }
      }
    }

    // A section: `Verse 1:` or `[Verse 1]`.
    const section = isCrdSectionLine(trimmed);
    if (section) {
      inHeader = false;
      out.push(`{start_of_${section}}`);
      index += 1;
      continue;
    }

    inHeader = false;

    // A line of chords, with the words under it (or standalone instrumental bar).
    const next = index + 1 < lines.length ? lines[index + 1] : undefined;
    if (isChordLine(line)) {
      if (
        next !== undefined &&
        next.trim() &&
        !isChordLine(next) &&
        !isCrdSectionLine(next.trim()) &&
        !/^\{[^{}]*\}$/.test(next.trim())
      ) {
        out.push(mergeCrdLines(line, next));
        index += 2;
        continue;
      }

      out.push(formatStandaloneChordLine(line));
      index += 1;
      continue;
    }

    out.push(line);
    index += 1;
  }

  const text = out.join('\n');

  // A file with no title of its own is named after the file.
  if (!/\{title:/i.test(text)) {
    return `{title: ${titleFromFileName(filename) || 'Untitled Song'}}\n${text}`;
  }

  return text;
};

export type DetectedPasteFormat = 'chordpro' | 'chords-over-lyrics' | 'onsong' | 'plaintext';

export interface SmartPasteResult {
  content: string;
  detectedFormat: DetectedPasteFormat;
}

const CHORDPRO_DIRECTIVE_PATTERN =
  /^\s*\{(?:title|t|subtitle|st|artist|a|key|capo|tempo|duration|copyright|start_of_\w+|end_of_\w+|soc|eoc|sov|eov|sob|eob|comment|c|gc|define|tags)\b[^}]*\}\s*$/im;

const ONSONG_HEADER_PATTERN = /^\s*(?:Title|Artist|Key|Capo|CCLI|Original Key)\s*:/im;

const hasInlineChords = (text: string): boolean => {
  const bracketPattern = /\[([^\]]+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = bracketPattern.exec(text)) !== null) {
    if (isChordName(match[1].trim())) return true;
  }
  return false;
};

const looksLikeChordsOverLyrics = (text: string): boolean => {
  const lines = text.split('\n');
  let chordPairs = 0;
  let chordLines = 0;

  for (let i = 0; i < lines.length; i++) {
    if (!isChordLine(lines[i])) continue;
    chordLines += 1;
    const next = i + 1 < lines.length ? lines[i + 1] : '';
    if (next.trim() && !isChordLine(next) && !isCrdSectionLine(next.trim())) {
      chordPairs += 1;
    }
  }

  return chordPairs >= 1 || chordLines >= 2;
};

/**
 * Inspect pasted or plain-text song content and convert it to ChordPro when
 * it is written as chords-over-lyrics or OnSong.
 */
export const detectAndConvertPastedSong = (raw: string, filename = ''): SmartPasteResult => {
  const text = raw.replace(/\r\n?/g, '\n');

  if (!text.trim()) {
    return { content: text, detectedFormat: 'plaintext' };
  }

  if (CHORDPRO_DIRECTIVE_PATTERN.test(text)) {
    return { content: text, detectedFormat: 'chordpro' };
  }

  const inlineChords = hasInlineChords(text);
  if (inlineChords && ONSONG_HEADER_PATTERN.test(text)) {
    return {
      content: convertOnSongToChordPro(text, filename),
      detectedFormat: 'onsong',
    };
  }

  if (inlineChords) {
    return { content: text, detectedFormat: 'chordpro' };
  }

  if (looksLikeChordsOverLyrics(text)) {
    return {
      content: convertCrdToChordPro(text, filename),
      detectedFormat: 'chords-over-lyrics',
    };
  }

  return { content: text, detectedFormat: 'plaintext' };
};

/**
 * Read a file of any of the supported formats as ChordPro.
 */
export const readSongFile = async (file: File): Promise<string> => {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.pdf')) {
    const { extractSongsFromPdfPages, readPdfSongbook } = await import('./pdfImport');
    const result = await readPdfSongbook(file);
    if (result.isScanned) {
      throw new Error(
        'This PDF appears to contain scanned images without selectable text. Chorde can only extract text-based PDFs offline.'
      );
    }
    const songs = extractSongsFromPdfPages(result.pages, file.name, 'auto');
    return songs.map((song) => song.chordPro).join('\n\n');
  }

  const text = await file.text();

  if (lower.endsWith('.onsong') || lower.endsWith('.onsongpro')) {
    return convertOnSongToChordPro(text, file.name);
  }

  if (lower.endsWith('.crd')) {
    return convertCrdToChordPro(text, file.name);
  }

  if (lower.endsWith('.txt')) {
    return detectAndConvertPastedSong(text, file.name).content;
  }

  return text;
};
