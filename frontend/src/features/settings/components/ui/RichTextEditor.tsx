import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  Link as LinkIcon,
  Undo2,
  Redo2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  RemoveFormatting,
  Minus,
  ChevronDown,
} from 'lucide-react';
import { getTextStats, normalizeContentToHtml, sanitizeRichHtml } from '../../utils/richText';

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  minHeight?: number;
}

type BlockFormat = 'P' | 'H1' | 'H2' | 'H3' | 'BLOCKQUOTE';

export function RichTextEditor({ value, onChange, minHeight = 360 }: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const isInternalChange = useRef(false);

  const [blockFormat, setBlockFormat] = useState<BlockFormat>('P');
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    ul: false,
    ol: false,
    alignLeft: true,
    alignCenter: false,
    alignRight: false,
  });
  const [showLinkPrompt, setShowLinkPrompt] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');

  // Sync external initial value into contentEditable once or when externally reset
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (isInternalChange.current) {
      isInternalChange.current = false;
      return;
    }
    const normalized = normalizeContentToHtml(value);
    if (el.innerHTML !== normalized) {
      el.innerHTML = normalized || '<p><br></p>';
    }
  }, [value]);

  const updateToolbarState = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    if (!el.contains(sel.anchorNode)) return;

    savedRangeRef.current = sel.getRangeAt(0).cloneRange();

    const blockVal = (document.queryCommandValue('formatBlock') || '').toUpperCase().replace(/[<>]/g, '');
    if (blockVal === 'H1' || blockVal === 'H2' || blockVal === 'H3' || blockVal === 'BLOCKQUOTE') {
      setBlockFormat(blockVal);
    } else {
      setBlockFormat('P');
    }

    setActiveFormats({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
      strike: document.queryCommandState('strikeThrough'),
      ul: document.queryCommandState('insertUnorderedList'),
      ol: document.queryCommandState('insertOrderedList'),
      alignLeft: document.queryCommandState('justifyLeft'),
      alignCenter: document.queryCommandState('justifyCenter'),
      alignRight: document.queryCommandState('justifyRight'),
    });
  }, []);

  useEffect(() => {
    document.addEventListener('selectionchange', updateToolbarState);
    return () => document.removeEventListener('selectionchange', updateToolbarState);
  }, [updateToolbarState]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    isInternalChange.current = true;
    const cleaned = sanitizeRichHtml(el.innerHTML);
    onChange(cleaned);
  };

  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const runCommand = (command: string, commandValue?: string) => {
    restoreSelection();
    document.execCommand('defaultParagraphSeparator', false, 'p');
    document.execCommand(command, false, commandValue);
    emitChange();
    updateToolbarState();
  };

  const handleBlockChange = (tag: BlockFormat) => {
    restoreSelection();
    document.execCommand('formatBlock', false, `<${tag}>`);
    emitChange();
    updateToolbarState();
  };

  const handleOpenLink = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
    setLinkUrl('https://');
    setShowLinkPrompt(true);
  };

  const handleInsertLink = () => {
    const url = linkUrl.trim();
    if (url && /^https?:\/\/.+|^mailto:.+/i.test(url)) {
      restoreSelection();
      document.execCommand('createLink', false, url);
      emitChange();
    }
    setShowLinkPrompt(false);
    setLinkUrl('');
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const html = e.clipboardData.getData('text/html');
    if (html) {
      e.preventDefault();
      const safe = sanitizeRichHtml(html);
      document.execCommand('insertHTML', false, safe);
      emitChange();
    }
  };

  const stats = getTextStats(value);

  const toolbarBtnClass = (active = false) =>
    `p-1.5 rounded-md transition cursor-pointer ${
      active
        ? 'bg-[#007e3a]/12 text-[#007e3a] dark:bg-emerald-500/20 dark:text-emerald-400'
        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 hover:text-slate-900 dark:hover:text-white'
    }`;

  return (
    <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 overflow-hidden shadow-xs focus-within:border-[#007e3a] focus-within:ring-2 focus-within:ring-[#007e3a]/15 transition">
      {/* CKEditor-style Sticky Toolbar */}
      <div className="flex flex-wrap items-center gap-1 px-2.5 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 select-none">
        {/* Undo / Redo */}
        <div className="flex items-center gap-0.5 pr-1.5 border-r border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('undo');
            }}
            title="Undo"
            className={toolbarBtnClass()}
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('redo');
            }}
            title="Redo"
            className={toolbarBtnClass()}
          >
            <Redo2 className="h-4 w-4" />
          </button>
        </div>

        {/* Block Style Select */}
        <div className="relative pr-1.5 border-r border-slate-200 dark:border-slate-700">
          <select
            value={blockFormat}
            onChange={(e) => handleBlockChange(e.target.value as BlockFormat)}
            aria-label="Text style"
            className="h-7 pl-2.5 pr-7 rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 bg-transparent text-xs font-medium text-slate-700 dark:text-slate-200 appearance-none cursor-pointer focus:outline-none focus:bg-white dark:focus:bg-slate-800"
          >
            <option value="P">Paragraph</option>
            <option value="H1">Heading 1</option>
            <option value="H2">Heading 2</option>
            <option value="H3">Heading 3</option>
            <option value="BLOCKQUOTE">Block Quote</option>
          </select>
          <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        {/* Inline Marks */}
        <div className="flex items-center gap-0.5 px-1 border-r border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('bold');
            }}
            title="Bold"
            className={toolbarBtnClass(activeFormats.bold)}
          >
            <Bold className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('italic');
            }}
            title="Italic"
            className={toolbarBtnClass(activeFormats.italic)}
          >
            <Italic className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('underline');
            }}
            title="Underline"
            className={toolbarBtnClass(activeFormats.underline)}
          >
            <Underline className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('strikeThrough');
            }}
            title="Strikethrough"
            className={toolbarBtnClass(activeFormats.strike)}
          >
            <Strikethrough className="h-4 w-4" />
          </button>
        </div>

        {/* Lists */}
        <div className="flex items-center gap-0.5 px-1 border-r border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('insertUnorderedList');
            }}
            title="Bulleted List"
            className={toolbarBtnClass(activeFormats.ul)}
          >
            <List className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('insertOrderedList');
            }}
            title="Numbered List"
            className={toolbarBtnClass(activeFormats.ol)}
          >
            <ListOrdered className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              handleBlockChange(blockFormat === 'BLOCKQUOTE' ? 'P' : 'BLOCKQUOTE');
            }}
            title="Block Quote"
            className={toolbarBtnClass(blockFormat === 'BLOCKQUOTE')}
          >
            <Quote className="h-4 w-4" />
          </button>
        </div>

        {/* Alignment */}
        <div className="flex items-center gap-0.5 px-1 border-r border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('justifyLeft');
            }}
            title="Align Left"
            className={toolbarBtnClass(activeFormats.alignLeft)}
          >
            <AlignLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('justifyCenter');
            }}
            title="Align Center"
            className={toolbarBtnClass(activeFormats.alignCenter)}
          >
            <AlignCenter className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('justifyRight');
            }}
            title="Align Right"
            className={toolbarBtnClass(activeFormats.alignRight)}
          >
            <AlignRight className="h-4 w-4" />
          </button>
        </div>

        {/* Link, Divider, Clear Formatting */}
        <div className="flex items-center gap-0.5 pl-1">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              handleOpenLink();
            }}
            title="Insert Link"
            className={toolbarBtnClass(showLinkPrompt)}
          >
            <LinkIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('insertHorizontalRule');
            }}
            title="Horizontal Line"
            className={toolbarBtnClass()}
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand('removeFormat');
            }}
            title="Clear Formatting"
            className={toolbarBtnClass()}
          >
            <RemoveFormatting className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Inline Link Bar */}
      {showLinkPrompt && (
        <div className="flex items-center gap-2 px-3 py-2 bg-slate-50/90 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700">
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleInsertLink();
              } else if (e.key === 'Escape') {
                setShowLinkPrompt(false);
              }
            }}
            placeholder="https://"
            autoFocus
            className="flex-1 h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#007e3a]"
          />
          <button
            type="button"
            onClick={handleInsertLink}
            className="px-3 h-8 rounded-md bg-[#007e3a] hover:bg-[#00602d] text-white text-xs font-medium transition"
          >
            Apply
          </button>
          <button
            type="button"
            onClick={() => setShowLinkPrompt(false)}
            className="px-2.5 h-8 rounded-md text-xs text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Editable Document Canvas */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={emitChange}
        onPaste={handlePaste}
        onKeyUp={updateToolbarState}
        onMouseUp={updateToolbarState}
        style={{ minHeight }}
        className="rich-editor-canvas p-6 text-sm text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none overflow-y-auto max-h-[52vh] [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mt-4 [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-3.5 [&_h2]:mb-1.5 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-2.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-2.5 [&_li]:mb-1 [&_blockquote]:border-l-4 [&_blockquote]:border-[#007e3a]/50 [&_blockquote]:pl-4 [&_blockquote]:py-1 [&_blockquote]:my-3 [&_blockquote]:text-slate-600 [&_blockquote]:dark:text-slate-300 [&_blockquote]:italic [&_a]:text-[#007e3a] [&_a]:underline [&_hr]:my-4 [&_hr]:border-slate-200 [&_hr]:dark:border-slate-700"
      />

      {/* Footer Status */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-slate-50/70 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-400">
        <span>{stats.words} words</span>
        <span>{stats.chars} characters</span>
      </div>
    </div>
  );
}
