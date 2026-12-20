// ==UserScript==
// @name         [银河奶牛]分赃出警
// @namespace    http://tampermonkey.net/
// @version      2.0.0
// @updateURL    https://raw.githubusercontent.com/z8bc/mwi-plugins/main/skill-ring.meta.js
// @downloadURL  https://raw.githubusercontent.com/z8bc/mwi-plugins/main/skill-ring.user.js
// @description  分赃（掉落/期望日入）+出警（食物剩余/消耗），tab 钉交战旁官方样式，无悬浮按钮，全中文，税率4%。iPhone 17 Pro 适配。
// @author       Truth_Light（原作者）/ Muse（拆分适配）
// @license      CC-BY-NC-SA-4.0
// @match        https://www.milkywayidle.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://www.milkywayidlecn.com/*
// @match        https://test.milkywayidlecn.com/*
// @icon         https://www.milkywayidle.com/favicon.svg
// @connect      raw.githubusercontent.com
// @connect      www.milkywayidlecn.com
// @grant        GM.xmlHttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_setValue
// @grant        GM_getValue
// @run-at       document-start
// ==/UserScript==

/*
 * 基于 [银河奶牛]食用工具 v0.514（作者 Truth_Light，Greasy Fork 499963），
 * 授权 CC BY-NC-SA 4.0。本文件为非商业个人使用拆分版，同样以 CC BY-NC-SA 4.0 分享。
 * 只保留「分赃 / 出警」两个功能及其必需依赖（市场价、特殊物品估价、战斗地图/怪物掉落表、
 * 食物消耗统计、中文名对照）；开箱记录、离线统计、公会、强化、地牢、设置页等其余功能已移除。
 * 分赃/出警的统计与弹窗代码为原版原文，未改计算逻辑；改动仅限：
 * 1) 入口固定在战斗页标签栏「交战」标签正后方（交战 → 分赃 → 出警），无悬浮窗；
 *    游戏重绘标签栏冲掉按钮时定时检查自动补上并校正位置；
 * 2) Safari/Addons 兼容层：内嵌 lz-string、GM 接口垫片；
 * 3) 消息处理只保留战斗相关分支（new_battle / init_character_data / 战斗 action）。
 */



/* ===== 提前监听 v2（修复 Safari 一直不变绿）=====
 * v1 只在脚本自身环境里改 MessageEvent.prototype。若 Addons 把脚本跑在
 * 隔离环境，游戏页面里的 WebSocket 消息根本不经过这个原型，状态永远
 * 不变绿。这里改成双通道：
 * 1) 把监听代码注入游戏页面本身执行，抓到战斗消息后用 postMessage
 *    传回脚本环境；
 * 2) 脚本环境里也保留原监听作兜底（注入被 CSP 拦时用）。
 * 两条通道抓到同一条消息时按内容哈希去重（3 秒内只处理一次）。
 * 主逻辑没就绪前先缓存，主逻辑启动后重放。计算逻辑未改动。 */
(function () {
    try {
        if (window.__edibleEarlyHookInstalled) return;
        window.__edibleEarlyHookInstalled = true;
        window.__edibleEarlyQueue = window.__edibleEarlyQueue || [];
        window.__edibleMsgCounts = window.__edibleMsgCounts || { init: 0, battle: 0 };
        var seen = {};
        function feed(message) {
            try {
                if (typeof message !== "string") return;
                if (message.indexOf('"new_battle"') <= -1 &&
                    message.indexOf('"init_character_data"') <= -1 &&
                    message.indexOf('"action_completed"') <= -1) return;
                var h = 5381;
                for (var i = 0; i < message.length; i++) h = ((h << 5) + h + message.charCodeAt(i)) | 0;
                var now = Date.now();
                if (seen[h] && now - seen[h] < 3000) return;
                seen[h] = now;
                if (typeof window.__edibleHandleMessage === "function") {
                    window.__edibleHandleMessage(message);
                } else {
                    window.__edibleEarlyQueue.push(message);
                    if (window.__edibleEarlyQueue.length > 20) window.__edibleEarlyQueue.shift();
                }
            } catch (e) {}
        }
        window.__edibleFeedMessage = feed;

        // 通道1：接收注入到游戏页面里的监听传回的消息
        window.addEventListener("message", function (e) {
            try {
                if (e.origin && e.origin !== window.location.origin) return;
                var d = e.data;
                if (d && d.__edibleBridge === 1 && typeof d.message === "string") feed(d.message);
            } catch (err) {}
        });

        function ediblePageHook() {
            try {
                if (window.__ediblePageHookInstalled) return;
                window.__ediblePageHookInstalled = true;
                var desc = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data");
                if (!desc || typeof desc.get !== "function") return;
                var oriGet = desc.get;
                desc.get = function () {
                    var socket = this.currentTarget;
                    if (!(socket instanceof WebSocket)) return oriGet.call(this);
                    var url = socket.url || "";
                    if (url.indexOf("milkywayidle") <= -1) return oriGet.call(this);
                    var message = oriGet.call(this);
                    try { Object.defineProperty(this, "data", { value: message }); } catch (e) {}
                    try {
                        if (typeof message === "string" &&
                            (message.indexOf('"new_battle"') > -1 ||
                             message.indexOf('"init_character_data"') > -1 ||
                             message.indexOf('"action_completed"') > -1)) {
                            window.postMessage({ __edibleBridge: 1, message: message }, window.location.origin);
                        }
                    } catch (e) {}
                    return message;
                };
                Object.defineProperty(MessageEvent.prototype, "data", desc);
            } catch (e) {}
        }

        var injectTries = 0;
        function injectPageHook() {
            try {
                if (window.__ediblePageHookInstalled) return; // 脚本与页面同环境时已装好
                var root = document.head || document.documentElement;
                if (!root) throw new Error("no root yet");
                var sc = document.createElement("script");
                sc.textContent = "(" + ediblePageHook.toString() + ")();";
                root.appendChild(sc);
                sc.remove();
            } catch (e) {
                if (++injectTries < 20) setTimeout(injectPageHook, 250);
            }
        }
        injectPageHook();

        // 通道2：脚本环境内直接监听（兜底；与通道1重复时 feed 会去重）
        var desc2 = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data");
        if (desc2 && typeof desc2.get === "function") {
            var oriGet2 = desc2.get;
            desc2.get = function () {
                var socket = this.currentTarget;
                if (!(socket instanceof WebSocket)) return oriGet2.call(this);
                var url = socket.url || "";
                if (url.indexOf("milkywayidle") <= -1) return oriGet2.call(this);
                var message = oriGet2.call(this);
                try { Object.defineProperty(this, "data", { value: message }); } catch (e) {}
                feed(message);
                return message;
            };
            Object.defineProperty(MessageEvent.prototype, "data", desc2);
        }
    } catch (e) {}
})();

/* ===== Safari/Addons 兼容层（原版逻辑在下方，未改动） ===== */
(function () {
    var g = typeof globalThis !== 'undefined' ? globalThis : window;
    var PREFIX = 'EdibleTools_GM_';
    if (typeof g.GM_getValue !== 'function') {
        g.GM_getValue = function (key, def) {
            try {
                var raw = localStorage.getItem(PREFIX + key);
                if (raw === null) return def;
                try { return JSON.parse(raw); } catch (e) { return raw; }
            } catch (e) { return def; }
        };
    }
    if (typeof g.GM_setValue !== 'function') {
        g.GM_setValue = function (key, value) {
            try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (e) {}
        };
    }
    if (typeof g.GM_openInTab !== 'function') {
        g.GM_openInTab = function (url) { window.open(url, '_blank'); };
    }
    g.__edibleMenuCommands = g.__edibleMenuCommands || [];
    if (typeof g.GM_registerMenuCommand !== 'function') {
        g.GM_registerMenuCommand = function (name, fn) {
            g.__edibleMenuCommands.push({ name: name, fn: fn });
        };
    }
    if (typeof g.GM === 'undefined' || !g.GM) g.GM = {};
    if (typeof g.GM.xmlHttpRequest !== 'function') {
        g.GM.xmlHttpRequest = function (opts) {
            var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
            var timer = null;
            if (ctrl && opts.timeout) {
                timer = setTimeout(function () {
                    ctrl.abort();
                    if (opts.ontimeout) opts.ontimeout();
                }, opts.timeout);
            }
            fetch(opts.url, { method: opts.method || 'GET', signal: ctrl ? ctrl.signal : undefined })
                .then(function (resp) {
                    return resp.text().then(function (text) {
                        if (timer) clearTimeout(timer);
                        if (opts.onload) opts.onload({ status: resp.status, responseText: text, response: text });
                    });
                })
                .catch(function (err) {
                    if (timer) clearTimeout(timer);
                    if (err && err.name === 'AbortError') return; // ontimeout 已回调
                    if (opts.onerror) opts.onerror(err);
                });
        };
    }
})();


/* lz-string 1.5.0（MIT，原版 @require 同一文件，内嵌以兼容 Safari/Addons） */
var LZString=function(){var r=String.fromCharCode,o="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",n="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$",e={};function t(r,o){if(!e[r]){e[r]={};for(var n=0;n<r.length;n++)e[r][r.charAt(n)]=n}return e[r][o]}var i={compressToBase64:function(r){if(null==r)return"";var n=i._compress(r,6,function(r){return o.charAt(r)});switch(n.length%4){default:case 0:return n;case 1:return n+"===";case 2:return n+"==";case 3:return n+"="}},decompressFromBase64:function(r){return null==r?"":""==r?null:i._decompress(r.length,32,function(n){return t(o,r.charAt(n))})},compressToUTF16:function(o){return null==o?"":i._compress(o,15,function(o){return r(o+32)})+" "},decompressFromUTF16:function(r){return null==r?"":""==r?null:i._decompress(r.length,16384,function(o){return r.charCodeAt(o)-32})},compressToUint8Array:function(r){for(var o=i.compress(r),n=new Uint8Array(2*o.length),e=0,t=o.length;e<t;e++){var s=o.charCodeAt(e);n[2*e]=s>>>8,n[2*e+1]=s%256}return n},decompressFromUint8Array:function(o){if(null==o)return i.decompress(o);for(var n=new Array(o.length/2),e=0,t=n.length;e<t;e++)n[e]=256*o[2*e]+o[2*e+1];var s=[];return n.forEach(function(o){s.push(r(o))}),i.decompress(s.join(""))},compressToEncodedURIComponent:function(r){return null==r?"":i._compress(r,6,function(r){return n.charAt(r)})},decompressFromEncodedURIComponent:function(r){return null==r?"":""==r?null:(r=r.replace(/ /g,"+"),i._decompress(r.length,32,function(o){return t(n,r.charAt(o))}))},compress:function(o){return i._compress(o,16,function(o){return r(o)})},_compress:function(r,o,n){if(null==r)return"";var e,t,i,s={},u={},a="",p="",c="",l=2,f=3,h=2,d=[],m=0,v=0;for(i=0;i<r.length;i+=1)if(a=r.charAt(i),Object.prototype.hasOwnProperty.call(s,a)||(s[a]=f++,u[a]=!0),p=c+a,Object.prototype.hasOwnProperty.call(s,p))c=p;else{if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++),s[p]=f++,c=String(a)}if(""!==c){if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++)}for(t=2,e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;for(;;){if(m<<=1,v==o-1){d.push(n(m));break}v++}return d.join("")},decompress:function(r){return null==r?"":""==r?null:i._decompress(r.length,32768,function(o){return r.charCodeAt(o)})},_decompress:function(o,n,e){var t,i,s,u,a,p,c,l=[],f=4,h=4,d=3,m="",v=[],g={val:e(0),position:n,index:1};for(t=0;t<3;t+=1)l[t]=t;for(s=0,a=Math.pow(2,2),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 2:return""}for(l[3]=c,i=c,v.push(c);;){if(g.index>o)return"";for(s=0,a=Math.pow(2,d),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(c=s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 2:return v.join("")}if(0==f&&(f=Math.pow(2,d),d++),l[c])m=l[c];else{if(c!==h)return null;m=i+i.charAt(0)}v.push(m),l[h++]=i+m.charAt(0),i=m,0==--f&&(f=Math.pow(2,d),d++)}}};return i}();"function"==typeof define&&define.amd?define(function(){return LZString}):"undefined"!=typeof module&&null!=module?module.exports=LZString:"undefined"!=typeof angular&&null!=angular&&angular.module("LZString",[]).factory("LZString",function(){return LZString});


