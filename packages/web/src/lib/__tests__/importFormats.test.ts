import { describe, it, expect } from 'vitest';
import {
  convertCrdToChordPro,
  detectAndConvertPastedSong,
  isSupportedFileName,
  titleFromFileName,
} from '../importFormats';
import { parseChordPro } from '../chordPro';

const chordsOf = (content: string): (string | undefined)[] =>
  parseChordPro(content).flatMap((line) => line.items.map((item) => item.chord));

describe('the files the app can read', () => {
  it('reads the formats it says it does', () => {
    expect(isSupportedFileName('song.cho')).toBe(true);
    expect(isSupportedFileName('song.onsong')).toBe(true);
    expect(isSupportedFileName('song.onsongpro')).toBe(true);
    expect(isSupportedFileName('song.crd')).toBe(true);
    expect(isSupportedFileName('song.chordpro')).toBe(true);
    expect(isSupportedFileName('song.txt')).toBe(true);
    expect(isSupportedFileName('song.pdf')).toBe(true);
    expect(isSupportedFileName('song.docx')).toBe(false);
    expect(isSupportedFileName('song')).toBe(false);
  });

  it('takes the title from the name of the file', () => {
    expect(titleFromFileName('Amazing_Grace.cho')).toBe('Amazing Grace');
    expect(titleFromFileName('my-song.txt')).toBe('my song');
  });
});

describe('reading a legacy ChordPro file', () => {
  it('puts the chords over the words they belong to', () => {
    // The chords are in a line of their own, and they line up with the words
    // by their place in the line.
    const lyric = 'This is the lyric line';
    const chordLine = '       C' + ' '.repeat(10) + 'G';

    const content = ['{title: Test}', '', 'Verse 1:', chordLine, lyric].join('\n');
    const chordPro = convertCrdToChordPro(content, 'test.crd');

    // "C" is over "the" and "G" is over "line".
    expect(chordPro).toContain('[C]the');
    expect(chordPro).toContain('[G]line');
  });

  it('turns a section into a section', () => {
    const content = ['{title: Test}', '', 'Chorus 2:', 'Words here'].join('\n');

    const chordPro = convertCrdToChordPro(content, 'test.crd');

    expect(chordPro).toContain('{start_of_chorus2}');
    const sections = parseChordPro(chordPro).flatMap((line) =>
      line.section ? [line.section] : []
    );
    expect(sections[0].label).toBe('Chorus 2');
  });

  it('names the song after the file when the file has no title', () => {
    const chordPro = convertCrdToChordPro('Words here', 'Amazing_Grace.crd');

    expect(chordPro).toContain('{title: Amazing Grace}');
  });

  it('keeps a title the file already has', () => {
    const chordPro = convertCrdToChordPro('{title: Given}\nWords', 'other.crd');

    expect(chordPro).toContain('{title: Given}');
  });

  it('does not mistake a line of words for a line of chords', () => {
    const content = ['{title: Test}', '', 'Amazing grace how sweet'].join('\n');

    const chordPro = convertCrdToChordPro(content, 'test.crd');

    expect(chordPro).toContain('Amazing grace how sweet');
    expect(chordsOf(chordPro)).toEqual([undefined]);
  });

  it('converts bracketed section markers and header metadata', () => {
    const content = [
      'House of the Rising Sun - Traditional',
      'Key: Am',
      'Capo 2',
      '',
      '[Verse 1]',
      'Am      C        D        F',
      'There is a house in New Orleans',
    ].join('\n');

    const chordPro = convertCrdToChordPro(content);

    expect(chordPro).toContain('{title: House of the Rising Sun}');
    expect(chordPro).toContain('{artist: Traditional}');
    expect(chordPro).toContain('{key: Am}');
    expect(chordPro).toContain('{capo: 2}');
    expect(chordPro).toContain('{start_of_verse1}');
    expect(chordPro).toContain('[Am]There');
    expect(chordPro).toContain('[C]a');
  });

  it('brackets standalone chord progression lines', () => {
    const content = ['{title: Test}', '[Intro]', 'G  D  Em  C', '', '[Verse]', 'G', 'Hello'].join(
      '\n'
    );

    const chordPro = convertCrdToChordPro(content);

    expect(chordPro).toContain('[G] [D] [Em] [C]');
    expect(chordPro).toContain('[G]Hello');
  });
});

describe('smart paste detection', () => {
  it('leaves ChordPro untouched', () => {
    const raw = '{title: Grace}\n[G]Amazing [C]grace';
    const result = detectAndConvertPastedSong(raw);

    expect(result.detectedFormat).toBe('chordpro');
    expect(result.content).toBe(raw);
  });

  it('detects and converts chords-over-lyrics charts', () => {
    const raw = [
      'Amazing Grace - Traditional',
      'Key: G',
      '',
      '[Verse 1]',
      'G             C       G',
      'Amazing grace how sweet the sound',
    ].join('\n');

    const result = detectAndConvertPastedSong(raw);

    expect(result.detectedFormat).toBe('chords-over-lyrics');
    expect(result.content).toContain('{title: Amazing Grace}');
    expect(result.content).toContain('{artist: Traditional}');
    expect(result.content).toContain('{key: G}');
    expect(result.content).toContain('[G]Amazing');
    expect(result.content).toContain('[C]how');
  });

  it('detects and converts pasted OnSong charts', () => {
    const raw = [
      'Title: Grace',
      'Artist: Traditional',
      'Key: G',
      '',
      'Verse 1',
      '[G]Amazing [C]grace',
    ].join('\n');

    const result = detectAndConvertPastedSong(raw);

    expect(result.detectedFormat).toBe('onsong');
    expect(result.content).toContain('{title: Grace}');
    expect(result.content).toContain('{artist: Traditional}');
    expect(result.content).toContain('{key: G}');
    expect(result.content).toContain('{start_of_verse1}');
  });

  it('keeps plain lyrics without chords as plaintext', () => {
    const raw = 'Just some plain words\nWithout any chords at all';
    const result = detectAndConvertPastedSong(raw);

    expect(result.detectedFormat).toBe('plaintext');
    expect(result.content).toBe(raw);
  });
});
