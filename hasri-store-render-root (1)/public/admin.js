let adminEventSource = null;

const adminState = {
  token: localStorage.getItem('hasri_admin_token') || '',
  sypRate: 150,
  products: [],
  orders: [],
  orderPage: 1,
  orderPageSize: 50,
  orderTotal: 0,
  orderTotalPages: 1,
  selectedIcon: 'sparkles'
};

const ICON_CHOICES = ['sparkles', 'car', 'grid', 'steering', 'phone', 'bolt', 'scent', 'seat', 'light', 'camera', 'gauge', 'headlight'];

const ORDER_STATUS_META = {
  new: { label: 'جديد', color: '#38bdf8' },
  processing: { label: 'قيد التجهيز', color: '#fbbf24' },
  shipped: { label: 'تم الشحن', color: '#a78bfa' },
  completed: { label: 'مكتمل', color: '#4ade80' },
  cancelled: { label: 'ملغي (يُعاد للمخزون)', color: '#f87171' }
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatOfficialRate(value) {
  return (Number(value) || 150).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function showAdminToast(title, sub = '') {
  const c = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<div style="font-weight:800; font-size:0.9rem;">${esc(title)}</div>${sub ? `<div style="font-size:0.8rem; color:var(--muted);">${esc(sub)}</div>` : ''}`;
  c.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

async function apiAdmin(url, options = {}) {
  const headers = {
    ...(options.headers || {}),
    Authorization: `Bearer ${adminState.token}`
  };
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    logoutAdmin();
    throw new Error('انتهت الجلسة، يرجى تسجيل الدخول');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'حدث خطأ');
  return data;
}

window.handleAdminLogin = async function(e) {
  e.preventDefault();
  const password = document.getElementById('adminPinInput').value;
  const errEl = document.getElementById('loginError');
  errEl.style.display = 'none';

  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'خطأ في الدخول');

    adminState.token = data.token;
    localStorage.setItem('hasri_admin_token', data.token);
    showDashboard();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.style.display = 'block';
  }
};

window.logoutAdmin = function() {
  adminState.token = '';
  adminState.orders = [];
  localStorage.removeItem('hasri_admin_token');
  if (adminEventSource) {
    adminEventSource.close();
    adminEventSource = null;
  }
  document.getElementById('adminOrdersContainer').innerHTML = '';
  document.getElementById('adminOrdersSummary').textContent = '';
  document.getElementById('adminOrdersPagination').innerHTML = '';
  document.getElementById('adminApp').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'flex';
};

window.switchAdminTab = function(tab) {
  for (const t of ['overview', 'products', 'orders', 'settings']) {
    document.getElementById(`tab-${t}`).style.display = t === tab ? 'block' : 'none';
    document.getElementById(`tabBtn-${t}`).classList.toggle('active', t === tab);
  }
  if (tab === 'overview') loadAdminStats();
  if (tab === 'products') loadAdminProducts();
  if (tab === 'orders') loadAdminOrders();
};

async function loadAdminStats() {
  const data = await apiAdmin('/api/admin/stats');
  const { settings, kpis, lowStockItems, topProducts } = data;
  adminState.sypRate = Number(settings.syp_rate) || 150;
  const rateText = formatOfficialRate(adminState.sypRate);
  const rateMetaText = settings.syp_rate_source === 'central_bank' && settings.syp_rate_as_of
    ? `آخر نشرة رسمية: ${settings.syp_rate_as_of} • يجري التحقق يومياً`
    : 'بانتظار جلب أول نشرة رسمية؛ يعرض النظام آخر سعر محفوظ مؤقتاً.';

  document.getElementById('quickRateDisplay').textContent = rateText;
  document.getElementById('quickRateAsOf').textContent = rateMetaText;
  document.getElementById('setSypRateMeta').textContent = rateMetaText;
  document.getElementById('kpiRevenue').textContent = '$' + Number(kpis.revenue_usd).toFixed(2);
  document.getElementById('kpiRevenueSyp').textContent = Math.round(kpis.revenue_usd * adminState.sypRate).toLocaleString('en-US') + ' ل.س جديدة';
  document.getElementById('kpiOrders').textContent = kpis.total_orders;
  document.getElementById('kpiNewOrdersSub').textContent = `${kpis.new_orders} طلب جديد • ${kpis.unique_customers} زبون`;
  document.getElementById('newOrdersBadge').textContent = kpis.new_orders;
  document.getElementById('kpiNewArrivals').textContent = kpis.new_arrivals_count;
  document.getElementById('kpiTotalProductsSub').textContent = `من أصل ${kpis.total_products} صنف بالمتجر`;
  document.getElementById('kpiLowStock').textContent = kpis.low_stock_count;

  // Fill settings form
  document.getElementById('setStoreName').value = settings.store_name || '';
  document.getElementById('setStoreSub').value = settings.store_subtitle || '';
  document.getElementById('setWhatsapp').value = settings.whatsapp_number || '';
  document.getElementById('setSypRate').value = rateText + ' ل.س جديدة / 1$';
  document.getElementById('setAnnouncement').value = settings.announcement || '';

  // Top products
  const topEl = document.getElementById('topProductsList');
  topEl.innerHTML = topProducts.length
    ? topProducts.map(p => `
        <div style="display:flex; justify-content:space-between; padding:0.55rem 0; border-bottom:1px solid var(--line); font-size:0.88rem;">
          <span>${esc(p.name)}</span>
          <strong style="color:#4ade80;">${p.sold_count} مبيع</strong>
        </div>
      `).join('')
    : `<div style="color:var(--muted); font-size:0.86rem;">لا توجد مبيعات بعد</div>`;

  // Low stock
  const lowEl = document.getElementById('lowStockList');
  lowEl.innerHTML = lowStockItems.length
    ? lowStockItems.map(p => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:0.55rem 0; border-bottom:1px solid var(--line); font-size:0.88rem;">
          <span>${esc(p.name)}</span>
          <span style="color:${p.stock === 0 ? '#f87171' : '#fbbf24'}; font-weight:800;">متبقي: ${p.stock}</span>
        </div>
      `).join('')
    : `<div style="color:#4ade80; font-size:0.86rem;">ممتاز! جميع الأصناف متوفرة بكميات جيدة</div>`;
}

window.refreshOfficialRateNow = async function() {
  const button = document.getElementById('refreshOfficialRateBtn');
  button.disabled = true;
  button.textContent = 'جارٍ جلب النشرة…';
  try {
    const result = await apiAdmin('/api/admin/exchange-rate/refresh', { method: 'POST' });
    await loadAdminStats();
    showAdminToast(
      result.updated ? '✅ تم تحديث سعر الدولار الرسمي' : '✅ تم التحقق من النشرة الرسمية',
      `السعر: ${formatOfficialRate(result.syp_rate)} ل.س جديدة • النشرة: ${result.syp_rate_as_of || 'غير محدد'}`
    );
  } catch (err) {
    showAdminToast('تعذر جلب النشرة الرسمية', err.message || 'بقي آخر سعر محفوظ دون تغيير');
  } finally {
    button.disabled = false;
    button.textContent = '↻ جلب آخر نشرة';
  }
};

window.saveFullSettings = async function(e) {
  e.preventDefault();
  const payload = {
    store_name: document.getElementById('setStoreName').value.trim(),
    store_subtitle: document.getElementById('setStoreSub').value.trim(),
    whatsapp_number: document.getElementById('setWhatsapp').value.trim(),
    announcement: document.getElementById('setAnnouncement').value.trim()
  };
  const newPassword = document.getElementById('setNewPin').value;
  if (newPassword) payload.admin_password = newPassword;

  const result = await apiAdmin('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify(payload)
  });
  document.getElementById('setNewPin').value = '';
  if (result.password_changed) {
    logoutAdmin();
    showAdminToast('✅ تم تغيير كلمة المرور؛ سجّلي الدخول من جديد بالكلمة الجديدة');
    return;
  }
  showAdminToast('✅ تم حفظ إعدادات المتجر بنجاح');
  loadAdminStats();
};

