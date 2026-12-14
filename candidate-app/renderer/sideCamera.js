/* Side-camera setup uses only the configured HTTPS backend; there is no phone-to-laptop connection. */
window.IntegritySideCamera = (() => {
    let socket;
    async function pair(info) {
        const response = await fetch(`${info.serverUrl}/pairing/create`, { method: 'POST',
            headers: { Authorization: `Bearer ${info.sessionToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: info.sessionId }), signal: AbortSignal.timeout(15000) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Cannot create pairing code');
        return result;
    }
    async function connect(info, onStatus) {
        const base = new URL(info.serverUrl);
        if (base.protocol !== 'https:' && base.hostname !== 'localhost' && base.hostname !== '127.0.0.1') throw new Error('Side camera requires SERVER_URL to be the public HTTPS backend address.');
        if (!info.sessionToken) throw new Error('Session credential missing. Return to exam entry.');
        if (!window.io) await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = `${base.origin}/socket.io/socket.io.js`; script.onload = resolve;
            script.onerror = () => reject(new Error('Cannot load the backend connection client. Check internet access.'));
            document.head.append(script);
        });
        socket?.disconnect();
        socket = window.io(base.origin, { auth: { token: info.sessionToken, scope: 'candidate_session' }, reconnection: true });
        let lastStatusAt = Date.now();
        socket.on('side-camera-status', state => { lastStatusAt = Date.now(); onStatus(state); });
        const staleTimer = setInterval(() => {
            if (Date.now() - lastStatusAt > 25000) onStatus({ status: 'lost', placementVerified: false });
        }, 2000);
        socket.on('disconnect', () => onStatus({ status: 'lost', placementVerified: false }));
        socket.on('connect_error', () => onStatus({ status: 'lost', placementVerified: false }));
        window.addEventListener('pagehide', () => { clearInterval(staleTimer); socket.disconnect(); }, { once: true });
        return socket;
    }
    async function setup(info, onReady) {
        if (!info.requireSecondaryCamera) return;
        const section = document.getElementById('check-side-camera'); section.hidden = false;
        const status = document.getElementById('side-camera-setup-status');
        const preview = document.getElementById('side-camera-preview');
        const criteria = document.getElementById('side-camera-criteria');
        const qr = document.getElementById('side-camera-qr');
        const button = document.getElementById('side-camera-pair');
        const labels = { person: 'Person fully in frame', workstation: 'Laptop or keyboard visible', lighting: 'Enough light', steady: 'Landscape and steady' };
        onReady(false);
        try {
            const connection = await connect(info, state => {
                const ready = state.status === 'verified' && state.placementVerified;
                onReady(ready);
                status.textContent = ready ? 'Verified · ready to begin' : state.status === 'connected' ? 'Phone connected · checking placement' :
                    state.status === 'lost' ? 'Connection lost · keep the phone page open and restore internet' : 'Waiting for phone';
                if (ready || state.status === 'lost') { preview.removeAttribute('src'); preview.hidden = true; }
            });
            connection.on('preview-frame', data => {
                if (data.sessionId !== info.sessionId || typeof data.frame !== 'string' || !data.frame.startsWith('data:image/jpeg;base64,')) return;
                preview.src = data.frame; preview.hidden = false;
            });
            const tips = {
                person: { pass: '✓ Head & upper body visible from side', fail: '✕ Adjust angle/distance: Keep your head & side profile in frame' },
                workstation: { pass: '✓ Laptop & keyboard visible on desk', fail: '✕ Angle toward desk: Keep laptop, keyboard & hands visible' },
                lighting: { pass: '✓ Good lighting on desk', fail: '✕ Too dark: Increase lighting around your desk' },
                steady: { pass: '✓ Steady on books/stand in landscape', fail: '✕ Rest phone steadily on books/stand in landscape mode' }
            };
            connection.on('placement-result', data => {
                criteria.replaceChildren();
                for (const [key, ok] of Object.entries(data.criteria || {})) {
                    const item = document.createElement('li');
                    item.style.cssText = ok 
                        ? 'background:#dcfce7;color:#15803d;padding:8px 12px;border-radius:8px;margin-bottom:6px;font-weight:600;font-size:13px;border:1px solid #86efac;list-style:none;'
                        : 'background:#ffedd5;color:#c2410c;padding:8px 12px;border-radius:8px;margin-bottom:6px;font-weight:600;font-size:13px;border:1px solid #fed7aa;list-style:none;';
                    item.textContent = tips[key] ? (ok ? tips[key].pass : tips[key].fail) : `${ok ? 'Pass' : 'Adjust'} · ${labels[key] || key}`;
                    criteria.append(item);
                }
                if (data.verified) { preview.removeAttribute('src'); preview.hidden = true; }
            });
            const create = async () => {
                button.disabled = true;
                try {
                    const result = await pair(info);
                    qr.src = result.qrImage; qr.hidden = false;
                    document.getElementById('side-camera-expiry').textContent = 'Scan within 5 minutes. Open the link on your phone, follow the instructions and tap Start.';
                } catch (error) { status.textContent = error.message; }
                finally { button.disabled = false; }
            };
            button.addEventListener('click', create); await create();
        } catch (error) { status.textContent = error.message; }
    }
    async function monitor(info) {
        if (!info.requireSecondaryCamera) return;
        const GRACE_SECONDS = 30;
        const badge = document.createElement('span'); badge.id = 'side-camera-live-status'; badge.setAttribute('role', 'status');
        badge.style.cssText = 'font-size:13px;padding:7px 10px;border-radius:8px;background:#e8f4ef;color:#174e42';
        document.getElementById('monitoringBadge')?.after(badge);

        const repair = document.createElement('details'); repair.hidden = true; repair.id = 'side-camera-repair';
        const summary = document.createElement('summary'); summary.textContent = 'Reconnect phone';
        const explanation = document.createElement('p'); explanation.textContent = 'If you closed the phone tab, generate and scan a new code, then verify placement again. Your exam stays open.';
        const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Generate reconnect QR code';
        const qr = document.createElement('img'); qr.alt = 'Scan to reconnect the side camera'; qr.width = 220; qr.height = 220; qr.hidden = true;
        repair.append(summary, explanation, button, qr); badge.after(repair);

        // 1. Top Grace-Period Warning Banner (0..30s before pausing exam editing)
        const graceBanner = document.createElement('div');
        graceBanner.id = 'side-camera-grace-banner';
        graceBanner.setAttribute('role', 'alert');
        graceBanner.hidden = true;
        graceBanner.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99990;background:#fef2f2;border:2px solid #dc2626;color:#991b1b;padding:12px 18px;border-radius:12px;box-shadow:0 10px 28px rgba(15,23,42,0.22);display:none;align-items:center;gap:14px;max-width:640px;font-family:Segoe UI,system-ui,sans-serif;font-size:13.5px;font-weight:600;';
        const graceText = document.createElement('span');
        const graceBtn = document.createElement('button');
        graceBtn.type = 'button';
        graceBtn.textContent = 'Reconnect Now';
        graceBtn.style.cssText = 'background:#dc2626;color:#fff;border:0;border-radius:7px;padding:7px 13px;font-weight:700;font-size:12.5px;cursor:pointer;white-space:nowrap;';
        graceBanner.append(graceText, graceBtn);
        document.body.append(graceBanner);

        // 2. Fullscreen Pause-to-Reconnect Overlay (appears after 30s grace or on clicking Reconnect Now)
        const lockOverlay = document.createElement('div');
        lockOverlay.id = 'side-camera-lock-overlay';
        lockOverlay.setAttribute('role', 'dialog');
        lockOverlay.setAttribute('aria-modal', 'true');
        lockOverlay.hidden = true;
        lockOverlay.style.cssText = 'position:fixed;inset:0;z-index:99995;background:rgba(15,23,42,0.82);backdrop-filter:blur(5px);display:none;align-items:center;justify-content:center;padding:24px;font-family:Segoe UI,system-ui,sans-serif;';
        const lockCard = document.createElement('div');
        lockCard.style.cssText = 'background:#ffffff;border-radius:14px;max-width:460px;width:100%;padding:24px 26px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.35);border-top:5px solid #dc2626;';
        const lockTitle = document.createElement('h2');
        lockTitle.textContent = 'Side Camera Disconnected — Exam Paused';
        lockTitle.style.cssText = 'margin:0 0 8px;font-size:18px;font-weight:800;color:#0f172a;';
        const lockDesc = document.createElement('p');
        lockDesc.textContent = 'Your answers and diagram draft are safely saved. Reconnect your phone side camera and pass the 3-second desk check to resume writing immediately.';
        lockDesc.style.cssText = 'margin:0 0 14px;font-size:13px;color:#475569;line-height:1.45;';
        const lockStatus = document.createElement('div');
        lockStatus.style.cssText = 'font-size:12.5px;font-weight:700;color:#b45309;background:#fffbeb;border:1px solid #fde68a;padding:7px 12px;border-radius:8px;margin-bottom:14px;';
        lockStatus.textContent = 'Waiting for side camera to reconnect...';
        const lockQr = document.createElement('img');
        lockQr.alt = 'Scan QR code to reconnect side camera';
        lockQr.width = 210; lockQr.height = 210;
        lockQr.style.cssText = 'display:block;margin:0 auto 12px;border:1px solid #e2e8f0;border-radius:10px;padding:6px;background:#fff;';
        lockQr.hidden = true;
        const lockRefreshBtn = document.createElement('button');
        lockRefreshBtn.type = 'button';
        lockRefreshBtn.textContent = 'Generate Fresh QR Code';
        lockRefreshBtn.style.cssText = 'background:#1f51d6;color:#fff;border:0;border-radius:8px;padding:9px 16px;font-weight:700;font-size:13px;cursor:pointer;';
        lockCard.append(lockTitle, lockDesc, lockStatus, lockQr, lockRefreshBtn);
        lockOverlay.append(lockCard);
        document.body.append(lockOverlay);

        let graceTimer = null;
        let graceRemaining = GRACE_SECONDS;
        let overlayActive = false;
        let qrLoading = false;

        const loadOverlayQr = async () => {
            if (qrLoading) return;
            qrLoading = true;
            lockRefreshBtn.disabled = true;
            lockStatus.textContent = 'Generating fresh reconnect QR code...';
            try {
                const result = await pair(info);
                lockQr.src = result.qrImage;
                lockQr.hidden = false;
                lockStatus.textContent = 'Scan with your phone, tap Start, and hold steady 3s to resume.';
            } catch (error) {
                lockStatus.textContent = error.message || 'Could not generate QR code. Check internet and retry.';
            } finally {
                qrLoading = false;
                lockRefreshBtn.disabled = false;
            }
        };

        const showPauseOverlay = () => {
            if (graceTimer) { clearInterval(graceTimer); graceTimer = null; }
            graceBanner.hidden = true;
            graceBanner.style.display = 'none';
            if (!overlayActive) {
                overlayActive = true;
                lockOverlay.hidden = false;
                lockOverlay.style.display = 'flex';
                loadOverlayQr();
            }
        };

        const clearDisconnectUI = () => {
            if (graceTimer) { clearInterval(graceTimer); graceTimer = null; }
            graceRemaining = GRACE_SECONDS;
            graceBanner.hidden = true;
            graceBanner.style.display = 'none';
            overlayActive = false;
            lockOverlay.hidden = true;
            lockOverlay.style.display = 'none';
            lockQr.hidden = true;
            lockQr.removeAttribute('src');
        };

        const startGraceCountdown = () => {
            if (overlayActive || graceTimer) return;
            graceRemaining = GRACE_SECONDS;
            graceBanner.hidden = false;
            graceBanner.style.display = 'flex';
            const renderCountdown = () => {
                graceText.textContent = `Side camera disconnected — reconnect within ${graceRemaining}s or exam editing will pause.`;
            };
            renderCountdown();
            graceTimer = setInterval(() => {
                graceRemaining -= 1;
                if (graceRemaining <= 0) {
                    showPauseOverlay();
                } else {
                    renderCountdown();
                }
            }, 1000);
        };

        graceBtn.addEventListener('click', showPauseOverlay);
        lockRefreshBtn.addEventListener('click', loadOverlayQr);
        button.addEventListener('click', async () => {
            button.disabled = true;
            try { const result = await pair(info); qr.src = result.qrImage; qr.hidden = false; }
            catch (error) { explanation.textContent = error.message; }
            finally { button.disabled = false; }
        });
        window.addEventListener('pagehide', () => {
            if (graceTimer) { clearInterval(graceTimer); graceTimer = null; }
        }, { once: true });

        try {
            await connect(info, state => {
                const isVerified = state.status === 'verified' && state.placementVerified !== false;
                const isLost = state.status === 'lost';
                repair.hidden = isVerified;
                if (repair.hidden) { qr.hidden = true; qr.removeAttribute('src'); }

                if (isVerified) {
                    clearDisconnectUI();
                } else if (isLost) {
                    startGraceCountdown();
                } else if (overlayActive) {
                    lockStatus.textContent = state.status === 'connected'
                        ? 'Phone connected — verifying 3-second desk placement...'
                        : 'Waiting for phone camera placement verification...';
                }

                badge.textContent = isLost
                    ? 'Side camera disconnected — reconnect required'
                    : `Side camera: ${state.status.replace('_', ' ')}`;
                badge.style.background = isLost ? '#fee2e2' : '#e8f4ef';
                badge.style.color = isLost ? '#991b1b' : '#174e42';
            });
        } catch (error) { badge.textContent = error.message; }
    }
    return { setup, monitor };
})();
