// ==UserScript==
// @name		YouTube Watch Later Button
// @namespace		https://github.com/N3Cr0Cr0W/userscripts
// @description		Adds a one-click Watch Later toggle to the top right of YouTube video thumbnails
// @downloadURL		https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/YT.watch.later.user.js
// @updateURL		https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/YT.watch.later.user.js
// @author		N3Cr0Cr0W
// @license		MIT
// @match		https://www.youtube.com/*
// @version		0.26.12.24.0
// @run-at		document-idle
// @grant		none
// @noframes
// ==/UserScript==

(function(){
	'use strict';
	if(!window.ytcfg?.get('LOGGED_IN'))return;
	const BUTTON_CLASS='wl-toggle';
	const saved=new Set();
	const pending=new Set();
	let edits=0;

	const style=document.createElement('style');
	style.textContent=`
		.${BUTTON_CLASS}{position:absolute;top:6px;right:6px;z-index:1000;width:30px;height:30px;padding:0;border:0;border-radius:4px;background:rgba(0,0,0,.75);color:#fff;font:bold 18px/30px Arial,sans-serif;text-align:center;cursor:pointer;opacity:0;}
		.${BUTTON_CLASS}::before{content:"+";}
		:is(ytd-thumbnail,yt-thumbnail-view-model):hover>.${BUTTON_CLASS},.${BUTTON_CLASS}:focus-visible,.${BUTTON_CLASS}.saved,.${BUTTON_CLASS}.failed{opacity:1;}
		.${BUTTON_CLASS}.saved{background:#0a8a2a;}
		.${BUTTON_CLASS}.saved::before{content:"\\2713";}
		.${BUTTON_CLASS}.failed{background:#b00020;}
		.${BUTTON_CLASS}.failed::before{content:"!";}
	`;
	document.head.append(style);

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
			if(add)saved.add(videoId);
			else saved.delete(videoId);
		}catch(error){
			console.error('Watch Later failed:',error);
			button.classList.add('failed');
			setTimeout(()=>button.classList.remove('failed'),2000);
		}finally{
			pending.delete(videoId);
			update();
		}
	}

	function update(){
		// Everything on the Watch Later page is already saved, so it needs no buttons.
		const isWatchLater=location.pathname==='/playlist'&&new URLSearchParams(location.search).get('list')==='WL';
		for(const thumbnail of document.querySelectorAll('ytd-thumbnail,yt-thumbnail-view-model')){
			let button=thumbnail.querySelector(`:scope>.${BUTTON_CLASS}`);
			const videoId=isWatchLater?null:getVideoId(thumbnail);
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
		try{
			const response=await fetch('/playlist?list=WL');
			if(!response.ok)throw new Error(`HTTP ${response.status}`);
			const page=await response.text();
			// A click made while this was loading is newer than the list.
			if(edits!==startEdits||pending.size)return;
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
		update();
		loadSaved();
	});
	update();
	loadSaved();
})();
