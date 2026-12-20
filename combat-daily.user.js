// ==UserScript==
// @name         [银河奶牛]战斗日利
// @name:en      Milky Way Idle Combat Daily Profit
// @namespace    http://tampermonkey.net/
// @version      1.1.0
// @description  按当前装备/技能/消耗品自动模拟各战斗区域「战斗日利」：净利/天（24h）大字 + 净利/时 + ±区间，区域列表小标签、弹窗紧凑明细、日利排行面板，固定种子同装备结果不变，全中文，官方深蓝小 UI，Safari/Addons 兼容
// @author       Muse
// @license      MIT
// @match        https://www.milkywayidle.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://www.milkywayidlecn.com/*
// @match        https://test.milkywayidlecn.com/*
// @icon         https://www.milkywayidle.com/favicon.svg
// @updateURL    https://raw.githubusercontent.com/z8bc/mwi-plugins/main/combat-daily.user.js
// @downloadURL  https://raw.githubusercontent.com/z8bc/mwi-plugins/main/combat-daily.user.js
// @run-at       document-start
// ==/UserScript==

/*
 * 战斗日利 v1.1.0 —— 独立插件（与「战斗利润预测」可同时装，互不干扰）。
 *
 * 模拟引擎公式移植/参考自 azhu949/MWICombatSimulator（MIT License，
 * https://github.com/azhu949/MWICombatSimulator ，fork 自
 * AmVoidGuy/MWICombatSimulatorTest，Copyright (c) 2024 AmVoidGuy）。
 * 本插件为独立重写的轻量蒙特卡洛模拟（单人、解析掉落期望），口径对齐模拟器：
 * 命中率 rating^1.4、暴击固定放大最大值、randomInt 伤害分布、护甲/抗性
 * 百分比减伤与穿透、荆棘/反击/吸血/吸蓝、技能触发器（默认或玩家自设）、
 * 技能增益/减益/持续伤害/眩晕致盲沉默/吸血/耗血、消耗品触发与咖啡增益
 * （含饮料专注放大）、诅咒/狂怒/削弱叠层、混乱/穿透、格挡、怪物狂暴叠层、
 * 经验存活倍率、难度缩放（等级/经验/掉率）、生成池按 rate 加权、
 * BOSS 周期、地下城逐波+通关宝箱期望+门票成本、死亡 150 秒复活、
 * 掉落期望（普通掉率难度缩放+掉率倍率、稀有掉率×稀有发现、数量倍率）。
 * 游戏数据来自官方 initClientData 与官方 marketplace.json，自动获取无需手填。
 * v1.1.0 对照 mwisim.org 最新设置补齐：房屋/公会神龛/成就/社区/通行证/个人
 * 永久增益自动读取（init_character_data 的 *ActionTypeBuffsMap 战斗项，
 * 缺失时按等级+静态表防御式推导）、价格口径切换（保守/收购/出售/均价）、
 * 税率可调、模拟精度段数、利润下限/上限（价差）、空蓝占比、队伍人数标注、
 * 地下城门票仅通关计入（对齐 mwisim 修正）。默认口径不变：掉落收购价扣税、消耗出售价。
 * 固定种子 mulberry32：种子由装备/技能/消耗品+区域+难度派生，
 * 同装备同区域每次结果完全一致；多段模拟给出 ±标准差区间。
 * 主指标「日利」= 净利/时 × 24（假设 24 小时连续挂机）。
 */

var LZString=function(){var r=String.fromCharCode,o="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",n="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$",e={};function t(r,o){if(!e[r]){e[r]={};for(var n=0;n<r.length;n++)e[r][r.charAt(n)]=n}return e[r][o]}var i={compressToBase64:function(r){if(null==r)return"";var n=i._compress(r,6,function(r){return o.charAt(r)});switch(n.length%4){default:case 0:return n;case 1:return n+"===";case 2:return n+"==";case 3:return n+"="}},decompressFromBase64:function(r){return null==r?"":""==r?null:i._decompress(r.length,32,function(n){return t(o,r.charAt(n))})},compressToUTF16:function(o){return null==o?"":i._compress(o,15,function(o){return r(o+32)})+" "},decompressFromUTF16:function(r){return null==r?"":""==r?null:i._decompress(r.length,16384,function(o){return r.charCodeAt(o)-32})},compressToUint8Array:function(r){for(var o=i.compress(r),n=new Uint8Array(2*o.length),e=0,t=o.length;e<t;e++){var s=o.charCodeAt(e);n[2*e]=s>>>8,n[2*e+1]=s%256}return n},decompressFromUint8Array:function(o){if(null==o)return i.decompress(o);for(var n=new Array(o.length/2),e=0,t=n.length;e<t;e++)n[e]=256*o[2*e]+o[2*e+1];var s=[];return n.forEach(function(o){s.push(r(o))}),i.decompress(s.join(""))},compressToEncodedURIComponent:function(r){return null==r?"":i._compress(r,6,function(r){return n.charAt(r)})},decompressFromEncodedURIComponent:function(r){return null==r?"":""==r?null:(r=r.replace(/ /g,"+"),i._decompress(r.length,32,function(o){return t(n,r.charAt(o))}))},compress:function(o){return i._compress(o,16,function(o){return r(o)})},_compress:function(r,o,n){if(null==r)return"";var e,t,i,s={},u={},a="",p="",c="",l=2,f=3,h=2,d=[],m=0,v=0;for(i=0;i<r.length;i+=1)if(a=r.charAt(i),Object.prototype.hasOwnProperty.call(s,a)||(s[a]=f++,u[a]=!0),p=c+a,Object.prototype.hasOwnProperty.call(s,p))c=p;else{if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++),s[p]=f++,c=String(a)}if(""!==c){if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++)}for(t=2,e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;for(;;){if(m<<=1,v==o-1){d.push(n(m));break}v++}return d.join("")},decompress:function(r){return null==r?"":""==r?null:i._decompress(r.length,32768,function(o){return r.charCodeAt(o)})},_decompress:function(o,n,e){var t,i,s,u,a,p,c,l=[],f=4,h=4,d=3,m="",v=[],g={val:e(0),position:n,index:1};for(t=0;t<3;t+=1)l[t]=t;for(s=0,a=Math.pow(2,2),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 2:return""}for(l[3]=c,i=c,v.push(c);;){if(g.index>o)return"";for(s=0,a=Math.pow(2,d),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(c=s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 2:return v.join("")}if(0==f&&(f=Math.pow(2,d),d++),l[c])m=l[c];else{if(c!==h)return null;m=i+i.charAt(0)}v.push(m),l[h++]=i+m.charAt(0),i=m,0==--f&&(f=Math.pow(2,d),d++)}}};return i}();"function"==typeof define&&define.amd?define(function(){return LZString}):"undefined"!=typeof module&&null!=module?module.exports=LZString:"undefined"!=typeof angular&&null!=angular&&angular.module("LZString",[]).factory("LZString",function(){return LZString});

