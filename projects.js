import { supabase } from './supabase.js';
import { requireAuth, renderShell } from './auth-guard.js';

const msgEl = document.getElementById('projMsg');
const listViewEl = document.getElementById('projectsListView');
const formViewEl = document.getElementById('projectFormView');
const formTitleEl = document.getElementById('projectFormTitle');
const formEl = document.getElementById('createProjectForm');

const openCreateBtn = document.getElementById('openCreateProjectBtn');
const backBtn = document.getElementById('backToProjectsBtn');
const cancelBtn = document.getElementById('cancelProjectFormBtn');
const saveBtn = document.getElementById('saveProjectBtn');

const codeInput = document.getElementById('projCode');
const titleInput = document.getElementById('projTitle');
const clientInput = document.getElementById('projClient');
const phoneInput = document.getElementById('projPhone');
const statusInput = document.getElementById('projStatus');
const notesInput = document.getElementById('projNotes');

const searchInput = document.getElementById('projSearch');
const tbodyEl = document.getElementById('projectsBody');
const detailsPanelEl = document.getElementById('projectDetailsPanel');

let currentUser = null;
let editingProjectId = null;
let allProjects = [];
let woCountByProject = {};
let woTotalByProject = {};
let paidByProject = {};
let matCostByProject = {};

function showMessage(text, type = 'info') {
  if (!msgEl) return;
  msgEl.textContent = text;
  msgEl.className = `alert-box alert-${type}`;
  msgEl.style.display = 'block';
}

function hideMessage() {
  if (!msgEl) return;
  msgEl.style.display = 'none';
  msgEl.textContent = '';
}

