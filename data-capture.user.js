// ==UserScript==
// @name         [银河奶牛]数据记录
// @namespace    http://tampermonkey.net/
// @version      1.0.0
// @updateURL    https://raw.githubusercontent.com/z8bc/mwi-plugins/main/data-capture.meta.js
// @downloadURL  https://raw.githubusercontent.com/z8bc/mwi-plugins/main/data-capture.user.js
// @description  记录入站 WebSocket 消息（类型统计/样本/战斗完整序列）+ 页面结构摘要，一键导出 JSON，供星际牧场 Idle 复刻校准。只监听、绝不发送命令，敏感字段过滤。全中文，iPhone 17 Pro 适配。
// @author       Muse
// @license      MIT
// @match        https://www.milkywayidle.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://www.milkywayidlecn.com/*
// @match        https://test.milkywayidlecn.com/*
// @icon         https://www.milkywayidle.com/favicon.svg
// @grant        GM_registerMenuCommand
// @run-at       document-start
// ==/UserScript==

/*
 * 数据记录插件 v1.0.0
 * 目的：用户游玩时记录真实入站数据，导出 JSON 发回校准复刻游戏（战斗模式等）。
 * 边界：只监听入站 WebSocket，绝不发送任何命令；不读 cookie/localHash；
 *       导出前递归过滤敏感字段（hash/token/cookie/邮箱/账号ID 等）。
 * 挂载：document-start 双通道 hook（页面注入 + postMessage 转发，同环境兜底），
 *       与已在用户设备验证的分赃出警插件同一机制；悬浮「记录」按钮为可见入口。
 */
