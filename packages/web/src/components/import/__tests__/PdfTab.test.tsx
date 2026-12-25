import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import theme from '../../../theme';
import { PdfTab } from '../PdfTab';
import type { PdfSongbookResult } from '../../../lib/pdfImport';

const renderPdfTab = (readPdf: (file: File) => Promise<PdfSongbookResult>, onImport = vi.fn()) => {
  const utils = render(
    <ThemeProvider theme={theme}>
      <PdfTab onImport={onImport} onCancel={vi.fn()} readPdf={readPdf} />
    </ThemeProvider>
  );
  return { ...utils, onImport };
};

const sampleBook: PdfSongbookResult = {
  fileName: 'Campfire_Book.pdf',
  totalPages: 3,
  pagesWithText: 3,
  isScanned: false,
  pages: [
    {
      pageNumber: 1,
      width: 612,
      height: 792,
      rawTextLength: 40,
      lines: [
        { text: 'Campfire Songbook', y: 700, x: 50, fontSize: 22 },
        { text: 'Collected acoustic songs', y: 660, x: 50, fontSize: 11 },
      ],
    },
    {
      pageNumber: 2,
      width: 612,
      height: 792,
      rawTextLength: 80,
      lines: [
        { text: 'Amazing Grace', y: 730, x: 50, fontSize: 18 },
        { text: 'G             C', y: 695, x: 50, fontSize: 11 },
        { text: 'Amazing grace how sweet', y: 680, x: 50, fontSize: 11 },
      ],
    },
    {
      pageNumber: 3,
      width: 612,
      height: 792,
      rawTextLength: 80,
      lines: [
        { text: 'Kumbaya', y: 730, x: 50, fontSize: 18 },
        { text: 'C       F       C', y: 695, x: 50, fontSize: 11 },
        { text: 'Kumbaya my Lord kumbaya', y: 680, x: 50, fontSize: 11 },
      ],
    },
  ],
};

describe('PdfTab', () => {
  it('extracts multi-song PDFs, skips 0-chord cover pages by default, and imports selected songs', async () => {
    const readPdf = vi.fn().mockResolvedValue(sampleBook);
    const { onImport } = renderPdfTab(readPdf);

    const input = screen.getByTestId('pdf-file-input');
    const file = new File(['%PDF-1.4'], 'Campfire_Book.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(screen.getByText('Campfire_Book.pdf')).toBeInTheDocument());

    // Cover page has 0 chords so only the 2 chorded songs are pre-selected.
    expect(screen.getByText(/songs \(2\/3 selected\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /import 2 songs/i }));
    expect(onImport).toHaveBeenCalledTimes(1);
    const imported: string[] = onImport.mock.calls[0][0];
    expect(imported).toHaveLength(2);
    expect(imported[0]).toContain('{title: Amazing Grace}');
    expect(imported[0]).toContain('[G]Amazing');
    expect(imported[1]).toContain('{title: Kumbaya}');
  });

  it('warns when a PDF appears to contain only scanned images', async () => {
    const readPdf = vi.fn().mockResolvedValue({
      fileName: 'Scanned_Book.pdf',
      totalPages: 4,
      pagesWithText: 0,
      isScanned: true,
      pages: [],
    });
    renderPdfTab(readPdf);

    const input = screen.getByTestId('pdf-file-input');
    const file = new File(['%PDF-1.4'], 'Scanned_Book.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(screen.getByText(/this pdf looks like scanned images/i)).toBeInTheDocument()
    );
    expect(screen.getByRole('button', { name: /^import$/i })).toBeDisabled();
  });

  it('lets the player switch split modes and edit ChordPro before importing', async () => {
    const readPdf = vi.fn().mockResolvedValue(sampleBook);
    const { onImport } = renderPdfTab(readPdf);

    const input = screen.getByTestId('pdf-file-input');
    const file = new File(['%PDF-1.4'], 'Campfire_Book.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(screen.getByText('Campfire_Book.pdf')).toBeInTheDocument());

    // Switch to single song mode -> merges all pages into 1 song.
    fireEvent.click(screen.getByRole('button', { name: /single song/i }));
    expect(screen.getByText(/songs \(1\/1 selected\)/i)).toBeInTheDocument();

    // Switch to Edit ChordPro and tweak the content.
    fireEvent.click(screen.getByRole('button', { name: /edit chordpro/i }));
    const editor = screen.getByRole('textbox');
    fireEvent.change(editor, { target: { value: '{title: Custom Title}\n[G]Edited' } });

    fireEvent.click(screen.getByRole('button', { name: /import 1 song/i }));
    expect(onImport).toHaveBeenCalledWith(['{title: Custom Title}\n[G]Edited']);
  });
});
