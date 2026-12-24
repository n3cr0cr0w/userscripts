// ==UserScript==
// @name		Show Password onMouseOver
// @namespace		https://github.com/N3Cr0Cr0W/userscripts
// @description		Show password when mouseover on password input dom object (Don't use this, lol)
// @downloadURL		https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/showPassowrd.user.js
// @updateURL		https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/showPassowrd.user.js
// @author		N3Cr0Cr0W
// @license		MIT
// @match		https://*/*
// @version		0.26.12.24.1
// @run-at		document-idle
// @grant		none
// ==/UserScript==

!function(){
	// Only fields revealed here are hidden again.
	const revealed=new Set();
	const hide=(field)=>{
		field.type="password";
		revealed.delete(field);
	};
	const hideAll=()=>revealed.forEach(hide);
	document.addEventListener("mouseover",(e)=>{
		// Changing the type can make Chrome skip mouseout on the field.
		revealed.forEach(field=>field!==e.target&&hide(field));
		if(e.target.matches?.("input[type='password']")){
			revealed.add(e.target);
			e.target.type="text";
		}
	},true);
	document.addEventListener("mouseout",(e)=>{
		if(revealed.has(e.target)){
			hide(e.target);
		}
	},true);
	// Switching window or tab may not fire mouseout.
	window.addEventListener("blur",hideAll);
	document.addEventListener("visibilitychange",hideAll);
}();