/* 等游戏把 initClientData 写进 localStorage 再启动原版，避免抢跑静默退出（最多等45秒） */
(async function () {
    var waited = 0;
    while (waited < 45000) {
        var ready = false;
        try { ready = !!localStorage.getItem('initClientData') && !!document.body; } catch (e) {}
        if (ready) break;
        await new Promise(function (r) { setTimeout(r, 500); });
        waited += 500;
    }


/* ===== 以下为原版 v0.514 代码（仅保留分赃/出警及其依赖） ===== */

(async function() {
    'use strict';
    const currentHostname = window.location.hostname;
    let isCN = true;
    let lastWs = null;
    const itemSelector = '.ItemDictionary_drop__24I5f';
    const iconSelector = '.Icon_icon__2LtL_ use';
    const chestNameSelector = "#root > div > div > div.ItemDictionary_modalWrapper__1Ywn2 > div > div.Modal_modal__1Jiep > div.Modal_modalContent__3FKyF > div > div.ItemDictionary_itemAndDescription__28_he > div.Item_itemContainer__x7kH1 > div > div > div > div > svg > use"

    const DEFAULT_EDIBLE_TOOLS_SET = {
        enableCloakPrice: true,
        enableRareItemExpectPrice: true,
        enableHideOldVersionChestData: true,
        enableHideChestExpectation: false,
        enableMarketTaxCalculation: true,
        enablePointCombatLevel: true,
        enableCowbellPrice: true,
        marketApiSource: 'official',
        forceLanguage: 'zh',
        foodWarningThreshold: 12,
        enableShowToast: true
    };

    const rawSet = JSON.parse(localStorage.getItem('Edible_Tools_Set')) || {};
    let Edible_Tools_Set = Object.assign({}, DEFAULT_EDIBLE_TOOLS_SET, rawSet);
    Edible_Tools_Set.enableMarketTaxCalculation = true; Edible_Tools_Set.forceLanguage = 'zh';
    if (Edible_Tools_Set.forceLanguage === 'zh') {
        isCN = true;
    } else if (Edible_Tools_Set.forceLanguage === 'en') {
        isCN = false;
    }
    let formattedChestDropData = {};
    let battlePlayerFood = {};
    let battlePlayerLoot = {};
    let battlePlayerData = {};
    let battlePlayerFoodConsumable = {};
    let battleDuration;
    let battleRunCount;
    let battleDifficultyTier;
    let needTestFood = true;
    let DungeonData = {};
    let now_battle_map;
    let enhancementLevel;
    let currentEnhancingIndex = 1;
    let enhancementData = {
        [currentEnhancingIndex]: { "强化数据": {}, "其他数据": {} }
    };
    let currentPlayerID = null;
    let currentPlayerName = null;
    let item_icon_url

    let processCombatConsumablesRunCount = 0;

    let marketData = JSON.parse(localStorage.getItem('Edible_Tools_marketAPI_json'));

    const init_Client_Data = JSON.parse(LZString.decompressFromUTF16(localStorage.getItem('initClientData')));

    if (!init_Client_Data) return;
    if (init_Client_Data.type !== 'init_client_data') return;
    const xp_table = init_Client_Data.levelExperienceTable;
    const item_hrid_to_name = {};
    for (const key in init_Client_Data.itemDetailMap) {
        const item = init_Client_Data.itemDetailMap[key];
        if (item && typeof item === 'object' && item.name) {
            item_hrid_to_name[key] = item.name;
        }
    }
    //console.log(item_hrid_to_name)
    const item_name_to_hrid = Object.fromEntries(
        Object.entries(item_hrid_to_name).map(([key, value]) => [value, key])
    );

    function formatmwiToolsMarketData(mwiToolsMarketData, item_hrid_to_name) {
        const result = { market: {} };

        if (!mwiToolsMarketData || !mwiToolsMarketData.marketData) {
            console.error('无效的 MWITools 市场数据');
            return result;
        }

        for (const itemPath in mwiToolsMarketData.marketData) {
            const priceEntry = mwiToolsMarketData.marketData[itemPath]?.["0"];

            if (!priceEntry || typeof priceEntry.a !== 'number' || typeof priceEntry.b !== 'number') {
                continue;
            }

            let itemName = item_hrid_to_name[itemPath];
            if (!itemName) { continue; }

            result.market[itemName] = {
                ask: priceEntry.a,
                bid: priceEntry.b
            };
        }

        return result;
    }

    /**
     * 计算食物单次消耗间隔（秒）
     * @param {string} itemName - 食物名称
     * @param {number} drinkConcentration - 饮料浓度加成
     * @param {object|null} statsData - 统计数据 { Food: {hrid: count}, Time: seconds }
     * @param {string|null} itemHrid - 食物hrid，用于查统计数据
     * @returns {number} 单次消耗间隔（秒）
     */
    function getFoodUnitTime(itemName, drinkConcentration, statsData, itemHrid) {
        if (itemName.includes('Coffee')) {
            return 300 / (1 + drinkConcentration);
        }
        if (statsData?.Time != null && itemHrid && statsData.Food?.[itemHrid] != null) {
            return statsData.Time / statsData.Food[itemHrid];
        }
        if (itemName.includes('Donut') || itemName.includes('Cake') || itemName.includes('cake')) return 75;
        if (itemName.includes('Gummy') || itemName.includes('Yogurt')) return 67;
        return 60;
    }

    const toastQueues = Array.from({ length: 3 }, () => []);
    const maxVisibleToasts = 8;
    let isToastVisible = Array(3).fill(false);

    function showToast(message, duration = 5000) {
        if (!Edible_Tools_Set.enableShowToast) return;
        const queueIndex = findBestQueue();
        if (queueIndex === -1) return;

        toastQueues[queueIndex].push({ message, duration });
        displayNextToast(queueIndex);
    }

    function findBestQueue() {
        let minLength = Infinity;
        let bestQueue = -1;

        for (let i = 0; i < toastQueues.length; i++) {
            if (toastQueues[i].length < minLength) {
                minLength = toastQueues[i].length;
                bestQueue = i;
            }
        }

        const totalToasts = toastQueues.reduce((sum, queue) => sum + queue.length, 0);
        return totalToasts < maxVisibleToasts ? bestQueue : -1;
    }

    function displayNextToast(queueIndex) {
        if (isToastVisible[queueIndex] || toastQueues[queueIndex].length === 0) return;

        const { message, duration } = toastQueues[queueIndex].shift();
        isToastVisible[queueIndex] = true;

        const toast = createToastElement(message, queueIndex);

        setTimeout(() => {
            toast.style.opacity = '1';
            toast.style.transform = 'translateX(-50%) translateY(0)';
        }, 10);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(-50%) translateY(-1.25rem)';

            setTimeout(() => {
                if (document.body.contains(toast)) {
                    document.body.removeChild(toast);
                }
                isToastVisible[queueIndex] = false;
                displayNextToast(queueIndex);
            }, 500);
        }, duration);
    }

    function createToastElement(message, queueIndex) {
        const toast = document.createElement('div');
        toast.className = 'food-warning-toast';

        // 基础样式
        toast.style.cssText = `
        position: fixed;
        left: 50%;
        transform: translateX(-50%) translateY(1.25rem);
        background: linear-gradient(135deg, #ff6b6b, #ee5a52);
        color: white;
        padding: 0.75rem 1.25rem;
        border-radius: 0.5rem;
        z-index: 10000;
        text-align: center;
        opacity: 0;
        transition: all 0.5s cubic-bezier(0.25, 0.46, 0.45, 0.94);
        box-shadow: 0 0.25rem 0.9375rem rgba(255, 107, 107, 0.3);
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 0.75rem;
        font-weight: 500;
        line-height: 1.4;
        max-width: 18.75rem;
        word-wrap: break-word;
        white-space: normal;
        border: 0.0625rem solid rgba(255, 255, 255, 0.2);
    `;

        const baseBottom = 1.25;
        const verticalSpacing = 5;
        toast.style.bottom = `${baseBottom + queueIndex * verticalSpacing}rem`;

        toast.innerHTML = `
        <div style="display: flex; align-items: center; justify-content: center; gap: 0.5rem;">
            <span style="font-size: 0.75rem;">⚠️</span>
            <span>${message}</span>
        </div>
    `;

        document.body.appendChild(toast);
        return toast;
    }

    const e2c = {
        "Coin": "金币",
        "Task Token": "任务代币",
        "Labyrinth Token": "迷宫代币",
        "Chimerical Token": "奇幻代币",
        "Sinister Token": "阴森代币",
        "Enchanted Token": "秘法代币",
        "Pirate Token": "海盗代币",
        "Guild Token": "公会代币",
        "Green Guild Credit": "绿色公会信用点",
        "Brown Guild Credit": "棕色公会信用点",
        "White Guild Credit": "白色公会信用点",
        "Blue Guild Credit": "蓝色公会信用点",
        "Purple Guild Credit": "紫色公会信用点",
        "Red Guild Credit": "红色公会信用点",
        "Silver Guild Credit": "银色公会信用点",
        "Gold Guild Credit": "金色公会信用点",
        "Cowbell": "牛铃",
        "Bag Of 10 Cowbells": "牛铃袋 (10个)",
        "Purple's Gift": "小紫牛的礼物",
        "Small Meteorite Cache": "小陨石舱",
        "Medium Meteorite Cache": "中陨石舱",
        "Large Meteorite Cache": "大陨石舱",
        "Small Artisan's Crate": "小工匠匣",
        "Medium Artisan's Crate": "中工匠匣",
        "Large Artisan's Crate": "大工匠匣",
        "Small Treasure Chest": "小宝箱",
        "Medium Treasure Chest": "中宝箱",
        "Large Treasure Chest": "大宝箱",
        "Chimerical Chest": "奇幻宝箱",
        "Chimerical Refinement Chest": "奇幻精炼宝箱",
        "Sinister Chest": "阴森宝箱",
        "Sinister Refinement Chest": "阴森精炼宝箱",
        "Enchanted Chest": "秘法宝箱",
        "Enchanted Refinement Chest": "秘法精炼宝箱",
        "Pirate Chest": "海盗宝箱",
        "Pirate Refinement Chest": "海盗精炼宝箱",
        "Purdora's Box (Skilling)": "紫多拉之盒（生活）",
        "Purdora's Box (Combat)": "紫多拉之盒（战斗）",
        "Labyrinth Refinement Chest": "迷宫精炼宝箱",
        "Scroll Of Gathering": "采集卷轴",
        "Scroll Of Gourmet": "美食卷轴",
        "Scroll Of Processing": "加工卷轴",
        "Scroll Of Efficiency": "效率卷轴",
        "Scroll Of Action Speed": "行动速度卷轴",
        "Scroll Of Combat Drop": "战斗掉落卷轴",
        "Scroll Of Attack Speed": "攻击速度卷轴",
        "Scroll Of Cast Speed": "施法速度卷轴",
        "Scroll Of Damage": "伤害卷轴",
        "Scroll Of Critical Rate": "暴击率卷轴",
        "Scroll Of Wisdom": "经验卷轴",
        "Scroll Of Rare Find": "稀有发现卷轴",
        "Blue Key Fragment": "蓝色钥匙碎片",
        "Green Key Fragment": "绿色钥匙碎片",
        "Purple Key Fragment": "紫色钥匙碎片",
        "White Key Fragment": "白色钥匙碎片",
        "Orange Key Fragment": "橙色钥匙碎片",
        "Brown Key Fragment": "棕色钥匙碎片",
        "Stone Key Fragment": "石头钥匙碎片",
        "Dark Key Fragment": "黑暗钥匙碎片",
        "Burning Key Fragment": "燃烧钥匙碎片",
        "Chimerical Entry Key": "奇幻钥匙",
        "Chimerical Chest Key": "奇幻宝箱钥匙",
        "Sinister Entry Key": "阴森钥匙",
        "Sinister Chest Key": "阴森宝箱钥匙",
        "Enchanted Entry Key": "秘法钥匙",
        "Enchanted Chest Key": "秘法宝箱钥匙",
        "Pirate Entry Key": "海盗钥匙",
        "Pirate Chest Key": "海盗宝箱钥匙",
        "Donut": "甜甜圈",
        "Blueberry Donut": "蓝莓甜甜圈",
        "Blackberry Donut": "黑莓甜甜圈",
        "Strawberry Donut": "草莓甜甜圈",
        "Mooberry Donut": "哞莓甜甜圈",
        "Marsberry Donut": "火星莓甜甜圈",
        "Spaceberry Donut": "太空莓甜甜圈",
        "Cupcake": "纸杯蛋糕",
        "Blueberry Cake": "蓝莓蛋糕",
        "Blackberry Cake": "黑莓蛋糕",
        "Strawberry Cake": "草莓蛋糕",
        "Mooberry Cake": "哞莓蛋糕",
        "Marsberry Cake": "火星莓蛋糕",
        "Spaceberry Cake": "太空莓蛋糕",
        "Gummy": "软糖",
        "Apple Gummy": "苹果软糖",
        "Orange Gummy": "橙子软糖",
        "Plum Gummy": "李子软糖",
        "Peach Gummy": "桃子软糖",
        "Dragon Fruit Gummy": "火龙果软糖",
        "Star Fruit Gummy": "杨桃软糖",
        "Yogurt": "酸奶",
        "Apple Yogurt": "苹果酸奶",
        "Orange Yogurt": "橙子酸奶",
        "Plum Yogurt": "李子酸奶",
        "Peach Yogurt": "桃子酸奶",
        "Dragon Fruit Yogurt": "火龙果酸奶",
        "Star Fruit Yogurt": "杨桃酸奶",
        "Milking Tea": "挤奶茶",
        "Foraging Tea": "采摘茶",
        "Woodcutting Tea": "伐木茶",
        "Cooking Tea": "烹饪茶",
        "Brewing Tea": "冲泡茶",
        "Alchemy Tea": "炼金茶",
        "Enhancing Tea": "强化茶",
        "Cheesesmithing Tea": "奶酪锻造茶",
        "Crafting Tea": "制作茶",
        "Tailoring Tea": "缝纫茶",
        "Super Milking Tea": "超级挤奶茶",
        "Super Foraging Tea": "超级采摘茶",
        "Super Woodcutting Tea": "超级伐木茶",
        "Super Cooking Tea": "超级烹饪茶",
        "Super Brewing Tea": "超级冲泡茶",
        "Super Alchemy Tea": "超级炼金茶",
        "Super Enhancing Tea": "超级强化茶",
        "Super Cheesesmithing Tea": "超级奶酪锻造茶",
        "Super Crafting Tea": "超级制作茶",
        "Super Tailoring Tea": "超级缝纫茶",
        "Ultra Milking Tea": "究极挤奶茶",
        "Ultra Foraging Tea": "究极采摘茶",
        "Ultra Woodcutting Tea": "究极伐木茶",
        "Ultra Cooking Tea": "究极烹饪茶",
        "Ultra Brewing Tea": "究极冲泡茶",
        "Ultra Alchemy Tea": "究极炼金茶",
        "Ultra Enhancing Tea": "究极强化茶",
        "Ultra Cheesesmithing Tea": "究极奶酪锻造茶",
        "Ultra Crafting Tea": "究极制作茶",
        "Ultra Tailoring Tea": "究极缝纫茶",
        "Gathering Tea": "采集茶",
        "Gourmet Tea": "美食茶",
        "Wisdom Tea": "经验茶",
        "Processing Tea": "加工茶",
        "Efficiency Tea": "效率茶",
        "Artisan Tea": "工匠茶",
        "Catalytic Tea": "催化茶",
        "Blessed Tea": "福气茶",
        "Stamina Coffee": "耐力咖啡",
        "Intelligence Coffee": "智力咖啡",
        "Defense Coffee": "防御咖啡",
        "Attack Coffee": "攻击咖啡",
        "Melee Coffee": "近战咖啡",
        "Ranged Coffee": "远程咖啡",
        "Magic Coffee": "魔法咖啡",
        "Super Stamina Coffee": "超级耐力咖啡",
        "Super Intelligence Coffee": "超级智力咖啡",
        "Super Defense Coffee": "超级防御咖啡",
        "Super Attack Coffee": "超级攻击咖啡",
        "Super Melee Coffee": "超级近战咖啡",
        "Super Ranged Coffee": "超级远程咖啡",
        "Super Magic Coffee": "超级魔法咖啡",
        "Ultra Stamina Coffee": "究极耐力咖啡",
        "Ultra Intelligence Coffee": "究极智力咖啡",
        "Ultra Defense Coffee": "究极防御咖啡",
        "Ultra Attack Coffee": "究极攻击咖啡",
        "Ultra Melee Coffee": "究极近战咖啡",
        "Ultra Ranged Coffee": "究极远程咖啡",
        "Ultra Magic Coffee": "究极魔法咖啡",
        "Wisdom Coffee": "经验咖啡",
        "Lucky Coffee": "幸运咖啡",
        "Swiftness Coffee": "迅捷咖啡",
        "Channeling Coffee": "吟唱咖啡",
        "Critical Coffee": "暴击咖啡",
        "Poke": "破胆之刺",
        "Impale": "透骨之刺",
        "Puncture": "破甲之刺",
        "Penetrating Strike": "贯心之刺",
        "Scratch": "爪影斩",
        "Cleave": "分裂斩",
        "Maim": "血刃斩",
        "Crippling Slash": "致残斩",
        "Smack": "重碾",
        "Sweep": "重扫",
        "Stunning Blow": "重锤",
        "Fracturing Impact": "碎裂冲击",
        "Shield Bash": "盾击",
        "Quick Shot": "快速射击",
        "Aqua Arrow": "流水箭",
        "Flame Arrow": "烈焰箭",
        "Rain Of Arrows": "箭雨",
        "Silencing Shot": "沉默之箭",
        "Steady Shot": "稳定射击",
        "Pestilent Shot": "疫病射击",
        "Penetrating Shot": "贯穿射击",
        "Water Strike": "流水冲击",
        "Ice Spear": "冰枪术",
        "Frost Surge": "冰霜爆裂",
        "Mana Spring": "法力喷泉",
        "Entangle": "缠绕",
        "Toxic Pollen": "剧毒粉尘",
        "Nature's Veil": "自然菌幕",
        "Life Drain": "生命吸取",
        "Fireball": "火球",
        "Flame Blast": "熔岩爆裂",
        "Firestorm": "火焰风暴",
        "Smoke Burst": "烟爆灭影",
        "Minor Heal": "初级自愈术",
        "Heal": "自愈术",
        "Quick Aid": "快速治疗术",
        "Rejuvenate": "群体治疗术",
        "Taunt": "嘲讽",
        "Provoke": "挑衅",
        "Toughness": "坚韧",
        "Elusiveness": "闪避",
        "Precision": "精确",
        "Berserk": "狂暴",
        "Elemental Affinity": "元素增幅",
        "Frenzy": "狂速",
        "Spike Shell": "尖刺防护",
        "Retribution": "惩戒",
        "Vampirism": "吸血",
        "Revive": "复活",
        "Insanity": "疯狂",
        "Invincible": "无敌",
        "Speed Aura": "速度光环",
        "Guardian Aura": "守护光环",
        "Fierce Aura": "物理光环",
        "Critical Aura": "暴击光环",
        "Mystic Aura": "元素光环",
        "Gobo Stabber": "哥布林长剑",
        "Gobo Slasher": "哥布林关刀",
        "Gobo Smasher": "哥布林狼牙棒",
        "Spiked Bulwark": "尖刺重盾",
        "Werewolf Slasher": "狼人关刀",
        "Griffin Bulwark": "狮鹫重盾",
        "Griffin Bulwark ★": "狮鹫重盾 ★",
        "Gobo Shooter": "哥布林弹弓",
        "Vampiric Bow": "吸血弓",
        "Cursed Bow": "咒怨之弓",
        "Cursed Bow ★": "咒怨之弓 ★",
        "Gobo Boomstick": "哥布林火棍",
        "Cheese Bulwark": "奶酪重盾",
        "Verdant Bulwark": "翠绿重盾",
        "Azure Bulwark": "蔚蓝重盾",
        "Burble Bulwark": "深紫重盾",
        "Crimson Bulwark": "绛红重盾",
        "Rainbow Bulwark": "彩虹重盾",
        "Holy Bulwark": "神圣重盾",
        "Wooden Bow": "木弓",
        "Birch Bow": "桦木弓",
        "Cedar Bow": "雪松弓",
        "Purpleheart Bow": "紫心弓",
        "Ginkgo Bow": "银杏弓",
        "Redwood Bow": "红杉弓",
        "Arcane Bow": "神秘弓",
        "Stalactite Spear": "石钟长枪",
        "Granite Bludgeon": "花岗岩大棒",
        "Furious Spear": "狂怒长枪",
        "Furious Spear ★": "狂怒长枪 ★",
        "Regal Sword": "君王之剑",
        "Regal Sword ★": "君王之剑 ★",
        "Chaotic Flail": "混沌连枷",
        "Chaotic Flail ★": "混沌连枷 ★",
        "Soul Hunter Crossbow": "灵魂猎手弩",
        "Sundering Crossbow": "裂空之弩",
        "Sundering Crossbow ★": "裂空之弩 ★",
        "Frost Staff": "冰霜法杖",
        "Infernal Battlestaff": "炼狱法杖",
        "Jackalope Staff": "鹿角兔之杖",
        "Rippling Trident": "涟漪三叉戟",
        "Rippling Trident ★": "涟漪三叉戟 ★",
        "Blooming Trident": "绽放三叉戟",
        "Blooming Trident ★": "绽放三叉戟 ★",
        "Blazing Trident": "炽焰三叉戟",
        "Blazing Trident ★": "炽焰三叉戟 ★",
        "Cheese Sword": "奶酪剑",
        "Verdant Sword": "翠绿剑",
        "Azure Sword": "蔚蓝剑",
        "Burble Sword": "深紫剑",
        "Crimson Sword": "绛红剑",
        "Rainbow Sword": "彩虹剑",
        "Holy Sword": "神圣剑",
        "Cheese Spear": "奶酪长枪",
        "Verdant Spear": "翠绿长枪",
        "Azure Spear": "蔚蓝长枪",
        "Burble Spear": "深紫长枪",
        "Crimson Spear": "绛红长枪",
        "Rainbow Spear": "彩虹长枪",
        "Holy Spear": "神圣长枪",
        "Cheese Mace": "奶酪钉头锤",
        "Verdant Mace": "翠绿钉头锤",
        "Azure Mace": "蔚蓝钉头锤",
        "Burble Mace": "深紫钉头锤",
        "Crimson Mace": "绛红钉头锤",
        "Rainbow Mace": "彩虹钉头锤",
        "Holy Mace": "神圣钉头锤",
        "Wooden Crossbow": "木弩",
        "Birch Crossbow": "桦木弩",
        "Cedar Crossbow": "雪松弩",
        "Purpleheart Crossbow": "紫心弩",
        "Ginkgo Crossbow": "银杏弩",
        "Redwood Crossbow": "红杉弩",
        "Arcane Crossbow": "神秘弩",
        "Wooden Water Staff": "木制水法杖",
        "Birch Water Staff": "桦木水法杖",
        "Cedar Water Staff": "雪松水法杖",
        "Purpleheart Water Staff": "紫心水法杖",
        "Ginkgo Water Staff": "银杏水法杖",
        "Redwood Water Staff": "红杉水法杖",
        "Arcane Water Staff": "神秘水法杖",
        "Wooden Nature Staff": "木制自然法杖",
        "Birch Nature Staff": "桦木自然法杖",
        "Cedar Nature Staff": "雪松自然法杖",
        "Purpleheart Nature Staff": "紫心自然法杖",
        "Ginkgo Nature Staff": "银杏自然法杖",
        "Redwood Nature Staff": "红杉自然法杖",
        "Arcane Nature Staff": "神秘自然法杖",
        "Wooden Fire Staff": "木制火法杖",
        "Birch Fire Staff": "桦木火法杖",
        "Cedar Fire Staff": "雪松火法杖",
        "Purpleheart Fire Staff": "紫心火法杖",
        "Ginkgo Fire Staff": "银杏火法杖",
        "Redwood Fire Staff": "红杉火法杖",
        "Arcane Fire Staff": "神秘火法杖",
        "Eye Watch": "掌上监工",
        "Snake Fang Dirk": "蛇牙短剑",
        "Vision Shield": "视觉盾",
        "Gobo Defender": "哥布林防御者",
        "Vampire Fang Dirk": "吸血鬼短剑",
        "Knight's Aegis": "骑士盾",
        "Knight's Aegis ★": "骑士盾 ★",
        "Treant Shield": "树人盾",
        "Manticore Shield": "蝎狮盾",
        "Tome Of Healing": "治疗之书",
        "Tome Of The Elements": "元素之书",
        "Watchful Relic": "警戒遗物",
        "Bishop's Codex": "主教法典",
        "Bishop's Codex ★": "主教法典 ★",
        "Cheese Buckler": "奶酪圆盾",
        "Verdant Buckler": "翠绿圆盾",
        "Azure Buckler": "蔚蓝圆盾",
        "Burble Buckler": "深紫圆盾",
        "Crimson Buckler": "绛红圆盾",
        "Rainbow Buckler": "彩虹圆盾",
        "Holy Buckler": "神圣圆盾",
        "Wooden Shield": "木盾",
        "Birch Shield": "桦木盾",
        "Cedar Shield": "雪松盾",
        "Purpleheart Shield": "紫心盾",
        "Ginkgo Shield": "银杏盾",
        "Redwood Shield": "红杉盾",
        "Arcane Shield": "神秘盾",
        "Gatherer Cape": "采集者披风",
        "Gatherer Cape ★": "采集者披风 ★",
        "Artificer Cape": "工匠披风",
        "Artificer Cape ★": "工匠披风 ★",
        "Culinary Cape": "厨师披风",
        "Culinary Cape ★": "厨师披风 ★",
        "Chance Cape": "机缘披风",
        "Chance Cape ★": "机缘披风 ★",
        "Sinister Cape": "阴森披风",
        "Sinister Cape ★": "阴森披风 ★",
        "Chimerical Quiver": "奇幻箭袋",
        "Chimerical Quiver ★": "奇幻箭袋 ★",
        "Enchanted Cloak": "秘法披风",
        "Enchanted Cloak ★": "秘法披风 ★",
        "Red Culinary Hat": "红色厨师帽",
        "Snail Shell Helmet": "蜗牛壳头盔",
        "Vision Helmet": "视觉头盔",
        "Fluffy Red Hat": "蓬松红帽子",
        "Corsair Helmet": "掠夺者头盔",
        "Corsair Helmet ★": "掠夺者头盔 ★",
        "Acrobatic Hood": "杂技师兜帽",
        "Acrobatic Hood ★": "杂技师兜帽 ★",
        "Magician's Hat": "魔术师帽",
        "Magician's Hat ★": "魔术师帽 ★",
        "Cheese Helmet": "奶酪头盔",
        "Verdant Helmet": "翠绿头盔",
        "Azure Helmet": "蔚蓝头盔",
        "Burble Helmet": "深紫头盔",
        "Crimson Helmet": "绛红头盔",
        "Rainbow Helmet": "彩虹头盔",
        "Holy Helmet": "神圣头盔",
        "Rough Hood": "粗糙兜帽",
        "Reptile Hood": "爬行动物兜帽",
        "Gobo Hood": "哥布林兜帽",
        "Beast Hood": "野兽兜帽",
        "Umbral Hood": "暗影兜帽",
        "Cotton Hat": "棉帽",
        "Linen Hat": "亚麻帽",
        "Bamboo Hat": "竹帽",
        "Silk Hat": "丝帽",
        "Radiant Hat": "光辉帽",
        "Dairyhand's Top": "挤奶工上衣",
        "Forager's Top": "采摘者上衣",
        "Lumberjack's Top": "伐木工上衣",
        "Cheesemaker's Top": "奶酪师上衣",
        "Crafter's Top": "工匠上衣",
        "Tailor's Top": "裁缝上衣",
        "Chef's Top": "厨师上衣",
        "Brewer's Top": "饮品师上衣",
        "Alchemist's Top": "炼金师上衣",
        "Enhancer's Top": "强化师上衣",
        "Gator Vest": "鳄鱼马甲",
        "Turtle Shell Body": "龟壳胸甲",
        "Colossus Plate Body": "巨像胸甲",
        "Demonic Plate Body": "恶魔胸甲",
        "Anchorbound Plate Body": "锚定胸甲",
        "Anchorbound Plate Body ★": "锚定胸甲 ★",
        "Maelstrom Plate Body": "怒涛胸甲",
        "Maelstrom Plate Body ★": "怒涛胸甲 ★",
        "Marine Tunic": "海洋皮衣",
        "Revenant Tunic": "亡灵皮衣",
        "Griffin Tunic": "狮鹫皮衣",
        "Kraken Tunic": "克拉肯皮衣",
        "Kraken Tunic ★": "克拉肯皮衣 ★",
        "Icy Robe Top": "冰霜袍服",
        "Flaming Robe Top": "烈焰袍服",
        "Luna Robe Top": "月神袍服",
        "Royal Water Robe Top": "皇家水系袍服",
        "Royal Water Robe Top ★": "皇家水系袍服 ★",
        "Royal Nature Robe Top": "皇家自然系袍服",
        "Royal Nature Robe Top ★": "皇家自然系袍服 ★",
        "Royal Fire Robe Top": "皇家火系袍服",
        "Royal Fire Robe Top ★": "皇家火系袍服 ★",
        "Cheese Plate Body": "奶酪胸甲",
        "Verdant Plate Body": "翠绿胸甲",
        "Azure Plate Body": "蔚蓝胸甲",
        "Burble Plate Body": "深紫胸甲",
        "Crimson Plate Body": "绛红胸甲",
        "Rainbow Plate Body": "彩虹胸甲",
        "Holy Plate Body": "神圣胸甲",
        "Rough Tunic": "粗糙皮衣",
        "Reptile Tunic": "爬行动物皮衣",
        "Gobo Tunic": "哥布林皮衣",
        "Beast Tunic": "野兽皮衣",
        "Umbral Tunic": "暗影皮衣",
        "Cotton Robe Top": "棉袍服",
        "Linen Robe Top": "亚麻袍服",
        "Bamboo Robe Top": "竹袍服",
        "Silk Robe Top": "丝绸袍服",
        "Radiant Robe Top": "光辉袍服",
        "Dairyhand's Bottoms": "挤奶工下装",
        "Forager's Bottoms": "采摘者下装",
        "Lumberjack's Bottoms": "伐木工下装",
        "Cheesemaker's Bottoms": "奶酪师下装",
        "Crafter's Bottoms": "工匠下装",
        "Tailor's Bottoms": "裁缝下装",
        "Chef's Bottoms": "厨师下装",
        "Brewer's Bottoms": "饮品师下装",
        "Alchemist's Bottoms": "炼金师下装",
        "Enhancer's Bottoms": "强化师下装",
        "Turtle Shell Legs": "龟壳腿甲",
        "Colossus Plate Legs": "巨像腿甲",
        "Demonic Plate Legs": "恶魔腿甲",
        "Anchorbound Plate Legs": "锚定腿甲",
        "Anchorbound Plate Legs ★": "锚定腿甲 ★",
        "Maelstrom Plate Legs": "怒涛腿甲",
        "Maelstrom Plate Legs ★": "怒涛腿甲 ★",
        "Marine Chaps": "航海皮裤",
        "Revenant Chaps": "亡灵皮裤",
        "Griffin Chaps": "狮鹫皮裤",
        "Kraken Chaps": "克拉肯皮裤",
        "Kraken Chaps ★": "克拉肯皮裤 ★",
        "Icy Robe Bottoms": "冰霜袍裙",
        "Flaming Robe Bottoms": "烈焰袍裙",
        "Luna Robe Bottoms": "月神袍裙",
        "Royal Water Robe Bottoms": "皇家水系袍裙",
        "Royal Water Robe Bottoms ★": "皇家水系袍裙 ★",
        "Royal Nature Robe Bottoms": "皇家自然系袍裙",
        "Royal Nature Robe Bottoms ★": "皇家自然系袍裙 ★",
        "Royal Fire Robe Bottoms": "皇家火系袍裙",
        "Royal Fire Robe Bottoms ★": "皇家火系袍裙 ★",
        "Cheese Plate Legs": "奶酪腿甲",
        "Verdant Plate Legs": "翠绿腿甲",
        "Azure Plate Legs": "蔚蓝腿甲",
        "Burble Plate Legs": "深紫腿甲",
        "Crimson Plate Legs": "绛红腿甲",
        "Rainbow Plate Legs": "彩虹腿甲",
        "Holy Plate Legs": "神圣腿甲",
        "Rough Chaps": "粗糙皮裤",
        "Reptile Chaps": "爬行动物皮裤",
        "Gobo Chaps": "哥布林皮裤",
        "Beast Chaps": "野兽皮裤",
        "Umbral Chaps": "暗影皮裤",
        "Cotton Robe Bottoms": "棉袍裙",
        "Linen Robe Bottoms": "亚麻袍裙",
        "Bamboo Robe Bottoms": "竹袍裙",
        "Silk Robe Bottoms": "丝绸袍裙",
        "Radiant Robe Bottoms": "光辉袍裙",
        "Enchanted Gloves": "附魔手套",
        "Pincer Gloves": "蟹钳手套",
        "Panda Gloves": "熊猫手套",
        "Magnetic Gloves": "磁力手套",
        "Dodocamel Gauntlets": "渡渡驼护手",
        "Dodocamel Gauntlets ★": "渡渡驼护手 ★",
        "Sighted Bracers": "瞄准护腕",
        "Marksman Bracers": "神射护腕",
        "Marksman Bracers ★": "神射护腕 ★",
        "Chrono Gloves": "时空手套",
        "Cheese Gauntlets": "奶酪护手",
        "Verdant Gauntlets": "翠绿护手",
        "Azure Gauntlets": "蔚蓝护手",
        "Burble Gauntlets": "深紫护手",
        "Crimson Gauntlets": "绛红护手",
        "Rainbow Gauntlets": "彩虹护手",
        "Holy Gauntlets": "神圣护手",
        "Rough Bracers": "粗糙护腕",
        "Reptile Bracers": "爬行动物护腕",
        "Gobo Bracers": "哥布林护腕",
        "Beast Bracers": "野兽护腕",
        "Umbral Bracers": "暗影护腕",
        "Cotton Gloves": "棉手套",
        "Linen Gloves": "亚麻手套",
        "Bamboo Gloves": "竹手套",
        "Silk Gloves": "丝手套",
        "Radiant Gloves": "光辉手套",
        "Collector's Boots": "收藏家靴",
        "Shoebill Shoes": "鲸头鹳鞋",
        "Black Bear Shoes": "黑熊鞋",
        "Grizzly Bear Shoes": "棕熊鞋",
        "Polar Bear Shoes": "北极熊鞋",
        "Pathbreaker Boots": "开路者靴",
        "Pathbreaker Boots ★": "开路者靴 ★",
        "Centaur Boots": "半人马靴",
        "Pathfinder Boots": "探路者靴",
        "Pathfinder Boots ★": "探路者靴 ★",
        "Sorcerer Boots": "巫师靴",
        "Pathseeker Boots": "寻路者靴",
        "Pathseeker Boots ★": "寻路者靴 ★",
        "Cheese Boots": "奶酪靴",
        "Verdant Boots": "翠绿靴",
        "Azure Boots": "蔚蓝靴",
        "Burble Boots": "深紫靴",
        "Crimson Boots": "绛红靴",
        "Rainbow Boots": "彩虹靴",
        "Holy Boots": "神圣靴",
        "Rough Boots": "粗糙靴",
        "Reptile Boots": "爬行动物靴",
        "Gobo Boots": "哥布林靴",
        "Beast Boots": "野兽靴",
        "Umbral Boots": "暗影靴",
        "Cotton Boots": "棉靴",
        "Linen Boots": "亚麻靴",
        "Bamboo Boots": "竹靴",
        "Silk Boots": "丝靴",
        "Radiant Boots": "光辉靴",
        "Small Pouch": "小袋子",
        "Medium Pouch": "中袋子",
        "Large Pouch": "大袋子",
        "Giant Pouch": "巨大袋子",
        "Gluttonous Pouch": "贪食之袋",
        "Guzzling Pouch": "暴饮之囊",
        "Necklace Of Efficiency": "效率项链",
        "Fighter Necklace": "战士项链",
        "Ranger Necklace": "射手项链",
        "Wizard Necklace": "巫师项链",
        "Necklace Of Wisdom": "经验项链",
        "Necklace Of Speed": "速度项链",
        "Philosopher's Necklace": "贤者项链",
        "Earrings Of Gathering": "采集耳环",
        "Earrings Of Essence Find": "精华发现耳环",
        "Earrings Of Armor": "护甲耳环",
        "Earrings Of Regeneration": "恢复耳环",
        "Earrings Of Resistance": "抗性耳环",
        "Earrings Of Rare Find": "稀有发现耳环",
        "Earrings Of Critical Strike": "暴击耳环",
        "Philosopher's Earrings": "贤者耳环",
        "Ring Of Gathering": "采集戒指",
        "Ring Of Essence Find": "精华发现戒指",
        "Ring Of Armor": "护甲戒指",
        "Ring Of Regeneration": "恢复戒指",
        "Ring Of Resistance": "抗性戒指",
        "Ring Of Rare Find": "稀有发现戒指",
        "Ring Of Critical Strike": "暴击戒指",
        "Philosopher's Ring": "贤者戒指",
        "Trainee Milking Charm": "实习挤奶护符",
        "Basic Milking Charm": "基础挤奶护符",
        "Advanced Milking Charm": "高级挤奶护符",
        "Expert Milking Charm": "专家挤奶护符",
        "Master Milking Charm": "大师挤奶护符",
        "Grandmaster Milking Charm": "宗师挤奶护符",
        "Trainee Foraging Charm": "实习采摘护符",
        "Basic Foraging Charm": "基础采摘护符",
        "Advanced Foraging Charm": "高级采摘护符",
        "Expert Foraging Charm": "专家采摘护符",
        "Master Foraging Charm": "大师采摘护符",
        "Grandmaster Foraging Charm": "宗师采摘护符",
        "Trainee Woodcutting Charm": "实习伐木护符",
        "Basic Woodcutting Charm": "基础伐木护符",
        "Advanced Woodcutting Charm": "高级伐木护符",
        "Expert Woodcutting Charm": "专家伐木护符",
        "Master Woodcutting Charm": "大师伐木护符",
        "Grandmaster Woodcutting Charm": "宗师伐木护符",
        "Trainee Cheesesmithing Charm": "实习奶酪锻造护符",
        "Basic Cheesesmithing Charm": "基础奶酪锻造护符",
        "Advanced Cheesesmithing Charm": "高级奶酪锻造护符",
        "Expert Cheesesmithing Charm": "专家奶酪锻造护符",
        "Master Cheesesmithing Charm": "大师奶酪锻造护符",
        "Grandmaster Cheesesmithing Charm": "宗师奶酪锻造护符",
        "Trainee Crafting Charm": "实习制作护符",
        "Basic Crafting Charm": "基础制作护符",
        "Advanced Crafting Charm": "高级制作护符",
        "Expert Crafting Charm": "专家制作护符",
        "Master Crafting Charm": "大师制作护符",
        "Grandmaster Crafting Charm": "宗师制作护符",
        "Trainee Tailoring Charm": "实习缝纫护符",
        "Basic Tailoring Charm": "基础缝纫护符",
        "Advanced Tailoring Charm": "高级缝纫护符",
        "Expert Tailoring Charm": "专家缝纫护符",
        "Master Tailoring Charm": "大师缝纫护符",
        "Grandmaster Tailoring Charm": "宗师缝纫护符",
        "Trainee Cooking Charm": "实习烹饪护符",
        "Basic Cooking Charm": "基础烹饪护符",
        "Advanced Cooking Charm": "高级烹饪护符",
        "Expert Cooking Charm": "专家烹饪护符",
        "Master Cooking Charm": "大师烹饪护符",
        "Grandmaster Cooking Charm": "宗师烹饪护符",
        "Trainee Brewing Charm": "实习冲泡护符",
        "Basic Brewing Charm": "基础冲泡护符",
        "Advanced Brewing Charm": "高级冲泡护符",
        "Expert Brewing Charm": "专家冲泡护符",
        "Master Brewing Charm": "大师冲泡护符",
        "Grandmaster Brewing Charm": "宗师冲泡护符",
        "Trainee Alchemy Charm": "实习炼金护符",
        "Basic Alchemy Charm": "基础炼金护符",
        "Advanced Alchemy Charm": "高级炼金护符",
        "Expert Alchemy Charm": "专家炼金护符",
        "Master Alchemy Charm": "大师炼金护符",
        "Grandmaster Alchemy Charm": "宗师炼金护符",
        "Trainee Enhancing Charm": "实习强化护符",
        "Basic Enhancing Charm": "基础强化护符",
        "Advanced Enhancing Charm": "高级强化护符",
        "Expert Enhancing Charm": "专家强化护符",
        "Master Enhancing Charm": "大师强化护符",
        "Grandmaster Enhancing Charm": "宗师强化护符",
        "Trainee Stamina Charm": "实习耐力护符",
        "Basic Stamina Charm": "基础耐力护符",
        "Advanced Stamina Charm": "高级耐力护符",
        "Expert Stamina Charm": "专家耐力护符",
        "Master Stamina Charm": "大师耐力护符",
        "Grandmaster Stamina Charm": "宗师耐力护符",
        "Trainee Intelligence Charm": "实习智力护符",
        "Basic Intelligence Charm": "基础智力护符",
        "Advanced Intelligence Charm": "高级智力护符",
        "Expert Intelligence Charm": "专家智力护符",
        "Master Intelligence Charm": "大师智力护符",
        "Grandmaster Intelligence Charm": "宗师智力护符",
        "Trainee Attack Charm": "实习攻击护符",
        "Basic Attack Charm": "基础攻击护符",
        "Advanced Attack Charm": "高级攻击护符",
        "Expert Attack Charm": "专家攻击护符",
        "Master Attack Charm": "大师攻击护符",
        "Grandmaster Attack Charm": "宗师攻击护符",
        "Trainee Defense Charm": "实习防御护符",
        "Basic Defense Charm": "基础防御护符",
        "Advanced Defense Charm": "高级防御护符",
        "Expert Defense Charm": "专家防御护符",
        "Master Defense Charm": "大师防御护符",
        "Grandmaster Defense Charm": "宗师防御护符",
        "Trainee Melee Charm": "实习近战护符",
        "Basic Melee Charm": "基础近战护符",
        "Advanced Melee Charm": "高级近战护符",
        "Expert Melee Charm": "专家近战护符",
        "Master Melee Charm": "大师近战护符",
        "Grandmaster Melee Charm": "宗师近战护符",
        "Trainee Ranged Charm": "实习远程护符",
        "Basic Ranged Charm": "基础远程护符",
        "Advanced Ranged Charm": "高级远程护符",
        "Expert Ranged Charm": "专家远程护符",
        "Master Ranged Charm": "大师远程护符",
        "Grandmaster Ranged Charm": "宗师远程护符",
        "Trainee Magic Charm": "实习魔法护符",
        "Basic Magic Charm": "基础魔法护符",
        "Advanced Magic Charm": "高级魔法护符",
        "Expert Magic Charm": "专家魔法护符",
        "Master Magic Charm": "大师魔法护符",
        "Grandmaster Magic Charm": "宗师魔法护符",
        "Basic Task Badge": "基础任务徽章",
        "Advanced Task Badge": "高级任务徽章",
        "Expert Task Badge": "专家任务徽章",
        "Celestial Brush": "星空刷子",
        "Cheese Brush": "奶酪刷子",
        "Verdant Brush": "翠绿刷子",
        "Azure Brush": "蔚蓝刷子",
        "Burble Brush": "深紫刷子",
        "Crimson Brush": "绛红刷子",
        "Rainbow Brush": "彩虹刷子",
        "Holy Brush": "神圣刷子",
        "Celestial Shears": "星空剪刀",
        "Cheese Shears": "奶酪剪刀",
        "Verdant Shears": "翠绿剪刀",
        "Azure Shears": "蔚蓝剪刀",
        "Burble Shears": "深紫剪刀",
        "Crimson Shears": "绛红剪刀",
        "Rainbow Shears": "彩虹剪刀",
        "Holy Shears": "神圣剪刀",
        "Celestial Hatchet": "星空斧头",
        "Cheese Hatchet": "奶酪斧头",
        "Verdant Hatchet": "翠绿斧头",
        "Azure Hatchet": "蔚蓝斧头",
        "Burble Hatchet": "深紫斧头",
        "Crimson Hatchet": "绛红斧头",
        "Rainbow Hatchet": "彩虹斧头",
        "Holy Hatchet": "神圣斧头",
        "Celestial Hammer": "星空锤子",
        "Cheese Hammer": "奶酪锤子",
        "Verdant Hammer": "翠绿锤子",
        "Azure Hammer": "蔚蓝锤子",
        "Burble Hammer": "深紫锤子",
        "Crimson Hammer": "绛红锤子",
        "Rainbow Hammer": "彩虹锤子",
        "Holy Hammer": "神圣锤子",
        "Celestial Chisel": "星空凿子",
        "Cheese Chisel": "奶酪凿子",
        "Verdant Chisel": "翠绿凿子",
        "Azure Chisel": "蔚蓝凿子",
        "Burble Chisel": "深紫凿子",
        "Crimson Chisel": "绛红凿子",
        "Rainbow Chisel": "彩虹凿子",
        "Holy Chisel": "神圣凿子",
        "Celestial Needle": "星空针",
        "Cheese Needle": "奶酪针",
        "Verdant Needle": "翠绿针",
        "Azure Needle": "蔚蓝针",
        "Burble Needle": "深紫针",
        "Crimson Needle": "绛红针",
        "Rainbow Needle": "彩虹针",
        "Holy Needle": "神圣针",
        "Celestial Spatula": "星空锅铲",
        "Cheese Spatula": "奶酪锅铲",
        "Verdant Spatula": "翠绿锅铲",
        "Azure Spatula": "蔚蓝锅铲",
        "Burble Spatula": "深紫锅铲",
        "Crimson Spatula": "绛红锅铲",
        "Rainbow Spatula": "彩虹锅铲",
        "Holy Spatula": "神圣锅铲",
        "Celestial Pot": "星空壶",
        "Cheese Pot": "奶酪壶",
        "Verdant Pot": "翠绿壶",
        "Azure Pot": "蔚蓝壶",
        "Burble Pot": "深紫壶",
        "Crimson Pot": "绛红壶",
        "Rainbow Pot": "彩虹壶",
        "Holy Pot": "神圣壶",
        "Celestial Alembic": "星空蒸馏器",
        "Cheese Alembic": "奶酪蒸馏器",
        "Verdant Alembic": "翠绿蒸馏器",
        "Azure Alembic": "蔚蓝蒸馏器",
        "Burble Alembic": "深紫蒸馏器",
        "Crimson Alembic": "绛红蒸馏器",
        "Rainbow Alembic": "彩虹蒸馏器",
        "Holy Alembic": "神圣蒸馏器",
        "Celestial Enhancer": "星空强化器",
        "Cheese Enhancer": "奶酪强化器",
        "Verdant Enhancer": "翠绿强化器",
        "Azure Enhancer": "蔚蓝强化器",
        "Burble Enhancer": "深紫强化器",
        "Crimson Enhancer": "绛红强化器",
        "Rainbow Enhancer": "彩虹强化器",
        "Holy Enhancer": "神圣强化器",
        "Milk": "牛奶",
        "Verdant Milk": "翠绿牛奶",
        "Azure Milk": "蔚蓝牛奶",
        "Burble Milk": "深紫牛奶",
        "Crimson Milk": "绛红牛奶",
        "Rainbow Milk": "彩虹牛奶",
        "Holy Milk": "神圣牛奶",
        "Cheese": "奶酪",
        "Verdant Cheese": "翠绿奶酪",
        "Azure Cheese": "蔚蓝奶酪",
        "Burble Cheese": "深紫奶酪",
        "Crimson Cheese": "绛红奶酪",
        "Rainbow Cheese": "彩虹奶酪",
        "Holy Cheese": "神圣奶酪",
        "Log": "原木",
        "Birch Log": "白桦原木",
        "Cedar Log": "雪松原木",
        "Purpleheart Log": "紫心原木",
        "Ginkgo Log": "银杏原木",
        "Redwood Log": "红杉原木",
        "Arcane Log": "神秘原木",
        "Lumber": "木板",
        "Birch Lumber": "白桦木板",
        "Cedar Lumber": "雪松木板",
        "Purpleheart Lumber": "紫心木板",
        "Ginkgo Lumber": "银杏木板",
        "Redwood Lumber": "红杉木板",
        "Arcane Lumber": "神秘木板",
        "Rough Hide": "粗糙兽皮",
        "Reptile Hide": "爬行动物皮",
        "Gobo Hide": "哥布林皮",
        "Beast Hide": "野兽皮",
        "Umbral Hide": "暗影皮",
        "Rough Leather": "粗糙皮革",
        "Reptile Leather": "爬行动物皮革",
        "Gobo Leather": "哥布林皮革",
        "Beast Leather": "野兽皮革",
        "Umbral Leather": "暗影皮革",
        "Cotton": "棉花",
        "Flax": "亚麻",
        "Bamboo Branch": "竹子",
        "Cocoon": "蚕茧",
        "Radiant Fiber": "光辉纤维",
        "Cotton Fabric": "棉花布料",
        "Linen Fabric": "亚麻布料",
        "Bamboo Fabric": "竹子布料",
        "Silk Fabric": "丝绸",
        "Radiant Fabric": "光辉布料",
        "Egg": "鸡蛋",
        "Wheat": "小麦",
        "Sugar": "糖",
        "Blueberry": "蓝莓",
        "Blackberry": "黑莓",
        "Strawberry": "草莓",
        "Mooberry": "哞莓",
        "Marsberry": "火星莓",
        "Spaceberry": "太空莓",
        "Apple": "苹果",
        "Orange": "橙子",
        "Plum": "李子",
        "Peach": "桃子",
        "Dragon Fruit": "火龙果",
        "Star Fruit": "杨桃",
        "Arabica Coffee Bean": "低级咖啡豆",
        "Robusta Coffee Bean": "中级咖啡豆",
        "Liberica Coffee Bean": "高级咖啡豆",
        "Excelsa Coffee Bean": "特级咖啡豆",
        "Fieriosa Coffee Bean": "火山咖啡豆",
        "Spacia Coffee Bean": "太空咖啡豆",
        "Green Tea Leaf": "绿茶叶",
        "Black Tea Leaf": "黑茶叶",
        "Burble Tea Leaf": "紫茶叶",
        "Moolong Tea Leaf": "哞龙茶叶",
        "Red Tea Leaf": "红茶叶",
        "Emp Tea Leaf": "虚空茶叶",
        "Catalyst Of Coinification": "点金催化剂",
        "Catalyst Of Decomposition": "分解催化剂",
        "Catalyst Of Transmutation": "转化催化剂",
        "Prime Catalyst": "至高催化剂",
        "Snake Fang": "蛇牙",
        "Shoebill Feather": "鲸头鹳羽毛",
        "Snail Shell": "蜗牛壳",
        "Crab Pincer": "蟹钳",
        "Turtle Shell": "乌龟壳",
        "Marine Scale": "海洋鳞片",
        "Treant Bark": "树皮",
        "Centaur Hoof": "半人马蹄",
        "Luna Wing": "月神翼",
        "Gobo Rag": "哥布林抹布",
        "Goggles": "护目镜",
        "Magnifying Glass": "放大镜",
        "Eye Of The Watcher": "观察者之眼",
        "Icy Cloth": "冰霜织物",
        "Flaming Cloth": "烈焰织物",
        "Sorcerer's Sole": "魔法师鞋底",
        "Chrono Sphere": "时空球",
        "Frost Sphere": "冰霜球",
        "Panda Fluff": "熊猫绒",
        "Black Bear Fluff": "黑熊绒",
        "Grizzly Bear Fluff": "棕熊绒",
        "Polar Bear Fluff": "北极熊绒",
        "Red Panda Fluff": "小熊猫绒",
        "Magnet": "磁铁",
        "Stalactite Shard": "钟乳石碎片",
        "Living Granite": "花岗岩",
        "Colossus Core": "巨像核心",
        "Vampire Fang": "吸血鬼之牙",
        "Werewolf Claw": "狼人之爪",
        "Revenant Anima": "亡者之魂",
        "Soul Fragment": "灵魂碎片",
        "Infernal Ember": "地狱余烬",
        "Demonic Core": "恶魔核心",
        "Griffin Leather": "狮鹫之皮",
        "Manticore Sting": "蝎狮之刺",
        "Jackalope Antler": "鹿角兔之角",
        "Dodocamel Plume": "渡渡驼之翎",
        "Griffin Talon": "狮鹫之爪",
        "Chimerical Refinement Shard": "奇幻精炼碎片",
        "Acrobat's Ribbon": "杂技师彩带",
        "Magician's Cloth": "魔术师织物",
        "Chaotic Chain": "混沌锁链",
        "Cursed Ball": "诅咒之球",
        "Sinister Refinement Shard": "阴森精炼碎片",
        "Royal Cloth": "皇家织物",
        "Knight's Ingot": "骑士之锭",
        "Bishop's Scroll": "主教卷轴",
        "Regal Jewel": "君王宝石",
        "Sundering Jewel": "裂空宝石",
        "Enchanted Refinement Shard": "秘法精炼碎片",
        "Marksman Brooch": "神射胸针",
        "Corsair Crest": "掠夺者徽章",
        "Damaged Anchor": "破损船锚",
        "Maelstrom Plating": "怒涛甲片",
        "Kraken Leather": "克拉肯皮革",
        "Kraken Fang": "克拉肯之牙",
        "Pirate Refinement Shard": "海盗精炼碎片",
        "Pathbreaker Lodestone": "开路者磁石",
        "Pathfinder Lodestone": "探路者磁石",
        "Pathseeker Lodestone": "寻路者磁石",
        "Labyrinth Refinement Shard": "迷宫精炼碎片",
        "Butter Of Proficiency": "精通之油",
        "Thread Of Expertise": "专精之线",
        "Branch Of Insight": "洞察之枝",
        "Gluttonous Energy": "贪食能量",
        "Guzzling Energy": "暴饮能量",
        "Milking Essence": "挤奶精华",
        "Foraging Essence": "采摘精华",
        "Woodcutting Essence": "伐木精华",
        "Cheesesmithing Essence": "奶酪锻造精华",
        "Crafting Essence": "制作精华",
        "Tailoring Essence": "缝纫精华",
        "Cooking Essence": "烹饪精华",
        "Brewing Essence": "冲泡精华",
        "Alchemy Essence": "炼金精华",
        "Enhancing Essence": "强化精华",
        "Swamp Essence": "沼泽精华",
        "Aqua Essence": "海洋精华",
        "Jungle Essence": "丛林精华",
        "Gobo Essence": "哥布林精华",
        "Eyessence": "眼精华",
        "Sorcerer Essence": "法师精华",
        "Bear Essence": "熊熊精华",
        "Golem Essence": "魔像精华",
        "Twilight Essence": "暮光精华",
        "Abyssal Essence": "地狱精华",
        "Chimerical Essence": "奇幻精华",
        "Sinister Essence": "阴森精华",
        "Enchanted Essence": "秘法精华",
        "Pirate Essence": "海盗精华",
        "Labyrinth Essence": "迷宫精华",
        "Task Crystal": "任务水晶",
        "Star Fragment": "星光碎片",
        "Pearl": "珍珠",
        "Amber": "琥珀",
        "Garnet": "石榴石",
        "Jade": "翡翠",
        "Amethyst": "紫水晶",
        "Moonstone": "月亮石",
        "Sunstone": "太阳石",
        "Philosopher's Stone": "贤者之石",
        "Crushed Pearl": "珍珠碎片",
        "Crushed Amber": "琥珀碎片",
        "Crushed Garnet": "石榴石碎片",
        "Crushed Jade": "翡翠碎片",
        "Crushed Amethyst": "紫水晶碎片",
        "Crushed Moonstone": "月亮石碎片",
        "Crushed Sunstone": "太阳石碎片",
        "Crushed Philosopher's Stone": "贤者之石碎片",
        "Shard Of Protection": "保护碎片",
        "Mirror Of Protection": "保护之镜",
        "Philosopher's Mirror": "贤者之镜",
        "Basic Torch": "基础火把",
        "Advanced Torch": "进阶火把",
        "Expert Torch": "专家火把",
        "Basic Shroud": "基础斗篷",
        "Advanced Shroud": "进阶斗篷",
        "Expert Shroud": "专家斗篷",
        "Basic Beacon": "基础探照灯",
        "Advanced Beacon": "进阶探照灯",
        "Expert Beacon": "专家探照灯",
        "Basic Food Crate": "基础食物箱",
        "Advanced Food Crate": "进阶食物箱",
        "Expert Food Crate": "专家食物箱",
        "Basic Tea Crate": "基础茶叶箱",
        "Advanced Tea Crate": "进阶茶叶箱",
        "Expert Tea Crate": "专家茶叶箱",
        "Basic Coffee Crate": "基础咖啡箱",
        "Advanced Coffee Crate": "进阶咖啡箱",
        "Expert Coffee Crate": "专家咖啡箱"
    }
    const specialItemPrices = {
        'Coin': {
            ask: 1,
            bid: 1
        },
        'Cowbell': {
            ask: Edible_Tools_Set.enableCowbellPrice ? (marketData?.market?.['Bag Of 10 Cowbells']?.ask ?? 210000) / 10 : -1,
            bid: Edible_Tools_Set.enableCowbellPrice ? (marketData?.market?.['Bag Of 10 Cowbells']?.bid ?? 205000) / 10 : -1
        },
        'Chimerical Token': {
            ask: marketData?.market?.['Chimerical Essence']?.ask ?? 600,
            bid: marketData?.market?.['Chimerical Essence']?.bid ?? 600
        },
        'Sinister Token': {
            ask: marketData?.market?.['Sinister Essence']?.ask ?? 900,
            bid: marketData?.market?.['Sinister Essence']?.bid ?? 900
        },
        'Enchanted Token': {
            ask: marketData?.market?.['Enchanted Essence']?.ask ?? 2000,
            bid: marketData?.market?.['Enchanted Essence']?.bid ?? 2000
        },
        'Pirate Token': {
            ask: marketData?.market?.['Pirate Essence']?.ask ?? 4000,
            bid: marketData?.market?.['Pirate Essence']?.bid ?? 4000
        },
        'Chimerical Quiver': {
            ask: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.ask ?? 12500000) : -1,
            bid: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.bid ?? 12000000) : -1
        },
        'Sinister Cape': {
            ask: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.ask ?? 12500000) : -1,
            bid: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.bid ?? 12000000) : -1
        },
        'Enchanted Cloak': {
            ask: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.ask ?? 12500000) : -1,
            bid: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.bid ?? 12000000) : -1
        }
    };

    const chestCosts = {
        "Chimerical Chest": {
            keyAsk: marketData?.market?.['Chimerical Chest Key']?.ask ?? 3000e3,
            keyBid: marketData?.market?.['Chimerical Chest Key']?.bid ?? 3000e3,
            entryAsk: marketData?.market?.['Chimerical Entry Key']?.ask ?? 280e3,
            entryBid: marketData?.market?.['Chimerical Entry Key']?.bid ?? 280e3
        },
        "Sinister Chest": {
            keyAsk: marketData?.market?.['Sinister Chest Key']?.ask ?? 5600e3,
            keyBid: marketData?.market?.['Sinister Chest Key']?.bid ?? 5400e3,
            entryAsk: marketData?.market?.['Sinister Entry Key']?.ask ?? 300e3,
            entryBid: marketData?.market?.['Sinister Entry Key']?.bid ?? 280e3
        },
        "Enchanted Chest": {
            keyAsk: marketData?.market?.['Enchanted Chest Key']?.ask ?? 7600e3,
            keyBid: marketData?.market?.['Enchanted Chest Key']?.bid ?? 7200e3,
            entryAsk: marketData?.market?.['Enchanted Entry Key']?.ask ?? 360e3,
            entryBid: marketData?.market?.['Enchanted Entry Key']?.bid ?? 360e3
        },
        "Pirate Chest": {
            keyAsk: marketData?.market?.['Pirate Chest Key']?.ask ?? 9400e3,
            keyBid: marketData?.market?.['Pirate Chest Key']?.bid ?? 92000e3,
            entryAsk: marketData?.market?.['Pirate Entry Key']?.ask ?? 460e3,
            entryBid: marketData?.market?.['Pirate Entry Key']?.bid ?? 440e3
        },
        "Chimerical Refinement Chest": {
            keyAsk: marketData?.market?.['Chimerical Chest Key']?.ask ?? 3000e3,
            keyBid: marketData?.market?.['Chimerical Chest Key']?.bid ?? 3000e3,
            entryAsk: marketData?.market?.['Chimerical Entry Key']?.ask ?? 280e3,
            entryBid: marketData?.market?.['Chimerical Entry Key']?.bid ?? 280e3
        },
        "Sinister Refinement Chest": {
            keyAsk: marketData?.market?.['Sinister Chest Key']?.ask ?? 5600e3,
            keyBid: marketData?.market?.['Sinister Chest Key']?.bid ?? 5400e3,
            entryAsk: marketData?.market?.['Sinister Entry Key']?.ask ?? 300e3,
            entryBid: marketData?.market?.['Sinister Entry Key']?.bid ?? 280e3
        },
        "Enchanted Refinement Chest": {
            keyAsk: marketData?.market?.['Enchanted Chest Key']?.ask ?? 7600e3,
            keyBid: marketData?.market?.['Enchanted Chest Key']?.bid ?? 7200e3,
            entryAsk: marketData?.market?.['Enchanted Entry Key']?.ask ?? 360e3,
            entryBid: marketData?.market?.['Enchanted Entry Key']?.bid ?? 360e3
        },
        "Pirate Refinement Chest": {
            keyAsk: marketData?.market?.['Pirate Chest Key']?.ask ?? 9400e3,
            keyBid: marketData?.market?.['Pirate Chest Key']?.bid ?? 92000e3,
            entryAsk: marketData?.market?.['Pirate Entry Key']?.ask ?? 460e3,
            entryBid: marketData?.market?.['Pirate Entry Key']?.bid ?? 440e3
        },
    };

    const auraAbilities = new Set([
        'revive',
        'insanity',
        'invincible',
        'fierce_aura',
        'mystic_aura',
        'speed_aura',
        'critical_aura',
        'guardian_aura',
    ]);

    async function fetchMarketData() {
        let MARKET_API_URL = "";
        let needFormat = false;

        if (Edible_Tools_Set.marketApiSource === 'official') {
            if (currentHostname == "www.milkywayidlecn.com" || currentHostname == "test.milkywayidlecn.com") {
                MARKET_API_URL = "https://www.milkywayidlecn.com/game_data/marketplace.json";
            } else {
                MARKET_API_URL = "https://www.milkywayidle.com/game_data/marketplace.json";
            }
            needFormat = true;
        } else if (Edible_Tools_Set.marketApiSource === 'github1') {
            MARKET_API_URL = "https://raw.githubusercontent.com/holychikenz/MWIApi/main/medianmarket.json";
        } else if (Edible_Tools_Set.marketApiSource === 'github2') {
            MARKET_API_URL = "https://raw.githubusercontent.com/holychikenz/MWIApi/refs/heads/main/milkyapi.json";
        }
        return new Promise((resolve, reject) => {
            GM.xmlHttpRequest({
                method: 'GET',
                url: MARKET_API_URL,
                responseType: 'json',
                timeout: 5000,
                onload: function(response) {
                    if (response.status === 200) {
                        let data = JSON.parse(response.responseText);
                        if (needFormat) {
                            data = formatmwiToolsMarketData(data, item_hrid_to_name);
                            console.log(data)
                        }
                        data.market.Coin = {ask: 1,bid: 1}
                        localStorage.setItem('Edible_Tools_marketAPI_json', JSON.stringify(data));
                        resolve(data);
                    } else {
                        console.error('获取数据失败。状态码:', response.status);
                        reject(new Error('数据获取失败'));
                    }
                },
                ontimeout: function() {
                    console.error('请求超时：超过5秒未能获取到数据');
                    reject(new Error('请求超时'));
                },
                onerror: function(error) {
                    console.error('获取数据时发生错误:', error);
                    reject(error);
                }
            });
        });
    }

    hookWS();
    initFixedButtons();
    // 主逻辑就绪：接管提前监听，并重放启动前缓存的消息
    // （只重放最后一条 init + 最后一条 new_battle，避免重复统计）
    window.__edibleHandleMessage = handleMessage;
    try {
        var queued = window.__edibleEarlyQueue || [];
        window.__edibleEarlyQueue = [];
        var lastInit = null, lastBattle = null, lastAction = null;
        queued.forEach(function (m) {
            try {
                var t = JSON.parse(m).type;
                if (t === "init_character_data") lastInit = m;
                else if (t === "new_battle") lastBattle = m;
                else if (t === "action_completed") lastAction = m;
            } catch (e) {}
        });
        if (lastInit) handleMessage(lastInit);
        if (lastAction) handleMessage(lastAction);
        if (lastBattle) handleMessage(lastBattle);
    } catch (e) { console.error("重放缓存消息失败", e); }

    try {
        // 尝试从 API 获取数据
        marketData = await fetchMarketData();
        console.log(`从 ${Edible_Tools_Set.marketApiSource} API 获取到的数据 ${marketData}`)
    } catch (error) {
        console.error('从 API 获取数据失败，尝试从本地存储获取数据。', error);
        const edibleMarketDataStr = localStorage.getItem('Edible_Tools_marketAPI_json');
        if (edibleMarketDataStr) {
            marketData = JSON.parse(edibleMarketDataStr);
            console.log('从 Edible_Tools_marketAPI_json 获取到的数据:', marketData);
        } else {
            const mwiMarketDataStr = localStorage.getItem('MWITools_marketAPI_json');
            if (mwiMarketDataStr) {
                marketData = formatmwiToolsMarketData(JSON.parse(mwiMarketDataStr), item_hrid_to_name);
                console.log('从 MWITools_marketAPI_json 获取并格式化的数据:', marketData);
            } else {
                alert('无法获取 market 数据');
            }
        }
    }

    function getSpecialItemPrice(itemName, priceType) {
        if (marketData?.market?.[itemName]) {
            const itemPrice = marketData.market[itemName][priceType];
            if (itemPrice !== undefined && itemPrice !== -1) {
                return itemPrice;
            } else if (specialItemPrices?.[itemName]) {
                const itemPrice = specialItemPrices[itemName][priceType];
                if (itemPrice !== undefined && itemPrice !== -1) {
                    return itemPrice;
                }
            }
        } else if (specialItemPrices?.[itemName]) {
            const itemPrice = specialItemPrices[itemName][priceType];
            if (itemPrice !== undefined && itemPrice !== -1) {
                return itemPrice;
            }
        }
        console.error(`未找到物品 ${itemName} 的 ${priceType} 价格信息`);
        return null;
    }

    function formatPrice(value,n = 1) {
        const isNegative = value < 0;
        value = Math.abs(value);
        if (value >= 1e13 / n) {
            return (isNegative ? '-' : '') + (value / 1e12).toFixed(1) + 'T';
        } else if (value >= 1e10 / n) {
            return (isNegative ? '-' : '') + (value / 1e9).toFixed(1) + 'B';
        } else if (value >= 1e7 / n) {
            return (isNegative ? '-' : '') + (value / 1e6).toFixed(1) + 'M';
        } else if (value >= 1e4 / n) {
            return (isNegative ? '-' : '') + (value / 1e3).toFixed(1) + 'K';
        } else {
            return (isNegative ? '-' : '') + value.toFixed(0);
        }
    }

    function formatSeconds(seconds) {
        seconds = Math.floor(seconds);
        if (seconds < 0) {
            return "0s";
        }
        if (seconds < 3600) {
            let minutes = Math.floor(seconds / 60);
            let secs = seconds % 60;
            return `${minutes}m${secs}s`;
        } else if (seconds < 86400) {
            let hours = Math.floor(seconds / 3600);
            let minutes = Math.floor((seconds % 3600) / 60);
            return `${hours}h${minutes}m`;
        } else {
            let days = Math.floor(seconds / 86400);
            let hours = Math.floor((seconds % 86400) / 3600);
            return `${days}d${hours}h`;
        }
    }