// ==========================================
// Products & New Arrivals Management
// ==========================================
window.loadAdminProducts = async function(q = '') {
  const query = q || (document.getElementById('adminProdSearch')?.value || '');
  const data = await apiAdmin(`/api/admin/products?q=${encodeURIComponent(query)}`);
  adminState.products = data.items || [];

  const tbody = document.getElementById('adminProductsTbody');
  tbody.innerHTML = adminState.products.map(p => `
    <tr>
      <td>
        <div style="display:flex; align-items:center; gap:0.65rem;">
          <div style="width:40px; height:40px; border-radius:8px; background:#141418; display:flex; align-items:center; justify-content:center; overflow:hidden; color:var(--red); flex-shrink:0;">
            ${p.image_url ? `<img src="${esc(p.image_url)}" style="width:100%; height:100%; object-fit:cover;">` : renderIcon(p.icon, 'icon-sm')}
          </div>
          <div>
            <div style="font-weight:800;">${esc(p.name)}</div>
            <div style="font-size:0.75rem; color:var(--muted);">المبيعات: ${p.sold_count}</div>
          </div>
        </div>
      </td>
      <td><span style="font-size:0.82rem; color:var(--muted);">${esc(p.category)}</span></td>
      <td>
        <strong>$${p.price_usd.toFixed(2)}</strong>
        <div style="font-size:0.74rem; color:var(--muted);">${Math.round(p.price_usd * adminState.sypRate).toLocaleString('en-US')} ل.س جديدة</div>
      </td>
      <td>
        <div class="qty-stepper">
          <button type="button" onclick="quickAdjustStock(${p.id}, ${p.stock - 1})">−</button>
          <span style="color:${p.stock <= 5 ? '#fbbf24' : '#fff'};">${p.stock}</span>
          <button type="button" onclick="quickAdjustStock(${p.id}, ${p.stock + 1})">+</button>
        </div>
      </td>
      <td>
        <button type="button" class="toggle-pill ${p.is_new ? 'on' : 'off'}" onclick="toggleNewArrival(${p.id}, ${!p.is_new})">
          ${p.is_new ? '🔥 معروض بـ وصل حديثاً' : 'عادي (اضغط لتمييزه كجديد)'}
        </button>
      </td>
      <td>
        <button type="button" class="toggle-pill ${p.is_active ? 'on' : 'off'}" style="${p.is_active ? 'border-color:#18b76c; color:#4ade80; background:rgba(24,183,108,0.14);' : ''}" onclick="toggleProductActive(${p.id}, ${!p.is_active})">
          ${p.is_active ? 'ظاهر بالمتجر' : 'مخفي'}
        </button>
      </td>
      <td>
        <div style="display:flex; gap:0.4rem;">
          <button type="button" class="btn btn-ghost btn-sm" onclick="editProduct(${p.id})" title="تعديل">${renderIcon('edit', 'icon-xs')}</button>
          <button type="button" class="btn btn-ghost btn-sm" style="color:#f87171;" onclick="deleteProduct(${p.id})" title="حذف">${renderIcon('trash', 'icon-xs')}</button>
        </div>
      </td>
    </tr>
  `).join('');
};

