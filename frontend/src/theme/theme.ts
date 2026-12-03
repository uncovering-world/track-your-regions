// ═══════════════════════════════════════════════════════════════
//  App-wide theme system – Dual palettes (Dark / Light) + MUI theme
// ═══════════════════════════════════════════════════════════════

import { alpha, createTheme, type Theme } from '@mui/material/styles';

// The steps a band, a header or an opened card sits off the paper by, named for
// the fixed greys they replace (#2774). `grey.100` is the same light grey in
// both modes, so a kind's header drawn on it was a light band under the dark
// theme's light text; `background.shade100` is that grey in the light theme and
// the matching step above the dark paper in the dark one.
declare module '@mui/material/styles' {
  interface TypeBackground {
    /** One step off the paper: an opened card in a list (`grey.50` in the light theme). */
    shade50: string;
    /** Two steps: a header band, a strip of rows, the ground a picture is letterboxed on (`grey.100`). */
    shade100: string;
    /** Three steps: a band under the pointer (`grey.200`). */
    shade200: string;
  }
}

// ── Font tokens (shared) ───────────────────────────────────────
const font = {
  ui:      '"Figtree", sans-serif',
  mono:    '"JetBrains Mono", monospace',
} as const;

// ── Light palette (default) ────────────────────────────────────
export const lightPalette = {
  dark: {
    bg:        '#f0f2f5',
    bgHover:   '#e6e9ee',
    bgSelected:'#dff0ee',
    bgInput:   '#ffffff',
    border:    'rgba(0, 0, 0, 0.08)',
    borderSub: 'rgba(0, 0, 0, 0.04)',
    text:      '#374151',
    textMuted: '#9ca3af',
    textBright:'#111827',
  },
  light: {
    bg:        '#f7f8fa',
    surface:   '#ffffff',
    border:    '#e5e7eb',
    text:      '#111827',
    textMuted: '#9ca3af',
  },
  accent: {
    primary:      '#0d9488',
    primaryDim:   'rgba(13, 148, 136, 0.08)',
    primaryHover: '#0f766e',
    danger:       '#ef4444',
    dangerHover:  '#dc2626',
    warning:      '#f59e0b',
    success:      '#22c55e',
  },
  font,
} as const;

// ── Dark palette ───────────────────────────────────────────────
export const darkPalette = {
  dark: {
    bg:        '#1e1e2e',
    bgHover:   '#2a2a3c',
    bgSelected:'#1a3332',
    bgInput:   '#2a2a3c',
    border:    'rgba(255, 255, 255, 0.08)',
    borderSub: 'rgba(255, 255, 255, 0.04)',
    text:      '#c9d1d9',
    textMuted: '#6b7280',
    textBright:'#e6edf3',
  },
  light: {
    bg:        '#161622',
    surface:   '#1e1e2e',
    border:    '#30304a',
    text:      '#e6edf3',
    textMuted: '#6b7280',
  },
  accent: {
    primary:      '#2dd4bf',
    primaryDim:   'rgba(45, 212, 191, 0.10)',
    primaryHover: '#14b8a6',
    danger:       '#f87171',
    dangerHover:  '#ef4444',
    warning:      '#fbbf24',
    success:      '#4ade80',
  },
  font,
} as const;

/** Palette type — structural interface so both palettes are assignable */
export interface Palette {
  dark: {
    bg: string;
    bgHover: string;
    bgSelected: string;
    bgInput: string;
    border: string;
    borderSub: string;
    text: string;
    textMuted: string;
    textBright: string;
  };
  light: {
    bg: string;
    surface: string;
    border: string;
    text: string;
    textMuted: string;
  };
  accent: {
    primary: string;
    primaryDim: string;
    primaryHover: string;
    danger: string;
    dangerHover: string;
    warning: string;
    success: string;
  };
  font: {
    ui: string;
    mono: string;
  };
}

/** Build reusable sx fragments from a given palette */
export function createSx(P: Palette) {
  return {
    /** Section label inside the sidebar */
    sidebarLabel: {
      fontFamily: P.font.ui,
      fontSize: '0.65rem',
      fontWeight: 600,
      letterSpacing: '0.08em',
      textTransform: 'uppercase' as const,
      color: P.dark.textMuted,
      px: 1.5,
      py: 0.75,
    },

    /** Subtle icon button on dark bg */
    darkIconBtn: {
      color: P.dark.textMuted,
      '&:hover': { color: P.dark.text, bgcolor: P.dark.bgHover },
    },

    /** Pill / badge on dark bg */
    darkBadge: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: 0.5,
      fontSize: '0.6rem',
      fontWeight: 600,
      fontFamily: P.font.mono,
      px: 0.75,
      py: 0.25,
      borderRadius: 1,
      lineHeight: 1,
    },

    /** Input field on dark bg */
    darkInput: {
      '& .MuiOutlinedInput-root': {
        bgcolor: P.dark.bgInput,
        color: P.dark.text,
        fontFamily: P.font.ui,
        fontSize: '0.85rem',
        '& fieldset': { borderColor: P.dark.border },
        '&:hover fieldset': { borderColor: P.accent.primary },
        '&.Mui-focused fieldset': { borderColor: P.accent.primary },
      },
      '& .MuiInputBase-input::placeholder': {
        color: P.dark.textMuted,
        opacity: 1,
      },
    },
  } as const;
}