(function () {
'use strict';
var VERSION = '1.1.0';
if (window.__mwiDailyInstalled) return;
window.__mwiDailyInstalled = true;

/* ============ 提前监听：document-start 缓存 + 页面注入 + 同环境兜底 ============ */
var WATCH_TYPES = ['"new_battle"', '"init_character_data"', '"house_rooms_updated"',
    '"guild_buffs_updated"', '"achievement_buffs_updated"', '"community_buffs_updated"',
    '"moo_pass_buffs_updated"', '"personal_buffs_updated"', '"party_updated"',
    '"achievements_updated"'];
function watchedMessage(message) {
    for (var i = 0; i < WATCH_TYPES.length; i++)
        if (message.indexOf(WATCH_TYPES[i]) > -1) return true;
    return false;
}
var earlyQueue = [];
var handleMessage = null;
var seenHash = {};
function feed(message) {
    try {
        if (typeof message !== 'string') return;
        if (!watchedMessage(message)) return;
        var h = 5381;
        for (var i = 0; i < message.length; i++) h = ((h << 5) + h + message.charCodeAt(i)) | 0;
        var now = Date.now();
        if (seenHash[h] && now - seenHash[h] < 3000) return;
        seenHash[h] = now;
        if (handleMessage) handleMessage(message);
        else { earlyQueue.push(message); if (earlyQueue.length > 10) earlyQueue.shift(); }
    } catch (e) {}
}
window.addEventListener('message', function (e) {
    try {
        if (e.origin && e.origin !== window.location.origin) return;
        var d = e.data;
        if (d && d.__mwiDailyBridge === 1 && typeof d.message === 'string') feed(d.message);
    } catch (err) {}
});
function pageHook() {
    try {
        if (window.__mwiDailyPageHook) return;
        window.__mwiDailyPageHook = true;
        var desc = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data');
        if (!desc || typeof desc.get !== 'function') return;
        var oriGet = desc.get;
        desc.get = function () {
            var socket = this.currentTarget;
            if (!(socket instanceof WebSocket)) return oriGet.call(this);
            var url = socket.url || '';
            if (url.indexOf('milkywayidle') <= -1) return oriGet.call(this);
            var message = oriGet.call(this);
            try { Object.defineProperty(this, 'data', { value: message }); } catch (e) {}
            try {
                if (typeof message === 'string' &&
                    /"(new_battle|init_character_data|house_rooms_updated|guild_buffs_updated|achievement_buffs_updated|community_buffs_updated|moo_pass_buffs_updated|personal_buffs_updated|party_updated|achievements_updated)"/.test(message)) {
                    window.postMessage({ __mwiDailyBridge: 1, message: message }, window.location.origin);
                }
            } catch (e) {}
            return message;
        };
        Object.defineProperty(MessageEvent.prototype, 'data', desc);
    } catch (e) {}
}
var injectTries = 0;
function injectPageHook() {
    try {
        if (window.__mwiDailyPageHook) return;
        var root = document.head || document.documentElement;
        if (!root) throw new Error('no root');
        var sc = document.createElement('script');
        sc.textContent = '(' + pageHook.toString() + ')();';
        root.appendChild(sc);
        sc.remove();
    } catch (e) {
        if (++injectTries < 20) setTimeout(injectPageHook, 250);
    }
}
injectPageHook();
try {
    var desc2 = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data');
    if (desc2 && typeof desc2.get === 'function') {
        var oriGet2 = desc2.get;
        desc2.get = function () {
            var socket = this.currentTarget;
            if (!(socket instanceof WebSocket)) return oriGet2.call(this);
            var url = socket.url || '';
            if (url.indexOf('milkywayidle') <= -1) return oriGet2.call(this);
            var message = oriGet2.call(this);
            try { Object.defineProperty(this, 'data', { value: message }); } catch (e) {}
            feed(message);
            return message;
        };
        Object.defineProperty(MessageEvent.prototype, 'data', desc2);
    }
} catch (e) {}

/* ============ 状态 ============ */
var clientData = null;
var playerSnap = null; // {name, combatDetails, abilities:[{abilityHrid,level,triggers}], consumables:[{itemHrid,count,triggers}], equipmentHrids, fromBattle, approx}
var market = null;
var marketByName = false;
var zones = [];
var simCache = {};
var simTier = 0;
var enabled = true;
try { simTier = parseInt(localStorage.getItem('mwi_daily_tier') || '0', 10) || 0; } catch (e) {}
try { enabled = localStorage.getItem('mwi_daily_enabled') !== '0'; } catch (e) {}
/* 口径设置（面板可调，本地保存）：价格 conservative=收入收购/成本出售（默认，同 mwisim 利润下限口径）
 * bid=全收购价 ask=全出售价 mid=均价；税率默认 4%；精度 fast/standard/fine 决定段数 */
var priceMode = 'conservative', taxRate = 0.04, precision = 'standard';
try {
    var _pm = localStorage.getItem('mwi_daily_price_mode');
    if (['conservative', 'bid', 'ask', 'mid'].indexOf(_pm) > -1) priceMode = _pm;
    var _tx = parseFloat(localStorage.getItem('mwi_daily_tax'));
    if (isFinite(_tx) && _tx >= 0 && _tx <= 0.2) taxRate = _tx;
    var _pr = localStorage.getItem('mwi_daily_precision');
    if (['fast', 'standard', 'fine'].indexOf(_pr) > -1) precision = _pr;
} catch (e) {}
var permBuffs = [];        // 永久增益 [{uniqueHrid,typeHrid,ratioBoost,flatBoost,source}]
var permSourceCounts = {}; // 来源 -> 项数
var permSeen = false;      // 是否读到过永久增益数据（区分「没有」与「还没读到」）
var partySize = 1;         // 检测到的队伍人数（仅标注，模拟仍单人）
var status = { data: false, player: false, market: false, zones: 0 };

function num(v, def) { return (typeof v === 'number' && isFinite(v)) ? v : (def || 0); }
function fmt(n) { // 官方 K/M/B 单位，不翻译
    if (!isFinite(n)) return '-';
    var a = Math.abs(n);
    function trim(x) { return x.replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1'); }
    if (a >= 1e12) return trim((n / 1e12).toFixed(2)) + 'T';
    if (a >= 1e9) return trim((n / 1e9).toFixed(2)) + 'B';
    if (a >= 1e6) return trim((n / 1e6).toFixed(2)) + 'M';
    if (a >= 1e3) return trim((n / 1e3).toFixed(1)) + 'K';
    return Math.round(n).toLocaleString();
}
function esc(str) {
    return String(str === undefined || str === null ? '' : str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function hasZh(str) { return /[\u4e00-\u9fff]/.test(String(str || '')); }

/* ============ 汉化映射 ============ */
var ZONE_RULES = [
    ['smelly', '臭臭星球'], ['swamp', '沼泽星球'], ['aqua', '海洋星球'], ['ocean', '海洋星球'],
    ['jungle', '丛林星球'], ['gobo', '哥布林星球'], ['goblin', '哥布林星球'], ['eye', '眼球星球'],
    ['sorcerer', '巫师之塔'], ['wizard', '巫师之塔'], ['bear', '熊熊星球'], ['golem', '魔像洞穴'],
    ['twilight', '暮光之地'], ['infernal', '地狱深渊'], ['abyss', '地狱深渊'],
    ['chimerical', '奇幻洞穴'], ['sinister', '阴森马戏团'], ['enchanted', '秘法要塞'], ['pirate', '海盗基地']
];
function zoneZhName(hrid, en) {
    if (hasZh(en)) return en;
    var k = (String(hrid || '') + ' ' + String(en || '')).toLowerCase();
    for (var i = 0; i < ZONE_RULES.length; i++) if (k.indexOf(ZONE_RULES[i][0]) > -1) return ZONE_RULES[i][1];
    return en || String(hrid || '').replace('/actions/combat/', '');
}
var ITEM_ZH = {"Abyssal Essence": "地狱精华", "Advanced Coffee Crate": "进阶咖啡箱", "Advanced Food Crate": "进阶食物箱", "Advanced Tea Crate": "进阶茶叶箱", "Alchemy Essence": "炼金精华", "Alchemy Tea": "炼金茶", "Amber": "琥珀", "Antenna": "触角", "Antlers": "鹿角", "Apple": "苹果", "Apple Gummy": "苹果软糖", "Apple Yogurt": "苹果酸奶", "Aqua Essence": "海洋精华", "Artisan Tea": "工匠茶", "Attack Coffee": "攻击咖啡", "Bark": "树皮", "Basic Coffee Crate": "基础咖啡箱", "Basic Food Crate": "基础食物箱", "Basic Tea Crate": "基础茶叶箱", "Beak": "喙", "Bear Essence": "熊熊精华", "Bear Fluff": "熊毛", "Berry": "浆果", "Bishop's Scroll": "主教卷轴", "Blackberry": "黑莓", "Blackberry Cake": "黑莓蛋糕", "Blackberry Donut": "黑莓甜甜圈", "Blessed Tea": "福气茶", "Blood": "血液", "Blue Guild Credit": "蓝色公会信用点", "Blue Key Fragment": "蓝色钥匙碎片", "Blueberry": "蓝莓", "Blueberry Cake": "蓝莓蛋糕", "Blueberry Donut": "蓝莓甜甜圈", "Bone": "骨头", "Brain": "大脑", "Brewing Essence": "冲泡精华", "Brewing Tea": "冲泡茶", "Brown Guild Credit": "棕色公会信用点", "Brown Key Fragment": "棕色钥匙碎片", "Burning Key Fragment": "燃烧钥匙碎片", "Butter": "黄油", "Carapace": "甲壳", "Catalytic Tea": "催化茶", "Channeling Coffee": "吟唱咖啡", "Cheese": "奶酪", "Cheesesmithing Essence": "奶酪锻造精华", "Cheesesmithing Tea": "奶酪锻造茶", "Chimerical Chest": "奇幻宝箱", "Chimerical Chest Key": "奇幻宝箱钥匙", "Chimerical Entry Key": "奇幻钥匙", "Chimerical Essence": "奇幻精华", "Chimerical Refinement Chest": "奇幻精炼宝箱", "Chimerical Token": "奇幻代币", "Chitin": "几丁质", "Chocolate": "巧克力", "Claw": "爪子", "Clay": "黏土", "Cocoa Bean": "可可豆", "Coffee Bean": "咖啡豆", "Coin": "金币", "Cooking Essence": "烹饪精华", "Cooking Tea": "烹饪茶", "Coral": "珊瑚", "Cowbell": "牛铃", "Crafting Essence": "制作精华", "Crafting Tea": "制作茶", "Cream": "奶油", "Critical Coffee": "暴击咖啡", "Crystal": "水晶", "Dark Key Fragment": "黑暗钥匙碎片", "Defense Coffee": "防御咖啡", "Donut": "甜甜圈", "Dragon Fruit": "火龙果", "Dragon Fruit Gummy": "火龙果软糖", "Dragon Fruit Yogurt": "火龙果酸奶", "Efficiency Tea": "效率茶", "Egg": "鸡蛋", "Enchanted Chest": "秘法宝箱", "Enchanted Chest Key": "秘法宝箱钥匙", "Enchanted Entry Key": "秘法钥匙", "Enchanted Essence": "秘法精华", "Enchanted Refinement Chest": "秘法精炼宝箱", "Enchanted Token": "秘法代币", "Enhancing Essence": "强化精华", "Enhancing Tea": "强化茶", "Expert Coffee Crate": "专家咖啡箱", "Expert Food Crate": "专家食物箱", "Expert Tea Crate": "专家茶叶箱", "Eye": "眼球", "Fang": "獠牙", "Feather": "羽毛", "Fin": "鱼鳍", "Flour": "面粉", "Flower": "花", "Foraging Essence": "采摘精华", "Foraging Tea": "采摘茶", "Fur": "毛皮", "Gathering Tea": "采集茶", "Gem": "宝石", "Gill": "鱼鳃", "Glass": "玻璃", "Gobo Essence": "哥布林精华", "Gold Guild Credit": "金色公会信用点", "Golem Essence": "魔像精华", "Goo": "黏液", "Gourmet Tea": "美食茶", "Green Guild Credit": "绿色公会信用点", "Green Key Fragment": "绿色钥匙碎片", "Guild Token": "公会代币", "Gummy": "软糖", "Gummy Bear": "软糖熊", "Heart": "心脏", "Herb": "草药", "Hide": "兽皮", "Honey": "蜂蜜", "Hoof": "蹄子", "Horn": "角", "Intelligence Coffee": "智力咖啡", "Jungle Essence": "丛林精华", "Labyrinth Essence": "迷宫精华", "Labyrinth Refinement Chest": "迷宫精炼宝箱", "Labyrinth Token": "迷宫代币", "Large Artisan's Crate": "大工匠匣", "Large Meteorite Cache": "大陨石舱", "Large Treasure Chest": "大宝箱", "Leaf": "叶子", "Leather": "皮革", "Leg": "腿", "Log": "原木", "Lucky Coffee": "幸运咖啡", "Magic Coffee": "魔法咖啡", "Mane": "鬃毛", "Marsberry": "火星莓", "Marsberry Cake": "火星莓蛋糕", "Marsberry Donut": "火星莓甜甜圈", "Medium Artisan's Crate": "中工匠匣", "Medium Meteorite Cache": "中陨石舱", "Medium Treasure Chest": "中宝箱", "Melee Coffee": "近战咖啡", "Membrane": "膜", "Milk": "牛奶", "Milking Essence": "挤奶精华", "Milking Tea": "挤奶茶", "Mooberry": "哞莓", "Mooberry Cake": "哞莓蛋糕", "Mooberry Donut": "哞莓甜甜圈", "Moonstone": "月亮石", "Moss": "苔藓", "Mushroom": "蘑菇", "Nectar": "花蜜", "Nut": "坚果", "Orange": "橙子", "Orange Gummy": "橙子软糖", "Orange Key Fragment": "橙色钥匙碎片", "Orange Yogurt": "橙子酸奶", "Peach": "桃子", "Peach Gummy": "桃子软糖", "Peach Yogurt": "桃子酸奶", "Pearl": "珍珠", "Pelt": "兽皮", "Pirate Chest": "海盗宝箱", "Pirate Chest Key": "海盗宝箱钥匙", "Pirate Entry Key": "海盗钥匙", "Pirate Essence": "海盗精华", "Pirate Refinement Chest": "海盗精炼宝箱", "Pirate Token": "海盗代币", "Plum": "李子", "Plum Gummy": "李子软糖", "Plum Yogurt": "李子酸奶", "Pollen": "花粉", "Processing Tea": "加工茶", "Purple Guild Credit": "紫色公会信用点", "Purple Key Fragment": "紫色钥匙碎片", "Purple's Gift": "小紫牛的礼物", "Ranged Coffee": "远程咖啡", "Red Guild Credit": "红色公会信用点", "Resin": "树脂", "Root": "根", "Sand": "沙子", "Sap": "树液", "Scale": "鳞片", "Seed": "种子", "Shell": "贝壳", "Silk": "丝绸", "Silver Guild Credit": "银色公会信用点", "Sinister Chest": "阴森宝箱", "Sinister Chest Key": "阴森宝箱钥匙", "Sinister Entry Key": "阴森钥匙", "Sinister Essence": "阴森精华", "Sinister Refinement Chest": "阴森精炼宝箱", "Sinister Token": "阴森代币", "Slime": "史莱姆凝胶", "Small Artisan's Crate": "小工匠匣", "Small Meteorite Cache": "小陨石舱", "Small Treasure Chest": "小宝箱", "Sorcerer Essence": "法师精华", "Soul Fragment": "灵魂碎片", "Spaceberry": "太空莓", "Spaceberry Cake": "太空莓蛋糕", "Spaceberry Donut": "太空莓甜甜圈", "Stamina Coffee": "耐力咖啡", "Star Fragment": "星光碎片", "Star Fruit": "杨桃", "Star Fruit Gummy": "杨桃软糖", "Star Fruit Yogurt": "杨桃酸奶", "Stinger": "毒刺", "Stone": "石头", "Stone Key Fragment": "石头钥匙碎片", "Strawberry": "草莓", "Strawberry Cake": "草莓蛋糕", "Strawberry Donut": "草莓甜甜圈", "Sugar": "糖", "Sunstone": "太阳石", "Super Alchemy Tea": "超级炼金茶", "Super Attack Coffee": "超级攻击咖啡", "Super Brewing Tea": "超级冲泡茶", "Super Cheesesmithing Tea": "超级奶酪锻造茶", "Super Cooking Tea": "超级烹饪茶", "Super Crafting Tea": "超级制作茶", "Super Defense Coffee": "超级防御咖啡", "Super Enhancing Tea": "超级强化茶", "Super Foraging Tea": "超级采摘茶", "Super Intelligence Coffee": "超级智力咖啡", "Super Magic Coffee": "超级魔法咖啡", "Super Melee Coffee": "超级近战咖啡", "Super Milking Tea": "超级挤奶茶", "Super Ranged Coffee": "超级远程咖啡", "Super Stamina Coffee": "超级耐力咖啡", "Super Tailoring Tea": "超级缝纫茶", "Super Woodcutting Tea": "超级伐木茶", "Swamp Essence": "沼泽精华", "Swiftness Coffee": "迅捷咖啡", "Tail": "尾巴", "Tailoring Essence": "缝纫精华", "Tailoring Tea": "缝纫茶", "Talon": "利爪", "Task Token": "任务代币", "Tea Leaf": "茶叶", "Thread": "线", "Tusk": "獠牙", "Twilight Essence": "暮光精华", "Ultra Alchemy Tea": "究极炼金茶", "Ultra Attack Coffee": "究极攻击咖啡", "Ultra Brewing Tea": "究极冲泡茶", "Ultra Cheesesmithing Tea": "究极奶酪锻造茶", "Ultra Cooking Tea": "究极烹饪茶", "Ultra Crafting Tea": "究极制作茶", "Ultra Defense Coffee": "究极防御咖啡", "Ultra Enhancing Tea": "究极强化茶", "Ultra Foraging Tea": "究极采摘茶", "Ultra Intelligence Coffee": "究极智力咖啡", "Ultra Magic Coffee": "究极魔法咖啡", "Ultra Melee Coffee": "究极近战咖啡", "Ultra Milking Tea": "究极挤奶茶", "Ultra Ranged Coffee": "究极远程咖啡", "Ultra Stamina Coffee": "究极耐力咖啡", "Ultra Tailoring Tea": "究极缝纫茶", "Ultra Woodcutting Tea": "究极伐木茶", "Venom": "毒液", "Vine": "藤蔓", "Wheat": "小麦", "White Guild Credit": "白色公会信用点", "White Key Fragment": "白色钥匙碎片", "Wing": "翅膀", "Wisdom Coffee": "经验咖啡", "Wisdom Tea": "经验茶", "Woodcutting Essence": "伐木精华", "Woodcutting Tea": "伐木茶", "Wool": "羊毛", "Yogurt": "酸奶"};
var MON_ZH = {
    fly: '苍蝇', jerry: '杰瑞', skunk: '臭鼬', porcupine: '豪猪', slime: '史莱姆',
    frog: '青蛙', snake: '蛇', swamp_bug: '沼泽虫', crocodile: '鳄鱼', shoebill: '鲸头鹳',
    snail: '蜗牛', crab: '螃蟹', seahorse: '海马', dolphin: '海豚', turtle: '海龟', betta: '斗鱼',
    mushroom: '蘑菇怪', fairy: '小精灵', centaur: '半人马', centaur_archer: '半人马弓箭手',
    treant: '树人', moon_butterfly: '月神之蝶', luna_moth: '月神之蝶', jungle_sprite: '丛林精灵',
    goblin_spear: '哥布林矛手', goblin_dagger: '哥布林刺客', goblin_mace: '哥布林锤手',
    goblin_archer: '哥布林弓手', goblin_mage: '哥布林法师', goblin_chief: '哥布林酋长', gobo_chief: '哥布林酋长',
    eye_single: '独眼怪', eye_double: '双眼怪', eye_multi: '多眼怪', beholder: '眼魔',
    wizard_novice: '巫师学徒', wizard_frost: '冰霜巫师', wizard_fire: '火焰巫师',
    wizard_arcane: '奥术巫师', wizard_archmage: '大法师',
    gummy_bear: '软糖熊', panda: '熊猫', black_bear: '黑熊', brown_bear: '棕熊',
    polar_bear: '北极熊', red_panda: '小熊猫', grizzly_bear: '灰熊',
    golem_magnet: '磁石魔像', golem_stalactite: '钟乳石魔像', golem_granite: '花岗岩魔像', golem_crystal: '水晶魔像',
    zombie: '僵尸', vampire: '吸血鬼', werewolf: '狼人', reaper: '死神',
    abyss_imp: '深渊小鬼', soul_hunter: '灵魂猎手', hell_warlock: '地狱术士', demon_lord: '恶魔领主',
    butterfly_cat: '蝴蝶猫', jackalope: '鹿角兔', camel_dodo: '骆驼渡渡鸟', manticore: '蝎狮', griffin: '狮鹫',
    circus_rabbit: '马戏团兔子', circus_bear: '马戏团熊', acrobat: '杂技演员', juggler: '杂耍艺人',
    magician: '魔术师', clown: '小丑',
    squire: '侍从', knight: '骑士', bishop: '主教', rook: '车', queen: '皇后', king: '国王',
    pirate_parrot: '海盗鹦鹉', hammerhead: '锤头鲨', pirate_archer: '海盗弓手',
    skeleton_captain: '骷髅船长', cat_captain: '猫船长', octopus: '章鱼'
};
/* 掉落物/怪物汉化补充（战斗相关全集） */
(function () {
    var itemExtra = {
        'Advanced Attack Charm': '进阶攻击护符', 'Advanced Defense Charm': '进阶防御护符',
        'Advanced Intelligence Charm': '进阶智力护符', 'Advanced Magic Charm': '进阶魔法护符',
        'Advanced Melee Charm': '进阶近战护符', 'Advanced Ranged Charm': '进阶远程护符',
        'Advanced Stamina Charm': '进阶耐力护符', 'Amethyst': '紫水晶', 'Aqua Arrow': '水箭技能书',
        'Arcane Log': '奥术原木', 'Azure Cheese': '蔚蓝奶酪', 'Bamboo Branch': '竹枝',
        'Bamboo Fabric': '竹纤维布', 'Basic Attack Charm': '基础攻击护符', 'Basic Defense Charm': '基础防御护符',
        'Basic Intelligence Charm': '基础智力护符', 'Basic Magic Charm': '基础魔法护符',
        'Basic Melee Charm': '基础近战护符', 'Basic Ranged Charm': '基础远程护符',
        'Basic Stamina Charm': '基础耐力护符', 'Beast Hide': '野兽皮', 'Berserk': '狂暴技能书',
        'Birch Log': '桦木原木', 'Black Bear Fluff': '黑熊绒毛', 'Black Tea Leaf': '红茶叶',
        'Burble Cheese': '咕噜奶酪', 'Burble Milk': '咕噜牛奶', 'Burble Tea Leaf': '咕噜茶叶',
        'Cedar Log': '雪松原木', 'Centaur Hoof': '半人马蹄', 'Chrono Sphere': '时空球',
        'Cleave': '顺劈技能书', 'Cocoon': '蚕茧', 'Colossus Core': '巨像核心', 'Cotton': '棉花',
        'Cotton Fabric': '棉布', 'Crab Pincer': '蟹钳', 'Crimson Cheese': '绯红奶酪',
        'Crimson Milk': '绯红牛奶', 'Critical Aura': '暴击光环技能书', 'Demonic Core': '恶魔核心',
        'Elemental Affinity': '元素亲和技能书', 'Elusiveness': '灵巧技能书', 'Emp Tea Leaf': '经验茶叶',
        'Entangle': '缠绕技能书', 'Eye Of The Watcher': '守望者之眼', 'Eyessence': '眼球精华',
        'Fierce Aura': '凶猛光环技能书', 'Fireball': '火球技能书', 'Firestorm': '火焰风暴技能书',
        'Flame Arrow': '火焰箭技能书', 'Flame Blast': '火焰冲击技能书', 'Flaming Cloth': '火焰布',
        'Flax': '亚麻', 'Frenzy': '狂热技能书', 'Frost Sphere': '寒霜球', 'Frost Surge': '寒霜涌动技能书',
        'Garnet': '石榴石', 'Gator Vest': '鳄鱼背心', 'Ginkgo Log': '银杏原木', 'Gobo Boomstick': '哥布林火枪',
        'Gobo Defender': '哥布林防御者', 'Gobo Hide': '哥布林皮', 'Gobo Rag': '哥布林破布',
        'Gobo Shooter': '哥布林射手', 'Gobo Slasher': '哥布林砍刀', 'Gobo Smasher': '哥布林重锤',
        'Gobo Stabber': '哥布林匕首', 'Goggles': '护目镜', 'Green Tea Leaf': '绿茶叶',
        'Grizzly Bear Fluff': '灰熊绒毛', 'Guardian Aura': '守护光环技能书', 'Heal': '治疗技能书',
        'Holy Milk': '圣牛奶', 'Ice Spear': '冰矛技能书', 'Icy Cloth': '寒冰布', 'Impale': '穿刺技能书',
        'Infernal Ember': '地狱余烬', 'Insanity': '疯狂技能书', 'Invincible': '无敌技能书',
        'Jade': '翡翠', 'Linen Fabric': '亚麻布', 'Living Granite': '活体花岗岩', 'Luna Wing': '月神之翼',
        'Magnet': '磁石', 'Magnifying Glass': '放大镜', 'Maim': '重创技能书', 'Marine Scale': '海洋鳞片',
        'Minor Heal': '小治疗技能书', 'Moolong Tea Leaf': '哞龙茶叶', 'Mystic Aura': '秘法光环技能书',
        "Nature's Veil": '自然面纱技能书', 'Panda Fluff': '熊猫绒毛', 'Poke': '戳击技能书',
        'Polar Bear Fluff': '北极熊绒毛', 'Precision': '精准技能书', 'Provoke': '挑衅技能书',
        'Puncture': '穿孔技能书', 'Purpleheart Log': '紫心木原木', 'Quick Aid': '快速援助技能书',
        'Quick Shot': '快速射击技能书', 'Radiant Fiber': '辉光纤维', 'Rain Of Arrows': '箭雨技能书',
        'Rainbow Milk': '彩虹牛奶', 'Red Panda Fluff': '小熊猫绒毛', 'Red Tea Leaf': '红茶茶叶',
        'Redwood Log': '红杉原木', 'Rejuvenate': '回春技能书', 'Reptile Hide': '爬行兽皮',
        'Revenant Anima': '亡魂精魄', 'Revive': '复活技能书', 'Rough Hide': '粗糙兽皮',
        'Scratch': '抓挠技能书', 'Shoebill Feather': '鲸头鹳羽毛', 'Silencing Shot': '沉默射击技能书',
        'Silk Fabric': '丝绸布', 'Smack': '猛击技能书', 'Snail Shell': '蜗牛壳', 'Snake Fang': '蛇牙',
        "Sorcerer's Sole": '巫师鞋底', 'Speed Aura': '速度光环技能书', 'Spike Shell': '尖刺壳技能书',
        'Stalactite Shard': '钟乳石碎片', 'Steady Shot': '稳固射击技能书', 'Stunning Blow': '眩晕打击技能书',
        'Sweep': '横扫技能书', 'Taunt': '嘲讽技能书', 'Tome Of Healing': '治疗之书',
        'Tome Of The Elements': '元素之书', 'Toughness': '坚韧技能书', 'Toxic Pollen': '毒花粉技能书',
        'Treant Bark': '树人树皮', 'Turtle Shell': '龟壳', 'Umbral Hide': '幽暗兽皮',
        'Umbral Leather': '幽暗皮革', 'Vampire Fang': '吸血鬼獠牙', 'Vampirism': '吸血技能书',
        'Verdant Cheese': '翠绿奶酪', 'Water Strike': '水击技能书', 'Werewolf Claw': '狼人利爪'
    };
    Object.keys(itemExtra).forEach(function (k) { if (!ITEM_ZH[k]) ITEM_ZH[k] = itemExtra[k]; });
    var monExtra = {
        abyssal_imp: '深渊小鬼', acrobat: '杂技演员', anchor_shark: '锚鲨', aquahorse: '水马',
        black_bear: '黑熊', brine_marksman: '盐水神射手', butterjerry: '黄油杰瑞',
        captain_fishhook: '鱼钩船长', centaur_archer: '半人马弓箭手', chronofrost_sorcerer: '时霜巫师',
        crystal_colossus: '水晶巨像', cyclops: '独眼巨人', demonic_overlord: '恶魔霸主',
        deranged_jester: '疯狂小丑', dodocamel: '骆驼渡渡鸟', dryad: '树精', dusk_revenant: '黄昏亡魂',
        elementalist: '元素使', enchanted_bishop: '秘法主教', enchanted_king: '秘法国王',
        enchanted_knight: '秘法骑士', enchanted_pawn: '秘法士兵', enchanted_queen: '秘法皇后',
        enchanted_rook: '秘法车', eye: '独眼怪', eyes: '双眼怪', flame_sorcerer: '火焰巫师',
        fly: '苍蝇', frost_sniper: '寒霜狙击手', giant_mantis: '巨型螳螂', giant_scorpion: '巨型蝎子',
        giant_shoebill: '巨型鲸头鹳', gobo_chieftain: '哥布林酋长', granite_golem: '花岗岩魔像',
        griffin: '狮鹫', grizzly_bear: '灰熊', gummy_bear: '软糖熊', infernal_warlock: '地狱术士',
        jackalope: '鹿角兔', juggler: '杂耍艺人', jungle_sprite: '丛林精灵', luna_empress: '月神女皇',
        magician: '魔术师', magnetic_golem: '磁石魔像', manticore: '蝎狮', marine_huntress: '海洋猎手',
        mimic: '宝箱怪', myconid: '蘑菇怪', novice_sorcerer: '巫师学徒', panda: '熊猫',
        polar_bear: '北极熊', porcupine: '豪猪', pyre_hunter: '火葬猎手', rabid_rabbit: '疯兔子',
        red_panda: '小熊猫', salamander: '火蜥蜴', shadow_archer: '暗影弓手', siren: '海妖',
        skunk: '臭鼬', slimy: '史莱姆', soul_hunter: '灵魂猎手', squawker: '聒噪鹦鹉',
        stalactite_golem: '钟乳石魔像', swampy: '沼泽怪', the_kraken: '北海巨妖',
        the_watcher: '守望者', tidal_conjuror: '潮汐召唤师', treant: '树人', vampire: '吸血鬼',
        veyes: '多眼怪', werewolf: '狼人', zombie: '僵尸', zombie_bear: '僵尸熊',
        gobo_boomy: '哥布林爆破手', gobo_shooty: '哥布林弓手', gobo_slashy: '哥布林砍手',
        gobo_smashy: '哥布林锤手', gobo_stabby: '哥布林刺客', nom_nom: '诺姆诺姆',
        alligator: '鳄鱼', crab: '螃蟹', frog: '青蛙', rat: '杰瑞', sea_snail: '海蜗牛',
        snake: '蛇', turtle: '海龟', ice_sorcerer: '冰霜巫师'
    };
    Object.keys(monExtra).forEach(function (k) { if (!MON_ZH[k]) MON_ZH[k] = monExtra[k]; });
})();

function slugTitle(hrid) {
    return String(hrid || '').replace(/^\/[^/]+\//, '').replace(/_/g, ' ')
        .replace(/\b\w/g, function (c) { return c.toUpperCase(); });
}
function itemEnName(hrid) {
    var d = clientData && clientData.itemDetailMap && clientData.itemDetailMap[hrid];
    return (d && d.name) || slugTitle(hrid);
}
function itemName(hrid) {
    var en = itemEnName(hrid);
    if (hasZh(en)) return en;
    return ITEM_ZH[en] || ITEM_ZH[slugTitle(hrid)] || en;
}
function monsterName(hrid, en) {
    if (hasZh(en)) return en;
    var slug = String(hrid || '').replace('/monsters/', '');
    return MON_ZH[slug] || en || slugTitle(hrid);
}
function price(hrid, side) { // 官方 json：a=最低要价(ask)，b=最高出价(bid)
    if (hrid === '/items/coin') return 1;
    if (!market) return 0;
    var e = null;
    if (marketByName) e = market[itemEnName(hrid)] || market[String(hrid).replace('/items/', '').replace(/_/g, ' ')];
    else {
        var m = market[hrid];
        if (m) e = m['0'] || m[0] || m;
    }
    if (!e) return 0;
    var ask = (e.a !== undefined ? e.a : e.ask), bid = (e.b !== undefined ? e.b : e.bid);
    if (!(ask > 0)) ask = bid;
    if (!(bid > 0)) bid = ask;
    if (!(ask > 0) && !(bid > 0)) return 0;
    if (side === 'mid') return ((ask > 0 ? ask : bid) + (bid > 0 ? bid : ask)) / 2;
    var v = side === 'ask' ? ask : bid;
    return v && v > 0 ? v : 0;
}
function incomeSide() { return priceMode === 'ask' ? 'ask' : priceMode === 'mid' ? 'mid' : 'bid'; }
function costSide() { return priceMode === 'bid' ? 'bid' : priceMode === 'mid' ? 'mid' : 'ask'; }
function priceModeText() {
    return priceMode === 'bid' ? '全收购价' : priceMode === 'ask' ? '全出售价'
        : priceMode === 'mid' ? '均价' : '保守（收入收购/成本出售）';
}

/* ============ 固定种子随机（mulberry32） ============ */
var rng = Math.random;
function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        var t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
function playerSeedKey() {
    if (!playerSnap) return 'none';
    var cd = playerSnap.combatDetails || {}, st = cd.combatStats || {};
    var parts = [cd.staminaLevel, cd.intelligenceLevel, cd.attackLevel, cd.meleeLevel,
        cd.defenseLevel, cd.rangedLevel, cd.magicLevel].join(',');
    Object.keys(st).sort().forEach(function (k) {
        var v = st[k];
        parts += '|' + k + '=' + (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
    });
    parts += '|技能:' + (playerSnap.abilities || []).map(function (a) {
        return a.abilityHrid + '@' + a.level + (a.triggers ? JSON.stringify(a.triggers) : '');
    }).sort().join(',');
    parts += '|消耗:' + (playerSnap.consumables || []).map(function (c) {
        return c.itemHrid + (c.triggers ? JSON.stringify(c.triggers) : '');
    }).sort().join(',');
    parts += '|装备:' + (playerSnap.equipmentHrids || []).slice().sort().join(',');
    if (permBuffs.length) parts += '|永久:' + permBuffs.map(function (b) {
        return b.uniqueHrid + ':' + Math.round(b.ratioBoost * 1e5) + ':' + Math.round(b.flatBoost * 1e5);
    }).sort().join(',');
    return parts;
}
function zoneSeed(zone, tier) { return hashStr(playerSeedKey() + '#' + zone.hrid + '#' + tier); }
function seedText(seed) { return '#' + ('0000000' + (seed >>> 0).toString(16)).slice(-8); }

/* ============ 数据加载 ============ */
function loadClientData() {
    if (clientData) return true;
    try {
        var raw = localStorage.getItem('initClientData');
        if (!raw) return false;
        var json = (typeof LZString !== 'undefined') ? LZString.decompressFromUTF16(raw) : null;
        if (!json) return false;
        var obj = JSON.parse(json);
        if (!obj || obj.type !== 'init_client_data') return false;
        clientData = obj;
        status.data = true;
        buildZones();
        return true;
    } catch (e) { return false; }
}
function buildZones() {
    zones = [];
    var map = (clientData && clientData.actionDetailMap) || {};
    Object.keys(map).forEach(function (hrid) {
        if (hrid.indexOf('/actions/combat/') !== 0) return;
        var a = map[hrid];
        if (!a || !a.combatZoneInfo) return;
        var z = {
            hrid: hrid, name: zoneZhName(hrid, a.name), nameEn: a.name || '',
            isDungeon: !!a.combatZoneInfo.isDungeon,
            maxDifficulty: num(a.maxDifficulty, 5),
            spawns: [], bossSpawns: [], battlesPerBoss: 0,
            maxSpawnCount: 1, maxTotalStrength: 999,
            dungeon: null, keyItemHrid: '', rewardDropTable: [], maxWaves: 0
        };
        var fi = a.combatZoneInfo.fightInfo;
        if (a.combatZoneInfo.isDungeon && a.combatZoneInfo.dungeonInfo) {
            var di0 = a.combatZoneInfo.dungeonInfo;
            z.dungeon = di0;
            z.keyItemHrid = di0.keyItemHrid || '';
            z.rewardDropTable = di0.rewardDropTable || [];
            z.maxWaves = num(di0.maxWaves, 0);
            if (!z.maxWaves) return;
        } else if (fi && fi.randomSpawnInfo && fi.randomSpawnInfo.spawns) {
            z.spawns = fi.randomSpawnInfo.spawns || [];
            z.maxSpawnCount = num(fi.randomSpawnInfo.maxSpawnCount, 1);
            z.maxTotalStrength = num(fi.randomSpawnInfo.maxTotalStrength, 999);
            z.bossSpawns = fi.bossSpawns || [];
            z.battlesPerBoss = num(fi.battlesPerBoss, 0);
            // 真区域：生成池至少 3 种怪（单怪行动是图鉴单挑，不进日利排行）
            if (!z.isDungeon && z.spawns.length < 3) return;
        } else return;
        zones.push(z);
    });
    var seenName = {}, dedup = [];
    zones.forEach(function (z) {
        if (seenName[z.name]) return;
        seenName[z.name] = 1; dedup.push(z);
    });
    zones = dedup;
    status.zones = zones.length;
}
function loadMarket() {
    try {
        var m1 = JSON.parse(localStorage.getItem('MWITools_marketAPI_json') || 'null');
        if (m1 && m1.marketData) { market = m1.marketData; marketByName = false; status.market = true; }
    } catch (e) {}
    if (!market) {
        try {
            var m2 = JSON.parse(localStorage.getItem('Edible_Tools_marketAPI_json') || 'null');
            if (m2 && m2.market) { market = m2.market; marketByName = true; status.market = true; }
        } catch (e) {}
    }
    var host = location.hostname.indexOf('milkywayidlecn') > -1
        ? 'https://www.milkywayidlecn.com' : 'https://www.milkywayidle.com';
    fetch(host + '/game_data/marketplace.json').then(function (r) { return r.json(); }).then(function (d) {
        if (d && d.marketData) {
            market = d.marketData; marketByName = false; status.market = true;
            simCache = {};
            refreshLabels();
        }
    }).catch(function () {});
}

/* ============ 玩家快照（自动获取，无需手填） ============ */
function normTriggers(list) {
    if (!Array.isArray(list) || !list.length) return null;
    var out = [];
    list.forEach(function (t) {
        if (t && t.dependencyHrid && t.conditionHrid && t.comparatorHrid)
            out.push({ dependencyHrid: t.dependencyHrid, conditionHrid: t.conditionHrid,
                comparatorHrid: t.comparatorHrid, value: num(t.value) });
    });
    return out.length ? out : null;
}

/* ============ 永久增益自动读取（房屋/公会/成就/社区/通行证/个人） ============
 * 首选：服务端已按等级算好的 *ActionTypeBuffsMap['/action_types/combat']（官方前端同字段）。
 * 装备/消耗品增益不取：装备已含在 combatStats、消耗品在模拟内触发，取了会重复计。
 * 缺失时防御式推导：characterHouseRoomMap/characterGuildBuffMap 等级 + 静态表模板
 * （ratioBoost+(level-1)*ratioBoostLevelBonus，同模拟器 Buff 构造），成就按 tier 全解锁。 */
var PERM_SOURCES = [
    ['houseActionTypeBuffsMap', '房屋'], ['guildActionTypeBuffsMap', '公会'],
    ['achievementActionTypeBuffsMap', '成就'], ['communityActionTypeBuffsMap', '社区'],
    ['mooPassActionTypeBuffsMap', '通行证'], ['personalActionTypeBuffsMap', '个人']
];
function normPermBuff(b, source) {
    if (!b || !b.typeHrid) return null;
    var ratio = num(b.ratioBoost), flat = num(b.flatBoost);
    if (!ratio && !flat) return null;
    return { uniqueHrid: String(b.uniqueHrid || (source + ':' + b.typeHrid)),
        typeHrid: String(b.typeHrid), ratioBoost: ratio, flatBoost: flat, source: source };
}
function combatBuffList(map) {
    if (!map || typeof map !== 'object') return null;
    if (Array.isArray(map)) return map;
    var keys = ['/action_types/combat', 'combat'];
    for (var i = 0; i < keys.length; i++)
        if (Array.isArray(map[keys[i]])) return map[keys[i]];
    var ks = Object.keys(map);
    for (var j = 0; j < ks.length; j++)
        if (ks[j].indexOf('combat') > -1 && Array.isArray(map[ks[j]])) return map[ks[j]];
    return null;
}
function scaledBuff(tpl, level, source) {
    if (!tpl) return null;
    var lv = Math.max(1, num(level, 1));
    return normPermBuff({ uniqueHrid: tpl.uniqueHrid, typeHrid: tpl.typeHrid,
        ratioBoost: num(tpl.ratioBoost) + (lv - 1) * num(tpl.ratioBoostLevelBonus),
        flatBoost: num(tpl.flatBoost) + (lv - 1) * num(tpl.flatBoostLevelBonus) }, source);
}
function derivePermBuffs(obj) {
    // 仅在 ActionTypeBuffsMap 完全缺失时用；任一环节对不上就跳过，绝不猜数值
    var out = [];
    if (!clientData) return out;
    try {
        var rooms = obj.characterHouseRoomMap || {}, roomMap = clientData.houseRoomDetailMap || {};
        Object.keys(rooms).forEach(function (hrid) {
            var lv = num(rooms[hrid] && rooms[hrid].level), det = roomMap[hrid];
            if (!lv || !det) return;
            (det.actionBuffs || []).concat(det.globalBuffs || []).forEach(function (tpl) {
                var b = scaledBuff(tpl, lv, '房屋'); if (b) out.push(b);
            });
        });
        var guilds = obj.characterGuildBuffMap || {}, guildMap = clientData.guildBuffDetailMap || {};
        Object.keys(guilds).forEach(function (hrid) {
            var g = guilds[hrid], lv = num(g && (g.level !== undefined ? g.level : g));
            var det = guildMap[hrid];
            if (!lv || !det || det.isCombat !== true) return;
            (det.buffs || []).forEach(function (tpl) {
                var b = scaledBuff(tpl, lv, '公会'); if (b) out.push(b);
            });
        });
        var done = {};
        (obj.characterAchievements || []).forEach(function (a) {
            if (a && a.achievementHrid && a.isCompleted) done[a.achievementHrid] = 1;
        });
        var achMap = clientData.achievementDetailMap || {}, tierMap = clientData.achievementTierDetailMap || {};
        Object.keys(tierMap).forEach(function (th) {
            var tier = tierMap[th], all = true, any = false;
            Object.keys(achMap).forEach(function (ah) {
                if (achMap[ah] && achMap[ah].tierHrid === th) { any = true; if (!done[ah]) all = false; }
            });
            if (any && all && tier && tier.buff) {
                var b = scaledBuff(tier.buff, 1, '成就'); if (b) out.push(b);
            }
        });
    } catch (e) {}
    return out;
}
function updatePermBuffs(obj, partial) {
    // partial=true 时只替换本次消息携带的来源，其余保留
    try {
        var bySource = {};
        if (partial) permBuffs.forEach(function (b) {
            (bySource[b.source] = bySource[b.source] || []).push(b);
        });
        var gotAny = false;
        PERM_SOURCES.forEach(function (pair) {
            if (!(pair[0] in obj)) return;
            gotAny = true;
            var list = combatBuffList(obj[pair[0]]) || [];
            bySource[pair[1]] = list.map(function (b) { return normPermBuff(b, pair[1]); }).filter(Boolean);
        });
        if (!gotAny && !partial) {
            var derived = derivePermBuffs(obj);
            derived.forEach(function (b) { (bySource[b.source] = bySource[b.source] || []).push(b); });
            if (derived.length) gotAny = true;
        }
        if (!gotAny && partial) return;
        var next = [], counts = {};
        Object.keys(bySource).forEach(function (src) {
            bySource[src].forEach(function (b) { next.push(b); counts[src] = (counts[src] || 0) + 1; });
        });
        // 同 uniqueHrid 去重（后到覆盖，与 addBuff 语义一致）
        var seen = {}, dedup = [];
        for (var i = next.length - 1; i >= 0; i--) {
            if (seen[next[i].uniqueHrid]) continue;
            seen[next[i].uniqueHrid] = 1; dedup.unshift(next[i]);
        }
        permBuffs = dedup; permSourceCounts = counts; permSeen = true;
        simCache = {};
    } catch (e) {}
}
function permText() {
    if (!permSeen) return '永久增益未读到（刷新游戏页后自动读取）';
    if (!permBuffs.length) return '永久增益 0 项';
    var parts = Object.keys(permSourceCounts).map(function (k) {
        return k + permSourceCounts[k];
    });
    return '永久增益 ' + permBuffs.length + ' 项（' + parts.join('/') + '）';
}
function updatePartySize(obj) {
    try {
        var n = 0;
        if (Array.isArray(obj.players)) n = obj.players.length;
        else if (obj.partyInfo) {
            var slots = obj.partyInfo.partySlots || obj.partyInfo.slots || [];
            if (Array.isArray(slots)) n = slots.filter(function (x) {
                return x && (x.characterId || x.character || x.characterName);
            }).length;
            if (!n && obj.partyInfo.party && Array.isArray(obj.partyInfo.party.characterIds))
                n = obj.partyInfo.party.characterIds.length;
        }
        if (n >= 1 && n <= 5 && n !== partySize) { partySize = n; }
    } catch (e) {}
}

function snapshotFromBattle(obj) {
    try {
        updatePartySize(obj);
        var p = obj.players && obj.players[0];
        if (!p || !p.combatDetails) return;
        var equip = [];
        ['equipment', 'characterItems', 'items'].forEach(function (k) {
            var v = p[k];
            if (Array.isArray(v)) v.forEach(function (it) { if (it && it.itemHrid) equip.push(it.itemHrid); });
            else if (v && typeof v === 'object') Object.keys(v).forEach(function (kk) {
                if (v[kk] && v[kk].itemHrid) equip.push(v[kk].itemHrid);
            });
        });
        playerSnap = {
            name: (p.character && p.character.name) || '',
            combatDetails: p.combatDetails,
            abilities: (p.combatAbilities || []).filter(function (a) { return a && a.abilityHrid; })
                .map(function (a) {
                    return { abilityHrid: a.abilityHrid, level: num(a.level, 1),
                        triggers: normTriggers(a.triggers || a.combatTriggers) };
                }),
            consumables: (p.combatConsumables || []).filter(function (c) { return c && c.itemHrid; })
                .map(function (c) {
                    return { itemHrid: c.itemHrid, count: num(c.count),
                        triggers: normTriggers(c.triggers || c.combatTriggers) };
                }),
            equipmentHrids: equip,
            fromBattle: true
        };
        status.player = true;
        simCache = {};
        refreshLabels();
    } catch (e) {}
}
function snapshotFromChar(obj) {
    // 优先用 init_character_data 自带 combatUnit（与战斗快照同构）；缺失才由装备求和近似
    try {
        updatePermBuffs(obj, false);
        updatePartySize(obj);
        if (playerSnap && playerSnap.fromBattle) { refreshLabels(); return; }
        if (!clientData) return;
        var trigOf = function (map, hrid) {
            return normTriggers(map && (map[hrid] || map[String(hrid).replace(/^\//, '')]));
        };
        var cu = obj.combatUnit;
        if (cu && cu.combatDetails) {
            var equip0 = [];
            (obj.characterItems || []).forEach(function (it) {
                var loc = String(it.itemLocationHrid || '');
                if (loc.indexOf('/item_locations/') === 0 && !/\/inventory$/.test(loc) && !/_tool$/.test(loc))
                    equip0.push(it.itemHrid);
            });
            playerSnap = {
                name: (obj.character && obj.character.name) || '',
                combatDetails: cu.combatDetails,
                abilities: (cu.combatAbilities || obj.characterAbilities || [])
                    .filter(function (a) { return a && a.abilityHrid &&
                        (a.slotNumber === undefined || num(a.slotNumber, -1) >= 0); })
                    .map(function (a) {
                        return { abilityHrid: a.abilityHrid, level: num(a.level, 1),
                            triggers: normTriggers(a.triggers || a.combatTriggers) ||
                                trigOf(obj.abilityCombatTriggersMap, a.abilityHrid) };
                    }),
                consumables: (cu.combatConsumables || obj.combatConsumables || [])
                    .filter(function (c) { return c && c.itemHrid; })
                    .map(function (c) {
                        return { itemHrid: c.itemHrid, count: num(c.count),
                            triggers: normTriggers(c.triggers || c.combatTriggers) ||
                                trigOf(obj.consumableCombatTriggersMap, c.itemHrid) };
                    }),
                equipmentHrids: equip0
            };
            status.player = true;
            simCache = {};
            refreshLabels();
            return;
        }
        var skills = {};
        (obj.characterSkills || []).forEach(function (s) { skills[s.skillHrid] = num(s.level); });
        var stats = {}, weaponStyle = null, equip = [];
        (obj.characterItems || []).forEach(function (it) {
            var loc = String(it.itemLocationHrid || '');
            if (loc.indexOf('/item_locations/') !== 0 || /\/inventory$/.test(loc) || /_tool$/.test(loc)) return;
            var det = clientData.itemDetailMap && clientData.itemDetailMap[it.itemHrid];
            var ed = det && det.equipmentDetail;
            if (!ed || !ed.combatStats) return;
            equip.push(it.itemHrid);
            var table = clientData.enhancementLevelTotalBonusMultiplierTable || {};
            var mult = num(table[it.enhancementLevel] !== undefined ? table[it.enhancementLevel] : table[String(it.enhancementLevel)]);
            Object.keys(ed.combatStats).forEach(function (k) {
                var v = ed.combatStats[k];
                if (typeof v === 'number') stats[k] = num(stats[k]) + v + mult * num(ed.combatEnhancementBonuses && ed.combatEnhancementBonuses[k]);
                else if (k === 'combatStyleHrids' && Array.isArray(v) && v[0]) weaponStyle = v[0];
                else if (k === 'damageType') stats.damageType = v;
            });
            if (ed.combatStats.attackInterval) stats.attackInterval = ed.combatStats.attackInterval;
        });
        if (weaponStyle) stats.combatStyleHrid = weaponStyle;
        var abilities = [];
        (obj.characterAbilities || []).forEach(function (a) {
            if (a && a.abilityHrid && num(a.slotNumber, -1) >= 0)
                abilities.push({ abilityHrid: a.abilityHrid, level: num(a.level, 1),
                    triggers: normTriggers(a.triggers || a.combatTriggers) ||
                        trigOf(obj.abilityCombatTriggersMap, a.abilityHrid) });
        });
        var consumables = (obj.combatConsumables || []).filter(function (c) { return c && c.itemHrid; })
            .map(function (c) {
                return { itemHrid: c.itemHrid, count: num(c.count),
                    triggers: normTriggers(c.triggers || c.combatTriggers) ||
                        trigOf(obj.consumableCombatTriggersMap, c.itemHrid) };
            });
        playerSnap = {
            name: (obj.character && obj.character.name) || '',
            combatDetails: {
                staminaLevel: skills['/skills/stamina'] || 1,
                intelligenceLevel: skills['/skills/intelligence'] || 1,
                attackLevel: skills['/skills/attack'] || 1,
                meleeLevel: skills['/skills/melee'] || 1,
                defenseLevel: skills['/skills/defense'] || 1,
                rangedLevel: skills['/skills/ranged'] || 1,
                magicLevel: skills['/skills/magic'] || 1,
                combatStats: stats
            },
            abilities: abilities, consumables: consumables,
            equipmentHrids: equip, approx: true
        };
        status.player = true;
        simCache = {};
        refreshLabels();
    } catch (e) {}
}

/* ============ 战斗单位与增益（公式同 azhu949 模拟器 combatUnit.js，MIT） ============ */
var STYLES = ['stab', 'slash', 'smash', 'ranged', 'magic'];
var LEVEL_KEYS = ['stamina', 'intelligence', 'attack', 'melee', 'defense', 'ranged', 'magic'];
function styleOf(stats) {
    var h = String((stats && (stats.combatStyleHrid || (stats.combatStyleHrids || [])[0])) || '');
    for (var i = 0; i < STYLES.length; i++) if (h.indexOf(STYLES[i]) > -1) return STYLES[i];
    return 'slash';
}
function damageTypeOf(stats, effect) {
    var dt = String((effect && effect.damageType) || (stats && stats.damageType) || '');
    if (dt.indexOf('water') > -1) return 'water';
    if (dt.indexOf('nature') > -1) return 'nature';
    if (dt.indexOf('fire') > -1) return 'fire';
    return 'physical';
}
function makeUnit(cd, tierScale, isPlayer, equipmentHrids) {
    if (!cd) return null;
    var s = cd.combatStats || {};
    var lv = {
        stamina: num(cd.staminaLevel), intelligence: num(cd.intelligenceLevel),
        attack: num(cd.attackLevel), melee: num(cd.meleeLevel),
        defense: num(cd.defenseLevel), ranged: num(cd.rangedLevel), magic: num(cd.magicLevel)
    };
    if (tierScale) { // 怪物难度缩放：等级 (1+0.25t)(lv+20t)，防御 (1+0.15t)(lv+20t)
        var t = tierScale, lm = 1 + 0.25 * t, dm = 1 + 0.15 * t, bonus = 20 * t;
        ['stamina', 'intelligence', 'attack', 'melee', 'ranged', 'magic'].forEach(function (k) {
            lv[k] = lm * (lv[k] + bonus);
        });
        lv.defense = dm * (lv.defense + bonus);
    }
    var baseStats = {};
    Object.keys(s).forEach(function (k) { baseStats[k] = s[k]; });
    if (!baseStats.attackInterval) baseStats.attackInterval = num(cd.attackInterval, 3e9);
    var u = {
        isPlayer: !!isPlayer, baseLv: lv, baseStats: baseStats,
        style: styleOf(s), damageType: damageTypeOf(s, null),
        equipmentHrids: equipmentHrids || [],
        buffs: {}, derived: null, dirty: true,
        hp: 0, mp: 0, nextAttack: 0, castUntil: 0, pendingAbility: null,
        stunUntil: 0, blindUntil: 0, silenceUntil: 0,
        curseStacks: 0, furyStacks: 0, weakenStacks: 0,
        abilities: [], consumables: [], dots: [], hots: []
    };
    recompute(u);
    u.hp = u.derived.maxHP; u.mp = u.derived.maxMP;
    return u;
}
var ZERO_BOOST = { ratio: 0, flat: 0 };
function buffBoost(u, typeKey) { // 同 type 全部 unique 求和（getBuffBoost 语义）
    return (u._boostMap && u._boostMap[typeKey]) || ZERO_BOOST;
}
function buildBoostMap(u) {
    var map = {};
    Object.keys(u.buffs).forEach(function (k) {
        var b = u.buffs[k];
        var e = map[b.typeKey] || (map[b.typeKey] = { ratio: 0, flat: 0 });
        e.ratio += b.ratio; e.flat += b.flat;
    });
    u._boostMap = map;
}
function addBuff(u, buff, now, durationSec) {
    if (!buff || !buff.uniqueHrid) return;
    var dur = durationSec !== undefined ? durationSec : num(buff.duration) / 1e9;
    u.buffs[buff.uniqueHrid] = {
        typeKey: String(buff.typeHrid || '').replace('/buff_types/', ''),
        ratio: num(buff.ratioBoost), flat: num(buff.flatBoost),
        expireAt: dur > 0 ? now + dur : Infinity
    };
    u.dirty = true;
}
function expireBuffs(u, now) {
    var changed = false;
    Object.keys(u.buffs).forEach(function (k) {
        if (u.buffs[k].expireAt <= now) { delete u.buffs[k]; changed = true; }
    });
    if (changed) u.dirty = true;
    return changed;
}
function recompute(u) {
    if (!u.dirty && u.derived) return u.derived;
    buildBoostMap(u);
    var s = {}, bs = u.baseStats;
    Object.keys(bs).forEach(function (k) { s[k] = bs[k]; });
    var lv = {};
    LEVEL_KEYS.forEach(function (k) {
        var b = buffBoost(u, k + '_level');
        lv[k] = u.baseLv[k] + u.baseLv[k] * b.ratio + b.flat;
    });
    var hpB = buffBoost(u, 'max_hitpoints'), mpB = buffBoost(u, 'max_manapoints');
    var maxHP = Math.floor((10 * (10 + lv.stamina) + num(s.maxHitpoints) + hpB.flat) *
        (1 + num(s.maxHitpointsRatio) + hpB.ratio));
    var maxMP = Math.floor((10 * (10 + lv.intelligence) + num(s.maxManapoints) + mpB.flat) *
        (1 + num(s.maxManapointsRatio) + mpB.ratio));
    var accRatio = buffBoost(u, 'accuracy').ratio;
    var dmgRatio = buffBoost(u, 'damage').ratio;
    var furyAcc = buffBoost(u, 'fury_accuracy').ratio;
    var furyDmg = buffBoost(u, 'fury_damage').ratio;
    var evaB = buffBoost(u, 'evasion');
    var acc = {}, maxDmg = {}, eva = {};
    STYLES.forEach(function (st) {
        var dmgLv = st === 'ranged' ? lv.ranged : st === 'magic' ? lv.magic : lv.melee;
        acc[st] = (10 + lv.attack) * (1 + num(s[st + 'Accuracy'])) * (1 + accRatio) * (1 + furyAcc);
        maxDmg[st] = (10 + dmgLv) * (1 + num(s[st + 'Damage'])) * (1 + dmgRatio) * (1 + furyDmg);
        var baseEva = (10 + lv.defense) * (1 + num(s[st + 'Evasion']));
        eva[st] = baseEva + evaB.flat + baseEva * evaB.ratio;
    });
    var defensiveMaxDmg = (10 + lv.defense) * (1 + num(s.defensiveDamage)) * (1 + dmgRatio) * (1 + furyDmg);
    var isBulwark = u.equipmentHrids.some(function (h) { return String(h).indexOf('bulwark') > -1; });
    if (isBulwark) maxDmg.smash += defensiveMaxDmg;
    function resistTotal(statKey, buffKey) {
        var base = 0.2 * lv.defense + num(s[statKey]);
        var b = buffBoost(u, buffKey);
        return base + b.flat + base * b.ratio;
    }
    var armor = resistTotal('armor', 'armor');
    var waterRes = resistTotal('waterResistance', 'water_resistance');
    var natureRes = resistTotal('natureResistance', 'nature_resistance');
    var fireRes = resistTotal('fireResistance', 'fire_resistance');
    // 增益叠加到属性（flat 为主，掉率类 ratio 按 (1+base)*ratio）
    s.physicalAmplify = num(s.physicalAmplify) + buffBoost(u, 'physical_amplify').flat;
    s.waterAmplify = num(s.waterAmplify) + buffBoost(u, 'water_amplify').flat;
    s.natureAmplify = num(s.natureAmplify) + buffBoost(u, 'nature_amplify').flat;
    s.fireAmplify = num(s.fireAmplify) + buffBoost(u, 'fire_amplify').flat;
    s.healingAmplify = num(s.healingAmplify) + buffBoost(u, 'healing_amplify').flat;
    s.damageTaken = buffBoost(u, 'damage_taken').flat;
    s.lifeSteal = num(s.lifeSteal) + buffBoost(u, 'life_steal').flat;
    s.physicalThorns = num(s.physicalThorns) + buffBoost(u, 'physical_thorns').flat;
    s.elementalThorns = num(s.elementalThorns) + buffBoost(u, 'elemental_thorns').flat;
    s.combatExperience = num(s.combatExperience) + buffBoost(u, 'wisdom').flat;
    s.criticalRate = num(s.criticalRate) + buffBoost(u, 'critical_rate').flat;
    s.criticalDamage = num(s.criticalDamage) + buffBoost(u, 'critical_damage').flat;
    s.retaliation = num(s.retaliation) + buffBoost(u, 'retaliation').flat;
    s.tenacity = num(s.tenacity) + buffBoost(u, 'tenacity').flat;
    ['combatDropRate', 'combatRareFind', 'combatDropQuantity'].forEach(function (k) {
        var key = k === 'combatDropRate' ? 'combat_drop_rate' : k === 'combatRareFind' ? 'rare_find' : 'combat_drop_quantity';
        var b = buffBoost(u, key);
        s[k] = num(s[k]) + (1 + num(s[k])) * b.ratio + b.flat;
    });
    var hpRegen = (bs.hpRegenPer10 !== undefined ? num(bs.hpRegenPer10) : 0.01);
    var mpRegen = (bs.mpRegenPer10 !== undefined ? num(bs.mpRegenPer10) : 0.01);
    var hpRegenB = buffBoost(u, 'hp_regen'), mpRegenB = buffBoost(u, 'mp_regen');
    s.hpRegenPer10 = hpRegen + hpRegen * hpRegenB.ratio + hpRegenB.flat;
    s.mpRegenPer10 = mpRegen + mpRegen * mpRegenB.ratio + mpRegenB.flat;
    var attackInterval = (num(bs.attackInterval, 3e9) / 1e9) / (1 + lv.attack / 2000) /
        (1 + num(bs.attackSpeed)) / (1 + buffBoost(u, 'attack_speed').ratio);
    var castSpeed = num(bs.castSpeed) + buffBoost(u, 'cast_speed').flat + lv.attack / 2000;
    u.derived = {
        lv: lv, stats: s, maxHP: Math.max(1, maxHP), maxMP: Math.max(0, maxMP),
        acc: acc, maxDmg: maxDmg, eva: eva, defensiveMaxDmg: defensiveMaxDmg,
        armor: armor, waterRes: waterRes, natureRes: natureRes, fireRes: fireRes,
        attackInterval: Math.max(0.1, attackInterval), castSpeed: castSpeed
    };
    u.dirty = false;
    if (u.hp > u.derived.maxHP) u.hp = u.derived.maxHP;
    if (u.mp > u.derived.maxMP) u.mp = u.derived.maxMP;
    return u.derived;
}
function resistOf(u, dt) {
    var d = recompute(u);
    return dt === 'water' ? d.waterRes : dt === 'nature' ? d.natureRes : dt === 'fire' ? d.fireRes : d.armor;
}
function randomInt(min, max) { // 同模拟器 CombatUtilities.randomInt
    if (max < min) { var tmp = min; min = max; max = tmp; }
    var minCeil = Math.ceil(min), maxFloor = Math.floor(max);
    if (Math.floor(min) === maxFloor) return Math.floor((min + max) / 2 + rng());
    var minTail = -1 * (min - minCeil), maxTail = max - maxFloor;
    var balancedWeight = 2 * minTail + (maxFloor - minCeil);
    var balancedAverage = (maxFloor + minCeil) / 2;
    var average = (max + min) / 2;
    var extraTailWeight = (balancedWeight * (average - balancedAverage)) / (maxFloor + 1 - average);
    var extraTailChance = Math.abs(extraTailWeight / (extraTailWeight + balancedWeight));
    if (rng() < extraTailChance) return maxTail > minTail ? Math.floor(maxFloor + 1) : Math.floor(minCeil - 1);
    if (maxTail > minTail) return Math.floor(min + rng() * (maxFloor + minTail - min + 1));
    return Math.floor(minCeil - maxTail + rng() * (max - (minCeil - maxTail) + 1));
}
function mitigate(dmg, resistance, penetration) {
    var pen = (resistance > 0 && penetration > 0) ? resistance / (1 + penetration) : resistance;
    var ratio = pen >= 0 ? 100 / (100 + pen) : (100 - pen) / 100;
    return Math.ceil(ratio * dmg);
}
function tickValue(total, totalTicks, currentTick) {
    return Math.floor(currentTick * total / totalTicks) - Math.floor((currentTick - 1) * total / totalTicks);
}

/* 攻击结算：普攻 effect=null；技能 effect 为归一化效果。含荆棘/反击/吸血/吸蓝/技能吸血 */
function processAttack(src, tgt, effect, now) {
    var sd = recompute(src), td = recompute(tgt);
    var st = src.style;
    if (effect && effect.combatStyleHrid) {
        for (var i = 0; i < STYLES.length; i++)
            if (String(effect.combatStyleHrid).indexOf(STYLES[i]) > -1) st = STYLES[i];
    }
    var dt = damageTypeOf(src.baseStats, effect);
    var accRating = sd.acc[st];
    if (effect) accRating *= 1 + num(effect.bonusAccuracyRatio);
    if (src.weakenStacks > 0 && src.buffs['/buff_uniques/weaken']) {
        // 削弱：命中率按削弱百分比降低（weakenPercentage = 层数×目标 weaken，已存入 buff ratio 负值）
        accRating = accRating + src.buffs['/buff_uniques/weaken'].ratio * accRating;
    }
    var evaRating = td.eva[st];
    var hitChance = Math.pow(Math.max(accRating, 0.01), 1.4) /
        (Math.pow(Math.max(accRating, 0.01), 1.4) + Math.pow(Math.max(evaRating, 0.01), 1.4));
    var critChance = (st === 'ranged' ? 0.3 * hitChance : 0) + num(sd.stats.criticalRate);
    var amp = 1 + num(sd.stats[dt + 'Amplify']);
    var dmgFlat = effect ? num(effect.damageFlat) : 0;
    var dmgRatio = effect ? num(effect.damageRatio) : 1;
    var armorFlat = effect ? num(effect.armorDamageRatio) * sd.armor : 0;
    var minD = amp * (1 + dmgFlat + armorFlat);
    var maxD = amp * (dmgRatio * sd.maxDmg[st] + dmgFlat + armorFlat);
    var isCrit = false;
    if (rng() < critChance) {
        maxD *= 1 + num(sd.stats.criticalDamage);
        minD = maxD;
        isCrit = true;
    }
    var roll = randomInt(minD, maxD);
    roll *= (1 + num(sd.stats.taskDamage)) * (1 + num(td.stats.damageTaken));
    if (!effect) roll += roll * num(sd.stats.autoAttackDamage);
    else roll *= 1 + num(sd.stats.abilityDamage);
    var didHit = rng() < hitChance;
    var dmgDone = 0;
    if (didHit) {
        var penKey = dt === 'physical' ? 'armorPenetration' : dt + 'Penetration';
        dmgDone = Math.min(mitigate(roll, resistOf(tgt, dt), num(sd.stats[penKey])), tgt.hp);
        tgt.hp -= dmgDone;
    }
    // 荆棘（无论命中与否，目标有荆棘即反伤）
    var thornPower = dt === 'physical' ? num(td.stats.physicalThorns) : num(td.stats.elementalThorns);
    var tgtRes = resistOf(tgt, dt);
    if (thornPower > 0 && tgtRes > -99 && src.hp > 0) {
        var penKey2 = dt === 'physical' ? 'armorPenetration' : dt + 'Penetration';
        var thornRoll = randomInt(1, (1 + num(td.stats.taskDamage)) * (1 + num(sd.stats.damageTaken)) *
            td.defensiveMaxDmg * (1 + tgtRes / 100) * thornPower);
        var thornDmg = Math.min(mitigate(thornRoll, resistOf(src, dt), num(td.stats[penKey2])), src.hp);
        src.hp -= thornDmg;
    }
    // 反击 retaliation
    if (num(td.stats.retaliation) > 0 && src.hp > 0) {
        var retHit = Math.pow(Math.max(td.acc.smash, 0.01), 1.4) /
            (Math.pow(Math.max(td.acc.smash, 0.01), 1.4) + Math.pow(Math.max(sd.eva.smash, 0.01), 1.4));
        if (rng() < retHit) {
            var pre = Math.min(roll, td.defensiveMaxDmg * 5);
            var mult = (1 + num(td.stats.taskDamage)) * (1 + num(sd.stats.damageTaken));
            var retRoll = randomInt(mult * num(td.stats.retaliation) * pre,
                mult * num(td.stats.retaliation) * (td.defensiveMaxDmg + pre));
            var retDmg = Math.min(mitigate(retRoll, sd.armor, num(td.stats.armorPenetration)), src.hp);
            src.hp -= retDmg;
        }
    }
    if (!effect && didHit && num(sd.stats.lifeSteal) > 0)
        src.hp = Math.min(sd.maxHP, src.hp + Math.floor(num(sd.stats.lifeSteal) * dmgDone));
    if (!effect && didHit && num(sd.stats.manaLeech) > 0)
        src.mp = Math.min(sd.maxMP, src.mp + Math.floor(num(sd.stats.manaLeech) * dmgDone));
    if (effect && didHit && num(effect.hpDrainRatio) > 0)
        src.hp = Math.min(sd.maxHP, src.hp +
            Math.floor(num(effect.hpDrainRatio) * dmgDone * (1 + num(sd.stats.healingAmplify))));
    // 诅咒/狂怒/削弱叠层（普攻与技能命中均触发，同模拟器引擎）
    if (didHit && num(sd.stats.curse) > 0) {
        tgt.curseStacks++;
        addBuff(tgt, { uniqueHrid: '/buff_uniques/curse', typeHrid: '/buff_types/damage_taken',
            ratioBoost: 0, flatBoost: num(sd.stats.curse) * tgt.curseStacks }, now, 15);
    }
    if (num(sd.stats.fury) > 0) {
        src.furyStacks = didHit ? Math.min(src.furyStacks + 1, 5) : src.furyStacks / 2;
        if (src.furyStacks > 0) {
            addBuff(src, { uniqueHrid: '/buff_uniques/fury_accuracy', typeHrid: '/buff_types/fury_accuracy',
                ratioBoost: src.furyStacks * num(sd.stats.fury), flatBoost: 0 }, now, 15);
            addBuff(src, { uniqueHrid: '/buff_uniques/fury_damage', typeHrid: '/buff_types/fury_damage',
                ratioBoost: src.furyStacks * num(sd.stats.fury), flatBoost: 0 }, now, 15);
        } else {
            delete src.buffs['/buff_uniques/fury_accuracy'];
            delete src.buffs['/buff_uniques/fury_damage'];
            src.dirty = true;
        }
    }
    if (num(td.stats.weaken) > 0) {
        src.weakenStacks++;
        addBuff(src, { uniqueHrid: '/buff_uniques/weaken', typeHrid: '/buff_types/damage',
            ratioBoost: -1 * num(td.stats.weaken) * src.weakenStacks, flatBoost: 0 }, now, 15);
    }
    return { hit: didHit, crit: isCrit, dmg: dmgDone, hitChance: hitChance };
}
function processHeal(src, effect, tgt) {
    var sd = recompute(src);
    var amp = 1 + num(sd.stats.healingAmplify);
    var heal = randomInt(amp * (1 + num(effect.damageFlat)),
        amp * (num(effect.damageRatio) * sd.maxDmg.magic + num(effect.damageFlat)));
    tgt.hp = Math.min(recompute(tgt).maxHP, tgt.hp + Math.max(0, heal));
    return heal;
}

/* ============ 触发器（同模拟器 trigger.js） ============ */
function buffActiveByCondition(u, conditionKey) {
    // 条件名即 buff unique 后缀；部分为前缀匹配（光环/咖啡等带后缀变体）
    var exact = '/buff_uniques/' + conditionKey;
    if (u.buffs[exact]) return true;
    var prefix = exact + '_';
    var keys = Object.keys(u.buffs);
    for (var i = 0; i < keys.length; i++) if (keys[i].indexOf(prefix) === 0) return true;
    return false;
}
function triggerValue(u, conditionHrid, now) {
    var key = String(conditionHrid || '').split('/').pop();
    var d = recompute(u);
    switch (key) {
        case 'current_hp': return u.hp;
        case 'current_mp': return u.mp;
        case 'missing_hp': return d.maxHP - u.hp;
        case 'missing_mp': return d.maxMP - u.mp;
        case 'stun_status': return u.stunUntil > now;
        case 'blind_status': return u.blindUntil > now;
        case 'silence_status': return u.silenceUntil > now;
        default: return buffActiveByCondition(u, key);
    }
}
function compareTrigger(value, comparatorHrid, threshold) {
    var c = String(comparatorHrid || '').split('/').pop();
    if (c === 'greater_than_equal') return value >= threshold;
    if (c === 'less_than_equal') return value <= threshold;
    if (c === 'is_active') return !!value;
    if (c === 'is_inactive') return !value;
    return true;
}
function triggerActive(trig, source, target, friendlies, enemies, now) {
    var dep = String(trig.dependencyHrid || '').split('/').pop();
    var cond = String(trig.conditionHrid || '').split('/').pop();
    var value;
    if (dep === 'self') value = triggerValue(source, trig.conditionHrid, now);
    else if (dep === 'targeted_enemy') {
        if (!target) return false;
        value = triggerValue(target, trig.conditionHrid, now);
    } else if (dep === 'all_allies' || dep === 'all_enemies') {
        var group = dep === 'all_allies' ? friendlies : enemies;
        if (!group) return false;
        var alive = group.filter(function (x) { return x.hp > 0; });
        if (cond === 'number_of_active_units') value = alive.length;
        else if (cond === 'number_of_dead_units') value = group.length - alive.length;
        else if (cond === 'lowest_hp_percentage') {
            value = alive.reduce(function (prev, x) {
                var pct = x.hp / recompute(x).maxHP;
                return pct < prev ? pct : prev;
            }, 2) * 100;
        } else {
            value = alive.reduce(function (sum, x) {
                var v = triggerValue(x, trig.conditionHrid, now);
                return sum + (typeof v === 'number' ? v : 0);
            }, 0);
        }
    } else return true;
    return compareTrigger(value, trig.comparatorHrid, num(trig.value));
}
function triggersPass(triggers, source, target, friendlies, enemies, now) {
    if (!triggers || !triggers.length) return true;
    for (var i = 0; i < triggers.length; i++)
        if (!triggerActive(triggers[i], source, target, friendlies, enemies, now)) return false;
    return true;
}

/* ============ 技能 / 消耗品定义 ============ */
function buildAbility(hrid, level, customTriggers) {
    var d = clientData.abilityDetailMap && clientData.abilityDetailMap[hrid];
    if (!d) return null;
    var lv = Math.max(1, num(level, 1));
    var effects = (d.abilityEffects || []).map(function (e) {
        return {
            targetType: String(e.targetType || '').split('/').pop() || e.targetType,
            effectType: String(e.effectType || '').split('/').pop(),
            combatStyleHrid: e.combatStyleHrid, damageType: e.damageType,
            damageFlat: num(e.baseDamageFlat) + (lv - 1) * num(e.baseDamageFlatLevelBonus),
            damageRatio: num(e.baseDamageRatio) + (lv - 1) * num(e.baseDamageRatioLevelBonus),
            bonusAccuracyRatio: num(e.bonusAccuracyRatio) + (lv - 1) * num(e.bonusAccuracyRatioLevelBonus),
            damageOverTimeRatio: num(e.damageOverTimeRatio),
            damageOverTimeDuration: num(e.damageOverTimeDuration) / 1e9,
            armorDamageRatio: num(e.armorDamageRatio) + (lv - 1) * num(e.armorDamageRatioLevelBonus),
            hpDrainRatio: num(e.hpDrainRatio), pierceChance: num(e.pierceChance),
            blindChance: num(e.blindChance), blindDuration: num(e.blindDuration) / 1e9,
            silenceChance: num(e.silenceChance), silenceDuration: num(e.silenceDuration) / 1e9,
            stunChance: num(e.stunChance), stunDuration: num(e.stunDuration) / 1e9,
            spendHpRatio: num(e.spendHpRatio),
            buffs: (e.buffs || []).map(function (b) {
                return { uniqueHrid: b.uniqueHrid, typeHrid: b.typeHrid,
                    ratioBoost: num(b.ratioBoost) + (lv - 1) * num(b.ratioBoostLevelBonus),
                    flatBoost: num(b.flatBoost) + (lv - 1) * num(b.flatBoostLevelBonus),
                    duration: num(b.duration),
                    multiplierForSkillHrid: b.multiplierForSkillHrid || '',
                    multiplierPerSkillLevel: num(b.multiplierPerSkillLevel) };
            })
        };
    });
    return {
        hrid: hrid, level: lv, name: d.name || hrid,
        manaCost: num(d.manaCost), cooldown: num(d.cooldownDuration) / 1e9,
        cast: num(d.castDuration) / 1e9, isSpecial: !!d.isSpecialAbility,
        effects: effects,
        triggers: customTriggers || normTriggers(d.defaultCombatTriggers) || [],
        nextReady: 0
    };
}
function buildConsumable(itemHrid, customTriggers) {
    var det = clientData.itemDetailMap && clientData.itemDetailMap[itemHrid];
    var cd = det && det.consumableDetail;
    if (!cd) return null;
    return {
        hrid: itemHrid, name: itemName(itemHrid),
        category: String(det.categoryHrid || ''),
        cooldown: num(cd.cooldownDuration) / 1e9,
        hpRestore: num(cd.hitpointRestore), mpRestore: num(cd.manapointRestore),
        recovery: num(cd.recoveryDuration) / 1e9,
        buffs: (cd.buffs || []).map(function (b) {
            return { uniqueHrid: b.uniqueHrid, typeHrid: b.typeHrid,
                ratioBoost: num(b.ratioBoost), flatBoost: num(b.flatBoost), duration: num(b.duration) };
        }),
        triggers: customTriggers || normTriggers(cd.defaultCombatTriggers) || [],
        nextReady: 0, used: 0
    };
}
function monsterUnit(hrid, tier) {
    var m = clientData.combatMonsterDetailMap && clientData.combatMonsterDetailMap[hrid];
    if (!m) return null;
    var u = makeUnit(m.combatDetails, tier, false, []);
    if (!u) return null;
    u.hrid = hrid;
    u.name = monsterName(hrid, m.name);
    u.tier = tier;
    u.experience = (1 + 0.5 * tier) * (num(m.experience) + 5 * tier);
    u.enrageTime = num(m.enrageTime) / 1e9;
    u.dropTable = m.dropTable || [];
    u.rareDropTable = m.rareDropTable || [];
    u.abilities = (m.abilities || [])
        .filter(function (a) { return num(a.minDifficultyTier) <= tier; })
        .map(function (a) { return buildAbility(a.abilityHrid, num(a.level, 1), null); })
        .filter(Boolean);
    return u;
}

/* ============ 掉落期望（同模拟器 profitEstimator 口径） ============ */
function dropEV(list, opts, collect) {
    // opts: {tier, isRare, dropRateMult, rareMult, qtyMult, reward}
    var ev = 0;
    (list || []).forEach(function (d) {
        if (!d || !d.itemHrid) return;
        if (num(d.minDifficultyTier) > opts.tier) return;
        var rate;
        if (opts.reward) {
            rate = Math.max(0, Math.min(1, num(d.dropRate) + num(d.dropRatePerDifficultyTier) * opts.tier));
        } else if (opts.isRare) {
            rate = num(d.dropRate) * opts.rareMult;
        } else {
            var base = num(d.dropRate) + num(d.dropRatePerDifficultyTier) * opts.tier;
            rate = Math.min(1, Math.min(1, base * (1 + 0.1 * opts.tier)) * opts.dropRateMult);
        }
        if (rate <= 0) return;
        var cnt = (num(d.minCount) + num(d.maxCount, num(d.minCount))) / 2;
        var expect = rate * cnt * (opts.reward ? 1 : opts.qtyMult);
        var unit = d.itemHrid === '/items/coin' ? 1 : price(d.itemHrid, incomeSide()) * (1 - taxRate);
        ev += unit * expect;
        if (collect) {
            var c = collect[d.itemHrid] || (collect[d.itemHrid] = { hrid: d.itemHrid, count: 0, value: 0, unit: unit });
            c.count += expect; c.value += unit * expect; c.unit = unit;
        }
    });
    return ev;
}
function sampleEncounter(spawnInfo) {
    // 按 rate 加权抽取，强度超上限则停（同模拟器 Zone.buildEncounterFromSpawnInfo）
    var spawns = spawnInfo.spawns || [];
    var totalWeight = spawns.reduce(function (a, s) { return a + num(s.rate, 1); }, 0);
    var list = [], strength = 0;
    for (var i = 0; i < num(spawnInfo.maxSpawnCount, 1); i++) {
        var roll = totalWeight * rng(), cum = 0, picked = null;
        for (var j = 0; j < spawns.length; j++) {
            cum += num(spawns[j].rate, 1);
            if (roll <= cum) { picked = spawns[j]; break; }
        }
        if (!picked) picked = spawns[spawns.length - 1];
        if (!picked) break;
        strength += num(picked.strength, 1);
        if (strength <= num(spawnInfo.maxTotalStrength, 999)) list.push(picked);
        else break;
    }
    return list;
}

/* ============ 蒙特卡洛模拟（单人） ============ */
function simulate(zone, tier, simSeconds, seed) {
    if (!playerSnap || !clientData) return null;
    rng = mulberry32((seed || 0) >>> 0);
    var player = makeUnit(playerSnap.combatDetails, 0, true, playerSnap.equipmentHrids || []);
    if (!player) return null;
    player.hrid = 'player'; player.name = playerSnap.name || '玩家';
    player.abilities = (playerSnap.abilities || [])
        .map(function (a) { return buildAbility(a.abilityHrid, a.level, a.triggers); })
        .filter(Boolean);
    player.consumables = (playerSnap.consumables || [])
        .map(function (c) { return buildConsumable(c.itemHrid, c.triggers); })
        .filter(Boolean);
    function applyPermBuffs() {
        permBuffs.forEach(function (b) { addBuff(player, b, 0, 0); }); // 时长 0 = 永久
        var d = recompute(player);
        player.hp = d.maxHP; player.mp = d.maxMP;
    }
    applyPermBuffs();

    var t = 0, kills = 0, deaths = 0, encounters = 0, wins = 0, losses = 0, xp = 0, income = 0;
    var dungeonRuns = 0, dungeonClears = 0, keyCost = 0;
    var pAtk = 0, pHit = 0, pCrit = 0, pDmg = 0, combatTime = 0, emptyManaTime = 0;
    var dropCollect = {}, killMonsters = {};
    var nextRegen = 10;
    var guard = 0;

    function dropOpts(mTier, isRare) {
        var ps = recompute(player).stats;
        return { tier: mTier, isRare: isRare,
            dropRateMult: 1 + num(ps.combatDropRate),
            rareMult: 1 + num(ps.combatRareFind),
            qtyMult: 1 + num(ps.combatDropQuantity) };
    }
    function settleKill(m, encStart) {
        kills++;
        killMonsters[m.name] = (killMonsters[m.name] || 0) + 1;
        var rate = 1;
        if (m.enrageTime > 0) rate = 1 + Math.min(Math.max(0, t - encStart), m.enrageTime) / m.enrageTime;
        xp += m.experience * rate * (1 + num(recompute(player).stats.combatExperience));
        income += dropEV(m.dropTable, dropOpts(m.tier, false), dropCollect);
        income += dropEV(m.rareDropTable, dropOpts(m.tier, true), dropCollect);
    }
    function firstAlive(list) {
        for (var i = 0; i < list.length; i++) if (list[i].hp > 0) return list[i];
        return null;
    }
    function tryConsumables(now, enemies) {
        var target = firstAlive(enemies);
        player.consumables.forEach(function (c) {
            if (now < c.nextReady || player.hp <= 0 || player.stunUntil > now) return;
            if (!triggersPass(c.triggers, player, target, [player], enemies, now)) return;
            var ps = recompute(player).stats;
            var isDrink = c.category.indexOf('drink') > -1;
            var haste = isDrink ? num(ps.drinkConcentration) : num(ps.foodHaste);
            c.used++;
            c.nextReady = now + (haste > 0 ? c.cooldown / (1 + haste) : c.cooldown);
            if (c.recovery > 0) {
                player.hots.push({ nextTick: now + 5, totalTicks: Math.max(1, Math.round(c.recovery / 5)),
                    tick: 1, hp: c.hpRestore, mp: c.mpRestore });
            } else {
                var d = recompute(player);
                player.hp = Math.min(d.maxHP, player.hp + c.hpRestore);
                player.mp = Math.min(d.maxMP, player.mp + c.mpRestore);
            }
            c.buffs.forEach(function (b) {
                var nb = { uniqueHrid: b.uniqueHrid, typeHrid: b.typeHrid,
                    ratioBoost: b.ratioBoost, flatBoost: b.flatBoost, duration: b.duration };
                if (isDrink && num(ps.drinkConcentration) > 0) {
                    nb.ratioBoost *= 1 + num(ps.drinkConcentration);
                    nb.flatBoost *= 1 + num(ps.drinkConcentration);
                    nb.duration = nb.duration / (1 + num(ps.drinkConcentration));
                }
                addBuff(player, nb, now);
            });
        });
    }
    function applyAbility(src, ability, enemies, friendlies, now) {
        // 涟漪/烈焰/绽放等装备特殊词条
        var todo = [ability];
        var ss = recompute(src).stats;
        if (num(ss.blaze) > 0 && rng() < num(ss.blaze)) {
            var bz = buildAbility('/abilities/blaze', 1, null); if (bz) todo.push(bz);
        }
        if (num(ss.bloom) > 0 && rng() < num(ss.bloom)) {
            var bl = buildAbility('/abilities/bloom', 1, null); if (bl) todo.push(bl);
        }
        todo.forEach(function (ab) {
            ab.effects.forEach(function (eff) {
                if (eff.effectType === 'buff') {
                    var targets = eff.targetType === 'allAllies'
                        ? friendlies.filter(function (x) { return x.hp > 0; }) : [src];
                    targets.forEach(function (tg) {
                        eff.buffs.forEach(function (b) {
                            var nb = { uniqueHrid: b.uniqueHrid, typeHrid: b.typeHrid,
                                ratioBoost: b.ratioBoost, flatBoost: b.flatBoost, duration: b.duration };
                            if (ab.isSpecial && b.multiplierForSkillHrid && b.multiplierPerSkillLevel > 0) {
                                var skillKey = String(b.multiplierForSkillHrid).split('/').pop();
                                var lvMap = { stamina: 'stamina', intelligence: 'intelligence', attack: 'attack',
                                    melee: 'melee', defense: 'defense', ranged: 'ranged', magic: 'magic' };
                                var baseLv = lvMap[skillKey] ? src.baseLv[lvMap[skillKey]] : 0;
                                var mult = 1 + baseLv * b.multiplierPerSkillLevel;
                                nb.ratioBoost *= mult; nb.flatBoost *= mult;
                            }
                            addBuff(tg, nb, now);
                        });
                    });
                } else if (eff.effectType === 'damage') {
                    var list = enemies.filter(function (x) { return x.hp > 0; });
                    for (var i = 0; i < list.length; i++) {
                        var tg2 = list[i];
                        if (tg2.hp <= 0) continue;
                        var res = processAttack(src, tg2, eff, now);
                        if (src === player) {
                            pAtk++; if (res.hit) { pHit++; pDmg += res.dmg; if (res.crit) pCrit++; }
                        }
                        if (res.hit && eff.buffs.length)
                            eff.buffs.forEach(function (b) { addBuff(tg2, b, now); });
                        if (eff.damageOverTimeRatio > 0 && res.dmg > 0 && tg2.hp > 0) {
                            tg2.dots.push({ nextTick: now + 3,
                                totalTicks: Math.max(1, Math.round(eff.damageOverTimeDuration / 3)),
                                tick: 1, total: res.dmg * eff.damageOverTimeRatio });
                        }
                        if (res.hit) {
                            var ten = num(recompute(tg2).stats.tenacity);
                            if (eff.stunChance > 0 && rng() < eff.stunChance * 100 / (100 + ten)) {
                                tg2.stunUntil = now + eff.stunDuration;
                                tg2.pendingAbility = null;
                                tg2.nextAttack = Math.max(tg2.nextAttack, tg2.stunUntil + recompute(tg2).attackInterval);
                            }
                            if (eff.blindChance > 0 && rng() < eff.blindChance * 100 / (100 + ten))
                                tg2.blindUntil = now + eff.blindDuration;
                            if (eff.silenceChance > 0 && rng() < eff.silenceChance * 100 / (100 + ten)) {
                                tg2.silenceUntil = now + eff.silenceDuration;
                                tg2.pendingAbility = null;
                            }
                        }
                        if (eff.targetType === 'enemy') {
                            if (res.hit && eff.pierceChance > rng()) continue;
                            break;
                        }
                    }
                } else if (eff.effectType === 'heal' || eff.effectType === 'revive') {
                    var healTargets;
                    if (eff.targetType === 'allAllies') healTargets = friendlies.filter(function (x) { return x.hp > 0; });
                    else if (eff.targetType === 'lowestHpAlly') {
                        var alive = friendlies.filter(function (x) { return x.hp > 0; });
                        alive.sort(function (a, b) {
                            return a.hp / recompute(a).maxHP - b.hp / recompute(b).maxHP;
                        });
                        healTargets = alive.slice(0, 1);
                    } else if (eff.targetType === 'deadAlly') {
                        healTargets = friendlies.filter(function (x) { return x.hp <= 0; }).slice(0, 1);
                        healTargets.forEach(function (x) { x.mp = recompute(x).maxMP; });
                    } else healTargets = [src];
                    healTargets.forEach(function (tg3) { processHeal(src, eff, tg3); });
                } else if (eff.effectType === 'spend_hp') {
                    src.hp -= Math.floor(src.hp * eff.spendHpRatio);
                }
                // promote（升变）单人模拟不处理：怪物升变罕见且不影响日利量级
            });
        });
        if (num(ss.ripple) > 0 && rng() < num(ss.ripple)) {
            var d = recompute(src);
            src.mp = Math.min(d.maxMP, src.mp + 10);
            src.abilities.forEach(function (a) {
                if (a.nextReady > now) a.nextReady = Math.max(now, a.nextReady - 2);
            });
        }
    }
    function unitAct(u, enemies, friendlies, now) {
        // 返回 true 表示本步已行动（施法中/放技能/普攻）
        if (u.hp <= 0 || u.stunUntil > now) return false;
        if (u.pendingAbility) {
            if (now < u.castUntil) return true;
            var ab = u.pendingAbility;
            u.pendingAbility = null;
            if (u.mp >= ab.manaCost) {
                u.mp -= ab.manaCost;
                var haste = num(recompute(u).stats.abilityHaste);
                ab.nextReady = now + (haste > 0 ? ab.cooldown * 100 / (100 + haste) : ab.cooldown);
                applyAbility(u, ab, enemies, friendlies, now);
            } else {
                ab.nextReady = now + 1;
            }
            u.nextAttack = now + recompute(u).attackInterval;
            return true;
        }
        var target = firstAlive(enemies);
        if (!target) return false;
        // 技能优先（按槽位顺序，触发器+蓝量都满足才放；蓝不够则跳过后续技能改普攻，同模拟器）
        if (u.silenceUntil <= now) {
            for (var i = 0; i < u.abilities.length; i++) {
                var a = u.abilities[i];
                if (now < a.nextReady) continue;
                if (!triggersPass(a.triggers, u, target, friendlies, enemies, now)) continue;
                if (u.mp < a.manaCost) break;
                u.castUntil = now + a.cast / (1 + recompute(u).castSpeed);
                u.pendingAbility = a;
                return true;
            }
        }
        if (now >= u.nextAttack && u.blindUntil <= now) {
            var list = enemies.filter(function (x) { return x.hp > 0; });
            for (var j = 0; j < list.length; j++) {
                var tg = list[j];
                if (tg.hp <= 0) continue;
                // 格挡：目标方有 parry 时概率由格挡者反击攻击者
                var parryUnit = null;
                if (j === 0) {
                    var parryList = list.filter(function (x) { return num(recompute(x).stats.parry) > 0; });
                    if (parryList.length) {
                        var cand = parryList[Math.floor(rng() * parryList.length)];
                        if (rng() < num(recompute(cand).stats.parry)) parryUnit = cand;
                    }
                }
                if (parryUnit) {
                    processAttack(parryUnit, u, null, now);
                    break;
                }
                var res = processAttack(u, tg, null, now);
                if (u === player) {
                    pAtk++; if (res.hit) { pHit++; pDmg += res.dmg; if (res.crit) pCrit++; }
                }
                var us = recompute(u).stats;
                if (!res.hit && num(us.mayhem) > 0 && rng() < num(us.mayhem)) continue; // 混乱：未命中转打下一个
                if (res.hit && num(us.pierce) > 0 && rng() < num(us.pierce)) continue; // 穿透：命中续打下一个
                break;
            }
            u.nextAttack = now + recompute(u).attackInterval;
            return true;
        }
        return false;
    }

    var encounterIdx = 0; // 普通区 BOSS 周期计数（encountersKilled 语义）
    var dungeonWave = 1;
    if (zone.isDungeon) dungeonRuns++; // 门票仅通关时计入（失败不消耗，对齐 mwisim）

    while (t < simSeconds && guard++ < 300000) {
        // 生成一波
        var spawnList;
        if (zone.isDungeon) {
            var di = zone.dungeon;
            if (di.fixedSpawnsMap && di.fixedSpawnsMap[String(dungeonWave)]) {
                spawnList = di.fixedSpawnsMap[String(dungeonWave)];
            } else {
                var rsm = di.randomSpawnInfoMap || {};
                var waveKeys = Object.keys(rsm).map(Number).sort(function (a, b) { return a - b; });
                var info = null;
                if (!waveKeys.length) break;
                if (dungeonWave > waveKeys[waveKeys.length - 1]) info = rsm[String(waveKeys[waveKeys.length - 1])];
                else {
                    for (var wi = 0; wi < waveKeys.length; wi++) {
                        if (dungeonWave >= waveKeys[wi] &&
                            (wi === waveKeys.length - 1 || dungeonWave <= waveKeys[wi + 1])) {
                            info = rsm[String(waveKeys[wi])]; break;
                        }
                    }
                }
                if (!info) break;
                spawnList = sampleEncounter(info);
            }
        } else if (zone.battlesPerBoss > 0 && zone.bossSpawns.length &&
                   encounterIdx + 1 >= zone.battlesPerBoss) {
            spawnList = zone.bossSpawns;
            encounterIdx = 0;
        } else {
            spawnList = sampleEncounter({ spawns: zone.spawns,
                maxSpawnCount: zone.maxSpawnCount, maxTotalStrength: zone.maxTotalStrength });
            encounterIdx++;
        }
        var mons = [];
        (spawnList || []).forEach(function (s) {
            var mu = monsterUnit(s.combatMonsterHrid, num(s.difficultyTier) + tier);
            if (mu) {
                mu.nextAttack = t + recompute(mu).attackInterval * (0.5 + rng() * 0.5);
                mu.abilities.forEach(function (a) { a.nextReady = t + 1; });
                mons.push(mu);
            }
        });
        if (!mons.length) break;
        encounters++;
        var encStart = t;
        player.nextAttack = Math.max(player.nextAttack, t + recompute(player).attackInterval);
        player.abilities.forEach(function (a) { a.nextReady = Math.max(a.nextReady, t + 0.5); });
        var nextEnrage = t + 60, enrageElapsed = 60;
        var dead = false, settled = {};

        while (firstAlive(mons) && t < simSeconds && guard++ < 600000) {
            // 下一事件时间
            var nextT = Math.min(player.nextAttack, nextRegen, nextEnrage);
            if (player.pendingAbility) nextT = Math.min(nextT, player.castUntil);
            player.abilities.forEach(function (a) { if (a.nextReady > t) nextT = Math.min(nextT, a.nextReady); });
            player.consumables.forEach(function (c) { if (c.nextReady > t) nextT = Math.min(nextT, c.nextReady); });
            player.dots.forEach(function (d) { nextT = Math.min(nextT, d.nextTick); });
            player.hots.forEach(function (h) { nextT = Math.min(nextT, h.nextTick); });
            mons.forEach(function (m) {
                if (m.hp <= 0) return;
                nextT = Math.min(nextT, m.nextAttack);
                if (m.pendingAbility) nextT = Math.min(nextT, m.castUntil);
                m.abilities.forEach(function (a) { if (a.nextReady > t) nextT = Math.min(nextT, a.nextReady); });
                m.dots.forEach(function (d) { nextT = Math.min(nextT, d.nextTick); });
            });
            if (!isFinite(nextT) || nextT <= t) nextT = t + 0.1;
            if (player.mp <= 1) emptyManaTime += Math.max(0, Math.min(nextT, simSeconds) - t);
            t = Math.min(nextT, simSeconds);

            expireBuffs(player, t);
            mons.forEach(function (m) { expireBuffs(m, t); });
            if (t >= nextRegen) {
                var pd = recompute(player);
                if (player.hp > 0) {
                    player.hp = Math.min(pd.maxHP, player.hp + Math.floor(pd.maxHP * num(pd.stats.hpRegenPer10)));
                    player.mp = Math.min(pd.maxMP, player.mp + Math.floor(pd.maxMP * num(pd.stats.mpRegenPer10)));
                }
                nextRegen = t + 10;
            }
            if (t >= nextEnrage) {
                mons.forEach(function (m) {
                    if (m.hp <= 0 || m.enrageTime <= 0) return;
                    var stack = Math.min(10, Math.floor(enrageElapsed / m.enrageTime));
                    if (stack <= 0) return;
                    addBuff(m, { uniqueHrid: '/buff_uniques/enrage_damage', typeHrid: '/buff_types/damage',
                        ratioBoost: stack * 0.1, flatBoost: 0 }, t, 60);
                    addBuff(m, { uniqueHrid: '/buff_uniques/enrage_accuracy', typeHrid: '/buff_types/accuracy',
                        ratioBoost: stack * 0.1, flatBoost: 0 }, t, 60);
                });
                enrageElapsed += 60;
                nextEnrage = t + 60;
            }
            // 持续伤害 / 持续恢复
            for (var di2 = -1; di2 < mons.length; di2++) {
                var du = di2 < 0 ? player : mons[di2];
                if (!du.dots.length) continue;
                du.dots = du.dots.filter(function (d) {
                    if (t < d.nextTick || du.hp <= 0) return du.hp > 0;
                    du.hp -= Math.min(tickValue(d.total, d.totalTicks, d.tick), du.hp);
                    d.tick++; d.nextTick = t + 3;
                    return d.tick <= d.totalTicks && du.hp > 0;
                });
            }
            player.hots = player.hots.filter(function (h) {
                if (t < h.nextTick) return true;
                var d2 = recompute(player);
                player.hp = Math.min(d2.maxHP, player.hp + tickValue(h.hp, h.totalTicks, h.tick));
                player.mp = Math.min(d2.maxMP, player.mp + tickValue(h.mp, h.totalTicks, h.tick));
                h.tick++; h.nextTick = t + 5;
                return h.tick <= h.totalTicks;
            });
            tryConsumables(t, mons);
            unitAct(player, mons, [player], t);
            for (var mi = 0; mi < mons.length; mi++) {
                if (player.hp <= 0) break;
                unitAct(mons[mi], [player], mons, t);
            }
            mons.forEach(function (m, idx) {
                if (m.hp <= 0 && !settled[idx]) { settled[idx] = 1; settleKill(m, encStart); }
            });
            if (player.hp <= 0) { dead = true; break; }
        }
        combatTime += Math.max(0, t - encStart);
        if (!dead && !firstAlive(mons)) {
            wins++;
            if (zone.isDungeon) {
                if (dungeonWave >= zone.maxWaves) {
                    dungeonClears++;
                    income += dropEV(zone.rewardDropTable,
                        { tier: tier, reward: true, dropRateMult: 1, rareMult: 1, qtyMult: 1 }, dropCollect);
                    if (zone.keyItemHrid) keyCost += price(zone.keyItemHrid, costSide());
                    dungeonWave = 1;
                    dungeonRuns++;
                } else dungeonWave++;
                t += 3;
            } else {
                t += 3; // 敌人重生间隔
            }
        } else if (dead) {
            deaths++; losses++;
            if (zone.isDungeon) {
                // 团灭：本轮作废，3 秒后重新开本（失败不耗门票），状态回满
                dungeonWave = 1;
                dungeonRuns++;
                t += 3;
            } else {
                t += 150; // 复活间隔
            }
            var rd = recompute(player);
            player.hp = rd.maxHP; player.mp = rd.maxMP;
            player.buffs = {}; player.dirty = true;
            permBuffs.forEach(function (b) { addBuff(player, b, 0, 0); });
            player.curseStacks = 0; player.furyStacks = 0; player.weakenStacks = 0;
            player.dots = []; player.hots = []; player.pendingAbility = null;
            player.stunUntil = 0; player.blindUntil = 0; player.silenceUntil = 0;
            encounterIdx = 0;
        } else {
            break; // 时间到
        }
    }
    var hours = Math.max(t, 1) / 3600;
    var cost = keyCost / hours, usedList = [];
    player.consumables.forEach(function (c) {
        var perHour = c.used / hours;
        var pr = price(c.hrid, costSide());
        cost += perHour * pr;
        if (c.used > 0) usedList.push({ name: c.name, hrid: c.hrid, perHour: perHour, unitPrice: pr, costPerHour: perHour * pr });
    });
    if (zone.isDungeon && zone.keyItemHrid && keyCost > 0) {
        usedList.push({ name: itemName(zone.keyItemHrid) + '（门票·通关计）', hrid: zone.keyItemHrid,
            perHour: dungeonClears / hours, unitPrice: price(zone.keyItemHrid, costSide()),
            costPerHour: keyCost / hours });
    }
    var incomePerHour = income / hours;
    return {
        zone: zone, tier: tier,
        killsPerHour: kills / hours, xpPerHour: xp / hours,
        incomePerHour: incomePerHour, costPerHour: cost,
        netPerHour: incomePerHour - cost,
        deathsPerHour: deaths / hours, encountersPerHour: encounters / hours,
        winRate: (wins + losses) ? wins / (wins + losses) : 1,
        dungeonClearsPerHour: dungeonClears / hours,
        usedList: usedList, simHours: hours, seed: (seed || 0) >>> 0,
        detail: {
            attacks: pAtk, hits: pHit, crits: pCrit,
            hitRate: pAtk ? pHit / pAtk : 0, critRate: pAtk ? pCrit / pAtk : 0,
            avgDmgPerHit: pHit ? pDmg / pHit : 0,
            avgKillSec: kills ? combatTime / kills : 0,
            avgEncSec: encounters ? combatTime / encounters : 0,
            emptyManaRatio: combatTime ? Math.min(1, emptyManaTime / combatTime) : 0,
            drops: Object.keys(dropCollect).map(function (k) {
                var c = dropCollect[k];
                return { name: itemName(c.hrid), hrid: c.hrid, countPerHour: c.count / hours,
                    valuePerHour: c.value / hours, unitPrice: c.unit,
                    perKill: kills ? c.count / kills : 0 };
            }).sort(function (a, b) { return b.valuePerHour - a.valuePerHour; }),
            monsters: Object.keys(killMonsters).map(function (k) {
                return { name: k, killsPerHour: killMonsters[k] / hours,
                    share: kills ? killMonsters[k] / kills : 0 };
            }).sort(function (a, b) { return b.killsPerHour - a.killsPerHour; })
        }
    };
}
function simZone(zone, tier) {
    var seed = zoneSeed(zone, tier);
    var key = zone.hrid + '|' + tier + '|' + seed + '|' + priceMode + '|' + taxRate + '|' + precision;
    if (simCache[key]) return simCache[key];
    var segMul = precision === 'fast' ? 0.5 : precision === 'fine' ? 2 : 1;
    var segs = Math.max(2, Math.round((zone.isDungeon ? 4 : 8) * segMul)),
        segSec = zone.isDungeon ? 1800 : 900, runs = [];
    for (var i = 0; i < segs; i++) {
        var r = simulate(zone, tier, segSec, (seed + Math.imul(i + 1, 0x9E3779B9)) >>> 0);
        if (r) runs.push(r);
    }
    if (!runs.length) return null;
    function mean(f) { return runs.reduce(function (a, r) { return a + f(r); }, 0) / runs.length; }
    function std(f) {
        var m = mean(f);
        return Math.sqrt(runs.reduce(function (a, r) { var d = f(r) - m; return a + d * d; }, 0) / runs.length);
    }
    var usedMap = {}, dropMap = {}, monMap = {};
    runs.forEach(function (r) {
        r.usedList.forEach(function (u) {
            var e = usedMap[u.name] || (usedMap[u.name] = { name: u.name, hrid: u.hrid, perHour: 0, unitPrice: u.unitPrice, costPerHour: 0 });
            e.perHour += u.perHour / runs.length; e.costPerHour += u.costPerHour / runs.length;
        });
        r.detail.drops.forEach(function (d) {
            var e = dropMap[d.name] || (dropMap[d.name] = { name: d.name, hrid: d.hrid, countPerHour: 0, valuePerHour: 0, unitPrice: d.unitPrice, perKill: 0 });
            e.countPerHour += d.countPerHour / runs.length; e.valuePerHour += d.valuePerHour / runs.length;
            e.perKill += d.perKill / runs.length;
        });
        r.detail.monsters.forEach(function (m) {
            var e = monMap[m.name] || (monMap[m.name] = { name: m.name, killsPerHour: 0, share: 0 });
            e.killsPerHour += m.killsPerHour / runs.length; e.share += m.share / runs.length;
        });
    });
    // 利润下限/上限（价差口径，同 mwisim）：下限=收入收购价扣税-成本出售价，上限反之
    var floorH = 0, ceilH = 0;
    Object.keys(dropMap).forEach(function (k) {
        var d = dropMap[k];
        if (d.hrid === '/items/coin') { floorH += d.countPerHour; ceilH += d.countPerHour; return; }
        floorH += d.countPerHour * price(d.hrid, 'bid') * (1 - taxRate);
        ceilH += d.countPerHour * price(d.hrid, 'ask') * (1 - taxRate);
    });
    Object.keys(usedMap).forEach(function (k) {
        var u = usedMap[k];
        floorH -= u.perHour * price(u.hrid, 'ask');
        ceilH -= u.perHour * price(u.hrid, 'bid');
    });
    var netH = mean(function (r) { return r.netPerHour; });
    var netStdH = std(function (r) { return r.netPerHour; });
    var out = {
        zone: zone, tier: tier, seed: seed, segments: runs.length,
        simMinutes: Math.round(segs * segSec / 60),
        killsPerHour: mean(function (r) { return r.killsPerHour; }),
        xpPerHour: mean(function (r) { return r.xpPerHour; }),
        incomePerHour: mean(function (r) { return r.incomePerHour; }),
        costPerHour: mean(function (r) { return r.costPerHour; }),
        netPerHour: netH, netStd: netStdH,
        floorPerDay: floorH * 24, ceilPerDay: ceilH * 24,
        netPerDay: netH * 24, netStdDay: netStdH * 24,
        incomePerDay: mean(function (r) { return r.incomePerHour; }) * 24,
        costPerDay: mean(function (r) { return r.costPerHour; }) * 24,
        deathsPerHour: mean(function (r) { return r.deathsPerHour; }),
        encountersPerHour: mean(function (r) { return r.encountersPerHour; }),
        winRate: mean(function (r) { return r.winRate; }),
        dungeonClearsPerHour: mean(function (r) { return r.dungeonClearsPerHour; }),
        usedList: Object.keys(usedMap).map(function (k) { return usedMap[k]; })
            .sort(function (a, b) { return b.costPerHour - a.costPerHour; }),
        detail: {
            attacks: mean(function (r) { return r.detail.attacks; }),
            hitRate: mean(function (r) { return r.detail.hitRate; }),
            critRate: mean(function (r) { return r.detail.critRate; }),
            avgDmgPerHit: mean(function (r) { return r.detail.avgDmgPerHit; }),
            avgKillSec: mean(function (r) { return r.detail.avgKillSec; }),
            avgEncSec: mean(function (r) { return r.detail.avgEncSec; }),
            emptyManaRatio: mean(function (r) { return r.detail.emptyManaRatio || 0; }),
            drops: Object.keys(dropMap).map(function (k) { return dropMap[k]; })
                .sort(function (a, b) { return b.valuePerHour - a.valuePerHour; }),
            monsters: Object.keys(monMap).map(function (k) { return monMap[k]; })
                .sort(function (a, b) { return b.killsPerHour - a.killsPerHour; })
        }
    };
    simCache[key] = out;
    return out;
}

/* ============ UI（官方深蓝、紧凑小尺寸，不遮挡视野） ============ */
var CSS = ''
+ '#mwi-daily-panel{position:fixed;left:50%;top:6%;transform:translateX(-50%);z-index:99999;width:92vw;max-width:360px;max-height:80vh;overflow:auto;background:linear-gradient(180deg,rgba(28,35,72,.98),rgba(18,23,48,.98));border:1px solid rgba(130,150,255,.4);border-radius:10px;color:#e8ecff;font-size:12px;padding:8px 10px;box-shadow:0 8px 28px rgba(0,0,0,.55);display:none}'
+ '#mwi-daily-panel h3{font-size:14px;margin:0;color:#fff}'
+ '#mwi-daily-panel .md-sub{color:#93a0d8;font-size:10.5px;margin:3px 0;line-height:1.45}'
+ '#mwi-daily-panel table{width:100%;border-collapse:collapse}'
+ '#mwi-daily-panel td,#mwi-daily-panel th{padding:3px 2px;border-bottom:1px solid rgba(130,150,255,.14);text-align:right;white-space:nowrap}'
+ '#mwi-daily-panel td:first-child,#mwi-daily-panel th:first-child{text-align:left}'
+ '.md-pos{color:#ff8fa3}.md-neg{color:#8fe8c0}'
+ '#mwi-daily-panel select,#mwi-daily-panel button{background:#232c58;color:#e8ecff;border:1px solid rgba(130,150,255,.45);border-radius:5px;padding:2px 7px;font-size:11.5px;cursor:pointer}'
+ '#mwi-daily-panel .md-row{cursor:pointer}'
+ '#mwi-daily-panel .md-day{font-size:13px;font-weight:700}'
+ '.mwi-daily-label{display:inline-block;margin-left:5px;padding:0 5px;border-radius:7px;background:rgba(59,91,219,.88);color:#fff;font-size:10.5px;line-height:16px;white-space:nowrap;vertical-align:middle}'
+ '.mwi-daily-label.md-neg{background:rgba(90,100,140,.88);color:#cfe8d8}'
+ '.mwi-daily-detail{margin:6px 0;padding:6px 8px;background:rgba(35,44,88,.92);border:1px solid rgba(130,150,255,.35);border-radius:7px;color:#e8ecff;font-size:11.5px;line-height:1.5;text-align:left;box-sizing:border-box;max-width:100%}'
+ '.mwi-daily-detail b{color:#fff}'
+ '.mwi-daily-detail .md-big{font-size:19px;font-weight:800;line-height:1.25}'
+ '.mwi-daily-detail .md-sub{color:#93a0d8;font-size:10px}'
+ '.md-det{width:100%;border-collapse:collapse;font-size:11px;margin:2px 0}'
+ '.md-det td,.md-det th{padding:2px 3px;border-bottom:1px solid rgba(130,150,255,.15);text-align:right;white-space:nowrap}'
+ '.md-det td:first-child,.md-det th:first-child{text-align:left}'
+ '.md-detwrap summary{cursor:pointer;color:#aebfff;margin-top:3px}'
+ '#mwi-daily-fallback{position:fixed;right:10px;bottom:132px;z-index:99998;background:rgba(22,27,52,.95);color:#e8ecff;border:1px solid rgba(130,150,255,.45);border-radius:14px;padding:5px 11px;font-size:12px;display:none;cursor:pointer}';
function ensureStyle() {
    if (document.getElementById('mwi-daily-style')) return;
    var st = document.createElement('style');
    st.id = 'mwi-daily-style';
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
}
function statusLine() {
    return '数据' + (status.data ? '✓' : '✗') + ' 玩家' + (status.player ? '✓' : '✗')
        + (playerSnap && playerSnap.approx ? '(近似)' : '')
        + ' 市场' + (status.market ? '✓' : '✗') + ' 区域' + status.zones;
}
function dayClass(v) { return v >= 0 ? 'md-pos' : 'md-neg'; }
function detailHtml(r) {
    var d = r.detail, h = '';
    h += '<div>命中率 <b>' + (d.hitRate * 100).toFixed(1) + '%</b> · 暴击率 ' + (d.critRate * 100).toFixed(1)
        + '% · 平均伤害（命中时）<b>' + fmt(d.avgDmgPerHit) + '</b></div>';
    h += '<div>平均击杀 ' + d.avgKillSec.toFixed(1) + ' 秒/只 · 场均 ' + d.avgEncSec.toFixed(1)
        + ' 秒 · 击杀 ' + Math.round(r.killsPerHour) + '/时</div>';
    if (d.monsters.length) {
        h += '<div>怪物构成：' + d.monsters.slice(0, 8).map(function (m) {
            return esc(m.name) + ' ' + (m.share * 100).toFixed(0) + '%';
        }).join('、') + '</div>';
    }
    h += '<div style="margin-top:3px"><b>掉落期望逐项</b>（件/时 × 单价；单价=' +
        (priceMode === 'ask' ? '出售价' : priceMode === 'mid' ? '均价' : '收购价') +
        '扣税' + Math.round(taxRate * 100) + '%，金币免税）</div>';
    if (d.drops.length) {
        h += '<table class="md-det"><tr><th>物品</th><th>件/时</th><th>单价</th><th>期望/时</th></tr>';
        d.drops.slice(0, 10).forEach(function (x) {
            h += '<tr><td>' + esc(x.name) + '</td><td>' + x.countPerHour.toFixed(1) + '</td><td>'
                + fmt(x.unitPrice) + '</td><td>' + fmt(x.valuePerHour) + '</td></tr>';
        });
        h += '</table>';
        if (d.drops.length > 10) h += '<div class="md-sub">其余 ' + (d.drops.length - 10) + ' 项已计入收入，未列出。</div>';
    } else h += '<div>无掉落收入。</div>';
    h += '<div style="margin-top:3px"><b>消耗逐项</b>（用量/时 × ' +
        (priceMode === 'bid' ? '收购价' : priceMode === 'mid' ? '均价' : '出售价') + '）</div>';
    if (r.usedList.length) {
        h += '<table class="md-det"><tr><th>消耗品</th><th>用量/时</th><th>单价</th><th>成本/时</th></tr>';
        r.usedList.forEach(function (u) {
            h += '<tr><td>' + esc(u.name) + '</td><td>' + u.perHour.toFixed(1) + '</td><td>'
                + fmt(u.unitPrice) + '</td><td>' + fmt(u.costPerHour) + '</td></tr>';
        });
        h += '</table>';
    } else h += '<div>无消耗。</div>';
    h += '<div class="md-sub">掉落按期望值计入（概率×数量×市价）；±区间为 ' + r.segments
        + ' 段模拟的标准差。日利=净利/时×24（连续挂机假设）。</div>';
    return h;
}
function summaryHtml(r, withDetail) {
    var h = '<div class="md-big">日利 <span class="' + dayClass(r.netPerDay) + '">' + fmt(r.netPerDay)
        + '</span> <span style="font-size:11px;color:#93a0d8">±' + fmt(r.netStdDay) + ' /天</span></div>';
    h += '<div>净利 <b>' + fmt(r.netPerHour) + ' ± ' + fmt(r.netStd) + '/时</b>'
        + ' · 收入 ' + fmt(r.incomePerHour) + '/时 · 消耗 ' + fmt(r.costPerHour) + '/时</div>';
    h += '<div class="md-sub">利润下限 ' + fmt(r.floorPerDay) + ' ~ 上限 ' + fmt(r.ceilPerDay)
        + ' /天（价差口径：下限收入收购/成本出售，上限反之）</div>';
    h += '<div>经验 ' + fmt(r.xpPerHour) + '/时 · 击杀 ' + Math.round(r.killsPerHour) + '/时'
        + ' · 胜率 ' + (r.winRate * 100).toFixed(1) + '% · 死亡 ' + r.deathsPerHour.toFixed(2) + '/时'
        + (r.zone.isDungeon ? ' · 通关 ' + r.dungeonClearsPerHour.toFixed(2) + '/时' : '') + '</div>';
    if (r.detail.emptyManaRatio > 0.02) h += '<div class="md-sub">空蓝占比 ' +
        Math.round(r.detail.emptyManaRatio * 100) + '%（蓝量见底时长/战斗时长，续航提示）</div>';
    if (partySize > 1) h += '<div class="md-sub">检测到队伍 ' + partySize +
        ' 人：本结果为单人模拟估算，组队怪物强度与掉落分配未模拟。</div>';
    if (r.zone.isDungeon) h += '<div class="md-sub">副本口径：逐波模拟，通关宝箱按市价期望计入，门票仅通关时计入消耗（失败不耗）；团灭按 3 秒重开。</div>';
    h += '<div class="md-sub">难度' + r.tier + ' · 模拟 ' + r.simMinutes + ' 分钟（' + r.segments
        + ' 段）· 固定种子 ' + seedText(r.seed) + ' · 同装备每次一致</div>';
    if (withDetail) h += '<details class="md-detwrap"><summary>计算明细（点开核对）</summary>' + detailHtml(r) + '</details>';
    return h;
}
function tierSelectHtml() {
    var h = '<select id="mwi-daily-tier">';
    for (var i = 0; i <= 5; i++) h += '<option value="' + i + '"' + (i === simTier ? ' selected' : '') + '>难度' + i + '</option>';
    return h + '</select>';
}
function renderPanel() {
    ensureStyle();
    var panel = document.getElementById('mwi-daily-panel');
    if (!panel) {
        panel = document.createElement('div');
        panel.id = 'mwi-daily-panel';
        document.body.appendChild(panel);
    }
    var html = '<h3>战斗日利 <span style="float:right;cursor:pointer" id="mwi-daily-close">✕</span></h3>'
        + '<div class="md-sub">' + statusLine() + ' · ' + permText() + ' · 单人模拟'
        + (partySize > 1 ? '（检测到队伍' + partySize + '人，仅标注）' : '') + ' · 固定种子</div>'
        + '<div style="margin:5px 0;line-height:2">难度 ' + tierSelectHtml()
        + ' 价格 <select id="mwi-daily-price-mode">'
        + [['conservative', '保守'], ['bid', '收购价'], ['ask', '出售价'], ['mid', '均价']].map(function (o) {
            return '<option value="' + o[0] + '"' + (o[0] === priceMode ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select>'
        + ' 税 <select id="mwi-daily-tax">'
        + [0, 0.02, 0.04, 0.06].map(function (v) {
            return '<option value="' + v + '"' + (v === taxRate ? ' selected' : '') + '>' + Math.round(v * 100) + '%</option>';
        }).join('') + '</select>'
        + ' 精度 <select id="mwi-daily-precision">'
        + [['fast', '快速'], ['standard', '标准'], ['fine', '精细']].map(function (o) {
            return '<option value="' + o[0] + '"' + (o[0] === precision ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select><br>'
        + '<button id="mwi-daily-refresh">重新模拟</button>'
        + ' <button id="mwi-daily-toggle">' + (enabled ? '标签：开' : '标签：关') + '</button>'
        + ' <span class="md-sub">口径：' + priceModeText() + '</span></div>';
    if (!status.player) {
        html += '<div class="md-sub">还没抓到玩家数据：刷新游戏页，进一次战斗后自动获取装备/技能/消耗品，无需手填。</div>';
    } else if (!zones.length) {
        html += '<div class="md-sub">还没读到区域数据，等游戏加载完再点。</div>';
    } else {
        var rows = zones.map(function (z) { return simZone(z, Math.min(simTier, z.maxDifficulty)); })
            .filter(Boolean)
            .sort(function (a, b) { return b.netPerDay - a.netPerDay; });
        if (rows.length) {
            html += '<div class="md-sub">最高：<b style="color:#fff">' + esc(rows[0].zone.name)
                + '</b> 日利 <span class="' + dayClass(rows[0].netPerDay) + '" style="font-size:15px;font-weight:800">'
                + fmt(rows[0].netPerDay) + '</span> ±' + fmt(rows[0].netStdDay) + '</div>';
        }
        html += '<table><tr><th>区域</th><th>日利</th><th>净利/时</th><th>经验/时</th><th>胜率</th></tr>';
        rows.forEach(function (r) {
            html += '<tr class="md-row" data-zone="' + r.zone.hrid + '"><td>' + esc(r.zone.name)
                + (r.zone.isDungeon ? '（副本）' : '') + '</td>'
                + '<td class="md-day ' + dayClass(r.netPerDay) + '">' + fmt(r.netPerDay)
                + '<div class="md-sub">±' + fmt(r.netStdDay) + '</div></td>'
                + '<td>' + fmt(r.netPerHour) + '</td><td>' + fmt(r.xpPerHour) + '</td>'
                + '<td>' + (r.winRate * 100).toFixed(0) + '%</td></tr>';
        });
        html += '</table><div id="mwi-daily-panel-detail"></div>'
            + '<div class="md-sub">点任意一行看该区明细。日利=净利/时×24；±为多段模拟标准差；同装备同区域结果不变。</div>';
    }
    panel.innerHTML = html;
    panel.style.display = 'block';
    var close = document.getElementById('mwi-daily-close');
    if (close) close.onclick = function () { panel.style.display = 'none'; };
    var sel = document.getElementById('mwi-daily-tier');
    if (sel) sel.onchange = function () {
        simTier = parseInt(sel.value, 10) || 0;
        try { localStorage.setItem('mwi_daily_tier', String(simTier)); } catch (e) {}
        renderPanel(); refreshLabels();
    };
    var bindSetting = function (id, apply) {
        var el = document.getElementById(id);
        if (el) el.onchange = function () { apply(el.value); simCache = {}; renderPanel(); refreshLabels(); };
    };
    bindSetting('mwi-daily-price-mode', function (v) {
        priceMode = v; try { localStorage.setItem('mwi_daily_price_mode', v); } catch (e) {}
    });
    bindSetting('mwi-daily-tax', function (v) {
        taxRate = parseFloat(v) || 0; try { localStorage.setItem('mwi_daily_tax', String(taxRate)); } catch (e) {}
    });
    bindSetting('mwi-daily-precision', function (v) {
        precision = v; try { localStorage.setItem('mwi_daily_precision', v); } catch (e) {}
    });
    var ref = document.getElementById('mwi-daily-refresh');
    if (ref) ref.onclick = function () { simCache = {}; renderPanel(); refreshLabels(); };
    var tog = document.getElementById('mwi-daily-toggle');
    if (tog) tog.onclick = function () {
        enabled = !enabled;
        try { localStorage.setItem('mwi_daily_enabled', enabled ? '1' : '0'); } catch (e) {}
        if (!enabled) removeLabels();
        renderPanel(); refreshLabels();
    };
    var rowEls = panel.querySelectorAll('.md-row');
    for (var ri = 0; ri < rowEls.length; ri++) {
        rowEls[ri].onclick = function () {
            var z = null;
            for (var zi = 0; zi < zones.length; zi++)
                if (zones[zi].hrid === this.getAttribute('data-zone')) z = zones[zi];
            var box = document.getElementById('mwi-daily-panel-detail');
            if (!z || !box) return;
            var full = simZone(z, Math.min(simTier, z.maxDifficulty));
            if (!full) return;
            box.innerHTML = '<div class="mwi-daily-detail"><b>' + esc(z.name) + '</b>'
                + summaryHtml(full, true) + '</div>';
            box.scrollIntoView({ block: 'nearest' });
        };
    }
}
function removeLabels() {
    var els = document.querySelectorAll('.mwi-daily-label, .mwi-daily-detail');
    for (var i = 0; i < els.length; i++) els[i].remove();
}

/* ---- 日利 tab：钉在交战 tab 行，升级之后 ---- */
function findTabRow() {
    var tabs = document.querySelectorAll('button.MuiTab-root');
    var anchor = null, official = 0;
    for (var i = 0; i < tabs.length; i++) {
        var t = (tabs[i].textContent || '').trim();
        if (t.indexOf('交战') === 0 && t.length <= 12) anchor = tabs[i];
        if (t === '战斗区域' || t === '寻找队伍' || t === '我的队伍') official++;
    }
    if (anchor && official >= 1) return anchor;
    return null;
}
function ensureTab() {
    if (!document.body) return;
    ensureStyle();
    var anchor = findTabRow();
    var tab = document.getElementById('mwi-daily-tab');
    var fb = document.getElementById('mwi-daily-fallback');
    if (!fb) {
        fb = document.createElement('div');
        fb.id = 'mwi-daily-fallback';
        fb.textContent = '日利';
        fb.onclick = renderPanel;
        document.body.appendChild(fb);
    }
    if (!anchor || !anchor.parentNode) {
        if (tab) tab.style.display = 'none';
        fb.style.display = 'block';
        return;
    }
    fb.style.display = 'none';
    if (!tab) {
        tab = document.createElement('button');
        tab.id = 'mwi-daily-tab';
        tab.textContent = '日利';
        tab.onclick = function (e) { e.stopPropagation(); renderPanel(); };
    }
    var colorSrc = anchor;
    var sibs = anchor.parentNode.children;
    for (var i = 0; i < sibs.length; i++) {
        var st = (sibs[i].textContent || '').trim();
        if (sibs[i] !== anchor && !(sibs[i].classList && sibs[i].classList.contains('Mui-selected'))
            && (st === '战斗区域' || st === '寻找队伍' || st === '我的队伍')) { colorSrc = sibs[i]; break; }
    }
    tab.className = String(anchor.className || '').split(' ').filter(function (c) {
        return c && c !== 'Mui-selected';
    }).join(' ');
    var cs = getComputedStyle(anchor), cc = getComputedStyle(colorSrc);
    var props = {
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: cs.height, minHeight: cs.minHeight, padding: cs.padding, margin: cs.margin,
        fontSize: cs.fontSize, fontFamily: cs.fontFamily, fontWeight: cs.fontWeight,
        lineHeight: cs.lineHeight, borderRadius: cs.borderRadius, border: cc.border,
        backgroundColor: cc.backgroundColor, backgroundImage: cc.backgroundImage,
        color: cc.color, cursor: 'pointer', whiteSpace: 'nowrap', boxSizing: cs.boxSizing,
        flexShrink: '0', userSelect: 'none', webkitUserSelect: 'none'
    };
    Object.keys(props).forEach(function (k) { tab.style[k] = props[k]; });
    var after = null;
    var all = anchor.parentNode.querySelectorAll('*');
    ['升级', '利润', '出警', '分赃'].forEach(function (name) {
        if (after) return;
        for (var j = 0; j < all.length; j++) {
            if ((all[j].textContent || '').trim() === name && all[j].id !== 'mwi-daily-tab') { after = all[j]; break; }
        }
    });
    after = after || anchor;
    if (tab.parentNode !== anchor.parentNode || tab.previousElementSibling !== after) {
        var refNode = after;
        while (refNode.parentNode && refNode.parentNode !== anchor.parentNode) refNode = refNode.parentNode;
        anchor.parentNode.insertBefore(tab, refNode.nextSibling);
    }
    tab.style.display = 'flex';
}

/* ---- 区域列表小标签 + 弹窗紧凑明细 ---- */
function zoneByName(name) {
    for (var i = 0; i < zones.length; i++)
        if (zones[i].name === name || zones[i].nameEn === name || zones[i].hrid === name) return zones[i];
    return null;
}
function refreshLabels() {
    if (!document.body) return;
    if (!enabled) { removeLabels(); return; }
    if (!status.player || !zones.length) return;
    ensureStyle();
    try { labelZoneList(); } catch (e) {}
    try { labelModal(); } catch (e) {}
}
function labelZoneList() {
    var zoneNames = {};
    zones.forEach(function (z) { zoneNames[z.name] = z; if (z.nameEn) zoneNames[z.nameEn] = z; });
    var els = document.querySelectorAll('div,span,button');
    var done = 0;
    for (var i = 0; i < els.length && done < 40; i++) {
        var el = els[i];
        if (el.children.length > 0) continue;
        if (el.classList && (el.classList.contains('mwi-daily-label') || el.classList.contains('mwi-profit-label'))) continue;
        var t = (el.textContent || '').trim().replace(/^\d+\.\s*/, '');
        var zone = zoneNames[t];
        if (!zone) continue;
        var r0 = el.getBoundingClientRect();
        if (!r0.width || !r0.height) continue;
        var parent = el.parentNode;
        if (!parent) continue;
        var olds = parent.querySelectorAll(':scope > .mwi-daily-label');
        for (var oi = 0; oi < olds.length; oi++)
            if (olds[oi].getAttribute('data-zone') !== zone.hrid) olds[oi].remove();
        var exist = parent.querySelector(':scope > .mwi-daily-label[data-zone="' + zone.hrid + '"]');
        var r = simZone(zone, Math.min(simTier, zone.maxDifficulty));
        if (!r) continue;
        if (!exist) {
            exist = document.createElement('span');
            exist.className = 'mwi-daily-label';
            exist.setAttribute('data-zone', zone.hrid);
            parent.appendChild(exist);
        }
        exist.textContent = '日利 ' + fmt(r.netPerDay);
        exist.classList.toggle('md-neg', r.netPerDay < 0);
        done++;
    }
}
var lastModalSeen = 0;
function removeDetailBoxes(except) {
    var boxes = document.querySelectorAll('.mwi-daily-detail');
    for (var i = 0; i < boxes.length; i++)
        if (boxes[i] !== except && !boxes[i].closest('#mwi-daily-panel')) boxes[i].remove();
}
function labelModal() {
    var all = document.querySelectorAll('div');
    var best = null, bestArea = Infinity, bestZone = null;
    for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el.classList && el.classList.contains('mwi-daily-detail')) continue;
        if (el.id === 'mwi-daily-panel') continue;
        var txt = el.textContent || '';
        if (txt.length > 2000) continue;
        if (txt.indexOf('BOSS') <= -1) continue;
        if (txt.indexOf('旅行时间') <= -1 && txt.indexOf('入口钥匙') <= -1) continue;
        var zone = null;
        for (var j = 0; j < zones.length; j++) {
            if (txt.indexOf(zones[j].name) > -1 || (zones[j].nameEn && txt.indexOf(zones[j].nameEn) > -1)) { zone = zones[j]; break; }
        }
        if (!zone) continue;
        var r = el.getBoundingClientRect();
        var area = r.width * r.height;
        if (area > 0 && area < bestArea) { best = el; bestArea = area; bestZone = zone; }
    }
    if (!best || !bestZone) {
        if (Date.now() - lastModalSeen > 1200) removeDetailBoxes(null);
        return;
    }
    lastModalSeen = Date.now();
    var res = simZone(bestZone, Math.min(simTier, bestZone.maxDifficulty));
    if (!res) return;
    var detail = null;
    var boxes = best.querySelectorAll('.mwi-daily-detail');
    for (var bi = 0; bi < boxes.length; bi++) {
        if (!detail) detail = boxes[bi]; else boxes[bi].remove();
    }
    removeDetailBoxes(detail);
    if (!detail) {
        detail = document.createElement('div');
        detail.className = 'mwi-daily-detail';
        best.appendChild(detail);
    }
    var dkey = bestZone.hrid + '|' + res.tier + '|' + res.seed + '|' + Math.round(res.netPerDay) + '|' + priceMode + taxRate + precision;
    if (detail.getAttribute('data-key') === dkey) return;
    detail.setAttribute('data-key', dkey);
    detail.innerHTML = '<b>战斗日利（难度' + res.tier + '）</b>' + summaryHtml(res, true);
}

/* ============ 消息处理与启动 ============ */
handleMessage = function (message) {
    try {
        var obj = JSON.parse(message);
        if (!obj) return;
        loadClientData();
        if (obj.type === 'new_battle') snapshotFromBattle(obj);
        else if (obj.type === 'init_character_data') snapshotFromChar(obj);
        else if (obj.type === 'party_updated') { updatePartySize(obj); }
        else if (obj.type === 'achievements_updated') { /* 成就增益由 achievement_buffs_updated 推送 */ }
        else { updatePermBuffs(obj, true); refreshLabels(); }
    } catch (e) {}
};
earlyQueue.splice(0).forEach(handleMessage);

var bootTries = 0;
function boot() {
    loadClientData();
    if (!status.data && bootTries++ < 90) { setTimeout(boot, 500); return; }
    loadMarket();
    ensureTab();
    refreshLabels();
    var moTimer = null;
    try {
        var mo = new MutationObserver(function () {
            if (moTimer) return;
            moTimer = setTimeout(function () {
                moTimer = null;
                loadClientData();
                ensureTab();
                refreshLabels();
            }, 400);
        });
        if (document.body) mo.observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
    setInterval(function () { ensureTab(); refreshLabels(); }, 3000);
}
if (document.body) boot();
else document.addEventListener('DOMContentLoaded', boot);

window.__mwiDailyDebug = {
    version: VERSION,
    status: function () { return status; },
    zones: function () { return zones.map(function (z) { return z.name; }); },
    sim: function (name, tier) {
        var z = zoneByName(name) || zones[0];
        return z ? simZone(z, tier || 0) : null;
    },
    simFresh: function (name, tier) {
        var z = zoneByName(name) || zones[0];
        if (!z) return null;
        simCache = {};
        return simZone(z, tier || 0);
    },
    seed: function (name, tier) {
        var z = zoneByName(name) || zones[0];
        return z ? seedText(zoneSeed(z, tier || 0)) : null;
    },
    permBuffs: function () { return permBuffs.slice(); },
    permText: permText,
    settings: function () { return { priceMode: priceMode, taxRate: taxRate, precision: precision, partySize: partySize }; },
    feed: feed,
    renderPanel: renderPanel, refreshLabels: refreshLabels,
    setEnabled: function (v) { enabled = !!v; refreshLabels(); }
};
})();
