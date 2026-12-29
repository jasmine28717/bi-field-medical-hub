/**
 * FieldMed Hub — Static GitHub Pages PWA Client
 * Zero confidential data is bundled here. All clinical/KOL data is fetched
 * directly from the user's PIN-protected Google Apps Script Web App URL.
 */

const LS_CFG_KEY = 'fieldmed_cfg_v2';
const LS_CACHE_KEY = 'fieldmed_cache_v2';
const LS_QUEUE_KEY = 'fieldmed_offline_queue_v2';

let HUB = {
  rawCapture: [],
  insights: [],
  kols: [],
  obj1Hospitals: [],
  obj2Reports: [],
  connectDots: [],
  tags: [],
  sheetUrl: ''
};

let obj1Filter = 'ALL';
let obj2Filter = 'ALL';
let insFilter = 'ALL';
let kolFilter = 'MSL2';
let pendingPhotos = []; // [{ dataUrl, base64, mimeType }]

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('capDate').value = new Date().toISOString().slice(0, 10);
  setupPills('typePills', onTypeChange);
  setupPills('prodPills');

  // Bind navigation buttons (desktop rail + mobile bottom nav)
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('openSettingsBtnDesktop').addEventListener('click', openSettings);
  document.getElementById('openSettingsBtnMobile').addEventListener('click', openSettings);
  document.getElementById('syncBtnDesktop').addEventListener('click', () => loadData(true));
  document.getElementById('syncBtnMobile').addEventListener('click', () => loadData(true));

  // Restore local cached data immediately for instant mobile startup
  const cached = loadJson(LS_CACHE_KEY, null);
  if (cached) {
    HUB = cached;
    populateDatalists();
    renderAll();
  }
  updateQueueBanner();

  const cfg = getConfig();
  if (!cfg.apiUrl || !cfg.pin) {
    document.getElementById('setupBanner').classList.remove('hidden');
    setSyncStatus('尚未連線設定');
  } else {
    loadData(false);
  }
});

function getConfig() {
  return loadJson(LS_CFG_KEY, { apiUrl: '', pin: '' });
}

function saveConfig(cfg) {
  localStorage.setItem(LS_CFG_KEY, JSON.stringify(cfg));
}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function setSyncStatus(msg) {
  document.getElementById('railSyncStatus').textContent = msg;
  document.getElementById('mobileSyncStatus').textContent = msg;
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => { t.style.display = 'none'; }, 2800);
}

// --- API Layer (CORS-safe GET & text/plain POST for Google Apps Script) ---
async function apiGet(action) {
  const cfg = getConfig();
  if (!cfg.apiUrl || !cfg.pin) throw new Error('請先設定 Apps Script 網址與存取密碼');
  const sep = cfg.apiUrl.includes('?') ? '&' : '?';
  const url = `${cfg.apiUrl}${sep}action=${encodeURIComponent(action)}&pin=${encodeURIComponent(cfg.pin)}&_ts=${Date.now()}`;
  const resp = await fetch(url, { method: 'GET', redirect: 'follow' });
  const json = await resp.json();
  if (!json.ok) throw new Error(json.error || '連線錯誤');
  return json;
}

async function apiPost(action, payload) {
  const cfg = getConfig();
  if (!cfg.apiUrl || !cfg.pin) throw new Error('請先設定 Apps Script 網址與存取密碼');
  const resp = await fetch(cfg.apiUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ pin: cfg.pin, action, payload })
  });
  const json = await resp.json();
  if (!json.ok) throw new Error(json.error || '寫入失敗');
  return json;
}

async function loadData(showToastMsg) {
  const cfg = getConfig();
  if (!cfg.apiUrl || !cfg.pin) {
    document.getElementById('setupBanner').classList.remove('hidden');
    return;
  }
  setSyncStatus('同步中...');
  try {
    const res = await apiGet('getHubData');
    HUB = res.data;
    localStorage.setItem(LS_CACHE_KEY, JSON.stringify(HUB));
    document.getElementById('setupBanner').classList.add('hidden');
    if (HUB.sheetUrl) {
      const link = document.getElementById('sheetLinkDesktop');
      link.href = HUB.sheetUrl;
      link.classList.remove('hidden');
    }
    populateDatalists();
    renderAll();
    setSyncStatus('已同步 ' + (HUB.lastLoaded || '').slice(5));
    if (showToastMsg) toast('✅ 雲端資料已同步');
  } catch (err) {
    setSyncStatus('離線或連線異常');
    if (showToastMsg) toast('⚠️ ' + err.message);
  }
}

