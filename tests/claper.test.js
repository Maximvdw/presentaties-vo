import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import configureEleventy from '../.eleventy.js';
import { initClaper } from '../js/claper.js';

test('quiz slides can include documentation without changing their result target', async () => {
  const shortcodes = new Map();
  await configureEleventy({
    addShortcode: (name, render) => shortcodes.set(name, render),
    addFilter() {}, setLibrary() {}, addPassthroughCopy() {},
    addWatchTarget() {}, setServerOptions() {}, ignores: new Set(),
  });
  const render = shortcodes.get('claperQuiz');
  const withImage = render('ytngm', 8, 4, 'Vraag', { src: './images/model-sosa.png', alt: 'SOSA-diagram' });
  assert.match(withImage, /data-claper-quiz="8" data-claper-question="4"/);
  assert.match(withImage, /<img class="claper-quiz-documentation" src="\.\/images\/model-sosa\.png" alt="SOSA-diagram">/);
  assert.doesNotMatch(render('ytngm', 8, 1, 'Vraag'), /claper-quiz-documentation/);
});

test('MCP forwards all interaction types and rejects unknown kinds before sending requests', () => {
  const calls = ['claper_open', 'claper_close'].flatMap((name) =>
    ['poll', 'quiz', 'form', 'embed', 'word_cloud', 'invalid'].map((kind) => ({
      jsonrpc: '2.0', method: 'tools/call',
      id: `${name}:${kind}`,
      params: { name, arguments: { event: 'ytngm', kind, id: 7 } },
    }))
  );
  const mockFetch = `
    globalThis.fetch = async (url, options) => ({
      ok: true,
      json: async () => ({ url, body: JSON.parse(options.body) }),
    });
  `;
  const result = spawnSync(process.execPath, [
    '--import', `data:text/javascript,${encodeURIComponent(mockFetch)}`,
    new URL('../scripts/claper-mcp.mjs', import.meta.url).pathname,
  ], {
    encoding: 'utf8',
    input: calls.map((call) => JSON.stringify(call)).join('\n') + '\n',
    env: { ...process.env, CLAPER_CONTROL_TOKEN: 'test-token', CLAPER_CONTROL_URL: 'https://control.example.test' },
  });
  assert.equal(result.status, 0, result.stderr);
  const responses = result.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(responses.length, calls.length);
  for (const call of calls) {
    const response = responses.find(({ id }) => id === call.id).result;
    const { name, arguments: { kind } } = call.params;
    if (kind === 'invalid') {
      assert.equal(response.isError, true);
      assert.match(response.content[0].text, /kind moet/);
    } else {
      assert.deepEqual(JSON.parse(response.content[0].text), {
        url: `https://control.example.test/${name === 'claper_open' ? 'activate' : 'deactivate'}`,
        body: { event: 'ytngm', [kind]: 7 },
      });
    }
  }
});

