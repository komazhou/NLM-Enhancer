/**
 * NLM Enhancer - 首页云端原生合集管理 (NLM.NotebookCollections)
 * 职责：拉取/创建/删除/归类 Google 原生云端合集，并与首页筛选栏协同
 * 遵循 SRP / DRY / 内存防泄漏规范，单文件 < 250 行，单函数 < 60 行
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.NotebookCollections = (() => {
  const LOG = '[NLM NotebookCollections]';
  if (window.top !== window.self) {
    return { attachBar() {}, matches: () => true, createCardCollectionBtn: () => null };
  }

  let collections = [];
  let loaded = false;
  let loadingPromise = null;
  let barRef = null;
  let getActiveTagFn = () => 'all';
  let onSelectTagFn = () => {};
  let activePopover = null;

  function closePopover() {
    if (activePopover) {
      activePopover.remove();
      activePopover = null;
    }
  }

  async function refresh(force = false) {
    if (loaded && !force) return collections;
    if (loadingPromise && !force) return loadingPromise;
    loadingPromise = (async () => {
      try {
        if (NLM.Rpc?.listCollections) {
          const list = await NLM.Rpc.listCollections();
          collections = Array.isArray(list) ? list : [];
        }
      } catch (err) {
        console.warn(LOG, '拉取云端合集失败:', err);
      } finally {
        loaded = true;
        loadingPromise = null;
        renderBarChips();
      }
      return collections;
    })();
    return loadingPromise;
  }

  function renderBarChips() {
    if (!barRef || !document.contains(barRef)) return;
    barRef.querySelectorAll('.nlm-cloud-col-chip, .nlm-cloud-col-add').forEach(el => el.remove());

    const activeTag = getActiveTagFn();
    collections.forEach(col => {
      const tagValue = `col:${col.id}`;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `nlm-homepage-tag-chip nlm-cloud-col-chip${activeTag === tagValue ? ' active' : ''}`;
      chip.dataset.tag = tagValue;

      const labelSpan = document.createElement('span');
      labelSpan.textContent = `${col.emoji || '☁️'} ${col.name} (${col.notebookIds.length})`;
      chip.appendChild(labelSpan);

      const delSpan = document.createElement('span');
      delSpan.textContent = '×';
      delSpan.title = '删除该云端合集';
      delSpan.style.cssText = 'margin-left:5px;opacity:0.65;font-weight:700;';
      delSpan.onclick = async (e) => {
        e.stopPropagation();
        if (!confirm(`确定删除云端合集「${col.name}」吗？（不会删除笔记本本身）`)) return;
        try {
          await NLM.Rpc.deleteCollection(col.id);
          collections = collections.filter(c => c.id !== col.id);
          if (getActiveTagFn() === tagValue) onSelectTagFn('all');
          renderBarChips();
        } catch (err) {
          alert(`删除合集失败: ${err.message || '请重试'}`);
        }
      };
      chip.appendChild(delSpan);

      chip.onclick = () => {
        barRef.querySelectorAll('.nlm-homepage-tag-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        onSelectTagFn(tagValue);
      };
      barRef.appendChild(chip);
    });

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'nlm-homepage-tag-chip nlm-cloud-col-add';
    addBtn.textContent = '+ 合集';
    addBtn.title = '新建 Google 云端合集';
    addBtn.onclick = async () => {
      const name = prompt('请输入新云端合集名称：');
      if (!name || !name.trim()) return;
      try {
        const created = await NLM.Rpc.createCollection(name.trim(), []);
        if (created) collections.push(created);
        else await refresh(true);
        renderBarChips();
        if (NLM.DOM?.showToast) NLM.DOM.showToast(`✓ 已创建云端合集「${name.trim()}」`, window.innerWidth / 2, 100, true);
      } catch (err) {
        alert(`创建合集失败: ${err.message || '请重试'}`);
      }
    };
    barRef.appendChild(addBtn);
  }

  function attachBar(tagBar, getActiveTag, onSelectTag) {
    barRef = tagBar;
    getActiveTagFn = getActiveTag;
    onSelectTagFn = onSelectTag;
    renderBarChips();
    refresh(false);
  }

  function matches(notebookId, activeTag, card) {
    if (activeTag === 'all') return true;
    if (activeTag.startsWith('col:')) {
      const colId = activeTag.slice(4);
      const col = collections.find(c => c.id === colId);
      return !!(col && notebookId && col.notebookIds.includes(notebookId));
    }
    if (activeTag === 'untagged') return !card.dataset.nlmTag;
    return card.dataset.nlmTag === activeTag;
  }

  async function toggleMembership(col, notebookId, checked) {
    const payload = checked
      ? { addNotebookIds: [notebookId] }
      : { removeNotebookIds: [notebookId] };
    await NLM.Rpc.updateCollection(col.id, payload);
    if (checked && !col.notebookIds.includes(notebookId)) col.notebookIds.push(notebookId);
    if (!checked) col.notebookIds = col.notebookIds.filter(id => id !== notebookId);
    renderBarChips();
  }

  async function openCollectionPopover(anchorBtn, notebookId, onUpdated) {
    closePopover();
    await refresh(false);
    const rect = anchorBtn.getBoundingClientRect();
    const pop = document.createElement('div');
    pop.style.cssText = `position:fixed;top:${Math.min(rect.bottom + 6, window.innerHeight - 240)}px;left:${Math.min(rect.left, window.innerWidth - 220)}px;min-width:200px;max-height:220px;overflow-y:auto;padding:8px;border-radius:10px;background:#fff;border:1px solid #dadce0;box-shadow:0 6px 20px rgba(0,0,0,0.16);z-index:99999;font-size:12px;color:#202124;`;

    const stop = (e) => e.stopPropagation();
    pop.addEventListener('click', stop);
    pop.addEventListener('mousedown', stop);

    const header = document.createElement('div');
    header.textContent = '加入云端合集';
    header.style.cssText = 'font-weight:600;margin-bottom:6px;padding-bottom:4px;border-bottom:1px solid #f1f3f4;';
    pop.appendChild(header);

    collections.forEach(col => {
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:4px 2px;cursor:pointer;';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = col.notebookIds.includes(notebookId);
      cb.onchange = async () => {
        cb.disabled = true;
        try {
          await toggleMembership(col, notebookId, cb.checked);
          if (onUpdated) onUpdated();
        } catch (err) {
          cb.checked = !cb.checked;
          alert(`更新合集失败: ${err.message || '请重试'}`);
        } finally {
          cb.disabled = false;
        }
      };
      const text = document.createElement('span');
      text.textContent = `${col.emoji || '☁️'} ${col.name}`;
      row.append(cb, text);
      pop.appendChild(row);
    });

    const quickAdd = document.createElement('button');
    quickAdd.type = 'button';
    quickAdd.textContent = '+ 新建合集并加入';
    quickAdd.style.cssText = 'margin-top:6px;width:100%;padding:5px 8px;border:1px dashed #9aa0a6;border-radius:6px;background:#f8f9fa;color:#1a73e8;font-size:12px;cursor:pointer;';
    quickAdd.onclick = async () => {
      const name = prompt('请输入新合集名称：');
      if (!name || !name.trim()) return;
      try {
        const created = await NLM.Rpc.createCollection(name.trim(), [notebookId]);
        if (created) collections.push(created);
        else await refresh(true);
        renderBarChips();
        closePopover();
        if (onUpdated) onUpdated();
      } catch (err) {
        alert(`创建失败: ${err.message || '请重试'}`);
      }
    };
    pop.appendChild(quickAdd);

    document.body.appendChild(pop);
    activePopover = pop;
    setTimeout(() => document.addEventListener('click', closePopover, { once: true }), 0);
  }

  function createCardCollectionBtn(notebookId, onUpdated) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nlm-card-clone-btn nlm-card-col-btn';
    btn.title = '归类到 Google 云端合集';
    btn.innerHTML = '<span>🏷️</span>';
    const stop = (e) => e.stopPropagation();
    btn.addEventListener('mousedown', stop);
    btn.addEventListener('pointerdown', stop);
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openCollectionPopover(btn, notebookId, onUpdated);
    };
    return btn;
  }

  return { attachBar, matches, createCardCollectionBtn, refresh };
})();