// 修改 hookWS 里的 hookedGet 函数，增加如下内容：
function hookWS() {
    if (window.__edibleEarlyHookInstalled) return; // 提前监听已装，避免重复处理
    const dataProperty = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data");
    const oriGet = dataProperty.get;

    dataProperty.get = hookedGet;
    Object.defineProperty(MessageEvent.prototype, "data", dataProperty);

    function hookedGet() {
        const socket = this.currentTarget;
        if (!(socket instanceof WebSocket)) {
            return oriGet.call(this);
        }
        if (socket.url.indexOf("api.milkywayidle.com/ws") <= -1 && socket.url.indexOf("api-test.milkywayidle.com/ws") <= -1 && socket.url.indexOf("api-test.milkywayidlecn.com/ws") <= -1 && socket.url.indexOf("api.milkywayidlecn.com/ws") <= -1) {
            return oriGet.call(this);
        }
        lastWs = socket;

        const message = oriGet.call(this);
        Object.defineProperty(this, "data", { value: message }); // Anti-loop

        return handleMessage(message);
    }
}


    function handleMessage(message) {
        try {
            let obj = JSON.parse(message);
            if (obj && obj.type === "new_battle") {
                if (window.__edibleMsgCounts) window.__edibleMsgCounts.battle++;
                processCombatConsumables(obj);
            } else if (obj && obj.type === "init_character_data") {
                if (window.__edibleMsgCounts) window.__edibleMsgCounts.init++;
                now_battle_map = undefined;
                battleDifficultyTier = undefined;
                processCombatConsumablesRunCount = 0;
                needTestFood = true;
                processCharacterData(obj);
                refreshItemIconUrl();
                addBattlePlayerLootButton();
                addBattlePlayerFoodButton();
            } else if (obj && obj.type === "action_completed" && obj.endCharacterAction) {
                const actionHrid = obj.endCharacterAction.actionHrid;
                if (actionHrid.startsWith("/actions/combat/")) {
                    now_battle_map = actionHrid;
                    battleDifficultyTier = obj.endCharacterAction.difficultyTier || 0;
                }
            }
        } catch (error) {
            console.error("Error processing message:", error);
        }
        return message;
    }


