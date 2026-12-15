(() => {
  "use strict";

  const config = window.RADIO_CONFIG || {};
  const MAX_RETRIES = 2;
  const CONNECT_TIMEOUT = 12000; // ms esperando señal antes de reintentar

  const DAY_SHORT = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  const DAY_LONG = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const MONTHS = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sept.", "oct.", "nov.", "dic."];

  const $ = (id) => document.getElementById(id);
  const el = {
    root: document.documentElement,
    name: $("radio-name"),
    brandName: $("brand-name"),
    liveChip: $("live-chip"),
    liveChipText: $("live-chip-text"),
    tagline: $("radio-tagline"),
    status: $("status"),
    verseText: $("verse-text"),
    verseRef: $("verse-ref"),
    play: $("play"),
    listenLabel: $("listen-label"),
    nowTitle: $("now-title"),
    volume: $("volume"),
    message: $("message"),
    sabbath: $("sabbath"),
    sabbathPre: $("sabbath-pre"),
    sabbathTitle: $("sabbath-title"),
    sabbathPost: $("sabbath-post"),
    sabbathDetail: $("sabbath-detail"),
    days: $("days"),
    programs: $("programs"),
    contact: $("contact"),
    contactLinks: $("contact-links"),
    caster: $("caster"),
    controls: $("controls"),
    focusSink: $("focus-sink"),
    share: $("compartir"),
    shareText: $("compartir-texto"),
    waShare: $("whatsapp-compartir"),
  };

  const audio = new Audio();
  audio.preload = "none";
  window.__radioAudio = audio; // para depurar desde la consola

  // En este mismo PC (localhost) se puede usar la señal de prueba
  const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
  const realStream = typeof config.stream === "string" ? config.stream.trim() : "";
  const caster = config.caster || {};
  const casterToken = typeof caster.publicToken === "string" ? caster.publicToken.trim() : "";
  const forceTest = isLocal && new URLSearchParams(location.search).has("prueba");
  const useTest = isLocal && !!config.testStream && (forceTest || (!realStream && !casterToken));
  const streamUrl = useTest ? config.testStream : realStream;
  const hasStream = streamUrl !== "";
  const useCaster = !hasStream && casterToken !== "";
  let wantPlaying = false;
  let retries = 0;
  let retryTimer = null;
  let watchdog = null;
  let selectedDay = new Date().getDay();
  let casterPlaying = false;
  let offCount = 0, failCount = 0;

  // ---------- Android (Capacitor): controles en la notificación y audio en segundo plano ----------
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const NativeMedia = isNative && window.Capacitor.registerPlugin
    ? window.Capacitor.registerPlugin("MediaSession")
    : null;
  const safe = (p) => { if (p && p.catch) p.catch((e) => console.warn("MediaSession:", e)); };

  // ---------- utilidades de tiempo ----------
  const pad = (n) => String(n).padStart(2, "0");
  const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const toMinutes = (s) => { const [h, m] = String(s).split(":").map(Number); return h * 60 + (m || 0); };

  function atTime(date, hm) {
    const d = new Date(date);
    const mins = toMinutes(hm);
    d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
    return d;
  }

  function addDays(date, n) {
    const d = new Date(date);
    d.setDate(d.getDate() + n);
    return d;
  }

  // Puesta de sol (algoritmo astronómico simplificado, precisión de 1–2 minutos)
  function sunset(date, lat, lng) {
    const rad = Math.PI / 180;
    const noon = new Date(date); noon.setHours(12, 0, 0, 0);
    const d = noon.valueOf() / 86400000 - 0.5 + 2440588 - 2451545;
    const lw = rad * -lng;
    const phi = rad * lat;
    const n = Math.round(d - 0.0009 - lw / (2 * Math.PI));
    const ds = 0.0009 + lw / (2 * Math.PI) + n;
    const M = rad * (357.5291 + 0.98560028 * ds);
    const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
    const L = M + C + rad * 102.9372 + Math.PI;
    const dec = Math.asin(Math.sin(rad * 23.4397) * Math.sin(L));
    const Jtransit = 2451545 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    const cosW = (Math.sin(rad * -0.833) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
    if (cosW < -1 || cosW > 1) return null; // regiones polares
    const w = Math.acos(cosW);
    const Jset = Jtransit + w / (2 * Math.PI);
    return new Date((Jset + 0.5 - 2440588) * 86400000);
  }

  function sabbathEdge(date) {
    const s = config.sabbath || {};
    if (typeof s.latitude === "number" && typeof s.longitude === "number") {
      const t = sunset(date, s.latitude, s.longitude);
      if (t) return t;
    }
    return atTime(date, s.fallbackTime || "18:00");
  }

  function formatDuration(ms) {
    const mins = Math.max(1, Math.round(ms / 60000));
    const days = Math.floor(mins / 1440);
    const hours = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    if (days >= 1) {
      const dPart = days === 1 ? "1 día" : `${days} días`;
      return hours ? `${dPart} y ${hours} ${hours === 1 ? "hora" : "horas"}` : dPart;
    }
    if (hours >= 1) return m ? `${hours} h ${m} min` : `${hours} ${hours === 1 ? "hora" : "horas"}`;
    return `${m} min`;
  }

  // ---------- el sábado ----------
  function sabbathInfo(now = new Date()) {
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const lastFriday = addDays(today, -((today.getDay() - 5 + 7) % 7));
    const start = sabbathEdge(lastFriday);
    const end = sabbathEdge(addDays(lastFriday, 1));
    if (now < start) return { during: false, start, end };
    if (now < end) return { during: true, start, end };
    const nextFriday = addDays(lastFriday, 7);
    return { during: false, start: sabbathEdge(nextFriday), end: sabbathEdge(addDays(nextFriday, 1)) };
  }

  function renderSabbath() {
    const now = new Date();
    const info = sabbathInfo(now);
    el.sabbath.dataset.sabbath = String(info.during);
    if (info.during) {
      el.sabbathPre.textContent = "Estamos en el día de reposo";
      el.sabbathTitle.textContent = "¡Feliz sábado!";
      el.sabbathPost.textContent = "";
      el.sabbathDetail.textContent = `Termina el sábado a las ${hhmm(info.end)}, con la puesta del sol.`;
    } else {
      el.sabbathPre.textContent = "Faltan";
      el.sabbathTitle.textContent = formatDuration(info.start - now);
      el.sabbathPost.textContent = "para el próximo sábado";
      const sameDay = info.start.toDateString() === now.toDateString();
      const when = sameDay
        ? "hoy viernes"
        : `el viernes ${info.start.getDate()} de ${MONTHS[info.start.getMonth()]}`;
      el.sabbathDetail.textContent = `Comienza ${when} a las ${hhmm(info.start)}, con la puesta del sol.`;
    }
  }

  // ---------- el cielo según la hora ----------
  function renderSky() {
    const now = new Date();
    const h = now.getHours() + now.getMinutes() / 60;
    let t = "night";
    if (h >= 5 && h < 7.5) t = "dawn";
    else if (h >= 7.5 && h < 17) t = "day";
    else if (h >= 17 && h < 19.5) t = "dusk";
    el.root.dataset.time = t;
  }

  // ---------- versículo del día ----------
  function renderVerse() {
    const verses = config.verses || [];
    if (!verses.length) { el.verseText.closest("section").hidden = true; return; }
    const start = new Date(new Date().getFullYear(), 0, 0);
    const dayOfYear = Math.floor((Date.now() - start) / 86400000);
    const v = verses[dayOfYear % verses.length];
    el.verseText.textContent = `«${v.text}»`;
    el.verseRef.textContent = v.ref;
  }

  // ---------- programación ----------
  function programsFor(day) {
    return (config.schedule || [])
      .filter((p) => (p.days || [p.day]).includes(day))
      .sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
  }

  function currentProgram(now = new Date()) {
    const mins = now.getHours() * 60 + now.getMinutes();
    return programsFor(now.getDay()).find((p) => mins >= toMinutes(p.start) && mins < toMinutes(p.end)) || null;
  }

  function renderDays() {
    const today = new Date().getDay();
    el.days.innerHTML = "";
    for (let i = 0; i < 7; i++) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "day";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(i === selectedDay));
      b.setAttribute("aria-label", DAY_LONG[i] + (i === today ? " (hoy)" : ""));
      if (i === 6) b.dataset.sabbath = "true";
      b.textContent = i === today ? "Hoy" : DAY_SHORT[i];
      b.addEventListener("click", () => { selectedDay = i; renderDays(); renderPrograms(); });
      el.days.appendChild(b);
    }
  }

  function renderPrograms() {
    const list = programsFor(selectedDay);
    const now = new Date();
    const current = selectedDay === now.getDay() ? currentProgram(now) : null;
    el.programs.innerHTML = "";
    if (!list.length) {
      const li = document.createElement("li");
      li.className = "programs-empty";
      li.textContent = `${config.defaultProgram || "Música cristiana"} durante todo el día.`;
      el.programs.appendChild(li);
      return;
    }
    list.forEach((p) => {
      const li = document.createElement("li");
      li.className = "program";
      li.dataset.now = String(p === current);
      li.innerHTML =
        '<span class="program-time"></span>' +
        '<span><span class="program-title"></span><span class="program-host"></span></span>';
      li.querySelector(".program-time").textContent = `${p.start} – ${p.end}`;
      const title = li.querySelector(".program-title");
      title.textContent = p.title;
      if (p === current) {
        const badge = document.createElement("span");
        badge.className = "program-live";
        badge.textContent = "Ahora";
        title.appendChild(badge);
      }
      li.querySelector(".program-host").textContent = p.host || "";
      el.programs.appendChild(li);
    });
  }

  function renderNow() {
    const p = currentProgram();
    const title = p ? p.title : (config.defaultProgram || "Música cristiana");
    if (el.nowTitle.textContent !== title) {
      el.nowTitle.textContent = title;
      updateMetadata();
    }
  }

  // ---------- contacto ----------
  function renderContact() {
    const links = [];
    if (config.whatsapp) {
      const text = encodeURIComponent("Hola, tengo una petición de oración:");
      links.push({ cls: "whatsapp", label: "Escribir por WhatsApp", href: `https://wa.me/${String(config.whatsapp).replace(/\D/g, "")}?text=${text}`,
        icon: '<path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.3 0 .5l-.4.6-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.1 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.7-.1l2 1c.3.1.5.2.5.3.1.2.1.7-.1 1.3z"/>' });
    }
    if (config.email) {
      links.push({ cls: "", label: "Enviar un correo", href: `mailto:${config.email}`,
        icon: '<path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm9 7.2L4.4 7H4v.6l8 5.5 8-5.5V7h-.4z"/>' });
    }
    if (config.facebook) {
      links.push({ cls: "", label: "Facebook", href: config.facebook,
        icon: '<path d="M14 8V6.5c0-.7.5-1 1-1h2V2h-3c-3 0-4 2-4 4.3V8H8v3.5h2V22h4V11.5h2.8l.4-3.5z"/>' });
    }
    if (!links.length) return;
    el.contact.hidden = false;
    el.contactLinks.innerHTML = "";
    links.forEach((l) => {
      const a = document.createElement("a");
      a.className = ("contact-link " + l.cls).trim();
      a.href = l.href;
      a.target = "_blank";
      a.rel = "noopener";
      a.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${l.icon}</svg>`;
      a.append(l.label);
      el.contactLinks.appendChild(a);
    });
  }

  // ---------- compartir ----------
  function setupShare() {
    const url = config.siteUrl || (location.origin + location.pathname);
    const NativeShare = isNative && window.Capacitor.registerPlugin ? window.Capacitor.registerPlugin("Share") : null;
    const text = `Escucha ${config.name || "la radio"}, radio cristiana en vivo:`;
    el.waShare.href = `https://wa.me/?text=${encodeURIComponent(text + " " + url)}`;
    el.share.addEventListener("click", async () => {
      if (NativeShare) {
        try { await NativeShare.share({ title: config.name, text, url, dialogTitle: "Compartir la radio" }); } catch (_) { /* cancelado */ }
        return;
      }
      if (navigator.share) {
        try { await navigator.share({ title: config.name, text, url }); } catch (_) { /* cancelado */ }
        return;
      }
      try {
        await navigator.clipboard.writeText(url);
        el.shareText.textContent = "Enlace copiado";
      } catch (_) {
        el.shareText.textContent = url;
      }
      setTimeout(() => { el.shareText.textContent = "Compartir el enlace"; }, 2600);
    });
  }

  // ---------- reproductor de Caster.fm (plan gratis) ----------
  function renderCaster() {
    el.root.dataset.mode = "caster";
    el.root.dataset.caster = "cargando";
    // El botón dorado solo se ve: el toque lo recibe el botón de Caster.fm que está debajo
    el.play.tabIndex = -1;
    el.play.setAttribute("aria-hidden", "true");
    el.listenLabel.textContent = "Conectando con la radio…";

    const box = document.createElement("div");
    box.className = "cstrEmbed";
    const attrs = {
      "data-type": "newStreamPlayer",
      "data-publicToken": casterToken,
      "data-theme": "dark",
      "data-color": "E2B867",
      "data-channelId": typeof caster.channelId === "string" ? caster.channelId.trim() : "",
      "data-rendered": "false",
    };
    Object.entries(attrs).forEach(([k, v]) => box.setAttribute(k, v));
    // Caster.fm exige estos enlaces (quedan ocultos); sin ellos no carga el reproductor
    ["Shoutcast Hosting", "Stream Hosting", "Radio Server Hosting"].forEach((t) => {
      const a = document.createElement("a");
      a.href = "https://www.caster.fm";
      a.textContent = t;
      box.appendChild(a);
    });
    // Del reproductor de Caster.fm solo se deja ver su botón PLAY (el resto queda recortado)
    const crop = document.createElement("div");
    crop.className = "caster-crop";
    crop.appendChild(box);
    el.caster.appendChild(crop);
    el.caster.hidden = false;
    watchCasterFrame();
    checkCasterLive();
    setInterval(checkCasterLive, 30000);

    loadCasterScript(1);
  }

  // El script de Caster.fm se reintenta: algunas conexiones cortan la primera petición
  function loadCasterScript(attempt) {
    const s = document.createElement("script");
    s.src = "https://cdn.cloud.caster.fm/widgets/embed.js" + (attempt > 1 ? `?r=${attempt}` : "");
    s.async = true;
    s.onerror = () => {
      s.remove();
      if (attempt < 4) { setTimeout(() => loadCasterScript(attempt + 1), 2500 * attempt); return; }
      showMessage("No se pudo cargar el botón de la radio. Revisa tu conexión a internet y recarga la página.", "error");
    };
    document.body.appendChild(s);
  }

  // Cuando aparece el reproductor de Caster.fm, el botón dorado deja de girar
  function watchCasterFrame() {
    const ready = (frame) => {
      frame.title = "Reproductor de la radio";
      const done = () => { delete el.root.dataset.caster; };
      frame.addEventListener("load", done, { once: true });
      setTimeout(done, 6000);
    };
    const found = el.caster.querySelector("iframe");
    if (found) { ready(found); return; }
    const mo = new MutationObserver(() => {
      const f = el.caster.querySelector("iframe");
      if (f) { mo.disconnect(); ready(f); }
    });
    mo.observe(el.caster, { childList: true, subtree: true });
  }

  // El toque llega al reproductor de Caster.fm (otra página dentro de la nuestra).
  // Lo notamos porque la página pierde el foco justo cuando el dedo o el ratón está sobre el botón.
  let lastPointer = { x: -1e4, y: -1e4, touch: false };
  window.addEventListener("pointermove", (e) => { lastPointer = { x: e.clientX, y: e.clientY, touch: e.pointerType === "touch" }; }, { passive: true });
  window.addEventListener("pointerdown", (e) => { lastPointer = { x: e.clientX, y: e.clientY, touch: e.pointerType === "touch" }; }, { passive: true });
  const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
  window.addEventListener("blur", () => {
    if (!useCaster) return;
    setTimeout(() => {
      const frame = el.caster.querySelector("iframe");
      if (!frame || document.activeElement !== frame) return;
      const r = el.controls.getBoundingClientRect();
      const m = 28;
      const hovering = el.controls.matches(":hover");
      const near = hovering || (lastPointer.x >= r.left - m && lastPointer.x <= r.right + m && lastPointer.y >= r.top - m && lastPointer.y <= r.bottom + m);
      if (!near && !coarsePointer && !lastPointer.touch) return; // llegó con el teclado
      casterPressed();
      // devolvemos el foco a la página para notar el siguiente toque
      setTimeout(() => el.focusSink.focus({ preventScroll: true }), 300);
    }, 0);
  });

  function casterPressed() {
    if (el.root.dataset.live === "off") {
      casterPlaying = false;
      setState("idle");
      showMessage("La radio está fuera del aire en este momento. Vuelve a intentarlo cuando estemos en vivo.");
      return;
    }
    showMessage("");
    casterPlaying = !casterPlaying;
    setState(casterPlaying ? "playing" : "paused");
  }

  // "En vivo" o "Fuera del aire", según el servidor de Caster.fm (cada 30 s)
  async function checkCasterLive() {
    if (!caster.server || !caster.mount) {
      el.listenLabel.textContent = "Pulsa PLAY para escuchar en vivo";
      return;
    }
    let live = false, answered = false;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 12000);
      const res = await fetch(`https://${caster.server}/admin/publicstats.json`, { cache: "no-store", signal: ctrl.signal });
      const text = await res.text();
      clearTimeout(t);
      answered = res.ok;
      live = res.ok && text.includes(`"${caster.mount}"`);
    } catch (_) { live = false; } // servidor apagado, o internet lento o cortado
    // Con internet malo una consulta puede fallar aunque la radio siga sonando:
    // solo se da por apagada tras dos respuestas seguidas, o tres fallos seguidos
    if (live) { offCount = 0; failCount = 0; }
    else if (answered) offCount++;
    else failCount++;
    if (!live && offCount < 2 && failCount < 3 && el.root.dataset.live === "on") {
      if (!answered) setTimeout(checkCasterLive, 8000);
      return;
    }
    el.root.dataset.live = live ? "on" : "off";
    if (!live && casterPlaying && offCount >= 2) { casterPlaying = false; setState("idle"); }
    if (!casterPlaying) {
      el.listenLabel.textContent = live ? "En vivo. Pulsa el botón para escuchar" : "Fuera del aire en este momento";
    }
    setChip(live ? "on" : "off", live ? "En vivo" : "Fuera del aire");
  }

  // Indicador de la cabecera
  function setChip(live, text) {
    el.liveChip.dataset.live = live;
    el.liveChipText.textContent = text;
  }

  // ---------- estado del reproductor ----------

  function setState(state) {
    el.root.dataset.state = state;
    el.status.dataset.state = state;
    const active = state === "playing" || state === "loading";
    el.play.setAttribute("aria-label", active ? "Pausar" : "Escuchar en vivo");
    el.listenLabel.textContent =
      state === "soon" ? "Pronto al aire" :
      state === "loading" ? "Conectando…" :
      state === "playing" ? "Sonando en vivo" :
      state === "paused" ? "En pausa. Pulsa para seguir escuchando" :
      state === "error" ? "Sin señal" :
      useCaster ? (el.root.dataset.live === "on" ? "En vivo. Pulsa el botón para escuchar" : "Fuera del aire en este momento") :
      "Escuchar en vivo";
    if (!useCaster) {
      setChip(state === "playing" ? "on" : "off",
        state === "soon" ? "Pronto al aire" :
        state === "playing" ? "En vivo" :
        state === "error" ? "Sin señal" : "En línea");
    }

    const ms = active ? "playing" : (state === "idle" || state === "soon" ? "none" : "paused");
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = ms;
    if (NativeMedia) safe(NativeMedia.setPlaybackState({ playbackState: ms }));
  }

  function showMessage(text, kind) {
    if (!text) { el.message.hidden = true; return; }
    el.message.textContent = text;
    el.message.dataset.kind = kind || "info";
    el.message.hidden = false;
  }

  function updateMetadata() {
    const artwork = [{ src: new URL("icons/icon-512.png", location.href).href, sizes: "512x512", type: "image/png" }];
    const meta = { title: el.nowTitle.textContent || config.name, artist: config.name, album: config.tagline || "", artwork };
    if ("mediaSession" in navigator && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata(meta);
    if (NativeMedia) safe(NativeMedia.setMetadata(meta));
  }

  // ---------- reproducción ----------
  function armWatchdog() {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      if (wantPlaying && el.root.dataset.state === "loading") handleFailure();
    }, CONNECT_TIMEOUT);
  }

  function start() {
    clearTimeout(retryTimer);
    showMessage("");
    if (!hasStream) return;

    if (!/^https:\/\//i.test(streamUrl) && location.protocol === "https:") {
      wantPlaying = false;
      setState("error");
      showMessage("La dirección de la radio empieza por http://. Necesita empezar por https:// para que suene.", "error");
      return;
    }

    wantPlaying = true;
    setState("loading");
    armWatchdog();
    audio.src = streamUrl; // siempre recargamos para volver al directo
    const p = audio.play();
    if (p && p.catch) {
      p.catch((err) => {
        if (err && err.name === "NotAllowedError") {
          wantPlaying = false;
          setState("paused");
          showMessage("Pulsa el botón dorado para empezar a escuchar.");
        } else if (err && err.name !== "AbortError") {
          handleFailure();
        }
      });
    }
  }

  function stop() {
    wantPlaying = false;
    clearTimeout(retryTimer);
    clearTimeout(watchdog);
    audio.pause();
    audio.removeAttribute("src"); // soltamos la conexión para no gastar datos
    audio.load();
    setState("paused");
  }

  function toggle() {
    if (!hasStream) return;
    if (wantPlaying) stop(); else { retries = 0; start(); }
  }

  function handleFailure() {
    clearTimeout(watchdog);
    if (!wantPlaying) return;
    if (retries < MAX_RETRIES) {
      retries += 1;
      setState("loading");
      retryTimer = setTimeout(start, 1500 * retries);
      return;
    }
    wantPlaying = false;
    setState("error");
    showMessage("No hay señal en este momento. Puede que la radio no esté transmitiendo ahora o que tu conexión falle. Inténtalo de nuevo en unos minutos.", "error");
  }

  audio.addEventListener("playing", () => {
    retries = 0;
    clearTimeout(watchdog);
    showMessage("");
    setState("playing");
  });
  audio.addEventListener("waiting", () => {
    if (wantPlaying) { setState("loading"); armWatchdog(); }
  });
  audio.addEventListener("error", () => { if (wantPlaying && audio.getAttribute("src")) handleFailure(); });
  audio.addEventListener("ended", () => { if (wantPlaying) handleFailure(); });
  audio.addEventListener("pause", () => {
    // Pausa desde fuera (auriculares desconectados, otra app, etc.)
    if (wantPlaying && el.root.dataset.state === "playing" && !audio.ended && !audio.error) {
      wantPlaying = false;
      setState("paused");
    }
  });

  // ---------- controles ----------
  el.play.addEventListener("click", toggle);
  el.volume.addEventListener("input", () => {
    audio.volume = parseFloat(el.volume.value);
    try { localStorage.setItem("radio.volume", String(audio.volume)); } catch (_) { /* sin almacenamiento */ }
  });
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && !e.target.closest("button, input, textarea, a")) { e.preventDefault(); toggle(); }
  });

  // El sonido de Caster.fm sale de su reproductor: para cortarlo se vuelve a cargar
  function stopCaster() {
    const frame = el.caster.querySelector("iframe");
    if (frame) frame.src = frame.src;
    casterPlaying = false;
    setState("paused");
  }

  const actions = {
    play: () => { if (!useCaster && !wantPlaying) toggle(); },
    pause: () => { if (useCaster) { if (casterPlaying) stopCaster(); } else if (wantPlaying) stop(); },
    stop: () => { if (useCaster) { if (casterPlaying) stopCaster(); } else if (wantPlaying) stop(); },
  };
  if ("mediaSession" in navigator) {
    Object.entries(actions).forEach(([a, fn]) => {
      try { navigator.mediaSession.setActionHandler(a, fn); } catch (_) { /* no soportada */ }
    });
  }
  if (NativeMedia) Object.entries(actions).forEach(([action, fn]) => safe(NativeMedia.setActionHandler({ action }, fn)));

  // ---------- arranque ----------
  document.title = config.name || "Radio";
  el.name.textContent = config.name || "Radio";
  el.brandName.textContent = config.name || "Radio";
  if (config.tagline) el.tagline.textContent = config.tagline;

  let savedVol = NaN;
  try { savedVol = parseFloat(localStorage.getItem("radio.volume")); } catch (_) { /* sin almacenamiento */ }
  audio.volume = Number.isFinite(savedVol) ? savedVol : 0.9;
  el.volume.value = String(audio.volume);

  renderSky();
  renderVerse();
  renderSabbath();
  renderDays();
  renderPrograms();
  renderNow();
  renderContact();
  setupShare();
  updateMetadata();

  if (useCaster) {
    setState("idle");
    renderCaster();
  } else if (hasStream) {
    setState("idle");
    if (useTest) showMessage("Modo de prueba: esta página escucha lo que Mixxx transmite desde este PC. Activa la transmisión en Mixxx y pulsa el botón dorado.");
  } else {
    setState("soon");
    el.play.disabled = true;
    showMessage("Muy pronto podrás escuchar la radio aquí, en vivo.");
    console.info("Radio: falta la dirección del stream en js/config.js (campo stream).");
  }

  // Refrescar cada minuto: cuenta atrás del sábado, programa actual, color del cielo
  setInterval(() => {
    renderSky();
    renderSabbath();
    renderNow();
    if (selectedDay === new Date().getDay()) renderPrograms();
  }, 60000);

  // Sin internet: se avisa, y al volver la conexión se recarga el botón de la radio
  window.addEventListener("offline", () => {
    showMessage("Sin conexión a internet. La radio volverá cuando se recupere la señal.", "error");
  });
  window.addEventListener("online", () => {
    showMessage("");
    if (!useCaster) return;
    const frame = el.caster.querySelector("iframe");
    if (!frame) loadCasterScript(1);
    else if (!casterPlaying) frame.src = frame.src;
    checkCasterLive();
  });

  // Android: el botón «atrás» no cierra la app, la manda al fondo para que la radio siga sonando
  if (isNative && window.Capacitor.registerPlugin) {
    const NativeApp = window.Capacitor.registerPlugin("App");
    safe(NativeApp.addListener("backButton", ({ canGoBack }) => {
      if (canGoBack) history.back(); else safe(NativeApp.minimizeApp());
    }));
  }

  // El paisaje 3D se carga después del botón de la radio, para que la radio tenga prioridad.
  // Con internet muy lento (2G) o con «ahorro de datos», se queda la foto del atardecer.
  function loadScene() {
    const c = navigator.connection;
    const slow = !isNative && c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ""));
    if (slow || !document.getElementById("escena")) return;
    let started = false;
    const go = () => {
      if (started) return;
      started = true;
      import("./escena.js").catch(() => el.root.classList.add("sin-3d"));
    };
    if (isNative) { go(); return; }   // en la APK el paisaje va dentro de la app: no gasta datos
    const soon = () => ("requestIdleCallback" in window ? requestIdleCallback(go, { timeout: 2500 }) : setTimeout(go, 500));
    if (document.readyState === "complete") soon(); else window.addEventListener("load", soon, { once: true });
    setTimeout(go, 9000);   // si Caster.fm tarda mucho en cargar, no se espera más
  }
  loadScene();

  // Modo sin conexión para la interfaz (solo en la web, no en la APK).
  // Se activa al terminar de cargar, para no competir con la radio en la primera visita.
  if ("serviceWorker" in navigator && !isNative && location.protocol.startsWith("http")) {
    const register = () => navigator.serviceWorker.register("sw.js").catch(() => {});
    if (document.readyState === "complete") register(); else window.addEventListener("load", register, { once: true });
  }
})();
