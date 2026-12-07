/*
 * IntegrityFlow file overview
 * Purpose: Interactive candidate workspace during the exam.
 * How it works: Loads the released paper, manages timing and local answer drafts, accepts text/file answers and submits them. Polls session state, handles examiner messages/warnings, camera re-verification and file notices, and shows monitoring/offline-buffer status.
 * Connection: Works with examScreen.html, the central server and window.api; uses Mammoth for DOCX paper display.
 */
import mammoth from '../electron/node_modules/mammoth/mammoth.browser.js';
import * as pdfjsLib from '../electron/node_modules/pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfjsWorker from '../electron/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs';

// Provide bundled legacy worker handler directly on globalThis so file:// Electron renderers
// with sandbox:true never hit cross-origin Worker errors or Chromium 122 API gaps.
globalThis.pdfjsWorker = pdfjsWorker;

let sessionInfo = null;
let timerInterval = null;
let startTime = Date.now();
let selectedFile = null;
let whiteboardStrokes = [];
let whiteboardApi = null;
let targetEndTime = null;
let serverTimeOffset = 0;
let isSubmitted = false;
let autoSubmitting = false;
let autoSubmitExam = null;
let seenWarningCount = 0;
let statusInterval = null;
let lastPendingCount = 0;
let statusPollInFlight = false;
let submissionInFlight = false;
let backendConnected = null;

let isPaperLoaded = false;
let isPaperReleased = false;

// Function purpose: Returns Bearer authentication headers for candidate session API requests.
function getSessionAuthHeaders(extra = {}) {
  return {
    ...(sessionInfo?.sessionToken ? { Authorization: `Bearer ${sessionInfo.sessionToken}` } : {}),
    ...extra
  };
}

// Function purpose: Locks or unlocks the answer workspace according to the exam state.
function setWorkspaceLock(locked) {
  const answerText = document.getElementById('answerText');
  const fileInput = document.getElementById('fileInput');
  const dropzone = document.getElementById('dropzone');
  const submitExamBtn = document.getElementById('submitExamBtn');
  let lockBanner = document.getElementById('workspaceLockedBanner');

  if (locked) {
    if (answerText) {
      answerText.disabled = true;
      answerText.placeholder = "Waiting for examiner to release question paper... Answer workspace will unlock automatically.";
      answerText.style.background = "#f8fafc";
      answerText.style.cursor = "not-allowed";
    }
    if (fileInput) fileInput.disabled = true;
    if (dropzone) {
      dropzone.style.pointerEvents = "none";
      dropzone.style.opacity = "0.5";
      dropzone.style.cursor = "not-allowed";
    }
    if (submitExamBtn) {
      submitExamBtn.disabled = true;
      submitExamBtn.style.opacity = "0.5";
      submitExamBtn.style.cursor = "not-allowed";
      submitExamBtn.title = "Answer submission is locked until the examiner releases the paper.";
    }

    if (!lockBanner) {
      const workspace = document.getElementById('answerWorkspace');
      if (workspace) {
        lockBanner = document.createElement('div');
        lockBanner.id = 'workspaceLockedBanner';
        lockBanner.style.cssText = `
          background: #f0f9ff; border: 1.5px solid #bae6fd; border-radius: 8px;
          padding: 12px 16px; margin: 12px 16px 0 16px; color: #0369a1;
          font-size: 13.5px; display: flex; align-items: center; gap: 10px; font-weight: 500;
        `;
        lockBanner.innerHTML = `
          <span style="font-size: 20px;">🔒</span>
          <div>
            <strong>Answer Workspace Locked:</strong> Please stand by in the waiting lobby. Typing answers and attaching files will unlock as soon as the examiner releases the question paper.
          </div>
        `;
        workspace.prepend(lockBanner);
      }
    } else {
      lockBanner.style.display = 'flex';
    }
  } else {
    // UNLOCKED: Examiner released paper!
    if (answerText) {
      answerText.disabled = false;
      answerText.placeholder = "Type your exam answers here... Auto-saves automatically as you type.";
      answerText.style.background = "#ffffff";
      answerText.style.cursor = "text";
    }
    if (fileInput) fileInput.disabled = false;
    if (dropzone) {
      dropzone.style.pointerEvents = "auto";
      dropzone.style.opacity = "1";
      dropzone.style.cursor = "pointer";
    }
    if (submitExamBtn) {
      submitExamBtn.disabled = false;
      submitExamBtn.style.opacity = "1";
      submitExamBtn.style.cursor = "pointer";
      submitExamBtn.title = "";
    }
    if (lockBanner) {
      lockBanner.style.display = 'none';
    }
  }
}

// Function purpose: Adds candidate and session information to the exam watermark.
function renderWatermark() {
  const overlay = document.getElementById('watermarkOverlay');
  if (!overlay || !sessionInfo) return;
  
  const name = sessionInfo.studentName || sessionInfo.studentId || 'Candidate';
  const roll = sessionInfo.rollNumber || sessionInfo.studentId || 'N/A';
  const exam = sessionInfo.examId || 'EXAM';
  const text = `CONFIDENTIAL • ${name} (${roll}) • ${exam} • IntegrityFlow`;
  
  overlay.innerHTML = '';
  // Generate repeating diagonal watermark rows covering entire panel
  for (let i = 0; i < 14; i++) {
    const row = document.createElement('div');
    row.className = 'watermark-row';
    row.textContent = `${text}       ${text}       ${text}       ${text}`;
    overlay.appendChild(row);
  }
  overlay.style.display = 'flex';
}

