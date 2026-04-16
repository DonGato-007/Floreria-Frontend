/**
 * Vista Finanzas — Diseño mejorado + Capital de Trabajo
 */
import { FinanceService, CashboxService, EquityService } from '../services/api.js';
import { formatCurrency, formatDate } from '../utils/helpers.js';
import { Toast, showModal, closeModal, confirm, buildTable, showLoading, showError } from '../components/ui.js';
import { buildForm, attachFormHandlers } from '../components/form.js';
import Store from '../utils/store.js';

let financeCharts = {};

export async function renderFinances() {
  const main = document.getElementById('main-content');
  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">💳 Finanzas</h1>
        <p class="page-subtitle">Control de gastos, egresos y capital de trabajo</p>
      </div>
      <button class="btn btn-primary" onclick="window._financeCreate()">+ Registrar Gasto</button>
    </div>

    <div class="fin-tabs">
      <button class="fin-tab-btn active" data-tab="expenses" onclick="window._financeTab('expenses')">
        <span class="fin-tab-icon">💸</span> Gastos
      </button>
      <button class="fin-tab-btn" data-tab="charts" onclick="window._financeTab('charts')">
        <span class="fin-tab-icon">📈</span> Gráficos
      </button>
      <button class="fin-tab-btn" data-tab="daily" onclick="window._financeTab('daily')">
        <span class="fin-tab-icon">📅</span> Historial Diario
      </button>
      <button class="fin-tab-btn" data-tab="capital" onclick="window._financeTab('capital')">
        <span class="fin-tab-icon">💰</span> Capital de Trabajo
      </button>
    </div>

    <div id="finance-content"></div>
  `;

  window._financeTab    = (t) => switchFinanceTab(t);
  window._financeCreate = () => openFinanceForm(null);
  window._financeEdit   = (id) => openFinanceForm(id);
  window._financeDelete = (id) => deleteFinance(id);

  switchFinanceTab('expenses');
}

function switchFinanceTab(tab) {
  document.querySelectorAll('.fin-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  switch (tab) {
    case 'expenses': loadExpenses();       break;
    case 'charts':   loadFinanceCharts(); break;
    case 'daily':    loadDailyExpenses(); break;
    case 'capital':  loadCapitalPanel();  break;
  }
}

/* ══════════════════════════════════════════════════════
   TAB: GASTOS
══════════════════════════════════════════════════════ */
async function loadExpenses() {
  const content = document.getElementById('finance-content');
  content.innerHTML = `
    <div class="fin-filter-bar">
      <div class="form-group">
        <label class="form-label">Categoría</label>
        <select class="form-input" id="fin-cat" onchange="window._financeLoadExpenses()">
          <option value="">Todas</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Desde</label>
        <input type="date" class="form-input" id="fin-from" onchange="window._financeLoadExpenses()">
      </div>
      <div class="form-group">
        <label class="form-label">Hasta</label>
        <input type="date" class="form-input" id="fin-to" onchange="window._financeLoadExpenses()">
      </div>
    </div>
    <div class="card" style="padding:0">
      <div id="finance-table"><div class="page-loading"><div class="spinner"></div></div></div>
    </div>
  `;

  window._financeLoadExpenses = loadExpensesData;

  try {
    const res = await FinanceService.getCategories();
    const select = document.getElementById('fin-cat');
    (res.data || []).forEach(cat => {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat.replace(/_/g, ' ');
      select.appendChild(opt);
    });
  } catch {}

  await loadExpensesData();
}

async function loadExpensesData() {
  const container = document.getElementById('finance-table');
  if (!container) return;
  showLoading(container);
  try {
    const params = {};
    const c = document.getElementById('fin-cat')?.value;
    const f = document.getElementById('fin-from')?.value;
    const t = document.getElementById('fin-to')?.value;
    if (c) params.category = c;
    if (f) params.start_date = f;
    if (t) params.end_date = t;

    const res = await FinanceService.getAll({ ...params, limit: 100 });
    const columns = [
      { key: 'date', label: 'Fecha', render: (v) => `<span style="font-size:.8125rem;color:var(--text-muted)">${v}</span>` },
      { key: 'description', label: 'Descripción' },
      { key: 'category', label: 'Categoría', render: (v) => `<span class="fin-cat-badge">${v?.replace(/_/g, ' ')}</span>` },
      { key: 'payment_method', label: 'Método', render: (v) => v ? `<span class="fin-method-badge">${v}</span>` : '—' },
      { key: 'amount', label: 'Monto', render: (v) => `<span class="fin-amount-neg">${formatCurrency(v)}</span>` },
    ];
    container.innerHTML = buildTable(columns, res.data || [], {
      emptyMsg: 'Sin gastos registrados',
      actions: (row) => `
        <div style="display:flex;gap:.375rem">
          <button class="btn btn-sm btn-ghost btn-icon" onclick="window._financeEdit(${row.id})">✏️</button>
          <button class="btn btn-sm btn-danger btn-icon" onclick="window._financeDelete(${row.id})">🗑</button>
        </div>
      `
    });
  } catch (err) { showError(container, err.message); }
}

/* ══════════════════════════════════════════════════════
   TAB: GRÁFICOS
══════════════════════════════════════════════════════ */
async function loadFinanceCharts() {
  const content = document.getElementById('finance-content');
  content.innerHTML = `
    <div class="chart-grid chart-grid-2">
      <div class="card">
        <div class="card-header"><span class="card-title">Gastos por Categoría</span></div>
        <div class="chart-container"><canvas id="chart-fin-cat"></canvas></div>
      </div>
      <div class="card">
        <div class="card-header"><span class="card-title">Gastos Diarios (Últimos 30 días)</span></div>
        <div id="daily-fin-list" style="max-height:260px;overflow-y:auto"><div class="page-loading"><div class="spinner"></div></div></div>
      </div>
    </div>
  `;

  Object.values(financeCharts).forEach(c => c?.destroy());
  financeCharts = {};

  try {
    const [summaryRes, dailyRes] = await Promise.all([
      FinanceService.getSummaryByCategory(),
      FinanceService.getDaily(),
    ]);

    const summaryData = summaryRes.data || {};
    const byCategory = summaryData.by_category || [];
    const summaryTotals = summaryData.summary || {};
    const daily = dailyRes.data || [];

    const catCtx = document.getElementById('chart-fin-cat');
    if (catCtx) {
      const entries = byCategory.filter(item => parseFloat(item.total) > 0);
      financeCharts.cat = new Chart(catCtx, {
        type: 'doughnut',
        data: {
          labels: entries.map(item => item.category.replace(/_/g, ' ')),
          datasets: [{
            data: entries.map(item => parseFloat(item.total)),
            backgroundColor: ['#ef4444', '#f59e0b', '#8b5cf6', '#60a5fa', '#10b981', '#f97316', '#ec4899'],
            borderWidth: 2, borderColor: '#1a2032',
          }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { position: 'bottom', labels: { color: '#94a3b8', font: { size: 11 } } },
            tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${formatCurrency(ctx.raw)}` } }
          },
          cutout: '60%',
        }
      });
    }

    const dailyList = document.getElementById('daily-fin-list');
    if (dailyList) {
      if (!daily.length) {
        dailyList.innerHTML = '<div class="empty-state">Sin gastos registrados</div>';
      } else {
        const sorted = [...daily].sort((a, b) => new Date(b.date) - new Date(a.date));
        dailyList.innerHTML = sorted.map(d => {
          const amt = parseFloat(d.total_amount || 0);
          const cnt = parseInt(d.count || 0);
          return `
            <div class="fin-daily-row">
              <div>
                <div class="fin-daily-date">${d.date ? d.date.split('T')[0] : '—'}</div>
                <div class="fin-daily-count">${cnt} transacción${cnt !== 1 ? 'es' : ''}</div>
              </div>
              <span class="fin-amount-neg">${formatCurrency(amt)}</span>
            </div>
          `;
        }).join('');
      }
    }
  } catch (err) {
    content.innerHTML = `<p style="color:var(--red);padding:1rem">${err.message}</p>`;
  }
}

