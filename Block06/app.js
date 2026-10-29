import {
  USERS,
  BASE,
  cloneDB,
  ACT,
  ACT_VI,
  REF_MATRIX,
  MATRIX,
  resetMatrix,
  IMPLS,
  IMPL_ORDER,
  TESTS,
  EXP_VI,
  runTest,
  generateSequenceSteps
} from './data.js';

import { SequenceRenderer } from './sequence.js';

class App {
  constructor() {
    this.currentVersion = 'v1'; // Default to V1 (Sửa IDOR/BOLA)
    this.currentTestId = 1;     // Default to test 1 (Anonymous đọc A1)
    this.testFilter = 'all';
    this.currentTab = 'oracle';
    this.activeCustomTest = null;

    this.initDOM();
    this.initSequenceRenderer();
    this.initVersionBar();
    this.initTestFilters();
    this.initBottomTabs();
    this.initCustomForm();
    this.initRBACMatrix();

    // Initial render
    this.switchVersion(this.currentVersion);
  }

  initDOM() {
    this.dom = {
      versionButtons: document.getElementById('version-buttons'),
      verDesc: document.getElementById('ver-desc'),
      verScore: document.getElementById('ver-score'),
      testList: document.getElementById('test-list'),
      testCountBadge: document.getElementById('test-count-badge'),
      filterButtons: document.querySelectorAll('.filter-btn'),
      btnRunAll: document.getElementById('btn-run-all'),

      // Sequence elements
      seqSvg: document.getElementById('seq-svg'),
      seqDetailCard: document.getElementById('seq-detail-panel'),
      btnPrevStep: document.getElementById('btn-step-prev'),
      btnNextStep: document.getElementById('btn-step-next'),
      btnPlayStep: document.getElementById('btn-step-play'),
      btnResetStep: document.getElementById('btn-step-reset'),
      stepBadge: document.getElementById('seq-step-badge'),

      // Bottom Tabs
      tabBtns: document.querySelectorAll('.tab-nav-btn'),
      tabPanels: document.querySelectorAll('.tab-content-panel'),
      oracleTableContainer: document.getElementById('oracle-table-container'),
      dbViewContainer: document.getElementById('db-view-container'),
      rbacMatrixContainer: document.getElementById('rbac-matrix-table'),
      btnResetMatrix: document.getElementById('btn-reset-matrix'),

      // Custom form
      customForm: document.getElementById('custom-req-form'),
      customCaller: document.getElementById('custom-caller'),
      customOp: document.getElementById('custom-op'),
      customTarget: document.getElementById('custom-target'),
      customRole: document.getElementById('custom-role'),
      customTenant: document.getElementById('custom-tenant')
    };

    if (this.dom.btnRunAll) {
      this.dom.btnRunAll.onclick = () => this.runAllTests();
    }
  }

  initSequenceRenderer() {
    this.seqRenderer = new SequenceRenderer(
      this.dom.seqSvg,
      this.dom.seqDetailCard,
      {
        btnPrev: this.dom.btnPrevStep,
        btnNext: this.dom.btnNextStep,
        btnPlay: this.dom.btnPlayStep,
        btnReset: this.dom.btnResetStep,
        stepBadge: this.dom.stepBadge
      }
    );
  }

  initVersionBar() {
    if (!this.dom.versionButtons) return;

    this.dom.versionButtons.innerHTML = IMPL_ORDER.map(verId => {
      const info = IMPLS[verId];
      return `
        <button class="ver-btn ${verId === this.currentVersion ? 'active' : ''}" data-ver="${verId}" title="${info.n}">
          <span>${info.h.replace('<br>', ' ')}</span>
        </button>
      `;
    }).join('');

    this.dom.versionButtons.querySelectorAll('.ver-btn').forEach(btn => {
      btn.onclick = () => {
        const verId = btn.getAttribute('data-ver');
        this.switchVersion(verId);
      };
    });
  }

  initTestFilters() {
    this.dom.filterButtons.forEach(btn => {
      btn.onclick = () => {
        this.dom.filterButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.testFilter = btn.getAttribute('data-filter');
        this.renderTestList();
      };
    });
  }

  initBottomTabs() {
    this.dom.tabBtns.forEach(btn => {
      btn.onclick = () => {
        const tab = btn.getAttribute('data-tab');
        this.dom.tabBtns.forEach(b => b.classList.toggle('active', b === btn));
        this.dom.tabPanels.forEach(panel => {
          panel.style.display = panel.id === `tab-${tab}` ? 'block' : 'none';
        });
        this.currentTab = tab;
      };
    });
  }