window.toggleNewArrival = async function(id, is_new) {
  await apiAdmin(`/api/admin/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ is_new })
  });
  showAdminToast(is_new ? '🔥 أُضيف الصنف إلى قسم «وصل حديثاً للمحل»' : 'تمت إزالة الصنف من قسم وصل حديثاً');
  loadAdminProducts();
  loadAdminStats();
};

window.toggleProductActive = async function(id, is_active) {
  await apiAdmin(`/api/admin/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ is_active })
  });
  loadAdminProducts();
};

window.quickAdjustStock = async function(id, newStock) {
  const stock = Math.max(0, newStock);
  await apiAdmin(`/api/admin/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ stock })
  });
  loadAdminProducts();
  loadAdminStats();
};

window.deleteProduct = async function(id) {
  if (!confirm('هل أنت متأكد من حذف هذا الصنف نهائياً؟')) return;
  const result = await apiAdmin(`/api/admin/products/${id}`, { method: 'DELETE' });
  showAdminToast(result.image_deleted ? 'تم حذف الصنف وصورته المحلية' : 'تم حذف الصنف');
  loadAdminProducts();
  loadAdminStats();
};

function renderIconPicker() {
  const grid = document.getElementById('iconPickerGrid');
  grid.innerHTML = ICON_CHOICES.map(ic => `
    <button type="button" class="icon-choice ${adminState.selectedIcon === ic ? 'selected' : ''}" onclick="pickModalIcon('${ic}')">
      ${renderIcon(ic, 'icon-sm')}
    </button>
  `).join('');
}

window.pickModalIcon = function(ic) {
  adminState.selectedIcon = ic;
  renderIconPicker();
};

window.updateModalSypHint = function() {
  const usd = Number(document.getElementById('prodPriceUsd').value) || 0;
  const el = document.getElementById('modalSypHint');
  el.textContent = usd > 0 ? `يعادل: ${Math.round(usd * adminState.sypRate).toLocaleString('en-US')} ل.س جديدة` : '';
};

window.openProductModal = function() {
  document.getElementById('productForm').reset();
  document.getElementById('prodEditId').value = '';
  document.getElementById('prodModalTitle').textContent = '➕ إضافة صنف جديد وصل للمحل';
  document.getElementById('prodIsNew').checked = true;
  document.getElementById('prodIsActive').checked = true;
  document.getElementById('prodStock').value = '25';
  document.getElementById('prodColors').value = 'أسود, أحمر, كروم/فضي';
  document.getElementById('prodImageUrl').value = '';
  document.getElementById('uploadPreviewWrap').style.display = 'none';
  document.getElementById('modalSypHint').textContent = '';
  adminState.selectedIcon = 'sparkles';
  renderIconPicker();
  document.getElementById('productModal').classList.add('open');
};

window.editProduct = function(id) {
  const p = adminState.products.find(x => x.id === id);
  if (!p) return;

  document.getElementById('prodEditId').value = p.id;
  document.getElementById('prodModalTitle').textContent = `✏️ تعديل الصنف: ${p.name}`;
  document.getElementById('prodName').value = p.name;
  document.getElementById('prodCategory').value = p.category;
  document.getElementById('prodDesc').value = p.description;
  document.getElementById('prodPriceUsd').value = p.price_usd;
  document.getElementById('prodOldPriceUsd').value = p.old_price_usd || '';
  document.getElementById('prodStock').value = p.stock;
  document.getElementById('prodColors').value = (p.colors || []).join(', ');
  document.getElementById('prodImageUrl').value = p.image_url || '';
  document.getElementById('prodIsNew').checked = Boolean(p.is_new);
  document.getElementById('prodIsActive').checked = Boolean(p.is_active);

  if (p.image_url) {
    document.getElementById('uploadPreviewImg').src = p.image_url;
    document.getElementById('uploadPreviewWrap').style.display = 'flex';
  } else {
    document.getElementById('uploadPreviewWrap').style.display = 'none';
  }

  adminState.selectedIcon = p.icon || 'sparkles';
  renderIconPicker();
  updateModalSypHint();
  document.getElementById('productModal').classList.add('open');
};

window.closeProductModal = function() {
  document.getElementById('productModal').classList.remove('open');
};

window.uploadProductPhoto = async function(input) {
  if (!input.files || !input.files[0]) return;
  const fd = new FormData();
  fd.append('image', input.files[0]);
  try {
    const data = await apiAdmin('/api/admin/upload', {
      method: 'POST',
      body: fd
    });
    document.getElementById('prodImageUrl').value = data.image_url;
    document.getElementById('uploadPreviewImg').src = data.image_url;
    document.getElementById('uploadPreviewWrap').style.display = 'flex';
    showAdminToast('📸 تم رفع الصورة بنجاح');
  } catch (err) {
    alert(err.message);
  }
};

window.clearProductImage = function() {
  document.getElementById('prodImageUrl').value = '';
  document.getElementById('prodImageFile').value = '';
  document.getElementById('uploadPreviewWrap').style.display = 'none';
};

window.submitProductForm = async function(e) {
  e.preventDefault();
  const editId = document.getElementById('prodEditId').value;
  const colorsRaw = document.getElementById('prodColors').value;
  const colors = colorsRaw.split(/[،,]/).map(s => s.trim()).filter(Boolean);

  const payload = {
    name: document.getElementById('prodName').value.trim(),
    category: document.getElementById('prodCategory').value.trim(),
    description: document.getElementById('prodDesc').value.trim(),
    price_usd: Number(document.getElementById('prodPriceUsd').value),
    old_price_usd: document.getElementById('prodOldPriceUsd').value ? Number(document.getElementById('prodOldPriceUsd').value) : null,
    stock: Number(document.getElementById('prodStock').value),
    colors: colors.length ? colors : ['أسود'],
    image_url: document.getElementById('prodImageUrl').value.trim(),
    icon: adminState.selectedIcon,
    is_new: document.getElementById('prodIsNew').checked,
    is_active: document.getElementById('prodIsActive').checked
  };

  if (editId) {
    await apiAdmin(`/api/admin/products/${editId}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    showAdminToast('✅ تم تحديث بيانات الصنف');
  } else {
    await apiAdmin('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    showAdminToast('🔥 تم نشر الصنف الجديد في المتجر!', payload.is_new ? 'يظهر الآن في قسم «وصل حديثاً للمحل» لدى جميع الزبائن' : '');
  }

  closeProductModal();
  loadAdminProducts();
  loadAdminStats();
};

// ==========================================
// Orders Management
// ==========================================
let adminOrderSearchTimer = null;
window.scheduleAdminOrdersSearch = function() {
  window.clearTimeout(adminOrderSearchTimer);
  adminState.orderPage = 1;
  adminOrderSearchTimer = window.setTimeout(() => window.loadAdminOrders(false), 250);
};

window.changeAdminOrderPage = async function(delta) {
  const nextPage = adminState.orderPage + Number(delta || 0);
  if (nextPage < 1 || nextPage > adminState.orderTotalPages) return;
  adminState.orderPage = nextPage;
  await window.loadAdminOrders(false);
};

window.loadAdminOrders = async function(resetPage = true) {
  if (resetPage) adminState.orderPage = 1;

  const status = document.getElementById('adminOrderStatusFilter').value;
  const q = document.getElementById('adminOrderSearch').value.trim();
  const container = document.getElementById('adminOrdersContainer');
  const summary = document.getElementById('adminOrdersSummary');
  const pagination = document.getElementById('adminOrdersPagination');
  summary.textContent = 'جاري تحميل الطلبات…';

  const params = new URLSearchParams({
    status,
    q,
    page: String(adminState.orderPage),
    page_size: String(adminState.orderPageSize)
  });

  try {
    const data = await apiAdmin(`/api/admin/orders?${params.toString()}`);
    adminState.orders = data.orders || [];
    adminState.orderTotal = Number(data.total) || 0;
    adminState.orderPage = Number(data.page) || 1;
    adminState.orderTotalPages = Math.max(1, Number(data.total_pages) || 1);

    const firstOrder = adminState.orderTotal ? ((adminState.orderPage - 1) * Number(data.page_size || adminState.orderPageSize)) + 1 : 0;
    const lastOrder = Math.min(adminState.orderPage * Number(data.page_size || adminState.orderPageSize), adminState.orderTotal);
    summary.textContent = adminState.orderTotal
      ? `عرض الطلبات ${firstOrder}–${lastOrder} من إجمالي ${adminState.orderTotal} طلب — الأحدث أولاً`
      : 'لا توجد طلبات مطابقة للفلاتر الحالية.';

    if (adminState.orders.length === 0) {
      container.innerHTML = `<div style="text-align:center; color:var(--muted); padding:2rem;">لا توجد طلبات مطابقة</div>`;
      pagination.innerHTML = '';
      return;
    }

    container.innerHTML = adminState.orders.map(o => {
      const meta = ORDER_STATUS_META[o.status] || { label: o.status, color: '#fff' };
      const rawPhone = String(o.customer_phone || '');
      const cleanPhone = rawPhone.replace(/^0/, '963').replace(/\D/g, '');
      const waMsg = encodeURIComponent(`مرحباً ${o.customer_name || ''}، نتواصل معك من متجر حصري للتجارة بخصوص طلبك رقم ${o.order_code || ''}.`);
      const phone = cleanPhone
        ? `<a href="tel:${cleanPhone}" dir="ltr" style="color:#bfdbfe; text-decoration:underline;">${esc(rawPhone)}</a>`
        : esc(rawPhone || 'غير مسجل');
      const itemsStr = (Array.isArray(o.items) ? o.items : []).map(it => {
        const qty = Number(it.qty) || 0;
        const unitPrice = Number(it.price_usd) || 0;
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.35rem 0.8rem; border-bottom:1px solid var(--line); padding:0.55rem 0;">
            <div style="min-width:min(100%,220px); flex:1;">
              <strong>${esc(it.name || 'صنف')}</strong>
              <span style="color:var(--muted); font-size:0.82rem;">${it.color ? ` • اللون/الخيار: ${esc(it.color)}` : ''}</span>
            </div>
            <span>الكمية: <strong>${qty}</strong></span>
            <span>سعر الوحدة: <strong>$${unitPrice.toFixed(2)}</strong></span>
            <span>المجموع: <strong style="color:#4ade80;">$${(unitPrice * qty).toFixed(2)}</strong></span>
          </div>
        `;
      }).join('');
      const totalUsd = Number(o.total_usd) || 0;
      const rate = Number(o.syp_rate_snapshot) || 0;
      const rateUnitLabel = o.syp_rate_unit === 'SYP_OLD' ? 'ل.س قديمة' : 'ل.س جديدة';

      return `
        <article style="background:#141418; border:1px solid var(--line); border-radius:14px; padding:1rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.65rem; margin-bottom:0.85rem;">
            <div style="display:flex; align-items:center; flex-wrap:wrap; gap:0.55rem 0.75rem;">
              <strong class="font-display" style="font-size:1.1rem; color:var(--red-hover);">${esc(o.order_code || `#${o.id}`)}</strong>
              <span style="font-size:0.82rem; color:var(--muted);">وقت الطلب (UTC): ${esc(o.created_at || 'غير متوفر')}</span>
              <span style="font-size:0.8rem; font-weight:800; color:${meta.color};">● ${esc(meta.label)}</span>
            </div>
            <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
              <select aria-label="تغيير حالة الطلب" class="select-input" style="padding:0.38rem 0.65rem; font-size:0.82rem;" onchange="changeOrderStatus(${Number(o.id)}, this.value)">
                <option value="new" ${o.status === 'new' ? 'selected' : ''}>جديد</option>
                <option value="processing" ${o.status === 'processing' ? 'selected' : ''}>قيد التجهيز</option>
                <option value="shipped" ${o.status === 'shipped' ? 'selected' : ''}>تم الشحن</option>
                <option value="completed" ${o.status === 'completed' ? 'selected' : ''}>مكتمل</option>
                <option value="cancelled" ${o.status === 'cancelled' ? 'selected' : ''}>ملغي (إرجاع للمخزون)</option>
              </select>
              ${cleanPhone ? `<a href="https://wa.me/${cleanPhone}?text=${waMsg}" target="_blank" rel="noopener" class="btn btn-green btn-sm">💬 مراسلة الزبون</a>` : ''}
              <button type="button" class="btn btn-ghost btn-sm" style="color:#f87171; border-color:rgba(248,113,113,0.45);" onclick="deleteAdminOrder(${Number(o.id)})" aria-label="حذف الطلب نهائياً">🗑 حذف الطلب</button>
            </div>
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr)); gap:0.55rem; margin-bottom:0.9rem;">
            <div style="background:#101014; border:1px solid var(--line); border-radius:9px; padding:0.65rem;"><div style="font-size:0.74rem; color:var(--muted);">اسم الزبون</div><strong>${esc(o.customer_name || 'غير مسجل')}</strong></div>
            <div style="background:#101014; border:1px solid var(--line); border-radius:9px; padding:0.65rem;"><div style="font-size:0.74rem; color:var(--muted);">رقم الهاتف / واتساب</div><strong>${phone}</strong></div>
            <div style="background:#101014; border:1px solid var(--line); border-radius:9px; padding:0.65rem;"><div style="font-size:0.74rem; color:var(--muted);">المحافظة</div><strong>${esc(o.governorate || 'غير مسجلة')}</strong></div>
            <div style="background:#101014; border:1px solid var(--line); border-radius:9px; padding:0.65rem;"><div style="font-size:0.74rem; color:var(--muted);">العنوان التفصيلي / المنطقة</div><strong style="overflow-wrap:anywhere;">${esc(o.address || 'لم يذكر الزبون عنواناً تفصيلياً')}</strong></div>
            <div style="background:#101014; border:1px solid var(--line); border-radius:9px; padding:0.65rem;"><div style="font-size:0.74rem; color:var(--muted);">طريقة الدفع</div><strong>${esc(o.payment_method || 'غير مسجلة')}</strong></div>
            <div style="background:#101014; border:1px solid var(--line); border-radius:9px; padding:0.65rem;"><div style="font-size:0.74rem; color:var(--muted);">ملاحظات الزبون</div><strong style="overflow-wrap:anywhere;">${esc(o.notes || 'لا توجد ملاحظات')}</strong></div>
          </div>

          <div style="border:1px solid var(--line); border-radius:10px; padding:0.7rem; margin-bottom:0.8rem;">
            <strong style="font-size:0.9rem;">الأصناف المطلوبة (${(Array.isArray(o.items) ? o.items.length : 0)})</strong>
            ${itemsStr || `<div style="padding-top:0.45rem; color:var(--muted);">لا تتوفر تفاصيل أصناف لهذا الطلب.</div>`}
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.45rem; font-weight:900; font-size:0.95rem;">
            <span>الإجمالي: <span style="color:#4ade80;">$${totalUsd.toFixed(2)}</span></span>
            <span style="color:var(--muted); font-size:0.82rem; font-weight:600;">${Math.round(totalUsd * rate).toLocaleString('en-US')} ${rateUnitLabel} • العملة المختارة: ${esc(o.currency_used || 'USD')} • سعر الصرف وقت الطلب: ${rate.toLocaleString('en-US')} ${rateUnitLabel} / $1</span>
          </div>
        </article>
      `;
    }).join('');

    pagination.innerHTML = adminState.orderTotalPages > 1 ? `
      <button type="button" class="btn btn-ghost btn-sm" onclick="changeAdminOrderPage(-1)" ${adminState.orderPage <= 1 ? 'disabled' : ''}>→ الأحدث</button>
      <span style="font-size:0.84rem; color:var(--muted);">صفحة ${adminState.orderPage} من ${adminState.orderTotalPages}</span>
      <button type="button" class="btn btn-ghost btn-sm" onclick="changeAdminOrderPage(1)" ${adminState.orderPage >= adminState.orderTotalPages ? 'disabled' : ''}>← الأقدم</button>
    ` : '';
  } catch (err) {
    summary.textContent = '';
    pagination.innerHTML = '';
    container.innerHTML = `<div role="alert" style="text-align:center; color:#fca5a5; padding:2rem;">${esc(err.message || 'تعذر تحميل الطلبات')}</div>`;
  }
};

window.changeOrderStatus = async function(id, status) {
  await apiAdmin(`/api/admin/orders/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status })
  });
  showAdminToast('✅ تم تحديث حالة الطلب');
  loadAdminOrders();
  loadAdminStats();
};

