// ==UserScript==
// @name         [银河奶牛]GM
// @name:en      Milky Way Idle GM
// @namespace    http://tampermonkey.net/
// @version      2.28.0-gm
// @updateURL    https://raw.githubusercontent.com/z8bc/mwi-plugins/main/gm.user.js
// @downloadURL  https://raw.githubusercontent.com/z8bc/mwi-plugins/main/gm.user.js
// @description  GM：分赃/出警/升级（食用工具）+利润/资产/生活等模块，全中文界面，官方 UI 风紧凑界面，分赃/出警/升级为官方同款 tab 钉在交战旁，每模块可单独开关，Safari/Addons 兼容
// @author       Truth_Light（原作者）/ Muse（拆分与悬浮窗适配）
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
 * 插件合集版：模块开关框架 + 自研轻量模块为 Muse 新增；
 * 分赃/出警/升级基于 [银河奶牛]食用工具 v0.514（作者 Truth_Light，Greasy Fork 499963），
 * 授权 CC BY-NC-SA 4.0。本文件为非商业个人使用拆分版，同样以 CC BY-NC-SA 4.0 分享。
 * 保留「分赃 / 出警」两个功能及其必需依赖，并新增「升级」：战斗技能等级/经验/小时/
 * 距下一级还差多少/预计升级时间（等级与总经验取自 init_character_data，
 * 经验速率沿用分赃的本场战斗经验÷战斗时长，经验表用游戏自带 levelExperienceTable）。必需依赖（市场价、特殊物品估价、战斗地图/怪物掉落表、
 * 食物消耗统计、中文名对照）；开箱记录、离线统计、公会、强化、地牢、设置页等其余功能已移除。
 * 分赃/出警的统计与弹窗代码为原版原文，未改计算逻辑；改动仅限：
 * 1) 入口为小号悬浮条：position:fixed 浮在最上层保证能显示，但位置钉在战斗页「交战」标签右侧、不可拖动，定时校正；找不到「交战」时暂缩在右下角，找到后自动钉过去；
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
                    message.indexOf('"battle_updated"') <= -1 &&
                    message.indexOf('"init_character_data"') <= -1 &&
                    message.indexOf('"character_items_updated"') <= -1 &&
                    message.indexOf('"character_skills_updated"') <= -1 &&
                    message.indexOf('"skills_updated"') <= -1 &&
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
                             message.indexOf('"battle_updated"') > -1 ||
                             message.indexOf('"init_character_data"') > -1 ||
                             message.indexOf('"character_skills_updated"') > -1 ||
                             message.indexOf('"skills_updated"') > -1 ||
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
    let isCN = true; // GM 全中文：固定中文，不跟随游戏语言设置
    let lastWs = null;
    const itemSelector = '.ItemDictionary_drop__24I5f';
    const iconSelector = '.Icon_icon__2LtL_ use';
    const chestNameSelector = "#root > div > div > div.ItemDictionary_modalWrapper__1Ywn2 > div > div.Modal_modal__1Jiep > div.Modal_modalContent__3FKyF > div > div.ItemDictionary_itemAndDescription__28_he > div.Item_itemContainer__x7kH1 > div > div > div > div > svg > use"

    const DEFAULT_EDIBLE_TOOLS_SET = {
        enableCloakPrice: true,
        enableRareItemExpectPrice: true,
        enableHideOldVersionChestData: true,
        enableHideChestExpectation: false,
        enableMarketTaxCalculation: false,
        enablePointCombatLevel: true,
        enableCowbellPrice: true,
        marketApiSource: 'official',
        forceLanguage: 'none',
        foodWarningThreshold: 12,
        enableShowToast: true
    };

    const rawSet = JSON.parse(localStorage.getItem('Edible_Tools_Set')) || {};
    let Edible_Tools_Set = Object.assign({}, DEFAULT_EDIBLE_TOOLS_SET, rawSet);
    isCN = true; // 忽略食用工具的语言设置，GM 永远中文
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
    // 「升级」功能状态：每位玩家的技能总经验基准 + 本场已获经验基线
    let skillStateByPlayer = {};
    try {
        const savedSkills = JSON.parse(localStorage.getItem('Edible_Tools_skillBase') || '{}');
        if (savedSkills && typeof savedSkills === 'object') skillStateByPlayer = savedSkills;
    } catch (e) {}
    let floatingTabsContainer = null;
    let floatingStatusEl = null;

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

    /* ===== 插件合集框架（Muse 新增）=====
       单钩子分发：handleMessage 解析一次后调 collectionDispatch，
       各模块按开关决定是否处理；市场价复用原版 marketData 一份。
       模块：分赃/出警/升级（食用工具原版）+ 利润预测/资产净值（自研）。
       界面简洁：右下角小按钮 + 开关面板。 */
    var GM_VERSION = '2.28.0';
    var COLL_MODULES = [
        { id: 'loot',    name: '分赃',     desc: '掉落/期望日入（食用工具）' },
        { id: 'food',    name: '出警',     desc: '食物剩余/消耗（食用工具）' },
        { id: 'levelup', name: '升级',     desc: '战斗技能升级时间' },
        { id: 'profit',  name: '利润预测', desc: '日入/消耗/净利润（税4%）' },
        { id: 'worth',   name: '资产净值', desc: '库存按市场价估值' },
        { id: 'trend',   name: '资产走势', desc: '净值快照与涨跌' },
        { id: 'chest',   name: '开箱记录', desc: '开箱次数与产出估值' },
        { id: 'lifeprofit', name: '生活利润', desc: '各生活行动时均利润(估算)' },
        { id: 'skillring', name: '技能进度圈', desc: '折叠侧栏生活技能小圆圈+百分比' },
        { id: 'offline', name: '离线统计', desc: '离线期间库存增减估值' },
        { id: 'chestexp', name: '开箱期望', desc: '箱子期望值对比市价(重,默认关)', def: false },
        { id: 'labyrinth', name: '迷宫怪物', desc: '怪物属性/掉落期望查询(默认关)', def: false },
        { id: 'model', name: '官方模型', desc: '官方套图放大+光晕舞台呈现人物/怪物(默认开)' },
        { id: 'hit', name: 'HIT连线', desc: '攻击/治疗细弧线常开(默认开)' },
        { id: 'beauty', name: '战斗美化', desc: '连线弹道/受击变色震动/血条延迟/死亡倒下', def: false },
        { id: 'stage', name: '战斗动画', desc: '真实卡片动起来:冲刺命中/受击后退/暴击震/死亡倒下(默认关)', def: false },
        { id: 'dps', name: '战斗统计', desc: 'DPS/承伤/治疗/击杀实时统计' },
        { id: 'gearscore', name: '装备评分', desc: '已穿装备战斗属性总评' },
        { id: 'marketavg', name: '市场均价', desc: '物品买/卖/均价速查' },
        { id: 'actiontime', name: '动作时间', desc: '当前/队列耗时·完成时间·到级次数·快速次数' },
        { id: 'invtools', name: '仓库工具', desc: '仓库总结·按价值/数量/名称排序' },
        { id: 'consumtips', name: '消耗品性价比', desc: '回血回魔速度·回复性价比·日耗上限' },
        { id: 'iconbadge', name: '图标徽标', desc: '装备等级·钥匙/地图/任务序号' },
        { id: 'markettools', name: '市场工具', desc: '装备筛选·订单最小压价计算' },
        { id: 'skillbook', name: '技能书计算', desc: '技能到目标级还需多少本' },
        { id: 'enhancesim', name: '强化模拟', desc: '强化期望次数与成本估算' },
        { id: 'equipcheck', name: '装备检查', desc: '战斗/生产装备穿错警告' },
        { id: 'dpsgraph', name: '伤害图表', desc: 'DPS 走势图（透明玻璃）' },
        { id: 'links', name: '工具链接', desc: '第三方工具/模拟器链接' },
        { id: 'idlenotify', name: '空闲通知', desc: '动作队列空了弹窗提醒(默认关)', def: false },
    ];
    var COLL_GROUPS = [
        { name: '战斗', ids: ['model','hit','loot','food','levelup','profit','dps','gearscore','labyrinth','beauty','stage'] },
        { name: '市场', ids: ['marketavg','markettools','chestexp','chest'] },
        { name: '资产', ids: ['worth','trend','offline','invtools'] },
        { name: '生活', ids: ['lifeprofit','skillring','actiontime','consumtips','skillbook','enhancesim'] },
        { name: '工具', ids: ['iconbadge','equipcheck','dpsgraph','links','idlenotify'] },
    ];
    var COLL_ICONS = { loot:'💰', food:'🍗', levelup:'⬆️', profit:'📈', worth:'🏦', trend:'📊', chest:'📦', lifeprofit:'🌾',
        skillring:'⭕', offline:'🌙', chestexp:'🧮', labyrinth:'👾', hit:'🎯', model:'👑', beauty:'✨', stage:'🎭', dps:'⚔️', gearscore:'🛡️', marketavg:'🏷️', actiontime:'⏱️', invtools:'🗄️', consumtips:'🧪', iconbadge:'🔖', markettools:'🛒', skillbook:'📚', enhancesim:'🔨', equipcheck:'👕', dpsgraph:'📉', links:'🔗', idlenotify:'🔔' };
    var COLL_VIEWS = { profit:1, worth:1, trend:1, chest:1,
        lifeprofit:1, skillring:1, offline:1, chestexp:1, labyrinth:1, beauty:1, stage:1, hit:1, model:1, dps:1, gearscore:1, marketavg:1, actiontime:1, invtools:1, consumtips:1, iconbadge:1, markettools:1, skillbook:1, enhancesim:1, equipcheck:1, dpsgraph:1, links:1, idlenotify:1 };
    var collOn = {};
    try { collOn = JSON.parse(localStorage.getItem('mwi_collection_modules') || '{}'); } catch (e) {}
    COLL_MODULES.forEach(function (m) { if (collOn[m.id] === undefined) collOn[m.id] = m.def !== false; });
    ['guild','butler','diag','foodstock','tasks','enhance','market','drops'].forEach(function(k){delete collOn[k];});
    try{localStorage.removeItem('mwi_collection_enhance');localStorage.removeItem('gm_diag_off_v214');}catch(e){}
    window.__mwiCollOn = function (id) { return !!collOn[id]; };
    function collSave() {
        try { localStorage.setItem('mwi_collection_modules', JSON.stringify(collOn)); } catch (e) {}
    }

    // ---- 自研模块共享状态 ----
    var collInv = null;            // hrid|enh -> count
    var collInvNames = {};         // key -> 显示名
    var collProfit = { start: Date.now(), income: 0, cost: 0, rows: {} };
    // ---- 第二批模块状态（自研）----
    var collTrend = [];            // {t, v} 净值快照
    var collChest = { total: 0, value: 0, log: [] };
    try { collTrend = JSON.parse(localStorage.getItem('mwi_collection_trend') || '[]'); } catch (e) {}
    try { var _cc = JSON.parse(localStorage.getItem('mwi_collection_chest') || 'null'); if (_cc) collChest = _cc; } catch (e) {}
    function collSaveBatch2() {
        try {
            localStorage.setItem('mwi_collection_trend', JSON.stringify(collTrend.slice(-200)));
            localStorage.setItem('mwi_collection_chest', JSON.stringify(collChest));
        } catch (e) {}
    }
    function collNetWorth(inv) {
        var total = 0;
        Object.keys(inv).forEach(function (k) {
            total += collPrice(k.split('|')[0], 'bid') * inv[k];
        });
        return total;
    }
    try {
        var savedProfit = JSON.parse(localStorage.getItem('mwi_collection_profit') || 'null');
        if (savedProfit && Date.now() - savedProfit.start < 24 * 3600 * 1000) collProfit = savedProfit;
    } catch (e) {}
    function collSaveProfit() {
        try { localStorage.setItem('mwi_collection_profit', JSON.stringify(collProfit)); } catch (e) {}
    }
    function collPrice(hrid, side) {
        if (hrid === '/items/coin') return 1;
        var name = (typeof item_hrid_to_name !== 'undefined' && item_hrid_to_name[hrid]) || null;
        var entry = name && marketData && marketData.market ? marketData.market[name] : null;
        if (!entry) return 0;
        var v = entry[side];
        if (!v || v < 0) v = entry[side === 'ask' ? 'bid' : 'ask'];
        return v && v > 0 ? v : 0;
    }

    /* ===== 全中文名称兜底（v2.20.0）=====
       游戏语言为英文时官方数据表里全是英文名：物品走 e2c，
       技能/怪物/生活技能走下面映射表，未知名字按词拼译，
       再不行给中文占位，绝不把英文名显示给用户。 */
    var GM_ABILITY_CN = { poke:'戳击', scratch:'抓挠', smack:'拍击', quick_shot:'快速射击',
        minor_heal:'小治疗', fireball:'火球术', water_strike:'水流冲击', entangle:'缠绕',
        impale:'穿刺', flame_arrow:'火焰箭', heal:'治疗术', ice_spear:'冰矛', cleave:'顺劈斩',
        aqua_arrow:'水箭', flame_blast:'火焰爆裂', sweep:'横扫', fracturing_impact:'碎裂冲击',
        shield_bash:'盾击', life_drain:'生命汲取', crippling_slash:'致残斩', taunt:'嘲讽',
        toughness:'坚韧', precision:'精准', pestilent_shot:'瘟疫射击', mana_spring:'法力泉涌',
        elusiveness:'灵巧闪避', vampirism:'吸血', spike_shell:'尖刺外壳', maim:'重创',
        silencing_shot:'沉默射击', steady_shot:'稳固射击', smoke_burst:'烟雾爆发',
        stunning_blow:'眩晕打击', quick_aid:'急救', rejuvenate:'回春术', firestorm:'火焰风暴',
        puncture:'穿透射击', penetrating_shot:'贯穿射击', penetrating_strike:'贯穿打击',
        berserk:'狂暴', rain_of_arrows:'箭雨', elemental_affinity:'元素亲和',
        toxic_pollen:'剧毒花粉', provoke:'挑衅', frenzy:'狂乱', frost_surge:'冰霜涌动',
        natures_veil:'自然帷幕', revive:'复活', invincible:'无敌', insanity:'疯狂',
        critical_aura:'暴击光环', speed_aura:'速度光环', fierce_aura:'猛烈光环',
        mystic_aura:'神秘光环', blizzard:'暴风雪', maelstrom:'大漩涡', chain_lightning:'连锁闪电',
        warcry:'战吼', fury:'怒火', aimed_shot:'瞄准射击', multi_shot:'多重射击' };
    var GM_MONSTER_CN = { fly:'苍蝇', jerry:'杰瑞', skunk:'臭鼬', porcupine:'豪猪', slime:'史莱姆',
        frog:'青蛙', snake:'蛇', swamp_bug:'沼泽虫', crocodile:'鳄鱼', shoebill:'鲸头鹳',
        snail:'蜗牛', crab:'螃蟹', seahorse:'海马', dolphin:'海豚', turtle:'海龟', betta:'斗鱼',
        mushroom:'蘑菇', fairy:'丛林精灵', jungle_sprite:'丛林精灵', centaur:'半人马',
        centaur_archer:'半人马弓手', treant:'树人', moon_butterfly:'月神之蝶', luna_empress:'月神女皇',
        goblin_spear:'刺刺', goblin_dagger:'砍砍', goblin_mace:'锤锤', goblin_archer:'射射',
        goblin_mage:'法法', goblin_chief:'哥布林酋长', stabby_goblin:'刺刺', slashy_goblin:'砍砍',
        smashy_goblin:'锤锤', shooty_goblin:'射射', casty_goblin:'法法',
        eye_single:'独眼怪', eye_double:'双眼怪', eye_multi:'复眼怪', cyclops:'独眼巨人', beholder:'眼魔',
        wizard_novice:'新手巫师', wizard_frost:'冰霜巫师', wizard_fire:'火焰巫师',
        wizard_arcane:'秘法巫师', wizard_archmage:'大巫师', chronofrost_sorcerer:'时霜术士',
        gummy_bear:'软糖熊', panda:'熊猫', black_bear:'黑熊', brown_bear:'棕熊',
        polar_bear:'北极熊', red_panda:'小熊猫', golem_magnet:'磁力魔像',
        golem_stalactite:'钟乳石魔像', golem_granite:'花岗岩魔像', golem_crystal:'水晶魔像',
        zombie:'僵尸', vampire:'吸血鬼', werewolf:'狼人', reaper:'死神', abyss_imp:'深渊小鬼',
        imp:'小鬼', soul_hunter:'灵魂猎手', hell_warlock:'地狱术士', infernal_warlock:'地狱术士',
        demonic_overlord:'恶魔君主', demon_lord:'恶魔领主', butterfly_cat:'蝴蝶猫',
        jackalope:'鹿角兔', camel_dodo:'骆驼渡渡鸟', manticore:'蝎尾狮', griffin:'狮鹫',
        pirate_parrot:'海盗鹦鹉', hammerhead:'双髻鲨', pirate_archer:'海盗弓箭手',
        skeleton_captain:'骷髅船长', cat_captain:'猫船长', octopus:'章鱼', kraken:'海妖',
        squire:'侍从', knight:'骑士', bishop:'主教', rook:'城堡车', queen:'王后', king:'国王',
        circus_rabbit:'马戏兔', circus_bear:'马戏熊', acrobat:'杂技演员', juggler:'抛球小丑',
        magician:'魔术师', clown:'小丑', cow:'奶牛', purple:'小紫牛' };
    var GM_SKILL_CN = { milking:'挤奶', foraging:'采摘', woodcutting:'伐木', cheesesmithing:'奶酪锻造',
        crafting:'制作', tailoring:'缝纫', cooking:'烹饪', brewing:'酿造', alchemy:'炼金',
        enhancing:'强化', stamina:'耐力', intelligence:'智力', attack:'攻击', melee:'近战',
        defense:'防御', magic:'魔法', ranged:'远程', combat:'战斗', total:'总等级' };
    var GM_WORD_CN = { azure:'蔚蓝', verdant:'翠绿', crimson:'绛红', celestial:'天界', holy:'神圣',
        arcane:'秘法', sinister:'阴森', chimerical:'奇幻', enchanted:'附魔', pirate:'海盗',
        labyrinth:'迷宫', task:'任务', basic:'基础', advanced:'高级', expert:'专家',
        super:'超级', ultra:'究极', small:'小', medium:'中', large:'大', wooden:'木', iron:'铁',
        steel:'钢', golden:'金', silver:'银', crystal:'水晶', granite:'花岗岩', magnet:'磁力',
        stalactite:'钟乳石', goblin:'哥布林', wizard:'巫师', bear:'熊', cat:'猫', rabbit:'兔',
        skeleton:'骷髅', captain:'船长', archer:'弓箭手', mage:'法师', chief:'酋长', king:'国王',
        queen:'王后', knight:'骑士', demon:'恶魔', soul:'灵魂', hunter:'猎手', hell:'地狱',
        abyss:'深渊', moon:'月', butterfly:'蝴蝶', circus:'马戏', swamp:'沼泽', eye:'眼',
        frost:'冰霜', fire:'火焰', flame:'火焰', ice:'冰', water:'水', nature:'自然',
        toxic:'剧毒', life:'生命', mana:'法力', speed:'速度', critical:'暴击', fierce:'猛烈',
        mystic:'神秘', aura:'光环', arrow:'箭', arrows:'箭', shot:'射击', strike:'打击',
        slash:'斩击', blast:'爆裂', heal:'治疗', drain:'汲取', veil:'帷幕', pollen:'花粉',
        spring:'泉涌', shell:'外壳', spike:'尖刺', smoke:'烟雾', burst:'爆发', rain:'雨',
        storm:'风暴', surge:'涌动', of:'', the:'', and:'', s:'' };
    function gmCnWords(en) {
        var words = String(en).replace(/['’]/g, ' ').split(/[\s_]+/).filter(Boolean);
        if (!words.length) return null;
        var out = '';
        for (var i = 0; i < words.length; i++) {
            var w = GM_WORD_CN[words[i].toLowerCase()];
            if (w === undefined) return null;
            out += w;
        }
        return out || null;
    }
    function gmCnName(en, fallback) {
        // 英文名 -> 中文；已是中文原样返回；查不到给中文占位（fallback），绝不返回英文
        if (!en) return fallback || '未知';
        var name = String(en).trim();
        if (/[一-鿿]/.test(name)) return name;
        var slug = name.toLowerCase().replace(/^\/[a-z]+\//, '').replace(/[\s-]+/g, '_').replace(/['’]/g, '');
        if (GM_ABILITY_CN[slug]) return GM_ABILITY_CN[slug];
        if (GM_MONSTER_CN[slug]) return GM_MONSTER_CN[slug];
        if (GM_SKILL_CN[slug]) return GM_SKILL_CN[slug];
        try {
            if (typeof e2c !== 'undefined') {
                if (e2c[name]) return e2c[name];
                var title = name.replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
                if (e2c[title]) return e2c[title];
                var star = name.replace(/\s*★\s*$/, '');
                if (e2c[star]) return e2c[star] + ' ★';
            }
        } catch (e) {}
        return gmCnWords(name) || fallback || '未知';
    }
    function gmCnKnown(en) {
        // 只翻译认得的名字（怪物/技能/物品），玩家昵称等未知英文原样保留
        if (!en || /[一-鿿]/.test(String(en))) return en;
        var cn = gmCnName(en, null);
        return cn && cn !== '未知' ? cn : en;
    }
    function collName(hrid) {
        var en = (typeof item_hrid_to_name !== 'undefined' && item_hrid_to_name[hrid])
            || String(hrid || '').replace('/items/', '').replace(/_/g, ' ');
        return gmCnName(en, '未知物品');
    }
    function collFmt(n) {
        if (!isFinite(n)) return '-';
        var a = Math.abs(n);
        if (a >= 1e12) return (n / 1e12).toFixed(2).replace(/\.0$/, '') + 'T';
        if (a >= 1e9) return (n / 1e9).toFixed(2).replace(/\.0$/, '') + 'B';
        if (a >= 1e6) return (n / 1e6).toFixed(2).replace(/\.0$/, '') + 'M';
        if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
        return Math.round(n).toLocaleString();
    }


    // ---- 第三批模块（自研，模仿热门插件功能，接官方客户端数据+市场价）----
    var collOffline = null;        // {gapMin, income, cost, rows}
    var collLifeCache = null;      // {t, rows} 生活利润缓存
    function collPick(obj, names) {
        for (var i = 0; i < names.length; i++) {
            if (obj && obj[names[i]] !== undefined && obj[names[i]] !== null) return obj[names[i]];
        }
        return undefined;
    }
    function collItemList(v) {
        // 统一成 [{hrid,count,rate}]，兼容多种字段名
        var out = [];
        if (!v) return out;
        if (Array.isArray(v)) {
            v.forEach(function (x) {
                if (!x || typeof x !== 'object') return;
                var hrid = collPick(x, ['itemHrid', 'hrid', 'item_hrid']);
                if (!hrid) return;
                var cnt = collPick(x, ['count', 'amount', 'quantity']);
                if (cnt === undefined && x.minCount !== undefined) cnt = (x.minCount + (x.maxCount || x.minCount)) / 2;
                out.push({ hrid: hrid, count: cnt || 1, rate: collPick(x, ['dropRate', 'rate', 'chance']) });
            });
        } else if (typeof v === 'object') {
            Object.keys(v).forEach(function (k) {
                if (k.indexOf('/items/') === 0) out.push({ hrid: k, count: typeof v[k] === 'number' ? v[k] : 1 });
            });
        }
        return out;
    }
    function collActionSeconds(a) {
        var t = collPick(a, ['baseTimeCost', 'timeCost', 'duration', 'baseDuration']);
        if (!t || typeof t !== 'number') return 0;
        if (t > 1e7) return t / 1e9;          // 纳秒
        if (t > 3600) return t / 1000;        // 毫秒
        return t;                              // 秒
    }
    function collLifeProfitRows() {
        if (collLifeCache && Date.now() - collLifeCache.t < 5 * 60 * 1000) return collLifeCache.rows;
        var rows = [];
        try {
            var map = (typeof init_Client_Data !== 'undefined' && init_Client_Data.actionDetailMap) || {};
            Object.keys(map).forEach(function (hrid) {
                if (hrid.indexOf('/actions/combat/') === 0) return;
                var a = map[hrid];
                if (!a || typeof a !== 'object') return;
                var sec = collActionSeconds(a);
                if (!sec) return;
                var inputs = collItemList(collPick(a, ['inputItems', 'materials', 'ingredients', 'costItems', 'inputs', 'requiredItems', 'consumedItems']));
                var outputs = collItemList(collPick(a, ['outputItems', 'products', 'resultItems', 'outputs', 'producedItems', 'outputItem']));
                var drops = collItemList(collPick(a, ['dropTable', 'drops']));
                if (!outputs.length && !drops.length) return;
                var cost = 0, income = 0, priced = true;
                inputs.forEach(function (x) {
                    var pr = collPrice(x.hrid, 'ask');
                    if (!pr && x.hrid !== '/items/coin') priced = false;
                    cost += pr * x.count;
                });
                outputs.forEach(function (x) {
                    var pr = collPrice(x.hrid, 'bid');
                    if (!pr && x.hrid !== '/items/coin') priced = false;
                    income += (x.hrid === '/items/coin' ? x.count : pr * 0.96 * x.count);
                });
                drops.forEach(function (x) {
                    var pr = collPrice(x.hrid, 'bid');
                    var expect = x.count * (x.rate === undefined ? 1 : x.rate);
                    income += (x.hrid === '/items/coin' ? expect : pr * 0.96 * expect);
                });
                var net = income - cost;
                rows.push({
                    name: gmCnName(a.name || hrid.replace('/actions/', '').replace(/_/g, ' '), '未知行动'),
                    skill: gmCnName(String(collPick(a, ['skillHrid', 'category', 'type']) || '').replace('/skills/', ''), ''),
                    perHour: net * 3600 / sec, net: net, sec: sec, priced: priced
                });
            });
        } catch (e) {}
        rows.sort(function (x, y) { return y.perHour - x.perHour; });
        collLifeCache = { t: Date.now(), rows: rows };
        return rows;
    }
    function collFindArrays(obj, re, depth, out) {
        if (!obj || typeof obj !== 'object' || depth > 3 || out.length > 6) return out;
        Object.keys(obj).forEach(function (k) {
            var v = obj[k];
            if (re.test(k) && v && typeof v === 'object') out.push({ key: k, value: v });
            else if (v && typeof v === 'object' && !Array.isArray(v)) collFindArrays(v, re, depth + 1, out);
        });
        return out;
    }
    function collOfflineDiff(nowInv) {
        // 与上次保存的库存快照对差（离线统计）
        try {
            var snap = JSON.parse(localStorage.getItem('mwi_collection_snapshot') || 'null');
            var gapMin = snap ? (Date.now() - snap.t) / 60000 : 0;
            if (snap && gapMin > 10 && snap.inv) {
                var income = 0, cost = 0, rows = [];
                var keys = {};
                Object.keys(nowInv).forEach(function (k) { keys[k] = 1; });
                Object.keys(snap.inv).forEach(function (k) { keys[k] = 1; });
                Object.keys(keys).forEach(function (k) {
                    var d = (nowInv[k] || 0) - (snap.inv[k] || 0);
                    if (!d) return;
                    var hrid = k.split('|')[0];
                    var v = d > 0
                        ? (hrid === '/items/coin' ? d : collPrice(hrid, 'bid') * 0.96 * d)
                        : -collPrice(hrid, 'ask') * (-d);
                    if (d > 0) income += v; else cost += -v;
                    rows.push({ name: collName(hrid), count: d, value: v });
                });
                rows.sort(function (a, b) { return Math.abs(b.value) - Math.abs(a.value); });
                collOffline = { gapMin: gapMin, income: income, cost: cost, rows: rows.slice(0, 15) };
            }
        } catch (e) {}
    }
    var collSnapLast = 0;
    function collSaveSnapshot(inv) {
        if (Date.now() - collSnapLast < 60000) return;
        collSnapLast = Date.now();
        try { localStorage.setItem('mwi_collection_snapshot', JSON.stringify({ t: Date.now(), inv: inv })); } catch (e) {}
    }


    // ---- 第四批模块（重功能，默认关，异常隔离）----
    // === BATCH4 START ===
    var collChestExpCache = null, collMonsterCache = null;
    function collDropEV(list) {
        // list: [{hrid,count,rate}] -> 期望值（扣4%税，金币免税）
        var ev = 0, priced = true;
        (list || []).forEach(function (x) {
            var expect = x.count * (x.rate === undefined || x.rate === null ? 1 : x.rate);
            if (x.hrid === '/items/coin') { ev += expect; return; }
            var pr = collPrice(x.hrid, 'bid');
            if (!pr) priced = false;
            ev += pr * 0.96 * expect;
        });
        return { ev: ev, priced: priced };
    }
    function collChestDropList(detail) {
        if (!detail || typeof detail !== 'object') return [];
        var fields = ['dropTable', 'drops', 'lootTable', 'openableDetail', 'chestDetail',
                      'contents', 'rewards', 'outputItems', 'possibleDrops'];
        for (var i = 0; i < fields.length; i++) {
            var v = detail[fields[i]];
            if (!v) continue;
            var list = collItemList(Array.isArray(v) ? v
                : collPick(v, ['dropTable', 'drops', 'items', 'contents', 'rewards']));
            if (list.length) return list;
        }
        return [];
    }
    function collChestExpRows() {
        if (collChestExpCache && Date.now() - collChestExpCache.t < 5 * 60 * 1000) return collChestExpCache.rows;
        var rows = [];
        try {
            var map = (typeof init_Client_Data !== 'undefined' && init_Client_Data.itemDetailMap) || {};
            Object.keys(map).forEach(function (hrid) {
                var d = map[hrid];
                if (!d || typeof d !== 'object') return;
                var isChest = /(chest|crate)/.test(hrid) && !/key/.test(hrid);
                if (!isChest) return;
                var drops = collChestDropList(d);
                var r = drops.length ? collDropEV(drops) : { ev: 0, priced: false };
                var ask = collPrice(hrid, 'ask'), bid = collPrice(hrid, 'bid');
                rows.push({ hrid: hrid, name: collName(hrid), ev: r.ev, priced: r.priced,
                            hasDrops: drops.length > 0, ask: ask, bid: bid,
                            diff: drops.length && ask ? r.ev - ask : null });
            });
        } catch (e) {}
        rows.sort(function (a, b) { return (b.diff === null ? -1e18 : b.diff) - (a.diff === null ? -1e18 : a.diff); });
        collChestExpCache = { t: Date.now(), rows: rows };
        return rows;
    }
    function collMonsterRows() {
        if (collMonsterCache && Date.now() - collMonsterCache.t < 5 * 60 * 1000) return collMonsterCache.rows;
        var rows = [];
        try {
            var cd = (typeof init_Client_Data !== 'undefined') ? init_Client_Data : {};
            var map = cd.combatMonsterDetailMap || cd.monsterDetailMap || {};
            Object.keys(map).forEach(function (hrid) {
                var m = map[hrid];
                if (!m || typeof m !== 'object') return;
                var drops = collItemList(collPick(m, ['dropTable', 'drops', 'lootTable', 'possibleDrops']));
                var r = drops.length ? collDropEV(drops) : { ev: 0, priced: false };
                rows.push({
                    name: gmCnName(m.name || hrid, '未知怪物'),
                    level: collPick(m, ['level', 'combatLevel', 'monsterLevel']),
                    hp: collPick(m, ['maxHitpoints', 'hitpoints', 'hp', 'health']),
                    ev: r.ev, priced: r.priced, hasDrops: drops.length > 0,
                    dropNames: drops.slice(0, 6).map(function (x) {
                        return collName(x.hrid) + (x.rate !== undefined && x.rate !== null
                            ? ' ' + (x.rate * 100).toFixed(x.rate < 0.01 ? 2 : 1) + '%' : '');
                    }).join('、')
                });
            });
        } catch (e) {}
        rows.sort(function (a, b) { return b.ev - a.ev; });
        collMonsterCache = { t: Date.now(), rows: rows };
        return rows;
    }
    // === BATCH4 END ===


    /* ===== 战斗美化：纯 CSS/Canvas，无图片 =====
       机制参考现成插件（学机制、自研实现，未抄代码）：
       - MWI-Hit-Tracker / MWI-Hit-Tracker-Canvas（MIT，Artintel / BKN46）：
         攻击/治疗连线动画、我方彩色线敌方红线、线宽随伤害值。
       - MWI战斗美化：受击变色/震动/弹出文字/血条延迟变化/死亡倒下。
       定位靠血条差（真挨打的单位），开启即预览，关闭全移除。 */
    var gmBeauty = { obs: null, canvas: null, ctx: null, parts: [], raf: 0, layer: null, lastFloat: 0, lastHpCheck: 0, lastHitAt: 0, lastHitAmt: 0, lines: [], hpMap: (typeof WeakMap !== 'undefined' ? new WeakMap() : null), seen: (typeof WeakSet !== 'undefined' ? new WeakSet() : null) };
    function gmBeautyStyle() {
        if (document.getElementById('gm-beauty-style')) return;
        var st = document.createElement('style');
        st.id = 'gm-beauty-style';
        st.textContent = [
            '@keyframes gmFloatUp{0%{opacity:0;transform:translate(-50%,4px) scale(.85)}20%{opacity:1;transform:translate(-50%,-6px) scale(1.06)}35%{transform:translate(-50%,-11px) scale(1)}100%{opacity:0;transform:translate(-50%,-40px) scale(.98)}}',
            '@keyframes gmCritPop{0%{opacity:0;transform:translate(-50%,5px) scale(.6) rotate(-3deg)}25%{opacity:1;transform:translate(-50%,-9px) scale(1.25) rotate(1.5deg)}45%{transform:translate(-50%,-15px) scale(1.05) rotate(0)}100%{opacity:0;transform:translate(-50%,-48px) scale(1)}}',
            '@keyframes gmBannerIn{0%{opacity:0;transform:translate(-50%,-8px)}18%{opacity:1;transform:translate(-50%,0)}80%{opacity:1}100%{opacity:0;transform:translate(-50%,-6px)}}',
            '@keyframes gmShine{0%{background-position:0% 50%}100%{background-position:200% 50%}}',
            '.gm-float{position:fixed!important;z-index:100001;pointer-events:none;font-family:-apple-system,system-ui,sans-serif!important;',
            'font-weight:800!important;letter-spacing:.3px;white-space:nowrap;margin:0!important;padding:0!important;',
            'animation:gmFloatUp 1.1s ease-out forwards;',
            'text-shadow:0 1px 2px rgba(0,0,0,.85),1px 0 0 rgba(0,0,0,.55),-1px 0 0 rgba(0,0,0,.55),0 -1px 0 rgba(0,0,0,.55),0 0 8px currentColor}',
            '.gm-float-crit{animation:gmCritPop 1.3s ease-out forwards}',
            '.gm-banner{position:fixed!important;left:50%!important;top:76px!important;z-index:100002;pointer-events:none;',
            'display:flex!important;align-items:center!important;justify-content:center!important;gap:6px;',
            'height:32px!important;max-height:32px!important;width:auto!important;max-width:72vw!important;',
            'padding:0 16px!important;margin:0!important;box-sizing:border-box!important;border-radius:999px!important;',
            'font-family:-apple-system,system-ui,sans-serif!important;font-size:13px!important;line-height:32px!important;',
            'background:linear-gradient(90deg,rgba(70,40,160,.78),rgba(18,50,140,.78) 55%,rgba(140,40,120,.72))!important;backdrop-filter:blur(14px) saturate(1.8);-webkit-backdrop-filter:blur(14px) saturate(1.8);',
            'border:1.5px solid rgba(255,220,110,.9)!important;box-shadow:0 4px 16px rgba(0,0,0,.5),0 0 20px rgba(255,200,60,.55),inset 0 1px 0 rgba(255,255,255,.45)!important;',
            'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;animation:gmBannerIn 1.6s ease-out forwards}',
            '.gm-banner .gm-banner-name{font-size:13px!important;font-weight:800!important;letter-spacing:1px;line-height:32px!important;',
            'background:linear-gradient(90deg,#fff3b0,#f2d38a,#ff9f0a,#fff3b0);background-size:200% 100%;',
            '-webkit-background-clip:text;background-clip:text;color:transparent;animation:gmShine 1.6s linear infinite}',
            '[class*="Battle"] img,[class*="battle"] img{filter:saturate(1.35) contrast(1.08) drop-shadow(0 0 5px rgba(140,170,255,.5))}',
            '@keyframes gmShake{0%,100%{transform:translate(0,0)}30%{transform:translate(-2.5px,0)}65%{transform:translate(2px,0)}}',
            '.gm-shake{animation:gmShake .18s ease-in-out!important}',
            '@keyframes gmShakeSm{0%,100%{transform:translate(0,0)}40%{transform:translate(-1px,0)}75%{transform:translate(0.5px,0)}}',
            '.gm-shake-sm{animation:gmShakeSm .16s ease-in-out!important}',
            '.gm-hit-flash{filter:brightness(1.7) sepia(.7) hue-rotate(-45deg) saturate(3)!important;transition:filter .18s}',
            '.gm-heal-glow{filter:brightness(1.35) drop-shadow(0 0 9px rgba(80,255,150,.95))!important;transition:filter .25s}',
            '.gm-cast-glow{filter:brightness(1.3) drop-shadow(0 0 11px rgba(255,214,10,.95))!important;transition:filter .2s}',
            '.gm-dead{transform:rotate(-2deg) translateY(2px)!important;opacity:.55!important;filter:grayscale(.85)!important;transition:transform .4s ease-out,opacity .4s,filter .4s}',
            '.gm-hp-ghost{position:absolute!important;left:0;top:0;height:4px;background:rgba(255,255,255,.92);z-index:5;pointer-events:none;box-shadow:0 0 6px rgba(255,255,255,.8)}',
            '#gm-beauty-canvas{position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483000;pointer-events:none}'
        ].join('');
        (document.head || document.documentElement).appendChild(st);
    }
    function gmBeautyLayer() {
        if (!gmBeauty.layer || !document.body.contains(gmBeauty.layer)) {
            gmBeauty.layer = document.createElement('div');
            gmBeauty.layer.id = 'gm-beauty-layer';
            document.body.appendChild(gmBeauty.layer);
        }
        return gmBeauty.layer;
    }
    function gmEnsureCanvas() {
        if (!gmBeauty.canvas) {
            gmBeauty.canvas = document.createElement('canvas');
            gmBeauty.canvas.id = 'gm-beauty-canvas';
            document.body.appendChild(gmBeauty.canvas);
            gmBeauty.ctx = gmBeauty.canvas.getContext('2d');
        }
        var c = gmBeauty.canvas;
        if (document.body && c.parentNode !== document.body) document.body.appendChild(c);
        if (c.width !== window.innerWidth || c.height !== window.innerHeight) { c.width = window.innerWidth; c.height = window.innerHeight; }
        return c;
    }
    function gmFxLoop() {
        if (gmBeauty.raf) return;
        var tick = function () {
            var ctx = gmBeauty.ctx, c = gmBeauty.canvas;
            if (!ctx || !c) { gmBeauty.raf = 0; return; }
            ctx.clearRect(0, 0, c.width, c.height);
            var now = Date.now();
            // 连线弹道（Hit-Tracker 式）：光点沿线飞，拖尾渐隐，线宽随伤害
            gmBeauty.lines = gmBeauty.lines.filter(function (L) { return now - L.t0 < L.dur + 300; });
            gmBeauty.lines.forEach(function (L) {
                var p = Math.min((now - L.t0) / L.dur, 1);
                var hx = L.x1 + (L.x2 - L.x1) * p, hy = L.y1 + (L.y2 - L.y1) * p;
                var tail = Math.max(p - (L.proj === 'centaur' ? 0.32 : 0.85), 0); // 箭矢短拖尾
                var tx = L.x1 + (L.x2 - L.x1) * tail, ty = L.y1 + (L.y2 - L.y1) * tail;
                ctx.globalAlpha = p >= 1 ? Math.max(1 - (now - L.t0 - L.dur) / 300, 0) : 1;
                ctx.lineCap = 'round';
                ctx.shadowColor = L.color; ctx.shadowBlur = 6;
                // 外层粗辉光线
                ctx.strokeStyle = L.color; ctx.lineWidth = L.w;
                ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
                // 内层白芯
                ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(0.8, L.w * 0.4);
                ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
                // 弹道头：按模型类型（箭矢/火球/粉尘/孢子/默认光点），与细弧线合一
                if (p < 1 && L.proj === 'centaur') { // 箭矢：细长光痕沿飞行方向
                    var ang = Math.atan2(L.y2 - L.y1, L.x2 - L.x1);
                    ctx.strokeStyle = '#fff6dd'; ctx.lineWidth = 1.6; ctx.shadowColor = '#f2d38a'; ctx.shadowBlur = 5;
                    ctx.beginPath();
                    ctx.moveTo(hx - Math.cos(ang) * 13, hy - Math.sin(ang) * 13);
                    ctx.lineTo(hx + Math.cos(ang) * 3, hy + Math.sin(ang) * 3); ctx.stroke();
                    ctx.fillStyle = '#f2d38a'; ctx.beginPath(); ctx.arc(hx, hy, 1.6, 0, Math.PI * 2); ctx.fill();
                } else if (p < 1 && L.proj === 'mage') { // 火球：橙色光球+火星拖尾
                    ctx.fillStyle = '#ffb347'; ctx.shadowColor = '#ff7a1a'; ctx.shadowBlur = 10;
                    ctx.beginPath(); ctx.arc(hx, hy, 3.6, 0, Math.PI * 2); ctx.fill();
                    ctx.fillStyle = '#fff3d6'; ctx.shadowBlur = 6;
                    ctx.beginPath(); ctx.arc(hx, hy, 1.7, 0, Math.PI * 2); ctx.fill();
                    if (gmBeauty.parts.length < 110 && Math.random() < 0.75)
                        gmBeauty.parts.push({ x: hx, y: hy, vx: (Math.random() - 0.5) * 0.7,
                            vy: (Math.random() - 0.5) * 0.7 + 0.25, life: 0.55,
                            r: 0.6 + Math.random() * 0.9, color: Math.random() < 0.5 ? '#ff9a3d' : '#ffd27a' });
                } else if (p < 1 && (L.proj === 'fairy' || L.proj === 'mushroom')) { // 粉尘/孢子光点
                    var pc = L.proj === 'fairy' ? '#b8f4dc' : '#d8f7c0';
                    ctx.fillStyle = pc; ctx.shadowColor = pc; ctx.shadowBlur = 7;
                    ctx.beginPath(); ctx.arc(hx, hy, L.proj === 'fairy' ? 2.2 : 2.7, 0, Math.PI * 2); ctx.fill();
                    if (gmBeauty.parts.length < 110 && Math.random() < 0.55)
                        gmBeauty.parts.push({ x: hx, y: hy, vx: (Math.random() - 0.5) * 0.5,
                            vy: -0.25 - Math.random() * 0.4, life: 0.6,
                            r: 0.5 + Math.random() * 0.8, color: pc });
                } else { // 默认光点头
                    ctx.fillStyle = '#ffffff'; ctx.shadowColor = L.color; ctx.shadowBlur = 7;
                    ctx.beginPath(); ctx.arc(hx, hy, L.w * 0.7 + 1.1, 0, Math.PI * 2); ctx.fill();
                }
                // 命中端爆闪环
                if (p >= 1) {
                    var rp = Math.min((now - L.t0 - L.dur) / 300, 1);
                    ctx.globalAlpha = (1 - rp) * 0.95;
                    ctx.strokeStyle = L.color; ctx.lineWidth = 1.4;
                    ctx.beginPath(); ctx.arc(L.x2, L.y2, 4 + rp * 15, 0, Math.PI * 2); ctx.stroke();
                }
            });
            gmBeauty.parts = gmBeauty.parts.filter(function (pt) { return pt.life > 0; });
            gmBeauty.parts.forEach(function (pt) {
                pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.06; pt.life -= 0.022;
                ctx.globalAlpha = Math.max(pt.life, 0);
                ctx.fillStyle = pt.color;
                ctx.shadowColor = pt.color; ctx.shadowBlur = 3;
                ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
            });
            ctx.globalAlpha = 1; ctx.shadowBlur = 0;
            gmBeauty.raf = (gmBeauty.parts.length || gmBeauty.lines.length) ? requestAnimationFrame(tick) : 0;
            if (!gmBeauty.raf) ctx.clearRect(0, 0, c.width, c.height);
        };
        gmBeauty.raf = requestAnimationFrame(tick);
    }
    function gmLine(src, tgt, color, amt, kind) {
        // 攻击者 -> 目标连线弹道；线宽随伤害（Hit-Tracker 机制）
        try {
            if (!src || !tgt) return null;
            gmEnsureCanvas();
            // 去重：同一对单位同色 350ms 内只画一条（多触发源防双线）
            var nowMs = Date.now();
            for (var di = gmBeauty.lines.length - 1; di >= 0; di--) {
                var dl = gmBeauty.lines[di];
                if (nowMs - dl.t0 < 350 && dl.color === color &&
                    Math.abs(dl.x2 - tgt.x) < 4 && Math.abs(dl.y2 - tgt.y) < 4 &&
                    Math.abs(dl.x1 - src.x) < 4) return dl;
            }
            var w = 1.5 + Math.min(1.5, Math.log10(Math.max(amt || 1, 1)) * 0.5); // 细优雅弧线1.5-3px
            // 自我治疗：从头顶上方落回自身，也能看到绿线
            var sx = src.x, sy = (src.el === tgt.el) ? src.y - 64 : src.y, proj = null;
            if (kind !== 'heal' && src.el && tgt.el && src.el !== tgt.el) {
                // 弹道从武器点出发（弓/火球手/拳/翅膀），与细弧线合一；模型做专属攻击动作
                var wp = gmWeaponPoint(src.el, tgt.x >= src.x ? 1 : -1);
                if (wp) { sx = wp.x; sy = wp.y; proj = wp.key; }
                gmModelAttack(src.el, tgt.el);
            }
            var L = { x1: sx, y1: sy, x2: tgt.x, y2: tgt.y, t0: Date.now(), dur: 430, color: color, w: w, proj: proj };
            gmBeauty.lines.push(L);
            if (gmBeauty.lines.length > 8) gmBeauty.lines.splice(0, gmBeauty.lines.length - 8);
            gmFxLoop();
            return L;
        } catch (e) { return null; }
    }
    function gmBurst(x, y, color, n) {
        try {
            gmEnsureCanvas();
            if (gmBeauty.parts.length > 90) gmBeauty.parts.splice(0, gmBeauty.parts.length - 90);
            for (var i = 0; i < Math.min(n || 10, 14); i++) {
                var a = Math.random() * Math.PI * 2, v = 0.5 + Math.random() * 1.7;
                gmBeauty.parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.4,
                    life: 1, r: 0.7 + Math.random() * 1.1, color: color });
            }
            gmFxLoop();
        } catch (e) {}
    }
    /* 官方图片：游戏立绘是 SVG 精灵图，<svg><use href="精灵URL#id"/></svg>，
       不是 <img>。精灵 URL 模式（2026-12-19 官网实测 200）：
         怪物 https://www.milkywayidle.com/static/media/combat_monsters_sprite.<hash>.svg#<怪物id>
         角色 https://www.milkywayidle.com/static/media/avatars_sprite.<hash>.svg#<头像id>
       怪物 id = hrid 末段，如 /monsters/centaur_archer -> #centaur_archer；
       头像 id 如 blue_person_1。hash 随版本变，所以优先从页面现有 <use>
       的 href 反推精灵基址，拼任意官方立绘；页面上没有时才用已知基址兜底。 */
    var GM_SPRITE_FALLBACK = {
        monster: 'https://www.milkywayidle.com/static/media/combat_monsters_sprite.ddb69185.svg',
        avatar: 'https://www.milkywayidle.com/static/media/avatars_sprite.2845b9ce.svg',
        ability: 'https://www.milkywayidle.com/static/media/abilities_sprite.fdd1b4de.svg'
    };
    var gmSpriteBaseCache = {};
    function gmOfficialSpriteBase(kind) {
        try {
            if (gmSpriteBaseCache[kind]) return gmSpriteBaseCache[kind];
            var file = kind === 'avatar' ? 'avatars_sprite' : (kind === 'ability' ? 'abilities_sprite' : 'combat_monsters_sprite');
            var uses = document.querySelectorAll('use');
            for (var i = 0; i < uses.length; i++) {
                var href = uses[i].getAttribute('href') || uses[i].getAttribute('xlink:href') || '';
                if (href.indexOf(file) >= 0) {
                    var base = href.split('#')[0];
                    if (base) { gmSpriteBaseCache[kind] = base; return base; }
                }
            }
        } catch (e) {}
        return GM_SPRITE_FALLBACK[kind] || GM_SPRITE_FALLBACK.monster;
    }
    function gmOfficialIcon(kind, id, size) {
        // 官方立绘 HTML：kind=monster/avatar/ability，id=hrid 末段
        var clean = String(id || '').split('/').pop().replace(/[^a-z0-9_]/gi, '');
        var px = size || 44;
        return '<svg width="' + px + '" height="' + px + '" viewBox="0 0 100 100" ' +
            'style="display:inline-block;vertical-align:middle" aria-hidden="true">' +
            '<use href="' + gmOfficialSpriteBase(kind) + '#' + clean + '"></use></svg>';
    }
    function gmOfficialStrip() {
        // 详情页官方立绘条：证明立绘走官方精灵图（半人马弓手/丛林精灵/北极熊/角色）
        return '<div style="display:flex;gap:10px;align-items:flex-end;margin:8px 0 2px">' +
            gmOfficialIcon('avatar', 'blue_person_1', 46) +
            gmOfficialIcon('monster', 'centaur_archer', 52) +
            gmOfficialIcon('monster', 'jungle_sprite', 44) +
            gmOfficialIcon('monster', 'polar_bear', 50) +
            '<span class="gm-sub">立绘：游戏官方精灵图</span></div>';
    }
    /* 战斗单位定位（第十六批：官网真实 DOM 优先，启发式兜底）：
       官网游客实测结构（2026-12-19，哈希后缀会变，前缀匹配）：
         卡片 div[class*="CombatUnit_combatUnit"]（死亡加 CombatUnit_dead）
         名字 div[class*="CombatUnit_name"]；血条 HitpointsBar_hitpointsBar
         内 ProgressBar_text 文本「当前/上限」；蓝条 ManapointsBar_manapointsBar
         模型区 CombatUnit_model（怪物 svg[aria-label="/monsters/x"]>use 精灵#x；
         我方 Avatar 两个 svg aria-label avatar/outfit）
         状态区 CombatUnit_status（自动攻击/施法进度条）；
         外层 BattlePanel_battleArea > playersArea(左)/monstersArea(右)。
       血量减少 = 真挨打，差值就是伤害数字。 */
    function gmFindUnitsReal() {
        var units = [];
        try {
            var cards = document.querySelectorAll('[class*="CombatUnit_combatUnit"]');
            for (var i = 0; i < cards.length; i++) {
                var card = cards[i];
                if (card.closest && card.closest('#gm-beauty-layer,.gm-panel,#edible-float-window')) continue;
                var rect = card.getBoundingClientRect ? card.getBoundingClientRect() : null;
                if (!rect || rect.width < 30 || rect.height < 40) continue;
                // 血量：HitpointsBar 内的 ProgressBar_text「当前/上限」无空格
                var hp = null, maxHp = null;
                var hpBar = card.querySelector('[class*="HitpointsBar_hitpointsBar"]');
                var hpText = '';
                if (hpBar) {
                    var pt = hpBar.querySelector('[class*="ProgressBar_text"]');
                    hpText = (pt ? pt.textContent : hpBar.textContent) || '';
                }
                var m = hpText.match(/([\d,]+)\s*\/\s*([\d,]+)/);
                if (!m) continue;
                hp = parseInt(m[1].replace(/,/g, ''), 10);
                maxHp = parseInt(m[2].replace(/,/g, ''), 10);
                // 阵营：祖先 playersArea/monstersArea，取不到按左右半屏
                var side = null;
                if (card.closest) {
                    if (card.closest('[class*="BattlePanel_playersArea"]')) side = 'ally';
                    else if (card.closest('[class*="BattlePanel_monstersArea"]')) side = 'enemy';
                }
                if (!side) side = (rect.left + rect.width / 2) < window.innerWidth * 0.5 ? 'ally' : 'enemy';
                // 模型区图标：取最大的 svg/img，iconId 从 use href 或 aria-label 取
                var icon = null, iconId = '', bestArea = 0;
                var model = card.querySelector('[class*="CombatUnit_model"]') || card;
                var icons = model.querySelectorAll('svg, img');
                for (var j = 0; j < icons.length; j++) {
                    var ir0 = icons[j].getBoundingClientRect ? icons[j].getBoundingClientRect() : null;
                    if (!ir0) continue;
                    var area = ir0.width * ir0.height;
                    if (area > bestArea) { bestArea = area; icon = icons[j]; }
                }
                if (icon) {
                    try {
                        var use = icon.querySelector ? icon.querySelector('use') : null;
                        var href = use ? (use.getAttribute('href') || use.getAttribute('xlink:href') || '') : '';
                        if (href.indexOf('#') >= 0) iconId = href.split('#').pop();
                        if (!iconId) {
                            var al = icon.getAttribute && icon.getAttribute('aria-label');
                            if (al) iconId = String(al).split('/').pop();
                        }
                    } catch (e2) {}
                }
                // 名字：CombatUnit_name 纯文本，取不到用 iconId 汉化兜底
                var unitName = '';
                var nameEl = card.querySelector('[class*="CombatUnit_name"]');
                if (nameEl) unitName = (nameEl.textContent || '').trim();
                if (!unitName && iconId && iconId !== 'avatar' && iconId !== 'outfit') {
                    var enName = iconId.replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
                    unitName = gmCnName(iconId, side === 'ally' ? '我方' : '敌方');
                }
                if (!unitName) unitName = side === 'ally' ? '我方' : '敌方';
                // 状态区：自动攻击/施法进度条文本，施法中判定供技能播报推断施法者
                var statusText = '';
                var stEl = card.querySelector('[class*="CombatUnit_status"]');
                if (stEl) statusText = (stEl.textContent || '').trim();
                var isCasting = !!statusText && !/自动攻击|Auto Attack/i.test(statusText) && hp > 0;
                var ir = icon && icon.getBoundingClientRect ? icon.getBoundingClientRect() : null;
                units.push({
                    el: card, rect: rect, icon: icon, iconId: iconId, name: unitName,
                    side: side, hp: hp, maxHp: maxHp,
                    dead: /CombatUnit_dead/.test(card.className || '') || hp <= 0,
                    statusText: statusText, isCasting: isCasting, real: true,
                    x: ir && ir.width ? ir.left + ir.width / 2 : rect.left + rect.width / 2,
                    y: ir && ir.height ? ir.top + ir.height / 2 : rect.top + rect.height / 2
                });
            }
        } catch (e) {}
        return units;
    }
    function gmFindUnits() {
        var real = gmFindUnitsReal();
        if (real.length) return real;
        return gmFindUnitsHeuristic();
    }
    /* 启发式兜底（官网改版/选择器失效时）：卡片 = 含立绘(img 或 svg 精灵)
       + 血量 x/y 文本的祖先元素；左半屏我方、右半屏敌方。 */
    function gmFindUnitsHeuristic() {
        var units = [], seenPos = {};
        try {
            var icons = document.querySelectorAll('img, svg');
            for (var i = 0; i < icons.length; i++) {
                var icon = icons[i];
                if (icon.closest && icon.closest('#gm-beauty-layer,.gm-panel,#gm-beauty-canvas')) continue;
                var ir = icon.getBoundingClientRect ? icon.getBoundingClientRect() : null;
                if (!ir || ir.width < 28 || ir.height < 28) continue; // 跳过小图标
                var el = icon, card = null;
                for (var up = 0; up < 7 && el; up++) {
                    el = el.parentElement;
                    if (!el || !el.getBoundingClientRect) break;
                    var r = el.getBoundingClientRect();
                    if (r.width >= 70 && r.width <= 260 && r.height >= 120 && r.height <= 380 &&
                        /[\d,]+\s*\/\s*[\d,]+/.test(el.textContent || '')) { card = el; break; }
                }
                if (!card) continue;
                var rect = card.getBoundingClientRect();
                var posKey = Math.round(rect.left) + ':' + Math.round(rect.top);
                if (seenPos[posKey]) continue;
                seenPos[posKey] = 1;
                var m = (card.textContent || '').match(/([\d,]+)\s*\/\s*([\d,]+)/);
                if (!m) continue;
                var iconId = '';
                try {
                    var use = icon.querySelector ? icon.querySelector('use') : null;
                    var href = use ? (use.getAttribute('href') || use.getAttribute('xlink:href') || '') : '';
                    if (href.indexOf('#') >= 0) iconId = href.split('#').pop();
                } catch (e2) {}
                // 单位名字：卡片里第一个像名字的叶子文本（排除血量/行动条），
                // 取不到用立绘 id 汉化兜底，技能播报要说清是谁释放的
                var unitName = '';
                try {
                    var leaves = card.querySelectorAll('div,span');
                    for (var li = 0; li < leaves.length && !unitName; li++) {
                        if (leaves[li].children && leaves[li].children.length) continue;
                        var lt = (leaves[li].textContent || '').trim();
                        if (lt.length >= 1 && lt.length <= 24 && !/[\d/]/.test(lt) &&
                            !/自动攻击|逃跑|进度|等级|Lv\./.test(lt)) unitName = lt;
                    }
                } catch (e3) {}
                if (!unitName && iconId) {
                    var enName = iconId.replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
                    unitName = gmCnName(iconId, '敌方');
                }
                units.push({
                    el: card, rect: rect, icon: icon, iconId: iconId, name: unitName,
                    side: (rect.left + rect.width / 2) < window.innerWidth * 0.5 ? 'ally' : 'enemy',
                    hp: parseInt(m[1].replace(/,/g, ''), 10),
                    maxHp: parseInt(m[2].replace(/,/g, ''), 10),
                    x: ir.left + ir.width / 2,
                    y: ir.top + ir.height / 2
                });
            }
        } catch (e) {}
        return units;
    }
    function gmShakeUnit(unit, big) {
        try {
            if (!unit || !unit.el || !unit.el.classList) return;
            var cls = big ? 'gm-shake' : 'gm-shake-sm';
            unit.el.classList.remove('gm-shake'); unit.el.classList.remove('gm-shake-sm');
            void unit.el.offsetWidth;
            unit.el.classList.add(cls);
            setTimeout(function () { try { unit.el.classList.remove(cls); } catch (e) {} }, big ? 280 : 200);
        } catch (e) {}
    }
    function gmFlashUnit(unit, cls, ms) {
        try {
            if (!unit || !unit.el || !unit.el.classList) return;
            unit.el.classList.add(cls);
            setTimeout(function () { try { unit.el.classList.remove(cls); } catch (e) {} }, ms || 200);
        } catch (e) {}
    }
    function gmHpGhost(unit, prevHp) {
        // 血条延迟：白色延迟条从旧血量追赶到新血量（战斗美化机制）
        try {
            if (!unit || !unit.el || !unit.maxHp) return;
            var old = unit.el.querySelector('.gm-hp-ghost');
            if (old) old.remove();
            if (getComputedStyle(unit.el).position === 'static') unit.el.style.position = 'relative';
            var g = document.createElement('div');
            g.className = 'gm-hp-ghost';
            g.style.width = Math.min(prevHp / unit.maxHp * 100, 100) + '%';
            g.style.transition = 'width .65s ease-out .12s';
            unit.el.appendChild(g);
            requestAnimationFrame(function () {
                g.style.width = Math.max(unit.hp / unit.maxHp * 100, 0) + '%';
            });
            setTimeout(function () { try { g.remove(); } catch (e) {} }, 950);
        } catch (e) {}
    }
    function gmDeathFx(unit) {
        try {
            if (!unit || !unit.el) return;
            unit.el.classList.add('gm-dead');
            gmBurst(unit.x, unit.y, '#9aa7c7', 16);
            gmFloat('倒下', 'miss', unit.x, unit.y - 22);
        } catch (e) {}
    }
    function gmSrcFor(unit, kind) {
        var units = gmFindUnits();
        if (kind === 'heal') return units.filter(function (u) { return u.side === unit.side && u.el !== unit.el; })[0] || unit;
        return units.filter(function (u) { return u.side !== unit.side; })[0] || null;
    }
    function gmHitFx(unit, kind, amt, prevHp) {
        try {
            if (!unit) return;
            var big = kind === 'crit';
            var src = gmSrcFor(unit, kind);
            // 连线颜色：我方打敌方金/彩、敌方打我方红、治疗绿（Hit-Tracker 配色机制）
            var lineColor = kind === 'heal' ? '#8fe8c0' : (unit.side === 'ally' ? '#ff8fa3' : (big ? '#f2d38a' : '#9fd8ff'));
            if (src) gmLine(src, unit, lineColor, amt, kind); // HIT 连线：攻击者->目标
            var fx = function () {
                if (collOn.stage) return; // 动画模块负责飘字/闪红，HIT只画线防双飘
                gmFloat((kind === 'heal' ? '+' : '-') + amt.toLocaleString() + (big ? '!' : ''),
                    kind, unit.x + (Math.random() * 24 - 12), unit.y - 14);
                if (kind === 'heal') gmFlashUnit(unit, 'gm-heal-glow', 320);
                else { gmFlashUnit(unit, 'gm-hit-flash', big ? 260 : 180); gmShakeUnit(unit, big); }
                if (prevHp != null && kind !== 'heal') gmHpGhost(unit, prevHp);
            };
            if (src) setTimeout(fx, 430); else fx(); // 连线飞到才爆粒子+数字（HIT）
            gmBeauty.lastHitAt = Date.now(); gmBeauty.lastHitAmt = amt;
        } catch (e) {}
    }
    function gmCheckHp() {
        try {
            if ((!collOn.beauty && !collOn.hit) || (collOn.stage && !collOn.hit) || !gmBeauty.hpMap) return;
            var now = Date.now();
            if (now - gmBeauty.lastHpCheck < 120) return;
            gmBeauty.lastHpCheck = now;
            gmFindUnits().forEach(function (u) {
                var prev = gmBeauty.hpMap.get(u.el);
                gmBeauty.hpMap.set(u.el, u.hp);
                if (prev == null || prev === u.hp) return;
                if (u.hp > 0 && u.el.classList) u.el.classList.remove('gm-dead');
                if (u.hp < prev) {
                    gmFlushSkill(u.side === 'ally' ? 'enemy' : 'ally'); // 伤害落地才播报技能
                    var amt = prev - u.hp;
                    var crit = u.maxHp > 0 && amt >= u.maxHp * 0.15;
                    gmHitFx(u, crit ? 'crit' : 'dmg', amt, prev);
                    if (u.hp <= 0 && prev > 0) setTimeout(function () { gmDeathFx(u); }, 220);
                } else if (prev > 0 && u.hp > prev) {
                    gmFlushSkill(u.side); // 治疗落地才播报
                    gmHitFx(u, 'heal', u.hp - prev);
                }
            });
        } catch (e) {}
    }
    function gmFloat(text, kind, x, y) {
        try {
            if (!collOn.beauty && !collOn.stage && !collOn.hit) return;
            var now = Date.now();
            if (now - gmBeauty.lastFloat < 90) return; // 节流防刷屏
            gmBeauty.lastFloat = now;
            var colors = { dmg: '#ffd9d9', crit: '#f2d38a', heal: '#7dffb0', mana: '#9fd8ff', miss: '#c7cede' };
            var el = document.createElement('div');
            el.className = 'gm-float' + (kind === 'crit' ? ' gm-float-crit' : '');
            el.textContent = text;
            el.style.color = colors[kind] || colors.dmg;
            el.style.fontSize = kind === 'crit' ? '19px' : (kind === 'miss' ? '12px' : '14px');
            el.style.left = (x || window.innerWidth * (0.38 + Math.random() * 0.24)) + 'px';
            el.style.top = (y || window.innerHeight * (0.34 + Math.random() * 0.14)) + 'px';
            gmBeautyLayer().appendChild(el);
            gmBurst(parseFloat(el.style.left), parseFloat(el.style.top), colors[kind],
                kind === 'crit' ? 22 : (kind === 'miss' ? 4 : 11));
            setTimeout(function () { try { el.remove(); } catch (e) {} }, 1400);
        } catch (e) {}
    }
    function gmAbilityName(raw) {
        // hrid/英文名 -> 中文：先查官方 abilityDetailMap，再查食用工具汉化表 e2c
        try {
            var title = String(raw || '').replace(/^\/abilities\//, '').replace(/_/g, ' ')
                .replace(/\b\w/g, function (c) { return c.toUpperCase(); }).trim();
            var map = (typeof init_Client_Data !== 'undefined' && init_Client_Data.abilityDetailMap) || {};
            var d = map['/abilities/' + String(raw).replace(/^\/abilities\//, '')];
            if (d && d.name && /[\u4e00-\u9fff]/.test(d.name)) return d.name;
            if (d && d.name) return gmCnName(d.name, '技能');
            return gmCnName(title, '技能');
        } catch (e) { return '技能'; }
    }
    function gmBanner(name, sub) {
        // 纯提示播报（已开启之类），无施法者
        gmSkillBanner(null, name, true);
    }
    /* 技能时机：abilityHrid 消息在施法开始（扣蓝/施法条出现）就到，
       立刻播报+画线会比技能落地早。先排队，伤害真正落地
       （HP变化/官方splat/dmgCounter增长）时才出播报，线由命中通道画。 */
    var gmPendingSkills = [];
    var gmLastHit = { at: 0, side: '' }; // 最近一次命中的攻击方阵营
    function gmMarkHit(attackerSide) { gmLastHit = { at: Date.now(), side: attackerSide || '' }; }
    function gmQueueSkill(caster, abilityRaw) {
        try {
            if (!abilityRaw) return;
            var now = Date.now();
            gmPendingSkills = gmPendingSkills.filter(function (q) { return now - q.at < 8000; });
            var units = gmFindUnits(), name = '', side = '';
            if (caster && typeof caster === 'object') { name = caster.name || ''; side = caster.side || ''; }
            else if (typeof caster === 'string' && caster) {
                name = caster;
                var hit = units.filter(function (u) { return u.name === caster; })[0];
                if (hit) side = hit.side;
            }
            if (!side) { // 施法条辅助：正在施法的单位
                var casting = units.filter(function (u) { return u.isCasting; });
                if (casting.length) { side = casting[0].side; if (!name) name = casting[0].name || ''; }
            }
            // 美化/动画双通道扫同一条消息：同技能同阵营 1.2s 内只排一次
            for (var i = 0; i < gmPendingSkills.length; i++) {
                var q = gmPendingSkills[i];
                if (q.ability === abilityRaw && q.side === side && now - q.at < 1200) return;
            }
            // 消息若在命中之后才到（刚落地 350ms 内）：直接播报，不等下一击
            if (side && gmLastHit.side === side && now - gmLastHit.at < 350) {
                gmSkillBanner(name || caster, abilityRaw, false, true);
                return;
            }
            gmPendingSkills.push({ name: name, side: side, ability: abilityRaw, at: now });
            if (gmPendingSkills.length > 6) gmPendingSkills.splice(0, gmPendingSkills.length - 6);
        } catch (e) {}
    }
    function gmFlushSkill(attackerSide) {
        // 命中落地：弹出该阵营最早排队的技能播报（不自带弹道，线已由命中通道画）
        try {
            gmMarkHit(attackerSide);
            var now = Date.now();
            gmPendingSkills = gmPendingSkills.filter(function (q) { return now - q.at < 8000; });
            for (var i = 0; i < gmPendingSkills.length; i++) {
                var q = gmPendingSkills[i];
                if (!q.side || q.side === attackerSide) {
                    gmPendingSkills.splice(i, 1);
                    gmSkillBanner(q.name || null, q.ability, false, true);
                    return;
                }
            }
        } catch (e) {}
    }
    function gmSkillBanner(caster, abilityRaw, plain, noLine) {
        // 技能播报格式「✦ 施法者 · 技能名」；caster 为单位对象或名字字符串，
        // 推断不到施法者时用我方/敌方兜底，绝不只报技能名。
        try {
            if ((!collOn.beauty && !collOn.stage && !collOn.hit) || !abilityRaw) return;
            var ability = plain ? String(abilityRaw) : gmAbilityName(abilityRaw);
            var units2 = gmFindUnits();
            var casterUnit = null, casterName = '';
            if (caster && typeof caster === 'object') { casterUnit = caster; casterName = caster.name || ''; }
            else if (typeof caster === 'string' && caster) {
                casterName = caster;
                casterUnit = units2.filter(function (u) { return u.name === caster; })[0] || null;
            }
            if (!plain && !casterUnit) {
                // 先看状态区施法条：正在施法的单位就是施法者（带真名）
                casterUnit = units2.filter(function (u) { return u.isCasting; })[0] || null;
                if (casterUnit && !casterName) casterName = casterUnit.name || '';
            }
            if (!plain && !casterUnit) {
                // 兜底：默认我方第一个活着的单位施法（名字也带上）
                casterUnit = units2.filter(function (u) { return u.side === 'ally' && u.hp > 0; })[0] || null;
                if (casterUnit && !casterName) casterName = casterUnit.name || '我方';
                if (!casterName) casterName = '我方';
            }
            var label = plain ? ability : (gmCnKnown(casterName) + ' · ' + ability);
            var layer = gmBeautyLayer();
            var old = layer.querySelector('.gm-banner');
            if (old) old.remove(); // 只留一条，不叠加挡画面
            var el = document.createElement('div');
            el.className = 'gm-banner';
            el.style.height = '32px';
            el.innerHTML = '<span class="gm-banner-name">✦ ' + label.replace(/</g, '&lt;') + '</span>';
            layer.appendChild(el);
            if (!plain && casterUnit) {
                var foeSide = casterUnit.side === 'ally' ? 'enemy' : 'ally';
                var tgtU = units2.filter(function (u) { return u.side === foeSide && u.hp > 0; })[0];
                gmFlashUnit(casterUnit, 'gm-cast-glow', 420);
                gmBurst(casterUnit.x, casterUnit.y, '#f2d38a', 8); // 蓄力光晕
                if (tgtU && !noLine) { // 命中时刻播报不自带弹道，线由命中通道同步画
                    gmLine(casterUnit, tgtU, casterUnit.side === 'ally' ? '#f2d38a' : '#ff8fa3', 3000); // 技能弹道
                    setTimeout(function () { gmBurst(tgtU.x, tgtU.y, '#f2d38a', 16); gmFlashUnit(tgtU, 'gm-hit-flash', 220); }, 540);
                }
            } else if (!plain) {
                gmBurst(window.innerWidth / 2, 92, '#f2d38a', 8);
            }
            setTimeout(function () { try { el.remove(); } catch (e) {} }, 1700);
        } catch (e) {}
    }
    function gmCasterFromMsg(obj) {
        // 从战斗消息推断施法者：名字字段 / 与单位名匹配的字符串 / 阵营字段
        try {
            var units = gmFindUnits();
            var names = [];
            (function walk(o, d) {
                if (!o || typeof o !== 'object' || d > 4) return;
                ['characterName', 'casterName', 'sourceName', 'attackerName', 'name'].forEach(function (k) {
                    if (typeof o[k] === 'string' && o[k]) names.push(o[k]);
                });
                for (var k in o) { var v = o[k]; if (v && typeof v === 'object') walk(v, d + 1); }
            })(obj, 0);
            for (var i = 0; i < names.length; i++) {
                var hit = units.filter(function (u) { return u.name && u.name === names[i]; })[0];
                if (hit) return hit;
            }
            if (names.length) return names[0];
            // 状态区施法条辅助：谁的 CombatUnit_status 不是「自动攻击」谁在施法
            var casting = units.filter(function (u) { return u.isCasting; });
            if (casting.length === 1) return casting[0];
            var enemySide = obj.isEnemy || obj.fromEnemy || obj.casterIsEnemy;
            if (enemySide) return units.filter(function (u) { return u.side === 'enemy' && u.hp > 0; })[0] || '敌方';
            if (casting.length > 1) return casting.filter(function (u) { return u.side === 'ally'; })[0] || casting[0];
        } catch (e) {}
        return null; // gmSkillBanner 兜底我方带名字
    }
    function gmBeautyPreview() {
        gmBanner('战斗美化已开启');
        setTimeout(function () { var u = gmFindUnits().filter(function (x) { return x.side === 'ally'; })[0]; gmSkillBanner(u || '我方', '/abilities/fireball'); }, 1400);
        var units = gmFindUnits();
        var foe = units.filter(function (u) { return u.side === 'enemy'; })[0];
        var me = units.filter(function (u) { return u.side === 'ally'; })[0];
        setTimeout(function () { if (foe) gmHitFx(foe, 'dmg', 12480); else gmFloat('-12,480', 'dmg'); }, 250);
        setTimeout(function () { if (foe) gmHitFx(foe, 'crit', 38920); else gmFloat('暴击 -38,920', 'crit'); }, 650);
        setTimeout(function () { if (me) gmHitFx(me, 'heal', 6240); else gmFloat('+6,240', 'heal'); }, 1050);
    }
    function gmOfficialSplat(node) {
        // 官方飘字 div[class*="CombatUnit_splat"]（miss/critical/damage/heal 修饰类）：
        // 数字官方已飘，我们只补 HIT 连线/粒子/MISS 飘字，不双飘数字。
        try {
            var cls = String(node.className || '');
            if (!/CombatUnit_splat(?!s)/.test(cls)) return false;
            var card = node.closest ? node.closest('[class*="CombatUnit_combatUnit"]') : null;
            if (!card) return true;
            var unit = gmFindUnits().filter(function (u) { return u.el === card; })[0];
            if (!unit) return true;
            var kind = /critical/i.test(cls) ? 'crit' : (/heal/i.test(cls) ? 'heal' :
                (/miss/i.test(cls) ? 'miss' : 'dmg'));
            gmFlushSkill(kind === 'heal' ? unit.side : (unit.side === 'ally' ? 'enemy' : 'ally')); // splat=命中落地
            if (kind === 'miss') { gmFloat('未命中', 'miss', unit.x, unit.rect ? unit.rect.top - 12 : unit.y - 30); return true; }
            var src = gmSrcFor(unit, kind === 'heal' ? 'heal' : 'dmg');
            var color = kind === 'heal' ? '#8fe8c0' : (unit.side === 'ally' ? '#ff8fa3' :
                (kind === 'crit' ? '#f2d38a' : '#9fd8ff'));
            if (src) gmLine(src, unit, color, kind === 'crit' ? 3000 : 800, kind);
            setTimeout(function () {
                gmBurst(unit.x, unit.y, color, kind === 'crit' ? 22 : 11);
                if (kind !== 'heal') gmFlashUnit(unit, 'gm-hit-flash', kind === 'crit' ? 260 : 180);
            }, src ? 430 : 0);
            return true;
        } catch (e) { return false; }
    }
    function gmBeautyScanNode(node) {
        try {
            if (!node || node.nodeType !== 1) return;
            if (node.id === 'gm-beauty-layer' || (node.closest && node.closest('#gm-beauty-layer,.gm-panel'))) return;
            if (gmOfficialSplat(node)) return; // 官方飘字走专属处理
            var text = (node.textContent || '').trim();
            if (!text || text.length > 60) return;
            if (gmBeauty.seen) { if (gmBeauty.seen.has(node)) return; gmBeauty.seen.add(node); }
            var rect = null;
            try { rect = node.getBoundingClientRect(); } catch (e) {}
            var x = rect && rect.width ? rect.left + rect.width / 2 : undefined;
            var y = rect && rect.height ? rect.top : undefined;
            var num = text.match(/-?[\d,]{2,}/);
            var castM = text.match(/^(.{1,24}?)\s*(?:施放|释放|使用了|cast)\s*(.{1,24})$/i);
            if (castM) { gmQueueSkill(castM[1].trim(), castM[2].trim()); return; } // 施法开始只排队，命中才播报
            if (/闪避|miss|未命中/i.test(text)) { gmFloat('未命中', 'miss', x, y); return; }
            var stM = text.match(/中毒|眩晕|冰冻|燃烧|流血|沉默|虚弱|破甲|减速|定身|恐惧/);
            if (stM && text.length <= 30) { gmFloat(stM[0], 'miss', x, y); return; } // 控制/Debuff 状态飘字
            if (collOn.stage && !collOn.hit) return; // 动画开启时飘字让位（HIT常开时不挡）
            if (/暴击|crit/i.test(text) && num) gmFloat('暴击 ' + num[0] + '!', 'crit', x, y);
            else if (/治疗|回复|heal|\+[\d,]{2,}/i.test(text) && num) gmFloat('+' + num[0].replace(/^[+-]/, ''), 'heal', x, y);
            else if (/^-\d[\d,]*$/.test(text)) gmFloat(text, 'dmg', x, y);
        } catch (e) {}
    }
    function gmBeautyScanMsg(obj, depth) {
        // 战斗消息防御式扫描：找 abilityHrid / damage / heal 字段
        try {
            if (!obj || typeof obj !== 'object' || depth > 5) return;
            if (typeof obj.abilityHrid === 'string' && obj.abilityHrid.indexOf('/abilities/') === 0) {
                gmQueueSkill(gmCasterFromMsg(obj), obj.abilityHrid); // 施法开始只排队，命中落地才播报
            }
            ['damage', 'damageDealt', 'hitDamage'].forEach(function (k) {
                if (typeof obj[k] === 'number' && obj[k] > 0) {
                    var amt = Math.round(obj[k]);
                    if (Date.now() - gmBeauty.lastHitAt < 400 && amt === gmBeauty.lastHitAmt) return;
                    var foe = gmFindUnits().filter(function (u) { return u.side === 'enemy'; })[0];
                    if (foe) gmHitFx(foe, obj.isCrit || obj.critical ? 'crit' : 'dmg', amt);
                    else gmFloat('-' + amt.toLocaleString(), obj.isCrit || obj.critical ? 'crit' : 'dmg');
                }
            });
            ['heal', 'healing', 'healAmount'].forEach(function (k) {
                if (typeof obj[k] === 'number' && obj[k] > 0)
                    gmFloat('+' + Math.round(obj[k]).toLocaleString(), 'heal');
            });
            for (var k2 in obj) {
                var v = obj[k2];
                if (v && typeof v === 'object') gmBeautyScanMsg(v, depth + 1);
            }
        } catch (e) {}
    }
    // 诊断钩子：控制台/测试页可查单位定位与连线状态
    try { window.__gmDebug = { units: gmFindUnits, lines: function () { return gmBeauty.lines; },
        parts: function () { return gmBeauty.parts; }, skillBanner: gmSkillBanner, hitFx: gmHitFx,
        tracker: function () { return gmTracker; }, trackerMsg: gmTrackerMsg,
        queueSkill: gmQueueSkill, pendingSkills: function () { return gmPendingSkills.length; },
        modelAttack: gmModelAttack, weaponPoint: gmWeaponPoint }; } catch (e) {}

    /* ===== HIT 连线独立常开（默认开，不依赖美化/动画开关）=====
       血条任何变化 / 官方 splat / 战斗消息伤害，任一触发即画线；
       gmLine 内 350ms 去重防双线，宁可多画不可漏画。 */
    var gmHit = { obs: null, timer: 0, toastShown: false };
    function gmHitToast() {
        try {
            if (gmHit.toastShown || !collOn.hit) return;
            if (!gmFindUnits().length) return; // 还没进战斗，先不弹
            gmHit.toastShown = true;
            gmBeautyStyle();
            var el = document.createElement('div');
            el.id = 'gm-hit-toast';
            el.textContent = 'GM v' + GM_VERSION + ' 连线已开';
            el.style.cssText = 'position:fixed;right:10px;bottom:96px;z-index:100003;pointer-events:none;' +
                'background:rgba(16,22,48,.88);color:#8df0a8;border:1px solid rgba(125,196,255,.7);' +
                'border-radius:999px;padding:6px 12px;font-size:12.5px;font-weight:800;' +
                'font-family:-apple-system,system-ui,sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.5),0 0 12px rgba(125,196,255,.45)';
            document.body.appendChild(el);
            setTimeout(function () { try { el.remove(); } catch (e) {} }, 2600);
        } catch (e) {}
    }

    /* ===== HIT 连线引擎：移植自 MWI-Hit-Tracker v1.2.5（作者 Artintel，
       Greasy Fork 535181，MIT 许可证，保留署名）=====
       原版机制：hook MessageEvent.data 读 battle_updated，按单位下标
       追踪 cHP/cMP/dmgCounter，dmgCounter 增长=受击（含 miss），
       MP 减少=施法者；连线画在 fixed 全屏 SVG 抛物线 path 上，
       命中后 SVG circle 粒子爆发+冲击波+目标震动。
       GM 适配：颜色用蓝/金/红/绿，线宽加粗（手机可见），SVG 层
       z-index 拉满并每次画线时移到 body 末尾防被游戏盖住；
       容器选择器改前缀匹配防哈希后缀变化，定位失败时用
       gmFindUnits 按阵营下标兜底。 */
    var gmTracker = { mHP: [], mMP: [], mDmg: [], pHP: [], pMP: [], pDmg: [],
        lines: 0, msgs: 0, updates: 0 };
    function gmTrackerSvg() {
        var svg = document.getElementById('gm-hit-svg');
        if (!svg) {
            svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.id = 'gm-hit-svg';
            svg.setAttribute('style', 'position:fixed;top:0;left:0;width:100%;height:100%;' +
                'pointer-events:none;overflow:visible;z-index:2147483001');
        }
        svg.setAttribute('viewBox', '0 0 ' + window.innerWidth + ' ' + window.innerHeight);
        svg.setAttribute('preserveAspectRatio', 'none');
        if (document.body && svg.parentNode !== document.body) document.body.appendChild(svg);
        else if (document.body && document.body.lastChild !== svg) document.body.appendChild(svg);
        return svg;
    }
    function gmTrackerCenter(el) {
        var r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    var gmTrackerSeq = 0;
    function gmTrackerEffect(startEl, endEl, hpDiff, color) {
        // 视觉精致化：渐变连线（白芯→主题色）+ 双层辉光 + 光点拖尾飞向目标，
        // 命中爆闪环 + 重力粒子散开；配色搭游戏深蓝星空。
        try {
            if (!startEl || !endEl) return;
            if ((gmTracker.active || 0) >= 6) return;
            gmTracker.active = (gmTracker.active || 0) + 1;
            setTimeout(function () { gmTracker.active--; }, 950);
            var svg = gmTrackerSvg();
            var start = gmTrackerCenter(startEl), end = gmTrackerCenter(endEl);
            var projKey = null;
            if (hpDiff >= 0 && startEl !== endEl) { // 攻击（非治疗）：武器点出发+模型攻击动作
                var wp2 = gmWeaponPoint(startEl, end.x >= start.x ? 1 : -1);
                if (wp2) { start = { x: wp2.x, y: wp2.y }; projKey = wp2.key; }
                gmModelAttack(startEl, endEl);
            }
            var curveHeight = -Math.abs(start.x - end.x) / 2.5;
            var cx = (start.x + end.x) / 2, cy = Math.min(start.y, end.y) + curveHeight;
            var coeff = hpDiff > 0 ? hpDiff : -2 * hpDiff;
            var w = coeff >= 700 ? 3 : coeff >= 300 ? 2.4 : coeff >= 100 ? 2 : 1.6;
            var size = coeff >= 700 ? 3 : coeff >= 300 ? 2.2 : 1.5;
            var NS = 'http://www.w3.org/2000/svg';
            var gid = 'gm-grad-' + (++gmTrackerSeq);
            var defs = document.createElementNS(NS, 'defs');
            var grad = document.createElementNS(NS, 'linearGradient');
            grad.id = gid;
            grad.setAttribute('gradientUnits', 'userSpaceOnUse');
            grad.setAttribute('x1', start.x); grad.setAttribute('y1', start.y);
            grad.setAttribute('x2', end.x); grad.setAttribute('y2', end.y);
            [['0%', '#ffffff', '.95'], ['35%', color, '1'], ['100%', color, '.85']].forEach(function (st) {
                var stop = document.createElementNS(NS, 'stop');
                stop.setAttribute('offset', st[0]);
                stop.setAttribute('stop-color', st[1]);
                stop.setAttribute('stop-opacity', st[2]);
                grad.appendChild(stop);
            });
            defs.appendChild(grad);
            svg.appendChild(defs);
            var d = 'M ' + start.x + ' ' + start.y + ' Q ' + cx + ' ' + cy +
                ', ' + end.x + ' ' + end.y;
            // 外层辉光线
            var glow = document.createElementNS(NS, 'path');
            glow.setAttribute('d', d);
            glow.setAttribute('style', 'stroke:' + color + ';stroke-width:' + (w * 1.9) +
                'px;fill:none;stroke-linecap:round;opacity:.16;filter:blur(1.5px)');
            svg.appendChild(glow);
            // 渐变主线
            var path = document.createElementNS(NS, 'path');
            path.setAttribute('d', d);
            path.setAttribute('style', 'stroke:url(#' + gid + ');stroke-width:' + w +
                'px;fill:none;stroke-linecap:round;opacity:.92;filter:drop-shadow(0 0 2.5px ' + color + ')');
            svg.appendChild(path);
            gmTracker.lines++;
            var len = 0;
            try { len = path.getTotalLength(); } catch (e) {}
            [glow, path].forEach(function (el) {
                if (!len) return;
                el.style.strokeDasharray = len;
                el.style.strokeDashoffset = len;
                requestAnimationFrame(function () {
                    el.style.transition = 'stroke-dashoffset .16s ease-out';
                    el.style.strokeDashoffset = '0';
                });
            });
            // 光点 + 拖尾：沿抛物线飞向目标
            var head = document.createElementNS(NS, 'circle');
            head.setAttribute('r', projKey === 'mage' ? 3.4 : (projKey === 'centaur' ? 1.6 : 2.1));
            head.setAttribute('style', 'fill:' + (projKey === 'mage' ? '#ffb347' :
                (projKey === 'centaur' ? '#f2d38a' : '#ffffff')) +
                ';filter:drop-shadow(0 0 3px ' + color + ')');
            svg.appendChild(head);
            var trails = [];
            for (var ti = 0; ti < 3; ti++) {
                var tc = document.createElementNS(NS, 'circle');
                tc.setAttribute('r', 1.5 * (1 - ti / 5));
                tc.setAttribute('style', 'fill:' + color + ';opacity:' + (0.4 - ti * 0.11));
                svg.appendChild(tc);
                trails.push(tc);
            }
            var t0 = Date.now(), flyMs = 210;
            (function fly() {
                var p = Math.min((Date.now() - t0) / flyMs, 1);
                try {
                    var pt = len ? path.getPointAtLength(len * p) : end;
                    head.setAttribute('cx', pt.x); head.setAttribute('cy', pt.y);
                    trails.forEach(function (tc, i) {
                        var tp = Math.max(p - (i + 1) * 0.045, 0);
                        var q = len ? path.getPointAtLength(len * tp) : start;
                        tc.setAttribute('cx', q.x); tc.setAttribute('cy', q.y);
                    });
                } catch (e) {}
                if (p < 1) requestAnimationFrame(fly);
                else { head.remove(); trails.forEach(function (tc) { tc.remove(); }); }
            })();
            // 命中：爆闪环 + 重力粒子 + 震动
            setTimeout(function () {
                try {
                    var ring = document.createElementNS(NS, 'circle');
                    ring.setAttribute('cx', end.x); ring.setAttribute('cy', end.y);
                    ring.setAttribute('r', 3);
                    ring.setAttribute('style', 'fill:none;stroke:' + color + ';stroke-width:1.3;opacity:.85');
                    svg.appendChild(ring);
                    if (ring.animate) ring.animate(
                        [{ r: 3, opacity: .85 }, { r: 17, opacity: 0 }],
                        { duration: 420, easing: 'ease-out' }).onfinish = function () { ring.remove(); };
                    else setTimeout(function () { ring.remove(); }, 420);
                    // 精致星尘：少量小粒子散开
                    var parts = [], n = Math.min(8 + size * 2, 14);
                    for (var i = 0; i < n; i++) {
                        var el = document.createElementNS(NS, 'circle');
                        var r = 0.7 + Math.random() * 1.1;
                        el.setAttribute('r', r);
                        el.setAttribute('style', 'fill:' + (Math.random() < 0.3 ? '#ffffff' : color) +
                            ';opacity:.9');
                        svg.appendChild(el);
                        var ang = Math.random() * Math.PI * 2;
                        var spd = 0.35 + Math.random() * 0.9;
                        parts.push({ el: el, x: end.x, y: end.y,
                            vx: Math.cos(ang) * spd * 2.2, vy: Math.sin(ang) * spd * 2.2 - 1.6,
                            life: 1 });
                    }
                    (function step() {
                        var alive = false;
                        parts.forEach(function (pt) {
                            if (pt.life <= 0) return;
                            alive = true;
                            pt.vy += 0.16; // 重力
                            pt.vx *= 0.985;
                            pt.x += pt.vx; pt.y += pt.vy; pt.life -= 0.02;
                            pt.el.setAttribute('cx', pt.x);
                            pt.el.setAttribute('cy', pt.y);
                            pt.el.setAttribute('opacity', Math.max(pt.life, 0));
                            if (pt.life <= 0) pt.el.remove();
                        });
                        if (alive) requestAnimationFrame(step);
                    })();
                    var icon = endEl.querySelector('[class*="CombatUnit_monsterIcon"],[class*="FullAvatar_fullAvatar"],svg,img') || endEl;
                    if (icon.animate) {
                        var sh = Math.min(2.5, 1 + size * 0.5);
                        icon.animate([
                            { transform: 'translate(0,0)' },
                            { transform: 'translate(-' + sh + 'px,' + sh / 2 + 'px)' },
                            { transform: 'translate(' + sh + 'px,-' + sh / 2 + 'px)' },
                            { transform: 'translate(0,0)' }
                        ], { duration: 150, iterations: 1 });
                    }
                    /* 不再叠 Canvas 粒子，避免杂乱 */
                } catch (e) {}
            }, 190);
            setTimeout(function () {
                [glow, path].forEach(function (el) {
                    try {
                        el.style.transition = 'opacity .35s linear';
                        el.style.opacity = '0';
                    } catch (e) {}
                });
                setTimeout(function () {
                    try { glow.remove(); path.remove(); defs.remove(); } catch (e) {}
                }, 380);
            }, 520);
           
        } catch (e) {}
    }
    function gmTrackerUnitEl(side, idx) {
        try {
            var area = document.querySelector(side === 'ally' ?
                '[class*="BattlePanel_playersArea"]' : '[class*="BattlePanel_monstersArea"]');
            if (area && area.children[0] && area.children[0].children[idx])
                return area.children[0].children[idx];
        } catch (e) {}
        var units = gmFindUnits().filter(function (u) { return u.side === side; });
        return units[idx] ? units[idx].el : null;
    }
    function gmTrackerLine(from, to, hpDiff, reversed) {
        // 原版 createLine 的下标语义，颜色换 GM 配色
        try {
            if (!collOn.hit) return;
            var fromEl, toEl, color;
            if (hpDiff < 0) { // 治疗
                color = '#8fe8c0';
                fromEl = gmTrackerUnitEl(reversed ? 'enemy' : 'ally', from);
                toEl = gmTrackerUnitEl(reversed ? 'enemy' : 'ally', to);
            } else if (reversed) { // 敌方打我方
                color = '#ff8fa3';
                fromEl = gmTrackerUnitEl('enemy', to);
                toEl = gmTrackerUnitEl('ally', from);
            } else { // 我方打敌方
                color = hpDiff >= 700 ? '#f2d38a' : '#9fd8ff';
                fromEl = gmTrackerUnitEl('ally', from);
                toEl = gmTrackerUnitEl('enemy', to);
            }
            if (fromEl && toEl) gmTrackerEffect(fromEl, toEl, hpDiff, color);
        } catch (e) {}
    }
    function gmTrackerMsg(obj) {
        // 原版 handleMessage 的战斗追踪逻辑（MIT，Artintel）
        try {
            if (!obj || typeof obj !== 'object') return;
            if (obj.type === 'new_battle' && obj.monsters && obj.players) {
                gmTracker.mHP = obj.monsters.map(function (m) { return m.currentHitpoints; });
                gmTracker.mMP = obj.monsters.map(function (m) { return m.currentManapoints; });
                gmTracker.mDmg = obj.monsters.map(function (m) { return m.damageSplatCounter; });
                gmTracker.pHP = obj.players.map(function (m) { return m.currentHitpoints; });
                gmTracker.pMP = obj.players.map(function (m) { return m.currentManapoints; });
                gmTracker.pDmg = obj.players.map(function (m) { return m.damageSplatCounter; });
                gmTracker.msgs++;
               
            } else if (obj.type === 'battle_updated' && gmTracker.mHP.length) {
                gmTracker.updates++;
                var mMap = obj.mMap || {}, pMap = obj.pMap || {};
                var mIdx = Object.keys(mMap), pIdx = Object.keys(pMap);
                var castMonster = -1, castPlayer = -1;
                mIdx.forEach(function (i) {
                    if (mMap[i].cMP < gmTracker.mMP[i]) castMonster = i;
                    gmTracker.mMP[i] = mMap[i].cMP;
                });
                pIdx.forEach(function (i) {
                    if (pMap[i].cMP < gmTracker.pMP[i]) castPlayer = i;
                    gmTracker.pMP[i] = pMap[i].cMP;
                });
                var hurtMonster = false, hurtPlayer = false;
                var mSteal = { from: null, hpDiff: null }, pSteal = { from: null, hpDiff: null };
                gmTracker.mHP.forEach(function (mHP, mIndex) {
                    var monster = mMap[mIndex];
                    if (!monster) return;
                    var hpDiff = mHP - monster.cHP;
                    if (hpDiff > 0) hurtMonster = true;
                    var dmgSplat = gmTracker.mDmg[mIndex] < monster.dmgCounter;
                    gmTracker.mHP[mIndex] = monster.cHP;
                    gmTracker.mDmg[mIndex] = monster.dmgCounter;
                    if (dmgSplat && hpDiff >= 0) gmFlushSkill('ally'); // dmgCounter增长=命中落地
                    if (hpDiff < 0) gmFlushSkill('enemy'); // 敌方治疗落地
                    if (dmgSplat && hpDiff >= 0 && pIdx.length > 0) {
                        if (pIdx.length > 1 && castPlayer > -1) gmTrackerLine(castPlayer, mIndex, hpDiff);
                        else gmTrackerLine(pIdx[0], mIndex, hpDiff); // 普攻不耗蓝时兜底第一人，宁可画不可漏
                    }
                    if (hpDiff < 0) {
                        if (castMonster > -1) gmTrackerLine(mIndex, castMonster, hpDiff, true);
                        else { mSteal.from = mIndex; mSteal.hpDiff = hpDiff; }
                    }
                });
                gmTracker.pHP.forEach(function (pHP, pIndex) {
                    var player = pMap[pIndex];
                    if (!player) return;
                    var hpDiff = pHP - player.cHP;
                    if (hpDiff > 0) hurtPlayer = true;
                    var dmgSplat = gmTracker.pDmg[pIndex] < player.dmgCounter;
                    gmTracker.pHP[pIndex] = player.cHP;
                    gmTracker.pDmg[pIndex] = player.dmgCounter;
                    if (dmgSplat && hpDiff >= 0) gmFlushSkill('enemy'); // dmgCounter增长=命中落地
                    if (hpDiff < 0) gmFlushSkill('ally'); // 我方治疗落地
                    if (dmgSplat && hpDiff >= 0 && mIdx.length > 0) {
                        if (mIdx.length > 1 && castMonster > -1) gmTrackerLine(pIndex, castMonster, hpDiff, true);
                        else gmTrackerLine(pIndex, mIdx[0], hpDiff, true); // 多怪普攻兜底第一只怪
                    }
                    if (hpDiff < 0) {
                        if (castPlayer > -1) gmTrackerLine(castPlayer, pIndex, hpDiff);
                        else { pSteal.from = pIndex; pSteal.hpDiff = hpDiff; }
                    }
                });
                if (hurtMonster && pSteal.from !== null) gmTrackerLine(pSteal.from, pSteal.from, pSteal.hpDiff);
                if (hurtPlayer && mSteal.from !== null) gmTrackerLine(mSteal.from, mSteal.from, mSteal.hpDiff, true);
            }
        } catch (e) {}
    }

    /* ===== 官方模型呈现：官方 SVG 套图放大 + 光晕舞台（无自制图片） ===== */
    var gmModel = { obs: null, timer: 0 };
    // 全怪物模型匹配表：[key, 中文名正则, 图标id正则]，顺序=优先级（具体在前，通用在后）
    var GM_MODEL_MATCH = [
        ['moon_butterfly', /月神之蝶|月神蝶|月蝶/, /moon.*(butterfly|moth)|luna.*butterfly|butterfly.*boss/],
        ['demon_lord', /恶魔领主|魔王|恶魔君主/, /demon_lord|demonlord|archdemon|demon_king/],
        ['centaur', /半人马/, /centaur/],
        ['treant', /树人/, /treant/],
        ['mushroom', /蘑菇/, /mushroom/],
        ['fly', /苍蝇/, /\bfly\b|\/fly$/],
        ['jerry', /杰瑞|老鼠/, /jerry|mouse|rat/],
        ['skunk', /臭鼬/, /skunk/],
        ['porcupine', /豪猪/, /porcupine/],
        ['slime', /史莱姆/, /slime/],
        ['frog', /青蛙/, /frog/],
        ['snake', /蛇/, /snake|serpent/],
        ['swamp_bug', /沼泽虫|沼泽怪/, /swamp.*(bug|insect)|沼泽/],
        ['crocodile', /鳄鱼|鳄/, /crocodile|alligator|gator/],
        ['shoebill', /鲸头鹳/, /shoebill/],
        ['snail', /蜗牛/, /snail/],
        ['crab', /螃蟹|蟹/, /crab/],
        ['seahorse', /水马|海马/, /seahorse/],
        ['dolphin', /海豚/, /dolphin/],
        ['turtle', /海龟|乌龟|龟/, /turtle/],
        ['betta', /斗鱼/, /betta|fighting_fish/],
        ['goblin_chief', /哥布林酋长|酋长/, /goblin.*(chief|king|boss)|chief/],
        ['goblin_spear', /刺刺/, /goblin.*spear|spear.*goblin|stabby/],
        ['goblin_dagger', /砍砍/, /goblin.*(dagger|knife|blade)|slashy/],
        ['goblin_mace', /锤锤/, /goblin.*(mace|hammer|club)|smashy/],
        ['goblin_archer', /射射/, /goblin.*(archer|bow)|shooty/],
        ['goblin_mage', /法法/, /goblin.*(mage|shaman|wizard)|casty/],
        ['eye_single', /独眼/, /cyclops|single_eye|one_eye|eye_single/],
        ['eye_double', /叠眼|双眼/, /double_eye|two_eye|eye_double/],
        ['eye_multi', /复眼/, /multi_eye|compound_eye|eye_multi/],
        ['beholder', /眼魔/, /beholder|eye.*boss|boss.*eye/],
        ['wizard_archmage', /大巫师|大法师|至高巫师/, /archmage|grand.*wizard|wizard.*boss/],
        ['wizard_novice', /新手巫师|见习巫师/, /novice.*wizard|wizard.*novice|apprentice/],
        ['wizard_frost', /冰霜巫师|冰巫师|霜巫师/, /frost.*wizard|ice.*wizard/],
        ['wizard_fire', /火焰巫师|火巫师|炎巫师/, /fire.*wizard|flame.*wizard/],
        ['wizard_arcane', /紫巫师|奥术巫师|秘法巫师/, /arcane.*wizard|purple.*wizard/],
        ['gummy_bear', /软糖熊|果冻熊/, /gummy.*bear|jelly.*bear/],
        ['red_panda', /小熊猫/, /red_panda/],
        ['panda', /熊猫/, /panda/],
        ['polar_bear', /北极熊/, /polar.*bear/],
        ['black_bear', /黑熊/, /black.*bear/],
        ['brown_bear', /棕熊|灰熊/, /brown.*bear|grizzly/],
        ['golem_magnet', /磁力魔像|磁魔像/, /magnet.*golem|golem.*magnet/],
        ['golem_stalactite', /钟乳石魔像|钟乳魔像/, /stalactite.*golem|golem.*stalactite/],
        ['golem_granite', /花岗岩魔像|花岗魔像/, /granite.*golem|golem.*granite/],
        ['golem_crystal', /水晶魔像|晶石魔像/, /crystal.*golem|golem.*crystal/],
        ['zombie', /僵尸/, /zombie/],
        ['vampire', /吸血鬼/, /vampire/],
        ['werewolf', /狼人/, /werewolf|wolfman/],
        ['reaper', /死神/, /reaper|grim/],
        ['abyss_imp', /深渊小鬼|小鬼/, /abyss.*imp|imp/],
        ['soul_hunter', /灵魂猎手|猎魂/, /soul.*hunter|hunter.*soul/],
        ['hell_warlock', /地狱术士|术士/, /hell.*warlock|warlock|infernal/],
        ['butterfly_cat', /蝴蝶猫|蝶猫/, /butterfly.*cat|cat.*butterfly|fluttercat/],
        ['jackalope', /鹿角兔|角兔/, /jackalope|antler.*rabbit|horned.*rabbit/],
        ['camel_dodo', /骆驼渡渡鸟|渡渡鸟|骆驼/, /camel.*dodo|dodo|camel/],
        ['manticore', /蝎尾狮|曼提柯尔/, /manticore/],
        ['griffin', /狮鹫|格里芬/, /griffin|gryphon/],
        ['pirate_parrot', /海盗鹦鹉|鹦鹉/, /parrot/],
        ['hammerhead', /双髻鲨|锤头鲨|鲨/, /hammerhead|shark/],
        ['skeleton_captain', /骷髅船长/, /skeleton.*captain|captain.*skeleton/],
        ['cat_captain', /猫船长/, /cat.*captain|captain.*cat/],
        ['pirate_archer', /海盗弓箭手|海盗射手/, /pirate.*archer|archer.*pirate/],
        ['octopus', /章鱼/, /octopus|kraken/],
        ['squire', /侍从|旗手|扈从/, /squire|banner|standard_bearer/],
        ['knight', /骑士/, /knight/],
        ['bishop', /主教/, /bishop/],
        ['rook', /城堡车|城堡|战车/, /rook|castle/],
        ['queen', /王后|皇后/, /queen/],
        ['king', /国王|王者/, /\bking\b|chess_king/],
        ['circus_rabbit', /马戏兔|兔子小丑/, /circus.*rabbit|rabbit.*circus|bunny.*clown/],
        ['circus_bear', /马戏熊|熊团长/, /circus.*bear|bear.*circus|ringmaster.*bear/],
        ['acrobat', /杂技女孩|杂技演员|杂技/, /acrobat|aerialist/],
        ['juggler', /抛球小丑|抛球|杂耍/, /juggler|juggling/],
        ['magician', /魔术师/, /magician|illusionist/],
        ['clown', /小丑/, /clown|jester/],
        ['fairy', /丛林精灵|精灵/, /sprite|fairy/]
    ];
    function gmModelKey(name, isPlayer, iconId) {
        var n = String(name || ''), id = String(iconId || '').toLowerCase();
        if (isPlayer) return 'mage';
        for (var i = 0; i < GM_MODEL_MATCH.length; i++) {
            var m = GM_MODEL_MATCH[i];
            if ((n && m[1].test(n)) || (id && m[2].test(id))) return m[0];
        }
        return null;
    }
    var GM_BOSS_KEYS = { moon_butterfly:1, demon_lord:1, shoebill:1, betta:1, goblin_chief:1,
        beholder:1, wizard_archmage:1, red_panda:1, golem_crystal:1, reaper:1,
        griffin:1, octopus:1, king:1, clown:1 };
    function gmModelStyle() {
        if (document.getElementById('gm-model-style')) return;
        var st = document.createElement('style');
        st.id = 'gm-model-style';
        st.textContent = [
            '.gm-model-stage{position:relative!important;overflow:visible!important}',
            '.gm-model-stage>.gm-model-glow{position:absolute;inset:2% 4% 0;border-radius:10px;pointer-events:none;',
            'background:radial-gradient(ellipse 72% 62% at 50% 42%,rgba(90,180,255,.52),rgba(124,92,255,.30) 55%,rgba(40,50,120,0) 78%)}',
            '.gm-model-stage.gm-model-boss>.gm-model-glow{background:radial-gradient(ellipse 74% 64% at 50% 42%,rgba(255,210,90,.58),rgba(255,150,50,.30) 55%,rgba(120,80,20,0) 78%);',
            'box-shadow:inset 0 0 0 1.5px rgba(255,215,110,.85),0 0 24px rgba(255,190,70,.55)}',
            '.gm-model-stage>.gm-model-base{position:absolute;left:50%;bottom:3%;width:66%;height:11%;transform:translateX(-50%);',
            'border-radius:50%;pointer-events:none;background:radial-gradient(ellipse at center,rgba(120,220,255,.8),rgba(124,92,255,.38) 60%,rgba(90,130,255,0) 75%)}',
            '.gm-model-stage.gm-model-boss>.gm-model-base{background:radial-gradient(ellipse at center,rgba(255,215,120,.55),rgba(230,170,60,.18) 60%,rgba(230,170,60,0) 75%)}',
            '.gm-model-stage svg,.gm-model-stage img{position:relative;z-index:1;',
            'filter:drop-shadow(0 5px 7px rgba(0,0,0,.5));transition:transform .25s ease}',
            '.gm-model-stage.gm-model-battle svg,.gm-model-stage.gm-model-battle img{transform:scale(1.08)}',
            '.gm-model-stage.gm-model-zone svg,.gm-model-stage.gm-model-zone img{transform:scale(1.05)}'
        ].join('');
        (document.head || document.documentElement).appendChild(st);
    }
    function gmModelSwap(container, key, full) {
        // 官方套图呈现：不替换、不隐藏官方图标，只加光晕舞台并放大矢量图
        try {
            if (!container) return;
            gmModelStyle();
            var boss = !!(key && GM_BOSS_KEYS[key]);
            var want = 'gm-model-stage ' + (full ? 'gm-model-zone' : 'gm-model-battle') + (boss ? ' gm-model-boss' : '');
            if (container.getAttribute('data-gm-stage') === want && container.querySelector(':scope > .gm-model-glow')) {
                if (key) container.setAttribute('data-gm-model', key);
                return;
            }
            container.setAttribute('data-gm-stage', want);
            if (key) container.setAttribute('data-gm-model', key);
            container.classList.add('gm-model-stage', full ? 'gm-model-zone' : 'gm-model-battle');
            container.classList.toggle('gm-model-boss', boss);
            if (!container.querySelector(':scope > .gm-model-glow')) {
                var glow = document.createElement('div'); glow.className = 'gm-model-glow';
                var base = document.createElement('div'); base.className = 'gm-model-base';
                container.insertBefore(base, container.firstChild);
                container.insertBefore(glow, container.firstChild);
            }
            // 清掉旧版自制模型残留（升级用户页面未刷新时）
            container.querySelectorAll('img.gm-model-img').forEach(function (im) { im.remove(); });
            container.querySelectorAll('svg,img').forEach(function (el) {
                if (el.style.opacity === '0') el.style.opacity = '';
            });
        } catch (e) {}
    }

    // 各区域怪物顺序（列表卡/弹窗图标顺序与此一致；null=区域本身图标不替换）
    var GM_ZONE_ORDER = {
        '臭臭星球': ['fly', 'jerry', 'skunk', 'porcupine', 'slime', null],
        '沼泽星球': ['frog', 'snake', 'swamp_bug', 'crocodile', 'shoebill'],
        '海洋星球': ['snail', 'crab', 'seahorse', 'dolphin', 'turtle', 'betta'],
        '丛林星球': ['mushroom', 'fairy', 'centaur', 'treant', 'moon_butterfly'],
        '哥布林星球': ['goblin_spear', 'goblin_dagger', 'goblin_mace', 'goblin_archer', 'goblin_mage', 'goblin_chief'],
        '眼球星球': ['eye_single', 'eye_double', 'eye_multi', 'beholder'],
        '巫师之塔': ['wizard_novice', 'wizard_frost', 'wizard_fire', 'wizard_arcane', 'wizard_archmage'],
        '熊熊星球': ['gummy_bear', 'panda', 'black_bear', 'brown_bear', 'polar_bear', 'red_panda'],
        '魔像洞穴': ['golem_magnet', 'golem_stalactite', 'golem_granite', 'golem_crystal'],
        '暮光之地': ['zombie', 'vampire', 'werewolf', 'reaper'],
        '地狱深渊': ['abyss_imp', 'soul_hunter', 'hell_warlock', 'demon_lord'],
        '奇幻洞穴': ['butterfly_cat', 'jackalope', 'camel_dodo', 'manticore', 'griffin'],
        '海盗基地': ['pirate_parrot', 'hammerhead', 'pirate_archer', 'skeleton_captain', 'cat_captain', 'octopus'],
        '秘法要塞': ['squire', 'knight', 'bishop', 'rook', 'queen', 'king'],
        '阴森马戏团': ['circus_rabbit', 'circus_bear', 'acrobat', 'juggler', 'magician', 'clown']
    };
    function gmIconId(el) {
        try {
            var parts = [el.getAttribute && el.getAttribute('aria-label') || ''];
            var use = el.querySelector ? el.querySelector('use') : null;
            if (use) {
                // 只取 # 后片段：精灵文件名 combat_monsters_sprite 含 sprite，会误命中丛林精灵别名
                var href = use.getAttribute('href') || use.getAttribute('xlink:href') || '';
                parts.push(href.indexOf('#') >= 0 ? href.split('#')[1] : '');
            }
            if (el.tagName && el.tagName.toLowerCase() === 'img') {
                var src = el.getAttribute('src') || '';
                parts.push(src.split('/').pop().replace(/sprite/gi, ''));
            }
            return parts.join(' ');
        } catch (e) { return ''; }
    }
    function gmBigIcons(root) {
        var out = [];
        (root || document).querySelectorAll('svg, img').forEach(function (el) {
            if (el.closest('[class*="CombatUnit_combatUnit"]')) return;
            if (el.closest('.gm-panel, #mwi-collection-btn, #gm-beauty-layer, #gm-hit-svg, .gm-skill-ring')) return;
            var r = el.getBoundingClientRect();
            if (r.width >= 36 && r.height >= 36) out.push(el);
        });
        return out;
    }
    function gmZoneSwapIcon(el, key) {
        if (!el) return;
        var box = el.parentElement;
        if (!box || box === document.body) return;
        var br = box.getBoundingClientRect();
        if (br.width > 280 || br.height > 340) return; // 整页/大容器不挂舞台，防巨型光晕
        // 父框太矮（inline 包裹）时用图标自身尺寸撑住，避免模型被压扁
        var r = el.getBoundingClientRect();
        if (box.getBoundingClientRect().height < 28 && r.height >= 28) {
            box.style.display = 'block';
            box.style.height = Math.round(r.height) + 'px';
        }
        gmModelSwap(box, key, true);
    }
    function gmModelZoneApply() {
        // 通道b：图标 id（aria-label / use href 精灵片段 / img src）
        // 通道a：卡片全文文本匹配怪物名（祖先只含一个大图标才算一张卡，防整网格误配）
        gmBigIcons(document).forEach(function (el) {
            var key = gmModelKey('', false, gmIconId(el));
            if (!key) {
                var anc = el.parentElement;
                for (var d = 0; d < 5 && anc && anc !== document.body; d++, anc = anc.parentElement) {
                    var t = (anc.textContent || '').replace(/\s+/g, '');
                    if (!t || t.length > 30) continue;
                    if (gmBigIcons(anc).length !== 1) continue;
                    key = gmModelKey(t, false, '');
                    if (key) break;
                }
            }
            gmZoneSwapIcon(el, key);
        });
        // 通道c：区域详情弹窗（portal，无名字只有图标）按标题区域名+图标顺序推断
        var best = null, bestLen = 1e9;
        document.querySelectorAll('div').forEach(function (div) {
            var t = div.textContent || '';
            if (t.length > 600 || t.indexOf('BOSS') < 0) return;
            if (t.indexOf('旅行时间') < 0 && t.indexOf('入口钥匙') < 0) return;
            var zone = null;
            for (var zn in GM_ZONE_ORDER) { if (t.indexOf(zn) >= 0) { zone = zn; break; } }
            if (!zone) return;
            if (gmBigIcons(div).length < 3) return;
            if (t.length < bestLen) { bestLen = t.length; best = { div: div, zone: zone }; }
        });
        if (best) {
            var order = GM_ZONE_ORDER[best.zone];
            gmBigIcons(best.div).forEach(function (el, i) {
                gmZoneSwapIcon(el, i < order.length ? order[i] : null);
            });
        }
    }
    function gmModelApply() {
        try {
            if (!collOn.model) return;
            // 战斗单位卡片
            document.querySelectorAll('[class*="CombatUnit_combatUnit"]').forEach(function (card) {
                var nameEl = card.querySelector('[class*="CombatUnit_name"]');
                var name = nameEl ? nameEl.textContent.trim() : '';
                var isPlayer = !!card.closest('[class*="BattlePanel_playersArea"]') ||
                    !!card.querySelector('[class*="CombatUnit_player"]');
                var icon = card.querySelector('svg[aria-label]');
                var iconId = icon ? (icon.getAttribute('aria-label') || '') : '';
                var key = gmModelKey(name, isPlayer, iconId);
                var box = card.querySelector('[class*="CombatUnit_model"]') ||
                    card.querySelector('[class*="CombatUnit_unitIconContainer"]');
                if (box) gmModelSwap(box, key);
            });
            gmModelZoneApply();
            // 诊断计数：区域/弹窗替换处数（战斗卡不计）
            var zc = 0;
            document.querySelectorAll('.gm-model-stage').forEach(function (im) {
                if (!im.closest('[class*="CombatUnit_combatUnit"]')) zc++;
            });
            gmModel.zoneCount = zc;
        } catch (e) {}
    }
    function gmModelClear() {
        try {
            document.querySelectorAll('.gm-model-stage').forEach(function (box) {
                box.classList.remove('gm-model-stage', 'gm-model-battle', 'gm-model-zone', 'gm-model-boss');
                box.removeAttribute('data-gm-stage');
                box.querySelectorAll(':scope > .gm-model-glow, :scope > .gm-model-base').forEach(function (n) { n.remove(); });
            });
            document.querySelectorAll('img.gm-model-img').forEach(function (img) { img.remove(); });
        } catch (e) {}
    }
    function collApplyModel() {
        try {
            if (!collOn.model) {
                if (gmModel.obs) { gmModel.obs.disconnect(); gmModel.obs = null; }
                if (gmModel.timer) { clearInterval(gmModel.timer); gmModel.timer = 0; }
                gmModelClear();
                return;
            }
            gmModelApply();
            if (!gmModel.obs && typeof MutationObserver !== 'undefined' && document.body) {
                var pending = false;
                gmModel.obs = new MutationObserver(function () {
                    if (pending) return; pending = true;
                    setTimeout(function () { pending = false; gmModelApply(); }, 120);
                });
                gmModel.obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'xlink:href', 'aria-label'] });
            }
            if (!gmModel.timer) gmModel.timer = setInterval(gmModelApply, 900);
        } catch (e) {}
    }

    /* ===== 模型攻击动作：静态设计图整模型动作+武器点弹道 =====
       命中时刻触发（gmLine / tracker 双通道，320ms 去重），只作用于设计图
       元素 transform，350-500ms 克制不晃眼，结束恢复。方向用 --gm-dir
       （1=向右攻，-1=向左攻）镜像；弹道起点=武器点，与 HIT 细弧线合一。 */
    var gmAtkLast = (typeof WeakMap !== 'undefined' ? new WeakMap() : null);
    var GM_WEAPON_PT = { // 武器点在设计图元素内的相对位置（图为 contain 居中，含两侧留白；实测校准）
        mage:    { x: 0.40, y: 0.28 }, // 手部火球（画面左侧）
        centaur: { x: 0.64, y: 0.38 }, // 弓（画面右侧）
        treant:  { x: 0.60, y: 0.58 }, // 前拳
        fairy:   { x: 0.55, y: 0.34 }, // 翅膀粉尘
        mushroom:{ x: 0.58, y: 0.52 }  // 孢子
    };
    function gmModelAtkStyle() {
        if (document.getElementById('gm-atk-style')) return;
        var st = document.createElement('style');
        st.id = 'gm-atk-style';
        st.textContent = [
            '.gm-model-stage svg,.gm-model-stage img{transform-origin:50% 92%}',
            // 半人马：后仰拉弓 -> 前倾放箭
            '@keyframes gmAtkCentaur{0%{transform:translate(0,0) rotate(0)}38%{transform:translate(calc(var(--gm-dir,1)*-5px),-1px) rotate(calc(var(--gm-dir,1)*-4deg))}56%{transform:translate(calc(var(--gm-dir,1)*4px),0) rotate(calc(var(--gm-dir,1)*2.5deg))}100%{transform:translate(0,0) rotate(0)}}',
            // 法师：抬手前推放火球
            '@keyframes gmAtkMage{0%{transform:translate(0,0) scale(1)}35%{transform:translate(calc(var(--gm-dir,1)*1px),-4px) scale(1.04) rotate(calc(var(--gm-dir,1)*2deg))}56%{transform:translate(calc(var(--gm-dir,1)*5px),-2px) scale(1.05) rotate(calc(var(--gm-dir,1)*3deg))}100%{transform:translate(0,0) scale(1)}}',
            // 树人：下沉蓄力 -> 上身前压重击
            '@keyframes gmAtkTreant{0%{transform:translate(0,0) scaleY(1)}40%{transform:translate(calc(var(--gm-dir,1)*-2px),3px) scaleY(.97) rotate(calc(var(--gm-dir,1)*-1.5deg))}58%{transform:translate(calc(var(--gm-dir,1)*6px),2px) scaleY(.98) rotate(calc(var(--gm-dir,1)*4deg))}100%{transform:translate(0,0) scaleY(1)}}',
            // 精灵：翅膀扑动（横向微振）+ 上浮
            '@keyframes gmAtkFairy{0%{transform:translate(0,0) scaleX(1)}18%{transform:translate(calc(var(--gm-dir,1)*2px),-4px) scaleX(.93)}36%{transform:translate(calc(var(--gm-dir,1)*3px),-6px) scaleX(1.04)}54%{transform:translate(calc(var(--gm-dir,1)*4px),-5px) scaleX(.94)}72%{transform:translate(calc(var(--gm-dir,1)*2px),-3px) scaleX(1.02)}100%{transform:translate(0,0) scaleX(1)}}',
            // 蘑菇：蓄力下蹲挤压 -> 弹起
            '@keyframes gmAtkMushroom{0%{transform:translate(0,0) scale(1,1)}35%{transform:translate(0,2px) scale(1.12,.82)}56%{transform:translate(calc(var(--gm-dir,1)*3px),-7px) scale(.94,1.1)}76%{transform:translate(0,1px) scale(1.05,.94)}100%{transform:translate(0,0) scale(1,1)}}',
            // 未替换模型：通用小冲刺（作用于图标容器）
            '@keyframes gmAtkGeneric{0%{transform:translateX(0)}45%{transform:translateX(calc(var(--gm-dir,1)*7px)) scale(1.03)}100%{transform:translateX(0)}}',
            '.gm-atk-centaur{animation:gmAtkCentaur .46s ease-in-out!important}',
            '.gm-atk-mage{animation:gmAtkMage .44s ease-in-out!important}',
            '.gm-atk-treant{animation:gmAtkTreant .5s ease-in-out!important}',
            '.gm-atk-fairy{animation:gmAtkFairy .48s ease-in-out!important}',
            '.gm-atk-mushroom{animation:gmAtkMushroom .46s ease-in-out!important}',
            '.gm-atk-generic{animation:gmAtkGeneric .36s ease-in-out!important}',
            // 树人地面震波细环
            '@keyframes gmGroundRing{0%{transform:translate(-50%,-50%) scale(.25,.25);opacity:.75}100%{transform:translate(-50%,-50%) scale(1,.32);opacity:0}}',
            '.gm-ground-ring{position:fixed!important;z-index:100000;pointer-events:none;width:96px;height:96px;border-radius:50%;border:2px solid rgba(143,232,192,.95);box-shadow:0 0 8px rgba(143,232,192,.45) inset;animation:gmGroundRing .5s ease-out forwards}'
        ].join('');
        (document.head || document.documentElement).appendChild(st);
    }
    function gmWeaponPoint(cardEl, dir) {
        // 设计图武器点坐标；无设计图返回 null（弹道退回单位中心）
        try {
            if (!cardEl || !cardEl.querySelector) return null;
            var img = cardEl.querySelector('[data-gm-model]') || cardEl;
            var key = img.getAttribute('data-gm-model');
            var pt = GM_WEAPON_PT[key];
            if (!pt) return null;
            var r = img.getBoundingClientRect();
            if (!r.width || !r.height) return null;
            // 设计图不翻面，武器点就是画面上的真实位置，不随攻击方向镜像
            return { x: r.left + r.width * pt.x, y: r.top + r.height * pt.y, key: key };
        } catch (e) { return null; }
    }
    function gmGroundRing(cardEl) {
        // 树人重击地面震波：模型脚下细环扩散
        try {
            var img = cardEl.querySelector('[class*="CombatUnit_model"]') || cardEl;
            var r = img.getBoundingClientRect();
            var el = document.createElement('div');
            el.className = 'gm-ground-ring';
            el.style.left = (r.left + r.width / 2) + 'px';
            el.style.top = (r.bottom - 4) + 'px';
            gmBeautyLayer().appendChild(el);
            setTimeout(function () { try { el.remove(); } catch (e) {} }, 560);
        } catch (e) {}
    }
    function gmModelAttack(atkEl, tgtEl) {
        // 攻击者模型专属动作；atkEl/tgtEl 为单位卡片元素。双通道去重。
        try {
            if (!atkEl || !tgtEl || atkEl === tgtEl) return;
            var now = Date.now();
            if (gmAtkLast) {
                if (now - (gmAtkLast.get(atkEl) || 0) < 320) return;
                gmAtkLast.set(atkEl, now);
            }
            gmModelAtkStyle();
            var ar = atkEl.getBoundingClientRect(), tr = tgtEl.getBoundingClientRect();
            var dir = (tr.left + tr.width / 2) >= (ar.left + ar.width / 2) ? 1 : -1;
            var img = atkEl.querySelector ? atkEl.querySelector('[data-gm-model]') : null;
            var key = img ? img.getAttribute('data-gm-model') : null;
            var dur = { centaur: 460, mage: 440, treant: 500, fairy: 480, mushroom: 460 }[key] || 360;
            var target = atkEl.querySelector('[class*="CombatUnit_model"],[class*="CombatUnit_unitIconContainer"]') || img || atkEl;
            var cls = GM_WEAPON_PT[key] ? 'gm-atk-' + key : 'gm-atk-generic';
            try { target.style.setProperty('--gm-dir', dir); } catch (e) {}
            target.classList.remove(cls); void target.offsetWidth; target.classList.add(cls);
            setTimeout(function () { try { target.classList.remove(cls); } catch (e) {} }, dur + 40);
            if (key === 'treant') setTimeout(function () { gmGroundRing(atkEl); }, 270); // 前压落地时刻震波
            return cls;
        } catch (e) { return null; }
    }
    function collApplyHit(preview) {
        try {
           
            if (!collOn.hit) {
                if (gmHit.obs) { gmHit.obs.disconnect(); gmHit.obs = null; }
                if (gmHit.timer) { clearInterval(gmHit.timer); gmHit.timer = 0; }
                if (!collOn.beauty && !collOn.stage) {
                    gmBeauty.parts = []; gmBeauty.lines = [];
                    ['gm-beauty-style', 'gm-beauty-layer', 'gm-beauty-canvas', 'gm-hit-svg'].forEach(function (id) {
                        var el = document.getElementById(id);
                        if (el) el.remove();
                    });
                    gmBeauty.layer = null; gmBeauty.canvas = null; gmBeauty.ctx = null;
                }
                return;
            }
            gmBeautyStyle();
            gmBeautyLayer();
            gmTrackerSvg();
            if (!gmHit.obs && typeof MutationObserver !== 'undefined' && document.body) {
                gmHit.obs = new MutationObserver(function (muts) {
                    gmCheckHp(); // 血条变化触发
                    muts.forEach(function (mu) {
                        mu.addedNodes.forEach(function (n) {
                            if (!n || n.nodeType !== 1) return;
                            if (n.id === 'gm-beauty-layer' || n.id === 'gm-hit-toast') return;
                            if (gmOfficialSplat(n)) return; // 官方 splat 触发
                            if (n.querySelectorAll) n.querySelectorAll('[class*="CombatUnit_splat"]').forEach(gmOfficialSplat);
                        });
                    });
                });
                gmHit.obs.observe(document.body, { childList: true, subtree: true, characterData: true });
            }
            if (!gmHit.timer) gmHit.timer = setInterval(function () { gmCheckHp(); gmHitToast(); }, 200);
            gmCheckHp(); gmHitToast();
            if (preview) gmBeautyPreview();
        } catch (e) {}
    }
    function collApplyBeauty(preview) {
        try {
            if (!collOn.beauty) {
                if (gmBeauty.obs) { gmBeauty.obs.disconnect(); gmBeauty.obs = null; }
                if (gmBeauty.raf) { cancelAnimationFrame(gmBeauty.raf); gmBeauty.raf = 0; }
                gmBeauty.parts = []; gmBeauty.lines = [];
                try { document.querySelectorAll('.gm-dead,.gm-hit-flash,.gm-heal-glow,.gm-cast-glow,.gm-hp-ghost').forEach(function (n) {
                    if (n.classList.contains('gm-hp-ghost')) n.remove();
                    else n.classList.remove('gm-dead', 'gm-hit-flash', 'gm-heal-glow', 'gm-cast-glow');
                }); } catch (e) {}
                if (!collOn.hit && !collOn.stage) {
                    ['gm-beauty-style', 'gm-beauty-layer', 'gm-beauty-canvas'].forEach(function (id) {
                        var el = document.getElementById(id);
                        if (el) el.remove();
                    });
                    gmBeauty.layer = null; gmBeauty.canvas = null; gmBeauty.ctx = null;
                }
                return;
            }
            gmBeautyStyle();
            gmBeautyLayer();
            if (!gmBeauty.obs && typeof MutationObserver !== 'undefined' && document.body) {
                gmBeauty.obs = new MutationObserver(function (muts) {
                    gmCheckHp();
                    muts.forEach(function (mu) {
                        mu.addedNodes.forEach(function (n) {
                            gmBeautyScanNode(n);
                            if (n.querySelectorAll) n.querySelectorAll('div,span').forEach(gmBeautyScanNode);
                        });
                    });
                });
                gmBeauty.obs.observe(document.body, { childList: true, subtree: true, characterData: true });
            }
            if (preview) gmBeautyPreview();
        } catch (e) {}
    }

    /* ===== 战斗动画：真实单位卡片动起来（参考「牛牛动起来」观感，自研实现）=====
       参考插件：牛牛动起来（开发版）@Dawant，Greasy Fork 601762，MIT 许可证。
       v2.7 的半透明假舞台框已推翻删除：不盖覆盖层、不用 emoji 占位、不造假标签，
       直接对游戏真实单位卡片做 transform 动画（冲刺/后退/震动/倒下/待机微浮），
       粒子与伤害数字复用战斗美化通道落在目标图片/头顶；动画开启时美化血条
       飘字与 DOM 扫描让位，防双飘。布局不变，动画结束恢复。 */
    var gmAnim = { timer: 0, obs: null, hpMap: (typeof WeakMap !== 'undefined' ? new WeakMap() : null), lastCheck: 0 };
    function gmAnimStyle() {
        if (document.getElementById('gm-anim-style')) return;
        var st = document.createElement('style');
        st.id = 'gm-anim-style';
        st.textContent = [
            '@keyframes gmCardLungeR{0%{transform:translateX(0)}42%{transform:translateX(10px) scale(1.015)}100%{transform:translateX(0)}}',
            '@keyframes gmCardLungeL{0%{transform:translateX(0)}42%{transform:translateX(-10px) scale(1.015)}100%{transform:translateX(0)}}',
            '@keyframes gmCardLungeRBig{0%{transform:translateX(0)}38%{transform:translateX(16px) scale(1.03)}100%{transform:translateX(0)}}',
            '@keyframes gmCardLungeLBig{0%{transform:translateX(0)}38%{transform:translateX(-16px) scale(1.03)}100%{transform:translateX(0)}}',
            '@keyframes gmCardRecoilR{0%{transform:translateX(0)}32%{transform:translateX(3px)}100%{transform:translateX(0)}}',
            '@keyframes gmCardRecoilL{0%{transform:translateX(0)}32%{transform:translateX(-3px)}100%{transform:translateX(0)}}',
            '@keyframes gmCardShake{0%,100%{transform:translate(0,0)}35%{transform:translate(-1.5px,0)}70%{transform:translate(1px,0)}}',
            '@keyframes gmCardIdle{0%,100%{transform:translateY(0)}50%{transform:translateY(-1.2px)}}',
            '@keyframes gmCardCast{0%{transform:scale(1)}45%{transform:scale(1.03)}100%{transform:scale(1)}}',
            '.gm-idle-bob{animation:gmCardIdle 2.1s ease-in-out infinite;will-change:transform}',
            '.gm-lunge-r{animation:gmCardLungeR .34s ease-in-out!important;position:relative;z-index:6}',
            '.gm-lunge-l{animation:gmCardLungeL .34s ease-in-out!important;position:relative;z-index:6}',
            '.gm-lunge-r-big{animation:gmCardLungeRBig .42s ease-in-out!important;position:relative;z-index:6}',
            '.gm-lunge-l-big{animation:gmCardLungeLBig .42s ease-in-out!important;position:relative;z-index:6}',
            '.gm-recoil-r{animation:gmCardRecoilR .3s ease-out!important}',
            '.gm-recoil-l{animation:gmCardRecoilL .3s ease-out!important}',
            '.gm-anim-shake{animation:gmCardShake .24s ease-in-out!important}',
            '.gm-anim-cast{animation:gmCardCast .42s ease-in-out!important;filter:brightness(1.3) drop-shadow(0 0 11px rgba(255,214,10,.95))!important}',
            '.gm-anim-hit{filter:brightness(1.8) sepia(.7) hue-rotate(-45deg) saturate(3)!important;transition:filter .18s}',
            '.gm-anim-heal{filter:brightness(1.35) drop-shadow(0 0 9px rgba(80,255,150,.95))!important;transition:filter .25s}',
            '.gm-anim-dead{transform:rotate(-2deg) translateY(2px)!important;opacity:.55!important;filter:grayscale(.85)!important;transition:transform .4s ease-out,opacity .4s,filter .4s}'
        ].join('');
        (document.head || document.documentElement).appendChild(st);
    }
    function gmAnimPlay(el, cls, ms) {
        try {
            if (!el || !el.classList) return;
            el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
            if (ms) setTimeout(function () { try { el.classList.remove(cls); } catch (e) {} }, ms);
        } catch (e) {}
    }
    function gmAnimFlash(el, cls, ms) {
        try {
            if (!el || !el.classList) return;
            el.classList.add(cls);
            setTimeout(function () { try { el.classList.remove(cls); } catch (e) {} }, ms || 200);
        } catch (e) {}
    }
    function gmAnimAttacker(units, target) {
        // 攻击者按左右阵营推断：对方阵营里第一个活着的单位
        var foes = units.filter(function (u) { return u.side !== target.side && u.hp > 0 && u.el !== target.el; });
        return foes[0] || null;
    }
    function gmAnimHit(units, unit, prevHp) {
        try {
            var amt = prevHp - unit.hp;
            if (amt > 0) {
                var crit = unit.maxHp > 0 && amt >= unit.maxHp * 0.15;
                var atk = gmAnimAttacker(units, unit);
                if (atk) {
                    var dirR = unit.x >= atk.x;
                    // 有官方模型舞台时模型专属动作（gmLine 内触发）替代整卡冲刺，避免双重晃动
                    if (!atk.el.querySelector('.gm-model-stage'))
                        gmAnimPlay(atk.el, (dirR ? 'gm-lunge-r' : 'gm-lunge-l') + (crit ? '-big' : ''), 460);
                    // HIT 连线（Hit-Tracker 式）：我方蓝/暴击金/敌方红，线宽随伤害
                    gmLine(atk, unit, unit.side === 'ally' ? '#ff8fa3' : (crit ? '#f2d38a' : '#9fd8ff'), amt);
                }
                setTimeout(function () {
                    if (!collOn.stage) return;
                    // 命中瞬间：目标闪红+后退（+暴击震动），粒子在目标图片上爆发，数字在头顶弹出
                    gmAnimFlash(unit.el, 'gm-anim-hit', crit ? 260 : 180);
                    gmAnimPlay(unit.el, unit.x >= window.innerWidth * 0.5 ? 'gm-recoil-r' : 'gm-recoil-l', 340);
                    if (crit) setTimeout(function () { gmAnimPlay(unit.el, 'gm-anim-shake', 280); }, 60);
                    gmBurst(unit.x, unit.y, crit ? '#f2d38a' : '#ff8a7a', crit ? 22 : 11);
                    gmFloat('-' + amt.toLocaleString() + (crit ? '!' : ''), crit ? 'crit' : 'dmg',
                        unit.x, (unit.rect ? unit.rect.top - 12 : unit.y - 30));
                    gmHpGhost(unit, prevHp); // 血条延迟白条追赶
                    if (unit.hp <= 0) setTimeout(function () {
                        try { unit.el.classList.add('gm-anim-dead'); } catch (e) {}
                        gmBurst(unit.x, unit.y, '#9aa7c7', 16);
                        gmFloat('倒下', 'miss', unit.x, unit.y - 22);
                    }, 200);
                }, atk ? 430 : 0); // 连线飞到才命中爆发
            } else if (amt < 0 && prevHp > 0) {
                var healer = units.filter(function (u) { return u.side === unit.side && u.hp > 0; })[0] || unit;
                gmLine(healer, unit, '#8fe8c0', -amt, 'heal'); // 治疗绿线（自我治疗从头顶落下）
                setTimeout(function () {
                    if (!collOn.stage) return;
                    gmAnimFlash(unit.el, 'gm-anim-heal', 340);
                    gmBurst(unit.x, unit.y, '#8fe8c0', 9);
                    gmFloat('+' + (-amt).toLocaleString(), 'heal', unit.x,
                        (unit.rect ? unit.rect.top - 12 : unit.y - 30));
                }, 540);
            }
        } catch (e) {}
    }
    function gmAnimCheck() {
        try {
            if (!collOn.stage || !gmAnim.hpMap) return;
            var now = Date.now();
            if (now - gmAnim.lastCheck < 120) return;
            gmAnim.lastCheck = now;
            var units = gmFindUnits();
            units.forEach(function (u, i) {
                // 待机微浮：真实卡片轻微上下呼吸，逐个错开相位
                if (u.hp > 0 && u.el.classList && !u.el.classList.contains('gm-idle-bob')) {
                    u.el.classList.add('gm-idle-bob');
                    try { u.el.style.animationDelay = (i * 0.23) + 's'; } catch (e) {}
                }
                var prev = gmAnim.hpMap.get(u.el);
                gmAnim.hpMap.set(u.el, u.hp);
                if (u.hp > 0 && u.el.classList) u.el.classList.remove('gm-anim-dead');
                if (prev == null || prev === u.hp) return;
                gmAnimHit(units, u, prev);
            });
        } catch (e) {}
    }
    function gmStageScanMsg(obj, depth) {
        // 技能消息：施法者真实卡片放大蓄力光晕+冲刺，弹道飞向敌方，播报小胶囊
        try {
            if (!obj || typeof obj !== 'object' || depth > 5) return;
            if (typeof obj.abilityHrid === 'string' && obj.abilityHrid.indexOf('/abilities/') === 0) {
                var caster = gmCasterFromMsg(obj);
                gmQueueSkill(caster, obj.abilityHrid); // 施法开始只排队，命中才播报+出线
                var units = gmFindUnits();
                var me = (caster && typeof caster === 'object') ? caster
                    : units.filter(function (u) { return u.side === 'ally' && u.hp > 0; })[0];
                var foe = units.filter(function (u) { return u.side !== me.side && u.hp > 0; })[0];
                if (me) gmAnimPlay(me.el, 'gm-anim-cast', 460); // 只蓄力，冲刺等命中落地
            }
            for (var k in obj) {
                var v = obj[k];
                if (v && typeof v === 'object') gmStageScanMsg(v, depth + 1);
            }
        } catch (e) {}
    }
    function gmStagePreview() {
        try {
            var units = gmFindUnits();
            var foe = units.filter(function (u) { return u.side === 'enemy' && u.hp > 0; })[0];
            var me = units.filter(function (u) { return u.side === 'ally' && u.hp > 0; })[0];
            if (!foe && !me) { gmBanner('战斗动画已开启'); return; }
            if (foe) setTimeout(function () {
                gmAnimHit(units, { el: foe.el, side: foe.side, hp: Math.max(foe.hp - 240, 1),
                    maxHp: foe.maxHp, x: foe.x, y: foe.y, rect: foe.rect }, foe.hp);
            }, 200);
            if (me) setTimeout(function () {
                gmAnimHit(units, { el: me.el, side: me.side, hp: me.hp + 120,
                    maxHp: me.maxHp, x: me.x, y: me.y, rect: me.rect }, me.hp);
            }, 950);
        } catch (e) {}
    }
    function collApplyStage(preview) {
        try {
            if (!collOn.stage) {
                if (gmAnim.timer) { clearInterval(gmAnim.timer); gmAnim.timer = 0; }
                if (gmAnim.obs) { gmAnim.obs.disconnect(); gmAnim.obs = null; }
                ['gm-stage', 'gm-stage-style', 'gm-anim-style'].forEach(function (id) {
                    var el = document.getElementById(id);
                    if (el) el.remove();
                });
                try {
                    document.querySelectorAll('.gm-idle-bob,.gm-lunge-r,.gm-lunge-l,.gm-lunge-r-big,.gm-lunge-l-big,' +
                        '.gm-recoil-r,.gm-recoil-l,.gm-anim-shake,.gm-anim-cast,.gm-anim-hit,.gm-anim-heal,.gm-anim-dead,' +
                        '.gm-atk-centaur,.gm-atk-mage,.gm-atk-treant,.gm-atk-fairy,.gm-atk-mushroom,.gm-atk-generic')
                        .forEach(function (n) {
                            n.classList.remove('gm-idle-bob', 'gm-lunge-r', 'gm-lunge-l', 'gm-lunge-r-big',
                                'gm-lunge-l-big', 'gm-recoil-r', 'gm-recoil-l', 'gm-anim-shake', 'gm-anim-cast',
                                'gm-anim-hit', 'gm-anim-heal', 'gm-anim-dead');
                            try { n.style.animationDelay = ''; } catch (e) {}
                        });
                } catch (e) {}
                if (!collOn.beauty && !collOn.hit) { // 美化/HIT都关着时，连共享的粒子/飘字层一起清掉
                    ['gm-beauty-style', 'gm-beauty-layer', 'gm-beauty-canvas'].forEach(function (id) {
                        var el = document.getElementById(id);
                        if (el) el.remove();
                    });
                    gmBeauty.layer = null; gmBeauty.canvas = null; gmBeauty.ctx = null;
                    gmBeauty.parts = []; gmBeauty.lines = [];
                }
                return;
            }
            gmAnimStyle();
            gmBeautyStyle(); // 共享飘字/横幅/粒子样式
            gmBeautyLayer();
            if (!gmAnim.obs && typeof MutationObserver !== 'undefined' && document.body) {
                gmAnim.obs = new MutationObserver(function (muts) {
                    muts.forEach(function (mu) {
                        mu.addedNodes.forEach(function (n) {
                            gmBeautyScanNode(n); // MISS/状态/带施法者技能播报
                            if (n.querySelectorAll) n.querySelectorAll('div,span').forEach(gmBeautyScanNode);
                        });
                    });
                });
                gmAnim.obs.observe(document.body, { childList: true, subtree: true });
            }
            gmAnimCheck();
            if (!gmAnim.timer) gmAnim.timer = setInterval(gmAnimCheck, 250);
            if (preview) gmStagePreview();
        } catch (e) {}
    }

    /* MWITools 功能机制重实现（许可未知，不抄代码）：战斗统计/装备评分/市场均价 */
    var gmDps = { start: Date.now(), dealt: 0, taken: 0, healed: 0, kills: 0, battles: 0, mHP: [], pHP: [], hist: [] };
    var gmEquipped = [];
    function gmDpsMsg(obj) {
        if (!collOn.dps || !obj) return;
        if (obj.type === 'new_battle' && obj.monsters && obj.players) {
            gmDps.battles++;
            gmDps.mHP = obj.monsters.map(function (m) { return m.currentHitpoints; });
            gmDps.pHP = obj.players.map(function (m) { return m.currentHitpoints; });
        } else if (obj.type === 'battle_updated') {
            var mMap = obj.mMap || {}, pMap = obj.pMap || {};
            gmDps.mHP.forEach(function (hp, i) {
                if (!mMap[i]) return;
                var d = hp - mMap[i].cHP;
                if (d > 0) { gmDps.dealt += d; if (mMap[i].cHP <= 0 && hp > 0) gmDps.kills++;
                    var bk = Math.floor(Date.now() / 5000);
                    if (!gmDps.hist.length || gmDps.hist[gmDps.hist.length - 1].t !== bk) gmDps.hist.push({ t: bk, v: 0 });
                    gmDps.hist[gmDps.hist.length - 1].v += d;
                    if (gmDps.hist.length > 120) gmDps.hist.shift(); }
                gmDps.mHP[i] = mMap[i].cHP;
            });
            gmDps.pHP.forEach(function (hp, i) {
                if (!pMap[i]) return;
                var d = hp - pMap[i].cHP;
                if (d > 0) gmDps.taken += d; else gmDps.healed += -d;
                gmDps.pHP[i] = pMap[i].cHP;
            });
        }
    }
    function gmGearScoreRows() {
        var rows = [], total = 0;
        try {
            var map = (typeof init_Client_Data !== 'undefined' && init_Client_Data.itemDetailMap) || {};
            gmEquipped.forEach(function (it) {
                var d = map[it.itemHrid] || {};
                var st = d.combatStats || d.equipmentStats || {};
                var score = 0;
                Object.keys(st).forEach(function (k) { if (typeof st[k] === 'number') score += Math.abs(st[k]); });
                score = Math.round(score * (1 + 0.1 * (it.enhancementLevel || 0)));
                total += score;
                rows.push({ name: collName(it.itemHrid), enh: it.enhancementLevel || 0, score: score });
            });
        } catch (e) {}
        rows.sort(function (a, b) { return b.score - a.score; });
        return { rows: rows, total: total };
    }

    /* ===== MWITools 全量功能补齐（v2.28.0）=====
       来源：MWITools（作者 bot7420，Greasy Fork 494467，CC-BY-NC-SA-4.0，
       与本文件同许可）。功能清单按其 settingsMap 27 项逐项对照：
       已有：净值/仓库总结/战力分/市场价/生产利润/经验百分比/战斗总结/
       伤害统计；本节补齐其余：动作时间/快速次数/队列时间/仓库排序/
       消耗品性价比/图标徽标/钥匙与地图序号/市场筛选/压价/技能书/
       强化模拟/装备检查/空闲通知/伤害图表/工具链接。
       实现为机制重写（适配 Safari/Addons 与苹果玻璃 UI），数值口径
       沿用官方数据表+市场价；估算项在界面标注。 */
    var gmToolsData = { actions: null, items: null, abilities: null };
    function gmTMap() { return (typeof init_Client_Data !== 'undefined' && init_Client_Data) || {}; }
    function gmTDur(sec) {
        if (!isFinite(sec) || sec < 0) return '-';
        if (sec < 90) return Math.round(sec) + ' 秒';
        if (sec < 5400) return (sec / 60).toFixed(1) + ' 分钟';
        if (sec < 172800) return (sec / 3600).toFixed(2) + ' 小时';
        return (sec / 86400).toFixed(2) + ' 天';
    }
    function gmTClock(sec) { var d = new Date(Date.now() + sec * 1000); return d.toLocaleString(); }
    function gmTActionRows() {
        var rows = [], map = gmTMap().actionDetailMap || {}, cum = 0;
        (gmToolsData.actions || []).forEach(function (ca, i) {
            if (!ca || !ca.actionHrid) return;
            var a = map[ca.actionHrid] || {};
            var sec = collActionSeconds(a);
            var count = ca.count || ca.actionCount || ca.maxCount || ca.remainingCount || 0;
            var done = ca.currentCount || ca.completedCount || 0;
            var left = Math.max(count - done, 0);
            var total = sec * (left || count || 1);
            cum += total;
            var exp = a.experienceGain || a.skillExperienceGain || a.experience || 0;
            if (exp && typeof exp === 'object') exp = Object.values(exp)[0] || 0;
            rows.push({ i: i, name: gmCnName(a.name || ca.actionHrid.replace('/actions/', '').replace(/_/g, ' '), '未知行动'),
                skill: gmCnName(String(a.skillHrid || '').replace('/skills/', ''), ''),
                sec: sec, count: count, left: left, total: total, cum: cum,
                expPer: typeof exp === 'number' ? exp : 0,
                expHour: sec && exp ? exp * 3600 / sec : 0 });
        });
        return rows;
    }
    function gmTHead(icon, name) {
        return '<div class="gm-detail-head">' + icon + ' ' + name
            + ' <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
    }
    function gmTNoData(what) { return '<div style="color:#f2d38a">还没读到' + what + '：刷新游戏页后看。</div>'; }
    var GM_ZONE_KEYS = { blue: 12, green: 13, purple: 14, white: 15, orange: 16, brown: 17, stone: 18, dark: 19 };
    function gmBadgeApply() {
        try {
            if (!collOn.iconbadge) { document.querySelectorAll('.gm-badge').forEach(function (e) { e.remove(); }); return; }
            var items = gmTMap().itemDetailMap || {};
            document.querySelectorAll('svg[aria-label^="/items/"]').forEach(function (svg) {
                var hrid = svg.getAttribute('aria-label'), d = items[hrid] || {};
                var label = '';
                var keyM = hrid.match(/\/items\/([a-z]+)_(?:entry_|chest_)?key/);
                if (keyM && GM_ZONE_KEYS[keyM[1]]) label = String(GM_ZONE_KEYS[keyM[1]]);
                else if (d.equipmentDetail && typeof d.equipmentDetail.level === 'number') label = String(d.equipmentDetail.level);
                else if (typeof d.level === 'number' && /equipment|weapon|armor/.test(JSON.stringify(d.categoryHrid || d.type || ''))) label = String(d.level);
                if (!label) return;
                var host = svg.parentElement; if (!host || host.querySelector('.gm-badge')) return;
                if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
                var b = document.createElement('span'); b.className = 'gm-badge'; b.textContent = label;
                b.style.cssText = 'position:absolute;right:0;top:0;z-index:5;font-size:9px;font-weight:700;color:#fff;'
                    + 'background:rgba(10,132,255,.85);border-radius:6px;padding:0 3px;line-height:1.4;pointer-events:none';
                host.appendChild(b);
            });
        } catch (e) {}
    }
    var gmIdleLast = 0;
    setInterval(function () {
        try {
            gmBadgeApply();
            if (collOn.idlenotify && gmToolsData.actions && gmToolsData.actions.length === 0
                && Date.now() - gmIdleLast > 10 * 60 * 1000) {
                gmIdleLast = Date.now();
                if (window.Notification && Notification.permission === 'granted')
                    new Notification('银河奶牛放置', { body: '动作队列空了，正在空闲' });
                var t = document.createElement('div');
                t.textContent = '🔔 动作队列空了，正在空闲';
                t.style.cssText = 'position:fixed;left:50%;top:70px;transform:translateX(-50%);z-index:99999;'
                    + 'background:rgba(44,44,48,.72);color:#fff;border:.5px solid rgba(255,255,255,.25);'
                    + 'border-radius:14px;padding:8px 14px;font-size:13px;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)';
                document.body.appendChild(t); setTimeout(function () { t.remove(); }, 5000);
            }
        } catch (e) {}
    }, 3000);
    function gmToolsDetail(id) {
        var html = '';
        if (id === 'actiontime') {
            html += gmTHead('⏱️', '动作时间');
            var rows = gmTActionRows();
            if (!rows.length) html += gmTNoData('动作队列（或队列为空，正在空闲）');
            rows.forEach(function (r) {
                html += '<div style="padding:4px 0;border-bottom:.5px solid rgba(255,255,255,.12)"><div>'
                    + (r.i === 0 ? '▶ ' : (r.i + 1) + '. ') + r.name
                    + (r.skill ? ' <span class="gm-sub">' + r.skill + '</span>' : '') + '</div>'
                    + '<div class="gm-sub">单次 ' + gmTDur(r.sec) + ' · 剩余 ' + r.left + '/' + r.count + ' 次'
                    + ' · 本动作还需 ' + gmTDur(r.total) + ' · 累计完成 ' + gmTClock(r.cum)
                    + (r.expHour ? ' · 经验 ' + collFmt(r.expHour) + '/时' : '') + '</div>'
                    + (r.sec ? '<div class="gm-sub">快速次数：1小时 ' + Math.floor(3600 / r.sec)
                        + ' · 8小时 ' + Math.floor(28800 / r.sec) + ' · 24小时 ' + Math.floor(86400 / r.sec) + '</div>' : '')
                    + '</div>';
            });
            GM_LIFE_SKILLS.forEach(function (d) {
                var inf = gmSkillPct(d[0]); if (!inf) return;
                var need = xp_table[inf.level + 1] - gmOwnSkills[d[0]].experience;
                html += collRow(d[1] + ' 到 ' + (inf.level + 1) + ' 级还差经验', collFmt(need));
            });
            html += '<div class="gm-sub" style="margin-top:6px">按官方行动基础耗时估算，未计茶/工具/效率加成，实际更快。</div>';
        } else if (id === 'invtools') {
            html += gmTHead('🗄️', '仓库工具');
            if (!collInv) html += gmTNoData('库存');
            else {
                var mode = window.__gmInvSort || 'value';
                html += '<div style="margin-bottom:8px">'
                    + ['value:按价值', 'count:按数量', 'name:按名称'].map(function (x) {
                        var p = x.split(':');
                        return '<button data-gm-sort="' + p[0] + '" class="coll-chip" style="margin-right:6px;'
                            + (mode === p[0] ? 'background:rgba(10,132,255,.55)' : '') + '">' + p[1] + '</button>';
                    }).join('') + '</div>';
                var rows2 = [], total = 0;
                Object.keys(collInv).forEach(function (k) {
                    var hrid = k.split('|')[0], v = collPrice(hrid, 'bid') * collInv[k];
                    total += v;
                    rows2.push({ name: (collInvNames[k] || collName(hrid)) + (+k.split('|')[1] ? ' +' + k.split('|')[1] : ''),
                        count: collInv[k], value: v });
                });
                html += collRow('物品种类', rows2.length);
                html += collRow('仓库总估值（买单价）', collFmt(total), '#ffe9a8');
                rows2.sort(function (a, b) {
                    return mode === 'count' ? b.count - a.count
                        : mode === 'name' ? a.name.localeCompare(b.name) : b.value - a.value;
                }).slice(0, 30).forEach(function (r) {
                    html += collRow(gmCnName(r.name, '未知物品') + ' ×' + r.count.toLocaleString(), collFmt(r.value));
                });
            }
        } else if (id === 'consumtips') {
            html += gmTHead('🧪', '消耗品性价比');
            var rows3 = [], imap = gmTMap().itemDetailMap || {};
            Object.keys(imap).forEach(function (hrid) {
                var d = imap[hrid] || {}, c = d.consumableDetail || {};
                var hp = c.hitpointRestore || c.hpRestore || 0, mp = c.manapointRestore || c.mpRestore || 0;
                if (!hp && !mp) return;
                var cd = c.cooldownDuration ? collActionSeconds({ baseTimeCost: c.cooldownDuration }) : 0;
                var price = collPrice(hrid, 'ask');
                rows3.push({ name: collName(hrid), hp: hp, mp: mp, cd: cd, price: price,
                    per: price ? (hp + mp) / price * 1000 : 0 });
            });
            if (!rows3.length) html += gmTNoData('消耗品数据');
            rows3.sort(function (a, b) { return b.per - a.per; }).slice(0, 25).forEach(function (r) {
                html += '<div style="padding:4px 0;border-bottom:.5px solid rgba(255,255,255,.12)"><div>' + r.name + '</div>'
                    + '<div class="gm-sub">' + (r.hp ? '回血 ' + r.hp : '') + (r.mp ? ' 回魔 ' + r.mp : '')
                    + (r.cd ? ' · 冷却 ' + gmTDur(r.cd) + ' · 每小时最多 ' + Math.floor(3600 / r.cd) + ' 个 · 每天最多 ' + Math.floor(86400 / r.cd) + ' 个' : '')
                    + ' · 卖单 ' + (r.price ? collFmt(r.price) : '无价')
                    + (r.per ? ' · 每千金回复 ' + r.per.toFixed(1) : '') + '</div></div>';
            });
            html += '<div class="gm-sub" style="margin-top:6px">生产成本/利润见「生活利润」模块。</div>';
        } else if (id === 'iconbadge') {
            html += gmTHead('🔖', '图标徽标');
            html += collRow('状态', collOn.iconbadge ? '已开启' : '已关闭', collOn.iconbadge ? '#8df0a8' : '#ff9d9d');
            html += collRow('当前页徽标数', document.querySelectorAll('.gm-badge').length);
            html += '<div class="gm-sub" style="margin-top:6px">装备图标右上角显示装备等级；钥匙/碎片显示对应副本序号（奇幻12/阴森13/秘法14/海盗15 等按颜色推断）。战斗区域与任务页的地图序号同理以徽标呈现，读不到官方字段时不硬凑。</div>';
        } else if (id === 'markettools') {
            html += gmTHead('🛒', '市场工具');
            html += '<input id="gm-mkt-q" placeholder="筛装备：名称/部位/等级（如 50）" value="' + (window.__gmMktQ || '') + '" '
                + 'style="width:100%;box-sizing:border-box;background:rgba(255,255,255,.08);color:#fff;border:.5px solid rgba(255,255,255,.2);border-radius:10px;padding:6px 9px;font-size:12.5px;margin-bottom:8px">';
            var q = (window.__gmMktQ || '').trim().toLowerCase(), rows4 = [], imap2 = gmTMap().itemDetailMap || {};
            Object.keys(imap2).forEach(function (hrid) {
                var d = imap2[hrid] || {}, eq = d.equipmentDetail;
                if (!eq) return;
                var name = collName(hrid), slot = String(eq.type || eq.slot || '').replace(/.*\//, '');
                var lvl = typeof eq.level === 'number' ? eq.level : '';
                if (q && (name + ' ' + slot + ' ' + lvl).toLowerCase().indexOf(q) < 0) return;
                rows4.push({ name: name, slot: gmCnName(slot, '装备'), lvl: lvl, ask: collPrice(hrid, 'ask'), bid: collPrice(hrid, 'bid') });
            });
            if (!rows4.length) html += gmTNoData('装备数据或无匹配');
            rows4.sort(function (a, b) { return (b.lvl || 0) - (a.lvl || 0); }).slice(0, 25).forEach(function (r) {
                html += collRow(r.name + (r.lvl !== '' ? ' · 等级' + r.lvl : '') + (r.slot ? ' · ' + r.slot : ''),
                    '买 ' + (r.bid ? collFmt(r.bid) : '-') + ' 卖 ' + (r.ask ? collFmt(r.ask) : '-'));
            });
            html += '<div style="margin-top:10px" class="gm-sub">订单最小压价：输入当前最优价</div>'
                + '<input id="gm-fill-p" type="number" placeholder="如 100000" value="' + (window.__gmFillP || '') + '" '
                + 'style="width:100%;box-sizing:border-box;background:rgba(255,255,255,.08);color:#fff;border:.5px solid rgba(255,255,255,.2);border-radius:10px;padding:6px 9px;font-size:12.5px;margin:6px 0">';
            var fp = parseFloat(window.__gmFillP || '');
            if (fp > 0) {
                var tick = Math.max(1, Math.round(fp * 0.001));
                html += collRow('买单压价填', collFmt(fp + tick), '#8df0a8');
                html += collRow('卖单压价填', collFmt(Math.max(fp - tick, 1)), '#8df0a8');
                html += '<div class="gm-sub">最小步进按价格 0.1% 估算，发布前与游戏内步进核对。</div>';
            }
        } else if (id === 'skillbook') {
            html += gmTHead('📚', '技能书计算');
            var ab = gmToolsData.abilities, amap = gmTMap().abilityDetailMap || {};
            if (!ab || !ab.length) html += gmTNoData('技能数据（进一次战斗或刷新）');
            else ab.forEach(function (a) {
                if (!a || !a.abilityHrid) return;
                var d = amap[a.abilityHrid] || {};
                var name = gmCnName(d.name || a.abilityHrid.replace('/abilities/', '').replace(/_/g, ' '), '未知技能');
                var lvl = a.level || 0, exp = a.experience || 0;
                var needNext = (xp_table[lvl + 1] || 0) - exp;
                var bookExp = d.bookExperience || d.experiencePerBook || 0;
                html += collRow(name + ' · 等级' + lvl,
                    '差 ' + collFmt(Math.max(needNext, 0)) + ' 经验'
                    + (bookExp ? ' ≈ ' + Math.ceil(needNext / bookExp) + ' 本' : ''));
            });
            html += '<div class="gm-sub" style="margin-top:6px">官方数据未公开每本经验时只给经验差，不编造本数。</div>';
        } else if (id === 'enhancesim') {
            html += gmTHead('🔨', '强化模拟');
            var rates = [1, .9, .8, .7, .6, .5, .45, .4, .35, .3, .25, .2, .18, .16, .14, .12, .1, .09, .08, .07];
            var base = 0;
            gmEquipped.forEach(function (it) { base = Math.max(base, collPrice(it.itemHrid, 'ask')); });
            html += collRow('参考装备卖单价', base ? collFmt(base) : '无（按 100K 估）');
            if (!base) base = 100000;
            var cumAtt = 0;
            for (var lv = 1; lv <= 10; lv++) {
                var att = 1 / rates[lv - 1]; cumAtt += att;
                html += collRow('强化到 +' + lv, '本级期望 ' + att.toFixed(1) + ' 次 · 累计 ' + cumAtt.toFixed(1)
                    + ' 次 · 材料费约 ' + collFmt(cumAtt * base * 0.1));
            }
            html += '<div class="gm-sub" style="margin-top:6px">成功率与材料费为估算口径（材料≈装备价10%/次），未计保护石与茶加成，实际以游戏为准。资产净值中 +2 以上装备按市场价计。</div>';
        } else if (id === 'equipcheck') {
            html += gmTHead('👕', '装备检查');
            var acts = gmToolsData.actions || [], cur = acts[0] && acts[0].actionHrid || '';
            var isCombat = cur.indexOf('/actions/combat/') === 0;
            html += collRow('当前动作', cur ? (isCombat ? '战斗' : gmCnName(cur.replace('/actions/', '').replace(/_/g, ' '), '生活')) : '空闲/未知');
            var imap3 = gmTMap().itemDetailMap || {}, warns = [];
            gmEquipped.forEach(function (it) {
                var d = imap3[it.itemHrid] || {}, eq = d.equipmentDetail || {};
                var cat = String(eq.type || d.categoryHrid || '');
                var prod = /tool|milking|foraging|woodcutting|cheesesmithing|crafting|tailoring|cooking|brewing|alchemy|enhancing/.test(cat + it.itemHrid);
                if (isCombat && prod) warns.push('战斗中穿着生产装备：' + collName(it.itemHrid));
                if (!isCombat && cur && !prod && /weapon|armor|shield|helmet|boots|gloves|ring|necklace|earrings|cape|sword|bow|staff|wand|dagger|mace|spear|hammer|axe/.test(cat))
                    warns.push('生产中穿着战斗装备：' + collName(it.itemHrid));
            });
            if (!gmEquipped.length) html += gmTNoData('已穿装备');
            else if (!warns.length) html += collRow('检查结果', '✓ 装备与当前动作匹配', '#8df0a8');
            else warns.forEach(function (w) { html += '<div style="color:#ff9d9d;padding:3px 0">⚠️ ' + w + '</div>'; });
        } else if (id === 'dpsgraph') {
            html += gmTHead('📉', '伤害图表');
            html += '<canvas id="gm-dps-canvas" width="520" height="220" style="width:100%;border-radius:12px;background:rgba(255,255,255,.06)"></canvas>';
            html += collRow('采样点', gmDps.hist.length + '（每5秒输出）');
            html += collRow('峰值5秒输出', collFmt(Math.max.apply(null, gmDps.hist.map(function (x) { return x.v; }).concat([0]))), '#8df0a8');
            html += '<div class="gm-sub" style="margin-top:6px">进战斗后自动采样，透明玻璃底。</div>';
        } else if (id === 'links') {
            html += gmTHead('🔗', '工具链接');
            [['战斗模拟器', 'https://amvoidguy.github.io/MWICombatSimulatorTest/'],
             ['战斗模拟器2', 'https://shykai.github.io/mwisim.github.io/'],
             ['强化/利润计算器', 'https://mooneycalc.netlify.app/'],
             ['MWITools 原插件', 'https://greasyfork.org/zh-CN/scripts/494467-mwitools'],
             ['官方游戏', 'https://www.milkywayidle.com/']].forEach(function (l) {
                html += '<div style="padding:5px 0;border-bottom:.5px solid rgba(255,255,255,.12)">'
                    + '<a href="' + l[1] + '" target="_blank" rel="noopener" style="color:#7dc4ff;text-decoration:none">'
                    + l[0] + ' ↗</a></div>';
            });
            html += '<div class="gm-sub" style="margin-top:6px">模拟器数据导入需在模拟器站内操作；GM 内战斗日利见独立插件。</div>';
        } else if (id === 'idlenotify') {
            html += gmTHead('🔔', '空闲通知');
            html += collRow('状态', collOn.idlenotify ? '已开启' : '已关闭（默认关）', collOn.idlenotify ? '#8df0a8' : '#ff9d9d');
            html += collRow('当前队列', gmToolsData.actions ? gmToolsData.actions.length + ' 个动作' : '未知');
            html += '<button id="gm-notify-req" class="coll-chip" style="margin-top:8px">请求浏览器通知权限</button>';
            html += '<div class="gm-sub" style="margin-top:6px">队列空了弹玻璃提示条（+浏览器通知，如已授权），10分钟内不重复。游戏页打开时有效。</div>';
        }
        return html;
    }
    function collectionDispatch(obj) {
        try { gmDpsMsg(obj); } catch (e) {}
        if (obj && obj.type === 'init_character_data') {
            try {
                if (obj.character && obj.character.name) window.__gmCharName = obj.character.name;
                gmToolsData.actions = obj.characterActions || gmToolsData.actions;
                gmToolsData.abilities = obj.characterAbilities || gmToolsData.abilities;
                if (Array.isArray(obj.characterItems)) {
                    gmToolsData.items = obj.characterItems;
                    gmEquipped = obj.characterItems.filter(function (it) {
                        return it && it.itemHrid && it.itemLocationHrid && /equipment/.test(it.itemLocationHrid);
                    });
                }
            } catch (e) {}
        }
        if (!obj || typeof obj !== 'object') return;
        try { gmSkillMsg(obj); } catch (e) {}
        if (collOn.hit || (collOn.beauty && !collOn.stage)) { try { gmBeautyScanMsg(obj, 0); } catch (e) {} }
        if (collOn.stage && obj.type && /battle|combat/i.test(obj.type)) { try { gmStageScanMsg(obj, 0); } catch (e) {} }
        var items = null;
        if (obj.type === 'init_character_data') {
            if (Array.isArray(obj.characterItems)) items = obj.characterItems;
        }
        else if (obj.type === 'character_items_updated' && Array.isArray(obj.characterItems)) items = obj.characterItems;
        if (!items) return;
        var now = {};
        items.forEach(function (it) {
            if (!it || !it.itemHrid) return;
            var k = it.itemHrid + '|' + (it.enhancementLevel || 0);
            now[k] = (now[k] || 0) + (it.count || 0);
            collInvNames[k] = collName(it.itemHrid);
        });
        if (collInv && (collOn.profit || collOn.chest)) {
            var keys = {};
            Object.keys(now).forEach(function (k) { keys[k] = 1; });
            Object.keys(collInv).forEach(function (k) { keys[k] = 1; });
            var changed = false;
            var deltas = {};
            Object.keys(keys).forEach(function (k) { deltas[k] = (now[k] || 0) - (collInv[k] || 0); });
            Object.keys(keys).forEach(function (k) {
                var d = (now[k] || 0) - (collInv[k] || 0);
                if (!d) return;
                var hrid = k.split('|')[0];
                if (collOn.profit) {
                    if (!collProfit.rows[k]) collProfit.rows[k] = { name: collInvNames[k] || collName(hrid), count: 0, value: 0 };
                    if (d > 0) {
                        var v = hrid === '/items/coin' ? d : collPrice(hrid, 'bid') * 0.96 * d;
                        collProfit.income += v;
                        collProfit.rows[k].count += d; collProfit.rows[k].value += v;
                    } else {
                        var v2 = collPrice(hrid, 'ask') * (-d);
                        collProfit.cost += v2;
                        collProfit.rows[k].count += d; collProfit.rows[k].value -= v2;
                    }
                    changed = true;
                }
            });
            if (changed) collSaveProfit();
            // 开箱记录：箱子类物品减少，产出按本轮正增量估值
            if (collOn.chest) {
                var gainValue = 0;
                Object.keys(deltas).forEach(function (k) {
                    if (deltas[k] > 0) {
                        var pp2 = k.split('|'), h2 = pp2[0];
                        // 排除强化升级转入的件（同物品低强化有减少）和箱子本身
                        if (/(chest|box|crate)/.test(h2)) return;
                        if (+pp2[1] > 0 && deltas[h2 + '|' + (+pp2[1] - 1)] < 0) return;
                        gainValue += h2 === '/items/coin' ? deltas[k] : collPrice(h2, 'bid') * 0.96 * deltas[k];
                    }
                });
                Object.keys(deltas).forEach(function (k) {
                    var h3 = k.split('|')[0];
                    if (deltas[k] < 0 && /(chest|box|crate)/.test(h3)) {
                        collChest.total += -deltas[k];
                        collChest.value += gainValue;
                        collChest.log.unshift({ t: Date.now(), name: collName(h3), count: -deltas[k], value: gainValue });
                    }
                });
                if (collChest.log.length > 50) collChest.log.length = 50;
            }
            if (collOn.chest) collSaveBatch2();
        }
        if (obj.type === 'init_character_data' && collOn.offline && !collOffline) collOfflineDiff(now);
        collInv = now;
        if (collOn.offline) collSaveSnapshot(now);
        // 资产走势快照（最多10分钟一条，保留7天）
        if (collOn.trend) {
            var lastSnap = collTrend[collTrend.length - 1];
            if (!lastSnap || Date.now() - lastSnap.t > 10 * 60 * 1000) {
                collTrend.push({ t: Date.now(), v: collNetWorth(now) });
                collTrend = collTrend.filter(function (x) { return Date.now() - x.t < 7 * 24 * 3600 * 1000; });
                collSaveBatch2();
            }
        }
        collRenderThrottled();
    }
    window.__mwiCollectionDispatch = function (obj) {
        try { collectionDispatch(obj); } catch (e) { /* 单模块异常不拖垮框架 */ }
        try { gmTrackerMsg(obj); } catch (e) {}
    };

    // ---- 简洁界面 ----
    var collPanel = null, collBody = null, collLastRender = 0, collView = 'modules';
    function collRenderThrottled() {
        if (!collPanel || collPanel.style.display !== 'block') return;
        var now = Date.now();
        if (now - collLastRender < 2000) return;
        collLastRender = now;
        collRender();
    }
    function collRow(label, value, color) {
        return '<div style="display:flex;justify-content:space-between;padding:3px 2px;border-bottom:1px solid rgba(170,190,255,.18)">'
            + '<span>' + label + '</span><b style="color:' + (color || '#eef2ff') + '">' + value + '</b></div>';
    }
    function collRender() {
        if (!collBody) return;
        try { collRenderInner(); } catch (e) {
            collBody.innerHTML = '<div style="color:#ff9d9d">这个模块出错了，已隔离，不影响其他功能。</div>'
                + '<button data-coll-view="modules" class="coll-chip" style="margin-top:8px">返回模块列表</button>';
            var bb = collBody.querySelector('[data-coll-view]');
            if (bb) bb.onclick = function () { collView = 'modules'; collRender(); };
        }
    }
    function collRenderInner() {
        if (collPanel) collPanel.className = 'gm-panel' + (collView === 'modules' ? '' : ' gm-detail-mode');
        var html = '';
        if (collView === 'modules') {
            html += '<div class="gm-title">GM <span style="font-size:11px;color:#8df0a8;font-weight:700">v' + GM_VERSION + '</span></div>';
            COLL_GROUPS.forEach(function (g) {
                html += '<div class="gm-group-name">' + g.name + '</div>';
                g.ids.forEach(function (id) {
                    var m = null;
                    COLL_MODULES.forEach(function (x) { if (x.id === id) m = x; });
                    if (!m) return;
                    var on = !!collOn[id];
                    var canOpen = COLL_VIEWS[id] && on;
                    html += '<div class="gm-row' + (on ? '' : ' gm-off') + '">'
                        + '<span class="gm-icon"' + (canOpen ? ' data-coll-view="' + id + '"' : '') + '>'
                        + (COLL_ICONS[id] || '•') + '</span>'
                        + '<span class="gm-row-main"' + (canOpen ? ' data-coll-view="' + id + '"' : '') + '>'
                        + '<span class="gm-card-name">' + m.name + '</span>'
                        + '<span class="gm-card-desc">' + m.desc + '</span></span>'
                        + '<button data-coll-toggle="' + id + '" class="gm-switch' + (on ? ' gm-switch-on' : '') + '" aria-label="开关"><span></span></button>'
                        + '</div>';
                });
            });
            html += '<div class="gm-sub" style="margin-top:8px">分赃 / 出警 / 升级在游戏「交战」标签旁边点；关掉的模块不运行。</div>';
        } else if (collView === 'profit') {
            var mins = Math.max((Date.now() - collProfit.start) / 60000, 0.01);
            var net = collProfit.income - collProfit.cost;
            var perHour = net / (mins / 60);
            html += '<div style="font-weight:700;margin-bottom:6px">利润预测 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += collRow('统计时长', mins.toFixed(1) + ' 分钟');
            html += collRow('掉落收入（扣4%税）', '+' + collFmt(collProfit.income), '#8df0a8');
            html += collRow('消耗成本', '-' + collFmt(collProfit.cost), '#ff9d9d');
            html += collRow('净利润', collFmt(net), net >= 0 ? '#8df0a8' : '#ff9d9d');
            html += collRow('时均利润', collFmt(perHour) + ' / 小时');
            html += '<div style="text-align:center;margin:8px 0"><div style="color:rgba(205,216,255,.62);font-size:11px">预测日入</div>'
                + '<div style="font-size:17px;font-weight:800;color:#f2d38a">' + collFmt(perHour * 24) + '</div>'
                + '<div style="color:rgba(205,216,255,.62);font-size:11px">金币 / 天' + (mins < 10 ? '（样本不足10分钟，波动大）' : '') + '</div></div>';
            Object.keys(collProfit.rows).map(function (k) { return collProfit.rows[k]; })
                .sort(function (a, b) { return Math.abs(b.value) - Math.abs(a.value); }).slice(0, 10)
                .forEach(function (r) {
                    html += collRow((r.count >= 0 ? '＋' : '－') + gmCnName(r.name, '未知物品') + ' ×' + Math.abs(r.count),
                        collFmt(r.value), r.value >= 0 ? '#8df0a8' : '#ff9d9d');
                });
            html += '<button id="coll-profit-reset" class="coll-chip" style="margin-top:8px">重置统计</button>';
        } else if (collView === 'worth') {
            html += '<div style="font-weight:700;margin-bottom:6px">资产净值 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            if (!collInv) html += '<div style="color:#f2d38a">还没读到库存：刷新游戏页后看。</div>';
            else {
                var total = 0, rows = [];
                Object.keys(collInv).forEach(function (k) {
                    var hrid = k.split('|')[0];
                    var v = collPrice(hrid, 'bid') * collInv[k];
                    total += v;
                    if (v > 0) rows.push({ name: collInvNames[k] || collName(hrid), count: collInv[k], value: v });
                });
                html += '<div style="text-align:center;margin:6px 0"><div style="color:rgba(205,216,255,.62);font-size:11px">库存总估值（买单价）</div>'
                    + '<div style="font-size:17px;font-weight:800;color:#f2d38a">' + collFmt(total) + '</div></div>';
                rows.sort(function (a, b) { return b.value - a.value; }).slice(0, 12).forEach(function (r) {
                    html += collRow(gmCnName(r.name, '未知物品') + ' ×' + r.count.toLocaleString(), collFmt(r.value));
                });
            }
        } else if (collView === 'trend') {
            html += '<div style="font-weight:700;margin-bottom:6px">资产走势 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            if (collTrend.length < 2) html += '<div style="color:#f2d38a">快照积累中（每10分钟一条），过会儿再看。</div>';
            else {
                var cur = collTrend[collTrend.length - 1].v;
                var ago = function (ms) {
                    var target = Date.now() - ms, best = collTrend[0];
                    collTrend.forEach(function (x) { if (x.t <= target) best = x; });
                    return best.v;
                };
                var d24 = cur - ago(24 * 3600 * 1000), d7 = cur - collTrend[0].v;
                html += collRow('当前净值', collFmt(cur), '#ffe9a8');
                html += collRow('近24小时', (d24 >= 0 ? '+' : '') + collFmt(d24), d24 >= 0 ? '#8df0a8' : '#ff9d9d');
                html += collRow('记录期内', (d7 >= 0 ? '+' : '') + collFmt(d7), d7 >= 0 ? '#8df0a8' : '#ff9d9d');
                html += '<div style="color:rgba(205,216,255,.62);font-size:11px;margin-top:6px">共 ' + collTrend.length + ' 个快照，保留7天。</div>';
                collTrend.slice(-8).reverse().forEach(function (x) {
                    html += collRow(new Date(x.t).toLocaleString(), collFmt(x.v));
                });
            }
        } else if (collView === 'chest') {
            html += '<div style="font-weight:700;margin-bottom:6px">开箱记录 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += collRow('累计开箱', collChest.total);
            html += collRow('产出估值(扣4%税)', collFmt(collChest.value), '#8df0a8');
            html += collRow('平均每箱', collChest.total ? collFmt(collChest.value / collChest.total) : '-');
            collChest.log.slice(0, 15).forEach(function (x) {
                html += collRow(new Date(x.t).toLocaleTimeString() + ' ' + gmCnName(x.name, '未知物品') + ' ×' + x.count, collFmt(x.value), '#8df0a8');
            });
            html += '<button id="coll-chest-reset" class="coll-chip" style="margin-top:8px">清空记录</button>';
        } else if (collView === 'lifeprofit') {
            html += '<div style="font-weight:700;margin-bottom:6px">生活利润 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += '<input id="coll-life-q" placeholder="按技能/行动名筛选（如 挤奶）" value="' + (window.__collLifeQ || '') + '" '
                + 'style="width:100%;box-sizing:border-box;background:rgba(30,40,84,.6);color:#eef2ff;border:1px solid rgba(170,190,255,.4);border-radius:8px;padding:5px 8px;font-size:12.5px;margin-bottom:8px">';
            var lq = (window.__collLifeQ || '').trim().toLowerCase();
            var lrows = collLifeProfitRows().filter(function (r) {
                return !lq || r.name.toLowerCase().indexOf(lq) > -1 || r.skill.toLowerCase().indexOf(lq) > -1;
            });
            if (!lrows.length) html += '<div style="color:#f2d38a">没算出行动数据：等市场价拉到、刷新游戏页后再看；或换个筛选词。</div>';
            lrows.slice(0, 25).forEach(function (r) {
                html += '<div style="padding:4px 0;border-bottom:1px solid rgba(170,190,255,.18)"><div>' + r.name
                    + (r.skill ? ' <span style="color:rgba(205,216,255,.62);font-size:11px">' + r.skill + '</span>' : '') + '</div>'
                    + '<div style="color:rgba(205,216,255,.62);font-size:12px">时均 <b style="color:' + (r.perHour >= 0 ? '#8df0a8' : '#ff9d9d') + '">'
                    + collFmt(r.perHour) + '</b> · 单次 ' + collFmt(r.net) + ' · ' + r.sec.toFixed(0) + '秒/次'
                    + (r.priced ? '' : ' · 部分无价(估算)') + '</div></div>';
            });
            html += '<div style="color:rgba(205,216,255,.62);font-size:11px;margin-top:6px">按官方行动数据+市场价估算（产出扣4%税），未计茶/工具/效率加成，实际更高。</div>';
        } else if (collView === 'offline') {
            html += '<div style="font-weight:700;margin-bottom:6px">离线统计 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            if (!collOffline) html += '<div style="color:#f2d38a">暂无离线数据：关掉游戏10分钟以上再回来，这里显示离线增减。快照已在记录中。</div>';
            else {
                html += collRow('离线时长', collOffline.gapMin >= 60
                    ? (collOffline.gapMin / 60).toFixed(1) + ' 小时' : collOffline.gapMin.toFixed(0) + ' 分钟');
                html += collRow('获得估值(扣4%税)', '+' + collFmt(collOffline.income), '#8df0a8');
                html += collRow('消耗估值', '-' + collFmt(collOffline.cost), '#ff9d9d');
                html += collRow('净增', collFmt(collOffline.income - collOffline.cost), '#ffe9a8');
                collOffline.rows.forEach(function (r) {
                    html += collRow((r.count >= 0 ? '＋' : '－') + gmCnName(r.name, '未知物品') + ' ×' + Math.abs(r.count).toLocaleString(),
                        collFmt(r.value), r.value >= 0 ? '#8df0a8' : '#ff9d9d');
                });
            }
        } else if (collView === 'chestexp') {
            html += '<div style="font-weight:700;margin-bottom:6px">开箱期望 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            var cerows = collChestExpRows();
            if (!cerows.length) html += '<div style="color:#f2d38a">没读到箱子数据：刷新游戏页、等市场价拉到后再看。</div>';
            cerows.slice(0, 30).forEach(function (r) {
                html += '<div style="padding:4px 0;border-bottom:1px solid rgba(170,190,255,.18)"><div>' + r.name + '</div>'
                    + '<div style="color:rgba(205,216,255,.62);font-size:12px">'
                    + (r.hasDrops
                        ? '期望 <b style="color:#f2d38a">' + collFmt(r.ev) + '</b>' + (r.priced ? '' : '(部分无价)')
                          + ' · 市价卖单 ' + (r.ask ? collFmt(r.ask) : '无')
                          + (r.diff !== null ? ' · 差 <b style="color:' + (r.diff >= 0 ? '#8df0a8' : '#ff9d9d') + '">'
                              + (r.diff >= 0 ? '+' : '') + collFmt(r.diff) + '</b>' : '')
                        : '官方数据未公开掉落表，仅市价：卖单 ' + (r.ask ? collFmt(r.ask) : '无')
                          + ' / 买单 ' + (r.bid ? collFmt(r.bid) : '无'))
                    + '</div></div>';
            });
            html += '<div style="color:rgba(205,216,255,.62);font-size:11px;margin-top:6px">期望按官方掉落表×市场价估算（扣4%税），未计钥匙成本与开箱加成；差为正不等于稳赚，方差很大。</div>';
        } else if (collView === 'labyrinth') {
            html += '<div style="font-weight:700;margin-bottom:6px">迷宫/怪物数据 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += '<input id="coll-mon-q" placeholder="搜怪物名" value="' + (window.__collMonQ || '') + '" '
                + 'style="width:100%;box-sizing:border-box;background:rgba(30,40,84,.6);color:#eef2ff;border:1px solid rgba(170,190,255,.4);border-radius:8px;padding:5px 8px;font-size:12.5px;margin-bottom:8px">';
            var mq2 = (window.__collMonQ || '').trim().toLowerCase();
            var mrows = collMonsterRows().filter(function (r) {
                return !mq2 || r.name.toLowerCase().indexOf(mq2) > -1;
            });
            if (!mrows.length) html += '<div style="color:#f2d38a">没读到怪物数据：刷新游戏页后再看；或换个搜索词。</div>';
            mrows.slice(0, 25).forEach(function (r) {
                html += '<div style="padding:4px 0;border-bottom:1px solid rgba(170,190,255,.18)"><div>' + r.name
                    + (r.level !== undefined ? ' <span style="color:#f2d38a;font-size:12px">等级' + r.level + '</span>' : '')
                    + (r.hp !== undefined ? ' <span style="color:rgba(205,216,255,.62);font-size:12px">血量 ' + collFmt(r.hp) + '</span>' : '') + '</div>'
                    + '<div style="color:rgba(205,216,255,.62);font-size:12px">'
                    + (r.hasDrops ? '单杀掉落期望 <b style="color:#8df0a8">' + collFmt(r.ev) + '</b>' + (r.priced ? '' : '(部分无价)')
                        + (r.dropNames ? '<br>' + r.dropNames : '')
                        : '官方数据未公开掉落表')
                    + '</div></div>';
            });
            html += '<div style="color:rgba(205,216,255,.62);font-size:11px;margin-top:6px">胜率取决于你的装备/技能/食物，官方数据算不出可靠胜率，这里给怪物属性与掉落期望作参考（估算口径：掉率×数量×买单价扣4%税）。</div>';
        } else if (collView === 'model') {
            html += '<div class="gm-detail-head">👑 官方模型 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += '<div class="gm-sub" style="margin-bottom:8px">官方套图矢量放大+光晕舞台呈现：战斗卡、战斗区域列表、区域详情弹窗三处，BOSS 金色微光，攻击时有动作。GM v' + GM_VERSION + '</div>';
            html += collRow('状态', collOn.model ? '已开启' : '已关闭（回主页打开开关）', collOn.model ? '#8df0a8' : '#ff9d9d');
            html += collRow('区域呈现', (gmModel.zoneCount || 0) + ' 处（当前页列表/弹窗）',
                (gmModel.zoneCount || 0) > 0 ? '#8df0a8' : '#f2d38a');
            html += '<div class="gm-sub" style="margin-top:8px">在战斗区域页打开本页看计数：大于 0 说明区域官方模型已呈现；为 0 截图发我排查。</div>';
        } else if (collView === 'hit') {
            html += '<div class="gm-detail-head">🎯 HIT连线 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += '<div class="gm-sub" style="margin-bottom:8px">独立常开（默认开），不依赖战斗美化/战斗动画。攻击我方蓝线、暴击金线、敌方打我红线、治疗绿线，粗线+辉光+命中爆闪。GM v' + GM_VERSION + '</div>';
            html += collRow('状态', collOn.hit ? '已开启（进战斗自动画线）' : '已关闭（回主页打开开关）', collOn.hit ? '#8df0a8' : '#ff9d9d');
            html += '<button id="coll-hit-preview" class="coll-chip" style="margin-top:10px">▶ 预览连线</button>';
        } else if (collView === 'beauty') {
            html += '<div class="gm-detail-head">✨ 战斗美化 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += '<div class="gm-sub" style="margin-bottom:8px">HIT 连线（我方蓝/暴击金/敌方红/治疗绿，线宽随伤害，命中才爆粒子+数字）、技能播报带施法者「谁 · 技能」、受击变色震动、血条延迟、死亡倒下、未命中/状态飘字。进战斗自动生效。</div>';
            html += gmOfficialStrip();
            html += collRow('状态', collOn.beauty ? '已开启' : '已关闭（回主页打开开关）', collOn.beauty ? '#8df0a8' : '#ff9d9d');
            html += '<button id="coll-beauty-preview" class="coll-chip" style="margin-top:10px">▶ 预览特效</button>';
        } else if (collView === 'stage') {
            html += '<div class="gm-detail-head">🎭 战斗动画 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += '<div class="gm-sub" style="margin-bottom:8px">真实单位卡片直接动起来：攻击冲刺+HIT 连线命中、受击闪红后退、暴击震动、血条延迟、死亡倒下、待机微浮、技能播报带施法者；没有覆盖层。</div>';
            html += gmOfficialStrip();
            html += collRow('状态', collOn.stage ? '已开启（进战斗卡片自动动起来）' : '已关闭（回主页打开开关）', collOn.stage ? '#8df0a8' : '#ff9d9d');
            html += '<button id="coll-stage-preview" class="coll-chip" style="margin-top:10px">▶ 预览动画</button>';
        } else if (collView === 'dps') {
            var dsec = Math.max((Date.now() - gmDps.start) / 1000, 1);
            html += '<div class="gm-detail-head">⚔️ 战斗统计 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += collRow('统计时长', (dsec / 60).toFixed(1) + ' 分钟 · ' + gmDps.battles + ' 场');
            html += collRow('总输出', collFmt(gmDps.dealt), '#8df0a8');
            html += collRow('DPS（每秒输出）', collFmt(gmDps.dealt / dsec), '#8df0a8');
            html += collRow('总承伤', collFmt(gmDps.taken), '#ff9d9d');
            html += collRow('总治疗', collFmt(gmDps.healed));
            html += collRow('击杀', gmDps.kills);
            html += '<button id="coll-dps-reset" class="coll-chip" style="margin-top:8px">重置统计</button>';
        } else if (collView === 'gearscore') {
            var gs = gmGearScoreRows();
            html += '<div class="gm-detail-head">🛡️ 装备评分 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            if (!gs.rows.length) html += '<div style="color:#f2d38a">还没读到已穿装备：刷新游戏页后看。</div>';
            else {
                html += collRow('总评分', collFmt(gs.total), '#ffe9a8');
                gs.rows.forEach(function (r) {
                    html += collRow(gmCnName(r.name, '未知装备') + (r.enh ? ' +' + r.enh : ''), collFmt(r.score));
                });
                html += '<div class="gm-sub" style="margin-top:6px">评分=装备战斗属性绝对值之和×(1+0.1×强化等级)，自研口径，仅供横向对比。</div>';
            }
        } else if (collView === 'marketavg') {
            html += '<div class="gm-detail-head">🏷️ 市场均价 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += '<input id="coll-mkt-q" placeholder="搜物品名（如 牛奶）" value="' + (window.__collMktQ || '') + '" '
                + 'style="width:100%;box-sizing:border-box;background:rgba(255,255,255,.08);color:#fff;border:.5px solid rgba(255,255,255,.2);border-radius:10px;padding:6px 9px;font-size:12.5px;margin-bottom:8px">';
            var mq3 = (window.__collMktQ || '').trim().toLowerCase();
            var mktRows = [];
            try {
                var mm = (marketData && marketData.market) || {};
                Object.keys(mm).forEach(function (name) {
                    var cn = gmCnName(name, name);
                    if (mq3 && cn.toLowerCase().indexOf(mq3) < 0 && name.toLowerCase().indexOf(mq3) < 0) return;
                    var e = mm[name] || {};
                    if (!(e.bid > 0) && !(e.ask > 0)) return;
                    mktRows.push({ name: cn, bid: e.bid, ask: e.ask });
                });
            } catch (e) {}
            mktRows.sort(function (a, b) { return (b.ask || 0) - (a.ask || 0); });
            if (!mktRows.length) html += '<div style="color:#f2d38a">没读到市场价或无匹配：等市场价拉到、换个词。</div>';
            mktRows.slice(0, 25).forEach(function (r) {
                var avg = (r.bid > 0 && r.ask > 0) ? (r.bid + r.ask) / 2 : (r.ask || r.bid);
                html += collRow(r.name, '买 ' + (r.bid > 0 ? collFmt(r.bid) : '-') + ' · 卖 ' + (r.ask > 0 ? collFmt(r.ask) : '-') + ' · 均 ' + collFmt(avg));
            });
            html += '<div class="gm-sub" style="margin-top:6px">均价=(最高买单+最低卖单)/2，官方市场数据。</div>';
        } else if (['actiontime','invtools','consumtips','iconbadge','markettools','skillbook','enhancesim','equipcheck','dpsgraph','links','idlenotify'].indexOf(collView) > -1) {
            html += gmToolsDetail(collView);
        } else if (collView === 'skillring') {
            html += '<div class="gm-detail-head">⭕ 技能进度圈 <button data-coll-view="modules" class="coll-chip" style="float:right">返回</button></div>';
            html += '<div class="gm-sub" style="margin-bottom:8px">左侧技能栏折叠时，每个生活技能图标旁显示小圆圈进度+百分比，不用展开看；展开时官方已显示百分比，小圆圈自动隐藏。战斗技能分类多，不加。GM v' + GM_VERSION + '</div>';
            html += collRow('状态', collOn.skillring ? '已开启' : '已关闭（回主页打开开关）', collOn.skillring ? '#8df0a8' : '#ff9d9d');
            html += collRow('已挂小圆圈', (gmRing.count || 0) + ' 个（折叠状态下）', (gmRing.count || 0) > 0 ? '#8df0a8' : '#f2d38a');
            html += collRow('经验数据来源', gmRing.src || '无');
            GM_LIFE_SKILLS.forEach(function (d) {
                var inf = gmSkillPct(d[0]);
                html += collRow(d[1], inf ? ('等级' + inf.level + ' · ' + inf.pct.toFixed(2) + '%') : '暂无数据', inf ? null : '#f2d38a');
            });
            html += '<div class="gm-sub" style="margin-top:8px">折叠侧栏后打开本页看计数：大于 0 说明已挂上；为 0 截图发我排查。百分比按官方经验表计算，获得经验后自动更新。</div>';
        }
        collBody.innerHTML = html;
        collBody.querySelectorAll('[data-coll-toggle]').forEach(function (b) {
            b.onclick = function () {
                var id = b.getAttribute('data-coll-toggle');
                collOn[id] = !collOn[id];
                collSave(); collApplyVisibility(); collApplyHit(id === 'hit' && collOn.hit); collApplyModel(); gmRingApply(); collApplyBeauty(id === 'beauty' && collOn.beauty); collApplyStage(id === 'stage' && collOn.stage); gmBadgeApply(); collRender();
            };
        });
        collBody.querySelectorAll('[data-coll-view]').forEach(function (b) {
            b.onclick = function () { collView = b.getAttribute('data-coll-view'); collRender(); };
        });
        var lqEl = document.getElementById('coll-life-q');
        if (lqEl) lqEl.oninput = function () { window.__collLifeQ = lqEl.value; collRender();
            var nq2 = document.getElementById('coll-life-q'); if (nq2) { nq2.focus(); nq2.setSelectionRange(nq2.value.length, nq2.value.length); } };
        var monEl = document.getElementById('coll-mon-q');
        if (monEl) monEl.oninput = function () { window.__collMonQ = monEl.value; collRender();
            var nq3 = document.getElementById('coll-mon-q'); if (nq3) { nq3.focus(); nq3.setSelectionRange(nq3.value.length, nq3.value.length); } };
        var mktEl = document.getElementById('coll-mkt-q');
        if (mktEl) mktEl.oninput = function () { window.__collMktQ = mktEl.value; collRender();
            var nq4 = document.getElementById('coll-mkt-q'); if (nq4) { nq4.focus(); nq4.setSelectionRange(nq4.value.length, nq4.value.length); } };
        var dpsReset = document.getElementById('coll-dps-reset');
        if (dpsReset) dpsReset.onclick = function () {
            gmDps = { start: Date.now(), dealt: 0, taken: 0, healed: 0, kills: 0, battles: 0, mHP: gmDps.mHP, pHP: gmDps.pHP };
            collRender();
        };
        var cr = document.getElementById('coll-chest-reset');
        if (cr) cr.onclick = function () { collChest = { total: 0, value: 0, log: [] }; collSaveBatch2(); collRender(); };
        var hp2 = document.getElementById('coll-hit-preview');
        if (hp2) hp2.onclick = function () { if (collOn.hit) gmBeautyPreview(); };
        var bp = document.getElementById('coll-beauty-preview');
        if (bp) bp.onclick = function () { if (collOn.beauty) gmBeautyPreview(); };
        var sp = document.getElementById('coll-stage-preview');
        if (sp) sp.onclick = function () { if (collOn.stage) gmStagePreview(); };

        collBody.querySelectorAll('[data-gm-sort]').forEach(function (b) {
            b.onclick = function () { window.__gmInvSort = b.getAttribute('data-gm-sort'); collRender(); };
        });
        var gmMq = document.getElementById('gm-mkt-q');
        if (gmMq) gmMq.oninput = function () { window.__gmMktQ = gmMq.value; collRender();
            var nq5 = document.getElementById('gm-mkt-q'); if (nq5) { nq5.focus(); nq5.setSelectionRange(nq5.value.length, nq5.value.length); } };
        var gmFp = document.getElementById('gm-fill-p');
        if (gmFp) gmFp.oninput = function () { window.__gmFillP = gmFp.value; collRender();
            var nq6 = document.getElementById('gm-fill-p'); if (nq6) { nq6.focus(); } };
        var gmNr = document.getElementById('gm-notify-req');
        if (gmNr) gmNr.onclick = function () {
            if (window.Notification && Notification.requestPermission) Notification.requestPermission();
        };
        var gmCv = document.getElementById('gm-dps-canvas');
        if (gmCv && gmCv.getContext) {
            var ctx = gmCv.getContext('2d'), hist = gmDps.hist;
            ctx.clearRect(0, 0, 520, 220);
            if (hist.length > 1) {
                var mx = Math.max.apply(null, hist.map(function (x) { return x.v; }).concat([1]));
                ctx.beginPath();
                hist.forEach(function (pt, i) {
                    var x = 10 + i * 500 / (hist.length - 1), y = 205 - pt.v / mx * 185;
                    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                });
                ctx.strokeStyle = '#30d158'; ctx.lineWidth = 3; ctx.stroke();
                ctx.lineTo(510, 210); ctx.lineTo(10, 210); ctx.closePath();
                ctx.fillStyle = 'rgba(48,209,88,.22)'; ctx.fill();
            } else {
                ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.font = '24px sans-serif';
                ctx.fillText('进战斗后开始采样', 150, 115);
            }
        }
        var resetBtn = document.getElementById('coll-profit-reset');
        if (resetBtn) resetBtn.onclick = function () {
            collProfit = { start: Date.now(), income: 0, cost: 0, rows: {} };
            collSaveProfit(); collRender();
        };
    }
    function collApplyVisibility() {
        var map = { loot: '.Button_battlePlayerLoot__custom', food: '.Button_battlePlayerFood__custom',
                    levelup: '.Button_battleLevelUp__custom' };
        Object.keys(map).forEach(function (id) {
            document.querySelectorAll(map[id]).forEach(function (el) {
                el.style.display = collOn[id] ? 'flex' : 'none';
            });
        });
    }
    function initCollectionUI() {
        var build = function () {
            if (!document.body) { setTimeout(build, 300); return; }
            if (document.getElementById('mwi-collection-btn')) return;
            var style = document.createElement('style');
            style.textContent = [
                /* 苹果透明玻璃：半透明磨砂+细描边+克制阴影 */
                '@keyframes gmPanelIn{0%{opacity:0;transform:translateY(8px) scale(.98)}100%{opacity:1;transform:none}}',
                '.gm-btn{position:fixed;right:10px;top:64px;z-index:99999;cursor:pointer;width:30px;height:30px;',
                'border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:600;',
                'color:#fff;letter-spacing:.3px;background:rgba(58,58,64,.55);',
                'border:.5px solid rgba(255,255,255,.28);box-shadow:0 4px 16px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.25);',
                'backdrop-filter:blur(16px) saturate(1.6);-webkit-backdrop-filter:blur(16px) saturate(1.6);',
                'user-select:none;-webkit-user-select:none;touch-action:none;font-family:-apple-system,system-ui,sans-serif}',
                '.gm-btn:active{transform:scale(.92);background:rgba(90,90,98,.6)}',
                '.gm-panel{position:fixed;right:8px;top:104px;z-index:99999;width:80vw;max-width:300px;',
                'background:linear-gradient(165deg,rgba(52,52,58,.68),rgba(30,30,34,.66));',
                'animation:gmPanelIn .24s cubic-bezier(.2,.9,.3,1);',
                'color:#f5f5f7;border:.5px solid rgba(255,255,255,.2);border-radius:18px;',
                'padding:14px 14px 10px;font-size:12.5px;line-height:1.4;display:none;max-height:74vh;overflow:auto;',
                'box-shadow:0 16px 44px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.16);',
                'backdrop-filter:blur(26px) saturate(1.7);-webkit-backdrop-filter:blur(26px) saturate(1.7);',
                'font-family:-apple-system,system-ui,sans-serif;scrollbar-width:none}',
                '.gm-panel::-webkit-scrollbar{display:none}',
                '.gm-title{font-size:15px;font-weight:600;letter-spacing:.2px;text-align:left;padding:0 2px 10px;color:#fff;',
                'border-bottom:.5px solid rgba(255,255,255,.14)}',
                '.gm-sub{color:rgba(235,235,245,.6);font-size:10.5px}',
                '.gm-group-name{font-size:10.5px;font-weight:600;color:rgba(235,235,245,.55);margin:13px 2px 4px;letter-spacing:1.2px}',
                '.gm-row{display:flex;align-items:center;gap:9px;min-height:38px;padding:4px 2px;border-radius:10px;',
                'border-bottom:.5px solid rgba(255,255,255,.09);transition:background .15s}',
                '.gm-row:active{background:rgba(255,255,255,.09)}',
                '.gm-row.gm-off{opacity:.45}',
                '.gm-icon{width:27px;height:27px;flex:none;font-size:14px;display:flex;align-items:center;justify-content:center;cursor:pointer;',
                'border-radius:8px;background:rgba(255,255,255,.1);border:.5px solid rgba(255,255,255,.14)}',
                '.gm-row-main{flex:1;min-width:0;display:flex;flex-direction:column;cursor:pointer}',
                '.gm-card-name{font-size:13px;font-weight:500;line-height:1.3;color:#fff}',
                '.gm-card-desc{font-size:10px;color:rgba(235,235,245,.55);line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
                '.gm-switch{width:40px;height:24px;flex:none;border-radius:999px;border:none;cursor:pointer;padding:2px;',
                'background:rgba(120,120,128,.36);transition:background .22s;display:inline-flex;justify-content:flex-start}',
                '.gm-switch span{width:20px;height:20px;border-radius:50%;background:#fff;display:block;',
                'box-shadow:0 2px 6px rgba(0,0,0,.3);transition:transform .22s cubic-bezier(.2,.9,.3,1)}',
                '.gm-switch-on{background:#30d158}',
                '.gm-switch-on span{transform:translateX(16px)}',
                '.gm-detail-head{font-size:14px;font-weight:600;margin-bottom:8px;padding-bottom:7px;color:#fff;',
                'border-bottom:.5px solid rgba(255,255,255,.14)}',
                '.gm-panel.gm-detail-mode{width:80vw;max-width:300px;padding:13px 14px;font-size:12.5px;line-height:1.5}',
                '.gm-alert{position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top,0px) + 8px);',
                'z-index:100000;max-width:92vw;padding:7px 14px;border-radius:999px;font-size:11.5px;font-weight:600;color:#fff;',
                'background:rgba(44,44,48,.68);border:.5px solid rgba(255,255,255,.22);',
                'box-shadow:0 8px 24px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.2);',
                'backdrop-filter:blur(20px) saturate(1.6);-webkit-backdrop-filter:blur(20px) saturate(1.6);',
                'font-family:-apple-system,system-ui,sans-serif;text-align:left;line-height:1.4}',
                '.coll-chip{background:rgba(255,255,255,.14);color:#fff;border:.5px solid rgba(255,255,255,.22);',
                'border-radius:999px;padding:4px 13px;cursor:pointer;font-size:11.5px;font-weight:600}',
                '.coll-chip:active{background:rgba(255,255,255,.26)}'
            ].join('');
            document.head.appendChild(style);
            var btn = document.createElement('div');
            btn.id = 'mwi-collection-btn';
            btn.textContent = 'GM';
            btn.className = 'gm-btn';
            collPanel = document.createElement('div');
            collPanel.className = 'gm-panel';
            collBody = document.createElement('div');
            collPanel.appendChild(collBody);
            /* GM 入口固定在昵称左边，小尺寸不挡按钮；找不到昵称兜底右上小按钮 */
            var gmPinBtn = function () {
                try {
                    var name = window.__gmCharName;
                    var target = null;
                    if (name) {
                        var els = document.querySelectorAll('div,span');
                        for (var i = 0; i < els.length; i++) {
                            var el = els[i];
                            if (el.children.length === 0 && el.textContent.trim() === name) {
                                var r = el.getBoundingClientRect();
                                if (r.top > 0 && r.top < 180 && r.width > 10 &&
                                    (!target || r.top < target.top - 4 || (Math.abs(r.top - target.top) <= 4 && r.left > target.left))) target = r;
                            }
                        }
                    }
                    if (target) {
                        btn.style.left = Math.max(4, target.left - 38) + 'px';
                        btn.style.top = Math.max(4, target.top + target.height / 2 - 15) + 'px';
                        btn.style.right = 'auto'; btn.style.bottom = 'auto';
                        collPanel.style.top = (target.bottom + 44) + 'px';
                        collPanel.style.right = '8px'; collPanel.style.left = 'auto'; collPanel.style.bottom = 'auto';
                    } else {
                        btn.style.left = 'auto'; btn.style.right = '10px';
                        btn.style.top = '64px'; btn.style.bottom = 'auto';
                        collPanel.style.top = '104px'; collPanel.style.right = '8px';
                        collPanel.style.left = 'auto'; collPanel.style.bottom = 'auto';
                    }
                } catch (e) {}
            };
            btn.addEventListener('click', function () {
                collPanel.style.display = collPanel.style.display === 'block' ? 'none' : 'block';
                if (collPanel.style.display === 'block') { collLastRender = Date.now(); collRender(); }
            });
            gmPinBtn();
            setInterval(gmPinBtn, 1500);
            document.body.appendChild(collPanel);
            document.body.appendChild(btn);
            collApplyVisibility(); collApplyHit(); collApplyBeauty(); collApplyStage(); collApplyModel(); gmRingApply();
            setInterval(collApplyVisibility, 1500);
            setInterval(collRenderThrottled, 2000);
            };
        build();
    }


    hookWS();
    initFloatingWindow();
    initCollectionUI();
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
        updateFloatingStatus();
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
                alert('无法获取市场数据');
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
            return "0秒";
        }
        if (seconds < 3600) {
            let minutes = Math.floor(seconds / 60);
            let secs = seconds % 60;
            return `${minutes}分${secs}秒`;
        } else if (seconds < 86400) {
            let hours = Math.floor(seconds / 3600);
            let minutes = Math.floor((seconds % 3600) / 60);
            return `${hours}小时${minutes}分`;
        } else {
            let days = Math.floor(seconds / 86400);
            let hours = Math.floor((seconds % 86400) / 3600);
            return `${days}天${hours}小时`;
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
            if (window.__mwiCollectionDispatch) window.__mwiCollectionDispatch(obj);
            if (obj && obj.type === "new_battle") {
                if (window.__edibleMsgCounts) window.__edibleMsgCounts.battle++;
                if (!window.__mwiCollOn || window.__mwiCollOn('loot') || window.__mwiCollOn('food') || window.__mwiCollOn('levelup')) processCombatConsumables(obj);
                try { gmLevelUpRefresh(); } catch (e) {}
                updateFloatingStatus();
            } else if (obj && obj.type === "init_character_data") {
                if (window.__edibleMsgCounts) window.__edibleMsgCounts.init++;
                now_battle_map = undefined;
                battleDifficultyTier = undefined;
                processCombatConsumablesRunCount = 0;
                needTestFood = true;
                if (!window.__mwiCollOn || window.__mwiCollOn('loot') || window.__mwiCollOn('food') || window.__mwiCollOn('levelup')) processCharacterData(obj);
                refreshItemIconUrl();
                addBattlePlayerLootButton();
                addBattlePlayerFoodButton();
                addBattlePlayerLevelUpButton();
                updateFloatingStatus();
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
    // 「升级」：抓自己的技能等级/总经验作基准
    try { setSkillBase(currentPlayerName, extractSkillData(init_character_data)); } catch (e) {}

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

        // 「升级」：玩家对象里若带绝对等级/总经验就更新基准；再记本场已获基线
        try {
            const absSkills = extractSkillData(player);
            if (Object.keys(absSkills).length > 0 && !skillStateByPlayer[playerName]) {
                setSkillBase(playerName, absSkills);
            }
            updateSkillGained(playerName, battlePlayerData[playerName].skillexp, obj.combatStartTime);
        } catch (e) {}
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
                        ? `${playerName} 的 ${gmCnName(itemName, '未知物品')} 只剩 ${remainingHours.toFixed(1)} 小时了`
                                : `${playerName} 的 ${gmCnName(itemName, '未知物品')} 只剩 ${remainingHours.toFixed(1)} 小时了`;
                            showToast(warningMessage, 6000);
                        }
                    });
                }
            });

            needTestFood = false;
        }
        processCombatConsumablesRunCount++;
    }



    /* ===== 生活技能进度小圆圈 + 经验实时更新（v2.23.0 绿色环绕版）=====
       数据：init_character_data 的 characterSkills 为基准，skills_updated /
       经验增量字段实时更新；百分比按官方 levelExperienceTable 计算。
       侧栏定位：按技能名文本找行容器（折叠时名字可能隐藏，仍在 DOM 里），
       行宽 >115 视为展开（官方已显示百分比）不挂徽章；战斗技能不加。 */
    var GM_LIFE_SKILLS = [
        ['milking', '挤奶', 'Milking'], ['foraging', '采摘', 'Foraging'],
        ['woodcutting', '伐木', 'Woodcutting'], ['cheesesmithing', '奶酪锻造', 'Cheesesmithing'],
        ['crafting', '制作', 'Crafting'], ['tailoring', '缝纫', 'Tailoring'],
        ['cooking', '烹饪', 'Cooking'], ['brewing', '冲泡', 'Brewing'],
        ['alchemy', '炼金', 'Alchemy'], ['enhancing', '强化', 'Enhancing']
    ];
    var gmOwnSkills = {}, gmOwnName = null;
    var gmRing = { count: 0, obs: null, timer: null, last: 0, src: '无' };
    try {
        var _os = JSON.parse(localStorage.getItem('gm_own_skills_v1') || 'null');
        if (_os && _os.skills) { gmOwnSkills = _os.skills; gmOwnName = _os.name || null; gmRing.src = '本地缓存'; }
    } catch (e) {}
    function gmOwnSave() {
        try { localStorage.setItem('gm_own_skills_v1', JSON.stringify({ name: gmOwnName, skills: gmOwnSkills, at: Date.now() })); } catch (e) {}
    }
    function gmOwnMerge(skills, src) {
        if (!skills) return false;
        var changed = false;
        Object.keys(skills).forEach(function (k) {
            var sk = skills[k]; if (!sk) return;
            var cur = gmOwnSkills[k] || {};
            if (typeof sk.experience === 'number' && (typeof cur.experience !== 'number' || sk.experience > cur.experience)) {
                cur.experience = sk.experience; changed = true;
            }
            if (typeof sk.level === 'number' && sk.level !== (cur.level || null)) { cur.level = sk.level; changed = true; }
            gmOwnSkills[k] = cur;
        });
        if (changed) { if (src) gmRing.src = src; gmOwnSave(); }
        return changed;
    }
    function gmSkillPct(id) {
        var sk = gmOwnSkills[id];
        if (!sk || typeof sk.experience !== 'number' || !Array.isArray(xp_table)) return null;
        var lvl = levelFromExperience(sk.experience);
        if (lvl === null || lvl === undefined) lvl = sk.level;
        if (!lvl) return null;
        var cur = xp_table[lvl], nxt = xp_table[lvl + 1];
        if (typeof cur !== 'number' || typeof nxt !== 'number' || nxt <= cur) return null;
        var pct = (sk.experience - cur) / (nxt - cur) * 100;
        return { level: lvl, pct: Math.max(0, Math.min(100, pct)) };
    }
    function gmSkillMsg(obj) {
        var changed = false;
        try {
            if (obj.type === 'init_character_data') {
                if (obj.character && obj.character.name) gmOwnName = obj.character.name;
                changed = gmOwnMerge(extractSkillData(obj), '初始化数据') || changed;
            } else if (obj.type && /skill/i.test(obj.type)) {
                changed = gmOwnMerge(extractSkillData(obj), '技能更新消息') || changed;
            }
            var gainSrcs = [obj.experienceGains, obj.skillExperienceGains, obj.gainedExperienceMap,
                obj.endCharacterAction && obj.endCharacterAction.experienceGains,
                obj.endCharacterAction && obj.endCharacterAction.skillExperienceGains];
            gainSrcs.forEach(function (g) {
                if (!g) return;
                var add = function (id, amt) {
                    if (typeof amt !== 'number' || amt <= 0) return;
                    var cur = gmOwnSkills[id] || {};
                    if (typeof cur.experience === 'number') { cur.experience += amt; gmOwnSkills[id] = cur; changed = true; }
                };
                if (Array.isArray(g)) g.forEach(function (e) {
                    if (e && (e.skillHrid || e.hrid)) add(String(e.skillHrid || e.hrid).replace('/skills/', ''), e.experience || e.amount || e.gain);
                });
                else Object.keys(g).forEach(function (k) { add(k.replace('/skills/', ''), g[k]); });
            });
            if (currentPlayerName && skillStateByPlayer[currentPlayerName] && skillStateByPlayer[currentPlayerName].skills) {
                if (!gmOwnName) gmOwnName = currentPlayerName;
                changed = gmOwnMerge(skillStateByPlayer[currentPlayerName].skills, '初始化数据') || changed;
            }
        } catch (e) {}
        if (changed) { gmOwnSave(); gmRingApply(); gmLevelUpRefresh(); }
    }
    // 绿色细环完整环绕技能图标，百分比小药丸压在环底；整体不超出折叠侧栏
    function gmRingBadgeHtml(pct, size) {
        var half = size / 2, r = half - 2, c = 2 * Math.PI * r, off = c * (1 - pct / 100);
        return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" style="display:block;transform:rotate(-90deg);filter:drop-shadow(0 0 3px rgba(46,230,140,.45))">'
            + '<circle cx="' + half + '" cy="' + half + '" r="' + r + '" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="2"/>'
            + '<circle cx="' + half + '" cy="' + half + '" r="' + r + '" fill="none" stroke="#2ee68c" stroke-width="2" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg>'
            + '<span style="position:absolute;left:50%;bottom:-1px;transform:translateX(-50%);font-size:8px;font-weight:700;'
            + 'color:#8ff5bc;background:rgba(8,20,16,.88);border:1px solid rgba(46,230,140,.45);border-radius:999px;'
            + 'padding:0 3px;line-height:1.35;white-space:nowrap;letter-spacing:-.2px">' + pct.toFixed(1) + '%</span>';
    }
    function gmRingApply() {
        try {
            if (currentPlayerName && skillStateByPlayer[currentPlayerName]) {
                gmOwnMerge(skillStateByPlayer[currentPlayerName].skills, '初始化数据');
            }
            if (!collOn.skillring) {
                document.querySelectorAll('.gm-skill-ring').forEach(function (e) { e.remove(); });
                gmRing.count = 0; return;
            }
            if (!document.body) return;
            var nameToId = {};
            GM_LIFE_SKILLS.forEach(function (d) { nameToId[d[1]] = d[0]; nameToId[d[2]] = d[0]; });
            nameToId['酿造'] = 'brewing';
            var rows = {};
            var els = document.querySelectorAll('div,span,a,button,li');
            for (var i = 0; i < els.length; i++) {
                var el = els[i];
                if (el.children && el.children.length > 0) continue;
                var t = (el.textContent || '').trim();
                var id = nameToId[t];
                if (!id || rows[id]) continue;
                if (el.closest && el.closest('.gm-panel,#edible-float-window,.gm-skill-ring')) continue;
                var node = el;
                for (var up = 0; up < 5 && node; up++) {
                    var nr = node.getBoundingClientRect();
                    if (nr.height >= 24 && nr.height <= 64 && nr.width >= 24 && nr.width <= 240 && nr.left < 220
                        && node.querySelector && node.querySelector('svg,img')) { rows[id] = node; break; }
                    node = node.parentElement;
                }
            }
            var count = 0;
            GM_LIFE_SKILLS.forEach(function (d) {
                var row = rows[d[0]]; if (!row) return;
                var info = gmSkillPct(d[0]); if (!info) return;
                var badge = row.querySelector(':scope > .gm-skill-ring');
                var rowRect = row.getBoundingClientRect();
                if (rowRect.width > 115) { if (badge) badge.remove(); return; }
                // 以技能图标为中心画环：找行内最大的 svg/img（排除徽章自己的 svg）
                var icon = null, iconArea = 0;
                row.querySelectorAll('svg,img').forEach(function (n) {
                    if (n.closest && n.closest('.gm-skill-ring')) return;
                    var ir = n.getBoundingClientRect(), area = ir.width * ir.height;
                    if (ir.width >= 12 && ir.height >= 12 && area > iconArea) { icon = n; iconArea = area; }
                });
                if (!icon) { if (badge) badge.remove(); return; }
                var iRect = icon.getBoundingClientRect();
                // 环径：图标外扩一圈，但不超过行宽/行高太多，保证不溢出侧栏被裁
                var size = Math.round(Math.max(34, Math.min(42, Math.max(iRect.width, iRect.height) + 13,
                    rowRect.width - 2, rowRect.height + 6)));
                var cx = iRect.left - rowRect.left + iRect.width / 2;
                var cy = iRect.top - rowRect.top + iRect.height / 2;
                var left = Math.max(0, Math.min(rowRect.width - size, cx - size / 2));
                var top = Math.max(-3, Math.min(rowRect.height - size + 3, cy - size / 2));
                if (!badge) {
                    badge = document.createElement('div');
                    badge.className = 'gm-skill-ring';
                    if (getComputedStyle(row).position === 'static') row.style.position = 'relative';
                    row.appendChild(badge);
                }
                badge.style.cssText = 'position:absolute;left:' + left.toFixed(1) + 'px;top:' + top.toFixed(1) + 'px;'
                    + 'width:' + size + 'px;height:' + size + 'px;z-index:9999;pointer-events:none;'
                    + 'font-family:-apple-system,system-ui,sans-serif';
                var key = info.pct.toFixed(1) + '|' + size;
                if (badge.getAttribute('data-pct') !== key) {
                    badge.innerHTML = gmRingBadgeHtml(info.pct, size);
                    badge.setAttribute('data-pct', key);
                }
                badge.title = d[1] + ' 等级' + info.level + ' ' + info.pct.toFixed(2) + '%';
                count++;
            });
            gmRing.count = count;
            if (!gmRing.obs && typeof MutationObserver !== 'undefined') {
                gmRing.obs = new MutationObserver(function () {
                    var now = Date.now();
                    if (now - gmRing.last < 500) return;
                    gmRing.last = now;
                    setTimeout(gmRingApply, 60);
                });
                gmRing.obs.observe(document.body, { childList: true, subtree: true });
            }
            if (!gmRing.timer) gmRing.timer = setInterval(gmRingApply, 2000);
        } catch (e) {}
    }
    // 「升级」弹窗实时刷新：获得经验（new_battle/技能消息）后立刻重算重绘
    var gmLevelUpPopupEl = null;
    function gmLevelUpRefresh() {
        try {
            if (!gmLevelUpPopupEl || !gmLevelUpPopupEl.isConnected) { gmLevelUpPopupEl = null; return; }
            var body = gmLevelUpPopupEl.querySelector('#gm-levelup-body');
            if (!body) return;
            var st = gmLevelUpPopupEl.scrollTop;
            body.innerHTML = buildLevelUpHtml();
            gmLevelUpPopupEl.scrollTop = st;
        } catch (e) {}
    }

    /* ===== 战斗升级时间 =====
       等级/总经验：从 init_character_data（或 new_battle 的玩家对象）里递归找
       技能记录（skillHrid=/skills/xxx 带 level/experience，或以 /skills/xxx 为键的映射），
       不写死字段路径，游戏改字段名也不容易全挂。
       注意 new_battle 的 totalSkillExperienceMap 是「本场已获经验」不是总经验，必须排除。
       当前总经验 ≈ 基准总经验 + (本场已获 - 抓到基准时本场已获基线)；
       战斗重开（已获清零）时先把上一场增量折进基准，避免越算越少。 */
    const COMBAT_SKILLS = ['stamina', 'intelligence', 'attack', 'melee', 'defense', 'magic', 'ranged'];
    const COMBAT_SKILL_CN = { stamina: '耐力', intelligence: '智力', attack: '攻击', melee: '近战', defense: '防御', magic: '魔法', ranged: '远程' };

    function extractSkillData(root) {
        const found = {};
        const seen = new Set();
        const walk = (node, depth) => {
            if (!node || typeof node !== 'object' || depth > 8 || seen.has(node)) return;
            seen.add(node);
            if (Array.isArray(node)) { node.forEach(n => walk(n, depth + 1)); return; }
            const hrid = node.skillHrid || node.skill_hrid || node.hrid;
            if (typeof hrid === 'string' && hrid.startsWith('/skills/')) {
                const name = hrid.replace('/skills/', '');
                const exp = (typeof node.experience === 'number') ? node.experience
                    : (typeof node.exp === 'number' ? node.exp : null);
                const lvl = (typeof node.level === 'number') ? node.level : null;
                if (exp !== null || lvl !== null) {
                    const prev = found[name] || {};
                    found[name] = {
                        experience: exp !== null ? exp : (prev.experience ?? null),
                        level: lvl !== null ? lvl : (prev.level ?? null)
                    };
                }
            }
            for (const [k, v] of Object.entries(node)) {
                if (k === 'totalSkillExperienceMap') continue; // 本场已获，不是总经验
                if (k.startsWith('/skills/')) {
                    const name = k.replace('/skills/', '');
                    if (typeof v === 'number') {
                        if (!found[name]) found[name] = { experience: v, level: null };
                    } else if (v && typeof v === 'object') {
                        const exp = (typeof v.experience === 'number') ? v.experience : null;
                        const lvl = (typeof v.level === 'number') ? v.level : null;
                        if ((exp !== null || lvl !== null) && !found[name]) {
                            found[name] = { experience: exp, level: lvl };
                        }
                    }
                }
                walk(v, depth + 1);
            }
        };
        walk(root, 0);
        return found;
    }

    function saveSkillState() {
        try { localStorage.setItem('Edible_Tools_skillBase', JSON.stringify(skillStateByPlayer)); } catch (e) {}
    }

    function setSkillBase(playerName, skills) {
        if (!playerName || !skills || Object.keys(skills).length === 0) return;
        const prev = skillStateByPlayer[playerName] || {};
        skillStateByPlayer[playerName] = {
            skills: skills,
            at: Date.now(),
            baseline: null,          // 下一条 new_battle 的本场已获作为基线
            lastGained: prev.lastGained || {},
            combatStart: prev.combatStart || null
        };
        saveSkillState();
    }

    function updateSkillGained(playerName, gainedMap, combatStartTime) {
        const st = skillStateByPlayer[playerName];
        if (!st || !gainedMap) return;
        // 战斗重开：把上一场相对基线的增量折进基准总经验
        if (st.combatStart && combatStartTime && st.combatStart !== combatStartTime && st.baseline) {
            for (const skill of Object.keys(st.skills || {})) {
                const inc = (st.lastGained[skill] || 0) - (st.baseline[skill] || 0);
                if (inc > 0 && typeof st.skills[skill].experience === 'number') {
                    st.skills[skill].experience += inc;
                }
            }
            st.baseline = null;
            st.at = Date.now();
        }
        if (combatStartTime) st.combatStart = combatStartTime;
        if (!st.baseline) st.baseline = Object.assign({}, gainedMap);
        st.lastGained = Object.assign({}, gainedMap);
        saveSkillState();
    }

    // 由总经验反推等级（xp_table[L] = 升到 L 级所需总经验，与原版公会代码用法一致）
    function levelFromExperience(exp) {
        if (!Array.isArray(xp_table) || typeof exp !== 'number') return null;
        let lvl = 1;
        for (let L = 1; L < xp_table.length; L++) {
            if (typeof xp_table[L] === 'number' && exp >= xp_table[L]) lvl = L;
            else break;
        }
        return lvl;
    }

    // 返回某玩家某技能的升级信息；数据不够返回 null
    function getLevelUpInfo(playerName, skill) {
        const st = skillStateByPlayer[playerName];
        const base = st && st.skills ? st.skills[skill] : null;
        if (!base || typeof base.experience !== 'number') return null;
        const gained = battlePlayerData[playerName]?.skillexp?.[skill] || 0;
        const baseline = st.baseline ? (st.baseline[skill] || 0) : gained;
        const currentExp = base.experience + Math.max(0, gained - baseline);
        const level = levelFromExperience(currentExp) ?? base.level;
        if (level === null || level === undefined) return null;
        const nextExp = Array.isArray(xp_table) ? xp_table[level + 1] : undefined;
        const remaining = (typeof nextExp === 'number') ? Math.max(0, nextExp - currentExp) : null;
        const ratePerHour = (battleDuration > 0 && gained > 0) ? (3600 * gained / battleDuration) : 0;
        const etaSeconds = (remaining !== null && ratePerHour > 0) ? (remaining / ratePerHour * 3600) : null;
        return { level, currentExp, remaining, ratePerHour, etaSeconds, gained };
    }

    function formatEtaClock(etaSeconds) {
        if (etaSeconds === null || !isFinite(etaSeconds)) return '';
        const t = new Date(Date.now() + etaSeconds * 1000);
        const pad = n => String(n).padStart(2, '0');
        return `${t.getMonth() + 1}月${t.getDate()}日 ${pad(t.getHours())}:${pad(t.getMinutes())}`;
    }