  initCustomForm() {
    if (!this.dom.customForm) return;

    this.dom.customForm.onsubmit = (e) => {
      e.preventDefault();
      const as = this.dom.customCaller.value === 'null' ? null : this.dom.customCaller.value;
      const op = this.dom.customOp.value;
      const id = this.dom.customTarget.value;
      const claimRole = this.dom.customRole.value ? this.dom.customRole.value.trim() : undefined;
      const claimTenant = this.dom.customTenant.value ? this.dom.customTenant.value.trim() : undefined;

      const customReq = { as, op, id, claimRole, claimTenant };
      const customTest = {
        id: 'custom',
        v: 'Custom',
        n: `Request Tùy Biến: ${as || 'Anonymous'} -> ${op} ${id}`,
        desc: `Request do bạn tự cấu hình: Caller=${as || 'none'}, Op=${op}, Target=${id}${claimRole ? ', role=' + claimRole : ''}${claimTenant ? ', tenant=' + claimTenant : ''}`,
        req: customReq,
        exp: 'ok'
      };

      this.activeCustomTest = customTest;
      this.loadSequenceForTest(customTest);
    };
  }

  initRBACMatrix() {
    if (this.dom.btnResetMatrix) {
      this.dom.btnResetMatrix.onclick = () => {
        resetMatrix();
        this.renderRBACMatrix();
        this.renderOracleTable();
        this.renderTestList();
        this.refreshCurrentTest();
      };
    }
  }

