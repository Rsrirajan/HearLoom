import { parseDocument } from "htmlparser2";
import { textContent } from "domutils";
import type { ChildNode, Element } from "domhandler";
import { RawBlockInput, textToRawBlocks } from "../canonical/builder";

const IGNORED_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "svg",
  "iframe",
  "head",
  "meta",
  "link",
]);

const HEADING_MAP: Record<string, 1 | 2 | 3 | 4 | 5 | 6> = {
  h1: 1,
  h2: 2,
  h3: 3,
  h4: 4,
  h5: 5,
  h6: 6,
};

function isElement(node: ChildNode): node is Element {
  return node.type === "tag";
}

function cleanInlineWhitespace(str: string): string {
  return str.replace(/[ \t\f\v]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

/**
 * Deterministically walks an HTML/XHTML DOM tree and produces ordered structural
 * Canonical blocks (headings, paragraphs, list items, table rows, blockquotes, code)
 * without dropping text nodes.
 */
export function htmlToRawBlocks(html: string, xmlMode = false): RawBlockInput[] {
  const doc = parseDocument(html, { xmlMode, decodeEntities: true });
  const blocks: RawBlockInput[] = [];

  function walkNodes(nodes: ChildNode[]) {
    let inlineBuffer = "";

    const flushInline = () => {
      const cleaned = cleanInlineWhitespace(inlineBuffer);
      if (cleaned) {
        blocks.push({ type: "paragraph", text: cleaned });
      }
      inlineBuffer = "";
    };

    for (const node of nodes) {
      if (node.type === "text") {
        inlineBuffer += node.data;
        continue;
      }

      if (!isElement(node)) {
        continue;
      }

      const tag = node.name.toLowerCase();
      if (IGNORED_TAGS.has(tag)) {
        continue;
      }

      if (tag === "br") {
        inlineBuffer += "\n";
        continue;
      }

      if (tag in HEADING_MAP) {
        flushInline();
        const txt = cleanInlineWhitespace(textContent(node));
        if (txt) {
          blocks.push({
            type: "heading",
            headingLevel: HEADING_MAP[tag],
            text: txt,
          });
        }
        continue;
      }

      if (tag === "p") {
        flushInline();
        const txt = cleanInlineWhitespace(textContent(node));
        if (txt) {
          blocks.push({ type: "paragraph", text: txt });
        }
        continue;
      }

      if (tag === "li") {
        flushInline();
        const txt = cleanInlineWhitespace(textContent(node));
        if (txt) {
          blocks.push({ type: "list_item", text: `• ${txt}` });
        }
        continue;
      }

      if (tag === "blockquote") {
        flushInline();
        const txt = cleanInlineWhitespace(textContent(node));
        if (txt) {
          blocks.push({ type: "blockquote", text: txt });
        }
        continue;
      }

      if (tag === "pre") {
        flushInline();
        const txt = textContent(node).trim();
        if (txt) {
          blocks.push({ type: "code", text: txt });
        }
        continue;
      }

      if (tag === "tr") {
        flushInline();
        const cells = node.children
          .filter((c): c is Element => isElement(c) && (c.name === "td" || c.name === "th"))
          .map((c) => cleanInlineWhitespace(textContent(c)))
          .filter(Boolean);
        if (cells.length > 0) {
          blocks.push({ type: "table_row", text: cells.join(" | ") });
        }
        continue;
      }

      if (
        tag === "div" ||
        tag === "section" ||
        tag === "article" ||
        tag === "main" ||
        tag === "body" ||
        tag === "html" ||
        tag === "header" ||
        tag === "footer" ||
        tag === "ul" ||
        tag === "ol" ||
        tag === "table" ||
        tag === "thead" ||
        tag === "tbody"
      ) {
        flushInline();
        walkNodes(node.children);
        continue;
      }

      // Inline element (span, strong, em, a, code, etc.)
      inlineBuffer += ` ${textContent(node)} `;
    }

    flushInline();
  }

  walkNodes(doc.children);

  if (blocks.length === 0) {
    const rawFallback = textContent(doc).trim();
    if (rawFallback) {
      return textToRawBlocks(rawFallback, false);
    }
  }

  return blocks;
}