/* ══════════════════════════════════════════════════════
   TAB: HISTORIAL DIARIO
══════════════════════════════════════════════════════ */
async function loadDailyExpenses() {
  const content = document.getElementById('finance-content');
  content.innerHTML = `<div class="page-loading"><div class="spinner"></div></div>`;
  try {
    const res = await FinanceService.getDaily();
    const data = res.data || [];
    const today = new Date().toISOString().split('T')[0];
    const todayData = data.find(d => d.date && d.date.startsWith(today));
    const total = todayData ? parseFloat(todayData.total_amount || 0) : 0;
    const count = todayData ? parseInt(todayData.count || 0) : 0;

    const sorted = [...data].sort((a, b) => new Date(b.date) - new Date(a.date));
    const maxAmt = sorted.reduce((m, d) => Math.max(m, parseFloat(d.total_amount || 0)), 0) || 1;

    content.innerHTML = `
      <div class="kpi-grid" style="margin-bottom:1.25rem">
        <div class="kpi-card red">
          <span class="kpi-icon">📅</span>
          <div class="kpi-value">${formatCurrency(total)}</div>
          <div class="kpi-label">Gastos de Hoy</div>
        </div>
        <div class="kpi-card accent">
          <span class="kpi-icon">🔢</span>
          <div class="kpi-value">${count}</div>
          <div class="kpi-label">Transacciones Hoy</div>
        </div>
      </div>

      <div class="card" style="padding:0">
        <div class="card-header" style="padding:1rem 1.25rem">
          <span class="card-title">📅 Historial de Gastos Diarios</span>
          <span style="font-size:.75rem;color:var(--text-muted)">Últimos ${sorted.length} días con registros</span>
        </div>
        <div>
          ${sorted.length === 0
            ? '<div class="empty-state" style="padding:3rem">Sin datos disponibles</div>'
            : sorted.map(d => {
                const amt = parseFloat(d.total_amount || 0);
                const cnt = parseInt(d.count || 0);
                const barW = Math.round((amt / maxAmt) * 100);
                const isToday = d.date && d.date.startsWith(today);
                return `
                  <div class="fin-history-row ${isToday ? 'fin-history-today' : ''}">
                    <div class="fin-history-meta">
                      <span class="fin-history-date">${d.date ? d.date.split('T')[0] : '—'}</span>
                      ${isToday ? '<span class="fin-today-tag">hoy</span>' : ''}
                      <span class="fin-history-cnt">${cnt} registro${cnt !== 1 ? 's' : ''}</span>
                    </div>
                    <div class="fin-history-bar-wrap">
                      <div class="fin-history-bar-bg">
                        <div class="fin-history-bar-fill" style="width:${barW}%"></div>
                      </div>
                    </div>
                    <span class="fin-amount-neg fin-history-amt">${formatCurrency(amt)}</span>
                  </div>
                `;
              }).join('')
          }
        </div>
      </div>
    `;

    requestAnimationFrame(() => {
      document.querySelectorAll('.fin-history-bar-fill').forEach(b => {
        const w = b.style.width;
        b.style.width = '0%';
        setTimeout(() => { b.style.width = w; }, 80);
      });
    });

  } catch (err) { showError(content, err.message); }
}