function processCharacterData(init_character_data) {
    const init_client_data = init_Client_Data;
    const hrid2name = item_hrid_to_name;

    const character = init_character_data.character;
    if (character) {
        currentPlayerID = character.id;
        currentPlayerName = character.name;
    }

    let formattedShopData = {};
    if (init_character_data?.characterActions[0]?.actionHrid?.startsWith("/actions/combat/")) {
        now_battle_map = init_character_data.characterActions[0].actionHrid
        battleDifficultyTier = init_character_data.characterActions[0].difficultyTier
    }
    // 处理商店数据
    for (let [key, details] of Object.entries(init_client_data.shopItemDetailMap)) {
        const { itemHrid, costs } = details;
        const itemName = hrid2name[itemHrid] || formatItemName(itemHrid.split('/').pop());

        costs.forEach(cost => {
            const costItemName = hrid2name[cost.itemHrid] || formatItemName(cost.itemHrid.split('/').pop());
            const costCount = cost.count;
            if (costItemName === "Coin") {
                if (itemName.endsWith("Charm")) {
                    (specialItemPrices[itemName] ??= {}).ask = costCount;
                    (specialItemPrices[itemName] ??= {}).bid = costCount;
                }
                return;
            }

            if (!formattedShopData[costItemName]) {
                formattedShopData[costItemName] = { items: {}, 最挣钱: '', BID单价: 0 };
            }

            // 计算每种代币购买每个物品的收益
            let bidValue = getSpecialItemPrice(itemName,"bid") || 0;
            let profit = bidValue / costCount;

            formattedShopData[costItemName].items[itemName] = {
                花费: costCount
            };
            // 更新最赚钱的物品信息
            if (profit > formattedShopData[costItemName].BID单价) {
                formattedShopData[costItemName].最挣钱 = itemName;
                formattedShopData[costItemName].BID单价 = profit;
                (specialItemPrices[costItemName] ??= {}).ask = profit;
                (specialItemPrices[costItemName] ??= {}).bid = profit;
            }
        });
    }

    // 处理迷宫商店数据
    const labyrinthShopItemDetailMap = init_client_data.labyrinthShopItemDetailMap || {};

    // 处理迷宫代币价格
    for (let [key, details] of Object.entries(labyrinthShopItemDetailMap)) {
        const { itemHrid, cost, outputCount } = details;
        const itemName = hrid2name[itemHrid] || formatItemName(itemHrid.split('/').pop());
        const costItemName = hrid2name[cost.itemHrid] || formatItemName(cost.itemHrid.split('/').pop());
        const costCount = cost.count;

        // 对于卷轴和披风类物品，进行特殊价格处理
        if (itemName.startsWith("Scroll Of")) {
            // 卷轴价格设置为100K
            (specialItemPrices[itemName] ??= {}).ask = 100000;
            (specialItemPrices[itemName] ??= {}).bid = 100000;
        } else if (itemName.endsWith("Cape")) {
            // 披风价格设置为保护石的价格
            if (Edible_Tools_Set.enableCloakPrice) {
                const protectionMirrorAskPrice = getSpecialItemPrice('Mirror Of Protection', 'ask') || 12000000;
                const protectionMirrorBidPrice = getSpecialItemPrice('Mirror Of Protection', 'bid') || 11500000;
                (specialItemPrices[itemName] ??= {}).ask = protectionMirrorAskPrice;
                (specialItemPrices[itemName] ??= {}).bid = protectionMirrorBidPrice;
            } else {
                // 如果设置了忽略披风价格，设置为1500个迷宫精华的价格
                const labyrinthEssenceAskPrice = getSpecialItemPrice('Labyrinth Essence', 'ask') || 1850;
                const labyrinthEssenceBidPrice = getSpecialItemPrice('Labyrinth Essence', 'bid') || 1800;
                const AskPrice = labyrinthEssenceAskPrice * 1500;
                const BidPrice = labyrinthEssenceBidPrice * 1500;
                (specialItemPrices[itemName] ??= {}).ask = AskPrice;
                (specialItemPrices[itemName] ??= {}).bid = BidPrice;
            }
        }

        if (!formattedShopData[costItemName]) {
            formattedShopData[costItemName] = { items: {}, 最挣钱: '', BID单价: 0 };
        }

        // 计算每种代币购买每个物品的收益
        let bidValue = getSpecialItemPrice(itemName,"bid") || 0;
        // 考虑outputCount，计算实际收益
        bidValue *= outputCount;
        let profit = bidValue / costCount;

        formattedShopData[costItemName].items[itemName] = {
            花费: costCount
        };
        // 更新最赚钱的物品信息
        if (profit > formattedShopData[costItemName].BID单价) {
            formattedShopData[costItemName].最挣钱 = itemName;
            formattedShopData[costItemName].BID单价 = profit;
            (specialItemPrices[costItemName] ??= {}).ask = profit;
            (specialItemPrices[costItemName] ??= {}).bid = profit;
        }
    }
    const mostProfitableItems = Object.values(formattedShopData).map(item => item.最挣钱).filter(Boolean);
    //console.log(mostProfitableItems)

    // 处理箱子掉落物数据
    const disableRareItemExpectPrice = !Edible_Tools_Set.enableRareItemExpectPrice;
    for (let iteration = 0; iteration < 4; iteration++) {
        for (let [key, items] of Object.entries(init_client_data.openableLootDropMap)) {
            const boxName = hrid2name[key] || formatItemName(key.split('/').pop());

            if (!formattedChestDropData[boxName]) {
                formattedChestDropData[boxName] = { item: {} };
            }
            let TotalAsk = 0;
            let TotalBid = 0;
            let awa = 0;
            items.forEach(item => {
                const { itemHrid, dropRate, minCount, maxCount } = item;
                if (disableRareItemExpectPrice && dropRate < 0.01) return;
                const itemName = hrid2name[itemHrid] || formatItemName(itemHrid.split('/').pop());
                const expectedYield = ((minCount + maxCount) / 2) * dropRate;
                let bidPrice = -1;
                let askPrice = -1;
                let priceColor = '';

                if (specialItemPrices[itemName] && specialItemPrices[itemName].ask) {
                    askPrice = parseFloat(specialItemPrices[itemName].ask);
                    bidPrice = parseFloat(specialItemPrices[itemName].bid);
                    priceColor = '';
                } else if (marketData?.market?.[itemName]) {
                    bidPrice = marketData.market[itemName].bid;
                    askPrice = marketData.market[itemName].ask;
                } else {
                    console.log(`${itemName} 的价格未找到`);
                }

                if (formattedChestDropData[boxName].item[itemName] && iteration === 0) {
                    // 如果物品已存在，更新期望掉落和相关价格
                    const existingItem = formattedChestDropData[boxName].item[itemName];
                    existingItem.期望掉落 += expectedYield;
                } else if (iteration === 0) {
                    formattedChestDropData[boxName].item[itemName] = {
                        期望掉落: expectedYield,
                    };
                }

                // 判断 itemName 是否在最挣钱物品列表中
                if (mostProfitableItems.includes(itemName)) {
                    priceColor = '#FFb3E6';
                } else if (askPrice === -1 && bidPrice === -1) {
                    priceColor = 'yellow';
                } else if (askPrice === -1) {
                    askPrice = bidPrice;
                    priceColor = '#D95961';
                } else if (bidPrice === -1) {
                    priceColor = '#2FC4A7';
                }

                const existingItem = formattedChestDropData[boxName].item[itemName];
                existingItem.出售单价 = askPrice;
                existingItem.收购单价 = bidPrice;
                existingItem.出售总价 = (existingItem.出售单价 * existingItem.期望掉落).toFixed(2);
                existingItem.收购总价 = (existingItem.收购单价 * existingItem.期望掉落).toFixed(2);
                existingItem.Color = priceColor;
                const taxFactor = Edible_Tools_Set.enableMarketTaxCalculation && !(itemName in specialItemPrices) ? 0.96 : 1;
                // 累计总价
                TotalAsk += (askPrice * expectedYield) * taxFactor;
                TotalBid += (bidPrice * expectedYield) * taxFactor;
            });

            formattedChestDropData[boxName] = {
                ...formattedChestDropData[boxName],
                期望产出Ask: TotalAsk.toFixed(2),
                期望产出Bid: TotalBid.toFixed(2),
            };

            if (!specialItemPrices[boxName]) {
                specialItemPrices[boxName] = {}
            }
            if (chestCosts[boxName]) {
                const { keyAsk, keyBid, entryAsk, entryBid } = chestCosts[boxName];
                specialItemPrices[boxName].ask = formattedChestDropData[boxName].期望产出Ask - keyBid;
                specialItemPrices[boxName].bid = formattedChestDropData[boxName].期望产出Bid - keyAsk;
            } else {
                specialItemPrices[boxName].ask = formattedChestDropData[boxName].期望产出Ask;
                specialItemPrices[boxName].bid = formattedChestDropData[boxName].期望产出Bid;
            }
        }

        //计算任务代币和任务水晶价格
        if (iteration === 0) {
            const taskShopItemDetailMap = init_client_data.taskShopItemDetailMap || {};
            let maxTaskTokenValue = 0;

            for (let [key, details] of Object.entries(taskShopItemDetailMap)) {
                const { itemHrid, cost } = details;
                const itemName = hrid2name[itemHrid] || formatItemName(itemHrid.split('/').pop());
                const costItemName = hrid2name[cost.itemHrid] || formatItemName(cost.itemHrid.split('/').pop());
                const costCount = cost.count;

                if (costItemName === "Task Token" && itemName !== "Task Crystal") {
                    let bidValue = getSpecialItemPrice(itemName, "bid") || 0;
                    let taskTokenValue = bidValue / costCount;

                    if (taskTokenValue > maxTaskTokenValue) {
                        maxTaskTokenValue = taskTokenValue;
                    }
                }
            }

            if (maxTaskTokenValue > 0) {
                (specialItemPrices["Task Token"] ??= {}).ask = maxTaskTokenValue;
                (specialItemPrices["Task Token"] ??= {}).bid = maxTaskTokenValue;

                (specialItemPrices["Task Crystal"] ??= {}).ask = maxTaskTokenValue * 50;
                (specialItemPrices["Task Crystal"] ??= {}).bid = maxTaskTokenValue * 50;
            }
        }
    }

    const MWImarketData = JSON.parse(localStorage.getItem('MWITools_marketAPI_json'));
    for (const itemName in specialItemPrices) {
        if (!specialItemPrices.hasOwnProperty(itemName)) continue;
        const { ask, bid } = specialItemPrices[itemName];
        marketData.market[itemName] = { ask, bid };
        if (MWImarketData?.marketData) {
            const itemHrid = item_name_to_hrid[itemName];
            if (itemHrid) {
                MWImarketData.marketData[itemHrid] = MWImarketData.marketData[itemHrid] || {};
                MWImarketData.marketData[itemHrid]["0"] = { a: ask, b: bid };
            }
        }
    }
    if (MWImarketData?.marketData) {
        localStorage.setItem('MWITools_marketAPI_json', JSON.stringify(MWImarketData));
    }
    //处理战斗地图数据
    const combatMaps = {};
    const actionDetailMap = init_client_data.actionDetailMap;
    for (const [actionHrid, actionDetail] of Object.entries(actionDetailMap)) {
        if (!actionHrid.startsWith("/actions/combat/")) continue;
        if (!actionDetail.combatZoneInfo) continue;
        if (actionDetail.combatZoneInfo.isDungeon) {
            DungeonData[actionDetail.name] = {
                maxDifficulty : actionDetail.maxDifficulty,
                keyItemHrid : actionDetail.combatZoneInfo.dungeonInfo.keyItemHrid,
                rewardDropTable : actionDetail.combatZoneInfo.dungeonInfo.rewardDropTable
            }
            continue
        }
        const fightInfo = actionDetail.combatZoneInfo.fightInfo;
        const randomSpawnInfo = fightInfo?.randomSpawnInfo;
        const spawns = randomSpawnInfo?.spawns;

        if (!spawns || spawns.length === 0) continue;

        // 确定地图类型
        let mapType = "群战";
        if (spawns.length === 1) {
            mapType = "单怪";
        }

        const monsterGen = {};
        const maxSpawnCount = randomSpawnInfo.maxSpawnCount;
        const maxTotalStrength = randomSpawnInfo.maxTotalStrength;


        const expectedCounts = calculateExpectedSpawns(spawns, maxSpawnCount, maxTotalStrength);

        spawns.forEach(spawn => {
            monsterGen[spawn.combatMonsterHrid] = {
                期望数量: expectedCounts[spawn.combatMonsterHrid],
                //精英等级: spawn.difficultyTier
            };
        });

        // 处理BOSS数据
        const bossData = {};
        const bossSpawns = fightInfo.bossSpawns;
        const battlesPerBoss = fightInfo.battlesPerBoss;

        if (bossSpawns && bossSpawns.length > 0) {
            bossSpawns.forEach(boss => {
                if (boss.combatMonsterHrid) {
                    bossData[boss.combatMonsterHrid] = {
                        //精英等级: boss.difficultyTier
                    };
                }
            });
        }

        combatMaps[actionHrid] = {
            地图类型: mapType,
            BOSS波次: battlesPerBoss || 0,
            小怪生成: monsterGen,
            BOSS数据: Object.keys(bossData).length > 0 ? bossData : ""
        };
    }
    const combatMobDropData = {};
    const monsterMap = init_client_data.combatMonsterDetailMap;

    for (const [monsterHrid, monsterData] of Object.entries(monsterMap)) {
        const formattedDrops = {
            怪物名称: monsterData.name,
            普通掉落: [],
            稀有掉落: []
        };

        // 处理普通掉落表
        if (monsterData.dropTable) {
            monsterData.dropTable.forEach(drop => {
                formattedDrops.普通掉落.push({
                    掉落物名称: item_hrid_to_name[drop.itemHrid] || drop.itemHrid,
                    掉落物Hrid: drop.itemHrid,
                    掉落几率: drop.dropRate,
                    掉落数量: (drop.minCount + drop.maxCount) / 2,
                    难度掉率: drop.dropRatePerDifficultyTier || 0,
                });
            });
        }

        // 处理稀有掉落表
        if (monsterData.rareDropTable) {
            monsterData.rareDropTable.forEach(drop => {
                formattedDrops.稀有掉落.push({
                    掉落物名称: item_hrid_to_name[drop.itemHrid] || drop.itemHrid,
                    掉落物Hrid: drop.itemHrid,
                    掉落几率: drop.dropRate,
                    掉落数量: (drop.minCount + drop.maxCount) / 2,
                    难度掉率: drop.dropRatePerDifficultyTier || 0,
                });
            });
        }

        combatMobDropData[monsterHrid] = formattedDrops;
    }
    let edibleTools = JSON.parse(localStorage.getItem('Edible_Tools')) || {};
    edibleTools = {
        ...edibleTools,
        Chest_Drop_Data: formattedChestDropData,
        Combat_Data: {...edibleTools.Combat_Data, Combat_Map_Data: combatMaps ,Combat_Mob_Drop_Data: combatMobDropData}
    };

    edibleTools.Chest_Open_Data = edibleTools.Chest_Open_Data || {};
    if (edibleTools.Chest_Open_Data && !edibleTools.Chest_Open_Data[0]) {
        const oldData = { ...edibleTools.Chest_Open_Data };
        edibleTools.Chest_Open_Data = {};
        edibleTools.Chest_Open_Data[0] = {
            玩家昵称: "老版本开箱数据",
            开箱数据: oldData
        };
    }

    edibleTools.Chest_Open_Data[currentPlayerID] = edibleTools.Chest_Open_Data[currentPlayerID] || {
        玩家昵称: currentPlayerName,
        开箱数据: {}
    };

    try {
        localStorage.setItem('Edible_Tools', JSON.stringify(edibleTools));
    } catch (error) {
        console.error('保存数据时发生错误:', error);
    }
    // 打印结果
    //console.log("特殊物品价格表:",specialItemPrices)
    //console.log("箱子掉落物列表:", formattedChestDropData);
    //console.log("地牢商店列表:", formattedShopData);
    //console.log("战斗地图列表",combatMaps)
    //console.log("怪物掉落列表",combatMobDropData)
}