// Function purpose: Fetches the released exam paper and selects its document renderer.
async function loadExamPaper() {
  const loadingEl = document.getElementById('loadingMessage');
  const paperViewer = document.getElementById('paperViewer');
  const waitingLobby = document.getElementById('waitingLobby');
  const paperStatusPill = document.getElementById('paperStatusPill');

  if (!sessionInfo || isPaperLoaded) return;

  try {
    const paperUrl = `${sessionInfo.serverUrl}/exam/${encodeURIComponent(sessionInfo.examId)}/paper?sessionId=${encodeURIComponent(sessionInfo.sessionId)}`;
    const response = await fetch(paperUrl, {
      headers: getSessionAuthHeaders(),
      signal: AbortSignal.timeout(15000)
    });

    // HTTP 423: Paper is locked in waiting lobby by examiner
    if (response.status === 423) {
      isPaperReleased = false;
      setWorkspaceLock(true);
      if (waitingLobby) waitingLobby.style.display = 'flex';
      if (loadingEl) loadingEl.style.display = 'none';
      if (paperViewer) paperViewer.style.display = 'none';
      if (paperStatusPill) {
        paperStatusPill.textContent = 'Waiting Lobby';
        paperStatusPill.style.background = '#e0f2fe';
        paperStatusPill.style.color = '#0369a1';
      }
      const timerDisplay = document.getElementById('timerDisplay');
      if (timerDisplay) {
        timerDisplay.textContent = 'Standby (Lobby)';
        timerDisplay.className = 'timer-badge';
      }
      return;
    }

    if (response.status === 404) {
      // No paper file attached to this exam — start exam workspace and countdown immediately
      isPaperReleased = true;
      setWorkspaceLock(false);
      isPaperLoaded = true;
      if (waitingLobby) waitingLobby.style.display = 'none';
      if (paperViewer) {
        paperViewer.style.display = 'block';
        paperViewer.innerHTML = `
          <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; padding: 36px 24px; text-align: center; color: #475569;">
            <div style="font-size: 40px; margin-bottom: 14px;">📝</div>
            <div style="font-size: 16px; font-weight: 700; color: #1e293b; margin-bottom: 8px;">No External Paper File Attached</div>
            <div style="font-size: 13.5px; color: #64748b; max-width: 360px; line-height: 1.5;">
              This exam does not require a separate PDF/Word paper. Please write your typed answer or attach your solution file in the right-hand panel.
            </div>
            <div class="badge" style="margin-top: 16px; background: #ecfdf5; color: #047857; font-weight: 600;">
              ✓ Workspace Active & Proctoring
            </div>
          </div>
        `;
      }
      if (loadingEl) loadingEl.style.display = 'none';
      if (paperStatusPill) {
        paperStatusPill.textContent = '● Workspace Active';
        paperStatusPill.style.background = '#ecfdf5';
        paperStatusPill.style.color = '#047857';
      }
      if (!targetEndTime) {
        targetEndTime = Date.now() + 60 * 60 * 1000;
      }
      startTimer();
      return;
    }

    if (response.status === 403) {
      if (loadingEl) {
        loadingEl.style.display = 'block';
        loadingEl.innerHTML = `<div class="error-message">Session not active. Please ensure you have officially started the exam.</div>`;
      }
      return;
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    // Paper is unlocked & available!
    isPaperReleased = true;
    isPaperLoaded = true;
    setWorkspaceLock(false);
    if (waitingLobby) waitingLobby.style.display = 'none';
    if (paperViewer) paperViewer.style.display = 'block';
    if (paperStatusPill) {
      paperStatusPill.textContent = '✓ Paper Active';
      paperStatusPill.style.background = '#ecfdf5';
      paperStatusPill.style.color = '#047857';
    }

    const contentType = response.headers.get('content-type') || '';
    const arrayBuffer = await response.arrayBuffer();

    if (loadingEl) loadingEl.style.display = 'none';

    if (contentType.includes('pdf')) {
      await renderPdf(arrayBuffer, paperViewer);
    } else if (contentType.includes('wordprocessingml') || contentType.includes('msword')) {
      await renderDocx(arrayBuffer, paperViewer);
    } else {
      try {
        await renderPdf(arrayBuffer, paperViewer);
      } catch (e) {
        if (loadingEl) {
          loadingEl.style.display = 'block';
          loadingEl.innerHTML = `<div class="error-message">Unsupported file format uploaded.</div>`;
        }
      }
    }

    // Render dynamic anti-leak watermark with candidate's details
    renderWatermark();

    // Start synchronized countdown timer
    startTimer();

  } catch (error) {
    console.error('Error fetching/rendering paper:', error);
    if (loadingEl) {
      loadingEl.style.display = 'block';
      loadingEl.innerHTML = `<div class="error-message">Failed to load exam paper: ${escapeHtml(error?.message || 'Unknown error')}</div>`;
    }
  }
}

// Function purpose: Initializes this screen, loads its session data and connects its controls.
async function init() {
  try {
    sessionInfo = await window.api.getSessionInfo();
    if (sessionInfo?.requireSecondaryCamera) window.IntegritySideCamera.monitor(sessionInfo);
    if (!sessionInfo || !sessionInfo.examId) {
      throw new Error("Missing session information.");
    }
    
    // Update Header Elements
    const studentBadge = document.getElementById('studentBadge');
    const examBadge = document.getElementById('examBadge');
    if (studentBadge) {
      const name = sessionInfo.studentName || sessionInfo.studentId || 'Candidate';
      const roll = sessionInfo.rollNumber ? ` (${sessionInfo.rollNumber})` : '';
      studentBadge.textContent = `Student: ${name}${roll}`;
    }
    if (examBadge) examBadge.textContent = `Exam: ${sessionInfo.examId}`;

    // Fetch initial session timing, lobby status, and warnings
    try {
      const statusRes = await fetch(`${sessionInfo.serverUrl}/sessions/${sessionInfo.sessionId}/status`, {
        headers: getSessionAuthHeaders()
      });
      if (statusRes.ok) {
        const statusData = await statusRes.json();
        if (statusData.endTime) {
          targetEndTime = new Date(statusData.endTime).getTime();
        }
        if (statusData.serverTime) {
          serverTimeOffset = new Date(statusData.serverTime).getTime() - Date.now();
        }
        const durationBadge = document.getElementById('durationBadge');
        if (durationBadge && statusData.totalDurationMinutes) {
          durationBadge.textContent = `Total: ${statusData.totalDurationMinutes}m`;
        }
        if (statusData.paperReleased !== undefined) {
          isPaperReleased = statusData.paperReleased;
          setWorkspaceLock(!isPaperReleased);
        }
      }
    } catch (e) {
      console.warn("Initial status fetch error:", e);
    }

    // Default targetEndTime fallback only if paper is already released and timed
    if (isPaperReleased && !targetEndTime) {
      targetEndTime = Date.now() + 60 * 60 * 1000;
    }

    // Start status polling
    startSessionStatusPolling();

    // Restore draft answer from LocalStorage if present
    restoreDraft();

    // Load question paper (or show waiting lobby if locked)
    await loadExamPaper();

  } catch (error) {
    console.error('Initialization error:', error);
    const loadingEl = document.getElementById('loadingMessage');
    if (loadingEl) {
      loadingEl.style.display = 'block';
      loadingEl.innerHTML = `<div class="error-message">Initialization failed: ${escapeHtml(error?.message || 'Unknown error')}</div>`;
    }
  }
}

// Function purpose: Starts the countdown using the server-provided exam deadline.
function startTimer() {
  const timerDisplay = document.getElementById('timerDisplay');
  if (!timerDisplay) return;

  if (timerInterval) clearInterval(timerInterval);
  
  if (!isPaperReleased || !targetEndTime) {
    timerDisplay.textContent = 'Standby (Lobby)';
    timerDisplay.className = 'timer-badge';
    return;
  }
  
  // Function purpose: Updates the remaining-time display and handles exam expiry.
  const updateCountdown = () => {
    if (isSubmitted) return;
    const now = Date.now() + serverTimeOffset;
    const remainingMs = (targetEndTime || (now + 60 * 60 * 1000)) - now;

    if (remainingMs <= 0) {
      timerDisplay.textContent = `Time Left: 00:00`;
      timerDisplay.className = 'timer-badge critical';
      if (!isSubmitted && !autoSubmitting) {
        autoSubmitting = true;
        autoSubmitExam?.();
      }
      return;
    }

    const totalSecs = Math.floor(remainingMs / 1000);
    const hrs = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;

    let timeStr = '';
    if (hrs > 0) {
      timeStr = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    } else {
      timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    timerDisplay.textContent = `Time Left: ${timeStr}`;

    // Update alert styling states
    if (totalSecs <= 60) {
      timerDisplay.className = 'timer-badge critical';
    } else if (totalSecs <= 300) {
      timerDisplay.className = 'timer-badge urgent';
    } else {
      timerDisplay.className = 'timer-badge';
    }
  };

  updateCountdown();
  timerInterval = setInterval(updateCountdown, 1000);
}

// Function purpose: Displays the current connection and pending-violation delivery status.
function updateBufferStatusUI(pendingCount) {
  lastPendingCount = Math.max(0, Number(pendingCount) || 0);
  if (isSubmitted) return;
  const badge = document.getElementById('monitoringBadge');
  if (!badge) return;

  if (backendConnected === null) {
    badge.className = 'monitoring-badge';
    badge.textContent = 'Connecting…';
    badge.title = 'Checking the exam server connection.';
    return;
  }
  if (!backendConnected) {
    badge.className = 'monitoring-badge offline';
    badge.innerHTML = `
      <span class="pulse-dot offline"></span>
      <span>Offline${lastPendingCount ? ` &mdash; ${lastPendingCount} event${lastPendingCount === 1 ? '' : 's'} queued` : ''}</span>
    `;
    badge.title = 'Server connection unavailable. Buffered events will retry automatically.';
  } else {
    badge.className = 'monitoring-badge';
    badge.innerHTML = `
      <span class="pulse-dot"></span>
      <span>Connected${lastPendingCount ? ` &mdash; syncing ${lastPendingCount} event${lastPendingCount === 1 ? '' : 's'}` : ''}</span>
    `;
    badge.title = 'Connected to the exam server.';
  }
}

// Function purpose: Polls session status for paper release, examiner messages and exam termination.
function startSessionStatusPolling() {
  if (!sessionInfo || !sessionInfo.sessionId) return;
  if (statusInterval) clearInterval(statusInterval);

  statusInterval = setInterval(/* Function purpose: Runs the periodic check or screen update at the configured interval. */ async () => {
    if (statusPollInFlight || isSubmitted) return;
    statusPollInFlight = true;
    try {
    // Local detector health is diagnostic; it must not override network status
    // or prevent polling examiner commands when a health check fails.
    try {
      const health = await window.api.getMonitoringHealth();
      if (health.status !== 'ok') console.warn('Monitoring diagnostics:', health);
    } catch (err) { console.warn('Monitoring health check unavailable:', err); }
    // 1. Poll offline violation buffer state from Electron IPC
    if (window.api && typeof window.api.getBufferStatus === 'function') {
      try {
        const bufferStatus = await window.api.getBufferStatus();
        updateBufferStatusUI(bufferStatus ? bufferStatus.pendingCount : 0);
      } catch (bufErr) {}
    }

    try {
      const res = await fetch(`${sessionInfo.serverUrl}/sessions/${sessionInfo.sessionId}/status`, {
        headers: getSessionAuthHeaders(),
        signal: AbortSignal.timeout(8000)
      });
      backendConnected = res.ok;
      updateBufferStatusUI(lastPendingCount);
      if (!res.ok) return;
      const data = await res.json();

      // Check if session has been terminated by examiner
      if (data.status === 'terminated') {
        handleSessionTerminated(data.terminationReason);
        return;
      }

      // Check if exam has been ended by examiner (or session marked completed server-side)
      if (data.examStatus === 'ended' || data.examStatus === 'completed' || data.status === 'completed') {
        await handleExamEndedByTeacher();
        return;
      }

      // Check if question paper was released by examiner to exit waiting lobby
      if (data.paperReleased === true && !isPaperLoaded) {
        if (data.endTime) {
          targetEndTime = new Date(data.endTime).getTime();
        }
        await loadExamPaper();
      }

      // Check for global or session time extension from examiner
      if (data.endTime) {
        const newEndMs = new Date(data.endTime).getTime();
        if (targetEndTime && newEndMs > targetEndTime + 10000) {
          const addedMinutes = Math.round((newEndMs - targetEndTime) / (60 * 1000));
          targetEndTime = newEndMs;
          showExaminerTimeExtensionToast(addedMinutes);
        } else {
          targetEndTime = newEndMs;
        }
      }

      if (data.serverTime) {
        serverTimeOffset = new Date(data.serverTime).getTime() - Date.now();
      }

      const durationBadge = document.getElementById('durationBadge');
      if (durationBadge && data.totalDurationMinutes) {
        durationBadge.textContent = `Total: ${data.totalDurationMinutes}m`;
      }

      // Check for new warnings sent by examiner
      if (data.warnings && data.warnings.length > seenWarningCount) {
        const newWarnings = data.warnings.slice(seenWarningCount);
        seenWarningCount = data.warnings.length;
        const latestWarning = newWarnings[newWarnings.length - 1];
        showExaminerWarningToast(latestWarning.message);
      }

      if (data.cameraPhotoRequest && data.status === 'active' && !isSubmitted) {
        if (data.cameraPhotoRequest.source === 'requested' && !isReverifyingCamera) {
          pendingPhotoRequest = data.cameraPhotoRequest;
          showCameraReverificationModal(data.cameraPhotoRequest.note);
        } else if (data.cameraPhotoRequest.source === 'scheduled' && !isReverifyingCamera && !identitySnapshotBusy) {
          identitySnapshotBusy = true;
          try {
            const snapshot = await window.api.captureIdentityPhoto();
            if (!snapshot.success) throw new Error(snapshot.error);
            const response = await fetch(`${sessionInfo.serverUrl}/sessions/${sessionInfo.sessionId}/camera-verification`, { method: 'POST', headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ photoBase64: snapshot.photoBase64, requestId: data.cameraPhotoRequest.id }) });
            if (!response.ok) throw new Error('Identity checkpoint upload failed');
          } catch (error) { console.warn('Identity checkpoint will retry:', error.message); }
          finally { identitySnapshotBusy = false; }
        }
      }

      if (data.status !== 'active' || isSubmitted) { clearInterval(photoPreviewTimer); photoPreviewTimer = null; isReverifyingCamera = false; const modal = document.getElementById('reverifyCameraModal'); if (modal) modal.style.display = 'none'; }
      // Check if examiner flagged camera verification (issue with initial photo)
      if ((data.cameraVerificationStatus === 'rejected' || data.cameraVerificationStatus === 'flagged' || data.cameraVerificationStatus === 're_verify') && data.status === 'active' && !isSubmitted && !isReverifyingCamera) {
        showCameraReverificationModal(data.cameraVerificationNote);
      }

      // Sync in-exam chat messages and announcements
      await fetchStudentMessages();
    } catch (e) {
      backendConnected = false;
      updateBufferStatusUI(lastPendingCount);
      console.warn('Error polling session status:', e);
    }
    } catch (err) {
      console.warn('Session polling unavailable:', err);
    } finally { statusPollInFlight = false; }
  }, 3000);
}

