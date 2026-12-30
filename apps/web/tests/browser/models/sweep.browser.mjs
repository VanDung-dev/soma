import assert from 'node:assert/strict';

// Problems any screen can have, whatever it is meant to show.
export function auditLayout(page) {
  return page.evaluate(() => {
    const problems = [];
    const name = node => `${node.tagName.toLowerCase()}.${String(node.className?.baseVal ?? node.className).split(' ')[0]} "${(node.getAttribute('aria-label') || node.textContent || '').trim().slice(0, 30)}"`;
    const shown = node => {
      const box = node.getBoundingClientRect();
      return box.width > 1 && box.height > 1 && node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !node.closest('[inert], .sr-only, .skip-link');
    };
    if (document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight) problems.push('The page scrolls');
    for (const node of document.querySelectorAll('#root *')) {
      if (node.closest('svg') || !shown(node)) continue;
      const { overflowX, textOverflow } = getComputedStyle(node);
      if (node.clientWidth && node.scrollWidth > node.clientWidth + 1 && overflowX !== 'visible' && textOverflow !== 'ellipsis' && !node.matches('input')) problems.push(`Overflows sideways: ${name(node)}`);
      if (!node.childElementCount && /^[a-z]+(\.[a-zA-Z]+)+$/.test(node.textContent.trim())) problems.push(`Untranslated: ${name(node)}`);
    }
    for (const control of document.querySelectorAll('#root :is(button, a, input)')) {
      if (control.disabled || !shown(control)) continue;
      const target = control.closest('label') ?? control;
      const box = target.getBoundingClientRect();
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      let scrolledAway = false;
      for (let parent = target.parentElement; parent && !scrolledAway; parent = parent.parentElement) {
        const clip = parent.getBoundingClientRect();
        scrolledAway = /auto|scroll/.test(getComputedStyle(parent).overflowY) && (y < clip.top || y > clip.bottom || x < clip.left || x > clip.right);
      }
      if (scrolledAway) continue;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) problems.push(`Off screen: ${name(control)}`);
      const hit = document.elementFromPoint(x, y);
      if (hit && !target.contains(hit) && !hit.contains(target)) problems.push(`Covered by ${name(hit)}: ${name(control)}`);
    }
    return [...new Set(problems)];
  });
}

export async function openModel(page, path) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    const { url } = message.location();
    // Wikipedia articles report their own blocked scripts.
    if (message.type() === 'error' && url.startsWith(new URL(page.url()).origin) && !/wikimedia|wikipedia/.test(message.text())) errors.push(`${message.text()} ${url}`);
  });
  await page.addInitScript(() => {
    if (window !== top) return;
    void import('/src/shared/viewer/session.ts').then(({ StudySession }) => {
      const { connect } = StudySession.prototype;
      StudySession.prototype.connect = function (viewer) {
        window.sweep = { session: this, runtime: viewer };
        return connect.call(this, viewer);
      };
    });
  });
  await page.goto(path);
  await page.locator('.model-canvas[aria-busy="false"]').waitFor({ timeout: 60000 });
  assert(await page.evaluate(() => !!window.sweep), 'The check must follow the running viewer');
  return errors;
}