function calculateExpectedSpawns(spawns, maxSpawnCount, maxTotalStrength) {
    const monsterList = spawns.map(s => ({ hrid: s.combatMonsterHrid, strength: s.strength }));
    const spawnProbability = 1 / spawns.length;

    const dp = Array.from({ length: maxSpawnCount + 1 }, () => ({}));
    dp[0][0] = 1;

    const expectedCounts = {};
    monsterList.forEach(m => {
        expectedCounts[m.hrid] = 0;
    });

    for (let pos = 0; pos < maxSpawnCount; pos++) {
        const currentDP = dp[pos];
        const nextDP = dp[pos + 1] = {};

        for (const [currentStrengthStr, prob] of Object.entries(currentDP)) {
            const currentStrength = parseInt(currentStrengthStr);

            for (const monster of monsterList) {
                const newStrength = currentStrength + monster.strength;
                if (newStrength > maxTotalStrength) continue;

                const transitionProb = prob * spawnProbability;
                nextDP[newStrength] = (nextDP[newStrength] || 0) + transitionProb;

                expectedCounts[monster.hrid] += transitionProb;
            }
        }
    }
    return expectedCounts;
}

function processCombatConsumables(obj) {
    battlePlayerFood = {};
    battlePlayerLoot = {};
    battlePlayerData = {};
    battleDuration = (new Date() - new Date(obj.combatStartTime)) / 1000;
    battleRunCount = obj.battleId || 1;
    obj.players.forEach(player => {
        const playerName = player.character.name;

        // 初始化玩家数据
        battlePlayerFood[playerName] = { drinkConcentration: player.combatDetails.combatStats.drinkConcentration };
        battlePlayerLoot[playerName] = {};
        battlePlayerData[playerName] = { aura: null, skillexp: {} ,combatDropQuantity: player.combatDetails.combatStats.combatDropQuantity ,combatDropRate: player.combatDetails.combatStats.combatDropRate, combatRareFind: player.combatDetails.combatStats.combatRareFind};

        // 处理消耗品
        player.combatConsumables.forEach(consumable => {
            const itemname = item_hrid_to_name[consumable.itemHrid];
            battlePlayerFood[playerName][itemname] = {
                "数量": consumable.count,
                "颜色": "white",
                "ID": consumable.itemHrid
            };
        });

        // 处理战利品
        Object.values(player.totalLootMap).forEach(Loot => {
            const itemname = item_hrid_to_name[Loot.itemHrid];
            battlePlayerLoot[playerName][itemname] = {
                "数量": Loot.count,
                "ID": Loot.itemHrid
            };
        });

        // 处理光环
        player.combatAbilities.forEach(ability => {
            const isAura = Array.from(auraAbilities).some(aura => ability.abilityHrid.endsWith(aura));
            if (isAura) {
                battlePlayerData[playerName].aura = ability.abilityHrid;
            }
        });

        Object.keys(player.totalSkillExperienceMap).forEach(skillPath => {
            const skillname = skillPath.replace('/skills/', '');
            battlePlayerData[playerName].skillexp[skillname] = player.totalSkillExperienceMap[skillPath];
        });
    });

    if (processCombatConsumablesRunCount % 10 === 0) {
        const edibleTools = getEdibleToolsData();
        obj.players.forEach(player => {
            const playerName = player.character.name;
            const combatStartTime = obj.combatStartTime;
            // 初始化玩家数据
            if (!edibleTools.Combat_Data.Combat_Player_Data[playerName]) {
                edibleTools.Combat_Data.Combat_Player_Data[playerName] = {
                    Food_Data: {
                        Start: {
                            Food: {},
                            Time: null
                        },
                        End: {
                            Food: {},
                            Time: null
                        },
                        Statistics: {
                            Food: {},
                            Time: null
                        },
                        Start_Time: null
                    }
                };
            }

            const playerData = edibleTools.Combat_Data.Combat_Player_Data[playerName];
            const foodData = playerData.Food_Data;
            // 初始化数据
            if (foodData.Start_Time !== combatStartTime) {
                foodData.Start.Food = {};
                player.combatConsumables.forEach(consumable => {
                    foodData.Start.Food[consumable.itemHrid] = consumable.count;
                });
                foodData.Start.Time = new Date().toISOString();
                foodData.Start_Time = combatStartTime;

                foodData.End = { Food: {}, Time: null };
                foodData.Statistics = { Food: {}, Time: null };
                //console.log(`初始化${playerName}的数据`,foodData)
            } else {
                //console.log(`后写入${playerName}的数据`,foodData)
                foodData.End.Food = {};
                player.combatConsumables.forEach(consumable => {
                    foodData.End.Food[consumable.itemHrid] = consumable.count;
                });
                foodData.End.Time = new Date().toISOString();

                const startTime = new Date(foodData.Start.Time).getTime();
                const endTime = new Date(foodData.End.Time).getTime();
                const timeDifference = (endTime - startTime) / 1000;
                if (timeDifference > 3600) {
                    const statistics = {
                        Food: {},
                        Time: timeDifference
                    };

                    let hasInvalidData = false;

                    // 计算食物差值
                    for (const itemHrid in foodData.Start.Food) {
                        const startCount = foodData.Start.Food[itemHrid] || 0;
                        const endCount = foodData.End.Food[itemHrid] || 0;
                        const difference = startCount - endCount;

                        // 异常处理
                        if (difference < 0) {
                            hasInvalidData = true;
                            break;
                        }

                        if (difference > 0 && statistics.Time > 0) {
                            const perHour = difference / (statistics.Time / 3600);
                            if (perHour > 108) {
                                hasInvalidData = true;
                                break;
                            }
                            statistics.Food[itemHrid] = difference;
                        } else if (difference > 0) {
                            statistics.Food[itemHrid] = difference;
                        }
                    }

                    if (hasInvalidData) {
                        //console.log(`有异常${playerName}的数据`,foodData)
                        processCombatConsumablesRunCount = -1;
                        foodData.Start = { Food: {}, Time: null };
                        foodData.End = { Food: {}, Time: null };
                        foodData.Statistics = { Food: {}, Time: null };
                        foodData.Start_Time = null;
                    } else {
                        //console.log(`无异常${playerName}的数据`,foodData)
                        foodData.Statistics = statistics;
                    }
                }
            }
        });

        // 保存到本地存储
        localStorage.setItem('Edible_Tools', JSON.stringify(edibleTools));
    }
    // 初始食物消耗检测
    if (needTestFood) {
        const edibleTools = getEdibleToolsData();

        Object.keys(battlePlayerFood).forEach(playerName => {
            const playerData = battlePlayerFood[playerName];
            const drinkConcentration = playerData.drinkConcentration || 0;
            const playerCombatData = edibleTools.Combat_Data.Combat_Player_Data[playerName]?.Food_Data?.Statistics;

            if (playerCombatData && playerCombatData.Time > 0) {
                Object.entries(playerData).forEach(([itemName, itemData]) => {
                    if (itemName === 'drinkConcentration') return;
                    const unitTime = getFoodUnitTime(itemName, drinkConcentration, playerCombatData, itemData.ID);
                    const remainingHours = (itemData.数量 * unitTime) / 3600;
                    if (remainingHours < Edible_Tools_Set.foodWarningThreshold) {
                        const warningMessage = isCN
                        ? `${playerName} 的 ${e2c[itemName] || itemName} 只剩 ${remainingHours.toFixed(1)}h了`
                                : `${playerName}'s ${itemName} only has ${remainingHours.toFixed(1)}h left`;
                            showToast(warningMessage, 6000);
                        }
                    });
                }
            });

            needTestFood = false;
        }
        processCombatConsumablesRunCount++;
    }


