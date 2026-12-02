const gameJoyMarkdown = (() => {
  const prefixes = new Map([
    ['farLeft', '# '], ['left', '## '], ['right', '### '], ['farRight', '#### '],
    ['upLeft', '- '], ['upRight', '- [ ] '], ['downLeft', '> ']
  ]);
  const inlineTokens = new RegExp([
    /\\(?<escaped>[\\`*_{}\[\]()#+.!>~-])/,
    /(?<!`)(?<ticks>`+)(?!`)(?<code>.+?)(?<!`)\k<ticks>(?!`)/,
    /(?<marker>\*{1,3}|_{1,3})(?<emphasis>\S(?:.*?\S)??)(?<!\\)\k<marker>(?![*_])/
  ].map(pattern => pattern.source).join('|'), 'g');

  function append(value, text, action) {
    const source = value.replace(/\r\n?/g, '\n');
    let separator = '';
    if (source && !/\n[ \t]*\n$/.test(source)) {
      if (value.endsWith('\r')) separator = '\r';
      else separator = /(?:^|\n)[ \t]*$/.test(source) ? '\n' : '\n\n';
    }

    let line = (prefixes.get(action) ?? '') + text;
    if (action === 'downRight') line = '**' + text + '**';
    if (action === 'down' || action === 'farDown') {
      line = text.replace(/[\r\n]+$/, '') + (action === 'down' ? '\n\n' : '\n\n\n');
    }
    return value + separator + line;
  }

  function appendInline(parent, text, depth = 0) {
    if (depth >= 12) {
      parent.append(document.createTextNode(text));
      return;
    }

    let offset = 0;
    for (const match of text.matchAll(inlineTokens)) {
      const token = match[0];
      const { escaped, code, marker, emphasis } = match.groups;
      if (marker?.startsWith('_') && /[\p{L}\p{N}]/u.test(text.charAt(match.index - 1)) &&
          /[\p{L}\p{N}]/u.test(text.charAt(match.index + token.length))) continue;
      if (match.index > offset) parent.append(document.createTextNode(text.slice(offset, match.index)));

      if (escaped) {
        parent.append(document.createTextNode(escaped));
      } else if (code !== undefined) {
        const element = parent.appendChild(document.createElement('code'));
        element.textContent = /^ .+ $/.test(code) && /[^ ]/.test(code) ? code.slice(1, -1) : code;
      } else {
        let element = parent.appendChild(document.createElement(marker.length > 1 ? 'strong' : 'em'));
        if (marker.length === 3) element = element.appendChild(document.createElement('em'));
        appendInline(element, emphasis, depth + 1);
      }
      offset = match.index + token.length;
    }
    if (offset < text.length) parent.append(document.createTextNode(text.slice(offset)));
  }

  function renderBlocks(parent, lines, depth = 0) {
    let paragraph = [];
    let list = null;
    let listMarker = '';
    let blankLines = 0;

    function flushParagraph() {
      if (!paragraph.length) return;
      appendInline(parent.appendChild(document.createElement('p')), paragraph.join(' '));
      paragraph = [];
    }

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (!line.trim()) {
        flushParagraph();
        list = null;
        blankLines += 1;
        if (blankLines > 1) {
          const gap = parent.appendChild(document.createElement('div'));
          gap.className = 'md-gap';
          gap.setAttribute('aria-hidden', 'true');
        }
        continue;
      }
      blankLines = 0;

      const bullet = /^ {0,3}(?:([-+*])|(\d{1,9})([.)]))(?:[ \t]+(.*)|$)/.exec(line);
      if (bullet) {
        flushParagraph();
        const marker = bullet[1] ?? bullet[3];
        if (!list || listMarker !== marker) {
          list = parent.appendChild(document.createElement(bullet[2] ? 'ol' : 'ul'));
          if (bullet[2] && Number(bullet[2]) !== 1) list.start = Number(bullet[2]);
          listMarker = marker;
        }

        const item = list.appendChild(document.createElement('li'));
        const content = bullet[4] ?? '';
        const task = /^\[([ xX])\](?:[ \t]+(.*)|$)/.exec(content);
        if (task) {
          item.className = 'task';
          const checkbox = item.appendChild(document.createElement('input'));
          checkbox.type = 'checkbox';
          checkbox.checked = task[1] !== ' ';
          checkbox.disabled = true;
          checkbox.setAttribute('aria-label', '待办');
        }
        appendInline(item, task ? (task[2] ?? '') : content);
        continue;
      }
      list = null;

      const fence = /^ {0,3}(`{3,}(?!`)|~{3,}(?!~))(.*)$/.exec(line);
      if (fence && (fence[1][0] === '~' || !fence[2].includes('`'))) {
        flushParagraph();
        const start = index + 1;
        const marker = fence[1][0];
        index = start;
        while (index < lines.length) {
          const closer = /^ {0,3}(`+|~+)[ \t]*$/.exec(lines[index]);
          if (closer?.[1][0] === marker && closer[1].length >= fence[1].length) break;
          index += 1;
        }
        const pre = parent.appendChild(document.createElement('pre'));
        const code = pre.appendChild(document.createElement('code'));
        code.textContent = index > start ? lines.slice(start, index).join('\n') + '\n' : '';
        continue;
      }

      const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|$)/.exec(line);
      if (heading) {
        flushParagraph();
        const content = (heading[2] ?? '').replace(/(?:^|[ \t]+)#+[ \t]*$/, '').trim();
        appendInline(parent.appendChild(document.createElement('h' + heading[1].length)), content);
        continue;
      }

      const quote = /^ {0,3}>[ \t]?(.*)$/.exec(line);
      if (quote && depth < 12) {
        flushParagraph();
        const quotedLines = [quote[1]];
        while (index + 1 < lines.length) {
          const nextQuote = /^ {0,3}>[ \t]?(.*)$/.exec(lines[index + 1]);
          if (!nextQuote) break;
          quotedLines.push(nextQuote[1]);
          index += 1;
        }
        renderBlocks(parent.appendChild(document.createElement('blockquote')), quotedLines, depth + 1);
        continue;
      }

      paragraph.push(line.trim());
    }
    flushParagraph();
  }

  function render(value) {
    const fragment = document.createDocumentFragment();
    const lines = value.split(/\r\n?|\n/);
    // The empty segment after a final line ending is excluded from the blank-line count.
    if (lines[lines.length - 1] === '') lines.pop();
    renderBlocks(fragment, lines);
    return fragment;
  }

  return { render, append };
})();
