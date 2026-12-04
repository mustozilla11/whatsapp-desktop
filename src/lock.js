(function() {
    console.log("[WA Desktop] Kilit ve Bildirim modülü başlatılıyor...");

    // === 1. BİLDİRİM VE GİZLİLİK MODÜLÜ (Notification Privacy Hook) ===
    let lastNotifTime = 0;
    function triggerNativeNotification(sender) {
        const now = Date.now();
        if (now - lastNotifTime < 1000) return; // Çok sık tetiklenmeyi engelle (debounce)
        lastNotifTime = now;

        const prevTitle = document.title;
        // Rust tarafına sender bilgisini başlık üzerinden iletiyoruz (mesaj gövdesi tamamen silinir)
        document.title = "__WA_NOTIF__:" + sender;
        setTimeout(() => {
            if (document.title.startsWith("__WA_NOTIF__")) {
                document.title = prevTitle;
            }
        }, 150);
    }

    try {
        // HTML5 Notification API'sini kancala (Hook)
        if (window.Notification) {
            window.Notification.permission = "granted";
            window.Notification.requestPermission = function() {
                return Promise.resolve("granted");
            };

            function SafeNotification(title, options) {
                // title = Gönderen kişi veya grup adı
                const sender = (title || "").trim() || "Yeni Mesaj";
                // Mesaj içeriğini (options.body) kasıtlı olarak göndermiyoruz! Sadece gönderen:
                triggerNativeNotification(sender);

                return {
                    close: function() {},
                    addEventListener: function() {},
                    removeEventListener: function() {},
                    dispatchEvent: function() { return false; }
                };
            }
            SafeNotification.permission = "granted";
            SafeNotification.requestPermission = function() {
                return Promise.resolve("granted");
            };
            window.Notification = SafeNotification;
        }

        // ServiceWorker bildirimlerini de kancala
        if (window.ServiceWorkerRegistration && window.ServiceWorkerRegistration.prototype) {
            window.ServiceWorkerRegistration.prototype.showNotification = function(title, options) {
                const sender = (title || "").trim() || "Yeni Mesaj";
                triggerNativeNotification(sender);
                return Promise.resolve();
            };
        }
    } catch (e) {
        console.error("[WA Desktop] Bildirim kancalama hatası:", e);
    }

    // === 2. KİLİT EKRANI MODÜLÜ (App Lock) ===
    // Saf JS SHA-256: crypto.subtle olmayan ortamlarda bile (about:blank, yerel sayfa vb.) kesin çalışır
    function sha256(str) {
        const utf8 = new TextEncoder().encode(str);
        const words = [];
        for (let i = 0; i < utf8.length; i++) {
            words[i >> 2] |= utf8[i] << (24 - (i % 4) * 8);
        }
        const bitLen = utf8.length * 8;
        words[bitLen >> 5] |= 0x80 << (24 - (bitLen % 32));
        words[(((bitLen + 64) >> 9) << 4) + 15] = bitLen;

        const K = [
            0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
            0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
            0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
            0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
            0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
            0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
            0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
            0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
        ];
        const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
        const w = new Array(64);

        for (let i = 0; i < words.length; i += 16) {
            let [a, b, c, d, e, f, g, h] = H;
            for (let t = 0; t < 64; t++) {
                if (t < 16) {
                    w[t] = words[i + t] | 0;
                } else {
                    const s0 = ((w[t - 15] >>> 7) | (w[t - 15] << 25)) ^ ((w[t - 15] >>> 18) | (w[t - 15] << 14)) ^ (w[t - 15] >>> 3);
                    const s1 = ((w[t - 2] >>> 17) | (w[t - 2] << 15)) ^ ((w[t - 2] >>> 19) | (w[t - 2] << 13)) ^ (w[t - 2] >>> 10);
                    w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
                }
                const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
                const ch = (e & f) ^ (~e & g);
                const temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
                const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
                const maj = (a & b) ^ (a & c) ^ (b & c);
                const temp2 = (S0 + maj) | 0;
                h = g; g = f; f = e; e = (d + temp1) | 0;
                d = c; c = b; b = a; a = (temp1 + temp2) | 0;
            }
            H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
            H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
        }
        return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
    }

    function createOverlay() {
        if (document.getElementById('wa-desktop-lock-root')) return;

        const style = document.createElement('style');
        style.id = 'wa-desktop-lock-style';
        style.textContent = `
            /* WebKitGTK Akıcılık ve GPU Katman Optimizasyonu */
            * {
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
            }
            #pane-side, #main, [data-testid="conversation-panel-messages"] {
                transform: translateZ(0);
                will-change: transform;
            }
            #wa-desktop-lock-root {
                position: fixed;
                inset: 0;
                width: 100vw;
                height: 100vh;
                background-color: #111b21;
                color: #e9edef;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                z-index: 2147483647;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                user-select: none;
            }
            .wa-lock-card {
                background: #202c33;
                padding: 40px 32px;
                border-radius: 16px;
                box-shadow: 0 10px 30px rgba(0,0,0,0.6);
                display: flex;
                flex-direction: column;
                align-items: center;
                width: 320px;
                max-width: 90vw;
                text-align: center;
            }
            .wa-lock-icon {
                font-size: 48px;
                margin-bottom: 16px;
            }
            .wa-lock-title {
                font-size: 20px;
                font-weight: 600;
                margin-bottom: 8px;
                color: #e9edef;
            }
            .wa-lock-desc {
                font-size: 13px;
                color: #8696a0;
                margin-bottom: 24px;
                line-height: 1.4;
            }
            .wa-lock-input {
                width: 100%;
                background: #111b21;
                border: 1px solid #2a3942;
                border-radius: 8px;
                padding: 12px 16px;
                font-size: 18px;
                color: #e9edef;
                text-align: center;
                letter-spacing: 4px;
                outline: none;
                margin-bottom: 12px;
                box-sizing: border-box;
                transition: border-color 0.2s;
            }
            .wa-lock-input:focus {
                border-color: #00a884;
            }
            .wa-lock-btn {
                width: 100%;
                background: #00a884;
                color: #111b21;
                font-weight: 600;
                font-size: 15px;
                padding: 12px;
                border: none;
                border-radius: 8px;
                cursor: pointer;
                transition: background 0.2s;
                margin-top: 6px;
            }
            .wa-lock-btn:hover {
                background: #06cf9c;
            }
            .wa-lock-error {
                color: #f15c6d;
                font-size: 12px;
                margin-top: 8px;
                min-height: 16px;
            }
            .wa-lock-sublink {
                color: #53bdeb;
                font-size: 12px;
                margin-top: 18px;
                cursor: pointer;
                text-decoration: underline;
            }
            @keyframes wa-shake {
                0%, 100% { transform: translateX(0); }
                20%, 60% { transform: translateX(-8px); }
                40%, 80% { transform: translateX(8px); }
            }
            .wa-shake-anim {
                animation: wa-shake 0.3s ease-in-out;
            }
        `;
        document.documentElement.appendChild(style);

        const root = document.createElement('div');
        root.id = 'wa-desktop-lock-root';
        root.innerHTML = `
            <form class="wa-lock-card" id="wa-lock-card" autocomplete="off">
                <div class="wa-lock-icon">🔒</div>
                <div class="wa-lock-title" id="wa-lock-title">WhatsApp Kilitli</div>
                <div class="wa-lock-desc" id="wa-lock-desc">Devam etmek için PIN kodunuzu girin.</div>
                <input type="password" id="wa-lock-input" class="wa-lock-input" maxlength="20" placeholder="••••" autocomplete="off" />
                <button type="submit" id="wa-lock-btn" class="wa-lock-btn">Kilidi Aç</button>
                <div id="wa-lock-error" class="wa-lock-error"></div>
                <div id="wa-lock-sublink" class="wa-lock-sublink">PIN Değiştir / Kaldır</div>
            </form>
        `;
        document.documentElement.appendChild(root);

        const input = root.querySelector('#wa-lock-input');
        const btn = root.querySelector('#wa-lock-btn');
        const err = root.querySelector('#wa-lock-error');
        const title = root.querySelector('#wa-lock-title');
        const desc = root.querySelector('#wa-lock-desc');
        const card = root.querySelector('#wa-lock-card');
        const sublink = root.querySelector('#wa-lock-sublink');

        let mode = 'unlock'; // 'unlock', 'set_new', 'confirm_new', 'change_old', 'change_choice'
        let tempNewPin = '';

        function updateUI() {
            err.textContent = '';
            input.value = '';
            const savedHash = localStorage.getItem('wa_lock_pin_hash');

            if (!savedHash) {
                mode = 'set_new';
                title.textContent = 'PIN Belirleyin';
                desc.textContent = 'WhatsApp güvenliği için 4-6 haneli bir PIN kodu girin.';
                btn.textContent = 'İleri';
                sublink.style.display = 'none';
                input.style.display = 'block';
            } else if (mode === 'unlock') {
                title.textContent = 'WhatsApp Kilitli';
                desc.textContent = 'Devam etmek için PIN kodunuzu girin.';
                btn.textContent = 'Kilidi Aç';
                sublink.style.display = 'block';
                sublink.textContent = 'PIN Değiştir / Kaldır';
                input.style.display = 'block';
            }
            setTimeout(() => input.focus(), 60);
        }

        function handleSubmit() {
            try {
                err.textContent = '';
                const val = input.value.trim();

                if (mode === 'change_choice') {
                    input.style.display = 'block';
                    mode = 'set_new';
                    updateUI();
                    return;
                }

                if (!val) {
                    shake('Lütfen PIN kodunu girin.');
                    return;
                }

                const savedHash = localStorage.getItem('wa_lock_pin_hash');

                if (mode === 'unlock') {
                    if (!savedHash) {
                        sessionStorage.setItem('wa_is_locked', 'false');
                        root.style.display = 'none';
                        return;
                    }
                    const hash = sha256(val);
                    if (hash === savedHash) {
                        sessionStorage.setItem('wa_is_locked', 'false');
                        root.style.display = 'none';
                        input.value = '';
                    } else {
                        shake('Hatalı PIN kodu!');
                    }
                } else if (mode === 'set_new') {
                    if (val.length < 4) {
                        shake('PIN en az 4 karakter olmalıdır.');
                        return;
                    }
                    tempNewPin = val;
                    mode = 'confirm_new';
                    title.textContent = 'PIN Tekrarı';
                    desc.textContent = 'Belirlediğiniz PIN kodunu onaylamak için tekrar girin.';
                    btn.textContent = 'Kaydet ve Kilidi Aç';
                    input.value = '';
                    input.focus();
                } else if (mode === 'confirm_new') {
                    if (val !== tempNewPin) {
                        shake('PIN kodları eşleşmedi! Tekrar deneyin.');
                        mode = 'set_new';
                        updateUI();
                        return;
                    }
                    const hash = sha256(val);
                    localStorage.setItem('wa_lock_pin_hash', hash);
                    sessionStorage.setItem('wa_is_locked', 'false');
                    root.style.display = 'none';
                    input.value = '';
                    tempNewPin = '';
                } else if (mode === 'change_old') {
                    const hash = sha256(val);
                    if (hash === savedHash) {
                        mode = 'change_choice';
                        title.textContent = 'PIN Yönetimi';
                        desc.textContent = 'PIN kodunu değiştirmek mi yoksa kilidi tamamen kaldırmak mı istiyorsunuz?';
                        btn.textContent = 'Yeni PIN Belirle';
                        sublink.style.display = 'block';
                        sublink.textContent = 'Kilidi Tamamen Kaldır';
                        input.style.display = 'none';
                    } else {
                        shake('Mevcut PIN hatalı!');
                    }
                }
            } catch (ex) {
                shake('Hata: ' + (ex && ex.message ? ex.message : ex));
            }
        }

        function shake(msg) {
            err.textContent = msg;
            card.classList.remove('wa-shake-anim');
            void card.offsetWidth;
            card.classList.add('wa-shake-anim');
            input.focus();
        }

        card.addEventListener('submit', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleSubmit();
        });

        // WhatsApp Web'in global kısayol dinleyicilerinin kilit ekranındaki tuşları yutmasını engelle
        ['keydown', 'keypress', 'keyup'].forEach((evtName) => {
            root.addEventListener(evtName, (e) => {
                e.stopPropagation();
                if (evtName === 'keydown' && (e.key === 'Enter' || e.code === 'NumpadEnter')) {
                    e.preventDefault();
                    handleSubmit();
                }
            });
        });

        sublink.addEventListener('click', (e) => {
            e.stopPropagation();
            if (mode === 'change_choice') {
                localStorage.removeItem('wa_lock_pin_hash');
                sessionStorage.setItem('wa_is_locked', 'false');
                root.style.display = 'none';
                return;
            }
            mode = 'change_old';
            input.style.display = 'block';
            title.textContent = 'Mevcut PIN';
            desc.textContent = 'Değiştirmek veya kaldırmak için lütfen mevcut PIN kodunuzu girin.';
            btn.textContent = 'Doğrula';
            sublink.style.display = 'none';
            input.value = '';
            input.focus();
        });

        window.__waLock = function() {
            sessionStorage.setItem('wa_is_locked', 'true');
            mode = 'unlock';
            updateUI();
            root.style.display = 'flex';
        };

        window.__waChangePin = function() {
            root.style.display = 'flex';
            const savedHash = localStorage.getItem('wa_lock_pin_hash');
            if (savedHash) {
                mode = 'change_old';
                input.style.display = 'block';
                title.textContent = 'Mevcut PIN';
                desc.textContent = 'PIN değiştirmek için mevcut PIN kodunuzu girin.';
                btn.textContent = 'Doğrula';
                sublink.style.display = 'none';
                input.value = '';
                input.focus();
            } else {
                mode = 'set_new';
                updateUI();
            }
        };

        const isLocked = sessionStorage.getItem('wa_is_locked');
        const hasHash = localStorage.getItem('wa_lock_pin_hash');
        if (hasHash && isLocked !== 'false') {
            root.style.display = 'flex';
            updateUI();
        } else {
            root.style.display = 'none';
        }
    }

    // === 3. TARAYICI LİNK ÖZELLİKLERİ (Önizleme, Sağ Tık Menü, Kopyalama) ===
    function initBrowserLinkFeatures() {
        if (document.getElementById('wa-link-preview')) return;

        const linkStyle = document.createElement('style');
        linkStyle.id = 'wa-link-browser-style';
        linkStyle.textContent = `
            #wa-link-preview {
                position: fixed;
                bottom: 10px;
                left: 10px;
                max-width: 65vw;
                background: rgba(32, 44, 51, 0.96);
                color: #d1d7db;
                border: 1px solid #2a3942;
                border-radius: 6px;
                padding: 5px 10px;
                font-size: 12px;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                z-index: 2147483640;
                pointer-events: none;
                box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
                display: none;
            }
            #wa-link-menu {
                position: fixed;
                background: #233138;
                border: 1px solid #2a3942;
                border-radius: 8px;
                padding: 6px 0;
                min-width: 205px;
                box-shadow: 0 6px 22px rgba(0, 0, 0, 0.55);
                z-index: 2147483645;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                display: none;
                user-select: none;
            }
            .wa-link-menu-url {
                padding: 6px 14px;
                font-size: 11px;
                color: #8696a0;
                max-width: 280px;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                border-bottom: 1px solid #2a3942;
                margin-bottom: 4px;
            }
            .wa-link-menu-item {
                padding: 9px 14px;
                font-size: 13px;
                color: #e9edef;
                cursor: pointer;
                display: flex;
                align-items: center;
                gap: 8px;
                transition: background 0.12s;
            }
            .wa-link-menu-item:hover {
                background: #182229;
            }
            #wa-link-toast {
                position: fixed;
                bottom: 24px;
                left: 50%;
                transform: translateX(-50%);
                background: #00a884;
                color: #111b21;
                font-weight: 600;
                font-size: 13px;
                padding: 8px 16px;
                border-radius: 20px;
                box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
                z-index: 2147483646;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                display: none;
                pointer-events: none;
            }
        `;
        document.documentElement.appendChild(linkStyle);

        const preview = document.createElement('div');
        preview.id = 'wa-link-preview';
        document.documentElement.appendChild(preview);

        const menu = document.createElement('div');
        menu.id = 'wa-link-menu';
        menu.innerHTML = `
            <div class="wa-link-menu-url" id="wa-link-menu-url"></div>
            <div class="wa-link-menu-item" id="wa-link-open">🌐 Tarayıcıda Aç</div>
            <div class="wa-link-menu-item" id="wa-link-copy">📋 Bağlantıyı Kopyala</div>
        `;
        document.documentElement.appendChild(menu);

        const toast = document.createElement('div');
        toast.id = 'wa-link-toast';
        toast.textContent = '✓ Bağlantı kopyalandı';
        document.documentElement.appendChild(toast);

        const menuUrlEl = menu.querySelector('#wa-link-menu-url');
        const openBtn = menu.querySelector('#wa-link-open');
        const copyBtn = menu.querySelector('#wa-link-copy');

        let activeHref = '';
        let toastTimer = null;

        function getExternalHref(target) {
            if (!target || !target.closest) return null;
            if (target.closest('#wa-desktop-lock-root') || target.closest('#wa-link-menu')) return null;
            const a = target.closest('a[href]');
            if (!a) return null;
            const href = a.href || a.getAttribute('href') || '';
            if (/^(https?:|mailto:|tel:)/i.test(href)) {
                return href;
            }
            return null;
        }

        function showToast(msg) {
            toast.textContent = msg;
            toast.style.display = 'block';
            if (toastTimer) clearTimeout(toastTimer);
            toastTimer = setTimeout(() => {
                toast.style.display = 'none';
            }, 1800);
        }

        function copyText(text) {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(() => {
                    showToast('✓ Bağlantı kopyalandı');
                }).catch(() => {
                    fallbackCopy(text);
                });
            } else {
                fallbackCopy(text);
            }
        }

        function fallbackCopy(text) {
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.left = '-9999px';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
                showToast('✓ Bağlantı kopyalandı');
            } catch (err) {
                showToast('Kopyalanamadı');
            }
        }

        function hideMenu() {
            menu.style.display = 'none';
            activeHref = '';
        }

        document.addEventListener('mouseover', (e) => {
            const href = getExternalHref(e.target);
            if (href) {
                preview.textContent = href;
                preview.style.display = 'block';
            } else {
                preview.style.display = 'none';
            }
        }, true);

        document.addEventListener('mouseout', (e) => {
            if (!e.relatedTarget || !getExternalHref(e.relatedTarget)) {
                preview.style.display = 'none';
            }
        }, true);

        document.addEventListener('contextmenu', (e) => {
            const href = getExternalHref(e.target);
            if (!href) {
                hideMenu();
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            activeHref = href;
            menuUrlEl.textContent = href;
            menu.style.display = 'block';

            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const rect = menu.getBoundingClientRect();
            const left = Math.min(e.clientX, Math.max(8, vw - rect.width - 8));
            const top = Math.min(e.clientY, Math.max(8, vh - rect.height - 8));
            menu.style.left = left + 'px';
            menu.style.top = top + 'px';
        }, true);

        openBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const url = activeHref;
            hideMenu();
            if (url) {
                window.open(url, '_blank', 'noopener,noreferrer');
            }
        });

        copyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const url = activeHref;
            hideMenu();
            if (url) {
                copyText(url);
            }
        });

        const origWindowOpen = window.open ? window.open.bind(window) : null;
        window.open = function(url, target, features) {
            if (url && /^(https?:|mailto:|tel:)/i.test(String(url))) {
                const fullUrl = String(url);
                copyText(fullUrl);
                if (origWindowOpen) {
                    // Rust tarafına da wl-copy için bildir (NewWindowResponse::Deny ile pencere açılmaz)
                    try { origWindowOpen(fullUrl, target || '_blank', features); } catch (_) {}
                }
                return null;
            }
            return origWindowOpen ? origWindowOpen(url, target, features) : null;
        };

        document.addEventListener('click', (e) => {
            if (!menu.contains(e.target)) {
                hideMenu();
            }
            if (e.button === 0) {
                const href = getExternalHref(e.target);
                if (href) {
                    e.preventDefault();
                    e.stopPropagation();
                    copyText(href);
                    if (origWindowOpen) {
                        try { origWindowOpen(href, '_blank', 'noopener,noreferrer'); } catch (_) {}
                    }
                }
            }
        }, true);

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                hideMenu();
            }
        }, true);
    }

    function initAll() {
        createOverlay();
        initBrowserLinkFeatures();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initAll);
    } else {
        initAll();
    }
})();