function getEdibleToolsData() {
    const data = JSON.parse(localStorage.getItem('Edible_Tools')) || {};
    data.Combat_Data = data.Combat_Data || {};
    data.Combat_Data.Combat_Player_Data = data.Combat_Data.Combat_Player_Data || {};
    return data;
}


    /* ===== 固定入口：战斗页「交战」标签后面（无悬浮窗） =====
       原版 addBattlePlayerFoodButton / addBattlePlayerLootButton 会把按钮
       插入 getCombatTabsContainer() 返回的容器；这里返回游戏战斗页的
       标签栏容器，插入位置改为紧跟「交战」标签之后（分赃 → 出警）。
       两个原版函数及其弹窗/统计逻辑保持原文不变。 */
    function findCombatTab(container) {
        if (!container) return null;
        for (const child of container.children) {
            const t = (child.textContent || '').trim();
            if (t === '交战' || t === 'Battle' || t === 'Combat') return child;
        }
        return null;
    }

    function getCombatTabsContainer() {
        // 优先按「交战」标签定位，避免误挂到其它页面的标签栏
        const containers = document.querySelectorAll('div[class*="TabsComponent_tabsContainer"] > div > div > div');
        for (const c of containers) {
            if (findCombatTab(c)) return c;
        }
        // 兜底：原版食用工具的战斗页选择器（标签文案对不上时也能出按钮，
        // 位置取第一个标签之后，战斗页第一个标签即「交战」）
        return document.querySelector("#root > div > div > div.GamePage_gamePanel__3uNKN > div.GamePage_contentPanel__Zx4FH > div.GamePage_middlePanel__uDts7 > div.GamePage_mainPanel__2njyb > div > div:nth-child(1) > div > div > div > div.TabsComponent_tabsContainer__3BDUp > div > div > div")
            || null;
    }

    function refreshItemIconUrl() {
        const url = document.querySelector("div[class^='Item_itemContainer'] use")?.getAttribute("href")?.split("#")[0];
        if (url) item_icon_url = url;
    }

    // 把已存在的两个按钮校正到「交战」正后方，顺序 分赃 → 出警；
    // 游戏重绘标签栏后位置被冲掉时，靠定时检查自愈。
    function ensureButtonsAfterCombatTab() {
        const container = getCombatTabsContainer();
        if (!container) return;
        // 没抓到战斗数据时先拦一下，避免点开是空弹窗/NaN（容器层捕获）
        if (!container.dataset.edibleGuard) {
            container.dataset.edibleGuard = '1';
            container.addEventListener('click', function (e) {
                const btn = e.target && e.target.closest
                    ? e.target.closest('.Button_battlePlayerLoot__custom, .Button_battlePlayerFood__custom')
                    : null;
                if (btn && Object.keys(battlePlayerLoot || {}).length === 0) {
                    e.stopPropagation();
                    e.preventDefault();
                    showToast(isCN ? '还没抓到战斗数据：进战斗等打完第一波再点' : 'No battle data yet', 3500);
                }
            }, true);
        }
        let anchor = findCombatTab(container)
            || Array.from(container.children).find(c => !(c.className || '').includes('__custom'))
            || null;
        if (!anchor) return;
        const lootBtn = container.querySelector('.Button_battlePlayerLoot__custom');
        const foodBtn = container.querySelector('.Button_battlePlayerFood__custom');
        [lootBtn, foodBtn].forEach(btn => {
            if (!btn) return;
            if (anchor.nextSibling !== btn) container.insertBefore(btn, anchor.nextSibling);
            anchor = btn;
        });
    }

    function initFixedButtons() {
        const tick = () => {
            try {
                refreshItemIconUrl();
                addBattlePlayerLootButton();
                addBattlePlayerFoodButton();
                ensureButtonsAfterCombatTab();
            } catch (e) {}
        };
        tick();
        // 切到战斗页 / 游戏重绘标签栏后自动补上并校正位置
        setInterval(tick, 1000);
    }

