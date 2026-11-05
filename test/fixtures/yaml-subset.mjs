// Reads the block YAML of the repository's deploy files and workflow headers as data: nested
// mappings, `- ` sequences (also of mappings), [a, b] flow lists, quoted and plain scalars and
// comments. Scalars stay strings. Anything else (block scalars, anchors, {} maps, tabs) is
// refused, so a file outside the subset fails loudly instead of parsing wrong.
const QUOTED = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s*(?:#.*)?$/;
const scalar = value => {
  // A comment starts at " #" after a plain value or after the closing quote.
  const text = QUOTED.exec(value)?.[1] ?? value.replace(/\s+#.*$/, '');
  if (/^[|>&*{!]/.test(text)) throw new Error(`yaml-subset: unsupported value ${text}`);
  if (text.startsWith('[')) {
    if (!text.endsWith(']')) throw new Error(`yaml-subset: unsupported value ${text}`);
    return (text.slice(1, -1).match(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,\s][^,]*/g) ?? []).map(item => scalar(item.trim()));
  }
  if (/^".*"$/.test(text)) return JSON.parse(text);
  if (/^'.*'$/.test(text)) return text.slice(1, -1).replaceAll("''", "'");
  return text;
};

export function readYaml(text) {
  const lines = text.replaceAll('\r\n', '\n').split('\n').filter(line => line.trim() && !/^\s*#/.test(line)).map(line => {
    if (/^\s*\t/.test(line)) throw new Error('yaml-subset: tab indentation');
    return { indent: line.search(/\S/), text: line.trim() };
  });
  let at = 0;
  const block = indent => {
    if (lines[at].text.startsWith('- ')) {
      const list = [];
      while (at < lines.length && lines[at].indent === indent && lines[at].text.startsWith('- ')) {
        const item = lines[at].text.slice(2).trim();
        // "- key: value" opens a mapping whose further keys sit two columns in.
        if (/^[\w.$-]+:(?:\s|$)/.test(item)) { lines[at] = { indent: indent + 2, text: item }; list.push(block(indent + 2)); }
        else { list.push(scalar(item)); at++; }
      }
      return list;
    }
    const map = {};
    while (at < lines.length && lines[at].indent === indent && !lines[at].text.startsWith('- ')) {
      const match = /^([\w.$-]+):(?:\s+(?!#)(.*))?(?:\s+#.*)?$/.exec(lines[at].text);
      if (!match || Object.hasOwn(map, match[1])) throw new Error(`yaml-subset: unsupported line ${lines[at].text}`);
      at++;
      const nested = at < lines.length && (lines[at].indent > indent || (lines[at].indent === indent && lines[at].text.startsWith('- ')));
      map[match[1]] = match[2] !== undefined ? scalar(match[2]) : nested ? block(lines[at].indent) : null;
    }
    return map;
  };
  const value = lines.length ? block(lines[0].indent) : null;
  if (at < lines.length) throw new Error(`yaml-subset: unexpected indentation at ${lines[at].text}`);
  return value;
}