(function () {
    'use strict';
    var VERSION = '1.0.0';
    if (window.__mwiCapInstalled) return;
    window.__mwiCapInstalled = true;

    /* ---------- 状态 ---------- */
    var state = {
        recording: true,
        startedAt: Date.now(),
        total: 0,
        counts: {},          // type -> n
        firstSeen: {},       // type -> ts
        lastSeen: {},        // type -> ts
        samples: {},         // type -> [sanitized, ...] 最近3条
        battleSeq: [],       // 战斗相关完整序列（带时间戳）
        battleDropped: 0,
        hookBridge: false,   // 页面注入通道是否已证明生效
        hookFallback: false, // 同环境兜底通道是否收到过
        lastError: ''
    };
    var BATTLE_CAP = 6000;
    var BATTLE_RE = /battle|combat|action|skill|item|loot|drop|death|respawn|food|drink|ability|buff|hitpoint|manapoint|character|enhanc|quest|level/i;
    var NOISE_RE = /chat|market|leaderboard|guild.*chat|whisper/i;

    /* ---------- 敏感字段过滤 ---------- */
    var SENSITIVE_KEY = /hash|token|cookie|email|password|passwd|secret|session|auth|credential|localhash|characterid|userid|accountid|playerid|charactername|username|claimcode/i;
    function sanitize(value, depth) {
        depth = depth || 0;
        if (value === null || value === undefined) return value;
        var t = typeof value;
        if (t === 'number' || t === 'boolean') return value;
        if (t === 'string') {
            if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return '[已过滤:邮箱]';
            if (/^[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}$/.test(value)) return '[已过滤:令牌]';
            if (/^[0-9a-fA-F]{40,}$/.test(value)) return '[已过滤:长哈希]';
            return value.length > 500 ? value.slice(0, 500) + '…[截断,原长' + value.length + ']' : value;
        }
        if (depth >= 6) return '[深度截断]';
        if (Array.isArray(value)) {
            var arr = value.slice(0, 50).map(function (v) { return sanitize(v, depth + 1); });
            if (value.length > 50) arr.push('[截断:共' + value.length + '项]');
            return arr;
        }
        if (t === 'object') {
            var out = {}, keys = Object.keys(value), n = 0;
            for (var i = 0; i < keys.length; i++) {
                var k = keys[i];
                if (SENSITIVE_KEY.test(k)) { out[k] = '[已过滤]'; continue; }
                if (++n > 100) { out['[截断]'] = '共' + keys.length + '个键'; break; }
                out[k] = sanitize(value[k], depth + 1);
            }
            return out;
        }
        return String(value);
    }

    /* init_character_data 只保留结构 + 非敏感摘要 */
    function summarizeInit(data) {
        var summary = { _结构键: [], _说明: 'init_character_data 仅保留结构与非敏感摘要' };
        try {
            var root = (data && typeof data === 'object') ? data : {};
            summary._结构键 = Object.keys(root);
            function pick(obj, keys) {
                var o = {};
                if (!obj || typeof obj !== 'object') return o;
                keys.forEach(function (k) { if (obj[k] !== undefined) o[k] = sanitize(obj[k], 2); });
                return o;
            }
            // 在一层嵌套里找技能/装备/技能槽等数组，只取 hrid/等级/强化等字段
            Object.keys(root).forEach(function (k) {
                var v = root[k];
                if (Array.isArray(v) && v.length && typeof v[0] === 'object') {
                    summary[k] = {
                        条数: v.length,
                        样本字段: Object.keys(v[0] || {}).filter(function (f) { return !SENSITIVE_KEY.test(f); }),
                        摘要: v.slice(0, 80).map(function (it) {
                            return pick(it, ['skillHrid', 'itemHrid', 'abilityHrid', 'hrid', 'level', 'experience',
                                'enhancementLevel', 'count', 'itemLocationHrid', 'slotHrid', 'isEquipped']);
                        })
                    };
                } else if (v && typeof v === 'object') {
                    summary[k] = { 结构键: Object.keys(v).filter(function (f) { return !SENSITIVE_KEY.test(f); }) };
                } else if (!SENSITIVE_KEY.test(k)) {
                    summary[k] = sanitize(v, 2);
                }
            });
        } catch (e) { summary._错误 = String(e && e.message || e); }
        return summary;
    }

    /* ---------- 消息处理 ---------- */
    var seenHash = {};
    function handleRaw(message, channel) {
        try {
            if (typeof message !== 'string' || !message) return;
            if (channel === 'bridge') state.hookBridge = true;
            if (channel === 'fallback') {
                state.hookFallback = true;
                if (state.hookBridge) return; // 页面通道已生效，兜底只会重复
                // 兜底阶段短时去重，避免双通道同条消息记两次
                var h = message.length + ':' + message.slice(0, 120);
                var now0 = Date.now();
                if (seenHash[h] && now0 - seenHash[h] < 2000) return;
                seenHash[h] = now0;
            }
            if (!state.recording) return;
            var parsed = null, type = '(非JSON)';
            try {
                parsed = JSON.parse(message);
                if (parsed && typeof parsed.type === 'string') type = parsed.type;
            } catch (e) { /* 非 JSON 只计数 */ }
            var now = Date.now();
            state.total++;
            state.counts[type] = (state.counts[type] || 0) + 1;
            if (!state.firstSeen[type]) state.firstSeen[type] = now;
            state.lastSeen[type] = now;

            var clean = null;
            if (parsed !== null) {
                clean = (type === 'init_character_data')
                    ? { type: type, 摘要: summarizeInit(parsed) }
                    : sanitize(parsed, 0);
            }
            if (!state.samples[type]) state.samples[type] = [];
            state.samples[type].push({ 时间: new Date(now).toISOString(), 原始长度: message.length, 数据: clean });
            if (state.samples[type].length > 3) state.samples[type].shift();

            if (BATTLE_RE.test(type) && !NOISE_RE.test(type)) {
                if (state.battleSeq.length >= BATTLE_CAP) { state.battleSeq.shift(); state.battleDropped++; }
                state.battleSeq.push({
                    序号: state.total,
                    时间: new Date(now).toISOString(),
                    距开始毫秒: now - state.startedAt,
                    类型: type,
                    原始长度: message.length,
                    数据: clean
                });
            }
            scheduleStatusUpdate();
        } catch (e) {
            state.lastError = String(e && e.message || e);
        }
    }

    /* ---------- 双通道 hook（只听入站） ---------- */
    window.addEventListener('message', function (e) {
        try {
            if (e.origin && e.origin !== window.location.origin) return;
            var d = e.data;
            if (d && d.__mwiCapBridge === 1 && typeof d.message === 'string') handleRaw(d.message, 'bridge');
        } catch (err) {}
    });

    function pageHook() {
        try {
            if (window.__mwiCapPageHookInstalled) return;
            window.__mwiCapPageHookInstalled = true;
            var desc = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data');
            if (!desc || typeof desc.get !== 'function') return;
            var oriGet = desc.get;
            desc.get = function () {
                var message = oriGet.call(this);
                try {
                    var socket = this.currentTarget;
                    if (socket instanceof WebSocket && (socket.url || '').indexOf('milkywayidle') > -1 &&
                        typeof message === 'string') {
                        try { Object.defineProperty(this, 'data', { value: message }); } catch (e) {}
                        window.postMessage({ __mwiCapBridge: 1, message: message }, window.location.origin);
                    }
                } catch (e) {}
                return message;
            };
            Object.defineProperty(MessageEvent.prototype, 'data', desc);
        } catch (e) {}
    }
    var injectTries = 0;
    (function injectPageHook() {
        try {
            var root = document.head || document.documentElement;
            if (!root) throw new Error('no root yet');
            var sc = document.createElement('script');
            sc.textContent = '(' + pageHook.toString() + ')();';
            root.appendChild(sc);
            sc.remove();
        } catch (e) {
            if (++injectTries < 20) setTimeout(injectPageHook, 250);
        }
    })();

    // 同环境兜底
    try {
        var desc2 = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data');
        if (desc2 && typeof desc2.get === 'function') {
            var oriGet2 = desc2.get;
            desc2.get = function () {
                var message = oriGet2.call(this);
                try {
                    var socket = this.currentTarget;
                    if (socket instanceof WebSocket && (socket.url || '').indexOf('milkywayidle') > -1) {
                        try { Object.defineProperty(this, 'data', { value: message }); } catch (e) {}
                        handleRaw(message, 'fallback');
                    }
                } catch (e) {}
                return message;
            };
            Object.defineProperty(MessageEvent.prototype, 'data', desc2);
        }
    } catch (e) {}

    /* ---------- DOM 结构摘要（导出时现抓，不含账号信息） ---------- */
    function domSummary() {
        var out = {
            视口: { 宽: window.innerWidth, 高: window.innerHeight, 设备像素比: window.devicePixelRatio || 1 },
            页面标题: document.title,
            路径: window.location.pathname,
            类名前缀统计: [],
            按钮与标签文本: []
        };
        try {
            var prefixCount = {}, texts = [], seenText = {};
            var els = document.body ? document.body.querySelectorAll('*') : [];
            var cap = Math.min(els.length, 4000);
            for (var i = 0; i < cap; i++) {
                var el = els[i];
                var cls = (typeof el.className === 'string') ? el.className : '';
                cls.split(/\s+/).forEach(function (c) {
                    if (!c) return;
                    var prefix = c.split('__')[0];
                    prefixCount[prefix] = (prefixCount[prefix] || 0) + 1;
                });
                var tag = el.tagName;
                if (tag === 'BUTTON' || el.getAttribute('role') === 'tab') {
                    var tx = (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 60);
                    if (tx && !seenText[tx] && tx.indexOf('@') === -1) { seenText[tx] = 1; texts.push(tx); }
                }
            }
            out.类名前缀统计 = Object.keys(prefixCount)
                .sort(function (a, b) { return prefixCount[b] - prefixCount[a]; })
                .slice(0, 80)
                .map(function (p) { return { 前缀: p, 数量: prefixCount[p] }; });
            out.按钮与标签文本 = texts.slice(0, 80);
            out.元素总数 = els.length;
        } catch (e) { out.错误 = String(e && e.message || e); }
        return out;
    }

    /* ---------- 导出 ---------- */
    function buildExport() {
        return {
            说明: '银河奶牛放置入站数据记录，供星际牧场 Idle 复刻校准。敏感字段已过滤。',
            插件版本: VERSION,
            导出时间: new Date().toISOString(),
            记录开始: new Date(state.startedAt).toISOString(),
            记录时长秒: Math.round((Date.now() - state.startedAt) / 1000),
            hook状态: {
                页面注入通道: state.hookBridge ? '已生效' : '未收到',
                同环境兜底通道: state.hookFallback ? '已收到' : '未收到'
            },
            消息总数: state.total,
            类型统计: Object.keys(state.counts).sort(function (a, b) {
                return state.counts[b] - state.counts[a];
            }).map(function (t) {
                return {
                    类型: t, 条数: state.counts[t],
                    首次: new Date(state.firstSeen[t]).toISOString(),
                    最近: new Date(state.lastSeen[t]).toISOString()
                };
            }),
            每类最近样本: state.samples,
            战斗序列条数: state.battleSeq.length,
            战斗序列溢出丢弃: state.battleDropped,
            战斗序列: state.battleSeq,
            页面结构摘要: domSummary()
        };
    }
    function exportJSON() {
        var text = JSON.stringify(buildExport(), null, 1);
        var name = '银河奶牛数据记录-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json';
        var blob = new Blob([text], { type: 'application/json' });
        // iOS 优先系统分享（可存文件/发微信），失败再走下载
        try {
            var file = new File([blob], name, { type: 'application/json' });
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                navigator.share({ files: [file], title: name }).catch(function () { downloadBlob(blob, name); });
                return;
            }
        } catch (e) {}
        downloadBlob(blob, name);
    }
    function downloadBlob(blob, name) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 4000);
    }

    /* ---------- localStorage 小摘要（防刷新丢统计概览） ---------- */
    function saveSummary() {
        try {
            localStorage.setItem('mwiCapSummary', JSON.stringify({
                版本: VERSION, 总数: state.total, 类型统计: state.counts,
                开始: state.startedAt, 保存于: Date.now()
            }));
        } catch (e) {}
    }
    setInterval(saveSummary, 5000);
    document.addEventListener('visibilitychange', function () { if (document.hidden) saveSummary(); });
    window.addEventListener('pagehide', saveSummary);

    /* ---------- UI：悬浮按钮 + 玻璃面板 ---------- */
    var btn = null, panel = null, statusEl = null, typesEl = null, toggleBtn = null;
    var statusTimer = null;
    function scheduleStatusUpdate() {
        if (statusTimer) return;
        statusTimer = setTimeout(function () { statusTimer = null; refreshUI(); }, 500);
    }
    function refreshUI() {
        if (btn) {
            btn.innerHTML = '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' +
                (state.recording ? '#ff453a' : '#8e8e93') + ';margin-right:6px;vertical-align:1px"></span>记录 ' + state.total;
        }
        if (statusEl) {
            statusEl.textContent =
                '状态：' + (state.recording ? '记录中' : '已停止') +
                '｜已记录 ' + state.total + ' 条' +
                '｜战斗序列 ' + state.battleSeq.length + ' 条' +
                '｜hook ' + (state.hookBridge ? '页面通道✓' : (state.hookFallback ? '兜底通道✓' : '等待消息…')) +
                (state.lastError ? '｜错误：' + state.lastError : '');
        }
        if (toggleBtn) toggleBtn.textContent = state.recording ? '停止记录' : '开始记录';
        if (typesEl && panel && panel.style.display !== 'none') {
            var rows = Object.keys(state.counts).sort(function (a, b) {
                return state.counts[b] - state.counts[a];
            }).slice(0, 15).map(function (t) {
                return '<div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid rgba(255,255,255,.08)">' +
                    '<span style="word-break:break-all">' + t.replace(/</g, '&lt;') + '</span><b>' + state.counts[t] + '</b></div>';
            }).join('');
            typesEl.innerHTML = rows || '<div style="color:#aeaeb2">还没有消息，进游戏打一场战斗再看</div>';
        }
    }
    function makeUI() {
        if (!document.body) return;
        if (!btn || !document.body.contains(btn)) {
            btn = document.createElement('button');
            btn.id = 'mwi-cap-btn';
            btn.style.cssText = 'position:fixed;right:12px;bottom:92px;z-index:2147483646;' +
                'padding:8px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.25);' +
                'background:rgba(28,28,36,.55);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);' +
                'color:#fff;font-size:13px;font-weight:600;box-shadow:0 4px 18px rgba(0,0,0,.35);cursor:pointer';
            btn.addEventListener('click', function () {
                if (panel) {
                    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
                    refreshUI();
                }
            });
            document.body.appendChild(btn);
        }
        if (!panel || !document.body.contains(panel)) {
            panel = document.createElement('div');
            panel.id = 'mwi-cap-panel';
            panel.style.cssText = 'position:fixed;right:12px;bottom:140px;z-index:2147483646;display:none;' +
                'width:min(340px,calc(100vw - 24px));max-height:68vh;overflow-y:auto;box-sizing:border-box;' +
                'padding:14px;border-radius:18px;border:1px solid rgba(255,255,255,.22);' +
                'background:rgba(24,24,32,.72);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);' +
                'color:#f5f5f7;font-size:13px;line-height:1.5;box-shadow:0 10px 34px rgba(0,0,0,.45)';
            panel.innerHTML =
                '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
                '<b style="font-size:15px">数据记录</b><span style="color:#aeaeb2">v' + VERSION + '</span></div>' +
                '<div style="color:#d1d1d6;margin-bottom:8px">游玩时自动记录战斗等入站数据，打完点「导出 JSON」发回校准。只监听不发命令，账号敏感字段已过滤。</div>' +
                '<div id="mwi-cap-status" style="color:#ffd60a;margin-bottom:10px;word-break:break-all"></div>' +
                '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
                '<button id="mwi-cap-toggle" style="flex:1;padding:9px;border-radius:10px;border:none;background:#0a84ff;color:#fff;font-weight:600;font-size:13px"></button>' +
                '<button id="mwi-cap-export" style="flex:1;padding:9px;border-radius:10px;border:none;background:#30d158;color:#fff;font-weight:600;font-size:13px">导出 JSON</button>' +
                '<button id="mwi-cap-clear" style="padding:9px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.3);background:transparent;color:#fff;font-size:13px">清空</button>' +
                '</div>' +
                '<div style="color:#aeaeb2;margin-bottom:4px">消息类型（前15）</div>' +
                '<div id="mwi-cap-types"></div>';
            document.body.appendChild(panel);
            statusEl = panel.querySelector('#mwi-cap-status');
            typesEl = panel.querySelector('#mwi-cap-types');
            toggleBtn = panel.querySelector('#mwi-cap-toggle');
            toggleBtn.addEventListener('click', function () {
                state.recording = !state.recording;
                if (state.recording && state.total === 0) state.startedAt = Date.now();
                refreshUI();
            });
            panel.querySelector('#mwi-cap-export').addEventListener('click', exportJSON);
            panel.querySelector('#mwi-cap-clear').addEventListener('click', function () {
                state.total = 0; state.counts = {}; state.firstSeen = {}; state.lastSeen = {};
                state.samples = {}; state.battleSeq = []; state.battleDropped = 0;
                state.startedAt = Date.now(); state.lastError = '';
                saveSummary(); refreshUI();
            });
        }
        refreshUI();
    }
    var uiTimer = setInterval(makeUI, 1500);
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', makeUI);
    } else { makeUI(); }
    setTimeout(function () { clearInterval(uiTimer); setInterval(makeUI, 4000); }, 30000);
})();
