import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { findPresentations } from '../scripts/export-pdf.js';

test('discovers presentation layouts, not other pages or hidden skills', (t) => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'presentation-export-'));
  t.after(() => fs.rmSync(site, { recursive: true, force: true }));
  for (const [directory, html] of [
    ['2026/deck', '<body data-presentation></body>'],
    ['other', '<body>Not a presentation</body>'],
    ['.agents/skills/deck', '<body data-presentation></body>'],
    ['.github/skills/deck', '<body>Skill</body>'],
    ['fonts/example', '<body data-presentation></body>'],
  ]) {
    const dir = path.join(site, directory);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), html);
  }
  assert.deepEqual(findPresentations(site), ['2026/deck']);
});
