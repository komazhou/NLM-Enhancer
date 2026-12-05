/**
 * NLM Enhancer - 版本更新提示模块
 */

(function() {
  const LOG = '[NLM Update]';

  // 1. 顶层窗口防御
  if (window.self !== window.top) {
    return;
  }

  const NLM = window.NLM || {};
  const i18n = NLM.i18n;

  /**
   * 显示更新日志弹窗
   * @param {string} version 版本号
   */
  function showUpdateModal(version) {
    if (document.querySelector('.nlm-update-notice-overlay')) {
      return;
    }

    // 独立专用弹窗容器，绝不附加 .nlm-modal-overlay 以免样式冲突或透明遮罩卡死页面
    const overlay = document.createElement('div');
    overlay.className = 'nlm-update-notice-overlay';

    const defaultIcons = ['🛠️', '📮', '💡', '🏷️', '💾'];
    let itemsHtml = '';
    for (let i = 1; i <= 5; i++) {
      const titleKey = `updateFeature${i}`;
      const descKey = `updateFeature${i}Desc`;
      const title = i18n ? i18n.get(titleKey) : chrome.i18n.getMessage(titleKey);
      const desc = i18n ? i18n.get(descKey) : chrome.i18n.getMessage(descKey);
      if (!title || title === titleKey || !desc || desc === descKey) continue;

      itemsHtml += `
        <div class="nlm-feature-item" style="display: flex; gap: 12px; margin-bottom: 16px;">
          <div class="nlm-feature-icon" style="font-size: 18px;">${defaultIcons[i - 1] || '✨'}</div>
          <div class="nlm-feature-text">
            <strong class="nlm-update-feature-title" style="font-size: 14px;">${title}</strong>
            <p class="nlm-update-feature-desc" style="margin-top: 4px; font-size: 12px; line-height: 1.5; color: #5f6368;">
              ${desc}
            </p>
          </div>
        </div>`;
    }

    const rawTitle = i18n ? i18n.get('updateTitle') : chrome.i18n.getMessage('updateTitle');
    const displayTitle = (rawTitle || '版本更新 (v[VERSION])').replace('[VERSION]', version);
    const btnText = (i18n ? i18n.get('updateBtn') : chrome.i18n.getMessage('updateBtn')) || '知道了';

    overlay.innerHTML = `
      <div class="nlm-update-modal">
        <div class="nlm-modal-header" style="display:flex; justify-content:space-between; align-items:center;">
          <div class="nlm-modal-title">
            <span>${displayTitle}</span>
          </div>
          <button type="button" class="nlm-modal-close" id="nlmUpdateClose" title="关闭" style="cursor:pointer; background:transparent; border:none; font-size:18px; line-height:1; color:#5f6368; padding:4px 8px;">✕</button>
        </div>
        <div class="nlm-modal-body">
          <div class="nlm-update-content">
            ${itemsHtml}
          </div>
          <div class="nlm-modal-actions" style="margin-top: 24px;">
            <button class="nlm-btn-primary" id="nlmGotIt" style="width:100%; height:36px; border-radius:18px; border:none; background:#1a73e8; color:#fff; font-size:13px; font-weight:500; cursor:pointer;">
              ${btnText}
            </button>
          </div>
        </div>
      </div>
    `;

    const closeModal = () => {
      window.removeEventListener('keydown', onKeydown);
      overlay.remove();
      chrome.storage.local.remove('nlmPendingUpdate').catch(() => {});
    };

    const onKeydown = (e) => {
      if (e.key === 'Escape') closeModal();
    };

    overlay.onclick = (e) => {
      if (e.target === overlay) closeModal();
    };

    document.body.appendChild(overlay);

    // 确保弹窗一旦挂载，立即消费并清除更新待定标记，杜绝死循环或刷新重现遮罩
    chrome.storage.local.remove('nlmPendingUpdate').catch(() => {});

    const btn = overlay.querySelector('#nlmGotIt');
    if (btn) btn.onclick = closeModal;

    const closeBtn = overlay.querySelector('#nlmUpdateClose');
    if (closeBtn) closeBtn.onclick = closeModal;

    window.addEventListener('keydown', onKeydown);
  }

  /**
   * 等待页面主容器就绪并完成 Hydration 缓冲，确保不被 Angular 路由渲染打断
   */
  function waitPageStableAndRun(callback) {
    let resolved = false;
    const finish = () => {
      if (resolved) return;
      resolved = true;
      callback();
    };

    let attempts = 0;
    const check = () => {
      if (resolved) return;
      // 必须等到主应用实际内容区域（卡片网格、对话区、顶部行）出现，严禁仅以早期静态 header 为准
      const contentReady = document.querySelector('.projects-grid, .projects-list, .chat-viewport, .chat-panel, .projects-header-row, .my-projects-container');
      if (contentReady) {
        // 留出 1500ms 缓冲，确保 Angular 初始数据渲染与聚焦彻底完成
        setTimeout(finish, 1500);
      } else if (attempts++ < 30) {
        setTimeout(check, 300);
      } else {
        // 超时兜底触发
        setTimeout(finish, 1000);
      }
    };

    // 最长 6000ms 兜底保护
    setTimeout(finish, 6000);
    check();
  }

  /**
   * 初始化检查
   */
  async function init() {
    try {
      const { nlmPendingUpdate } = await chrome.storage.local.get('nlmPendingUpdate');
      const currentVersion = chrome.runtime.getManifest().version;

      if (nlmPendingUpdate === currentVersion) {
        waitPageStableAndRun(() => {
          showUpdateModal(currentVersion);
        });
      }
    } catch (err) {
      console.error(LOG, 'Check failed:', err);
    }
  }

  // 启动
  if (document.readyState === 'complete') {
    init();
  } else {
    window.addEventListener('load', init);
  }
})();
