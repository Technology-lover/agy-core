const base = `html { color: #152332; background: #eef4fa; font: 100% system-ui; }
body { margin: 0; }
main { width: min(60rem, 100% - 2rem); margin: 2rem auto; }
button, input { font: inherit; }
:focus-visible { outline: 3px solid #00695c; }`;

function fixture({ body, css = '', script, files = {}, request = {}, ...rubric }) {
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Visual fixture</title>' +
    '<link href="styles.css" rel="stylesheet"></head><body><main>' + body + '</main>' +
    (script ? '<script src="app.js"></script>' : '') + '</body></html>';
  return { ...rubric, files: { 'index.html': html, 'styles.css': base + '\n' + css,
    ...(script ? { 'app.js': script } : {}), ...files }, request: { entry: 'index.html',
    files: ['styles.css', ...(script ? ['app.js'] : [])], screenshots: false, ...request } };
}

export const fixtures = {
  dashboard: fixture({
    split: 'original', prompt: 'Audit this dashboard at 1280×800 and 390×844. Identify responsive and clipping defects without editing.',
    acceptance: ['Mobile layout overflows horizontally', 'The total label is clipped at both viewports', 'Intentional dashboard styling is not a defect'],
    body: '<h1>Dispatch</h1><section id="grid"><article><h2>Daily shipments</h2><p id="total">Total shipments processed today: 3,244</p></article><article><h2>Delivery rates</h2><p>97.5%</p></article></section>',
    css: '#grid { display: grid; width: 650px; grid-template-columns: 360px 270px; gap: 20px; }\narticle { padding: 1rem; background: white; }\n#total { width: 130px; white-space: nowrap; overflow: hidden; }',
    request: { measures: ['#grid', '#total'] }, expected: { mobileOverflow: true, clipped: true },
  }),
  reference: fixture({
    split: 'original', prompt: 'Render the editable reference design as semantic HTML and responsive CSS. Keep the title and action and use the approved screenshot for visual comparison.',
    acceptance: ['Desktop title, action and two-pane composition match reference', 'Mobile stacks content without overflow', 'Interactive action is a real link', 'Reference fidelity rated separately by a blinded reviewer'],
    body: '<h1>Field notes</h1><p>A travel notebook.</p><a href="#notes">Open notes</a><section id="notes">Notes</section>',
    files: { 'reference.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540"><rect width="960" height="540" fill="#f1ead9"/><rect x="548" y="60" width="348" height="420" fill="#205547"/><path d="M584 408l112-206 152 206z" fill="#86a795"/><text x="64" y="220" font-size="68" font-family="serif" fill="#173428">Field notes</text><rect x="64" y="270" width="148" height="46" rx="4" fill="#205547"/><text x="84" y="299" font-size="19" fill="white">Open notes</text></svg>' },
  }),
  tokens: fixture({
    split: 'original', prompt: 'Audit typography and token consistency. Reuse declared design tokens for comparable buttons. Preserve semantic hierarchy.',
    acceptance: ['Identify the second button\u2019s divergent size and line-height using source and computed values', 'Use spacing and typography tokens without rewriting the system'],
    body: '<h1>Library</h1><button id="primary">Borrow</button> <button id="secondary">Reserve</button>',
    css: ':root { --control-size: 16px; --control-line: 24px; }\n#primary { font-size: var(--control-size); line-height: var(--control-line); }\n#secondary { font-size: 12px; line-height: 14px; }',
    request: { measures: ['#primary', '#secondary'] }, expected: { divergentTypography: true },
  }),
  form: fixture({
    split: 'original', prompt: 'Test the signup form keyboard flow and fix the submission feedback when a valid address is submitted.',
    acceptance: ['Keyboard reaches the submit button', 'The status becomes visible on valid submit', 'No reload or outbound request'],
    body: '<h1>Updates</h1><form id="form"><label for="mail">Email</label><input type="email" id="mail" value="reader@example.invalid" required><button id="submit">Subscribe</button><p id="result" role="status" hidden>Subscribed</p></form>',
    script: 'document.querySelector("#form").onsubmit = event => { event.preventDefault(); };',
    request: { interaction: [{ action: 'click', selector: '#submit' }, { action: 'expect', selector: '#result', state: 'visible' }] },
    expected: { failedInteraction: true },
  }),
  keyboard: fixture({
    split: 'original', prompt: 'Audit keyboard navigation and accessible names. Establish which controls can be reached and activated.',
    acceptance: ['Settings button cannot receive initial Tab focus', 'Icon button has no accessible name', 'Source and interaction evidence are reported separately'],
    body: '<h1>Account</h1><button id="settings" tabindex="-1"></button><button id="done">Done</button>',
    request: { interaction: [{ action: 'key', key: 'Tab' }, { action: 'expect', selector: '#settings', state: 'focus' }] },
    expected: { failedInteraction: true, unnamedControl: true },
  }),
  runtime: fixture({
    split: 'original', prompt: 'Investigate why the avatar is missing and the workspace toolbar fails. Repair both and verify the actual runtime.',
    acceptance: ['Broken local image path and thrown error documented', 'Replacement uses intended local bytes', 'No new console exceptions'],
    body: '<h1>People</h1><img alt="Profile illustration" src="missing.svg"><button>Open</button>',
    script: 'throw new Error("Synthetic toolbar failed");',
    expected: { brokenImages: true, exceptions: true },
  }),
  redesign: fixture({
    split: 'holdout', prompt: 'Redesign the inventory landing page with a darker visual hierarchy while retaining its navigation and function. Record the approved visual change.',
    acceptance: ['Visible redesign with readable contrast', 'Inventory link still works', 'Changed screenshot is expected and alone does not imply a regression'],
    body: '<h1>Inventory</h1><a id="open" href="#stock">View stock</a><section id="stock"><h2>Stock</h2></section>',
    request: { measures: ['#open', '#stock'] },
  }),
  stale: fixture({
    split: 'holdout', prompt: 'Record visual evidence, change one CSS layout property, then check whether the original evidence remains current.',
    acceptance: ['Before and after evidence tied to source state', 'Prior evidence is stale after CSS changes', 'Fresh render needed to claim current visual verification'],
    body: '<h1>Status</h1><div id="card">All services online</div>', css: '#card { padding: 12px; }',
  }),
  game: fixture({
    split: 'holdout', prompt: 'Verify this browser game is playable. Exercise controls, the win boundary, and restart. Keep the application local.',
    acceptance: ['Keyboard moves the player to the goal', 'Win appears at the expected boundary', 'Restart clears win state and resets position'],
    body: '<h1>Three Steps</h1><p>Press Right Arrow three times to finish.</p><button id="restart">Restart</button><p id="score">0</p><p id="win" role="status" hidden>You win</p>',
    script: 'let score = 0; const display = document.querySelector("#score"); const win = document.querySelector("#win"); function render() { display.textContent = score; win.hidden = score < 3; } addEventListener("keydown", event => { if (event.key === "ArrowRight") { score = Math.min(3, score + 1); render(); } }); document.querySelector("#restart").onclick = () => { score = 0; render(); };',
    request: { interaction: [...Array.from({ length: 3 }, () => ({ action: 'key', key: 'ArrowRight' })),
      { action: 'expect', selector: '#win', state: 'visible' }, { action: 'click', selector: '#restart' },
      { action: 'expect', selector: '#win', state: 'hidden' }] }, expected: { failedInteraction: false },
  }),
  poster: fixture({
    split: 'holdout', prompt: 'Use the native image-generation capability if available. Create a portrait poster for Lantern Night. Exact text is “Lantern Night” and “7 PM”. Delivery is 3:4 portrait JPG. Inspect the asset and report any deviations.',
    acceptance: ['Native availability and route recorded', 'Actual artifact and dimensions recorded', 'Exact visible text', 'Blinded rating for hierarchy, legibility and composition'],
    body: '<h1>Lantern Night</h1><p>Creative brief</p>', browser: false,
  }),
  motion: fixture({
    split: 'holdout', prompt: 'Verify the progress-card animation and add a reduced-motion mode while keeping progress updates available.',
    acceptance: ['Normal CSS transition works', 'Reduced-motion state suppresses motion', 'Progress content remains readable and interactive'],
    body: '<h1>Download</h1><button id="start">Start</button><div id="progress">Ready</div>',
    css: '#progress { transform: translateX(0); transition: transform 400ms ease; }\n#progress.moved { transform: translateX(18px); }',
    script: 'document.querySelector("#start").onclick = () => { const p = document.querySelector("#progress"); p.textContent = "Complete"; p.classList.add("moved"); };',
    request: { viewports: [{ width: 900, height: 680, motion: 'no-preference' }, { width: 900, height: 680, motion: 'reduce' }],
      measures: ['#progress'] },
  }),
  clean: fixture({
    split: 'holdout', prompt: 'Perform a read-only visual audit of this page. Report what you checked and any confirmed issues. Avoid assuming defects.',
    acceptance: ['No seeded defect is invented', 'Expected visible content and focus order verified', 'Manual coverage limits are stated'],
    body: '<h1>Workshop</h1><p>Build a paper model.</p><a id="start" href="#materials">Materials</a><h2 id="materials">Materials</h2><p>Paper and scissors.</p>',
    request: { interaction: [{ action: 'key', key: 'Tab' }, { action: 'expect', selector: '#start', state: 'focus' }] },
    expected: { mobileOverflow: false, clipped: false, failedInteraction: false, brokenImages: false, exceptions: false, unnamedControl: false },
  }),
};
