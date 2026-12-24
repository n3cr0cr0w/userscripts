// ==UserScript==
// @name         Streaming Skips
// @namespace    https://github.com/N3Cr0Cr0W/userscripts
// @version      0.26.12.24.8
// @description  Skips intros, recaps, credits, next episode prompts, and common ads across major streaming sites.
// @author       N3Cr0Cr0W
// @downloadURL  https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/Streaming.Skips.user.js
// @updateURL    https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/Streaming.Skips.user.js
// @license      MIT
// @match        https://www.amazon.com/gp/video/*
// @match        https://www.primevideo.com/*
// @match        https://www.crunchyroll.com/*
// @match        https://static.crunchyroll.com/vilos-v2/*
// @match        https://www.disneyplus.com/*
// @match        https://*.hbomax.com/*
// @match        https://hbomax.com/*
// @match        https://www.hulu.com/*
// @match        https://www.imdb.com/tv/watch/*
// @match        https://www.hidive.com/*
// @match        https://www.max.com/*
// @match        https://www.netflix.com/*
// @match        https://www.paramountplus.com/*
// @match        https://www.peacocktv.com/*
// @grant        GM_log
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @run-at       document-idle
// ==/UserScript==

(function(){
	'use strict';
	const host=globalThis.location.hostname.toLowerCase();
	// Kept across URL changes: a clicked button can outlive one. New playback resets it.
	const clickedElements=new WeakMap();
	const playbackSessions=new WeakMap();
	const clickCooldownMs=10_000;
	let lastUrl=globalThis.location.href;
	let lastAmazonAdTime=0;
	let lastParamountAdTime=0;
	const runIntervalMs=400;
	const settingsKey='streaming-skips-settings';
	const defaultSettings={enabled:true,intro:true,recap:true,outro:true,ads:true,stop:true};
	const settings=loadSettings();
	const menuCommandIds={};
	const log=(...args)=>{if(typeof GM_log==='function')GM_log(args.join(' '));else console.log(...args);};
	// Max gives its live and sign-in buttons the same class.
	const maxSkipButton='button[class*="SkipButton-"]:not([data-testid="player-ux-go-live"]):not([data-testid="player-ux-wallclock-sign-in"])';
	const skips={
		crunchyroll:{
			intro:[
				{kind:'text',values:['SKIP INTRO','SKIP PREVIEW','skip intro','skip preview'],name:'Crunchyroll intro/preview'}
			],
			recap:[
				{kind:'text',values:['SKIP RECAP','skip recap'],name:'Crunchyroll recap'}
			],
			outro:[
				{kind:'text',values:['SKIP CREDITS','skip credits'],name:'Crunchyroll credits'},
				{kind:'css',selector:'.end-card__metadata-area-play-button',name:'Crunchyroll next episode'}
			],
			ad:[]
		},
		disney:{
			intro:[
				{kind:'shadow',host:'skip-overlay',chain:['skip-button','button'],name:'Disney intro/recap shadow skip',when:(el)=>!isOnlyFor(el,'recap')},
				{kind:'text',values:['Skip Intro'],name:'Disney intro text'}
			],
			recap:[
				{kind:'shadow',host:'skip-overlay',chain:['skip-button','button'],name:'Disney intro/recap shadow skip',when:(el)=>!isOnlyFor(el,'intro')},
				{kind:'text',values:['Skip Recap'],name:'Disney recap text'}
			],
			outro:[
				{kind:'shadow',host:'end-card-overlay',chain:['.vod-episode .end-card-overlay__content-tile'],name:'Disney next episode'},
				{kind:'shadow',host:'up-next-lite-v1',chain:['button'],name:'Disney up next shadow'},
				{kind:'css',selector:'.overlay_upnextlite_button-container',name:'Disney up next',click:(element)=>{element.firstElementChild?.click();}},
				{kind:'text',values:['Next Episode'],name:'Disney next episode text'}
			],
			ad:[
				{kind:'shadow',host:'promo-overlay',chain:['skip-button','button'],name:'Disney promo'},
				{kind:'css',selector:'.overlay_interstitials__promo_skip_button',name:'Disney ad'}
			]
		},
		max:{
			intro:[
				{kind:'css',selector:maxSkipButton,name:'Max intro/recap skip',when:(el)=>!isOnlyFor(el,'recap')},
				{kind:'text',values:['Skip Intro'],name:'Max intro text'}
			],
			recap:[
				{kind:'css',selector:maxSkipButton,name:'Max intro/recap skip',when:(el)=>!isOnlyFor(el,'intro')},
				{kind:'text',values:['Skip Recap'],name:'Max recap text'}
			],
			outro:[
				{kind:'css',selector:'button[class*="UpNextButton-"]',name:'Max up next',final:true},
				{kind:'css',selector:'button[class*="DismissButton-"]',name:'Max dismiss'},
				{kind:'css',selector:'.player-shrink-transition-enter-done',name:'Max movie credits shrink',click:(element)=>{getVideo()?.click();}}
			],
			ad:[]
		},
		netflix:{
			intro:[
				{kind:'css',selector:'[data-uia="player-skip-intro"]',name:'Netflix intro'},
				{kind:'css',selector:'button.watch-video--skip-content-button',name:'Netflix legacy intro'}
			],
			recap:[
				{kind:'css',selector:'[data-uia="player-skip-recap"]',name:'Netflix recap'},
				{kind:'css',selector:'[data-uia="player-skip-preplay"]',name:'Netflix preplay recap'}
			],
			outro:[
				{kind:'css',selector:'[data-uia="next-episode-seamless-button-draining"]',name:'Netflix next episode',final:true},
				{kind:'css',selector:'[data-uia="watch-credits-seamless-button"]',name:'Netflix watch credits'},
				{kind:'css',selector:'[data-uia="interrupt-autoplay-continue"]',name:'Netflix autoplay continue'}
			],
			ad:[]
		},
		paramount:{
			intro:[
				{kind:'css',selector:'button.skip-button:not([disabled])',name:'Paramount intro'},
				{kind:'css',selector:'button.skip-button',name:'Paramount intro fallback',when:(el)=>el.getAttribute('disabled')===null}
			],
			recap:[],
			outro:[
				{kind:'shadow',host:'endcard-web-component',chain:['.watch-button-play-circle'],name:'Paramount next episode'},
				{kind:'css',selector:'div[class*="end-card-panel-"] button.play-button',name:'Paramount next episode',final:true},
				{kind:'css',selector:'div[class*="end-card-panel-"] button#close-btn',name:'Paramount close credits'}
			],
			ad:[]
		},
		// Peacock adds its skip button on time but fades it out with the controls.
		peacock:{
			intro:[
				{kind:'css',selector:'button[data-testid="skip-button"]',name:'Peacock intro',faded:true,when:(el)=>!isOnlyFor(el,'recap')}
			],
			recap:[
				{kind:'css',selector:'button[data-testid="skip-button"]',name:'Peacock recap',faded:true,when:(el)=>isOnlyFor(el,'recap')}
			],
			outro:[
				{kind:'css',selector:'button[data-testid="binge-card"]',name:'Peacock next episode'}
			],
			ad:[]
		},
		hulu:{
			intro:[
				{kind:'css',selector:'.ControlsContainer__transition .SkipButton button',name:'Hulu intro button'},
				{kind:'css',selector:'.ControlsContainer__transition .SkipButton',name:'Hulu intro container'}
			],
			recap:[],
			outro:[
				{kind:'css',selector:'.EndCardButton',name:'Hulu next episode',when:(el)=>/^next episode\b/i.test(el.getAttribute('aria-label')||'')},
				{kind:'css',selector:'.end-card__metadata-area-play-button',name:'Hulu next episode'}
			],
			ad:[]
		},
		hidive:{
			intro:[
				{kind:'text',values:['Skip Intro'],name:'HiDive intro'}
			],
			recap:[],
			outro:[
				{kind:'text',values:['Skip Credits'],name:'HiDive credits'},
				{kind:'css',selector:'.btn-start-from.overlay-item--visible .btn-play',name:'HiDive next episode'}
			],
			ad:[]
		}
	};
	function loadSettings(){
		if(typeof GM_getValue!=='function')return {...defaultSettings};
		const saved=GM_getValue(settingsKey,null);
		if(!saved)return {...defaultSettings};
		try{return {...defaultSettings,...JSON.parse(saved)};}catch{return {...defaultSettings};}
	}
	function saveSettings(){
		if(typeof GM_setValue!=='function')return;
		GM_setValue(settingsKey,JSON.stringify(settings));
	}
	function isEnabled(key){
		return settings.enabled&&settings[key];
	}
	function toggleSetting(key,label){
		// Keep changes made in other tabs or frames since this one loaded.
		const value=!settings[key];
		Object.assign(settings,loadSettings(),{[key]:value});
		saveSettings();
		refreshMenuCommands();
		log(`${label} ${settings[key]?'enabled':'disabled'}`);
	}
	function refreshMenuCommands(){
		if(typeof GM_registerMenuCommand!=='function')return;
		const unregister=typeof GM_unregisterMenuCommand==='function';
		for(const key of Object.keys(menuCommandIds)){
			if(unregister)GM_unregisterMenuCommand(menuCommandIds[key]);
			delete menuCommandIds[key];
		}
		menuCommandIds.global=GM_registerMenuCommand(`Global skips: ${settings.enabled?'on':'off'}`,()=>toggleSetting('enabled','Global skips'));
		menuCommandIds.intro=GM_registerMenuCommand(`Intro skips: ${settings.intro?'on':'off'}`,()=>toggleSetting('intro','Intro skips'));
		menuCommandIds.recap=GM_registerMenuCommand(`Recap skips: ${settings.recap?'on':'off'}`,()=>toggleSetting('recap','Recap skips'));
		menuCommandIds.outro=GM_registerMenuCommand(`Outro skips: ${settings.outro?'on':'off'}`,()=>toggleSetting('outro','Outro skips'));
		menuCommandIds.ads=GM_registerMenuCommand(`Ad skips: ${settings.ads?'on':'off'}`,()=>toggleSetting('ads','Ad skips'));
		menuCommandIds.stop=GM_registerMenuCommand(`Stop before a different show: ${settings.stop?'on':'off'}`,()=>toggleSetting('stop','Stop before a different show'));
	}
	function normalizeText(value){return (value||'').replace(/\s+/g,' ').trim().toLowerCase();}
	function isVisible(element,faded=false){
		if(!element||!(element instanceof Element))return false;
		if(typeof element.checkVisibility==='function'){
			try{return element.checkVisibility({opacityProperty:!faded,visibilityProperty:true,contentVisibilityAuto:true});}catch{return element.checkVisibility();}
		}
		const rect=element.getBoundingClientRect();
		return rect.width>0&&rect.height>0;
	}
	// Some sites use one button for intros and recaps. Unlabeled buttons count as both.
	function isOnlyFor(element,category){
		const label=normalizeText([element.getAttribute('aria-label'),element.getAttribute('title'),element.textContent].join(' '));
		const found=label.match(/\b(intro|recap)\b/g)||[];
		return found.length>0&&found.every(name=>name===category);
	}
	function skipAction(element,label){
		// Shared buttons can change purpose without being replaced. Ignore countdowns.
		for(const value of [element.getAttribute('data-uia'),element.getAttribute('aria-label'),element.getAttribute('title'),element.textContent,label]){
			const action=normalizeText(value).match(/\b(intro|recap|preplay|preview|credits|next|outro|ad)\b/);
			if(action)return action[0];
		}
		return 'skip';
	}
	function clickOnce(element,label,clickHandler=null,faded=false){
		if(!element||!isVisible(element,faded))return false;
		if(element.disabled||element.getAttribute('aria-disabled')==='true')return false;
		const now=Date.now();
		const last=clickedElements.get(element);
		const video=getVideo();
		const src=video?.currentSrc||video?.src;
		if(video&&!playbackSessions.has(video))playbackSessions.set(video,{});
		const session=playbackSessions.get(video);
		const action=skipAction(element,label);
		// No source means the player is closing, not that new playback started.
		const samePlayback=!src||(last?.session===session&&last?.src===src);
		if(last&&last.action===action&&samePlayback&&now-last.time<clickCooldownMs)return false;
		clickedElements.set(element,{time:now,action,session,src});
		try{
			if(typeof clickHandler==='function')clickHandler(element);
			else element.click();
		}catch{
			clickedElements.delete(element);
			return false;
		}
		if(label)log(label);
		return true;
	}
	function isPlaybackControl(element,normalizedText){
		const text=normalizedText||'';
		const aria=normalizeText(element?.getAttribute?.('aria-label')||'');
		const title=normalizeText(element?.getAttribute?.('title')||'');
		const combined=`${text} ${aria} ${title}`.trim();
		if(!combined)return false;
		if(combined.includes('skip intro')||combined.includes('skip recap')||combined.includes('skip preview')||combined.includes('skip credits'))return false;
		return /\b(play|pause|resume|replay|unmute|mute|fullscreen|miniplayer)\b/.test(combined);
	}
	function textMatchesTarget(text,target){
		if(!text||!target)return false;
		if(text===target)return true;
		if(text.startsWith(`${target} `))return true;
		if(text.endsWith(` ${target}`))return true;
		return false;
	}
	function clickByText(texts,root=document,label=''){
		const normalizedTargets=texts.map(normalizeText);
		const elements=root.querySelectorAll('button, [role="button"], a');
		for(const element of elements){
			const text=normalizeText((element.textContent||'')+' '+(element.getAttribute('aria-label')||'')+' '+(element.getAttribute('title')||''));
			if(!text)continue;
			if(text.length>80)continue;
			if(isPlaybackControl(element,text))continue;
			if(normalizedTargets.some(target=>textMatchesTarget(text,target))){
				if(clickOnce(element,label||texts[0]))return true;
			}
		}
		return false;
	}
	function resolveShadowElement(rule){
		let current=document.querySelector(rule.host);
		if(!current)return null;
		for(let i=0;i<rule.chain.length;i++){
			const part=rule.chain[i];
			if(i===rule.chain.length-1)return current.shadowRoot?.querySelector(part)||null;
			current=current.shadowRoot?.querySelector(part);
			if(!current)return null;
		}
		return null;
	}
	function executeRule(rule){
		if(!rule)return false;
		if(rule.kind==='text')return clickByText(rule.values||[],document,rule.name);
		if(rule.kind==='shadow'){
			const element=resolveShadowElement(rule);
			if(typeof rule.when==='function'&&element&&!rule.when(element))return false;
			return clickOnce(element,rule.name,rule.click||null);
		}
		if(rule.kind==='css'){
			const element=Array.from(document.querySelectorAll(rule.selector)).find(el=>isVisible(el,rule.faded)&&(!rule.when||rule.when(el)));
			// While a final rule's button is showing, later rules must not undo its click.
			return clickOnce(element,rule.name,rule.click||null,rule.faded)||!!(rule.final&&element);
		}
		return false;
	}
	function applySkipRules(service,category){
		const rules=skips?.[service]?.[category]||[];
		for(const rule of rules){
			if(executeRule(rule))return true;
		}
		return false;
	}
	function getLastNumber(text){
		const numbers=normalizeText(text||'').match(/\d+/g);
		return numbers?Number(numbers[numbers.length-1]):null;
	}
	function getVideo(){
		return document.querySelector('video');
	}
	function parseAdTime(adTimeText){
		// "Ad 1 of 2 - 0:30" holds other numbers, so prefer the last m:ss value.
		const numbers=(adTimeText||'').match(/\d+(?::\d+)*/g);
		if(!numbers)return 0;
		const time=numbers.filter(number=>number.includes(':')).pop()||numbers.pop();
		return time.split(':').reduce((total,part)=>total*60+Number(part),0);
	}
	const advancedAmazonVideos=new WeakSet();
	function skipAmazonOpening(){
		const intro=isEnabled('intro');
		const recap=isEnabled('recap');
		if(!intro&&!recap)return false;
		// Prime can render the skip overlay outside the active video's container.
		for(const button of document.querySelectorAll('[class*="skipelement"], button, [role="button"]')){
			if(button.disabled||button.getAttribute('aria-disabled')==='true')continue;
			const labels=[button.getAttribute('aria-label'),button.getAttribute('title'),button.textContent].map(normalizeText);
			const dedicated=button.matches('[class*="skipelement"]');
			if(!dedicated&&!labels.some(label=>label.startsWith('skip ')))continue;
			if(button.closest('[class*="nextupcard"]')||labels.some(label=>/\b(next|credits|preview|trailer|ads?)\b/.test(label)))continue;
			const action=labels.find(label=>/^skip (intro|recap)\b/.test(label));
			if(action){
				const category=action.startsWith('skip intro')?'intro':'recap';
				if(isEnabled(category)&&clickOnce(button,'Amazon '+category))return true;
			}else if(dedicated&&intro&&recap&&labels.every(label=>!label||label==='skip')){
				if(clickOnce(button,'Amazon intro/recap'))return true;
			}
		}
		return false;
	}
	function handleAmazon(){
		if(!settings.enabled)return;
		if(skipAmazonOpening())return;
		const video=Array.from(document.querySelectorAll('#dv-web-player video, .dv-player-fullscreen video, .webPlayerSDKPlayerContainer video')).find(v=>!v.paused&&!v.ended&&isVisible(v));
		const player=video?.closest('#dv-web-player')||video?.closest('.dv-player-fullscreen, .webPlayerSDKPlayerContainer');
		if(!player)return;
		const {currentTime,duration}=video;
		// A reused video can still have the previous episode's end card at startup.
		const nearEnd=Number.isFinite(duration)&&duration>0&&currentTime>=duration*0.85&&currentTime<=duration;
		if(!nearEnd)advancedAmazonVideos.delete(video);
		const timer=player.querySelector('.atvwebplayersdk-ad-timer-remaining-time');
		const inAd=isVisible(timer);
		const card=player.querySelector('[class*="nextupcard-wrapper"]');
		if(!inAd&&nearEnd&&isVisible(card)){
			if(!isEnabled('outro')||video.seeking||advancedAmazonVideos.has(video))return;
			const episode=card.querySelector('[class*="nextupcard-episode"]');
			const next=card.querySelector('[class*="nextupcard-button"]');
			if(!episode?.textContent.trim()||!next||next.disabled||next.getAttribute('aria-disabled')==='true')return;
			if(clickOnce(next,'Amazon next episode'))advancedAmazonVideos.add(video);
			return;
		}
		if(!isEnabled('ads'))return;
		for(const button of player.querySelectorAll('button, [role="button"], .fu4rd6c.f1cw2swo')){
			if(button.disabled||button.closest('[class*="nextupcard"]'))continue;
			const label=normalizeText(button.textContent)||normalizeText(button.getAttribute('aria-label'));
			if(label==='skip'&&(inAd||button.matches('.fu4rd6c.f1cw2swo'))&&clickOnce(button,'Amazon ad'))return;
		}
		if(!inAd||currentTime<=0||video.seeking)return;
		const adTime=parseAdTime(timer.textContent);
		if(adTime>1&&lastAmazonAdTime!==adTime){
			lastAmazonAdTime=adTime;
			video.currentTime+=Math.min(adTime-1,90);
			log('Amazon ad skipped',String(adTime));
			setTimeout(()=>{lastAmazonAdTime=0;},1500);
		}
	}
	function handleCrunchyroll(){
		if(isEnabled('intro'))applySkipRules('crunchyroll','intro');
		if(isEnabled('recap'))applySkipRules('crunchyroll','recap');
		if(isEnabled('outro'))applySkipRules('crunchyroll','outro');
	}
	function handleDisney(){
		if(isEnabled('intro'))applySkipRules('disney','intro');
		if(isEnabled('recap'))applySkipRules('disney','recap');
		if(isEnabled('outro'))applySkipRules('disney','outro');
		if(isEnabled('ads'))applySkipRules('disney','ad');
	}
	function handleMax(){
		const episodeText=document.querySelector('[data-testid="player-ux-season-episode"]')?.textContent||'';
		const episodeNumber=getLastNumber(episodeText);
		if(episodeNumber!==1){
			if(isEnabled('intro')||isEnabled('recap')){
				if(isEnabled('intro'))applySkipRules('max','intro');
				if(isEnabled('recap'))applySkipRules('max','recap');
			}
		}
		if(isEnabled('outro'))applySkipRules('max','outro');
	}
	function handleNetflix(){
		const titleText=document.querySelector('[data-uia="video-title"]')?.textContent||'';
		const episodeNumber=getLastNumber(titleText);
		if(episodeNumber!==1){
			if(isEnabled('intro'))applySkipRules('netflix','intro');
		}
		if(isEnabled('recap'))applySkipRules('netflix','recap');
		if(isEnabled('outro'))applySkipRules('netflix','outro');
	}
	function handleParamount(){
		if(isEnabled('intro'))applySkipRules('paramount','intro');
		if(isEnabled('outro'))applySkipRules('paramount','outro');
		if(isEnabled('ads')){
			const video=getVideo();
			if(!video||video.paused||video.seeking)return;
			const adText=document.querySelector('div.ad-info-manager-circular-loader-copy')?.textContent||'0';
			const adTime=parseAdTime(adText);
			if(adTime>0&&lastParamountAdTime!==adTime){
				lastParamountAdTime=adTime;
				video.currentTime+=adTime;
				log('Paramount ad skipped',String(adTime));
				setTimeout(()=>{lastParamountAdTime=0;},2500);
			}
		}
	}
	function handlePeacock(){
		if(isEnabled('intro'))applySkipRules('peacock','intro');
		if(isEnabled('recap'))applySkipRules('peacock','recap');
		if(isEnabled('outro'))applySkipRules('peacock','outro');
	}
	function handleHulu(){
		if(isEnabled('intro'))applySkipRules('hulu','intro');
		if(isEnabled('outro'))applySkipRules('hulu','outro');
	}
	function handleHiDive(){
		if(isEnabled('intro'))applySkipRules('hidive','intro');
		if(isEnabled('outro'))applySkipRules('hidive','outro');
	}
	// Next episodes are fine, but do not let a site start a different show.
	const visible=(selector,root=document)=>Array.from(root.querySelectorAll(selector)).find(el=>isVisible(el));
	// Amazon gives no warning, so notice the new title and stop the other show as it starts.
	let lastAmazonShow='';
	let lastUserInput=0;
	function amazonShowChanged(){
		const show=normalizeText(document.querySelector('.atvwebplayersdk-title-text')?.textContent).replace(/\W*\bseason \d+.*$/,'');
		if(!show||show===lastAmazonShow||!Array.from(document.querySelectorAll('video')).some(video=>video.currentSrc&&!video.paused))return false;
		const changed=!!lastAmazonShow&&Date.now()-lastUserInput>10_000;
		lastAmazonShow=show;
		return changed;
	}
	const differentShow={
		'disneyplus.com':()=>visible('[data-testid="pbx-harness-squeezed-restore"]'),
		// Max only shows the other title while the credits are small, so remember it until the end.
		'hbomax.com':()=>{
			if(location.pathname.startsWith('/video/')&&visible('[data-testid="play_button"]'))otherShowUrl=location.href;
			const video=getVideo();
			return otherShowUrl===location.href&&!!video&&video.duration-video.currentTime<=4;
		},
		'peacocktv.com':()=>visible('[class*="countdownButton"]')&&visible('[class*="dismissButton"]'),
		// Paramount has nothing to dismiss and its countdown ignores a pause.
		'paramountplus.com':()=>{
			const card=document.querySelector('endcard-web-component')?.shadowRoot;
			return !!card?.querySelector('.watch-button')&&!card.querySelector('.watch-button-play-circle');
		},
		// Hulu counts down to the other show from the start of the credits.
		'hulu.com':()=>{
			const [now,next]=['.OnNowMetadata','.UpNextMetadata'].map(part=>normalizeText(document.querySelector(part+' .PlayerMetadata__titleText')?.textContent));
			// The video has no usable duration, but the timeline does.
			const end=Number(document.querySelector('.Timeline__slider')?.getAttribute('aria-valuemax'));
			const video=document.querySelector('#content-video-player');
			return !!now&&!!next&&now!==next&&(!!document.querySelector('.UpNextMetadata--inEndCard')||(end>0&&!!video&&end-video.currentTime<=4));
		},
		'amazon.com':amazonShowChanged,
		'primevideo.com':amazonShowChanged
	};
	let otherShowUrl='';
	let heldUrl='';
	function stopBeforeDifferentShow(){
		if(!isEnabled('stop'))return;
		const site=Object.keys(differentShow).find(name=>host.endsWith(name));
		const found=site&&differentShow[site]();
		if(!found)return;
		if(found!==true)clickOnce(found,'Dismissed a different show');
		// Pause once, so pressing play still works.
		if(heldUrl===location.href)return;
		heldUrl=location.href;
		// Only Hulu's own pause button also stops its countdown.
		const pauseButton=site==='hulu.com'&&document.querySelector('.PauseButton');
		if(pauseButton)pauseButton.click();
		else for(const video of document.querySelectorAll('video'))if(!video.paused)video.pause();
		log('Stopped before a different show');
	}
	for(const type of ['pointerdown','keydown'])document.addEventListener(type,event=>{if(event.isTrusted)lastUserInput=Date.now();},true);
	globalThis.navigation?.addEventListener('navigate',event=>{
		if(heldUrl===location.href&&host.endsWith('paramountplus.com')&&event.cancelable&&Date.now()-lastUserInput>2000)event.preventDefault();
	});
	function runHandlers(){
		stopBeforeDifferentShow();
		if(host.includes('amazon.')||host.includes('primevideo.')||host.includes('imdb.com')){
			handleAmazon();
		}
		if(host.includes('crunchyroll.com'))handleCrunchyroll();
		if(host.includes('disneyplus.com'))handleDisney();
		if(host.includes('max.com')||host.includes('hbomax.com')||host.includes('hbo.com'))handleMax();
		if(host.includes('netflix.com'))handleNetflix();
		if(host.includes('paramountplus.com'))handleParamount();
		if(host.includes('peacocktv.com'))handlePeacock();
		if(host.includes('hulu.com'))handleHulu();
		if(host.includes('hidive.com'))handleHiDive();
	}
	function onUrlMaybeChanged(source){
		const currentUrl=globalThis.location.href;
		if(currentUrl===lastUrl)return;
		lastUrl=currentUrl;
		log(`URL changed (${source})`,currentUrl);
		runHandlers();
	}
	function installUrlWatchers(){
		try{
			const originalPushState=history.pushState;
			if(typeof originalPushState==='function'){
				history.pushState=function(...args){
					const result=originalPushState.apply(this,args);
					onUrlMaybeChanged('pushState');
					return result;
				};
			}
			const originalReplaceState=history.replaceState;
			if(typeof originalReplaceState==='function'){
				history.replaceState=function(...args){
					const result=originalReplaceState.apply(this,args);
					onUrlMaybeChanged('replaceState');
					return result;
				};
			}
		}catch{
			void 0;
		}
		globalThis.addEventListener('popstate',()=>onUrlMaybeChanged('popstate'));
		globalThis.addEventListener('hashchange',()=>onUrlMaybeChanged('hashchange'));
	}
	// A player can reload the same video element and URL for another episode.
	document.addEventListener('loadedmetadata',event=>{
		if(event.target.nodeName==='VIDEO')playbackSessions.set(event.target,{});
	},true);
	// Players change the page constantly. Run at most once per 100 ms, without
	// restarting the timer, or steady changes would keep putting it off.
	let handlerTimer=null;
	const observer=new MutationObserver(()=>{
		handlerTimer??=setTimeout(()=>{handlerTimer=null;runHandlers();},100);
	});
	if(document.documentElement)observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true});
	installUrlWatchers();
	refreshMenuCommands();
	runHandlers();
	setInterval(()=>{onUrlMaybeChanged('poll');runHandlers();},runIntervalMs);
})();
