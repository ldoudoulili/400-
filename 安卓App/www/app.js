/* ============================================================
 * 400电话记录 - 安卓离线版前端逻辑
 * 本地数据：localStorage，key = calllog400_records
 * 记录结构：{ id, tel, hm, fullTime, desc, result, needFollow,
 *            syncState: 'pending'|'synced'|'failed', syncedAt, syncMsg }
 * OPS 账号：localStorage，key = calllog400_ops_cred
 *           { username, password(可选), token, displayName, savedAt }
 * ============================================================ */

const STORAGE_KEY = 'calllog400_records';
const CRED_KEY    = 'calllog400_ops_cred';

/* OPS 平台地址，换环境只改这里 */
const OPS_BASE = 'https://ops.pacargle.com';

let recordList = [];
let editingId = null;
let opsCred = null;
let syncing = false;

/* ---------- 工具函数 ---------- */
function getTodayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function getNowHM() {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function getNowStr() {
    return `${getTodayStr()} ${getNowHM()}`;
}

function genId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function normalizeColon(str) {
    return String(str || '').replace(/：/g, ':').trim();
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function toast(msg, duration) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), duration || 2200);
}

/* ---------- 记录读写 ---------- */
function loadRecords() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        recordList = raw ? JSON.parse(raw) : [];
    } catch (e) {
        recordList = [];
    }
    recordList.forEach(r => {
        if (!r.id) r.id = genId();
        if (r.hm) r.hm = normalizeColon(r.hm);
        if (r.fullTime) r.fullTime = normalizeColon(r.fullTime);
        if (!r.syncState) r.syncState = r.syncedAt ? 'synced' : 'pending';
    });
}

function saveRecords() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(recordList));
        return true;
    } catch (e) {
        toast('保存失败：' + e.message);
        return false;
    }
}

/* ---------- OPS 账号读写 ---------- */
function loadCred() {
    try {
        const raw = localStorage.getItem(CRED_KEY);
        opsCred = raw ? JSON.parse(raw) : null;
    } catch (e) {
        opsCred = null;
    }
}

function saveCred(obj) {
    opsCred = obj;
    try {
        localStorage.setItem(CRED_KEY, JSON.stringify(obj));
    } catch (e) {
        toast('账号保存失败：' + e.message);
    }
    updateSyncUI();
}

function clearCred() {
    opsCred = null;
    try { localStorage.removeItem(CRED_KEY); } catch (e) { /* 忽略 */ }
    updateSyncUI();
}

/* ---------- 统计与列表 ---------- */
function updateStats() {
    const today = getTodayStr();
    const todayList = recordList.filter(r => (r.fullTime || '').indexOf(today) === 0);
    const followCount = todayList.filter(r => r.needFollow).length;
    document.getElementById('statToday').textContent = todayList.length;
    document.getElementById('statFollow').textContent = followCount;
    const pending = recordList.filter(r => r.syncState !== 'synced').length;
    document.getElementById('statPending').textContent = pending;
}

function getFilteredList() {
    const dateVal = document.getElementById('filterDate').value || getTodayStr();
    const keyword = document.getElementById('searchInput').value.trim().toLowerCase();
    const onlyFollow = document.getElementById('onlyFollow').checked;

    let list = recordList.filter(r => (r.fullTime || '').indexOf(dateVal) === 0);
    if (onlyFollow) list = list.filter(r => r.needFollow);
    if (keyword) {
        list = list.filter(r =>
            (r.tel || '').toLowerCase().includes(keyword) ||
            (r.desc || '').toLowerCase().includes(keyword) ||
            (r.result || '').toLowerCase().includes(keyword)
        );
    }
    list.sort((a, b) => (a.fullTime || '').localeCompare(b.fullTime || ''));
    return list;
}