// --- Settings Modal ---
function openSettings() {
  const cfg = getConfig();
  document.getElementById('setApiUrl').value = cfg.apiUrl || '';
  document.getElementById('setPin').value = cfg.pin || '';
  document.getElementById('settingsModal').classList.add('open');
}

function closeSettings() {
  document.getElementById('settingsModal').classList.remove('open');
}

async function testAndSaveSettings() {
  const apiUrl = document.getElementById('setApiUrl').value.trim();
  const pin = document.getElementById('setPin').value.trim();
  if (!apiUrl || !pin) {
    toast('請填寫 Apps Script 網址與密碼');
    return;
  }
  saveConfig({ apiUrl, pin });
  toast('測試連線中...');
  try {
    await apiGet('ping');
    closeSettings();
    toast('✅ 連線成功！正在載入資料...');
    await loadData(false);
  } catch (err) {
    toast('❌ 連線失敗：' + err.message);
  }
}

function clearSettings() {
  if (!confirm('確定要清除此裝置上的連線設定與快取資料？（不會刪除你 Google Sheet 上的資料）')) return;
  localStorage.removeItem(LS_CFG_KEY);
  localStorage.removeItem(LS_CACHE_KEY);
  localStorage.removeItem(LS_QUEUE_KEY);
  location.reload();
}

// --- Navigation & Form Controls ---
function switchTab(name) {
  document.querySelectorAll('.tab-view').forEach(v => v.classList.remove('active'));
  document.getElementById('tab-' + name).classList.add('active');
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  window.scrollTo(0, 0);
}

function setupPills(containerId, cb) {
  document.querySelectorAll('#' + containerId + ' .pill').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#' + containerId + ' .pill').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      if (cb) cb(btn.dataset.val);
    });
  });
}

function getSelectedPill(containerId) {
  const el = document.querySelector('#' + containerId + ' .pill.selected');
  return el ? el.dataset.val : '';
}

function onTypeChange(val) {
  const eventWrap = document.getElementById('eventFieldWrap');
  const hcpLabel = document.getElementById('hcpLabel');
  const eventLabel = document.getElementById('eventLabel');
  if (val === 'KOL Visit') {
    eventWrap.classList.add('hidden');
    document.getElementById('capHospital').value = '';
    hcpLabel.textContent = '醫師姓名';
  } else if (val === 'Congress') {
    eventWrap.classList.remove('hidden');
    hcpLabel.textContent = '講者姓名（選填）';
    eventLabel.textContent = '醫學會名稱 / 場次';
  } else {
    eventWrap.classList.remove('hidden');
    hcpLabel.textContent = '主要參與醫師（選填）';
    eventLabel.textContent = '會議 / 活動名稱';
  }
}

function appendTag(tag) {
  const ta = document.getElementById('capNote');
  ta.value = (ta.value ? ta.value + ' ' : '') + tag + ' ';
  ta.focus();
}

async function promptNewTag() {
  const name = prompt('輸入新的關鍵標籤（例如：腦轉移CNS、健保給付）：');
  if (!name || !name.trim()) return;
  try {
    const res = await apiPost('addCustomTag', { tagName: name.trim(), category: 'Field Emerging' });
    appendTag(res.tag);
    toast('✅ 已新增標籤 ' + res.tag);
    loadData(false);
  } catch (err) {
    appendTag(name.trim().startsWith('#') ? name.trim() : '#' + name.trim());
    toast('已暫時插入標籤（離線模式）');
  }
}

// --- Photo Capture & Client Compression ---
function handleFiles(fileList) {
  if (!fileList || fileList.length === 0) return;
  const remaining = Math.max(0, 6 - pendingPhotos.length);
  if (remaining === 0) { toast('單筆最多上傳 6 張照片'); return; }
  Array.from(fileList).slice(0, remaining).forEach(compressImage);
  document.getElementById('camInput').value = '';
  document.getElementById('albumInput').value = '';
}

