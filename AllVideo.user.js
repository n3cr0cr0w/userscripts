// ==UserScript==
// @name		 Video Speed Controls
// @namespace	 https://github.com/N3Cr0Cr0W/userscripts
// @version		 0.26.12.19.1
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

// @run-at		document-idle
// ==/UserScript==

(function(){
	function readSetting(key,fallback){
		let value=GM_getValue(key,fallback);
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
	let documentAndShadowRootObserverOptions={attributeFilter:["aria-hidden","data-focus-method"],childList:true,subtree:true};
	let regStrip=/^[\r\t\f\v ]+|[\r\t\f\v ]+$/gm;
	let regEndsWithFlags=/\/(?!.*(.).*\1)[gimsuy]*$/;
	// Round to 2 decimals so float drift (e.g. 1.2000000000000002) never reaches storage
	function roundSpeed(speed){
		return Math.round(Number(speed)*100)/100;
	}
	let tc={
		settings:{
			lastSpeed:roundSpeed(GM_getValue('lastSpeed',1.0))||1.0,// default 1x
			enabled:GM_getValue('enabled',true),// default enabled
			speeds:readSetting("speeds",{}),
			rememberSpeed:GM_getValue("rememberSpeed",true),
			forceLastSavedSpeed:GM_getValue("forceLastSavedSpeed",true),
			audioBoolean:GM_getValue('audioBoolean',false),// default: false
			startHidden:GM_getValue("startHidden",true),
			controllerOpacity:GM_getValue('controllerOpacity',0.3),// default: 0.3
			keyBindings:readSetting("keyBindings",[]),
			blacklist:`www.instagram.com\ntwitter.com\nvine.co\nimgur.com\nteams.microsoft.com`,
			defaultLogLevel:GM_getValue('defaultLogLevel',5),
			logLevel:GM_getValue("logLevel",5)
		},
		// Holds a reference to all of the AUDIO/VIDEO DOM elements we've attached to
		mediaElements:[]
	};
	function log(message,level){
		let verbosity=tc.settings.logLevel;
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
	initializeWhenReady(document);
	function getKeyBindings(action,what="value"){
		try{
			return tc.settings.keyBindings.find((item)=>item.action===action)[what];
		}catch{
			return false;
		}
	}

	function defineVideoController(){
		// Data structures
		// ---------------
		// videoController (JS object) instances:
		//   video = AUDIO/VIDEO DOM element
		//   parent = A/V DOM element's parentElement OR
		//            (A/V elements discovered from the Mutation Observer)
		//            A/V element's parentNode OR the node whose children changed.
		//   div = Controller's DOM element (which happens to be a DIV)
		//   speedIndicator = DOM element in the Controller of the speed indicator
		// added to AUDIO / VIDEO DOM elements
		//    vsc = reference to the videoController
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
			let idx=tc.mediaElements.indexOf(this.video);
			if(idx!==-1){
				tc.mediaElements.splice(idx,1);
			}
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
			var wrapper=document.createElement("div");
			wrapper.classList.add("vsc-controller");
			wrapper.style.height='unset';
			wrapper.style.width='unset';
			if(!this.video.currentSrc){
				wrapper.classList.add("vsc-nosource");
			}
			if(tc.settings.startHidden){
				wrapper.classList.add("vsc-hidden");
			}
			var shadow=wrapper.attachShadow({mode:"open"});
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
			this.speedIndicator=shadow.querySelector("span");
			var fragment=document.createDocumentFragment();
			fragment.appendChild(wrapper);
			switch(true){
				case location.hostname==="www.amazon.com"&&!this.video.classList.contains("vjs-tech"):
				case location.hostname==="www.reddit.com":
				case /hbogo\./.test(location.hostname):
					// insert before parent to bypass overlay
					this.parent.parentElement.insertBefore(fragment,this.parent);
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
					this.parent.parentNode.insertBefore(fragment,this.parent.parentNode.firstChild);
					break;
				default:
					// Note: when triggered via a MutationRecord, it's possible that the
					// target is not the immediate parent. This appends the controller as
					// the first element of the target, which may not be the parent.
					this.parent.insertBefore(fragment,this.parent.firstChild);
			}
			return wrapper;
		};
	}
	function escapeStringRegExp(str){
		let matchOperatorsRe=/[|\\{}()[\]^$+*?.]/g;
		return str.replace(matchOperatorsRe,"\\$&");
	}
	function isBlacklisted(){
		let blacklisted=false;
		tc.settings.blacklist.split("\n").forEach((match)=>{
			match=match.replace(regStrip,"");
			if(match.length===0){
				return;
			}
			var regex;
			if(match.startsWith("/")){
				try{
					var parts=match.split("/");
					var flags;
					if(regEndsWithFlags.test(match)){
						flags=parts.pop();
						regex=parts.slice(1).join("/");
					}else{
						flags="";
						regex=match;
					}
					var regexp=new RegExp(regex,flags);
				}catch{
					return;
				}
			}else{
				regexp=new RegExp(escapeStringRegExp(match));
			}
			if(regexp.test(location.href)){
				blacklisted=true;
				return;
			}
		});
		return blacklisted;
	}
	function setupListener(){
		window.addEventListener("wheel",(event)=>{
			if(event.ctrlKey||event.metaKey||event.shiftKey===event.altKey||!event.deltaY||!tc.mediaElements.some(v=>v.isConnected&&!v.srcObject&&v.currentSrc)){
				return;
			}
			event.preventDefault();
			if(event.shiftKey){
				runAction(event.deltaY>0?"rewind":"advance",1);
			}else{
				runAction(event.deltaY>0?"slower":"faster",0.1);
			}
		},{passive:false});
	}
	function initializeWhenReady(document){
		log("Begin initializeWhenReady",5);
		if(isBlacklisted()){
			return;
		}
		if(!document){
			return;
		}
		if(document.readyState==="loading"){
			document.addEventListener("DOMContentLoaded",()=>initializeNow(document),{once:true});
		}else{
			initializeNow(document);
		}
	}
	function inIframe(){
		try{
			return window.self!==window.top;
		}catch{
			return true;
		}
	}
	function getShadow(parent){
		let result=[];
		function getChild(parent){
			if(parent.firstElementChild){
				var child=parent.firstElementChild;
				do{
					result.push(child);
					getChild(child);
					if(child.shadowRoot){
						result.push(getShadow(child.shadowRoot));
					}
					child=child.nextElementSibling;
				}while(child);
			}
		}
		getChild(parent);
		return result.flat(Number.POSITIVE_INFINITY);
	}
	// Garbage collection to remove controllers from detached video elements
	// This fixes memory leaks on SPA sites like Netflix where video elements might be replaced without page reload
	function runGarbageCollection(){
		// iterate backwards to safely remove items from the array while iterating
		for(let i=tc.mediaElements.length-1;i>=0;i--){
			let video=tc.mediaElements[i];
			// if the video is no longer in the DOM, remove the controller
			if(!video.isConnected){
				log("Garbage Collector found detached video element, removing",5);
				if(video.vsc){
					video.vsc.remove();
				}else{
					// Should have been removed by .remove(), but just in case
					tc.mediaElements.splice(i,1);
				}
			}
		}
	}
	function initializeNow(document){
		log("Begin initializeNow",5);

		if(!tc.settings.enabled){
			return;
		}
		// enforce init-once due to redundant callers
		if(!document.body||document.body.classList.contains("vsc-initialized")){
			return;
		}
		setupListener();
		tc.garbagecollectionInterval=setInterval(runGarbageCollection,2500);
		document.body.classList.add("vsc-initialized");
		log("initializeNow: vsc-initialized added to document body",5);
		if(document===window.document){
			defineVideoController();
		}
		var docs=Array(document);
		try{
			if(inIframe()){
				docs.push(window.top.document);
			}
		}catch{
			void 0;
		}
		docs.forEach(function(doc){
			doc.addEventListener("keydown",function(event){
				var keyCode=event.keyCode;
				log("Processing keydown event: "+keyCode,6);
				// Ignore if following modifier is active.
				if(!event.getModifierState||event.getModifierState("Alt")||event.getModifierState("Control")||event.getModifierState("Fn")||event.getModifierState("Meta")||event.getModifierState("Hyper")||event.getModifierState("OS")){
					log("Keydown event ignored due to active modifier: "+keyCode,5);
					return;
				}
				// Ignore keydown event if typing in an input box
				if(event.isComposing||event.composedPath().some(node=>node.isContentEditable||["INPUT","TEXTAREA","SELECT"].includes(node.nodeName)||node.getAttribute?.("role")==="textbox")){
					return false;
				}
				// Ignore keydown event if typing in a page without vsc
				if(!tc.mediaElements.length){
					return false;
				}
				var item=tc.settings.keyBindings.find((item)=>item.key===keyCode);
				if(item){
					runAction(item.action,item.value);
					if(item.force==="true"){
						// disable websites key bindings
						event.preventDefault();
						event.stopPropagation();
					}
				}
				return false;
			},true);
		});
		function checkForVideoAndShadowRoot(node,parent,added){
			// Only proceed with supposed removal if node is missing from DOM
			if(added!==node.isConnected){
				return;
			}
			if(node.nodeName==="VIDEO"||(node.nodeName==="AUDIO"&&tc.settings.audioBoolean)){
				if(added&&!node.srcObject){
					node.vsc=new tc.videoController(node,parent);
				}else{
					if(node.vsc){
						node.vsc.remove();
					}
				}
			}else{
				var children=[];
				if(node.shadowRoot){
					if(added){
						documentAndShadowRootObserver.observe(node.shadowRoot,documentAndShadowRootObserverOptions);
					}
					children=Array.from(node.shadowRoot.children);
				}
				if(node.children){
					children=[...children,...node.children];
				}
				for(const child of children){
					checkForVideoAndShadowRoot(child,child.parentNode||parent,added);
				}
			}
		}
		var documentAndShadowRootObserver=new MutationObserver(function(mutations){

			mutations.forEach(function(mutation){
				switch(mutation.type){
					case "childList":
						mutation.addedNodes.forEach(function(node){
							if(typeof node==="function"){
								return;
							}
							if(node===document.documentElement){
								// This happens on sites that use document.write, e.g. watch.sling.com
								// When the document gets replaced, we lose all event handlers, so we need to reinitialize
								log("Document was replaced, reinitializing",5);
								initializeWhenReady(document);
								return;
							}
							checkForVideoAndShadowRoot(node,node.parentNode||mutation.target,true);
						});
						mutation.removedNodes.forEach(function(node){
							if(typeof node==="function"){
								return;
							}
							checkForVideoAndShadowRoot(node,node.parentNode||mutation.target,false);
						});
						break;
					case "attributes":
						if((mutation.target.attributes["aria-hidden"]&&mutation.target.attributes["aria-hidden"].value==="false")||mutation.target.nodeName==='APPLE-TV-PLUS-PLAYER'){
							var flattenedNodes=getShadow(document.body);
							var nodes=flattenedNodes.filter((x)=>x.tagName==="VIDEO");
							for(let node of nodes){
								// only add vsc the first time for the apple-tv case (the attribute change is triggered every time you click the vsc)
								if(node.vsc&&mutation.target.nodeName==='APPLE-TV-PLUS-PLAYER'){
									continue;
								}
								if(node.vsc){
									node.vsc.remove();
								}
								checkForVideoAndShadowRoot(node,node.parentNode||mutation.target,true);
							}
						}
						break;
				}
			});

		});
		documentAndShadowRootObserver.observe(document,documentAndShadowRootObserverOptions);
		checkForVideoAndShadowRoot(document.documentElement,document,true);
		document.addEventListener("loadedmetadata",event=>{
			const media=event.composedPath()[0];
			if(media.isConnected){
				checkForVideoAndShadowRoot(media,media.parentNode,true);
			}
		},true);
		log("End initializeNow",5);
	}
	function saveSpeed(controller,speed){
		controller.speed=speed;
		controller.speedIndicator.textContent=speed.toFixed(2);
		if(tc.settings.lastSpeed!==speed){
			tc.settings.lastSpeed=speed;
			GM_setValue("lastSpeed",speed);
		}
		if(tc.settings.speeds[location.hostname]!==speed){
			tc.settings.speeds[location.hostname]=speed;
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
	function runAction(action,value,e){
		log("runAction Begin",5);
		var mediaTags=tc.mediaElements;
		// Get the controller that was used if called from a button press event e
		if(e){
			var targetController=e.target.getRootNode().host;
		}
		mediaTags.forEach(function(v){
			var controller=v.vsc.div;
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
				}else if(action==="display"){
					log("Showing controller",5);
					clearTimeout(controller.blinkTimeOut);
					controller.blinkTimeOut=undefined;
					controller.classList.toggle("vsc-hidden");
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
			const previous=v.vsc.resetSpeed??getKeyBindings("fast")??1.8;
			setSpeed(v,previous===target?(target===1?getKeyBindings("fast"):1):previous);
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
		var parentElement=controller.parentElement;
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
			let style=shadowController.style;
			let dx=e.clientX-initialMouseXY[0];
			let dy=e.clientY-initialMouseXY[1];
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