function renderList() {
    const dom = document.getElementById('recordList');
    const list = getFilteredList();
    const dateVal = document.getElementById('filterDate').value || getTodayStr();
    const totalDay = recordList.filter(r => (r.fullTime || '').indexOf(dateVal) === 0).length;

    document.getElementById('filterCount').textContent = `显示 ${list.length}/${totalDay} 条`;

    if (list.length === 0) {
        dom.innerHTML = `<div class="empty-tip">该日期暂无符合条件的记录</div>`;
        return;
    }

    let html = '<div class="record-list">';
    list.forEach(item => {
        const followTag = item.needFollow ? `<span class="tag-follow">需跟进</span>` : '';

        let syncTag = '<span class="tag-sync pend">未同步</span>';
        if (item.syncState === 'synced') {
            syncTag = '<span class="tag-sync ok">已同步</span>';
        } else if (item.syncState === 'failed') {
            syncTag = `<span class="tag-sync fail">同步失败</span>`;
        }

        const syncBtn = item.syncState === 'synced'
            ? ''
            : `<button class="btn-row-sync" data-sync="${item.id}">同步</button>`;

        html += `
        <div class="record-card">
            <div class="record-top">
                <span class="record-tel">${escapeHtml(item.tel || '')}${followTag}</span>
                <span class="record-time">${escapeHtml(item.hm || '')}</span>
            </div>
            <div class="record-row"><span class="lbl">描述</span>${escapeHtml(item.desc || '')}</div>
            <div class="record-row"><span class="lbl">结论</span>${escapeHtml(item.result || '')}</div>
            ${(item.syncState === 'failed' && item.syncMsg) ? `<div class="record-sync-msg">同步失败：${escapeHtml(item.syncMsg)}</div>` : ''}
            <div class="record-ops">
                ${syncTag}
                ${syncBtn}
                <button class="btn-edit" data-edit="${item.id}">修改</button>
                <button class="btn-del" data-del="${item.id}">删除</button>
            </div>
        </div>
        `;
    });
    html += '</div>';
    dom.innerHTML = html;
}

/* ---------- 表单 ---------- */
function clearForm() {
    document.getElementById('tel').value = '';
    document.getElementById('callHM').value = getNowHM();
    document.getElementById('desc').value = '';
    document.getElementById('result').value = '';
    document.getElementById('needFollow').checked = false;
}

function submitRecord() {
    const tel = document.getElementById('tel').value.trim();
    const hm = normalizeColon(document.getElementById('callHM').value);
    const desc = document.getElementById('desc').value.trim();
    const result = document.getElementById('result').value.trim();
    const needFollow = document.getElementById('needFollow').checked;

    if (!tel) {
        toast('请填写来电电话');
        document.getElementById('tel').focus();
        return;
    }
    const today = getTodayStr();
    const fullTime = hm ? `${today} ${hm}` : today;

    if (editingId) {
        const rec = recordList.find(r => r.id === editingId);
        if (rec) {
            rec.tel = tel; rec.hm = hm; rec.fullTime = fullTime;
            rec.desc = desc; rec.result = result; rec.needFollow = needFollow;
            /* 改过的记录要重新同步一次 */
            rec.syncState = 'pending';
            rec.syncMsg = '';
        }
        exitEditMode();
    } else {
        recordList.push({
            id: genId(), tel, hm, fullTime, desc, result, needFollow,
            syncState: 'pending', syncedAt: '', syncMsg: ''
        });
    }

    saveRecords();
    clearForm();
    updateStats();
    updateSyncUI();
    renderList();
    toast(editingId ? '记录已更新' : '已添加记录');
}