let pendingPhotoRequest = null;
let identitySnapshotBusy = false;
let isReverifyingCamera = false;
let photoPreviewTimer = null;

// Function purpose: Shows the examiner-requested camera retake dialog using the existing monitoring camera.
async function showCameraReverificationModal(note) {
  const modal = document.getElementById('reverifyCameraModal');
  const video = document.getElementById('reverify-video');
  const noteText = document.getElementById('reverifyNoteText');
  const snapBtn = document.getElementById('btn-snap-reverification');

  if (!modal || isReverifyingCamera) return;
  isReverifyingCamera = true;

  if (noteText && !note) noteText.textContent = 'Please face the camera and capture a clear identity photo.';
  if (noteText && note) {
    noteText.innerHTML = `<strong>Examiner Note:</strong> "${escapeHtml(note)}"<br><span style="font-size:12px; margin-top:4px; display:block;">Please adjust your camera angle/lighting and capture a new verification photo.</span>`;
  }

  modal.style.display = 'flex';

  const preview = document.getElementById('reverify-photo-preview') || document.createElement('img');
  preview.id = 'reverify-photo-preview'; preview.alt = 'Current camera view for your identity photo';
  preview.style.cssText = 'width:100%;max-height:280px;object-fit:contain;border-radius:8px';
  if (video) { video.style.display = 'none'; video.insertAdjacentElement('afterend', preview); }
  let previewBusy = false;
  // Function purpose: Refreshes the camera preview with a recent frame from the Python backend.
  const refreshPreview = async () => {
    if (previewBusy || !isReverifyingCamera) return;
    previewBusy = true;
    try {
      const snapshot = await window.api.captureIdentityPhoto();
      if (!snapshot.success) throw new Error(snapshot.error);
      preview.src = snapshot.photoBase64;
      if (noteText) noteText.textContent = note ? `Examiner note: ${note}` : 'Please face the camera and capture a clear identity photo.';
    } catch (error) { if (noteText) noteText.textContent = 'Camera preview unavailable. Try capturing again or inform your examiner.'; }
    finally { previewBusy = false; }
  };
  await refreshPreview();
  clearInterval(photoPreviewTimer);
  photoPreviewTimer = setInterval(refreshPreview, 1000);
  if (snapBtn) { snapBtn.disabled = false; snapBtn.textContent = 'Capture new photo'; }

  if (snapBtn) {
    snapBtn.onclick = /* Function purpose: Handles interaction with snapBtn.onclick. */ async () => {
      if (!video) return;
      snapBtn.disabled = true;
      snapBtn.textContent = 'Submitting New Photo...';

      try {
        const snapshot = await window.api.captureIdentityPhoto();
        if (!snapshot.success) throw new Error(snapshot.error || 'Camera is unavailable');
        const photoBase64 = snapshot.photoBase64;

        const res = await fetch(`${sessionInfo.serverUrl}/sessions/${sessionInfo.sessionId}/camera-verification`, {
          method: 'POST',
          headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ photoBase64, requestId: pendingPhotoRequest?.id })
        });

        if (!res.ok) throw new Error((await res.json()).error || 'Photo upload failed');
        pendingPhotoRequest = null;
        clearInterval(photoPreviewTimer); photoPreviewTimer = null;
        modal.style.display = 'none';
        isReverifyingCamera = false;
        showPhotoSubmittedToast();
      } catch (e) {
        console.error('Failed to upload reverified photo:', e);
        snapBtn.disabled = false;
        snapBtn.textContent = 'Retry Capture';
      }
    };
  }
}

// Function purpose: Confirms that the requested camera snapshot was uploaded.
function showPhotoSubmittedToast() {
  let toast = document.getElementById('photoSubmittedToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'photoSubmittedToast';
    toast.style.cssText = `
      position: fixed; top: 20px; left: 50%; transform: translateX(-50%);
      background: #ecfdf5; color: #065f46; border: 2px solid #10b981;
      padding: 12px 20px; border-radius: 8px; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1);
      z-index: 999999; font-weight: 600; font-size: 14px;
    `;
    document.body.appendChild(toast);
  }
  toast.innerHTML = `✓ Verification photo updated & sent to examiner.`;
  toast.style.display = 'flex';
  setTimeout(/* Function purpose: Runs the delayed follow-up after the configured timeout. */ () => {
    if (toast) toast.style.display = 'none';
  }, 5000);
}

// Function purpose: Notifies the candidate that the examiner extended the exam deadline.
function showExaminerTimeExtensionToast(addedMinutes) {
  let toast = document.getElementById('timeExtensionToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'timeExtensionToast';
    toast.style.cssText = `
      position: fixed; top: 75px; left: 50%; transform: translateX(-50%);
      background: #ecfdf5; color: #065f46; border: 2px solid #10b981;
      padding: 14px 20px; border-radius: 8px; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1);
      z-index: 999999; font-weight: 600; font-size: 14px; max-width: 90%;
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
      animation: fadeInDown 0.4s ease;
    `;
    document.body.appendChild(toast);
  }
  const safeMinutes = Math.max(0, Number(addedMinutes) || 0);
  toast.innerHTML = `
    <div><strong>TIME EXTENDED:</strong> Your examiner added <strong>+${safeMinutes} minutes</strong> to this exam.</div>
    <button onclick="document.getElementById('timeExtensionToast').style.display='none'" 
            style="background:#10b981; color:#fff; border:none; padding:6px 12px; border-radius:4px; cursor:pointer; font-size:12px; font-weight:bold;">
      Got it
    </button>
  `;
  toast.style.display = 'flex';
  setTimeout(/* Function purpose: Runs the delayed follow-up after the configured timeout. */ () => {
    if (toast) toast.style.display = 'none';
  }, 8000);
}

// Function purpose: Displays a warning sent by the examiner.
function showExaminerWarningToast(msg) {
  let toast = document.getElementById('examinerWarningToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'examinerWarningToast';
    toast.style.cssText = `
      position: fixed; top: 20px; left: 50%; transform: translateX(-50%);
      background: #fef3c7; color: #92400e; border: 2px solid #f59e0b;
      padding: 14px 20px; border-radius: 8px; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1);
      z-index: 999999; font-weight: 600; font-size: 14px; max-width: 90%;
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
    `;
    document.body.appendChild(toast);
  }
  toast.innerHTML = `
    <div>EXAMINER WARNING: ${escapeHtml(String(msg || ''))}</div>
    <button onclick="document.getElementById('examinerWarningToast').style.display='none'" 
            style="background:#f59e0b; color:#fff; border:none; padding:6px 12px; border-radius:4px; cursor:pointer; font-size:12px; font-weight:bold;">
      Acknowledge
    </button>
  `;
  toast.style.display = 'flex';
}

let lastPreExistingModalTime = 0;
let lastBlockedFileName = '';

