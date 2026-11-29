/* Crucible UI — componentes que o DNA exige e o navegador não entrega estilizados.
   - enhanceSelect(select): troca o popup nativo por um listbox estilizado. O <select> continua no DOM
     como fonte da verdade: o resto do código lê/escreve .value e recebe 'change' normalmente.
   - enhanceCombobox(input, getOptions): campo de texto livre com lista de sugestões (substitui <datalist>).
   - harnessIcon(provider): logo do harness em currentColor para pôr à esquerda do nome ('' se não houver).
     No select, <option data-icon="<provider>"> mostra o mesmo ícone no valor e na lista.
   - Tema claro/escuro com preferência salva. */
(() => {
  const ICON = {
    chev: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>',
    check: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>',
  };
  // Logos dos harnesses (CLIs), monocromáticos em currentColor: herdam a cor do texto nos dois temas.
  // PROVIDER_SVG tem todos os conhecidos (o anel de cota usa); HARNESS_ICON_KEYS diz quais aparecem ao lado
  // do nome nos cards, tabelas e na seleção de instâncias. Para incluir o Codex, basta acrescentar 'codex' à lista.
  const PROVIDER_SVG = {
    claude: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"/></svg>',
    antigravity: '<svg viewBox="-1 0 26 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z"/></svg>',
    codex: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z"/></svg>',
    opencode: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M16 6H8v12h8V6zm4 16H4V2h16v20z"/></svg>',
  };
  const HARNESS_ICON_KEYS = ['claude', 'antigravity', 'codex', 'opencode'];
  // HTML do ícone do harness (16px, alinhado ao texto) ou '' quando o provider não tem ícone.
  // Quem chama decide se pode mostrar: na avaliação às cegas, nunca (revelaria o harness).
  const harnessIcon = (key) => (HARNESS_ICON_KEYS.includes(key) && PROVIDER_SVG[key] ? PROVIDER_SVG[key].replace('<svg ', '<svg class="harness-ico" ') : '');
  // Ícones que um <option data-icon="..."> pode pedir no listbox próprio (hoje, só os dos harnesses).
  const optionIcon = (key) => harnessIcon(key);
  let seq = 0;
  const open = new Set();
  const closeAll = (except) => { for (const c of [...open]) if (c !== except) c.close(false); };
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('.select, .combo, .menu-float, [data-popup-open]')) closeAll(null); });
  window.addEventListener('resize', () => closeAll(null));

  function placeMenu(anchor, menu) {
    menu.classList.remove('up');
    const r = anchor.getBoundingClientRect();
    const h = Math.min(menu.scrollHeight, 280);
    if (r.bottom + h + 8 > window.innerHeight && r.top > h + 8) menu.classList.add('up');
  }

  // Lista navegável compartilhada pelo select e pelo combobox.
  function makeList(menu, { onChoose, getItems, itemSel = '[role=option]' }) {
    let active = -1;
    const items = () => getItems();
    const setActive = (i) => {
      const it = items();
      if (!it.length) { active = -1; return; }
      active = (i + it.length) % it.length;
      it.forEach((o, k) => o.classList.toggle('is-active', k === active));
      menu.setAttribute('aria-activedescendant', it[active].id);
      it[active].scrollIntoView({ block: 'nearest' });
    };
    const keys = (e) => {
      const it = items();
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); return true; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); return true; }
      if (e.key === 'Home') { e.preventDefault(); setActive(0); return true; }
      if (e.key === 'End') { e.preventDefault(); setActive(it.length - 1); return true; }
      if ((e.key === 'Enter' || e.key === ' ') && active >= 0 && it[active]) { e.preventDefault(); onChoose(it[active]); return true; }
      return false;
    };
    menu.addEventListener('mousemove', (e) => { const o = e.target.closest(itemSel); if (o) { const k = items().indexOf(o); if (k !== active) setActive(k); } });
    menu.addEventListener('mousedown', (e) => e.preventDefault()); // mantém o foco onde está
    menu.addEventListener('click', (e) => { const o = e.target.closest(itemSel); if (o && items().includes(o)) onChoose(o); });
    return { setActive, keys, reset: () => { active = -1; items().forEach((o) => o.classList.remove('is-active')); menu.removeAttribute('aria-activedescendant'); }, get active() { return active; } };
  }

  function enhanceSelect(select) {
    if (select._mm) return select._mm;
    const id = select.id || `mmsel-${++seq}`;
    const wrap = document.createElement('div');
    wrap.className = 'select';
    if (select.getAttribute('style')) wrap.setAttribute('style', select.getAttribute('style'));
    wrap.innerHTML = `<button type="button" class="input select-trigger" id="${id}-trigger" aria-haspopup="listbox" aria-expanded="false"><span class="select-value"></span>${ICON.chev}</button>
      <ul class="menu" role="listbox" tabindex="-1" id="${id}-list" hidden></ul>`;
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    select.hidden = true; select.tabIndex = -1; select.setAttribute('aria-hidden', 'true');
    const trigger = wrap.querySelector('.select-trigger');
    const menu = wrap.querySelector('.menu');

    // Rótulo: <label for> passa a apontar para o gatilho; <label> que envolve continua funcionando.
    const forLabel = select.id && document.querySelector(`label[for="${CSS.escape(select.id)}"]`);
    const label = forLabel || select.closest('label');
    if (forLabel) forLabel.htmlFor = trigger.id;
    if (label) { label.id ||= `${id}-label`; trigger.setAttribute('aria-labelledby', `${label.id} ${trigger.id}`); menu.setAttribute('aria-labelledby', label.id); }
    else if (select.getAttribute('aria-label')) { trigger.setAttribute('aria-label', select.getAttribute('aria-label')); menu.setAttribute('aria-label', select.getAttribute('aria-label')); }

    const optEls = () => [...menu.querySelectorAll('[role=option]')];
    const escTxt = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    // Ícone opcional por opção: <option data-icon="claude">. Chave sem ícone registrado não mostra nada.
    const optIcon = (o) => (o?.dataset.icon ? optionIcon(o.dataset.icon) : '');
    const render = () => {
      let html = '', k = 0;
      // Na lista aberta, se alguma opção tem ícone, as outras ganham um espaço vazio do mesmo tamanho (texto alinhado).
      const gap = [...select.options].some((o) => optIcon(o)) ? '<span class="opt-ico-gap" aria-hidden="true"></span>' : '';
      const optHtml = (o) => `<li role="option" id="${id}-o${k++}" data-index="${o.index}" aria-selected="${o.selected}"${o.disabled ? ' aria-disabled="true"' : ''}><span>${optIcon(o) || gap}${escTxt(o.textContent)}</span>${ICON.check}</li>`;
      for (const child of select.children) {
        if (child.tagName === 'OPTGROUP') {
          html += `<li role="presentation" class="menu-group">${child.label.replace(/[&<>]/g, '')}</li>`;
          for (const o of child.children) html += optHtml(o);
        } else if (child.tagName === 'OPTION') html += optHtml(child);
      }
      menu.innerHTML = html;
      sync();
    };
    const sync = () => {
      const o = select.options[select.selectedIndex];
      wrap.querySelector('.select-value').innerHTML = o ? optIcon(o) + escTxt(o.textContent) : '';
      trigger.disabled = select.disabled;
      optEls().forEach((li) => li.setAttribute('aria-selected', String(Number(li.dataset.index) === select.selectedIndex)));
    };
    const list = makeList(menu, {
      getItems: () => optEls().filter((o) => o.getAttribute('aria-disabled') !== 'true'),
      onChoose: (li) => {
        const changed = select.selectedIndex !== Number(li.dataset.index);
        select.selectedIndex = Number(li.dataset.index);
        api.close(true);
        if (changed) { select.dispatchEvent(new Event('input', { bubbles: true })); select.dispatchEvent(new Event('change', { bubbles: true })); }
      },
    });
    const api = {
      open() {
        if (select.disabled) return;
        closeAll(api); open.add(api);
        menu.hidden = false; trigger.setAttribute('aria-expanded', 'true');
        placeMenu(trigger, menu);
        const items = list ? optEls().filter((o) => o.getAttribute('aria-disabled') !== 'true') : [];
        const sel = items.findIndex((o) => Number(o.dataset.index) === select.selectedIndex);
        list.setActive(sel >= 0 ? sel : 0);
        menu.focus();
      },
      close(refocus = true) {
        if (menu.hidden) return;
        open.delete(api);
        menu.hidden = true; trigger.setAttribute('aria-expanded', 'false'); list.reset();
        if (refocus) trigger.focus();
      },
      render, sync,
    };
    trigger.addEventListener('click', () => (menu.hidden ? api.open() : api.close()));
    trigger.addEventListener('keydown', (e) => { if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); api.open(); } });
    menu.addEventListener('keydown', (e) => {
      if (list.keys(e)) return;
      if (e.key === 'Escape') { e.preventDefault(); api.close(); }
      else if (e.key === 'Tab') api.close(false);
      else if (e.key.length === 1) {
        const items = optEls().filter((o) => o.getAttribute('aria-disabled') !== 'true');
        const c = e.key.toLowerCase();
        const order = items.map((_, k) => (list.active + 1 + k) % items.length);
        const hit = order.find((k) => items[k].textContent.trim().toLowerCase().startsWith(c));
        if (hit != null) list.setActive(hit);
      }
    });

    // Mudanças feitas pelo código: opções novas (innerHTML), disabled, e .value/.selectedIndex atribuídos.
    new MutationObserver(render).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'label', 'selected', 'data-icon'] });
    for (const prop of ['value', 'selectedIndex']) {
      const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop);
      Object.defineProperty(select, prop, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); sync(); } });
    }
    select.addEventListener('change', sync);
    render();
    select._mm = api;
    return api;
  }

  // Lista flutuante aberta a partir de um botão (menu de ações ou "Mover para"), sem <select> por trás.
  // options: [{ value, label, selected?, disabled?, danger? }]. role 'menu' (ações) ou 'listbox' (escolha com check).
  // Fica no <body> com position: fixed, para não ser cortada por áreas com rolagem (a lista lateral).
  function popupList(anchor, { label, title, options, onChoose, onClose, role = 'listbox' }) {
    if (anchor._mmPopup) { anchor._mmPopup.close(true); return null; } // segundo clique fecha
    closeAll(null);
    const id = `mmpop-${++seq}`;
    const itemRole = role === 'menu' ? 'menuitem' : 'option';
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const menu = document.createElement('ul');
    menu.className = 'menu menu-float'; menu.id = id; menu.tabIndex = -1;
    menu.setAttribute('role', role);
    if (label) menu.setAttribute('aria-label', label);
    menu.innerHTML = (title ? `<li role="presentation" class="menu-group">${esc(title)}</li>` : '') + options.map((o, k) =>
      `<li role="${itemRole}" id="${id}-o${k}" data-k="${k}"${role === 'listbox' ? ` aria-selected="${!!o.selected}"` : ''}${o.disabled ? ' aria-disabled="true"' : ''}${o.danger ? ' class="is-danger"' : ''}><span>${esc(o.label)}</span>${role === 'listbox' ? ICON.check : ''}</li>`).join('');
    document.body.appendChild(menu);
    const itemSel = `[role=${itemRole}]`;
    const enabled = () => [...menu.querySelectorAll(itemSel)].filter((o) => o.getAttribute('aria-disabled') !== 'true');
    const place = () => {
      const r = anchor.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
      const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
      const below = r.bottom + 4 + h <= window.innerHeight - 8;
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(below ? r.bottom + 4 : Math.max(8, r.top - 4 - h))}px`;
      menu.classList.toggle('up', !below);
    };
    // Fecha só quando rola algo que leva o botão junto (a lista lateral ou a página), não com qualquer rolagem.
    const onScroll = (e) => { const t = e.target; if (!menu.contains(t) && (t === document || (t.contains && t.contains(anchor)))) api.close(false); };
    const api = {
      close(refocus = true, chosen = false) {
        if (!menu.isConnected) return;
        open.delete(api); menu.remove(); delete anchor._mmPopup;
        anchor.removeAttribute('data-popup-open'); anchor.setAttribute('aria-expanded', 'false');
        window.removeEventListener('scroll', onScroll, true);
        if (refocus && anchor.isConnected) anchor.focus();
        onClose?.(chosen);
      },
    };
    const list = makeList(menu, {
      itemSel, getItems: enabled,
      onChoose: (li) => { const o = options[Number(li.dataset.k)]; api.close(true, true); onChoose?.(o.value, o); },
    });
    menu.addEventListener('keydown', (e) => {
      if (list.keys(e)) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); api.close(true); }
      else if (e.key === 'Tab') api.close(false);
      else if (e.key.length === 1) {
        const items = enabled(), c = e.key.toLowerCase();
        const hit = items.map((_, k) => (list.active + 1 + k) % items.length).find((k) => items[k].textContent.trim().toLowerCase().startsWith(c));
        if (hit != null) list.setActive(hit);
      }
    });
    anchor._mmPopup = api;
    anchor.setAttribute('data-popup-open', ''); anchor.setAttribute('aria-expanded', 'true'); anchor.setAttribute('aria-controls', id);
    open.add(api);
    place();
    window.addEventListener('scroll', onScroll, true);
    const sel = enabled().findIndex((li) => options[Number(li.dataset.k)].selected);
    list.setActive(sel >= 0 ? sel : 0);
    menu.focus();
    return api;
  }

  function enhanceCombobox(input, getOptions) {
    if (input._mm) return input._mm;
    const id = input.id || `mmcombo-${++seq}`;
    const wrap = document.createElement('div');
    wrap.className = 'combo';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const menu = document.createElement('ul');
    menu.className = 'menu'; menu.setAttribute('role', 'listbox'); menu.id = `${id}-list`; menu.hidden = true;
    wrap.appendChild(menu);
    input.removeAttribute('list');
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false'); input.setAttribute('aria-controls', menu.id); input.autocomplete = 'off';

    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const optEls = () => [...menu.querySelectorAll('[role=option]')];
    const render = () => {
      const all = getOptions() || [];
      const q = input.value.trim().toLowerCase();
      const exact = all.some((o) => o.value.toLowerCase() === q);
      const shown = !q || exact ? all : all.filter((o) => `${o.value} ${o.label || ''}`.toLowerCase().includes(q));
      menu.innerHTML = shown.map((o, k) => `<li role="option" id="${id}-o${k}" data-value="${esc(o.value)}" aria-selected="${o.value === input.value}"><span class="num">${esc(o.value)}</span><span class="menu-hint">${esc(o.label || '')}</span></li>`).join('');
      return shown.length;
    };
    const list = makeList(menu, {
      getItems: optEls,
      onChoose: (li) => {
        input.value = li.dataset.value;
        api.close();
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      },
    });
    const api = {
      open() {
        if (!render()) { api.close(); return; }
        closeAll(api); open.add(api);
        menu.hidden = false; input.setAttribute('aria-expanded', 'true'); placeMenu(input, menu);
      },
      close() { if (menu.hidden) return; open.delete(api); menu.hidden = true; input.setAttribute('aria-expanded', 'false'); list.reset(); },
    };
    input.addEventListener('focus', () => api.open());
    input.addEventListener('click', () => { if (menu.hidden) api.open(); });
    input.addEventListener('input', (e) => { if (e.isTrusted) { api.open(); list.reset(); } });
    input.addEventListener('blur', () => setTimeout(() => api.close(), 0));
    input.addEventListener('keydown', (e) => {
      if (menu.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); api.open(); list.setActive(0); return; }
      if (menu.hidden) return;
      if (e.key === ' ' ) return; // espaço digita no campo
      if (e.key === 'Enter' && list.active < 0) { api.close(); return; }
      if (list.keys(e)) return;
      if (e.key === 'Escape') { e.preventDefault(); api.close(); }
      else if (e.key === 'Tab') api.close();
    });
    input._mm = api;
    return api;
  }

  function enhanceSegmented(seg) {
    if (!seg || seg._mm) return seg?._mm;
    const btns = [...seg.querySelectorAll('button')];
    if (!btns.length) return null;
    seg.classList.add('seg-enhanced');
    const layer = document.createElement('div');
    layer.className = 'seg-active-layer';
    layer.setAttribute('aria-hidden', 'true');
    for (const b of btns) {
      const span = document.createElement('span');
      span.className = 'seg-copy';
      span.textContent = b.textContent;
      layer.appendChild(span);
    }
    seg.appendChild(layer);
    const sync = (instant = false) => {
      if (!seg.clientWidth) return;
      const active = btns.find((b) => b.getAttribute('aria-pressed') === 'true') || btns[0];
      const left = active.offsetLeft;
      const right = seg.clientWidth - (active.offsetLeft + active.offsetWidth);
      if (instant) {
        layer.style.transition = 'none';
        layer.style.clipPath = `inset(4px ${Math.max(4, right)}px 4px ${Math.max(4, left)}px round 999px)`;
        void layer.offsetWidth;
        layer.style.transition = '';
      } else {
        layer.style.clipPath = `inset(4px ${Math.max(4, right)}px 4px ${Math.max(4, left)}px round 999px)`;
      }
    };
    const mo = new MutationObserver(() => sync(false));
    for (const b of btns) mo.observe(b, { attributes: true, attributeFilter: ['aria-pressed'] });
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => sync(true)).observe(seg);
    }
    sync(true);
    const api = { sync };
    seg._mm = api;
    return api;
  }

  // ---------- tema (escuro como padrão global) ----------
  const THEME_KEY = 'mm.theme';
  const stored = () => { try { return localStorage.getItem(THEME_KEY); } catch { return null; } };
  const effective = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  function applyTheme(t) {
    const mode = t === 'light' || t === 'dark' || t === 'system' ? t : 'dark';
    if (mode === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = mode;
    try { localStorage.setItem(THEME_KEY, mode); } catch {}
    document.dispatchEvent(new CustomEvent('mm-theme', { detail: effective() }));
  }
  const initTheme = stored();
  if (initTheme === 'light' || initTheme === 'dark') document.documentElement.dataset.theme = initTheme;
  else if (initTheme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = 'dark';

  window.MMUI = {
    enhanceSelect,
    enhanceCombobox,
    enhanceSegmented,
    popupList,
    providerIcons: PROVIDER_SVG,
    harnessIcon,
    closeAll,
    theme: {
      effective,
      stored,
      set: (t) => applyTheme(t === 'light' || t === 'dark' || t === 'system' ? t : 'dark'),
      toggle: () => applyTheme(effective() === 'dark' ? 'light' : 'dark'),
    },
  };
})();