function compressImage(file) {
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      const MAX_W = 1600;
      let w = img.width, h = img.height;
      if (w > MAX_W) { h = Math.round(h * (MAX_W / w)); w = MAX_W; }
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      pendingPhotos.push({ dataUrl, base64: dataUrl.split(',')[1], mimeType: 'image/jpeg' });
      renderThumbs();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function removePhoto(idx) {
  pendingPhotos.splice(idx, 1);
  renderThumbs();
}

function renderThumbs() {
  document.getElementById('thumbGrid').innerHTML = pendingPhotos.map((p, idx) => `
    <div class="thumb-wrap">
      <img src="${p.dataUrl}" alt="slide ${idx + 1}" />
      <button type="button" class="thumb-del" onclick="removePhoto(${idx})">×</button>
    </div>
  `).join('');
}

// --- Submit with Automatic Offline Queue Fallback ---
async function submitCapture() {
  const note = document.getElementById('capNote').value.trim();
  if (!note && pendingPhotos.length === 0) {
    toast('請先輸入文字內容或拍至少一張照片');
    return;
  }
  const recType = getSelectedPill('typePills');
  const entry = {
    date: document.getElementById('capDate').value,
    recordType: recType,
    productPriority: getSelectedPill('prodPills'),
    hcpName: document.getElementById('capHcp').value.trim(),
    hospital: recType === 'KOL Visit' ? '' : document.getElementById('capHospital').value.trim(),
    rawNote: note || '(附照片紀錄，待 AI 判讀 Slide / 內容)',
    photos: pendingPhotos.map(p => ({ base64: p.base64, mimeType: p.mimeType }))
  };

  const btn = document.getElementById('saveBtn');
  btn.disabled = true;
  btn.textContent = pendingPhotos.length > 0 ? `上傳 ${pendingPhotos.length} 張照片並存檔中...` : '儲存中...';

  try {
    const res = await apiPost('addRawCapture', entry);
    document.getElementById('capNote').value = '';
    pendingPhotos = [];
    renderThumbs();
    toast(`✅ 已存檔 ${res.logId}${res.photoCount ? `（含 ${res.photoCount} 張照片）` : ''}`);
    await loadData(false);
  } catch (err) {
    // Save to offline queue so nothing is ever lost in hospital basements!
    const q = loadJson(LS_QUEUE_KEY, []);
    q.push(entry);
    try {
      localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(q));
      document.getElementById('capNote').value = '';
      pendingPhotos = [];
      renderThumbs();
      updateQueueBanner();
      toast('📶 網路不穩，已安全暫存於手機！有訊號後點「一鍵補傳」');
    } catch (quotaErr) {
      toast('⚠️ 離線暫存空間不足（照片過大），請連上網路後重試');
    }
  } finally {
    btn.disabled = false;
    btn.textContent = '儲存紀錄與照片到雲端 Hub';
  }
}

function updateQueueBanner() {
  const q = loadJson(LS_QUEUE_KEY, []);
  const banner = document.getElementById('offlineQueueBanner');
  const railBadge = document.getElementById('railQueueBadge');
  document.getElementById('offlineQueueCount').textContent = q.length;
  if (q.length > 0) {
    banner.classList.remove('hidden');
    railBadge.textContent = q.length;
    railBadge.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
    railBadge.classList.add('hidden');
  }
}

async function flushOfflineQueue() {
  const q = loadJson(LS_QUEUE_KEY, []);
  if (q.length === 0) return;
  const btn = document.getElementById('flushQueueBtn');
  btn.disabled = true;
  btn.textContent = '補傳中...';
  const remaining = [];
  let okCount = 0;
  for (const item of q) {
    try {
      await apiPost('addRawCapture', item);
      okCount++;
    } catch (e) {
      remaining.push(item);
    }
  }
  localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(remaining));
  updateQueueBanner();
  btn.disabled = false;
  btn.textContent = '一鍵補傳';
  toast(remaining.length === 0 ? `✅ 已補傳 ${okCount} 筆離線紀錄！` : `已補傳 ${okCount} 筆，尚有 ${remaining.length} 筆待傳`);
  if (okCount > 0) loadData(false);
}

// --- Renderers ---
function populateDatalists() {
  const hcps = [...new Set((HUB.kols || []).map(k => k.HCP_Name).filter(Boolean))];
  document.getElementById('hcpList').innerHTML = hcps.map(n => `<option value="${esc(n)}">`).join('');
}

function renderAll() {
  renderTags();
  renderRecentLogs();
  renderDashboard();
  renderDots();
  renderInsights();
  renderKols();
}