function addBattlePlayerFoodButton() {
    var tabsContainer = getCombatTabsContainer();
    var referenceTab = tabsContainer ? tabsContainer.children[1] : null;

    if (!tabsContainer || !referenceTab) return;
    if (tabsContainer.querySelector('.Button_battlePlayerFood__custom')) return;

    // 创建按钮
    var battlePlayerFoodButton = document.createElement('div');
    battlePlayerFoodButton.className = referenceTab.className + ' Button_battlePlayerFood__custom';
    battlePlayerFoodButton.setAttribute('script_translatedfrom', 'New Action');
    battlePlayerFoodButton.textContent = isCN ? "出警" : "Dispatch";

    battlePlayerFoodButton.addEventListener('click', function () {
        const edibleTools = getEdibleToolsData();

        // 计算最大数量字符长度
        let maxQuantityLength = 0;
        Object.values(battlePlayerFood).forEach(playerData => {
            Object.entries(playerData).forEach(([itemName, itemData]) => {
                if (itemName === 'drinkConcentration') return;
                const length = formatPrice(itemData.数量).length;
                if (length > maxQuantityLength) maxQuantityLength = length;
            });
        });

        // 计算所有玩家的最短剩余时间
        let minTimeOverall = Infinity;
        let minTimePlayer = null;
        Object.keys(battlePlayerFood).forEach(playerName => {
            const playerData = battlePlayerFood[playerName];
            const drinkConcentration = playerData.drinkConcentration || 0;
            const playerCombatData = edibleTools.Combat_Data.Combat_Player_Data[playerName]?.Food_Data?.Statistics;
            let minTime = Infinity;

            Object.entries(playerData).forEach(([itemName, itemData]) => {
                if (itemName === 'drinkConcentration') return;
                const unitTime = getFoodUnitTime(itemName, drinkConcentration, playerCombatData, itemData.ID);
                const totalDays = (itemData.数量 * unitTime) / 86400;
                if (totalDays < minTime) minTime = totalDays;
            });

            if (minTime < minTimeOverall) {
                minTimeOverall = minTime;
                minTimePlayer = playerName;
            }
        });

        // 弹窗
        let dataHtml = `<div style="display: flex; padding: 0.625rem; gap: 0.9375rem;">`;

        Object.keys(battlePlayerFood).forEach(playerName => {
            const playerData = battlePlayerFood[playerName];
            const isMinTimePlayer = Object.keys(battlePlayerFood).length > 1 && playerName === minTimePlayer;

            dataHtml += `<div style="flex-shrink: 0; padding: 0.9375rem; border: 0.0625rem solid #98a7e9; border-radius: 0.625rem; background-color: #1e1e2f; white-space: nowrap;">
                <h3 style="color: ${isMinTimePlayer ? 'red' : '#98a7e9'}; margin: 0 0 0.9375rem 0; text-align: center;">
                    ${playerName}
                </h3>`;

                // 计算物品时间
                const drinkConcentration = playerData.drinkConcentration || 0;
                const playerCombatData = edibleTools.Combat_Data.Combat_Player_Data[playerName]?.Food_Data?.Statistics;
                let minTime = Infinity;
                const items = [];
                let totalHpR = 0;
                let totalMpR = 0;
                let HpRegenMax = 0;
                let MpRegenMax = 0;

                Object.entries(playerData).forEach(([itemName, itemData]) => {
                    if (itemName === 'drinkConcentration') return;
                    const unitTime = getFoodUnitTime(itemName, drinkConcentration, playerCombatData, itemData.ID);

                    if (!itemName.includes('Coffee') && playerCombatData?.Time != null && playerCombatData?.Food?.[itemData.ID] != null) {
                        const totalConsumed = playerCombatData.Food[itemData.ID];
                        const itemDetail = init_Client_Data.itemDetailMap[itemData.ID];
                        const hpr = itemDetail.consumableDetail.hitpointRestore || 0;
                        const mpr = itemDetail.consumableDetail.manapointRestore || 0;
                        totalHpR += hpr * totalConsumed;
                        totalMpR += mpr * totalConsumed;
                        HpRegenMax += hpr;
                        MpRegenMax += mpr;
                    }

                    const totalDays = (itemData.数量 * unitTime) / 86400;
                    items.push({ itemName, itemData, totalDays });
                    if (totalDays < minTime) minTime = totalDays;
                });

                const HpRegen = 60 * totalHpR / playerCombatData?.Time;
                const MpRegen = 60 * totalMpR / playerCombatData?.Time;

                // 物品显示
                items.forEach(({ itemName, itemData, totalDays }) => {
                    const isMinItem = totalDays === minTime;
                    const svgIcon = `<svg width="1.25rem" height="1.25rem" style="margin-right:0.5rem;vertical-align:middle">
                    <use href="${item_icon_url}#${itemData.ID.split('/').pop()}"></use>
                    </svg>`;

                    // 计算每小时消耗
                    let consumptionPerHour = 0;
                    if (playerCombatData?.Time != null && playerCombatData?.Food[itemData.ID] != null) {
                        const totalConsumed = playerCombatData.Food[itemData.ID];
                        const totalTime = playerCombatData.Time;
                        consumptionPerHour = (totalConsumed / totalTime) * 3600;
                    }

                    dataHtml += `
                        <div style="display: flex; align-items: center; background-color: #2c2e45; border-radius: 0.3125rem; padding: 0.25rem; margin-bottom: 0.5rem; border: 0.0625rem solid #98a7e9;"
                             data-alt="${consumptionPerHour.toFixed(1)}/h">
                            <span style="color: ${isMinItem ? 'red' : 'white'};
                                min-width: ${maxQuantityLength * 10}px;
                                text-align: center;">
                                ${formatPrice(itemData.数量)}
                            </span>
                            ${svgIcon}
                            <span style="color: ${isMinItem ? 'red' : 'white'};">${isCN && e2c[itemName] ? e2c[itemName] : itemName}</span>
                        </div>`;
                });

                // 时间显示
                const timeDisplay = minTime < 1
                ? `${(minTime * 24).toFixed(1)}小时`
                    : `${minTime.toFixed(1)}天`;
                dataHtml += `
                <div style="margin-top: 0.9375rem; padding-top: 0.625rem; border-top: 0.0625rem solid #98a7e9;">
                    <p style="color: ${isMinTimePlayer ? 'red' : '#4CAF50'}; margin: 0; font-weight: bold; text-align: center;">${isCN ? "剩余时间" : "Duration"}: ${timeDisplay}</p>
                </div>
                <div style="margin-top: 0.625rem; text-align: center;">
                    <p style="color: gold; margin: 0; font-weight: bold;">${isCN ? "每分回血" : "HP Regen/min"}: ${isNaN(HpRegen) ? (isCN ? "等待数据稳定" : "Waiting for stable data") : `${HpRegen.toFixed(0)}(${HpRegenMax})`}</p>
                    <p style="color: gold; margin: 0; font-weight: bold;">${isCN ? "每分回蓝" : "MP Regen/min"}: ${isNaN(MpRegen) ? (isCN ? "等待数据稳定" : "Waiting for stable data") : `${MpRegen.toFixed(0)}(${MpRegenMax})`}</p>
                </div>`;

                // 光环显示
                const playerAura = battlePlayerData[playerName]?.aura;
                if (playerAura) {
                    const auraHrid = playerAura.split('/').pop();
                    const auraItemHrid = `/items/${auraHrid}`;
                    const auraName = item_hrid_to_name[auraItemHrid] || auraHrid;
                    const transferAuraName = isCN && e2c[auraName] ? e2c[auraName] : auraName;
                    dataHtml += `
                    <div style="margin-top: 0.625rem; text-align: center;">
                    <p style="color: #98a7e9; margin: 0; font-weight: bold;">${isCN ? "光环" : "Aura"}: ${transferAuraName}</p></div>`;
                }

                dataHtml += `</div>`;
            });
            dataHtml += '</div>';

            // 弹窗容器
            let popup = document.createElement('div');
            popup.style.position = 'fixed';
            popup.style.top = '50%';
            popup.style.left = '50%';
            popup.style.transform = 'translate(-50%, -50%)';
            popup.style.backgroundColor = '#131419';
            popup.style.border = '0.0625rem solid #98a7e9';
            popup.style.borderRadius = '0.625rem';
            popup.style.zIndex = '10000';
            popup.style.maxWidth = '90%';

            // 水平容器
            let scrollWrapper = document.createElement('div');
            scrollWrapper.style.overflowX = 'auto';
            scrollWrapper.style.padding = '1.25rem';
            scrollWrapper.innerHTML = dataHtml;

            // 按钮区域
            let buttonContainer = document.createElement('div');
            buttonContainer.style.display = 'flex';
            buttonContainer.style.justifyContent = 'space-between';
            buttonContainer.style.padding = '0.625rem 1.25rem';
            buttonContainer.style.borderTop = '0.0625rem solid #98a7e9';
            buttonContainer.style.backgroundColor = '#1e1e2f';

            // 清除数据按钮
            let clearDataButton = document.createElement('button');
            clearDataButton.textContent = isCN ? '清除数据' : 'Clear Data';
            clearDataButton.style.backgroundColor = '#f44336';
            clearDataButton.style.color = 'white';
            clearDataButton.style.border = 'none';
            clearDataButton.style.padding = '0.625rem 1.25rem';
            clearDataButton.style.borderRadius = '0.3125rem';
            clearDataButton.style.cursor = 'pointer';
            clearDataButton.onclick = () => {
                if (confirm(isCN ? '确认清除所有数据？' : 'Are you sure you want to clear all data?')) {
                    const edibleTools = JSON.parse(localStorage.getItem('Edible_Tools')) || {};
                    edibleTools.Combat_Data = edibleTools.Combat_Data || {};
                    edibleTools.Combat_Data.Combat_Player_Data = {};
                    localStorage.setItem('Edible_Tools', JSON.stringify(edibleTools));
                    alert(isCN ? '数据已清除！' : 'Data cleared!');
                }
            };

            // 切换显示按钮
            let toggleConsumptionButton = document.createElement('button');
            toggleConsumptionButton.textContent = isCN ? '切换显示' : 'Toggle Display';
            toggleConsumptionButton.style.backgroundColor = '#4357af';
            toggleConsumptionButton.style.color = 'white';
            toggleConsumptionButton.style.border = 'none';
            toggleConsumptionButton.style.padding = '0.625rem 1.25rem';
            toggleConsumptionButton.style.borderRadius = '0.3125rem';
            toggleConsumptionButton.style.cursor = 'pointer';

            // 切换按钮点击事件
            toggleConsumptionButton.addEventListener('click', () => {
                const itemElements = scrollWrapper.querySelectorAll('[data-alt]');
                itemElements.forEach(itemElement => {
                    const quantityElement = itemElement.querySelector('span:first-child');
                    const currentText = quantityElement.textContent.trim();
                    const altData = itemElement.getAttribute('data-alt');
                    // 交换数据
                    itemElement.setAttribute('data-alt', currentText);
                    quantityElement.textContent = altData;
                });
            });

            // 关闭按钮
            let closeButton = document.createElement('button');
            closeButton.textContent = isCN ? '关闭' : 'Close';
            closeButton.style.backgroundColor = '#4357af';
            closeButton.style.color = 'white';
            closeButton.style.border = 'none';
            closeButton.style.padding = '0.625rem 1.25rem';
            closeButton.style.borderRadius = '0.3125rem';
            closeButton.style.cursor = 'pointer';
            closeButton.onclick = () => document.body.removeChild(popup);

            // 添加按钮到容器
            buttonContainer.appendChild(clearDataButton);
            buttonContainer.appendChild(toggleConsumptionButton);
            buttonContainer.appendChild(closeButton);

            // 添加到弹窗
            popup.appendChild(scrollWrapper);
            popup.appendChild(buttonContainer);
            document.body.appendChild(popup);
        });

        // 插入按钮：紧跟「交战」（已有分赃则跟在分赃后面），顺序 交战 → 分赃 → 出警
        var foodAnchor = tabsContainer.querySelector('.Button_battlePlayerLoot__custom')
            || findCombatTab(tabsContainer)
            || tabsContainer.children[0];
        tabsContainer.insertBefore(battlePlayerFoodButton, foodAnchor.nextSibling);

        // 按钮样式
        var style = document.createElement('style');
        style.innerHTML = `
            .Button_battlePlayerFood__custom {
                background-color: #546ddb;
                color: white;
                border-radius: 0.3125rem;
                padding: 0.3125rem 0.625rem;
                cursor: pointer;
                transition: background-color 0.3s;
            }
            .Button_battlePlayerFood__custom:hover {
                background-color: #6b84ff;
            }`;
        document.head.appendChild(style);
    }