// Every region, technique and view of the simulated scan.
export async function checkRadiologyViews(page, { regions } = {}) {
  const errors = await openModel(page, '/radiology');
  await page.locator('#radiology-position:enabled').waitFor();
  const result = await page.evaluate(async regions => {
    const $ = selector => document.querySelector(selector);
    const settle = async () => { for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame); };
    const options = selector => [...document.querySelectorAll(`${selector} button`)].map(button => button.dataset.value);
    const press = async selector => {
      const button = $(selector);
      if (button.getAttribute('aria-pressed') === 'true') return;
      button.click();
      await settle();
    };
    const move = async value => {
      const range = $('#radiology-position');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(range, value);
      range.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    };
    const canvas = $('.radiology-scan canvas');
    const context = canvas.getContext('2d');
    const pixels = () => context.getImageData(0, 0, canvas.width, canvas.height).data;
    const { width, height } = canvas;
    const problems = [];
    let views = 0, sides = 0;
    const compareFacing = (image, facing, at) => {
      const differs = (x, y) => Math.abs(image[(y * width + x) * 4] - facing[(y * width + width - 1 - x) * 4]) > 12;
      let unmirrored = 0;
      for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
        // Outlines may round differently. Only count differences wide enough to be an area.
        if (differs(x, y) && differs(x - 1, y) && differs(x + 1, y) && differs(x, y - 1) && differs(x, y + 1)) unmirrored++;
      }
      if (unmirrored > 0.001 * width * height) problems.push(`${at}: the opposite view fills ${unmirrored} pixels differently`);
    };
    const structures = view => [...document.querySelectorAll('.radiology-structures li')].map(row => {
      const name = row.querySelector('strong').textContent;
      return { view, name, side: /· (trái|phải)$/.exec(name)?.[1], number: row.querySelector('.radiology-structure-number').textContent };
    });
    for (const region of regions ?? options('#radiology-region')) {
      await press(`#radiology-region button[data-value="${region}"]`);
      for (const technique of options('#radiology-technique')) {
        await press(`#radiology-technique button[data-value="${technique}"]`);
        const projection = !['ct', 'mri'].includes(technique);
        // A clipped projection shows the half behind the slice, so opposite views only match without the cut.
        if ($('#radiology-clip').checked === projection) { $('#radiology-clip').click(); await settle(); }
        for (const plane of options('#radiology-plane .graphics-options')) {
          await press(`#radiology-plane .graphics-options button[data-value="${plane}"]`);
          let facing;
          for (const reversed of [false, true]) {
            if (reversed) { $('.radiology-reverse-direction').click(); await settle(); }
            const at = `${region} ${technique} ${plane}${reversed ? ' reversed' : ''}`;
            const image = pixels();
            views++;
            let lit = 0;
            for (let i = 0; i < image.length; i += 4) if (image[i] > 25) lit++;
            if (lit < 0.002 * width * height) problems.push(`${at}: the image is empty`);
            if (facing) compareFacing(image, facing, at);
            facing ??= image;
            const rows = structures(at);
            if (!$('.catalog-heading span').textContent.startsWith(`${rows.length} `)) problems.push(`${at}: the structure count is wrong`);
            const pins = [...document.querySelectorAll('.radiology-pin')];
            if (new Set(pins.map(pin => pin.textContent)).size !== pins.length) problems.push(`${at}: pin numbers repeat`);
            const [first, second] = ['right', 'left'].map(side => $(`.radiology-side-${side}`).textContent.toLowerCase());
            const place = { trái: [], phải: [] };
            for (const pin of pins) {
              const row = rows.find(row => row.number === pin.textContent);
              const [x, y] = [parseFloat(pin.style.left), parseFloat(pin.style.top)];
              if (row?.name !== pin.title) problems.push(`${at}: pin ${pin.textContent} does not name its structure`);
              if (!(x >= 0 && x <= 100 && y >= 0 && y <= 100)) problems.push(`${at}: ${pin.title} lies outside the image`);
              if (row?.side) place[row.side].push(x);
            }
            // Structure names carry their body side, independently of the image and its labels.
            const middle = values => values.reduce((sum, value) => sum + value, 0) / values.length;
            if (plane !== 'sagittal' && place.trái.length > 1 && place.phải.length > 1) {
              sides++;
              const left = middle(place.trái) < middle(place.phải) ? first : second;
              if (left !== 'trái') problems.push(`${at}: the left and right labels are swapped`);
            }
            const limb = /^(left|right)-/.exec(region)?.[1];
            const other = limb ? rows.filter(row => row.side === { left: 'phải', right: 'trái' }[limb]) : [];
            if (other.length > rows.length * 0.1) problems.push(`${at}: ${other.length} structures from the other side, such as ${other[0].name}`);
          }
          $('.radiology-reverse-direction').click(); await settle();
        }
        if ($('#radiology-clip').checked === projection) $('#radiology-clip').click();
      }
      await press('#radiology-technique button[data-value="ct"]');
      for (const plane of options('#radiology-plane .graphics-options')) {
        await press(`#radiology-plane .graphics-options button[data-value="${plane}"]`);
        for (let position = 6; position < 100; position += 8) {
          await move(position);
          const facing = pixels();
          $('.radiology-reverse-direction').click(); await settle();
          compareFacing(pixels(), facing, `${region} ct ${plane} at ${position}%`);
          $('.radiology-reverse-direction').click(); await settle();
        }
      }
      await press('#radiology-plane .graphics-options button:first-child');
      for (const position of [0, 25, 75, 100]) {
        await move(position);
        if ($('.radiology-position output').textContent !== `${position}%`) problems.push(`${region}: the slider does not reach ${position}%`);
      }
      await move(50);
      // Picking a pin's spot on the image must select what the pin names.
      const pins = [...document.querySelectorAll('.radiology-pin')].map(pin => ({ id: pin.title, x: parseFloat(pin.style.left), y: parseFloat(pin.style.top) }));
      const box = canvas.getBoundingClientRect();
      for (const pin of pins) {
        const reached = [];
        // Pointer events carry whole pixels, so a thin structure may need the neighbouring one.
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [0, -1]]) {
          canvas.dispatchEvent(new MouseEvent('click', { bubbles: true,
            clientX: box.left + box.width * pin.x / 100 + dx, clientY: box.top + box.height * pin.y / 100 + dy }));
          await settle();
          const row = $('.radiology-structures button[aria-pressed="true"]');
          reached.push(row?.querySelector('strong').textContent ?? 'nothing');
          row?.click(); await settle();
          if (reached.includes(pin.id)) break;
        }
        if (!reached.includes(pin.id)) problems.push(`${region}: clicking at ${pin.id} selects ${[...new Set(reached)].join(', ')}`);
      }
    }
    return { problems, views, sides };
  }, regions);
  const problems = [...result.problems, ...(await auditLayout(page)), ...errors];
  return { problems, views: result.views, sides: result.sides };
}

