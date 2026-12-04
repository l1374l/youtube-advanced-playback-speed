// ==UserScript==
// @name         YouTube 高级倍速
// @namespace    local.youtube.playback-speed
// @version      2.1.0
// @homepageURL  https://github.com/l1374l/youtube-advanced-playback-speed
// @updateURL    https://raw.githubusercontent.com/l1374l/youtube-advanced-playback-speed/main/youtube-advanced-playback-speed.user.js
// @downloadURL  https://raw.githubusercontent.com/l1374l/youtube-advanced-playback-speed/main/youtube-advanced-playback-speed.user.js
// @description  自定义 YouTube 普通视频和 Shorts 的倍速档位与滑条，记住播放速度，并自动选择或翻译为简体中文字幕。
// @contributor  qwertyuiop6（字幕脚本原作）
// @match        https://www.youtube.com/*
// @run-at       document-idle
// @noframes
// @sandbox      JavaScript
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(() => {
  'use strict';

  const defaultRates = [0.5, 1, 1.5, 2, 2.5, 3, 4];
  const minRate = 0.25;
  const maxRate = 4;
  const maxPresets = 12;
  const sliderStep = 0.01;
  const buttonStep = 0.05;
  const popupSelector = '.ytp-settings-menu';
  const speedContentSelector = '.ytp-variable-speed-panel-content';
  const chipsSelector = '.ytp-variable-speed-panel-chips';
  const radioSelector = '.ytp-menuitem[role="menuitemradio"]';
  const presetSelector = '[data-yt-speed-rate]';
  const shortsPanelSelector = 'variable-speed-controller-view-model';
  const shortsChipsSelector = '.ytwVariableSpeedControllerViewModelButtonContainer';
  const sliderSelector = `input.ytp-varispeed-input-slider, input.ytp-speedslider, ${shortsPanelSelector} input.ytSliderShapeHostSlider`;
  const incrementSelector = '.ytp-variable-speed-panel-slider-container button.ytp-variable-speed-panel-increment-button, ' +
    `${shortsPanelSelector} button.ytSliderShapeHostIncrementButton`;
  const speedIconSelector = '.ytp-menuitem-icon path[d^="M12 1c1.44 0 2.87.28 4.21.83"], .ytp-menuitem-icon path[d^="M10,8v8l6-4"]';
  const speedLabels = new Set(['playback speed', 'speed', '播放速度', '影片播放速度', '播放速率', '速度']);
  const normalLabels = new Map();
  const minimumChipWidth = 44;

  const savedRates = GM_getValue('presets');
  let rates = Array.isArray(savedRates) && savedRates.length > 0 && savedRates.length <= maxPresets
    && savedRates.every(isSupportedRate) ? savedRates : defaultRates;
  let preferredRate = GM_getValue('lastExtraRate', null);
  let player;
  let video;
  let videoId;
  let isShorts = false;
  let shortsPopups;
  let needsRestore = true;
  let wasAd = false;
  let frame = 0;
  let observedMenus;
  let captionTimer;
  let attemptsLeft = 0;
  let captionsSelected = false;
  let captionsModuleRequested = false;

  const style = document.createElement('style');
  style.textContent = `
    .ytp-settings-menu:has([data-yt-speed-rate]) {
      height: var(--yt-speed-expanded-height) !important;
      max-height: var(--yt-speed-available-height);
    }
    .ytp-settings-menu .ytp-panel:has([data-yt-speed-rate]) {
      height: min(var(--yt-speed-expanded-height), var(--yt-speed-available-height)) !important;
      overflow-y: auto;
    }
    .ytp-settings-menu .ytp-panel > :is(.ytp-panel-menu, .ytp-variable-speed-panel-content):has([data-yt-speed-rate]) {
      height: auto !important;
    }
    ${chipsSelector}:has(> ${presetSelector}) > :not(${presetSelector}),
    .ytp-panel-menu:has(> ${presetSelector}) > ${radioSelector}:not(${presetSelector}):not(:has(input.ytp-speedslider)) {
      display: none !important;
    }
    ${chipsSelector}:has(> ${presetSelector}) {
      flex-wrap: wrap;
    }
    ${chipsSelector} > ${presetSelector} {
      flex: 1 0 var(--yt-speed-chip-width, ${minimumChipWidth}px);
      min-width: 0;
    }
    ${chipsSelector} > button[data-yt-speed-rate][aria-pressed="true"] {
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .55);
    }
    .ytp-settings-menu [data-yt-speed-rate]:focus-visible {
      outline: 2px solid #fff;
      outline-offset: -2px;
    }
    yt-sheet-view-model:has(${shortsPanelSelector} ${presetSelector}) {
      max-height: min(320px, calc(100dvh - 136px)) !important;
      overflow-y: auto;
    }
    ${shortsChipsSelector}:has(> ${presetSelector}) {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(42px, 1fr));
      gap: 6px;
    }
    ${shortsChipsSelector}:has(> ${presetSelector}) > :not(${presetSelector}) {
      display: none !important;
    }
    .yt-shorts-speed-preset {
      box-sizing: border-box;
      min-height: 32px;
      padding: 4px;
      border: 0;
      border-radius: 16px;
      background: var(--yt-spec-badge-chip-background, #e5e5e5);
      color: var(--yt-spec-text-primary, #0f0f0f);
      font: 500 12px/1.2 Roboto, Arial, sans-serif;
      cursor: pointer;
    }
    .yt-shorts-speed-preset[aria-pressed="true"] {
      background: var(--yt-spec-text-primary, #0f0f0f);
      color: var(--yt-spec-base-background, #fff);
    }
    .yt-shorts-speed-preset:focus-visible {
      outline: 2px solid var(--yt-spec-text-primary, #0f0f0f);
      outline-offset: 1px;
    }
  `;
  document.head.append(style);

  function parseRate(text) {
    const value = text.trim().replace(',', '.');
    return /^\d+(?:\.\d{1,2})?\s*[x×]?$/i.test(value) ? parseFloat(value) : NaN;
  }

  function formatChipRate(rate) {
    return Number.isInteger(rate) ? rate.toFixed(1) : String(rate);
  }

  function isSupportedRate(rate) {
    return Number.isFinite(rate) && rate >= minRate && rate <= maxRate;
  }

  function inAd() {
    return player?.classList.contains('ad-showing') || player?.classList.contains('ad-interrupting');
  }

  function setRate(rate) {
    if (!video || inAd()) return false;
    try {
      if (video.playbackRate !== rate) video.playbackRate = rate;
      return video.playbackRate === rate;
    } catch {
      return false;
    }
  }

  function restoreRate() {
    if (needsRestore && isSupportedRate(preferredRate) && video?.readyState >= 1) {
      needsRestore = !setRate(preferredRate);
    }
  }

  function chooseRate(rate, save = true) {
    if (isSupportedRate(rate) && setRate(rate)) {
      needsRestore = false;
      if (save && preferredRate !== rate) {
        preferredRate = rate;
        GM_setValue('lastExtraRate', rate);
      }
    }
    scheduleRefresh();
  }

  function makeOption(rate, modern, buttonClass = 'ytp-button ytp-variable-speed-panel-button') {
    const item = document.createElement(modern ? 'button' : 'div');
    item.dataset.ytSpeedRate = rate;
    if (modern) {
      item.type = 'button';
      item.className = buttonClass;
      item.textContent = formatChipRate(rate);
    } else {
      item.className = 'ytp-menuitem';
      item.setAttribute('role', 'menuitemradio');
      item.tabIndex = 0;
      const label = document.createElement('div');
      label.className = 'ytp-menuitem-label';
      label.textContent = String(rate);
      item.append(label);
      item.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          item.click();
        }
      });
    }

    item.addEventListener('click', (event) => {
      event.stopPropagation();
      chooseRate(rate);
    });
    return item;
  }

  function renderPresets(container, modern, buttonClass) {
    const children = Array.from(container.children);
    const previous = children.filter((item) => item.matches(presetSelector));
    if (previous.map((item) => item.dataset.ytSpeedRate).join() === rates.join()) return;

    const firstNativeRate = modern ? null : children.find((item) => (
      item.matches(radioSelector) && !item.matches(presetSelector)
    ));
    previous.forEach((item) => item.remove());
    rates.forEach((rate) => container.insertBefore(makeOption(rate, modern, buttonClass), firstNativeRate || null));
  }

  function fitChips(chips) {
    const width = chips.clientWidth;
    const count = rates.length;
    if (!width || !count) return;

    const gap = parseFloat(getComputedStyle(chips).columnGap) || 8;
    const capacity = Math.max(1, Math.floor((width + gap) / (minimumChipWidth + gap)));
    const columns = Math.ceil(count / Math.ceil(count / capacity));
    const chipWidth = Math.floor((width - (columns - 1) * gap) / columns);
    chips.style.setProperty('--yt-speed-chip-width', `${chipWidth}px`);
  }

  function fitPanel(popup, content) {
    const panel = content.closest('.ytp-panel');
    if (!panel) return;

    // YouTube measures the menu before the new items are present. Let the
    // content take its natural height and use the panel's normal scrolling.
    const height = Array.from(panel.children).reduce((total, child) => total + child.offsetHeight, 0);
    const bottom = parseFloat(getComputedStyle(popup).bottom) || 0;
    const available = player.clientHeight - bottom - 4;
    if (height > 0 && available > 0) {
      popup.style.setProperty('--yt-speed-expanded-height', `${height}px`);
      popup.style.setProperty('--yt-speed-available-height', `${available}px`);
    }
  }

  function syncSlider(slider, rate) {
    const position = Math.min(maxRate, Math.max(minRate, rate));
    if (slider.min !== String(minRate)) slider.min = String(minRate);
    if (slider.max !== String(maxRate)) slider.max = String(maxRate);
    if (slider.step !== String(sliderStep)) slider.step = String(sliderStep);
    if (slider.valueAsNumber !== position) slider.valueAsNumber = position;

    const progress = (position - minRate) / (maxRate - minRate) * 100;
    slider.style.setProperty('--yt-slider-shape-gradient-percent', `${progress}%`);
    slider.setAttribute('aria-valuemin', String(minRate));
    slider.setAttribute('aria-valuemax', String(maxRate));
    slider.setAttribute('aria-valuenow', String(position));
    slider.setAttribute('aria-valuetext', `${formatChipRate(rate)}×`);
  }

  function syncRateControls(popup, rate) {
    if (!Number.isFinite(rate)) return;
    popup.querySelectorAll(sliderSelector).forEach((slider) => syncSlider(slider, rate));

    const wording = `${formatChipRate(rate)}×`;
    for (const display of popup.querySelectorAll('.ytp-variable-speed-panel-display > span, .ytp-speedslider-text, ' +
      '.ytwVariableSpeedControllerViewModelPlaybackSpeedDisplay')) {
      if (display.textContent !== wording) display.textContent = wording;
    }

    const [minus, plus] = popup.querySelectorAll(incrementSelector);
    if (minus && plus) {
      minus.disabled = rate <= minRate;
      plus.disabled = rate >= maxRate;
      minus.setAttribute('aria-disabled', String(minus.disabled));
      plus.setAttribute('aria-disabled', String(plus.disabled));
    }
  }

  function syncSettingsSpeed(popup, rate) {
    if (!Number.isFinite(rate)) return;
    for (const item of popup.querySelectorAll('.ytp-panel-menu > .ytp-menuitem[aria-haspopup="true"]')) {
      const label = item.querySelector('.ytp-menuitem-label')?.textContent.trim().toLowerCase();
      if (!speedLabels.has(label) && !item.querySelector(speedIconSelector)) continue;

      const content = item.querySelector('.ytp-menuitem-content');
      if (!content) continue;

      // Update only the value text, preserving the native row and chevron.
      const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
      let value = walker.nextNode();
      while (value && (!value.data.trim() || value.parentElement?.closest('svg'))) value = walker.nextNode();
      if (!value) continue;

      const nativeText = value.data.trim();
      if (!/\p{N}/u.test(nativeText) || parseRate(nativeText) === 1) normalLabels.set(label, nativeText);
      const speedText = `${formatChipRate(rate)}×`;
      const wording = rate === 1 ? normalLabels.get(label) || speedText : speedText;
      if (value.data !== wording) value.data = wording;
    }
  }

  function getLegacyList(popup) {
    return Array.from(popup.querySelectorAll('.ytp-panel-menu')).find((list) => {
      if (list.closest('.ytp-playback-speed-menu') || list.querySelector('input.ytp-speedslider')) return true;
      const speeds = Array.from(list.querySelectorAll(`${radioSelector}:not(${presetSelector})`), (item) => {
        return parseRate((item.querySelector('.ytp-menuitem-label') || item).textContent);
      });
      return speeds.includes(0.25) && speeds.includes(0.75) && speeds.includes(1.5);
    });
  }

  function syncSelectedPresets(popup, rate) {
    for (const item of popup.querySelectorAll(presetSelector)) {
      const selected = Number(item.dataset.ytSpeedRate) === rate;
      const attribute = item.tagName === 'BUTTON' ? 'aria-pressed' : 'aria-checked';
      item.setAttribute(attribute, String(selected));
    }
  }

  function refreshShortsMenu() {
    if (!shortsPopups || !video) return;
    const rate = video.playbackRate;
    for (const panel of shortsPopups.querySelectorAll(shortsPanelSelector)) {
      const presets = panel.querySelector(shortsChipsSelector);
      if (presets) renderPresets(presets, true, 'yt-shorts-speed-preset');
      syncRateControls(panel, rate);
      syncSelectedPresets(panel, rate);
    }
  }

  function refreshMenus() {
    if (!player) return;
    const rate = video?.playbackRate;
    const menus = Array.from(player.querySelectorAll(popupSelector));
    if (!observedMenus || menus.length !== observedMenus.length || menus.some((menu, i) => menu !== observedMenus[i])) {
      menuObserver.disconnect();
      observedMenus = menus;
      // Once the settings popup exists, subtitle text updates need no observer work.
      menuObserver.observe(player, { childList: true, subtree: !menus.length });
      for (const menu of menus) {
        for (let host = menu.parentElement; host && host !== player; host = host.parentElement) {
          if (!menus.includes(host)) menuObserver.observe(host, { childList: true });
        }
        menuObserver.observe(menu, { childList: true, characterData: true, subtree: true });
      }
    }
    for (const popup of menus) {
      const modern = popup.querySelector(speedContentSelector);
      const presets = modern ? modern.querySelector(chipsSelector) : getLegacyList(popup);
      if (presets) {
        renderPresets(presets, Boolean(modern));
        if (modern) {
          const title = modern.closest('.ytp-panel')?.querySelector('.ytp-panel-title')?.textContent.trim();
          if (title) speedLabels.add(title.toLowerCase());
          fitChips(presets);
        }
        fitPanel(popup, modern || presets);
      }

      syncRateControls(popup, rate);
      syncSettingsSpeed(popup, rate);
      syncSelectedPresets(popup, rate);
    }
  }

  function scheduleRefresh() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      restoreRate();
      refreshMenus();
      refreshShortsMenu();
    });
  }

  // Limit observation to the watch player. Ignore its other dynamic UI, such
  // as progress updates and captions.
  const menuObserver = new MutationObserver((changes) => {
    if (observedMenus?.length || changes.some(({ addedNodes }) =>
      Array.from(addedNodes).some((node) => node.matches?.(popupSelector) || node.querySelector?.(popupSelector)))) {
      scheduleRefresh();
    }
  });
  // The Shorts speed panel is mounted in YouTube's page-level popup container.
  const shortsMenuObserver = new MutationObserver(scheduleRefresh);
  const playerObserver = new MutationObserver(() => {
    const ad = inAd();
    if (wasAd && !ad) {
      needsRestore = true;
      scheduleRefresh();
      startCaptions();
    }
    wasAd = ad;
  });

  function bindPlayer() {
    const shortsId = /^\/shorts\/([^/]+)/.exec(location.pathname)?.[1];
    const currentId = shortsId || (location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null);
    const currentShorts = Boolean(shortsId);
    const currentPlayer = currentShorts
      ? document.querySelector('ytd-shorts ytd-reel-video-renderer[is-active] .html5-video-player') ||
        document.querySelector('ytd-shorts #shorts-player.html5-video-player')
      : currentId ? document.getElementById('movie_player') : null;
    if (videoId !== currentId || isShorts !== currentShorts) {
      videoId = currentId;
      isShorts = currentShorts;
      needsRestore = true;
      clearTimeout(captionTimer);
      captionTimer = undefined;
      captionsSelected = false;
      captionsModuleRequested = false;
    }
    if (player !== currentPlayer) {
      menuObserver.disconnect();
      playerObserver.disconnect();
      player = currentPlayer;
      observedMenus = undefined;
      captionsModuleRequested = false;
      wasAd = inAd();
      if (player) {
        playerObserver.observe(player, { attributes: true, attributeFilter: ['class'] });
      }
    }
    const currentShortsPopups = currentShorts && currentPlayer ? document.querySelector('ytd-popup-container') : null;
    if (shortsPopups !== currentShortsPopups) {
      shortsMenuObserver.disconnect();
      shortsPopups = currentShortsPopups;
      if (shortsPopups) shortsMenuObserver.observe(shortsPopups, { childList: true, characterData: true, subtree: true });
    }
    const currentVideo = player?.querySelector('video.html5-main-video');
    if (video !== currentVideo) {
      video = currentVideo;
      needsRestore = true;
      scheduleRefresh();
    }
  }

  function captionLabel(value) {
    if (typeof value === 'string') return value;
    return value?.simpleText || Array.from(value?.runs || [], run => run.text).join('');
  }

  function languageGroup(track) {
    const [language, ...tags] = (track.languageCode || '').toLowerCase().replace(/_/g, '-').split('-');
    if (language === 'en') return 2;
    if (!['zh', 'cmn', 'yue'].includes(language)) return 3;
    // Explicit script takes precedence over region, e.g. zh-Hant-CN.
    if (tags.includes('hans')) return 0;
    if (tags.includes('hant')) return 1;
    if (tags.some(tag => /^[a-z]{4}$/.test(tag))) return 3;
    if (tags.some(tag => ['cn', 'sg', 'my'].includes(tag))) return 0;
    if (tags.some(tag => ['tw', 'hk', 'mo'].includes(tag))) return 1;
    const name = [track.name, track.displayName, track.languageName].map(captionLabel).join(' ');
    if (/简体|簡體|简中|簡中|simplified/i.test(name)) return 0;
    if (/繁体|繁體|繁中|traditional/i.test(name)) return 1;
    return 3;
  }

  function sameCaptionSource(a, b) {
    if (!a || !b || a.languageCode !== b.languageCode) return false;
    const aId = a.vss_id || a.vssId;
    const bId = b.vss_id || b.vssId;
    return aId && bId ? aId === bId : (a.kind || '') === (b.kind || '');
  }

  function captionTracks(renderer, liveTracks) {
    const metadata = Array.from(renderer?.captionTracks || []);
    const available = Array.from(liveTracks || []).filter(track => track.languageCode &&
      !track.translationLanguage && !track.translatedLanguage && track.kind !== 'translation');
    // Live options belong to the active audio track. Metadata fills missing
    // fields, or supplies initial choices before the captions module is ready.
    if (!available.length) {
      return metadata.map(track => ({
        languageCode: track.languageCode, displayName: captionLabel(track.name),
        kind: track.kind || '', vss_id: track.vssId, is_translateable: track.isTranslatable,
      }));
    }
    return available.map(track => {
      const raw = metadata.find(entry => sameCaptionSource(entry, track));
      if (!raw) return track;
      const canTranslate = track.is_translateable ?? track.isTranslatable ?? raw.isTranslatable;
      return {
        ...track,
        name: track.name || raw.name,
        is_translateable: raw.isTranslatable === false ? false : canTranslate,
      };
    });
  }

  function chooseCaption(tracks, languages) {
    const targets = languages == null ? [{ languageCode: 'zh-Hans', languageName: '中文（简体）' }] : Array.from(languages);
    const target = targets.find(lang => lang.languageCode?.toLowerCase() === 'zh-hans') ||
      targets.find(lang => languageGroup(lang) === 0);
    let choice;
    let bestRank = Infinity;
    for (const track of tracks) {
      const group = languageGroup(track);
      const translatable = track.is_translateable ?? track.isTranslatable ?? Boolean(languages?.length);
      if (group !== 0 && (!target || !translatable)) continue;
      const rank = group * 2 + Number(track.kind === 'asr');
      if (rank >= bestRank) continue;
      bestRank = rank;
      choice = { ...track };
      if (group !== 0) {
        choice.translationLanguage = { languageCode: target.languageCode, languageName: captionLabel(target.languageName) };
      }
    }
    return choice;
  }

  const pageWindow = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  function pageArgument(object) {
    return typeof cloneInto === 'function' ? cloneInto(object, pageWindow) : object;
  }

  function selectCaptions() {
    if (!player) return false;
    const element = pageWindow.document.getElementById('movie_player');
    const api = element?.wrappedJSObject || element;
    if (!api?.getOption || !api.setOption) return false;
    const response = api.getPlayerResponse?.();
    const responseId = response?.videoDetails?.videoId;
    const playingId = api.getVideoData?.()?.video_id;
    if ((!playingId && !responseId) || (playingId && playingId !== videoId) || (responseId && responseId !== videoId)) return false;

    const renderer = response?.captions?.playerCaptionsTracklistRenderer;
    const liveTracks = api.getOption('captions', 'tracklist', pageArgument({ includeAsr: true }));
    const liveLanguages = api.getOption('captions', 'translationLanguages');
    const languages = liveLanguages?.length ? liveLanguages : renderer?.translationLanguages;
    if ((!liveTracks?.length || !languages?.length) && !captionsModuleRequested) {
      api.loadModule?.('captions');
      captionsModuleRequested = true;
    }
    const choice = chooseCaption(captionTracks(renderer, liveTracks), languages);
    if (!choice) return false;

    const button = player.querySelector('.ytp-subtitles-button');
    if (button?.disabled || button?.getAttribute('aria-disabled') === 'true') return false;
    if (button?.getAttribute('aria-pressed') === 'false') {
      button.click();
      return false;
    }
    const current = api.getOption('captions', 'track');
    const translation = current?.translationLanguage || current?.translatedLanguage;
    if (sameCaptionSource(current, choice) && translation?.languageCode === choice.translationLanguage?.languageCode) return true;
    api.setOption('captions', 'track', pageArgument(choice));
    return false; // Confirm via the player before yielding control to the user.
  }

  function checkCaptions() {
    captionTimer = undefined;
    const checkingId = videoId;
    bindPlayer();
    if (checkingId !== videoId) return startCaptions();
    if (isShorts || !videoId || captionsSelected) return;
    if (inAd()) {
      captionTimer = setTimeout(checkCaptions, 1500);
      return;
    }
    try {
      captionsSelected = selectCaptions();
    } catch (error) {
      if (attemptsLeft === 1) console.debug('[YouTube 简体字幕]', error);
    }
    if (!captionsSelected && --attemptsLeft > 0) captionTimer = setTimeout(checkCaptions, 600);
  }

  function startCaptions() {
    if (isShorts || !videoId || captionsSelected || captionTimer !== undefined) return;
    attemptsLeft = 40;
    captionTimer = setTimeout(checkCaptions, 0);
  }

  function speedPopupFor(target) {
    const popup = target.closest?.(popupSelector);
    if (popup && player?.contains(popup)) return popup;
    const shortsPanel = target.closest?.(shortsPanelSelector);
    return shortsPanel && shortsPopups?.contains(shortsPanel) ? shortsPanel : null;
  }

  function handleSlider(event) {
    const target = event.target;
    if (!target.matches?.(sliderSelector) || !speedPopupFor(target)) return;

    // YouTube's range handlers use its own bounds and cached playback rate.
    // Let the browser move the native range, then apply its value ourselves.
    event.stopImmediatePropagation();
    if (event.type !== 'keydown') chooseRate(target.valueAsNumber, event.type === 'change');
  }

  document.addEventListener('click', (event) => {
    if (event.target.closest?.('.ytp-settings-button, ytd-shorts ytd-shorts-player-controls #menu-button')) {
      bindPlayer();
      scheduleRefresh();
    }
    const button = event.target.closest?.(incrementSelector);
    const popup = button && speedPopupFor(button);
    if (!popup || !video) return;

    const [minus, plus] = popup.querySelectorAll(incrementSelector);
    if (button !== minus && button !== plus) return;
    event.stopImmediatePropagation();
    const nextRate = video.playbackRate + (button === minus ? -buttonStep : buttonStep);
    const rounded = Math.round(nextRate * 100) / 100;
    chooseRate(Math.min(maxRate, Math.max(minRate, rounded)));
  }, true);
  document.addEventListener('input', handleSlider, true);
  document.addEventListener('change', handleSlider, true);
  document.addEventListener('keydown', (event) => {
    if (/^(ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|PageUp|PageDown)$/.test(event.key)) {
      handleSlider(event);
    }
  }, true);

  for (const type of ['loadedmetadata', 'playing', 'ratechange']) {
    document.addEventListener(type, (event) => {
      if (!event.target.matches?.('video.html5-main-video')) return;
      if (event.target !== video || type !== 'ratechange') bindPlayer();
      if (event.target !== video) return;
      if (type === 'loadedmetadata') needsRestore = true;
      if (type !== 'ratechange') startCaptions();
      scheduleRefresh();
    }, true);
  }

  function updatePage() {
    bindPlayer();
    scheduleRefresh();
    startCaptions();
  }
  for (const event of ['yt-navigate-finish', 'yt-page-data-updated', 'popstate']) {
    window.addEventListener(event, updatePage, true);
  }
  window.addEventListener('resize', scheduleRefresh);

  GM_registerMenuCommand('编辑 YouTube 倍速档位', () => {
    const text = window.prompt(`输入 1–${maxPresets} 个倍速（0.25–4，最多两位小数），用逗号分隔。清空后恢复默认档位。`, rates.join(', '));
    if (text === null) return;

    const nextRates = text.trim() ? text.split(/[,，]/).map(parseRate) : defaultRates;
    if (nextRates.length > maxPresets || !nextRates.every(isSupportedRate)) {
      window.alert(`请输入 1–${maxPresets} 个 0.25 到 4 之间的倍速，例如 0.5, 1, 1.5, 2, 3, 4。`);
      return;
    }
    rates = [...new Set(nextRates)].sort((a, b) => a - b);
    GM_setValue('presets', rates);
    scheduleRefresh();
  });

  updatePage();
})();