function startEdit(id) {
    const rec = recordList.find(r => r.id === id);
    if (!rec) return;
    editingId = id;
    document.getElementById('tel').value = rec.tel || '';
    document.getElementById('callHM').value = rec.hm || '';
    document.getElementById('desc').value = rec.desc || '';
    document.getElementById('result').value = rec.result || '';
    document.getElementById('needFollow').checked = !!rec.needFollow;

    document.getElementById('submitBtn').textContent = '保存修改';
    document.getElementById('cancelBtn').style.display = '';
    document.getElementById('editingTip').style.display = 'block';
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function exitEditMode() {
    editingId = null;
    document.getElementById('submitBtn').textContent = '添加记录';
    document.getElementById('cancelBtn').style.display = 'none';
    document.getElementById('editingTip').style.display = 'none';
}

function cancelEdit() {
    exitEditMode();
    clearForm();
}

function delRecord(id) {
    if (!confirm('确定删除这条记录？')) return;
    if (editingId === id) cancelEdit();
    recordList = recordList.filter(r => r.id !== id);
    saveRecords();
    updateStats();
    updateSyncUI();
    renderList();
    toast('已删除');
}

/* ---------- 复制记录 ---------- */
function copyText(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { /* 忽略 */ }
    document.body.removeChild(ta);
    return ok;
}

function copyRecords() {
    const list = getFilteredList();
    const dateVal = document.getElementById('filterDate').value || getTodayStr();
    if (list.length === 0) {
        toast('该日期暂无记录可复制');
        return;
    }
    const lines = ['【400电话记录】' + dateVal, '电话\t时间\t描述\t结论\t需跟进\t同步'];
    list.forEach(r => {
        lines.push([
            r.tel || '', r.hm || '', r.desc || '', r.result || '',
            r.needFollow ? '是' : '否',
            r.syncState === 'synced' ? '已同步' : '未同步'
        ].join('\t'));
    });
    const text = lines.join('\n');
    if (copyText(text)) {
        toast('已复制 ' + list.length + ' 条记录');
    } else {
        toast('复制失败，请手动长按选择复制');
    }
}

/* ============================================================
 * 通话记录选择（Capacitor 原生插件）
 * ============================================================ */
function isCapacitorAvailable() {
    return typeof window.Capacitor !== 'undefined' && window.Capacitor.Plugins &&
           window.Capacitor.Plugins.CallLogPlugin;
}

function openSheet() {
    document.getElementById('sheetMask').classList.add('show');
    document.getElementById('sheet').classList.add('show');
}
function closeSheet() {
    document.getElementById('sheetMask').classList.remove('show');
    document.getElementById('sheet').classList.remove('show');
}

async function onPickCall() {
    if (!isCapacitorAvailable()) {
        toast('请在安卓 App 中使用此功能');
        return;
    }
    const { CallLogPlugin } = window.Capacitor.Plugins;

    openSheet();
    const body = document.getElementById('sheetBody');
    body.innerHTML = '<div class="sheet-loading">正在请求权限并加载通话记录…</div>';

    try {
        const permResult = await CallLogPlugin.requestPermission();
        if (!permResult || !permResult.granted) {
            body.innerHTML = `<div class="sheet-empty">
                未获得通话记录权限。<br><br>
                请在 <b>系统设置 → 应用 → 400电话记录 → 权限</b><br>
                中手动开启「读取通话记录」后重试。
            </div>`;
            return;
        }

        const res = await CallLogPlugin.getCallLogs({ limit: 30 });
        const logs = (res && res.logs) ? res.logs : [];

        if (logs.length === 0) {
            body.innerHTML = '<div class="sheet-empty">最近没有来电记录</div>';
            return;
        }

        let html = '';
        logs.forEach(item => {
            const typeCls = item.type === 1 ? 'in' : (item.type === 2 ? 'out' : 'miss');
            const typeName = item.typeName || '通话';
            const dur = item.duration ? `时长 ${item.duration}秒` : '';
            const name = item.name ? ` · ${escapeHtml(item.name)}` : '';
            html += `
            <div class="call-item" data-number="${escapeHtml(item.number)}" data-date="${escapeHtml(item.dateStr || '')}">
                <div class="call-item-top">
                    <span class="call-number">${escapeHtml(item.number || '未知号码')}${name}</span>
                    <span class="call-type ${typeCls}">${escapeHtml(typeName)}</span>
                </div>
                <div class="call-meta">${escapeHtml(item.dateStr || '')} ${dur}</div>
            </div>
            `;
        });
        body.innerHTML = html;
    } catch (e) {
        body.innerHTML = `<div class="sheet-empty">读取失败：${escapeHtml(e.message || e)}</div>`;
    }
}

function onSheetBodyClick(e) {
    const item = e.target.closest('.call-item');
    if (!item) return;
    const number = item.getAttribute('data-number') || '';
    const dateStr = item.getAttribute('data-date') || '';

    let hm = getNowHM();
    if (dateStr && dateStr.length >= 16) {
        hm = dateStr.substring(11, 16);
    }

    document.getElementById('tel').value = number;
    document.getElementById('callHM').value = hm;
    closeSheet();
    toast(`已填入 ${number} ${hm}`);
    document.getElementById('desc').focus();
}

/* ============================================================
 * OPS 账号面板
 * ============================================================ */
function openAccSheet() {
    document.getElementById('accMask').classList.add('show');
    document.getElementById('accSheet').classList.add('show');
    document.getElementById('accUser').value = opsCred ? (opsCred.username || '') : '';
    document.getElementById('accPwd').value = opsCred ? (opsCred.password || '') : '';
    document.getElementById('accRemember').checked = true;
    document.getElementById('accLogoutBtn').style.display = opsCred ? '' : 'none';
    showAccMsg('', '');
}

function closeAccSheet() {
    document.getElementById('accMask').classList.remove('show');
    document.getElementById('accSheet').classList.remove('show');
}

function showAccMsg(text, type) {
    const el = document.getElementById('accMsg');
    if (!text) {
        el.className = 'acc-msg';
        el.textContent = '';
        return;
    }
    el.className = 'acc-msg show ' + (type || 'err');
    el.textContent = text;
}

/* ---------- HTTP 封装 ---------- */
async function opsPost(path, payload, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = 'Bearer ' + token;

    const res = await fetch(OPS_BASE + path, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(payload)
    });

    const text = await res.text();
    let data = null;
    try {
        data = JSON.parse(text);
    } catch (e) {
        throw new Error('服务返回的不是 JSON（HTTP ' + res.status + '）：' + text.slice(0, 100));
    }
    return data;
}

