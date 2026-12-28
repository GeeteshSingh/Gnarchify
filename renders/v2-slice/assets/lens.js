/* Lens dock — deterministic focus assistant. Every sentence is passed in from a real engine value.
 * Implements the collapsing dock contract in docs/V2_ASSISTANT.md (dock, live region, escape, focus). */
(function () {
  const WORDS = {
    idle: 'Idle', explaining: 'Explaining', validating: 'Validating', processing: 'Processing',
    waiting: 'Waiting', warning: 'Warning', failure: 'Failure', recovery: 'Recovery',
  };

  let refs = null;
  let current = { state: 'idle', title: 'Nothing selected', text: 'Pick a station, a record, or a rule finding and the Lens will focus on it.', action: null };
  let recoveryTimer = null;
  let orbBig = null, orbMini = null;
  let onChange = null;

  function ensure() {
    if (refs) return refs;
    const aside = document.createElement('aside');
    aside.className = 'lens-dock';
    aside.setAttribute('aria-label', 'Lens assistant');
    aside.setAttribute('role', 'complementary');
    aside.dataset.open = 'true';
    aside.dataset.state = 'idle';

    const card = document.createElement('div');
    card.className = 'lens-card';
    card.dataset.open = 'true';
    card.dataset.state = 'idle';
    card.innerHTML =
      '<div class="lens-orb-wrap"><canvas class="lens-orb" width="152" height="152" aria-hidden="true"></canvas></div>' +
      '<div class="lens-body">' +
      '<div class="lens-head"><span class="lens-word" data-word>Idle</span>' +
      '<button class="lens-collapse" type="button" aria-label="Collapse Lens assistant">Collapse</button></div>' +
      '<p class="lens-title" data-title></p>' +
      '<p class="lens-text" data-text role="status" aria-live="polite"></p>' +
      '<div class="lens-action"></div>' +
      '</div>';

    const mini = document.createElement('button');
    mini.className = 'lens-dock__mini';
    mini.type = 'button';
    mini.dataset.state = 'idle';
    mini.setAttribute('aria-label', 'Lens: idle');
    mini.innerHTML = '<canvas class="lens-orb-mini" width="108" height="108" aria-hidden="true"></canvas><span class="lens-badge" aria-hidden="true"></span>';

    aside.appendChild(card);
    aside.appendChild(mini);
    const slot = document.getElementById('lens-slot');
    if (slot) { aside.classList.add('is-inline'); slot.appendChild(aside); } else document.body.appendChild(aside);

    refs = {
      aside, card, mini,
      word: card.querySelector('[data-word]'),
      title: card.querySelector('[data-title]'),
      text: card.querySelector('[data-text]'),
      action: card.querySelector('.lens-action'),
      collapse: card.querySelector('.lens-collapse'),
      orb: card.querySelector('.lens-orb'),
      orbMini: mini.querySelector('.lens-orb-mini'),
    };

    try {
      orbBig = new window.LensGL.Orb(refs.orb, { size: 76 });
      orbMini = new window.LensGL.Orb(refs.orbMini, { size: 54 });
    } catch (e) { /* SVG fallback is inside Orb */ }

    refs.collapse.addEventListener('click', () => setOpen(false, true));
    refs.mini.addEventListener('click', () => setOpen(true, true));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const active = document.activeElement;
      if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
      if (refs.aside.dataset.open === 'true' && refs.card.dataset.open === 'true') {
        setOpen(false, true);
      }
    });
    card.addEventListener('pointermove', (e) => {
      if (!orbBig) return;
      const r = refs.orb.getBoundingClientRect();
      orbBig.setLook(((e.clientX - r.left) / r.width - 0.5) * 2, -((e.clientY - r.top) / r.height - 0.5) * 2);
    });
    card.addEventListener('pointerleave', () => { if (orbBig) orbBig.setLook(0, 0); });

    render();
    if (window.innerWidth < 720 && new URLSearchParams(location.search).get('lens') !== 'expanded') setOpen(false, false);
    return refs;
  }

  function setOpen(open, moveFocus) {
    const r = ensure();
    r.aside.dataset.open = String(open);
    r.card.dataset.open = String(open);
    if (open) {
      if (orbBig) orbBig.refresh();
      if (moveFocus) r.collapse.focus();
    } else if (moveFocus) {
      r.mini.focus();
    }
  }

  function render() {
    const r = ensure();
    const st = current;
    r.card.dataset.state = st.state;
    r.aside.dataset.state = st.state;
    r.word.textContent = WORDS[st.state] || 'Idle';
    r.title.textContent = st.title || '';
    r.text.textContent = st.text || '';
    r.text.setAttribute('aria-live', st.state === 'failure' ? 'assertive' : 'polite');
    r.text.setAttribute('role', st.state === 'failure' ? 'alert' : 'status');
    r.mini.dataset.state = st.state;
    r.mini.setAttribute('aria-label', 'Lens: ' + (WORDS[st.state] || 'idle').toLowerCase());
    r.action.innerHTML = '';
    if (st.action && st.action.label) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-sm btn-ghost';
      b.textContent = st.action.label;
      b.addEventListener('click', () => { if (typeof st.action.onClick === 'function') st.action.onClick(); });
      r.action.appendChild(b);
    }
    if (orbBig) orbBig.setState(st.state);
    if (orbMini) orbMini.setState(st.state);
    if (typeof onChange === 'function') onChange(st);
  }

  window.LensDock = {
    show(next) {
      if (recoveryTimer) { clearTimeout(recoveryTimer); recoveryTimer = null; }
      current = Object.assign({ state: 'idle', title: '', text: '', action: null }, next);
      render();
      if (current.state === 'recovery') {
        const prev = current;
        recoveryTimer = setTimeout(() => {
          if (current === prev) this.show(current.after || { state: 'explaining', title: prev.title, text: prev.text });
        }, 4000);
      }
    },
    collapse() { setOpen(false, false); },
    expand() { setOpen(true, false); },
    isOpen() { return ensure().card.dataset.open === 'true'; },
    current() { return current; },
    onChange(fn) { onChange = fn; },
  };
})();
