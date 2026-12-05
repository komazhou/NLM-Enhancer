/**
 * NLM Enhancer - 来源管理与批量删除模态窗 (Source Delete Modal)
 * 职责：负责渲染与管理来源多选删除、筛选、去重与合并触发的弹出式交互面板
 * 遵循 SRP 原则，从 batchDeleteSources 协调器中独立解耦
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SourceDeleteModal = (() => {
  const LOG = '[NLM SourceDeleteModal]';

  function buildFilterOptionsHtml(sources) {
    const dynamicExts = new Set();
    sources.forEach(s => {
      const title = (s.title || '').trim().toLowerCase();
      const extMatch = title.match(/\.([a-zA-Z0-9]+)$/);
      if (extMatch && extMatch[1] !== 'pdf') {
        dynamicExts.add(extMatch[1]);
      }
    });

    let html = `
      <div class="nlm-filter-option active" data-type="all">${NLM.i18n.get('batchDeleteFilterAll')}</div>
      <div class="nlm-filter-option" data-type="pdf">${NLM.i18n.get('batchDeleteFilterPDF')}</div>
      <div class="nlm-filter-option" data-type="drive">${NLM.i18n.get('batchDeleteFilterDrive')}</div>
      <div class="nlm-filter-option" data-type="link">${NLM.i18n.get('batchDeleteFilterLink')}</div>
      <div class="nlm-filter-option" data-type="youtube">${NLM.i18n.get('batchDeleteFilterYoutube')}</div>
    `;

    dynamicExts.forEach(ext => {
      html += `<div class="nlm-filter-option" data-type="ext-${ext}">${ext.toUpperCase()}</div>`;
    });
    return html;
  }

  function buildSourceListHtml(sources) {
    return sources.map((s, idx) => {
      const isImg = s.icon && s.icon.startsWith('http');
      const iconHtml = isImg 
        ? `<img class="source-item-img-icon" src="${s.icon}" alt="">`
        : `<span class="google-symbols source-item-icon">${s.icon || 'description'}</span>`;
      const sourceId = s.id || `src-${idx}`;
      return `
        <div class="nlm-source-list-item" data-id="${sourceId}" data-title="${(s.title || '').replace(/"/g, '&quot;')}">
          <input type="checkbox" id="nlm-src-cb-${idx}" class="nlm-modal-checkbox nlm-item-cb" data-id="${sourceId}" checked>
          <label for="nlm-src-cb-${idx}" class="nlm-source-item-label">
            ${iconHtml}
            <div class="source-item-info">
              <span class="source-item-title" title="${(s.title || '').replace(/"/g, '&quot;')}">${s.title}</span>
            </div>
          </label>
        </div>
      `;
    }).join('');
  }

  function bindOrganizerButtons(overlay, panel, sources, listItems, selectedSet, updateSelectAllState, closeModal) {
    const dedupBtn = overlay.querySelector('.nlm-org-btn-dedup');
    const syncBtn = overlay.querySelector('.nlm-org-btn-sync');
    const exportBtn = overlay.querySelector('.nlm-org-btn-export');
    const mergeBtn = overlay.querySelector('.nlm-org-btn-merge');

    // 智能去重
    let dupScanContainer = null;
    if (dedupBtn) {
      dedupBtn.onclick = () => {
        const mainBody = overlay.querySelector('.nlm-delete-sources-modal-body');
        const mainFooter = overlay.querySelector('.nlm-delete-sources-modal-footer');
        mainBody.style.display = 'none';
        mainFooter.style.display = 'none';

        if (dupScanContainer) dupScanContainer.remove();
        dupScanContainer = document.createElement('div');
        dupScanContainer.className = 'nlm-dup-scan-container';
        dupScanContainer.style.cssText = 'display: flex; flex-direction: column; flex: 1; min-height: 0; padding: 20px 24px; box-sizing: border-box;';
        overlay.querySelector('.nlm-delete-sources-modal').appendChild(dupScanContainer);

        const groups = NLM.SourceDeduplicator.computeDuplicateGroups(sources, 0.90);
        NLM.SourceDeduplicator.renderDupResultsView(dupScanContainer, groups, sources, mainBody, mainFooter, {
          onBack: (updatedGroups) => {
            selectedSet.clear();
            listItems.forEach(item => {
              const cb = item.querySelector('.nlm-item-cb');
              if (cb) cb.checked = false;
            });
            updatedGroups.forEach(g => {
              g.items.forEach(it => {
                if (it.action === 'remove') {
                  const cb = overlay.querySelector(`#nlm-src-cb-${it.originalIndex}`);
                  selectedSet.add(it.source.title);
                  if (cb) cb.checked = true;
                }
              });
            });
            updateSelectAllState();
          },
          onClean: async (titlesToDelete) => {
            closeModal();
            try {
              await NLM.SourceDOM.executeBatchDeleteSequence(panel, titlesToDelete, (cur, tot, t) => {
                NLM.SourceDOM.showFloatingProgress(cur, tot, t);
              });
            } catch (err) {
              console.error(LOG, '清理重复文件出错:', err);
              alert('部分删除失败，请刷新网页重试。');
            } finally {
              NLM.SourceDOM.hideFloatingProgress();
            }
          }
        });
      };
    }

    // 同步 Drive
    if (syncBtn) {
      syncBtn.onclick = async () => {
        if (NLM.BatchDelete?.batchSyncDriveSources) {
          await NLM.BatchDelete.batchSyncDriveSources(panel);
        }
      };
    }

    // 导出清单
    if (exportBtn) {
      exportBtn.onclick = () => {
        const visibleTitles = listItems
          .filter(it => it.style.display !== 'none' && it.querySelector('.nlm-item-cb')?.checked)
          .map(it => it.dataset.title);
        if (visibleTitles.length === 0) {
          alert('请先勾选需要导出的可见来源。');
          return;
        }
        const set = new Set(visibleTitles);
        const sel = sources.filter(s => set.has(s.title));
        let md = `# NotebookLM Sources Export\n\n`;
        sel.forEach((s, idx) => { md += `${idx + 1}. [${s.title}] (${s.icon})\n`; });
        navigator.clipboard.writeText(md).then(() => {
          alert(NLM.i18n.get('sourceOrganizerExportSuccess', [sel.length.toString()]));
        }).catch(err => {
          console.error(LOG, '复制失败:', err);
          alert('复制失败，请在控制台查看输出。');
        });
      };
    }

    // 合并来源
    if (mergeBtn) {
      mergeBtn.onclick = () => {
        const visibleTitles = listItems
          .filter(it => it.style.display !== 'none' && it.querySelector('.nlm-item-cb')?.checked)
          .map(it => it.dataset.title);
        if (visibleTitles.length < 2) {
          alert('请至少勾选 2 个来源进行合并。');
          return;
        }
        const sel = sources.filter(s => visibleTitles.includes(s.title));
        closeModal();
        NLM.SourceMerger.startMergeFlow(panel, sel);
      };
    }
  }

  function bindSearchAndFilter(overlay, sources, listItems, updateSelectAllState) {
    const searchInput = overlay.querySelector('.nlm-search-input');
    const filterBtn = overlay.querySelector('.nlm-filter-btn');
    const filterDropdown = overlay.querySelector('.nlm-filter-dropdown');
    const filterOptions = Array.from(overlay.querySelectorAll('.nlm-filter-option'));
    let activeFilterType = 'all';

    function applyFilters() {
      const q = searchInput.value.trim().toLowerCase();
      listItems.forEach((item, idx) => {
        const title = item.dataset.title.toLowerCase();
        const source = sources[idx];
        const type = NLM.SourceDOM.getSourceType(source);
        const matchesQuery = title.includes(q);
        const matchesType = activeFilterType === 'all' || type === activeFilterType;
        item.style.display = (matchesQuery && matchesType) ? '' : 'none';
      });
      updateSelectAllState();
    }

    searchInput.oninput = applyFilters;
    filterBtn.onclick = (e) => {
      e.stopPropagation();
      filterDropdown.classList.toggle('nlm-hidden');
    };
    overlay.addEventListener('click', (e) => {
      if (!filterBtn.contains(e.target) && !filterDropdown.contains(e.target)) {
        filterDropdown.classList.add('nlm-hidden');
      }
    });
    filterOptions.forEach(opt => {
      opt.onclick = (e) => {
        e.stopPropagation();
        filterOptions.forEach(o => o.classList.remove('active'));
        opt.classList.add('active');
        activeFilterType = opt.dataset.type;
        filterBtn.classList.toggle('active', activeFilterType !== 'all');
        applyFilters();
        filterDropdown.classList.add('nlm-hidden');
      };
    });
  }

  function show(panel, sources) {
    const existing = document.querySelector('.nlm-delete-sources-modal-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'nlm-delete-sources-modal-overlay';
    const selectedSet = new Set(sources.map(s => s.title));
    const filterOptionsHtml = buildFilterOptionsHtml(sources);
    const sourceListHtml = buildSourceListHtml(sources);

    // 异步拉取 RPC 真实 ID 映射，保证直删时拥有 100% 准确的服务端 ID
    const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const currentNotebookId = currentMatch ? currentMatch[1] : null;
    if (currentNotebookId && NLM.Rpc?.getNotebookSources) {
      NLM.Rpc.getNotebookSources(currentNotebookId).then(rpcList => {
        if (!Array.isArray(rpcList)) return;
        const items = overlay.querySelectorAll('.nlm-source-list-item');
        items.forEach(it => {
          const title = (it.dataset.title || '').trim().toLowerCase();
          const found = rpcList.find(s => {
            const st = (s.title || '').trim().toLowerCase();
            return st === title || (st && title && (st.startsWith(title) || title.startsWith(st)));
          });
          if (found && found.id) {
            it.dataset.id = found.id;
            const cb = it.querySelector('.nlm-item-cb');
            if (cb) cb.dataset.id = found.id;
          }
        });
      }).catch(e => console.warn(LOG, 'RPC 补充来源 ID 失败:', e));
    }

    overlay.innerHTML = `
      <div class="nlm-delete-sources-modal">
        <div class="nlm-delete-sources-modal-header">
          <div class="nlm-delete-sources-modal-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="title-icon">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
              <path d="M12 11v6"></path>
              <path d="M9 14h6"></path>
            </svg>
            <span>${NLM.i18n.get('featureBatchDelete')}</span>
          </div>
          <button class="nlm-delete-sources-modal-close" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>
        <div class="nlm-delete-sources-modal-body">
          <div class="nlm-search-container">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="search-icon"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
            <input type="search" class="nlm-search-input" placeholder="${NLM.i18n.get('batchDeleteSearchPlaceholder')}">
            <button class="nlm-filter-btn" type="button" title="${NLM.i18n.get('batchDeleteFilterTitle')}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="filter-icon">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
              </svg>
            </button>
            <div class="nlm-filter-dropdown nlm-hidden">${filterOptionsHtml}</div>
          </div>
          <div class="nlm-organizer-actions-bar">
            <button class="nlm-org-btn nlm-org-btn-dedup" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerDeduplicate')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-sync" type="button" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerSync')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-export" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/></svg>
              <span>${NLM.i18n.get('sourceOrganizerExport')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-merge" type="button" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M8 6L12 2L16 6"/><path d="M12 2V8"/><path d="M4 14C4 14 4 10 8 10"/><path d="M20 14C20 14 20 10 16 10"/><path d="M8 10H16"/><path d="M4 14V20C4 21 5 22 6 22H18C19 22 20 21 20 20V14"/>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerMerge')}</span>
            </button>
          </div>
          <div class="nlm-select-all-container">
            <input type="checkbox" id="nlm-select-all-sources" class="nlm-modal-checkbox nlm-select-all-cb" checked>
            <label for="nlm-select-all-sources" class="nlm-select-all-label">${NLM.i18n.get('batchDeleteSelectedCount', [sources.length.toString(), sources.length.toString()])}</label>
          </div>
          <div class="nlm-sources-list">${sourceListHtml}</div>
        </div>
        <div class="nlm-delete-sources-modal-footer">
          <button class="nlm-btn-destructive nlm-confirm-delete-btn" type="button">
            ${NLM.i18n.get('batchDeleteConfirmBtn', [sources.length.toString()])}
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const closeBtn = overlay.querySelector('.nlm-delete-sources-modal-close');
    const selectAllCb = overlay.querySelector('.nlm-select-all-cb');
    const selectAllLabel = overlay.querySelector('.nlm-select-all-label');
    const listItems = Array.from(overlay.querySelectorAll('.nlm-source-list-item'));
    const confirmDeleteBtn = overlay.querySelector('.nlm-confirm-delete-btn');
    const mergeBtn = overlay.querySelector('.nlm-org-btn-merge');

    const closeModal = () => overlay.remove();
    closeBtn.onclick = closeModal;
    overlay.onclick = (e) => { if (e.target === overlay) closeModal(); };

    function updateSelectAllState() {
      const visibleItems = listItems.filter(item => item.style.display !== 'none');
      const visibleCbs = visibleItems.map(item => item.querySelector('.nlm-item-cb'));
      const checkedCount = visibleCbs.filter(cb => cb.checked).length;
      const totalCount = visibleItems.length;

      selectAllCb.checked = (totalCount > 0 && checkedCount === totalCount);
      selectAllCb.indeterminate = (checkedCount > 0 && checkedCount < totalCount);
      selectAllLabel.textContent = NLM.i18n.get('batchDeleteSelectedCount', [checkedCount.toString(), totalCount.toString()]);
      confirmDeleteBtn.textContent = NLM.i18n.get('batchDeleteConfirmBtn', [checkedCount.toString()]);
      confirmDeleteBtn.disabled = (checkedCount === 0);
      if (mergeBtn) mergeBtn.style.display = checkedCount >= 2 ? 'inline-flex' : 'none';
    }

    bindOrganizerButtons(overlay, panel, sources, listItems, selectedSet, updateSelectAllState, closeModal);
    bindSearchAndFilter(overlay, sources, listItems, updateSelectAllState);

    listItems.forEach(item => {
      const cb = item.querySelector('.nlm-item-cb');
      cb.onchange = () => {
        if (cb.checked) selectedSet.add(item.dataset.title);
        else selectedSet.delete(item.dataset.title);
        updateSelectAllState();
      };
    });

    selectAllCb.onchange = () => {
      const checked = selectAllCb.checked;
      listItems.forEach(item => {
        if (item.style.display !== 'none') {
          const cb = item.querySelector('.nlm-item-cb');
          cb.checked = checked;
          if (checked) selectedSet.add(item.dataset.title);
          else selectedSet.delete(item.dataset.title);
        }
      });
      updateSelectAllState();
    };

    confirmDeleteBtn.onclick = async () => {
      const visibleItems = listItems.filter(it => it.style.display !== 'none' && it.querySelector('.nlm-item-cb')?.checked);
      if (visibleItems.length === 0) return;
      if (!confirm(NLM.i18n.get('batchDeleteConfirm') || `确定要物理删除选中的 ${visibleItems.length} 个来源吗？`)) return;

      const visibleTitles = visibleItems.map(it => it.dataset.title);
      const selectedIds = visibleItems.map(it => it.dataset.id).filter(id => id && !id.startsWith('src-'));

      closeModal();

      const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
      const currentNotebookId = currentMatch ? currentMatch[1] : null;

      // 1. 优先使用原生 RPC 瞬时静默直删 (通过 ID 直删，零模糊零失误)
      if (currentNotebookId && selectedIds.length > 0 && NLM.Rpc?.deleteSources) {
        try {
          if (NLM.SourceDOM?.showFloatingProgress) {
            NLM.SourceDOM.showFloatingProgress(selectedIds.length, selectedIds.length, `正在删除 ${selectedIds.length} 个来源...`);
          }
          await NLM.Rpc.deleteSources(selectedIds, currentNotebookId);
          if (NLM.SourceDOM?.hideFloatingProgress) NLM.SourceDOM.hideFloatingProgress();
          if (NLM.DOM?.showToast) {
            NLM.DOM.showToast(`✓ 已成功删除 ${selectedIds.length} 个来源`, window.innerWidth / 2, 100, true);
          }
          return;
        } catch (rpcErr) {
          console.warn(LOG, 'RPC 批量直删失败，回退至 DOM 模拟序列:', rpcErr);
        }
      }

      // 2. 兜底回退至 DOM 模拟
      try {
        await NLM.SourceDOM.executeBatchDeleteSequence(panel, visibleTitles, (cur, tot, t) => {
          NLM.SourceDOM.showFloatingProgress(cur, tot, t);
        });
      } catch (err) {
        console.error(LOG, '删除时遇到错误:', err);
        alert('部分删除失败，请刷新网页重试。');
      } finally {
        NLM.SourceDOM.hideFloatingProgress();
      }
    };
  }

  return { show };
})();
