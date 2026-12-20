// Progressive enhancement only: every form also works without JavaScript.
(() => {
  const hdr = document.querySelector('header');
  addEventListener('scroll', () => hdr && hdr.classList.toggle('scrolled', scrollY > 10), { passive: true });

  // Mobile menu
  const mb = document.querySelector('.menu-btn'), menu = document.getElementById('menu');
  if (mb && menu) mb.addEventListener('click', () => { const o = menu.classList.toggle('open'); mb.setAttribute('aria-expanded', o); });

  // Reveal on scroll
  const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const els = document.querySelectorAll('.reveal');
  if (rm || !('IntersectionObserver' in window)) els.forEach((e) => e.classList.add('in'));
  else {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.1 });
    els.forEach((el, i) => { el.style.transitionDelay = (i % 5) * 60 + 'ms'; io.observe(el); });
  }

  // Count-up impact numbers
  const counters = document.querySelectorAll('[data-count]');
  if (!rm && counters.length && 'IntersectionObserver' in window) {
    const co = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return; co.unobserve(e.target);
      const end = +e.target.dataset.count, t0 = performance.now();
      const step = (t) => { const p = Math.min(1, (t - t0) / 1400); e.target.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))).toLocaleString('en-NG'); if (p < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }));
    counters.forEach((c) => co.observe(c));
  }

  // Flash message auto-hide
  const fl = document.querySelector('.flash');
  if (fl) setTimeout(() => { fl.style.transition = 'opacity .5s'; fl.style.opacity = '0'; setTimeout(() => fl.remove(), 600); }, 7000);

  // Donation widget
  const amt = document.getElementById('d-amt'), btn = document.getElementById('donateBtn');
  if (amt && btn) {
    const chips = document.querySelectorAll('[data-amt]');
    const freq = () => (document.querySelector('input[name=frequency]:checked') || {}).value;
    const label = () => { btn.textContent = 'Donate ₦' + Number(amt.value || 0).toLocaleString('en-NG') + (freq() === 'monthly' ? ' / month' : ''); };
    const sync = () => chips.forEach((b) => b.classList.toggle('on', b.dataset.amt === amt.value));
    chips.forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.amt === '') { chips.forEach((x) => x.classList.remove('on')); b.classList.add('on'); amt.value = ''; amt.focus(); }
      else { amt.value = b.dataset.amt; sync(); }
      label();
    }));
    amt.addEventListener('input', () => { sync(); label(); });
    document.querySelectorAll('.toggle input').forEach((r) => r.addEventListener('change', () => {
      document.querySelectorAll('.toggle label').forEach((l) => l.classList.toggle('on', l.contains(document.querySelector('.toggle input:checked'))));
      label();
    }));
    label();
    if (!document.body.dataset.static) document.getElementById('donateForm').addEventListener('submit', () => { btn.disabled = true; btn.textContent = 'Redirecting to secure payment…'; });
  }

  // Impact map (Leaflet + OpenStreetMap) with coloured pins and type-of-work filters
  const map = document.getElementById('map');
  if (map) {
    const init = () => {
      if (!window.L) return setTimeout(init, 150);
      const places = JSON.parse(map.dataset.places || '[]');
      const m = L.map(map, { scrollWheelZoom: false }).setView([4.75, 6.1], 9);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
      const pin = (c) => L.divIcon({ className: 'pin', html: `<span style="display:block;width:22px;height:22px;border-radius:50% 50% 50% 0;background:${c};border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);transform:rotate(-45deg)"></span>`, iconSize: [22, 22], iconAnchor: [11, 22] });
      const markers = places.map((p) => {
        const mk = L.marker([p.lat, p.lng], { icon: pin(p.color || '#D9A441') }).addTo(m);
        const div = document.createElement('div'); const b = document.createElement('b'); b.textContent = p.name; div.append(b);
        const meta = [p.category, p.lga].filter(Boolean).join(' · ');
        if (meta) div.append(document.createElement('br'), document.createTextNode(meta));
        if (p.note) div.append(document.createElement('br'), document.createTextNode(p.note));
        mk.bindPopup(div); return { mk, p };
      });
      const fit = (list) => { if (list.length > 1) m.fitBounds(list.map((x) => [x.p.lat, x.p.lng]), { padding: [40, 40], maxZoom: 12 }); else if (list.length) m.setView([list[0].p.lat, list[0].p.lng], 11); };
      fit(markers);
      document.addEventListener('mapfilter', (e) => {
        const cat = e.detail;
        fit(markers.filter(({ mk, p }) => { const on = !cat || p.category === cat; on ? mk.addTo(m) : mk.remove(); return on; }));
      });
    };
    init();
    // The list filter works even if the map library fails to load
    document.querySelectorAll('.map-filters button').forEach((btn) => btn.addEventListener('click', () => {
      const cat = btn.dataset.cat;
      document.querySelectorAll('.map-filters button').forEach((x) => x.classList.toggle('on', x === btn));
      document.querySelectorAll('.placelist li').forEach((li) => { li.hidden = !!cat && li.dataset.cat !== cat; });
      document.dispatchEvent(new CustomEvent('mapfilter', { detail: cat }));
    }));
  }

  // Copy buttons (staff dashboard)
  document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const el = document.querySelector(b.dataset.copy);
    try { await navigator.clipboard.writeText(el.value || el.textContent); } catch { el.select(); document.execCommand('copy'); }
    const t = b.textContent; b.textContent = 'Copied ✓'; setTimeout(() => { b.textContent = t; }, 1600);
  }));

  // Pre-select the fund from links like donate?campaign=flood-relief (needed on the static site)
  const fundSel = document.getElementById('d-fund'), qs = new URLSearchParams(location.search);
  if (fundSel && qs.get('campaign') && [...fundSel.options].some((o) => o.value === qs.get('campaign'))) fundSel.value = qs.get('campaign');

  // ---------- Static site (GitHub Pages): no server, so forms hand off to WhatsApp or email ----------
  const B = document.body.dataset;
  if (B.static) {
    const dlg = document.createElement('dialog');
    dlg.className = 'send-dialog';
    dlg.innerHTML = '<h3>Send your message</h3><p>Your details are ready. Choose how to send them to the Foundation, then press send in the app that opens.</p><pre></pre><div class="send-actions"><a class="btn btn-gold wa-send" target="_blank" rel="noopener">Send on WhatsApp</a><a class="btn btn-dark mail-send">Send by email</a></div><button type="button" class="linkbtn close">Cancel</button>';
    document.body.append(dlg);
    dlg.querySelector('.close').onclick = () => dlg.close();
    const labelOf = (el) => {
      const l = el.id && document.querySelector(`label[for="${el.id}"]`) || el.closest('label');
      if (!l) return el.placeholder || el.name;
      const c = l.cloneNode(true); c.querySelectorAll('input,select,textarea,a').forEach((x) => x.remove());
      return c.textContent.replace(/\s+/g, ' ').replace(/\(.*?\)/g, '').trim();
    };
    document.querySelectorAll('form').forEach((f) => f.addEventListener('submit', (e) => {
      e.preventDefault();
      if (f.classList.contains('lang')) return;
      const title = (f.querySelector('h3') || document.querySelector('h1') || {}).textContent || 'Enquiry';
      const lines = [];
      if (f.id === 'donateForm') {
        const amt = Number(f.amount.value || 0).toLocaleString('en-NG');
        const freq = (f.querySelector('input[name=frequency]:checked') || {}).value === 'monthly' ? ' every month' : '';
        lines.push(`I would like to give ₦${amt}${freq} to: ${f.campaign.selectedOptions[0].text}.`, `Name: ${f.name.value}`, `Email: ${f.email.value}`);
        if (f.anonymous && f.anonymous.checked) lines.push('Please list my gift as anonymous.');
        lines.push('Please send me the bank details to complete my gift.');
      } else {
        f.querySelectorAll('input,select,textarea').forEach((el) => {
          if (['hidden', 'submit', 'file'].includes(el.type) || el.classList.contains('hp') || !el.name) return;
          if (el.type === 'checkbox') { if (el.checked && el.name !== 'consent') lines.push('✔ ' + labelOf(el)); return; }
          if (el.value.trim()) lines.push(`${labelOf(el)}: ${el.value.trim()}`);
        });
        if (f.querySelector('input[name=consent]:checked')) lines.push('I confirm this information is true and agree to the privacy policy.');
        if (f.enctype === 'multipart/form-data') lines.push('I will send my supporting document in this chat.');
      }
      const text = `Hello Mr Ororowa Ebiowe Legacy Foundation,\n\n${title.trim()}\n${lines.join('\n')}`;
      dlg.querySelector('pre').textContent = text;
      dlg.querySelector('.wa-send').href = `https://wa.me/${B.wa}?text=${encodeURIComponent(text)}`;
      dlg.querySelector('.mail-send').href = `mailto:${B.email}?subject=${encodeURIComponent(title.trim())}&body=${encodeURIComponent(text)}`;
      dlg.showModal();
    }, true));
  }
})();