window.deleteAdminOrder = async function(id) {
  const order = adminState.orders.find(item => Number(item.id) === Number(id));
  if (!order) {
    showAdminToast('تعذر العثور على الطلب', 'حدّثي قائمة الطلبات ثم حاولي مجدداً');
    return;
  }

  const orderCode = String(order.order_code || `#${order.id}`);
  const stockMessage = order.status === 'cancelled'
    ? 'الطلب ملغي مسبقاً، لذلك لن يتغير المخزون.'
    : 'سيُعاد مخزون أصنافه تلقائياً إذا كانت المنتجات ما تزال موجودة.';
  const confirmed = window.confirm(
    `هل تريدين حذف الطلب ${orderCode} نهائياً؟\n\nسيُحذف من سجل الإدارة وتتبع الطلبات ولا يمكن التراجع. ${stockMessage}`
  );
  if (!confirmed) return;

  try {
    await apiAdmin(`/api/admin/orders/${Number(order.id)}`, { method: 'DELETE' });
    showAdminToast('🗑 تم حذف الطلب نهائياً', orderCode);
    await Promise.all([window.loadAdminOrders(false), loadAdminStats()]);
  } catch (err) {
    showAdminToast('تعذر حذف الطلب', err.message || 'حاولي مجدداً');
  }
};

