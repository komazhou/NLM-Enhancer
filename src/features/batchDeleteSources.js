/**
 * NLM Enhancer - 源资料管理与批量删除协调器 (Coordinator)
 * 组织并协调 DOM 探测 (sourceDom)、标签重命名 (sourceTagManager)、
 * 智能查重 (sourceDeduplicator) 与多源合并 (sourceMerger) 子模块。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.BatchDelete = (() => {
  const LOG = '[NLM Enhancer BatchDelete]';

  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  let observer = null;
  let isInitialized = false;

  /**
   * 触发 Google Drive 原生同步刷新
   */
  async function batchSyncDriveSources(panel) {
    const syncButtons = Array.from(panel.querySelectorAll('button')).filter(btn => {
      const tooltip = (btn.getAttribute('mattooltip') || btn.getAttribute('data-tooltip') || btn.getAttribute('aria-label') || '').toLowerCase();
      const icon = btn.querySelector('mat-icon, .google-symbols, .material-symbols-outlined, svg');
      const iconText = icon ? (icon.textContent || '').trim().toLowerCase() : '';
      return (
        tooltip.includes('sync') || tooltip.includes('同步') || tooltip.includes('refresh') || 
        iconText.includes('sync') || iconText.includes('refresh') || 
        btn.classList.contains('webclipper-auto-sync-status__sync-btn')
      );
    });

    if (syncButtons.length === 0) {
      alert(NLM.i18n.get('sourceOrganizerSyncNoDrive'));
      return;
    }

    syncButtons.forEach(btn => NLM.SourceDOM.simulateClick(btn));
    alert(NLM.i18n.get('sourceOrganizerSyncStarted'));
  }

  /**
   * 综合过滤侧边栏卡片：搜索词 + 当前选中的标签
   */
  function applySidebarCombinedFilters(panel) {
    const searchInput = panel?.querySelector('.nlm-sidebar-search-input');
    const q = (searchInput?.value || '').trim().toLowerCase();
    const cards = NLM.SourceDOM.findSourceItems(panel);
    const currentActiveTag = NLM.SourceTagManager.getCurrentActiveTag();

    cards.forEach(card => {
      const title = NLM.SourceDOM.extractSourceTitle(card);
      const titleLower = title.toLowerCase();
      const tags = NLM.SourceTagManager.extractAllTagsFromTitle(title);

      const matchesSearch = !q || titleLower.includes(q);

      let matchesTag = true;
      if (currentActiveTag === 'all') {
        matchesTag = true;
      } else if (currentActiveTag === '__untagged__') {
        matchesTag = (tags.length === 0);
      } else {
        matchesTag = tags.includes(currentActiveTag);
      }

      if (matchesSearch && matchesTag) {
        card.classList.remove('nlm-source-hidden');
        if (currentActiveTag !== 'all') {
          NLM.SourceDOM.checkCardCheckbox(card);
        }
      } else {
        card.classList.add('nlm-source-hidden');
        NLM.SourceDOM.uncheckCardCheckbox(card);
      }
    });
  }

  /**
   * 获取当前侧边栏中物理可见且已勾选的来源
   */
  function getVisibleSelectedSources(panel) {
    const selected = [];
    const cards = NLM.SourceDOM.findSourceItems(panel);
    cards.forEach(card => {
      if (card.classList.contains('nlm-source-hidden') || card.style.display === 'none') {
        return;
      }

      const cb = card.querySelector('mat-checkbox');
      const isChecked = cb && (cb.classList.contains('mat-mdc-checkbox-checked') || cb.querySelector('input')?.checked);
      if (isChecked) {
        const title = NLM.SourceDOM.extractSourceTitle(card);
        let icon = 'description';
        const imgEl = card.querySelector('img');
        if (imgEl && imgEl.getAttribute('src')) {
          icon = imgEl.getAttribute('src');
        } else {
          const iconEl = card.querySelector('mat-icon, .google-symbols, .material-symbols-outlined');
          if (iconEl) {
            icon = (iconEl.textContent || 'description').trim();
          }
        }
        if (title) {
          selected.push({ title, icon });
        }
      }
    });
    return selected;
  }

  /**
   * 绑定原生“全选”复选框的监听器，确保仅勾选可见项
   */
  function bindNativeSelectAllListener(panel) {
    const allSourcesCb = panel.querySelector('.select-checkbox-all-sources');
    if (!allSourcesCb) return;

    if (allSourcesCb.dataset.nlmBound) return;
    allSourcesCb.dataset.nlmBound = 'true';

    allSourcesCb.addEventListener('click', () => {
      let times = 0;
      const interval = setInterval(() => {
        times++;
        if (times > 8) {
          clearInterval(interval);
          return;
        }

        const isChecked = allSourcesCb.classList.contains('mat-mdc-checkbox-checked') || 
                          allSourcesCb.querySelector('input')?.checked;
        if (isChecked) {
          const cards = NLM.SourceDOM.findSourceItems(panel);
          cards.forEach(card => {
            if (card.classList.contains('nlm-source-hidden') || card.style.display === 'none') {
              NLM.SourceDOM.uncheckCardCheckbox(card);
            }
          });
        }
      }, 50);
    });
  }

  /**
   * 动态渲染多选批量删除/二次整理主弹窗
   */
  function showDeleteSourcesModal(panel, sources) {
    const existing = document.querySelector('.nlm-delete-sources-modal-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'nlm-delete-sources-modal-overlay';
    
    let selectedSet = new Set(sources.map(s => s.title));

    const dynamicExts = new Set();
    sources.forEach(s => {
      const title = (s.title || '').trim().toLowerCase();
      const extMatch = title.match(/\.([a-zA-Z0-9]+)$/);
      if (extMatch && extMatch[1] !== 'pdf') {
        dynamicExts.add(extMatch[1]);
      }
    });

    let filterOptionsHtml = `
      <div class="nlm-filter-option active" data-type="all">${NLM.i18n.get('batchDeleteFilterAll')}</div>
      <div class="nlm-filter-option" data-type="pdf">${NLM.i18n.get('batchDeleteFilterPDF')}</div>
      <div class="nlm-filter-option" data-type="drive">${NLM.i18n.get('batchDeleteFilterDrive')}</div>
      <div class="nlm-filter-option" data-type="link">${NLM.i18n.get('batchDeleteFilterLink')}</div>
      <div class="nlm-filter-option" data-type="youtube">${NLM.i18n.get('batchDeleteFilterYoutube')}</div>
    `;

    dynamicExts.forEach(ext => {
      filterOptionsHtml += `<div class="nlm-filter-option" data-type="ext-${ext}">${ext.toUpperCase()}</div>`;
    });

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
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="search-icon"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
            <input type="search" class="nlm-search-input" placeholder="${NLM.i18n.get('batchDeleteSearchPlaceholder')}">
            <button class="nlm-filter-btn" type="button" title="${NLM.i18n.get('batchDeleteFilterTitle')}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="filter-icon">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
              </svg>
            </button>
            <div class="nlm-filter-dropdown nlm-hidden">
              ${filterOptionsHtml}
            </div>
          </div>
          
          <div class="nlm-organizer-actions-bar">
            <button class="nlm-org-btn nlm-org-btn-dedup" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                <circle cx="9" cy="7" r="4"></circle>
                <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerDeduplicate')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-sync" type="button" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerSync')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-rename" type="button" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerRename')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-export" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerExport')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-merge" type="button" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M8 6L12 2L16 6"/>
                <path d="M12 2V8"/>
                <path d="M4 14C4 14 4 10 8 10"/>
                <path d="M20 14C20 14 20 10 16 10"/>
                <path d="M8 10H16"/>
                <path d="M4 14V20C4 21 5 22 6 22H18C19 22 20 21 20 20V14"/>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerMerge')}</span>
            </button>
          </div>

          <div class="nlm-select-all-container">
            <input type="checkbox" id="nlm-select-all-sources" class="nlm-modal-checkbox nlm-select-all-cb" checked>
            <label for="nlm-select-all-sources" class="nlm-select-all-label">${NLM.i18n.get('batchDeleteSelectedCount', [sources.length.toString(), sources.length.toString()])}</label>
          </div>
          <div class="nlm-sources-list">
            ${sources.map((s, idx) => {
              const isImg = s.icon.startsWith('http');
              const iconHtml = isImg 
                ? `<img class="source-item-img-icon" src="${s.icon}" alt="">`
                : `<span class="google-symbols source-item-icon">${s.icon}</span>`;
              return `
                <div class="nlm-source-list-item" data-title="${s.title.replace(/"/g, '&quot;')}">
                  <input type="checkbox" id="nlm-src-cb-${idx}" class="nlm-modal-checkbox nlm-item-cb" checked>
                  <label for="nlm-src-cb-${idx}" class="nlm-source-item-label">
                    ${iconHtml}
                    <div class="source-item-info">
                      <span class="source-item-title" title="${s.title.replace(/"/g, '&quot;')}">${s.title}</span>
                    </div>
                  </label>
                </div>
              `;
            }).join('')}
          </div>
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
    const searchInput = overlay.querySelector('.nlm-search-input');
    const selectAllCb = overlay.querySelector('.nlm-select-all-cb');
    const selectAllLabel = overlay.querySelector('.nlm-select-all-label');
    const listItems = Array.from(overlay.querySelectorAll('.nlm-source-list-item'));
    const confirmDeleteBtn = overlay.querySelector('.nlm-confirm-delete-btn');

    const filterBtn = overlay.querySelector('.nlm-filter-btn');
    const filterDropdown = overlay.querySelector('.nlm-filter-dropdown');
    const filterOptions = Array.from(overlay.querySelectorAll('.nlm-filter-option'));
    let activeFilterType = 'all';

    const dedupBtn = overlay.querySelector('.nlm-org-btn-dedup');
    const syncBtn = overlay.querySelector('.nlm-org-btn-sync');
    const exportBtn = overlay.querySelector('.nlm-org-btn-export');
    const mergeBtn = overlay.querySelector('.nlm-org-btn-merge');

    const closeModal = () => overlay.remove();
    closeBtn.onclick = closeModal;
    overlay.onclick = (e) => { if (e.target === overlay) closeModal(); };

    // 智能去重
    let dupScanContainer = null;
    dedupBtn.onclick = () => {
      const mainBody = overlay.querySelector('.nlm-delete-sources-modal-body');
      const mainFooter = overlay.querySelector('.nlm-delete-sources-modal-footer');
      mainBody.style.display = 'none';
      mainFooter.style.display = 'none';

      if (dupScanContainer) dupScanContainer.remove();
      dupScanContainer = document.createElement('div');
      dupScanContainer.className = 'nlm-dup-scan-container';
      dupScanContainer.style.cssText = `
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 0;
        padding: 20px 24px;
        box-sizing: border-box;
      `;

      overlay.querySelector('.nlm-delete-sources-modal').appendChild(dupScanContainer);

      const threshold = 0.90;
      const groups = NLM.SourceDeduplicator.computeDuplicateGroups(sources, threshold);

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
                const title = it.source.title;
                const cb = overlay.querySelector(`#nlm-src-cb-${it.originalIndex}`);
                selectedSet.add(title);
                if (cb) cb.checked = true;
              }
            });
          });
          updateSelectAllState();
        },
        onClean: async (titlesToDelete) => {
          closeModal();
          try {
            await NLM.SourceDOM.executeBatchDeleteSequence(panel, titlesToDelete, (current, total, title) => {
              NLM.SourceDOM.showFloatingProgress(current, total, title);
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

    // 同步 Drive
    syncBtn.onclick = async () => {
      await batchSyncDriveSources(panel);
    };

    // 导出清单
    exportBtn.onclick = () => {
      const visibleSelectedTitles = listItems
        .filter(item => item.style.display !== 'none')
        .filter(item => item.querySelector('.nlm-item-cb').checked)
        .map(item => item.dataset.title);

      if (visibleSelectedTitles.length === 0) {
        alert('请先勾选需要导出的可见来源。');
        return;
      }

      const visibleSelectedSet = new Set(visibleSelectedTitles);
      const selectedSources = sources.filter(s => visibleSelectedSet.has(s.title));
      
      let md = `# NotebookLM Sources Export\n\n`;
      selectedSources.forEach((s, idx) => {
        md += `${idx + 1}. [${s.title}] (${s.icon})\n`;
      });

      navigator.clipboard.writeText(md).then(() => {
        alert(NLM.i18n.get('sourceOrganizerExportSuccess', [selectedSources.length.toString()]));
      }).catch(err => {
        console.error(LOG, '复制到剪贴板失败:', err);
        alert('复制失败，请在控制台查看输出。');
        console.log(md);
      });
    };

    // 合并来源
    mergeBtn.onclick = () => {
      const visibleSelectedTitles = listItems
        .filter(item => item.style.display !== 'none')
        .filter(item => item.querySelector('.nlm-item-cb').checked)
        .map(item => item.dataset.title);

      if (visibleSelectedTitles.length < 2) {
        alert('请至少勾选 2 个来源进行合并。');
        return;
      }

      const selectedSources = sources.filter(s => visibleSelectedTitles.includes(s.title));
      closeModal();
      NLM.SourceMerger.startMergeFlow(panel, selectedSources);
    };

    function applyFilters() {
      const q = searchInput.value.trim().toLowerCase();
      listItems.forEach((item, idx) => {
        const title = item.dataset.title.toLowerCase();
        const source = sources[idx];
        const type = NLM.SourceDOM.getSourceType(source);

        const matchesQuery = title.includes(q);
        const matchesType = activeFilterType === 'all' || type === activeFilterType;

        if (matchesQuery && matchesType) {
          item.style.display = '';
        } else {
          item.style.display = 'none';
        }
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
        if (activeFilterType !== 'all') {
          filterBtn.classList.add('active');
        } else {
          filterBtn.classList.remove('active');
        }
        applyFilters();
        filterDropdown.classList.add('nlm-hidden');
      };
    });

    listItems.forEach(item => {
      const cb = item.querySelector('.nlm-item-cb');
      const title = item.dataset.title;
      cb.onchange = () => {
        if (cb.checked) {
          selectedSet.add(title);
        } else {
          selectedSet.delete(title);
        }
        updateSelectAllState();
      };
    });

    selectAllCb.onchange = () => {
      const checked = selectAllCb.checked;
      listItems.forEach(item => {
        if (item.style.display !== 'none') {
          const cb = item.querySelector('.nlm-item-cb');
          cb.checked = checked;
          const title = item.dataset.title;
          if (checked) {
            selectedSet.add(title);
          } else {
            selectedSet.delete(title);
          }
        }
      });
      updateSelectAllState();
    };

    function updateSelectAllState() {
      const visibleItems = listItems.filter(item => item.style.display !== 'none');
      const visibleCbs = visibleItems.map(item => item.querySelector('.nlm-item-cb'));
      const visibleCheckedCount = visibleCbs.filter(cb => cb.checked).length;
      const visibleTotalCount = visibleItems.length;

      if (visibleTotalCount === 0 || visibleCheckedCount === 0) {
        selectAllCb.checked = false;
        selectAllCb.indeterminate = false;
      } else if (visibleCheckedCount === visibleTotalCount) {
        selectAllCb.checked = true;
        selectAllCb.indeterminate = false;
      } else {
        selectAllCb.checked = false;
        selectAllCb.indeterminate = true;
      }

      selectAllLabel.textContent = NLM.i18n.get('batchDeleteSelectedCount', [visibleCheckedCount.toString(), visibleTotalCount.toString()]);
      confirmDeleteBtn.textContent = NLM.i18n.get('batchDeleteConfirmBtn', [visibleCheckedCount.toString()]);
      
      if (visibleCheckedCount > 0) {
        confirmDeleteBtn.removeAttribute('disabled');
      } else {
        confirmDeleteBtn.setAttribute('disabled', 'true');
      }

      if (mergeBtn) {
        mergeBtn.style.display = visibleCheckedCount >= 2 ? 'inline-flex' : 'none';
      }
    }

    confirmDeleteBtn.onclick = async () => {
      const visibleSelectedTitles = listItems
        .filter(item => item.style.display !== 'none')
        .filter(item => item.querySelector('.nlm-item-cb').checked)
        .map(item => item.dataset.title);

      if (visibleSelectedTitles.length === 0) return;
      if (!confirm(NLM.i18n.get('batchDeleteConfirm'))) return;

      closeModal();

      try {
        await NLM.SourceDOM.executeBatchDeleteSequence(panel, visibleSelectedTitles, (current, total, title) => {
          NLM.SourceDOM.showFloatingProgress(current, total, title);
        });
      } catch (err) {
        console.error(LOG, '删除时遇到错误:', err);
        alert('部分删除失败，请刷新网页重试。');
      } finally {
        NLM.SourceDOM.hideFloatingProgress();
      }
    };
  }

  /**
   * 注入侧边栏增强操作组（工具条、搜索筛选框、标签胶囊栏）
   */
  function injectSidebarEnhancements(panel) {
    const collapseBtn = panel.querySelector('.toggle-source-panel-button, button[aria-label*="收起"], button[aria-label*="Collapse"], button[mattooltip*="收起"], button[mattooltip*="Collapse"]') ||
                        panel.parentElement?.querySelector('.toggle-source-panel-button, button[aria-label*="收起"], button[aria-label*="Collapse"], button[mattooltip*="收起"], button[mattooltip*="Collapse"]');
    
    let toolbar = document.querySelector('.nlm-sidebar-actions-toolbar');
    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.className = 'nlm-sidebar-actions-toolbar';
      toolbar.style.display = 'inline-flex';
      toolbar.style.width = 'auto';
      toolbar.style.gap = '4px';
      toolbar.style.alignItems = 'center';
      toolbar.style.margin = '0';
      toolbar.style.boxSizing = 'border-box';
      toolbar.innerHTML = `
        <button class="nlm-sidebar-action-btn nlm-sidebar-btn-tag-small" type="button" title="${NLM.i18n.get('sidebarBtnTagTitle') || '为当前勾选且可见的来源打标签或批量重命名'}" style="height: 24px; padding: 0 6px; font-size: 11px; font-weight: 500; border: 1px solid rgba(59, 130, 246, 0.4); border-radius: 6px; background: rgba(59, 130, 246, 0.08); color: #3b82f6; cursor: pointer; display: flex; align-items: center; gap: 3px; box-shadow: none; line-height: 1; font-family: inherit; white-space: nowrap;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 11px; height: 11px; flex-shrink: 0;">
            <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path>
            <line x1="7" y1="7" x2="7.01" y2="7"></line>
          </svg>
          <span>${NLM.i18n.get('sidebarBtnTag') || '标签'}</span>
        </button>

        <button class="nlm-sidebar-action-btn nlm-sidebar-btn-delete-small" type="button" title="删除当前勾选且可见的来源" style="height: 24px; padding: 0 6px; font-size: 11px; font-weight: 500; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 6px; background: rgba(239, 68, 68, 0.08); color: #ef4444; cursor: pointer; display: flex; align-items: center; gap: 3px; box-shadow: none; line-height: 1; font-family: inherit; white-space: nowrap;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 11px; height: 11px; flex-shrink: 0;">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
          <span>删除</span>
        </button>

        <button class="nlm-sidebar-action-btn nlm-sidebar-btn-export-small" type="button" title="导出当前勾选且可见的来源清单" style="height: 24px; padding: 0 6px; font-size: 11px; font-weight: 500; border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 6px; background: rgba(16, 185, 129, 0.08); color: #10b981; cursor: pointer; display: flex; align-items: center; gap: 3px; box-shadow: none; line-height: 1; font-family: inherit; white-space: nowrap;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 11px; height: 11px; flex-shrink: 0;">
            <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>
          </svg>
          <span>导出</span>
        </button>

        <button class="nlm-sidebar-action-btn nlm-sidebar-btn-merge-small" type="button" title="合并当前勾选且可见的来源" style="height: 24px; padding: 0 6px; font-size: 11px; font-weight: 500; border: 1px solid rgba(139, 92, 246, 0.4); border-radius: 6px; background: rgba(139, 92, 246, 0.08); color: #8b5cf6; cursor: pointer; display: flex; align-items: center; gap: 3px; box-shadow: none; line-height: 1; font-family: inherit; white-space: nowrap;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 11px; height: 11px; flex-shrink: 0;">
            <path d="M8 6L12 2L16 6"/>
            <path d="M12 2V8"/>
            <path d="M4 14C4 14 4 10 8 10"/>
            <path d="M20 14C20 14 20 10 16 10"/>
            <path d="M8 10H16"/>
            <path d="M4 14V20C4 21 5 22 6 22H18C19 22 20 21 20 20V14"/>
          </svg>
          <span>合并</span>
        </button>
      `;

      let injected = false;
      if (collapseBtn && collapseBtn.parentElement) {
        const collapseContainer = collapseBtn.parentElement;
        collapseContainer.style.display = 'inline-flex';
        collapseContainer.style.alignItems = 'center';
        collapseContainer.style.gap = '4px';
        if (toolbar.parentElement !== collapseContainer) {
          collapseContainer.insertBefore(toolbar, collapseBtn);
        }
        injected = true;
      }

      if (!injected) {
        const addSourceBtn = NLM.SourceDOM.findAddSourceButton();
        if (addSourceBtn) {
          const buttonRow = addSourceBtn.closest('.button-row') || addSourceBtn.parentElement;
          if (buttonRow) {
            toolbar.style.margin = '10px 0';
            toolbar.style.width = '100%';
            toolbar.style.justifyContent = 'space-around';
            if (toolbar.parentElement !== buttonRow.parentNode) {
              if (buttonRow.nextSibling) {
                buttonRow.parentNode.insertBefore(toolbar, buttonRow.nextSibling);
              } else {
                buttonRow.parentNode.appendChild(toolbar);
              }
            }
            injected = true;
          }
        }
      }

      if (!injected) {
        toolbar.remove();
        return;
      }

      const tagBtn = toolbar.querySelector('.nlm-sidebar-btn-tag-small');
      const deleteBtn = toolbar.querySelector('.nlm-sidebar-btn-delete-small');
      const exportBtn = toolbar.querySelector('.nlm-sidebar-btn-export-small');
      const mergeBtn = toolbar.querySelector('.nlm-sidebar-btn-merge-small');

      if (tagBtn) {
        tagBtn.onclick = () => NLM.SourceTagManager.showTagManagerModal(panel);
      }

      if (deleteBtn) {
        deleteBtn.onclick = async () => {
          const visibleSelected = getVisibleSelectedSources(panel);
          if (visibleSelected.length === 0) {
            alert('请先勾选需要删除的可见来源。');
            return;
          }

          if (!confirm(`确定要批量物理删除当前已勾选的 ${visibleSelected.length} 个来源吗？此操作不可撤销。`)) {
            return;
          }

          const titlesToDelete = visibleSelected.map(s => s.title);
          try {
            await NLM.SourceDOM.executeBatchDeleteSequence(panel, titlesToDelete, (current, total, title) => {
              NLM.SourceDOM.showFloatingProgress(current, total, title);
            });
          } catch (err) {
            console.error(LOG, '删除时遇到错误:', err);
            alert('部分删除失败，请刷新网页重试。');
          } finally {
            NLM.SourceDOM.hideFloatingProgress();
            NLM.SourceTagManager.injectSidebarTagBar(panel, () => applySidebarCombinedFilters(panel));
          }
        };
      }

      if (exportBtn) {
        exportBtn.onclick = () => {
          const visibleSelected = getVisibleSelectedSources(panel);
          if (visibleSelected.length === 0) {
            alert('请先勾选需要导出的可见来源。');
            return;
          }

          let md = `# NotebookLM Sources Export\n\n`;
          visibleSelected.forEach((s, idx) => {
            md += `${idx + 1}. [${s.title}] (${s.icon})\n`;
          });

          navigator.clipboard.writeText(md).then(() => {
            if (NLM.DOM && typeof NLM.DOM.showToast === 'function') {
              NLM.DOM.showToast(`✓ 已成功导出 ${visibleSelected.length} 个来源并复制到剪贴板`);
            }
          }).catch(err => {
            console.error(LOG, '复制到剪贴板失败:', err);
            alert('复制失败，请在控制台查看输出。');
            console.log(md);
          });
        };
      }

      if (mergeBtn) {
        mergeBtn.onclick = () => {
          const visibleSelected = getVisibleSelectedSources(panel);
          if (visibleSelected.length < 2) {
            alert('请至少勾选 2 个可见来源进行合并。');
            return;
          }
          NLM.SourceMerger.startMergeFlow(panel, visibleSelected);
        };
      }
    }

    // 注入侧边栏搜索框与清除按钮
    if (!panel.querySelector('.nlm-sidebar-search-container')) {
      const addSourceBtnForSearch = NLM.SourceDOM.findAddSourceButton();
      if (addSourceBtnForSearch) {
        const buttonRow = addSourceBtnForSearch.closest('.button-row') || addSourceBtnForSearch.parentElement;
        if (buttonRow) {
          const searchContainer = document.createElement('div');
          searchContainer.className = 'nlm-sidebar-search-container';
          searchContainer.innerHTML = `
            <input type="search" class="nlm-sidebar-search-input" placeholder="来源筛选...">
            <button class="nlm-sidebar-search-clear" type="button" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          `;
          buttonRow.parentNode.insertBefore(searchContainer, buttonRow);

          const searchInput = searchContainer.querySelector('.nlm-sidebar-search-input');
          const searchClear = searchContainer.querySelector('.nlm-sidebar-search-clear');

          searchInput.addEventListener('input', () => {
            const q = searchInput.value.trim().toLowerCase();
            searchClear.style.display = q ? 'flex' : 'none';
            applySidebarCombinedFilters(panel);
          });

          searchClear.addEventListener('click', () => {
            searchInput.value = '';
            searchClear.style.display = 'none';
            applySidebarCombinedFilters(panel);
            searchInput.focus();
          });
        }
      }
    }

    // 注入标签胶囊栏
    NLM.SourceTagManager.injectSidebarTagBar(panel, () => applySidebarCombinedFilters(panel));

    // 联动原生全选
    bindNativeSelectAllListener(panel);

    // 监听侧边栏宽度
    if (typeof ResizeObserver !== 'undefined' && panel && !panel._nlmResizeObserved) {
      panel._nlmResizeObserved = true;
      const observer = new ResizeObserver(entries => {
        for (const entry of entries) {
          const width = entry.contentRect.width;
          const currentToolbar = document.querySelector('.nlm-sidebar-actions-toolbar');
          const searchContainer = panel.querySelector('.nlm-sidebar-search-container');
          const tagBar = panel.querySelector('.nlm-sidebar-tag-bar');
          
          if (width > 0 && width < 150) {
            if (currentToolbar) currentToolbar.classList.add('nlm-hidden-collapsed');
            if (searchContainer) searchContainer.classList.add('nlm-hidden-collapsed');
            if (tagBar) tagBar.classList.add('nlm-hidden-collapsed');
          } else if (width >= 150) {
            if (currentToolbar) currentToolbar.classList.remove('nlm-hidden-collapsed');
            if (searchContainer) searchContainer.classList.remove('nlm-hidden-collapsed');
            if (tagBar) tagBar.classList.remove('nlm-hidden-collapsed');
          }
        }
      });
      observer.observe(panel);
    }
  }

  function scanAndInject() {
    const panel = NLM.SourceDOM.findPanelContainer();
    if (!panel || panel.offsetWidth === 0) {
      const oldToolbar = document.querySelector('.nlm-sidebar-actions-toolbar');
      if (oldToolbar) oldToolbar.remove();
      
      const oldDeleteBtn = document.querySelector('.nlm-delete-sources-btn');
      if (oldDeleteBtn) oldDeleteBtn.remove();
      
      const oldSearchContainer = document.querySelector('.nlm-sidebar-search-container');
      if (oldSearchContainer) oldSearchContainer.remove();

      const oldTagBar = document.querySelector('.nlm-sidebar-tag-bar');
      if (oldTagBar) oldTagBar.remove();
      return;
    }

    injectSidebarEnhancements(panel);
    NLM.SourceTagManager.decorateSourceCardsWithTags(panel);
    
    const oldDeleteBtn = document.querySelector('.nlm-delete-sources-btn');
    if (oldDeleteBtn) oldDeleteBtn.remove();
  }

  function init() {
    if (isInitialized) return;

    scanAndInject();

    let debounceTimer;
    observer = new MutationObserver(() => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (isInitialized) {
          scanAndInject();
        }
      }, 300);
    });

    const targetNode = document.body || document.documentElement;
    observer.observe(targetNode, { childList: true, subtree: true });
    
    isInitialized = true;
    console.log(LOG, '✅ 模块已成功启动');
  }

  function destroy() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }

    document.querySelectorAll('.nlm-header-actions').forEach(el => el.remove());
    document.querySelectorAll('.nlm-delete-sources-modal-overlay').forEach(el => el.remove());
    document.querySelectorAll('.nlm-sidebar-search-container').forEach(el => el.remove());
    document.querySelectorAll('.nlm-sidebar-tag-bar').forEach(el => el.remove());
    document.querySelectorAll('.nlm-sidebar-actions-toolbar').forEach(el => el.remove());
    document.querySelectorAll('.nlm-sidebar-toast').forEach(el => el.remove());
    document.querySelectorAll('.nlm-card-tag-dots-container').forEach(el => el.remove());
    document.querySelectorAll('.nlm-global-tag-bubble').forEach(el => el.remove());

    document.querySelectorAll('.single-source-container').forEach(card => {
      card.classList.remove('nlm-source-hidden');
      if (card.dataset && card.dataset.nlmRealTitle) {
        const titleContainer = card.querySelector('.source-title');
        if (titleContainer) {
          const span = titleContainer.querySelector('span') || titleContainer;
          span.textContent = card.dataset.nlmRealTitle;
        }
        delete card.dataset.nlmRealTitle;
      }
    });

    isInitialized = false;
    console.log(LOG, '❌ 模块已成功注销');
  }

  return {
    init,
    destroy,
    autoUploadMergedText: (panel, title, content) => NLM.SourceMerger.autoUploadMergedText(panel, title, content),
    findPanelContainer: () => NLM.SourceDOM.findPanelContainer(),
    getVisibleSources: (panel) => NLM.SourceDOM.getVisibleSources(panel),
    showDeleteSourcesModal,
    applySidebarCombinedFilters
  };
})();
