// ═══════════════════════════════════════════════════════════════
//  App-wide theme system – Dual palettes (Dark / Light) + MUI theme
// ═══════════════════════════════════════════════════════════════

import { alpha, createTheme, type Theme } from '@mui/material/styles';
import { DARK, LIGHT, type Tokens } from './tokens';

// The steps a band, a header or an opened card sits off the paper by (#2774), the `wash` and
// `washStrong` tokens. MUI's `grey.*` is the same light grey in both themes, and words on it are lost
// in the dark one.
declare module '@mui/material/styles' {
  interface TypeBackground {
    /** One step off the paper: an opened card in a list. */
    shade50: string;
    /** Two steps: a header band, a strip of rows, the ground a picture is letterboxed on. */
    shade100: string;
    /** Three steps: a band under the pointer. */
    shade200: string;
    /** What opens over the page: a menu, a dialog, a hover card. */
    raised: string;
  }
  interface Palette {
    /** The ring round what the keyboard is on. */
    focus: string;
    /** The word New, on its tint. */
    fresh: { main: string; tint: string };
  }
  interface PaletteOptions {
    focus: string;
    fresh: { main: string; tint: string };
  }
}

// ── Font tokens (shared) ───────────────────────────────────────
const font = {
  ui:      '"Alegreya Sans", sans-serif',
  mono:    '"JetBrains Mono", monospace',
} as const;

// ── The palettes the world-view editor reads ───────────────────
/** A panel's and a page's colours, as the editor's components name them, from one theme's tokens. */
function editorPalette(t: Tokens) {
  return {
    dark: {
      bg:        t.ground,
      bgHover:   t.wash,
      bgSelected:t.washStrong,
      bgInput:   t.panel,
      border:    t.line,
      borderSub: t.line,
      text:      t.ink,
      textMuted: t.inkSoft,
      textBright:t.ink,
    },
    light: {
      bg:        t.ground,
      surface:   t.panel,
      border:    t.line,
      text:      t.ink,
      textMuted: t.inkSoft,
    },
    accent: {
      primary:      t.ink,
      primaryDim:   alpha(t.ink, 0.08),
      primaryHover: t.inkHover,
      danger:       t.error,
      dangerHover:  t.error,
      warning:      t.warning,
      success:      t.been,
    },
    font,
  } as const;
}

export const lightPalette = editorPalette(LIGHT);
export const darkPalette = editorPalette(DARK);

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

const FACE = '"Alegreya Sans", "Helvetica", "Arial", sans-serif';
/** The face of a page's title: the region or the place that is open (ADR-0324). It has one weight. */
const TITLE = { fontFamily: '"Atlas Serif", "Georgia", serif', fontWeight: 400 } as const;

/** Create a full MUI theme that reacts to the current mode */
export function createAppTheme(mode: ThemeMode) {
  const t = mode === 'light' ? LIGHT : DARK;
  return createTheme({
    palette: {
      mode,
      // The one main button of a screen, a link, a chosen tab: ink. Colour is
      // kept for what it says, so nothing turns green by accident (ADR-0314).
      primary: { main: t.ink, light: t.washStrong, dark: t.inkHover, contrastText: t.panel },
      secondary: { main: t.inkSoft, contrastText: t.panel },
      focus: t.focus,
      fresh: { main: t.fresh, tint: t.freshTint },
      background: {
        default: t.ground,
        paper: t.panel,
        shade50: t.wash,
        shade100: t.wash,
        shade200: t.washStrong,
        raised: t.raised,
      },
      text: { primary: t.ink, secondary: t.inkSoft, disabled: t.inkFaint },
      divider: t.line,
      // `light` is the tint words stand on. MUI would work it out as a lighter shade of `main`,
      // on which neither the ink nor white reads.
      error: { main: t.error, light: t.errorTint, contrastText: t.onError },
      warning: { main: t.warning, light: t.warningTint, contrastText: t.panel },
      info: { main: t.info, light: t.infoTint, contrastText: t.panel },
      // The green of "I was here" (ADR-0314): a ticked place, a visited region.
      // A traveller's screen uses it for nothing else, a saved form included.
      success: { main: t.been, light: t.beenTint, dark: t.beenHover, contrastText: t.onBeen },
    },
    typography: {
      fontFamily: FACE,
      fontWeightRegular: 500,
      fontWeightMedium: 600,
      fontWeightBold: 700,
      h1: TITLE,
      h2: TITLE,
      h3: TITLE,
      h4: TITLE,
      h5: TITLE,
      h6: { fontWeight: 700 },
      body2: { fontSize: '0.9375rem', lineHeight: 1.35 },
      caption: { fontSize: '0.8125rem', lineHeight: 1.4 },
      button: { fontWeight: 600 },
    },
    components: {
      // MUI works an alert's words out from `light` too: here they are ink on the tint, and the icon carries the hue.
      MuiAlert: {
        styleOverrides: {
          root: ({ theme, ownerState: { variant = 'standard', severity = 'success' } }) => (variant === 'filled' ? {} : {
            color: theme.palette.text.primary,
            ...(variant === 'standard' && { backgroundColor: theme.palette[severity].light }),
          }),
        },
      },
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
            // A button that holds bare words is set in the page's face, not the browser's own.
            fontFamily: FACE,
            '&.Mui-focusVisible': {
              outline: `3px solid ${theme.palette.focus}`,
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
          outlined: { borderColor: t.controlLine },
        },
      },
      // MUI writes the side of a switch that is not chosen in half-black in the light theme, which is too pale on the
      // page's ground, and in white in the dark one. Both themes take their grey for secondary words.
      MuiToggleButton: { styleOverrides: { root: { color: t.inkSoft } } },
      MuiTab: { styleOverrides: { root: { textTransform: 'none', fontSize: '1rem', fontWeight: 600 } } },
      // MUI lightens a dark paper by its elevation; here a surface is a token.
      MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
      MuiDialog: { styleOverrides: { paper: { backgroundColor: t.raised } } },
      MuiMenu: { styleOverrides: { paper: { backgroundColor: t.raised } } },
      MuiPopover: { styleOverrides: { paper: { backgroundColor: t.raised } } },
      MuiOutlinedInput: { styleOverrides: { notchedOutline: { borderColor: t.fieldLine } } },
      MuiCssBaseline: {
        styleOverrides: (theme: Theme) => ({
          body: {
            fontFamily: FACE,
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
          '.maplibregl-map .maplibregl-ctrl-group': {
            backgroundColor: theme.palette.background.paper,
            boxShadow: `0 0 0 1px ${theme.palette.divider}`,
            '& button + button': { borderTopColor: theme.palette.divider },
          },
          // The zoom's signs and the folded corner's "i" are black glyphs drawn as pictures; on the
          // dark surface they are turned light.
          ...(theme.palette.mode === 'dark' && {
            '.maplibregl-map .maplibregl-ctrl-attrib-button, .maplibregl-map .maplibregl-ctrl-icon': { filter: 'invert(1)' },
          }),
        }),
      },
    },
  });
}
