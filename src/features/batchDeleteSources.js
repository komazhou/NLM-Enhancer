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
   * 触发 Google Drive 原生同步刷新 (优先 RPC 静默同步，兜底 DOM 模拟点击)
   */
  async function batchSyncDriveSources(panel) {
    const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const currentNotebookId = currentMatch ? currentMatch[1] : null;

    if (currentNotebookId && NLM.Rpc?.syncDriveSources && NLM.Rpc?.getNotebookSources) {
      try {
        if (NLM.DOM?.showToast) {
          NLM.DOM.showToast('正在检测 Google Drive 文档更新状态...', window.innerWidth / 2, 100, true);
        }
        const sources = await NLM.Rpc.getNotebookSources(currentNotebookId);
        const driveSources = sources.filter(s => s.typeCode === 2 || s.typeCode === 4 || s.typeCode === 5 || s.typeCode === 6);
        let targetIds = (driveSources.length > 0 ? driveSources : sources).map(s => s.id);

        if (NLM.Rpc.checkDriveStaleness && targetIds.length > 0) {
          const status = await NLM.Rpc.checkDriveStaleness(currentNotebookId, targetIds);
          if (status.staleIds.length === 0 && status.freshIds.length > 0) {
            const msg = `✓ 全部 ${status.freshIds.length} 个 Drive 文档均为最新，无需同步`;
            if (NLM.DOM?.showToast) NLM.DOM.showToast(msg, window.innerWidth / 2, 100, true);
            else alert(msg);
            return;
          }
          if (status.staleIds.length > 0) {
            targetIds = status.staleIds;
            if (NLM.DOM?.showToast) {
              NLM.DOM.showToast(`发现 ${targetIds.length} 个已更新 Drive 文档，正在精准同步...`, window.innerWidth / 2, 100, true);
            }
          }
        }

        const res = await NLM.Rpc.syncDriveSources(currentNotebookId, targetIds);
        if (res && res.success) {
          const msg = `✓ Google Drive 来源已成功同步刷新 (${res.count} 个)`;
          if (NLM.DOM?.showToast) NLM.DOM.showToast(msg, window.innerWidth / 2, 100, true);
          else alert(msg);
          return;
        }
      } catch (err) {
        console.warn(LOG, 'RPC Drive 同步失败，回退至 DOM 模拟:', err);
      }
    }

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
      alert(NLM.i18n.get('sourceOrganizerSyncNoDrive') || '未检测到可同步的 Google Drive 来源');
      return;
    }

    syncButtons.forEach(btn => NLM.SourceDOM.simulateClick(btn));
    alert(NLM.i18n.get('sourceOrganizerSyncStarted') || '已触发 Google Drive 来源同步');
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
   * 弹出来源管理与批量删除模态窗 (委派给独立视图组件 SourceDeleteModal)
   */
  function showDeleteSourcesModal(panel, sources) {
    if (NLM.SourceDeleteModal?.show) {
      NLM.SourceDeleteModal.show(panel, sources);
    } else {
      console.error(LOG, 'NLM.SourceDeleteModal 未就绪');
    }
  }

  /**
   * 批量导出当前笔记本全部来源正文 (RPC 优先，优雅降级清单导出)
   */
  async function exportAllSourcesFullText(panel) {
    const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const notebookId = currentMatch ? currentMatch[1] : null;

    if (!notebookId || !NLM.Rpc?.exportAllSources) {
      exportSourceListToClipboard(panel);
      return;
    }

    const cleanTitle = NLM.ExportParser?.getCleanNotebookTitle ? NLM.ExportParser.getCleanNotebookTitle('笔记本') : 'NotebookLM';
    if (NLM.DOM?.showToast) {
      NLM.DOM.showToast('⌛ 正在打包拉取全部来源正文...', window.innerWidth / 2, 100, true);
    }

    try {
      const sourcesData = await NLM.Rpc.exportAllSources(notebookId);
      if (!sourcesData || sourcesData.length === 0) {
        alert('当前笔记本暂无可导出的来源。');
        return;
      }

      const dateStr = new Date().toLocaleString();
      let fullMd = `# ${cleanTitle} - 全部来源汇编\n\n`;
      fullMd += `* 导出时间：${dateStr}\n`;
      fullMd += `* 来源总数：${sourcesData.length} 篇\n\n---\n\n`;

      sourcesData.forEach((s, idx) => {
        fullMd += `## ${idx + 1}. ${s.title}\n\n`;
        fullMd += `${s.content || '(无正文或非文本格式)'}\n\n`;
        fullMd += `---\n\n`;
      });

      const safeFilename = NLM.ExportParser?.sanitizeFilename ? NLM.ExportParser.sanitizeFilename(cleanTitle) : 'sources';
      const dateFile = new Date().toISOString().slice(0, 10);
      if (NLM.ExportParser?.downloadBlob) {
        NLM.ExportParser.downloadBlob(fullMd, `${safeFilename}_全部来源正文_${dateFile}.md`, 'text/markdown;charset=utf-8');
      }
      if (NLM.DOM?.showToast) {
        NLM.DOM.showToast(`✓ 已成功打包导出 ${sourcesData.length} 篇来源正文`, window.innerWidth / 2, 100, true);
      }
    } catch (err) {
      console.warn(LOG, '导出全部来源正文异常，降级复制清单:', err);
      exportSourceListToClipboard(panel);
    }
  }

  /**
   * 复制当前勾选且可见的来源清单到剪贴板
   */
  function exportSourceListToClipboard(panel) {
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
      if (NLM.DOM?.showToast) {
        NLM.DOM.showToast(`✓ 已成功导出 ${visibleSelected.length} 个来源并复制到剪贴板`, window.innerWidth / 2, 100, true);
      } else {
        alert(`已成功导出 ${visibleSelected.length} 个来源并复制到剪贴板`);
      }
    }).catch(err => {
      console.error(LOG, '复制到剪贴板失败:', err);
      alert('复制失败，请在控制台查看输出。');
    });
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
      toolbar.style.gap = '3px';
      toolbar.style.flexWrap = 'wrap';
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

        <button class="nlm-sidebar-action-btn nlm-sidebar-btn-sync-small" type="button" title="检测并同步已更新的 Google Drive 来源" style="height: 24px; padding: 0 5px; font-size: 11px; font-weight: 500; border: 1px solid rgba(14, 165, 233, 0.4); border-radius: 6px; background: rgba(14, 165, 233, 0.08); color: #0284c7; cursor: pointer; display: flex; align-items: center; gap: 3px; box-shadow: none; line-height: 1; font-family: inherit; white-space: nowrap;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 11px; height: 11px; flex-shrink: 0;">
            <path d="M21.5 2v6h-6"/>
            <path d="M2.5 22v-6h6"/>
            <path d="M2 11.5a10 10 0 0 1 18.8-4.3L21.5 8"/>
            <path d="M22 12.5a10 10 0 0 1-18.8 4.2L2.5 16"/>
          </svg>
          <span>同步</span>
        </button>

        <button class="nlm-sidebar-action-btn nlm-sidebar-btn-import-small" type="button" title="批量导入 URL / Sitemap 或当前窗口标签页" style="height: 24px; padding: 0 5px; font-size: 11px; font-weight: 500; border: 1px solid rgba(13, 148, 136, 0.4); border-radius: 6px; background: rgba(13, 148, 136, 0.08); color: #0d9488; cursor: pointer; display: flex; align-items: center; gap: 3px; box-shadow: none; line-height: 1; font-family: inherit; white-space: nowrap;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 11px; height: 11px; flex-shrink: 0;">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          <span>导入</span>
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
      const syncBtn = toolbar.querySelector('.nlm-sidebar-btn-sync-small');
      const importBtn = toolbar.querySelector('.nlm-sidebar-btn-import-small');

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
          const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
          const currentNotebookId = currentMatch ? currentMatch[1] : null;

          if (currentNotebookId && NLM.Rpc?.deleteSources && NLM.Rpc?.getNotebookSources) {
            try {
              const allRpcSources = await NLM.Rpc.getNotebookSources(currentNotebookId);
              const matchedIds = allRpcSources.filter(s => {
                const sTitle = (s.title || '').trim().toLowerCase();
                return titlesToDelete.some(t => {
                  const ct = t.trim().toLowerCase();
                  return sTitle === ct || (ct && sTitle && (sTitle.startsWith(ct) || ct.startsWith(sTitle)));
                });
              }).map(s => s.id);

              if (matchedIds.length > 0) {
                if (NLM.SourceDOM?.showFloatingProgress) {
                  NLM.SourceDOM.showFloatingProgress(matchedIds.length, matchedIds.length, `正在通过 RPC 静默删除 ${matchedIds.length} 个来源...`);
                }
                await NLM.Rpc.deleteSources(matchedIds, currentNotebookId);
                if (NLM.SourceDOM?.hideFloatingProgress) NLM.SourceDOM.hideFloatingProgress();
                if (NLM.DOM?.showToast) {
                  NLM.DOM.showToast(`✓ 已成功批量删除 ${matchedIds.length} 个来源！`, window.innerWidth / 2, 100, true);
                }
                NLM.SourceTagManager.injectSidebarTagBar(panel, () => applySidebarCombinedFilters(panel));
                return;
              }
            } catch (rpcErr) {
              console.warn(LOG, 'RPC 批量直删受阻，优雅回退至 DOM 模拟:', rpcErr);
            }
          }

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
        exportBtn.onclick = () => exportAllSourcesFullText(panel);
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

      if (syncBtn) {
        syncBtn.onclick = () => batchSyncDriveSources(panel);
      }

      if (importBtn) {
        importBtn.onclick = () => NLM.BatchImportModal?.show?.();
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

    document.querySelectorAll('.single-source-container, .nlm-source-card-item').forEach(card => {
      card.classList.remove('nlm-source-hidden', 'nlm-source-card-item');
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
    applySidebarCombinedFilters,
    batchSyncDriveSources,
    exportAllSourcesFullText
  };
})();
