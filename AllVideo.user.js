// ==UserScript==
// @name		 Video Speed Controls
// @namespace	 https://github.com/N3Cr0Cr0W/userscripts
// @version		 0.26.12.24.0
// @description  Playback speed and seek controls based on github.com/igrigorik/videospeed
// @downloadURL  https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/AllVideo.user.js
// @updateURL    https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/AllVideo.user.js
// @license      MIT
// @author		 N3Cr0Cr0W
// @match		 https://*/*
// @grant		 GM_log
// @grant		 GM_setValue
// @grant		 GM_getValue
// @grant		 GM_registerMenuCommand
// @grant		 GM_addValueChangeListener

// @run-at		document-idle
// ==/UserScript==

(function(){
	function readSetting(key,fallback){
		return decodeSetting(GM_getValue(key,fallback),fallback);
	}
	function decodeSetting(value,fallback){
		// Older versions stored arrays and objects as JSON strings.
		if(typeof value==="string"){
			try{
				value=JSON.parse(value);
			}catch{
				return fallback;
			}
		}
		if(!value||typeof value!=="object"||Array.isArray(value)!==Array.isArray(fallback)){
			return fallback;
		}
		return value;
	}
	// Round to 2 decimals so float drift (e.g. 1.2000000000000002) never reaches storage
	function roundSpeed(speed){
		return Math.round(Number(speed)*100)/100;
	}
	const tc={
		settings:{
			lastSpeed:roundSpeed(GM_getValue('lastSpeed',1.0))||1.0,// default 1x
			enabled:GM_getValue('enabled',true),// default enabled
			speeds:readSetting("speeds",{}),
			rememberSpeed:GM_getValue("rememberSpeed",true),
			forceLastSavedSpeed:GM_getValue("forceLastSavedSpeed",true),
			audioBoolean:GM_getValue('audioBoolean',false),// default: false
			startHidden:GM_getValue("startHidden",false),
			controllerOpacity:GM_getValue('controllerOpacity',0.3),// default: 0.3
			keyBindings:readSetting("keyBindings",[]),
			blacklist:`www.instagram.com\ntwitter.com\nvine.co\nimgur.com\nteams.microsoft.com`,
			defaultLogLevel:GM_getValue('defaultLogLevel',5),
			logLevel:GM_getValue("logLevel",3)
		},
		// Holds a reference to all of the AUDIO/VIDEO DOM elements we've attached to
		mediaElements:[]
	};
	function log(message,level){
		const verbosity=tc.settings.logLevel;
		if(typeof level==="undefined"){
			level=tc.settings.defaultLogLevel;
		}
		if(verbosity>=level){
			if(level===2){
				GM_log("ERROR:"+message);
			}else if(level===3){
				GM_log("WARNING:"+message);
			}else if(level===4){
				GM_log("INFO:"+message);
			}else if(level===5){
				GM_log("DEBUG:"+message);
			}else if(level===6){
				GM_log("DEBUG (VERBOSE):"+message);
				console.trace();
			}
		}
	}
	// Clean up any unrounded speeds saved by older versions
	for(const key of Object.keys(tc.settings.speeds)){
		tc.settings.speeds[key]=roundSpeed(tc.settings.speeds[key]);
	}
	for(const binding of tc.settings.keyBindings){
		if(["slower","faster","reset","fast"].includes(binding.action)){
			binding.value=roundSpeed(binding.value);
		}
	}
	if(!tc.settings.keyBindings.length){
		tc.settings.keyBindings=[
			{action:"slower",key:83,value:0.1},// S - decrease speed by 0.1x
			{action:"faster",key:68,value:0.1},// D - increase speed by 0.1x
			{action:"rewind",key:90,value:10},// Z - seek back 10 seconds
			{action:"advance",key:88,value:10},// X - seek forward 10 seconds
			{action:"reset",key:82,value:1},// R - toggle normal speed (1x)
			{action:"fast",key:71,value:1.8},// G - toggle fast speed (1.8x)
			{action:"display",key:86,value:0}// V - toggle controller visibility (value unused)
		];
		GM_setValue("keyBindings",tc.settings.keyBindings);
	}
	const fastBinding=tc.settings.keyBindings.find(item=>item.action==="fast");
	if(typeof GM_addValueChangeListener==="function"){
		GM_addValueChangeListener("startHidden",(_key,_old,hidden,remote)=>{
			if(remote){
				setControllerVisibility(hidden===true);
			}
		});
		GM_addValueChangeListener("keyBindings",(_key,_old,value,remote)=>{
			if(remote&&fastBinding){
				const speed=decodeSetting(value,[]).find(item=>item?.action==="fast")?.value;
				if(speed>=0.07&&speed<=16){
					fastBinding.value=roundSpeed(speed);
				}
			}
		});
	}
	if(fastBinding&&!inIframe()){
		GM_registerMenuCommand("Set fast playback speed…",()=>{
			const input=window.prompt("Fast playback speed (0.07–16×, default 1.8)",fastBinding.value);
			if(input===null){
				return;
			}
			const speed=Number(input.trim().replace(",","."));
			if(!(speed>=0.07&&speed<=16)){
				window.alert("Enter a speed between 0.07 and 16.");
				return;
			}
			fastBinding.value=roundSpeed(speed);
			GM_setValue("keyBindings",tc.settings.keyBindings);
		});
	}
	if(tc.settings.enabled&&!isBlacklisted()){
		if(document.readyState==="loading"){
			document.addEventListener("DOMContentLoaded",initializeNow,{once:true});
		}else{
			initializeNow();
		}
	}
	function getKeyBindings(action,what="value"){
		try{
			return tc.settings.keyBindings.find((item)=>item.action===action)[what];
		}catch{
			return false;
		}
	}

	function defineVideoController(){
		tc.videoController=function(target,parent){
			if(target.vsc){
				return target.vsc;
			}
			this.video=target;
			this.parent=target.parentElement||parent;
			this.resetSpeed=null;
			this.speed=tc.settings.rememberSpeed?tc.settings.lastSpeed:tc.settings.speeds[location.hostname];
			if(!(this.speed>=0.07&&this.speed<=16)){
				this.speed=1;
			}
			this.div=this.initializeControls();
			tc.mediaElements.push(target);
			syncWheelListener();
			this.restore=()=>{
				if(!target.srcObject&&target.playbackRate!==this.speed){
					target.playbackRate=this.speed;
				}
				this.speedIndicator.textContent=target.playbackRate.toFixed(2);
			};
			this.updateSource=()=>{
				this.div.classList.toggle("vsc-nosource",!!target.srcObject||!target.currentSrc);
				if(target.currentSrc&&!target.srcObject){
					this.restore();
				}
			};
			this.onRateChange=()=>{
				if(target.srcObject||!target.currentSrc){
					return;
				}
				const speed=roundSpeed(target.playbackRate);
				if(speed===this.speed){
					return;
				}
				if(tc.settings.forceLastSavedSpeed){
					this.restore();
				}else if(speed>=0.07&&speed<=16){
					saveSpeed(this,speed);
				}
			};
			target.addEventListener("ratechange",this.onRateChange);
			target.addEventListener("play",this.restore);
			target.addEventListener("seeked",this.restore);
			target.addEventListener("loadedmetadata",this.updateSource);
			target.addEventListener("emptied",this.updateSource);
			this.updateSource();
		};
		tc.videoController.prototype.remove=function(){
			this.div.remove();
			clearTimeout(this.div.blinkTimeOut);
			this.video.removeEventListener("ratechange",this.onRateChange);
			this.video.removeEventListener("play",this.restore);
			this.video.removeEventListener("seeked",this.restore);
			this.video.removeEventListener("loadedmetadata",this.updateSource);
			this.video.removeEventListener("emptied",this.updateSource);
			delete this.video.vsc;
			const idx=tc.mediaElements.indexOf(this.video);
			if(idx!==-1){
				tc.mediaElements.splice(idx,1);
			}
			syncWheelListener();
		};
		tc.videoController.prototype.initializeControls=function(){
			log("initializeControls Begin",5);
			const document=this.video.ownerDocument;
			const speed=this.video.playbackRate.toFixed(2);
			const rect=this.video.getBoundingClientRect();
			// getBoundingClientRect is relative to the viewport; style coordinates
			// are relative to offsetParent, so we adjust for that here. offsetParent
			// can be null if the video has `display: none` or is not yet in the DOM.
			const offsetRect=this.video.offsetParent?.getBoundingClientRect();
			const top=Math.max(rect.top-(offsetRect?.top||0),0)+"px";
			const left=Math.max(rect.left-(offsetRect?.left||0),0)+"px";
			log("Speed variable set to: "+speed,5);
			const wrapper=document.createElement("div");
			wrapper.classList.add("vsc-controller");
			wrapper.style.height='unset';
			wrapper.style.width='unset';
			if(!this.video.currentSrc){
				wrapper.classList.add("vsc-nosource");
			}
			if(tc.settings.startHidden){
				wrapper.classList.add("vsc-hidden");
			}
			const shadow=wrapper.attachShadow({mode:"open"});
			const style=document.createElement("style");
			style.textContent=`
:host(.vsc-hidden),:host(.vsc-nosource){
	display:none!important;
}
* {
	line-height: 1.8em;
	font-family: sans-serif;
	font-size: 13px;
}

:host(:hover) #controls {
	display: inline;
}

#controller {
	position: absolute;
	top: 0;
	left: 0;

	background: black;
	color: white;

	border-radius: 6px;
	padding: 4px;
	margin: 10px 10px 10px 15px;

	cursor: default;
	z-index: 9999999;
}

#controller:hover {
	opacity: 0.7;
}

#controller:hover > .draggable {
	margin-right: 0.8em;
}

#controls {
	display: none;
}

#controller.dragging {
	cursor: -webkit-grabbing;
	opacity: 0.7;
}

#controller.dragging #controls {
	display: inline;
}

.draggable {
	cursor: -webkit-grab;
}

.draggable:active {
	cursor: -webkit-grabbing;
}

button {
	opacity: 1;
	cursor: pointer;
	color: black;
	background: white;
	font-weight: normal;
	border-radius: 5px;
	padding: 1px 5px 3px 5px;
	font-size: 14px;
	line-height: 14px;
	border: 0px solid white;
	font-family: "Lucida Console", Monaco, monospace;
	margin: 0px 2px 2px 2px;
	transition: background 0.2s, color 0.2s;
}

button:focus {
	outline: 0;
}

button:hover {
	opacity: 1;
	background: #2196f3;
	color: #ffffff;
}

button:active {
	background: #2196f3;
	color: #ffffff;
	font-weight: bold;
}

button.rw {
	opacity: 0.65;
}

button.hideButton {
	opacity: 0.65;
	margin-right: 2px;
}
`;
			const panel=document.createElement("div");
			panel.id="controller";
			Object.assign(panel.style,{top,left,opacity:tc.settings.controllerOpacity});
			const indicator=document.createElement("span");
			indicator.dataset.action="drag";
			indicator.className="draggable";
			indicator.textContent=speed;
			const controls=document.createElement("span");
			controls.id="controls";
			for(const [action,label,css] of [["rewind","\u00ab","rw"],["slower","\u2212",""],["faster","+",""],["advance","\u00bb","rw"],["display","\u00d7","hideButton"]]){
				const button=document.createElement("button");
				button.type="button";
				button.dataset.action=action;
				button.className=css;
				button.textContent=label;
				controls.append(button);
			}
			panel.append(indicator,controls);
			shadow.append(style,panel);
			shadow.querySelector(".draggable").addEventListener("mousedown",(e)=>{
				runAction(e.target.dataset.action,false,e);
				e.stopPropagation();
			},true);
			shadow.querySelectorAll("button").forEach(function(button){
				button.addEventListener("click",(e)=>{
					runAction(e.target.dataset.action,getKeyBindings(e.target.dataset.action),e);
					e.stopPropagation();
				},true);
			});
			shadow
				.querySelector("#controller")
				.addEventListener("click",(e)=>e.stopPropagation(),false);
			shadow
				.querySelector("#controller")
				.addEventListener("mousedown",(e)=>e.stopPropagation(),false);
			shadow
				.querySelector("#controller")
				.addEventListener("dblclick",(e)=>e.stopPropagation(),false);
			this.speedIndicator=shadow.querySelector("span");
			const fragment=document.createDocumentFragment();
			fragment.appendChild(wrapper);
			switch(true){
				case location.hostname==="www.amazon.com"&&!this.video.classList.contains("vjs-tech"):
				case location.hostname==="www.reddit.com":
				case /hbogo\./.test(location.hostname):
					// insert before parent to bypass overlay
					if(this.parent.parentElement){
						this.parent.before(fragment);
					}else{
						this.parent.prepend(fragment);
					}
					break;
				case location.hostname==="www.facebook.com":
					let container=this.parent;
					for(let i=0;i<7&&container.parentElement&&container.parentElement!==document.body;i++){
						container=container.parentElement;
					}
					container.prepend(fragment);
					break;
				case location.hostname==="tv.apple.com":
					// insert before parent to bypass overlay
					(this.parent.parentNode||this.parent).prepend(fragment);
					break;
				default:
					this.parent.prepend(fragment);
			}
			return wrapper;
		};
	}
	function isBlacklisted(){
		const hostname=location.hostname.toLowerCase();
		return tc.settings.blacklist.split("\n").some(host=>hostname===host||hostname.endsWith("."+host));
	}
	// A non-passive wheel listener slows scrolling, so only keep it while there is media.
	function syncWheelListener(){
		if(tc.mediaElements.length){
			window.addEventListener("wheel",handleWheel,{passive:false});
		}else{
			window.removeEventListener("wheel",handleWheel);
		}
	}
	function handleWheel(event){
		if(event.ctrlKey||event.metaKey||event.shiftKey===event.altKey||!event.deltaY||!tc.mediaElements.some(v=>v.isConnected&&!v.srcObject&&v.currentSrc)){
			return;
		}
		event.preventDefault();
		if(event.shiftKey){
			runAction(event.deltaY>0?"rewind":"advance",1);
		}else{
			runAction(event.deltaY>0?"slower":"faster",0.1);
		}
	}
	function inIframe(){
		try{
			return window.self!==window.top;
		}catch{
			return true;
		}
	}
	function handleKeydown(event){
		if(!tc.mediaElements.length||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.getModifierState?.("Fn")){
			return;
		}
		if(event.composedPath().some(node=>node.isContentEditable||["INPUT","TEXTAREA","SELECT"].includes(node.nodeName)||node.getAttribute?.("role")==="textbox")){
			return;
		}
		// Keep numeric GM bindings usable, including older custom shortcuts.
		const code=event.code||"";
		const key=/^[a-z0-9]$/i.test(event.key)?event.key.toUpperCase().charCodeAt(0):event.keyCode;
		const item=tc.settings.keyBindings.find(binding=>binding.key===key||binding.key===code);
		if(item){
			runAction(item.action,item.value);
			if(item.force===true||item.force==="true"){
				event.preventDefault();
				event.stopPropagation();
			}
		}
	}
	function initializeNow(){
		defineVideoController();
		const observers=new Map();
		const options={childList:true,subtree:true,attributeFilter:["aria-hidden","data-focus-method"]};
		function attach(media){
			if(!media.isConnected||media.ownerDocument!==document||media.srcObject||media.vsc){
				return;
			}
			if(media.nodeName==="VIDEO"||(tc.settings.audioBoolean&&media.nodeName==="AUDIO")){
				media.vsc=new tc.videoController(media,media.parentNode);
			}
		}
		function onMetadata(event){
			attach(event.target);
		}
		function observe(root){
			if(observers.has(root)){
				return;
			}
			const observer=new MutationObserver(onMutations);
			observers.set(root,observer);
			observer.observe(root,options);
			root.addEventListener("loadedmetadata",onMetadata,true);
		}
		function scan(node){
			if(!node.isConnected||node.classList?.contains("vsc-controller")){
				return;
			}
			attach(node);
			if(node.shadowRoot){
				observe(node.shadowRoot);
				scan(node.shadowRoot);
			}
			for(let child=node.firstElementChild;child;child=child.nextElementSibling){
				scan(child);
			}
		}
		function cleanup(){
			for(const [root,observer] of observers){
				if(root!==document&&(!root.host.isConnected||root.host.ownerDocument!==document)){
					observer.disconnect();
					root.removeEventListener("loadedmetadata",onMetadata,true);
					observers.delete(root);
				}
			}
			for(const media of [...tc.mediaElements]){
				const controller=media.vsc;
				if(!media.isConnected||media.ownerDocument!==document||!controller.div.isConnected||controller.parent!==media.parentNode){
					controller.remove();
					attach(media);
				}
			}
		}
		function onMutations(records){
			const added=new Set();
			let removed=false;
			for(const record of records){
				if(record.type==="attributes"){
					const target=record.target;
					if(target.nodeName==="APPLE-TV-PLUS-PLAYER"||target.getAttribute("aria-hidden")==="false"){
						added.add(target);
					}
					continue;
				}
				for(const node of record.addedNodes){
					if(node===document.documentElement){
						bindListeners();
					}
					if(node.nodeType===1){
						added.add(node);
					}
				}
				if(!removed){
					removed=Array.from(record.removedNodes).some(node=>node.nodeType===1);
				}
			}
			if(removed){
				cleanup();
			}
			for(const node of added){
				if(!added.has(node.parentNode)){
					scan(node);
				}
			}
		}
		// A host may acquire its open shadow root after insertion.
		function discoverRoots(event){
			for(const node of event.composedPath()){
				if(node.shadowRoot&&!observers.has(node.shadowRoot)&&!node.classList.contains("vsc-controller")){
					scan(node);
				}
			}
		}
		// document.open() clears listeners. Stable callbacks make rebinding safe.
		function bindListeners(){
			syncWheelListener();
			document.addEventListener("keydown",handleKeydown,true);
			document.addEventListener("pointerover",discoverRoots,true);
			document.addEventListener("focusin",discoverRoots,true);
			document.addEventListener("loadedmetadata",onMetadata,true);
		}
		bindListeners();
		observe(document);
		scan(document);
	}
	function saveSpeed(controller,speed){
		controller.speed=speed;
		controller.speedIndicator.textContent=speed.toFixed(2);
		if(tc.settings.lastSpeed!==speed){
			tc.settings.lastSpeed=speed;
			GM_setValue("lastSpeed",speed);
		}
		if(tc.settings.speeds[location.hostname]!==speed){
			// Keep speeds other tabs saved since this one loaded.
			tc.settings.speeds={...readSetting("speeds",{}),[location.hostname]:speed};
			GM_setValue("speeds",tc.settings.speeds);
		}
	}
	function setSpeed(video,speed){
		speed=roundSpeed(speed);
		if(!(speed>=0.07&&speed<=16)){
			return;
		}
		video.playbackRate=speed;
		saveSpeed(video.vsc,speed);
		const controller=video.vsc.div;
		if(controller.classList.contains("vsc-hidden")||controller.blinkTimeOut!==undefined){
			clearTimeout(controller.blinkTimeOut);
			controller.classList.remove("vsc-hidden");
			controller.blinkTimeOut=setTimeout(()=>{
				controller.classList.add("vsc-hidden");
				controller.blinkTimeOut=undefined;
			},1000);
		}
	}
	function setControllerVisibility(hidden){
		tc.settings.startHidden=hidden;
		for(const media of tc.mediaElements){
			const controller=media.vsc.div;
			clearTimeout(controller.blinkTimeOut);
			controller.blinkTimeOut=undefined;
			controller.classList.toggle("vsc-hidden",hidden);
		}
	}
	function runAction(action,value,e){
		log("runAction Begin",5);
		if(action==="display"){
			// V toggles the saved preference even during a temporary speed flash.
			const hidden=e?true:!tc.settings.startHidden;
			setControllerVisibility(hidden);
			GM_setValue("startHidden",hidden);
			return;
		}
		const targetController=e?.target.getRootNode().host;
		tc.mediaElements.forEach(function(v){
			const controller=v.vsc.div;
			// Don't change video speed if the video has a different controller
			if(e&&!(targetController===controller)){
				return;
			}
			if(!v.isConnected||v.srcObject||!v.currentSrc){
				return;
			}
			if(!v.classList.contains("vsc-cancelled")){
				if(action==="rewind"){
					log("Rewind",5);
					v.currentTime-=value;
				}else if(action==="advance"){
					log("Fast forward",5);
					v.currentTime+=value;
				}else if(action==="faster"){
					log("Increase speed",5);
					// Maximum playback speed in Chrome is set to 16:
					// https://cs.chromium.org/chromium/src/third_party/blink/renderer/core/html/media/html_media_element.cc?gsn=kMinRate&l=166
					setSpeed(v,Math.min((v.playbackRate<0.1?0.0:v.playbackRate)+value,16));
				}else if(action==="slower"){
					log("Decrease speed",5);
					// Video min rate is 0.0625:
					// https://cs.chromium.org/chromium/src/third_party/blink/renderer/core/html/media/html_media_element.cc?gsn=kMinRate&l=165
					setSpeed(v,Math.max(v.playbackRate-value,0.07));
				}else if(action==="reset"){
					log("Reset speed",5);
					resetSpeed(v,1.0);
				}else if(action==="drag"){
					handleDrag(v,e);
				}else if(action==="fast"){
					resetSpeed(v,value);
				}else if(action==="pause"){
					pause(v);

				}else if(action==="mark"){
					setMark(v);
				}else if(action==="jump"){
					jumpToMark(v);
				}
			}
		});
		log("runAction End",5);
	}
	function pause(v){
		if(v.paused){
			log("Resuming video",5);
			v.play();
		}else{
			log("Pausing video",5);
			v.pause();
		}
	}
	function resetSpeed(v,target){
		const currentSpeed=roundSpeed(v.playbackRate);
		if(currentSpeed!==target){
			v.vsc.resetSpeed=currentSpeed;
			setSpeed(v,target);
		}else{
			const fast=getKeyBindings("fast")||1.8;
			const previous=v.vsc.resetSpeed??fast;
			setSpeed(v,previous===target?(target===1?fast:1):previous);
		}
	}
	function setMark(v){
		log("Adding marker",5);
		v.vsc.mark=v.currentTime;
	}
	function jumpToMark(v){
		if(Number.isFinite(v.vsc.mark)){
			v.currentTime=v.vsc.mark;
		}
	}
	function handleDrag(video,e){
		const controller=video.vsc.div;
		const shadowController=controller.shadowRoot.querySelector("#controller");
		// Find nearest parent of same size as video parent.
		let parentElement=controller.parentElement||controller.parentNode;
		while(parentElement.parentNode&&parentElement.parentNode.offsetHeight===parentElement.offsetHeight&&parentElement.parentNode.offsetWidth===parentElement.offsetWidth){
			parentElement=parentElement.parentNode;
		}
		video.classList.add("vsc-dragging");
		shadowController.classList.add("dragging");
		const initialMouseXY=[e.clientX,e.clientY];
		const initialControllerXY=[
			parseInt(shadowController.style.left),
			parseInt(shadowController.style.top)
		];
		const startDragging=(e)=>{
			const style=shadowController.style;
			const dx=e.clientX-initialMouseXY[0];
			const dy=e.clientY-initialMouseXY[1];
			style.left=initialControllerXY[0]+dx+"px";
			style.top=initialControllerXY[1]+dy+"px";
		};
		const stopDragging=()=>{
			parentElement.removeEventListener("mousemove",startDragging);
			parentElement.removeEventListener("mouseup",stopDragging);
			parentElement.removeEventListener("mouseleave",stopDragging);
			shadowController.classList.remove("dragging");
			video.classList.remove("vsc-dragging");
		};
		parentElement.addEventListener("mouseup",stopDragging);
		parentElement.addEventListener("mouseleave",stopDragging);
		parentElement.addEventListener("mousemove",startDragging);
	}

})();
