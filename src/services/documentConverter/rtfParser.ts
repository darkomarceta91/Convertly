import { DocumentBlock } from './types';

// Minimal Windows-1252 high-byte lookup (0x80..0x9F) for RTF \'xx escapes
const WIN1252_EXTRA: Record<number, string> = {
  0x80: '\u20AC', 0x82: '\u201A', 0x83: '\u0192', 0x84: '\u201E', 0x85: '\u2026',
  0x86: '\u2020', 0x87: '\u2021', 0x88: '\u02C6', 0x89: '\u2030', 0x8a: '\u0160',
  0x8b: '\u2039', 0x8c: '\u0152', 0x8e: '\u017D', 0x91: '\u2018', 0x92: '\u2019',
  0x93: '\u201C', 0x94: '\u201D', 0x95: '\u2022', 0x96: '\u2013', 0x97: '\u2014',
  0x98: '\u02DC', 0x99: '\u2122', 0x9a: '\u0161', 0x9b: '\u203A', 0x9c: '\u0153',
  0x9e: '\u017E', 0x9f: '\u0178',
};

function decodeByte(byte: number): string {
  if (byte >= 0x80 && byte <= 0x9f && WIN1252_EXTRA[byte]) {
    return WIN1252_EXTRA[byte];
  }
  return String.fromCharCode(byte);
}

const IGNORABLE_DESTINATIONS = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'object',
  'fldinst',
  'header',
  'footer',
  'headerl',
  'headerr',
  'footerl',
  'footerr',
  'footnote',
  'annotation',
  'xmlnstbl',
  'listtable',
  'listoverridetable',
  'rsidtbl',
  'generator',
  'datafield',
  'themedata',
  'colorschememapping',
  'datastore',
  'latentstyles',
  'mmathPr',
  'panose',
]);

interface RtfState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  ignore: boolean;
  uc: number;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface ParsedRtfDocument {
  text: string;
  html: string;
  blocks: DocumentBlock[];
}

/**
 * Pure TypeScript RTF parser that extracts clean readable text, semantic blocks,
 * and safe escaped HTML without relying on remote services or raw HTML injection.
 */