test('QR overlay supports polls, vertical forms, dismissal and manual reopening', async (t) => {
  const shortcodes = new Map();
  await configureEleventy({
    addShortcode: (name, render) => shortcodes.set(name, render),
    addFilter() {}, setLibrary() {}, addPassthroughCopy() {},
    addWatchTarget() {}, setServerOptions() {}, ignores: new Set(),
  });
  const html = shortcodes.get('claperPoll')('ytngm', 11, '', 1);
  const attributes = html.slice(0, html.indexOf('>'));
  const saved = Object.fromEntries(
    ['document', 'window', 'localStorage', 'fetch', 'setInterval'].map((key) => [key, globalThis[key]])
  );
  t.after(() => Object.assign(globalThis, saved));

  const parts = () => Object.fromEntries(
    ['.claper-results', '.claper-qr', '.claper-join-url'].map((selector) => [
      selector, { innerHTML: selector, querySelector: () => null },
    ])
  );
  const pollParts = parts();
  const poll = {
    h: 1,
    dataset: { claperEvent: 'ytngm', claperPoll: '11', claperApi: '/api' },
    hasAttribute: (name) => new RegExp(`\\s${name}(?:\\s|=|$)`).test(attributes),
    querySelector: (selector) => pollParts[selector] || null,
  };
  const nextPoll = { ...poll, h: 4, dataset: { ...poll.dataset, claperPoll: '12' } };
  const formParts = parts();
  const form = {
    h: 5, v: 1,
    dataset: { claperEvent: 'ytngm', claperKind: 'form' },
    hasAttribute: (name) => ['data-claper-event', 'data-claper-live'].includes(name),
    querySelector: (selector) => selector === 'h2'
      ? { textContent: 'Welke uitdagingen ervaar jij bij gegevensuitwisseling?' }
      : selector === '.claper-results' ? null : formParts[selector],
  };
  const content = (h, v = 0) => ({ h, v, hasAttribute: () => false });
  let current = poll;
  let overview = false;
  const listeners = {};
  const cornerListeners = {};
  const reopenListeners = {};
  const reopen = {
    setAttribute() {},
    addEventListener: (name, callback) => { reopenListeners[name] = callback; },
  };
  const classes = new Set();
  const cornerParts = parts();
  const corner = {
    classList: {
      contains: (name) => classes.has(name),
      remove: (name) => classes.delete(name),
      toggle: (name) => classes.has(name) ? classes.delete(name) : classes.add(name),
    },
    addEventListener: (name, callback) => { cornerListeners[name] = callback; },
    querySelector: (selector) => cornerParts[selector],
  };
  globalThis.document = {
    querySelectorAll: () => [poll, nextPoll, form],
    querySelector: () => ({ appendChild() {} }),
    createElement: (tag) => tag === 'button' ? reopen : corner,
  };
  globalThis.window = { location: { href: 'https://example.test/', search: '' } };
  window.self = window.top = window;
  globalThis.localStorage = { getItem: () => null };
  let fetches = 0;
  globalThis.fetch = async () => {
    fetches++;
    return { ok: true, json: async () => [
      { id: 11, title: 'Wat is je voornaamste functie?', total: 0, options: [] },
    ] };
  };
  let tick;
  globalThis.setInterval = (callback) => { tick = callback; return 1; };
  initClaper({
    getCurrentSlide: () => current,
    getIndices: (slide) => ({ h: slide.h, v: slide.v ?? 0 }),
    isOverview: () => overview,
    on: (name, callback) => { listeners[name] = callback; },
  });
  assert.equal(corner.hidden, true, 'hidden on the poll itself');
  assert.equal(reopen.hidden, true, 'no reopen button on the poll itself');
  for (const slide of [content(2), content(2)]) {
    current = slide;
    listeners.slidechanged();
    assert.equal(corner.hidden, false, 'visible throughout the next horizontal section');
    assert.equal(reopen.hidden, true, 'no reopen button while the popup is visible');
    assert.equal(cornerParts['.claper-qr'].innerHTML, pollParts['.claper-qr'].innerHTML);
  }
  tick();
  assert.equal(fetches, 1, 'QR-only overlay does not fetch poll results');
  assert.equal(cornerParts['.claper-results'].innerHTML, '', 'no question rendered while collapsed');
  overview = true;
  listeners.overviewshown();
  assert.equal(corner.hidden, true, 'hidden in overview');
  overview = false;
  listeners.overviewhidden();
  assert.equal(corner.hidden, false);
  cornerListeners.click({ target: { closest: () => null } });
  assert.equal(classes.has('is-expanded'), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(cornerParts['.claper-results'].innerHTML, /Wat is je voornaamste functie\?/);
  cornerListeners.click({ target: { closest: () => null } });
  assert.equal(classes.has('is-expanded'), false, 'click again to return to QR-only mode');
  cornerParts['.claper-results'].innerHTML = '';
  tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cornerParts['.claper-results'].innerHTML, '', 'collapsed popup stops refreshing results');
  cornerListeners.click({ target: { closest: () => null } });
  cornerListeners.click({ target: { closest: () => ({}) } });
  assert.equal(corner.hidden, true, 'close button dismisses the overlay');
  assert.equal(reopen.hidden, false, 'dismissed popup leaves a QR button');
  assert.equal(classes.has('is-expanded'), false);
  overview = true;
  listeners.overviewshown();
  assert.equal(reopen.hidden, true, 'reopen button is hidden in overview');
  overview = false;
  listeners.overviewhidden();
  assert.equal(reopen.hidden, false);
  current = content(2);
  listeners.slidechanged();
  assert.equal(corner.hidden, true, 'dismissal persists on vertical navigation');
  current = content(3);
  listeners.slidechanged();
  assert.equal(corner.hidden, true, 'hidden beyond the next section');
  assert.equal(reopen.hidden, true, 'no reopen button beyond the next section');
  current = content(2);
  listeners.slidechanged();
  assert.equal(corner.hidden, true, 'dismissal persists when returning');
  assert.equal(reopen.hidden, false);
  current = content(5);
  listeners.slidechanged();
  assert.equal(corner.hidden, false, 'a different poll can show its QR overlay');
  assert.equal(reopen.hidden, true);
  current = content(2);
  listeners.slidechanged();
  reopenListeners.click();
  assert.equal(corner.hidden, false, 'QR button reopens the dismissed popup');
  assert.equal(reopen.hidden, true, 'QR button hides after reopening');
  assert.equal(classes.has('is-expanded'), false, 'reopens in QR-only mode');
  cornerListeners.click({ target: { closest: () => null } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(classes.has('is-expanded'), true);
  assert.match(cornerParts['.claper-results'].innerHTML, /Wat is je voornaamste functie\?/);
  const beforeForm = fetches;
  current = form;
  listeners.slidechanged();
  assert.equal(corner.hidden, true, 'hidden on the form itself');
  for (const v of [2, 3]) {
    current = content(5, v);
    listeners.slidechanged();
    assert.equal(corner.hidden, false, 'form QR follows later vertical slides');
    assert.equal(classes.has('is-expanded'), false);
    assert.match(cornerParts['.claper-results'].innerHTML, /Welke uitdagingen ervaar jij/);
  }
  cornerListeners.click({ target: { closest: () => null } });
  assert.equal(classes.has('is-expanded'), true);
  tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fetches, beforeForm, 'form popup never requests private responses');
  current = content(5, 0);
  listeners.slidechanged();
  assert.doesNotMatch(cornerParts['.claper-results'].innerHTML, /Welke uitdagingen ervaar jij/,
    'form popup does not appear before its source slide');
  for (const search of ['?export=1', '?print-pdf']) {
    window.location.search = search;
    current = content(5, 2);
    listeners.slidechanged();
    assert.equal(corner.hidden, true, 'popup stays hidden during export');
    assert.equal(reopen.hidden, true, 'reopen button stays hidden during export');
  }
});

function presenterFixture(t, respond, search = '', formFirst = false) {
  const saved = Object.fromEntries(
    ['document', 'window', 'localStorage', 'fetch', 'setInterval', 'setTimeout', 'clearTimeout']
      .map((key) => [key, globalThis[key]])
  );
  t.after(() => Object.assign(globalThis, saved));

  const requests = [];
  const elements = [];
  const results = { innerHTML: '', querySelector: () => null };
  const slide = {
    dataset: {
      claperEvent: 'ytngm', claperPoll: '11', claperNumber: '1',
      claperApi: '/api', claperControl: '/control'
    },
    hasAttribute: (name) => name === 'data-claper-event',
    querySelector: (selector) => selector === '.claper-results' ? results : null,
  };
  const form = {
    dataset: { claperEvent: 'ytngm', claperKind: 'form', claperActivate: 'form:5' },
    hasAttribute: (name) => name === 'data-claper-event',
    querySelector: () => null,
  };
  let current = formFirst ? form : slide;
  const listeners = {};
  const root = { appendChild: (element) => elements.push(element) };
  globalThis.document = {
    hidden: false,
    querySelectorAll: () => formFirst ? [form, slide] : [slide],
    querySelector: (selector) => selector === '.reveal' ? root : null,
    createElement: () => ({
      classList: { toggle() {}, remove() {} },
      setAttribute() {},
      addEventListener() {},
    }),
  };
  globalThis.window = { location: { href: `https://example.test/${search}`, search } };
  window.self = window.top = window;
  globalThis.localStorage = { getItem: () => 'token' };
  globalThis.setInterval = () => 1;
  globalThis.setTimeout = () => 1;
  globalThis.clearTimeout = () => {};
  globalThis.fetch = async (url, options) => {
    if (options?.method === 'POST') {
      requests.push({ url, body: JSON.parse(options.body) });
      if (respond) return respond(url, options);
    }
    return { ok: true, json: async () => url.startsWith('/api/') ? [] : {} };
  };

  initClaper({
    getCurrentSlide: () => current,
    getIndices: () => ({ h: 0 }),
    isOverview: () => false,
    on: (name, callback) => { listeners[name] = callback; },
  });
  return {
    requests, elements,
    show: (poll, activate) => {
      current = poll == null
        ? { dataset: {}, hasAttribute: () => false, parentElement: { closest: () => null } }
        : { ...slide, dataset: { ...slide.dataset, claperPoll: String(poll), claperNumber: String(poll - 10), claperActivate: activate } };
      return listeners.slidechanged();
    },
  };
}

test('a form before configured slides uses the event control endpoint', async (t) => {
  const { requests } = presenterFixture(t, undefined, '', true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests, [
    { url: '/control/start', body: { event: 'ytngm' } },
    { url: '/control/activate', body: { event: 'ytngm', form: 5 } },
  ]);
});

test('non-JSON control errors report the HTTP status', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { elements } = presenterFixture(t, (url) => url.endsWith('/start')
    ? { ok: true, json: async () => ({}) }
    : { ok: false, status: 405, json: async () => { throw new SyntaxError('Invalid JSON'); } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(elements.find((element) => element.className === 'claper-control-toast').textContent, /HTTP 405/);
});

test('poll notification uses the presentation number while activation uses the Claper ID', async (t) => {
  const { requests, elements } = presenterFixture(t);
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(requests.find(({ url }) => url.endsWith('/activate')).body, {
    event: 'ytngm', poll: 11,
  });
  assert.equal(elements.find((element) => element.className === 'claper-control-toast').textContent,
    'Claper: vraag 1 geopend');
});

test('web content and word clouds activate by ID with localized notifications', async (t) => {
  const { requests, elements, show } = presenterFixture(t);
  await new Promise((resolve) => setImmediate(resolve));

  for (const [kind, name] of [['embed', 'webinhoud'], ['word_cloud', 'woordwolk']]) {
    show(11, `${kind}:7`);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(requests.at(-1), {
      url: '/control/activate', body: { event: 'ytngm', [kind]: 7 },
    });
    assert.equal(elements.find((element) => element.className === 'claper-control-toast').textContent,
      `Claper: ${name} 7 geopend`);
  }
});

test('slow startup and activation do not block navigation or queue outdated questions', async (t) => {
  const start = Promise.withResolvers();
  const activations = [];
  const ok = { ok: true, json: async () => ({}) };
  const { requests, elements, show } = presenterFixture(t, (url, options) => {
    assert.ok(options.signal instanceof AbortSignal, 'control requests have a timeout signal');
    if (url.endsWith('/start')) return start.promise;
    const pending = Promise.withResolvers();
    activations.push(pending);
    return pending.promise;
  });
  assert.equal(show(12), undefined, 'slide-change listener returns without awaiting Claper');
  show(13);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests.length, 1, 'only startup is pending');
  start.resolve(ok);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests[1].body, { event: 'ytngm', poll: 13 });
  show(11);
  show(12);
  assert.equal(activations.length, 1, 'activation requests never overlap');
  activations[0].resolve(ok);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests[2].body, { event: 'ytngm', poll: 12 });
  const toast = elements.find((element) => element.className === 'claper-control-toast');
  assert.doesNotMatch(toast.textContent, /vraag 3 geopend/, 'stale completions do not notify');
  activations[1].resolve(ok);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(toast.textContent, 'Claper: vraag 2 geopend');
  show(12);
  assert.equal(requests.length, 3, 'already activated question is not reopened');
});

