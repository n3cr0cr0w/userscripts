// ==UserScript==
// @name         YouTube Playlist Sorter and Cleaner
// @namespace    https://github.com/N3Cr0Cr0W/userscripts
// @version      0.26.12.24.2
// @description  Sorts and cleans YouTube playlists with a modern UI and precise video removal
// @downloadURL  https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/YT.playlist.sorter.cleaner.user.js
// @updateURL    https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/YT.playlist.sorter.cleaner.user.js
// @license      MIT
// @author       N3Cr0Cr0W
// @match        https://www.youtube.com/*
// @match        https://*.youtube.com/playlist*
// @noframes
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(function(){
	'use strict';

	const SCRIPT_PREFIX='YTPSC';

	// --- CSS STYLES ---
	GM_addStyle(`
		.playlist-actions-container {
			background-color: #282828;
			border: 1px solid #383838;
			border-radius: 12px;
			padding: 16px;
			margin-top: 16px;
			box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
			color: #fff;
		}
		.playlist-actions-container h3 {
			margin-top: 0;
			font-size: 18px;
			font-weight: 500;
			border-bottom: 1px solid #383838;
			padding-bottom: 10px;
			margin-bottom: 15px;
		}
		.action-row {
			display: flex;
			align-items: center;
			margin-bottom: 10px;
		}
		.action-row label {
			margin-right: 10px;
			font-weight: 500;
		}
		.playlist-actions-container button,
		.playlist-actions-container select,
		.playlist-actions-container input {
			background-color: #383838;
			color: #fff;
			border: 1px solid #585858;
			border-radius: 8px;
			padding: 8px 12px;
			font-size: 14px;
			cursor: pointer;
			transition: background-color 0.2s ease;
		}
		.playlist-actions-container button:hover {
			background-color: #484848;
		}
		.playlist-actions-container button:active {
			background-color: #585858;
		}
		.playlist-actions-container select {
			flex-grow: 1;
		}
	`);

	// --- UTILITY FUNCTIONS ---
	const getListId=()=>location.pathname==='/playlist'?new URLSearchParams(location.search).get('list'):null;
	let busy=false;
	let actionListId=null;
	const getPlaylistItems=()=>{
		// A running action must never carry on in another playlist or page.
		const listId=getListId();
		if(!listId||(busy&&listId!==actionListId))return [];
		// YouTube keeps earlier pages hidden, so only look in the visible one.
		const page=Array.from(document.querySelectorAll('ytd-browse')).find(el=>el.getClientRects().length)||document;
		const legacy=page.querySelectorAll('ytd-playlist-video-renderer');
		if(legacy.length)return Array.from(legacy);
		return Array.from(page.querySelectorAll('yt-lockup-view-model'));
	};
	const getVideoTitle=(element)=>{
		const titleEl=element.querySelector('#video-title, .ytLockupMetadataViewModelTitle, h3 a');
		return titleEl?.textContent.trim()||'';
	};
	const getVideoURL=(element)=>element.querySelector('a#thumbnail, a.ytLockupViewModelContentImage, a.ytLockupMetadataViewModelTitle')?.href;
	const getVideoId=(element)=>{
		try{
			const url=new URL(getVideoURL(element));
			return url.searchParams.get('v')||url.pathname.match(/^\/shorts\/([^/]+)/)?.[1]||null;
		}catch{
			return null;
		}
	};
	const getDelay=()=>{
		const delay=parseInt(document.getElementById(`${SCRIPT_PREFIX}-delay`).value,10);
		return delay>=0?delay:500;
	};
	const isValidPercentage=(value)=>Number(value)>=1&&Number(value)<=100;
	const getChannelName=(element)=>{
		const channelEl=element.querySelector('.ytd-channel-name a, yt-content-metadata-view-model a, .ytContentMetadataViewModelMetadataRow a');
		return channelEl?.textContent.trim()||'';
	};
	const getDuration=(element)=>{
		// Badges can also hold text such as "4K", so take the first one with a time.
		for(const badge of element.querySelectorAll('span.ytd-thumbnail-overlay-time-status-renderer, badge-shape .ytBadgeShapeText, .ytBadgeShapeText')){
			const time=badge.textContent.match(/\b\d+(?::\d{2}){1,2}\b/)?.[0];
			if(time)return time.split(':').reduce((total,part)=>total*60+Number(part),0);
		}
		return 0;
	};
	const getProgressPercent=(element)=>{
		const legacyProgress=element.querySelector('ytd-thumbnail-overlay-resume-playback-renderer');
		const legacyPercent=legacyProgress?.data?.percentDurationWatched;
		if(typeof legacyPercent==='number')return legacyPercent;

		const widthFromStyle=(el)=>{
			const widthStr=el?.style?.width;
			if(!widthStr?.includes('%'))return null;
			const match=widthStr.match(/(\d+(?:\.\d+)?)\s*%/);
			return match?Number.parseFloat(match[1]):null;
		};

		const progressEl=element.querySelector(
			'yt-thumbnail-overlay-progress-bar-view-model, ytd-thumbnail-overlay-progress-bar-renderer, .ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment, [class*="ThumbnailOverlayResumePlaybackProgress"], [class*="ResumePlaybackProgress"], [role="progressbar"]'
		);
		if(!progressEl)return 0;

		let percent=widthFromStyle(progressEl);
		if(percent===null){
			for(const child of progressEl.querySelectorAll('*')){
				percent=widthFromStyle(child);
				if(percent!==null)break;
			}
		}
		if(percent===null){
			const filled=element.querySelector('[class*="ThumbnailOverlayResumePlaybackProgress"], [class*="ResumePlaybackProgress"]');
			percent=widthFromStyle(filled);
		}
		return percent??0;
	};
	const getMenuButton=(item)=>{
		return item.querySelector('button[aria-label="More actions"]')
			||item.querySelector('button[aria-label="Action menu"]')
			||item.querySelector('ytd-menu-renderer yt-icon-button#button')
			||item.querySelector('yt-icon-button.dropdown-trigger')
			||item.querySelector('yt-icon-button#button')
			||item.querySelector('#menu button')
			||item.querySelector('button-view-model button');
	};
	const getRemoveMenuItem=()=>{
		const candidates=[
			...document.querySelectorAll('ytd-menu-service-item-renderer'),
			...document.querySelectorAll('yt-list-item-view-model [role="menuitem"]'),
			...document.querySelectorAll('[role="menuitem"]'),
		];
		// Closed menus stay in the page, so only consider visible items.
		return candidates.find((el)=>el.getClientRects().length&&/remove from (?!queue)/i.test(el.textContent||''))||null;
	};

	const fireMouseEvent=(type,elem,centerX,centerY)=>{
		const event=new MouseEvent(type,{
			view:unsafeWindow,
			bubbles:true,
			cancelable:true,
			clientX:centerX,
			clientY:centerY
		});
		elem.dispatchEvent(event);
	};

	const simulateDrag=(elemDrag,elemDrop)=>{
		let pos=elemDrag.getBoundingClientRect();
		let center1X=Math.floor((pos.left+pos.right) / 2);
		let center1Y=Math.floor((pos.top+pos.bottom) / 2);
		pos=elemDrop.getBoundingClientRect();
		let center2X=Math.floor((pos.left+pos.right) / 2);
		let center2Y=Math.floor((pos.top+pos.bottom) / 2);

		fireMouseEvent('mousemove',elemDrag,center1X,center1Y);
		fireMouseEvent('mouseenter',elemDrag,center1X,center1Y);
		fireMouseEvent('mouseover',elemDrag,center1X,center1Y);
		fireMouseEvent('mousedown',elemDrag,center1X,center1Y);

		fireMouseEvent('dragstart',elemDrag,center1X,center1Y);
		fireMouseEvent('drag',elemDrag,center1X,center1Y);
		fireMouseEvent('mousemove',elemDrag,center1X,center1Y);
		fireMouseEvent('drag',elemDrag,center2X,center2Y);
		fireMouseEvent('mousemove',elemDrop,center2X,center2Y);

		fireMouseEvent('mouseenter',elemDrop,center2X,center2Y);
		fireMouseEvent('dragenter',elemDrop,center2X,center2Y);
		fireMouseEvent('mouseover',elemDrop,center2X,center2Y);
		fireMouseEvent('dragover',elemDrop,center2X,center2Y);

		fireMouseEvent('drop',elemDrop,center2X,center2Y);
		fireMouseEvent('dragend',elemDrag,center2X,center2Y);
		fireMouseEvent('mouseup',elemDrag,center2X,center2Y);
	};

	// --- CORE LOGIC ---
	async function scrollToBottom(){
		const scrollElement=document.documentElement;
		let lastHeight=-1;
		let unchanged=0;
		// Slow connections can take longer than one check to load more videos.
		while(unchanged<3&&getListId()===actionListId){
			scrollElement.scrollTop=scrollElement.scrollHeight;
			await new Promise(resolve=>setTimeout(resolve,500));
			unchanged=scrollElement.scrollHeight===lastHeight?unchanged+1:0;
			lastHeight=scrollElement.scrollHeight;
		}
	}

	async function performAction(actionFn){
		if(busy)return;
		busy=true;
		actionListId=getListId();
		const buttons=['sort','remove-watched','remove-duplicates'].map(name=>document.getElementById(`${SCRIPT_PREFIX}-${name}-btn`));
		buttons.forEach(button=>{button.disabled=true;});
		try{
			await scrollToBottom();
			await actionFn();
		}finally{
			busy=false;
			buttons.forEach(button=>{button.disabled=false;});
		}
	}

	async function sortPlaylist(sortOrder){
		const stopBtn=document.getElementById(`${SCRIPT_PREFIX}-stop-sort-btn`);
		let stopSort=false;
		let failure='';
		let lastOrder='';
		let unchanged=0;

		stopBtn.style.display='inline-block';
		const originalStopOnclick=stopBtn.onclick;
		stopBtn.onclick=()=>{stopSort=true;};

		const delay=getDelay();

		try{
			let isSorted=false;
			while(!isSorted&&!stopSort){
				let playlistItems=getPlaylistItems();
				if(playlistItems.length===0){
					failure='no videos found';
					break;
				}

				const getSortableValue=(item)=>{
					switch(sortOrder){
						case 'title-asc':case 'title-desc':return getVideoTitle(item).toLowerCase();
						case 'channel-asc':case 'channel-desc':return getChannelName(item).toLowerCase();
						case 'duration-asc':case 'duration-desc':return getDuration(item);
						default:return 0;
					}
				};

				let videos=playlistItems.map((item)=>({
					id:getVideoURL(item),
					value:getSortableValue(item),
				}));

				if(videos.some(v=>!v.id)){
					failure='a video has no link';
					break;
				}
				const order=videos.map(v=>v.id).join('\n');
				unchanged=order===lastOrder?unchanged+1:0;
				lastOrder=order;
				if(unchanged>=3){
					failure='dragging did not change the order';
					break;
				}

				const sortedVideos=[...videos];
				if(sortOrder.endsWith('-asc')){
					sortedVideos.sort((a,b)=>typeof a.value==='string'?a.value.localeCompare(b.value):a.value-b.value);
				}else{
					sortedVideos.sort((a,b)=>typeof a.value==='string'?b.value.localeCompare(a.value):b.value-a.value);
				}

				if(videos.every((v,i)=>v.id===sortedVideos[i].id)){
					isSorted=true;
					continue;
				}

				let dragged=false;
				for(let i=0;i<sortedVideos.length;i++){
					const currentItemId=getVideoURL(playlistItems[i]);
					const targetItemId=sortedVideos[i].id;

					if(currentItemId!==targetItemId){
						// Rows before i are already placed, and may hold another copy of this video.
						const itemToMoveElement=playlistItems.find((p,j)=>j>i&&getVideoURL(p)===targetItemId);
						const dropTargetElement=playlistItems[i];

						if(!itemToMoveElement||!dropTargetElement){
							failure='could not find elements for drag/drop';
							break;
						}

						let dragHandle=itemToMoveElement.querySelector('yt-icon#reorder');
						if(!dragHandle){
							dragHandle=itemToMoveElement.querySelector('#grab-handle');
						}

						if(!dragHandle){
							console.error('Could not find drag handle for item. Tried yt-icon#reorder and #grab-handle.',itemToMoveElement);
							continue;
						}

						simulateDrag(dragHandle,dropTargetElement);
						dragged=true;
						await new Promise(r=>setTimeout(r,delay));
						break;
					}
				}

				if(!dragged){
					failure=failure||'no drag handles; set the playlist order to Manual';
					break;
				}
			}
		}catch(e){
			failure='unexpected error';
			console.error("Error during sort:",e);
		}finally{
			stopBtn.style.display='none';
			stopBtn.onclick=originalStopOnclick;
			if(stopSort){
				console.log('Sort stopped by user.');
			}else if(failure){
				console.error(`Sort failed: ${failure}.`);
			}else{
				console.log('Sort finished.');
				GM_setValue(`${SCRIPT_PREFIX}_lastSort`,sortOrder);
			}
		}
	}

	async function removeVideo(item,videoId,delay){
		// YouTube can reuse a row for another video, so recheck before each click.
		const isSameVideo=()=>getPlaylistItems().includes(item)&&getVideoId(item)===videoId;
		item.scrollIntoView({block:'center',inline:'nearest'});
		await new Promise(resolve=>setTimeout(resolve,Math.min(delay,250)));

		const menuButton=getMenuButton(item);
		if(!menuButton||!isSameVideo())return false;
		menuButton.click();
		await new Promise(resolve=>setTimeout(resolve,delay));

		const removeItem=getRemoveMenuItem();
		if(removeItem&&isSameVideo()){
			removeItem.click();
			await new Promise(resolve=>setTimeout(resolve,delay));
			return true;
		}
		document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
		return false;
	}

	// Removes copies of a video, last one first, until only `keep` are left.
	async function removeCopies(videoId,keep,delay){
		const getCopies=()=>getPlaylistItems().filter(item=>getVideoId(item)===videoId);
		let copies=getCopies();
		while(copies.length>keep){
			if(!await removeVideo(copies[copies.length-1],videoId,delay))return;
			// Wait for the row to go, so the same removal is never repeated.
			let remaining=getCopies();
			for(let i=0;i<20&&remaining.length>=copies.length;i++){
				await new Promise(resolve=>setTimeout(resolve,250));
				remaining=getCopies();
			}
			if(remaining.length>=copies.length)return;
			copies=remaining;
		}
	}

	async function removeWatchedVideos(){
		const watchedPercentage=document.getElementById(`${SCRIPT_PREFIX}-watched-percentage`).value;
		if(!isValidPercentage(watchedPercentage)){
			window.alert('Nothing was removed. Enter a Watched % between 1 and 100.');
			return;
		}
		const watched=getPlaylistItems().filter(item=>getProgressPercent(item)>=Number(watchedPercentage));
		// Rows without a readable video ID are left alone.
		const videoIds=new Set(watched.map(getVideoId).filter(Boolean));
		const delay=getDelay();
		for(const videoId of videoIds){
			await removeCopies(videoId,0,delay);
		}
	}

	async function removeDuplicateVideos(){
		// Different videos can share a title, so compare video IDs.
		const videoIds=new Set(getPlaylistItems().map(getVideoId).filter(Boolean));
		const delay=getDelay();
		for(const videoId of videoIds){
			await removeCopies(videoId,1,delay);
		}
	}

	// --- UI AND INITIALIZATION ---
	function init(){
		const existing=document.querySelector('.playlist-actions-container');
		if(existing&&getListId()&&existing.getClientRects().length)return;
		// Left over from an earlier page.
		existing?.remove();
		if(!getListId())return;
		// YouTube also keeps hidden headers from other pages, so only use a visible one.
		const findVisible=(selector)=>Array.from(document.querySelectorAll(selector)).find(el=>el.getClientRects().length);
		const targetContainer=
			findVisible(".thumbnail-and-metadata-wrapper")||
			findVisible(".yt-page-header-view-model__page-header-content")||
			findVisible(".ytPageHeaderViewModelContent")||
			findVisible("ytd-playlist-sidebar-primary-info-renderer")||
			findVisible("yt-page-header-view-model");
		if(!targetContainer||!document.querySelector('ytd-playlist-video-list-renderer, yt-lockup-view-model, ytd-playlist-video-renderer'))return;

		const controlsContainer=document.createElement("div");
		controlsContainer.className="playlist-actions-container";

		const lastSort=GM_getValue(`${SCRIPT_PREFIX}_lastSort`,"title-asc");
		const lastDelay=GM_getValue(`${SCRIPT_PREFIX}_delay`,500);
		const watchedPercentage=GM_getValue(
			`${SCRIPT_PREFIX}_watchedPercentage`,
			75
		);

		// Title
		const title=document.createElement("h3");
		title.textContent="Playlist Sorter & Cleaner";
		controlsContainer.appendChild(title);

		// --- Sort row ---
		const sortRow=document.createElement("div");
		sortRow.className="action-row";

		const sortLabel=document.createElement("label");
		sortLabel.setAttribute("for",`${SCRIPT_PREFIX}-sort-order`);
		sortLabel.textContent="Sort by:";
		sortRow.appendChild(sortLabel);

		const sortSelect=document.createElement("select");
		sortSelect.id=`${SCRIPT_PREFIX}-sort-order`;
		[
			["title-asc","Title (A-Z)"],
			["title-desc","Title (Z-A)"],
			["channel-asc","Channel (A-Z)"],
			["channel-desc","Channel (Z-A)"],
			["duration-asc","Duration (Shortest)"],
			["duration-desc","Duration (Longest)"],
		].forEach(([val,text])=>{
			const opt=document.createElement("option");
			opt.value=val;
			opt.textContent=text;
			sortSelect.appendChild(opt);
		});
		sortRow.appendChild(sortSelect);

		const sortBtn=document.createElement("button");
		sortBtn.id=`${SCRIPT_PREFIX}-sort-btn`;
		sortBtn.textContent="Sort";
		sortRow.appendChild(sortBtn);

		const stopBtn=document.createElement("button");
		stopBtn.id=`${SCRIPT_PREFIX}-stop-sort-btn`;
		stopBtn.style.display="none";
		stopBtn.style.marginLeft="8px";
		stopBtn.textContent="Stop";
		sortRow.appendChild(stopBtn);

		controlsContainer.appendChild(sortRow);

		// --- Remove row ---
		const removeRow=document.createElement("div");
		removeRow.className="action-row";

		const removeWatchedBtn=document.createElement("button");
		removeWatchedBtn.id=`${SCRIPT_PREFIX}-remove-watched-btn`;
		removeWatchedBtn.textContent="Remove Watched";
		removeRow.appendChild(removeWatchedBtn);

		const removeDupBtn=document.createElement("button");
		removeDupBtn.id=`${SCRIPT_PREFIX}-remove-duplicates-btn`;
		removeDupBtn.textContent="Remove Duplicates";
		removeRow.appendChild(removeDupBtn);

		controlsContainer.appendChild(removeRow);

		// --- Settings row ---
		const settingsRow=document.createElement("div");
		settingsRow.className="action-row";

		const delayLabel=document.createElement("label");
		delayLabel.setAttribute("for",`${SCRIPT_PREFIX}-delay`);
		delayLabel.textContent="Delay (ms):";
		settingsRow.appendChild(delayLabel);

		const delayInput=document.createElement("input");
		delayInput.type="number";
		delayInput.id=`${SCRIPT_PREFIX}-delay`;
		delayInput.value=lastDelay;
		delayInput.style.width="80px";
		settingsRow.appendChild(delayInput);

		const watchedLabel=document.createElement("label");
		watchedLabel.setAttribute("for",`${SCRIPT_PREFIX}-watched-percentage`);
		watchedLabel.textContent="Watched %:";
		settingsRow.appendChild(watchedLabel);

		const watchedInput=document.createElement("input");
		watchedInput.type="number";
		watchedInput.id=`${SCRIPT_PREFIX}-watched-percentage`;
		watchedInput.value=watchedPercentage;
		watchedInput.style.width="60px";
		watchedInput.min="1";
		watchedInput.max="100";
		settingsRow.appendChild(watchedInput);

		controlsContainer.appendChild(settingsRow);

		// --- Attach to page ---
		targetContainer.appendChild(controlsContainer);

		// Restore last sort
		sortSelect.value=lastSort;

		// Event listeners
		sortBtn.addEventListener("click",()=>performAction(()=>sortPlaylist(sortSelect.value)));
		removeWatchedBtn.addEventListener("click",()=>performAction(removeWatchedVideos));
		removeDupBtn.addEventListener("click",()=>performAction(removeDuplicateVideos));
		delayInput.addEventListener("change",()=>{
			GM_setValue(`${SCRIPT_PREFIX}_delay`,getDelay());
		});
		watchedInput.addEventListener("change",(e)=>{
			if(isValidPercentage(e.target.value)){
				GM_setValue(`${SCRIPT_PREFIX}_watchedPercentage`,e.target.value);
			}
		});
	}

	// --- RUN ---
	// YouTube changes pages without reloading, so follow it and only watch playlist pages.
	let timer=null;
	const observer=new MutationObserver(()=>{
		timer??=setTimeout(()=>{timer=null;init();},300);
	});
	function start(){
		observer.disconnect();
		init();
		if(getListId())observer.observe(document.body,{childList:true,subtree:true});
	}
	document.addEventListener('yt-navigate-finish',start);
	start();
})();