export function parseRtf(rtfInput: string): ParsedRtfDocument {
  if (!rtfInput || !rtfInput.trimStart().startsWith('{\\rtf')) {
    throw new Error('This file does not appear to be a valid RTF document (missing {\\rtf header).');
  }

  const stack: RtfState[] = [];
  let state: RtfState = { bold: false, italic: false, underline: false, ignore: false, uc: 1 };

  interface Span {
    text: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
  }

  const paragraphs: Span[][] = [[]];

  const appendChar = (ch: string) => {
    if (state.ignore || !ch) return;
    const current = paragraphs[paragraphs.length - 1];
    const last = current[current.length - 1];
    if (
      last &&
      last.bold === state.bold &&
      last.italic === state.italic &&
      last.underline === state.underline
    ) {
      last.text += ch;
    } else {
      current.push({
        text: ch,
        bold: state.bold,
        italic: state.italic,
        underline: state.underline,
      });
    }
  };

  const newParagraph = () => {
    if (state.ignore) return;
    paragraphs.push([]);
  };

  let i = 0;
  const len = rtfInput.length;

  while (i < len) {
    const ch = rtfInput[i];

    if (ch === '{') {
      stack.push({ ...state });
      i += 1;
      continue;
    }

    if (ch === '}') {
      state = stack.pop() || { bold: false, italic: false, underline: false, ignore: false, uc: 1 };
      i += 1;
      continue;
    }

    if (ch === '\\') {
      i += 1;
      if (i >= len) break;
      const next = rtfInput[i];

      // Ignorable destination marker \*
      if (next === '*') {
        state.ignore = true;
        i += 1;
        continue;
      }

      // Escaped literal characters
      if (next === '\\' || next === '{' || next === '}') {
        appendChar(next);
        i += 1;
        continue;
      }

      // Non-breaking space / optional hyphen / line break
      if (next === '~') {
        appendChar(' ');
        i += 1;
        continue;
      }
      if (next === '-') {
        i += 1;
        continue;
      }
      if (next === '_') {
        appendChar('-');
        i += 1;
        continue;
      }
      if (next === '\n' || next === '\r') {
        newParagraph();
        i += 1;
        continue;
      }

      // Hex escape \'xx
      if (next === "'") {
        const hex = rtfInput.slice(i + 1, i + 3);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          appendChar(decodeByte(parseInt(hex, 16)));
          i += 3;
          continue;
        }
        i += 1;
        continue;
      }

      // Control word: letters + optional signed integer + optional single space delimiter
      const wordMatch = /^[a-zA-Z]+/.exec(rtfInput.slice(i));
      if (!wordMatch) {
        i += 1;
        continue;
      }
      const word = wordMatch[0];
      i += word.length;

      let param: number | null = null;
      const numMatch = /^-?\d+/.exec(rtfInput.slice(i));
      if (numMatch) {
        param = parseInt(numMatch[0], 10);
        i += numMatch[0].length;
      }

      if (i < len && rtfInput[i] === ' ') {
        i += 1;
      }

      if (IGNORABLE_DESTINATIONS.has(word)) {
        state.ignore = true;
        continue;
      }

      if (word === 'uc' && param !== null) {
        state.uc = Math.max(0, param);
        continue;
      }

      if (word === 'u' && param !== null) {
        const codePoint = param < 0 ? param + 65536 : param;
        appendChar(String.fromCharCode(codePoint));
        // Skip fallback replacement characters specified by \uc
        let skip = state.uc;
        while (skip > 0 && i < len) {
          if (rtfInput[i] === '\\' && rtfInput[i + 1] === "'") {
            i += 4;
          } else if (rtfInput[i] === '\\') {
            break;
          } else {
            i += 1;
          }
          skip -= 1;
        }
        continue;
      }

      if (state.ignore) continue;

      switch (word) {
        case 'par':
        case 'sect':
          newParagraph();
          break;
        case 'line':
          appendChar('\n');
          break;
        case 'tab':
          appendChar('\t');
          break;
        case 'emdash':
          appendChar('\u2014');
          break;
        case 'endash':
          appendChar('\u2013');
          break;
        case 'lquote':
          appendChar('\u2018');
          break;
        case 'rquote':
          appendChar('\u2019');
          break;
        case 'ldblquote':
          appendChar('\u201C');
          break;
        case 'rdblquote':
          appendChar('\u201D');
          break;
        case 'bullet':
          appendChar('\u2022 ');
          break;
        case 'b':
          state.bold = param !== 0;
          break;
        case 'i':
          state.italic = param !== 0;
          break;
        case 'ul':
          state.underline = param !== 0;
          break;
        case 'ulnone':
          state.underline = false;
          break;
        case 'plain':
          state.bold = false;
          state.italic = false;
          state.underline = false;
          break;
        default:
          break;
      }
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }

    appendChar(ch);
    i += 1;
  }

  const cleanParas = paragraphs
    .map((spans) => spans.filter((s) => s.text.length > 0))
    .filter((spans) => spans.some((s) => s.text.trim().length > 0));

  const blocks: DocumentBlock[] = cleanParas.map((spans) => {
    const joined = spans.map((s) => s.text).join('').replace(/[ \t]+\n/g, '\n').trim();
    const allBold = spans.every((s) => !s.text.trim() || s.bold);
    return {
      type: allBold && joined.length > 0 && joined.length <= 90 ? 'heading' : 'paragraph',
      level: allBold && joined.length <= 90 ? 2 : undefined,
      text: joined,
      bold: allBold,
    };
  });

  const text = cleanParas
    .map((spans) => spans.map((s) => s.text).join('').trimEnd())
    .join('\n\n')
    .trim();

  const htmlBody = cleanParas
    .map((spans) => {
      const inner = spans
        .map((s) => {
          let content = escapeHtml(s.text).replace(/\n/g, '<br />');
          if (s.bold) content = `<strong>${content}</strong>`;
          if (s.italic) content = `<em>${content}</em>`;
          if (s.underline) content = `<u>${content}</u>`;
          return content;
        })
        .join('');
      return `<p>${inner}</p>`;
    })
    .join('\n');

  const html = wrapStandaloneHtml('Converted RTF Document', htmlBody);

  return { text, html, blocks };
}

export function wrapStandaloneHtml(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111113; line-height: 1.65; max-width: 760px; margin: 2.5rem auto; padding: 0 1.25rem; background: #FAF9F7; }
  h1, h2, h3, h4 { line-height: 1.25; margin-top: 1.6em; margin-bottom: 0.5em; }
  p { margin: 0 0 1em; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; }
  th, td { border: 1px solid #d4d4d8; padding: 0.45rem 0.65rem; text-align: left; }
  pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #f1f0ed; }
  pre { padding: 0.75rem 1rem; border-radius: 8px; overflow-x: auto; }
  blockquote { border-left: 3px solid #0057FF; margin: 1em 0; padding-left: 1em; color: #52525b; }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}