function randomFrom(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let value = Math.imul(seed ^ seed >>> 15, 1 | seed);
    value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value;
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

// A repeatable random user. The same seed always takes the same steps.
export async function checkAnatomyWalk(page, { seed = 1, steps = 60 } = {}) {
  const errors = await openModel(page, '/anatomy');
  const random = randomFrom(seed);
  const pick = list => list[Math.floor(random() * list.length)];
  const problems = [], log = [], seen = new Set();
  const settle = () => page.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); });
  const read = () => page.evaluate(() => {
    const { session, runtime } = window.sweep;
    const state = session.getSnapshot(), viewer = runtime.viewer;
    const frame = document.querySelector('.model-focus-frame').getBoundingClientRect();
    const area = document.querySelector('.model-canvas canvas').getBoundingClientRect();
    const id = state.readingId || '';
    const at = id ? [...viewer.structure_label_positions([id])] : [];
    const x = area.left + at[0] * area.width, y = area.top + at[1] * area.height;
    const wrongBoxes = [...document.querySelectorAll('.part-row')].filter(row => row.querySelector('input').checked !== state.visibleIds.has(row.dataset.structureId)).length;
    return {
      id, target: state.targetId ?? '', heading: document.querySelector('.information-heading h2').textContent,
      expected: (session.catalog.detail(id) ?? session.catalog.target(state.targetId ?? ''))?.names.vi ?? '',
      visible: state.visibleIds.size, drawn: viewer.visible_count(), total: state.structureIds.length,
      selected: state.selected, picked: viewer.selected_id(), status: document.querySelector('.model-hud .model-status[role="status"]:not(.separation-status):not(.model-snap-hint)')?.textContent,
      explosion: state.explosionAmount, separated: state.separatedIds.size, moving: state.movingId, wrongBoxes,
      inFrame: x > frame.left && x < frame.right && y > frame.top && y < frame.bottom, error: state.error,
      places: [...viewer.structure_label_positions(state.structureIds.filter((_, index) => index % 400 === 0))],
    };
  });
  const start = await read();
  const report = message => {
    if (seen.has(message)) return;
    seen.add(message);
    problems.push(`seed ${seed}, step ${log.length} (${log.slice(-4).join(' → ')}): ${message}`);
  };
  const rows = selector => page.locator(`.structure-tree ${selector}`);
  const any = async selector => {
    const list = rows(selector);
    const count = await list.count();
    return count ? list.nth(Math.floor(random() * count)) : undefined;
  };
  const canvasPoint = async () => {
    const box = await page.locator('.model-focus-frame').boundingBox();
    return [box.x + box.width * (0.35 + random() * 0.3), box.y + box.height * (0.2 + random() * 0.45)];
  };
  const explode = value => page.locator('.model-hud input[type="range"]').fill(String(value));
  const actions = {
    open: async () => (await any('.folder-toggle[aria-expanded="false"]:enabled'))?.click(),
    openAgain: async () => (await any('ul .folder-toggle[aria-expanded="false"]:enabled'))?.click(),
    select: async () => (await any('.part-row .tree-name'))?.click(),
    folder: async () => (await any('.folder-row .tree-name'))?.click(),
    focus: async () => {
      const row = await any('.part-row .tree-name');
      if (!row) return;
      await row.dblclick(); await settle();
      const now = await read();
      if (!now.inFrame) report(`focusing ${now.heading} leaves it outside the free area`);
      if (!now.visible) report(`focusing ${now.heading} shows nothing`);
    },
    hide: async () => (await any('.visibility-checkbox:has(input:enabled)'))?.click(),
    search: async () => page.locator('.structure-search input').fill(pick(['đùi', 'tim', 'thần kinh', 'femur', 'zzz', 'os '])),
    clearSearch: async () => page.locator('.structure-search input').fill(''),
    explode: async () => { if (!(await read()).separated) await explode(pick([0, 15, 30, 60, 85, 100])); },
    assemble: async () => { if (!(await read()).separated) await explode(0); },
    history: async () => {
      const before = await read();
      const [back, forward] = ['.history-back', '.history-forward'].map(selector => page.locator(selector));
      if (await back.isDisabled() || !before.id && !before.target) return;
      await back.click(); await settle();
      await forward.click(); await settle();
      const after = await read();
      if (after.id !== before.id || after.target !== before.target) report(`Back then Forward ends on "${after.heading}" instead of "${before.heading}"`);
    },
    back: async () => { const back = page.locator('.history-back'); if (await back.isEnabled()) await back.click(); },
    orient: async () => page.locator(`.orientation-axes [data-axis="${pick(['X', 'Y', 'Z'])}"][data-direction="${pick([1, -1])}"]`).dispatchEvent('click', { detail: 0 }),
    rotate: async () => {
      const [x, y] = await canvasPoint();
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 40, y + 15, { steps: 3 }); await page.mouse.up();
    },
    wheel: async () => { await page.mouse.move(...await canvasPoint()); await page.mouse.wheel(0, pick([-300, 300])); },
    canvas: async () => page.mouse.click(...await canvasPoint()),
    detach: async () => {
      if ((await read()).explosion) return;
      const [x, y] = await canvasPoint();
      await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(1150); await page.mouse.move(x + 60, y, { steps: 4 }); await page.mouse.up();
    },
    restore: async () => { await page.locator('.model-canvas canvas').focus(); await page.keyboard.press('t'); },
    reader: async () => { const toggle = page.locator('.information-width-toggle'); if (await toggle.isVisible()) await toggle.click(); },
    panels: async () => {
      const toggle = page.locator('.app-menu-bar [aria-controls]').nth(Math.floor(random() * 2));
      await toggle.click(); await settle();
      problems.push(...(await auditLayout(page)).map(problem => `one panel closed: ${problem}`));
      await toggle.click();
    },
    showAll: async () => page.locator('.tree-actions button').first().click(),
    hideAll: async () => page.locator('.tree-actions button').last().click(),
  };
  // Deal every action once before any repeats, so each walk tries them all.
  let deck = [];
  const next = () => {
    if (!deck.length) deck = Object.keys(actions);
    return deck.splice(Math.floor(random() * deck.length), 1)[0];
  };
  for (let step = 0; step < steps; step++) {
    const name = step < 3 ? ['open', 'openAgain', 'openAgain'][step] : next();
    log.push(name);
    try { await actions[name](); } catch (error) { report(error.message.split('\n')[0]); }
    await settle();
    const now = await read();
    if (now.error) { report('the viewer stopped'); break; }
    if (now.visible !== now.drawn) report(`the list counts ${now.visible} shown structures but the model draws ${now.drawn}`);
    if (now.status !== `${now.visible}/${now.total} cấu trúc đang hiện`) report(`the status reads "${now.status}"`);
    if (now.selected !== now.picked) report('the list and the model select different structures');
    if (now.wrongBoxes) report(`${now.wrongBoxes} check boxes disagree with the model`);
    if (now.expected && now.heading !== now.expected) report(`the heading reads "${now.heading}" for ${now.expected}`);
    for (const problem of await auditLayout(page)) report(problem);
  }
  if (await page.locator('.information-panel.reader-expanded').count()) await actions.reader();
  // Going back only restores the first view when there is something to go back from.
  await actions.clearSearch(); await settle();
  await actions.folder(); await settle();
  while (await page.locator('.history-back').isEnabled()) { await actions.back(); await settle(); }
  const end = await read();
  if (log.length > 3 && !end.id && !end.target && end.visible !== end.total) report(`returning to the start shows ${end.visible} of ${end.total}`);
  if (end.explosion || end.separated) report('returning to the start leaves pieces apart');
  // The viewer gives no place to a structure outside the area it believes is free.
  if (start.places.some((value, index) => Number.isNaN(value) !== Number.isNaN(end.places[index]))) report('returning to the start keeps an outdated free area');
  if (start.places.some((value, index) => Math.abs(value - end.places[index]) >= 0.005)) report('returning to the start leaves the model somewhere else');
  return { problems: [...problems, ...errors], steps: log.length };
}

