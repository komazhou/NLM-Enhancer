/**
 * NLM Enhancer - 来源查重与相似度比对模块
 * 计算来源标题 Levenshtein 相似度并聚类重复文件组，提供智能查重视图与批量标记
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SourceDeduplicator = (() => {
  const LOG = '[NLM SourceDeduplicator]';

  if (window.self !== window.top) {
    return {};
  }

  function normalizeTitleForDeduplication(title) {
    if (!title) return '';
    let t = title.trim().toLowerCase();
    t = t.replace(/\.(pdf|docx|doc|txt|epub|m4a|mp3|wav|mp4|md|xls|xlsx|csv)$/i, '');
    t = t.replace(/\s*[\(\（]\d+[\)\）]$/, '');
    t = t.replace(/\s*-\s*(副本|copy)$/i, '');
    t = t.replace(/\s*[\(\（](副本|copy)[\)\）]$/i, '');
    return t.trim();
  }

  function getTitleSimilarity(s1, s2) {
    if (!s1 || !s2) return 0;
    s1 = s1.trim().toLowerCase();
    s2 = s2.trim().toLowerCase();
    if (s1 === s2) return 1.0;

    const len1 = s1.length;
    const len2 = s2.length;
    const maxLen = Math.max(len1, len2);
    if (maxLen === 0) return 1.0;

    const dp = Array.from({ length: len1 + 1 }, () => new Array(len2 + 1).fill(0));
    for (let i = 0; i <= len1; i++) dp[i][0] = i;
    for (let j = 0; j <= len2; j++) dp[0][j] = j;

    for (let i = 1; i <= len1; i++) {
      for (let j = 1; j <= len2; j++) {
        const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + cost
        );
      }
    }
    
    const distance = dp[len1][len2];
    return 1.0 - distance / maxLen;
  }

  function computeDuplicateGroups(sources, threshold = 0.90) {
    const remaining = sources.map((s, idx) => ({ ...s, originalIndex: idx }));
    const groups = [];

    while (remaining.length > 0) {
      const primary = remaining.shift();
      const groupItems = [primary];

      for (let i = remaining.length - 1; i >= 0; i--) {
        const candidate = remaining[i];
        const similarity = getTitleSimilarity(primary.title, candidate.title);
        if (similarity >= threshold) {
          remaining.splice(i, 1);
          groupItems.push(candidate);
        }
      }

      if (groupItems.length > 1) {
        groupItems.sort((a, b) => a.originalIndex - b.originalIndex);

        const items = groupItems.map((item, idx) => {
          const sim = getTitleSimilarity(primary.title, item.title);
          return {
            source: item,
            similarity: sim,
            isNewest: idx === 0,
            isOldest: idx === groupItems.length - 1,
            originalIndex: item.originalIndex,
            action: 'keep'
          };
        });

        const secondarySimilarities = items
          .filter(it => it.originalIndex !== primary.originalIndex)
          .map(it => it.similarity);
        const maxSim = secondarySimilarities.length > 0 ? Math.max(...secondarySimilarities) : 1.0;

        groups.push({
          id: `nlm-group-${groups.length}`,
          title: primary.title,
          maxSimilarity: maxSim,
          items: items
        });
      }
    }

    return groups;
  }

  function renderDupResultsView(dupScanContainer, groups, sources, mainBody, mainFooter, options = {}) {
    let currentStrategy = 'oldest';

    function applyStrategyToGroups(strat) {
      groups.forEach(g => {
        g.items.forEach(it => {
          if (strat === 'oldest') {
            it.action = it.isOldest ? 'keep' : 'remove';
          } else {
            it.action = it.isNewest ? 'keep' : 'remove';
          }
        });
      });
    }

    applyStrategyToGroups(currentStrategy);

    function getRemovableCount() {
      let count = 0;
      groups.forEach(g => {
        g.items.forEach(it => {
          if (it.action === 'remove') count++;
        });
      });
      return count;
    }

    function updateResultsHTML() {
      const removableCount = getRemovableCount();
      
      dupScanContainer.innerHTML = `
        <div class="nlm-dup-results-view">
          <div class="nlm-dup-results-summary">
            <div class="nlm-dup-summary-pill">${NLM.i18n.get('dupScanFastMode')}</div>
            <div class="nlm-dup-summary-text">
              ${NLM.i18n.get('dupScanResultsSummary').replace('{0}', groups.length.toString()).replace('{1}', removableCount.toString())}
            </div>
          </div>

          <div class="nlm-dup-strategy-selector">
            <div class="strategy-label">${NLM.i18n.get('dupScanStrategyLabel')}</div>
            <div class="strategy-buttons">
              <button class="nlm-strat-btn ${currentStrategy === 'oldest' ? 'active' : ''}" data-strategy="oldest">
                ${NLM.i18n.get('dupScanStratOldest')}
              </button>
              <button class="nlm-strat-btn ${currentStrategy === 'newest' ? 'active' : ''}" data-strategy="newest">
                ${NLM.i18n.get('dupScanStratNewest')}
              </button>
            </div>
          </div>

          <div class="nlm-dup-groups-list">
            ${groups.map(g => {
              const percentage = Math.round(g.maxSimilarity * 100);
              return `
                <div class="nlm-dup-group-item expanded" id="${g.id}">
                  <div class="nlm-dup-group-header">
                    <svg class="nlm-dup-group-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="9 18 15 12 9 6"></polyline>
                    </svg>
                    <span class="nlm-dup-group-title-text" title="${g.title.replace(/"/g, '&quot;')}">${g.title}</span>
                    <span class="nlm-dup-group-badge similarity-badge">${percentage}% ${NLM.i18n.get('dupSimilarity')}</span>
                    <span class="nlm-dup-group-badge">${g.items.length} ${NLM.i18n.get('dupSourcesCount')}</span>
                  </div>
                  <div class="nlm-dup-group-details">
                    ${g.items.map(it => {
                      const isKeep = it.action === 'keep';
                      const tagHtml = it.isNewest 
                        ? `<span class="nlm-dup-sub-tag tag-newest">${NLM.i18n.get('dupTagNewest')}</span>`
                        : (it.isOldest ? `<span class="nlm-dup-sub-tag tag-oldest">${NLM.i18n.get('dupTagOldest')}</span>` : '');
                      const simPercentage = Math.round(it.similarity * 100);
                      const simHtml = it.similarity < 1.0 
                        ? `<span class="nlm-dup-sub-similarity">(${simPercentage}% ${NLM.i18n.get('dupSimilarity')})</span>` 
                        : '';
                      
                      return `
                        <div class="nlm-dup-sub-item ${isKeep ? 'action-keep' : 'action-remove'}" data-index="${it.originalIndex}">
                          <div class="nlm-dup-sub-radio">
                            <div class="nlm-dup-sub-dot"></div>
                          </div>
                          <span class="nlm-dup-sub-title" title="${it.source.title.replace(/"/g, '&quot;')}">${it.source.title}</span>
                          ${tagHtml}
                          ${simHtml}
                        </div>
                      `;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <div class="nlm-delete-sources-modal-footer" style="padding: 12px 0 0 0; border-top: 1px solid rgba(0,0,0,0.06); display: flex; justify-content: space-between; gap: 12px; flex-shrink: 0; box-sizing: border-box;">
            <button class="nlm-btn-secondary nlm-dup-rescan-btn" type="button" style="display: none;">${NLM.i18n.get('dupScanBtnRescan')}</button>
            <div style="flex: 1;"></div>
            <button class="nlm-btn-secondary nlm-dup-back-to-main-btn" type="button">${NLM.i18n.get('dupScanBtnBackToMain')}</button>
            <button class="nlm-btn-destructive nlm-dup-clean-selected-btn" type="button">
              ${NLM.i18n.get('dupScanBtnClean').replace('{0}', removableCount.toString())}
            </button>
          </div>
        </div>
      `;

      bindResultsEvents();
    }

    function bindResultsEvents() {
      const headers = dupScanContainer.querySelectorAll('.nlm-dup-group-header');
      headers.forEach(h => {
        h.onclick = () => {
          const item = h.closest('.nlm-dup-group-item');
          item.classList.toggle('expanded');
        };
      });

      const stratBtns = dupScanContainer.querySelectorAll('.nlm-strat-btn');
      stratBtns.forEach(btn => {
        btn.onclick = () => {
          currentStrategy = btn.dataset.strategy;
          applyStrategyToGroups(currentStrategy);
          updateResultsHTML();
        };
      });

      const subItems = dupScanContainer.querySelectorAll('.nlm-dup-sub-item');
      subItems.forEach(sub => {
        sub.onclick = () => {
          const originalIndex = parseInt(sub.dataset.index, 10);
          const groupItem = sub.closest('.nlm-dup-group-item');
          const groupObj = groups.find(g => g.id === groupItem.id);
          if (!groupObj) return;

          groupObj.items.forEach(it => {
            if (it.originalIndex === originalIndex) {
              it.action = 'keep';
            } else {
              it.action = 'remove';
            }
          });

          updateResultsHTML();
        };
      });

      const rescanBtn = dupScanContainer.querySelector('.nlm-dup-rescan-btn');
      if (rescanBtn) {
        rescanBtn.onclick = () => {
          const threshold = 0.90;
          const newGroups = computeDuplicateGroups(sources, threshold);
          renderDupResultsView(dupScanContainer, newGroups, sources, mainBody, mainFooter, options);
        };
      }

      const backToMainBtn = dupScanContainer.querySelector('.nlm-dup-back-to-main-btn');
      backToMainBtn.onclick = () => {
        if (options.onBack) {
          options.onBack(groups);
        }
        dupScanContainer.remove();
        mainBody.style.display = '';
        mainFooter.style.display = '';
      };

      const cleanSelectedBtn = dupScanContainer.querySelector('.nlm-dup-clean-selected-btn');
      cleanSelectedBtn.onclick = async () => {
        const titlesToDelete = [];
        groups.forEach(g => {
          g.items.forEach(it => {
            if (it.action === 'remove') {
              titlesToDelete.push(it.source.title);
            }
          });
        });

        if (titlesToDelete.length === 0) {
          alert(NLM.i18n.get('dupNoDuplicatesFound'));
          return;
        }

        if (!confirm(NLM.i18n.get('dupCleanConfirm').replace('{0}', titlesToDelete.length.toString()))) {
          return;
        }

        if (options.onClean) {
          options.onClean(titlesToDelete);
        }
      };
    }

    updateResultsHTML();
  }

  return {
    normalizeTitleForDeduplication,
    getTitleSimilarity,
    computeDuplicateGroups,
    renderDupResultsView
  };
})();