function renderTags() {
  const tags = HUB.tags || [];
  document.getElementById('dynamicTagRow').innerHTML = tags.map(t => `
    <button type="button" class="tag-chip" onclick="appendTag('${esc(t.Tag_Name)}')">
      ${esc(t.Tag_Name)} <span class="cnt">${esc(t.Mentions || 0)}</span>
    </button>
  `).join('') + `<button type="button" class="tag-chip add-btn" onclick="promptNewTag()">+ 新增標籤</button>`;
}

function renderRecentLogs() {
  const pending = (HUB.rawCapture || []).filter(r => r.Process_Status === 'Pending').length;
  document.getElementById('pendingCount').textContent = pending;
  const list = [...(HUB.rawCapture || [])].reverse().slice(0, 8);
  document.getElementById('recentLogs').innerHTML = list.map(r => {
    const links = (r.Photo_Links || '').split(/\n+/).map(s => s.trim()).filter(Boolean);
    const photoHtml = links.length ? `
      <div class="photo-links-row">
        ${links.map((u, i) => `<a class="photo-link-pill" href="${esc(u)}" target="_blank" rel="noopener">📷 照片 ${i + 1} ↗</a>`).join('')}
      </div>` : '';
    return `
      <div class="item-card">
        <div class="item-head">
          <div class="item-title">${esc(r.HCP_Name || '未填醫師')}${r.Hospital ? ' · ' + esc(r.Hospital) : ''}</div>
          <span class="badge ${r.Process_Status === 'Pending' ? 'b-amber' : 'b-green'}">${esc(r.Process_Status)}</span>
        </div>
        <div class="meta">${esc(r.Date)} | ${esc(r.Record_Type)} | ${esc(r.Product_Priority)}</div>
        <div class="body-block">${esc(r.Raw_Note_ZH)}</div>
        ${photoHtml}
      </div>`;
  }).join('') || '<p class="muted-sm">尚無紀錄</p>';
}

function renderDashboard() {
  const hosps = HUB.obj1Hospitals || [];
  const totalHosp = hosps.length || 1;
  const mapped = hosps.filter(h => h.Audit_Status === 'Mapped').length;
  const inProg = hosps.filter(h => h.Audit_Status === 'In Progress').length;
  const obj1Pct = Math.round(((mapped + 0.5 * inProg) / totalHosp) * 100);

  const reps = HUB.obj2Reports || [];
  const totalRep = reps.length || 1;
  const zongYes = reps.filter(r => r.Lists_Zongertinib_HER2m === 'Yes').length;
  const repAudited = reps.filter(r => r.Audit_Status === 'Audited' || r.Audit_Status === 'In Progress').length;
  const obj2Pct = Math.round((repAudited / totalRep) * 100);

  const crmReady = (HUB.insights || []).filter(i => i.Triage_Decision === 'Submit to CRM').length;
  const crmDone = (HUB.insights || []).filter(i => i.CRM_Submitted === 'Yes').length;
  const openDots = (HUB.connectDots || []).filter(d => d.Status !== 'Done').length;

  const insBadge = document.getElementById('railPendingInsBadge');
  const unsubmitted = Math.max(0, crmReady - crmDone);
  if (unsubmitted > 0) {
    insBadge.textContent = unsubmitted;
    insBadge.classList.remove('hidden');
  } else {
    insBadge.classList.add('hidden');
  }

  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi">
      <div class="label">Obj 1：MSL2 醫院檢測盤點</div>
      <div class="val">${mapped + inProg}/${hosps.length}</div>
      <div class="sub">完成 ${mapped} · 進行中 ${inProg} (${obj1Pct}%)</div>
      <div class="progress-bar"><div class="progress-fill" style="width:${obj1Pct}%"></div></div>
    </div>
    <div class="kpi">
      <div class="label">Obj 2：NGS 報告清查進度</div>
      <div class="val">${repAudited}/${reps.length}</div>
      <div class="sub">已列 Zongertinib：${zongYes} 家 (${obj2Pct}%)</div>
      <div class="progress-bar"><div class="progress-fill" style="width:${obj2Pct}%"></div></div>
    </div>
    <div class="kpi">
      <div class="label">英文 CRM Insight 作業</div>
      <div class="val">${crmDone}/${crmReady}</div>
      <div class="sub">已繳交 / 已產出 CRM 作業</div>
    </div>
    <div class="kpi">
      <div class="label">Connect-the-Dots MA 行動</div>
      <div class="val">${openDots}</div>
      <div class="sub">高優先 MSL2 策略主線</div>
    </div>
  `;

  const filtered1 = hosps.filter(h => obj1Filter === 'ALL' || h.Audit_Status === obj1Filter || h.Region === obj1Filter);
  document.getElementById('obj1List').innerHTML = filtered1.map(h => `
    <div class="item-card">
      <div class="item-head">
        <div class="item-title">${esc(h.Hospital_Name)} <span style="color:var(--gray);font-weight:500;">(${esc(h.Abbr)})</span></div>
        <div style="display:flex;gap:6px;align-items:center;">
          <span class="badge ${statusClass(h.Audit_Status)}">${esc(h.Audit_Status)}</span>
          <button class="btn-sm" onclick='openObj1Modal(${JSON.stringify(h).replace(/'/g, "&#39;")})'>編輯</button>
        </div>
      </div>
      <div class="meta">區域：${esc(h.Region)} | Amoy：<b>${esc(h.Amoy_Status)}</b> | HER2 IHC：<b>${esc(h.HER2_IHC_Placement)}</b> | KOL：${esc(h.Key_HCPs)}</div>
      <div class="body-block"><b>多基因現況：</b>${esc(h.MultiGene_NGS_Workflow)}