  switchVersion(verId) {
    this.currentVersion = verId;
    const info = IMPLS[verId] || IMPLS.v0;

    // Update version buttons
    if (this.dom.versionButtons) {
      this.dom.versionButtons.querySelectorAll('.ver-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-ver')) === verId;
        if (btn.getAttribute('data-ver') === verId) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });
    }

    // Update version description banner
    if (this.dom.verDesc) {
      this.dom.verDesc.innerHTML = `
        <strong>${info.n}:</strong> <span>${info.d}</span>
      `;
    }

    // Calculate score for this version
    const testResults = TESTS.map(t => runTest(verId, t));
    const passedCount = testResults.filter(r => r.pass).length;
    if (this.dom.verScore) {
      const isFull = passedCount === TESTS.length;
      this.dom.verScore.innerHTML = `
        <span class="stamp ${isFull ? 'ok' : 'wait'}">${passedCount} / ${TESTS.length} test qua</span>
      `;
    }

    // Refresh test list, sequence, oracle table, and database viewer
    this.renderTestList();
    this.renderOracleTable();
    this.renderDatabaseViewer();
    this.renderRBACMatrix();

    if (this.activeCustomTest) {
      this.loadSequenceForTest(this.activeCustomTest);
    } else {
      this.refreshCurrentTest();
    }
  }

  refreshCurrentTest() {
    const test = TESTS.find(t => t.id === this.currentTestId) || TESTS[0];
    this.loadSequenceForTest(test);
  }

  loadSequenceForTest(test) {
    const { steps, result, pass } = generateSequenceSteps(this.currentVersion, test);
    const verInfo = IMPLS[this.currentVersion];

    this.seqRenderer.loadSteps(steps, {
      title: test.n,
      desc: test.desc || `Chạy trên phiên bản ${verInfo.n}`
    });
  }

  selectTest(testId) {
    this.activeCustomTest = null;
    this.currentTestId = testId;
    const test = TESTS.find(t => t.id === testId);
    if (!test) return;

    // Highlight card
    if (this.dom.testList) {
      this.dom.testList.querySelectorAll('.test-item-card').forEach(card => {
        const id = parseInt(card.getAttribute('data-id'), 10);
        card.classList.toggle('active', id === testId);
      });
    }

    this.loadSequenceForTest(test);
  }

  renderTestList() {
    if (!this.dom.testList) return;

    let filteredTests = TESTS;
    if (this.testFilter !== 'all') {
      const targetV = parseInt(this.testFilter.replace('v', ''), 10);
      filteredTests = TESTS.filter(t => t.v === targetV);
    }

    if (this.dom.testCountBadge) {
      this.dom.testCountBadge.textContent = `${filteredTests.length} test`;
    }

    this.dom.testList.innerHTML = filteredTests.map(test => {
      const { status, pass } = runTest(this.currentVersion, test);
      const isSelected = !this.activeCustomTest && test.id === this.currentTestId;
      const httpMethod = test.http ? test.http.method : (test.req.op === 'read' ? 'GET' : 'PATCH');
      const httpPath = test.http ? test.http.path : `/tasks/${test.req.id}`;

      return `
        <div class="test-item-card ${isSelected ? 'active' : ''}" data-id="${test.id}">
          <div class="test-card-top">
            <span class="test-num-badge">V${test.v} #${test.id}</span>
            <span class="http-badge">${httpMethod} ${httpPath}</span>
            <span class="test-status-chip ${pass ? 'pass' : 'fail'}">
              <span>${pass ? '✓ ĐẠT' : '✗ TRƯỢT'}</span>
              <span>(${status})</span>
            </span>
          </div>

          <div class="test-title-text">${test.n}</div>

          <div class="test-meta-row">
            <span>Kỳ vọng: <b>${EXP_VI[test.exp]}</b></span>
            <span>Caller: <b>${test.req.as || 'Anonymous'}</b></span>
          </div>
        </div>
      `;
    }).join('');

    this.dom.testList.querySelectorAll('.test-item-card').forEach(card => {
      card.onclick = () => {
        const id = parseInt(card.getAttribute('data-id'), 10);
        this.selectTest(id);
      };
    });
  }

  runAllTests() {
    const results = TESTS.map(t => runTest(this.currentVersion, t));
    const passed = results.filter(r => r.pass).length;
    const total = TESTS.length;

    // Trigger visual notification
    const ver = IMPLS[this.currentVersion].n;
    alert(`Đã chạy toàn bộ ${total} test trên phiên bản [${ver}]:\n\n✓ Đạt: ${passed}/${total} test (${Math.round(passed / total * 100)}%)\n✗ Trượt: ${total - passed}/${total} test.`);
    this.renderTestList();
    this.renderOracleTable();
  }

  renderOracleTable() {
    if (!this.dom.oracleTableContainer) return;

    // Calculate all tests x all implementations matrix
    const matrix = IMPL_ORDER.map(implId => {
      return TESTS.map(test => runTest(implId, test));
    });

    const activeColIdx = IMPL_ORDER.indexOf(this.currentVersion);

    let html = `
      <table class="oracle-table">
        <thead>
          <tr>
            <th style="width: 46px;">Ver</th>
            <th style="min-width: 260px;">Test Case (Kỳ vọng)</th>
            ${IMPL_ORDER.map((implId, colIdx) => `
              <th class="col-ver ${colIdx === activeColIdx ? 'active' : ''}" data-impl="${implId}" title="Bấm để chọn phiên bản này">
                ${IMPLS[implId].h}
              </th>
            `).join('')}
          </tr>
        </thead>
        <tbody>
          ${TESTS.map((test, rowIdx) => {
            const isCurRow = !this.activeCustomTest && test.id === this.currentTestId;
            return `
              <tr class="${isCurRow ? 'row-active' : ''}" data-testid="${test.id}" style="cursor: pointer;">
                <td><span class="pill">${test.v}</span></td>
                <td>
                  <strong>#${test.id}. ${test.n}</strong>
                  <span class="muted" style="font-size:0.7rem;">(${EXP_VI[test.exp]})</span>
                </td>
                ${IMPL_ORDER.map((implId, colIdx) => {
                  const res = matrix[colIdx][rowIdx];
                  return `
                    <td class="cell-result ${colIdx === activeColIdx ? 'active-col' : ''} ${res.pass ? 'y' : 'n'}">
                      ${res.pass ? '✓' : '✗'}
                    </td>
                  `;
                }).join('')}
              </tr>
            `;
          }).join('')}
          <tr class="row-total">
            <td></td>
            <td><strong>Tổng số test qua</strong></td>
            ${IMPL_ORDER.map((implId, colIdx) => {
              const passCount = matrix[colIdx].filter(r => r.pass).length;
              return `
                <td class="cell-result ${colIdx === activeColIdx ? 'active-col' : ''}">
                  <strong>${passCount}/${TESTS.length}</strong>
                </td>
              `;
            }).join('')}
          </tr>
        </tbody>
      </table>
    `;

    this.dom.oracleTableContainer.innerHTML = html;

    // Click on column header to switch version
    this.dom.oracleTableContainer.querySelectorAll('th.col-ver').forEach(th => {
      th.onclick = () => {
        const implId = th.getAttribute('data-impl');
        this.switchVersion(implId);
      };
    });

    // Click on row to run that specific test
    this.dom.oracleTableContainer.querySelectorAll('tbody tr[data-testid]').forEach(tr => {
      tr.onclick = () => {
        const testId = parseInt(tr.getAttribute('data-testid'), 10);
        this.selectTest(testId);
      };
    });
  }

  renderDatabaseViewer() {
    if (!this.dom.dbViewContainer) return;

    const db = cloneDB();
    this.dom.dbViewContainer.innerHTML = `
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px;">
        <!-- Project Alpha -->
        <div class="card" style="border-color: var(--pc);">
          <h4 style="color: var(--pc); margin-bottom: 8px;">Project Alpha (tenant: alpha)</h4>
          <div class="muted small" style="margin-bottom: 8px;">Thành viên:</div>
          <div style="display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap;">
            <span class="pill ok">Alice: Owner</span>
            <span class="pill b">Bob: Member</span>
          </div>
          <div class="muted small" style="margin-bottom: 8px;">Các Task thuộc Alpha:</div>
          <ul style="font-size: 0.82rem; list-style: none; display: flex; flex-direction: column; gap: 6px;">
            <li style="padding: 6px; background: var(--muted); border-radius: 6px;">
              <b>A1:</b> Thiết kế màn hình đăng nhập <br>
              <small class="muted">Assignee: bob | Status: Open</small>
            </li>
            <li style="padding: 6px; background: var(--muted); border-radius: 6px;">
              <b>A2:</b> Viết tài liệu API <br>
              <small class="muted">Assignee: null (chưa giao) | Status: Open</small>
            </li>
          </ul>
        </div>

        <!-- Project Beta -->
        <div class="card" style="border-color: var(--blue);">
          <h4 style="color: var(--blue); margin-bottom: 8px;">Project Beta (tenant: beta)</h4>
          <div class="muted small" style="margin-bottom: 8px;">Thành viên:</div>
          <div style="display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap;">
            <span class="pill b">Charlie: Owner</span>
          </div>
          <div class="muted small" style="margin-bottom: 8px;">Các Task thuộc Beta:</div>
          <ul style="font-size: 0.82rem; list-style: none; display: flex; flex-direction: column; gap: 6px;">
            <li style="padding: 6px; background: var(--muted); border-radius: 6px;">
              <b>B1:</b> Ngân sách dự án Beta <br>
              <small class="muted">Assignee: charlie | Status: Open</small>
            </li>
            <li style="padding: 6px; background: var(--muted); border-radius: 6px;">
              <b>B2:</b> Kế hoạch phát hành Beta <br>
              <small class="muted">Assignee: null (chưa giao) | Status: Open</small>
            </li>
          </ul>
        </div>

        <!-- User Accounts & Admin -->
        <div class="card" style="border-color: var(--gold);">
          <h4 style="color: var(--gold); margin-bottom: 8px;">Danh sách tài khoản</h4>
          <ul style="font-size: 0.82rem; list-style: none; display: flex; flex-direction: column; gap: 6px;">
            <li><b>Alice:</b> tenant alpha</li>
            <li><b>Bob:</b> tenant alpha</li>
            <li><b>Charlie:</b> tenant beta</li>
            <li><b>Dana:</b> tenant alpha <span class="pill g">admin: true</span></li>
          </ul>
        </div>
      </div>
    `;
  }

  renderRBACMatrix() {
    if (!this.dom.rbacMatrixContainer) return;

    const roles = ['Viewer', 'Member', 'Owner'];
    let html = `
      <thead>
        <tr>
          <th>Role</th>
          ${ACT.map(a => `<th style="text-align: center;">${ACT_VI[a]}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${roles.map(r => `
          <tr>
            <td><strong>${r}</strong></td>
            ${ACT.map(a => `
              <td style="text-align: center;">
                <input type="checkbox" data-role="${r}" data-act="${a}" ${MATRIX[r][a] ? 'checked' : ''} style="cursor: pointer; width: 18px; height: 18px;">
              </td>
            `).join('')}
          </tr>
        `).join('')}
      </tbody>
    `;

    this.dom.rbacMatrixContainer.innerHTML = html;

    this.dom.rbacMatrixContainer.querySelectorAll('input[type="checkbox"]').forEach(box => {
      box.onchange = () => {
        const r = box.getAttribute('data-role');
        const a = box.getAttribute('data-act');
        MATRIX[r][a] = box.checked ? 1 : 0;
        this.renderOracleTable();
        this.renderTestList();
        this.refreshCurrentTest();
      };
    });
  }
}

function initApp() {
  new App();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
