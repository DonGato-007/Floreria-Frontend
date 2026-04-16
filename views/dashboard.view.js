/**
 * Vista Dashboard Principal
 */
import { DashboardService, FinanceService, EquityService } from '../services/api.js';
import { formatCurrency, formatNumber } from '../utils/helpers.js';
import { showLoading, showError } from '../components/ui.js';
import Store from '../utils/store.js';

let charts = {};

export async function renderDashboard() {
  const main = document.getElementById('main-content');
  showLoading(main, 'Cargando dashboard...');

  try {
    const [capitalRes, expensesRes, dailyRes, dashRes] = await Promise.allSettled([
      EquityService.getCurrentCapital(),
      FinanceService.getSummaryByCategory(),
      FinanceService.getDaily(),
      DashboardService.getAll(), // Keep for other data like sales
    ]);

    const capital = capitalRes.status === 'fulfilled' ? capitalRes.value : null;
    const expenses = expensesRes.status === 'fulfilled' ? expensesRes.value.data : null;
    const daily = dailyRes.status === 'fulfilled' ? dailyRes.value.data : null;
    const dash = dashRes.status === 'fulfilled' ? dashRes.value.data : null;

    main.innerHTML = buildDashboardHTML({ capital, expenses, daily, dash });

    Object.values(charts).forEach(c => c?.destroy());
    charts = {};

    if (expenses && daily) {
      renderExpensesChart(expenses);
      renderDailyTrendChart(daily);
    }

    if (dash) {
      renderLowStockChart(dash);
    }

  } catch (err) {
    showError(main, err.message);
  }
}

function buildDashboardHTML(data) {
  const { capital, expenses, daily, dash } = data;
  const currentCapital = capital?.current_capital || 0;
  const source = capital?.source || 'environment';
  const totalExpenses = expenses?.summary?.total_expenses || 0;
  const d = dash || {};
  const dailySales = d.daily_sales?.today || {};
  const lowStockCount = d.low_stock_products?.length || 0;
  const user = Store.get('user');
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';

  return `
    <div class="dash-hero">
      <div class="dash-hero-text">
        <h1 class="dash-greeting">${greeting}, ${user?.first_name || 'Usuario'} 👋</h1>
        <p class="dash-date">${new Date().toLocaleDateString('es-PE', { weekday:'long', year:'numeric', month:'long', day:'numeric' })}</p>
      </div>
      <button class="btn btn-secondary btn-sm dash-refresh-btn" onclick="import('./views/dashboard.view.js').then(m=>m.renderDashboard())">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
        Actualizar
      </button>
    </div>

    <!-- KPIs -->
    <div class="kpi-grid kpi-grid-3">
      <div class="kpi-card accent">
        <div class="kpi-card-inner">
          <div class="kpi-icon-wrap accent">💰</div>
          <div>
            <div class="kpi-value" id="kpi-capital">${formatCurrency(currentCapital)}</div>
            <div class="kpi-label">Capital Actual</div>
            <div class="kpi-delta ${source === 'equity' ? 'up' : 'neutral'}">${source === 'equity' ? '✓ Historial' : '⚠️ Inicial'}</div>
          </div>
        </div>
      </div>
      <div class="kpi-card red">
        <div class="kpi-card-inner">
          <div class="kpi-icon-wrap red">💸</div>
          <div>
            <div class="kpi-value">${formatCurrency(totalExpenses)}</div>
            <div class="kpi-label">Gastos del Período</div>
            <div class="kpi-delta down">📊 Este mes</div>
          </div>
        </div>
      </div>
      <div class="kpi-card ${lowStockCount > 0 ? 'orange' : 'purple'}">
        <div class="kpi-card-inner">
          <div class="kpi-icon-wrap ${lowStockCount > 0 ? 'orange' : 'purple'}">📦</div>
          <div>
            <div class="kpi-value">${lowStockCount}</div>
            <div class="kpi-label">Bajo Stock</div>
            ${lowStockCount > 0
              ? `<div class="kpi-delta down">⚠️ Requieren reposición</div>`
              : `<div class="kpi-delta up">✓ Stock saludable</div>`}
          </div>
        </div>
      </div>
    </div>

    <!-- CHARTS ROW 1 -->
    <div class="dash-grid-main">
      <div class="card">
        <div class="card-header">
          <span class="card-title">Gastos por Categoría</span>
          <span class="card-subtitle">Distribución mensual</span>
        </div>
        <div class="chart-container"><canvas id="chart-expenses-category"></canvas></div>
      </div>
      <div class="card">
        <div class="card-header">
          <span class="card-title">Tendencia Diaria de Gastos</span>
        </div>
        <div class="chart-container"><canvas id="chart-daily-trend"></canvas></div>
      </div>
    </div>

    <!-- CHARTS ROW 2 -->
    <div class="dash-grid-secondary">
      <div class="card">
        <div class="card-header">
          <span class="card-title">🏆 Top Productos</span>
          <a href="#/reports" class="btn btn-ghost btn-sm">Ver reportes →</a>
        </div>
        <div id="top-sellers-list">${renderTopSellersList(d.top_sellers)}</div>
      </div>
      <div class="card">
        <div class="card-header">
          <span class="card-title">⚠️ Stock Bajo</span>
          <a href="#/inventory" class="btn btn-warning btn-sm">Gestionar →</a>
        </div>
        <div class="chart-container" style="height:200px"><canvas id="chart-low-stock"></canvas></div>
      </div>
    </div>
  `;
}

