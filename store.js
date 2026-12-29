(function (global) {
  const STORAGE_KEY = 'siwarga_rtrw_v1';
  const SESSION_KEY = 'siwarga_admin_session_v1';
  const SUPABASE_CONFIG_KEY = 'siwarga_supabase_config_v1';
  const DEFAULT_SUPABASE_CONFIG = {
    url: 'https://unqkueyzachhqnrfwjuy.supabase.co',
    anonKey: 'sb_publishable_xTXWvJ6u0Pn7K7aswI9muQ_HS9cNA57'
  };

  const MONTH_NAMES = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  const MONTH_SHORT = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'
  ];

  const KAS_CATEGORIES = {
    in: ['Iuran Warga', 'Sumbangan / Donasi', 'Bantuan Pemerintah', 'Sewa Fasilitas', 'Lainnya'],
    out: ['Honor Keamanan / Satpam', 'Kebersihan & Sampah', 'Listrik & Air Pos', 'Perbaikan Fasilitas', 'Kegiatan Warga', 'ATK & Administrasi', 'Lainnya']
  };

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toISODate(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function shiftMonth(year, month1Based, delta) {
    const d = new Date(year, month1Based - 1 + delta, 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }

  function createSeedData() {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;

    const settings = {
      rt: 'RT 005',
      rw: 'RW 002',
      lingkungan: 'Perumahan Griya Asri',
      wilayah: 'Kel. Sukamaju, Kec. Cilodong',
      ketua: 'Bpk. H. Ahmad Fauzi',
      bendahara: 'Ibu Ratna Dewi',
      fees: {
        keamanan: 40000,
        kebersihan: 25000,
        kas: 15000
      },
      paymentGateway: {
        qrisImage: '',
        qrisMerchantName: 'KAS RT 005 RW 002 GRIYA ASRI',
        qrisNmid: '',
        bankName: 'BCA',
        bankAccount: '5430881234',
        bankHolder: 'Ratna Dewi (Bendahara RT 005)',
        ewalletInfo: 'GoPay / OVO / DANA: 0812-8800-1100'
      }
    };

    const residents = [
      { id: 'w-1', blok: 'A-01', rt: 'RT 005', nama: 'Bpk. Hendra Wijaya', hp: '081288001101', hunian: 'Tetap', wajib: 'wajib', tarifKhusus: null },
      { id: 'w-2', blok: 'A-02', rt: 'RT 005', nama: 'Ibu Siti Aminah', hp: '081288001102', hunian: 'Tetap', wajib: 'wajib', tarifKhusus: null },
      { id: 'w-3', blok: 'A-03', rt: 'RT 005', nama: 'Bpk. Budi Santoso', hp: '081388001103', hunian: 'Tetap', wajib: 'wajib', tarifKhusus: null },
      { id: 'w-4', blok: 'A-04', rt: 'RT 005', nama: 'Bpk. Dimas Pratama', hp: '085688001104', hunian: 'Kontrak', wajib: 'wajib', tarifKhusus: null },
      { id: 'w-5', blok: 'A-05', rt: 'RT 005', nama: 'Rumah Ibu Linda (Kosong)', hp: '081288001105', hunian: 'Kosong', wajib: 'bebas', tarifKhusus: null },
      { id: 'w-6', blok: 'B-01', rt: 'RT 005', nama: 'Bpk. Agus Salim', hp: '081288001106', hunian: 'Tetap', wajib: 'wajib', tarifKhusus: null },
      { id: 'w-7', blok: 'B-02', rt: 'RT 005', nama: 'Bpk. Rudi Hartono', hp: '081288001107', hunian: 'Tetap', wajib: 'wajib', tarifKhusus: null },
      { id: 'w-8', blok: 'B-03', rt: 'RT 005', nama: 'Ibu Maya Sari', hp: '081788001108', hunian: 'Kontrak', wajib: 'wajib', tarifKhusus: null },
      { id: 'w-9', blok: 'B-04', rt: 'RT 006', nama: 'Bpk. Eko Prasetyo', hp: '081288001109', hunian: 'Tetap', wajib: 'wajib', tarifKhusus: null },
      { id: 'w-10', blok: 'B-05', rt: 'RT 006', nama: 'Bpk. Wahyu Hidayat', hp: '081388001110', hunian: 'Tetap', wajib: 'wajib', tarifKhusus: null }
    ];

    const defaultTarif = settings.fees.keamanan + settings.fees.kebersihan + settings.fees.kas; // 80.000
    const payments = [];
    const kas = [];

    // Saldo awal kas 3 bulan lalu
    const mMinus3 = shiftMonth(curYear, curMonth, -3);
    kas.push({
      id: 'k-init',
      date: `${mMinus3.year}-${pad2(mMinus3.month)}-01`,
      type: 'in',
      category: 'Lainnya',
      method: 'Transfer Bank',
      amount: 3500000,
      desc: 'Saldo Awal Kas Operasional RT/RW',
      paymentId: null
    });

    // Generate data 3 bulan terakhir + bulan berjalan
    let receiptSeq = 1;
    for (let offset = -2; offset <= 0; offset++) {
      const { year, month } = shiftMonth(curYear, curMonth, offset);
      const payingResidents = offset < 0
        ? residents.filter(r => r.wajib === 'wajib')
        : residents.filter(r => r.wajib === 'wajib').slice(0, 6); // 6 dari 9 sudah lunas bulan ini

      payingResidents.forEach((w, idx) => {
        const payId = `pay-${year}${pad2(month)}-${w.id}`;
        const receiptNo = `KWT/${year}/${pad2(month)}/${String(receiptSeq++).padStart(3, '0')}`;
        const day = pad2(Math.min(25, 3 + idx * 2));
        const payDate = `${year}-${pad2(month)}-${day}`;
        const method = idx % 3 === 0 ? 'Transfer Bank' : idx % 3 === 1 ? 'QRIS' : 'Tunai';

        payments.push({
          id: payId,
          receiptNo,
          wargaId: w.id,
          year,
          months: [month],
          amountPerMonth: defaultTarif,
          total: defaultTarif,
          date: payDate,
          method,
          note: ''
        });

        kas.push({
          id: `k-${payId}`,
          date: payDate,
          type: 'in',
          category: 'Iuran Warga',
          method,
          amount: defaultTarif,
          desc: `Iuran ${MONTH_SHORT[month - 1]} ${year} - ${w.blok} (${w.nama})`,
          paymentId: payId
        });
      });

      // Pengeluaran rutin bulanan
      kas.push({
        id: `k-sec-${year}${pad2(month)}`,
        date: `${year}-${pad2(month)}-26`,
        type: 'out',
        category: 'Honor Keamanan / Satpam',
        method: 'Transfer Bank',
        amount: 450000,
        desc: `Honor Satpam Lingkungan ${MONTH_NAMES[month - 1]} ${year}`,
        paymentId: null
      });

      kas.push({
        id: `k-clean-${year}${pad2(month)}`,
        date: `${year}-${pad2(month)}-27`,
        type: 'out',
        category: 'Kebersihan & Sampah',
        method: 'Tunai',
        amount: 200000,
        desc: `Retribusi Angkut Sampah ${MONTH_NAMES[month - 1]} ${year}`,
        paymentId: null
      });
    }

    // Tambahan pengeluaran insidental bulan lalu
    const mMinus1 = shiftMonth(curYear, curMonth, -1);
    kas.push({
      id: 'k-lamp-1',
      date: `${mMinus1.year}-${pad2(mMinus1.month)}-14`,
      type: 'out',
      category: 'Perbaikan Fasilitas',
      method: 'Tunai',
      amount: 175000,
      desc: 'Ganti 3 unit lampu penerangan jalan Blok B',
      paymentId: null
    });

    // Contoh tagihan online (Payment Gateway) untuk warga yang belum bayar bulan ini
    const unpaidSample = residents.filter(r => r.wajib === 'wajib').slice(6, 8);
    const invoices = unpaidSample.map((w, idx) => ({
      id: `inv-${curYear}${pad2(curMonth)}-${w.id}`,
      invoiceNo: `INV/${curYear}/${pad2(curMonth)}/${String(idx + 1).padStart(3, '0')}`,
      wargaId: w.id,
      year: curYear,
      months: [curMonth],
      amountPerMonth: defaultTarif,
      total: defaultTarif,
      status: 'pending',
      createdAt: toISODate(now),
      dueDate: `${curYear}-${pad2(curMonth)}-28`,
      paidMethod: '',
      proofImage: '',
      proofNote: '',
      submittedAt: '',
      verifiedAt: '',
      paymentId: null
    }));

    const admins = [
      { id: 'adm-1', username: 'ketua', password: '123456', nama: settings.ketua, role: 'Ketua RT', active: true },
      { id: 'adm-2', username: 'bendahara', password: '123456', nama: settings.bendahara, role: 'Bendahara', active: true },
      { id: 'adm-3', username: 'sekretaris', password: '123456', nama: 'Ibu Sari Wahyuni', role: 'Sekretaris', active: true }
    ];

    return {
      settings,
      residents,
      payments,
      kas,
      invoices,
      admins
    };
  }

  function migrateDataStructure(parsed) {
    if (!parsed || !parsed.settings || !Array.isArray(parsed.residents)) {
      throw new Error('Invalid data structure');
    }
    if (!parsed.settings.paymentGateway) {
      parsed.settings.paymentGateway = {
        qrisImage: '',
        qrisMerchantName: `KAS ${parsed.settings.rt || 'RT'} ${parsed.settings.rw || 'RW'}`,
        qrisNmid: '',
        bankName: 'BCA',
        bankAccount: '',
        bankHolder: parsed.settings.bendahara || '',
        ewalletInfo: ''
      };
    }
    if (!Array.isArray(parsed.invoices)) {
      parsed.invoices = [];
    }
    if (!Array.isArray(parsed.admins) || !parsed.admins.length) {
      parsed.admins = [
        { id: 'adm-1', username: 'ketua', password: '123456', nama: parsed.settings.ketua || 'Ketua RT', role: 'Ketua RT', active: true },
        { id: 'adm-2', username: 'bendahara', password: '123456', nama: parsed.settings.bendahara || 'Bendahara', role: 'Bendahara', active: true },
        { id: 'adm-3', username: 'sekretaris', password: '123456', nama: 'Ibu Sari Wahyuni', role: 'Sekretaris', active: true }
      ];
    }
    return parsed;
  }

  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = createSeedData();
        saveData(seed);
        return seed;
      }
      return migrateDataStructure(JSON.parse(raw));
    } catch (e) {
      const seed = createSeedData();
      saveData(seed);
      return seed;
    }
  }

  function saveData(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function getAdminSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function setAdminSession(admin) {
    if (!admin) {
      sessionStorage.removeItem(SESSION_KEY);
      return;
    }
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({
      id: admin.id,
      username: admin.username,
      nama: admin.nama,
      role: admin.role
    }));
  }

  function clearAdminSession() {
    sessionStorage.removeItem(SESSION_KEY);
  }

  function normalizeSupabaseUrl(url) {
    return String(url || '')
      .trim()
      .replace(/\/rest\/v1\/?$/i, '')
      .replace(/\/+$/, '');
  }

  function getSupabaseConfig() {
    try {
      const raw = localStorage.getItem(SUPABASE_CONFIG_KEY);
      if (!raw) return { ...DEFAULT_SUPABASE_CONFIG };
      const cfg = JSON.parse(raw);
      if (cfg.disabled) return null;
      if (!cfg.url || !cfg.anonKey) return { ...DEFAULT_SUPABASE_CONFIG };
      return {
        url: normalizeSupabaseUrl(cfg.url),
        anonKey: cfg.anonKey.trim()
      };
    } catch (e) {
      return { ...DEFAULT_SUPABASE_CONFIG };
    }
  }

  function saveSupabaseConfig(url, anonKey) {
    const clean = {
      url: normalizeSupabaseUrl(url),
      anonKey: String(anonKey || '').trim(),
      disabled: false
    };
    localStorage.setItem(SUPABASE_CONFIG_KEY, JSON.stringify(clean));
    return clean;
  }

  function clearSupabaseConfig() {
    localStorage.setItem(SUPABASE_CONFIG_KEY, JSON.stringify({ disabled: true }));
  }

  function buildSupabaseHeaders(apiKey, extra = {}) {
    const headers = { apikey: apiKey, ...extra };
    // New Supabase Publishable keys (sb_publishable_...) are not JWTs, so only send Bearer for legacy JWT keys
    if (!String(apiKey).startsWith('sb_')) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    return headers;
  }

  async function testSupabaseConnection(url, anonKey) {
    const cleanUrl = normalizeSupabaseUrl(url);
    const cleanKey = String(anonKey || '').trim();
    if (!cleanUrl || !cleanKey) throw new Error('URL dan Publishable / Anon Key wajib diisi.');
    const res = await fetch(`${cleanUrl}/rest/v1/siwarga_state?select=id&limit=1`, {
      method: 'GET',
      headers: buildSupabaseHeaders(cleanKey)
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`HTTP ${res.status}: ${txt || 'Pastikan tabel siwarga_state sudah dibuat.'}`);
    }
    return true;
  }

  async function pullFromSupabase() {
    const cfg = getSupabaseConfig();
    if (!cfg) return null;
    const res = await fetch(`${cfg.url}/rest/v1/siwarga_state?id=eq.default&select=data,updated_at`, {
      method: 'GET',
      headers: buildSupabaseHeaders(cfg.anonKey)
    });
    if (!res.ok) throw new Error(`Gagal menarik data cloud (HTTP ${res.status})`);
    const rows = await res.json();
    if (!Array.isArray(rows) || !rows.length || !rows[0].data) {
      return null;
    }
    const migrated = migrateDataStructure(rows[0].data);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
    return migrated;
  }

  async function pushToSupabase(data) {
    const cfg = getSupabaseConfig();
    if (!cfg) return false;
    const res = await fetch(`${cfg.url}/rest/v1/siwarga_state`, {
      method: 'POST',
      headers: buildSupabaseHeaders(cfg.anonKey, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates'
      }),
      body: JSON.stringify({
        id: 'default',
        data,
        updated_at: new Date().toISOString()
      })
    });
    if (!res.ok) throw new Error(`Gagal menyimpan ke cloud (HTTP ${res.status})`);
    return true;
  }

  function resetToDemo() {
    const seed = createSeedData();
    saveData(seed);
    return seed;
  }

  function getDefaultTarif(data) {
    const f = data.settings.fees;
    return (Number(f.keamanan) || 0) + (Number(f.kebersihan) || 0) + (Number(f.kas) || 0);
  }

  function getWargaTarif(data, warga) {
    if (!warga || warga.wajib === 'bebas') return 0;
    if (warga.tarifKhusus !== null && warga.tarifKhusus !== '' && Number(warga.tarifKhusus) > 0) {
      return Number(warga.tarifKhusus);
    }
    return getDefaultTarif(data);
  }

  function getPaidMonthsMap(data, wargaId, year) {
    const map = {};
    data.payments.forEach(p => {
      if (p.wargaId === wargaId && Number(p.year) === Number(year)) {
        p.months.forEach(m => {
          map[m] = p;
        });
      }
    });
    return map;
  }

  function generateReceiptNo(data, dateStr) {
    const [y, m] = dateStr.split('-');
    const prefix = `KWT/${y}/${m}/`;
    const count = data.payments.filter(p => p.receiptNo && p.receiptNo.startsWith(prefix)).length;
    return prefix + String(count + 1).padStart(3, '0');
  }

  function generateInvoiceNo(data, dateStr) {
    const [y, m] = dateStr.split('-');
    const prefix = `INV/${y}/${m}/`;
    const count = (data.invoices || []).filter(inv => inv.invoiceNo && inv.invoiceNo.startsWith(prefix)).length;
    return prefix + String(count + 1).padStart(3, '0');
  }

  function formatRupiah(num) {
    const n = Number(num) || 0;
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(n);
  }

  function formatDateID(dateStr) {
    if (!dateStr) return '-';
    const [y, m, d] = dateStr.split('-');
    if (!y || !m || !d) return dateStr;
    return `${d} ${MONTH_SHORT[Number(m) - 1]} ${y}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  global.SiWargaStore = {
    MONTH_NAMES,
    MONTH_SHORT,
    KAS_CATEGORIES,
    loadData,
    saveData,
    resetToDemo,
    getAdminSession,
    setAdminSession,
    clearAdminSession,
    getSupabaseConfig,
    saveSupabaseConfig,
    clearSupabaseConfig,
    testSupabaseConnection,
    pullFromSupabase,
    pushToSupabase,
    getDefaultTarif,
    getWargaTarif,
    getPaidMonthsMap,
    generateReceiptNo,
    generateInvoiceNo,
    formatRupiah,
    formatDateID,
    toISODate,
    shiftMonth,
    escapeHtml
  };
})(window);