test('leaving an interaction while startup is pending skips its activation', async (t) => {
  const start = Promise.withResolvers();
  const { requests, show } = presenterFixture(t, () => start.promise);
  show(null);
  start.resolve({ ok: true, json: async () => ({}) });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests.length, 1);
});

test('a timed-out activation reports an error and can be retried', async (t) => {
  const signals = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    assert.equal(ms, 10000);
    const controller = new AbortController();
    signals.push(controller);
    return controller.signal;
  });
  const warnings = [];
  t.mock.method(console, 'warn', (...args) => warnings.push(args));
  const { requests, elements, show } = presenterFixture(t, (url, options) => {
    if (url.endsWith('/start') || requests.length > 2) {
      return { ok: true, json: async () => ({}) };
    }
    return new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    });
  });
  await new Promise((resolve) => setImmediate(resolve));
  signals[1].abort(new DOMException('Claper request timed out', 'TimeoutError'));
  await new Promise((resolve) => setImmediate(resolve));
  const toast = elements.find((element) => element.className === 'claper-control-toast');
  assert.match(toast.textContent, /openen mislukt .*timed out/);
  assert.equal(warnings.length, 1);
  show(11);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests.length, 3);
  assert.equal(toast.textContent, 'Claper: vraag 1 geopend');
});

test('PDF export never sends presenter control requests', async (t) => {
  for (const search of ['?export=1&presenter', '?print-pdf&presenter']) {
    await t.test(search, (t) => {
      const { requests, show } = presenterFixture(t, undefined, search);
      show(12);
      assert.equal(requests.length, 0);
    });
  }
});
