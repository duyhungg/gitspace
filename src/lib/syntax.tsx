import React from "react";

const KEYWORDS = new Set([
  // Rust / C / Go / TS / JS / Python / Java / C#
  "fn", "pub", "mod", "use", "crate", "super", "self", "Self", "let", "mut", "const",
  "static", "struct", "enum", "impl", "trait", "where", "for", "in", "while", "loop",
  "if", "else", "match", "return", "async", "await", "move", "ref", "type", "as",
  "unsafe", "extern", "dyn", "break", "continue", "true", "false", "null", "undefined",
  "import", "export", "from", "default", "function", "class", "interface", "extends",
  "implements", "new", "try", "catch", "finally", "throw", "typeof", "instanceof",
  "void", "delete", "switch", "case", "var", "def", "elif", "except", "lambda", "with",
  "yield", "pass", "None", "True", "False", "package", "func", "defer", "go", "select",
  "chan", "map", "range", "fallthrough", "public", "private", "protected", "readonly",
]);

const TOKEN_REGEX =
  /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Z][A-Za-z0-9_]*\b|\b[a-z_][A-Za-z0-9_]*\b)/gm;

/**
 * Fast, dependency-free single-line syntax highlighter for Diff and Blame code cells.
 */
export function highlightCodeLine(line: string): React.ReactNode {
  if (!line || line.length > 600) {
    return line;
  }

  const trimmed = line.trimStart();
  if (trimmed.startsWith("//") || (trimmed.startsWith("#") && !trimmed.startsWith("#["))) {
    return <span className="tok-comment">{line}</span>;
  }

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  TOKEN_REGEX.lastIndex = 0;

  while ((match = TOKEN_REGEX.exec(line)) !== null) {
    const idx = match.index;
    if (idx > lastIndex) {
      parts.push(line.slice(lastIndex, idx));
    }
    const token = match[0];
    let cls = "";

    if (token.startsWith("//") || token.startsWith("#")) {
      cls = "tok-comment";
    } else if (
      token.startsWith('"') ||
      token.startsWith("'") ||
      token.startsWith("`")
    ) {
      cls = "tok-string";
    } else if (/^\d/.test(token)) {
      cls = "tok-number";
    } else if (KEYWORDS.has(token)) {
      cls = "tok-keyword";
    } else if (/^[A-Z]/.test(token)) {
      cls = "tok-type";
    }

    if (cls) {
      parts.push(
        <span key={idx} className={cls}>
          {token}
        </span>
      );
    } else {
      parts.push(token);
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex === 0) {
    return line;
  }
  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}