// Longer words, the dark theme and the largest text must still fit.
export async function checkModelSettings(page, { path, language, theme, fontSize }) {
  await page.addInitScript(({ language, theme, fontSize }) => {
    localStorage.setItem('human-atlas-language', language);
    localStorage.setItem('human-atlas-theme', theme);
    localStorage.setItem('soma-font-size', fontSize);
  }, { language, theme, fontSize });
  const problems = await openModel(page, path);
  const audit = async state => problems.push(...(await auditLayout(page)).map(problem => `${path} ${language} ${theme} ${fontSize}pt, ${state}: ${problem}`));
  await audit('opened');
  if (path === '/radiology') {
    await page.locator('#radiology-position:enabled').waitFor();
    for (const region of ['thorax', 'left-upper-limb']) {
      await page.evaluate(region => document.querySelector(`#radiology-region button[data-value="${region}"]`).click(), region);
      await page.waitForTimeout(100);
      await audit(region);
    }
  } else {
    await page.evaluate(() => {
      const { session } = window.sweep;
      const long = session.catalog.roots.flatMap(root => session.catalog.members(root.id)).filter(id => session.getSnapshot().visibleIds.has(id))
        .reduce((best, id) => (session.catalog.detail(id)?.names.vi.length ?? 0) > session.catalog.detail(best).names.vi.length ? id : best);
      session.browseStructure(long);
    });
    await page.waitForTimeout(100);
    await audit('longest name selected');
    problems.push(...await page.evaluate(language => {
      const { session } = window.sweep;
      return session.getSnapshot().structureIds.map(id => `${id} is named "${session.catalog.detail(id)?.names[language]}"`).filter(name => /\?|\ufffd|undefined|""/.test(name));
    }, language));
  }
  return { problems };
}

// Focusing narrows the wide reader, so the piece must end as large as when the reader was narrow all along.
export async function checkFocusFromWideReader(page) {
  // The reader must still be moving when the focus is measured.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const problems = await openModel(page, '/anatomy');
  await page.locator('.folder-toggle').first().click();
  for (let i = 0; i < 3; i++) await page.locator('ul .folder-toggle[aria-expanded="false"]').first().click();
  const rows = page.locator('.part-row .tree-name');
  const focus = async () => {
    await rows.nth(2).dblclick();
    await page.waitForTimeout(1200);
    return page.evaluate(() => window.sweep.runtime.viewer.camera_pose().distance);
  };
  const narrow = await focus();
  await rows.first().click();
  await page.locator('.information-width-toggle').click();
  await page.waitForTimeout(500);
  const wide = await focus();
  if (Math.abs(wide / narrow - 1) > 0.005) problems.push(`focusing from the wide reader puts the camera at ${wide} instead of ${narrow}`);
  return { problems };
}