function getEdibleToolsData() {
    const data = JSON.parse(localStorage.getItem('Edible_Tools')) || {};
    data.Combat_Data = data.Combat_Data || {};
    data.Combat_Data.Combat_Player_Data = data.Combat_Data.Combat_Player_Data || {};
    return data;
}


    /* ===== 悬浮窗入口（替代原版战斗页标签栏） =====
       原版 addBattlePlayerFoodButton / addBattlePlayerLootButton 会把按钮
       插入 getCombatTabsContainer() 返回的容器；这里让它返回悬浮窗内的
       按钮区，两个原版函数及其弹窗逻辑保持原文不变。 */
    function getCombatTabsContainer() {
        return floatingTabsContainer;
    }

    function refreshItemIconUrl() {
        const url = document.querySelector("div[class^='Item_itemContainer'] use")?.getAttribute("href")?.split("#")[0];
        if (url) item_icon_url = url;
    }

    function updateFloatingStatus() {
        if (!floatingStatusEl) return;
        const hasData = Object.keys(battlePlayerLoot || {}).length > 0;
        var counts = window.__edibleMsgCounts || { init: 0, battle: 0 };
        // 只用一个小圆点表示状态，不再用长文字把悬浮条撑大
        floatingStatusEl.textContent = '';
        floatingStatusEl.style.background = hasData ? '#3fb950' : '#f0c674';
        floatingStatusEl.title = hasData
            ? '战斗数据已抓到，点分赃/出警看'
            : '等战斗数据（初始化 ' + counts.init + ' / 战斗 ' + counts.battle + '）';
    }

    // 找「交战」标签：优先认官方 tab 排（同排有战斗区域/寻找队伍/我的队伍），
    // 其次 TabsComponent 容器，最后全页最小可见元素；排除我们自己的元素
    var gmCachedAnchor = null;
    function gmIsOurEl(el) {
        return el && (el.id === 'edible-float-window' || (el.closest && el.closest('#edible-float-window')));
    }
    function findCombatTabAnchor() {
        if (gmCachedAnchor && gmCachedAnchor.isConnected && !gmIsOurEl(gmCachedAnchor)
            && (gmCachedAnchor.textContent || '').trim().indexOf('交战') === 0) return gmCachedAnchor;
        gmCachedAnchor = null;
        // 官网真实结构优先：MUI Tabs，button.MuiTab-root（选中 .Mui-selected），
        // 文本 战斗区域/寻找队伍/交战 #N；锚点=交战 button，插入其父容器
        try {
            var muiTabs = document.querySelectorAll('button.MuiTab-root');
            var muiAnchor = null, muiOfficial = 0;
            for (var mi = 0; mi < muiTabs.length; mi++) {
                var mt = (muiTabs[mi].textContent || '').trim();
                if (mt.indexOf('交战') === 0 && mt.length <= 12 && !gmIsOurEl(muiTabs[mi])) muiAnchor = muiTabs[mi];
                if (mt === '战斗区域' || mt === '寻找队伍' || mt === '我的队伍') muiOfficial++;
            }
            if (muiAnchor && muiOfficial >= 1) {
                var mr = muiAnchor.getBoundingClientRect();
                if (mr.width > 0 && mr.height > 0) { gmCachedAnchor = muiAnchor; return muiAnchor; }
            }
        } catch (e) {}
        var rows = document.querySelectorAll('div');
        for (var i = 0; i < rows.length; i++) {
            var kids = rows[i].children;
            if (!kids || kids.length < 3 || kids.length > 12) continue;
            var anchor = null, official = 0;
            for (var k = 0; k < kids.length; k++) {
                var t = (kids[k].textContent || '').trim();
                if (t.indexOf('交战') === 0 && t.length <= 12 && !gmIsOurEl(kids[k])) anchor = kids[k];
                if (t === '战斗区域' || t === '寻找队伍' || t === '我的队伍'
                    || t === 'Battle Zones' || t === 'Find Party' || t === 'My Party') official++;
            }
            if (anchor && official >= 1) {
                var r0 = anchor.getBoundingClientRect();
                if (r0.width > 0 && r0.height > 0) { gmCachedAnchor = anchor; return anchor; }
            }
        }
        const containers = document.querySelectorAll('div[class*="TabsComponent_tabsContainer"] > div > div > div');
        for (const c of containers) {
            for (const child of c.children) {
                const txt = (child.textContent || '').trim();
                if ((txt.indexOf('交战') === 0 && txt.length <= 12) || txt === 'Battle' || txt === 'Combat') {
                    gmCachedAnchor = child; return child;
                }
            }
        }
        let best = null, bestArea = Infinity;
        document.querySelectorAll('div, span, button, a').forEach(el => {
            if (gmIsOurEl(el)) return;
            const txt = (el.textContent || '').trim();
            if (txt.length > 12) return;
            if (txt !== '交战' && txt !== 'Battle' && txt !== 'Combat'
                && txt.indexOf('交战') !== 0) return;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > window.innerHeight) return;
            const area = r.width * r.height;
            if (area < bestArea) { bestArea = area; best = el; }
        });
        gmCachedAnchor = best;
        return best;
    }

    // 把分赃/出警/升级作为官方同款 tab 插入「交战」旁边，钉死不动；
    // 找不到交战 tab 就隐藏（不飘在别处），GM 面板里仍可进这三个功能
    function pinFloatingWindow(win) {
        const anchor = findCombatTabAnchor();
        if (!anchor || !anchor.parentNode) { win.style.display = 'none'; return; }
        if (win.parentNode !== anchor.parentNode || win.previousElementSibling !== anchor) {
            anchor.parentNode.insertBefore(win, anchor.nextSibling);
        }
        win.style.display = 'contents';
        stylePinnedButtons(anchor);
    }

    function stylePinnedButtons(anchor) {
        if (!floatingTabsContainer) return;
        anchor = anchor || findCombatTabAnchor();
        if (!anchor) return;
        // 尺寸/字体/圆角克隆「交战」tab；底色取同排未选中 tab（交战是选中态蓝底，
        // 三个新 tab 若全蓝会像被选中），找不到未选中同排才用交战的底色
        var colorSrc = anchor;
        if (anchor.parentNode) {
            for (var i = 0; i < anchor.parentNode.children.length; i++) {
                var sib = anchor.parentNode.children[i];
                var st = (sib.textContent || '').trim();
                if (sib !== anchor && !gmIsOurEl(sib)
                    && !(sib.classList && sib.classList.contains('Mui-selected'))
                    && (st === '战斗区域' || st === '寻找队伍' || st === '我的队伍')) { colorSrc = sib; break; }
            }
        }
        var cs = getComputedStyle(anchor);
        var cc = getComputedStyle(colorSrc);
        var props = {
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            height: cs.height, minHeight: cs.minHeight, padding: cs.padding,
            margin: cs.margin, fontSize: cs.fontSize, fontFamily: cs.fontFamily,
            fontWeight: cs.fontWeight, lineHeight: cs.lineHeight,
            borderRadius: cs.borderRadius, border: cc.border,
            backgroundColor: cc.backgroundColor, backgroundImage: cc.backgroundImage,
            color: cc.color, cursor: 'pointer', whiteSpace: 'nowrap',
            boxSizing: cs.boxSizing, flexShrink: '0', userSelect: 'none',
            webkitUserSelect: 'none'
        };
        floatingTabsContainer.querySelectorAll('.Button_battlePlayerLoot__custom, .Button_battlePlayerFood__custom, .Button_battleLevelUp__custom')
            .forEach(btn => {
                btn.className = String(anchor.className || '').split(' ').filter(function (c) {
                    return c && c !== 'Mui-selected'; // 克隆 MUI tab 类名但不带选中态
                }).join(' ') + ' ' + btn.className.split(' ').filter(function (c) {
                    return c.indexOf('__custom') > -1;
                }).join(' ');
                Object.keys(props).forEach(function (k) { btn.style[k] = props[k]; });
            });
    }

    function initFloatingWindow() {
        const build = () => {
            if (!document.body) { setTimeout(build, 300); return; }
            if (document.getElementById('edible-float-window')) return;

            const win = document.createElement('div');
            win.id = 'edible-float-window';
            // 容器本身不渲染（display:contents），三个按钮直接成为官方 tab 排的一员；
            // 没找到交战 tab 前先隐藏，不飘在页面别处
            win.style.cssText = 'display:none;';

            floatingStatusEl = document.createElement('div');
            floatingStatusEl.style.cssText = 'display:none;'; // 状态点不进官方 tab 排，只留 title 诊断
            win.appendChild(floatingStatusEl);

            // 按钮区：前两个占位子元素供原版函数取 referenceTab / 插入位置
            floatingTabsContainer = document.createElement('div');
            floatingTabsContainer.style.cssText = 'display:contents;';
            const ph1 = document.createElement('span'); ph1.style.display = 'none';
            const ph2 = document.createElement('span'); ph2.style.display = 'none';
            floatingTabsContainer.appendChild(ph1);
            floatingTabsContainer.appendChild(ph2);
            // 没抓到战斗数据时先拦一下，避免点开是空弹窗/NaN
            floatingTabsContainer.addEventListener('click', function (e) {
                // 「升级」只要抓到过技能基准就能开（没战斗数据时只显示等级、没有预计时间）
                const isLevelBtn = e.target && e.target.closest && e.target.closest('.Button_battleLevelUp__custom');
                if (isLevelBtn && Object.keys(skillStateByPlayer || {}).length > 0) return;
                if (Object.keys(battlePlayerLoot || {}).length === 0) {
                    e.stopPropagation();
                    e.preventDefault();
                    showToast(isCN ? '还没抓到战斗数据：刷新游戏页，进战斗等状态变绿再点' : '还没抓到战斗数据：刷新游戏页，进战斗等状态变绿再点', 3500);
                }
            }, true);
            win.appendChild(floatingTabsContainer);

            document.body.appendChild(win);
            updateFloatingStatus();
            refreshItemIconUrl();
            addBattlePlayerLootButton();
            addBattlePlayerFoodButton();
            addBattlePlayerLevelUpButton();

            stylePinnedButtons();
            pinFloatingWindow(win);

            // 不可拖动：滚动/缩放/游戏重绘后都重新钉回「交战」旁边
            window.addEventListener('scroll', () => pinFloatingWindow(win), true);
            try {
                let pinTimer = null;
                const mo = new MutationObserver(() => {
                    if (pinTimer) return;
                    pinTimer = setTimeout(() => { pinTimer = null; pinFloatingWindow(win); }, 250);
                });
                mo.observe(document.body, { childList: true, subtree: true });
            } catch (e) {}
            window.addEventListener('resize', () => pinFloatingWindow(win));
            setInterval(() => {
                if (!win.isConnected) document.body.appendChild(win); // 暂存 body，pin 找不到交战会隐藏
                refreshItemIconUrl();
                addBattlePlayerLootButton();
                addBattlePlayerFoodButton();
                addBattlePlayerLevelUpButton();
                stylePinnedButtons();
                updateFloatingStatus();
                pinFloatingWindow(win);
            }, 600);
        };
        build();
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
    battlePlayerFoodButton.textContent = isCN ? "出警" : "出警";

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
                             data-alt="${consumptionPerHour.toFixed(1)}/时">
                            <span style="color: ${isMinItem ? 'red' : 'white'};
                                min-width: ${maxQuantityLength * 10}px;
                                text-align: center;">
                                ${formatPrice(itemData.数量)}
                            </span>
                            ${svgIcon}
                            <span style="color: ${isMinItem ? 'red' : 'white'};">${gmCnName(itemName, '未知物品')}</span>
                        </div>`;
                });

                // 时间显示
                const timeDisplay = minTime < 1
                ? `${(minTime * 24).toFixed(1)}小时`
                    : `${minTime.toFixed(1)}天`;
                dataHtml += `
                <div style="margin-top: 0.9375rem; padding-top: 0.625rem; border-top: 0.0625rem solid #98a7e9;">
                    <p style="color: ${isMinTimePlayer ? 'red' : '#4CAF50'}; margin: 0; font-weight: bold; text-align: center;">${isCN ? "剩余时间" : "剩余时间"}: ${timeDisplay}</p>
                </div>
                <div style="margin-top: 0.625rem; text-align: center;">
                    <p style="color: gold; margin: 0; font-weight: bold;">${isCN ? "每分回血" : "每分回血"}: ${isNaN(HpRegen) ? (isCN ? "等待数据稳定" : "等待数据稳定") : `${HpRegen.toFixed(0)}(${HpRegenMax})`}</p>
                    <p style="color: gold; margin: 0; font-weight: bold;">${isCN ? "每分回蓝" : "每分回蓝"}: ${isNaN(MpRegen) ? (isCN ? "等待数据稳定" : "等待数据稳定") : `${MpRegen.toFixed(0)}(${MpRegenMax})`}</p>
                </div>`;

                // 光环显示
                const playerAura = battlePlayerData[playerName]?.aura;
                if (playerAura) {
                    const auraHrid = playerAura.split('/').pop();
                    const auraItemHrid = `/items/${auraHrid}`;
                    const auraName = item_hrid_to_name[auraItemHrid] || auraHrid;
                    const transferAuraName = gmCnName(auraName, '光环');
                    dataHtml += `
                    <div style="margin-top: 0.625rem; text-align: center;">
                    <p style="color: #98a7e9; margin: 0; font-weight: bold;">${isCN ? "光环" : "光环"}: ${transferAuraName}</p></div>`;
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
            clearDataButton.textContent = isCN ? '清除数据' : '清除数据';
            clearDataButton.style.backgroundColor = '#f44336';
            clearDataButton.style.color = 'white';
            clearDataButton.style.border = 'none';
            clearDataButton.style.padding = '0.625rem 1.25rem';
            clearDataButton.style.borderRadius = '0.3125rem';
            clearDataButton.style.cursor = 'pointer';
            clearDataButton.onclick = () => {
                if (confirm(isCN ? '确认清除所有数据？' : '确认清除所有数据？')) {
                    const edibleTools = JSON.parse(localStorage.getItem('Edible_Tools')) || {};
                    edibleTools.Combat_Data = edibleTools.Combat_Data || {};
                    edibleTools.Combat_Data.Combat_Player_Data = {};
                    localStorage.setItem('Edible_Tools', JSON.stringify(edibleTools));
                    alert(isCN ? '数据已清除！' : '数据已清除！');
                }
            };

            // 切换显示按钮
            let toggleConsumptionButton = document.createElement('button');
            toggleConsumptionButton.textContent = isCN ? '切换显示' : '切换显示';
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
            closeButton.textContent = isCN ? '关闭' : '关闭';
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

        // 插入按钮
        var lastTab = tabsContainer.children[tabsContainer.children.length - 1];
        tabsContainer.insertBefore(battlePlayerFoodButton, lastTab.nextSibling);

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
    battlePlayerLootButton.textContent = isCN ? "分赃" : "分赃";

    // 按钮点击事件
    battlePlayerLootButton.addEventListener('click', function() {
        const isMobile = window.innerWidth < 768; // 判断是否为移动设备
        const playerCount = Object.keys(battlePlayerLoot).length;
        let maxItemsToShow = 10; // 默认显示10个物品
        const EPH = (60 * 60 * (battleRunCount - 1) / battleDuration)

        const skillTranslation = {
            attack: isCN ? '攻击' : '攻击',
            defense: isCN ? '防御' : '防御',
            intelligence: isCN ? '智力' : '智力',
            melee: isCN ? '近战' : '近战',
            stamina: isCN ? '耐力' : '耐力',
            magic: isCN ? '魔法' : '魔法',
            ranged: isCN ? '远程' : '远程',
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
                                ${isCN ? '总计价值' : '总计价值'}: ${formatPrice(totalPrice)}<br>
                                ${isCN ? '每天收入' : '每天收入'}: ${pricePerDay}/天
                            </div>
                            ${totalExpectPrice > 0 ? `
                                <div style="height: 0.0625rem; background: #98a7e9; margin: ${isMobile ? '0.1875rem 0' : '0.375rem 0'}; "></div>
                                <div style="color: ${totalPrice > totalExpectPrice ? '#4CAF50':'#FF0000'}; margin-bottom: ${isMobile ? '0.25rem' : '0.5rem'};">
                                    ${(!isMobile) ? `${isCN ? '期望产值' : '期望产值'}: ${formatPrice(totalExpectPrice)}<br>` : ''}
                                    ${isCN ? '期望日入' : '期望日入'}: ${ExpectPricePerDay}/天<br>
                                    ${isCN ? '期望日利' : '期望日利'}: ${formatPrice(expectedProfitPerDay)}/天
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
                    ${isCN ? `${translatedSkillName}经验` : `${translatedSkillName}经验`}: ${xpPerHours}/时<br>
                    ${isCN ? `总计经验` : `总计经验`}: ${totalXpPerHours}/时<br>
                    ${(() => {
                        const info = maxSkill ? getLevelUpInfo(player, maxSkill) : null;
                        if (!info) return '';
                        const eta = info.etaSeconds !== null
                            ? `${isCN ? '预计' : '预计'} ${formatSeconds(info.etaSeconds)}${isCN ? '后升级' : ''} (${formatEtaClock(info.etaSeconds)})`
                            : (isCN ? '升级时间待战斗数据' : '升级时间待战斗数据');
                        return `${isCN ? '当前' : '当前'} ${info.level} · ${eta}<br>`;
                    })()}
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
						<span style="color: white; white-space: nowrap; font-size: ${isMobile ? '0.625rem' : '1rem'}; line-height: 1.2;">${gmCnName(item, '未知物品')}</span>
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
            newElement.textContent = `每小时 ${EPH.toFixed(1)} 场 · 已打 ${formatSeconds(battleDuration)}`;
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

        // 将按钮插入到最后一个标签后面
        var lastTab = tabsContainer.children[tabsContainer.children.length - 1];
        tabsContainer.insertBefore(battlePlayerLootButton, lastTab.nextSibling);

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


    function buildLevelUpHtml() {
        const isMobile = window.innerWidth < 768;
        const players = Object.keys(battlePlayerData || {}).length > 0
            ? Object.keys(battlePlayerData)
            : Object.keys(skillStateByPlayer || {});
        players.sort((a, b) => (b === currentPlayerName) - (a === currentPlayerName));
        let dataHtml = '<div style="display:flex;flex-direction:' + (isMobile ? 'column' : 'row')
            + ';flex-wrap:nowrap;background-color:#131419;padding:' + (isMobile ? '0.3125rem' : '0.625rem')
            + ';border-radius:0.625rem;color:white;">';
        let anyInfo = false;
        for (const player of players) {
            const rows = [];
            for (const skill of COMBAT_SKILLS) {
                const info = getLevelUpInfo(player, skill);
                const gained = battlePlayerData[player]?.skillexp?.[skill] || 0;
                const rate = (battleDuration > 0 && gained > 0) ? 3600 * gained / battleDuration : 0;
                if (!info && rate <= 0) continue;
                rows.push({ skill, info, rate });
            }
            if (rows.length === 0) continue;
            anyInfo = true;
            rows.sort((a, b) => b.rate - a.rate);
            const main = rows[0];
            dataHtml += `<div style="flex:1 0 auto;min-width:11rem;margin:${isMobile ? '0.3125rem 0' : '0.625rem'};padding:${isMobile ? '0.5rem' : '0.625rem'};border-radius:0.625rem;background-color:#1e1e2f;border:0.0625rem solid #98a7e9;">`;
            dataHtml += `<h3 style="color:white;margin:0 0 0.5rem 0;font-size:${isMobile ? '0.85rem' : '1.25rem'};">${player} · 战斗升级</h3>`;
            if (main.info && main.info.etaSeconds !== null) {
                dataHtml += `<div style="color:#FFC107;font-weight:bold;font-size:${isMobile ? '0.8rem' : '1rem'};margin-bottom:0.5rem;">`
                    + `${COMBAT_SKILL_CN[main.skill] || main.skill} 等级${main.info.level} → ${main.info.level + 1}：`
                    + `预计 ${formatSeconds(main.info.etaSeconds)}后 (${formatEtaClock(main.info.etaSeconds)})</div>`;
            } else if (!battleDuration) {
                dataHtml += `<div style="color:#f2d38a;font-size:${isMobile ? '0.75rem' : '0.9rem'};margin-bottom:0.5rem;">还没抓到战斗数据，先打一会儿再点，预计时间会出来</div>`;
            }
            for (const r of rows) {
                const name = COMBAT_SKILL_CN[r.skill] || r.skill;
                const lvl = r.info ? `等级${r.info.level}` : '等级?';
                const rateTxt = r.rate > 0 ? `${formatPrice(r.rate)}/时` : '—/时';
                const remainTxt = r.info && r.info.remaining !== null ? `还差 ${formatPrice(r.info.remaining)}` : '';
                const etaTxt = r.info && r.info.etaSeconds !== null ? `${formatSeconds(r.info.etaSeconds)} (${formatEtaClock(r.info.etaSeconds)})` : '待数据';
                const isMain = r === main;
                dataHtml += `<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:0.35rem 0.75rem;background-color:#2c2e45;border-radius:0.3125rem;padding:${isMobile ? '0.3rem 0.5rem' : '0.5rem'};margin-bottom:0.35rem;border:0.0625rem solid ${isMain ? '#FFC107' : '#98a7e9'};white-space:nowrap;font-size:${isMobile ? '0.75rem' : '0.95rem'};">`
                    + `<span style="color:${isMain ? '#FFC107' : 'white'};font-weight:${isMain ? 'bold' : 'normal'};">${name} ${lvl}</span>`
                    + `<span style="color:#aeb8e8;">${rateTxt}</span>`
                    + `<span style="color:#aeb8e8;">${remainTxt}</span>`
                    + `<span style="color:#4CAF50;font-weight:bold;">${etaTxt}</span></div>`;
            }
            dataHtml += '</div>';
        }
        if (!anyInfo) {
            dataHtml += `<div style="padding:1rem;color:#f2d38a;">还没抓到技能数据：刷新游戏页，等状态点变绿、打一会儿战斗再点「升级」。</div>`;
        }
        dataHtml += '</div>';
        dataHtml += '<div style="color:#8b96c9;font-size:0.7rem;text-align:center;margin-top:0.35rem;">实时更新：每场战斗获得经验后自动重算</div>';
        return dataHtml;
    }
    function openLevelUpPopup() {
        if (gmLevelUpPopupEl && gmLevelUpPopupEl.isConnected) { gmLevelUpRefresh(); return; }
        let popup = document.createElement('div');
        popup.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);'
            + 'background-color:#131419;border:0.0625rem solid #98a7e9;padding:0.625rem;'
            + 'border-radius:0.625rem;z-index:10000;max-width:94%;max-height:90%;overflow:auto;';
        let body = document.createElement('div');
        body.id = 'gm-levelup-body';
        body.innerHTML = buildLevelUpHtml();
        popup.appendChild(body);
        let closeButton = document.createElement('button');
        closeButton.textContent = '关闭';
        closeButton.style.cssText = 'display:block;margin:0.5rem auto 0 auto;background-color:#4357af;color:white;'
            + 'border:none;padding:0.4rem 1.25rem;border-radius:0.3125rem;cursor:pointer;font-size:0.875rem;';
        closeButton.onclick = function () { gmLevelUpPopupEl = null; popup.remove(); };
        popup.appendChild(closeButton);
        document.body.appendChild(popup);
        gmLevelUpPopupEl = popup;
    }

    /* ===== 「升级」按钮：战斗技能升级时间 ===== */
    function addBattlePlayerLevelUpButton() {
        var tabsContainer = getCombatTabsContainer();
        var referenceTab = tabsContainer ? tabsContainer.children[1] : null;
        if (!tabsContainer || !referenceTab) return;
        if (tabsContainer.querySelector('.Button_battleLevelUp__custom')) return;

        var btn = document.createElement('div');
        btn.className = referenceTab.className + ' Button_battleLevelUp__custom';
        btn.setAttribute('script_translatedfrom', 'New Action');
        btn.textContent = isCN ? "升级" : "升级";
        btn.addEventListener('click', function () { openLevelUpPopup(); });
        var lastTab = tabsContainer.children[tabsContainer.children.length - 1];
        tabsContainer.insertBefore(btn, lastTab.nextSibling);
    }


})();
})();