function renderTopSellersList(topSellers) {
  if (!topSellers?.length) {
    return '<div class="empty-state" style="padding:1.5rem">Sin datos de ventas</div>';
  }
  const medals = ['🥇','🥈','🥉'];
  return `<div class="top-sellers">
    ${topSellers.slice(0, 5).map((p, i) => `
      <div class="top-seller-row">
        <span class="top-seller-rank">${medals[i] || i + 1}</span>
        <div class="top-seller-info">
          <div class="top-seller-name">${p.name || p.product_name}</div>
          <div class="top-seller-units">${formatNumber(p.units_sold)} uds</div>
        </div>
        <div class="top-seller-revenue">${formatCurrency(p.total_revenue || p.revenue)}</div>
      </div>
    `).join('')}
  </div>`;
}

function renderExpensesChart(expenses) {
  const ctx = document.getElementById('chart-expenses-category');
  if (!ctx) return;

  const byCategory = expenses.by_category || {};
  const entries = Object.entries(byCategory).filter(([, v]) => v > 0);

  if (!entries.length) {
    ctx.parentElement.innerHTML = '<div class="empty-state" style="padding:1.5rem">Sin gastos registrados</div>';
    return;
  }

  charts.expenses = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: entries.map(([k]) => k),
      datasets: [{
        data: entries.map(([, v]) => v),
        backgroundColor: ['#ef4444','#f59e0b','#10b981','#60a5fa','#a78bfa','#8b5cf6'],
        borderWidth: 2,
        borderColor: '#1a2032',
        hoverOffset: 6,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { color: '#94a3b8', font: { size: 11 }, padding: 14 } },
        tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${formatCurrency(ctx.raw)}` } }
      },
      cutout: '68%',
    }
  });
}

function renderDailyTrendChart(daily) {
  const ctx = document.getElementById('chart-daily-trend');
  if (!ctx) return;

  if (!daily.length) {
    ctx.parentElement.innerHTML = '<div class="empty-state" style="padding:1.5rem">Sin datos diarios</div>';
    return;
  }

  charts.daily = new Chart(ctx, {
    type: 'line',
    data: {
      labels: daily.map(d => new Date(d.date).toLocaleDateString('es-PE', { month: 'short', day: 'numeric' })),
      datasets: [{
        label: 'Gastos Diarios',
        data: daily.map(d => d.total_amount || 0),
        borderColor: '#ef4444',
        backgroundColor: 'rgba(239,68,68,.12)',
        fill: true,
        tension: .4,
        pointBackgroundColor: '#ef4444',
        pointRadius: 4,
        pointHoverRadius: 6,
      }]
    },
    options: chartDefaults({ yFormatter: (v) => `S/ ${(v/1000).toFixed(1)}k` })
  });
}

function renderLowStockChart(dash) {
  const ctx = document.getElementById('chart-low-stock');
  if (!ctx) return;

  const products = (dash.low_stock_products || []).slice(0, 6);
  if (!products.length) {
    ctx.parentElement.innerHTML = '<div class="empty-state" style="padding:1.5rem">✅ Sin productos con stock bajo</div>';
    return;
  }

  charts.lowstock = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: products.map(p => p.name.length > 12 ? p.name.slice(0, 12) + '…' : p.name),
      datasets: [
        {
          label: 'Stock actual',
          data: products.map(p => parseInt(p.stock_cached) || 0),
          backgroundColor: '#ef444480',
          borderColor: '#ef4444',
          borderWidth: 1,
          borderRadius: 4,
        },
        {
          label: 'Stock mínimo',
          data: products.map(p => p.min_stock),
          backgroundColor: '#f59e0b30',
          borderColor: '#f59e0b',
          borderWidth: 1,
          borderRadius: 4,
        }
      ]
    },
    options: chartDefaults({ yFormatter: (v) => v })
  });
}

function chartDefaults({ yFormatter = (v) => v } = {}) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: '#94a3b8', font: { size: 11 } } },
      tooltip: {
        backgroundColor: '#1e2434',
        borderColor: '#2a3254',
        borderWidth: 1,
        titleColor: '#f0f4ff',
        bodyColor: '#94a3b8',
        padding: 10,
      }
    },
    scales: {
      x: { ticks: { color: '#64748b', font: { size: 10 } }, grid: { color: '#1f2a4520' } },
      y: {
        ticks: { color: '#64748b', font: { size: 10 }, callback: yFormatter },
        grid: { color: '#1f2a4520' }
      }
    }
  };
}