/** Sx tokens type */
export type SxTokens = ReturnType<typeof createSx>;

export type ThemeMode = 'light' | 'dark';

/** Create a full MUI theme that reacts to the current mode */
export function createAppTheme(mode: ThemeMode) {
  const isLight = mode === 'light';
  return createTheme({
    palette: {
      mode,
      primary: {
        main: isLight ? '#0d9488' : '#2dd4bf',
      },
      secondary: {
        main: isLight ? '#0f766e' : '#14b8a6',
      },
      background: {
        default: isLight ? '#f7f8fa' : '#161622',
        paper: isLight ? '#ffffff' : '#1e1e2e',
        shade50: isLight ? '#fafafa' : '#232334',
        shade100: isLight ? '#f5f5f5' : '#2a2a3c',
        shade200: isLight ? '#eeeeee' : '#34344c',
      },
      error: {
        main: isLight ? '#ef4444' : '#f87171',
      },
      warning: {
        main: isLight ? '#f59e0b' : '#fbbf24',
      },
      success: {
        main: isLight ? '#22c55e' : '#4ade80',
      },
    },
    typography: {
      // One face for the whole app (#2700): a heading is Figtree at a weight,
      // never a second family.
      fontFamily: '"Figtree", "Helvetica", "Arial", sans-serif',
      h1: { fontWeight: 600 },
      h2: { fontWeight: 600 },
      h3: { fontWeight: 600 },
      h4: { fontWeight: 600 },
      h5: { fontWeight: 600 },
      h6: { fontWeight: 600 },
    },
    components: {
      // Every control MUI builds on `ButtonBase` — its own buttons included —
      // clears the browser's focus outline (`outline: 0` on the root) and leaves
      // `focusRipple` off, so a keyboard reader is given a tab stop with nothing
      // to see. That is WCAG 2.4.7, and it fails silently: nothing in this
      // repository's gates checks focus visibility, and `jsx-a11y` is not
      // installed. Here rather than on each control, so the next `ButtonBase`
      // anybody adds is visible without their having to know to grep for a class
      // name they have never met.
      MuiButtonBase: {
        styleOverrides: {
          // The callback goes on the **slot**, not on a rule inside it: MUI calls
          // `styleOverrides` values one level down only, so a function nested under
          // a selector is handed to emotion as a declaration value and dropped
          // without a word. Checked by rendering rather than by reading — the first
          // version of this was written the other way and emitted no outline at all,
          // which is the same silent failure the rule exists to prevent.
          root: ({ theme }: { theme: Theme }) => ({
            '&.Mui-focusVisible': {
              outline: `2px solid ${theme.palette.primary.main}`,
              outlineOffset: 2,
            },
          }),
        },
      },
      MuiButton: {
        styleOverrides: {
          root: {
            textTransform: 'none',
          },
        },
      },
      MuiCssBaseline: {
        styleOverrides: (theme: Theme) => ({
          body: {
            fontFamily: '"Figtree", "Helvetica", "Arial", sans-serif',
          },
          // MapLibre's attribution corner, on every map the app draws. Its own
          // stylesheet gives the box a half-white ground and leaves the words
          // around its links to the page's colour, which the dark theme makes
          // light: white on white, on a credit the tiles' terms ask to be read
          // without a click (#2774). The theme's surface and text instead, prefixed
          // by the map so the rule outranks MapLibre's whichever sheet loads last.
          '.maplibregl-map .maplibregl-ctrl.maplibregl-ctrl-attrib': {
            backgroundColor: alpha(theme.palette.background.paper, 0.85),
            color: theme.palette.text.secondary,
          },
          '.maplibregl-map .maplibregl-ctrl-attrib a': {
            color: theme.palette.text.primary,
          },
          '.maplibregl-map .maplibregl-ctrl.maplibregl-ctrl-attrib.maplibregl-compact': {
            backgroundColor: theme.palette.background.paper,
          },
          // The folded corner's "i" is a black glyph drawn as a picture; on the
          // dark surface it is turned light.
          ...(theme.palette.mode === 'dark' && {
            '.maplibregl-map .maplibregl-ctrl-attrib-button': { filter: 'invert(1)' },
          }),
        }),
      },
    },
  });
}