// Function purpose: Explains why a pre-existing file was blocked during the exam.
function showPreExistingFileModal(data) {
  const now = Date.now();
  const fileName = data?.fileName || 'Existing Document';
  const appName = data?.appName || 'File Upload';
  const uploadAttempt = !data?.alreadyReported && appName === 'File Upload';
  const reviewOnly = data?.action === 'file_access_review_required';

  // An external file observation must not discard an unrelated answer attachment.
  if (uploadAttempt) {
    selectedFile = null;
    const fileInput = document.getElementById('fileInput');
    const fileCard = document.getElementById('fileCard');
    const dropzone = document.getElementById('dropzone');
    const summaryFile = document.getElementById('summaryFile');
    if (fileInput) fileInput.value = '';
    if (fileCard) fileCard.style.display = 'none';
    if (dropzone) dropzone.style.display = 'block';
    if (summaryFile) summaryFile.textContent = 'None';
  }

  // Debounce duplicate modal triggers within 4 seconds for the same event
  if (now - lastPreExistingModalTime < 4000 && lastBlockedFileName === fileName) {
    return;
  }
  lastPreExistingModalTime = now;
  lastBlockedFileName = fileName;

  // Report violation to backend with screenshot so teacher dashboard immediately receives alert + screenshot evidence
  if (!data?.alreadyReported && window.api && typeof window.api.sendTestViolation === 'function' && sessionInfo && sessionInfo.sessionId) {
    try {
      window.api.sendTestViolation({
        sessionId: sessionInfo.sessionId,
        type: 'unauthorized_app',
        severity: 4,
        timestamp: new Date().toISOString(),
        details: {
          reason: data?.reason || `Pre-existing file upload attempt: "${fileName}" modified before exam start.`,
          fileName: fileName,
          object_class: appName,
          action: 'file_closed_require_new'
        }
      });
    } catch (e) {
      console.warn('[ExamScreen] Error emitting pre-existing file violation to backend:', e);
    }
  }

  let modal = document.getElementById('preExistingFileBlockedModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'preExistingFileBlockedModal';
    modal.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
      background: rgba(15, 23, 42, 0.78); backdrop-filter: blur(5px);
      z-index: 9999999; display: flex; align-items: center; justify-content: center;
      padding: 24px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    `;
    document.body.appendChild(modal);
  }

  modal.innerHTML = `
    <div style="background: #ffffff; border-radius: 14px; width: 100%; max-width: 540px; padding: 28px; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.35); border: 2px solid #f59e0b; text-align: left; animation: fadeInScale 0.2s ease-out;">
      <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 16px;">
        <div style="background: #fef3c7; width: 50px; height: 50px; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-size: 26px; flex-shrink: 0;">
          🚫
        </div>
        <div>
          <h2 style="margin: 0; font-size: 19px; font-weight: 700; color: #92400e;">${reviewOnly ? 'Existing File Access Needs Review' : uploadAttempt ? 'Existing File Upload Blocked' : 'Pre-Existing Document Closed'}</h2>
          <div style="font-size: 12px; color: #b45309; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; margin-top: 2px;">Exam Integrity Enforcement</div>
        </div>
      </div>

      <div style="background: #fffbeb; border: 1.5px solid #fef3c7; border-radius: 8px; padding: 14px; margin-bottom: 16px;">
        <div style="font-size: 13.5px; color: #78350f; font-weight: 600; margin-bottom: 4px;">
          Detected File: <span style="font-family: monospace; background: #fde68a; padding: 2px 7px; border-radius: 4px; color: #451a03; font-size: 13px;">${escapeHtml(fileName)}</span>
        </div>
        <div style="font-size: 12.5px; color: #92400e; line-height: 1.5;">
          ${reviewOnly ? 'An existing file access was observed, but its owning process could not be verified. The observation was sent to your examiner; no application was closed by this check.' : uploadAttempt ? 'This file was modified before the exam and cannot be submitted as a new answer. The upload was blocked.' : 'An unauthorized existing file was detected in this application. The verified application process was closed.'}
        </div>
      </div>

      <div style="background: #f0fdf4; border: 1.5px solid #bbf7d0; border-radius: 8px; padding: 14px; margin-bottom: 22px;">
        <div style="font-size: 13.5px; color: #166534; font-weight: 700; display: flex; align-items: center; gap: 6px; margin-bottom: 5px;">
          <span>📝</span> ${reviewOnly ? 'Check with Your Examiner' : 'Required Action &mdash; Create a Blank File:'}
        </div>
        <div style="font-size: 13px; color: #15803d; line-height: 1.5;">
          ${reviewOnly ? 'Ask your examiner whether this file is permitted. Your current answer attachment has been kept.' : 'Use a new answer file created during this exam, or a reference file explicitly approved by your examiner. An application process may contain more than one open document.'}
        </div>
      </div>

      <div style="display: flex; justify-content: flex-end;">
        <button id="btnAcknowledgeFileClosed" 
                style="background: #f59e0b; color: #ffffff; border: none; padding: 11px 24px; border-radius: 6px; font-size: 13.5px; font-weight: 700; cursor: pointer; transition: background 0.15s ease; box-shadow: 0 4px 6px -1px rgba(245, 158, 11, 0.3);">
          ${reviewOnly ? 'I Understand' : 'I Understand &mdash; I Will Create a New File'}
        </button>
      </div>
    </div>
  `;

  modal.style.display = 'flex';

  const btn = document.getElementById('btnAcknowledgeFileClosed');
  if (btn) {
    btn.onclick = /* Function purpose: Handles interaction with btn.onclick. */ () => {
      modal.style.display = 'none';
      if (window.api && typeof window.api.clearClipboard === 'function') {
        window.api.clearClipboard();
      }
    };
  }
}

// Function purpose: Stops exam interaction when the server reports that the session has ended.
async function handleSessionTerminated(reason) {
  isSubmitted = true;
  if (statusInterval) clearInterval(statusInterval);
  if (timerInterval) clearInterval(timerInterval);
  await window.api.finishExam().catch(console.error);

  let termOverlay = document.getElementById('sessionTerminatedOverlay');
  if (!termOverlay) {
    termOverlay = document.createElement('div');
    termOverlay.id = 'sessionTerminatedOverlay';
    termOverlay.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
      background: rgba(15, 23, 42, 0.96); backdrop-filter: blur(8px);
      z-index: 1000000; display: flex; flex-direction: column;
      align-items: center; justify-content: center; text-align: center; color: white; padding: 24px;
    `;
    document.body.appendChild(termOverlay);
  }
  termOverlay.innerHTML = `
    <div style="background:#ef4444; width:64px; height:64px; border-radius:50%; display:flex; align-items:center; justify-content:center; margin-bottom:16px;">
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>
    </div>
    <h1 style="font-size:24px; font-weight:700; margin-bottom:8px; color:#f87171;">SESSION TERMINATED BY EXAMINER</h1>
    <p style="font-size:15px; color:#cbd5e1; max-width:480px; margin-bottom:24px; line-height:1.5;">
      Reason: <strong>"${escapeHtml(String(reason || 'Terminated by examiner for integrity violation'))}"</strong>
    </p>
    <div style="background:#1e293b; border:1px solid #334155; padding:12px 20px; border-radius:6px; font-size:13px; color:#94a3b8;">
      Your exam inputs have been locked by the examiner. Closing IntegrityFlow in <strong id="termExitCountdown">4</strong>s...
    </div>
  `;

  let remaining = 4;
  const cd = setInterval(() => {
    remaining -= 1;
    const el = document.getElementById('termExitCountdown');
    if (el) el.textContent = String(Math.max(0, remaining));
    if (remaining <= 0) {
      clearInterval(cd);
      if (window.api && typeof window.api.quitApp === 'function') {
        window.api.quitApp().catch(console.error);
      }
    }
  }, 1000);
}

