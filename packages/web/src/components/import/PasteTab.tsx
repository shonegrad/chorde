import React, { useState, useMemo } from 'react';
import {
  Alert,
  Box,
  TextField,
  Typography,
  Stack,
  Divider,
  Button,
  Paper,
  FormControlLabel,
  Switch,
} from '@mui/material';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import { extractMetadata, splitChordProSongs } from '../../lib/chordPro';
import {
  detectAndConvertPastedSong,
  readSongFile,
  titleFromFileName,
} from '../../lib/importFormats';

interface PasteTabProps {
  onImport: (content: string) => void;
  onCancel: () => void;
}

const formatLabelFor = (format: string): string | null => {
  if (format === 'chords-over-lyrics') return 'Chords-over-lyrics detected';
  if (format === 'onsong') return 'OnSong format detected';
  return null;
};

export const PasteTab: React.FC<PasteTabProps> = ({ onImport, onCancel }) => {
  const [content, setContent] = useState('');
  const [autoConvert, setAutoConvert] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const detected = useMemo(() => detectAndConvertPastedSong(content), [content]);

  const formatLabel = formatLabelFor(detected.detectedFormat);
  const effectiveContent = formatLabel && autoConvert ? detected.content : content;

  const preview = useMemo(() => {
    if (!effectiveContent.trim()) return null;
    const metadata = extractMetadata(effectiveContent);
    // A file can hold more than one song, and the preview says so.
    const titles = splitChordProSongs(effectiveContent).map((part) => extractMetadata(part).title);
    return { ...metadata, titles };
  }, [effectiveContent]);

  const handleImport = () => {
    if (!effectiveContent.trim()) return;
    onImport(effectiveContent);
  };

  return (
    <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} sx={{ flex: 1, minHeight: 0 }}>
      {/* Input Area */}
      <Box
        sx={{
          flex: 1,
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
        }}
        onDrop={async (e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);

          const file = e.dataTransfer.files[0];
          if (file) {
            setDropError(null);
            try {
              let text = await readSongFile(file);
              const metadata = extractMetadata(text);
              if (!metadata.title || metadata.title === 'Untitled Song') {
                const filenameTitle = titleFromFileName(file.name);
                text = `{title: ${filenameTitle}}\n` + text;
              }
              setContent(text);
            } catch (err) {
              setDropError(err instanceof Error ? err.message : 'Could not read dropped file.');
            }
          }
        }}
      >
        <TextField
          multiline
          fullWidth
          placeholder="Paste ChordPro text here (or chords-over-lyrics / OnSong)... OR Drop a file!"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          sx={{
            flex: 1,
            '& .MuiInputBase-root': {
              height: '100%',
              alignItems: 'flex-start',
              fontFamily: 'monospace',
              bgcolor: 'background.paper',
            },
          }}
        />

        {isDragging && (
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              bgcolor: 'rgba(234, 179, 8, 0.1)',
              border: '2px dashed',
              borderColor: 'primary.main',
              zIndex: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backdropFilter: 'blur(2px)',
              borderRadius: 1,
            }}
          >
            <Paper
              sx={{ p: 4, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}
            >
              <CloudUploadIcon color="primary" sx={{ fontSize: 48 }} />
              <Typography variant="h6" color="primary">
                Drop file to import!
              </Typography>
            </Paper>
          </Box>
        )}
      </Box>

      {/* Preview Panel */}
      <Paper
        variant="outlined"
        sx={{ width: { xs: '100%', md: 320 }, p: 3, height: 'fit-content' }}
      >
        <Typography variant="h6" gutterBottom fontWeight="bold">
          Preview
        </Typography>
        <Divider sx={{ mb: 2 }} />

        {dropError && (
          <Alert severity="warning" sx={{ mb: 2 }} onClose={() => setDropError(null)}>
            {dropError}
          </Alert>
        )}

        {formatLabel && (
          <Alert severity="info" sx={{ mb: 2 }}>
            <Typography variant="body2" fontWeight="bold">
              {formatLabel}
            </Typography>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={autoConvert}
                  onChange={(e) => setAutoConvert(e.target.checked)}
                />
              }
              label={<Typography variant="caption">Convert to ChordPro</Typography>}
              sx={{ mt: 0.5, ml: 0 }}
            />
            {autoConvert && (
              <Box sx={{ mt: 0.5 }}>
                <Button
                  size="small"
                  variant="text"
                  sx={{ px: 0, minWidth: 0, textTransform: 'none' }}
                  onClick={() => setContent(detected.content)}
                >
                  Apply to editor to review
                </Button>
              </Box>
            )}
          </Alert>
        )}

        {preview ? (
          <Stack spacing={2}>
            <Box>
              <Typography variant="caption" color="text.secondary">
                Title
              </Typography>
              <Typography variant="subtitle1" fontWeight="bold">
                {preview.title}
              </Typography>
            </Box>
            <Box>
              <Typography variant="caption" color="text.secondary">
                Artist
              </Typography>
              <Typography variant="body1">{preview.artist}</Typography>
            </Box>
            <Stack direction="row" spacing={4}>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  Key
                </Typography>
                <Typography variant="body1">{preview.key || '-'}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  Capo
                </Typography>
                <Typography variant="body1">{preview.capo || '-'}</Typography>
              </Box>
            </Stack>
            {preview.titles.length > 1 && (
              <Box>
                <Typography variant="caption" color="text.secondary">
                  This file holds {preview.titles.length} songs
                </Typography>
                <Stack spacing={0.5} sx={{ mt: 0.5 }}>
                  {preview.titles.map((title, index) => (
                    <Typography key={`${title}-${index}`} variant="body2">
                      {index + 1}. {title}
                    </Typography>
                  ))}
                </Stack>
              </Box>
            )}
          </Stack>
        ) : (
          <Typography variant="body2" color="text.secondary" fontStyle="italic">
            Start typing to see preview...
          </Typography>
        )}

        <Box sx={{ mt: 4, display: 'flex', gap: 2, justifyContent: 'flex-end' }}>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="contained" onClick={handleImport} disabled={!effectiveContent.trim()}>
            {preview && preview.titles.length > 1
              ? `Import ${preview.titles.length} songs`
              : 'Import Song'}
          </Button>
        </Box>
      </Paper>
    </Stack>
  );
};
