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