// Function purpose: Auto-finishes and exits the Candidate App when the examiner ends the exam.
let examEndHandled = false;
async function handleExamEndedByTeacher() {
  if (examEndHandled) return;
  examEndHandled = true;
  if (statusInterval) clearInterval(statusInterval);
  if (timerInterval) clearInterval(timerInterval);

  // Best-effort auto-submit if candidate hasn't submitted yet
  if (!isSubmitted && typeof autoSubmitExam === 'function') {
    try {
      await autoSubmitExam();
    } catch (e) {
      console.warn('[ExamScreen] Auto-submit on teacher end failed:', e);
    }
  }
  isSubmitted = true;
  await window.api.finishExam().catch(console.error);
  if (sessionInfo?.sessionId) {
    localStorage.removeItem(`integrityflow_draft_${sessionInfo.sessionId}`);
  }

  let endOverlay = document.getElementById('examEndedOverlay');
  if (!endOverlay) {
    endOverlay = document.createElement('div');
    endOverlay.id = 'examEndedOverlay';
    endOverlay.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
      background: rgba(15, 23, 42, 0.96); backdrop-filter: blur(8px);
      z-index: 1000000; display: flex; flex-direction: column;
      align-items: center; justify-content: center; text-align: center; color: white; padding: 24px;
    `;
    document.body.appendChild(endOverlay);
  }
  endOverlay.innerHTML = `
    <div style="background:#10b981; width:64px; height:64px; border-radius:50%; display:flex; align-items:center; justify-content:center; margin-bottom:16px;">
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
    </div>
    <h1 style="font-size:24px; font-weight:700; margin-bottom:8px; color:#34d399;">EXAM ENDED BY EXAMINER</h1>
    <p style="font-size:15px; color:#cbd5e1; max-width:480px; margin-bottom:24px; line-height:1.5;">
      Your exam session has ended and monitoring has stopped.
    </p>
    <div style="background:#1e293b; border:1px solid #334155; padding:12px 20px; border-radius:6px; font-size:13px; color:#94a3b8;">
      Closing IntegrityFlow automatically in <strong id="endExitCountdown">3</strong>s...
    </div>
  `;

  let remaining = 3;
  const cd = setInterval(() => {
    remaining -= 1;
    const el = document.getElementById('endExitCountdown');
    if (el) el.textContent = String(Math.max(0, remaining));
    if (remaining <= 0) {
      clearInterval(cd);
      if (window.api && typeof window.api.quitApp === 'function') {
        window.api.quitApp().catch(console.error);
      }
    }
  }, 1000);
}

// Function purpose: Restores the candidate answer draft from local storage.
function restoreDraft() {
  const answerText = document.getElementById('answerText');
  const saveStatus = document.getElementById('saveStatus');
  if (!answerText || !sessionInfo) return;

  const draftKey = `integrityflow_draft_${sessionInfo.sessionId}`;
  const saved = localStorage.getItem(draftKey);
  if (saved) {
    answerText.value = saved;
    updateWordCount();
    if (saveStatus) saveStatus.textContent = "Restored local draft";
  }
}

// Function purpose: Saves the current answer locally so it can be recovered after a disruption.
function saveDraft() {
  const answerText = document.getElementById('answerText');
  const saveStatus = document.getElementById('saveStatus');
  if (!answerText || !sessionInfo) return;

  const draftKey = `integrityflow_draft_${sessionInfo.sessionId}`;
  localStorage.setItem(draftKey, answerText.value);
  
  const now = new Date().toLocaleTimeString();
  if (saveStatus) saveStatus.textContent = `Auto-saved at ${now}`;
  updateWordCount();
}

// Function purpose: Counts the words in the current answer and updates the display.
function updateWordCount() {
  const answerText = document.getElementById('answerText');
  const wordCountEl = document.getElementById('wordCount');
  if (!answerText || !wordCountEl) return;

  const text = answerText.value.trim();
  const words = text ? text.split(/\s+/).length : 0;
  wordCountEl.textContent = `Word count: ${words} words`;
  const charCountEl = document.getElementById('charCount');
  if (charCountEl) {
    const chars = answerText.value.length;
    charCountEl.textContent = `${chars} character${chars === 1 ? '' : 's'}`;
  }
  return words;
}

let activePdfDocument = null;
let pdfRenderVersion = 0;

// Function purpose: Renders the exam PDF onto high-DPI <canvas> elements via pdfjs-dist with no download/print toolbar.
async function renderPdf(buffer, container) {
  if (activePdfDocument) {
    try { await activePdfDocument.destroy(); } catch {}
    activePdfDocument = null;
  }

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: true
  });
  const pdfDoc = await loadingTask.promise;
  activePdfDocument = pdfDoc;

  let currentScale = 1.25;
  const MIN_SCALE = 0.6;
  const MAX_SCALE = 2.4;

  const wrapper = document.createElement('div');
  wrapper.className = 'pdf-viewer-shell';

  const toolbar = document.createElement('div');
  toolbar.className = 'pdf-toolbar';

  const pageMeta = document.createElement('span');
  pageMeta.className = 'pdf-page-meta';
  pageMeta.textContent = `${pdfDoc.numPages} ${pdfDoc.numPages === 1 ? 'page' : 'pages'} · Read-only`;

  const zoomControls = document.createElement('div');
  zoomControls.className = 'pdf-zoom-controls';

  const btnOut = document.createElement('button');
  btnOut.type = 'button';
  btnOut.className = 'pdf-zoom-btn';
  btnOut.textContent = '−';
  btnOut.title = 'Zoom out';

  const zoomLabel = document.createElement('span');
  zoomLabel.className = 'pdf-zoom-label';

  const btnIn = document.createElement('button');
  btnIn.type = 'button';
  btnIn.className = 'pdf-zoom-btn';
  btnIn.textContent = '+';
  btnIn.title = 'Zoom in';

  const btnFit = document.createElement('button');
  btnFit.type = 'button';
  btnFit.className = 'pdf-zoom-btn pdf-zoom-fit';
  btnFit.textContent = 'Fit Width';
  btnFit.title = 'Fit page to viewer width';

  zoomControls.append(btnOut, zoomLabel, btnIn, btnFit);
  toolbar.append(pageMeta, zoomControls);

  const pagesStack = document.createElement('div');
  pagesStack.className = 'pdf-canvas-stack';

  wrapper.append(toolbar, pagesStack);
  container.replaceChildren(wrapper);

  async function computeFitWidthScale() {
    const firstPage = await pdfDoc.getPage(1);
    const baseViewport = firstPage.getViewport({ scale: 1 });
    const availableWidth = Math.max(320, (container.clientWidth || 640) - 44);
    return Math.min(MAX_SCALE, Math.max(MIN_SCALE, availableWidth / baseViewport.width));
  }

  async function renderAllPages(scale) {
    const myVersion = ++pdfRenderVersion;
    currentScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
    zoomLabel.textContent = `${Math.round(currentScale * 100)}%`;
    btnOut.disabled = currentScale <= MIN_SCALE + 0.01;
    btnIn.disabled = currentScale >= MAX_SCALE - 0.01;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const fragment = document.createDocumentFragment();
    const pageEntries = [];

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      if (myVersion !== pdfRenderVersion) return;
      const page = await pdfDoc.getPage(pageNum);
      if (myVersion !== pdfRenderVersion) return;
      const viewport = page.getViewport({ scale: currentScale });

      const pageCard = document.createElement('div');
      pageCard.className = 'pdf-page-card';

      const canvas = document.createElement('canvas');
      canvas.className = 'pdf-page-canvas';
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      canvas.setAttribute('draggable', 'false');

      const pageFooter = document.createElement('div');
      pageFooter.className = 'pdf-page-number';
      pageFooter.textContent = `Page ${pageNum} of ${pdfDoc.numPages}`;

      pageCard.append(canvas, pageFooter);
      fragment.appendChild(pageCard);
      pageEntries.push({ page, canvas, viewport });
    }

    if (myVersion !== pdfRenderVersion) return;
    pagesStack.replaceChildren(fragment);

    for (const { page, canvas, viewport } of pageEntries) {
      if (myVersion !== pdfRenderVersion) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      await page.render({ canvasContext: ctx, viewport }).promise;
    }
  }

  btnOut.addEventListener('click', () => renderAllPages(currentScale - 0.15));
  btnIn.addEventListener('click', () => renderAllPages(currentScale + 0.15));
  btnFit.addEventListener('click', async () => renderAllPages(await computeFitWidthScale()));

  const initialScale = await computeFitWidthScale();
  await renderAllPages(initialScale);
}

// Function purpose: Sanitizes converted DOCX HTML by stripping active tags, event handlers, and unsafe URL schemes.
function sanitizeDocxHtml(rawHtml) {
  const doc = new DOMParser().parseFromString(String(rawHtml || ''), 'text/html');
  const blockedTags = 'script,iframe,object,embed,link,style,meta,base,form,input,button,textarea,select,svg,math';
  doc.querySelectorAll(blockedTags).forEach(el => el.remove());
  doc.body.querySelectorAll('*').forEach(el => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = String(attr.value || '').trim().toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc') {
        el.removeAttribute(attr.name);
        continue;
      }
      if (['href', 'src', 'xlink:href', 'action', 'formaction'].includes(name)) {
        const safeImageData = name === 'src' && el.tagName === 'IMG' && /^data:image\/(png|jpeg|jpg|gif|webp);base64,/i.test(val);
        const safeHttp = /^https?:\/\//i.test(val) || val.startsWith('#');
        if (!safeImageData && !safeHttp) {
          el.removeAttribute(attr.name);
        }
      }
    }
  });
  return doc.body.innerHTML;
}

// Function purpose: Converts the exam Word document into sanitized content for the paper viewer.
async function renderDocx(buffer, container) {
  const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
  const wrapper = document.createElement('div');
  wrapper.className = 'docx-container';
  wrapper.innerHTML = sanitizeDocxHtml(result.value);
  container.replaceChildren(wrapper);
}

// Setup Event Listeners
window.addEventListener('DOMContentLoaded', /* Function purpose: Handles the DOMContentLoaded event and updates the associated screen or process state. */ () => {
  window.api.onPythonCrash(/* Function purpose: Displays a calm notice when the local monitoring sidecar restarts or fails. */ (info) => {
    console.warn('Python monitoring process event:', info);
    let banner = document.getElementById('pythonCrashNotice');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'pythonCrashNotice';
      banner.style.cssText = `
        position: fixed; top: 68px; left: 50%; transform: translateX(-50%);
        background: #fef3c7; color: #92400e; border: 1.5px solid #f59e0b;
        padding: 10px 18px; border-radius: 8px; box-shadow: 0 8px 20px rgba(0,0,0,0.12);
        z-index: 999998; font-size: 13px; font-weight: 600; max-width: 90%;
      `;
      document.body.appendChild(banner);
    }
    if (info?.recovered) {
      banner.style.background = '#ecfdf5';
      banner.style.color = '#065f46';
      banner.style.borderColor = '#10b981';
      banner.textContent = 'Monitoring service reconnected automatically.';
      banner.style.display = 'block';
      setTimeout(() => { if (banner) banner.style.display = 'none'; }, 5000);
    } else if (info?.restarting) {
      banner.style.background = '#fef3c7';
      banner.style.color = '#92400e';
      banner.style.borderColor = '#f59e0b';
      banner.textContent = 'Monitoring service interrupted — reconnecting automatically and notifying examiner…';
      banner.style.display = 'block';
    } else {
      banner.style.background = '#fef2f2';
      banner.style.color = '#991b1b';
      banner.style.borderColor = '#ef4444';
      banner.textContent = 'Monitoring service stopped unexpectedly. Your examiner has been notified — please contact your invigilator.';
      banner.style.display = 'block';
    }
  });

  init();

  // Enforce clipboard & copy/cut/paste lockdown during exam
  ['copy', 'cut', 'paste', 'contextmenu'].forEach(/* Function purpose: Runs document.addEventListener as part of this callback’s processing. */ evt => {
    document.addEventListener(evt, /* Function purpose: Runs e.preventDefault as part of this callback’s processing. */ (e) => {
      e.preventDefault();
      if (window.api && window.api.clearClipboard) {
        window.api.clearClipboard();
      }
    }, true);
  });

  window.addEventListener('keydown', /* Function purpose: Handles the keydown event and updates the associated screen or process state. */ (e) => {
    const isCtrlOrCmd = e.ctrlKey || e.metaKey;
    const key = e.key ? e.key.toLowerCase() : '';
    if ((isCtrlOrCmd && ['c', 'v', 'x', 'insert'].includes(key)) || (e.shiftKey && key === 'insert')) {
      e.preventDefault();
      if (window.api && window.api.clearClipboard) {
        window.api.clearClipboard();
      }
    }
  }, true);

  window.addEventListener('focus', /* Function purpose: Handles the focus event and updates the associated screen or process state. */ () => {
    if (window.api && window.api.clearClipboard) {
      window.api.clearClipboard();
    }
  });

  // Tab Switching (Typed Answer / Attach File / Diagram Board)
  const tabTextBtn = document.getElementById('tabTextBtn');
  const tabFileBtn = document.getElementById('tabFileBtn');
  const tabBoardBtn = document.getElementById('tabBoardBtn');
  const tabTextContent = document.getElementById('tabTextContent');
  const tabFileContent = document.getElementById('tabFileContent');
  const tabBoardContent = document.getElementById('tabBoardContent');

  const switchAnswerTab = (target) => {
    const pairs = [
      ['text', tabTextBtn, tabTextContent],
      ['file', tabFileBtn, tabFileContent],
      ['board', tabBoardBtn, tabBoardContent]
    ];
    pairs.forEach(([key, btn, pane]) => {
      if (btn) btn.classList.toggle('active', key === target);
      if (pane) pane.classList.toggle('active', key === target);
    });
    if (target === 'board' && whiteboardApi) {
      requestAnimationFrame(() => whiteboardApi.resizeAndRedraw());
    }
  };

  if (tabTextBtn) tabTextBtn.addEventListener('click', () => switchAnswerTab('text'));
  if (tabFileBtn) tabFileBtn.addEventListener('click', () => switchAnswerTab('file'));
  if (tabBoardBtn) tabBoardBtn.addEventListener('click', () => switchAnswerTab('board'));

  // Initialize Diagram Whiteboard, Resizable Split Pane, and Editor Comfort Bar
  whiteboardApi = setupDiagramWhiteboard();
  setupSplitResizer();
  setupEditorComfortBar();

  // Auto-save on typing
  const answerText = document.getElementById('answerText');
  if (answerText) {
    answerText.addEventListener('input', /* Function purpose: Handles the input event and updates the associated screen or process state. */ () => {
      saveDraft();
    });
  }

  // File Upload Handling
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');
  const fileCard = document.getElementById('fileCard');
  const fileName = document.getElementById('fileName');
  const fileSize = document.getElementById('fileSize');
  const removeFileBtn = document.getElementById('removeFileBtn');

  if (dropzone && fileInput) {
    dropzone.addEventListener('click', /* Function purpose: Handles the click event and updates the associated screen or process state. */ () => fileInput.click());
    
    dropzone.addEventListener('dragover', /* Function purpose: Handles the dragover event and updates the associated screen or process state. */ (e) => {
      e.preventDefault();
      dropzone.style.borderColor = '#2563eb';
    });
    
    dropzone.addEventListener('dragleave', /* Function purpose: Handles the dragleave event and updates the associated screen or process state. */ () => {
      dropzone.style.borderColor = '#cbd5e1';
    });

    dropzone.addEventListener('drop', /* Function purpose: Handles the drop event and updates the associated screen or process state. */ (e) => {
      e.preventDefault();
      dropzone.style.borderColor = '#cbd5e1';
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFileSelect(e.dataTransfer.files[0]);
      }
    });

    fileInput.addEventListener('change', /* Function purpose: Handles the change event and updates the associated screen or process state. */ (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleFileSelect(e.target.files[0]);
      }
    });

    if (removeFileBtn) {
      removeFileBtn.addEventListener('click', /* Function purpose: Handles the click event and updates the associated screen or process state. */ () => {
        selectedFile = null;
        fileInput.value = '';
        fileCard.style.display = 'none';
        dropzone.style.display = 'block';
      });
    }
  }

  // Function purpose: Checks a selected submission file and updates the attachment display.
  function handleFileSelect(file) {
    if (!file) return;

    // Check if the file is pre-existing (modified prior to exam session start)
    const examStartTimeMs = (sessionInfo && sessionInfo.startTime) 
      ? new Date(sessionInfo.startTime).getTime() 
      : startTime;

    // If file was last modified more than 30 seconds before candidate joined / exam started
    if (file.lastModified && examStartTimeMs && file.lastModified < (examStartTimeMs - 30000)) {
      console.warn(`[ExamScreen] Blocked upload of pre-existing file: ${file.name} (lastModified: ${new Date(file.lastModified).toISOString()})`);
      showPreExistingFileModal({
        fileName: file.name,
        appName: 'File Upload',
        reason: `Pre-existing file blocked: "${file.name}" was modified before this exam session started (${new Date(file.lastModified).toLocaleTimeString()}).`
      });
      selectedFile = null;
      if (fileInput) fileInput.value = '';
      if (fileCard) fileCard.style.display = 'none';
      if (dropzone) dropzone.style.display = 'block';
      return;
    }

    selectedFile = file;
    fileName.textContent = file.name;
    const kb = (file.size / 1024).toFixed(1);
    fileSize.textContent = `${kb} KB`;
    fileCard.style.display = 'flex';
    dropzone.style.display = 'none';
  }

  // Submission Dialog & Flow
  const submitExamBtn = document.getElementById('submitExamBtn');
  const confirmModal = document.getElementById('confirmModal');
  const cancelSubmitBtn = document.getElementById('cancelSubmitBtn');
  const confirmSubmitBtn = document.getElementById('confirmSubmitBtn');
  const errorAlert = document.getElementById('errorAlert');
  const errorAlertMsg = document.getElementById('errorAlertMsg');
  const retryBtn = document.getElementById('retryBtn');

  if (submitExamBtn) {
    submitExamBtn.addEventListener('click', /* Function purpose: Handles the click event and updates the associated screen or process state. */ () => {
      // Re-validate attached file before displaying submit summary modal
      if (selectedFile) {
        const examStartTimeMs = (sessionInfo && sessionInfo.startTime) 
          ? new Date(sessionInfo.startTime).getTime() 
          : startTime;
        if (selectedFile.lastModified && examStartTimeMs && selectedFile.lastModified < (examStartTimeMs - 30000)) {
          showPreExistingFileModal({
            fileName: selectedFile.name,
            appName: 'File Upload',
            reason: `Pre-existing file blocked: "${selectedFile.name}" was modified before this exam session started.`
          });
          selectedFile = null;
          if (fileInput) fileInput.value = '';
          if (fileCard) fileCard.style.display = 'none';
          if (dropzone) dropzone.style.display = 'block';
          return;
        }
      }

      const typed = answerText ? answerText.value.trim() : '';
      const hasDiagram = whiteboardStrokes.length > 0;
      if (!typed && !selectedFile && !hasDiagram) {
        alert("Please enter a typed answer, draw a diagram, or attach an answer file before submitting.");
        return;
      }

      // Populate Modal Summary
      const words = typed ? typed.split(/\s+/).length : 0;
      document.getElementById('summaryWords').textContent = `${words} words`;
      document.getElementById('summaryFile').textContent = selectedFile ? selectedFile.name : 'None';
      const summaryDiagram = document.getElementById('summaryDiagram');
      if (summaryDiagram) {
        summaryDiagram.textContent = hasDiagram ? `Included (${whiteboardStrokes.length} strokes)` : 'None';
      }

      confirmModal.style.display = 'flex';
    });
  }

  if (cancelSubmitBtn) {
    cancelSubmitBtn.addEventListener('click', /* Function purpose: Handles the click event and updates the associated screen or process state. */ () => {
      confirmModal.style.display = 'none';
    });
  }

  if (confirmSubmitBtn) {
    confirmSubmitBtn.addEventListener('click', /* Function purpose: Handles the click event and updates the associated screen or process state. */ async () => {
      confirmModal.style.display = 'none';
      await performSubmission();
    });
  }

  if (retryBtn) {
    retryBtn.addEventListener('click', /* Function purpose: Handles the click event and updates the associated screen or process state. */ async () => {
      errorAlert.style.display = 'none';
      await performSubmission(autoSubmitting);
    });
  }

  // Function purpose: Triggers submission when the exam timer expires.
  async function handleAutoSubmit() {
    const autoModal = document.getElementById('autoSubmitModal');
    if (autoModal) autoModal.style.display = 'flex';
    const confirmModal = document.getElementById('confirmModal');
    if (confirmModal) confirmModal.style.display = 'none';
    await performSubmission(true);
  }
  autoSubmitExam = handleAutoSubmit;

  // Function purpose: Collects the answer and attachment, sends them to the server and handles the result.
  async function performSubmission(isAutoSubmit = false) {
    if (!sessionInfo || isSubmitted || submissionInFlight) return;
    submissionInFlight = true;

    if (errorAlert) errorAlert.style.display = 'none';
    if (submitExamBtn) {
      submitExamBtn.disabled = true;
      submitExamBtn.innerHTML = `<span>${isAutoSubmit ? 'Auto-Submitting...' : 'Submitting...'}</span>`;
    }

    try {
      const formData = new FormData();
      formData.append('sessionId', sessionInfo.sessionId);
      if (isAutoSubmit) {
        formData.append('autoSubmitted', 'true');
      }
      if (answerText && answerText.value.trim()) {
        formData.append('answerText', answerText.value.trim());
      }
      if (selectedFile) {
        const examStartTimeMs = (sessionInfo && sessionInfo.startTime) 
          ? new Date(sessionInfo.startTime).getTime() 
          : startTime;
        if (selectedFile.lastModified && examStartTimeMs && selectedFile.lastModified < (examStartTimeMs - 30000)) {
          console.warn(`[ExamScreen] Dropped pre-existing file "${selectedFile.name}" prior to HTTP post.`);
          selectedFile = null;
        } else {
          formData.append('file', selectedFile);
        }
      }

      if (whiteboardStrokes.length > 0 && whiteboardApi) {
        const diagramBlob = await whiteboardApi.exportPngBlob();
        if (diagramBlob) {
          formData.append('diagram', diagramBlob, 'whiteboard_diagram.png');
        }
      }

      const submissionUrl = `${sessionInfo.serverUrl}/submissions`;
      const response = await fetch(submissionUrl, {
        signal: AbortSignal.timeout(60000),
        method: 'POST',
        headers: getSessionAuthHeaders(),
        body: formData
      });

      if (!response.ok) {
        const errData = await response.json().catch(/* Function purpose: Handles a rejected asynchronous operation and reports or recovers from its failure. */ () => ({}));
        throw new Error(errData.error || `HTTP ${response.status}`);
      }

      // Success!
      isSubmitted = true;
      await window.api.finishExam().catch(console.error);
      if (timerInterval) clearInterval(timerInterval);
      if (statusInterval) clearInterval(statusInterval);
      localStorage.removeItem(`integrityflow_draft_${sessionInfo.sessionId}`);

      const autoModal = document.getElementById('autoSubmitModal');
      if (autoModal) autoModal.style.display = 'none';

      document.getElementById('answerWorkspace').style.display = 'none';
      document.getElementById('successScreen').style.display = 'flex';
      
      const badge = document.getElementById('monitoringBadge');
      if (badge) {
        badge.style.background = '#f1f5f9';
        badge.style.color = '#475569';
        badge.style.borderColor = '#cbd5e1';
        badge.innerHTML = `<span>✓ Exam Submitted</span>`;
      }
    } catch (err) {
      console.error('Submission failed:', err);
      // Hide blocking auto-submit modal and stop 1s timer loop so the candidate can click Retry cleanly
      const autoModal = document.getElementById('autoSubmitModal');
      if (autoModal) autoModal.style.display = 'none';
      if (isAutoSubmit && timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
      }
      if (submitExamBtn) {
        submitExamBtn.disabled = false;
        submitExamBtn.innerHTML = `<span>Submit Exam</span>`;
      }
      
      if (errorAlert) {
        errorAlertMsg.textContent = `Submission failed: ${err.message}. Click Retry to submit again.`;
        errorAlert.style.display = 'flex';
      }
    } finally { submissionInFlight = false; }
  }

  // Test violation button handler (strictly hidden and disabled outside APP_MODE=dev)
  const testBtn = document.getElementById('testViolationBtn');
  if (testBtn) {
    window.api.getSessionInfo().then(info => {
      if (info?.isDevMode === true) {
        testBtn.style.display = 'inline-flex';
        testBtn.addEventListener('click', /* Function purpose: Handles the click event and updates the associated screen or process state. */ async () => {
          const latest = await window.api.getSessionInfo();
          const payload = {
            sessionId: latest ? latest.sessionId : "unknown",
            type: "second_person_detected",
            severity: 4,
            timestamp: new Date().toISOString(),
            details: { confidence: 0.95, duration: 3000 }
          };
          window.api.sendTestViolation(payload);
          testBtn.textContent = 'Sent!';
          setTimeout(/* Function purpose: Runs the delayed follow-up after the configured timeout. */ () => { testBtn.textContent = 'Test Alert'; }, 1500);
        });
      } else {
        testBtn.remove();
      }
    }).catch(() => {
      testBtn.remove();
    });
  }

  // Real-time offline buffer status events from Electron IPC
  if (window.api && typeof window.api.onBufferStatusChanged === 'function') {
    window.api.onBufferStatusChanged(/* Function purpose: Runs updateBufferStatusUI as part of this callback’s processing. */ (status) => {
      updateBufferStatusUI(status ? status.pendingCount : 0);
    });
  }

  // Pre-existing file blocked modal listener
  if (window.api && typeof window.api.onPreExistingFileBlocked === 'function') {
    window.api.onPreExistingFileBlocked(/* Function purpose: Runs console.log as part of this callback’s processing. */ (data) => {
      console.log('[CandidateApp] Received pre-existing file blocked event:', data);
      showPreExistingFileModal(data);
    });
  }

  // Setup Student Chat Subsystem
  setupStudentChat();
});

// ==========================================
// In-Exam Chat & Examiner Inquiry System
// ==========================================
let isChatDrawerOpen = false;
let studentChatMessagesList = [];
let unreadMessageCount = 0;
let seenChatMsgIds = new Set();

// Function purpose: Connects the candidate chat controls and message polling.
function setupStudentChat() {
  const chatBtn = document.getElementById('floatingChatBtn');
  const chatDrawer = document.getElementById('studentChatDrawer');
  const closeBtn = document.getElementById('closeChatDrawerBtn');
  const chatForm = document.getElementById('studentChatForm');
  const chatInput = document.getElementById('studentChatInput');

  if (chatBtn && chatDrawer) {
    chatBtn.addEventListener('click', /* Function purpose: Handles the click event and updates the associated screen or process state. */ () => {
      isChatDrawerOpen = !isChatDrawerOpen;
      chatDrawer.style.display = isChatDrawerOpen ? 'flex' : 'none';
      if (isChatDrawerOpen) {
        unreadMessageCount = 0;
        updateChatUnreadBadge();
        const msgContainer = document.getElementById('studentChatMessages');
        if (msgContainer) msgContainer.scrollTop = msgContainer.scrollHeight;
        if (chatInput) chatInput.focus();
      }
    });
  }

  if (closeBtn && chatDrawer) {
    closeBtn.addEventListener('click', /* Function purpose: Handles the click event and updates the associated screen or process state. */ () => {
      isChatDrawerOpen = false;
      chatDrawer.style.display = 'none';
    });
  }

  if (chatForm && chatInput) {
    chatForm.addEventListener('submit', /* Function purpose: Handles the submit event and updates the associated screen or process state. */ async (e) => {
      e.preventDefault();
      const text = chatInput.value.trim();
      if (!text) return;
      chatInput.value = '';
      await sendStudentChatMessage(text);
    });
  }
}

// Function purpose: Updates the number of unread examiner messages.
function updateChatUnreadBadge() {
  const badge = document.getElementById('chatUnreadBadge');
  if (!badge) return;
  if (unreadMessageCount > 0 && !isChatDrawerOpen) {
    badge.textContent = unreadMessageCount > 9 ? '9+' : unreadMessageCount;
    badge.style.display = 'inline-block';
  } else {
    badge.style.display = 'none';
  }
}

// Function purpose: Fetches examiner messages for the current candidate session.
async function fetchStudentMessages() {
  if (!sessionInfo || !sessionInfo.sessionId || !sessionInfo.serverUrl) return;

  try {
    const examQuery = sessionInfo.examId ? `?examId=${encodeURIComponent(sessionInfo.examId)}` : '';
    const res = await fetch(`${sessionInfo.serverUrl}/messages/${sessionInfo.sessionId}${examQuery}`, {
      headers: getSessionAuthHeaders(),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return;
    const data = await res.json();
    const newMessages = Array.isArray(data) ? data : (data.messages || []);

    // Check for incoming new messages from teacher/broadcaster
    let newlyArrivedExaminerMsgs = 0;
    for (const msg of newMessages) {
      const mId = (msg._id || msg.id)?.toString();
      if (mId && !seenChatMsgIds.has(mId)) {
        seenChatMsgIds.add(mId);
        if (msg.sender === 'teacher' || msg.isBroadcast) {
          newlyArrivedExaminerMsgs++;
          if (!isChatDrawerOpen) {
            showExaminerChatToast(msg);
          }
        }
      }
    }

    if (!isChatDrawerOpen && newlyArrivedExaminerMsgs > 0) {
      unreadMessageCount += newlyArrivedExaminerMsgs;
      updateChatUnreadBadge();
    }

    studentChatMessagesList = newMessages;
    renderStudentMessages();
  } catch (err) {
    console.warn('Failed to sync student chat messages:', err);
  }
}

// Function purpose: Displays chat messages in the conversation panel.
function renderStudentMessages() {
  const container = document.getElementById('studentChatMessages');
  if (!container) return;

  const welcomeHtml = `
    <div class="chat-welcome-box">
      💡 Have a clarification or typo concern on the question paper? Send a message here &mdash; your examiner will reply directly or publish an announcement.
    </div>
  `;

  if (studentChatMessagesList.length === 0) {
    container.innerHTML = welcomeHtml;
    return;
  }

  const itemsHtml = studentChatMessagesList.map(/* Function purpose: Transforms each entry into the value needed by this operation. */ msg => {
    const isMine = msg.sender === 'candidate' || msg.sender === 'student';
    const isBroadcast = msg.isBroadcast;
    const timeStr = new Date(msg.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    let bubbleClass = isMine ? 'mine' : 'theirs';
    if (isBroadcast) bubbleClass = 'theirs broadcast';

    let senderLabel = isMine ? 'You' : (isBroadcast ? 'EXAMINER ANNOUNCEMENT' : 'Examiner');

    return `
      <div class="chat-msg ${bubbleClass}">
        <div style="font-size: 10px; font-weight: 700; margin-bottom: 2px; color: ${isBroadcast ? '#b45309' : (isMine ? '#1d4ed8' : '#475569')};">
          ${senderLabel}
        </div>
        <div class="chat-bubble">
          ${escapeHtml(msg.text)}
        </div>
        <div class="chat-msg-meta" style="${isMine ? 'text-align: right;' : ''}">
          ${timeStr}
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = welcomeHtml + itemsHtml;
  container.scrollTop = container.scrollHeight;
}

// Function purpose: Validates and sends the candidate message to the examiner.
async function sendStudentChatMessage(text) {
  if (!sessionInfo || !sessionInfo.sessionId || !sessionInfo.serverUrl) return;

  try {
    const payload = {
      sessionId: sessionInfo.sessionId,
      examId: sessionInfo.examId,
      sender: 'student',
      senderName: sessionInfo.studentName || sessionInfo.candidateName || 'Candidate',
      rollNumber: sessionInfo.rollNumber || sessionInfo.studentId || '',
      studentId: sessionInfo.studentId || '',
      text: text.trim()
    };

    const res = await fetch(`${sessionInfo.serverUrl}/messages`, {
      method: 'POST',
      headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });

    if (res.ok) {
      const data = await res.json();
      const msgObj = data.message || data;
      const mId = (msgObj._id || msgObj.id)?.toString();
      if (mId && !seenChatMsgIds.has(mId)) {
        seenChatMsgIds.add(mId);
        studentChatMessagesList.push(msgObj);
        renderStudentMessages();
      } else if (!mId) {
        studentChatMessagesList.push(msgObj);
        renderStudentMessages();
      }
    }
  } catch (err) {
    console.error('Failed to send student message:', err);
  }
}

// Function purpose: Notifies the candidate of a new examiner chat message.
function showExaminerChatToast(msg) {
  let toast = document.getElementById('examinerChatToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'examinerChatToast';
    toast.style.cssText = `
      position: fixed; bottom: 80px; right: 24px;
      background: #0f172a; color: #ffffff; border: 1px solid #3b82f6;
      padding: 12px 16px; border-radius: 10px; box-shadow: 0 10px 25px -3px rgba(0,0,0,0.3);
      z-index: 99999; font-size: 13px; max-width: 340px;
      display: flex; flex-direction: column; gap: 6px;
      cursor: pointer; animation: slideUp 0.3s ease;
    `;
    toast.onclick = /* Function purpose: Handles interaction with toast.onclick. */ () => {
      const chatBtn = document.getElementById('floatingChatBtn');
      if (chatBtn) chatBtn.click();
      toast.style.display = 'none';
    };
    document.body.appendChild(toast);
  }

  const isBroadcast = msg.isBroadcast;
  toast.innerHTML = `
    <div style="display: flex; align-items: center; justify-content: space-between;">
      <span style="font-weight: 700; color: ${isBroadcast ? '#fbbf24' : '#60a5fa'}; font-size: 12px;">
        ${isBroadcast ? 'EXAM BROADCAST' : 'EXAMINER REPLY'}
      </span>
      <span style="font-size: 11px; color: #94a3b8;">Click to open</span>
    </div>
    <div style="color: #f1f5f9; line-height: 1.35; word-break: break-word;">
      ${escapeHtml(msg.text)}
    </div>
  `;
  toast.style.display = 'flex';
  setTimeout(/* Function purpose: Runs the delayed follow-up after the configured timeout. */ () => {
    if (toast) toast.style.display = 'none';
  }, 7000);
}

// Function purpose: Escapes text before inserting it into HTML to prevent markup injection.
function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

// Function purpose: Initializes the vector-backed Diagram Whiteboard tab for drawing diagrams submitted with answers.
function setupDiagramWhiteboard() {
  const canvas = document.getElementById('diagramCanvas');
  const wrap = document.getElementById('wbCanvasWrap');
  if (!canvas || !wrap) return null;

  const ctx = canvas.getContext('2d');
  const strokeCountEl = document.getElementById('wbStrokeCount');
  const boardStatusDot = document.getElementById('boardStatusDot');
  const widthSelect = document.getElementById('wbStrokeWidth');
  const undoBtn = document.getElementById('wbUndoBtn');
  const clearBtn = document.getElementById('wbClearBtn');
  const expandBtn = document.getElementById('wbExpandBtn');
  const boardTabPane = document.getElementById('tabBoardContent');

  let currentTool = 'pen';
  let currentColor = '#141518';
  let currentWidth = 3.5;
  let isDrawing = false;
  let activeStroke = null;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const storageKey = () => `integrityflow_wb_${sessionInfo?.sessionId || 'draft'}`;

  const updateMeta = () => {
    const count = whiteboardStrokes.length;
    if (strokeCountEl) strokeCountEl.textContent = `${count} stroke${count === 1 ? '' : 's'}`;
    if (boardStatusDot) boardStatusDot.style.display = count > 0 ? 'inline-block' : 'none';
    try {
      localStorage.setItem(storageKey(), JSON.stringify(whiteboardStrokes));
    } catch (_) {}
  };

  // Restore saved whiteboard draft if present
  try {
    const saved = localStorage.getItem(storageKey());
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) whiteboardStrokes = parsed;
    }
  } catch (_) {}

  const drawStroke = (targetCtx, stroke, w, h) => {
    if (!stroke || !stroke.points || stroke.points.length === 0) return;
    targetCtx.save();
    targetCtx.lineCap = 'round';
    targetCtx.lineJoin = 'round';
    targetCtx.lineWidth = stroke.tool === 'eraser' ? stroke.width * 4 : stroke.width;
    targetCtx.strokeStyle = stroke.tool === 'eraser' ? '#FFFFFF' : stroke.color;

    const pts = stroke.points.map(([nx, ny]) => [nx * w, ny * h]);
    const [x0, y0] = pts[0];
    const [x1, y1] = pts[pts.length - 1];

    targetCtx.beginPath();
    if (stroke.tool === 'pen' || stroke.tool === 'eraser') {
      targetCtx.moveTo(x0, y0);
      for (let i = 1; i < pts.length; i++) {
        targetCtx.lineTo(pts[i][0], pts[i][1]);
      }
      if (pts.length === 1) targetCtx.lineTo(x0 + 0.1, y0 + 0.1);
      targetCtx.stroke();
    } else if (stroke.tool === 'line') {
      targetCtx.moveTo(x0, y0);
      targetCtx.lineTo(x1, y1);
      targetCtx.stroke();
    } else if (stroke.tool === 'arrow') {
      targetCtx.moveTo(x0, y0);
      targetCtx.lineTo(x1, y1);
      targetCtx.stroke();
      const angle = Math.atan2(y1 - y0, x1 - x0);
      const headLen = Math.max(10, stroke.width * 3.5);
      targetCtx.beginPath();
      targetCtx.moveTo(x1, y1);
      targetCtx.lineTo(x1 - headLen * Math.cos(angle - Math.PI / 6), y1 - headLen * Math.sin(angle - Math.PI / 6));
      targetCtx.moveTo(x1, y1);
      targetCtx.lineTo(x1 - headLen * Math.cos(angle + Math.PI / 6), y1 - headLen * Math.sin(angle + Math.PI / 6));
      targetCtx.stroke();
    } else if (stroke.tool === 'rect') {
      targetCtx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    } else if (stroke.tool === 'ellipse') {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const rx = Math.abs(x1 - x0) / 2;
      const ry = Math.abs(y1 - y0) / 2;
      targetCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      targetCtx.stroke();
    }
    targetCtx.restore();
  };

  const redraw = () => {
    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;
    if (!cssW || !cssH) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    for (const stroke of whiteboardStrokes) {
      drawStroke(ctx, stroke, cssW, cssH);
    }
    if (activeStroke) {
      drawStroke(ctx, activeStroke, cssW, cssH);
    }
  };

  const resizeAndRedraw = () => {
    const rect = wrap.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    redraw();
  };

  const getNormPoint = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / (rect.width || 1)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / (rect.height || 1)));
    return [x, y];
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (isSubmitted) return;
    canvas.setPointerCapture?.(e.pointerId);
    isDrawing = true;
    const pt = getNormPoint(e);
    activeStroke = { tool: currentTool, color: currentColor, width: currentWidth, points: [pt] };
    redraw();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!isDrawing || !activeStroke) return;
    const pt = getNormPoint(e);
    if (currentTool === 'pen' || currentTool === 'eraser') {
      activeStroke.points.push(pt);
    } else {
      activeStroke.points = [activeStroke.points[0], pt];
    }
    redraw();
  });

  const finishStroke = () => {
    if (!isDrawing || !activeStroke) return;
    isDrawing = false;
    whiteboardStrokes.push(activeStroke);
    activeStroke = null;
    redraw();
    updateMeta();
  };

  canvas.addEventListener('pointerup', finishStroke);
  canvas.addEventListener('pointercancel', finishStroke);

  document.querySelectorAll('[data-wb-tool]').forEach(btn => {
    btn.addEventListener('click', () => {
      currentTool = btn.getAttribute('data-wb-tool');
      document.querySelectorAll('[data-wb-tool]').forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  document.querySelectorAll('[data-wb-color]').forEach(btn => {
    btn.addEventListener('click', () => {
      currentColor = btn.getAttribute('data-wb-color');
      document.querySelectorAll('[data-wb-color]').forEach(b => b.classList.toggle('active', b === btn));
      if (currentTool === 'eraser') {
        currentTool = 'pen';
        document.querySelectorAll('[data-wb-tool]').forEach(b => b.classList.toggle('active', b.getAttribute('data-wb-tool') === 'pen'));
      }
    });
  });

  if (widthSelect) {
    widthSelect.addEventListener('change', () => {
      currentWidth = parseFloat(widthSelect.value) || 3.5;
    });
  }

  if (undoBtn) {
    undoBtn.addEventListener('click', () => {
      if (whiteboardStrokes.length > 0) {
        whiteboardStrokes.pop();
        redraw();
        updateMeta();
      }
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (whiteboardStrokes.length > 0) {
        whiteboardStrokes = [];
        redraw();
        updateMeta();
      }
    });
  }

  const setExpanded = (expanded) => {
    if (!boardTabPane || !expandBtn) return;
    boardTabPane.classList.toggle('wb-expanded', expanded);
    expandBtn.textContent = expanded ? 'Exit Fullscreen' : 'Expand';
    requestAnimationFrame(() => resizeAndRedraw());
  };

  if (expandBtn && boardTabPane) {
    expandBtn.addEventListener('click', () => {
      setExpanded(!boardTabPane.classList.contains('wb-expanded'));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && boardTabPane.classList.contains('wb-expanded')) {
        setExpanded(false);
      }
    });
  }

  window.addEventListener('resize', resizeAndRedraw);
  updateMeta();

  const exportPngBlob = () => new Promise((resolve) => {
    if (whiteboardStrokes.length === 0) return resolve(null);
    const outW = 1400;
    const outH = 900;
    const off = document.createElement('canvas');
    off.width = outW;
    off.height = outH;
    const octx = off.getContext('2d');
    octx.fillStyle = '#FFFFFF';
    octx.fillRect(0, 0, outW, outH);
    for (const stroke of whiteboardStrokes) {
      drawStroke(octx, stroke, outW, outH);
    }
    off.toBlob((blob) => resolve(blob || null), 'image/png');
  });

  return { resizeAndRedraw, exportPngBlob };
}

// Function purpose: Enables smooth horizontal dragging of the split divider between Question Paper and Answer Workspace.
function setupSplitResizer() {
  const resizer = document.getElementById('splitResizer');
  const container = document.querySelector('.split-container');
  const leftPanel = document.querySelector('.left-panel');
  if (!resizer || !container || !leftPanel) return;

  let dragging = false;

  const setRatio = (pct) => {
    const clamped = Math.max(28, Math.min(72, pct));
    leftPanel.style.flex = `0 0 ${clamped}%`;
    if (whiteboardApi) {
      requestAnimationFrame(() => whiteboardApi.resizeAndRedraw());
    }
  };

  resizer.addEventListener('pointerdown', (e) => {
    dragging = true;
    resizer.classList.add('dragging');
    resizer.setPointerCapture?.(e.pointerId);
    document.body.style.cursor = 'col-resize';
  });

  resizer.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const rect = container.getBoundingClientRect();
    if (!rect.width) return;
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    setRatio(pct);
  });

  const stopDrag = () => {
    if (!dragging) return;
    dragging = false;
    resizer.classList.remove('dragging');
    document.body.style.cursor = '';
  };

  resizer.addEventListener('pointerup', stopDrag);
  resizer.addEventListener('pointercancel', stopDrag);
  resizer.addEventListener('dblclick', () => setRatio(50));
}

// Function purpose: Wires A-/A+ font size and monospace toggle controls for comfortable exam writing.
function setupEditorComfortBar() {
  const textarea = document.getElementById('answerText');
  const btnDec = document.getElementById('editorFontDec');
  const btnInc = document.getElementById('editorFontInc');
  const label = document.getElementById('editorFontSizeLabel');
  const btnMono = document.getElementById('editorMonoToggle');
  if (!textarea) return;

  let fontSize = 15;
  const applySize = (size) => {
    fontSize = Math.max(12, Math.min(22, size));
    textarea.style.fontSize = `${fontSize}px`;
    if (label) label.textContent = `${fontSize}px`;
  };

  if (btnDec) btnDec.addEventListener('click', () => applySize(fontSize - 1));
  if (btnInc) btnInc.addEventListener('click', () => applySize(fontSize + 1));
  if (btnMono) {
    btnMono.addEventListener('click', () => {
      const isMono = textarea.classList.toggle('editor-mono');
      btnMono.classList.toggle('active', isMono);
    });
  }
  applySize(fontSize);
}
