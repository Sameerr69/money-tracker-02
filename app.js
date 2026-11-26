/* ==========================================================================
   SpendWise – frontend logic (plain JavaScript, no framework)

   Sections:
     1. Config & state
     2. API layer      -> talks to the C++ backend with fetch()
                          (falls back to localStorage if no backend is found)
     3. Helpers        -> money formatting, escaping, dates
     4. Rendering      -> summary cards, history list, charts
     5. Events         -> form, edit, delete, filters
     6. Start-up
   ========================================================================== */

function initExpenseTracker() {
  // Guard: never attach the listeners twice to the same page
  const form = document.getElementById('txForm');
  if (!form || form.dataset.ready) return;
  form.dataset.ready = 'true';

  // -------------------------------------------------------------------------
  // 1. CONFIG & STATE
  // -------------------------------------------------------------------------
  const CATEGORIES = {
    expense: [
      ['Food', '🍔'], ['Shopping', '🛍️'], ['Travel', '✈️'], ['Education', '📚'],
      ['Bills', '🧾'], ['Health', '💊'], ['Entertainment', '🎬'], ['Other', '📦'],
    ],
    income: [
      ['Salary', '💼'], ['Freelance', '💻'], ['Investment', '📈'], ['Gift', '🎁'], ['Other', '💰'],
    ],
  };
  const ALL_CATEGORIES = [...new Set([...CATEGORIES.expense, ...CATEGORIES.income].map((c) => c[0]))];
  const ICONS = Object.fromEntries([...CATEGORIES.income, ...CATEGORIES.expense]);
  const COLORS = ['#6c5ce7', '#f43f5e', '#10b981', '#f59e0b', '#0ea5e9', '#ec4899', '#8b5cf6', '#64748b'];

  let transactions = []; // the list we got from the backend
  let currentType = 'expense'; // which toggle is active in the form
  let editingId = null; // id of the transaction being edited (null = adding)
  let chartMode = 'category'; // 'category' | 'monthly'
  let chart = null; // Chart.js instance
  let demoMode = false; // true when no C++ backend is reachable

  const $ = (id) => document.getElementById(id);

  // -------------------------------------------------------------------------
  // 2. API LAYER
  // -------------------------------------------------------------------------
  const LS_KEY = 'spendwise-demo-data';

  function demoLoad() {
    const saved = localStorage.getItem(LS_KEY);
    if (saved) return JSON.parse(saved);
    // First visit in demo mode: add a few sample rows so the charts are not empty
    const d = (offset) => {
      const x = new Date();
      x.setDate(x.getDate() - offset);
      return x.toISOString().slice(0, 10);
    };
    const sample = [
      { id: 1, type: 'income', category: 'Salary', description: 'Monthly salary', date: d(12), amount: 3200 },
      { id: 2, type: 'expense', category: 'Food', description: 'Groceries', date: d(10), amount: 86.4 },
      { id: 3, type: 'expense', category: 'Bills', description: 'Electricity', date: d(8), amount: 74.2 },
      { id: 4, type: 'expense', category: 'Travel', description: 'Train tickets', date: d(6), amount: 120 },
      { id: 5, type: 'expense', category: 'Shopping', description: 'New sneakers', date: d(4), amount: 95 },
      { id: 6, type: 'income', category: 'Freelance', description: 'Logo project', date: d(3), amount: 450 },
      { id: 7, type: 'expense', category: 'Education', description: 'Online course', date: d(2), amount: 49 },
      { id: 8, type: 'expense', category: 'Entertainment', description: 'Cinema night', date: d(1), amount: 28 },
    ];
    localStorage.setItem(LS_KEY, JSON.stringify(sample));
    return sample;
  }
  const demoSave = (list) => localStorage.setItem(LS_KEY, JSON.stringify(list));

  const api = {
    async list() {
      try {
        const res = await fetch('/api/transactions');
        const isJson = (res.headers.get('content-type') || '').includes('json');
        if (!res.ok || !isJson) throw new Error('no backend');
        demoMode = false;
        return await res.json();
      } catch (e) {
        demoMode = true;
        return demoLoad();
      }
    },
    async add(tx) {
      if (demoMode) {
        const list = demoLoad();
        list.push({ ...tx, id: Math.max(0, ...list.map((t) => t.id)) + 1 });
        return demoSave(list);
      }
      await request('/api/transactions', 'POST', tx);
    },
    async update(id, tx) {
      if (demoMode) {
        return demoSave(demoLoad().map((t) => (t.id === id ? { ...tx, id } : t)));
      }
      await request('/api/transactions/' + id, 'PUT', tx);
    },
    async remove(id) {
      if (demoMode) return demoSave(demoLoad().filter((t) => t.id !== id));
      await request('/api/transactions/' + id, 'DELETE');
    },
  };

  async function request(url, method, body) {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let msg = 'Request failed';
      try { msg = (await res.json()).error || msg; } catch (e) { /* ignore */ }
      throw new Error(msg);
    }
    return res.json();
  }

  // -------------------------------------------------------------------------
  // 3. HELPERS
  // -------------------------------------------------------------------------
  const money = (n) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);

  const escapeHtml = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const todayISO = () => new Date().toISOString().slice(0, 10);

  const prettyDate = (iso) =>
    new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  // -------------------------------------------------------------------------
  // 4. RENDERING
  // -------------------------------------------------------------------------
  function renderSummary() {
    const inc = transactions.filter((t) => t.type === 'income');
    const exp = transactions.filter((t) => t.type === 'expense');
    const totalIncome = inc.reduce((s, t) => s + t.amount, 0);
    const totalExpense = exp.reduce((s, t) => s + t.amount, 0);
    const balance = totalIncome - totalExpense;

    $('totalIncome').textContent = money(totalIncome);
    $('totalExpense').textContent = money(totalExpense);
    $('balance').textContent = money(balance);
    $('incomeCount').textContent = inc.length + (inc.length === 1 ? ' transaction' : ' transactions');
    $('expenseCount').textContent = exp.length + (exp.length === 1 ? ' transaction' : ' transactions');
    $('balanceHint').textContent = totalIncome
      ? 'You have spent ' + Math.round((totalExpense / totalIncome) * 100) + '% of your income'
      : 'Income minus expenses';
  }

  function filteredTransactions() {
    const q = $('search').value.trim().toLowerCase();
    const type = $('filterType').value;
    const cat = $('filterCategory').value;
    return transactions
      .filter((t) => (type === 'all' || t.type === type) && (cat === 'all' || t.category === cat))
      .filter((t) => !q || (t.description + ' ' + t.category).toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id); // newest first
  }

  function renderList() {
    const rows = filteredTransactions();
    $('listEmpty').hidden = rows.length > 0;
    $('listEmpty').textContent = transactions.length
      ? 'No transactions match your filters.'
      : 'No transactions yet. Add your first one! ✨';

    $('list').innerHTML = rows
      .map((t) => `
        <li class="et-item">
          <div class="et-icon ${t.type}">${ICONS[t.category] || '💰'}</div>
          <div class="et-info">
            <b>${escapeHtml(t.description || t.category)}</b>
            <span><span class="et-pill">${escapeHtml(t.category)}</span>${prettyDate(t.date)}</span>
          </div>
          <div class="et-amount ${t.type}">${t.type === 'expense' ? '−' : '+'}${money(t.amount)}</div>
          <div class="et-actions">
            <button class="et-icon-btn" data-edit="${t.id}" title="Edit" aria-label="Edit">✏️</button>
            <button class="et-icon-btn del" data-delete="${t.id}" title="Delete" aria-label="Delete">🗑️</button>
          </div>
        </li>`)
      .join('');
  }

  function renderChart() {
    const Chart = window.Chart;
    if (!Chart) return; // Chart.js failed to load (e.g. offline)
    if (chart) chart.destroy();

    let config;
    if (chartMode === 'category') {
      // Doughnut: expenses grouped by category
      const totals = {};
      transactions
        .filter((t) => t.type === 'expense')
        .forEach((t) => (totals[t.category] = (totals[t.category] || 0) + t.amount));
      const labels = Object.keys(totals);
      $('chartEmpty').hidden = labels.length > 0;
      $('chart').style.display = labels.length ? 'block' : 'none';
      if (!labels.length) return;

      config = {
        type: 'doughnut',
        data: {
          labels,
          datasets: [{ data: labels.map((l) => totals[l]), backgroundColor: COLORS, borderWidth: 3, borderColor: '#fff' }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '62%',
          plugins: {
            legend: { position: 'bottom', labels: { usePointStyle: true, padding: 16 } },
            tooltip: { callbacks: { label: (c) => ' ' + c.label + ': ' + money(c.parsed) } },
          },
        },
      };
    } else {
      // Bar: income vs expenses for each month
      const months = {};
      transactions.forEach((t) => {
        const key = t.date.slice(0, 7); // "YYYY-MM"
        months[key] = months[key] || { income: 0, expense: 0 };
        months[key][t.type] += t.amount;
      });
      const keys = Object.keys(months).sort();
      $('chartEmpty').hidden = keys.length > 0;
      $('chart').style.display = keys.length ? 'block' : 'none';
      if (!keys.length) return;

      config = {
        type: 'bar',
        data: {
          labels: keys.map((k) => new Date(k + '-01T00:00:00').toLocaleDateString('en-US', { month: 'short', year: '2-digit' })),
          datasets: [
            { label: 'Income', data: keys.map((k) => months[k].income), backgroundColor: '#10b981', borderRadius: 8 },
            { label: 'Expenses', data: keys.map((k) => months[k].expense), backgroundColor: '#f43f5e', borderRadius: 8 },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'bottom', labels: { usePointStyle: true, padding: 16 } },
            tooltip: { callbacks: { label: (c) => ' ' + c.dataset.label + ': ' + money(c.parsed.y) } },
          },
          scales: { y: { beginAtZero: true, grid: { color: '#eef0f6' } }, x: { grid: { display: false } } },
        },
      };
    }
    chart = new Chart($('chart'), config);
  }

  function renderAll() {
    renderSummary();
    renderList();
    renderChart();
    $('modeBadge').textContent = demoMode ? 'Demo mode · browser storage' : '● Connected to C++ backend';
    $('modeBadge').className = 'et-badge ' + (demoMode ? 'demo' : 'online');
  }

  async function refresh() {
    transactions = await api.list();
    renderAll();
  }

  // -------------------------------------------------------------------------
  // 5. EVENTS
  // -------------------------------------------------------------------------
  function fillCategorySelect(selected) {
    $('category').innerHTML = CATEGORIES[currentType]
      .map(([name, icon]) => `<option value="${name}">${icon} ${name}</option>`)
      .join('');
    if (selected) $('category').value = selected;
  }

  function setType(type, selectedCategory) {
    currentType = type;
    document.querySelectorAll('.et-toggle-btn').forEach((b) => b.classList.toggle('active', b.dataset.type === type));
    fillCategorySelect(selectedCategory);
  }

  function resetForm() {
    editingId = null;
    $('txForm').reset();
    $('date').value = todayISO();
    setType('expense');
    $('formTitle').textContent = 'Add transaction';
    $('submitBtn').textContent = 'Add transaction';
    $('cancelBtn').hidden = true;
    $('formError').hidden = true;
  }

  function startEdit(id) {
    const t = transactions.find((x) => x.id === id);
    if (!t) return;
    editingId = id;
    setType(t.type, t.category);
    $('amount').value = t.amount;
    $('date').value = t.date;
    $('description').value = t.description || '';
    $('formTitle').textContent = 'Edit transaction';
    $('submitBtn').textContent = 'Save changes';
    $('cancelBtn').hidden = false;
    $('formError').hidden = true;
    $('txForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const tx = {
      type: currentType,
      amount: parseFloat($('amount').value),
      category: $('category').value,
      date: $('date').value,
      description: $('description').value.trim(),
    };
    try {
      if (editingId === null) await api.add(tx);
      else await api.update(editingId, tx);
      resetForm();
      await refresh();
    } catch (err) {
      $('formError').textContent = err.message;
      $('formError').hidden = false;
    }
  }

  async function handleListClick(e) {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.edit) startEdit(Number(btn.dataset.edit));
    if (btn.dataset.delete && confirm('Delete this transaction?')) {
      await api.remove(Number(btn.dataset.delete));
      if (editingId === Number(btn.dataset.delete)) resetForm();
      await refresh();
    }
  }

  // -------------------------------------------------------------------------
  // 6. START-UP
  // -------------------------------------------------------------------------
  $('filterCategory').innerHTML =
    '<option value="all">All categories</option>' + ALL_CATEGORIES.map((c) => `<option>${c}</option>`).join('');

  document.querySelectorAll('.et-toggle-btn').forEach((b) => b.addEventListener('click', () => setType(b.dataset.type)));
  document.querySelectorAll('.et-tab').forEach((b) =>
    b.addEventListener('click', () => {
      chartMode = b.dataset.chart;
      document.querySelectorAll('.et-tab').forEach((x) => x.classList.toggle('active', x === b));
      renderChart();
    })
  );
  $('txForm').addEventListener('submit', handleSubmit);
  $('cancelBtn').addEventListener('click', resetForm);
  $('list').addEventListener('click', handleListClick);
  ['search', 'filterType', 'filterCategory'].forEach((id) => $(id).addEventListener('input', renderList));

  resetForm();
  refresh();
}

// Expose for hosts that embed this file (e.g. the React preview shell)
window.initExpenseTracker = initExpenseTracker;

// When loaded with a normal <script src="app.js"> tag, start immediately.
// (document.currentScript is null when imported as a module.)
if (document.currentScript) initExpenseTracker();
