import React, { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Divider,
  LinearProgress,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { extractMetadata, parseChordPro } from '../../lib/chordPro';
import {
  extractSongsFromPdfPages,
  readPdfSongbook,
  type ExtractedPdfSong,
  type PdfReadProgress,
  type PdfSongbookResult,
  type PdfSplitMode,
} from '../../lib/pdfImport';
import { SongBody } from '../SongBody';

interface PdfTabProps {
  onImport: (contents: string[]) => void;
  onCancel: () => void;
  /** Optional override for tests so PDF reading can be stubbed without a worker. */
  readPdf?: typeof readPdfSongbook;
}

const defaultSelectionFor = (songs: ExtractedPdfSong[]): Record<string, boolean> => {
  const hasChordedSongs = songs.some((song) => song.chordCount > 0);
  const selected: Record<string, boolean> = {};
  for (const song of songs) {
    selected[song.id] = hasChordedSongs ? song.chordCount > 0 : true;
  }
  return selected;
};

const pageLabel = (startPage: number, endPage: number): string =>
  startPage === endPage ? `p. ${startPage}` : `pp. ${startPage}–${endPage}`;

export const PdfTab: React.FC<PdfTabProps> = ({
  onImport,
  onCancel,
  readPdf = readPdfSongbook,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<PdfReadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [book, setBook] = useState<PdfSongbookResult | null>(null);
  const [splitMode, setSplitMode] = useState<PdfSplitMode>('auto');
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [editedContent, setEditedContent] = useState<Record<string, string>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'rendered' | 'source'>('rendered');

  const extractedSongs = useMemo(() => {
    if (!book || book.isScanned) return [];
    return extractSongsFromPdfPages(book.pages, book.fileName, splitMode);
  }, [book, splitMode]);

  const applyExtracted = (nextSongs: ExtractedPdfSong[]) => {
    setSelectedIds(defaultSelectionFor(nextSongs));
    setEditedContent({});
    const firstPreferred = nextSongs.find((song) => song.chordCount > 0) ?? nextSongs[0] ?? null;
    setActiveId(firstPreferred?.id ?? null);
  };

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please choose a .pdf file.');
      return;
    }

    setError(null);
    setLoading(true);
    setProgress(null);

    try {
      const result = await readPdf(file, (p) => setProgress(p));
      setBook(result);
      setSplitMode('auto');
      if (result.isScanned) {
        setSelectedIds({});
        setEditedContent({});
        setActiveId(null);
      } else {
        const songs = extractSongsFromPdfPages(result.pages, result.fileName, 'auto');
        applyExtracted(songs);
      }
    } catch (err) {
      setBook(null);
      setError(err instanceof Error ? err.message : 'Could not read this PDF file.');
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  const handleSplitModeChange = (_: React.MouseEvent<HTMLElement>, next: PdfSplitMode | null) => {
    if (!next || !book) return;
    setSplitMode(next);
    if (!book.isScanned) {
      const songs = extractSongsFromPdfPages(book.pages, book.fileName, next);
      applyExtracted(songs);
    }
  };

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void handleFile(file);
    }
    event.target.value = '';
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const toggleSong = (id: string) => {
    setSelectedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const setAllSelected = (value: boolean) => {
    const next: Record<string, boolean> = {};
    for (const song of extractedSongs) {
      next[song.id] = value;
    }
    setSelectedIds(next);
  };

  const selectedSongs = extractedSongs.filter((song) => selectedIds[song.id]);
  const activeSong =
    extractedSongs.find((song) => song.id === activeId) ?? extractedSongs[0] ?? null;
  const activeChordPro = activeSong ? (editedContent[activeSong.id] ?? activeSong.chordPro) : '';

  const parsedActive = useMemo(() => {
    if (!activeChordPro) return { lines: [], key: 'C' };
    const metadata = extractMetadata(activeChordPro);
    return {
      lines: parseChordPro(activeChordPro),
      key: metadata.key || 'C',
    };
  }, [activeChordPro]);

  const handleImport = () => {
    if (selectedSongs.length === 0) return;
    const contents = selectedSongs.map((song) => editedContent[song.id] ?? song.chordPro);
    onImport(contents);
  };

  const progressPercent =
    progress && progress.totalPages > 0
      ? Math.round((progress.currentPage / progress.totalPages) * 100)
      : undefined;

  return (
    <Stack spacing={2.5} sx={{ flex: 1, minHeight: 0 }}>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        style={{ display: 'none' }}
        onChange={handleInputChange}
        data-testid="pdf-file-input"
      />

      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {!book && !loading && (
        <Paper
          variant="outlined"
          onDragOver={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setDragging(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setDragging(false);
          }}
          onDrop={handleDrop}
          sx={{
            p: 6,
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            gap: 2,
            borderStyle: 'dashed',
            borderWidth: 2,
            borderColor: dragging ? 'primary.main' : 'divider',
            bgcolor: dragging ? 'action.hover' : 'background.paper',
          }}
        >
          <PictureAsPdfIcon color="primary" sx={{ fontSize: 56 }} />
          <Typography variant="h6" fontWeight="bold">
            Drop a PDF songbook or chord sheet here
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 460 }}>
            Chorde reads text-based PDFs locally in your browser, aligns chords over the words from
            their page positions, and splits multi-song books so you can review each song before
            importing.
          </Typography>
          <Button
            variant="contained"
            startIcon={<UploadFileIcon />}
            onClick={() => inputRef.current?.click()}
            sx={{ mt: 1 }}
          >
            Choose PDF File
          </Button>
        </Paper>
      )}

      {loading && (
        <Paper variant="outlined" sx={{ p: 4 }}>
          <Stack spacing={2}>
            <Typography variant="subtitle1" fontWeight="bold">
              {progress
                ? `Reading page ${progress.currentPage} of ${progress.totalPages}...`
                : 'Opening PDF...'}
            </Typography>
            <LinearProgress
              variant={progressPercent !== undefined ? 'determinate' : 'indeterminate'}
              value={progressPercent}
            />
          </Stack>
        </Paper>
      )}

      {book && !loading && (
        <>
          {/* Header summary & split mode controls */}
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack
              direction={{ xs: 'column', md: 'row' }}
              spacing={2}
              alignItems={{ xs: 'flex-start', md: 'center' }}
              justifyContent="space-between"
            >
              <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
                <PictureAsPdfIcon color="primary" />
                <Box>
                  <Typography variant="subtitle1" fontWeight="bold">
                    {book.fileName}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {book.totalPages} {book.totalPages === 1 ? 'page' : 'pages'}
                    {!book.isScanned &&
                      ` · ${extractedSongs.length} ${extractedSongs.length === 1 ? 'song' : 'songs'} found`}
                  </Typography>
                </Box>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => inputRef.current?.click()}
                  sx={{ ml: 1 }}
                >
                  Choose another PDF
                </Button>
              </Stack>

              {!book.isScanned && (
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                  <Typography variant="caption" color="text.secondary">
                    Split songs:
                  </Typography>
                  <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={splitMode}
                    onChange={handleSplitModeChange}
                    aria-label="PDF split mode"
                  >
                    <ToggleButton value="auto">Auto-detect</ToggleButton>
                    <ToggleButton value="per-page">One per page</ToggleButton>
                    <ToggleButton value="single">Single song</ToggleButton>
                  </ToggleButtonGroup>
                </Stack>
              )}
            </Stack>
          </Paper>

          {book.isScanned ? (
            <Alert severity="warning">
              <Typography variant="subtitle2" fontWeight="bold" gutterBottom>
                This PDF looks like scanned images
              </Typography>
              <Typography variant="body2">
                No selectable text layer was found across its {book.totalPages}{' '}
                {book.totalPages === 1 ? 'page' : 'pages'}. Offline PDF extraction works on digital
                text PDFs — for scanned books, run OCR on the PDF first (e.g. Preview / Acrobat) and
                drop the searchable PDF here.
              </Typography>
            </Alert>
          ) : extractedSongs.length === 0 ? (
            <Alert severity="info">No songs could be extracted from this PDF.</Alert>
          ) : (
            <Stack
              direction={{ xs: 'column', md: 'row' }}
              spacing={2.5}
              sx={{ flex: 1, minHeight: 0 }}
            >
              {/* Detected Songs List */}
              <Paper
                variant="outlined"
                sx={{
                  width: { xs: '100%', md: 340 },
                  display: 'flex',
                  flexDirection: 'column',
                  minHeight: 0,
                  maxHeight: { xs: 280, md: '100%' },
                }}
              >
                <Box
                  sx={{
                    p: 1.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <Typography variant="subtitle2" fontWeight="bold">
                    Songs ({selectedSongs.length}/{extractedSongs.length} selected)
                  </Typography>
                  <Stack direction="row" spacing={0.5}>
                    <Button size="small" onClick={() => setAllSelected(true)}>
                      All
                    </Button>
                    <Button size="small" onClick={() => setAllSelected(false)}>
                      None
                    </Button>
                  </Stack>
                </Box>
                <Divider />
                <List dense sx={{ overflowY: 'auto', flex: 1, p: 0 }}>
                  {extractedSongs.map((song) => {
                    const currentContent = editedContent[song.id] ?? song.chordPro;
                    const meta = extractMetadata(currentContent);
                    const isSelected = Boolean(selectedIds[song.id]);
                    const isActive = activeSong?.id === song.id;

                    return (
                      <ListItem
                        key={song.id}
                        disablePadding
                        divider
                        sx={{
                          bgcolor: isActive ? 'action.selected' : undefined,
                          alignItems: 'center',
                        }}
                      >
                        <Checkbox
                          edge="start"
                          checked={isSelected}
                          onChange={() => toggleSong(song.id)}
                          inputProps={{ 'aria-label': `Select ${meta.title || song.title}` }}
                          sx={{ ml: 1 }}
                        />
                        <ListItemButton
                          selected={isActive}
                          onClick={() => setActiveId(song.id)}
                          sx={{ pl: 0.5 }}
                        >
                          <ListItemText
                            primary={
                              <Typography variant="body2" fontWeight="bold" noWrap>
                                {meta.title || song.title}
                              </Typography>
                            }
                            secondary={
                              <Stack
                                direction="row"
                                spacing={0.75}
                                alignItems="center"
                                flexWrap="wrap"
                                useFlexGap
                                sx={{ mt: 0.25 }}
                              >
                                <Typography variant="caption" color="text.secondary">
                                  {pageLabel(song.startPage, song.endPage)}
                                </Typography>
                                {meta.key && (
                                  <Chip label={meta.key} size="small" sx={{ height: 18 }} />
                                )}
                                <Typography
                                  variant="caption"
                                  color={song.chordCount > 0 ? 'text.secondary' : 'warning.main'}
                                >
                                  {song.chordCount > 0
                                    ? `${song.chordCount} ${song.chordCount === 1 ? 'chord' : 'chords'}`
                                    : 'No chords'}
                                </Typography>
                              </Stack>
                            }
                          />
                        </ListItemButton>
                      </ListItem>
                    );
                  })}
                </List>
              </Paper>

              {/* Preview / Edit Panel */}
              <Paper
                variant="outlined"
                sx={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  minHeight: 0,
                  overflow: 'hidden',
                }}
              >
                <Box
                  sx={{
                    p: 1.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1,
                    flexWrap: 'wrap',
                  }}
                >
                  <Box>
                    <Typography variant="subtitle2" fontWeight="bold">
                      {activeSong ? extractMetadata(activeChordPro).title : 'Preview'}
                    </Typography>
                    {activeSong && (
                      <Typography variant="caption" color="text.secondary">
                        {extractMetadata(activeChordPro).artist} ·{' '}
                        {pageLabel(activeSong.startPage, activeSong.endPage)}
                      </Typography>
                    )}
                  </Box>
                  <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={previewMode}
                    onChange={(_, next) => {
                      if (next) setPreviewMode(next);
                    }}
                    aria-label="Preview view mode"
                  >
                    <ToggleButton value="rendered">As it will read</ToggleButton>
                    <ToggleButton value="source">Edit ChordPro</ToggleButton>
                  </ToggleButtonGroup>
                </Box>
                <Divider />
                <Box sx={{ flex: 1, overflowY: 'auto', p: 2.5 }}>
                  {previewMode === 'rendered' ? (
                    <SongBody
                      lines={parsedActive.lines}
                      displayMode="chords"
                      songKey={parsedActive.key}
                    />
                  ) : (
                    <TextField
                      multiline
                      fullWidth
                      minRows={14}
                      value={activeChordPro}
                      onChange={(event) => {
                        if (!activeSong) return;
                        setEditedContent((prev) => ({
                          ...prev,
                          [activeSong.id]: event.target.value,
                        }));
                      }}
                      sx={{
                        '& .MuiInputBase-root': {
                          fontFamily: 'monospace',
                          fontSize: '0.875rem',
                        },
                      }}
                    />
                  )}
                </Box>
              </Paper>
            </Stack>
          )}
        </>
      )}

      {/* Footer Actions */}
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
        <Button onClick={onCancel}>Cancel</Button>
        <Button
          variant="contained"
          onClick={handleImport}
          disabled={selectedSongs.length === 0 || loading}
        >
          {selectedSongs.length > 1
            ? `Import ${selectedSongs.length} songs`
            : selectedSongs.length === 1
              ? 'Import 1 song'
              : 'Import'}
        </Button>
      </Box>
    </Stack>
  );
};
