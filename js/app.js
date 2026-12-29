(function () {
  const S = window.SiWargaStore;
  let state = S.loadData();

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  let activeView = 'dashboard';
  let iuranMode = 'bulanan';
  let selectedPayMonths = [];
  let selectedInvMonths = [];
  let activeCheckoutTab = 'qris';
  let pendingQrisImage = null;
  let currentAdmin = S.getAdminSession();
  let lastWargaLookup = '';

  // ==================== HELPERS ====================
  function $(id) {
    return document.getElementById(id);
  }

  function showToast(message, type = 'success') {
    const container = $('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3200);
  }

  function openModal(id) {
    $(id).classList.add('open');
  }

  function closeModal(id) {
    $(id).classList.remove('open');
  }

  function getUniqueRTs() {
    const set = new Set(state.residents.map(r => r.rt).filter(Boolean));
    return Array.from(set).sort();
  }

  function getTotalKasBalance() {
    return state.kas.reduce((acc, item) => {
      return item.type === 'in' ? acc + Number(item.amount) : acc - Number(item.amount);
    }, 0);
  }

  function persistAndRefresh() {
    S.saveData(state);
    renderAll();
    syncPushToCloud(true);
  }

  function updateSyncUI(mode = null) {
    const cfg = S.getSupabaseConfig();
    const resolved = mode || (cfg ? 'synced' : 'offline');

    const map = {
      offline: { text: '⚪ Lokal', sidebarText: '⚪ Mode Lokal (Offline)', badge: 'Belum Terhubung', cls: 'badge-neutral' },
      syncing: { text: '🔄 Sync...', sidebarText: '🔄 Menyinkronkan...', badge: 'Menyinkronkan...', cls: 'badge-warning' },
      synced: { text: '🟢 Cloud', sidebarText: '🟢 Terhubung ke Supabase', badge: 'Terhubung (Cloud Aktif)', cls: 'badge-success' },
      error: { text: '🔴 Sync Gagal', sidebarText: '🔴 Gagal Sinkron Cloud', badge: 'Gagal Terhubung', cls: 'badge-danger' }
    };
    const info = map[resolved] || map.offline;

    const pBtn = $('portal-sync-btn');
    const sBtn = $('sidebar-sync-btn');
    const badge = $('sb-status-badge');
    if (pBtn) pBtn.textContent = info.text;
    if (sBtn) sBtn.textContent = info.sidebarText;
    if (badge) {
      badge.textContent = info.badge;
      badge.className = `badge ${info.cls}`;
    }
  }

  async function syncPushToCloud(silent = false) {
    const cfg = S.getSupabaseConfig();
    if (!cfg) {
      updateSyncUI('offline');
      return;
    }
    try {
      updateSyncUI('syncing');
      await S.pushToSupabase(state);
      updateSyncUI('synced');
      if (!silent) showToast('Data lokal berhasil dikirim ke Supabase!');
    } catch (err) {
      updateSyncUI('error');
      if (!silent) showToast(err.message || 'Gagal mengirim data ke Supabase.', 'error');
    }
  }

  async function syncPullFromCloud(silent = false) {
    const cfg = S.getSupabaseConfig();
    if (!cfg) {
      updateSyncUI('offline');
      return;
    }
    try {
      updateSyncUI('syncing');
      const cloudData = await S.pullFromSupabase();
      if (cloudData) {
        state = cloudData;
        updatePortalVisibility(true);
        if (!silent) showToast('Data terbaru berhasil ditarik dari Supabase!');
      } else {
        // Cloud masih kosong: unggah data lokal awal ke cloud
        await S.pushToSupabase(state);
        if (!silent) showToast('Database cloud masih kosong — data awal berhasil diunggah ke Supabase.');
      }
      updateSyncUI('synced');
    } catch (err) {
      updateSyncUI('error');
      if (!silent) showToast(err.message || 'Gagal menarik data dari Supabase.', 'error');
    }
  }

  function compressImageFile(file, maxWidth = 800) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = ev => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let w = img.width;
          let h = img.height;
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        };
        img.onerror = reject;
        img.src = ev.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function getPaymentLink(invoiceId) {
    const base = window.location.href.split('?')[0].split('#')[0];
    return `${base}?pay=${encodeURIComponent(invoiceId)}`;
  }

  function copyTextToClipboard(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast(successMsg);
      }).catch(() => {
        prompt('Salin teks berikut:', text);
      });
    } else {
      prompt('Salin teks berikut:', text);
    }
  }

  // ==================== NAVIGATION ====================
  function switchView(viewName) {
    activeView = viewName;
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    document.querySelectorAll('.view-section').forEach(sec => {
      sec.classList.toggle('active', sec.id === `view-${viewName}`);
    });

    // Close mobile sidebar
    $('sidebar').classList.remove('open');
    $('sidebar-backdrop').classList.remove('open');

    renderCurrentView();
  }

  // ==================== RENDER: ORG & SIDEBAR ====================
  function renderOrgHeader() {
    const { rt, rw, lingkungan } = state.settings;
    $('sidebar-org-name').textContent = `${rt} / ${rw}`;
    $('sidebar-org-sub').textContent = lingkungan || 'Admin Iuran & Kas';
    $('mobile-org-title').textContent = `${rt} / ${rw}`;
    $('sidebar-saldo').textContent = S.formatRupiah(getTotalKasBalance());

    const waitingCount = (state.invoices || []).filter(inv => inv.status === 'waiting_verification').length;
    const badge = $('nav-verify-badge');
    if (badge) {
      badge.textContent = waitingCount;
      badge.style.display = waitingCount > 0 ? 'inline-flex' : 'none';
    }
  }

  function populateFilterDropdowns() {
    const rts = getUniqueRTs();
    ['iuran-filter-rt', 'warga-filter-rt'].forEach(selId => {
      const sel = $(selId);
      const prev = sel.value;
      sel.innerHTML = '<option value="all">Semua RT</option>' +
        rts.map(rt => `<option value="${S.escapeHtml(rt)}">${S.escapeHtml(rt)}</option>`).join('');
      if (rts.includes(prev)) sel.value = prev;
    });

    // Years for Iuran filter
    const years = [currentYear - 1, currentYear, currentYear + 1];
    const yearSel = $('iuran-filter-year');
    if (!yearSel.options.length) {
      yearSel.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
      yearSel.value = String(currentYear);
    }

    const monthSel = $('iuran-filter-month');
    if (!monthSel.options.length) {
      monthSel.innerHTML = S.MONTH_NAMES.map((m, idx) => `<option value="${idx + 1}">${m}</option>`).join('');
      monthSel.value = String(currentMonth);
    }

    // Kas category filter
    const kasCatSel = $('kas-filter-cat');
    const prevCat = kasCatSel.value;
    const allCats = [...new Set([...S.KAS_CATEGORIES.in, ...S.KAS_CATEGORIES.out])];
    kasCatSel.innerHTML = '<option value="all">Semua Kategori</option>' +
      allCats.map(c => `<option value="${S.escapeHtml(c)}">${S.escapeHtml(c)}</option>`).join('');
    if (allCats.includes(prevCat)) kasCatSel.value = prevCat;
  }

  // ==================== RENDER: DASHBOARD ====================
  function renderDashboard() {
    const curPrefix = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
    $('dashboard-subtitle').textContent = `Ringkasan kas dan kepatuhan iuran warga bulan ${S.MONTH_NAMES[currentMonth - 1]} ${currentYear}.`;

    const saldo = getTotalKasBalance();
    let monthIn = 0;
    let monthOut = 0;
    state.kas.forEach(k => {
      if (k.date && k.date.startsWith(curPrefix)) {
        if (k.type === 'in') monthIn += Number(k.amount);
        else monthOut += Number(k.amount);
      }
    });

    const wajibWarga = state.residents.filter(r => r.wajib === 'wajib');
    const unpaidWarga = [];
    let paidCount = 0;

    wajibWarga.forEach(w => {
      const paidMap = S.getPaidMonthsMap(state, w.id, currentYear);
      if (paidMap[currentMonth]) paidCount++;
      else unpaidWarga.push(w);
    });

    const pct = wajibWarga.length ? Math.round((paidCount / wajibWarga.length) * 100) : 0;

    $('dashboard-kpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Total Saldo Kas RT/RW</div>
        <div class="kpi-value">${S.formatRupiah(saldo)}</div>
        <div class="kpi-sub">Akumulasi seluruh buku kas</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pemasukan (${S.MONTH_SHORT[currentMonth - 1]})</div>
        <div class="kpi-value text-success">+ ${S.formatRupiah(monthIn)}</div>
        <div class="kpi-sub">Iuran &amp; pemasukan lain bulan ini</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pengeluaran (${S.MONTH_SHORT[currentMonth - 1]})</div>
        <div class="kpi-value text-danger">- ${S.formatRupiah(monthOut)}</div>
        <div class="kpi-sub">Operasional &amp; kegiatan bulan ini</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pelunasan Iuran (${S.MONTH_SHORT[currentMonth - 1]})</div>
        <div class="kpi-value">${paidCount} / ${wajibWarga.length} KK</div>
        <div class="kpi-progress"><div class="kpi-progress-bar" style="width:${pct}%"></div></div>
        <div class="kpi-sub">${pct}% sudah melunasi iuran</div>
      </div>
    `;

    // 6-month chart
    const monthsData = [];
    for (let i = -5; i <= 0; i++) {
      const { year, month } = S.shiftMonth(currentYear, currentMonth, i);
      const prefix = `${year}-${String(month).padStart(2, '0')}`;
      let mIn = 0;
      let mOut = 0;
      state.kas.forEach(k => {
        if (k.date && k.date.startsWith(prefix)) {
          if (k.type === 'in') mIn += Number(k.amount);
          else mOut += Number(k.amount);
        }
      });
      monthsData.push({ label: `${S.MONTH_SHORT[month - 1]}`, mIn, mOut });
    }
    const maxVal = Math.max(100000, ...monthsData.flatMap(d => [d.mIn, d.mOut]));

    $('cashflow-chart').innerHTML = monthsData.map(d => {
      const hIn = Math.round((d.mIn / maxVal) * 140);
      const hOut = Math.round((d.mOut / maxVal) * 140);
      return `
        <div class="chart-col" title="${d.label}: Masuk ${S.formatRupiah(d.mIn)} | Keluar ${S.formatRupiah(d.mOut)}">
          <div class="chart-bars">
            <div class="chart-bar in" style="height:${Math.max(4, hIn)}px"></div>
            <div class="chart-bar out" style="height:${Math.max(4, hOut)}px"></div>
          </div>
          <div class="chart-label">${d.label}</div>
        </div>
      `;
    }).join('');

    // Unpaid list
    $('unpaid-subtitle').textContent = unpaidWarga.length
      ? `${unpaidWarga.length} KK belum melunasi bulan ${S.MONTH_NAMES[currentMonth - 1]}`
      : `Semua warga wajib sudah lunas bulan ${S.MONTH_NAMES[currentMonth - 1]}!`;

    if (!unpaidWarga.length) {
      $('dashboard-unpaid-list').innerHTML = `<div class="text-muted" style="padding:16px 0;">🎉 Tidak ada tunggakan untuk bulan berjalan.</div>`;
    } else {
      $('dashboard-unpaid-list').innerHTML = unpaidWarga.map(w => {
        const tarif = S.getWargaTarif(state, w);
        return `
          <div class="unpaid-item">
            <div class="unpaid-item-info">
              <strong>${S.escapeHtml(w.blok)} — ${S.escapeHtml(w.nama)}</strong>
              <span>${S.escapeHtml(w.rt)} • Tagihan ${S.formatRupiah(tarif)}</span>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-quick-pay="${w.id}">Catat Bayar</button>
          </div>
        `;
      }).join('');
    }

    // Recent transactions
    const recent = [...state.kas]
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id.localeCompare(a.id))
      .slice(0, 5);

    $('dashboard-recent-tx').innerHTML = recent.length
      ? recent.map(k => `
        <tr>
          <td>${S.formatDateID(k.date)}</td>
          <td>${S.escapeHtml(k.desc)}</td>
          <td><span class="badge badge-neutral">${S.escapeHtml(k.category)}</span></td>
          <td>${S.escapeHtml(k.method)}</td>
          <td class="text-right ${k.type === 'in' ? 'text-success' : 'text-danger'}" style="font-weight:700;">
            ${k.type === 'in' ? '+' : '-'} ${S.formatRupiah(k.amount)}
          </td>
        </tr>
      `).join('')
      : `<tr><td colspan="5" class="text-muted">Belum ada transaksi kas.</td></tr>`;
  }

  // ==================== RENDER: IURAN WARGA ====================
  function renderIuran() {
    const year = Number($('iuran-filter-year').value) || currentYear;
    const month = Number($('iuran-filter-month').value) || currentMonth;
    const rtFilter = $('iuran-filter-rt').value;
    const statusFilter = $('iuran-filter-status').value;
    const search = $('iuran-search').value.trim().toLowerCase();

    $('iuran-month-group').style.display = iuranMode === 'bulanan' ? '' : 'none';
    $('iuran-status-group').style.display = iuranMode === 'bulanan' ? '' : 'none';

    $('iuran-panel-bulanan').style.display = iuranMode === 'bulanan' ? '' : 'none';
    $('iuran-panel-matriks').style.display = iuranMode === 'matriks' ? '' : 'none';
    $('iuran-panel-riwayat').style.display = iuranMode === 'riwayat' ? '' : 'none';

    const filteredResidents = state.residents.filter(r => {
      if (rtFilter !== 'all' && r.rt !== rtFilter) return false;
      if (search && !(`${r.nama} ${r.blok} ${r.rt}`.toLowerCase().includes(search))) return false;
      return true;
    });

    if (iuranMode === 'bulanan') {
      let totalTarget = 0;
      let totalCollected = 0;
      let countPaid = 0;
      let countUnpaid = 0;

      const rows = [];
      filteredResidents.forEach(w => {
        const paidMap = S.getPaidMonthsMap(state, w.id, year);
        const payment = paidMap[month];
        const tarif = S.getWargaTarif(state, w);

        let statusKey = 'unpaid';
        if (w.wajib === 'bebas') statusKey = 'exempt';
        else if (payment) statusKey = 'paid';

        if (w.wajib === 'wajib') {
          totalTarget += tarif;
          if (payment) {
            countPaid++;
            totalCollected += Number(payment.amountPerMonth || tarif);
          } else {
            countUnpaid++;
          }
        }

        if (statusFilter !== 'all' && statusKey !== statusFilter) return;

        let statusBadge = '<span class="badge badge-danger">Belum Bayar</span>';
        if (statusKey === 'paid') statusBadge = '<span class="badge badge-success">Lunas</span>';
        if (statusKey === 'exempt') statusBadge = '<span class="badge badge-neutral">Dibebaskan</span>';

        const payInfo = payment
          ? `${S.formatDateID(payment.date)} • ${S.escapeHtml(payment.method)}`
          : '-';

        let actions = '';
        if (statusKey === 'paid') {
          actions = `<button type="button" class="btn btn-secondary btn-sm" data-print-receipt="${payment.id}">🧾 Kuitansi</button>`;
        } else if (statusKey === 'unpaid') {
          actions = `
            <button type="button" class="btn btn-primary btn-sm" data-pay-warga="${w.id}" data-pay-month="${month}">Bayar</button>
            <button type="button" class="btn btn-secondary btn-sm" data-create-inv-warga="${w.id}" data-create-inv-month="${month}" title="Buat Link Tagihan Online">🔗 Tagih</button>
            ${w.hp ? `<button type="button" class="btn btn-wa btn-sm" data-wa-remind="${w.id}" data-wa-month="${month}" data-wa-year="${year}" title="Kirim Pengingat WA">WA</button>` : ''}
          `;
        } else {
          actions = `<span class="text-muted">-</span>`;
        }

        rows.push(`
          <tr>
            <td><strong>${S.escapeHtml(w.blok)}</strong></td>
            <td>${S.escapeHtml(w.nama)}</td>
            <td>${S.escapeHtml(w.rt)}</td>
            <td>${w.wajib === 'bebas' ? '<span class="text-muted">Rp 0</span>' : S.formatRupiah(tarif)}</td>
            <td>${statusBadge}</td>
            <td>${payInfo}</td>
            <td class="text-right"><div class="action-group">${actions}</div></td>
          </tr>
        `);
      });

      $('iuran-month-summary').innerHTML = `
        <span>Periode: <strong>${S.MONTH_NAMES[month - 1]} ${year}</strong></span>
        <span>Lunas: <strong class="text-success">${countPaid} KK</strong></span>
        <span>Belum Bayar: <strong class="text-danger">${countUnpaid} KK</strong></span>
        <span>Terkumpul: <strong>${S.formatRupiah(totalCollected)}</strong> / ${S.formatRupiah(totalTarget)}</span>
      `;

      $('iuran-bulanan-tbody').innerHTML = rows.length
        ? rows.join('')
        : `<tr><td colspan="7" class="text-muted">Tidak ada data warga yang sesuai filter.</td></tr>`;
    } else if (iuranMode === 'matriks') {
      $('matrix-year-label').textContent = year;
      $('iuran-matrix-tbody').innerHTML = filteredResidents.length
        ? filteredResidents.map(w => {
          const paidMap = S.getPaidMonthsMap(state, w.id, year);
          const cells = [];
          for (let m = 1; m <= 12; m++) {
            if (w.wajib === 'bebas') {
              cells.push(`<td><span class="matrix-cell-btn exempt" title="Dibebaskan">—</span></td>`);
            } else if (paidMap[m]) {
              cells.push(`<td><button type="button" class="matrix-cell-btn paid" data-print-receipt="${paidMap[m].id}" title="Lunas (${S.formatDateID(paidMap[m].date)}) - Klik untuk Kuitansi">✓</button></td>`);
            } else {
              cells.push(`<td><button type="button" class="matrix-cell-btn unpaid" data-pay-warga="${w.id}" data-pay-month="${m}" title="Belum bayar ${S.MONTH_NAMES[m - 1]} - Klik untuk bayar">•</button></td>`);
            }
          }
          return `
            <tr>
              <td class="sticky-col">
                <strong>${S.escapeHtml(w.blok)}</strong> — ${S.escapeHtml(w.nama)}
                <div class="text-muted" style="font-size:0.74rem;">${S.escapeHtml(w.rt)}</div>
              </td>
              ${cells.join('')}
            </tr>
          `;
        }).join('')
        : `<tr><td colspan="13" class="text-muted">Tidak ada data warga.</td></tr>`;
    } else if (iuranMode === 'riwayat') {
      const filteredPayments = state.payments
        .filter(p => Number(p.year) === year)
        .filter(p => {
          const w = state.residents.find(r => r.id === p.wargaId);
          if (!w) return true;
          if (rtFilter !== 'all' && w.rt !== rtFilter) return false;
          if (search && !(`${w.nama} ${w.blok} ${p.receiptNo}`.toLowerCase().includes(search))) return false;
          return true;
        })
        .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id.localeCompare(a.id));

      $('iuran-riwayat-tbody').innerHTML = filteredPayments.length
        ? filteredPayments.map(p => {
          const w = state.residents.find(r => r.id === p.wargaId);
          const wargaLabel = w ? `${S.escapeHtml(w.blok)} — ${S.escapeHtml(w.nama)}` : 'Warga terhapus';
          const bulanLabel = p.months.map(m => S.MONTH_SHORT[m - 1]).join(', ') + ` ${p.year}`;
          return `
            <tr>
              <td><strong>${S.escapeHtml(p.receiptNo)}</strong></td>
              <td>${S.formatDateID(p.date)}</td>
              <td>${wargaLabel}</td>
              <td>${bulanLabel}</td>
              <td>${S.escapeHtml(p.method)}</td>
              <td class="text-right"><strong>${S.formatRupiah(p.total)}</strong></td>
              <td class="text-right">
                <div class="action-group">
                  <button type="button" class="btn btn-secondary btn-sm" data-print-receipt="${p.id}">🖨️ Kuitansi</button>
                  <button type="button" class="btn btn-danger btn-sm" data-del-payment="${p.id}" title="Batalkan Pembayaran">Hapus</button>
                </div>
              </td>
            </tr>
          `;
        }).join('')
        : `<tr><td colspan="7" class="text-muted">Belum ada riwayat pembayaran di tahun ${year}.</td></tr>`;
    }
  }

  // ==================== RENDER: BUKU KAS ====================
  function getFilteredKasWithBalance() {
    // Hitung saldo berjalan secara kronologis dari seluruh transaksi terlebih dahulu
    const chronological = [...state.kas].sort((a, b) => {
      const cmp = (a.date || '').localeCompare(b.date || '');
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });

    let running = 0;
    const withBalance = chronological.map(item => {
      running = item.type === 'in' ? running + Number(item.amount) : running - Number(item.amount);
      return { ...item, runningBalance: running };
    });

    const period = $('kas-filter-period').value;
    const type = $('kas-filter-type').value;
    const cat = $('kas-filter-cat').value;
    const search = $('kas-search').value.trim().toLowerCase();

    return withBalance
      .filter(item => {
        if (period && !(item.date || '').startsWith(period)) return false;
        if (type !== 'all' && item.type !== type) return false;
        if (cat !== 'all' && item.category !== cat) return false;
        if (search && !(`${item.desc} ${item.category}`.toLowerCase().includes(search))) return false;
        return true;
      })
      .reverse(); // Tampilkan terbaru di atas
  }

  function renderKas() {
    const rows = getFilteredKasWithBalance();
    const totalIn = rows.filter(r => r.type === 'in').reduce((s, r) => s + Number(r.amount), 0);
    const totalOut = rows.filter(r => r.type === 'out').reduce((s, r) => s + Number(r.amount), 0);
    const saldoAkhir = getTotalKasBalance();

    $('kas-kpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Pemasukan (Sesuai Filter)</div>
        <div class="kpi-value text-success">+ ${S.formatRupiah(totalIn)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pengeluaran (Sesuai Filter)</div>
        <div class="kpi-value text-danger">- ${S.formatRupiah(totalOut)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Saldo Kas Keseluruhan</div>
        <div class="kpi-value">${S.formatRupiah(saldoAkhir)}</div>
      </div>
    `;

    $('kas-tbody').innerHTML = rows.length
      ? rows.map(k => `
        <tr>
          <td>${S.formatDateID(k.date)}</td>
          <td>${S.escapeHtml(k.desc)}</td>
          <td><span class="badge badge-neutral">${S.escapeHtml(k.category)}</span></td>
          <td>${S.escapeHtml(k.method)}</td>
          <td class="text-right text-success" style="font-weight:600;">${k.type === 'in' ? S.formatRupiah(k.amount) : '-'}</td>
          <td class="text-right text-danger" style="font-weight:600;">${k.type === 'out' ? S.formatRupiah(k.amount) : '-'}</td>
          <td class="text-right" style="font-weight:700;">${S.formatRupiah(k.runningBalance)}</td>
          <td class="text-right no-print">
            <div class="action-group">
              ${k.paymentId
                ? `<button type="button" class="btn btn-secondary btn-sm" data-print-receipt="${k.paymentId}">Kuitansi</button>`
                : `<button type="button" class="btn btn-secondary btn-sm" data-edit-kas="${k.id}">Edit</button>
                   <button type="button" class="btn btn-danger btn-sm" data-del-kas="${k.id}">Hapus</button>`
              }
            </div>
          </td>
        </tr>
      `).join('')
      : `<tr><td colspan="8" class="text-muted">Tidak ada transaksi kas yang sesuai filter.</td></tr>`;
  }

  // ==================== RENDER: DATA WARGA ====================
  function renderWarga() {
    const rtFilter = $('warga-filter-rt').value;
    const hunianFilter = $('warga-filter-hunian').value;
    const search = $('warga-search').value.trim().toLowerCase();

    const rows = state.residents.filter(r => {
      if (rtFilter !== 'all' && r.rt !== rtFilter) return false;
      if (hunianFilter !== 'all' && r.hunian !== hunianFilter) return false;
      if (search && !(`${r.nama} ${r.blok} ${r.hp}`.toLowerCase().includes(search))) return false;
      return true;
    });

    $('warga-tbody').innerHTML = rows.length
      ? rows.map(w => {
        const tarif = S.getWargaTarif(state, w);
        const badgeHunian = w.hunian === 'Tetap'
          ? 'badge-success'
          : w.hunian === 'Kontrak' ? 'badge-warning' : 'badge-neutral';
        return `
          <tr>
            <td><strong>${S.escapeHtml(w.blok)}</strong></td>
            <td>${S.escapeHtml(w.nama)}</td>
            <td>${S.escapeHtml(w.rt)}</td>
            <td>${w.hp ? S.escapeHtml(w.hp) : '<span class="text-muted">-</span>'}</td>
            <td><span class="badge ${badgeHunian}">${S.escapeHtml(w.hunian)}</span></td>
            <td>${w.wajib === 'bebas' ? '<span class="text-muted">Dibebaskan</span>' : S.formatRupiah(tarif)}</td>
            <td class="text-right">
              <div class="action-group">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-warga="${w.id}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" data-del-warga="${w.id}">Hapus</button>
              </div>
            </td>
          </tr>
        `;
      }).join('')
      : `<tr><td colspan="7" class="text-muted">Belum ada data warga.</td></tr>`;
  }

  // ==================== RENDER: PAYMENT GATEWAY ====================
  function renderPaymentGateway() {
    const invoices = state.invoices || [];
    const statusFilter = $('pg-filter-status').value;
    const search = $('pg-search').value.trim().toLowerCase();

    const countPending = invoices.filter(i => i.status === 'pending').length;
    const countWaiting = invoices.filter(i => i.status === 'waiting_verification').length;
    const countPaid = invoices.filter(i => i.status === 'paid').length;
    const totalUnpaidNominal = invoices
      .filter(i => i.status === 'pending' || i.status === 'waiting_verification' || i.status === 'rejected')
      .reduce((s, i) => s + Number(i.total || 0), 0);

    $('pg-kpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Menunggu Pembayaran</div>
        <div class="kpi-value">${countPending} Tagihan</div>
        <div class="kpi-sub">Link aktif belum dibayar warga</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Perlu Verifikasi</div>
        <div class="kpi-value text-warning">${countWaiting} Bukti</div>
        <div class="kpi-sub">Menunggu konfirmasi Bendahara</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Terbayar Online</div>
        <div class="kpi-value text-success">${countPaid} Lunas</div>
        <div class="kpi-sub">Sudah masuk Buku Kas &amp; Kuitansi</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Nominal Tagihan Aktif</div>
        <div class="kpi-value">${S.formatRupiah(totalUnpaidNominal)}</div>
        <div class="kpi-sub">Potensi pemasukan dari tagihan aktif</div>
      </div>
    `;

    const filtered = invoices
      .filter(inv => {
        if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
        const w = state.residents.find(r => r.id === inv.wargaId);
        if (search) {
          const hay = `${inv.invoiceNo} ${w ? `${w.nama} ${w.blok} ${w.rt}` : ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '') || b.id.localeCompare(a.id));

    $('pg-tbody').innerHTML = filtered.length
      ? filtered.map(inv => {
        const w = state.residents.find(r => r.id === inv.wargaId);
        const wargaLabel = w ? `<strong>${S.escapeHtml(w.blok)}</strong> — ${S.escapeHtml(w.nama)}` : 'Warga terhapus';
        const bulanLabel = (inv.months || []).map(m => S.MONTH_SHORT[m - 1]).join(', ') + ` ${inv.year}`;

        let badge = '<span class="badge badge-neutral">Menunggu Bayar</span>';
        if (inv.status === 'waiting_verification') badge = '<span class="badge badge-warning">Perlu Verifikasi</span>';
        else if (inv.status === 'paid') badge = '<span class="badge badge-success">Lunas</span>';
        else if (inv.status === 'rejected') badge = '<span class="badge badge-danger">Bukti Ditolak</span>';

        const proofCell = inv.proofImage
          ? `<button type="button" class="btn btn-ghost btn-sm" data-verify-inv="${inv.id}">🖼️ Lihat Bukti (${S.escapeHtml(inv.paidMethod || 'Transfer')})</button>`
          : (inv.paidMethod ? S.escapeHtml(inv.paidMethod) : '<span class="text-muted">Belum ada</span>');

        let actions = `
          <button type="button" class="btn btn-secondary btn-sm" data-open-checkout="${inv.id}" title="Buka Halaman Bayar">🔗 Buka</button>
          <button type="button" class="btn btn-ghost btn-sm" data-copy-link="${inv.id}" title="Salin Link Bayar">📋</button>
        `;

        if (inv.status !== 'paid') {
          if (w && w.hp) {
            actions += `<button type="button" class="btn btn-wa btn-sm" data-wa-invoice="${inv.id}" title="Kirim Link Tagihan via WA">WA</button>`;
          }
          if (inv.status === 'waiting_verification') {
            actions += `<button type="button" class="btn btn-primary btn-sm" data-verify-inv="${inv.id}">✅ Verifikasi</button>`;
          } else {
            actions += `<button type="button" class="btn btn-primary btn-sm" data-verify-inv="${inv.id}" title="Konfirmasi Lunas Manual">Lunas</button>`;
          }
          actions += `<button type="button" class="btn btn-danger btn-sm" data-del-inv="${inv.id}">Hapus</button>`;
        } else if (inv.paymentId) {
          actions += `<button type="button" class="btn btn-primary btn-sm" data-print-receipt="${inv.paymentId}">🧾 Kuitansi</button>`;
        }

        return `
          <tr>
            <td>
              <strong>${S.escapeHtml(inv.invoiceNo)}</strong>
              <div class="text-muted" style="font-size:0.75rem;">Tempo: ${S.formatDateID(inv.dueDate)}</div>
            </td>
            <td>${wargaLabel}</td>
            <td>${bulanLabel}</td>
            <td><strong>${S.formatRupiah(inv.total)}</strong></td>
            <td>${badge}</td>
            <td>${proofCell}</td>
            <td class="text-right"><div class="action-group">${actions}</div></td>
          </tr>
        `;
      }).join('')
      : `<tr><td colspan="7" class="text-muted">Belum ada tagihan online. Klik "+ Buat Link Tagihan" untuk memulai.</td></tr>`;
  }

  // ==================== RENDER: PENGATURAN ====================
  function renderQrisPreviewBox(qrisImg) {
    const box = $('qris-preview-box');
    const removeBtn = $('btn-pg-remove-qris');
    if (qrisImg) {
      box.innerHTML = `<img src="${qrisImg}" alt="QRIS RT/RW" class="qris-preview-img" />`;
      removeBtn.style.display = 'inline-flex';
    } else {
      box.innerHTML = `<div class="text-muted" style="font-size:0.82rem;">Belum ada gambar QRIS diunggah</div>`;
      removeBtn.style.display = 'none';
    }
  }

  function renderSettings() {
    const s = state.settings;
    $('set-rt').value = s.rt || '';
    $('set-rw').value = s.rw || '';
    $('set-lingkungan').value = s.lingkungan || '';
    $('set-wilayah').value = s.wilayah || '';
    $('set-ketua').value = s.ketua || '';
    $('set-bendahara').value = s.bendahara || '';
    $('set-fee-keamanan').value = s.fees.keamanan || 0;
    $('set-fee-kebersihan').value = s.fees.kebersihan || 0;
    $('set-fee-kas').value = s.fees.kas || 0;
    updateSettingsFeePreview();

    const pg = s.paymentGateway || {};
    pendingQrisImage = pg.qrisImage || '';
    renderQrisPreviewBox(pendingQrisImage);
    $('set-pg-merchant').value = pg.qrisMerchantName || '';
    $('set-pg-nmid').value = pg.qrisNmid || '';
    $('set-pg-bank').value = pg.bankName || '';
    $('set-pg-account').value = pg.bankAccount || '';
    $('set-pg-holder').value = pg.bankHolder || '';
    $('set-pg-ewallet').value = pg.ewalletInfo || '';
    renderAdminUsers();

    const sbCfg = S.getSupabaseConfig();
    $('sb-url').value = sbCfg ? sbCfg.url : '';
    $('sb-key').value = sbCfg ? sbCfg.anonKey : '';
    updateSyncUI();
  }

  function updateSettingsFeePreview() {
    const total = (Number($('set-fee-keamanan').value) || 0) +
      (Number($('set-fee-kebersihan').value) || 0) +
      (Number($('set-fee-kas').value) || 0);
    $('set-fee-total').textContent = S.formatRupiah(total);
  }

  function renderCurrentView() {
    if (activeView === 'dashboard') renderDashboard();
    else if (activeView === 'iuran') renderIuran();
    else if (activeView === 'payment') renderPaymentGateway();
    else if (activeView === 'kas') renderKas();
    else if (activeView === 'warga') renderWarga();
    else if (activeView === 'pengaturan') renderSettings();
  }

  function renderAll() {
    renderOrgHeader();
    populateFilterDropdowns();
    renderCurrentView();
  }

  // ==================== MODAL: PEMBAYARAN IURAN ====================
  function openPayIuranModal(preselectedWargaId = null, preselectedMonth = null) {
    const wajibList = state.residents.filter(r => r.wajib === 'wajib');
    if (!wajibList.length) {
      showToast('Belum ada warga wajib iuran. Tambahkan data warga terlebih dahulu.', 'error');
      return;
    }

    $('pay-warga').innerHTML = wajibList.map(w =>
      `<option value="${w.id}">${S.escapeHtml(w.blok)} — ${S.escapeHtml(w.nama)} (${S.escapeHtml(w.rt)})</option>`
    ).join('');

    if (preselectedWargaId && wajibList.some(w => w.id === preselectedWargaId)) {
      $('pay-warga').value = preselectedWargaId;
    }

    const years = [currentYear - 1, currentYear, currentYear + 1];
    $('pay-year').innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
    $('pay-year').value = $('iuran-filter-year').value || String(currentYear);
    $('pay-date').value = S.toISODate(new Date());
    $('pay-method').value = 'Tunai';
    $('pay-note').value = '';

    selectedPayMonths = preselectedMonth ? [Number(preselectedMonth)] : [currentMonth];
    refreshPayModalMonths();
    openModal('modal-pay-iuran');
  }

  function refreshPayModalMonths() {
    const wargaId = $('pay-warga').value;
    const year = Number($('pay-year').value);
    const warga = state.residents.find(r => r.id === wargaId);
    const tarif = S.getWargaTarif(state, warga);
    $('pay-amount-per-month').value = tarif;

    const paidMap = S.getPaidMonthsMap(state, wargaId, year);
    selectedPayMonths = selectedPayMonths.filter(m => !paidMap[m]);

    $('pay-months-grid').innerHTML = S.MONTH_SHORT.map((label, idx) => {
      const m = idx + 1;
      const isPaid = Boolean(paidMap[m]);
      const isSelected = selectedPayMonths.includes(m);
      const cls = isPaid ? 'month-chip already-paid' : (isSelected ? 'month-chip selected' : 'month-chip');
      return `<button type="button" class="${cls}" data-pick-month="${m}" ${isPaid ? 'disabled' : ''}>${label}${isPaid ? ' ✓' : ''}</button>`;
    }).join('');

    updatePayTotal();
  }

  function updatePayTotal() {
    const count = selectedPayMonths.length;
    const perMonth = Number($('pay-amount-per-month').value) || 0;
    $('pay-count-months').textContent = count;
    $('pay-total-amount').textContent = S.formatRupiah(count * perMonth);
  }

  // ==================== MODAL: BUAT TAGIHAN ONLINE ====================
  function openCreateInvoiceModal(preselectedWargaId = null, preselectedMonth = null) {
    const wajibList = state.residents.filter(r => r.wajib === 'wajib');
    if (!wajibList.length) {
      showToast('Belum ada warga wajib iuran.', 'error');
      return;
    }

    $('inv-warga').innerHTML = wajibList.map(w =>
      `<option value="${w.id}">${S.escapeHtml(w.blok)} — ${S.escapeHtml(w.nama)} (${S.escapeHtml(w.rt)})</option>`
    ).join('');

    if (preselectedWargaId && wajibList.some(w => w.id === preselectedWargaId)) {
      $('inv-warga').value = preselectedWargaId;
    }

    const years = [currentYear - 1, currentYear, currentYear + 1];
    $('inv-year').innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
    $('inv-year').value = $('iuran-filter-year').value || String(currentYear);

    const due = new Date();
    due.setDate(due.getDate() + 7);
    $('inv-due').value = S.toISODate(due);

    selectedInvMonths = preselectedMonth ? [Number(preselectedMonth)] : [currentMonth];
    refreshInvModalMonths();
    openModal('modal-create-invoice');
  }

  function refreshInvModalMonths() {
    const wargaId = $('inv-warga').value;
    const year = Number($('inv-year').value);
    const warga = state.residents.find(r => r.id === wargaId);
    const tarif = S.getWargaTarif(state, warga);
    $('inv-amount-per-month').value = tarif;

    const paidMap = S.getPaidMonthsMap(state, wargaId, year);
    selectedInvMonths = selectedInvMonths.filter(m => !paidMap[m]);

    $('inv-months-grid').innerHTML = S.MONTH_SHORT.map((label, idx) => {
      const m = idx + 1;
      const isPaid = Boolean(paidMap[m]);
      const isSelected = selectedInvMonths.includes(m);
      const cls = isPaid ? 'month-chip already-paid' : (isSelected ? 'month-chip selected' : 'month-chip');
      return `<button type="button" class="${cls}" data-pick-inv-month="${m}" ${isPaid ? 'disabled' : ''}>${label}${isPaid ? ' ✓' : ''}</button>`;
    }).join('');

    updateInvTotal();
  }

  function updateInvTotal() {
    const count = selectedInvMonths.length;
    const perMonth = Number($('inv-amount-per-month').value) || 0;
    $('inv-count-months').textContent = count;
    $('inv-total-amount').textContent = S.formatRupiah(count * perMonth);
  }

  // ==================== MODAL: VERIFIKASI BUKTI BAYAR ====================
  function openVerifyProofModal(invoiceId) {
    const inv = (state.invoices || []).find(i => i.id === invoiceId);
    if (!inv) return;
    const w = state.residents.find(r => r.id === inv.wargaId);
    const bulanStr = (inv.months || []).map(m => S.MONTH_NAMES[m - 1]).join(', ') + ` ${inv.year}`;

    $('verify-proof-body').innerHTML = `
      <div class="verify-summary">
        <div><strong>No. Invoice:</strong> ${S.escapeHtml(inv.invoiceNo)}</div>
        <div><strong>Warga:</strong> ${w ? `${S.escapeHtml(w.blok)} — ${S.escapeHtml(w.nama)}` : '-'}</div>
        <div><strong>Periode:</strong> ${bulanStr}</div>
        <div><strong>Total Tagihan:</strong> <span class="text-primary" style="font-weight:800;">${S.formatRupiah(inv.total)}</span></div>
        <div><strong>Metode:</strong> ${S.escapeHtml(inv.paidMethod || 'Belum dipilih')}</div>
        ${inv.proofNote ? `<div><strong>Catatan Pengirim:</strong> ${S.escapeHtml(inv.proofNote)}</div>` : ''}
        ${inv.submittedAt ? `<div><strong>Dikirim Pada:</strong> ${S.formatDateID(inv.submittedAt)}</div>` : ''}
      </div>

      <div class="verify-proof-img-wrap">
        ${inv.proofImage
          ? `<img src="${inv.proofImage}" alt="Bukti Pembayaran" class="verify-proof-img" />`
          : `<div class="text-muted" style="padding:24px; text-align:center;">Warga belum mengunggah foto bukti transfer.<br/>Anda tetap dapat menandai lunas secara manual jika transfer sudah masuk mutasi.</div>`
        }
      </div>
    `;

    $('verify-proof-footer').innerHTML = `
      <button type="button" class="btn btn-ghost" data-close="modal-verify-proof">Tutup</button>
      ${inv.status === 'waiting_verification' ? `<button type="button" class="btn btn-danger" id="btn-reject-proof" data-id="${inv.id}">❌ Tolak Bukti</button>` : ''}
      <button type="button" class="btn btn-primary" id="btn-approve-proof" data-id="${inv.id}">✅ Setujui Lunas &amp; Buat Kuitansi</button>
    `;

    openModal('modal-verify-proof');
  }

  function approveInvoicePayment(invoiceId) {
    const inv = (state.invoices || []).find(i => i.id === invoiceId);
    if (!inv || inv.status === 'paid') return;

    const w = state.residents.find(r => r.id === inv.wargaId);
    const payDate = S.toISODate(new Date());
    const method = inv.paidMethod || 'Transfer Bank';
    const payId = `pay-${Date.now()}`;
    const receiptNo = S.generateReceiptNo(state, payDate);

    state.payments.push({
      id: payId,
      receiptNo,
      wargaId: inv.wargaId,
      year: inv.year,
      months: [...inv.months].sort((a, b) => a - b),
      amountPerMonth: inv.amountPerMonth,
      total: inv.total,
      date: payDate,
      method,
      note: `Via Payment Gateway (${inv.invoiceNo})`
    });

    const bulanLabel = inv.months.map(m => S.MONTH_SHORT[m - 1]).join(', ');
    state.kas.push({
      id: `k-${payId}`,
      date: payDate,
      type: 'in',
      category: 'Iuran Warga',
      method,
      amount: inv.total,
      desc: `Iuran ${bulanLabel} ${inv.year} - ${w ? `${w.blok} (${w.nama})` : ''} [${inv.invoiceNo}]`,
      paymentId: payId
    });

    inv.status = 'paid';
    inv.verifiedAt = payDate;
    inv.paymentId = payId;

    closeModal('modal-verify-proof');
    persistAndRefresh();
    showToast('Pembayaran diverifikasi! Kas & kuitansi otomatis dibuat.');
    openReceiptModal(payId);
  }

  // ==================== CHECKOUT PORTAL WARGA ====================
  function openCheckoutPortal(invoiceId, isAdminPreview = true) {
    const inv = (state.invoices || []).find(i => i.id === invoiceId);
    const portal = $('checkout-portal');
    const container = $('checkout-container');

    if (!isAdminPreview) {
      document.querySelector('.app-shell').style.display = 'none';
    }
    portal.style.display = 'block';

    if (!inv) {
      container.innerHTML = `
        <div class="checkout-card" style="text-align:center; padding:36px 24px;">
          <h2>Tagihan Tidak Ditemukan</h2>
          <p class="text-muted">Link tagihan tidak valid atau sudah dihapus oleh pengurus RT/RW.</p>
          ${isAdminPreview ? `<button type="button" class="btn btn-primary" id="btn-close-checkout">← Kembali ke Admin</button>` : ''}
        </div>
      `;
      return;
    }

    const w = state.residents.find(r => r.id === inv.wargaId);
    const s = state.settings;
    const pg = s.paymentGateway || {};
    const bulanStr = (inv.months || []).map(m => S.MONTH_NAMES[m - 1]).join(', ') + ` ${inv.year}`;

    let statusBanner = '';
    if (inv.status === 'paid') {
      statusBanner = `
        <div class="checkout-status success">
          <div style="font-size:2rem;">✅</div>
          <div>
            <strong>Pembayaran Telah Lunas</strong>
            <p>Terima kasih! Pembayaran Anda telah diverifikasi pada ${S.formatDateID(inv.verifiedAt)}.</p>
          </div>
        </div>
      `;
    } else if (inv.status === 'waiting_verification') {
      statusBanner = `
        <div class="checkout-status warning">
          <div style="font-size:2rem;">⏳</div>
          <div>
            <strong>Menunggu Verifikasi Bendahara</strong>
            <p>Bukti pembayaran via <strong>${S.escapeHtml(inv.paidMethod)}</strong> telah diterima pada ${S.formatDateID(inv.submittedAt)}. Pengurus akan segera memverifikasi.</p>
          </div>
        </div>
        ${inv.proofImage ? `<div class="checkout-proof-preview"><img src="${inv.proofImage}" alt="Bukti Bayar" /></div>` : ''}
      `;
    } else if (inv.status === 'rejected') {
      statusBanner = `
        <div class="checkout-status danger">
          <div style="font-size:2rem;">⚠️</div>
          <div>
            <strong>Bukti Pembayaran Ditolak</strong>
            <p>Mohon periksa kembali nominal/foto transfer Anda dan unggah ulang bukti pembayaran yang jelas.</p>
          </div>
        </div>
      `;
    }

    const qrisContent = pg.qrisImage
      ? `<img src="${pg.qrisImage}" alt="QRIS ${S.escapeHtml(pg.qrisMerchantName || '')}" class="checkout-qris-img" />`
      : `<div class="checkout-qris-placeholder">
           <div style="font-size:2.4rem;">📱</div>
           <strong>QRIS Belum Diunggah Admin</strong>
           <p class="text-muted">Silakan gunakan metode Transfer Bank atau hubungi Bendahara.</p>
         </div>`;

    const canPay = inv.status === 'pending' || inv.status === 'rejected';

    container.innerHTML = `
      ${isAdminPreview ? `
        <div class="checkout-preview-bar">
          <span>Mode Pratinjau Halaman Bayar Warga</span>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-close-checkout">← Kembali ke Admin</button>
        </div>
      ` : ''}

      <div class="checkout-card">
        <div class="checkout-header">
          <div>
            <div class="checkout-org">${S.escapeHtml(s.rt)} / ${S.escapeHtml(s.rw)} — ${S.escapeHtml(s.lingkungan)}</div>
            <h1>Tagihan Iuran Warga</h1>
          </div>
          <div class="checkout-inv-no">${S.escapeHtml(inv.invoiceNo)}</div>
        </div>

        <div class="checkout-bill-box">
          <div class="checkout-bill-row">
            <span>Nama Kepala Keluarga</span>
            <strong>${w ? S.escapeHtml(w.nama) : '-'}</strong>
          </div>
          <div class="checkout-bill-row">
            <span>Blok / No. Rumah</span>
            <strong>${w ? `${S.escapeHtml(w.blok)} (${S.escapeHtml(w.rt)})` : '-'}</strong>
          </div>
          <div class="checkout-bill-row">
            <span>Periode Iuran</span>
            <strong>${bulanStr}</strong>
          </div>
          <div class="checkout-bill-row">
            <span>Jatuh Tempo</span>
            <strong>${S.formatDateID(inv.dueDate)}</strong>
          </div>
          <div class="checkout-bill-total">
            <span>Total Yang Harus Dibayar</span>
            <div class="checkout-total-right">
              <strong>${S.formatRupiah(inv.total)}</strong>
              <button type="button" class="btn btn-ghost btn-sm" data-copy-val="${inv.total}">Salin Nominal</button>
            </div>
          </div>
        </div>

        ${statusBanner}

        ${canPay ? `
          <div class="checkout-methods">
            <h3>1. Pilih Metode Pembayaran</h3>
            <div class="checkout-tabs">
              <button type="button" class="checkout-tab ${activeCheckoutTab === 'qris' ? 'active' : ''}" data-co-tab="qris">📱 QRIS (Semua E-Wallet &amp; Bank)</button>
              <button type="button" class="checkout-tab ${activeCheckoutTab === 'bank' ? 'active' : ''}" data-co-tab="bank">🏦 Transfer Bank</button>
            </div>

            <div class="checkout-method-panel" id="co-panel-qris" style="display:${activeCheckoutTab === 'qris' ? 'block' : 'none'};">
              <div class="checkout-qris-box">
                <div class="qris-merchant-title">${S.escapeHtml(pg.qrisMerchantName || `KAS ${s.rt}/${s.rw}`)}</div>
                ${pg.qrisNmid ? `<div class="text-muted" style="font-size:0.78rem; margin-bottom:8px;">NMID: ${S.escapeHtml(pg.qrisNmid)}</div>` : ''}
                ${qrisContent}
                <p class="text-muted" style="font-size:0.8rem; margin-top:10px;">Scan kode QR di atas melalui GoPay, OVO, DANA, ShopeePay, BCA Mobile, Livin', BRImo, atau aplikasi bank lainnya.</p>
              </div>
            </div>

            <div class="checkout-method-panel" id="co-panel-bank" style="display:${activeCheckoutTab === 'bank' ? 'block' : 'none'};">
              <div class="checkout-bank-box">
                <div class="bank-row">
                  <span>Bank Tujuan</span>
                  <strong>${S.escapeHtml(pg.bankName || '-')}</strong>
                </div>
                <div class="bank-row">
                  <span>Nomor Rekening</span>
                  <div style="display:flex; align-items:center; gap:8px;">
                    <strong style="font-size:1.1rem; letter-spacing:0.03em;">${S.escapeHtml(pg.bankAccount || 'Belum diatur')}</strong>
                    ${pg.bankAccount ? `<button type="button" class="btn btn-secondary btn-sm" data-copy-val="${S.escapeHtml(pg.bankAccount)}">Salin</button>` : ''}
                  </div>
                </div>
                <div class="bank-row">
                  <span>Atas Nama</span>
                  <strong>${S.escapeHtml(pg.bankHolder || s.bendahara)}</strong>
                </div>
                ${pg.ewalletInfo ? `
                  <div class="bank-row">
                    <span>Alternatif E-Wallet</span>
                    <strong>${S.escapeHtml(pg.ewalletInfo)}</strong>
                  </div>
                ` : ''}
              </div>
            </div>
          </div>

          <form class="checkout-confirm-form" id="form-checkout-proof" data-inv-id="${inv.id}">
            <h3>2. Konfirmasi &amp; Unggah Bukti Bayar</h3>
            <div class="form-grid-2">
              <div class="form-group">
                <label for="co-method">Metode yang Digunakan</label>
                <select id="co-method" required>
                  <option value="QRIS" ${activeCheckoutTab === 'qris' ? 'selected' : ''}>QRIS</option>
                  <option value="Transfer Bank" ${activeCheckoutTab === 'bank' ? 'selected' : ''}>Transfer Bank</option>
                </select>
              </div>
              <div class="form-group">
                <label for="co-note">Nama Pengirim / Catatan (Opsional)</label>
                <input type="text" id="co-note" placeholder="Contoh: Transfer dari BCA a.n. Hendra" />
              </div>
            </div>

            <div class="form-group">
              <label for="co-proof-file">Upload Screenshot / Foto Bukti Pembayaran</label>
              <input type="file" id="co-proof-file" accept="image/*" required />
              <div id="co-proof-preview" style="margin-top:10px;"></div>
            </div>

            <button type="submit" class="btn btn-primary" style="width:100%; justify-content:center; padding:12px;">
              📤 Kirim Bukti Pembayaran
            </button>
          </form>
        ` : ''}
      </div>
    `;
  }

  function closeCheckoutPortal() {
    $('checkout-portal').style.display = 'none';
    if (currentAdmin) {
      $('admin-app-shell').style.display = 'flex';
    } else {
      $('portal-gate').style.display = 'block';
      if (lastWargaLookup) renderWargaLookupResult(lastWargaLookup);
    }
  }

  // ==================== PORTAL GATE (WARGA & LOGIN ADMIN) ====================
  function updatePortalVisibility(skipCloudSync = false) {
    updateSyncUI();
    const urlParams = new URLSearchParams(window.location.search);
    const payParam = urlParams.get('pay');
    if (payParam) {
      $('portal-gate').style.display = 'none';
      $('admin-app-shell').style.display = 'none';
      openCheckoutPortal(payParam, false);
      return;
    }

    if (currentAdmin) {
      $('portal-gate').style.display = 'none';
      $('admin-app-shell').style.display = 'flex';
      $('sidebar-admin-name').textContent = currentAdmin.nama;
      $('sidebar-admin-role').textContent = currentAdmin.role;
      applyRolePermissions();
      renderAll();
    } else {
      $('admin-app-shell').style.display = 'none';
      $('portal-gate').style.display = 'block';
      renderPortalHeader();
      renderWargaPortalInfo();
      renderWargaDashboard();
    }
  }

  function renderPortalHeader() {
    const s = state.settings;
    $('portal-org-name').textContent = `SiWarga ${s.rt} / ${s.rw}`;
    $('portal-org-sub').textContent = `${s.lingkungan} • Portal Layanan Warga & Pengurus`;
  }

  function renderWargaPortalInfo() {
    const s = state.settings;
    const pg = s.paymentGateway || {};
    const tarif = S.getDefaultTarif(state);
    $('warga-portal-info').innerHTML = `
      <div class="portal-info-card">
        <div class="portal-info-label">Saldo Kas ${S.escapeHtml(s.rt)}/${S.escapeHtml(s.rw)}</div>
        <div class="portal-info-val">${S.formatRupiah(getTotalKasBalance())}</div>
        <div class="text-muted" style="font-size:0.8rem;">Transparansi kas berjalan</div>
      </div>
      <div class="portal-info-card">
        <div class="portal-info-label">Tarif Iuran Bulanan</div>
        <div class="portal-info-val">${S.formatRupiah(tarif)}</div>
        <div class="text-muted" style="font-size:0.8rem;">Keamanan, Kebersihan &amp; Kas Sosial</div>
      </div>
      <div class="portal-info-card">
        <div class="portal-info-label">Rekening Tujuan</div>
        <div class="portal-info-val" style="font-size:1rem;">${pg.bankAccount ? `${S.escapeHtml(pg.bankName)} ${S.escapeHtml(pg.bankAccount)}` : 'QRIS / Tunai'}</div>
        <div class="text-muted" style="font-size:0.8rem;">a.n. ${S.escapeHtml(pg.bankHolder || s.bendahara)}</div>
      </div>
    `;
  }

  function renderWargaDashboard() {
    const curPrefix = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
    const s = state.settings;
    $('warga-dash-subtitle').textContent = `Ringkasan kas ${s.rt}/${s.rw} dan kepatuhan iuran warga bulan ${S.MONTH_NAMES[currentMonth - 1]} ${currentYear}.`;

    const saldo = getTotalKasBalance();
    let monthIn = 0;
    let monthOut = 0;
    state.kas.forEach(k => {
      if (k.date && k.date.startsWith(curPrefix)) {
        if (k.type === 'in') monthIn += Number(k.amount);
        else monthOut += Number(k.amount);
      }
    });

    const wajibWarga = state.residents.filter(r => r.wajib === 'wajib');
    let paidCount = 0;
    wajibWarga.forEach(w => {
      const paidMap = S.getPaidMonthsMap(state, w.id, currentYear);
      if (paidMap[currentMonth]) paidCount++;
    });
    const pct = wajibWarga.length ? Math.round((paidCount / wajibWarga.length) * 100) : 0;

    $('warga-dash-kpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Total Saldo Kas RT/RW</div>
        <div class="kpi-value">${S.formatRupiah(saldo)}</div>
        <div class="kpi-sub">Akumulasi seluruh buku kas</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pemasukan (${S.MONTH_SHORT[currentMonth - 1]})</div>
        <div class="kpi-value text-success">+ ${S.formatRupiah(monthIn)}</div>
        <div class="kpi-sub">Iuran &amp; pemasukan lain bulan ini</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pengeluaran (${S.MONTH_SHORT[currentMonth - 1]})</div>
        <div class="kpi-value text-danger">- ${S.formatRupiah(monthOut)}</div>
        <div class="kpi-sub">Operasional &amp; kegiatan bulan ini</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pelunasan Iuran (${S.MONTH_SHORT[currentMonth - 1]})</div>
        <div class="kpi-value">${paidCount} / ${wajibWarga.length} KK</div>
        <div class="kpi-progress"><div class="kpi-progress-bar" style="width:${pct}%"></div></div>
        <div class="kpi-sub">${pct}% sudah melunasi iuran</div>
      </div>
    `;

    const monthsData = [];
    for (let i = -5; i <= 0; i++) {
      const { year, month } = S.shiftMonth(currentYear, currentMonth, i);
      const prefix = `${year}-${String(month).padStart(2, '0')}`;
      let mIn = 0;
      let mOut = 0;
      state.kas.forEach(k => {
        if (k.date && k.date.startsWith(prefix)) {
          if (k.type === 'in') mIn += Number(k.amount);
          else mOut += Number(k.amount);
        }
      });
      monthsData.push({ label: `${S.MONTH_SHORT[month - 1]}`, mIn, mOut });
    }
    const maxVal = Math.max(100000, ...monthsData.flatMap(d => [d.mIn, d.mOut]));

    $('warga-dash-chart').innerHTML = monthsData.map(d => {
      const hIn = Math.round((d.mIn / maxVal) * 140);
      const hOut = Math.round((d.mOut / maxVal) * 140);
      return `
        <div class="chart-col" title="${d.label}: Masuk ${S.formatRupiah(d.mIn)} | Keluar ${S.formatRupiah(d.mOut)}">
          <div class="chart-bars">
            <div class="chart-bar in" style="height:${Math.max(4, hIn)}px"></div>
            <div class="chart-bar out" style="height:${Math.max(4, hOut)}px"></div>
          </div>
          <div class="chart-label">${d.label}</div>
        </div>
      `;
    }).join('');

    const recent = [...state.kas]
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id.localeCompare(a.id))
      .slice(0, 10);

    $('warga-dash-recent-tx').innerHTML = recent.length
      ? recent.map(k => `
        <tr>
          <td>${S.formatDateID(k.date)}</td>
          <td>${S.escapeHtml(k.desc)}</td>
          <td><span class="badge badge-neutral">${S.escapeHtml(k.category)}</span></td>
          <td>${S.escapeHtml(k.method)}</td>
          <td class="text-right ${k.type === 'in' ? 'text-success' : 'text-danger'}" style="font-weight:700;">
            ${k.type === 'in' ? '+' : '-'} ${S.formatRupiah(k.amount)}
          </td>
        </tr>
      `).join('')
      : `<tr><td colspan="5" class="text-muted">Belum ada transaksi kas.</td></tr>`;
  }

  function renderWargaLookupResult(query) {
    const q = query.trim().toLowerCase();
    lastWargaLookup = query;
    const container = $('warga-portal-result');
    if (!q) {
      container.innerHTML = '';
      return;
    }

    const matches = state.residents.filter(r => {
      const blokMatch = (r.blok || '').toLowerCase() === q || (r.blok || '').toLowerCase().includes(q);
      const hpClean = (r.hp || '').replace(/[^0-9]/g, '');
      const qClean = q.replace(/[^0-9]/g, '');
      const hpMatch = qClean.length >= 6 && hpClean.includes(qClean);
      return blokMatch || hpMatch;
    });

    if (!matches.length) {
      container.innerHTML = `
        <div class="card" style="margin-bottom:20px; text-align:center; padding:24px;">
          <strong>Data warga tidak ditemukan</strong>
          <p class="text-muted" style="margin:6px 0 0;">Pastikan Blok/No. Rumah (contoh: <code>A-01</code>) atau No. HP/WA sudah terdaftar di pengurus RT/RW.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = matches.map(w => {
      const tarif = S.getWargaTarif(state, w);
      const paidMap = S.getPaidMonthsMap(state, w.id, currentYear);
      const activeInvoices = (state.invoices || []).filter(i => i.wargaId === w.id && i.status !== 'paid');

      const monthsHtml = S.MONTH_SHORT.map((label, idx) => {
        const m = idx + 1;
        if (w.wajib === 'bebas') {
          return `<div class="warga-month-chip exempt"><span>${label}</span><small>Bebas</small></div>`;
        }
        const p = paidMap[m];
        if (p) {
          return `<button type="button" class="warga-month-chip paid" data-print-receipt="${p.id}" title="Klik untuk lihat kuitansi"><span>${label} ✓</span><small>Lunas</small></button>`;
        }
        const pendingInv = activeInvoices.find(i => (i.months || []).includes(m));
        if (pendingInv && pendingInv.status === 'waiting_verification') {
          return `<button type="button" class="warga-month-chip waiting" data-warga-open-inv="${pendingInv.id}"><span>${label} ⏳</span><small>Verifikasi</small></button>`;
        }
        return `<button type="button" class="warga-month-chip unpaid" data-warga-pay-month="${m}" data-warga-id="${w.id}"><span>${label}</span><small>Bayar</small></button>`;
      }).join('');

      return `
        <div class="card" style="margin-bottom:20px;">
          <div class="card-header">
            <div>
              <h2>${S.escapeHtml(w.blok)} — ${S.escapeHtml(w.nama)}</h2>
              <p class="card-sub">${S.escapeHtml(w.rt)} • Tarif: ${w.wajib === 'bebas' ? 'Dibebaskan' : S.formatRupiah(tarif) + '/bulan'}</p>
            </div>
            <span class="badge ${w.wajib === 'bebas' ? 'badge-neutral' : 'badge-success'}">${S.escapeHtml(w.hunian)}</span>
          </div>
          <div class="warga-months-grid">${monthsHtml}</div>
          <div class="text-muted" style="font-size:0.78rem; margin-top:10px;">
            Klik bulan <strong>Belum Bayar</strong> untuk langsung membayar via QRIS / Transfer Bank, atau klik bulan <strong>Lunas</strong> untuk cetak kuitansi.
          </div>
        </div>
      `;
    }).join('');
  }

  function applyRolePermissions() {
    if (!currentAdmin) return;
    const role = currentAdmin.role;
    const isKetua = role === 'Ketua RT';
    const canManageKeuangan = role === 'Ketua RT' || role === 'Bendahara';

    // Ketua RT only: add/delete admin accounts
    const btnAddAdmin = $('btn-add-admin-user');
    if (btnAddAdmin) btnAddAdmin.style.display = isKetua ? 'inline-flex' : 'none';

    // Bendahara / Ketua RT: Kas & Payment verification mutations
    const btnAddKas = $('btn-add-kas');
    const btnDashAddKas = $('btn-dash-add-kas');
    if (btnAddKas) btnAddKas.style.display = canManageKeuangan ? 'inline-flex' : 'none';
    if (btnDashAddKas) btnDashAddKas.style.display = canManageKeuangan ? 'inline-flex' : 'none';
  }

  function renderAdminUsers() {
    const admins = state.admins || [];
    const isKetua = currentAdmin && currentAdmin.role === 'Ketua RT';
    const roleAccessMap = {
      'Ketua RT': 'Akses Penuh (Keuangan, Warga, Verifikasi, Akun)',
      'Bendahara': 'Keuangan, Buku Kas, Iuran, Verifikasi Payment',
      'Sekretaris': 'Data Warga, Iuran, Buat Link Tagihan (Tanpa Kas)'
    };

    $('admin-users-tbody').innerHTML = admins.map(a => `
      <tr>
        <td><strong>${S.escapeHtml(a.nama)}</strong></td>
        <td><code>${S.escapeHtml(a.username)}</code></td>
        <td><span class="badge ${a.role === 'Ketua RT' ? 'badge-success' : a.role === 'Bendahara' ? 'badge-warning' : 'badge-neutral'}">${S.escapeHtml(a.role)}</span></td>
        <td class="text-muted" style="font-size:0.8rem;">${roleAccessMap[a.role] || '-'}</td>
        <td class="text-right">
          ${isKetua ? `
            <div class="action-group">
              <button type="button" class="btn btn-secondary btn-sm" data-edit-admin="${a.id}">Edit</button>
              ${admins.length > 1 && (!currentAdmin || currentAdmin.id !== a.id) ? `<button type="button" class="btn btn-danger btn-sm" data-del-admin="${a.id}">Hapus</button>` : ''}
            </div>
          ` : '<span class="text-muted">Hanya Ketua RT</span>'}
        </td>
      </tr>
    `).join('');
  }

  function openAdminUserModal(adminId = null) {
    if (adminId) {
      const a = (state.admins || []).find(x => x.id === adminId);
      if (!a) return;
      $('modal-admin-user-title').textContent = 'Edit Akun Pengurus';
      $('adm-id').value = a.id;
      $('adm-nama').value = a.nama;
      $('adm-username').value = a.username;
      $('adm-role').value = a.role;
      $('adm-password').value = '';
      $('adm-password').required = false;
    } else {
      $('modal-admin-user-title').textContent = 'Tambah Akun Pengurus';
      $('adm-id').value = '';
      $('adm-nama').value = '';
      $('adm-username').value = '';
      $('adm-role').value = 'Bendahara';
      $('adm-password').value = '';
      $('adm-password').required = true;
    }
    openModal('modal-admin-user');
  }

  // ==================== MODAL: KAS ====================
  function populateKasCategoryOptions(type, selectedCat = null) {
    const cats = S.KAS_CATEGORIES[type] || S.KAS_CATEGORIES.in;
    $('kas-category').innerHTML = cats.map(c => `<option value="${S.escapeHtml(c)}">${S.escapeHtml(c)}</option>`).join('');
    if (selectedCat && cats.includes(selectedCat)) {
      $('kas-category').value = selectedCat;
    }
  }

  function openKasModal(kasId = null) {
    if (kasId) {
      const item = state.kas.find(k => k.id === kasId);
      if (!item) return;
      $('modal-kas-title').textContent = 'Edit Transaksi Kas';
      $('kas-id').value = item.id;
      $('kas-type').value = item.type;
      $('kas-date').value = item.date;
      populateKasCategoryOptions(item.type, item.category);
      $('kas-method').value = item.method;
      $('kas-amount').value = item.amount;
      $('kas-desc').value = item.desc;
    } else {
      $('modal-kas-title').textContent = 'Tambah Transaksi Kas';
      $('kas-id').value = '';
      $('kas-type').value = 'out';
      $('kas-date').value = S.toISODate(new Date());
      populateKasCategoryOptions('out');
      $('kas-method').value = 'Tunai';
      $('kas-amount').value = '';
      $('kas-desc').value = '';
    }
    openModal('modal-kas');
  }

  // ==================== MODAL: WARGA ====================
  function openWargaModal(wargaId = null) {
    if (wargaId) {
      const w = state.residents.find(r => r.id === wargaId);
      if (!w) return;
      $('modal-warga-title').textContent = 'Edit Data Warga / KK';
      $('warga-id').value = w.id;
      $('warga-blok').value = w.blok;
      $('warga-rt').value = w.rt;
      $('warga-nama').value = w.nama;
      $('warga-hp').value = w.hp || '';
      $('warga-hunian').value = w.hunian;
      $('warga-wajib').value = w.wajib;
      $('warga-tarif').value = w.tarifKhusus || '';
    } else {
      $('modal-warga-title').textContent = 'Tambah Data Warga / KK';
      $('warga-id').value = '';
      $('warga-blok').value = '';
      $('warga-rt').value = state.settings.rt || 'RT 005';
      $('warga-nama').value = '';
      $('warga-hp').value = '';
      $('warga-hunian').value = 'Tetap';
      $('warga-wajib').value = 'wajib';
      $('warga-tarif').value = '';
    }
    openModal('modal-warga');
  }

  // ==================== PRINT: KUITANSI & LAPORAN KAS ====================
  function openReceiptModal(paymentId) {
    const p = state.payments.find(x => x.id === paymentId);
    if (!p) {
      showToast('Data kuitansi tidak ditemukan.', 'error');
      return;
    }
    const w = state.residents.find(r => r.id === p.wargaId);
    const s = state.settings;
    const bulanStr = p.months.sort((a, b) => a - b).map(m => S.MONTH_NAMES[m - 1]).join(', ') + ` ${p.year}`;

    $('receipt-print-area').innerHTML = `
      <div class="receipt-kop">
        <div>
          <h2>PENGURUS ${S.escapeHtml(s.rt)} / ${S.escapeHtml(s.rw)} — ${S.escapeHtml(s.lingkungan)}</h2>
          <p>${S.escapeHtml(s.wilayah || '')}</p>
        </div>
        <div class="receipt-badge">KUITANSI RESMI</div>
      </div>

      <div class="receipt-meta">
        <div><strong>No. Kuitansi:</strong> ${S.escapeHtml(p.receiptNo)}</div>
        <div><strong>Tanggal Bayar:</strong> ${S.formatDateID(p.date)}</div>
        <div><strong>Sudah Terima Dari:</strong> ${w ? S.escapeHtml(w.nama) : '-'}</div>
        <div><strong>Blok / Rumah:</strong> ${w ? `${S.escapeHtml(w.blok)} (${S.escapeHtml(w.rt)})` : '-'}</div>
        <div><strong>Metode Pembayaran:</strong> ${S.escapeHtml(p.method)}</div>
        <div><strong>Catatan:</strong> ${p.note ? S.escapeHtml(p.note) : '-'}</div>
      </div>

      <table class="receipt-table">
        <thead>
          <tr>
            <th>Uraian Pembayaran</th>
            <th>Jumlah Bulan</th>
            <th class="text-right">Tarif / Bulan</th>
            <th class="text-right">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Iuran Warga (${bulanStr})</td>
            <td>${p.months.length} bulan</td>
            <td class="text-right">${S.formatRupiah(p.amountPerMonth)}</td>
            <td class="text-right"><strong>${S.formatRupiah(p.total)}</strong></td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th colspan="3" class="text-right">TOTAL DIBAYAR</th>
            <th class="text-right">${S.formatRupiah(p.total)}</th>
          </tr>
        </tfoot>
      </table>

      <div class="receipt-sign">
        <div class="receipt-sign-box">
          <div>Penyetor,</div>
          <div class="receipt-sign-space"></div>
          <div><strong>(${w ? S.escapeHtml(w.nama) : 'Warga'})</strong></div>
        </div>
        <div class="receipt-sign-box">
          <div>Bendahara ${S.escapeHtml(s.rt)},</div>
          <div class="receipt-sign-space"></div>
          <div><strong>(${S.escapeHtml(s.bendahara)})</strong></div>
        </div>
      </div>
    `;
    openModal('modal-receipt');
  }

  function printKasReport() {
    const rows = getFilteredKasWithBalance().slice().reverse(); // Urut kronologis untuk laporan
    const totalIn = rows.filter(r => r.type === 'in').reduce((s, r) => s + Number(r.amount), 0);
    const totalOut = rows.filter(r => r.type === 'out').reduce((s, r) => s + Number(r.amount), 0);
    const periodLabel = $('kas-filter-period').value || 'Semua Periode';
    const s = state.settings;

    $('kas-print-area').innerHTML = `
      <div class="receipt-kop">
        <div>
          <h2>LAPORAN BUKU KAS ${S.escapeHtml(s.rt)} / ${S.escapeHtml(s.rw)}</h2>
          <p>${S.escapeHtml(s.lingkungan)} • ${S.escapeHtml(s.wilayah || '')}</p>
        </div>
        <div style="text-align:right;font-size:0.85rem;">
          <div><strong>Periode:</strong> ${S.escapeHtml(periodLabel)}</div>
          <div><strong>Dicetak:</strong> ${S.formatDateID(S.toISODate(new Date()))}</div>
        </div>
      </div>

      <table class="receipt-table">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Uraian</th>
            <th>Kategori</th>
            <th class="text-right">Pemasukan</th>
            <th class="text-right">Pengeluaran</th>
            <th class="text-right">Saldo</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <td>${S.formatDateID(r.date)}</td>
              <td>${S.escapeHtml(r.desc)}</td>
              <td>${S.escapeHtml(r.category)}</td>
              <td class="text-right">${r.type === 'in' ? S.formatRupiah(r.amount) : '-'}</td>
              <td class="text-right">${r.type === 'out' ? S.formatRupiah(r.amount) : '-'}</td>
              <td class="text-right">${S.formatRupiah(r.runningBalance)}</td>
            </tr>
          `).join('')}
        </tbody>
        <tfoot>
          <tr>
            <th colspan="3" class="text-right">TOTAL</th>
            <th class="text-right">${S.formatRupiah(totalIn)}</th>
            <th class="text-right">${S.formatRupiah(totalOut)}</th>
            <th class="text-right">${S.formatRupiah(getTotalKasBalance())}</th>
          </tr>
        </tfoot>
      </table>

      <div class="receipt-sign">
        <div class="receipt-sign-box">
          <div>Mengetahui, Ketua ${S.escapeHtml(s.rt)}</div>
          <div class="receipt-sign-space"></div>
          <div><strong>(${S.escapeHtml(s.ketua)})</strong></div>
        </div>
        <div class="receipt-sign-box">
          <div>Bendahara ${S.escapeHtml(s.rt)}</div>
          <div class="receipt-sign-space"></div>
          <div><strong>(${S.escapeHtml(s.bendahara)})</strong></div>
        </div>
      </div>
    `;

    document.body.classList.add('printing-kas');
    window.print();
    document.body.classList.remove('printing-kas');
  }

  function exportKasCSV() {
    const rows = getFilteredKasWithBalance().slice().reverse();
    const header = ['Tanggal', 'Uraian', 'Kategori', 'Metode', 'Pemasukan', 'Pengeluaran', 'Saldo'];
    const csvLines = [header.join(',')];
    rows.forEach(r => {
      const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      csvLines.push([
        esc(r.date),
        esc(r.desc),
        esc(r.category),
        esc(r.method),
        r.type === 'in' ? r.amount : 0,
        r.type === 'out' ? r.amount : 0,
        r.runningBalance
      ].join(','));
    });

    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Buku-Kas-${state.settings.rt.replace(/\s+/g, '')}-${S.toISODate(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('File CSV Buku Kas berhasil diunduh.');
  }

  // ==================== EVENT LISTENERS ====================
  function bindEvents() {
    // Sidebar nav & mobile menu
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    $('btn-mobile-menu').addEventListener('click', () => {
      $('sidebar').classList.add('open');
      $('sidebar-backdrop').classList.add('open');
    });

    $('sidebar-backdrop').addEventListener('click', () => {
      $('sidebar').classList.remove('open');
      $('sidebar-backdrop').classList.remove('open');
    });

    document.querySelectorAll('[data-goto]').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.goto));
    });

    // Quick buttons
    $('btn-dash-add-iuran').addEventListener('click', () => openPayIuranModal());
    $('btn-quick-pay-mobile').addEventListener('click', () => openPayIuranModal());
    $('btn-iuran-pay-modal').addEventListener('click', () => openPayIuranModal());
    $('btn-dash-add-kas').addEventListener('click', () => openKasModal());
    $('btn-add-kas').addEventListener('click', () => openKasModal());
    $('btn-add-warga').addEventListener('click', () => openWargaModal());

    // Close modals
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.modal-overlay').forEach(ov => {
      ov.addEventListener('click', e => {
        if (e.target === ov) ov.classList.remove('open');
      });
    });

    // Iuran mode subtabs
    document.querySelectorAll('#iuran-mode-tabs .tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        iuranMode = btn.dataset.mode;
        document.querySelectorAll('#iuran-mode-tabs .tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderIuran();
      });
    });

    // Iuran filters
    ['iuran-filter-year', 'iuran-filter-month', 'iuran-filter-rt', 'iuran-filter-status'].forEach(id => {
      $(id).addEventListener('change', renderIuran);
    });
    $('iuran-search').addEventListener('input', renderIuran);

    // Kas filters & actions
    ['kas-filter-period', 'kas-filter-type', 'kas-filter-cat'].forEach(id => {
      $(id).addEventListener('change', renderKas);
    });
    $('kas-search').addEventListener('input', renderKas);
    $('btn-kas-reset-filter').addEventListener('click', () => {
      $('kas-filter-period').value = '';
      $('kas-filter-type').value = 'all';
      $('kas-filter-cat').value = 'all';
      $('kas-search').value = '';
      renderKas();
    });
    $('btn-export-kas-csv').addEventListener('click', exportKasCSV);
    $('btn-print-kas-report').addEventListener('click', printKasReport);

    // Warga filters
    ['warga-filter-rt', 'warga-filter-hunian'].forEach(id => {
      $(id).addEventListener('change', renderWarga);
    });
    $('warga-search').addEventListener('input', renderWarga);

    // Pay modal dynamic updates
    $('pay-warga').addEventListener('change', refreshPayModalMonths);
    $('pay-year').addEventListener('change', refreshPayModalMonths);
    $('pay-amount-per-month').addEventListener('input', updatePayTotal);

    $('pay-months-grid').addEventListener('click', e => {
      const btn = e.target.closest('[data-pick-month]');
      if (!btn || btn.disabled) return;
      const m = Number(btn.dataset.pickMonth);
      if (selectedPayMonths.includes(m)) {
        selectedPayMonths = selectedPayMonths.filter(x => x !== m);
      } else {
        selectedPayMonths.push(m);
      }
      refreshPayModalMonths();
    });

    // Submit Pay Iuran
    $('form-pay-iuran').addEventListener('submit', e => {
      e.preventDefault();
      if (!selectedPayMonths.length) {
        showToast('Pilih minimal 1 bulan yang akan dibayar.', 'error');
        return;
      }
      const wargaId = $('pay-warga').value;
      const warga = state.residents.find(r => r.id === wargaId);
      const year = Number($('pay-year').value);
      const date = $('pay-date').value;
      const method = $('pay-method').value;
      const amountPerMonth = Number($('pay-amount-per-month').value) || 0;
      const note = $('pay-note').value.trim();
      const months = [...selectedPayMonths].sort((a, b) => a - b);
      const total = months.length * amountPerMonth;

      const payId = `pay-${Date.now()}`;
      const receiptNo = S.generateReceiptNo(state, date);

      state.payments.push({
        id: payId,
        receiptNo,
        wargaId,
        year,
        months,
        amountPerMonth,
        total,
        date,
        method,
        note
      });

      const bulanLabel = months.map(m => S.MONTH_SHORT[m - 1]).join(', ');
      state.kas.push({
        id: `k-${payId}`,
        date,
        type: 'in',
        category: 'Iuran Warga',
        method,
        amount: total,
        desc: `Iuran ${bulanLabel} ${year} - ${warga ? `${warga.blok} (${warga.nama})` : ''}`,
        paymentId: payId
      });

      closeModal('modal-pay-iuran');
      persistAndRefresh();
      showToast('Pembayaran iuran berhasil dicatat.');
      openReceiptModal(payId);
    });

    // Kas modal type change -> category list
    $('kas-type').addEventListener('change', e => {
      populateKasCategoryOptions(e.target.value);
    });

    // Submit Kas
    $('form-kas').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('kas-id').value;
      const payload = {
        date: $('kas-date').value,
        type: $('kas-type').value,
        category: $('kas-category').value,
        method: $('kas-method').value,
        amount: Number($('kas-amount').value) || 0,
        desc: $('kas-desc').value.trim(),
        paymentId: null
      };

      if (id) {
        const idx = state.kas.findIndex(k => k.id === id);
        if (idx !== -1) state.kas[idx] = { ...state.kas[idx], ...payload };
        showToast('Transaksi kas diperbarui.');
      } else {
        state.kas.push({ id: `k-${Date.now()}`, ...payload });
        showToast('Transaksi kas ditambahkan.');
      }
      closeModal('modal-kas');
      persistAndRefresh();
    });

    // Submit Warga
    $('form-warga').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('warga-id').value;
      const tarifRaw = $('warga-tarif').value.trim();
      const payload = {
        blok: $('warga-blok').value.trim(),
        rt: $('warga-rt').value.trim(),
        nama: $('warga-nama').value.trim(),
        hp: $('warga-hp').value.trim(),
        hunian: $('warga-hunian').value,
        wajib: $('warga-wajib').value,
        tarifKhusus: tarifRaw ? Number(tarifRaw) : null
      };

      if (id) {
        const idx = state.residents.findIndex(r => r.id === id);
        if (idx !== -1) state.residents[idx] = { ...state.residents[idx], ...payload };
        showToast('Data warga diperbarui.');
      } else {
        state.residents.push({ id: `w-${Date.now()}`, ...payload });
        showToast('Data warga baru ditambahkan.');
      }
      closeModal('modal-warga');
      persistAndRefresh();
    });

    // Print receipt
    $('btn-print-receipt-now').addEventListener('click', () => {
      document.body.classList.add('printing-receipt');
      window.print();
      document.body.classList.remove('printing-receipt');
    });

    // Payment Gateway filters & buttons
    $('pg-filter-status').addEventListener('change', renderPaymentGateway);
    $('pg-search').addEventListener('input', renderPaymentGateway);
    $('btn-pg-create-invoice').addEventListener('click', () => openCreateInvoiceModal());
    $('btn-pg-settings').addEventListener('click', () => switchView('pengaturan'));

    // Create Invoice modal dynamic updates
    $('inv-warga').addEventListener('change', refreshInvModalMonths);
    $('inv-year').addEventListener('change', refreshInvModalMonths);
    $('inv-amount-per-month').addEventListener('input', updateInvTotal);
    $('inv-months-grid').addEventListener('click', e => {
      const btn = e.target.closest('[data-pick-inv-month]');
      if (!btn || btn.disabled) return;
      const m = Number(btn.dataset.pickInvMonth);
      if (selectedInvMonths.includes(m)) {
        selectedInvMonths = selectedInvMonths.filter(x => x !== m);
      } else {
        selectedInvMonths.push(m);
      }
      refreshInvModalMonths();
    });

    $('form-create-invoice').addEventListener('submit', e => {
      e.preventDefault();
      if (!selectedInvMonths.length) {
        showToast('Pilih minimal 1 bulan tagihan.', 'error');
        return;
      }
      const wargaId = $('inv-warga').value;
      const year = Number($('inv-year').value);
      const dueDate = $('inv-due').value;
      const amountPerMonth = Number($('inv-amount-per-month').value) || 0;
      const months = [...selectedInvMonths].sort((a, b) => a - b);
      const total = months.length * amountPerMonth;
      const today = S.toISODate(new Date());

      const invId = `inv-${Date.now()}`;
      const invoiceNo = S.generateInvoiceNo(state, today);

      state.invoices = state.invoices || [];
      state.invoices.push({
        id: invId,
        invoiceNo,
        wargaId,
        year,
        months,
        amountPerMonth,
        total,
        status: 'pending',
        createdAt: today,
        dueDate,
        paidMethod: '',
        proofImage: '',
        proofNote: '',
        submittedAt: '',
        verifiedAt: '',
        paymentId: null
      });

      closeModal('modal-create-invoice');
      persistAndRefresh();
      showToast(`Link tagihan ${invoiceNo} berhasil dibuat.`);
      openCheckoutPortal(invId, true);
    });

    // PG Settings: QRIS upload & form submit
    $('set-pg-qris-file').addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        pendingQrisImage = await compressImageFile(file, 700);
        renderQrisPreviewBox(pendingQrisImage);
        showToast('Gambar QRIS siap disimpan. Klik "Simpan Pengaturan Payment".');
      } catch (err) {
        showToast('Gagal memproses gambar QRIS.', 'error');
      }
      e.target.value = '';
    });

    $('btn-pg-remove-qris').addEventListener('click', () => {
      pendingQrisImage = '';
      renderQrisPreviewBox('');
    });

    $('form-pg-settings').addEventListener('submit', e => {
      e.preventDefault();
      state.settings.paymentGateway = {
        qrisImage: pendingQrisImage || '',
        qrisMerchantName: $('set-pg-merchant').value.trim(),
        qrisNmid: $('set-pg-nmid').value.trim(),
        bankName: $('set-pg-bank').value.trim(),
        bankAccount: $('set-pg-account').value.trim(),
        bankHolder: $('set-pg-holder').value.trim(),
        ewalletInfo: $('set-pg-ewallet').value.trim()
      };
      persistAndRefresh();
      showToast('Pengaturan Payment Gateway (QRIS & Rekening) berhasil disimpan.');
    });

    // Checkout proof file preview & submit (delegated)
    document.body.addEventListener('change', async e => {
      if (e.target && e.target.id === 'co-proof-file') {
        const file = e.target.files[0];
        const preview = $('co-proof-preview');
        if (!file || !preview) return;
        try {
          const dataUrl = await compressImageFile(file, 900);
          preview.innerHTML = `<img src="${dataUrl}" alt="Preview Bukti" class="checkout-proof-preview-img" />`;
          preview.dataset.proofUrl = dataUrl;
        } catch (err) {
          showToast('Gagal membaca file gambar.', 'error');
        }
      }
    });

    document.body.addEventListener('submit', e => {
      if (e.target && e.target.id === 'form-checkout-proof') {
        e.preventDefault();
        const invId = e.target.dataset.invId;
        const inv = (state.invoices || []).find(i => i.id === invId);
        if (!inv) return;

        const preview = $('co-proof-preview');
        const proofUrl = preview ? preview.dataset.proofUrl : '';
        if (!proofUrl) {
          showToast('Silakan unggah foto/screenshot bukti pembayaran.', 'error');
          return;
        }

        inv.paidMethod = $('co-method').value;
        inv.proofNote = $('co-note').value.trim();
        inv.proofImage = proofUrl;
        inv.status = 'waiting_verification';
        inv.submittedAt = S.toISODate(new Date());

        S.saveData(state);
        syncPushToCloud(true);
        renderOrgHeader();
        if (activeView === 'payment') renderPaymentGateway();
        const isPreview = Boolean($('btn-close-checkout'));
        openCheckoutPortal(invId, isPreview);
        showToast('Bukti pembayaran berhasil dikirim!');
      }
    });

    // Delegated clicks for dynamic tables & lists
    document.body.addEventListener('click', e => {
      const quickPay = e.target.closest('[data-quick-pay]');
      if (quickPay) {
        openPayIuranModal(quickPay.dataset.quickPay, currentMonth);
        return;
      }

      const payWargaBtn = e.target.closest('[data-pay-warga]');
      if (payWargaBtn) {
        openPayIuranModal(payWargaBtn.dataset.payWarga, payWargaBtn.dataset.payMonth);
        return;
      }

      const receiptBtn = e.target.closest('[data-print-receipt]');
      if (receiptBtn) {
        openReceiptModal(receiptBtn.dataset.printReceipt);
        return;
      }

      const waBtn = e.target.closest('[data-wa-remind]');
      if (waBtn) {
        const w = state.residents.find(r => r.id === waBtn.dataset.waRemind);
        if (!w || !w.hp) return;
        let phone = w.hp.replace(/[^0-9]/g, '');
        if (phone.startsWith('0')) phone = '62' + phone.slice(1);
        const mName = S.MONTH_NAMES[Number(waBtn.dataset.waMonth) - 1];
        const yName = waBtn.dataset.waYear;
        const tarif = S.formatRupiah(S.getWargaTarif(state, w));
        const msg = `Halo ${w.nama} (${w.blok}), izin mengingatkan pembayaran iuran ${state.settings.rt}/${state.settings.rw} bulan ${mName} ${yName} sebesar ${tarif}. Terima kasih.`;
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
        return;
      }

      const delPayBtn = e.target.closest('[data-del-payment]');
      if (delPayBtn) {
        if (!confirm('Hapus pembayaran iuran ini? Transaksi kas terkait juga akan dihapus.')) return;
        const pid = delPayBtn.dataset.delPayment;
        state.payments = state.payments.filter(p => p.id !== pid);
        state.kas = state.kas.filter(k => k.paymentId !== pid);
        persistAndRefresh();
        showToast('Pembayaran iuran dibatalkan.');
        return;
      }

      const editKasBtn = e.target.closest('[data-edit-kas]');
      if (editKasBtn) {
        openKasModal(editKasBtn.dataset.editKas);
        return;
      }

      const delKasBtn = e.target.closest('[data-del-kas]');
      if (delKasBtn) {
        if (!confirm('Hapus transaksi kas ini?')) return;
        state.kas = state.kas.filter(k => k.id !== delKasBtn.dataset.delKas);
        persistAndRefresh();
        showToast('Transaksi kas dihapus.');
        return;
      }

      const editWargaBtn = e.target.closest('[data-edit-warga]');
      if (editWargaBtn) {
        openWargaModal(editWargaBtn.dataset.editWarga);
        return;
      }

      const delWargaBtn = e.target.closest('[data-del-warga]');
      if (delWargaBtn) {
        if (!confirm('Hapus data warga ini?')) return;
        state.residents = state.residents.filter(r => r.id !== delWargaBtn.dataset.delWarga);
        persistAndRefresh();
        showToast('Data warga dihapus.');
        return;
      }

      const createInvWarga = e.target.closest('[data-create-inv-warga]');
      if (createInvWarga) {
        openCreateInvoiceModal(createInvWarga.dataset.createInvWarga, createInvWarga.dataset.createInvMonth);
        return;
      }

      const openCo = e.target.closest('[data-open-checkout]');
      if (openCo) {
        openCheckoutPortal(openCo.dataset.openCheckout, true);
        return;
      }

      if (e.target.closest('#btn-close-checkout')) {
        closeCheckoutPortal();
        return;
      }

      const copyLink = e.target.closest('[data-copy-link]');
      if (copyLink) {
        copyTextToClipboard(getPaymentLink(copyLink.dataset.copyLink), 'Link pembayaran berhasil disalin!');
        return;
      }

      const copyVal = e.target.closest('[data-copy-val]');
      if (copyVal) {
        copyTextToClipboard(copyVal.dataset.copyVal, 'Berhasil disalin ke clipboard!');
        return;
      }

      const waInvBtn = e.target.closest('[data-wa-invoice]');
      if (waInvBtn) {
        const inv = (state.invoices || []).find(i => i.id === waInvBtn.dataset.waInvoice);
        if (!inv) return;
        const w = state.residents.find(r => r.id === inv.wargaId);
        if (!w || !w.hp) return;
        let phone = w.hp.replace(/[^0-9]/g, '');
        if (phone.startsWith('0')) phone = '62' + phone.slice(1);
        const bulanStr = (inv.months || []).map(m => S.MONTH_NAMES[m - 1]).join(', ') + ` ${inv.year}`;
        const link = getPaymentLink(inv.id);
        const pg = state.settings.paymentGateway || {};
        const bankInfo = pg.bankAccount ? `\nTransfer ${pg.bankName}: ${pg.bankAccount} a.n. ${pg.bankHolder}` : '';
        const msg = `Halo ${w.nama} (${w.blok}), berikut tagihan iuran ${state.settings.rt}/${state.settings.rw} (${inv.invoiceNo}) untuk bulan ${bulanStr} sebesar ${S.formatRupiah(inv.total)}.\n\nSilakan bayar via QRIS / Transfer Bank dan unggah bukti bayar di link berikut:\n${link}${bankInfo}\n\nTerima kasih.`;
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
        return;
      }

      const verifyBtn = e.target.closest('[data-verify-inv]');
      if (verifyBtn) {
        openVerifyProofModal(verifyBtn.dataset.verifyInv);
        return;
      }

      const approveBtn = e.target.closest('#btn-approve-proof');
      if (approveBtn) {
        approveInvoicePayment(approveBtn.dataset.id);
        return;
      }

      const rejectBtn = e.target.closest('#btn-reject-proof');
      if (rejectBtn) {
        const inv = (state.invoices || []).find(i => i.id === rejectBtn.dataset.id);
        if (!inv) return;
        inv.status = 'rejected';
        closeModal('modal-verify-proof');
        persistAndRefresh();
        showToast('Bukti ditolak. Warga dapat mengunggah ulang bukti bayar.', 'error');
        return;
      }

      const delInvBtn = e.target.closest('[data-del-inv]');
      if (delInvBtn) {
        if (!confirm('Hapus tagihan online ini?')) return;
        state.invoices = (state.invoices || []).filter(i => i.id !== delInvBtn.dataset.delInv);
        persistAndRefresh();
        showToast('Tagihan online dihapus.');
        return;
      }

      const coTab = e.target.closest('[data-co-tab]');
      if (coTab) {
        activeCheckoutTab = coTab.dataset.coTab;
        document.querySelectorAll('[data-co-tab]').forEach(t => t.classList.toggle('active', t === coTab));
        const qrisPanel = $('co-panel-qris');
        const bankPanel = $('co-panel-bank');
        if (qrisPanel) qrisPanel.style.display = activeCheckoutTab === 'qris' ? 'block' : 'none';
        if (bankPanel) bankPanel.style.display = activeCheckoutTab === 'bank' ? 'block' : 'none';
        const coMethod = $('co-method');
        if (coMethod) coMethod.value = activeCheckoutTab === 'qris' ? 'QRIS' : 'Transfer Bank';
      }
    });

    // Settings form
    ['set-fee-keamanan', 'set-fee-kebersihan', 'set-fee-kas'].forEach(id => {
      $(id).addEventListener('input', updateSettingsFeePreview);
    });

    $('form-settings').addEventListener('submit', e => {
      e.preventDefault();
      state.settings = {
        ...state.settings,
        rt: $('set-rt').value.trim(),
        rw: $('set-rw').value.trim(),
        lingkungan: $('set-lingkungan').value.trim(),
        wilayah: $('set-wilayah').value.trim(),
        ketua: $('set-ketua').value.trim(),
        bendahara: $('set-bendahara').value.trim(),
        fees: {
          keamanan: Number($('set-fee-keamanan').value) || 0,
          kebersihan: Number($('set-fee-kebersihan').value) || 0,
          kas: Number($('set-fee-kas').value) || 0
        }
      };
      persistAndRefresh();
      showToast('Pengaturan RT/RW berhasil disimpan.');
    });

    // Backup Export
    $('btn-backup-export').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Backup-SiWarga-${S.toISODate(new Date())}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('File backup JSON berhasil diunduh.');
    });

    // Backup Import
    $('input-backup-import').addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => {
        try {
          const parsed = JSON.parse(ev.target.result);
          if (!parsed.settings || !Array.isArray(parsed.residents) || !Array.isArray(parsed.kas)) {
            throw new Error('Format file backup tidak valid.');
          }
          state = parsed;
          persistAndRefresh();
          showToast('Data berhasil dipulihkan dari file backup.');
        } catch (err) {
          showToast('Gagal membaca file backup JSON.', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Reset Demo
    $('btn-reset-demo').addEventListener('click', () => {
      if (!confirm('Yakin ingin mengembalikan semua data ke data contoh awal?')) return;
      state = S.resetToDemo();
      renderAll();
      showToast('Data dikembalikan ke simulasi awal.');
    });

    // Portal Gate Switcher (Warga vs Admin Login)
    document.querySelectorAll('[data-portal-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.portalTab;
        document.querySelectorAll('[data-portal-tab]').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.portal-panel').forEach(p => p.classList.toggle('active', p.id === `portal-panel-${target}`));
      });
    });

    // Portal Warga Subtabs (Tagihan vs Dashboard Transparansi)
    document.querySelectorAll('[data-warga-subtab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sub = btn.dataset.wargaSubtab;
        document.querySelectorAll('[data-warga-subtab]').forEach(b => b.classList.toggle('active', b === btn));
        $('warga-subpanel-tagihan').style.display = sub === 'tagihan' ? 'block' : 'none';
        $('warga-subpanel-dashboard').style.display = sub === 'dashboard' ? 'block' : 'none';
        if (sub === 'dashboard') renderWargaDashboard();
      });
    });

    // Portal Warga: Lookup
    $('form-warga-lookup').addEventListener('submit', e => {
      e.preventDefault();
      renderWargaLookupResult($('warga-lookup-input').value);
    });

    // Portal Warga: Pay or Open Invoice
    document.body.addEventListener('click', e => {
      const wargaPayBtn = e.target.closest('[data-warga-pay-month]');
      if (wargaPayBtn) {
        const wargaId = wargaPayBtn.dataset.wargaId;
        const month = Number(wargaPayBtn.dataset.wargaPayMonth);
        const existing = (state.invoices || []).find(i =>
          i.wargaId === wargaId &&
          Number(i.year) === currentYear &&
          (i.months || []).includes(month) &&
          i.status !== 'paid'
        );
        if (existing) {
          openCheckoutPortal(existing.id, true);
          return;
        }
        const warga = state.residents.find(r => r.id === wargaId);
        const tarif = S.getWargaTarif(state, warga);
        const today = S.toISODate(new Date());
        const due = new Date();
        due.setDate(due.getDate() + 7);
        const invId = `inv-${Date.now()}`;
        const invoiceNo = S.generateInvoiceNo(state, today);
        state.invoices = state.invoices || [];
        state.invoices.push({
          id: invId,
          invoiceNo,
          wargaId,
          year: currentYear,
          months: [month],
          amountPerMonth: tarif,
          total: tarif,
          status: 'pending',
          createdAt: today,
          dueDate: S.toISODate(due),
          paidMethod: '',
          proofImage: '',
          proofNote: '',
          submittedAt: '',
          verifiedAt: '',
          paymentId: null
        });
        S.saveData(state);
        openCheckoutPortal(invId, true);
        return;
      }

      const wargaOpenInv = e.target.closest('[data-warga-open-inv]');
      if (wargaOpenInv) {
        openCheckoutPortal(wargaOpenInv.dataset.wargaOpenInv, true);
        return;
      }

      const fillLogin = e.target.closest('[data-fill-login]');
      if (fillLogin) {
        $('login-username').value = fillLogin.dataset.fillLogin;
        $('login-password').value = '123456';
        $('login-error-msg').style.display = 'none';
        return;
      }

      const editAdmin = e.target.closest('[data-edit-admin]');
      if (editAdmin) {
        openAdminUserModal(editAdmin.dataset.editAdmin);
        return;
      }

      const delAdmin = e.target.closest('[data-del-admin]');
      if (delAdmin) {
        if (!confirm('Hapus akun pengurus ini?')) return;
        state.admins = (state.admins || []).filter(a => a.id !== delAdmin.dataset.delAdmin);
        persistAndRefresh();
        showToast('Akun pengurus dihapus.');
      }
    });

    // Admin Login Form
    $('form-admin-login').addEventListener('submit', e => {
      e.preventDefault();
      const uname = $('login-username').value.trim().toLowerCase();
      const pass = $('login-password').value;
      const errBox = $('login-error-msg');
      const matched = (state.admins || []).find(a => a.username.toLowerCase() === uname && a.password === pass);

      if (!matched) {
        errBox.textContent = 'Username atau Password/PIN salah.';
        errBox.style.display = 'block';
        return;
      }

      errBox.style.display = 'none';
      currentAdmin = matched;
      S.setAdminSession(matched);
      $('login-password').value = '';
      updatePortalVisibility();
      showToast(`Selamat datang, ${matched.nama} (${matched.role})!`);
    });

    // Admin Logout
    $('btn-admin-logout').addEventListener('click', () => {
      currentAdmin = null;
      S.clearAdminSession();
      updatePortalVisibility();
      showToast('Anda telah keluar dari Portal Admin.');
    });

    // Admin User Management
    $('btn-add-admin-user').addEventListener('click', () => openAdminUserModal());
    $('form-admin-user').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('adm-id').value;
      const nama = $('adm-nama').value.trim();
      const username = $('adm-username').value.trim().toLowerCase();
      const role = $('adm-role').value;
      const password = $('adm-password').value;

      const duplicate = (state.admins || []).some(a => a.username.toLowerCase() === username && a.id !== id);
      if (duplicate) {
        showToast('Username sudah digunakan. Pilih username lain.', 'error');
        return;
      }

      if (id) {
        const idx = state.admins.findIndex(a => a.id === id);
        if (idx !== -1) {
          state.admins[idx] = {
            ...state.admins[idx],
            nama,
            username,
            role,
            password: password ? password : state.admins[idx].password
          };
        }
        showToast('Akun pengurus diperbarui.');
      } else {
        state.admins.push({
          id: `adm-${Date.now()}`,
          nama,
          username,
          role,
          password: password || '123456',
          active: true
        });
        showToast('Akun pengurus baru ditambahkan.');
      }
      closeModal('modal-admin-user');
      persistAndRefresh();
    });

    // Supabase Cloud Sync Settings & Actions
    $('form-supabase-settings').addEventListener('submit', async e => {
      e.preventDefault();
      const url = $('sb-url').value.trim();
      const key = $('sb-key').value.trim();
      if (!url || !key) {
        showToast('Masukkan Supabase Project URL dan Anon Key.', 'error');
        return;
      }
      try {
        updateSyncUI('syncing');
        await S.testSupabaseConnection(url, key);
        S.saveSupabaseConfig(url, key);
        await syncPullFromCloud(false);
      } catch (err) {
        updateSyncUI('error');
        showToast(`Koneksi gagal: ${err.message}`, 'error');
      }
    });

    $('btn-sb-pull').addEventListener('click', () => {
      if (!S.getSupabaseConfig()) {
        showToast('Simpan Project URL & Anon Key terlebih dahulu.', 'error');
        return;
      }
      syncPullFromCloud(false);
    });

    $('btn-sb-push').addEventListener('click', () => {
      if (!S.getSupabaseConfig()) {
        showToast('Simpan Project URL & Anon Key terlebih dahulu.', 'error');
        return;
      }
      syncPushToCloud(false);
    });

    $('btn-sb-disconnect').addEventListener('click', () => {
      if (!S.getSupabaseConfig()) return;
      if (!confirm('Putuskan koneksi Supabase? Data lokal di browser ini tetap aman.')) return;
      S.clearSupabaseConfig();
      $('sb-url').value = '';
      $('sb-key').value = '';
      updateSyncUI('offline');
      showToast('Koneksi Supabase diputuskan. Kembali ke mode lokal.');
    });

    $('btn-copy-sb-sql').addEventListener('click', () => {
      copyTextToClipboard($('sb-sql-code').textContent, 'SQL tabel Supabase berhasil disalin!');
    });

    $('portal-sync-btn').addEventListener('click', () => {
      if (S.getSupabaseConfig()) syncPullFromCloud(false);
      else showToast('Mode Lokal aktif. Pengurus dapat menghubungkan Supabase di menu Pengaturan.');
    });

    $('sidebar-sync-btn').addEventListener('click', () => {
      if (S.getSupabaseConfig()) syncPullFromCloud(false);
      else switchView('pengaturan');
    });
  }

  // ==================== INIT ====================
  bindEvents();
  updatePortalVisibility();
  if (S.getSupabaseConfig()) {
    syncPullFromCloud(true);
  }
})();