function addBattlePlayerLootButton() {
    var tabsContainer = getCombatTabsContainer();
    var referenceTab = tabsContainer ? tabsContainer.children[1] : null;

    if (!tabsContainer || !referenceTab) {
        return;
    }

    // 如果按钮已经存在，直接返回
    if (tabsContainer.querySelector('.Button_battlePlayerLoot__custom')) {
        console.log('分赃按钮已存在');
        return;
    }

    // 创建按钮
    var battlePlayerLootButton = document.createElement('div');
    battlePlayerLootButton.className = referenceTab.className + ' Button_battlePlayerLoot__custom';
    battlePlayerLootButton.setAttribute('script_translatedfrom', 'New Action');
    battlePlayerLootButton.textContent = isCN ? "分赃" : "Loot";

    // 按钮点击事件
    battlePlayerLootButton.addEventListener('click', function() {
        const isMobile = window.innerWidth < 768; // 判断是否为移动设备
        const playerCount = Object.keys(battlePlayerLoot).length;
        let maxItemsToShow = 10; // 默认显示10个物品
        const EPH = (60 * 60 * (battleRunCount - 1) / battleDuration)

        const skillTranslation = {
            attack: isCN ? '攻击' : 'Attack',
            defense: isCN ? '防御' : 'Defense',
            intelligence: isCN ? '智力' : 'Intelligence',
            melee: isCN ? '近战' : 'Melee',
            stamina: isCN ? '耐力' : 'Stamina',
            magic: isCN ? '魔法' : 'Magic',
            ranged: isCN ? '远程' : 'Ranged',
        };

        if (isMobile) {
            if (playerCount === 3) {
                maxItemsToShow = 3;
            } else if (playerCount === 2) {
                maxItemsToShow = 5;
            } else if (playerCount === 1) {
                maxItemsToShow = 10;
            } else if (playerCount > 3) {
                maxItemsToShow = 1;
            }
        }

        const edibleTools = getEdibleToolsData();
        const combatData = edibleTools.Combat_Data;
        const currentMapData = combatData.Combat_Map_Data?.[now_battle_map];
        const combatDropData = combatData.Combat_Mob_Drop_Data || {};
        const Mob_Kill_List = {};
        if (currentMapData && combatDropData) {
            const bossWave = currentMapData.BOSS波次;

            if (bossWave === 0) {
                Object.entries(currentMapData.小怪生成).forEach(([monsterHrid, data]) => {
                    Mob_Kill_List[monsterHrid] = {
                        击杀数量: data.期望数量 * (battleRunCount - 1),
                    };
                });
            } else {
                const fullCycles = Math.floor((battleRunCount - 1) / bossWave);
                const remainingWaves = (battleRunCount - 1) % bossWave;
                const normalWaves = fullCycles * (bossWave - 1) + remainingWaves;

                Object.entries(currentMapData.小怪生成).forEach(([monsterHrid, data]) => {
                    Mob_Kill_List[monsterHrid] = {
                        击杀数量: data.期望数量 * normalWaves,
                    };
                });

                if (currentMapData.BOSS数据 && typeof currentMapData.BOSS数据 === 'object') {
                    Object.entries(currentMapData.BOSS数据).forEach(([bossHrid, bossData]) => {
                        const existing = Mob_Kill_List[bossHrid] || { 击杀数量: 0 };
                        Mob_Kill_List[bossHrid] = {
                            击杀数量: existing.击杀数量 + fullCycles,
                        };
                    });
                }
            }
            console.log(Mob_Kill_List)
        }



        let dataHtml = '<div style="display: flex; flex-direction: ' + (isMobile ? 'column' : 'row') + '; flex-wrap: nowrap; background-color: #131419; padding: ' + (isMobile ? '0.3125rem' : '0.625rem') + '; border-radius: 0.625rem; color: white;">';
        const minPrice = 10000;

        // 获取所有玩家的总计价格
        let playerPrices = [];
        for (let player in battlePlayerLoot) {
            let totalPrice = 0;
            let lootItems = battlePlayerLoot[player];
            for (let item in lootItems) {
                let bidPrice = getSpecialItemPrice(item,"bid") || 0;
                totalPrice += bidPrice * lootItems[item].数量;
            }
            playerPrices.push({ player, totalPrice });
        }

        // 找到眉笔
        let minTotalPricePlayer = null;
        if (playerPrices.length > 1) {
            minTotalPricePlayer = playerPrices.reduce((min, current) =>
                                                      current.totalPrice < min.totalPrice ? current : min
                                                     ).player;
        }
        const diffTier = battleDifficultyTier || 0;
        // 显示高价值物品
        for (let player in battlePlayerLoot) {
            const PlayerBonusData = battlePlayerData[player];
            const playerExpectDrops = {};

            const commonDropRateMultiplier = 1 + (PlayerBonusData.combatDropRate || 0);
            const rareDropRateMultiplier = 1 + (PlayerBonusData.combatRareFind || 0);
            const dropQuantityMultiplier = 1 + (PlayerBonusData.combatDropQuantity || 0);

            for (const [monsterHrid, killInfo] of Object.entries(Mob_Kill_List)) {
                const monsterDrops = combatDropData[monsterHrid];
                if (!monsterDrops) continue;

                const processDrops = (drops, isRare) => {
                    for (const drop of drops) {
                        const difficultyTierMultiplier = 1 + 0.1 * diffTier
                        const rateMultiplier = isRare ? rareDropRateMultiplier : commonDropRateMultiplier;
                        const actualRate = Math.min((drop.掉落几率+drop.难度掉率*diffTier) * rateMultiplier * difficultyTierMultiplier, 1);
                        if (actualRate<0) continue;
                        const actualQuantity = drop.掉落数量 * dropQuantityMultiplier / playerCount;

                        const expected = killInfo.击杀数量 * actualRate * actualQuantity;

                        if (expected > 0) {
                            const key = drop.掉落物名称;
                            playerExpectDrops[key] = (playerExpectDrops[key] || 0) + expected;
                        }
                    }
                }

                if (monsterDrops.普通掉落) processDrops(monsterDrops.普通掉落, false);
                if (monsterDrops.稀有掉落) processDrops(monsterDrops.稀有掉落, true);
            }
            let totalExpectPrice = 0;
            for (const [itemName, expectedQuantity] of Object.entries(playerExpectDrops)) {
                const unitPrice = getSpecialItemPrice(itemName, 'bid');
                if (unitPrice !== null) {
                    const taxFactor = Edible_Tools_Set.enableMarketTaxCalculation && !(itemName in specialItemPrices) ? 0.96 : 1;
                    totalExpectPrice += unitPrice * expectedQuantity * taxFactor;
                }
            }

            const formattedExpectDrops = {};
            for (const [itemHrid, value] of Object.entries(playerExpectDrops)) {
                formattedExpectDrops[itemHrid] = Number(value.toFixed(2));
            }
            console.log(formattedExpectDrops)

            //计算食物期望消耗
            let totalFoodPrice = 0;
            const playerFood = battlePlayerFood[player];
            const playerCombatData = edibleTools.Combat_Data.Combat_Player_Data[player]?.Food_Data?.Statistics;

            for (let foodName in playerFood) {
                if (foodName === 'drinkConcentration') continue;

                const foodPrice = getSpecialItemPrice(foodName, 'ask') || 0;
                const drinkConc = playerFood.drinkConcentration || 0;
                const unitTime = getFoodUnitTime(foodName, drinkConc, playerCombatData, playerFood[foodName].ID);
                const consumptionPerHour = 3600 / unitTime;

                const totalConsumed = consumptionPerHour * (battleDuration / 3600);
                totalFoodPrice += totalConsumed * foodPrice;
            }

            let totalPrice = 0;

            dataHtml += `<div style="flex: 1 0 auto; min-width: 6.25rem; margin: ${isMobile ? '0.3125rem 0' : '0.625rem'}; padding: ${isMobile ? '0.3125rem' : '0.625rem'}; border-radius: 0.625rem; background-color: #1e1e2f; border: 0.0625rem solid #98a7e9;">`;
            dataHtml += `<h3 style="color: white; margin: ${isMobile ? '0 0 0.3125rem 0' : '0 0 0.625rem 0'}; font-size: ${isMobile ? '0.75rem' : '1.25rem'};">${player}</h3>`;

            // 计算总价格
            let lootItems = battlePlayerLoot[player];
            for (let item in lootItems) {
                let bidPrice = getSpecialItemPrice(item,"bid") || 0;
                totalPrice += bidPrice * lootItems[item].数量;
            }
            // 显示总计价格
            if (totalPrice > 0 && playerCount <= 3) {
                let color = '#4CAF50';
                if (player === minTotalPricePlayer) {
                    color = '#FF0000';
                }

                // 计算每天价格
                const pricePerDay = formatPrice((60 * 60 * 24 * totalPrice) / battleDuration);
                const ExpectPricePerDay = formatPrice((60 * 60 * 24 * totalExpectPrice) / battleDuration);
                const expectedProfit = totalExpectPrice - totalFoodPrice;
                const expectedProfitPerDay = (60 * 60 * 24 * expectedProfit) / battleDuration;

                dataHtml += `
                        <div style="color: ${color}; font-weight: bold; font-size: ${isMobile ? '0.625rem' : '1rem'}; margin: ${isMobile ? '0.125rem 0' : '0.625rem 0'};">
                            <div style="margin-bottom: ${isMobile ? '0.25rem' : '0.5rem'};">
                                ${isCN ? '总计价值' : 'Total Revenue'}: ${formatPrice(totalPrice)}<br>
                                ${isCN ? '每天收入' : 'Daily Revenue'}: ${pricePerDay}/d
                            </div>
                            ${totalExpectPrice > 0 ? `
                                <div style="height: 0.0625rem; background: #98a7e9; margin: ${isMobile ? '0.1875rem 0' : '0.375rem 0'}; "></div>
                                <div style="color: ${totalPrice > totalExpectPrice ? '#4CAF50':'#FF0000'}; margin-bottom: ${isMobile ? '0.25rem' : '0.5rem'};">
                                    ${(!isMobile) ? `${isCN ? '期望产值' : 'Expected Revenue'}: ${formatPrice(totalExpectPrice)}<br>` : ''}
                                    ${isCN ? '期望日入' : 'NoRNG Daily'}: ${ExpectPricePerDay}/d<br>
                                    ${isCN ? '期望日利' : 'Expected Daily'}: ${formatPrice(expectedProfitPerDay)}/d
                                </div>
                            ` : ''}
                        </div>`;
                }

                let maxSkill = null;
                let maxXp = 0;
                let totalXp = 0;
                if (battlePlayerData[player]?.skillexp) {
                    for (let skill in battlePlayerData[player].skillexp) {
                        let xp = battlePlayerData[player].skillexp[skill];
                        if (xp > maxXp) {
                            maxXp = xp;
                            maxSkill = skill;
                        }
                        totalXp += xp
                    }
                }
                const xpPerHours = formatPrice((60 * 60 * maxXp) / battleDuration);
                const totalXpPerHours = formatPrice((60 * 60 * totalXp) / battleDuration);
                const translatedSkillName = skillTranslation[maxSkill] || maxSkill;

                dataHtml += `
                <div style="height: 0.0625rem; background: #98a7e9; margin: ${isMobile ? '0.1875rem 0' : '0.375rem 0'}; "></div>
                <div style="color: #FFC107; font-size: ${isMobile ? '0.625rem' : '1rem'}; font-weight: bold; margin: ${isMobile ? '0.125rem 0' : '0.625rem 0'};">
                    ${isCN ? `${translatedSkillName}经验` : `${translatedSkillName} EXP`}: ${xpPerHours}/h<br>
                    ${isCN ? `总计经验` : `Total EXP`}: ${totalXpPerHours}/h<br>
                </div>`;

                let sortedItems = Object.keys(lootItems)
                .map(item => {
                    let bidPrice = getSpecialItemPrice(item, "bid") || 0;
                    return {
                        item,
                        bidPrice,
                        quantity: lootItems[item].数量
                    };
                })
                .filter(item => item.bidPrice >= 10000)
                .sort((a, b) => b.bidPrice - a.bidPrice);

                let maxQuantityLength = Math.max(...sortedItems.map(item => item.quantity.toString().length));

                for (let i = 0; i < Math.min(sortedItems.length, maxItemsToShow); i++) {
                    let item = sortedItems[i].item;
                    let bidPrice = sortedItems[i].bidPrice;
                    let quantity = sortedItems[i].quantity;

                    // 创建图标
                    let svgIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                    svgIcon.setAttribute('width', isMobile ? '0.75rem' : '1.25rem');
                    svgIcon.setAttribute('height', isMobile ? '0.75rem' : '1.25rem');
                    svgIcon.style.marginRight = '0.1875rem';
                    svgIcon.style.verticalAlign = 'middle';

                    let useElement = document.createElementNS('http://www.w3.org/2000/svg', 'use');
                    useElement.setAttribute('href', `${item_icon_url}#${lootItems[item].ID.split('/').pop()}`);
                    svgIcon.appendChild(useElement);

                    // 显示物品数量、图标和名称
                    dataHtml += `
					<div style="display: flex; align-items: center; background-color: #2c2e45; border-radius: 0.3125rem; padding: ${isMobile ? '0.1875rem' : '0.5rem'}; margin-bottom: ${isMobile ? '0.1875rem' : '0.5rem'}; border: 0.0625rem solid #98a7e9; white-space: nowrap; flex-shrink: 0;">
							<span style="color: white; margin-right: 0.1875rem; min-width: ${isMobile ? maxQuantityLength * 0.3125 : maxQuantityLength * 0.5}rem; text-align: center; font-size: ${isMobile ? '0.625rem' : '1rem'}; line-height: 1.2;">${quantity}</span>
						${svgIcon.outerHTML}
						<span style="color: white; white-space: nowrap; font-size: ${isMobile ? '0.625rem' : '1rem'}; line-height: 1.2;">${isCN && e2c[item] ? e2c[item] : item}</span>
					</div>`;
                }
                dataHtml += '</div>';
            }
            dataHtml += '</div>';

            // 创建弹窗
            let popup = document.createElement('div');
            popup.style.position = 'fixed';
            popup.style.top = '50%';
            popup.style.left = '50%';
            popup.style.transform = 'translate(-50%, -50%)';
            popup.style.backgroundColor = '#131419';
            popup.style.border = '0.0625rem solid #98a7e9';
            popup.style.padding = isMobile ? '0.625rem 0.625rem 0.625rem' : '1.25rem 1.25rem 1.25rem';
            popup.style.borderRadius = '0.625rem';
            popup.style.zIndex = '10000';
            popup.style.maxWidth = '90%';
            popup.style.maxHeight = '90%';
            popup.style.overflowX = 'auto';
            popup.style.overflowY = 'auto';
            popup.style.whiteSpace = 'nowrap';
            popup.innerHTML = dataHtml;

            const newElement = document.createElement('div');
            newElement.textContent = `${EPH.toFixed(1)} EPH ${formatSeconds(battleDuration)}`;
            newElement.style.position = 'absolute';
            newElement.style.top = '0';
            newElement.style.left = '50%';
            newElement.style.transform = 'translateX(-50%)';
            newElement.style.height = isMobile ? '0.625rem' : '1.25rem';
            newElement.style.minWidth = isMobile ? '5rem' : '10rem';
            newElement.style.display = 'flex';
            newElement.style.alignItems = 'center';
            newElement.style.justifyContent = 'center';
            newElement.style.backgroundColor = '#4357af';
            newElement.style.borderRadius = '0 0 0.3125rem 0.3125rem';
            newElement.style.fontSize = isMobile ? '0.5rem' : '1rem';
            newElement.style.color = 'white';
            newElement.style.fontWeight = 'bold';
            newElement.style.lineHeight = '1';
            newElement.style.zIndex = '1';

            // 添加关闭按钮
            let closeButton = document.createElement('button');
            closeButton.textContent = '关闭';
            closeButton.style.position = 'sticky';
            closeButton.style.bottom = '0';
            closeButton.style.display = 'block';
            closeButton.style.margin = '0.3125rem auto 0 auto';
            closeButton.style.backgroundColor = '#4357af';
            closeButton.style.color = 'white';
            closeButton.style.border = 'none';
            closeButton.style.padding = isMobile ? '0.3125rem 0.625rem' : '0.625rem 1.25rem';
            closeButton.style.borderRadius = '0.3125rem';
            closeButton.style.cursor = 'pointer';
            closeButton.style.fontSize = isMobile ? '0.75rem' : '0.875rem';
            closeButton.onclick = function() {
                document.body.removeChild(popup);
            };
            popup.appendChild(newElement);
            popup.appendChild(closeButton);
            document.body.appendChild(popup);
        });

        // 将按钮插入到「交战」标签后面
        var lootAnchor = findCombatTab(tabsContainer) || tabsContainer.children[0];
        tabsContainer.insertBefore(battlePlayerLootButton, lootAnchor.nextSibling);

        // 添加按钮样式
        var style = document.createElement('style');
        style.innerHTML = `
			.Button_battlePlayerLoot__custom {
				background-color: #db5454;
				color: white;
				border-radius: 0.3125rem;
					padding: 0.3125rem 0.625rem;
				cursor: pointer;
				transition: background-color 0.3s ease;
			}
			.Button_battlePlayerLoot__custom:hover {
				background-color: #ff6b6b;
			}
		`;
        document.head.appendChild(style);
    }

})();
})();