<b>痛點：</b>${esc(h.Key_Barrier)}
<b>優化策略：</b>${esc(h.Improvement_Strategy)}</div>
    </div>
  `).join('') || '<p class="muted-sm">無符合資料</p>';

  const filtered2 = reps.filter(r => {
    if (obj2Filter === 'ALL') return true;
    if (obj2Filter === 'No') return r.Lists_Zongertinib_HER2m === 'No' || r.Lists_Zongertinib_HER2m === 'Partial';
    return r.Lists_Zongertinib_HER2m === obj2Filter;
  });
  document.getElementById('obj2List').innerHTML = filtered2.map(r => `
    <div class="item-card">
      <div class="item-head">
        <div class="item-title">${esc(r.Platform_Vendor)}</div>
        <div style="display:flex;gap:6px;align-items:center;">
          <span class="badge ${zongClass(r.Lists_Zongertinib_HER2m)}">Zongertinib: ${esc(r.Lists_Zongertinib_HER2m)}</span>
          <button class="btn-sm" onclick='openObj2Modal(${JSON.stringify(r).replace(/'/g, "&#39;")})'>編輯</button>
        </div>
      </div>
      <div class="meta">${esc(r.Platform_Type)} | 區分 TKD/Non-TKD：<b>${esc(r.Labels_TKD_vs_NonTKD)}</b> | 已收樣本：<b>${esc(r.Sample_Report_Collected)}</b></div>
      <div class="body-block"><b>使用醫院：</b>${esc(r.Used_At_Hospitals)}
<b>目前列出藥物：</b>${esc(r.Currently_Listed_HER2_Drugs)}
<b>報告格式備註：</b>${esc(r.Report_Format_Notes)}
<b>下一步行動：</b>${esc(r.Next_Action_Owner)}</div>
    </div>
  `).join('') || '<p class="muted-sm">無符合資料</p>';
}

function renderDots() {
  document.getElementById('dotsList').innerHTML = (HUB.connectDots || []).map(d => `
    <div class="item-card" style="border-left:4px solid var(--teal);">
      <div class="item-head">
        <div class="item-title">${esc(d.Theme_ID)} · ${esc(d.Cross_KOL_Theme)}</div>
        <span class="badge ${d.Priority === 'High' ? 'b-red' : 'b-blue'}">${esc(d.Priority)} | ${esc(d.Status)}</span>
      </div>
      <div class="body-block"><b>🔗 串聯線索：</b>${esc(d.Connected_HCPs_Signals)}

<b>💡 策略意義：</b>${esc(d.Strategic_Meaning)}

<b>🎯 下一步行動 (Next Best Action)：</b>${esc(d.Next_Best_Action)}

<b>🏢 內部找誰談：</b>${esc(d.Who_To_Talk_To_Internal)}
<b>👨‍⚕️ 外部找誰談 (MSL2)：</b>${esc(d.Who_To_Talk_To_External)}