function connectAdminLiveStream() {
  if (!window.EventSource) return;
  if (adminEventSource) adminEventSource.close();
  adminEventSource = new EventSource('/api/stream');
  adminEventSource.addEventListener('new_order', (ev) => {
    try {
      const payload = JSON.parse(ev.data);
      if (!payload.has_new_order) return;
      // Public live events carry no customer details; fetch private data only from authenticated admin APIs.
      showAdminToast('🔔 وصل طلب جديد', 'تم تحديث سجل الطلبات');
      loadAdminStats();
      if (document.getElementById('tab-orders').style.display !== 'none') {
        loadAdminOrders();
      }
    } catch (_) {}
  });
  adminEventSource.addEventListener('exchange_rate_updated', (ev) => {
    try {
      const payload = JSON.parse(ev.data);
      showAdminToast('💱 تحدّث سعر الدولار الرسمي', `${formatOfficialRate(payload.syp_rate)} ل.س جديدة`);
    } catch (_) {}
    loadAdminStats();
  });
}

async function showDashboard() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('adminApp').style.display = 'block';
  try {
    await loadAdminStats();
    await loadAdminProducts();
    switchAdminTab('orders');
    connectAdminLiveStream();
  } catch (_) {
    logoutAdmin();
  }
}

(function initAdmin() {
  document.getElementById('loginLogo').innerHTML = `<img src="/uploads/logo.png" alt="شعار حصري للتجارة">`;
  document.getElementById('adminHeaderLogo').innerHTML = `<img src="/uploads/logo.png" alt="شعار حصري للتجارة">`;
  if (adminState.token) {
    showDashboard();
  } else {
    document.getElementById('loginScreen').style.display = 'flex';
  }
})();
