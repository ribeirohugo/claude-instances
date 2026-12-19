import { Box, Typography } from '@mui/material'
import { useMemo, type ReactNode } from 'react'
import { parseMarkdown, type Inline } from '../markdown'
import { MONO } from '../theme'
import { CommandBox } from './common'

function Inlines({ content }: { content: Inline[] }): ReactNode {
  return content.map((c, i) => {
    if (c.type === 'bold') return <strong key={i}>{c.text}</strong>
    if (c.type === 'code') {
      return (
        <Box key={i} component="code" dir="ltr" sx={{ fontFamily: MONO, fontSize: '0.9em', bgcolor: 'shell.code', borderRadius: 0.5, px: 0.5, py: 0.125 }}>
          {c.text}
        </Box>
      )
    }
    return c.text
  })
}

/** An answer of the assistant. Plain text in React elements: no HTML, no links. */
export function Markdown({ text }: { text: string }): ReactNode {
  const blocks = useMemo(() => parseMarkdown(text), [text])
  return (
    <Box sx={{ overflowWrap: 'anywhere', '& > *:not(:last-child)': { mb: 1 } }}>
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'code':
            return <CommandBox key={i} command={b.text} prompt="" />
          case 'list':
            return (
              <Box key={i} component={b.ordered ? 'ol' : 'ul'} sx={{ m: 0, pl: 2.5, typography: 'body2', '& li': { mb: 0.25 } }}>
                {b.items.map((item, n) => (
                  <li key={n}>
                    <Inlines content={item} />
                  </li>
                ))}
              </Box>
            )
          default:
            return (
              <Typography key={i} variant="body2" sx={{ whiteSpace: 'pre-line', fontWeight: b.type === 'heading' ? 600 : undefined }}>
                <Inlines content={b.content} />
              </Typography>
            )
        }
      })}
    </Box>
  )
}
