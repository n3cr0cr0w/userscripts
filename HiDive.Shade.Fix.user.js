// ==UserScript==
// @name		HiDive Shade Fix
// @namespace		https://github.com/N3Cr0Cr0W/userscripts
// @description		Removes the shading HiDive leaves over the bottom of the video while the controls are hidden
// @downloadURL		https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/HiDive.Shade.Fix.user.js
// @updateURL		https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/HiDive.Shade.Fix.user.js
// @author		N3Cr0Cr0W
// @license		MIT
// @match		https://www.hidive.com/*
// @version		0.26.12.24.0
// @run-at		document-start
// @grant		GM_addStyle
// ==/UserScript==

// The shade is on the full-size overlay, so it never hides with the controls.
// The control bar has its own background and is left alone.
GM_addStyle(".dice-player-wrapper .dice-player-overlay{background:none!important}");
