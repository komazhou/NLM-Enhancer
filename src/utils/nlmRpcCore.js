/**
 * NLM Enhancer - Google RPC 底层鉴权与传输引擎 (NLM.RpcCore)
 * 职责：
 * 1. 管理 NotebookLM / Gemini 双平台会话令牌获取与缓存
 * 2. 执行底层 batchexecute 请求与 wrb.fr 响应解析
 * 3. 在 Content Script 环境下提供统一 Background 消息分发代理
 */

var NLM = (typeof window !== 'undefined' ? window.NLM : (typeof globalThis !== 'undefined' ? globalThis.NLM : {})) || {};
if (typeof window !== 'undefined') window.NLM = NLM;
if (typeof globalThis !== 'undefined') globalThis.NLM = NLM;

NLM.RpcCore = (() => {
  const BASE_URL = 'https://notebooklm.google.com';
  const GEMINI_BASE_URL = 'https://gemini.google.com';
  const isServiceWorker = typeof window === 'undefined' || typeof document === 'undefined';
  const TOKEN_TTL = 300 * 1000;
  const RPC_BAG = [1, null, null, null, null, null, null, null, null, null, [1]];
  const RPC_PAGE_SIZE = 100;

  let cachedTokens = null;
  let tokenTimestamp = 0;
  let cachedGeminiTokens = null;
  let geminiTokenTimestamp = 0;

  function extractToken(key, html) {
    const reg = new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`);
    const match = reg.exec(html);
    return match ? match[1] : null;
  }

  async function fetchFreshTokens() {
    const res = await fetch(`${BASE_URL}/`, {
      credentials: 'include',
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    });
    if (!res.ok) throw new Error(`获取 NotebookLM 主页失败: ${res.status}`);
    const html = await res.text();

    if (html.includes('accounts.google.com/signin') || html.includes('accounts.google.com/v3/signin')) {
      throw new Error('NOT_LOGGED_IN: 未检测到 Google 登录态，请先登录 NotebookLM');
    }

    const buildToken = extractToken('cfb2h', html);
    const authToken = extractToken('SNlM0e', html);
    if (!buildToken || !authToken) {
      throw new Error('未能从 NotebookLM 主页解析到核心令牌 (cfb2h / SNlM0e)');
    }
    return { buildToken, authToken };
  }

  async function getTokens(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && cachedTokens && (now - tokenTimestamp < TOKEN_TTL)) {
      return cachedTokens;
    }
    if (isServiceWorker && !forceRefresh && !cachedTokens) {
      try {
        const stored = await chrome?.storage?.session?.get('nlm_rpc_tokens_v1');
        const entry = stored?.nlm_rpc_tokens_v1;
        if (entry?.buildToken && entry?.authToken && (now - (entry.ts || 0) < TOKEN_TTL)) {
          cachedTokens = { buildToken: entry.buildToken, authToken: entry.authToken };
          tokenTimestamp = entry.ts;
          return cachedTokens;
        }
      } catch (_) {}
    }
    cachedTokens = await fetchFreshTokens();
    tokenTimestamp = now;
    if (isServiceWorker) {
      try {
        chrome?.storage?.session?.set({
          nlm_rpc_tokens_v1: { buildToken: cachedTokens.buildToken, authToken: cachedTokens.authToken, ts: now }
        });
      } catch (_) {}
    }
    return cachedTokens;
  }

  function parseRpcResponse(responseText, targetRpcId = null) {
    const lines = responseText.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('[[')) continue;
      try {
        const parsed = JSON.parse(trimmed);
        if (!Array.isArray(parsed)) continue;
        if (parsed[0] && (parsed[0][0] === 'e' || parsed[0][0] === 'er')) {
          throw new Error(`Google batchexecute RPC 内部错误码: ${parsed[0][1]}`);
        }
        for (const item of parsed) {
          if (!Array.isArray(item)) continue;
          if (item[0] === 'e' || item[0] === 'er') {
            throw new Error(`Google batchexecute RPC 内部错误码: ${item[1]}`);
          }
          if (item[0] === 'wrb.fr') {
            if (targetRpcId && item[1] !== targetRpcId) continue;
            return item[2] ? JSON.parse(item[2]) : null;
          }
        }
      } catch (err) {
        if (err.message && err.message.includes('Google batchexecute RPC 内部错误码')) {
          throw err;
        }
      }
    }
    return null;
  }

  async function executeDirectRpc(rpcId, payload, sourcePath = '/', retryOnAuth = true) {
    const tokens = await getTokens();
    const reqId = Math.floor(Math.random() * 900000 + 100000);
    const query = new URLSearchParams({
      rpcids: rpcId,
      'source-path': sourcePath,
      bl: tokens.buildToken,
      _reqid: reqId.toString(),
      rt: 'c'
    });

    const body = new URLSearchParams();
    body.append('f.req', JSON.stringify([[[rpcId, JSON.stringify(payload), null, 'generic']]]));
    const at = tokens.authToken.includes(':') ? tokens.authToken : `${tokens.authToken}:${Date.now()}`;
    body.append('at', at);

    const res = await fetch(`${BASE_URL}/_/LabsTailwindUi/data/batchexecute?${query.toString()}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'x-same-domain': '1'
      },
      body: body.toString()
    });

    if (!res.ok) {
      if ((res.status === 401 || res.status === 403 || res.status === 400) && retryOnAuth) {
        cachedTokens = null;
        return executeDirectRpc(rpcId, payload, sourcePath, false);
      }
      throw new Error(`RPC [${rpcId}] 请求失败: ${res.status} ${res.statusText}`);
    }

    const text = await res.text();
    return parseRpcResponse(text, rpcId);
  }

  async function fetchFreshGeminiTokens() {
    const res = await fetch(`${GEMINI_BASE_URL}/app`, {
      credentials: 'include',
      headers: { 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }
    });
    if (!res.ok) throw new Error(`获取 Gemini 凭据失败: ${res.status}`);
    const html = await res.text();
    if (html.includes('accounts.google.com/signin') || html.includes('accounts.google.com/v3/signin')) {
      throw new Error('未检测到 Google 登录态，请先登录 Gemini');
    }
    const buildToken = extractToken('cfb2h', html) || 'boq_gemini-web-uiserver';
    const authToken = extractToken('SNlM0e', html);
    const fsid = extractToken('FdrFJe', html) || '';
    if (!authToken) throw new Error('未能从 Gemini 页面解析到核心令牌 (SNlM0e)');
    return { buildToken, authToken, fsid };
  }

  async function getGeminiTokens(tokenHints = null, forceRefresh = false) {
    if (tokenHints && tokenHints.authToken) return tokenHints;
    const now = Date.now();
    if (!forceRefresh && cachedGeminiTokens && (now - geminiTokenTimestamp < TOKEN_TTL)) {
      return cachedGeminiTokens;
    }
    cachedGeminiTokens = await fetchFreshGeminiTokens();
    geminiTokenTimestamp = now;
    return cachedGeminiTokens;
  }

  async function executeGeminiRpc(rpcId, payload, sourcePath = '/app', tokenHints = null) {
    const tokens = await getGeminiTokens(tokenHints);
    const reqId = Math.floor(Math.random() * 900000 + 100000);
    const query = new URLSearchParams({
      rpcids: rpcId,
      'source-path': sourcePath,
      bl: tokens.buildToken,
      hl: 'zh-CN',
      _reqid: reqId.toString(),
      rt: 'c'
    });
    if (tokens.fsid) query.append('f.sid', tokens.fsid);

    const body = new URLSearchParams();
    body.append('f.req', JSON.stringify([[[rpcId, JSON.stringify(payload), null, 'generic']]]));
    const at = tokens.authToken.includes(':') ? tokens.authToken : `${tokens.authToken}:${Date.now()}`;
    body.append('at', at);

    const res = await fetch(`${GEMINI_BASE_URL}/_/BardChatUi/data/batchexecute?${query.toString()}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'x-same-domain': '1'
      },
      body: body.toString()
    });

    if (!res.ok) throw new Error(`Gemini RPC [${rpcId}] 请求失败: ${res.status}`);
    const text = await res.text();

    if (text.includes(`"wrb.fr","${rpcId}"`) || text.includes(`"wrb.fr", "${rpcId}"`)) {
      return parseRpcResponse(text, rpcId) || { success: true };
    }
    if (text.startsWith(')]}\'\n[["er",') || (text.includes('["di",') && !text.includes('wrb.fr'))) {
      throw new Error(`Google 服务器拒绝了该请求: ${text.slice(0, 120)}`);
    }
    return parseRpcResponse(text, rpcId) || { success: true };
  }

  function dispatchToBackground(method, args) {
    return new Promise((resolve, reject) => {
      try {
        if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
          return reject(new Error('Extension context invalidated. 请刷新当前网页重新连接'));
        }
        chrome.runtime.sendMessage({ action: 'NLM_EXEC_RPC', method, args }, (response) => {
          if (chrome.runtime.lastError) {
            const msg = chrome.runtime.lastError.message || '';
            if (msg.includes('context invalidated')) {
              return reject(new Error('Extension context invalidated. 请刷新当前网页重新连接'));
            }
            return reject(new Error(msg));
          }
          if (!response || !response.success) {
            return reject(new Error(response?.error || 'RPC 执行失败'));
          }
          resolve(response.data);
        });
      } catch (e) {
        const msg = e?.message || String(e);
        if (msg.includes('context invalidated')) {
          return reject(new Error('Extension context invalidated. 请刷新当前网页重新连接'));
        }
        return reject(e);
      }
    });
  }

  return {
    isServiceWorker,
    RPC_BAG,
    RPC_PAGE_SIZE,
    executeDirectRpc,
    executeGeminiRpc,
    getGeminiTokens,
    dispatchToBackground
  };
})();
