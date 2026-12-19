import { alpha, createTheme, type Theme } from '@mui/material/styles'

declare module '@mui/material/styles' {
  interface Palette {
    shell: { header: string; sidebar: string; console: string; consoleText: string; code: string }
  }
  interface PaletteOptions {
    shell?: { header: string; sidebar: string; console: string; consoleText: string; code: string }
  }
}

export const MONO = '"Cascadia Mono", "Cascadia Code", Consolas, "SF Mono", Menlo, "DejaVu Sans Mono", monospace'

export function makeTheme(mode: 'light' | 'dark', labels: { close: string }, direction: 'ltr' | 'rtl'): Theme {
  const dark = mode === 'dark'
  const primary = dark ? '#6d8bff' : '#3456e0'
  return createTheme({
    direction,
    palette: {
      mode,
      primary: { main: primary },
      success: { main: dark ? '#3ecf8e' : '#13a36b' },
      error: { main: dark ? '#ff6b6b' : '#d92d2d' },
      warning: { main: dark ? '#f5b84a' : '#c77700' },
      background: {
        default: dark ? '#14161b' : '#f4f5f8',
        paper: dark ? '#1b1e25' : '#ffffff'
      },
      text: {
        primary: dark ? '#e6e8ee' : '#1f2330',
        secondary: dark ? '#9aa1b1' : '#5d6475'
      },
      divider: dark ? 'rgba(255,255,255,0.08)' : 'rgba(16,24,40,0.10)',
      shell: {
        header: dark ? '#101216' : '#ffffff',
        sidebar: dark ? '#171a20' : '#fafbfc',
        console: dark ? '#0c0e12' : '#1b1e25',
        consoleText: '#d7dae3',
        code: dark ? '#12151a' : '#f1f3f7'
      }
    },
    shape: { borderRadius: 8 },
    typography: {
      fontFamily: '"Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, "Inter", Roboto, "Helvetica Neue", Arial, sans-serif',
      fontSize: 13,
      h5: { fontWeight: 600, fontSize: '1.4rem' },
      h6: { fontWeight: 600, fontSize: '1.05rem' },
      subtitle2: { fontWeight: 600 },
      button: { textTransform: 'none', fontWeight: 600 }
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: (theme: Theme) => ({
          '*::-webkit-scrollbar': { width: 10, height: 10 },
          '*::-webkit-scrollbar-thumb': {
            backgroundColor: alpha(theme.palette.text.primary, 0.18),
            borderRadius: 8,
            border: '2px solid transparent',
            backgroundClip: 'content-box'
          },
          '*::-webkit-scrollbar-track': { background: 'transparent' }
        })
      },
      MuiAlert: {
        defaultProps: { closeText: labels.close }
      },
      MuiPaper: {
        defaultProps: { elevation: 0 },
        styleOverrides: { root: { backgroundImage: 'none' } }
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { borderRadius: 6 } }
      },
      MuiTableCell: {
        styleOverrides: {
          root: ({ theme }) => ({ borderBottom: `1px solid ${theme.palette.divider}`, padding: '10px 12px' }),
          head: ({ theme }) => ({
            fontSize: 12,
            fontWeight: 600,
            color: theme.palette.text.secondary,
            backgroundColor: theme.palette.background.paper,
            whiteSpace: 'nowrap'
          })
        }
      },
      MuiTooltip: {
        defaultProps: { arrow: true, enterDelay: 400 }
      },
      MuiChip: {
        styleOverrides: { root: { fontWeight: 600 } }
      },
      MuiDialog: {
        styleOverrides: { paper: ({ theme }) => ({ border: `1px solid ${theme.palette.divider}` }) }
      },
      MuiTab: {
        styleOverrides: { root: { textTransform: 'none', fontWeight: 600, minHeight: 44 } }
      },
      MuiTabs: {
        styleOverrides: { root: { minHeight: 44 } }
      }
    }
  })
}
