import { DocumentBlock } from './types';

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'CANVAS', 'IFRAME', 'TEMPLATE', 'HEAD']);

/**
 * Parses arbitrary HTML safely via DOMParser (never executes scripts or attaches to DOM)
 * and extracts structured blocks for PDF generation and clean readable text.
 */
export function parseHtmlToBlocks(html: string): DocumentBlock[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const root = doc.body || doc.documentElement;
  const blocks: DocumentBlock[] = [];

  const cleanText = (value: string): string =>
    value.replace(/\u00a0/g, ' ').replace(/[ \t\r\n]+/g, ' ').trim();

  const walk = (node: Node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (SKIP_TAGS.has(tag)) return;

    if (/^H[1-6]$/.test(tag)) {
      const text = cleanText(el.textContent || '');
      if (text) {
        blocks.push({
          type: 'heading',
          level: Math.min(4, parseInt(tag[1], 10)),
          text,
          bold: true,
        });
      }
      return;
    }

    if (tag === 'HR') {
      blocks.push({ type: 'hr', text: '' });
      return;
    }

    if (tag === 'PRE') {
      const text = (el.textContent || '').replace(/\r\n/g, '\n').trimEnd();
      if (text) {
        blocks.push({ type: 'code', text });
      }
      return;
    }

    if (tag === 'BLOCKQUOTE') {
      const text = cleanText(el.textContent || '');
      if (text) {
        blocks.push({ type: 'blockquote', text, italic: true });
      }
      return;
    }

    if (tag === 'UL' || tag === 'OL') {
      const ordered = tag === 'OL';
      let index = 1;
      for (const child of Array.from(el.children)) {
        if (child.tagName.toUpperCase() === 'LI') {
          const text = cleanText(child.textContent || '');
          if (text) {
            blocks.push({
              type: 'list-item',
              text,
              ordered,
              index: ordered ? index : undefined,
            });
            index += 1;
          }
        }
      }
      return;
    }

    if (tag === 'TABLE') {
      const rows = Array.from(el.querySelectorAll('tr'));
      for (const row of rows) {
        const cells = Array.from(row.querySelectorAll('th, td')).map((cell) =>
          cleanText(cell.textContent || '')
        );
        if (cells.some(Boolean)) {
          blocks.push({
            type: 'table-row',
            cells,
            text: cells.join(' | '),
          });
        }
      }
      return;
    }

    if (tag === 'P') {
      const text = cleanText(el.textContent || '');
      if (text) {
        const hasOnlyStrong =
          el.children.length === 1 &&
          (el.children[0].tagName.toUpperCase() === 'STRONG' ||
            el.children[0].tagName.toUpperCase() === 'B') &&
          cleanText(el.children[0].textContent || '') === text;
        blocks.push({ type: 'paragraph', text, bold: hasOnlyStrong });
      }
      return;
    }

    // Container nodes: recurse if they hold block children, otherwise emit text
    const hasBlockChild = Array.from(el.children).some((child) =>
      /^(H[1-6]|P|DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|UL|OL|LI|TABLE|BLOCKQUOTE|PRE|HR|BR|ASIDE|NAV)$/.test(
        child.tagName.toUpperCase()
      )
    );

    if (hasBlockChild) {
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE) {
          walk(child);
        } else if (child.nodeType === Node.TEXT_NODE) {
          const t = cleanText(child.textContent || '');
          if (t) blocks.push({ type: 'paragraph', text: t });
        }
      }
    } else {
      const text = cleanText(el.textContent || '');
      if (text) {
        blocks.push({ type: 'paragraph', text });
      }
    }
  };

  if (root) {
    for (const child of Array.from(root.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        walk(child);
      } else if (child.nodeType === Node.TEXT_NODE) {
        const t = cleanText(child.textContent || '');
        if (t) blocks.push({ type: 'paragraph', text: t });
      }
    }
  }

  return blocks;
}

export function blocksToPlainText(blocks: DocumentBlock[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.type === 'hr') {
      lines.push('---');
    } else if (block.type === 'list-item') {
      lines.push(block.ordered ? `${block.index ?? 1}. ${block.text}` : `• ${block.text}`);
    } else if (block.type === 'table-row') {
      lines.push((block.cells || [block.text]).join('\t'));
    } else if (block.type === 'blockquote') {
      lines.push(`> ${block.text}`);
    } else {
      lines.push(block.text);
    }
  }
  return lines.join('\n\n').trim();
}

export function plainTextToBlocks(text: string): DocumentBlock[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  return lines.map((line) => ({
    type: 'paragraph',
    text: line,
  }));
}

export function sanitizeHtmlForPreview(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  doc.querySelectorAll('script, style, iframe, object, embed, link, meta').forEach((el) => el.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith('on')) {
        el.removeAttribute(attr.name);
      }
      if (
        (attr.name.toLowerCase() === 'href' || attr.name.toLowerCase() === 'src') &&
        /^\s*javascript:/i.test(attr.value)
      ) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return doc.body ? doc.body.innerHTML : '';
}
