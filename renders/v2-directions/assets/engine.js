/* Shared prototype engine for the three Data in Motion directions.
 * Binds to data attributes so each direction keeps its own visual language.
 * Scenario values come from assets/data.js, generated from the real scenario engine. */
(function () {
  const params = new URLSearchParams(location.search);
  const qtheme = params.get('theme');
  if (qtheme === 'dark' || qtheme === 'light') document.documentElement.dataset.theme = qtheme;

  const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n).toLocaleString('en-US');

  function wireThemeToggles() {
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
          b.setAttribute('aria-pressed', String(next === 'dark'));
          const label = b.querySelector('[data-theme-label]');
          if (label) label.textContent = next === 'dark' ? 'Light theme' : 'Dark theme';
        });
      });
    });
  }

  const LENS_STATES = {
    idle: {
      word: 'Idle',
      title: 'Nothing selected',
      body: 'Pick a station, a record, or a rule finding and the Lens will focus on it.',
      signal: 'No target selected, no pending or error signal.',
      action: null,
      tone: 'neutral',
    },
    explaining: {
      word: 'Explaining',
      title: 'Clean is degraded: 6 of 20 rows quarantined',
      body: '14 accepted, 6 quarantined, 0 pending from 20 received. The six rejected rows stay inspectable with reason codes.',
      signal: 'Scenario "quarantine", step 2 · Clean state degraded · reconciliation from buildScenario().',
      action: 'Show the rejected rows',
      target: 'quarantine',
      tone: 'focus',
    },
    validating: {
      word: 'Validating',
      title: 'Checking 10 rules on ruleset v1',
      body: 'A volume or retention rule stays blocked until a rate, size or duration is supplied. No result is shown before evaluate() returns.',
      signal: 'Architecture Studio evaluation pending · rule engine evaluate().',
      action: null,
      tone: 'focus',
    },
    processing: {
      word: 'Processing',
      title: 'Reading the recorded run',
      body: 'Three same-origin artifacts are loading and their hashes will be checked against the manifest.',
      signal: 'Single-flight request in flight · replay.ts watchdog armed.',
      action: null,
      tone: 'focus',
    },
    waiting: {
      word: 'Waiting',
      title: 'Event rate is blank',
      body: 'Enter events per second to evaluate the retention rules.',
      signal: 'Required field missing · parseNumberInput() rejects blank, never clamps.',
      action: 'Focus the event rate field',
      target: 'input',
      tone: 'neutral',
    },
    warning: {
      word: 'Warning',
      title: 'Retention uses more than 75% of broker capacity',
      body: 'Add headroom: increase capacity, shorten retention, or compress events. ARCH-004 fired at warning severity.',
      signal: 'Rule engine · ARCH-004 status warning · derived.retainedOverCapacityRatio.',
      action: 'Open ARCH-004',
      target: 'rules',
      tone: 'warn',
    },
    failure: {
      word: 'Failure',
      title: 'Replay hashes do not match the manifest',
      body: 'Reload from the recorded run. This is an integrity failure, not a timeout; nothing is reported as corrupt before the hash check completes.',
      signal: 'replay.ts classification: integrity · hash mismatches the manifest.',
      action: 'Review the hash check',
      target: 'hash',
      tone: 'fail',
    },
    recovery: {
      word: 'Recovery',
      title: 'The source answered again',
      body: 'Catch-up is in progress. Collect is working; downstream stages remain amber until data reaches them.',
      signal: 'Scenario "source-failure", step 6 · Collect working, four dependants degraded.',
      action: null,
      tone: 'ok',
    },
  };

  function mountLens() {
    const root = document.querySelector('[data-lens-demo]');
    if (!root) return;
    const buttons = [...root.querySelectorAll('[data-lens-state]')];
    const setState = (state) => {
      const s = LENS_STATES[state] || LENS_STATES.idle;
      root.dataset.lensState = state;
      const compEl = root.querySelector('[data-companion]');
      if (compEl) compEl.dataset.state = state;
      const word = root.querySelector('[data-lens-word]');
      if (word) word.textContent = s.word;
      const title = root.querySelector('[data-lens-title]');
      if (title) title.textContent = s.title;
      const body = root.querySelector('[data-lens-body]');
      if (body) body.textContent = s.body;
      const signal = root.querySelector('[data-lens-signal]');
      if (signal) signal.textContent = s.signal;
      const live = root.querySelector('[data-lens-live]');
      if (live) live.textContent = s.word + '. ' + s.title + '. ' + s.body;
      const chip = root.querySelector('[data-lens-chip]');
      if (chip) { chip.dataset.tone = s.tone; chip.textContent = s.word; }
      const action = root.querySelector('[data-lens-action]');
      if (action) {
        if (s.action) { action.hidden = false; action.textContent = s.action; }
        else action.hidden = true;
      }
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lensState === state)));
    };
    buttons.forEach((b) => b.addEventListener('click', () => setState(b.dataset.lensState)));
    const action = root.querySelector('[data-lens-action]');
    if (action) action.addEventListener('click', () => {
      const s = LENS_STATES[root.dataset.lensState] || LENS_STATES.idle;
      if (s.target === 'quarantine') {
        const q = document.querySelector('[data-quarantine-evidence]');
        if (q) q.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      } else if (s.target === 'input') {
        const input = document.getElementById('f-rate');
        if (input) input.focus();
      }
    });
    setState('explaining');
  }

  function getScenario(id) {
    return window.LL_DATA.scenarios[id] || window.LL_DATA.scenarios.normal;
  }

  function mountLab() {
    const root = document.querySelector('[data-lab]');
    if (!root) return;
    let scenarioId = root.dataset.scenario || 'quarantine';
    let index = 0;
    let playing = false;
    let speed = 1;
    let timer = null;

    const q = (sel) => root.querySelector(sel);
    const qa = (sel) => [...root.querySelectorAll(sel)];

    function render() {
      const scenario = getScenario(scenarioId);
      const step = scenario.steps[Math.min(index, scenario.steps.length - 1)];
      root.dataset.scenarioActive = scenarioId;
      root.dataset.step = String(step.index);
      const setText = (sel, text) => { const el = q(sel); if (el) el.textContent = text; };
      setText('[data-lab-scenario-name]', scenario.name);
      setText('[data-lab-source]', scenario.sourceName + ' · ' + scenario.transport);
      setText('[data-lab-summary]', scenario.summary);
      setText('[data-lab-title]', step.title);
      setText('[data-lab-step]', String(step.index + 1));
      setText('[data-lab-total]', String(scenario.steps.length));
      setText('[data-lab-arriving]', num(step.arriving));
      setText('[data-lab-what]', step.notes.whatHappened);
      setText('[data-lab-why]', step.notes.why);
      setText('[data-lab-recovery]', step.notes.recovery);
      setText('[data-lab-evidence]', step.notes.evidence);
      setText('[data-lab-affected]', step.notes.affected);
      setText('[data-lab-provenance]', scenario.evidence);
      const eq = q('[data-lab-equation]');
      if (eq) eq.textContent = `N reached Clean = accepted + quarantined + pending`;
      ['received', 'accepted', 'quarantined', 'pending', 'validated'].forEach((key) => {
        setText(`[data-recon="${key}"]`, num(step.reconciliation[key]));
      });
      qa('[data-stage]').forEach((el) => {
        const id = el.dataset.stage;
        const st = step.stages.find((x) => x.id === id);
        if (!st) return;
        el.dataset.state = st.state;
        const w = el.querySelector('[data-stage-word]');
        if (w) w.textContent = st.stateWord;
        const c = el.querySelector('[data-stage-count]');
        if (c) c.textContent = num(step.counts[id]);
        const dep = el.querySelector('[data-stage-dep]');
        if (dep) dep.textContent = st.dependency;
        el.setAttribute('aria-label', `${st.name}: ${st.stateWord}, ${num(step.counts[id])} ${st.metricLabel.toLowerCase()}`);
      });
      const recordsEl = q('[data-records]');
      if (recordsEl) {
        const recs = step.records;
        recordsEl.innerHTML = recs.length
          ? recs.map((r) => { const outcomeWord = step.reconciliation.processed ? r.outcome : 'arrived'; return `<li class="rec" data-outcome="${esc(outcomeWord)}" title="${esc(r.summary + (r.reason ? ' — ' + r.reason : ''))}"><span class="rec-key" aria-hidden="true">${esc(r.label === 'SYNTHETIC' ? 'S' : 'R')}</span><span class="rec-text">${esc(r.summary)}${r.reason ? ` <b>${esc(r.reason)}</b>` : ''}</span><span class="rec-out">${esc(outcomeWord)}</span></li>`; }).join('')
          : `<li class="rec-empty">No new records arrived at this step. Existing records stay accounted for.</li>`;
      }
      const acceptedEl = q('[data-accepted-records]');
      if (acceptedEl) {
        const acc = step.records.filter((r) => r.outcome === 'accepted');
        if (!step.reconciliation.processed) acceptedEl.textContent = 'Clean has not validated records yet at this step.';
        else acceptedEl.textContent = acc.length ? `${acc.length} record${acc.length === 1 ? '' : 's'} in this step accepted` : 'No accepted records in this step';
      }
      const quarEl = q('[data-quarantine-records]');
      if (quarEl) {
        const bad = step.records.filter((r) => r.outcome !== 'accepted');
        quarEl.innerHTML = step.reconciliation.quarantined > 0
          ? bad.map((r) => `<li><b>${esc(r.reason || r.outcome)}</b> · ${esc(r.summary)}</li>`).join('')
          : `<li class="muted">No rejected rows yet — Clean has not validated this step.</li>`;
      }
      qa('[data-scenario-btn]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scenarioBtn === scenarioId)));
      const playBtn = q('[data-lab-play]');
      if (playBtn) playBtn.textContent = playing ? 'Pause' : 'Play';
      const prev = q('[data-lab-prev]');
      if (prev) prev.disabled = index <= 0;
      const next = q('[data-lab-next]');
      if (next) next.disabled = index >= scenario.steps.length - 1;
    }

    function stop() { playing = false; if (timer) { clearInterval(timer); timer = null; } }
    function start() {
      const scenario = getScenario(scenarioId);
      if (index >= scenario.steps.length - 1) index = 0;
      playing = true;
      render();
      timer = setInterval(() => {
        const sc = getScenario(scenarioId);
        if (index >= sc.steps.length - 1) { stop(); render(); return; }
        index += 1;
        render();
      }, Math.round(1600 / speed));
    }

    qa('[data-scenario-btn]').forEach((b) => b.addEventListener('click', () => {
      scenarioId = b.dataset.scenarioBtn; index = 0; stop(); render();
    }));
    const playBtn = q('[data-lab-play]');
    if (playBtn) playBtn.addEventListener('click', () => { if (playing) { stop(); render(); } else start(); });
    const prev = q('[data-lab-prev]');
    if (prev) prev.addEventListener('click', () => { stop(); index = Math.max(0, index - 1); render(); });
    const next = q('[data-lab-next]');
    if (next) next.addEventListener('click', () => { stop(); index = Math.min(getScenario(scenarioId).steps.length - 1, index + 1); render(); });
    const reset = q('[data-lab-reset]');
    if (reset) reset.addEventListener('click', () => { stop(); index = 0; render(); });
    qa('[data-speed]').forEach((b) => b.addEventListener('click', () => {
      speed = Number(b.dataset.speed) || 1;
      qa('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      if (playing) { stop(); start(); }
    }));
    const seek = q('[data-lab-seek]');
    if (seek) seek.addEventListener('input', () => { stop(); index = Math.max(0, Math.min(getScenario(scenarioId).steps.length - 1, Number(seek.value))); render(); });
    render();
  }

  const ARCH_NODES = {
    source: { name: 'Source', key: 'sourceType', value: 'polling_api', state: 'explaining', title: 'Source is a polling API', body: 'One upstream request per interval. It is treated as an HTTP polling adapter, not a stream.', rules: [] },
    buffer: { name: 'Buffer', key: 'buffering', value: 'file', state: 'explaining', title: 'Buffer is a file staging area', body: 'No broker is configured, so throughput and retention rules that need a broker do not apply.', rules: [] },
    processor: { name: 'Processor', key: 'engine · checkpointing', value: 'python_consumer · off', state: 'warning', title: 'ARCH-001: checkpointing is off', body: 'A continuously running stateful job has checkpointing switched off. Enable checkpointing, or commit consumer offsets only after the sink write succeeds.', rules: ['ARCH-001'] },
    time: { name: 'Event time', key: 'timeSemantics · lateEventPolicy', value: 'event_time · none', state: 'warning', title: 'ARCH-002: no late-event policy', body: 'Windows are computed on event time but no late-event policy is defined. Define an allowed lateness window plus a drop-with-count, reprocess, or side-output action.', rules: ['ARCH-002'] },
    storage: { name: 'Store', key: 'storage · delivery', value: 'sqlite · at_least_once', state: 'explaining', title: 'Store is SQLite with at-least-once delivery', body: 'Deduplication is on and a deterministic identity is recorded, so a redelivered event keeps the same key. ARCH-007 passes on ruleset v1.', rules: ['ARCH-007'] },
  };

  function mountArchitecture() {
    const root = document.querySelector('[data-arch]');
    if (!root) return;
    const nodes = [...root.querySelectorAll('[data-node]')];
    nodes.forEach((node) => node.addEventListener('click', () => {
      nodes.forEach((n) => { n.classList.toggle('is-selected', n === node); n.setAttribute('aria-pressed', String(n === node)); });
      const info = ARCH_NODES[node.dataset.node];
      const set = (sel, text) => { const el = root.querySelector(sel); if (el) el.textContent = text; };
      set('[data-arch-name]', info.name);
      set('[data-arch-key]', info.key + ' = ' + info.value);
      set('[data-arch-title]', info.title);
      set('[data-arch-body]', info.body);
      const comp = root.querySelector('[data-companion]');
      if (comp) comp.dataset.state = info.state;
      const chip = root.querySelector('[data-arch-chip]');
      if (chip) { chip.dataset.tone = info.state === 'warning' ? 'warn' : 'focus'; chip.textContent = info.state === 'warning' ? 'Warning' : 'Explaining'; }
      root.querySelectorAll('[data-finding]').forEach((f) => {
        f.classList.toggle('is-linked', info.rules.includes(f.dataset.finding));
      });
    }));
  }

  wireThemeToggles();
  mountLens();
  mountLab();
  mountArchitecture();

  window.LL = { esc, num, LENS_STATES };
})();