/* ---------- 登录 ---------- */
async function opsLogin(username, password, remember) {
    const data = await opsPost('/api/app_login', {
        username: username,
        password: password
    });

    if (!data || data.code !== 0) {
        throw new Error((data && data.msg) ? data.msg : '登录失败');
    }

    const cred = {
        username: username,
        password: remember ? password : '',
        token: data.token || '',
        displayName: data.display_name || data.displayName || username,
        savedAt: getNowStr()
    };
    if (!cred.token) throw new Error('登录成功但未返回 token，请检查后端接口');
    saveCred(cred);
    return cred;
}

/* 确保已登录：优先用已存 token，其次用已存账号密码自动登录 */
async function ensureLogin() {
    if (opsCred && opsCred.token) return true;

    if (opsCred && opsCred.username && opsCred.password) {
        try {
            await opsLogin(opsCred.username, opsCred.password, true);
            return true;
        } catch (e) {
            /* 落到下面手动登录 */
        }
    }

    openAccSheet();
    showAccMsg('请先用自己的 OPS 账号登录，登录后账号会保存在本机', 'err');
    return false;
}

/* ---------- 数据转换 ---------- */
function toOpsPayload(rec) {
    /* fullTime: "2026-12-31 15:30" → call_time: "2026-12-31T15:30" */
    let callTime = rec.fullTime || getNowStr();
    callTime = callTime.replace(' ', 'T');
    if (callTime.length === 10) callTime += 'T' + (rec.hm || getNowHM());
    if (callTime.length > 16) callTime = callTime.slice(0, 16);

    return {
        client_id: rec.id,
        phone: rec.tel || '',
        call_time: callTime,
        demand: rec.desc || '',
        result_note: rec.result || '',
        is_solved: rec.needFollow ? '否' : '是'
    };
}

/* ---------- 同步 ---------- */
function setSyncLog(text, append) {
    const el = document.getElementById('syncLog');
    el.classList.add('show');
    if (append) {
        el.textContent += '\n' + text;
    } else {
        el.textContent = text;
    }
    el.scrollTop = el.scrollHeight;
}

function updateSyncUI() {
    const dot = document.getElementById('syncDot');
    const txt = document.getElementById('syncUserText');
    const pending = recordList.filter(r => r.syncState !== 'synced').length;

    if (opsCred && opsCred.token) {
        dot.className = 'dot on';
        txt.textContent = (opsCred.displayName || opsCred.username) + '（已登录）';
    } else if (opsCred && opsCred.username) {
        dot.className = 'dot off';
        txt.textContent = opsCred.username + '（未登录）';
    } else {
        dot.className = 'dot off';
        txt.textContent = '未登录';
    }

    const sub = document.getElementById('syncSub');
    if (sub) {
        sub.innerHTML = `待同步 <b>${pending}</b> 条 · 累计 <span id="syncTotal">${recordList.length}</span> 条`;
    }

    const btn = document.getElementById('syncBtn');
    btn.disabled = syncing;
    btn.textContent = syncing ? '同步中…' : (pending > 0 ? `⬆ 同步到网页（${pending} 条）` : '⬆ 同步到网页');
}