/* ══════════════════════════════════════════════════════
   MODAL: CREAR / EDITAR GASTO
══════════════════════════════════════════════════════ */
async function openFinanceForm(id) {
  let expense = null;
  let categories = [];
  let payMethods = [];
  let cashbox = null;

  try {
    const [catRes, pmRes, expRes, cashRes] = await Promise.allSettled([
      FinanceService.getCategories(),
      FinanceService.getPaymentMethods(),
      id ? FinanceService.getById(id) : Promise.resolve(null),
      CashboxService.getStatus(),
    ]);
    categories = catRes.status === 'fulfilled' ? catRes.value.data || [] : [];
    payMethods = pmRes.status === 'fulfilled' ? pmRes.value.data || [] : [];
    expense = expRes.status === 'fulfilled' && expRes.value ? expRes.value.data : null;
    cashbox = cashRes.status === 'fulfilled' ? cashRes.value.data : null;
  } catch {}

  const user = Store.get('user');
  const fields = [
    { name: 'description', label: 'Descripción', required: true, placeholder: 'Ej: Compra de flores...', span: 2 },
    { name: 'amount', label: 'Monto (S/)', type: 'number', required: true, step: '0.01', min: '0.01' },
    { name: 'date', label: 'Fecha', type: 'date', required: true },
    { name: 'category', label: 'Categoría', type: 'select', required: true,
      options: categories.map(c => ({ value: c, label: c.replace(/_/g, ' ') })) },
    { name: 'payment_method', label: 'Método de Pago', type: 'select',
      options: payMethods.map(m => ({ value: m, label: m })) },
    { name: 'receipt_number', label: 'N° Comprobante', placeholder: 'Ej: B001-00123' },
    { name: 'notes', label: 'Notas', type: 'textarea', span: 2 },
  ];

  const today = new Date().toISOString().split('T')[0];
  const modal = showModal({
    title: id ? '✏️ Editar Gasto' : '+ Registrar Gasto',
    content: buildForm(fields, expense || { date: today }, { submitLabel: id ? 'Actualizar' : 'Registrar', onCancel: closeModal }),
    size: 'md',
  });
  modal.querySelector('#form-cancel')?.addEventListener('click', closeModal);
  attachFormHandlers(modal.querySelector('#dynamic-form'), async (data) => {
    data.created_by = user?.id;

    if (cashbox && cashbox.id) {
      data.cashbox_id = cashbox.id;
    }

    console.log('[DEBUG Finance create] Request data:', data);

    if (id) await FinanceService.update(id, data);
    else await FinanceService.create(data);
    Toast.success(id ? 'Gasto actualizado' : 'Gasto registrado');
    closeModal();
    loadExpensesData();
  });
}

