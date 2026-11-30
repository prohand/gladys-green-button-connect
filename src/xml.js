// -----------------------------------------------------------------------------
// Minimal XML reader, enough for the Green Button (ESPI) Atom feeds.
//
// The SDK is the only runtime dependency of the integration, so this file
// parses the subset of XML the utilities send: elements, attributes, text,
// CDATA, comments, processing instructions and a DOCTYPE without an internal
// subset. Namespace prefixes are dropped (`espi:IntervalBlock` and
// `ns1:IntervalBlock` both read as `IntervalBlock`): the feeds of the
// utilities disagree on prefixes, never on local names.
// -----------------------------------------------------------------------------

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity[0] === '#') {
      const code =
        entity[1] === 'x' || entity[1] === 'X'
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[entity] ?? match;
  });
}

function localName(qualifiedName) {
  const colon = qualifiedName.indexOf(':');
  return colon === -1 ? qualifiedName : qualifiedName.slice(colon + 1);
}

const ATTRIBUTE = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

function parseAttributes(source) {
  const attributes = {};
  for (const match of source.matchAll(ATTRIBUTE)) {
    const name = match[1];
    // Namespace declarations carry no data for the reader.
    if (name === 'xmlns' || name.startsWith('xmlns:')) {
      continue;
    }
    attributes[localName(name)] = decodeEntities(match[3] ?? match[4]);
  }
  return attributes;
}

/**
 * Parse an XML document into a tree of `{ name, attributes, children, text }`
 * nodes (`text` is the concatenated, trimmed character data of the node).
 * Throws on a malformed document (unclosed or mismatched tags).
 * @param {string} xml
 * @returns {{ name: string, attributes: object, children: object[], text: string }}
 */
export function parseXml(xml) {
  if (typeof xml !== 'string' || xml.trim() === '') {
    throw new Error('Empty XML document');
  }
  const root = { name: '#document', attributes: {}, children: [], text: '' };
  const stack = [root];
  let position = 0;

  const appendText = (text) => {
    const current = stack[stack.length - 1];
    current.text += text;
  };

  while (position < xml.length) {
    const open = xml.indexOf('<', position);
    if (open === -1) {
      appendText(decodeEntities(xml.slice(position)));
      break;
    }
    if (open > position) {
      appendText(decodeEntities(xml.slice(position, open)));
    }
    if (xml.startsWith('<!--', open)) {
      const end = xml.indexOf('-->', open + 4);
      if (end === -1) throw new Error('Unterminated XML comment');
      position = end + 3;
    } else if (xml.startsWith('<![CDATA[', open)) {
      const end = xml.indexOf(']]>', open + 9);
      if (end === -1) throw new Error('Unterminated CDATA section');
      appendText(xml.slice(open + 9, end));
      position = end + 3;
    } else if (xml.startsWith('<?', open)) {
      const end = xml.indexOf('?>', open + 2);
      if (end === -1) throw new Error('Unterminated processing instruction');
      position = end + 2;
    } else if (xml.startsWith('<!', open)) {
      const end = xml.indexOf('>', open + 2);
      if (end === -1) throw new Error('Unterminated declaration');
      position = end + 1;
    } else if (xml[open + 1] === '/') {
      const end = xml.indexOf('>', open + 2);
      if (end === -1) throw new Error('Unterminated closing tag');
      const name = localName(xml.slice(open + 2, end).trim());
      const node = stack.pop();
      if (stack.length === 0 || node.name !== name) {
        throw new Error(`Mismatched closing tag </${name}>`);
      }
      node.text = node.text.trim();
      position = end + 1;
    } else {
      // Find the end of the tag, skipping `>` inside quoted attribute values.
      let end = open + 1;
      let quote = null;
      while (end < xml.length) {
        const char = xml[end];
        if (quote) {
          if (char === quote) quote = null;
        } else if (char === '"' || char === "'") {
          quote = char;
        } else if (char === '>') {
          break;
        }
        end += 1;
      }
      if (end >= xml.length) throw new Error('Unterminated tag');
      const selfClosing = xml[end - 1] === '/';
      const inner = xml.slice(open + 1, selfClosing ? end - 1 : end);
      const nameMatch = inner.match(/^\s*([^\s/>]+)/);
      if (!nameMatch) throw new Error('Tag without a name');
      const node = {
        name: localName(nameMatch[1]),
        attributes: parseAttributes(inner.slice(nameMatch[0].length)),
        children: [],
        text: '',
      };
      stack[stack.length - 1].children.push(node);
      if (!selfClosing) {
        stack.push(node);
      }
      position = end + 1;
    }
  }
  if (stack.length !== 1) {
    throw new Error(`Unclosed tag <${stack[stack.length - 1].name}>`);
  }
  const [documentElement] = root.children;
  if (!documentElement) {
    throw new Error('XML document without a root element');
  }
  return documentElement;
}

/** First direct child named `name`, or undefined. */
export function child(node, name) {
  return node?.children.find((candidate) => candidate.name === name);
}

/** Every direct child named `name`. */
export function children(node, name) {
  return node ? node.children.filter((candidate) => candidate.name === name) : [];
}

/** Text of the first direct child named `name`, or undefined. */
export function childText(node, name) {
  return child(node, name)?.text;
}

/** Every descendant named `name`, depth first. */
export function descendants(node, name, found = []) {
  for (const candidate of node?.children ?? []) {
    if (candidate.name === name) {
      found.push(candidate);
    }
    descendants(candidate, name, found);
  }
  return found;
}
