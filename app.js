let playToken = 0;
  let switchTimer = null;

  function destroyEngines() {
    clearTimeout(switchTimer);
    if (hlsInstance) {
      try { hlsInstance.stopLoad(); hlsInstance.detachMedia(); hlsInstance.destroy(); } catch (_) {}
      hlsInstance = null;
    }
    if (mpegtsPlayer) {
      try { mpegtsPlayer.pause(); mpegtsPlayer.unload(); mpegtsPlayer.detachMediaElement(); mpegtsPlayer.destroy(); } catch (_) {}
      mpegtsPlayer = null;
    }
    const v = $('tvVideo');
    if (v) {
      v.onerror = null;
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
  }

  function getAltUrl(url) {
    if (/\.m3u8(\?|$)/i.test(url)) return url.replace(/\.m3u8(\?|$)/i, '.ts$1');
    if (/\.ts(\?|$)/i.test(url)) return url.replace(/\.ts(\?|$)/i, '.m3u8$1');
    return null;
  }

  function attachStream(url, isLive, isFallback = false) {
    const token = ++playToken;
    destroyEngines();

    // Small 200ms gap so IPTV server releases the previous channel connection cleanly
    switchTimer = setTimeout(() => {
      if (token !== playToken) return;
      const v = $('tvVideo');
      const low = url.toLowerCase();

      const tryFallback = () => {
        if (token !== playToken) return;
        if (!isFallback && isLive) {
          const alt = getAltUrl(url);
          if (alt) return attachStream(alt, isLive, true);
        }
        toast(t('playbackError'));
      };

      // 1. HLS (.m3u8) via hls.js
      if (low.includes('.m3u8') && window.Hls && window.Hls.isSupported()) {
        hlsInstance = new window.Hls({
          enableWorker: true,
          lowLatencyMode: false,
          maxBufferLength: 20,
          manifestLoadingTimeOut: 10000,
          levelLoadingTimeOut: 10000
        });
        hlsInstance.loadSource(url);
        hlsInstance.attachMedia(v);
        hlsInstance.on(window.Hls.Events.MANIFEST_PARSED, () => {
          if (token === playToken) v.play().catch(() => {});
        });
        hlsInstance.on(window.Hls.Events.ERROR, (_, data) => {
          if (token !== playToken) return;
          if (data.fatal) {
            if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) hlsInstance.recoverMediaError();
            else tryFallback();
          }
        });
        return;
      }

      // 2. MPEG-TS (.ts) via mpegts.js
      if (low.includes('.ts') && window.mpegts && window.mpegts.isSupported()) {
        mpegtsPlayer = window.mpegts.createPlayer({
          type: 'mpegts',
          isLive: isLive,
          url: url
        }, {
          enableWorker: true,
          enableStashBuffer: true,
          stashInitialSize: 256,
          lazyLoadMaxDuration: 180,
          seekType: 'range'
        });
        mpegtsPlayer.attachMediaElement(v);
        mpegtsPlayer.load();
        mpegtsPlayer.play().catch(() => {});
        mpegtsPlayer.on(window.mpegts.Events.ERROR, () => tryFallback());
        return;
      }

      // 3. Direct HTML5 Video (MP4 / MKV / Fallback)
      v.src = url;
      v.onerror = () => tryFallback();
      v.play().catch(() => {});
    }, 200);
  }
