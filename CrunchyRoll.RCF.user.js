// ==UserScript==
// @name         Crunchyroll Release Calendar Filter
// @namespace    https://github.com/N3Cr0Cr0W/userscripts
// @version      0.26.12.24.2
// @description  Adds a dub language filter to the Crunchyroll release calendar, watchlist and browse pages
// @author       N3Cr0Cr0W
// @downloadURL  https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/CrunchyRoll.RCF.user.js
// @updateURL    https://raw.githubusercontent.com/N3Cr0Cr0W/userscripts/master/CrunchyRoll.RCF.user.js
// @license      MIT
// @match        https://www.crunchyroll.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addStyle
// @grant        unsafeWindow
// @noframes
// @run-at       document-start
// ==/UserScript==

(function(){
	'use strict';
	function sanitizeForClassName(input){
		if(!input)return "";
		return input
			.toLowerCase()
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g,"")
			.replace(/\s+/g,"-")
			.replace(/[()]/g,"")
			.replace(/[^-a-z0-9]/g,"");
	}
	function escapeRegExp(input){
		return input.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
	}
	function getDisplayLanguageLabel(lang){
		const displayLabels={
			'Arabic':'العربية (arME)',
			'Bahasa Indonesia':'Bahasa Indonesia (idID)',
			'Castilian':'Castilian (esES)',
			'Catalan':'Catalan',
			'Deutsch':'Deutsch (deDE)',
			'English':'English (enUS)',
			'English-IN':'English-IN (enIN)',
			'Español (América Latina)':'Español (América Latina) (esLA)',
			'European-Portuguese':'Português (Portugal) (ptPT)',
			'French':'Français (frFR)',
			'Français':'Français (frFR)',
			'German':'Deutsch (deDE)',
			'Hindi':'हिन्दी (hiIN)',
			'Italian':'Italiano (itIT)',
			'Japanese':'日本語 (jaJP)',
			'Korean':'한국어 (koKR)',
			'Mandarin':'中文 (普通话) (zhCN)',
			'Polish':'Polski (plPL)',
			'Portuguese':'Português (ptPT)',
			'Português (Brasil)':'Português (Brasil) (ptBR)',
			'Russian':'Русский (ruRU)',
			'Spanish':'Español (esES)',
			'Tagalog':'Tagalog (tlPH)',
			'Tamil':'தமிழ் (taIN)',
			'Telugu':'తెలుగు (teIN)',
			'Thai':'ไทย (thTH)',
			'Chinese (Traditional)':'中文(台灣) (zhTW)',
		};
		// Saved languages are lowercase.
		const key=Object.keys(displayLabels).find(name=>name.toLowerCase()===lang.toLowerCase());
		return displayLabels[key]||lang;
	}
	GM_addStyle(`
		#cr-rs-filter-menu{display:flex;align-items:center;justify-content:space-around;padding:10px;background-color:#23252b;border-radius:4px;margin-bottom:15px;gap:15px;flex-wrap:wrap;}
		.cr-rs-class{color:#f4f4f4;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;}
		.cr-rs-filter-group{display:flex;align-items:center;gap:8px;position:relative;}
		.cr-rs-filter-group label{cursor:pointer;margin-right:5px;}
		.cr-rs-filter-group .group-label{font-weight:bold;margin-right:5px;}
		.cr-rs-vertical-divider{border-left:1px solid #444;height:24px;}
		.cr-rs-hide{display:none !important;}
		.cr-rs-progress-on-closed{width:100%;height:3px;position:absolute;bottom:0;left:0;-webkit-appearance:none;appearance:none;border:none;background-color:transparent;}
		.cr-rs-progress-on-closed::-webkit-progress-bar{background-color:transparent;}
		.cr-rs-progress-on-closed::-webkit-progress-value{background-color:#f47521;}
		.cr-rs-progress-on-closed::-moz-progress-bar{background-color:#f47521;}
		.cr-rs-reset-button{background-color:#f47521;color:white;border:none;border-radius:3px;padding:4px 8px;font-size:0.9em;cursor:pointer;margin-left:10px;}
		.cr-rs-reset-button:hover{background-color:#d8641c;}
		.cr-rs-hidden-count{padding:2px 6px;background-color:#f47521;color:white;border-radius:3px;font-size:0.9em;margin-left:5px;}
		#cr-rs-others-label{text-decoration:underline;cursor:pointer;}
		#cr-rs-others-panel{display:none;position:absolute;top:100%;left:0;background-color:#2d2f37;border:1px solid #444;border-radius:4px;padding:10px;z-index:100;columns:2;}
		#cr-rs-others-panel.visible{display:block;}
		#cr-rs-others-panel label{display:block;margin-bottom:5px;}
	`);
	const CRRS_CLASS='cr-rs-class';
	const CRRS_FILTER_MENU_DIV_ID='cr-rs-filter-menu';
	const CRRS_FILTER_MENU_PICK_DUBS_DIV_ID='cr-rs-filter-menu-pick-dubs';
	const CRRS_FILTER_MENU_DUBS_RADIO_GROUP_NAME='dubbed-switch';
	const CRRS_FILTER_MENU_QUEUE_RADIO_GROUP_NAME='in-queue-switch';
	const CRRS_FILTER_MENU_PERMIERE_RADIO_GROUP_NAME='premiere-switch';
	const CRRS_FILTER_MENU_LOCK_BTN_ID='cr-rs-filter-menu-lock-filters';
	const CRRS_CARD_COUNT_ID='cr-rs-card-count';
	const CRRS_HIDDEN_COUNT_CLASS_NAME='cr-rs-filter-hidden-count';
	const ALL_DUB_LANGUAGES=['Chinese (Traditional)','中文 (普通话)','हिंदी','Arabic','Bahasa Indonesia','Castilian','Catalan','Deutsch','English','English-IN','Español (América Latina)','European-Portuguese','French','Français','German','Hindi','Italian','Japanese','Korean','Mandarin','Polish','Portuguese','Português (Brasil)','Russian','Spanish','Tagalog','Tamil','Telugu','Thai'];
	const DUB_LANGUAGE_NAMES=new Set(ALL_DUB_LANGUAGES.map(language=>language.toLowerCase()));
	const DEFAULT_DUB_LANGUAGES=['English','Spanish','French','German'];
	const URL_LANG_CODE_MAP={
		ARME:'Arabic',
		ARSA:'Arabic',
		CAES:'Catalan',
		DEDE:'German',
		ENGB:'English',
		ENIN:'English-IN',
		ENUS:'English',
		ES419:'Español (América Latina)',
		ESLA:'Español (América Latina)',
		ESES:'Spanish',
		FRFR:'French',
		HIIN:'Hindi',
		IDID:'Bahasa Indonesia',
		ITIT:'Italian',
		JAJP:'Japanese',
		KOKR:'Korean',
		PLPL:'Polish',
		PTBR:'Português (Brasil)',
		PTPT:'European-Portuguese',
		RURU:'Russian',
		TAIN:'Tamil',
		TEIN:'Telugu',
		THTH:'Thai',
		TLPH:'Tagalog',
		ZHCN:'中文 (普通话)',
		ZHTW:'Chinese (Traditional)'
	};
	const URL_LANG_CODES=Object.keys(URL_LANG_CODE_MAP).sort((a,b)=>b.length-a.length);
	const AUDIO_LANG_SHORT_CODE_MAP={
		AR:'Arabic',DE:'German',EN:'English',ES:'Spanish',FR:'French',HI:'Hindi',ID:'Bahasa Indonesia',
		IT:'Italian',JA:'Japanese',KO:'Korean',PL:'Polish',PT:'Portuguese',RU:'Russian',TA:'Tamil',
		TE:'Telugu',TH:'Thai',TL:'Tagalog',ZH:'Mandarin'
	};
	class Pref{
		static instance;
		#crrsFilter;
		static getInstance(){
			if(!this.instance)this.instance=new Pref();
			return this.instance;
		}
		set crrsFilter(filter){this.#crrsFilter=filter;}
		get crrsFilter(){return this.#crrsFilter;}
	}
	const preference=Pref.getInstance();
	class Content{
		static #regexp=/^(.*) ?\(([^()]+?(?:\([^()]*\))?) ?(?:(Dub|Audio))?\)$/;
		static #regexp_for_english_dub_special_case=/^(.*) ?\((?:Dub)\)$/;
		static #regexp_for_cr_anime_awards=/^(?!.*Japanese)(.*) \(([^()]+?(?:\([^()]*\))?) ?(?:(Audio))?\)$/;
		static #regexp_for_cr_anime_awards_english_dub=/^(The \d{4} Crunchyroll Anime Awards)$/;
		static #id_prefix="cr-rs-content-";
		static #watch_url_regex=/\/watch\/([^/]+)\//;
		constructor(content){
			this.element=content;
			this.#parseContent(content);
		}
		#parseContent(content){
			const isNewCalendar=content.matches('[data-t="release-calendar-card"]');
			const releaseArticle=content.querySelector("article.js-release");
			if(!isNewCalendar&&!releaseArticle)return;
			const watchLink=isNewCalendar
				?content.querySelector('[data-t="watch-page-link"]')
				:content.querySelector('a.available-episode-link, a.js-episode-link-available, a.episode-info, a.js-episode-info');
			const watchId=(watchLink?.href||"").match(Content.#watch_url_regex)?.[1]||"";
			const oldData=releaseArticle?.dataset||{};
			const slug=oldData.slug||watchId||`release-${Math.random().toString(36).slice(2)}`;
			const episodeNum=oldData.episodeNum||content.querySelector('[data-t="episodes"]')?.textContent.trim()||"release";
			this.isPremiere=!!content.querySelector('[data-t="premiere-tag"], .premiere-flag');
			const watchlistButton=content.querySelector('[data-t="remove-from-watchlist-btn"]');
			this.inQueue=isNewCalendar
				?!!watchlistButton
				:!!content.querySelector(".queue-flag.queued");
			const seasonCite=content.querySelector("h1.season-name cite");
			this.seasonTitle=seasonCite?seasonCite.textContent:(content.querySelector('[data-t="series-page-link"]')?.textContent.trim()||"");
			this.audioLanguages=Content.#getAudioLanguages(content);
			this.isDub=false;
			this.dubLanguages=this.audioLanguages.filter(language=>language.toLowerCase()!=='japanese');
			this.hasSub=this.audioLanguages.length===0||this.audioLanguages.some(language=>language.toLowerCase()==='japanese');
			this.forceShowInSubOnlyAlso=false;
			this.dubLanguage=this.dubLanguages[0]||null;
			this.isDub=this.dubLanguages.length>0;
			let match;
			if(!this.isDub){
				let titleLanguage=null;
				if(Content.#regexp_for_english_dub_special_case.test(this.seasonTitle)){
					titleLanguage="English";
				}else{
					// Titles can also end in a year, such as "Fruits Basket (2019)".
					match=this.seasonTitle.match(Content.#regexp)||this.seasonTitle.match(Content.#regexp_for_cr_anime_awards);
					if(match&&(match[3]||DUB_LANGUAGE_NAMES.has(match[2].trim().toLowerCase())))titleLanguage=match[2].trim();
				}
				if(titleLanguage){
					this.isDub=true;
					this.dubLanguage=titleLanguage;
					this.dubLanguages=[titleLanguage];
					this.hasSub=false;
				}
			}
			match=this.seasonTitle.match(Content.#regexp_for_cr_anime_awards_english_dub);
			if(match){
				this.isDub=true;
				this.dubLanguage="English";
				this.dubLanguages=[this.dubLanguage];
				this.hasSub=false;
				this.forceShowInSubOnlyAlso=true;
			}
			if(this.isDub&&this.dubLanguage){
				Content.#normalizeSeasonTitle(seasonCite,this.dubLanguage);
				this.seasonTitle=seasonCite?seasonCite.textContent:this.seasonTitle;
			}
			const progress=content.querySelector("progress");
			if(progress&&progress.value>0&&!content.querySelector('.cr-rs-progress-on-closed'))this.createProgressBar(releaseArticle||content,progress.value);
			const safeLangClass=this.isDub?`cr-rs-${sanitizeForClassName(this.dubLanguage)}`:"cr-rs-no-dub";
			content.id=`${Content.#id_prefix}${sanitizeForClassName(slug)}-${sanitizeForClassName(episodeNum)}-${this.isDub?sanitizeForClassName(this.dubLanguage):"sub"}`;
			content.classList.add(safeLangClass);
		}
		static #getAudioLanguages(content){
			const watchLink=content.querySelector('[data-t="watch-page-link"], a.available-episode-link, a.js-episode-link-available, a.episode-info, a.js-episode-info');
			const accessibleLabel=watchLink?.querySelector('[data-t="sr-only"]')?.textContent||'';
			const audioLanguages=accessibleLabel.match(/Audio languages?:\s*([A-Z]{2}(?:,\s*[A-Z]{2})*)/i)?.[1];
			if(audioLanguages){
				return audioLanguages.split(/,\s*/).map(code=>AUDIO_LANG_SHORT_CODE_MAP[code.toUpperCase()]||code.toUpperCase());
			}
			const urlLanguage=Content.#getLanguageFromEpisodeUrl(content);
			return urlLanguage?[urlLanguage]:[];
		}
		matchesDubFilter(filterState){
			const shownLanguages=new Set(filterState.dubsShown.map(language=>language.toLowerCase()));
			const hasShownDub=this.dubLanguages.some(language=>shownLanguages.has(language.toLowerCase()));
			if(filterState.hideAllSubs)return this.isDub&&hasShownDub;
			if(filterState.hideAllDubs)return this.hasSub||this.forceShowInSubOnlyAlso;
			return this.hasSub||hasShownDub;
		}
		static #normalizeSeasonTitle(seasonCite,dubLanguage){
			if(!seasonCite||!dubLanguage)return;
			const lang=dubLanguage.trim();
			if(!lang)return;
			const text=seasonCite.textContent||"";
			const langEsc=escapeRegExp(lang);
			const dubRegex=new RegExp(`\\(${langEsc}\\s+Dub\\)$`,`i`);
			if(dubRegex.test(text))return;
			const langOnlyRegex=new RegExp(`\\(${langEsc}\\)$`,`i`);
			if(langOnlyRegex.test(text)){
				seasonCite.textContent=text.replace(langOnlyRegex,`(${lang} Dub)`);
				return;
			}
			if(/\(.*?\s+Dub\)\s*$/i.test(text))return;
			seasonCite.textContent=`${text} (${lang} Dub)`;
		}
		static #getLanguageFromEpisodeUrl(content){
			const link=content.querySelector('[data-t="watch-page-link"], a.available-episode-link, a.js-episode-link-available, a.episode-info, a.js-episode-info');
			if(!link)return null;
			const href=link.href||link.getAttribute('href');
			if(!href)return null;
			const match=href.match(Content.#watch_url_regex);
			if(!match)return null;
			const watchId=match[1];
			for(const code of URL_LANG_CODES){
				if(watchId.endsWith(code))return URL_LANG_CODE_MAP[code];
			}
			return null;
		}
		createProgressBar(elementToAttachTo,progressAmount){
			const progressElem=document.createElement('progress');
			progressElem.classList.add(CRRS_CLASS,'cr-rs-progress-on-closed');
			progressElem.value=progressAmount;
			progressElem.max=100;
			elementToAttachTo.append(progressElem);
		}
		hide(){(this.element.closest('[data-t="release-cell"]')||this.element).classList.add('cr-rs-hide');}
		show(){(this.element.closest('[data-t="release-cell"]')||this.element).classList.remove('cr-rs-hide');}
	}
	class Day{
		constructor(dayElement,showHiddenCount){
			const dayHeader=dayElement.querySelector('.day-header, .specific-date')||dayElement;
			if(showHiddenCount)this.hiddenCountElement=this.createHiddenCount(dayHeader);
			const cards=dayElement.matches('[data-t="day-column"]')
				?dayElement.querySelectorAll('[data-t="release-calendar-card"]')
				:dayElement.querySelectorAll('li');
			this.contentList=[...cards].map((card,i)=>new Content(card,i));
			this.inQueueList=this.contentList.filter(c=>c.inQueue);
			this.premiereList=this.contentList.filter(c=>c.isPremiere);
		}
		createHiddenCount(elementToAttachTo){
			const existing=elementToAttachTo.querySelector(`.${CRRS_HIDDEN_COUNT_CLASS_NAME}`);
			if(existing)return existing;
			const hiddenCount=document.createElement('div');
			hiddenCount.classList.add(CRRS_CLASS,CRRS_HIDDEN_COUNT_CLASS_NAME);
			hiddenCount.textContent='0 Hidden';
			if(elementToAttachTo.matches('.day-header'))hiddenCount.style.marginLeft='8px';
			elementToAttachTo.append(hiddenCount);
			return hiddenCount;
		}
		applyFilter(filterState){
			let hiddenContent=new Set();
			this.contentList.forEach(c=>{if(!c.matchesDubFilter(filterState))hiddenContent.add(c);});
			if(filterState.hideInQueue)this.inQueueList.forEach(c=>hiddenContent.add(c));
			if(filterState.hidePremiere)this.premiereList.forEach(c=>hiddenContent.add(c));
			let shownContent=this.contentList.filter(c=>!hiddenContent.has(c));
			if(filterState.showOnlyInQueue&&filterState.showOnlyPremiere)shownContent=shownContent.filter(c=>c.inQueue||c.isPremiere);
			else if(filterState.showOnlyInQueue)shownContent=shownContent.filter(c=>c.inQueue);
			else if(filterState.showOnlyPremiere)shownContent=shownContent.filter(c=>c.isPremiere);
			const shownSet=new Set(shownContent);
			this.contentList.forEach(c=>shownSet.has(c)?c.show():c.hide());
			if(this.hiddenCountElement){
				const hiddenCount=this.contentList.length-shownContent.length;
				this.hiddenCountElement.textContent=`${hiddenCount} Hidden`;
				this.hiddenCountElement.style.display=hiddenCount>0?'inline-block':'none';
			}
		}
	}
	class Week{
		constructor(showHiddenCount){
			const daySelector=document.querySelector('[data-t="release-calendar-content"], .erc-release-calendar-content')
				?'[data-t="day-column"]'
				:'.day';
			this.days=[...document.querySelectorAll(daySelector)].map(d=>new Day(d,showHiddenCount));
		}
		applyFilter(filterState){
			this.days.forEach(day=>day.applyFilter(filterState));
		}
	}
	// The pages only show one language per card, but the data they load lists all of them.
	// This only reads responses the page asked for itself.
	const languagesById=new Map();
	function readLanguages(request){
		try{
			const response=request.responseType==='json'?request.response:JSON.parse(request.responseText);
			for(const entry of response?.data||[]){
				const item=entry.panel||entry;
				if(!item.id)continue;
				const locales=new Set();
				for(const [key,data] of Object.entries(item)){
					if(!key.endsWith('_metadata')||!data)continue;
					[data.audio_locale,...(data.audio_locales||[]),...(data.versions||[]).map(version=>version.audio_locale)].forEach(locale=>{if(locale)locales.add(locale);});
				}
				if(locales.size)languagesById.set(item.id,[...locales].map(locale=>(URL_LANG_CODE_MAP[locale.replace('-','').toUpperCase()]||locale).toLowerCase()));
			}
		}catch(error){
			console.error('Could not read Crunchyroll languages:',error);
		}
	}
	const requestPrototype=unsafeWindow.XMLHttpRequest.prototype;
	const originalOpen=requestPrototype.open;
	requestPrototype.open=function(method,url){
		if(/\/content\/v2\/(discover|cms)\//.test(url))this.addEventListener('load',()=>readLanguages(this));
		return originalOpen.apply(this,arguments);
	};
	function matchesLanguages(id,filterState){
		const languages=languagesById.get(id);
		if(!languages||(!filterState.hideAllSubs&&!filterState.hideAllDubs))return true;
		const hasShownDub=languages.some(language=>filterState.dubsShown.includes(language));
		return filterState.hideAllSubs?hasShownDub:!hasShownDub;
	}
	// The page's own component data for an element.
	function getFiber(element){
		const key=element&&Object.keys(element).find(name=>name.startsWith('__reactFiber$'));
		return key?element[key]:null;
	}
	// The watchlist is laid out in fixed rows, so hiding cards would leave holes.
	// Instead the page gets a filtered copy of its list. Its own list is never changed.
	class WatchlistStore{
		static #store;
		static #filter=null;
		static #source;
		static #ids;
		static #state;
		static #result;
		static total=0;
		static shown=0;
		static #connect(){
			let fiber=getFiber(document.querySelector('.erc-watchlist'));
			while(fiber&&!fiber.memoizedProps?.value?.store?.getState)fiber=fiber.return;
			const store=fiber?.memoizedProps.value.store;
			if(!store||store===this.#store)return;
			this.#store=store;
			const getState=store.getState;
			store.getState=()=>this.#getFilteredState(getState());
		}
		static #getFilteredState(state){
			const list=state.lists?.watchlist;
			if(!this.#filter||!Array.isArray(list?.allIds))return state;
			if(state===this.#state)return this.#result;
			if(list.allIds!==this.#source){
				this.#source=list.allIds;
				this.#ids=list.allIds.filter(id=>matchesLanguages(id,this.#filter));
				this.total=list.allIds.length;
				this.shown=this.#ids.length;
			}
			this.#state=state;
			// An empty list would make the page replace itself, controls included, so those cards are hidden instead.
			this.#result=this.shown&&this.shown<this.total?{...state,lists:{...state.lists,watchlist:{...list,allIds:this.#ids}}}:state;
			return this.#result;
		}
		static apply(filterState){
			const {hideAllSubs,hideAllDubs,dubsShown}=filterState;
			const filter=hideAllSubs||hideAllDubs?{hideAllSubs,hideAllDubs,dubsShown:[...dubsShown]}:null;
			this.#connect();
			if(!this.#store||JSON.stringify(filter)===JSON.stringify(this.#filter))return;
			this.#filter=filter;
			this.#source=this.#state=null;
			this.total=this.shown=0;
			// Any action makes the page read its list again.
			this.#store.dispatch({type:'cr-rs-filter'});
		}
	}
	// The A-Z page gives every row a fixed place, so hidden rows have to be shrunk as well.
	class AlphabeticalRows{
		static #list;
		static #filterKey='';
		static #originalSizes=new Map();
		static #recheckTimer;
		static #findList(element){
			for(let fiber=getFiber(element);fiber;fiber=fiber.return){
				for(let hook=fiber.memoizedState;hook&&typeof hook==='object'&&'next' in hook;hook=hook.next){
					const list=Array.isArray(hook.memoizedState)?hook.memoizedState[0]:hook.memoizedState;
					if(typeof list?.resizeItem==='function')return list;
				}
			}
			return null;
		}
		static apply(filterState){
			const element=document.querySelector('.erc-alphabetical-virtual-list');
			const list=this.#findList(element);
			if(!list)return;
			if(list!==this.#list){
				this.#list=list;
				this.#originalSizes.clear();
			}
			const filterKey=JSON.stringify(filterState);
			if(filterKey!==this.#filterKey){
				this.#filterKey=filterKey;
				this.#originalSizes.forEach((size,index)=>list.resizeItem(index,size));
				this.#originalSizes.clear();
			}
			let changed=false;
			for(const row of element.children){
				const index=Number(row.dataset.index);
				if(row.querySelector('.cr-rs-hide')){
					// The first row of a letter also holds its heading.
					const heading=row.querySelector('.erc-alphabetical-letter-separator');
					const hiddenSize=heading?heading.offsetHeight+14:0;
					// The page resets its sizes at times, so compare with the current one.
					const size=list.itemSizeCache?.get(index)??list.options.estimateSize(index);
					if(size===hiddenSize)continue;
					this.#originalSizes.set(index,size);
					list.resizeItem(index,hiddenSize);
					changed=true;
				}else if(this.#originalSizes.has(index)){
					list.resizeItem(index,this.#originalSizes.get(index));
					this.#originalSizes.delete(index);
				}
			}
			// The page can set the size of a new row right after this, so check again.
			clearTimeout(this.#recheckTimer);
			if(changed)this.#recheckTimer=setTimeout(()=>this.apply(filterState),100);
		}
	}
	class CardPage{
		static #loadTimer;
		constructor(pageType){
			this.isWatchlist=pageType==='watchlist';
			this.cards=[...document.querySelectorAll('[data-t="watch-list-card"],[data-t^="series-card"],[data-t^="movie-listing-card"]')];
		}
		applyFilter(filterState){
			if(this.isWatchlist)WatchlistStore.apply(filterState);
			let hidden=0;
			this.cards.forEach(card=>{
				const id=card.querySelector('a[href*="/series/"],a[href*="/watch/"]')?.href.match(/\/(?:series|watch)\/([^/]+)/)?.[1];
				let isShown=matchesLanguages(id,filterState);
				if(!this.isWatchlist){
					const inQueue=!!card.querySelector('[data-t="remove-from-watchlist-btn"]');
					if(inQueue?filterState.hideInQueue:filterState.showOnlyInQueue)isShown=false;
				}
				if(!isShown)hidden++;
				(card.closest('.erc-my-lists-item')||card.parentElement).classList.toggle('cr-rs-hide',!isShown);
			});
			const isAlphabetical=!!document.querySelector('.erc-alphabetical-virtual-list');
			// Nothing can match without a language, so do not make the page load its whole catalog.
			if(!filterState.hideAllSubs||filterState.dubsShown.length){
				if(isAlphabetical)AlphabeticalRows.apply(filterState);
				// The page loads more when it is scrolled near its end, which cannot happen if too little is left to scroll.
				clearTimeout(CardPage.#loadTimer);
				if(hidden)CardPage.#loadTimer=setTimeout(()=>window.dispatchEvent(new Event('scroll')),500);
			}
			const count=document.getElementById(CRRS_CARD_COUNT_ID);
			if(!count)return;
			if(this.isWatchlist&&WatchlistStore.shown)hidden=WatchlistStore.total-WatchlistStore.shown;
			// The A-Z page only keeps the cards on screen, so a count would mean nothing there.
			const text=hidden&&!isAlphabetical?`${hidden} Hidden`:'';
			if(count.textContent!==text)count.textContent=text;
			count.style.display=text?'':'none';
		}
	}
	class Filter{
		constructor(week){
			this.week=week;
			this.state=this.defaultState();
		}
		defaultState(){
			return{
				hideAllSubs:false,
				hideAllDubs:false,
				dubsShown:DEFAULT_DUB_LANGUAGES.map(l=>l.toLowerCase()),
				mainLanguages:DEFAULT_DUB_LANGUAGES.map(l=>l.toLowerCase()),
				hideInQueue:false,
				showOnlyInQueue:false,
				hidePremiere:false,
				showOnlyPremiere:false,
			};
		}
		reset(){
			this.state=this.defaultState();
			this.apply();
		}
		restore(savedJson){
			if(savedJson&&savedJson.version===CRRS_JSON_VERSION){
				this.state={
					hideAllSubs:savedJson.hideAllSubs,
					hideAllDubs:savedJson.hideAllDub,
					dubsShown:savedJson.dubsShown||DEFAULT_DUB_LANGUAGES.map(l=>l.toLowerCase()),
					mainLanguages:savedJson.mainLanguages||DEFAULT_DUB_LANGUAGES.map(l=>l.toLowerCase()),
					hideInQueue:!savedJson.showInQueue,
					showOnlyInQueue:savedJson.showOnlyInQueue,
					hidePremiere:!savedJson.showPremiere,
					showOnlyPremiere:savedJson.showOnlyPremiere,
				};
			}else{
				this.reset();
			}
			this.apply();
		}
		createJson(){
			return{
				version:CRRS_JSON_VERSION,
				hideAllSubs:this.state.hideAllSubs,
				hideAllDub:this.state.hideAllDubs,
				dubsShown:this.state.dubsShown,
				mainLanguages:this.state.mainLanguages,
				showInQueue:!this.state.hideInQueue,
				showOnlyInQueue:this.state.showOnlyInQueue,
				showPremiere:!this.state.hidePremiere,
				showOnlyPremiere:this.state.showOnlyPremiere,
			};
		}
		apply(){this.week.applyFilter(this.state);}
		updateDubFilter(mode,list){this.state.hideAllSubs=(mode==='only');this.state.hideAllDubs=(mode==='hide');this.state.dubsShown=list;this.apply();}
		updateMainLanguages(langs){this.state.mainLanguages=langs;this.state.dubsShown=this.state.dubsShown.filter(l=>this.state.mainLanguages.includes(l));this.apply();}
		updateQueueFilter(mode){this.state.hideInQueue=(mode==='hide');this.state.showOnlyInQueue=(mode==='only');this.apply();}
		updatePremiereFilter(mode){this.state.hidePremiere=(mode==='hide');this.state.showOnlyPremiere=(mode==='only');this.apply();}
	}
	function createUI(elementToAttachTo,pageType){
		const existing=document.getElementById(CRRS_FILTER_MENU_DIV_ID);
		if(existing)return existing;
		const menu=document.createElement('div');
		menu.id=CRRS_FILTER_MENU_DIV_ID;
		menu.dataset.page=pageType;
		menu.append(createRadioGroup('Dubbed:','dubbed-toggle',CRRS_FILTER_MENU_DUBS_RADIO_GROUP_NAME,handleDubbedRadioGroup));
		menu.append(createDubPickerContainer());
		menu.append(createVerticalDivider());
		if(pageType!=='watchlist'){
			menu.append(createRadioGroup('In Queue:','in-queue-toggle',CRRS_FILTER_MENU_QUEUE_RADIO_GROUP_NAME,handleQueueRadioGroup));
			menu.append(createVerticalDivider());
		}
		if(pageType==='calendar'){
			menu.append(createRadioGroup('Premiere:','premier-toggle',CRRS_FILTER_MENU_PERMIERE_RADIO_GROUP_NAME,handlePremiereRadioGroup));
			menu.append(createVerticalDivider());
		}
		menu.append(createActionButtons());
		if(pageType!=='calendar'){
			const count=document.createElement('div');
			count.id=CRRS_CARD_COUNT_ID;
			count.className='cr-rs-class cr-rs-hidden-count';
			count.style.display='none';
			menu.append(count);
		}
		if(pageType==='browse')elementToAttachTo.before(menu);
		else elementToAttachTo.prepend(menu);
		renderMainDubPicker();
		return menu;
	}
	function createRadioGroup(groupText,idPrefix,name,eventHandler){
		const group=document.createElement('div');
		group.className='cr-rs-filter-group';
		const label=document.createElement('span');
		label.className='group-label';
		label.textContent=groupText;
		group.append(label);
		['Only','Show','Hide'].forEach((value,index)=>{
			const[input,label]=createCheckbox(value,eventHandler,index===1,name,'radio');
			input.value=value.toLowerCase();
			group.append(input,label);
		});
		return group;
	}
	function createDubPickerContainer(){
		const container=document.createElement('div');
		container.className='cr-rs-filter-group';
		const picker=document.createElement('div');
		picker.id=CRRS_FILTER_MENU_PICK_DUBS_DIV_ID;
		container.append(picker,createOthersPicker());
		return container;
	}
	function renderMainDubPicker(){
		const picker=document.getElementById(CRRS_FILTER_MENU_PICK_DUBS_DIV_ID);
		picker.replaceChildren();
		const mainLangs=preference.crrsFilter.state.mainLanguages;
		const shownLangs=preference.crrsFilter.state.dubsShown;
		mainLangs.forEach(lang=>{
			const[cb,lab]=createCheckbox(lang,handleDubPickerCheckbox,shownLangs.includes(lang),'main');
			picker.append(cb,lab);
		});
	}
	function createOthersPicker(){
		const container=document.createElement('div');
		container.style.position='relative';
		const othersLabel=document.createElement('label');
		othersLabel.id='cr-rs-others-label';
		othersLabel.textContent='Others';
		const panel=document.createElement('div');
		panel.id='cr-rs-others-panel';
		ALL_DUB_LANGUAGES.forEach(lang=>{
			const isHidden=!preference.crrsFilter.state.mainLanguages.includes(lang.toLowerCase());
			const[cb,lab]=createCheckbox(lang,handleOthersChange,isHidden,'others');
			panel.append(cb,lab);
		});
		othersLabel.addEventListener('click',e=>{e.preventDefault();panel.classList.toggle('visible');});
		container.append(othersLabel,panel);
		return container;
	}
	function createCheckbox(lang,eventHandler,checked=true,name='',type='checkbox'){
		const input=document.createElement('input');
		const label=document.createElement('label');
		const id=`cr-rs-filter-menu-${name}-${lang.toLowerCase()}`;
		input.type=type;
		input.id=id;
		input.name=name;
		input.dataset.lang=lang.toLowerCase();
		input.checked=checked;
		input.addEventListener('change',eventHandler);
		label.htmlFor=id;
		label.textContent=getDisplayLanguageLabel(lang);
		return[input,label];
	}
	function createActionButtons(){
		const group=document.createElement('div');
		group.className='cr-rs-filter-group';
		const[lockCheckbox,lockLabel]=createCheckbox('Lock',handelLockBtn,false);
		lockCheckbox.id=CRRS_FILTER_MENU_LOCK_BTN_ID;
		lockLabel.htmlFor=CRRS_FILTER_MENU_LOCK_BTN_ID;
		lockLabel.title='Save filter settings for future visits';
		const resetBtn=document.createElement('button');
		resetBtn.textContent='Reset';
		resetBtn.title='Reset Filters';
		resetBtn.className='cr-rs-reset-button';
		resetBtn.addEventListener('click',handelResetBtn);
		group.append(lockCheckbox,lockLabel,resetBtn);
		return group;
	}
	function createVerticalDivider(){
		const divider=document.createElement('div');
		divider.className='cr-rs-vertical-divider';
		return divider;
	}
	function getDubPickerLangs(){return[...document.querySelectorAll(`#${CRRS_FILTER_MENU_PICK_DUBS_DIV_ID} input:checked`)].map(cb=>cb.dataset.lang);}
	function handleDubbedRadioGroup(event){preference.crrsFilter.updateDubFilter(event.target.value,getDubPickerLangs());}
	function handleDubPickerCheckbox(){const mode=document.querySelector(`input[name="${CRRS_FILTER_MENU_DUBS_RADIO_GROUP_NAME}"]:checked`).value;preference.crrsFilter.updateDubFilter(mode,getDubPickerLangs());}
	function handleOthersChange(event){
		const lang=event.target.dataset.lang;
		const isHidden=event.target.checked;
		let mainLangs=preference.crrsFilter.state.mainLanguages;
		if(isHidden){
			mainLangs=mainLangs.filter(l=>l!==lang);
		}else if(!mainLangs.includes(lang)){
			mainLangs.push(lang);
		}
		preference.crrsFilter.updateMainLanguages(mainLangs);
		renderMainDubPicker();
	}
	function handleQueueRadioGroup(event){preference.crrsFilter.updateQueueFilter(event.target.value);}
	function handlePremiereRadioGroup(event){preference.crrsFilter.updatePremiereFilter(event.target.value);}
	function handelLockBtn(event){
		const isLocked=event.target.checked;
		if(isLocked)saveFilter(preference.crrsFilter.createJson());
		lockFilters(isLocked);
	}
	function handelResetBtn(){
		const lockCheckbox=document.getElementById(CRRS_FILTER_MENU_LOCK_BTN_ID);
		if(lockCheckbox)lockCheckbox.checked=false;
		document.querySelectorAll(`#${CRRS_FILTER_MENU_DIV_ID} input[type="radio"]`).forEach(radio=>{if(radio.value==='show')radio.checked=true;});
		preference.crrsFilter.reset();
		renderMainDubPicker();
		const othersPanel=document.getElementById('cr-rs-others-panel');
		othersPanel.querySelectorAll('input').forEach(cb=>{
			cb.checked=!DEFAULT_DUB_LANGUAGES.map(l=>l.toLowerCase()).includes(cb.dataset.lang);
		});
		clearSavedFilter();
		lockFilters(false);
	}
	let filtersLocked=false;
	function lockFilters(isLocked){
		filtersLocked=isLocked;
		const lockCheckbox=document.getElementById(CRRS_FILTER_MENU_LOCK_BTN_ID);
		if(lockCheckbox)lockCheckbox.checked=isLocked;
		const fields=document.querySelectorAll(`#${CRRS_FILTER_MENU_DIV_ID} input:not(#${CRRS_FILTER_MENU_LOCK_BTN_ID})`);
		fields.forEach(field=>field.disabled=isLocked);
	}
	function restoreUI(){
		const savedFilter=preference.crrsFilter.createJson();
		const dubMode=savedFilter.hideAllDub?'hide':(savedFilter.hideAllSubs?'only':'show');
		document.querySelector(`input[name="${CRRS_FILTER_MENU_DUBS_RADIO_GROUP_NAME}"][value="${dubMode}"]`).checked=true;
		const queueMode=!savedFilter.showInQueue?'hide':(savedFilter.showOnlyInQueue?'only':'show');
		const queueRadio=document.querySelector(`input[name="${CRRS_FILTER_MENU_QUEUE_RADIO_GROUP_NAME}"][value="${queueMode}"]`);
		if(queueRadio)queueRadio.checked=true;
		const premiereMode=!savedFilter.showPremiere?'hide':(savedFilter.showOnlyPremiere?'only':'show');
		const premiereRadio=document.querySelector(`input[name="${CRRS_FILTER_MENU_PERMIERE_RADIO_GROUP_NAME}"][value="${premiereMode}"]`);
		if(premiereRadio)premiereRadio.checked=true;
		renderMainDubPicker();
		const othersPanel=document.getElementById('cr-rs-others-panel');
		othersPanel.querySelectorAll('input').forEach(cb=>{
			cb.checked=!savedFilter.mainLanguages.includes(cb.dataset.lang);
		});
	}
	const CRRS_JSON_VERSION=2;
	// The calendar has its own saved filter. The watchlist and browse pages share another.
	const getFilterKey=pageType=>pageType==='calendar'?'filter':'pagesFilter';
	let filterKey='filter';
	async function saveFilter(filter){await GM_setValue(filterKey,filter);await GM_setValue('jsonVersion',CRRS_JSON_VERSION);}
	async function restorePreference(){
		let items={
			filter:await GM_getValue(filterKey,null),
			showFilter:await GM_getValue('showFilter',true),
			showHCount:await GM_getValue('showHCount',true),
			jsonVersion:await GM_getValue('jsonVersion',0)
		};
		if(items.filter&&(items.jsonVersion!==CRRS_JSON_VERSION||items.filter.version!==CRRS_JSON_VERSION)){
			await clearSavedFilter();
			return{...items,filter:null};
		}
		return items;
	}
	async function clearSavedFilter(){await GM_deleteValue(filterKey);}
	function getPageType(){
		if(/^\/(simulcast|release)calendar/.test(location.pathname))return 'calendar';
		if(/^\/watchlist\/?$/.test(location.pathname))return 'watchlist';
		return location.pathname.startsWith('/videos/')?'browse':null;
	}
	function getMount(pageType){
		if(pageType==='watchlist')return document.querySelector('.erc-watchlist');
		if(pageType==='browse')return document.querySelector('.erc-browse-new, .erc-browse-collection, .erc-alphabetical-virtual-list, .erc-genres-content');
		return document.querySelector('[data-t="release-calendar-content"], .erc-release-calendar-content')
			||document.querySelector('.erc-release-calendar')
			||document.querySelector('header.simulcast-calendar-header');
	}
	const createContent=pageType=>pageType==='calendar'?new Week(preferences.showHCount):new CardPage(pageType);
	let preferences=null;
	let initialized=false;
	let initializing=false;
	let updatePending=false;
	const isScriptNode=node=>{
		const element=node.nodeType===Node.ELEMENT_NODE?node:node.parentElement;
		return !!element&&(element.closest(`#${CRRS_FILTER_MENU_DIV_ID},.${CRRS_HIDDEN_COUNT_CLASS_NAME},.cr-rs-progress-on-closed`)!==null);
	};
	const observer=new MutationObserver(mutations=>{
		const pageType=getPageType();
		if(!pageType){
			document.getElementById(CRRS_FILTER_MENU_DIV_ID)?.remove();
			return;
		}
		const onlyScriptChanges=mutations.every(mutation=>
			isScriptNode(mutation.target)||[
				...mutation.addedNodes,
				...mutation.removedNodes
			].length>0&&[...mutation.addedNodes,...mutation.removedNodes].every(isScriptNode)
		);
		if(initialized&&onlyScriptChanges)return;
		if(!initialized){
			if(!initializing&&getMount(pageType))initialize();
			return;
		}
		if(updatePending)return;
		updatePending=true;
		requestAnimationFrame(()=>{
			updatePending=false;
			update();
		});
	});
	function update(){
		const pageType=getPageType();
		const mount=pageType&&getMount(pageType);
		if(!mount)return;
		// Moving between pages does not reload the script, and each page type has its own controls.
		const menu=document.getElementById(CRRS_FILTER_MENU_DIV_ID);
		if(getFilterKey(pageType)!==filterKey){
			menu?.remove();
			initialized=false;
			initialize();
			return;
		}
		if(menu&&menu.dataset.page!==pageType)menu.remove();
		if(preferences.showFilter&&!menu?.isConnected){
			createUI(mount,pageType);
			restoreUI();
			lockFilters(filtersLocked);
		}
		preference.crrsFilter.week=createContent(pageType);
		preference.crrsFilter.apply();
	}
	async function initialize(){
		initializing=true;
		const pageType=getPageType();
		filterKey=getFilterKey(pageType);
		preferences=await restorePreference();
		if(getPageType()!==pageType||!getMount(pageType)){
			initializing=false;
			return;
		}
		preference.crrsFilter=new Filter(createContent(pageType));
		if(preferences.filter)preference.crrsFilter.restore(preferences.filter);
		filtersLocked=!!preferences.filter;
		initialized=true;
		initializing=false;
		update();
	}
	document.addEventListener('click',e=>{
		const panel=document.getElementById('cr-rs-others-panel');
		if(panel&&!panel.parentElement.contains(e.target))panel.classList.remove('visible');
	});
	function start(){
		// Cards can be reused for another show by only changing their links.
		observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['href']});
		if(getPageType()&&getMount(getPageType()))initialize();
	}
	// The languages have to be read from the start, but the page must be ready before anything is added to it.
	if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(start));
	else start();
})();
