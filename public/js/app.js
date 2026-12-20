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
    document.getElementById('donateForm').addEventListener('submit', () => { btn.disabled = true; btn.textContent = 'Redirecting to secure payment…'; });
  }

  // Impact map (Leaflet + OpenStreetMap)
  const map = document.getElementById('map');
  if (map) {
    const init = () => {
      if (!window.L) return setTimeout(init, 150);
      const places = JSON.parse(map.dataset.places || '[]');
      const m = L.map(map, { scrollWheelZoom: false }).setView([4.75, 6.1], 9);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
      const icon = L.divIcon({ className: 'pin', html: '<span style="display:block;width:22px;height:22px;border-radius:50% 50% 50% 0;background:#D9A441;border:3px solid #0E3B36;transform:rotate(-45deg)"></span>', iconSize: [22, 22], iconAnchor: [11, 22] });
      const pts = places.map((p) => {
        const mk = L.marker([p.lat, p.lng], { icon }).addTo(m);
        const div = document.createElement('div'); const b = document.createElement('b'); b.textContent = p.name; div.append(b);
        if (p.note) { div.append(document.createElement('br'), document.createTextNode(p.note)); }
        mk.bindPopup(div); return [p.lat, p.lng];
      });
      if (pts.length > 1) m.fitBounds(pts, { padding: [40, 40] });
    };
    init();
  }
})();
