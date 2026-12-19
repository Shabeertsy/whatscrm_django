const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'h1',
  'h2',
  'h3',
  'h4',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'a',
  'div',
  'span',
]);

const ALLOWED_ALIGN = new Set(['left', 'center', 'right', 'justify']);

/**
 * Sanitize rich HTML so only safe formatting tags/attributes are preserved.
 */
export function sanitizeRichHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  if (typeof DOMParser === 'undefined') return rawHtml;

  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');

  const cleanNode = (node: Node): void => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        const tag = el.tagName.toLowerCase();

        if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'embed') {
          el.remove();
          continue;
        }

        if (!ALLOWED_TAGS.has(tag)) {
          // Unwrap unknown elements but keep their sanitized children
          cleanNode(el);
          const frag = doc.createDocumentFragment();
          while (el.firstChild) {
            frag.appendChild(el.firstChild);
          }
          el.replaceWith(frag);
          continue;
        }

        // Strip disallowed attributes
        const attrs = Array.from(el.attributes);
        for (const attr of attrs) {
          const name = attr.name.toLowerCase();
          if (tag === 'a' && name === 'href') {
            const val = attr.value.trim();
            if (!/^https?:\/\//i.test(val) && !/^mailto:/i.test(val) && !val.startsWith('#')) {
              el.removeAttribute(attr.name);
            } else {
              el.setAttribute('target', '_blank');
              el.setAttribute('rel', 'noopener noreferrer');
            }
          } else if (name === 'style') {
            const align = el.style.textAlign?.toLowerCase();
            el.removeAttribute('style');
            if (align && ALLOWED_ALIGN.has(align)) {
              el.style.textAlign = align;
            }
          } else if (tag === 'a' && (name === 'target' || name === 'rel')) {
            // handled above
          } else {
            el.removeAttribute(attr.name);
          }
        }

        cleanNode(el);
      } else if (child.nodeType === Node.COMMENT_NODE) {
        child.parentNode?.removeChild(child);
      }
    }
  };

  cleanNode(doc.body);
  return doc.body.innerHTML;
}

/**
 * Convert plain text (legacy items without HTML tags) into clean <p> blocks
 * for editing/rendering in the rich text editor.
 */
export function normalizeContentToHtml(content: string): string {
  if (!content) return '';
  const trimmed = content.trim();
  if (!trimmed) return '';
  if (/<[a-z][\s\S]*>/i.test(trimmed)) {
    return sanitizeRichHtml(trimmed);
  }
  const paragraphs = trimmed.split(/\n{2,}/);
  return paragraphs
    .map((p) => {
      const escaped = p
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br>');
      return `<p>${escaped}</p>`;
    })
    .join('');
}

/**
 * Extract clean readable plain text from rich HTML (for card previews & clipboard copy).
 */
export function htmlToPlainText(content: string): string {
  if (!content) return '';
  if (!/<[a-z][\s\S]*>/i.test(content)) return content;
  if (typeof DOMParser === 'undefined') return content.replace(/<[^>]+>/g, ' ').trim();

  const doc = new DOMParser().parseFromString(content, 'text/html');
  const lines: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      lines.push(node.textContent || '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'br') {
      lines.push('\n');
      return;
    }
    if (tag === 'hr') {
      lines.push('\n---\n');
      return;
    }
    if (tag === 'li') {
      const parentTag = el.parentElement?.tagName.toLowerCase();
      if (parentTag === 'ol') {
        const index = Array.from(el.parentElement?.children || []).indexOf(el) + 1;
        lines.push(`${index}. `);
      } else {
        lines.push('• ');
      }
      Array.from(el.childNodes).forEach(walk);
      lines.push('\n');
      return;
    }

    Array.from(el.childNodes).forEach(walk);

    if (['p', 'div', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'ul', 'ol'].includes(tag)) {
      lines.push('\n');
    }
  };

  Array.from(doc.body.childNodes).forEach(walk);
  return lines
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function getTextStats(content: string): { words: number; chars: number } {
  const text = htmlToPlainText(content);
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
  return { words, chars: text.length };
}