/* 推送一批记录：处理网络异常重试、token 失效自动重登 */
async function pushChunk(chunk) {
    const build = () => ({
        token: opsCred ? opsCred.token : '',
        records: chunk.map(toOpsPayload)
    });

    const needRelogin = (msg) => /登录已失效|token/i.test(msg || '');

    let payload = build();
    let data;
    try {
        data = await opsPost('/api/call_record/sync', payload, payload.token);
    } catch (e) {
        /* 网络层失败：有账号密码就重登一次再试 */
        if (opsCred && opsCred.username && opsCred.password) {
            await opsLogin(opsCred.username, opsCred.password, true);
            payload = build();
            data = await opsPost('/api/call_record/sync', payload, payload.token);
        } else {
            throw e;
        }
    }

    /* token 过期：后端返回 code=1 + "登录已失效，请重新登录" */
    if (data && data.code !== 0 && needRelogin(data.msg)) {
        if (opsCred && opsCred.username && opsCred.password) {
            await opsLogin(opsCred.username, opsCred.password, true);
            payload = build();
            data = await opsPost('/api/call_record/sync', payload, payload.token);
        } else {
            clearCred();
            openAccSheet();
            showAccMsg('登录已失效，请重新输入密码登录', 'err');
            throw new Error('登录已失效，请在“账号”里重新登录');
        }
    }

    if (!data || data.code !== 0) {
        throw new Error((data && data.msg) ? data.msg : '服务器返回错误');
    }
    return data;
}

async function syncRecords(onlyIds) {
    if (syncing) return;

    let targets = recordList.filter(r => r.syncState !== 'synced');
    if (onlyIds && onlyIds.length) {
        targets = recordList.filter(r => onlyIds.indexOf(r.id) >= 0 && r.syncState !== 'synced');
    }
    if (targets.length === 0) {
        toast('没有待同步的记录');
        return;
    }

    if (!(await ensureLogin())) return;

    syncing = true;
    updateSyncUI();
    setSyncLog('开始同步 ' + targets.length + ' 条记录…', false);

    let okCount = 0, failCount = 0;
    let sumAdded = 0, sumUpdated = 0, sumSkipped = 0;
    const CHUNK = 50;

    try {
        for (let i = 0; i < targets.length; i += CHUNK) {
            const chunk = targets.slice(i, i + CHUNK);

            let data;
            try {
                data = await pushChunk(chunk);
            } catch (e) {
                /* 整批失败：把本批标为失败，继续下一批 */
                chunk.forEach(rec => {
                    rec.syncState = 'failed';
                    rec.syncMsg = e.message || '网络异常';
                    failCount++;
                });
                saveRecords();
                setSyncLog('本批失败：' + (e.message || e), true);
                if (/登录已失效/.test(e.message || '')) break;
                continue;
            }

            sumAdded   += data.added   || 0;
            sumUpdated += data.updated || 0;
            sumSkipped += data.skipped || 0;

            const results = data.results || null;
            if (Array.isArray(results) && results.length) {
                results.forEach(r => {
                    const rec = recordList.find(x => x.id === r.client_id);
                    if (!rec) return;
                    if (r.status === 'ok' || r.status === 'skip' || r.status === 'updated') {
                        rec.syncState = 'synced';
                        rec.syncedAt = getNowStr();
                        rec.syncMsg = '';
                        okCount++;
                    } else {
                        rec.syncState = 'failed';
                        rec.syncMsg = r.msg || '同步失败';
                        failCount++;
                    }
                });
            } else {
                /* 后端没返回逐条结果，按整批成功处理 */
                chunk.forEach(rec => {
                    rec.syncState = 'synced';
                    rec.syncedAt = getNowStr();
                    rec.syncMsg = '';
                    okCount++;
                });
            }

            saveRecords();
            setSyncLog(`已提交 ${Math.min(i + CHUNK, targets.length)}/${targets.length}`, true);
        }

        const detail = [];
        if (sumAdded)   detail.push(`新增 ${sumAdded}`);
        if (sumUpdated) detail.push(`更新 ${sumUpdated}`);
        if (sumSkipped) detail.push(`跳过 ${sumSkipped}`);
        const detailStr = detail.length ? '（' + detail.join('，') + '）' : '';

        setSyncLog(`完成：成功 ${okCount} 条${detailStr}，失败 ${failCount} 条`, true);
        toast(`同步完成：成功 ${okCount} 条` + (failCount ? `，失败 ${failCount} 条` : ''), 3000);
    } catch (e) {
        setSyncLog('同步中断：' + (e.message || e), true);
        toast('同步失败：' + (e.message || e), 3000);
    } finally {
        syncing = false;
        saveRecords();
        updateStats();
        updateSyncUI();
        renderList();
    }
}