<b>🚀 MA 級提案亮點：</b>${esc(d.MA_Proposal_Angle)}</div>
    </div>
  `).join('') || '<p class="muted-sm">連線後自動載入串聯分析</p>';
}

function renderInsights() {
  const list = (HUB.insights || []).filter(i => {
    if (insFilter === 'UNSUBMITTED') return i.CRM_Submitted !== 'Yes';
    if (insFilter === 'SUBMITTED') return i.CRM_Submitted === 'Yes';
    return true;
  });
  document.getElementById('insightsList').innerHTML = list.map(i => `
    <div class="item-card">
      <div class="item-head">
        <div class="item-title">${esc(i.Insight_ID)} · ${esc(i.HCP_Name)} (${esc(i.Hospital)})</div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <span class="badge ${i.CRM_Submitted === 'Yes' ? 'b-green' : 'b-amber'}">${i.CRM_Submitted === 'Yes' ? '已交 CRM' : '未交 CRM'}</span>
          <button class="btn-sm primary" onclick="copyInsight('${esc(i.Insight_ID)}')">複製英文</button>
          <button class="btn-sm" onclick="toggleSubmitted('${esc(i.Insight_ID)}', ${i.CRM_Submitted !== 'Yes'})">${i.CRM_Submitted === 'Yes' ? '取消已交' : '標記已交'}</button>
        </div>
      </div>
      <div class="meta">${esc(i.Date)} | ${esc(i.Product_Priority)} | ${esc(i.Topic_Tag)}</div>
      <div class="body-block"><b>Key Insight:</b>\n${esc(i.Key_Insight_EN)}\n\n<b>Implication &amp; Action:</b>\n${esc(i.Implication_Action_EN)}</div>
    </div>
  `).join('') || '<p class="muted-sm">無符合資料</p>';
}

function renderKols() {
  const q = (document.getElementById('kolSearch').value || '').toLowerCase();
  const list = (HUB.kols || []).filter(k => {
    const owner = k.MSL_Owner || '';
    const tags = k.Strategic_Tags || '';
    if (kolFilter === 'MSL2' && !owner.startsWith('MSL2')) return false;
    if (kolFilter === 'MSL1' && !owner.startsWith('MSL1')) return false;
    if (kolFilter === 'NHI' && (!owner.startsWith('MSL2') || !tags.includes('健保委員'))) return false;
    if (kolFilter === 'HER2REG' && (!owner.startsWith('MSL2') || !tags.includes('HER2 Registry'))) return false;
    if (kolFilter === 'OOS' && (!owner.startsWith('MSL2') || (!tags.includes('OOS') && !tags.includes('NRS')))) return false;
    return (k.HCP_Name + k.Hospital + tags + k.Zongertinib_Stance).toLowerCase().includes(q);
  });
  document.getElementById('kolList').innerHTML = list.map(k => {
    const isMsl2 = (k.MSL_Owner || '').startsWith('MSL2');
    const scoreBadge = k.Seg_Score ? `<span class="badge b-green">${esc(k.NRL_Tier || '')} · ${esc(k.Seg_Score)}分</span>` : '';
    const ownerBadge = `<span class="badge ${isMsl2 ? 'b-blue' : 'b-gray'}">${isMsl2 ? 'MSL2 我的客戶' : 'MSL1 參考'}</span>`;
    return `
    <div class="item-card" style="${isMsl2 ? '' : 'opacity:0.82;background:#f8fafc;'}">
      <div class="item-head">
        <div class="item-title">${esc(k.HCP_Name)} · ${esc(k.Hospital)}</div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">${ownerBadge}${scoreBadge}</div>
      </div>
      <div class="meta">${esc(k.Region)} | ${esc(k.Specialty || '')}${k.Last_Visit_Date ? ' | 最近拜訪：' + esc(k.Last_Visit_Date) : ''}</div>
      ${k.Strategic_Tags ? `<div class="meta" style="color:var(--teal);font-weight:700;">🏷️ ${esc(k.Strategic_Tags)}</div>` : ''}
      <div class="body-block">${k.Zongertinib_Stance ? `<b>立場：</b>${esc(k.Zongertinib_Stance)}\n` : ''}${k.Key_Questions_Gaps ? `<b>痛點與疑問：</b>${esc(k.Key_Questions_Gaps)}\n` : ''}${k.RWE_IIS_Interest ? `<b>RWE / IIS 潛力：</b>${esc(k.RWE_IIS_Interest)}\n` : ''}<b>👉 下次拜訪必問：</b>${esc(k.Next_FollowUp_Question)}</div>
    </div>`;
  }).join('') || '<p class="muted-sm">查無符合條件的醫師</p>';
}

// --- Interactive Actions ---
function copyInsight(id) {
  const item = HUB.insights.find(x => x.Insight_ID === id);
  if (!item) return;
  const text = `Key Insight:\n${item.Key_Insight_EN}\n\nImplication & Suggested Action:\n${item.Implication_Action_EN}`;
  navigator.clipboard.writeText(text).then(() => toast('✅ 已複製 ' + id + ' 英文作業！'));
}

async function toggleSubmitted(id, newVal) {
  try {
    await apiPost('markInsightSubmitted', { insightId: id, submitted: newVal });
    toast(newVal ? '✅ 已標記為 CRM 已繳交' : '已改回未繳交');
    await loadData(false);
  } catch (err) {
    toast('⚠️ ' + err.message);
  }
}

function setObj1Filter(val, btn) {
  obj1Filter = val;
  document.querySelectorAll('#obj1Filters .pill').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  renderDashboard();
}
function setObj2Filter(val, btn) {
  obj2Filter = val;
  document.querySelectorAll('#obj2Filters .pill').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  renderDashboard();
}
function setInsFilter(val, btn) {
  insFilter = val;
  btn.parentElement.querySelectorAll('.pill').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  renderInsights();
}
function setKolFilter(val, btn) {
  kolFilter = val;
  document.querySelectorAll('#kolFilters .pill').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  renderKols();
}

function openObj1Modal(h) {
  const item = h || { Hospital_Name: '', Abbr: '', Region: 'North', MultiGene_NGS_Workflow: '', Amoy_Status: 'Unknown', HER2_IHC_Placement: 'Unknown', Key_Barrier: '', Improvement_Strategy: '', Key_HCPs: '', Audit_Status: 'In Progress' };
  document.getElementById('modalTitle').textContent = h ? '更新醫院檢測現況：' + h.Hospital_Name : '新增醫院';
  document.getElementById('modalBody').innerHTML = `
    <label class="field-label">醫院名稱</label>
    <input type="text" id="m_hname" value="${esc(item.Hospital_Name)}" ${h ? 'readonly' : ''} />
    <div class="row-2">
      <div><label class="field-label">簡稱</label><input type="text" id="m_abbr" value="${esc(item.Abbr)}" /></div>
      <div><label class="field-label">區域</label>
        <select id="m_reg">${['North', 'Central', 'South', 'East'].map(x => `<option ${item.Region === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </div>
    </div>
    <div class="row-2">
      <div><label class="field-label">Amoy 狀態</label>
        <select id="m_amoy">${['In-House', 'Outsourced', 'Not Used', 'Unknown'].map(x => `<option ${item.Amoy_Status === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </div>
      <div><label class="field-label">盤點狀態</label>
        <select id="m_stat">${['Not Started', 'In Progress', 'Mapped'].map(x => `<option ${item.Audit_Status === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </div>
    </div>
    <label class="field-label">HER2 IHC 擺放順序</label>
    <input type="text" id="m_ihc" value="${esc(item.HER2_IHC_Placement)}" placeholder="例如：After Multi-Gene Negative" />
    <label class="field-label">多基因 / NGS 現況</label>
    <textarea id="m_wf" style="min-height:70px;">${esc(item.MultiGene_NGS_Workflow)}</textarea>
    <label class="field-label">主要痛點</label>
    <textarea id="m_bar" style="min-height:60px;">${esc(item.Key_Barrier)}</textarea>
    <label class="field-label">提升與優化策略</label>
    <textarea id="m_imp" style="min-height:70px;">${esc(item.Improvement_Strategy)}</textarea>
    <label class="field-label">關鍵聯絡醫師</label>
    <input type="text" id="m_hcps" value="${esc(item.Key_HCPs)}" />
  `;
  document.getElementById('modalSaveBtn').onclick = async () => {
    const payload = {
      Hospital_Name: document.getElementById('m_hname').value.trim(),
      Abbr: document.getElementById('m_abbr').value.trim(),
      Region: document.getElementById('m_reg').value,
      Amoy_Status: document.getElementById('m_amoy').value,
      Audit_Status: document.getElementById('m_stat').value,
      HER2_IHC_Placement: document.getElementById('m_ihc').value.trim(),
      MultiGene_NGS_Workflow: document.getElementById('m_wf').value.trim(),
      Key_Barrier: document.getElementById('m_bar').value.trim(),
      Improvement_Strategy: document.getElementById('m_imp').value.trim(),
      Key_HCPs: document.getElementById('m_hcps').value.trim()
    };
    try {
      await apiPost('updateObj1Hospital', payload);
      closeModal();
      toast('✅ 醫院檢測進度已更新');
      await loadData(false);
    } catch (err) {
      toast('⚠️ ' + err.message);
    }
  };
  document.getElementById('editModal').classList.add('open');
}

function openObj2Modal(r) {
  const item = r || { Platform_Vendor: '', Platform_Type: 'Commercial / LDT', Used_At_Hospitals: '', Report_Format_Notes: '', Labels_TKD_vs_NonTKD: 'Unknown', Lists_Zongertinib_HER2m: 'Unknown', Currently_Listed_HER2_Drugs: '', Sample_Report_Collected: 'No', Next_Action_Owner: '', Audit_Status: 'In Progress' };
  document.getElementById('modalTitle').textContent = r ? '更新 NGS 報告清查：' + r.Platform_Vendor : '新增 NGS 平台';
  document.getElementById('modalBody').innerHTML = `
    <label class="field-label">NGS 平台 / 檢測商</label>
    <input type="text" id="m2_ven" value="${esc(item.Platform_Vendor)}" ${r ? 'readonly' : ''} />
    <label class="field-label">平台類型</label>
    <input type="text" id="m2_type" value="${esc(item.Platform_Type)}" />
    <div class="row-2">
      <div><label class="field-label">有列 Zongertinib？</label>
        <select id="m2_zong">${['Yes', 'Partial', 'No', 'Unknown'].map(x => `<option ${item.Lists_Zongertinib_HER2m === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </div>
      <div><label class="field-label">區分 TKD/Non-TKD？</label>
        <select id="m2_tkd">${['Yes', 'Partial', 'No', 'Unknown'].map(x => `<option ${item.Labels_TKD_vs_NonTKD === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </div>
    </div>
    <div class="row-2">
      <div><label class="field-label">已收樣本報告？</label>
        <select id="m2_samp">${['Yes', 'No'].map(x => `<option ${item.Sample_Report_Collected === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </div>
      <div><label class="field-label">盤點狀態</label>
        <select id="m2_stat">${['Not Started', 'In Progress', 'Audited'].map(x => `<option ${item.Audit_Status === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </div>
    </div>
    <label class="field-label">使用醫院</label>
    <input type="text" id="m2_hosp" value="${esc(item.Used_At_Hospitals)}" />
    <label class="field-label">目前報告列出之 HER2 藥物</label>
    <input type="text" id="m2_drugs" value="${esc(item.Currently_Listed_HER2_Drugs)}" placeholder="例如：T-DXd only / T-DXd + Zongertinib" />
    <label class="field-label">報告格式備註</label>
    <textarea id="m2_notes" style="min-height:65px;">${esc(item.Report_Format_Notes)}</textarea>
    <label class="field-label">下一步行動 / 負責人</label>
    <textarea id="m2_act" style="min-height:65px;">${esc(item.Next_Action_Owner)}</textarea>
  `;
  document.getElementById('modalSaveBtn').onclick = async () => {
    const payload = {
      Platform_Vendor: document.getElementById('m2_ven').value.trim(),
      Platform_Type: document.getElementById('m2_type').value.trim(),
      Lists_Zongertinib_HER2m: document.getElementById('m2_zong').value,
      Labels_TKD_vs_NonTKD: document.getElementById('m2_tkd').value,
      Sample_Report_Collected: document.getElementById('m2_samp').value,
      Audit_Status: document.getElementById('m2_stat').value,
      Used_At_Hospitals: document.getElementById('m2_hosp').value.trim(),
      Currently_Listed_HER2_Drugs: document.getElementById('m2_drugs').value.trim(),
      Report_Format_Notes: document.getElementById('m2_notes').value.trim(),
      Next_Action_Owner: document.getElementById('m2_act').value.trim()
    };
    try {
      await apiPost('updateObj2Report', payload);
      closeModal();
      toast('✅ NGS 報告盤點已更新');
      await loadData(false);
    } catch (err) {
      toast('⚠️ ' + err.message);
    }
  };
  document.getElementById('editModal').classList.add('open');
}

function closeModal() { document.getElementById('editModal').classList.remove('open'); }
function statusClass(s) { return s === 'Mapped' || s === 'Audited' ? 'b-green' : s === 'In Progress' ? 'b-amber' : 'b-gray'; }
function zongClass(v) { return v === 'Yes' ? 'b-green' : v === 'No' ? 'b-red' : v === 'Partial' ? 'b-amber' : 'b-gray'; }
function esc(s) { return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
