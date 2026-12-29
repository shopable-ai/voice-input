'use strict';
// Derive a local review page without maintaining a second copy of the host UI.
const fs = require('node:fs');
const path = require('node:path');
const host = '../../../docs/voice-input-visual-design/';
const baseline = fs.readFileSync(path.resolve(__dirname, host, 'preview.html'), 'utf8');
if (!baseline.includes('id="skin"') || !baseline.includes('id="home"')) throw Error('请重新核对原宿主入口');
const html = baseline.replace(/(href|src)="([\w.-]+\.(?:css|js|html))"/g, '$1="' + host + '$2"')
  .replace('</head>', '<link rel="stylesheet" href="center.css">\n<script defer src="picture.js"></script>\n<script defer src="center.js"></script>\n</head>');
fs.writeFileSync(path.join(__dirname, 'index.html'), html);