/* ---------- 初始化 & 事件绑定 ---------- */
function init() {
    document.getElementById('filterDate').value = getTodayStr();
    document.getElementById('callHM').value = getNowHM();

    loadRecords();
    loadCred();
    updateStats();
    updateSyncUI();
    renderList();

    document.getElementById('submitBtn').addEventListener('click', submitRecord);
    document.getElementById('cancelBtn').addEventListener('click', cancelEdit);
    document.getElementById('exportBtn').addEventListener('click', copyRecords);
    document.getElementById('pickCallBtn').addEventListener('click', onPickCall);

    document.getElementById('syncBtn').addEventListener('click', function () { syncRecords(null); });
    document.getElementById('openAccountBtn').addEventListener('click', openAccSheet);

    document.getElementById('filterDate').addEventListener('change', renderList);
    document.getElementById('searchInput').addEventListener('input', renderList);
    document.getElementById('onlyFollow').addEventListener('change', renderList);

    document.getElementById('recordList').addEventListener('click', e => {
        const editId = e.target.getAttribute('data-edit');
        const delId = e.target.getAttribute('data-del');
        const syncId = e.target.getAttribute('data-sync');
        if (editId) startEdit(editId);
        if (delId) delRecord(delId);
        if (syncId) syncRecords([syncId]);
    });

    document.getElementById('sheetClose').addEventListener('click', closeSheet);
    document.getElementById('sheetMask').addEventListener('click', closeSheet);
    document.getElementById('sheetBody').addEventListener('click', onSheetBodyClick);

    /* 账号面板 */
    document.getElementById('accClose').addEventListener('click', closeAccSheet);
    document.getElementById('accMask').addEventListener('click', closeAccSheet);

    document.getElementById('accLoginBtn').addEventListener('click', async () => {
        const u = document.getElementById('accUser').value.trim();
        const p = document.getElementById('accPwd').value;
        const remember = document.getElementById('accRemember').checked;
        if (!u || !p) {
            showAccMsg('请填写用户名和密码', 'err');
            return;
        }
        const btn = document.getElementById('accLoginBtn');
        btn.disabled = true;
        btn.textContent = '登录中…';
        try {
            await opsLogin(u, p, remember);
            showAccMsg('登录成功，账号已保存在本机', 'ok');
            document.getElementById('accLogoutBtn').style.display = '';
            updateSyncUI();
            setTimeout(closeAccSheet, 900);
        } catch (e) {
            showAccMsg('登录失败：' + (e.message || e), 'err');
        } finally {
            btn.disabled = false;
            btn.textContent = '登录并保存';
        }
    });

    document.getElementById('accLogoutBtn').addEventListener('click', () => {
        if (!confirm('退出登录会清除本机保存的 OPS 账号，确定吗？')) return;
        clearCred();
        document.getElementById('accUser').value = '';
        document.getElementById('accPwd').value = '';
        document.getElementById('accLogoutBtn').style.display = 'none';
        showAccMsg('已退出登录', 'ok');
    });

    if (!isCapacitorAvailable()) {
        const btn = document.getElementById('pickCallBtn');
        btn.classList.add('disabled');
        btn.textContent = '📞 从通话记录选择（请在App中使用）';
    }
}

window.addEventListener('DOMContentLoaded', init);