async function deleteFinance(id) {
  if (!(await confirm('¿Eliminar este gasto?'))) return;
  try {
    await FinanceService.delete(id);
    Toast.success('Gasto eliminado');
    loadExpensesData();
  } catch (err) { Toast.error(err.message); }
}

/* ══════════════════════════════════════════════════════
   TAB: CAPITAL DE TRABAJO
══════════════════════════════════════════════════════ */
async function loadCapitalPanel() {
  const content = document.getElementById('finance-content');
  content.innerHTML = `<div class="page-loading"><div class="spinner"></div></div>`;

  try {
    // Get current month dates
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0];

    const [capitalRes, inventoryRes, wasteRes, cashRes, expensesRes] = await Promise.allSettled([
      EquityService.getCurrentCapital(),
      FinanceService.getInventoryValue(),
      FinanceService.getWasteValue({ start_date: startOfMonth, end_date: endOfMonth }),
      FinanceService.getCashInBoxes({ start_date: startOfMonth, end_date: endOfMonth }),
      FinanceService.getSummaryByCategory({ start_date: startOfMonth, end_date: endOfMonth }),
    ]);

    const capital = capitalRes.status === 'fulfilled' ? capitalRes.value : { current_capital: 0, source: 'environment' };
    const inventoryValue = inventoryRes.status === 'fulfilled' ? inventoryRes.value.data?.inventory_value || 0 : 0;
    const wasteValue = wasteRes.status === 'fulfilled' ? wasteRes.value.data?.waste_value || 0 : 0;
    const cashInBoxes = cashRes.status === 'fulfilled' ? cashRes.value.data?.cash_in_boxes || 0 : 0;
    const totalExpenses = expensesRes.status === 'fulfilled' ? expensesRes.value.data?.summary?.total_expenses || 0 : 0;

    const inventoryNet = inventoryValue - wasteValue;
    const projectedCapital = capital.current_capital + inventoryNet + cashInBoxes - totalExpenses;

    content.innerHTML = `
      <div class="capital-panel">
        <div class="capital-header">
          <h3>📊 Desglose del Capital de Trabajo</h3>
          <p>Período: ${now.toLocaleDateString('es-PE', { month: 'long', year: 'numeric' })}</p>
        </div>

        <div class="capital-breakdown">
          <div class="capital-item">
            <div class="capital-label">Capital Inicial</div>
            <div class="capital-value">${formatCurrency(capital.current_capital)}</div>
            <div class="capital-note">${capital.source === 'equity' ? 'Historial de cierres' : 'Valor inicial'}</div>
          </div>

          <div class="capital-item">
            <div class="capital-label">Valor del Inventario</div>
            <div class="capital-value positive">+${formatCurrency(inventoryValue)}</div>
          </div>

          <div class="capital-item">
            <div class="capital-label">Mermas del Período</div>
            <div class="capital-value negative">-${formatCurrency(wasteValue)}</div>
          </div>

          <div class="capital-item">
            <div class="capital-label">Efectivo en Cajas</div>
            <div class="capital-value positive">+${formatCurrency(cashInBoxes)}</div>
          </div>

          <div class="capital-item">
            <div class="capital-label">Total Gastos</div>
            <div class="capital-value negative">-${formatCurrency(totalExpenses)}</div>
          </div>

          <div class="capital-item total">
            <div class="capital-label">Capital Proyectado</div>
            <div class="capital-value ${projectedCapital >= 0 ? 'positive' : 'negative'}">${formatCurrency(projectedCapital)}</div>
          </div>
        </div>

        <div class="capital-actions">
          <button class="btn btn-primary" onclick="window._closePeriod()">
            🔒 Cerrar Mes
          </button>
          <p class="capital-warning">⚠️ Esta acción consolida el capital y no puede deshacerse.</p>
        </div>
      </div>
    `;

    window._closePeriod = () => closePeriod(now.getFullYear(), now.getMonth() + 1);

  } catch (err) {
    showError(content, err.message);
  }
}

async function closePeriod(year, month) {
  if (!(await confirm(`¿Cerrar el mes ${month}/${year}? Esta acción es irreversible.`))) return;

  try {
    await EquityService.closePeriod({ period_year: year, period_month: month });
    Toast.success('Mes cerrado exitosamente');
    loadCapitalPanel(); // Refresh
  } catch (err) {
    Toast.error(err.message);
  }
}
