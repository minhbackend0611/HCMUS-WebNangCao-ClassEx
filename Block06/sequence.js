/**
 * Interactive SVG Sequence Diagram Renderer
 * Renders lifelines, directional message arrows, self-loops, and updates fixed details card.
 */

export class SequenceRenderer {
  constructor(svgElement, detailCardElement, controls = {}) {
    this.svg = svgElement;
    this.detailCard = detailCardElement;
    this.controls = controls; // { btnPrev, btnNext, btnPlay, btnReset, stepBadge }

    this.actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner', icon: 'terminal' },
      { id: 'pep', label: 'Task API (PEP)', sub: 'Policy Enforcement Point', icon: 'shield-check' },
      { id: 'pdp', label: 'Policy Engine (PDP)', sub: 'Policy Decision Point', icon: 'scale' },
      { id: 'db', label: 'Database', sub: 'Projects, Tasks, Members', icon: 'database' }
    ];

    this.steps = [];
    this.currentStep = 0; // 0 = not started (shows overview), 1..N = step N
    this.isPlaying = false;
    this.playTimer = null;

    this.initControls();
  }

  initControls() {
    if (this.controls.btnPrev) {
      this.controls.btnPrev.onclick = () => this.prev();
    }
    if (this.controls.btnNext) {
      this.controls.btnNext.onclick = () => this.next();
    }
    if (this.controls.btnReset) {
      this.controls.btnReset.onclick = () => this.reset();
    }
    if (this.controls.btnPlay) {
      this.controls.btnPlay.onclick = () => this.togglePlay();
    }

    // Keyboard navigation (Left/Right arrows when not typing in an input)
    document.addEventListener('keydown', (e) => {
      if (['input', 'textarea', 'select'].includes(document.activeElement?.tagName?.toLowerCase())) return;
      if (e.key === 'ArrowRight' || e.key === ' ' && !e.shiftKey) {
        if (this.currentStep < this.steps.length) {
          e.preventDefault();
          this.next();
        }
      } else if (e.key === 'ArrowLeft' || e.key === ' ' && e.shiftKey) {
        if (this.currentStep > 0) {
          e.preventDefault();
          this.prev();
        }
      }
    });
  }

  loadSteps(stepsData, overviewInfo = {}) {
    this.stopPlay();
    this.steps = stepsData || [];
    this.overviewInfo = overviewInfo;
    this.currentStep = this.steps.length > 0 ? 1 : 0; // default to first step or overview
    this.renderSvg();
    this.updateUI(false);
  }

  renderSvg() {
    if (!this.svg) return;

    const A = this.actors;
    const W = 1180;
    const n = Math.max(this.steps.length, 1);
    const top = 14;
    const hh = 88; // actor header height
    const pad = 95;
    const rowH = Math.min(84, Math.max(68, Math.floor((720 - top - hh) / n)));
    const y0 = top + hh + 48;
    const H = Math.max(650, y0 + (n - 1) * rowH + 60);

    const xs = A.map((a, k) => pad + k * ((W - 2 * pad) / (A.length - 1)));

    // Arrow markers defs
    let s = `
      <defs>
        <marker id="seq-arrow-back" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--pc)" />
        </marker>
        <marker id="seq-arrow-front" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--blue)" />
        </marker>
        <marker id="seq-arrow-ok" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--good)" />
        </marker>
        <marker id="seq-arrow-deny" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--gold)" />
        </marker>
        <marker id="seq-arrow-bad" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--bad)" />
        </marker>
      </defs>
    `;

    // Render Actor lifelines and headers
    A.forEach((a, k) => {
      const x = xs[k];
      s += `<line class="seq-life" x1="${x}" y1="${top + hh}" x2="${x}" y2="${H - 12}" />`;
      s += `
        <g class="seq-actor" data-actor="${a.id}">
          <rect x="${x - 110}" y="${top}" width="220" height="${hh}" rx="14" />
          <text class="actor-title" x="${x}" y="${top + 38}" text-anchor="middle">${a.label}</text>
          <text class="actor-sub" x="${x}" y="${top + 64}" text-anchor="middle">${a.sub}</text>
        </g>
      `;
    });

    // Render Steps
    this.steps.forEach((st, k) => {
      const f = A.findIndex(a => a.id === st.f);
      const t = A.findIndex(a => a.id === (st.t || st.f));
      const y = y0 + k * rowH;
      const ch = st.c || 'back';
      const labelText = `${st.l}`;

      let g = `<g class="seq-step ch-${ch}" data-k="${k + 1}">`;

      if (f === t) {
        // Self-loop call
        const x = xs[f];
        const w = Math.min(420, Math.max(220, labelText.length * 10.5 + 56));
        const left = Math.min(Math.max(x - w / 2, 8), W - w - 8);
        g += `
          <rect class="step-self" x="${left}" y="${y - 22}" width="${w}" height="42" rx="10" />
          <text class="step-text" x="${left + w / 2}" y="${y + 5}" text-anchor="middle">
            <tspan class="step-num">${k + 1}.</tspan> ${labelText}
          </text>
        `;
      } else {
        // Message line between actors
        const x1 = xs[f];
        const x2 = xs[t];
        const dir = x2 > x1 ? 1 : -1;
        const tx = (x1 + x2) / 2;

        const badgeW = labelText.length * 10.2 + 48;
        const badgeH = 26;

        g += `
          <line class="step-line" x1="${x1 + dir * 6}" y1="${y}" x2="${x2 - dir * 8}" y2="${y}" marker-end="url(#seq-arrow-${ch})" />
          <rect class="step-badge-bg" x="${tx - badgeW / 2}" y="${y - badgeH - 3}" width="${badgeW}" height="${badgeH}" rx="6" />
          <text class="step-text" x="${tx}" y="${y - 8}" text-anchor="middle">
            <tspan class="step-num">${k + 1}.</tspan> ${labelText}
          </text>
        `;
      }

      g += '</g>';
      s += g;
    });

    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.svg.innerHTML = s;

    // Attach click listener to each step on SVG
    this.svg.querySelectorAll('.seq-step').forEach(el => {
      el.addEventListener('click', () => {
        const stepNum = parseInt(el.getAttribute('data-k'), 10);
        this.goToStep(stepNum);
      });
    });
  }

  updateUI() {
    const total = this.steps.length;

    // All steps are visible simultaneously! Selected step is highlighted
    this.svg.querySelectorAll('.seq-step').forEach(el => {
      const k = parseInt(el.getAttribute('data-k'), 10);
      el.classList.toggle('is-selected', k === this.currentStep);
    });

    if (this.controls.stepBadge) {
      this.controls.stepBadge.textContent = total > 0 ? `Toàn bộ ${total} bước` : 'Chưa có bước';
      this.controls.stepBadge.className = 'stamp ok';
    }

    // Render into Fixed Detail Panel
    this.renderDetailPanel();
  }

  renderDetailPanel() {
    if (!this.detailCard) return;

    const total = this.steps.length;
    if (this.currentStep <= 0 || total === 0) {
      this.detailCard.innerHTML = `
        <div class="seq-cap-empty">
          <div class="cap-tag">Sơ đồ tuần tự</div>
          <h4>${this.overviewInfo.title || 'Chưa chọn test case'}</h4>
          <p class="muted">${this.overviewInfo.desc || 'Hãy chọn một test case bên danh sách để xem sơ đồ tương tác request/response.'}</p>
          <div class="tip-box">
            <span>💡 <b>Hướng dẫn:</b> Bạn có thể bấm trực tiếp vào từng mũi tên trên sơ đồ, hoặc dùng nút <b>Bước tiếp</b> để xem chi tiết từng công đoạn kiểm quyền.</span>
          </div>
        </div>
      `;
      return;
    }

    const st = this.steps[this.currentStep - 1];
    const fromActor = this.actors.find(a => a.id === st.f)?.label || st.f;
    const toActor = this.actors.find(a => a.id === (st.t || st.f))?.label || st.t;

    let traceHtml = '';
    if (st.trace && st.trace.length > 0) {
      traceHtml = `
        <div class="cap-section">
          <div class="section-title">Vết kiểm tra chính sách (Audit Trail):</div>
          <ul class="chk-list">
            ${st.trace.map(item => `
              <li class="${item.s}">
                <span class="chk-st">${item.s === 'ok' ? '✓' : item.s === 'fail' ? '✗' : '—'}</span>
                <div>
                  <div class="chk-name">${item.t}</div>
                  ${item.d ? `<div class="chk-desc">${item.d}</div>` : ''}
                </div>
              </li>
            `).join('')}
          </ul>
        </div>
      `;
    }

    this.detailCard.innerHTML = `
      <div class="seq-cap-content animate-fade">
        <div class="cap-header-row">
          <span class="cap-badge pill ${st.c === 'ok' ? 'ok' : st.c === 'bad' ? 'no' : st.c === 'deny' ? 'g' : 'b'}">${st.category || 'Chi tiết bước'}</span>
          <span class="cap-step-num">Bước ${this.currentStep} / ${total}</span>
        </div>

        <h4 class="cap-step-title">${st.summary || st.l}</h4>

        <div class="cap-actor-flow">
          <span class="actor-tag">${fromActor}</span>
          <span class="flow-arrow">➔</span>
          <span class="actor-tag">${toActor}</span>
        </div>

        <div class="cap-body-desc">
          ${st.detailHtml || `<p>${st.l}</p>`}
        </div>

        ${traceHtml}

        <div class="cap-footer-nav">
          <button class="btn sm" id="cap-prev-btn" ${this.currentStep <= 1 ? 'disabled' : ''}>← Bước trước</button>
          <button class="btn sm pri" id="cap-next-btn" ${this.currentStep >= total ? 'disabled' : ''}>Bước tiếp →</button>
        </div>
      </div>
    `;

    // Connect inner buttons
    const prevBtn = this.detailCard.querySelector('#cap-prev-btn');
    const nextBtn = this.detailCard.querySelector('#cap-next-btn');
    if (prevBtn) prevBtn.onclick = () => this.prev();
    if (nextBtn) nextBtn.onclick = () => this.next();
  }

  pulseStep(k) {
    const line = this.svg.querySelector(`.seq-step[data-k="${k + 1}"] line`);
    if (!line) return;

    const x1 = parseFloat(line.getAttribute('x1'));
    const x2 = parseFloat(line.getAttribute('x2'));
    const y = parseFloat(line.getAttribute('y1'));

    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('r', '6');
    circle.setAttribute('cy', y);
    circle.setAttribute('cx', x1);
    circle.setAttribute('class', 'seq-pulse-signal');
    circle.style.fill = getComputedStyle(line).stroke || 'var(--pc)';

    this.svg.appendChild(circle);

    const duration = 450;
    const start = performance.now();

    const animate = (time) => {
      const p = Math.min(1, (time - start) / duration);
      circle.setAttribute('cx', x1 + (x2 - x1) * p);
      if (p < 1) {
        requestAnimationFrame(animate);
      } else {
        circle.remove();
      }
    };
    requestAnimationFrame(animate);
  }

  next() {
    if (this.currentStep < this.steps.length) {
      this.currentStep++;
      this.updateUI(true);
      return true;
    }
    return false;
  }

  prev() {
    if (this.currentStep > 1) {
      this.currentStep--;
      this.updateUI(false);
      return true;
    }
    return false;
  }

  goToStep(n) {
    if (n >= 1 && n <= this.steps.length) {
      const isForward = n > this.currentStep;
      this.currentStep = n;
      this.updateUI(isForward);
    }
  }

  reset() {
    this.stopPlay();
    this.currentStep = this.steps.length > 0 ? 1 : 0;
    this.updateUI(false);
  }

  togglePlay() {
    if (this.isPlaying) {
      this.stopPlay();
    } else {
      this.startPlay();
    }
  }

  startPlay() {
    if (this.currentStep >= this.steps.length) {
      this.currentStep = 0;
    }
    this.isPlaying = true;
    if (this.controls.btnPlay) {
      this.controls.btnPlay.innerHTML = `<span>Tạm dừng</span>`;
      this.controls.btnPlay.classList.add('active');
    }

    this.playTimer = setInterval(() => {
      if (!this.next()) {
        this.stopPlay();
      }
    }, 1800);
  }

  stopPlay() {
    this.isPlaying = false;
    if (this.playTimer) {
      clearInterval(this.playTimer);
      this.playTimer = null;
    }
    if (this.controls.btnPlay) {
      this.controls.btnPlay.innerHTML = `<span>Tự động chạy ▶</span>`;
      this.controls.btnPlay.classList.remove('active');
    }
  }
}