function formatMoney(val) {
  const num = Number(val || 0);
  return num.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function escapeHtml(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderStatusBadge(status) {
  const map = {
    active: 'نشط',
    completed: 'مكتمل',
    archived: 'مؤرشف'
  };
  return `<span class="badge badge-${escapeHtml(status || 'active')}">${map[status] || escapeHtml(status || 'نشط')}</span>`;
}

async function openCreateView() {
  hideMessage();
  editingProjectId = null;
  formTitleEl.textContent = 'إنشاء مشروع جديد';
  saveBtn.textContent = 'حفظ المشروع';
  formEl.reset();
  statusInput.value = 'active';
  codeInput.value = 'جاري توليد الكود...';

  listViewEl.style.display = 'none';
  formViewEl.style.display = 'block';
  if (detailsPanelEl) detailsPanelEl.style.display = 'none';

  const { data, error } = await supabase.rpc('next_project_code');
  if (error || !data) {
    codeInput.value = '';
    showMessage('تعذر توليد كود المشروع تلقائياً من قاعدة البيانات: ' + (error?.message || ''), 'error');
    return;
  }
  codeInput.value = data;
}

function openEditView(project) {
  hideMessage();
  editingProjectId = project.id;
  formTitleEl.textContent = `تعديل مشروع (${project.code})`;
  saveBtn.textContent = 'تحديث المشروع';

  codeInput.value = project.code || '';
  titleInput.value = project.title || '';
  clientInput.value = project.client_name || '';
  phoneInput.value = project.client_phone || '';
  statusInput.value = project.status || 'active';
  notesInput.value = project.notes || '';

  listViewEl.style.display = 'none';
  formViewEl.style.display = 'block';
  if (detailsPanelEl) detailsPanelEl.style.display = 'none';
}

function closeFormView() {
  editingProjectId = null;
  formEl.reset();
  formViewEl.style.display = 'none';
  listViewEl.style.display = 'block';
}

async function loadAggregates() {
  woCountByProject = {};
  woTotalByProject = {};
  paidByProject = {};
  matCostByProject = {};

  const [woRes, payRes, invRes] = await Promise.all([
    supabase.from('work_orders').select('id, project_id, total_price'),
    supabase.from('project_payments').select('project_id, amount, payment_type'),
    supabase.from('inventory_movements').select('project_id, total_cost, movement_type')
  ]);

  if (!woRes.error && Array.isArray(woRes.data)) {
    for (const row of woRes.data) {
      if (!row.project_id) continue;
      woCountByProject[row.project_id] = (woCountByProject[row.project_id] || 0) + 1;
      woTotalByProject[row.project_id] = (woTotalByProject[row.project_id] || 0) + Number(row.total_price || 0);
    }
  }

  if (!payRes.error && Array.isArray(payRes.data)) {
    for (const row of payRes.data) {
      if (!row.project_id) continue;
      if (row.payment_type === 'paid' || !row.payment_type) {
        paidByProject[row.project_id] = (paidByProject[row.project_id] || 0) + Number(row.amount || 0);
      }
    }
  }

  if (!invRes.error && Array.isArray(invRes.data)) {
    for (const row of invRes.data) {
      if (!row.project_id) continue;
      if (row.movement_type === 'out') {
        matCostByProject[row.project_id] = (matCostByProject[row.project_id] || 0) + Number(row.total_cost || 0);
      }
    }
  }
}

async function loadProjects() {
  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    showMessage('خطأ في تحميل المشاريع: ' + error.message, 'error');
    return;
  }

  allProjects = data || [];
  await loadAggregates();
  renderProjectsTable();
}

function renderProjectsTable() {
  const q = (searchInput?.value || '').trim().toLowerCase();
  const filtered = allProjects.filter((p) => {
    if (!q) return true;
    return (
      String(p.code || '').toLowerCase().includes(q) ||
      String(p.title || '').toLowerCase().includes(q) ||
      String(p.client_name || '').toLowerCase().includes(q) ||
      String(p.client_phone || '').toLowerCase().includes(q)
    );
  });

  if (!filtered.length) {
    tbodyEl.innerHTML = `
      <tr>
        <td colspan="9" style="text-align:center; padding:20px;">لا توجد مشاريع مطابقة حالياً</td>
      </tr>`;
    return;
  }

  tbodyEl.innerHTML = filtered
    .map((p) => {
      const woCount = woCountByProject[p.id] || 0;
      const totalWo = woTotalByProject[p.id] || 0;
      const paid = paidByProject[p.id] || 0;
      const remaining = totalWo - paid;
      const matCost = matCostByProject[p.id] || 0;

      return `
        <tr data-id="${p.id}">
          <td class="ltr-code"><strong>${escapeHtml(p.code)}</strong></td>
          <td>
            <div><strong>${escapeHtml(p.title)}</strong></div>
            <div class="text-muted">${escapeHtml(p.client_name)}${p.client_phone ? ` — <span class="ltr-code">${escapeHtml(p.client_phone)}</span>` : ''}</div>
          </td>
          <td>${woCount}</td>
          <td>${formatMoney(totalWo)}</td>
          <td>${formatMoney(paid)}</td>
          <td>${formatMoney(remaining)}</td>
          <td>${formatMoney(matCost)}</td>
          <td>${renderStatusBadge(p.status)}</td>
          <td style="white-space:nowrap; display:flex; gap:6px;">
            <button type="button" class="btn btn-sm edit-project-btn" data-id="${p.id}">تعديل</button>
            <button type="button" class="btn btn-sm btn-danger delete-project-btn" data-id="${p.id}">حذف</button>
          </td>
        </tr>`;
    })
    .join('');
}

async function handleSaveProject(e) {
  e.preventDefault();
  hideMessage();

  const title = titleInput.value.trim();
  const clientName = clientInput.value.trim();
  const clientPhone = phoneInput.value.trim() || null;
  const status = statusInput.value || 'active';
  const notes = notesInput.value.trim() || null;

  if (!title || !clientName) {
    showMessage('يرجى إدخال اسم المشروع واسم العميل.', 'error');
    return;
  }

  saveBtn.disabled = true;

  try {
    if (editingProjectId) {
      const { error } = await supabase
        .from('projects')
        .update({
          title,
          client_name: clientName,
          client_phone: clientPhone,
          status,
          notes
        })
        .eq('id', editingProjectId);

      if (error) throw error;
      showMessage('تم تحديث بيانات المشروع بنجاح.', 'success');
    } else {
      let code = codeInput.value.trim();
      if (!code || code === 'جاري توليد الكود...') {
        const { data: rpcCode, error: rpcErr } = await supabase.rpc('next_project_code');
        if (rpcErr || !rpcCode) {
          throw new Error('تعذر الحصول على كود المشروع التلقائي.');
        }
        code = rpcCode;
      }

      const { error } = await supabase
        .from('projects')
        .insert({
          code,
          title,
          client_name: clientName,
          client_phone: clientPhone,
          status,
          notes,
          created_by: currentUser?.id || null
        });

      if (error) throw error;
      showMessage(`تم إنشاء المشروع بنجاح بكود (${code}).`, 'success');
    }

    closeFormView();
    await loadProjects();
  } catch (err) {
    showMessage('حدث خطأ أثناء حفظ المشروع: ' + (err.message || err), 'error');
  } finally {
    saveBtn.disabled = false;
  }
}

async function handleDeleteProject(projectId) {
  hideMessage();
  const project = allProjects.find((p) => p.id === projectId);
  if (!project) return;

  const linkedCount = woCountByProject[projectId] || 0;
  if (linkedCount > 0) {
    showMessage(
      `لا يمكن حذف المشروع (${project.code}) لوجود ${linkedCount} أمر شغل مرتبط به. يجب حذف أو نقل أوامر الشغل أولاً.`,
      'error'
    );
    return;
  }

  const ok = window.confirm(`هل أنت متأكد من حذف المشروع (${project.code} — ${project.title})؟ سيتم إلغاء كوده نهائياً ولن يُعاد استخدامه.`);
  if (!ok) return;

  try {
    const { error } = await supabase
      .from('projects')
      .delete()
      .eq('id', projectId);

    if (error) {
      if (error.code === '23503') {
        showMessage('لا يمكن حذف المشروع لوجود أوامر شغل مرتبطة به في قاعدة البيانات.', 'error');
        return;
      }
      throw error;
    }

    showMessage(`تم حذف المشروع (${project.code}) وإلغاء كوده نهائياً.`, 'success');
    await loadProjects();
  } catch (err) {
    showMessage('تعذر حذف المشروع: ' + (err.message || err), 'error');
  }
}

tbodyEl.addEventListener('click', (e) => {
  const editBtn = e.target.closest('.edit-project-btn');
  if (editBtn) {
    const proj = allProjects.find((p) => p.id === editBtn.dataset.id);
    if (proj) openEditView(proj);
    return;
  }

  const delBtn = e.target.closest('.delete-project-btn');
  if (delBtn) {
    handleDeleteProject(delBtn.dataset.id);
  }
});

openCreateBtn?.addEventListener('click', openCreateView);
backBtn?.addEventListener('click', closeFormView);
cancelBtn?.addEventListener('click', closeFormView);
formEl?.addEventListener('submit', handleSaveProject);
searchInput?.addEventListener('input', renderProjectsTable);

(async function init() {
  const auth = await requireAuth?.();
  currentUser = auth?.user || auth?.profile || null;
  await renderShell?.('projects');
  await loadProjects();
})();
