// ==UserScript==
// @name		YouTube Watch Later Button
// @namespace		https://github.com/N3Cr0Cr0W/userscripts
// @description		Adds a one-click Watch Later toggle to the top right of YouTube video thumbnails. With "YouTube: Hide Watched Videos" by EvHaus installed, also adds a button to dim or hide saved videos
// @downloadURL		https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/YT.watch.later.user.js
// @updateURL		https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/YT.watch.later.user.js
// @author		N3Cr0Cr0W
// @license		MIT
// @match		https://www.youtube.com/*
// @version		0.26.12.24.2
// @run-at		document-idle
// @grant		GM_getValue
// @grant		GM_setValue
// @grant		unsafeWindow
// @noframes
// ==/UserScript==

(function(){
	'use strict';
	if(!unsafeWindow.ytcfg?.get('LOGGED_IN'))return;
	const BUTTON_CLASS='wl-toggle';
	const DIMMED_CLASS='wl-dimmed';
	const HIDDEN_CLASS='wl-hidden';
	const SECTIONS={'/':'home','/watch':'watch','/results':'search','/playlist':'playlist','/feed/subscriptions':'subscriptions','/feed/history':'history'};
	const CARDS='ytd-rich-item-renderer,ytd-video-renderer,ytd-grid-video-renderer,ytd-compact-video-renderer,ytd-playlist-video-renderer';
	const saved=new Set();
	const pending=new Set();
	// Saved by a click on this page. These are not hidden until the next page, so a misclick can be undone.
	const justSaved=new Set();
	let edits=0;
	let loads=0;

	const style=document.createElement('style');
	style.textContent=`
		.${BUTTON_CLASS}{position:absolute;top:6px;right:6px;z-index:1000;width:30px;height:30px;padding:0;border:0;border-radius:4px;background:rgba(0,0,0,.75);color:#fff;font:bold 18px/30px Arial,sans-serif;text-align:center;cursor:pointer;opacity:0;}
		.${BUTTON_CLASS}::before{content:"+";}
		:is(ytd-thumbnail,yt-thumbnail-view-model):hover>.${BUTTON_CLASS},.${BUTTON_CLASS}:focus-visible,.${BUTTON_CLASS}.saved,.${BUTTON_CLASS}.failed{opacity:1;}
		.${BUTTON_CLASS}.saved{background:#0a8a2a;}
		.${BUTTON_CLASS}.saved::before{content:"\\2713";}
		.${BUTTON_CLASS}.failed{background:#b00020;}
		.${BUTTON_CLASS}.failed::before{content:"!";}
		.${DIMMED_CLASS}{opacity:.3;}
		.${HIDDEN_CLASS}{display:none!important;}
		.YT-HWV-BUTTONS:has(+.wl-control){padding-right:45px;}
		.wl-control{flex:none;margin:0 21px 0 -61px;}
		.wl-control:not(.hiding) .slash{display:none;}
		.wl-control:disabled{opacity:.2;cursor:not-allowed;}
	`;
	document.head.append(style);

	const isWatchLater=()=>location.pathname==='/playlist'&&new URLSearchParams(location.search).get('list')==='WL';

	// Each kind of page remembers its own setting.
	function getSection(){
		if(/^\/(@|(channel|c|user)\/)/.test(location.pathname))return 'channel';
		return SECTIONS[location.pathname]||'other';
	}
	const getState=()=>isWatchLater()?'normal':GM_getValue(`state_${getSection()}`,'normal');

	function getVideoId(thumbnail){
		const href=(thumbnail.closest('a')||thumbnail.querySelector('a'))?.href;
		if(!href)return null;
		const url=new URL(href,location.href);
		// Mixes and whole playlists link to a list without a position in it.
		if(url.pathname!=='/watch'||(url.searchParams.has('list')&&!url.searchParams.has('index')))return null;
		return url.searchParams.get('v');
	}

	// YouTube's own page code sends the request, so no login details are handled here.
	async function editWatchLater(videoId,add){
		const app=document.querySelector('ytd-app');
		const action=add?{action:'ACTION_ADD_VIDEO',addedVideoId:videoId}:{action:'ACTION_REMOVE_VIDEO_BY_VIDEO_ID',removedVideoId:videoId};
		const detail={
			actionName:'yt-service-request',
			args:[app,{
				commandMetadata:{webCommandMetadata:{sendPost:true,apiUrl:'/youtubei/v1/browse/edit_playlist'}},
				playlistEditEndpoint:{playlistId:'WL',actions:[action]}
			}],
			optionalAction:false,
			returnValue:[]
		};
		app.dispatchEvent(new CustomEvent('yt-action',{detail,bubbles:true,composed:true}));
		const response=await detail.returnValue[0]?.ajaxPromise;
		const status=(response?.data??response)?.status;
		if(status!=='STATUS_SUCCEEDED')throw new Error(`Watch Later returned ${status}`);
	}

	async function toggle(event){
		// The button sits inside the video link.
		event.preventDefault();
		event.stopImmediatePropagation();
		const button=event.currentTarget;
		// YouTube reuses thumbnails for other videos, so read the ID now.
		const videoId=getVideoId(button.parentElement);
		if(!videoId||pending.has(videoId))return;
		pending.add(videoId);
		const add=!saved.has(videoId);
		try{
			await editWatchLater(videoId,add);
			edits++;
			if(add){
				saved.add(videoId);
				justSaved.add(videoId);
			}else{
				saved.delete(videoId);
			}
		}catch(error){
			console.error('Watch Later failed:',error);
			button.classList.add('failed');
			setTimeout(()=>button.classList.remove('failed'),2000);
		}finally{
			pending.delete(videoId);
			update();
		}
	}

	const control=document.createElement('button');
	control.type='button';
	// The second class is the other script's button style.
	control.className='wl-control YT-HWV-BUTTON';
	const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
	for(const [name,value] of Object.entries({width:24,height:24,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':2}))icon.setAttribute(name,value);
	for(const [className,line] of [['clock','M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3.5 2'],['slash','M3 3l18 18']]){
		const path=document.createElementNS('http://www.w3.org/2000/svg','path');
		path.setAttribute('class',className);
		path.setAttribute('d',line);
		icon.append(path);
	}
	control.append(icon);
	control.addEventListener('click',()=>{
		const section=getSection();
		// Sorting a playlist drags its rows, which fails for hidden ones, so those are only dimmed.
		const states=section==='playlist'?['normal','dimmed']:['normal','dimmed','hidden'];
		GM_setValue(`state_${section}`,states[(states.indexOf(getState())+1)%states.length]);
		justSaved.clear();
		update();
	});

	// Optional: the hide button needs "YouTube: Hide Watched Videos" by EvHaus (https://github.com/EvHaus/youtube-hide-watched).
	// That script rebuilds its button group on every page change.
	// Sitting beside the group instead of in it avoids an endless loop between the scripts.
	function updateControl(state){
		const group=document.querySelector('.YT-HWV-BUTTONS');
		if(group&&group.nextElementSibling!==control)group.after(control);
		control.classList.toggle('hiding',state==='hidden');
		control.classList.toggle('YT-HWV-BUTTON-DISABLED',state!=='normal');
		control.disabled=isWatchLater();
		control.title=control.disabled?'Not available on the Watch Later page':`Toggle Watch Later Videos : currently "${state}" for section "${getSection()}"`;
	}

	function update(){
		let state=getState();
		updateControl(state);
		// Without the button there would be no way to show the videos again.
		if(!control.isConnected)state='normal';
		// Everything on the Watch Later page is already saved, so it needs no buttons.
		const skip=isWatchLater();
		for(const thumbnail of document.querySelectorAll('ytd-thumbnail,yt-thumbnail-view-model')){
			let button=thumbnail.querySelector(`:scope>.${BUTTON_CLASS}`);
			const videoId=skip?null:getVideoId(thumbnail);
			const card=thumbnail.closest(CARDS)||thumbnail.closest('yt-lockup-view-model');
			card?.classList.toggle(DIMMED_CLASS,state==='dimmed'&&saved.has(videoId));
			card?.classList.toggle(HIDDEN_CLASS,state==='hidden'&&saved.has(videoId)&&!justSaved.has(videoId));
			if(!videoId){
				button?.remove();
				continue;
			}
			if(!button){
				button=document.createElement('button');
				button.type='button';
				button.className=BUTTON_CLASS;
				button.addEventListener('click',toggle,true);
				thumbnail.append(button);
			}
			const isSaved=saved.has(videoId);
			button.classList.toggle('saved',isSaved);
			button.title=isSaved?'Remove from Watch Later':'Add to Watch Later';
			button.setAttribute('aria-label',button.title);
		}
	}

	// Tick videos that are already saved. The page lists the first 100.
	async function loadSaved(){
		const startEdits=edits;
		const load=++loads;
		try{
			const response=await fetch('/playlist?list=WL');
			if(!response.ok)throw new Error(`HTTP ${response.status}`);
			const page=await response.text();
			// A click or another load started since then is newer than this list.
			if(edits!==startEdits||pending.size||load!==loads)return;
			saved.clear();
			for(const match of page.matchAll(/"playlistVideoRenderer":\{"videoId":"([\w-]{11})"/g))saved.add(match[1]);
			update();
		}catch(error){
			console.error('Could not read Watch Later:',error);
		}
	}

	let timer=null;
	new MutationObserver(()=>{
		timer??=setTimeout(()=>{timer=null;update();},300);
	}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['href']});
	// Moving between pages does not reload the script, so pick up changes made elsewhere.
	document.addEventListener('yt-navigate-finish',()=>{
		justSaved.clear();
		update();
		loadSaved();
	});
	// Changes made in another tab or on another device.
	window.addEventListener('focus',loadSaved);
	// Switching feeds on the home page is not a page change.
	document.addEventListener('click',event=>{
		if(event.target.closest?.('yt-chip-cloud-chip-renderer'))loadSaved();
	},true);
	// YouTube's own save buttons all send this request. Wait a moment so the list includes the change.
	new PerformanceObserver(list=>{
		if(list.getEntries().some(entry=>entry.name.includes('/browse/edit_playlist')))setTimeout(loadSaved,1000);
	}).observe({type:'resource'});
	update();
	loadSaved();
})();
