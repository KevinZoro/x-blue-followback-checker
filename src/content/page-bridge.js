(function () {
  'use strict';

  if (window.__XBF_PAGE_BRIDGE_LOADED__) return;
  window.__XBF_PAGE_BRIDGE_LOADED__ = true;

  const PUBLIC_WEB_BEARER =
    'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
  const TEMPLATE_STORAGE_KEY = '__xbf_graphql_templates_v2';
  const FOLLOW_COOLDOWN_MS = 1050;

  // Baseline feature flags for X GraphQL follower queries (automatically overridden by live captured features)
  const DEFAULT_FEATURES = {
    rweb_video_screen_enabled: false,
    profile_label_improvements_pcf_label_in_post_enabled: true,
    rweb_tipjar_consumption_enabled: true,
    responsive_web_graphql_exclude_directive_enabled: true,
    verified_phone_label_enabled: false,
    creator_subscriptions_tweet_preview_api_enabled: true,
    responsive_web_graphql_timeline_navigation_enabled: true,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
    premium_content_api_read_enabled: false,
    communities_web_enable_tweet_community_results_fetch: true,
    c9s_tweet_anatomy_moderator_badge_enabled: true,
    responsive_web_grok_analyze_button_fetch_trends_enabled: false,
    responsive_web_grok_analyze_post_followups_enabled: false,
    responsive_web_jetfuel_frame: false,
    responsive_web_grok_share_attachment_enabled: true,
    articles_preview_enabled: true,
    responsive_web_edit_tweet_api_enabled: true,
    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
    view_counts_everywhere_api_enabled: true,
    longform_notetweets_consumption_enabled: true,
    responsive_web_twitter_article_tweet_consumption_enabled: true,
    tweet_awards_web_tipping_enabled: false,
    responsive_web_grok_show_grok_translated_post: false,
    responsive_web_grok_analysis_button_from_backend: false,
    creator_subscriptions_quote_tweet_preview_enabled: false,
    freedom_of_speech_not_reach_fetch_enabled: true,
    standardized_nudges_misinfo: true,
    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
    longform_notetweets_rich_text_read_enabled: true,
    longform_notetweets_inline_media_enabled: true,
    responsive_web_grok_image_annotation_enabled: true,
    responsive_web_enhance_cards_enabled: false,
  };

  const state = {
    templates: {}, // opName -> { queryId, features, fieldToggles, authorization, capturedAt }
    capturedAuth: PUBLIC_WEB_BEARER,
    capturedLang: 'zh-cn',
    latestFirstPage: {}, // opName -> { userId, data, capturedAt }
    lastFollowActionAt: 0,
  };

  // Restore templates cached earlier in this browser tab session
  try {
    const raw = sessionStorage.getItem(TEMPLATE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state.templates = parsed.templates || {};
        if (parsed.capturedAuth) state.capturedAuth = parsed.capturedAuth;
      }
    }
  } catch (_) {
    // ignore storage errors
  }

  function persistTemplates() {
    try {
      sessionStorage.setItem(
        TEMPLATE_STORAGE_KEY,
        JSON.stringify({
          templates: state.templates,
          capturedAuth: state.capturedAuth,
        })
      );
    } catch (_) {
      // ignore
    }
  }

  function getCookie(name) {
    const cookies = document.cookie ? document.cookie.split('; ') : [];
    for (let i = 0; i < cookies.length; i += 1) {
      const idx = cookies[i].indexOf('=');
      if (idx === -1) continue;
      const k = cookies[i].slice(0, idx);
      if (k === name) {
        return decodeURIComponent(cookies[i].slice(idx + 1));
      }
    }
    return '';
  }

  function getLoggedInUserIdFromCookie() {
    const twid = getCookie('twid'); // e.g. "u=1234567890"
    const m = twid.match(/u=(\d+)/);
    return m ? m[1] : '';
  }

  function parseGraphQLRequestUrl(urlStr) {
    try {
      const u = new URL(urlStr, window.location.origin);
      const m = u.pathname.match(/\/i\/api\/graphql\/([^/]+)\/(BlueVerifiedFollowers|Followers|UserByScreenName)$/);
      if (!m) return null;
      const queryId = m[1];
      const opName = m[2];
      const featuresStr = u.searchParams.get('features');
      const fieldTogglesStr = u.searchParams.get('fieldToggles');
      const variablesStr = u.searchParams.get('variables');

      let features = null;
      let fieldToggles = null;
      let variables = null;
      try { if (featuresStr) features = JSON.parse(featuresStr); } catch (_) {}
      try { if (fieldTogglesStr) fieldToggles = JSON.parse(fieldTogglesStr); } catch (_) {}
      try { if (variablesStr) variables = JSON.parse(variablesStr); } catch (_) {}

      return { queryId, opName, features, fieldToggles, variables };
    } catch (_) {
      return null;
    }
  }

  function recordTemplate(parsedUrl, headersObj) {
    if (!parsedUrl) return;
    if (headersObj) {
      const auth = headersObj.authorization || headersObj.Authorization;
      if (auth && String(auth).startsWith('Bearer ')) {
        state.capturedAuth = String(auth);
      }
      const lang = headersObj['x-twitter-client-language'];
      if (lang) state.capturedLang = String(lang);
    }

    const prev = state.templates[parsedUrl.opName] || {};
    state.templates[parsedUrl.opName] = {
      queryId: parsedUrl.queryId,
      features: parsedUrl.features || prev.features || DEFAULT_FEATURES,
      fieldToggles: parsedUrl.fieldToggles || prev.fieldToggles || null,
      capturedAt: Date.now(),
    };
    persistTemplates();
  }

  function recordResponseIfFirstPage(parsedUrl, json) {
    if (!parsedUrl || !json) return;
    if (parsedUrl.opName !== 'BlueVerifiedFollowers' && parsedUrl.opName !== 'Followers') return;
    const vars = parsedUrl.variables || {};
    if (vars.cursor) return; // only cache page 1 (no cursor)
    if (vars.userId) {
      state.latestFirstPage[parsedUrl.opName] = {
        userId: String(vars.userId),
        data: json,
        capturedAt: Date.now(),
      };
    }
  }

  // ---------- Passive Sniffer for window.fetch ----------
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function xbfWrappedFetch(input, init) {
      let urlStr = '';
      let headersObj = {};
      try {
        urlStr = typeof input === 'string' ? input : input?.url || '';
        const h = init?.headers || (input && typeof input !== 'string' ? input.headers : null);
        if (h instanceof Headers) {
          h.forEach((v, k) => { headersObj[k.toLowerCase()] = v; });
        } else if (Array.isArray(h)) {
          h.forEach(([k, v]) => { headersObj[String(k).toLowerCase()] = v; });
        } else if (h && typeof h === 'object') {
          Object.keys(h).forEach((k) => { headersObj[k.toLowerCase()] = h[k]; });
        }
      } catch (_) {}

      const parsedUrl = parseGraphQLRequestUrl(urlStr);
      if (parsedUrl) {
        try { recordTemplate(parsedUrl, headersObj); } catch (_) {}
      }

      const promise = origFetch.apply(this, arguments);
      if (parsedUrl && (parsedUrl.opName === 'BlueVerifiedFollowers' || parsedUrl.opName === 'Followers')) {
        promise
          .then((resp) => {
            if (resp && resp.ok) {
              resp.clone().json().then((json) => {
                recordResponseIfFirstPage(parsedUrl, json);
              }).catch(() => {});
            }
          })
          .catch(() => {});
      }
      return promise;
    };
  }

  // ---------- Passive Sniffer for XMLHttpRequest ----------
  const origOpen = XMLHttpRequest.prototype.open;
  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function xbfXhrOpen(method, url) {
    try {
      this.__xbfUrl = typeof url === 'string' ? url : String(url || '');
      this.__xbfHeaders = {};
    } catch (_) {}
    return origOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.setRequestHeader = function xbfXhrHeader(k, v) {
    try {
      if (this.__xbfHeaders && k) {
        this.__xbfHeaders[String(k).toLowerCase()] = v;
      }
    } catch (_) {}
    return origSetHeader.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function xbfXhrSend() {
    try {
      const parsedUrl = parseGraphQLRequestUrl(this.__xbfUrl || '');
      if (parsedUrl) {
        recordTemplate(parsedUrl, this.__xbfHeaders || {});
        if (parsedUrl.opName === 'BlueVerifiedFollowers' || parsedUrl.opName === 'Followers') {
          this.addEventListener('load', () => {
            try {
              if (this.status === 200 && this.responseText) {
                const json = JSON.parse(this.responseText);
                recordResponseIfFirstPage(parsedUrl, json);
              }
            } catch (_) {}
          });
        }
      }
    } catch (_) {}
    return origSend.apply(this, arguments);
  };

  // ---------- Read-only Webpack Operation Lookup (discovers live queryId without navigating!) ----------
  function discoverQueryFromWebpack(opName) {
    try {
      const chunks = window.webpackChunk_twitter_responsive_web;
      if (!Array.isArray(chunks)) return null;

      for (let i = 0; i < chunks.length; i += 1) {
        const chunk = chunks[i];
        const modules = Array.isArray(chunk) ? chunk[1] : null;
        if (!modules || typeof modules !== 'object') continue;

        const keys = Object.keys(modules);
        for (let j = 0; j < keys.length; j += 1) {
          const fn = modules[keys[j]];
          if (typeof fn !== 'function') continue;
          const src = Function.prototype.toString.call(fn);
          if (!src.includes(`"${opName}"`) && !src.includes(`'${opName}'`)) continue;
          if (!src.includes('queryId')) continue;

          // Safely execute the tiny pure-data module factory with a mock module object
          const mockMod = { exports: {} };
          try {
            fn(mockMod, mockMod.exports, () => ({}));
          } catch (_) {
            continue;
          }
          const exp = mockMod.exports;
          if (exp && exp.operationName === opName && typeof exp.queryId === 'string') {
            const featureSwitches = Array.isArray(exp.metadata?.featureSwitches)
              ? exp.metadata.featureSwitches
              : [];
            const features = { ...DEFAULT_FEATURES };
            for (const sw of featureSwitches) {
              if (!(sw in features)) {
                features[sw] = false;
              }
            }
            return {
              queryId: exp.queryId,
              features,
              fieldToggles: null,
              capturedAt: Date.now(),
            };
          }
        }
      }
    } catch (_) {
      // ignore webpack inspection errors
    }
    return null;
  }

  function getTemplateForOp(opName) {
    if (state.templates[opName] && state.templates[opName].queryId) {
      return state.templates[opName];
    }
    const discovered = discoverQueryFromWebpack(opName);
    if (discovered) {
      state.templates[opName] = discovered;
      persistTemplates();
      return discovered;
    }
    return null;
  }

  function buildAuthHeaders(extra) {
    const ct0 = getCookie('ct0');
    if (!ct0) {
      throw new Error('未检测到 X 登录凭证（ct0），请确认已在当前浏览器登录 x.com');
    }
    return {
      authorization: state.capturedAuth || PUBLIC_WEB_BEARER,
      'x-csrf-token': ct0,
      'x-twitter-auth-type': 'OAuth2Session',
      'x-twitter-active-user': 'yes',
      'x-twitter-client-language': state.capturedLang || 'zh-cn',
      ...(extra || {}),
    };
  }

  async function resolveUserId(handle) {
    const cleanHandle = String(handle || '').trim().replace(/^@+/, '');

    // Fast path: if checking the logged-in user, read twid cookie directly
    const cookieUid = getLoggedInUserIdFromCookie();
    if (!cleanHandle && cookieUid) {
      return { ok: true, userId: cookieUid };
    }

    // Check if the DOM sidebar profile link matches cleanHandle -> cookieUid is exact!
    if (cookieUid) {
      const profileLink = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
      const hrefHandle = (profileLink?.getAttribute('href') || '').replace(/^\//, '').split('/')[0];
      if (hrefHandle && hrefHandle.toLowerCase() === cleanHandle.toLowerCase()) {
        return { ok: true, userId: cookieUid, handle: hrefHandle };
      }
    }

    // Otherwise query UserByScreenName if available
    if (cleanHandle) {
      const tpl = getTemplateForOp('UserByScreenName');
      if (tpl) {
        const variables = {
          screen_name: cleanHandle,
          withSafetyModeUserFields: true,
        };
        const params = new URLSearchParams({
          variables: JSON.stringify(variables),
          features: JSON.stringify(tpl.features || DEFAULT_FEATURES),
        });
        if (tpl.fieldToggles) {
          params.set('fieldToggles', JSON.stringify(tpl.fieldToggles));
        }
        const url = `https://x.com/i/api/graphql/${tpl.queryId}/UserByScreenName?${params.toString()}`;
        const resp = await origFetch.call(window, url, {
          method: 'GET',
          credentials: 'include',
          headers: buildAuthHeaders(),
        });
        if (resp.ok) {
          const json = await resp.json();
          const restId = json?.data?.user?.result?.rest_id;
          if (restId) {
            return { ok: true, userId: String(restId), handle: cleanHandle };
          }
        }
      }
    }

    if (cookieUid) {
      return { ok: true, userId: cookieUid, handle: cleanHandle };
    }

    return { ok: false, error: '无法获取目标账号的 userId' };
  }

  async function fetchFollowersPage({ opName, userId, count, cursor, useCachedFirstPage }) {
    // Reuse freshly captured page 1 from X's own initial navigation if within 15 seconds
    if (useCachedFirstPage && !cursor) {
      const cached = state.latestFirstPage[opName];
      if (cached && cached.userId === String(userId) && Date.now() - cached.capturedAt < 15000) {
        delete state.latestFirstPage[opName];
        return { ok: true, status: 200, data: cached.data, fromCache: true };
      }
    }

    const tpl = getTemplateForOp(opName);
    if (!tpl || !tpl.queryId) {
      return { ok: false, needTemplateCapture: true, message: `尚未捕获 ${opName} 接口模板` };
    }

    const variables = {
      userId: String(userId),
      count: Number(count) || 50,
      includePromotedContent: false,
    };
    if (cursor) {
      variables.cursor = cursor;
    }

    const params = new URLSearchParams({
      variables: JSON.stringify(variables),
      features: JSON.stringify(tpl.features || DEFAULT_FEATURES),
    });
    if (tpl.fieldToggles) {
      params.set('fieldToggles', JSON.stringify(tpl.fieldToggles));
    }

    const url = `https://x.com/i/api/graphql/${tpl.queryId}/${opName}?${params.toString()}`;
    const resp = await origFetch.call(window, url, {
      method: 'GET',
      credentials: 'include',
      headers: buildAuthHeaders(),
    });

    if (resp.status === 429) {
      return { ok: false, status: 429, rateLimited: true, message: 'X 接口触发限流（429），已自动暂停' };
    }

    if (resp.status === 404 || resp.status === 400) {
      // QueryId or features likely rotated — clear cached template so Tier 2 can capture fresh one
      delete state.templates[opName];
      persistTemplates();
      return {
        ok: false,
        status: resp.status,
        needTemplateCapture: true,
        message: `X 接口参数已更新（HTTP ${resp.status}），准备刷新模板`,
      };
    }

    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        fallbackToDom: true,
        message: `静默接口返回 HTTP ${resp.status}`,
      };
    }

    const json = await resp.json();
    if (Array.isArray(json?.errors) && json.errors.length > 0 && !json?.data?.user) {
      const firstErr = json.errors[0];
      if (firstErr?.code === 88) {
        return { ok: false, status: 429, rateLimited: true, message: 'X 接口触发限流，已自动暂停' };
      }
      delete state.templates[opName];
      persistTemplates();
      return {
        ok: false,
        needTemplateCapture: true,
        message: firstErr?.message || 'GraphQL 返回错误',
      };
    }

    return { ok: true, status: 200, data: json };
  }

  async function performFollowAction({ handle, userId, action }) {
    const isUnfollow = action === 'unfollow';
    const now = Date.now();
    const waitMs = Math.max(0, FOLLOW_COOLDOWN_MS - (now - state.lastFollowActionAt));
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    state.lastFollowActionAt = Date.now();

    const cleanHandle = String(handle || '').trim().replace(/^@+/, '');
    const cleanUid = String(userId || '').trim();
    if (!cleanUid && !cleanHandle) {
      return { ok: false, message: '缺少目标用户信息' };
    }

    const endpoint = isUnfollow
      ? 'https://x.com/i/api/1.1/friendships/destroy.json'
      : 'https://x.com/i/api/1.1/friendships/create.json';

    const bodyParams = new URLSearchParams({
      include_profile_interstitial_type: '1',
      skip_status: 'true',
    });
    if (cleanUid) {
      bodyParams.set('user_id', cleanUid);
    } else {
      bodyParams.set('screen_name', cleanHandle);
    }

    let resp;
    try {
      resp = await origFetch.call(window, endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({
          'content-type': 'application/x-www-form-urlencoded',
        }),
        body: bodyParams.toString(),
      });
    } catch (err) {
      return {
        ok: false,
        fallbackSuggested: true,
        message: err?.message || '网络请求失败',
      };
    }

    let json = null;
    try {
      json = await resp.json();
    } catch (_) {}

    if (resp.status === 429) {
      return {
        ok: false,
        rateLimited: true,
        message: '操作过快，X 暂时限制关注频率，请稍后再试',
      };
    }

    if (!resp.ok) {
      const errCode = json?.errors?.[0]?.code;
      const errMsg = json?.errors?.[0]?.message || `HTTP ${resp.status}`;
      if (errCode === 161 || errCode === 162) {
        return {
          ok: false,
          rateLimited: true,
          message: errCode === 161 ? '已达到 X 短期关注上限，请稍后再试' : '对方设置了关注限制',
        };
      }
      return {
        ok: false,
        fallbackSuggested: true,
        status: resp.status,
        message: `原地回关受限（${errMsg}），已可改用主页手动回关`,
      };
    }

    if (isUnfollow) {
      return { ok: true, following: false, pending: false };
    }

    const pending = Boolean(json?.follow_request_sent);
    return {
      ok: true,
      following: !pending,
      pending,
      userId: json?.id_str || cleanUid,
    };
  }

  // ---------- Bridge RPC over window.postMessage ----------
  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.channel !== 'XBF_BRIDGE_REQ' || !msg.reqId) return;

    const reply = (payload) => {
      window.postMessage(
        {
          channel: 'XBF_BRIDGE_RES',
          reqId: msg.reqId,
          ...payload,
        },
        window.location.origin
      );
    };

    try {
      switch (msg.type) {
        case 'BRIDGE_PING':
          reply({
            ok: true,
            hasCsrf: Boolean(getCookie('ct0')),
            twidUserId: getLoggedInUserIdFromCookie(),
            hasBlueTemplate: Boolean(getTemplateForOp('BlueVerifiedFollowers')),
            hasFollowersTemplate: Boolean(getTemplateForOp('Followers')),
          });
          break;

        case 'BRIDGE_RESOLVE_USER':
          reply(await resolveUserId(msg.payload?.handle));
          break;

        case 'BRIDGE_FETCH_FOLLOWERS_PAGE':
          reply(await fetchFollowersPage(msg.payload || {}));
          break;

        case 'BRIDGE_FOLLOW_ACTION':
          reply(await performFollowAction(msg.payload || {}));
          break;

        default:
          reply({ ok: false, message: 'Unknown bridge command' });
      }
    } catch (err) {
      reply({ ok: false, message: err?.message || String(err) });
    }
  });
})();
