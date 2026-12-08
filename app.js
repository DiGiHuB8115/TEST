// === 4-Side Print Margin Editor (Top / Right / Bottom / Left in mm) ===
    function getPrintMargins() {
      try {
        const raw = localStorage.getItem('dh_print_margins');
        if (raw) {
          const m = JSON.parse(raw);
          return {
            top: isNaN(+m.top) ? 5 : +m.top,
            right: isNaN(+m.right) ? 5 : +m.right,
            bottom: isNaN(+m.bottom) ? 5 : +m.bottom,
            left: isNaN(+m.left) ? 5 : +m.left
          };
        }
      } catch (e) {}
      return { top: 5, right: 5, bottom: 5, left: 5 };
    }

    function syncMarginInputsToUI() {
      const m = getPrintMargins();
      if ($('mTopInp')) $('mTopInp').value = m.top;
      if ($('mRightInp')) $('mRightInp').value = m.right;
      if ($('mBottomInp')) $('mBottomInp').value = m.bottom;
      if ($('mLeftInp')) $('mLeftInp').value = m.left;
      const badge = $('marginBtnBadge');
      if (badge) badge.textContent = (m.top === m.right && m.right === m.bottom && m.bottom === m.left) ? `${m.top}mm` : `${m.top}/${m.right}/${m.bottom}/${m.left}`;
    }

    function togglePrintMarginEditor() {
      const box = $('printMarginEditorBox');
      if (!box) return;
      syncMarginInputsToUI();
      box.classList.toggle('hidden');
    }

    function saveAndApplyPrintMargins() {
      const m = {
        top: Math.max(0, Math.min(25, parseFloat($('mTopInp').value) || 0)),
        right: Math.max(0, Math.min(25, parseFloat($('mRightInp').value) || 0)),
        bottom: Math.max(0, Math.min(25, parseFloat($('mBottomInp').value) || 0)),
        left: Math.max(0, Math.min(25, parseFloat($('mLeftInp').value) || 0))
      };
      try { localStorage.setItem('dh_print_margins', JSON.stringify(m)); } catch (e) {}
      syncMarginInputsToUI();
      const paper = getSelectedPaperSize();
      applyPaperSizeRule(paper);
      renderVisualSheetPreviewForPaper(paper);
      const box = $('printMarginEditorBox');
      if (box) box.classList.add('hidden');
      toast(`📏 Print margins saved (${m.top}mm, ${m.right}mm, ${m.bottom}mm, ${m.left}mm)!`);
    }

    function resetPrintMargins5mm() {
      try { localStorage.setItem('dh_print_margins', JSON.stringify({ top: 5, right: 5, bottom: 5, left: 5 })); } catch (e) {}
      syncMarginInputsToUI();
      const paper = getSelectedPaperSize();
      applyPaperSizeRule(paper);
      renderVisualSheetPreviewForPaper(paper);
      toast('📏 Print margins reset to 5mm on all 4 sides!');
    }


    // === Manual & Timed Automatic Backup System (15s Countdown + Spinning 3D Icon) ===
    let autoBackupSetting = localStorage.getItem('dh_auto_backup_setting') || '15m';
    if (autoBackupSetting === '15') autoBackupSetting = '15m';
    let autoBackupTimerId = null;
    let autoBackupRemainingSec = 900;

    function parseBackupIntervalSec(val) {
      if (!val || val === '0') return 0;
      if (String(val).endsWith('s')) return parseInt(val, 10) || 15;
      if (String(val).endsWith('m')) return (parseInt(val, 10) || 15) * 60;
      return (parseInt(val, 10) || 15) * 60;
    }

    function formatCountdown(sec) {
      if (sec <= 0) return 'Off';
      if (sec < 60) return `${sec}s`;
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      return `${m}:${String(s).padStart(2, '0')}`;
    }

    function updateLastBackupLabel(msg) {
      const el = $('lastBackupStatusText');
      if (el) el.textContent = msg;
    }

    const DRIVE_BACKUP_FOLDER_ID = '1CRa0qaDPuv4R3TPMXrW4s9bHy_wGOqTk';

    function cleanupOldDailyBackups(retentionDays = 30) {
      try {
        const raw = localStorage.getItem('dh_daily_backups');
        const map = raw ? JSON.parse(raw) : {};
        const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
        let changed = false;
        Object.keys(map).forEach(dateKey => {
          const ts = Date.parse(dateKey);
          if (!isNaN(ts) && ts < cutoff) {
            delete map[dateKey];
            changed = true;
          }
        });
        if (changed) localStorage.setItem('dh_daily_backups', JSON.stringify(map));
        return map;
      } catch (e) { return {}; }
    }

    async function performBackupSnapshot(isAuto = false) {
      const todayKey = new Date().toISOString().slice(0, 10);
      const payload = {
        appName: 'DiGi_HuB',
        version: appVersion,
        backedUpAt: new Date().toISOString(),
        driveBackupFolderId: DRIVE_BACKUP_FOLDER_ID,
        retentionDays: 30,
        bills,
        serviceList,
        paymentSources,
        branding: { brandLogoUrl, secondLogoUrl, brandSignText, signLogoUrl }
      };
      const jsonStr = JSON.stringify(payload, null, 2);
      const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      // 1. Replace Main Backup + Save Daily Dated Backup + Auto-Delete >30 Days
      try {
        localStorage.setItem('dh_auto_backup_data', jsonStr);
        localStorage.setItem('dh_auto_backup_last', timeLabel);
        const dailyMap = cleanupOldDailyBackups(30);
        dailyMap[todayKey] = { savedAt: payload.backedUpAt, billCount: bills.length, data: payload };
        localStorage.setItem('dh_daily_backups', JSON.stringify(dailyMap));
      } catch (e) {}

      if (!isAuto) {
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `DiGi_HuB_Backup_${todayKey}_v${appVersion}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      }

      // 2. Sync Main + Daily Backup to Google Drive Backup Folder via Apps Script
      let driveSynced = false;
      if (typeof url === 'string' && url.startsWith('https://') && typeof postSheet === 'function') {
        try {
          driveSynced = await postSheet({
            action: 'driveBackup',
            folderId: DRIVE_BACKUP_FOLDER_ID,
            folderName: 'Backup',
            appName: 'DiGi_HuB',
            mainFileName: 'DiGi_HuB_Main_Backup.json',
            dailyFileName: `DiGi_HuB_Backup_${todayKey}.json`,
            retentionDays: 30,
            data: jsonStr
          });
        } catch (e) {}
      }

      // 3. Replace Main Backup on GitHub if configured
      let ghPushed = false;
      try {
        ghPushed = await autoPushSingleFileToGitHub('bills-data.json', jsonStr, isAuto ? 'Auto-Backup' : 'Manual-Backup');
      } catch (e) {}

      const tags = [driveSynced ? 'Drive ✓' : '', ghPushed ? 'GitHub ✓' : ''].filter(Boolean).join(' + ');
      updateLastBackupLabel(`${isAuto ? 'Auto' : 'Manual'}: ${timeLabel} (${tags || 'Local ✓'})`);
      if (!isAuto) toast(`💾 Backup saved${tags ? ' & synced (' + tags + ')' : '!'}`);
    }

    function runManualBackupNow() {
      if (isAppUnlocked) performBackupSnapshot(false);
      else requestPassword('Run Manual Backup', () => performBackupSnapshot(false));
    }

    function setAutoBackupInterval(val) {
      autoBackupSetting = String(val || '0');
      try { localStorage.setItem('dh_auto_backup_setting', autoBackupSetting); } catch (e) {}
      startAutoBackupTimer();
      const totalSec = parseBackupIntervalSec(autoBackupSetting);
      toast(totalSec > 0 ? `⏰ Auto Backup set (${autoBackupSetting})` : '⏰ Auto Backup turned off', totalSec > 0 ? 'ok' : 'warn');
    }

    function startAutoBackupTimer() {
      if (autoBackupTimerId) { clearInterval(autoBackupTimerId); autoBackupTimerId = null; }
      const sel = $('autoBackupIntervalSel');
      if (sel) sel.value = autoBackupSetting;
      const last = localStorage.getItem('dh_auto_backup_last');
      if (last) updateLastBackupLabel(`Last Backup: ${last}`);
      const icon = $('autoBkpSpinIcon');
      const cdEl = $('autoBackupCountdown');
      const totalSec = parseBackupIntervalSec(autoBackupSetting);
      if (totalSec <= 0) {
        if (icon) icon.classList.remove('auto-bkp-spinning');
        if (cdEl) cdEl.textContent = 'Off';
        return;
      }
      if (icon) icon.classList.add('auto-bkp-spinning');
      autoBackupRemainingSec = totalSec;
      if (cdEl) cdEl.textContent = formatCountdown(autoBackupRemainingSec);
      autoBackupTimerId = setInterval(() => {
        autoBackupRemainingSec -= 1;
        if (autoBackupRemainingSec <= 0) {
          autoBackupRemainingSec = totalSec;
          performBackupSnapshot(true);
        }
        if (cdEl) cdEl.textContent = formatCountdown(autoBackupRemainingSec);
      }, 1000);
    }


    // === 3D Master Lock (1225), Auto-Versioning, 3-File Upload/Download & GitHub Sync ===
    let isAppUnlocked = false;
    let appVersion = localStorage.getItem('dh_app_version') || '12.1';
    let autoVersionEnabled = localStorage.getItem('dh_auto_version') !== 'false';
    let stagedUploadFiles = { json: null, js: null, html: null };

    function updateMasterLockUI() {
      const btn = $('masterLockBtn');
      const txt = $('masterLockText');
      const rect = $('lockBodyRect');
      const ghPill = $('ghLockStatusPill');
      if (!btn || !txt) return;
      if (isAppUnlocked) {
        btn.classList.add('is-unlocked');
        txt.textContent = 'OPEN';
        txt.className = 'text-[11px] font-black tracking-wide text-emerald-300';
        if (rect) rect.setAttribute('fill', 'url(#lockUnlockedGrad)');
        if (ghPill) {
          ghPill.textContent = '🔓 3D LOCK OPEN';
          ghPill.className = 'px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-400/40';
        }
      } else {
        btn.classList.remove('is-unlocked');
        txt.textContent = 'LOCKED';
        txt.className = 'text-[11px] font-black tracking-wide text-amber-300';
        if (rect) rect.setAttribute('fill', 'url(#lockBodyGrad)');
        if (ghPill) {
          ghPill.textContent = '🔒 3D LOCKED';
          ghPill.className = 'px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-400/40';
        }
      }
    }

    function setMasterLockState(unlocked) {
      isAppUnlocked = Boolean(unlocked);
      updateMasterLockUI();
    }

    function toggleMasterLock() {
      if (isAppUnlocked) {
        setMasterLockState(false);
        toast('🔒 App locked securely!');
      } else {
        requestPassword('Unlock 3D Security Lock', () => {
          setMasterLockState(true);
          toast('🔓 3D Lock opened!');
        });
      }
    }

    function lockAndCloseSetup() {
      closeSetupModal();
      setMasterLockState(false);
      toast('🔒 Settings saved & 3D Lock secured!');
    }

    function switchSetupTab(tabName) {
      const isGh = tabName === 'github';
      if ($('setupTabSheets')) $('setupTabSheets').classList.toggle('hidden', isGh);
      if ($('setupTabGithub')) $('setupTabGithub').classList.toggle('hidden', !isGh);
      if ($('tabBtnSheets')) $('tabBtnSheets').className = isGh
        ? 'card w-full min-h-[54px] py-3.5 px-6 rounded-2xl text-sm sm:text-base font-black text-sky-300 border-2 border-sky-500/40 cursor-pointer flex items-center justify-center gap-2.5 transition-all active:scale-[0.97]'
        : 'glass-switch-sheets w-full min-h-[54px] py-3.5 px-6 rounded-2xl text-sm sm:text-base font-black cursor-pointer flex items-center justify-center gap-2.5';
      if ($('tabBtnGithub')) $('tabBtnGithub').className = isGh
        ? 'glass-switch-github w-full min-h-[54px] py-3.5 px-6 rounded-2xl text-sm sm:text-base font-black cursor-pointer flex items-center justify-center gap-2.5'
        : 'card w-full min-h-[54px] py-3.5 px-6 rounded-2xl text-sm sm:text-base font-black text-purple-300 border-2 border-purple-500/50 cursor-pointer flex items-center justify-center gap-2.5 transition-all active:scale-[0.97]';
    }

    function openSetupWithTab(tabName) {
      const openFn = () => {
        setMasterLockState(true);
        openSetupModalUnlocked();
        switchSetupTab(tabName);
      };
      if (isAppUnlocked) openFn();
      else requestPassword(tabName === 'github' ? 'Open GitHub Sync & Upload' : 'Open Google Sheets Setup', openFn);
    }

    function renderAppVersionUI() {
      const badge = $('appVersionBadge');
      if (badge) badge.textContent = `v${appVersion}`;
      const lbl = $('settingsVersionLabel');
      if (lbl) lbl.textContent = `v${appVersion}`;
      const chk = $('autoVersionChk');
      if (chk) chk.checked = autoVersionEnabled;
      document.title = `DiGi HuB — AI Bill Payment & Google Sheet Automation (Version ${appVersion})`;
    }

    function bumpAppVersion(reason = 'Update') {
      if (!autoVersionEnabled) return;
      const parts = String(appVersion || '12.1').split('.');
      const major = parseInt(parts[0], 10) || 12;
      const minor = (parseInt(parts[1], 10) || 0) + 1;
      appVersion = `${major}.${minor}`;
      try { localStorage.setItem('dh_app_version', appVersion); } catch (e) {}
      renderAppVersionUI();
      toast(`${reason} saved — Auto-updated to v${appVersion}`);
      if (typeof url === 'string' && url.startsWith('https://') && typeof postSheet === 'function') {
        postSheet({ action: 'versionUpdate', version: appVersion, reason, updatedAt: new Date().toISOString() }).catch(() => {});
      }
    }

    function toggleAutoVersionSetting(checked) {
      autoVersionEnabled = Boolean(checked);
      try { localStorage.setItem('dh_auto_version', String(autoVersionEnabled)); } catch (e) {}
      renderAppVersionUI();
      toast(autoVersionEnabled ? 'Auto-versioning enabled!' : 'Auto-versioning disabled.', autoVersionEnabled ? 'ok' : 'warn');
    }

    function manualBumpVersion() {
      requestPassword('Publish New Version', () => {
        const parts = String(appVersion || '12.1').split('.');
        const major = parseInt(parts[0], 10) || 12;
        const minor = (parseInt(parts[1], 10) || 0) + 1;
        appVersion = `${major}.${minor}`;
        try { localStorage.setItem('dh_auto_version', 'true'); localStorage.setItem('dh_app_version', appVersion); } catch (e) {}
        renderAppVersionUI();
        toast(`New version v${appVersion} published!`);
      });
    }

    function downloadFullHtmlFile() {
      const run = () => {
        const htmlContent = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
        const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `DiGi_HuB_v${appVersion}_Full.html`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        toast(`Downloaded DiGi_HuB_v${appVersion}_Full.html`);
      };
      if (isAppUnlocked) run(); else requestPassword('Download Full HTML', run);
    }

    function downloadExtractedJsFile() {
      const run = () => {
        const scripts = Array.from(document.querySelectorAll('script:not([src])'));
        const jsText = scripts.map(s => s.textContent).join('\n\n');
        const blob = new Blob([jsText], { type: 'text/javascript;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `app_v${appVersion}.js`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        toast(`Downloaded app_v${appVersion}.js`);
      };
      if (isAppUnlocked) run(); else requestPassword('Download JS File', run);
    }

    function downloadJsonBackup() {
      const run = () => {
        const payload = {
          version: appVersion,
          exportedAt: new Date().toISOString(),
          bills,
          serviceList,
          paymentSources,
          branding: { brandLogoUrl, secondLogoUrl, brandSignText, signLogoUrl }
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `DiGi_HuB_Backup_v${appVersion}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        toast(`Exported backup JSON (v${appVersion})`);
      };
      if (isAppUnlocked) run(); else requestPassword('Download JSON Backup', run);
    }

    function mergeBillsSmart(existingBills, incomingBills) {
      const map = new Map();
      (existingBills || []).forEach(b => { if (b && b.billNo) map.set(String(b.billNo), b); });
      (incomingBills || []).forEach(b => { if (b && b.billNo) map.set(String(b.billNo), b); });
      return Array.from(map.values());
    }

    async function autoPushSingleFileToGitHub(targetPath, content, reasonLabel) {
      const owner = (($('ghOwnerInp') && $('ghOwnerInp').value) || localStorage.getItem('dh_gh_owner') || '').trim();
      const repo = (($('ghRepoInp') && $('ghRepoInp').value) || localStorage.getItem('dh_gh_repo') || '').trim();
      const branch = (($('ghBranchInp') && $('ghBranchInp').value) || localStorage.getItem('dh_gh_branch') || 'main').trim() || 'main';
      const token = (($('ghTokenInp') && $('ghTokenInp').value) || localStorage.getItem('dh_gh_token') || '').trim();
      if (!owner || !repo || !token) return false;
      await ghPutFile(owner, repo, branch, token, targetPath, content, `DiGi HuB v${appVersion}: Auto-replace ${targetPath} (${reasonLabel})`);
      return true;
    }

    function handleTypedFileUpload(input, kind) {
      const file = input && input.files && input.files[0];
      if (!file) return;
      setMasterLockState(true); // Open 3D Lock during upload
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const content = String(ev.target.result || '');
        let targetRepoPath = file.name;
        if (kind === 'json') {
          targetRepoPath = 'bills-data.json';
          try {
            const data = JSON.parse(content);
            if (data && (data.short_name || data.icons)) {
              targetRepoPath = 'manifest.json';
            } else {
              if (Array.isArray(data.bills)) { bills = mergeBillsSmart(bills, data.bills); saveLocal(); }
              if (Array.isArray(data.serviceList) && data.serviceList.length) { serviceList = data.serviceList; saveServicesLocal(); }
              if (data.paymentSources) { paymentSources = data.paymentSources; savePaymentSourcesLocal(); }
              renderServices();
              render();
            }
          } catch (e) {}
          stagedUploadFiles.json = { name: targetRepoPath, content };
          if ($('jsonUploadStatus')) $('jsonUploadStatus').textContent = `✓ ${targetRepoPath}`;
          bumpAppVersion('JSON Auto-Update');
        } else if (kind === 'js') {
          targetRepoPath = 'app.js';
          stagedUploadFiles.js = { name: targetRepoPath, content };
          if ($('jsUploadStatus')) $('jsUploadStatus').textContent = `✓ ${targetRepoPath}`;
          bumpAppVersion('JS Auto-Update');
        } else if (kind === 'html') {
          targetRepoPath = 'index.html';
          stagedUploadFiles.html = { name: targetRepoPath, content };
          if ($('htmlUploadStatus')) $('htmlUploadStatus').textContent = `✓ ${targetRepoPath}`;
          bumpAppVersion('HTML Auto-Update');
        }

        // Automatically replace on GitHub if configured
        try {
          const pushed = await autoPushSingleFileToGitHub(targetRepoPath, content, kind.toUpperCase());
          if (pushed) {
            toast(`🚀 Auto-replaced ${targetRepoPath} on GitHub (v${appVersion})!`);
          } else {
            toast(`✓ ${targetRepoPath} ready (v${appVersion}). Add GitHub config to auto-sync.`);
          }
        } catch (err) {
          toast(`GitHub Auto-Sync Error: ${err.message}`, 'err');
        } finally {
          input.value = '';
          setTimeout(() => {
            setMasterLockState(false); // Re-lock 3D Lock automatically
            toast('🔒 Upload complete — 3D Lock secured!');
          }, 1200);
        }
      };
      reader.readAsText(file);
    }

    function loadGitHubConfigToUI() {
      try {
        if ($('ghOwnerInp')) $('ghOwnerInp').value = localStorage.getItem('dh_gh_owner') || '';
        if ($('ghRepoInp')) $('ghRepoInp').value = localStorage.getItem('dh_gh_repo') || '';
        if ($('ghBranchInp')) $('ghBranchInp').value = localStorage.getItem('dh_gh_branch') || 'main';
        if ($('ghTokenInp')) $('ghTokenInp').value = localStorage.getItem('dh_gh_token') || '';
      } catch (e) {}
    }

    function saveGitHubConfig() {
      const run = () => {
        try {
          localStorage.setItem('dh_gh_owner', ($('ghOwnerInp').value || '').trim());
          localStorage.setItem('dh_gh_repo', ($('ghRepoInp').value || '').trim());
          localStorage.setItem('dh_gh_branch', ($('ghBranchInp').value || 'main').trim() || 'main');
          localStorage.setItem('dh_gh_token', ($('ghTokenInp').value || '').trim());
        } catch (e) {}
        bumpAppVersion('GitHub Config');
      };
      if (isAppUnlocked) run(); else requestPassword('Save GitHub Config', run);
    }

    async function ghPutFile(owner, repo, branch, token, path, content, message) {
      const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;
      let sha = undefined;
      try {
        const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, {
          headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github.v3+json' }
        });
        if (getRes.ok) {
          const existing = await getRes.json();
          sha = existing.sha;
        }
      } catch (e) {}
      const encoded = btoa(unescape(encodeURIComponent(content)));
      const res = await fetch(apiUrl, {
        method: 'PUT',
        headers: {
          Authorization: `token ${token}`,
          Accept: 'application/vnd.github.v3+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ message, content: encoded, branch, sha })
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`GitHub ${path}: ${res.status} ${errText.slice(0, 120)}`);
      }
      return res.json();
    }

    async function pushCurrentAppToGitHub() {
      const run = async () => {
        const owner = ($('ghOwnerInp').value || localStorage.getItem('dh_gh_owner') || '').trim();
        const repo = ($('ghRepoInp').value || localStorage.getItem('dh_gh_repo') || '').trim();
        const branch = ($('ghBranchInp').value || localStorage.getItem('dh_gh_branch') || 'main').trim() || 'main';
        const token = ($('ghTokenInp').value || localStorage.getItem('dh_gh_token') || '').trim();
        if (!owner || !repo || !token) return toast('Enter GitHub Owner, Repo & Token first!', 'warn');
        setMasterLockState(true);
        toast('Pushing files to GitHub...');
        try {
          if (stagedUploadFiles.json) {
            await ghPutFile(owner, repo, branch, token, stagedUploadFiles.json.name, stagedUploadFiles.json.content, `DiGi HuB v${appVersion}: Upload ${stagedUploadFiles.json.name}`);
          }
          if (stagedUploadFiles.js) {
            await ghPutFile(owner, repo, branch, token, stagedUploadFiles.js.name, stagedUploadFiles.js.content, `DiGi HuB v${appVersion}: Upload ${stagedUploadFiles.js.name}`);
          }
          const htmlToPush = stagedUploadFiles.html ? stagedUploadFiles.html.content : ('<!DOCTYPE html>\n' + document.documentElement.outerHTML);
          const htmlPath = stagedUploadFiles.html ? stagedUploadFiles.html.name : 'index.html';
          await ghPutFile(owner, repo, branch, token, htmlPath, htmlToPush, `DiGi HuB v${appVersion}: Auto-update`);
          bumpAppVersion('GitHub Push');
        } catch (err) {
          toast(`GitHub Error: ${err.message}`, 'err');
        } finally {
          setTimeout(() => setMasterLockState(false), 1000);
        }
      };
      if (isAppUnlocked) run(); else requestPassword('Push to GitHub', run);
    }

    async function pushBillsJsonToGitHub() {
      const run = async () => {
        const owner = ($('ghOwnerInp').value || localStorage.getItem('dh_gh_owner') || '').trim();
        const repo = ($('ghRepoInp').value || localStorage.getItem('dh_gh_repo') || '').trim();
        const branch = ($('ghBranchInp').value || localStorage.getItem('dh_gh_branch') || 'main').trim() || 'main';
        const token = ($('ghTokenInp').value || localStorage.getItem('dh_gh_token') || '').trim();
        if (!owner || !repo || !token) return toast('Enter GitHub Owner, Repo & Token first!', 'warn');
        setMasterLockState(true);
        toast('Pushing bills-data.json to GitHub...');
        try {
          const jsonText = JSON.stringify({ version: appVersion, updatedAt: new Date().toISOString(), bills }, null, 2);
          await ghPutFile(owner, repo, branch, token, 'bills-data.json', jsonText, `DiGi HuB v${appVersion}: Bills JSON Sync`);
          bumpAppVersion('GitHub Bills Sync');
        } catch (err) {
          toast(`GitHub Error: ${err.message}`, 'err');
        } finally {
          setTimeout(() => setMasterLockState(false), 1000);
        }
      };
      if (isAppUnlocked) run(); else requestPassword('Push Bills JSON to GitHub', run);
    }

    let bills = [], url = '', activeBill = null, serviceList = [], manualCharge = false, nameManual = false;
    let selectedA6BillNos = new Set();
    let activeBankFilter = 'ALL';
    let isBankScoreExpanded = false;
    let editingBillNo = null, adminPass = '1225', pendingPassCallback = null, expectedPasswordOverride = null, isSyncing = false;
    let deferredInstallPrompt = null;
    let editingSrvIndex = null, selectedSrvIconKey = 'bolt', selectedSrvColorKey = 'amber';
    let isServiceSectionExpanded = false;
    let shareQueue = [], shareQueueIdx = 0;
    let brandLogoUrl = 'https://i.ibb.co/hFvg9KYy/Di-Gi-PAY.png';
    let secondLogoUrl = '';
    let brandSignText = 'Auth. Sign - DiGi HuB';
    let signLogoUrl = '';
    let currentPhoneSavedConsumers = [];

    const DEFAULT_PAYMENT_SOURCES = {
      'CREDIT CARD': ['HDFC CREDIT CARD', 'SBI CREDIT CARD', 'ICICI CREDIT CARD'],
      'WALLET': ['SHOP WALLET', 'POCKET WALLET', 'PAYTM / PHONEPE WALLET'],
      'BANK': ['FEDERAL BANK', 'SBI BANK', 'CANARA BANK']
    };
    const PAY_CAT_STYLES = [
      { bg: 'linear-gradient(135deg, rgba(168,85,247,0.42), rgba(126,34,206,0.32))', border: '#C084FC', text: '#F3E8FF' },
      { bg: 'linear-gradient(135deg, rgba(16,185,129,0.42), rgba(5,150,105,0.32))', border: '#34D399', text: '#D1FAE5' },
      { bg: 'linear-gradient(135deg, rgba(14,165,233,0.42), rgba(2,132,199,0.32))', border: '#38BDF8', text: '#BAE6FD' },
      { bg: 'linear-gradient(135deg, rgba(245,158,11,0.42), rgba(234,88,12,0.32))', border: '#FBBF24', text: '#FEF08A' },
      { bg: 'linear-gradient(135deg, rgba(236,72,153,0.42), rgba(190,24,93,0.32))', border: '#F472B6', text: '#FCE7F3' }
    ];

    /* Consistent Color Palette per Bank / Payment Source */
    const BANK_COLOR_PALETTE = [
      { bg: 'rgba(14, 165, 233, 0.25)', border: '#38BDF8', text: '#7DD3FC', dot: '#0EA5E9' },  // Sky Blue
      { bg: 'rgba(245, 158, 11, 0.25)', border: '#FBBF24', text: '#FDE68A', dot: '#F59E0B' },  // Amber Gold
      { bg: 'rgba(168, 85, 247, 0.25)', border: '#C084FC', text: '#E9D5FF', dot: '#A855F7' },  // Royal Purple
      { bg: 'rgba(236, 72, 153, 0.25)', border: '#F472B6', text: '#FBCFE8', dot: '#EC4899' },  // Rose Pink
      { bg: 'rgba(20, 184, 166, 0.25)', border: '#2DD4BF', text: '#99F6E4', dot: '#14B8A6' },  // Teal
      { bg: 'rgba(249, 115, 22, 0.25)', border: '#FB923C', text: '#FED7AA', dot: '#F97316' },  // Vivid Orange
      { bg: 'rgba(99, 102, 241, 0.25)', border: '#818CF8', text: '#C7D2FE', dot: '#6366F1' },  // Indigo
      { bg: 'rgba(132, 204, 22, 0.25)', border: '#A3E635', text: '#D9F99D', dot: '#84CC16' },  // Lime Green
      { bg: 'rgba(6, 182, 212, 0.25)',  border: '#22D3EE', text: '#A5F3FC', dot: '#06B6D4' },  // Cyan
      { bg: 'rgba(244, 63, 94, 0.25)',  border: '#FB7185', text: '#FECDD3', dot: '#F43F5E' }   // Crimson
    ];

    function getPaymentSourceColor(sourceName) {
      const clean = String(sourceName || '').trim().toUpperCase();
      if (!clean) return BANK_COLOR_PALETTE[0];
      if (clean.includes('FEDERAL')) return BANK_COLOR_PALETTE[1]; // Amber Gold
      if (clean.includes('SBI'))     return BANK_COLOR_PALETTE[0]; // Sky Blue
      if (clean.includes('HDFC'))    return BANK_COLOR_PALETTE[2]; // Royal Purple
      if (clean.includes('ICICI'))   return BANK_COLOR_PALETTE[5]; // Vivid Orange
      if (clean.includes('CANARA'))  return BANK_COLOR_PALETTE[4]; // Teal
      if (clean.includes('WALLET'))  return BANK_COLOR_PALETTE[3]; // Rose Pink
      let hash = 0;
      for (let i = 0; i < clean.length; i++) {
        hash = ((hash << 5) - hash) + clean.charCodeAt(i);
        hash |= 0;
      }
      return BANK_COLOR_PALETTE[Math.abs(hash) % BANK_COLOR_PALETTE.length];
    }

    let paymentSources = JSON.parse(JSON.stringify(DEFAULT_PAYMENT_SOURCES));
    let defaultPaySelection = { category: 'BANK', source: 'FEDERAL BANK' };
    let activePayModalBillNo = null;
    let isPayManageOnlyMode = false;
    let activePayCat = 'BANK';
    let activePaySourceItem = '';

    const $ = id => document.getElementById(id);
    const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const toast = (m, t='ok') => {
      const b = $('toast');
      if (!b) return;
      b.textContent = m;
      b.style.background = t === 'err' ? '#ef4444' : t === 'warn' ? '#f59e0b' : '#10b981';
      b.classList.remove('hidden');
      clearTimeout(b._t);
      b._t = setTimeout(() => b.classList.add('hidden'), 3200);
    };

    /* 5-Second Logo Long-Press Upload & Auto-Resize to 512x512 px */
    let logoHoldTimer = null, logoHoldStartTime = 0;
    function initLogoLongPress() {
      const wrap = $('logoLongPressWrap');
      const bar = $('logoHoldBar');
      const inp = $('logo512FileInp');
      if (!wrap || !bar || !inp) return;

      const startHold = () => {
        logoHoldStartTime = Date.now();
        clearInterval(logoHoldTimer);
        logoHoldTimer = setInterval(() => {
          const elapsed = Date.now() - logoHoldStartTime;
          const pct = Math.min((elapsed / 5000) * 100, 100);
          bar.style.width = pct + '%';
          if (pct >= 100) {
            clearInterval(logoHoldTimer);
            bar.style.width = '0%';
            inp.click();
          }
        }, 50);
      };

      const cancelHold = () => {
        clearInterval(logoHoldTimer);
        bar.style.width = '0%';
      };

      wrap.addEventListener('pointerdown', startHold);
      wrap.addEventListener('pointerup', cancelHold);
      wrap.addEventListener('pointerleave', cancelHold);
      wrap.addEventListener('pointercancel', cancelHold);
    }

    function process512LogoUpload(input) {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = 512;
          canvas.height = 512;
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, 512, 512);
          ctx.drawImage(img, 0, 0, 512, 512);
          brandLogoUrl = canvas.toDataURL('image/png');
          try { localStorage.setItem('dh_brand_logo', brandLogoUrl); } catch (err) {}
          applyBrandingToDOM();
          toast('512×512 PNG Logo updated across header & receipts!');
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
      input.value = '';
    }

    /* Collapsible Glass-Effect Bank Payment Score Toggle */
    function toggleBankPaymentScore() {
      isBankScoreExpanded = !isBankScoreExpanded;
      const grid = $('bankScoreGlassGrid');
      const chev = $('bankScoreChevron');
      if (grid) {
        grid.classList.toggle('hidden', !isBankScoreExpanded);
      }
      if (chev) {
        chev.style.transform = isBankScoreExpanded ? 'rotate(180deg)' : 'rotate(0deg)';
      }
    }

    function onBankFilterChange(val) {
      activeBankFilter = val || 'ALL';
      const sel = $('bankFilterSelect');
      if (sel) sel.value = activeBankFilter;
      render();
      if (activeBankFilter !== 'ALL') {
        toast(`Filtered by: ${activeBankFilter}`);
      }
    }

    function toggleBankFilterBadge(sourceName) {
      const target = String(sourceName || '').trim().toUpperCase();
      if (activeBankFilter === target) {
        onBankFilterChange('ALL');
        toast('Showing all banks & sources');
      } else {
        onBankFilterChange(target);
      }
    }

    function savePaymentSourcesLocal() {
      try {
        localStorage.setItem('dh_payment_sources_v1', JSON.stringify(paymentSources));
        localStorage.setItem('dh_default_pay_source_v1', JSON.stringify(defaultPaySelection));
      } catch (e) {}
    }

    async function syncPaymentSourceStructureToSheet(actionType, categoryName, sourceName) {
      savePaymentSourcesLocal();
      if (url.startsWith('https://')) {
        await postSheet({
          action: 'syncPaymentSources',
          subAction: actionType,
          category: categoryName,
          source: sourceName,
          paymentSources: paymentSources,
          defaultSelection: defaultPaySelection
        });
      }
    }

    function openPaidSourceModal(billNo) {
      const target = bills.find(b => b.billNo === billNo);
      if (!target) return;

      activePayModalBillNo = billNo;
      isPayManageOnlyMode = false;

      const cats = Object.keys(paymentSources);
      if (defaultPaySelection && defaultPaySelection.category && paymentSources[defaultPaySelection.category]) {
        activePayCat = defaultPaySelection.category;
      } else {
        activePayCat = cats[0] || 'BANK';
      }

      const items = paymentSources[activePayCat] || [];
      if (defaultPaySelection && defaultPaySelection.source && items.includes(defaultPaySelection.source)) {
        activePaySourceItem = defaultPaySelection.source;
      } else {
        activePaySourceItem = items[0] || '';
      }

      $('paySrcModalTitle').textContent = '💳 Select Payment Source (Mark Paid)';
      $('paySrcModalSub').textContent = `${String(target.customerName || '').toUpperCase()} (${String(target.serviceType || '').toUpperCase()}) • Bill: ₹${(+target.billAmount).toFixed(2)}`;
      $('confirmPaySrcSaveBtn').classList.remove('hidden');
      $('newPayCatBox').classList.add('hidden');

      renderPaymentSourceModal();
      $('paymentSourceModal').classList.remove('hidden');
      $('paymentSourceModal').classList.add('flex');
    }

    function openPaymentSourceManager() {
      activePayModalBillNo = null;
      isPayManageOnlyMode = true;

      const cats = Object.keys(paymentSources);
      if (defaultPaySelection && defaultPaySelection.category && paymentSources[defaultPaySelection.category]) {
        activePayCat = defaultPaySelection.category;
      } else {
        activePayCat = cats[0] || 'BANK';
      }
      const items = paymentSources[activePayCat] || [];
      activePaySourceItem = (defaultPaySelection && items.includes(defaultPaySelection.source)) ? defaultPaySelection.source : (items[0] || '');

      $('paySrcModalTitle').textContent = '💳 Manage Payment Sources';
      $('paySrcModalSub').textContent = 'Add, edit, or set default Bank, Credit Card, Wallet & Custom Categories';
      $('confirmPaySrcSaveBtn').classList.add('hidden');
      $('newPayCatBox').classList.add('hidden');

      renderPaymentSourceModal();
      $('paymentSourceModal').classList.remove('hidden');
      $('paymentSourceModal').classList.add('flex');
    }

    function closePaymentSourceModal() {
      $('paymentSourceModal').classList.add('hidden');
      $('paymentSourceModal').classList.remove('flex');
      activePayModalBillNo = null;
    }

    function toggleNewPayCatBox() {
      const box = $('newPayCatBox');
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) $('newPayCatInp').focus();
    }

    async function addNewPaymentCategory() {
      const inp = $('newPayCatInp');
      const catName = inp.value.trim().toUpperCase();
      if (!catName) return toast('Enter category name!', 'warn');
      if (!paymentSources[catName]) {
        paymentSources[catName] = [];
        await syncPaymentSourceStructureToSheet('addCategory', catName, '');
      }
      activePayCat = catName;
      activePaySourceItem = paymentSources[catName][0] || '';
      inp.value = '';
      $('newPayCatBox').classList.add('hidden');
      renderPaymentSourceModal();
      toast(`Category "${catName}" added & synced!`);
    }

    function selectPaymentCategoryTab(catName) {
      activePayCat = catName;
      const items = paymentSources[catName] || [];
      if (defaultPaySelection && defaultPaySelection.category === catName && items.includes(defaultPaySelection.source)) {
        activePaySourceItem = defaultPaySelection.source;
      } else {
        activePaySourceItem = items[0] || '';
      }
      if (activePaySourceItem) {
        defaultPaySelection = { category: activePayCat, source: activePaySourceItem };
        savePaymentSourcesLocal();
      }
      renderPaymentSourceModal();
    }

    function selectPaymentSourceItem(itemName) {
      activePaySourceItem = itemName;
      defaultPaySelection = { category: activePayCat, source: itemName };
      savePaymentSourcesLocal();
      renderPaymentSourceModal();
      toast(`Default set: ${activePayCat} → ${itemName}`);
    }

    async function addNewPaymentSourceItem() {
      const inp = $('newPaySrcItemInp');
      const itemName = inp.value.trim().toUpperCase();
      if (!itemName) return toast('Enter source name!', 'warn');
      if (!paymentSources[activePayCat]) paymentSources[activePayCat] = [];
      if (!paymentSources[activePayCat].includes(itemName)) {
        paymentSources[activePayCat].push(itemName);
      }
      activePaySourceItem = itemName;
      defaultPaySelection = { category: activePayCat, source: itemName };
      inp.value = '';
      renderPaymentSourceModal();
      toast(`"${itemName}" added to ${activePayCat} & set as default!`);
      await syncPaymentSourceStructureToSheet('addSource', activePayCat, itemName);
    }

    function askPasswordAndEditPaySource(e, oldItemName) {
      e.stopPropagation();
      requestPassword(`Edit Source (${oldItemName})`, async () => {
        const updatedName = prompt(`Edit name for "${oldItemName}":`, oldItemName);
        if (!updatedName || !updatedName.trim()) return;
        const cleanNew = updatedName.trim().toUpperCase();
        const arr = paymentSources[activePayCat] || [];
        const idx = arr.indexOf(oldItemName);
        if (idx > -1) arr[idx] = cleanNew;
        if (activePaySourceItem === oldItemName) activePaySourceItem = cleanNew;
        if (defaultPaySelection.category === activePayCat && defaultPaySelection.source === oldItemName) {
          defaultPaySelection.source = cleanNew;
        }
        renderPaymentSourceModal();
        toast(`Updated to "${cleanNew}"!`);
        await syncPaymentSourceStructureToSheet('editSource', activePayCat, cleanNew);
      });
    }

    function askPasswordAndDeletePaySource(e, itemName) {
      e.stopPropagation();
      requestPassword(`Delete Source (${itemName})`, async () => {
        paymentSources[activePayCat] = (paymentSources[activePayCat] || []).filter(x => x !== itemName);
        if (activePaySourceItem === itemName) {
          activePaySourceItem = paymentSources[activePayCat][0] || '';
        }
        if (defaultPaySelection.category === activePayCat && defaultPaySelection.source === itemName) {
          defaultPaySelection.source = activePaySourceItem;
        }
        renderPaymentSourceModal();
        toast(`"${itemName}" deleted!`, 'warn');
        await syncPaymentSourceStructureToSheet('deleteSource', activePayCat, itemName);
      });
    }

    function renderPaymentSourceModal() {
      const tabsEl = $('payCatTabsContainer');
      const listEl = $('paySrcItemsList');
      const autoListEl = $('paySrcAutocompleteList');
      const addLabelEl = $('addPaySrcItemLabel');
      const listHeadEl = $('paySrcListHeading');

      const cats = Object.keys(paymentSources);
      tabsEl.innerHTML = cats.map((cat, idx) => {
        const st = PAY_CAT_STYLES[idx % PAY_CAT_STYLES.length];
        const isActive = cat === activePayCat;
        return `
          <button type="button" onclick="selectPaymentCategoryTab('${esc(cat)}')"
            style="background:${st.bg}; border-color:${st.border}; color:${st.text};"
            class="px-3.5 py-2 rounded-xl border-2 text-xs font-black uppercase tracking-wide cursor-pointer transition-all ${isActive ? 'ring-2 ring-white scale-105 shadow-lg' : 'opacity-75 hover:opacity-100'}">
            ${esc(cat)}
          </button>
        `;
      }).join('');

      if (listHeadEl) listHeadEl.textContent = `2. Select ${activePayCat} (Color-Coded per Bank)`;
      if (addLabelEl) addLabelEl.textContent = `+ Add New ${activePayCat}`;

      const items = paymentSources[activePayCat] || [];
      autoListEl.innerHTML = items.map(it => `<option value="${esc(it)}"></option>`).join('');

      if (!items.length) {
        listEl.innerHTML = `<p class="text-xs text-slate-400 py-3 text-center">No sources added in ${esc(activePayCat)} yet. Add one below.</p>`;
        return;
      }

      listEl.innerHTML = items.map(item => {
        const isSelected = item === activePaySourceItem;
        const isDefault = defaultPaySelection && defaultPaySelection.category === activePayCat && defaultPaySelection.source === item;
        const bankCol = getPaymentSourceColor(item);
        return `
          <div onclick="selectPaymentSourceItem('${esc(item)}')"
            style="background:${isSelected ? bankCol.bg : 'rgba(30,41,59,0.85)'}; border-color:${isSelected ? bankCol.border : '#334155'};"
            class="p-3 rounded-xl border-2 flex items-center justify-between gap-2 cursor-pointer transition-all ${isSelected ? 'shadow-md scale-[1.01]' : 'hover:border-sky-400/60'}">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0" style="border-color:${bankCol.border}; background:${isSelected ? bankCol.dot : 'transparent'};">
                ${isSelected ? '<span class="w-1.5 h-1.5 rounded-full bg-white"></span>' : ''}
              </span>
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${bankCol.dot};"></span>
              <span class="text-xs sm:text-sm font-extrabold uppercase truncate" style="color:${bankCol.text};">${esc(item)}</span>
              ${isDefault ? '<span class="px-2 py-0.5 rounded-full text-[9px] font-black bg-amber-500/25 text-amber-300 border border-amber-400/40 shrink-0">★ DEFAULT</span>' : ''}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="askPasswordAndEditPaySource(event, '${esc(item)}')" title="Edit" class="px-2 py-1 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold cursor-pointer hover:bg-amber-500/35">✏️</button>
              <button type="button" onclick="askPasswordAndDeletePaySource(event, '${esc(item)}')" title="Delete" class="px-2 py-1 rounded-lg bg-red-500/20 text-red-300 border border-red-500/40 text-[10px] font-bold cursor-pointer hover:bg-red-500/35">🗑️</button>
            </div>
          </div>
        `;
      }).join('');
    }

    async function confirmBillPaymentWithSource() {
      if (!activePayModalBillNo) return;
      if (!activePaySourceItem) {
        return toast(`Select or add a ${activePayCat} source first!`, 'warn');
      }

      const billNo = activePayModalBillNo;
      const chosenCat = activePayCat;
      const chosenSource = activePaySourceItem;

      defaultPaySelection = { category: chosenCat, source: chosenSource };
      savePaymentSourcesLocal();

      closePaymentSourceModal();
      await markAsPaid(billNo, chosenCat, chosenSource);
    }

    function openSetupModal() {
      if (!isAppUnlocked) {
        requestPassword('Open Settings & Upload', () => {
          setMasterLockState(true);
          openSetupModalUnlocked();
        });
      } else {
        openSetupModalUnlocked();
      }
    }

    function openSetupModalUnlocked() {
      loadGitHubConfigToUI();
      applyBrandingToDOM();
      if ($('urlInp')) $('urlInp').value = url;
      $('setupModal').classList.remove('hidden');
      $('setupModal').classList.add('flex');
    }

    function closeSetupModal() {
      $('setupModal').classList.add('hidden');
      $('setupModal').classList.remove('flex');
      setMasterLockState(false);
    }

    function uploadBrandImageFile(input, targetType) {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target.result;
        if (targetType === 'primary') {
          brandLogoUrl = dataUrl;
          try { localStorage.setItem('dh_brand_logo', brandLogoUrl); } catch (err) {}
          toast('Main logo updated across app & receipt!');
        } else if (targetType === 'signature') {
          signLogoUrl = dataUrl;
          try { localStorage.setItem('dh_sign_img', signLogoUrl); } catch (err) {}
          toast('Signature image uploaded to receipt!');
        } else {
          secondLogoUrl = dataUrl;
          try { localStorage.setItem('dh_second_logo', secondLogoUrl); } catch (err) {}
          toast('Second PNG logo added to receipt!');
        }
        applyBrandingToDOM();
      };
      reader.readAsDataURL(file);
      input.value = '';
    }

    function clearSecondLogo() {
      secondLogoUrl = '';
      try { localStorage.removeItem('dh_second_logo'); } catch (e) {}
      applyBrandingToDOM();
      toast('Second logo removed!', 'warn');
    }

    function clearSignatureImage() {
      signLogoUrl = '';
      try { localStorage.removeItem('dh_sign_img'); } catch (e) {}
      applyBrandingToDOM();
      toast('Signature image removed!', 'warn');
    }

    function applyBrandingToDOM() {
      if ($('headerLogoImg') && brandLogoUrl) {
        $('headerLogoImg').src = brandLogoUrl;
        $('headerLogoImg').style.display = 'block';
      }
      if ($('rLogoImg') && brandLogoUrl) {
        $('rLogoImg').src = brandLogoUrl;
        $('rLogoImg').style.display = 'block';
      }
      const secWrap = $('rSecondLogoWrap');
      const secImg = $('rSecondLogoImg');
      if (secWrap && secImg) {
        if (secondLogoUrl && secondLogoUrl.trim()) {
          secImg.src = secondLogoUrl.trim();
          secWrap.classList.remove('hidden');
          secWrap.classList.add('flex');
        } else {
          secImg.src = '';
          secWrap.classList.add('hidden');
          secWrap.classList.remove('flex');
        }
      }
      if ($('rSignText')) $('rSignText').textContent = brandSignText || 'Auth. Sign - DiGi HuB';
      const rSignImgEl = $('rSignImg');
      if (rSignImgEl) {
        if (signLogoUrl && signLogoUrl.trim()) {
          rSignImgEl.src = signLogoUrl.trim();
          rSignImgEl.classList.remove('hidden');
        } else {
          rSignImgEl.src = '';
          rSignImgEl.classList.add('hidden');
        }
      }
      if ($('brandSignImgInp')) $('brandSignImgInp').value = signLogoUrl;
      if ($('modalSignImgInp')) $('modalSignImgInp').value = signLogoUrl;
      if ($('brandLogoInp')) $('brandLogoInp').value = brandLogoUrl;
      if ($('secondLogoInp')) $('secondLogoInp').value = secondLogoUrl;
      if ($('brandSignInp')) $('brandSignInp').value = brandSignText;
      if ($('modalLogoInp')) $('modalLogoInp').value = brandLogoUrl;
      if ($('modalSecondLogoInp')) $('modalSecondLogoInp').value = secondLogoUrl;
      if ($('modalSignInp')) $('modalSignInp').value = brandSignText;
    }

    function saveBrandingSettings() {
      const run = () => {
      brandLogoUrl = ($('brandLogoInp').value.trim()) || 'https://i.ibb.co/hFvg9KYy/Di-Gi-PAY.png';
      secondLogoUrl = ($('secondLogoInp').value.trim()) || '';
      brandSignText = ($('brandSignInp').value.trim()) || 'Auth. Sign - DiGi HuB';
      signLogoUrl = ($('brandSignImgInp') ? $('brandSignImgInp').value.trim() : '') || signLogoUrl;
      try {
        localStorage.setItem('dh_brand_logo', brandLogoUrl);
        localStorage.setItem('dh_second_logo', secondLogoUrl);
        localStorage.setItem('dh_brand_sign', brandSignText);
        localStorage.setItem('dh_sign_img', signLogoUrl);
      } catch (e) {}
      applyBrandingToDOM();
      if (autoVersionEnabled) bumpAppVersion('Branding');
      else toast('Receipt logos & signature saved!');
      };
      if (isAppUnlocked) run(); else requestPassword('Save Branding', run);
    }

    function resetBrandingSettings() {
      const run = () => {
      brandLogoUrl = 'https://i.ibb.co/hFvg9KYy/Di-Gi-PAY.png';
      secondLogoUrl = '';
      brandSignText = 'Auth. Sign - DiGi HuB';
      try {
        localStorage.setItem('dh_brand_logo', brandLogoUrl);
        localStorage.removeItem('dh_second_logo');
        localStorage.setItem('dh_brand_sign', brandSignText);
        localStorage.setItem('dh_sign_img', signLogoUrl);
      } catch (e) {}
      applyBrandingToDOM();
      if (autoVersionEnabled) bumpAppVersion('Branding Reset');
      else toast('Branding reset to default!', 'warn');
      };
      if (isAppUnlocked) run(); else requestPassword('Reset Branding', run);
    }

    function liveUpdateModalBranding() {
      brandLogoUrl = ($('modalLogoInp').value.trim()) || 'https://i.ibb.co/hFvg9KYy/Di-Gi-PAY.png';
      secondLogoUrl = ($('modalSecondLogoInp').value.trim()) || '';
      brandSignText = ($('modalSignInp').value.trim()) || 'Auth. Sign - DiGi HuB';
      if ($('modalSignImgInp')) signLogoUrl = $('modalSignImgInp').value.trim();
      try {
        localStorage.setItem('dh_brand_logo', brandLogoUrl);
        localStorage.setItem('dh_second_logo', secondLogoUrl);
        localStorage.setItem('dh_brand_sign', brandSignText);
      } catch (e) {}
      applyBrandingToDOM();
    }

    function openBrandingTester() {
      const sampleOrCurrent = buildCurrentFormBill() || {
        billNo: 'DG-TEST',
        date: new Date().toLocaleString('en-IN'),
        customerName: 'SAMPLE CUSTOMER',
        serviceType: $('sType').value || 'KSEB',
        phoneNumber: '9876543210',
        consumerNumber: '1156789012345',
        billAmount: 450,
        serviceCharge: 12,
        totalAmount: 462,
        status: 'Paid',
        paymentSource: 'FEDERAL BANK'
      };
      openReceiptModal(sampleOrCurrent);
    }

    function hideSavedConsumersPanel() {
      const panel = $('savedConsumersPanel');
      if (panel) panel.classList.add('hidden');
    }

    async function lookupSavedConsumersByPhone(forceNotify = false) {
      const phone = ($('pNum').value || '').replace(/\D/g, '').slice(-10);
      const lookupBtn = $('phoneLookupBtn');
      if (phone.length !== 10) {
        hideSavedConsumersPanel();
        if (lookupBtn) lookupBtn.classList.add('hidden');
        currentPhoneSavedConsumers = [];
        return;
      }

      if (lookupBtn) lookupBtn.classList.remove('hidden');

      const map = new Map();
      bills.forEach(b => {
        const bPhone = String(b.phoneNumber || '').replace(/\D/g, '').slice(-10);
        const con = String(b.consumerNumber || '').trim().toUpperCase();
        if (bPhone === phone && con && !map.has(con)) {
          map.set(con, {
            consumerNumber: con,
            customerName: String(b.customerName || '').trim().toUpperCase(),
            serviceType: String(b.serviceType || 'KSEB').trim().toUpperCase(),
            lastAmount: +b.billAmount || 0
          });
        }
      });

      if (url.startsWith('https://')) {
        try {
          const sep = url.includes('?') ? '&' : '?';
          const res = await fetch(`${url}${sep}action=getBills&phone=${encodeURIComponent(phone)}`);
          const json = await res.json();
          const remoteList = json.records || json.bills || [];
          if (Array.isArray(remoteList)) {
            remoteList.forEach(r => {
              const con = String(r.consumerNo || r.consumerNumber || '').trim().toUpperCase();
              if (con && !map.has(con)) {
                map.set(con, {
                  consumerNumber: con,
                  customerName: String(r.customerName || '').trim().toUpperCase(),
                  serviceType: String(r.serviceType || 'KSEB').trim().toUpperCase(),
                  lastAmount: +(r.billAmount || 0)
                });
              }
            });
          }
        } catch (err) {
          console.log('Remote phone lookup note:', err);
        }
      }

      currentPhoneSavedConsumers = Array.from(map.values());
      renderSavedConsumersPanel(forceNotify);
    }

    function renderSavedConsumersPanel(forceNotify = false) {
      const panel = $('savedConsumersPanel');
      const listEl = $('savedConsumersList');
      const countEl = $('savedConsumersCount');
      if (!panel || !listEl) return;

      if (!currentPhoneSavedConsumers.length) {
        panel.classList.add('hidden');
        if (forceNotify) toast('No saved consumer IDs found for this phone number.', 'warn');
        return;
      }

      countEl.textContent = currentPhoneSavedConsumers.length;
      panel.classList.remove('hidden');

      listEl.innerHTML = currentPhoneSavedConsumers.map((item, idx) => `
        <button type="button" onclick="applySavedConsumerToForm(${idx})"
          class="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/50 text-left cursor-pointer transition-all flex items-center gap-2">
          <div>
            <div class="text-[11px] font-mono font-black text-sky-300">${esc(item.consumerNumber)}</div>
            <div class="text-[10px] font-bold text-slate-300 uppercase truncate max-w-[140px]">${esc(item.customerName || item.serviceType)}</div>
          </div>
          <span class="text-[10px] font-black text-emerald-400">+</span>
        </button>
      `).join('');
    }

    function applySavedConsumerToForm(idx) {
      const item = currentPhoneSavedConsumers[idx];
      if (!item) return;

      const primaryCon = ($('conNum').value || '').trim().toUpperCase();
      if (!primaryCon || primaryCon === item.consumerNumber) {
        $('conNum').value = item.consumerNumber;
        if (item.customerName) {
          $('cName').value = item.customerName;
          nameManual = true;
          $('autoFillBadge').classList.remove('hidden');
        }
        if (item.serviceType) setActiveService(item.serviceType, true);
        $('bAmt').focus();
        updateDynamicServiceTagsUI();
        toast(`Loaded ${item.consumerNumber} into Bill #1!`);
        return;
      }

      const existingExtras = Array.from(document.querySelectorAll('.extra-bill-card'));
      if (existingExtras.some(c => (c.querySelector('.extra-con-num').value || '').trim().toUpperCase() === item.consumerNumber)) {
        toast(`${item.consumerNumber} is already added in the form!`, 'warn');
        return;
      }

      addExtraBillEntry({
        serviceType: item.serviceType || 'KSEB',
        consumerNumber: item.consumerNumber,
        customerName: item.customerName || $('cName').value.trim().toUpperCase(),
        billAmount: ''
      });
    }

    function selectAllSavedConsumers() {
      if (!currentPhoneSavedConsumers.length) return;
      const splitRadio = document.querySelector('input[name="billSplitMode"][value="combined"]');
      if (splitRadio) splitRadio.checked = true;

      const first = currentPhoneSavedConsumers[0];
      $('conNum').value = first.consumerNumber;
      if (first.customerName) {
        $('cName').value = first.customerName;
        nameManual = true;
        $('autoFillBadge').classList.remove('hidden');
      }
      if (first.serviceType) setActiveService(first.serviceType, false);

      $('extraBillsContainer').innerHTML = '';
      for (let i = 1; i < currentPhoneSavedConsumers.length; i++) {
        const it = currentPhoneSavedConsumers[i];
        addExtraBillEntry({
          serviceType: it.serviceType || 'KSEB',
          consumerNumber: it.consumerNumber,
          customerName: it.customerName || first.customerName || '',
          billAmount: ''
        });
      }
      updateDynamicServiceTagsUI();
      toast(`Loaded all ${currentPhoneSavedConsumers.length} saved consumer IDs!`);
    }

    function updateDynamicServiceTagsUI(explicitList = null) {
      const tagsBox = $('ocrExtractedTags');
      const tagBtns = $('ocrTagButtons');
      const tagSummary = $('ocrTagSummary');
      if (!tagsBox || !tagBtns) return;

      let entries = explicitList;
      if (!entries) {
        entries = [];
        const pSrv = ($('sType').value || 'KSEB').toUpperCase();
        const pCon = ($('conNum').value || '').trim().toUpperCase();
        const pAmt = +$('bAmt').value || 0;
        if (pCon || pAmt > 0) {
          entries.push({ serviceType: pSrv, consumerNumber: pCon, billAmount: pAmt });
        }
        document.querySelectorAll('.extra-bill-card').forEach(card => {
          const eSrv = (card.dataset.srv || pSrv).toUpperCase();
          const eCon = (card.querySelector('.extra-con-num').value || '').trim().toUpperCase();
          const eAmt = +card.querySelector('.extra-bill-amt').value || 0;
          if (eCon || eAmt > 0) {
            entries.push({ serviceType: eSrv, consumerNumber: eCon, billAmount: eAmt });
          }
        });
      }

      if (!entries.length) {
        tagsBox.classList.add('hidden');
        return;
      }

      tagsBox.classList.remove('hidden');
      if (tagSummary) {
        tagSummary.textContent = `${entries.length} Active Bill${entries.length > 1 ? 's' : ''}`;
      }

      tagBtns.innerHTML = entries.map((item, idx) => {
        const srvObj = getServiceObj(item.serviceType || $('sType').value || 'KSEB');
        const col = SERVICE_COLORS[srvObj.colorKey] || SERVICE_COLORS.amber;
        const ico = SERVICE_ICONS[srvObj.iconKey] || SERVICE_ICONS.bolt;
        const conLabel = item.consumerNumber ? esc(item.consumerNumber) : 'PENDING ID';
        const amtLabel = (+item.billAmount || 0) > 0 ? `₹${(+item.billAmount).toFixed(2)}` : '₹0.00';

        return `
          <div onclick="setActiveService('${esc(srvObj.name)}', true)"
            style="background:${col.bg}; border-color:${col.border}; color:${document.body.classList.contains('light') ? '#0f172a' : col.text};"
            class="dyn-srv-pill px-3 py-1.5 rounded-xl border-2 flex items-center gap-2 cursor-pointer shadow-md">
            <span class="w-5 h-5 flex items-center justify-center shrink-0">${ico}</span>
            <div class="leading-tight">
              <div class="text-[11px] font-black uppercase tracking-wide flex items-center gap-1.5">
                <span>#${idx + 1} ${esc(srvObj.name)}</span>
                <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
              </div>
              <div class="text-[10px] font-mono font-bold opacity-90">${conLabel} • ${amtLabel}</div>
            </div>
          </div>
        `;
      }).join('');
    }

    function reindexExtraBills() {
      const cards = document.querySelectorAll('#extraBillsContainer .extra-bill-card');
      cards.forEach((card, index) => {
        const seqNum = index + 2;
        card.dataset.idx = seqNum;
        const titleEl = card.querySelector('.extra-bill-title');
        if (titleEl) {
          titleEl.textContent = `Bill #${seqNum}`;
        }
      });
    }

    function toggleExtraServiceMenu(e, btn) {
      if (e) e.stopPropagation();
      const wrap = btn.closest('.extra-srv-dropdown-wrapper');
      const menu = wrap.querySelector('.extra-glass-srv-menu');
      const chev = wrap.querySelector('.extra-glass-srv-chev');
      const isHidden = menu.classList.contains('hidden');

      closeServiceMenu();
      closeAllExtraServiceMenus();

      if (isHidden) {
        renderExtraServiceMenu(wrap);
        menu.classList.remove('hidden');
        chev.style.transform = 'rotate(180deg)';
      }
    }

    function closeAllExtraServiceMenus() {
      document.querySelectorAll('.extra-glass-srv-menu').forEach(m => m.classList.add('hidden'));
      document.querySelectorAll('.extra-glass-srv-chev').forEach(c => c.style.transform = 'rotate(0deg)');
    }

    function renderExtraServiceMenu(wrap) {
      const card = wrap.closest('.extra-bill-card');
      const menu = wrap.querySelector('.extra-glass-srv-menu');
      const currentVal = (card.dataset.srv || 'KSEB').toUpperCase();
      const isLight = document.body.classList.contains('light');

      menu.innerHTML = serviceList.map(srv => {
        const col = SERVICE_COLORS[srv.colorKey] || SERVICE_COLORS.amber;
        const ico = SERVICE_ICONS[srv.iconKey] || SERVICE_ICONS.bolt;
        const isSelected = srv.name.toUpperCase() === currentVal;
        return `
          <button type="button" onclick="selectExtraServiceTab(this, '${esc(srv.name)}')"
            style="background:${col.bg}; border-color:${col.border};"
            class="srv-tab-item w-full px-4 py-3 rounded-xl border-2 flex items-center justify-between text-left cursor-pointer ${isSelected ? 'ring-2 ring-white/75' : ''}">
            <span class="flex items-center gap-3 font-black text-base uppercase tracking-wide" style="color:${isLight ? '#0f172a' : col.text}">
              ${ico}
              <span>${esc(srv.name)}</span>
            </span>
            ${isSelected ? '<span class="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-white/25 text-white">SELECTED</span>' : ''}
          </button>
        `;
      }).join('');
    }

    function selectExtraServiceTab(optBtn, srvName) {
      const wrap = optBtn.closest('.extra-srv-dropdown-wrapper');
      const card = wrap.closest('.extra-bill-card');
      closeAllExtraServiceMenus();
      applyExtraServiceVisuals(card, srvName, true);
      updateDynamicServiceTagsUI();
    }

    function applyExtraServiceVisuals(card, srvName, animateFloat = false) {
      const srv = getServiceObj(srvName);
      const col = SERVICE_COLORS[srv.colorKey] || SERVICE_COLORS.amber;
      const ico = SERVICE_ICONS[srv.iconKey] || SERVICE_ICONS.bolt;
      const isLight = document.body.classList.contains('light');

      card.dataset.srv = srv.name;
      const triggerBtn = card.querySelector('.extra-glass-srv-trigger');
      const activeContent = card.querySelector('.extra-glass-srv-active');

      if (triggerBtn && activeContent) {
        triggerBtn.style.background = col.bg;
        triggerBtn.style.borderColor = col.border;
        triggerBtn.style.color = isLight ? '#0f172a' : col.text;
        activeContent.innerHTML = `${ico}<span class="text-lg font-black tracking-wide">${esc(srv.name)}</span>`;

        if (animateFloat) {
          triggerBtn.classList.remove('srv-float-up');
          void triggerBtn.offsetWidth;
          triggerBtn.classList.add('srv-float-up');
        }
      }
    }

    function addExtraBillEntry(prefill = null) {
      if (editingBillNo) {
        toast('Finish editing current bill before adding split entries.', 'warn');
        return;
      }
      const container = $('extraBillsContainer');
      const nextNum = container.querySelectorAll('.extra-bill-card').length + 2;

      const card = document.createElement('div');
      card.className = 'extra-bill-card rounded-xl p-3 border border-emerald-500/35 bg-slate-900/45 space-y-3 relative';
      card.dataset.idx = nextNum;

      const pSrv = prefill && prefill.serviceType ? String(prefill.serviceType).toUpperCase() : ($('sType').value || 'KSEB').toUpperCase();
      card.dataset.srv = pSrv;

      const pCon = prefill && prefill.consumerNumber ? esc(prefill.consumerNumber) : '';
      const pName = prefill && prefill.customerName ? esc(prefill.customerName) : '';
      const pAmt = prefill && prefill.billAmount ? prefill.billAmount : '';
      const pChg = pAmt ? getAutoServiceCharge(+pAmt) : 12;

      card.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <span class="extra-bill-title text-[11px] font-black uppercase text-emerald-400">Bill #${nextNum}</span>
          <button type="button" onclick="removeExtraBillEntry(this)" title="Remove Bill" class="w-8 h-8 rounded-full bg-red-600 hover:bg-red-500 text-white font-black text-base flex items-center justify-center cursor-pointer shadow-md border border-red-300/60 transition-transform active:scale-90">✕</button>
        </div>

        <div class="relative extra-srv-dropdown-wrapper">
          <div class="flex items-center justify-between mb-1">
            <label class="text-xs font-semibold" style="color:var(--mu)">Service Type *</label>
          </div>
          <button type="button" onclick="toggleExtraServiceMenu(event, this)" class="extra-glass-srv-trigger glass-srv-trigger w-full px-4 py-3.5 rounded-xl text-lg font-black tracking-wide flex items-center justify-between cursor-pointer uppercase border-2">
            <span class="extra-glass-srv-active flex items-center gap-3"></span>
            <svg class="extra-glass-srv-chev w-6 h-6 transition-transform duration-300" fill="none" stroke="currentColor" stroke-width="2.8" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7"/>
            </svg>
          </button>
          <div class="extra-glass-srv-menu glass-srv-menu hidden absolute left-0 right-0 mt-2 p-2.5 rounded-2xl z-40 space-y-2 max-h-80 overflow-y-auto"></div>
        </div>

        <div>
          <label class="text-xs font-semibold block mb-1" style="color:var(--mu)">Consumer Number *</label>
          <input type="text" required value="${pCon}" class="extra-con-num inp caps w-full px-4 py-3 rounded-xl text-lg font-extrabold tracking-wide" placeholder="ENTER CONSUMER ID" oninput="this.value=this.value.toUpperCase(); autoFillExtraBill(this); updateDynamicServiceTagsUI();" />
        </div>

        <div>
          <label class="text-xs font-semibold block mb-1" style="color:var(--mu)">Customer Name *</label>
          <input type="text" required value="${pName}" class="extra-cust-name inp caps w-full px-4 py-3 rounded-xl text-lg font-extrabold tracking-wide" placeholder="ENTER CUSTOMER NAME" oninput="this.value=this.value.toUpperCase()" />
        </div>

        <div class="flex items-end gap-2.5">
          <div class="flex-1">
            <label class="text-xs font-semibold block mb-1" style="color:var(--mu)">Bill Amount (₹) *</label>
            <div class="relative">
              <span class="absolute left-3.5 top-1/2 -translate-y-1/2 text-lg font-extrabold text-sky-400">₹</span>
              <input type="number" step="0.01" min="1" required value="${pAmt}" class="extra-bill-amt inp w-full pl-9 pr-3 py-3 rounded-xl text-lg font-extrabold tracking-wide" placeholder="0.00" oninput="onExtraBillAmtChange(this); updateDynamicServiceTagsUI();" />
            </div>
          </div>
          <div class="w-32 shrink-0">
            <label class="text-xs font-semibold block mb-1 truncate" style="color:var(--mu)">Charge (₹) *</label>
            <div class="relative">
              <span class="absolute left-3 top-1/2 -translate-y-1/2 text-lg font-extrabold text-emerald-400">₹</span>
              <input type="number" step="0.01" min="0" value="${pChg}" required class="extra-srv-chg inp w-full pl-8 pr-2 py-3 rounded-xl text-lg font-extrabold text-center tracking-wide" oninput="this.dataset.manual='1'; calc();" />
            </div>
          </div>
        </div>
      `;

      container.appendChild(card);
      applyExtraServiceVisuals(card, pSrv, false);
      reindexExtraBills();
      calc();
      updateDynamicServiceTagsUI();
      if (!prefill) toast(`Additional Bill #${nextNum} added!`);
    }

    function removeExtraBillEntry(btn) {
      const card = btn.closest('.extra-bill-card');
      if (card) card.remove();
      reindexExtraBills();
      calc();
      updateDynamicServiceTagsUI();
    }

    function onExtraBillAmtChange(inp) {
      const card = inp.closest('.extra-bill-card');
      const chgInp = card.querySelector('.extra-srv-chg');
      if (!chgInp.dataset.manual) {
        chgInp.value = getAutoServiceCharge(+inp.value || 0);
      }
      calc();
    }

    function autoFillExtraBill(conInp) {
      const con = conInp.value.trim().toUpperCase();
      if (con.length < 3) return;
      const match = bills.find(b => String(b.consumerNumber || '').trim().toUpperCase() === con);
      if (match) {
        const card = conInp.closest('.extra-bill-card');
        const nameInp = card.querySelector('.extra-cust-name');
        if (!nameInp.value.trim()) {
          nameInp.value = String(match.customerName || '').toUpperCase();
        }
        if (match.serviceType) {
          applyExtraServiceVisuals(card, String(match.serviceType).toUpperCase(), false);
        }
      }
    }

    function startShareQueue(items) {
      if (!items || !items.length) return;
      shareQueue = items;
      shareQueueIdx = 0;
      renderShareQueueModal();
    }

    function renderShareQueueModal() {
      const item = shareQueue[shareQueueIdx];
      if (!item) {
        closeQueueModal();
        return;
      }
      $('queueCounterBadge').textContent = `${shareQueueIdx + 1} / ${shareQueue.length}`;
      $('queueItemSummary').innerHTML = `
        <div class="flex justify-between"><span class="text-slate-400">Bill No:</span><b class="text-sky-400">${esc(item.billNo)}</b></div>
        <div class="flex justify-between"><span class="text-slate-400">Customer:</span><b class="text-white uppercase">${esc(item.customerName)}</b></div>
        <div class="flex justify-between"><span class="text-slate-400">Service:</span><b class="text-emerald-400 uppercase">${esc(item.serviceType)}</b></div>
        <div class="flex justify-between"><span class="text-slate-400">Consumer ID:</span><b class="font-mono text-white">${esc(item.consumerNumber)}</b></div>
        <div class="flex justify-between"><span class="text-slate-400">Phone:</span><b class="text-white">${esc(item.phoneNumber || '-')}</b></div>
        <div class="border-t border-slate-700 pt-2 mt-2 flex justify-between text-sm font-black">
          <span class="text-slate-300">Total Amount (Receipt: PAID):</span>
          <span class="text-emerald-400">₹${(+item.totalAmount).toFixed(2)}</span>
        </div>
      `;
      $('queueSendNextBtn').textContent = (shareQueueIdx + 1 < shareQueue.length) ? '📲 Send WA & Next →' : '📲 Send WA & Finish ✓';
      $('queueShareModal').classList.remove('hidden');
      $('queueShareModal').classList.add('flex');
    }

    function closeQueueModal() {
      $('queueShareModal').classList.add('hidden');
      $('queueShareModal').classList.remove('flex');
      shareQueue = [];
      shareQueueIdx = 0;
    }

    function previewCurrentQueueBill() {
      const item = shareQueue[shareQueueIdx];
      if (item) openReceiptModal(item);
    }

    function skipCurrentQueueItem() {
      shareQueueIdx++;
      if (shareQueueIdx < shareQueue.length) {
        renderShareQueueModal();
      } else {
        closeQueueModal();
        toast('All queued bills reviewed!');
      }
    }

    async function shareMultipleBillsOneClick(billItems) {
      if (!billItems || !billItems.length) {
        return toast('Tick at least 1 bill checkbox first!', 'warn');
      }
      if (billItems.length === 1) {
        populateReceiptDOM(billItems[0]);
        await handleCopyAndShareWhatsApp();
        return;
      }

      toast(`Preparing ${billItems.length} HD PNG receipts...`);
      const pngFiles = [];
      const blobs = [];
      for (let i = 0; i < billItems.length; i++) {
        populateReceiptDOM(billItems[i]);
        const canvas = await renderHighDefReceiptCanvas();
        const fileName = getReceiptFileName(billItems[i], 'png');
        const blob = await new Promise(res => canvas.toBlob(res, 'image/png', 1.0));
        if (blob) {
          blobs.push({ blob, fileName, bill: billItems[i] });
          pngFiles.push(new File([blob], fileName, { type: 'image/png' }));
        }
      }

      const firstPhone = formatIndianWhatsAppPhone((billItems[0] && billItems[0].phoneNumber) || ($('pNum') ? $('pNum').value : ''));
      // If no phone number is set, use Web Share API if available
      if (!firstPhone && pngFiles.length && navigator.canShare && navigator.canShare({ files: pngFiles })) {
        try {
          const summary = billItems.map((b, idx) => `${idx + 1}. ${b.serviceType} (${b.consumerNumber}): ₹${(+b.totalAmount).toFixed(2)}`).join('\n');
          await navigator.share({
            files: pngFiles,
            title: `DiGi HuB (${billItems.length} Receipts)`,
            text: `*DiGi HuB - Paid Receipts*\n${summary}`
          });
          toast(`All ${pngFiles.length} receipt images shared!`);
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }

      // Desktop fallback: download all PNGs one-by-one and open WhatsApp for each
      for (let i = 0; i < blobs.length; i++) {
        const { blob, fileName, bill } = blobs[i];
        const objUrl = URL.createObjectURL(blob);
        const dl = document.createElement('a');
        dl.download = fileName;
        dl.href = objUrl;
        dl.click();
        setTimeout(() => URL.revokeObjectURL(objUrl), 4000);

        const waPhone = formatIndianWhatsAppPhone(bill.phoneNumber || ($('pNum') ? $('pNum').value : ''));
        const msg = `*DiGi HuB - Utility Payment Receipt (PAID)*\nBill No: ${bill.billNo || '-'}\nCustomer: ${String(bill.customerName || '').toUpperCase()}\nService: ${String(bill.serviceType || '').toUpperCase()}\nConsumer No: ${String(bill.consumerNumber || '').toUpperCase()}\n*Total Paid: ₹${(+bill.totalAmount).toFixed(2)}*`;
        const waUrl = waPhone
          ? `https://api.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(msg)}`
          : `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`;
        window.open(waUrl, '_blank');
        if (i < blobs.length - 1) await new Promise(r => setTimeout(r, 450));
      }
      toast(`${blobs.length} receipt PNGs downloaded & WhatsApp opened!`);
    }

    function shareSelectedBillsWhatsApp() {
      const chosen = filteredBills().filter(b => selectedA6BillNos.has(b.billNo));
      shareMultipleBillsOneClick(chosen);
    }

    async function sendAllQueueBillsOneClick() {
      const remaining = shareQueue.slice(shareQueueIdx);
      closeQueueModal();
      await shareMultipleBillsOneClick(remaining);
    }

    async function sendCurrentQueueItemAndNext() {
      const item = shareQueue[shareQueueIdx];
      if (!item) return;
      populateReceiptDOM(item);
      await handleCopyAndShareWhatsApp();
      shareQueueIdx++;
      if (shareQueueIdx < shareQueue.length) {
        renderShareQueueModal();
      } else {
        closeQueueModal();
        toast('All bills in queue shared via WhatsApp!');
      }
    }

    function toggleBottomLogoEditorSection() {
      const box = $('bottomLogoEditorBox');
      if (!box) return;
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) {
        box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }

    function toggleServiceManagerSection() {
      isServiceSectionExpanded = !isServiceSectionExpanded;
      const grid = $('bottomServicesGrid');
      const chev = $('srvMgrChevron');
      const createBtn = $('createNewSrvModalBtn');
      const sec = $('serviceManagerSection');

      if (isServiceSectionExpanded) {
        grid.classList.remove('hidden');
        grid.classList.add('grid');
        if (createBtn) {
          createBtn.classList.remove('hidden');
          createBtn.classList.add('flex');
        }
        if (chev) chev.style.transform = 'rotate(180deg)';
        if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else {
        grid.classList.add('hidden');
        grid.classList.remove('grid');
        if (createBtn) {
          createBtn.classList.add('hidden');
          createBtn.classList.remove('flex');
        }
        if (chev) chev.style.transform = 'rotate(0deg)';
      }
    }

    const SERVICE_ICONS = {
      bolt: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M13 2L4 14H12L11 22L20 10H12L13 2Z" fill="#FACC15" stroke="#FEF08A" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
      water: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M12 2.5C12 2.5 5 10.2 5 15C5 18.866 8.13401 22 12 22C15.866 22 19 18.866 19 15C19 10.2 12 2.5 12 2.5Z" fill="#38BDF8" stroke="#BAE6FD" stroke-width="1.6"/></svg>`,
      mobile: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><rect x="6" y="2" width="12" height="20" rx="2.5" fill="#C084FC" stroke="#F3E8FF" stroke-width="1.6"/><circle cx="12" cy="18" r="1.2" fill="#FFF"/></svg>`,
      gas: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M12 2C12 2 17 7.5 17 13C17 16.5 14.5 20 12 21C9.5 20 7 16.5 7 13C7 10.5 8.5 8 9.5 7C9.5 9 10.5 10 11.5 10C10.5 7.5 12 2 12 2Z" fill="#F87171" stroke="#FEE2E2" stroke-width="1.6"/></svg>`,
      car: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><rect x="3" y="6" width="18" height="12" rx="2.5" fill="#34D399" stroke="#D1FAE5" stroke-width="1.6"/><path d="M7 12H17" stroke="#064E3B" stroke-width="2.2" stroke-linecap="round"/></svg>`,
      wifi: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M2 8.5C7.5 3.5 16.5 3.5 22 8.5M5.5 12.5C9.2 9.2 14.8 9.2 18.5 12.5M9 16.5C10.8 15 13.2 15 15 16.5" stroke="#818CF8" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="20" r="1.5" fill="#E0E7FF"/></svg>`,
      tv: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><rect x="3" y="6" width="18" height="13" rx="2.5" fill="#F472B6" stroke="#FCE7F3" stroke-width="1.6"/><path d="M8 3L12 6L16 3" stroke="#FCE7F3" stroke-width="1.6" stroke-linecap="round"/></svg>`,
      building: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><rect x="4" y="3" width="16" height="18" rx="2" fill="#2DD4BF" stroke="#CCFBF1" stroke-width="1.6"/><path d="M9 8H10M14 8H15M9 12H10M14 12H15M9 16H15" stroke="#0F172A" stroke-width="1.8" stroke-linecap="round"/></svg>`,
      card: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><rect x="2" y="5" width="20" height="14" rx="2.5" fill="#FB923C" stroke="#FFEDD5" stroke-width="1.6"/><line x1="2" y1="10" x2="22" y2="10" stroke="#7C2D12" stroke-width="2"/></svg>`,
      star: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><polygon points="12 2 15 9 22 9 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9 9 9" fill="#FDE047" stroke="#FEF9C3" stroke-width="1.4"/></svg>`
    };

    const SERVICE_COLORS = {
      amber: { bg: 'linear-gradient(135deg, rgba(245,158,11,0.42), rgba(234,88,12,0.32))', border: '#FBBF24', text: '#FEF08A', swatch: '#F59E0B' },
      sky: { bg: 'linear-gradient(135deg, rgba(14,165,233,0.42), rgba(2,132,199,0.32))', border: '#38BDF8', text: '#BAE6FD', swatch: '#0EA5E9' },
      purple: { bg: 'linear-gradient(135deg, rgba(168,85,247,0.42), rgba(126,34,206,0.32))', border: '#C084FC', text: '#F3E8FF', swatch: '#A855F7' },
      red: { bg: 'linear-gradient(135deg, rgba(239,68,68,0.42), rgba(185,28,28,0.32))', border: '#F87171', text: '#FEE2E2', swatch: '#EF4444' },
      emerald: { bg: 'linear-gradient(135deg, rgba(16,185,129,0.42), rgba(5,150,105,0.32))', border: '#34D399', text: '#D1FAE5', swatch: '#10B981' },
      indigo: { bg: 'linear-gradient(135deg, rgba(99,102,241,0.42), rgba(67,56,202,0.32))', border: '#818CF8', text: '#E0E7FF', swatch: '#6366F1' },
      pink: { bg: 'linear-gradient(135deg, rgba(236,72,153,0.42), rgba(190,24,93,0.32))', border: '#F472B6', text: '#FCE7F3', swatch: '#EC4899' },
      teal: { bg: 'linear-gradient(135deg, rgba(20,184,166,0.42), rgba(13,148,136,0.32))', border: '#2DD4BF', text: '#CCFBF1', swatch: '#14B8A6' }
    };

    const DEFAULT_SERVICES = [
      { name: 'KSEB', iconKey: 'bolt', colorKey: 'amber' },
      { name: 'WATER AUTHORITY', iconKey: 'water', colorKey: 'sky' },
      { name: 'MOBILE / DTH', iconKey: 'mobile', colorKey: 'purple' },
      { name: 'GAS BOOKING', iconKey: 'gas', colorKey: 'red' },
      { name: 'FASTAG', iconKey: 'car', colorKey: 'emerald' },
      { name: 'INTERNET / WIFI', iconKey: 'wifi', colorKey: 'indigo' },
      { name: 'OTHER UTILITY', iconKey: 'star', colorKey: 'pink' }
    ];

    function saveServicesLocal() {
      try { localStorage.setItem('dh_service_list_v2', JSON.stringify(serviceList)); } catch (e) {}
      if (typeof url === 'string' && url.startsWith('https://')) {
        postSheet({ action: 'syncServices', services: serviceList });
      }
    }

    function getServiceObj(name) {
      const upper = String(name || 'KSEB').toUpperCase();
      const found = serviceList.find(s => s.name.toUpperCase() === upper);
      if (found) return found;
      return { name: upper, iconKey: 'star', colorKey: 'teal' };
    }

    function setActiveService(name, animateFloat = false) {
      const srv = getServiceObj(name);
      const col = SERVICE_COLORS[srv.colorKey] || SERVICE_COLORS.amber;
      const ico = SERVICE_ICONS[srv.iconKey] || SERVICE_ICONS.bolt;

      $('sType').value = srv.name;
      const btn = $('glassSrvBtn');
      const content = $('glassSrvActiveContent');
      btn.style.background = col.bg;
      btn.style.borderColor = col.border;
      btn.style.color = document.body.classList.contains('light') ? '#0f172a' : col.text;
      content.innerHTML = `${ico}<span class="text-lg font-black tracking-wide">${esc(srv.name)}</span>`;

      if (animateFloat) {
        btn.classList.remove('srv-float-up');
        void btn.offsetWidth;
        btn.classList.add('srv-float-up');
      }
      renderServices();
      updateDynamicServiceTagsUI();
    }

    function toggleServiceMenu(e) {
      if (e) e.stopPropagation();
      const menu = $('glassSrvMenu');
      const chev = $('glassSrvChevron');
      const isHidden = menu.classList.contains('hidden');
      closeAllExtraServiceMenus();
      if (isHidden) {
        renderServices();
        menu.classList.remove('hidden');
        chev.style.transform = 'rotate(180deg)';
      } else {
        menu.classList.add('hidden');
        chev.style.transform = 'rotate(0deg)';
      }
    }

    function closeServiceMenu() {
      const menu = $('glassSrvMenu');
      const chev = $('glassSrvChevron');
      if (menu) menu.classList.add('hidden');
      if (chev) chev.style.transform = 'rotate(0deg)';
    }

    function selectServiceTab(name) {
      closeServiceMenu();
      setActiveService(name, true);
    }

    document.addEventListener('click', (e) => {
      const wrap = $('serviceDropdownWrapper');
      if (wrap && !wrap.contains(e.target)) closeServiceMenu();
      if (!e.target.closest('.extra-srv-dropdown-wrapper')) closeAllExtraServiceMenus();
    });

    function renderServices() {
      const menu = $('glassSrvMenu');
      const grid = $('bottomServicesGrid');
      const currentVal = ($('sType').value || 'KSEB').toUpperCase();
      const isLight = document.body.classList.contains('light');

      if (menu) {
        menu.innerHTML = serviceList.map(srv => {
          const col = SERVICE_COLORS[srv.colorKey] || SERVICE_COLORS.amber;
          const ico = SERVICE_ICONS[srv.iconKey] || SERVICE_ICONS.bolt;
          const isSelected = srv.name.toUpperCase() === currentVal;
          return `
            <button type="button" onclick="selectServiceTab('${esc(srv.name)}')"
              style="background:${col.bg}; border-color:${col.border};"
              class="srv-tab-item w-full px-4 py-3 rounded-xl border-2 flex items-center justify-between text-left cursor-pointer ${isSelected ? 'ring-2 ring-white/75' : ''}">
              <span class="flex items-center gap-3 font-black text-base uppercase tracking-wide" style="color:${isLight ? '#0f172a' : col.text}">
                ${ico}
                <span>${esc(srv.name)}</span>
              </span>
              ${isSelected ? '<span class="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-white/25 text-white">SELECTED</span>' : ''}
            </button>
          `;
        }).join('');
      }

      if (grid) {
        grid.innerHTML = serviceList.map((srv, idx) => {
          const col = SERVICE_COLORS[srv.colorKey] || SERVICE_COLORS.amber;
          const ico = SERVICE_ICONS[srv.iconKey] || SERVICE_ICONS.bolt;
          return `
            <div style="background:${col.bg}; border-color:${col.border};" class="rounded-xl p-3 border-2 flex items-center justify-between gap-2 shadow">
              <div class="flex items-center gap-2.5 min-w-0">
                <div class="shrink-0">${ico}</div>
                <span class="font-extrabold text-sm uppercase truncate" style="color:${isLight ? '#0f172a' : col.text}">${esc(srv.name)}</span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" onclick="askPasswordAndEditService(${idx})" title="Edit Service" class="w-8 h-8 rounded-lg bg-amber-500/25 hover:bg-amber-500/45 border border-amber-400/50 flex items-center justify-center cursor-pointer transition-transform active:scale-90">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FDE047" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
                  </svg>
                </button>
                <button type="button" onclick="askPasswordAndDeleteService(${idx})" title="Delete Service" class="w-8 h-8 rounded-lg bg-red-500/25 hover:bg-red-500/45 border border-red-400/50 flex items-center justify-center cursor-pointer transition-transform active:scale-90">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FCA5A5" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                  </svg>
                </button>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    function openServiceEditorModal(idx) {
      editingSrvIndex = idx;
      if (idx !== null && serviceList[idx]) {
        $('srvModalTitle').textContent = '✏️ Edit Service Provider';
        $('srvEditNameInp').value = serviceList[idx].name;
        selectedSrvIconKey = serviceList[idx].iconKey || 'bolt';
        selectedSrvColorKey = serviceList[idx].colorKey || 'amber';
      } else {
        $('srvModalTitle').textContent = '➕ Add New Service Provider';
        $('srvEditNameInp').value = '';
        selectedSrvIconKey = 'bolt';
        selectedSrvColorKey = 'amber';
      }
      renderServicePickers();
      $('srvModal').classList.remove('hidden');
      $('srvModal').classList.add('flex');
      setTimeout(() => $('srvEditNameInp').focus(), 50);
    }

    function closeServiceEditorModal() {
      $('srvModal').classList.add('hidden');
      $('srvModal').classList.remove('flex');
      editingSrvIndex = null;
    }

    function renderServicePickers() {
      $('srvSymbolPicker').innerHTML = Object.keys(SERVICE_ICONS).map(k => `
        <button type="button" onclick="selectedSrvIconKey='${k}'; renderServicePickers();"
          class="p-2 rounded-xl border-2 flex items-center justify-center cursor-pointer transition-all ${selectedSrvIconKey === k ? 'border-sky-400 bg-sky-500/25 scale-105' : 'border-slate-700 bg-slate-800/80 hover:border-slate-500'}">
          ${SERVICE_ICONS[k]}
        </button>
      `).join('');

      $('srvColorPicker').innerHTML = Object.keys(SERVICE_COLORS).map(k => {
        const c = SERVICE_COLORS[k];
        return `
          <button type="button" onclick="selectedSrvColorKey='${k}'; renderServicePickers();"
            class="py-2 px-2 rounded-xl border-2 flex items-center justify-center gap-1.5 cursor-pointer transition-all ${selectedSrvColorKey === k ? 'border-white scale-105' : 'border-slate-700 opacity-80'}"
            style="background:${c.bg}">
            <span class="w-3.5 h-3.5 rounded-full" style="background:${c.swatch}"></span>
            <span class="text-[10px] font-extrabold uppercase text-white">${k}</span>
          </button>
        `;
      }).join('');
    }

    function saveServiceProvider() {
      const name = $('srvEditNameInp').value.trim().toUpperCase();
      if (!name) return toast('Enter service name!', 'warn');

      if (editingSrvIndex !== null && serviceList[editingSrvIndex]) {
        const oldName = serviceList[editingSrvIndex].name;
        serviceList[editingSrvIndex] = { name, iconKey: selectedSrvIconKey, colorKey: selectedSrvColorKey };
        saveServicesLocal();
        if ($('sType').value.toUpperCase() === oldName) setActiveService(name, true);
        else renderServices();
        toast(`Service "${name}" updated!`);
      } else {
        if (serviceList.some(s => s.name.toUpperCase() === name)) {
          return toast('Service already exists!', 'warn');
        }
        serviceList.push({ name, iconKey: selectedSrvIconKey, colorKey: selectedSrvColorKey });
        saveServicesLocal();
        setActiveService(name, true);
        toast(`Service "${name}" added!`);
      }
      closeServiceEditorModal();
    }

    function askPasswordAndEditService(idx) {
      const srv = serviceList[idx];
      if (!srv) return;
      requestPassword(`Edit Service (${srv.name})`, () => {
        openServiceEditorModal(idx);
      });
    }

    function askPasswordAndDeleteService(idx) {
      const srv = serviceList[idx];
      if (!srv) return;
      if (serviceList.length <= 1) return toast('At least one service must remain!', 'warn');
      if (!confirm(`Are you sure you want to delete "${srv.name}"?`)) return;

      requestPassword(`Delete Service (${srv.name})`, () => {
        const removed = serviceList.splice(idx, 1)[0];
        saveServicesLocal();
        if ($('sType').value.toUpperCase() === removed.name.toUpperCase()) {
          setActiveService(serviceList[0].name, true);
        } else {
          renderServices();
        }
        toast(`Service "${removed.name}" deleted!`, 'warn');
      });
    }

    function collectAllFormBills() {
      const cName = $('cName').value.trim().toUpperCase();
      const conNum = $('conNum').value.trim().toUpperCase();
      const pNum = $('pNum').value.trim();
      const bAmt = +$('bAmt').value || 0;
      const sChg = +$('sChg').value || 0;
      const srvType = $('sType').value.toUpperCase();

      if (!conNum || bAmt <= 0) return [];

      const now = new Date();
      const dateStr = now.toLocaleString('en-IN');
      const isoStr = now.toISOString();

      const rawEntries = [{
        billNo: editingBillNo || 'DG-' + Math.floor(1000 + Math.random() * 9000),
        date: dateStr,
        isoDate: isoStr,
        customerName: cName || 'CUSTOMER',
        serviceType: srvType,
        phoneNumber: pNum,
        consumerNumber: conNum,
        billAmount: bAmt,
        serviceCharge: sChg,
        totalAmount: bAmt + sChg,
        status: 'Pending',
        paymentCategory: '',
        paymentSource: ''
      }];

      document.querySelectorAll('.extra-bill-card').forEach(card => {
        const eSrv = (card.dataset.srv || srvType).toUpperCase();
        const eCon = card.querySelector('.extra-con-num').value.trim().toUpperCase();
        const eName = card.querySelector('.extra-cust-name').value.trim().toUpperCase() || cName || 'CUSTOMER';
        const eAmt = +card.querySelector('.extra-bill-amt').value || 0;
        const eChg = +card.querySelector('.extra-srv-chg').value || 0;
        if (eCon && eAmt > 0) {
          rawEntries.push({
            billNo: 'DG-' + Math.floor(1000 + Math.random() * 9000),
            date: dateStr,
            isoDate: isoStr,
            customerName: eName,
            serviceType: eSrv,
            phoneNumber: pNum,
            consumerNumber: eCon,
            billAmount: eAmt,
            serviceCharge: eChg,
            totalAmount: eAmt + eChg,
            status: 'Pending',
            paymentCategory: '',
            paymentSource: ''
          });
        }
      });

      const splitModeEl = document.querySelector('input[name="billSplitMode"]:checked');
      const splitMode = splitModeEl ? splitModeEl.value : 'split';

      if (splitMode === 'combined' && rawEntries.length > 1) {
        const sumBill = rawEntries.reduce((a, b) => a + b.billAmount, 0);
        const sumChg = rawEntries.reduce((a, b) => a + b.serviceCharge, 0);
        const allCons = rawEntries.map(x => x.consumerNumber).join(', ');
        return [{
          billNo: rawEntries[0].billNo,
          date: dateStr,
          isoDate: isoStr,
          customerName: rawEntries[0].customerName,
          serviceType: srvType,
          phoneNumber: pNum,
          consumerNumber: allCons,
          billAmount: sumBill,
          serviceCharge: sumChg,
          totalAmount: sumBill + sumChg,
          status: 'Pending',
          paymentCategory: '',
          paymentSource: ''
        }];
      }

      return rawEntries;
    }

    function buildCurrentFormBill() {
      const list = collectAllFormBills();
      if (!list.length && activeBill) return activeBill;
      return list[0] || null;
    }

    async function syncNewEntriesToSheet(entries) {
      let allSynced = true;
      for (const entry of entries) {
        const ok = await postSheet(entry);
        if (!ok) allSynced = false;
      }
      if (allSynced && url.startsWith('https://')) {
        toast(`${entries.length > 1 ? entries.length + ' Bills' : 'Bill'} Saved & Synced with Sheet!`);
        await fetchSheetData(true);
      } else {
        toast(`${entries.length > 1 ? entries.length + ' Bills' : 'Bill'} Saved Locally!`, 'warn');
      }
    }

    async function quickActionReceipt(mode) {
      const list = collectAllFormBills();
      if (!list.length) {
        if (activeBill) {
          openReceiptModal(activeBill);
          if (mode === 'pdf') await downloadPDFReceipt();
          else if (mode === 'png') await downloadHDReceiptPNG();
          else if (mode === 'wa') await handleCopyAndShareWhatsApp();
          return;
        }
        toast('Enter Consumer No & Bill Amount first!', 'warn');
        return;
      }

      // Immediately save or update the bill(s) when PDF, HD PNG, or WhatsApp is clicked!
      let savedEntries = list;
      if (editingBillNo) {
        const idx = bills.findIndex(b => b.billNo === editingBillNo);
        if (idx > -1) {
          const updated = {
            ...bills[idx],
            customerName: $('cName').value.trim().toUpperCase(),
            serviceType: $('sType').value.toUpperCase(),
            phoneNumber: $('pNum').value.trim(),
            consumerNumber: $('conNum').value.trim().toUpperCase(),
            billAmount: +$('bAmt').value || 0,
            serviceCharge: +$('sChg').value || 0,
            totalAmount: (+$('bAmt').value || 0) + (+$('sChg').value || 0)
          };
          bills[idx] = updated;
          savedEntries = [updated];
          saveLocal();
          render();
          resetFormMode();
          if (url.startsWith('https://')) postSheet({ action: 'update', ...updated });
        }
      } else {
        for (let i = list.length - 1; i >= 0; i--) {
          bills.unshift(list[i]);
        }
        saveLocal();
        render();
        resetFormMode();
        syncNewEntriesToSheet(list);
      }

      if (mode === 'wa' && savedEntries.length > 1) {
        const useQueue = $('popupQueueToggle') && $('popupQueueToggle').checked;
        if (useQueue) startShareQueue(savedEntries);
        else await shareMultipleBillsOneClick(savedEntries);
        return;
      }

      openReceiptModal(savedEntries[0]);
      if (mode === 'pdf') await downloadPDFReceipt();
      else if (mode === 'png') await downloadHDReceiptPNG();
      else if (mode === 'wa') await handleCopyAndShareWhatsApp();
    }

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(err => console.log('SW registration note:', err));
      });
    }

    function isRunningStandalone() {
      return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    }

    function showAutoInstallPromptBanner() {
      if (isRunningStandalone()) return;
      const banner = $('pwaAutoInstallBanner');
      if (banner) {
        banner.classList.remove('hidden');
        banner.classList.add('flex');
      }
    }

    function dismissInstallBanner() {
      const banner = $('pwaAutoInstallBanner');
      if (banner) {
        banner.classList.add('hidden');
        banner.classList.remove('flex');
      }
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      const btn = $('installAppBtn');
      if (btn) btn.classList.remove('hidden');
      showAutoInstallPromptBanner();
    });

    window.addEventListener('appinstalled', () => {
      dismissInstallBanner();
      const btn = $('installAppBtn');
      if (btn) btn.classList.add('hidden');
      toast('DiGi HuB App installed in Fullscreen Mode!');
    });

    async function triggerPWAInstall() {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const { outcome } = await deferredInstallPrompt.userChoice;
        if (outcome === 'accepted') {
          $('installAppBtn').classList.add('hidden');
          dismissInstallBanner();
        }
        deferredInstallPrompt = null;
      } else {
        toast('Browser Menu (⋮) → "Add to Home Screen / Install App" തിരഞ്ഞെടുക്കുക.', 'warn');
      }
    }

    function triggerFolderIcon() {
      const btn = $('folderIconBtn');
      if (btn) btn.classList.add('is-open');
      $('ocrFileInp').click();
      setTimeout(() => { if (btn) btn.classList.remove('is-open'); }, 1200);
    }

    function triggerTrashClear() {
      const btn = $('clrBtn');
      if (btn) {
        btn.classList.add('is-dumping');
        setTimeout(() => btn.classList.remove('is-dumping'), 750);
      }
      resetFormMode();
      toast('Form cleared!', 'warn');
    }

    function preprocessImageForOCR(file) {
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const dataUrl = ev.target.result;
          const img = new Image();
          img.onload = () => {
            try {
              const scale = img.width < 1200 ? 2.2 : 1.5;
              const canvas = document.createElement('canvas');
              canvas.width = Math.round(img.width * scale);
              canvas.height = Math.round(img.height * scale);
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const data = imgData.data;

              // Auto-detect Dark Mode screenshots (average luminance < 120) and invert for high OCR accuracy
              let totalLum = 0;
              for (let i = 0; i < data.length; i += 16) {
                totalLum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
              }
              const isDarkBg = (totalLum / (data.length / 16)) < 120;

              for (let i = 0; i < data.length; i += 4) {
                let gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
                if (isDarkBg) gray = 255 - gray;
                let contrasted = (gray - 128) * 1.65 + 128;
                contrasted = Math.max(0, Math.min(255, contrasted));
                data[i] = data[i + 1] = data[i + 2] = contrasted;
              }
              ctx.putImageData(imgData, 0, 0);
              resolve(canvas.toDataURL('image/png'));
            } catch (canvasErr) {
              resolve(dataUrl);
            }
          };
          img.onerror = () => resolve(dataUrl);
          img.src = dataUrl;
        };
        reader.onerror = () => resolve(file);
        reader.readAsDataURL(file);
      });
    }

    function parseAndValidateBillOCR(rawText) {
      const upperText = (rawText || '').toUpperCase();
      const lines = (rawText || '').split('\n').map(l => l.trim()).filter(Boolean);

      // 1. Auto-detect Service Type (Kerala State Electricity Board / KSEBL / KSEB)
      let detectedService = '';
      if (/KERALA\s*STATE\s*ELECTRICITY|ELECTRICITY\s*BOAR|KSEBL|KSEB|ELECTRICITY\s*BILLS|SECTION/i.test(upperText)) {
        detectedService = 'KSEB';
      } else if (upperText.includes('WATER') || upperText.includes('KWA') || upperText.includes('JAL')) {
        detectedService = 'WATER AUTHORITY';
      } else if (upperText.includes('BSNL') || upperText.includes('BROADBAND') || upperText.includes('LANDLINE')) {
        detectedService = 'INTERNET / WIFI';
      } else if (upperText.includes('GAS') || upperText.includes('INDANE') || upperText.includes('HP GAS') || upperText.includes('BHARAT GAS')) {
        detectedService = 'GAS BOOKING';
      }

      // 2. Full Consumer Number starting with 11 (handles OCR spaces inside digits)
      let conNo = '';
      const spaced11Match = upperText.match(/\b1\s*1(?:\s*\d){11}\b/);
      if (spaced11Match) {
        conNo = spaced11Match[0].replace(/\s+/g, '');
        if (!detectedService) detectedService = 'KSEB';
      } else {
        const any11Match = upperText.match(/\b11\d{9,13}\b/);
        if (any11Match) {
          conNo = any11Match[0];
          if (!detectedService) detectedService = 'KSEB';
        }
      }

      if (!conNo) {
        for (let i = 0; i < lines.length; i++) {
          if (/CONSUMER\s*(NO|NUMBER|ID|CODE)|CONS\.?\s*NO|ACCOUNT\s*NO/i.test(lines[i])) {
            const inlineDigits = lines[i].replace(/.*?(CONSUMER\s*(NO|NUMBER|ID|CODE)|CONS\.?\s*NO|ACCOUNT\s*NO)[:\.\-\s]*/i, '').match(/\d[\d\s]{7,16}\d/);
            if (inlineDigits) { conNo = inlineDigits[0].replace(/\s+/g, ''); break; }
            if (lines[i + 1]) {
              const nextDigits = lines[i + 1].match(/\d[\d\s]{7,16}\d/);
              if (nextDigits) { conNo = nextDigits[0].replace(/\s+/g, ''); break; }
            }
          }
        }
      }

      // 3. Full Multi-Line Customer Name Capture (Captures 1, 2, or 3+ lines completely including initials/suffixes)
      let custName = '';
      const stopSectionRegex = /SHOW\s*DETAILS|BILL\s*FOR|AMOUNT\s*TO\s*PAY|DUE\s*ON|NEVER\s*MISS|SETUP\s*AUTOPAY|BHARAT\s*CONNECT|PAY\s*₹|BILL\s*DATE|BILL\s*NUMBER|CONSUMER\s*(NO|NUMBER|ID)/i;

      for (let i = 0; i < lines.length; i++) {
        if (/CUSTOMER\s*NAME|CONSUMER\s*NAME|^NAME\s*[:\-]/i.test(lines[i])) {
          let collectedParts = [];

          let afterLabel = lines[i].replace(/.*?(CUSTOMER\s*NAME|CONSUMER\s*NAME|NAME)[:\.\-\s]*/i, '').toUpperCase();
          if (conNo) afterLabel = afterLabel.replace(conNo, '').trim();
          afterLabel = afterLabel.replace(/\b11\d{8,13}\b/g, '').replace(/[^A-Z\s\.\/\&]/g, '').trim();
          if (afterLabel.length >= 2 && !stopSectionRegex.test(afterLabel)) {
            collectedParts.push(afterLabel);
          }

          for (let k = 1; k <= 4 && (i + k) < lines.length; k++) {
            const rawNext = lines[i + k].toUpperCase();
            if (stopSectionRegex.test(rawNext)) break;
            if (/^\d{4,}$/.test(rawNext.replace(/\s+/g, ''))) break;

            let cleanedLine = rawNext;
            if (conNo) cleanedLine = cleanedLine.replace(conNo, '').trim();
            cleanedLine = cleanedLine.replace(/\b11\d{8,13}\b/g, '').replace(/[^A-Z\s\.\/\&]/g, '').trim();

            if (cleanedLine.length >= 2 && !stopSectionRegex.test(cleanedLine)) {
              collectedParts.push(cleanedLine);
            } else if (collectedParts.length > 0) {
              break;
            }
          }

          if (collectedParts.length > 0) {
            custName = collectedParts.join(' ').replace(/\s+/g, ' ').trim();
            break;
          }
        }
      }

      if (!custName && conNo) {
        const conIdx = lines.findIndex(l => l.replace(/\s+/g, '').includes(conNo));
        if (conIdx !== -1) {
          let fallbackParts = [];
          const sameLineName = lines[conIdx].toUpperCase().replace(/\d+/g, '').replace(/[^A-Z\s\.]/g, '').trim();
          if (sameLineName.length >= 2 && !stopSectionRegex.test(sameLineName)) {
            fallbackParts.push(sameLineName);
          }
          for (let k = 1; k <= 3 && (conIdx + k) < lines.length; k++) {
            const nextRaw = lines[conIdx + k].toUpperCase();
            if (stopSectionRegex.test(nextRaw)) break;
            const cleaned = nextRaw.replace(/[^A-Z\s\.]/g, '').trim();
            if (cleaned.length >= 2 && !stopSectionRegex.test(cleaned)) {
              fallbackParts.push(cleaned);
            } else {
              break;
            }
          }
          if (fallbackParts.length > 0) {
            custName = fallbackParts.join(' ').replace(/\s+/g, ' ').trim();
          }
        }
      }

      if (conNo) {
        const dbMatch = bills.find(b => String(b.consumerNumber || '').trim().toUpperCase() === conNo);
        if (dbMatch) {
          if (!custName && dbMatch.customerName) custName = String(dbMatch.customerName).toUpperCase();
          if (!detectedService && dbMatch.serviceType) detectedService = String(dbMatch.serviceType).toUpperCase();
        }
      }

      // 4. Smart Currency-Symbol & Symbol-Less Amount Extraction
      // Strips currency words/symbols (₹, Rs, INR, RUPEES, $, €, £, ¥) and fixes OCR misreading ₹ as leading '3' or '2'
      // Works identically whether a currency symbol is present or absent, returning strictly pure numeric digits.
      function cleanAndParseCurrencyToken(rawLine) {
        if (!rawLine) return 0;
        let s = String(rawLine).toUpperCase().trim();

        // Remove all currency words, symbols, and non-numeric prefixes/suffixes
        s = s.replace(/(?:RUPEES|RUPA|INR|RS\.?|₹|\$|€|£|¥)/g, ' ').trim();

        // Match decimal currency format (e.g., "3814.00", "2814.00", "814.00", "1,528.00")
        const decMatch = s.match(/([0-9,]+\.\d{2})/);
        if (decMatch) {
          let numStr = decMatch[1].replace(/,/g, '');
          // If OCR prepended a fake digit ('3', '2', '7', '8', '5') from the ₹ symbol before a 3-to-5 digit bill amount
          if (/^[23578]\d{3,4}\.\d{2}$/.test(numStr)) {
            const stripped = numStr.slice(1);
            const strippedRegex = new RegExp('(?:^|[^0-9])' + stripped.replace('.', '\\.') + '(?:[^0-9]|$)');
            if (strippedRegex.test(upperText)) {
              numStr = stripped;
            } else if (/^[32]\d{3}\.\d{2}$/.test(numStr)) {
              const rawTokenMatch = String(rawLine).match(/(?:^|\s)([23]\d{3}\.\d{2})(?:\s|$)/);
              if (rawTokenMatch && !String(rawLine).includes(',')) {
                numStr = stripped;
              }
            }
          }
          const cleanDigitsOnly = numStr.replace(/[^0-9.]/g, '');
          const val = parseFloat(cleanDigitsOnly);
          if (!isNaN(val) && val > 0 && val < 500000) return val;
        }

        // Fallback for integer amounts without decimals (with or without currency symbol)
        const intMatch = s.match(/\b([1-9][0-9,]{0,5})\b/);
        if (intMatch) {
          let intStr = intMatch[1].replace(/,/g, '');
          if (/^[23]\d{3}$/.test(intStr) && !String(rawLine).includes(',')) {
            const strippedInt = intStr.slice(1);
            const strippedIntRegex = new RegExp('(?:^|[^0-9])' + strippedInt + '(?:\.00)?(?:[^0-9]|$)');
            if (strippedIntRegex.test(upperText)) {
              intStr = strippedInt;
            }
          }
          const cleanIntDigits = intStr.replace(/[^0-9]/g, '');
          const val = parseFloat(cleanIntDigits);
          if (!isNaN(val) && val > 0 && val < 500000) return val;
        }
        return 0;
      }

      let billAmt = 0;
      let payBtnAmt = 0;
      for (let i = 0; i < lines.length; i++) {
        if (/^PAY\b/i.test(lines[i]) && /\d/.test(lines[i])) {
          const v = cleanAndParseCurrencyToken(lines[i].replace(/^PAY\s*/i, ''));
          if (v > 0) { payBtnAmt = v; break; }
        }
      }

      for (let i = 0; i < lines.length; i++) {
        if (/AMOUNT\s*TO\s*PAY|NET\s*AMOUNT|TOTAL\s*AMOUNT|NET\s*PAYABLE|PAYABLE\s*AMOUNT|BILL\s*AMOUNT|TOTAL\s*DUE/i.test(lines[i])) {
          const afterLabel = lines[i].replace(/.*?(AMOUNT\s*TO\s*PAY|NET\s*AMOUNT|TOTAL\s*AMOUNT|NET\s*PAYABLE|PAYABLE\s*AMOUNT|BILL\s*AMOUNT|TOTAL\s*DUE)[:\-\=\s]*/i, '');
          let v = cleanAndParseCurrencyToken(afterLabel);
          if (!v && lines[i + 1]) {
            v = cleanAndParseCurrencyToken(lines[i + 1]);
          }
          if (v > 0) {
            if (payBtnAmt > 0 && String(v).endsWith(String(payBtnAmt)) && v !== payBtnAmt) {
              billAmt = payBtnAmt;
            } else {
              billAmt = v;
            }
            break;
          }
        }
      }

      if (!billAmt && payBtnAmt > 0) {
        billAmt = payBtnAmt;
      }

      if (!billAmt) {
        const allDecimals = [...upperText.matchAll(/\b([1-9]\d{0,5}\.\d{2})\b/g)]
          .map(m => cleanAndParseCurrencyToken(m[1]))
          .filter(v => v > 0);
        if (allDecimals.length) billAmt = Math.max(...allDecimals);
      }

      return {
        serviceType: detectedService || ($('sType').value || 'KSEB').toUpperCase(),
        consumerNumber: conNo,
        customerName: custName,
        billAmount: billAmt
      };
    }

    async function processMultiBillOCR(input) {
      const files = Array.from(input.files || []);
      if (!files.length) return;

      const statusBox = $('ocrStatus');
      const statusText = $('ocrStatusText');
      statusBox.classList.remove('hidden');

      const extractedResults = [];

      try {
        const worker = await Tesseract.createWorker('eng');
        for (let i = 0; i < files.length; i++) {
          statusText.textContent = files.length > 1
            ? `AI OCR Scanning Bill ${i + 1} of ${files.length}...`
            : 'Enhancing clarity & AI validating bill...';
          const processedImg = await preprocessImageForOCR(files[i]);
          const ret = await worker.recognize(processedImg);
          const validated = parseAndValidateBillOCR(ret.data.text);
          validated.fileName = files[i].name;
          extractedResults.push(validated);
        }
        await worker.terminate();

        if (extractedResults.length > 0) {
          const splitRadio = document.querySelector('input[name="billSplitMode"][value="split"]');
          if (splitRadio) splitRadio.checked = true;

          const first = extractedResults[0];
          if (first.serviceType) setActiveService(first.serviceType, true);
          if (first.consumerNumber) $('conNum').value = first.consumerNumber;
          if (first.customerName) {
            $('cName').value = first.customerName;
            nameManual = true;
            $('autoFillBadge').classList.remove('hidden');
          }
          if (first.billAmount > 0) {
            $('bAmt').value = first.billAmount;
            onBillAmountChange();
          }
          if (first.consumerNumber && !first.customerName) autoFillCustomerDetails();

          $('extraBillsContainer').innerHTML = '';
          if (extractedResults.length > 1) {
            for (let j = 1; j < extractedResults.length; j++) {
              addExtraBillEntry(extractedResults[j]);
            }
          }

          updateDynamicServiceTagsUI(extractedResults);

          if (extractedResults.length > 1) {
            toast(`${extractedResults.length} separate bills scanned & AI-validated! Verify phone number.`);
          } else if (first.consumerNumber || first.billAmount > 0) {
            toast('Bill details extracted & AI-validated! Enter phone number.');
          } else {
            toast('Could not detect text clearly. Try a sharper screenshot.', 'warn');
          }
        }
      } catch (err) {
        console.error(err);
        toast('OCR scan error. Please try again.', 'err');
      } finally {
        statusBox.classList.add('hidden');
        input.value = '';
      }
    }

    function formatIndianWhatsAppPhone(rawPhone) {
      const digits = String(rawPhone || '').replace(/\D/g, '');
      if (digits.length >= 10) return '91' + digits.slice(-10);
      return '';
    }

    function updateThemeIcon(isLight) {
      const ico = $('themeSunMoonIcon');
      if (!ico) return;
      if (isLight) {
        ico.innerHTML = `<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" fill="#FACC15" stroke="#EAB308" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
      } else {
        ico.innerHTML = `<circle cx="12" cy="12" r="5" fill="#FACC15"/><path d="M12 2V4M12 20V22M4.93 4.93L6.34 6.34M17.66 17.66L19.07 19.07M2 12H4M20 12H22M4.93 19.07L6.34 17.66M17.66 6.34L19.07 4.93" stroke="#FACC15" stroke-width="2.4" stroke-linecap="round"/>`;
      }
    }

    function toggleTheme() {
      const l = document.body.classList.toggle('light');
      try { localStorage.setItem('dh_theme', l ? 'light' : 'dark'); } catch (e) {}
      updateThemeIcon(l);
      setActiveService($('sType').value, false);
      document.querySelectorAll('.extra-bill-card').forEach(card => {
        applyExtraServiceVisuals(card, card.dataset.srv || 'KSEB', false);
      });
    }

    function handleSaveUrl() {
      const inp = $('urlInp');
      const v = inp ? inp.value.trim() : '';
      if (!v || !v.startsWith('https://')) {
        toast('Enter a valid Google Script Web App URL starting with https://', 'err');
        return;
      }
      url = v;
      try { localStorage.setItem('dh_url', url); } catch (e) {}
      syncBadge();
      toast('Web App URL saved! Syncing...');
      fetchSheetData(false);
    }

    async function handleTestConnection() {
      const inp = $('urlInp');
      const v = inp ? inp.value.trim() : url;
      if (v && v.startsWith('https://')) {
        url = v;
        try { localStorage.setItem('dh_url', url); } catch (e) {}
        syncBadge();
      }
      if (!url) return toast('Save URL first', 'warn');
      toast('Testing connection...');
      const ok = await postSheet({ customerName: 'TEST CUSTOMER', serviceType: 'KSEB', phoneNumber: '9999999999', consumerNumber: 'TEST-12345', billAmount: 100, serviceCharge: 12, totalAmount: 112, status: 'Pending' });
      toast(ok ? 'Test data sent to Google Sheet!' : 'Connection failed', ok ? 'ok' : 'err');
    }

    function handleSavePass() {
      const np = $('adminPassInp').value.trim();
      if (!np) return toast('Enter a valid password', 'warn');
      requestPassword('Change Master Password', () => {
        adminPass = np;
        try { localStorage.setItem('dh_pass', adminPass); } catch (e) {}
        $('adminPassInp').value = '';
        if (autoVersionEnabled) bumpAppVersion('Password');
        else toast('Security password updated!');
      });
    }

    function requestPassword(actionLabel, callback, customPass = null) {
      pendingPassCallback = callback;
      expectedPasswordOverride = customPass;
      $('passModalTitle').textContent = `🔒 Password Required (${actionLabel})`;
      $('passModalDesc').textContent = `Enter password to ${actionLabel.toLowerCase()}:`;
      $('passVerifyInp').value = '';
      $('passModal').classList.remove('hidden');
      $('passModal').classList.add('flex');
      setTimeout(() => $('passVerifyInp').focus(), 50);
    }

    function closePasswordModal() {
      $('passModal').classList.add('hidden');
      $('passModal').classList.remove('flex');
      pendingPassCallback = null;
      expectedPasswordOverride = null;
    }

    function verifyPasswordAndRun() {
      const entered = $('passVerifyInp').value;
      const validPass = expectedPasswordOverride || adminPass;
      if (entered === validPass) {
        const cb = pendingPassCallback;
        closePasswordModal();
        if (typeof cb === 'function') cb();
      } else {
        toast('Incorrect password! Access denied.', 'err');
        $('passVerifyInp').value = '';
        $('passVerifyInp').focus();
      }
    }

    function updateClock() {
      const el = $('clock');
      if (!el) return;
      const d = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], n = new Date();
      el.textContent = `${d[n.getDay()]}, ${n.toLocaleDateString('en-IN')} • ${n.toLocaleTimeString('en-IN')}`;
    }

    function parseBillDate(b) {
      if (b.isoDate) {
        const dt = new Date(b.isoDate);
        if (!isNaN(dt.getTime())) return dt;
      }
      if (!b.date) return new Date();
      const s = String(b.date).trim();
      const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
      const parsed = new Date(s);
      return isNaN(parsed.getTime()) ? new Date() : parsed;
    }

    function isSameDay(d1, d2) {
      return d1.getDate() === d2.getDate() && d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear();
    }

    function copyText(txt, msg) {
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => toast(msg));
      else {
        const a = document.createElement('textarea');
        a.value = txt;
        document.body.appendChild(a);
        a.select();
        document.execCommand('copy');
        document.body.removeChild(a);
        toast(msg);
      }
    }

    async function renderHighDefReceiptCanvas() {
      const area = $('printArea');
      const modal = $('modal');
      const wasHidden = modal.classList.contains('hidden');
      if (wasHidden) {
        modal.style.opacity = '0';
        modal.classList.remove('hidden');
        modal.classList.add('flex');
      }
      let canvas = await html2canvas(area, { scale: 3, backgroundColor: '#ffffff', useCORS: true, allowTaint: true });
      // Verify canvas is not tainted (so toBlob/toDataURL never fails for WhatsApp/PNG/PDF)
      try {
        canvas.toDataURL('image/png');
      } catch (taintErr) {
        const extImgs = Array.from(area.querySelectorAll('img')).filter(im => im.src && !im.src.startsWith('data:'));
        extImgs.forEach(im => { im.dataset.prevVis = im.style.visibility; im.style.visibility = 'hidden'; });
        canvas = await html2canvas(area, { scale: 3, backgroundColor: '#ffffff', useCORS: true });
        extImgs.forEach(im => { im.style.visibility = im.dataset.prevVis || ''; });
      }
      if (wasHidden) {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        modal.style.opacity = '1';
      }
      return canvas;
    }

    function getReceiptFileName(b, ext) {
      const bNo = String(b.billNo || 'DG-BILL').replace(/[^A-Z0-9\-]/gi, '');
      const cNo = String(b.consumerNumber || 'RECEIPT').replace(/[^A-Z0-9\-]/gi, '');
      return `${bNo}_${cNo}.${ext}`;
    }

    async function downloadHDReceiptPNG() {
      const b = activeBill;
      if (!b) return;
      toast('Generating HD PNG Receipt...');
      const canvas = await renderHighDefReceiptCanvas();
      const link = document.createElement('a');
      link.download = getReceiptFileName(b, 'png');
      link.href = canvas.toDataURL('image/png', 1.0);
      link.click();
      toast(`HD PNG saved: ${getReceiptFileName(b, 'png')}`);
    }

    async function handleCopyAndShareWhatsApp() {
      const b = activeBill;
      if (!b) return;
      try {
        toast('Preparing HD PNG Receipt for WhatsApp...');
        const canvas = await renderHighDefReceiptCanvas();
        const fileName = getReceiptFileName(b, 'png');
        const clipBlob = await new Promise(res => canvas.toBlob(res, 'image/png', 1.0));
        if (!clipBlob) throw new Error('Image blob generation failed');

        const plainText = `*DiGi HuB - Utility Payment Receipt (PAID)*\nBill No: ${b.billNo || '-'}\nDate: ${b.date || '-'}\nCustomer: ${String(b.customerName || '').toUpperCase()}\nService: ${String(b.serviceType || '').toUpperCase()}\nConsumer No: ${String(b.consumerNumber || '').toUpperCase()}\nBill Amount: ₹${(+b.billAmount).toFixed(2)}\nService Charge: ₹${(+b.serviceCharge).toFixed(2)}\n*Total Paid: ₹${(+b.totalAmount).toFixed(2)}*\nThank you for choosing DiGi HuB!`;

        const waPhone = formatIndianWhatsAppPhone(b.phoneNumber || ($('pNum') ? $('pNum').value : ''));

        // Always copy PNG to clipboard & download so it can be pasted directly into the +91 chat
        if (navigator.clipboard && window.ClipboardItem) {
          try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': clipBlob })]);
          } catch (e) {
            console.error('Clipboard write note:', e);
          }
        }

        const objUrl = URL.createObjectURL(clipBlob);
        const dlLink = document.createElement('a');
        dlLink.download = fileName;
        dlLink.href = objUrl;
        dlLink.click();
        setTimeout(() => URL.revokeObjectURL(objUrl), 4000);

        // If phone number is present, ALWAYS open WhatsApp directly to +91XXXXXXXXXX
        if (waPhone) {
          const waDirectUrl = `https://api.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(plainText)}`;
          toast(`Opening WhatsApp (+${waPhone}) • HD PNG copied (Ctrl+V to paste)!`);
          window.open(waDirectUrl, '_blank');
          return;
        }

        // Only when no phone number is entered, use Web Share API if available
        const pngFile = new File([clipBlob], fileName, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [pngFile] })) {
          try {
            await navigator.share({ files: [pngFile], title: 'DiGi HuB Receipt', text: plainText });
            toast('Receipt PNG shared!');
            return;
          } catch (shareErr) {
            if (shareErr && shareErr.name === 'AbortError') return;
          }
        }

        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(plainText)}`, '_blank');
        toast('HD PNG copied! Select contact in WhatsApp.');
      } catch (err) {
        console.error(err);
        toast('Error preparing WhatsApp share', 'err');
      }
    }

    async function downloadPDFReceipt() {
      const b = activeBill;
      if (!b) return;
      toast('Generating PDF Receipt...');
      const canvas = await renderHighDefReceiptCanvas();
      const imgData = canvas.toDataURL('image/png', 1.0);
      const { jsPDF } = window.jspdf;
      const pdfWidth = 105;
      const pdfHeight = Math.max(148, (canvas.height * pdfWidth) / canvas.width);
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [pdfWidth, pdfHeight] });
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(getReceiptFileName(b, 'pdf'));
      toast(`PDF saved: ${getReceiptFileName(b, 'pdf')}`);
    }

    function load() {
      try {
        bills = JSON.parse(localStorage.getItem('dh_bills') || '[]');
        url = localStorage.getItem('dh_url') || '';
        adminPass = localStorage.getItem('dh_pass') || '1225';
        brandLogoUrl = localStorage.getItem('dh_brand_logo') || 'https://i.ibb.co/hFvg9KYy/Di-Gi-PAY.png';
        if (brandLogoUrl.includes('ibb.co/yF7PP6v4')) {
          brandLogoUrl = 'https://i.ibb.co/hFvg9KYy/Di-Gi-PAY.png';
          localStorage.setItem('dh_brand_logo', brandLogoUrl);
        }
        const savedPaper = localStorage.getItem('dh_paper_size') || 'A6';
        if ($('paperSizeSelect')) $('paperSizeSelect').value = savedPaper;
        applyPaperSizeRule(savedPaper);
        secondLogoUrl = localStorage.getItem('dh_second_logo') || '';
        brandSignText = localStorage.getItem('dh_brand_sign') || 'Auth. Sign - DiGi HuB';
        signLogoUrl = localStorage.getItem('dh_sign_img') || '';
        const savedSrvs = JSON.parse(localStorage.getItem('dh_service_list_v2') || 'null');
        serviceList = Array.isArray(savedSrvs) && savedSrvs.length ? savedSrvs : [...DEFAULT_SERVICES];
        const savedPaySources = JSON.parse(localStorage.getItem('dh_payment_sources_v1') || 'null');
        if (savedPaySources && typeof savedPaySources === 'object' && Object.keys(savedPaySources).length) {
          paymentSources = savedPaySources;
        }
        const savedDefPay = JSON.parse(localStorage.getItem('dh_default_pay_source_v1') || 'null');
        if (savedDefPay && savedDefPay.category) {
          defaultPaySelection = savedDefPay;
        }
        if (localStorage.getItem('dh_theme') === 'light') { document.body.classList.add('light'); updateThemeIcon(true); } else { updateThemeIcon(false); }
      } catch (e) {
        bills = [];
        serviceList = [...DEFAULT_SERVICES];
      }
    }

    function saveLocal() {
      try { localStorage.setItem('dh_bills', JSON.stringify(bills)); } catch (e) {}
    }

    function syncBadge() {
      if ($('urlInp')) $('urlInp').value = url;
      const b = $('badge');
      if (!b) return;
      const topBtn = $('topGlobeBtn');
      const topWrap = $('topGlobeWrap');
      if (url.startsWith('https://')) {
        b.textContent = '● Sheet Connected';
        b.className = 'status-blink-green px-3.5 py-1.5 rounded-full text-xs font-extrabold tracking-wide';
        if (topBtn) topBtn.classList.remove('globe-sync-error');
        if (topWrap) topWrap.classList.add('is-earth-spinning');
      } else {
        b.textContent = '● Sheet Not Connected';
        b.className = 'status-blink-red px-3.5 py-1.5 rounded-full text-xs font-extrabold tracking-wide';
        if (topBtn) topBtn.classList.add('globe-sync-error');
        if (topWrap) topWrap.classList.remove('is-earth-spinning');
      }
    }

    function getAutoServiceCharge(amt) {
      if (amt <= 0) return 12;
      if (amt < 500) return 12;
      if (amt < 1000) return 15;
      if (amt < 2000) return 20;
      const extraThousands = Math.floor((amt - 1000) / 1000);
      return 20 + (extraThousands * 5);
    }

    function onBillAmountChange() {
      const amt = +$('bAmt').value || 0;
      if (!manualCharge) $('sChg').value = getAutoServiceCharge(amt);
      calc();
      updateDynamicServiceTagsUI();
    }

    function autoFillCustomerDetails() {
      if (editingBillNo) return;
      const phone = $('pNum').value.trim().replace(/\D/g, '');
      const con = $('conNum').value.trim().toUpperCase();
      let match = null;

      if (con.length >= 3) match = bills.find(b => String(b.consumerNumber || '').trim().toUpperCase() === con);
      if (!match && phone.length === 10) match = bills.find(b => String(b.phoneNumber || '').replace(/\D/g, '').slice(-10) === phone);

      if (match) {
        if (!nameManual || !$('cName').value.trim()) {
          $('cName').value = String(match.customerName || '').toUpperCase();
          $('autoFillBadge').classList.remove('hidden');
        }
        if (!$('pNum').value.trim() && match.phoneNumber) $('pNum').value = String(match.phoneNumber).replace(/\D/g, '').slice(-10);
        if (!$('conNum').value.trim() && match.consumerNumber) $('conNum').value = String(match.consumerNumber).toUpperCase();
        if (match.serviceType) {
          setActiveService(String(match.serviceType).toUpperCase(), false);
        }
      } else {
        $('autoFillBadge').classList.add('hidden');
      }
      updateDynamicServiceTagsUI();
    }

    function calc() {
      let total = (+$('bAmt').value || 0) + (+$('sChg').value || 0);
      let count = 1;
      document.querySelectorAll('.extra-bill-card').forEach(card => {
        const ea = +card.querySelector('.extra-bill-amt').value || 0;
        const ec = +card.querySelector('.extra-srv-chg').value || 0;
        total += (ea + ec);
        count++;
      });
      $('totDisp').textContent = '₹' + total.toFixed(2);
      const hint = $('splitCountHint');
      if (hint) {
        if (count > 1) {
          const splitModeEl = document.querySelector('input[name="billSplitMode"]:checked');
          const modeLabel = (splitModeEl && splitModeEl.value === 'split') ? 'Split Separate' : 'Single Combined';
          hint.textContent = `${count} Bills (${modeLabel})`;
          hint.classList.remove('hidden');
        } else {
          hint.classList.add('hidden');
        }
      }
    }

    function resetFormMode() {
      editingBillNo = null;
      $('billForm').reset();
      $('extraBillsContainer').innerHTML = '';
      if ($('ocrExtractedTags')) $('ocrExtractedTags').classList.add('hidden');
      hideSavedConsumersPanel();
      if ($('phoneLookupBtn')) $('phoneLookupBtn').classList.add('hidden');
      currentPhoneSavedConsumers = [];
      setActiveService(serviceList[0] ? serviceList[0].name : 'KSEB', false);
      manualCharge = false;
      nameManual = false;
      $('autoFillBadge').classList.add('hidden');
      $('sChg').value = '12';
      $('formHeading').textContent = 'NEW BILL';
      $('subBtn').title = 'Save Bill (DB: Pending | Receipt: Paid)';
      calc();
    }

    function filteredBills() {
      const q = $('search').value.toLowerCase();
      const now = new Date();
      return bills.filter(x => {
        const isPending = (x.status || 'Pending') === 'Pending';
        const isToday = isSameDay(parseBillDate(x), now) || (x.paidDate && isSameDay(new Date(x.paidDate), now));
        if (!isPending && !isToday) return false;

        if (activeBankFilter !== 'ALL') {
          const srcUpper = String(x.paymentSource || '').trim().toUpperCase();
          if (activeBankFilter === 'PENDING_ONLY') {
            if (!isPending) return false;
          } else if (srcUpper !== activeBankFilter) {
            return false;
          }
        }

        return (x.customerName || '').toLowerCase().includes(q) ||
          (x.consumerNumber || '').toLowerCase().includes(q) ||
          (x.phoneNumber || '').includes(q) ||
          (x.serviceType || '').toLowerCase().includes(q) ||
          (x.paymentSource || '').toLowerCase().includes(q);
      });
    }

    function startEditBill(billNo) {
      const target = bills.find(b => b.billNo === billNo);
      if (!target) return;
      requestPassword('Edit Bill', () => {
        editingBillNo = target.billNo;
        $('extraBillsContainer').innerHTML = '';
        const srv = String(target.serviceType || 'KSEB').toUpperCase();
        if (!serviceList.some(s => s.name.toUpperCase() === srv) && srv) {
          serviceList.push({ name: srv, iconKey: 'star', colorKey: 'teal' });
          saveServicesLocal();
        }
        setActiveService(srv || 'KSEB', true);
        $('pNum').value = String(target.phoneNumber || '').replace(/\D/g, '').slice(-10);
        $('conNum').value = String(target.consumerNumber || '').toUpperCase();
        $('cName').value = String(target.customerName || '').toUpperCase();
        $('bAmt').value = +target.billAmount || 0;
        $('sChg').value = +target.serviceCharge || 0;
        manualCharge = true;
        nameManual = true;
        calc();
        updateDynamicServiceTagsUI();

        $('formHeading').textContent = `EDIT: ${target.billNo}`;
        $('subBtn').title = 'Update Bill';

        $('oldBillModal').classList.add('hidden');
        $('oldBillModal').classList.remove('flex');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        toast(`Editing bill ${target.billNo}...`);
      });
    }

    function confirmDeleteBill(billNo) {
      const idx = bills.findIndex(b => b.billNo === billNo);
      if (idx === -1) return;
      requestPassword('Delete Bill', async () => {
        const deleted = bills[idx];
        bills.splice(idx, 1);
        saveLocal();
        render();
        if (!$('oldBillModal').classList.contains('hidden')) renderOldBillsModal();
        toast(`Bill ${deleted.billNo} deleted!`, 'warn');
        if (url.startsWith('https://')) await postSheet({ action: 'delete', billNo: deleted.billNo });
      });
    }

    function renderOldBillsModal() {
      const q = $('oldBillSearch').value.trim().toLowerCase();
      const matches = bills.filter(x =>
        !q ||
        (x.customerName || '').toLowerCase().includes(q) ||
        (x.consumerNumber || '').toLowerCase().includes(q) ||
        (x.phoneNumber || '').includes(q) ||
        (x.billNo || '').toLowerCase().includes(q) ||
        (x.serviceType || '').toLowerCase().includes(q) ||
        (x.paymentSource || '').toLowerCase().includes(q)
      );

      if (!matches.length) {
        $('oldBillList').innerHTML = `<p class="text-center py-6 text-xs text-slate-400">No matching bills found in history.</p>`;
        return;
      }

      $('oldBillList').innerHTML = matches.map(b => {
        const isPending = (b.status || 'Pending') === 'Pending';
        const bankCol = getPaymentSourceColor(b.paymentSource);
        const srcBadge = !isPending && b.paymentSource
          ? `<span style="background:${bankCol.bg}; border-color:${bankCol.border}; color:${bankCol.text};" class="ml-1.5 px-2 py-0.5 rounded-full text-[10px] font-black border">${esc(b.paymentSource)}</span>`
          : '';
        const badge = isPending
          ? `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-red-500/20 text-red-300">Pending</span>`
          : `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300">Paid</span>${srcBadge}`;
        return `
          <div class="p-3 rounded-xl bg-slate-800/90 border border-slate-700 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-extrabold text-sm text-white uppercase">${esc(String(b.customerName || '').toUpperCase())}</span>
                <span class="text-[10px] font-mono text-slate-400">(${esc(b.billNo || '-')})</span>
                ${badge}
              </div>
              <p class="text-xs text-slate-300 mt-0.5">
                <span class="text-sky-400 font-bold">${esc(String(b.serviceType || '').toUpperCase())}</span> •
                ID: <span class="font-mono font-bold">${esc(String(b.consumerNumber || '').toUpperCase())}</span> •
                Ph: ${esc(b.phoneNumber || '-')}
              </p>
              <p class="text-[11px] text-slate-400 mt-0.5">Date: ${esc(b.date || '-')} • Total: <b class="text-emerald-400">₹${(+b.totalAmount).toFixed(2)}</b></p>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button type="button" onclick="loadOldBillToForm('${esc(b.billNo)}')" class="px-2.5 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-bold cursor-pointer hover:bg-emerald-500/30">+ New</button>
              <button type="button" onclick="startEditBill('${esc(b.billNo)}')" class="px-2.5 py-2 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-bold cursor-pointer hover:bg-amber-500/30">✏️ Edit</button>
              <button type="button" onclick="confirmDeleteBill('${esc(b.billNo)}')" class="px-2.5 py-2 rounded-xl bg-red-500/20 text-red-300 border border-red-500/40 text-xs font-bold cursor-pointer hover:bg-red-500/30">🗑️ Del</button>
              <button type="button" onclick="printOldBillReceipt('${esc(b.billNo)}')" class="grad px-3 py-2 rounded-xl text-xs font-bold cursor-pointer shadow">🧾 Receipt</button>
            </div>
          </div>
        `;
      }).join('');
    }

    function printOldBillReceipt(billNo) {
      const target = bills.find(b => b.billNo === billNo);
      if (!target) return;
      $('oldBillModal').classList.add('hidden');
      $('oldBillModal').classList.remove('flex');
      openReceiptModal(target);
    }

    function loadOldBillToForm(billNo) {
      const target = bills.find(b => b.billNo === billNo);
      if (!target) return;
      editingBillNo = null;
      $('extraBillsContainer').innerHTML = '';
      $('formHeading').textContent = 'NEW BILL';
      $('subBtn').title = 'Save Bill (DB: Pending | Receipt: Paid)';
      $('pNum').value = String(target.phoneNumber || '').replace(/\D/g, '').slice(-10);
      $('conNum').value = String(target.consumerNumber || '').toUpperCase();
      $('cName').value = String(target.customerName || '').toUpperCase();
      nameManual = true;
      setActiveService(String(target.serviceType || 'KSEB').toUpperCase(), true);
      $('bAmt').value = '';
      $('sChg').value = '12';
      manualCharge = false;
      calc();
      updateDynamicServiceTagsUI();
      lookupSavedConsumersByPhone(false);
      $('oldBillModal').classList.add('hidden');
      $('oldBillModal').classList.remove('flex');
      $('bAmt').focus();
      toast('Customer details loaded! Enter new bill amount.');
    }

    async function markAsPaid(billNo, paymentCategory = '', paymentSource = '') {
      const target = bills.find(b => b.billNo === billNo);
      if (!target) return;
      target.status = 'Paid';
      target.paidDate = new Date().toISOString();
      if (paymentCategory) target.paymentCategory = paymentCategory;
      if (paymentSource) target.paymentSource = paymentSource;
      saveLocal();
      render();
      const srcLabel = paymentSource ? ` via ${paymentSource}` : '';
      toast(`Bill ${billNo} marked as Paid${srcLabel}!`);
      if (url.startsWith('https://')) {
        await postSheet({
          action: 'markPaid',
          billNo: billNo,
          status: 'Paid',
          paidDate: target.paidDate,
          paymentSource: target.paymentSource || '',
          paymentCategory: target.paymentCategory || ''
        });
        await fetchSheetData(true);
      }
    }

    function buildPendingCard(b) {
      const cName = String(b.customerName || '').toUpperCase();
      const sType = String(b.serviceType || '').toUpperCase();
      const conNo = String(b.consumerNumber || '').toUpperCase();
      return `
        <div class="rounded-xl p-3 bg-red-900/40 border border-red-500/50 flex flex-col justify-between gap-2 shadow">
          <div class="flex justify-between items-start">
            <div>
              <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-red-500/30 text-red-200">${esc(sType)}</span>
              <p class="font-bold text-sm text-white mt-1 uppercase">${esc(cName)}</p>
            </div>
            <button type="button" onclick="openPaidSourceModal('${esc(b.billNo)}')" class="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer shadow">
              ✓ Mark Paid
            </button>
          </div>
          <div class="flex items-center justify-between bg-black/30 rounded-lg px-3 py-1.5 mt-1">
            <div>
              <span class="text-[10px] text-red-300 block">Consumer No (Copy):</span>
              <button type="button" onclick="copyText('${esc(conNo)}', 'Consumer No ${esc(conNo)} copied!')" class="font-mono font-bold text-sm text-sky-300 hover:text-sky-200 underline decoration-dotted cursor-pointer text-left uppercase">
                ${esc(conNo)}
              </button>
            </div>
            <div class="text-right">
              <span class="text-[10px] text-red-300 block">Amount (Copy):</span>
              <button type="button" onclick="copyText('${(+b.billAmount).toFixed(2)}', 'Bill Amount ₹${(+b.billAmount).toFixed(2)} copied!')" class="font-extrabold text-sm text-amber-300 hover:text-amber-200 underline decoration-dotted cursor-pointer">
                ₹${(+b.billAmount).toFixed(2)}
              </button>
            </div>
          </div>
        </div>
      `;
    }

    function refreshBankFilterDropdown(uniqueSources) {
      const sel = $('bankFilterSelect');
      if (!sel) return;
      const prev = activeBankFilter;
      let opts = `<option value="ALL">💳 All Banks / Sources</option>`;
      opts += `<option value="PENDING_ONLY">⏳ Pending Only</option>`;
      uniqueSources.forEach(src => {
        opts += `<option value="${esc(src)}">🏦 ${esc(src)}</option>`;
      });
      sel.innerHTML = opts;
      if ([...sel.options].some(o => o.value === prev)) {
        sel.value = prev;
      } else {
        activeBankFilter = 'ALL';
        sel.value = 'ALL';
      }
    }

    function render() {
      const pendingItems = bills.filter(b => (b.status || 'Pending') === 'Pending');
      const pendingSum = pendingItems.reduce((a, b) => a + (+b.billAmount || 0), 0);

      const now = new Date();
      const curDay = now.getDate(), curMonth = now.getMonth(), curYear = now.getFullYear();

      let dCount = 0, dAmt = 0, dProf = 0;
      let mAmt = 0, mProf = 0;
      let yAmt = 0, yProf = 0;
      let allAmt = 0, allProf = 0;
      const sourceTotals = {};
      const allUsedSourcesSet = new Set();

      bills.forEach(b => {
        const isPending = (b.status || 'Pending') === 'Pending';
        const dt = parseBillDate(b);
        const tot = +b.totalAmount || 0;
        const prof = +b.serviceCharge || 0;

        if (!isPending) {
          allAmt += tot;
          allProf += prof;

          const paidDt = b.paidDate ? new Date(b.paidDate) : dt;
          const isPaidToday = isSameDay(paidDt, now) || isSameDay(dt, now);

          if (b.paymentSource) {
            const srcClean = String(b.paymentSource).trim().toUpperCase();
            if (isPaidToday) {
              allUsedSourcesSet.add(srcClean);
              if (!sourceTotals[srcClean]) {
                sourceTotals[srcClean] = {
                  source: srcClean,
                  category: b.paymentCategory || '',
                  bankAmt: 0,
                  count: 0
                };
              }
              sourceTotals[srcClean].bankAmt += (+b.billAmount || 0);
              sourceTotals[srcClean].count += 1;
            }
          }

          if (dt.getFullYear() === curYear) {
            yAmt += tot;
            yProf += prof;
            if (dt.getMonth() === curMonth) {
              mAmt += tot;
              mProf += prof;
              if (dt.getDate() === curDay) {
                dCount++;
                dAmt += tot;
                dProf += prof;
              }
            }
          }
        }
      });

      refreshBankFilterDropdown(Array.from(allUsedSourcesSet));
      const list = filteredBills();

      $('kpiCount').textContent = dCount;
      $('kpiTotal').textContent = '₹' + dAmt.toFixed(2);
      $('kpiProfit').textContent = '₹' + dProf.toFixed(2);
      $('kpiPending').textContent = pendingItems.length;
      $('kpiPendingAmt').textContent = '₹' + pendingSum.toFixed(2);

      $('sumDailyAmt').textContent = '₹' + dAmt.toFixed(2);
      $('sumDailyProf').textContent = '₹' + dProf.toFixed(2);
      $('sumMonthAmt').textContent = '₹' + mAmt.toFixed(2);
      $('sumMonthProf').textContent = '₹' + mProf.toFixed(2);
      $('sumYearAmt').textContent = '₹' + yAmt.toFixed(2);
      $('sumYearProf').textContent = '₹' + yProf.toFixed(2);
      $('sumAllAmt').textContent = '₹' + allAmt.toFixed(2);
      $('sumAllProf').textContent = '₹' + allProf.toFixed(2);

      const srcKeys = Object.keys(sourceTotals);
      const srcSec = $('sourceBreakdownSection');
      const srcList = $('sourceBreakdownList');
      const srcCnt = $('sourceBreakdownCount');

      /* Populate Large Full-Width Bank Payment Tab at Bottom */
      const topBankGrid = $('bankScoreGlassGrid');
      const topBankTotal = $('bankScoreGrandTotal');
      const topBankBadge = $('bankScoreCountBadge');
      const largeTabTitle = $('largeBankTabTitle');
      const largeTabDot = $('largeBankDot');
      const largeTabBox = $('largeBankPaymentTab');
      const bankGrandSum = (activeBankFilter !== 'ALL' && sourceTotals[activeBankFilter])
        ? sourceTotals[activeBankFilter].bankAmt
        : srcKeys.reduce((acc, k) => acc + sourceTotals[k].bankAmt, 0);
      if (topBankTotal) topBankTotal.textContent = '₹' + bankGrandSum.toFixed(2);
      if (topBankBadge) topBankBadge.textContent = `${srcKeys.length} Bank${srcKeys.length === 1 ? '' : 's'}`;
      if (largeTabTitle && largeTabBox && largeTabDot) {
        if (activeBankFilter !== 'ALL' && activeBankFilter !== 'PENDING_ONLY') {
          const bCol = getPaymentSourceColor(activeBankFilter);
          largeTabTitle.textContent = activeBankFilter;
          largeTabTitle.style.color = bCol.text;
          largeTabDot.style.background = bCol.dot;
          largeTabBox.style.borderColor = bCol.border;
          largeTabBox.style.background = bCol.bg;
        } else {
          largeTabTitle.textContent = 'ALL BANK PAYMENTS';
          largeTabTitle.style.color = '#ffffff';
          largeTabDot.style.background = '#34d399';
          largeTabBox.style.borderColor = 'rgba(56, 189, 248, 0.6)';
          largeTabBox.style.background = 'rgba(15, 23, 42, 0.92)';
        }
      }
      if (topBankGrid) {
        if (srcKeys.length) {
          const allActive = activeBankFilter === 'ALL';
          let topHtml = `
            <button type="button" onclick="onBankFilterChange('ALL')"
              class="bank-glass-pill px-3.5 py-2 rounded-xl text-xs font-extrabold border cursor-pointer ${allActive ? 'bg-white text-slate-950 border-white ring-2 ring-sky-400' : 'bg-slate-800/80 text-slate-200 border-slate-600'}">
              📋 ALL (${dCount})
            </button>
          `;
          topHtml += srcKeys.map(k => {
            const info = sourceTotals[k];
            const bankCol = getPaymentSourceColor(k);
            const isFiltered = activeBankFilter === k;
            return `
              <button type="button" onclick="toggleBankFilterBadge('${esc(k)}')"
                style="background:${bankCol.bg}; border-color:${bankCol.border}; color:${bankCol.text};"
                class="bank-glass-pill px-3.5 py-2 rounded-xl text-xs font-extrabold border-2 cursor-pointer flex items-center gap-2 ${isFiltered ? 'ring-2 ring-white scale-105' : ''}">
                <span class="w-2.5 h-2.5 rounded-full inline-block" style="background:${bankCol.dot};"></span>
                <span>${esc(k)} (${info.count}): <b class="text-white">₹${info.bankAmt.toFixed(2)}</b></span>
              </button>
            `;
          }).join('');
          topBankGrid.innerHTML = topHtml;
        } else {
          topBankGrid.innerHTML = `<p class="text-xs text-slate-400 py-1">No paid bank transactions recorded today yet.</p>`;
        }
      }

      if (srcSec && srcList) {
        if (srcKeys.length) {
          srcSec.classList.remove('hidden');
          if (srcCnt) srcCnt.textContent = `${srcKeys.length} Bank / Source${srcKeys.length > 1 ? 's' : ''}`;
          const allPillActive = activeBankFilter === 'ALL';
          let badgesHtml = `
            <button type="button" onclick="onBankFilterChange('ALL')"
              class="px-3 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer transition-all ${allPillActive ? 'bg-white text-slate-950 border-white shadow-md scale-105' : 'bg-slate-800 text-slate-300 border-slate-600 hover:border-slate-400'}">
              ALL (${dCount})
            </button>
          `;
          badgesHtml += srcKeys.map(k => {
            const info = sourceTotals[k];
            const bankCol = getPaymentSourceColor(k);
            const isFiltered = activeBankFilter === k;
            return `
              <button type="button" onclick="toggleBankFilterBadge('${esc(k)}')"
                style="background:${bankCol.bg}; border-color:${bankCol.border}; color:${bankCol.text};"
                class="px-3 py-1.5 rounded-xl text-xs font-extrabold border-2 cursor-pointer transition-all flex items-center gap-1.5 ${isFiltered ? 'ring-2 ring-white scale-105 shadow-lg' : 'opacity-90 hover:opacity-100'}">
                <span class="w-2.5 h-2.5 rounded-full inline-block" style="background:${bankCol.dot};"></span>
                <span>${esc(k)} (${info.count}): <b class="text-white">₹${info.bankAmt.toFixed(2)}</b></span>
              </button>
            `;
          }).join('');
          srcList.innerHTML = badgesHtml;
        } else {
          srcSec.classList.add('hidden');
        }
      }

      $('emptyMsg').classList.toggle('hidden', list.length > 0);
      $('tbody').innerHTML = list.map((b, idx) => {
        const isPending = (b.status || 'Pending') === 'Pending';
        const rowStyle = isPending
          ? 'bg-red-500/15 text-red-200 hover:bg-red-500/25'
          : 'bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20';

        let srcTag = '';
        if (!isPending && b.paymentSource) {
          const bankCol = getPaymentSourceColor(b.paymentSource);
          srcTag = `
            <button type="button" onclick="toggleBankFilterBadge('${esc(String(b.paymentSource).toUpperCase())}')"
              title="Click to filter by ${esc(b.paymentSource)}"
              style="background:${bankCol.bg}; border-color:${bankCol.border}; color:${bankCol.text};"
              class="mt-1 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase border inline-flex items-center gap-1 max-w-[125px] truncate cursor-pointer hover:scale-105 transition-transform">
              <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${bankCol.dot};"></span>
              <span class="truncate">${esc(b.paymentSource)}</span>
            </button>
          `;
        }

        const statusBadge = isPending
          ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/30 text-red-300 border border-red-500/40">Pending</span>`
          : `<div class="flex flex-col items-center"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/30 text-emerald-300 border border-emerald-500/40">Paid</span>${srcTag}</div>`;

        const isA6Checked = selectedA6BillNos.has(b.billNo) ? 'checked' : '';
        return `<tr class="border-b transition-colors ${rowStyle}" style="border-color:var(--bd)">
          <td class="py-2.5 px-1.5 text-center"><input type="checkbox" ${isA6Checked} onchange="toggleA6BillSelect('${esc(b.billNo)}')" class="w-4 h-4 accent-sky-400 cursor-pointer" /></td>
          <td class="py-2.5 px-2 font-bold uppercase">${esc(String(b.customerName || '').toUpperCase())}<br><span class="font-normal text-[11px] opacity-80">${esc(b.phoneNumber)}</span></td>
          <td class="py-2.5 px-2 font-semibold uppercase">${esc(String(b.serviceType || '').toUpperCase())}</td>
          <td class="py-2.5 px-2 font-mono uppercase">${esc(String(b.consumerNumber || '').toUpperCase())}</td>
          <td class="py-2.5 px-2 text-right">₹${(+b.billAmount).toFixed(2)}</td>
          <td class="py-2.5 px-2 text-right text-emerald-400 font-semibold">₹${(+b.serviceCharge).toFixed(2)}</td>
          <td class="py-2.5 px-2 text-right font-extrabold">₹${(+b.totalAmount).toFixed(2)}</td>
          <td class="py-2.5 px-2 text-center">${statusBadge}</td>
          <td class="py-2.5 px-2 text-center space-x-1 whitespace-nowrap">
            ${isPending ? `<button type="button" data-act="paid" data-billno="${esc(b.billNo)}" class="px-2 py-1.5 rounded-lg bg-emerald-500 text-white font-bold cursor-pointer shadow hover:bg-emerald-600 transition-colors">Paid</button>` : ''}
            <button type="button" data-act="print" data-idx="${idx}" class="px-2 py-1.5 rounded-lg bg-sky-500/20 text-sky-300 font-bold border border-sky-500/40 cursor-pointer hover:bg-sky-500/30 transition-colors">Receipt</button>
            <button type="button" data-act="edit" data-billno="${esc(b.billNo)}" class="px-2 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40 cursor-pointer hover:bg-amber-500/30 transition-colors">Edit</button>
            <button type="button" data-act="wa" data-idx="${idx}" class="px-2 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/40 cursor-pointer hover:bg-emerald-500/30 transition-colors">WA</button>
            <button type="button" data-act="del" data-billno="${esc(b.billNo)}" class="px-2 py-1.5 rounded-lg bg-red-500/20 text-red-300 font-bold border border-red-500/40 cursor-pointer hover:bg-red-500/30 transition-colors">Del</button>
          </td>
        </tr>`;
      }).join('');

      $('pendingTotalBadge').textContent = `Pending Amount: ₹${pendingSum.toFixed(2)}`;
      $('noPendingMsg').classList.toggle('hidden', pendingItems.length > 0);
      $('pendingList').innerHTML = pendingItems.map(buildPendingCard).join('');
    }

    async function postSheet(payload) {
      if (!url.startsWith('https://')) return false;
      try {
        await fetch(url, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload)
        });
        return true;
      } catch (e) { return false; }
    }

    async function fetchSheetData(silent = false) {
      if (!url.startsWith('https://')) {
        if (!silent) toast('Enter Web App URL first', 'warn');
        return;
      }
      if (isSyncing) return;
      isSyncing = true;
      const syncBtn = $('syncBtn');
      const syncLbl = $('syncBtnLabel');
      if (syncBtn) syncBtn.classList.add('is-syncing');
      if ($('topGlobeWrap')) $('topGlobeWrap').classList.add('is-earth-spinning');
      if ($('topGlobeBtn')) $('topGlobeBtn').classList.remove('globe-sync-error');
      if (syncLbl && !silent) syncLbl.textContent = 'Syncing...';

      try {
        const res = await fetch(url), json = await res.json();
        if (json.status === 'success' && Array.isArray(json.bills)) {
          bills = json.bills.map(b => ({
            ...b,
            paidDate: b.paidDate || b['Paid Date'] || '',
            paymentSource: b.paymentSource || b['Payment Source'] || '',
            paymentCategory: b.paymentCategory || b['Payment Category'] || ''
          }));
          saveLocal();
          render();
          if (!silent) toast('Data synced from Google Sheet!');
        }
      } catch (e) {
        if (!silent) toast('Failed to read from Sheet', 'err');
        if ($('topGlobeBtn')) $('topGlobeBtn').classList.add('globe-sync-error');
        if ($('topGlobeWrap')) $('topGlobeWrap').classList.remove('is-earth-spinning');
      } finally {
        isSyncing = false;
        if (syncBtn) syncBtn.classList.remove('is-syncing');
        if ($('topGlobeWrap') && !url.startsWith('https://')) $('topGlobeWrap').classList.remove('is-earth-spinning');
        if (syncLbl) syncLbl.textContent = 'Sync Sheet';
      }
    }

    function sendWhatsApp(b) {
      openReceiptModal(b);
    }

    function populateReceiptDOM(item) {
      activeBill = item;
      applyBrandingToDOM();
      const badge = $('rStatusBadge');
      if (badge) {
        badge.textContent = 'PAID ✓';
        badge.className = 'text-[9px] font-black px-2 py-0.5 rounded bg-emerald-600 text-white uppercase tracking-wider';
      }

      $('rDetails').innerHTML = `
        <div class="flex justify-between py-0.5 border-b border-slate-200"><span class="text-slate-600">Date & Time:</span><b>${esc(item.date)}</b></div>
        <div class="flex justify-between py-0.5 border-b border-slate-200"><span class="text-slate-600">Receipt / Bill No:</span><b class="text-sky-800">${esc(item.billNo || '-')}</b></div>
        <div class="flex justify-between py-0.5 border-b border-slate-200"><span class="text-slate-600">Customer Name:</span><b>${esc(String(item.customerName || '').toUpperCase())}</b></div>
        <div class="flex justify-between py-0.5 border-b border-slate-200"><span class="text-slate-600">Mobile Number:</span><b>${esc(item.phoneNumber || '-')}</b></div>
        <div class="flex justify-between py-0.5 border-b border-slate-200"><span class="text-slate-600">Service Type:</span><b class="text-emerald-800">${esc(String(item.serviceType || '').toUpperCase())}</b></div>
        <div class="flex justify-between py-0.5 border-b border-slate-200"><span class="text-slate-600">Consumer ID:</span><b class="font-mono">${esc(String(item.consumerNumber || '').toUpperCase())}</b></div>
        <div class="border-t-2 border-dashed border-slate-400 my-1"></div>
        <div class="flex justify-between py-0.5"><span>Bill Amount:</span><b>₹${(+item.billAmount).toFixed(2)}</b></div>
        <div class="flex justify-between py-0.5"><span>Service Charge:</span><b>₹${(+item.serviceCharge).toFixed(2)}</b></div>
        <div style="background: linear-gradient(135deg, #22c55e, #10b981); color: #ffffff;" class="rounded-lg px-3 py-1.5 mt-1.5 flex justify-between items-center font-semibold text-xs whitespace-nowrap shadow-sm">
          <span style="color:#ffffff; letter-spacing:0.4px;">TOTAL PAID:</span>
          <span style="color:#ffffff;" class="text-sm font-bold">₹${(+item.totalAmount).toFixed(2)}</span>
        </div>
      `;
    }

    function updateA6SelectionCount() {
      const el = $('selA6Count');
      if (el) el.textContent = selectedA6BillNos.size;
      const waEl = $('selWaCount');
      if (waEl) waEl.textContent = selectedA6BillNos.size;
    }

    function toggleA6BillSelect(billNo) {
      if (selectedA6BillNos.has(billNo)) selectedA6BillNos.delete(billNo);
      else selectedA6BillNos.add(billNo);
      updateA6SelectionCount();
    }

    function toggleAllA6Selection(checked) {
      const visible = filteredBills();
      if (checked) visible.forEach(b => selectedA6BillNos.add(b.billNo));
      else selectedA6BillNos.clear();
      updateA6SelectionCount();
      render();
    }

    function buildSingleA6SlotCardHTML(item) {
      const secLogoHtml = (secondLogoUrl && secondLogoUrl.trim())
        ? `<img src="${esc(secondLogoUrl.trim())}" alt="Partner Logo" style="height:22px;max-width:65px;object-fit:contain;" />`
        : '';
      return `
        <div class="a6-slot-card">
          <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1.5px solid #0284c7;padding-bottom:1.2mm;">
            <div style="display:flex;align-items:center;gap:5px;">
              <img src="${esc(brandLogoUrl)}" alt="DiGi HuB" style="width:22px;height:22px;border-radius:999px;object-fit:cover;border:1px solid #0ea5e9;" onerror="this.style.display='none'" />
              <div>
                <div style="font-weight:900;font-size:9.5pt;line-height:1;"><span style="color:#0284c7">DiGi</span> <span style="color:#059669">HuB</span></div>
                <div style="font-size:6pt;font-weight:700;color:#475569;text-transform:uppercase;">Online Services</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              ${secLogoHtml}
              <span style="background:#059669;color:#fff;font-size:6.5pt;font-weight:900;padding:1.5px 5px;border-radius:3px;">PAID ✓</span>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:0.8mm;font-size:7.4pt;">
            <div style="display:flex;justify-content:space-between;border-bottom:0.5px dotted #cbd5e1;padding-bottom:0.5mm;">
              <span style="color:#475569;">Bill No / Date:</span>
              <b>${esc(item.billNo || '-')} • ${esc(item.date || '')}</b>
            </div>
            <div style="display:flex;justify-content:space-between;border-bottom:0.5px dotted #cbd5e1;padding-bottom:0.5mm;">
              <span style="color:#475569;">Customer Name:</span>
              <b>${esc(String(item.customerName || '').toUpperCase())}</b>
            </div>
            <div style="display:flex;justify-content:space-between;border-bottom:0.5px dotted #cbd5e1;padding-bottom:0.5mm;">
              <span style="color:#475569;">Service / Mobile:</span>
              <b>${esc(String(item.serviceType || '').toUpperCase())} • ${esc(item.phoneNumber || '-')}</b>
            </div>
            <div style="display:flex;justify-content:space-between;border-bottom:0.5px dotted #cbd5e1;padding-bottom:0.5mm;">
              <span style="color:#475569;">Consumer ID:</span>
              <b style="font-family:monospace;">${esc(String(item.consumerNumber || '').toUpperCase())}</b>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span style="color:#475569;">Bill: ₹${(+item.billAmount).toFixed(2)} | Charge: ₹${(+item.serviceCharge).toFixed(2)}</span>
              <span style="background:#22c55e;color:#ffffff;padding:1.5px 7px;border-radius:4px;font-weight:900;">TOTAL PAID: ₹${(+item.totalAmount).toFixed(2)}</span>
            </div>
          </div>

          <div style="border-top:0.8px solid #cbd5e1;padding-top:0.8mm;display:flex;justify-content:space-between;align-items:flex-end;font-size:6.2pt;color:#475569;">
            <span>🙏 Thank You for Choosing DiGi HuB!</span>
            <div style="display:flex;flex-direction:column;align-items:flex-end;">
              ${(signLogoUrl && signLogoUrl.trim()) ? `<img src="${esc(signLogoUrl.trim())}" alt="Sign" style="height:18px;max-width:65px;object-fit:contain;margin-bottom:1px;" />` : ''}
              <span style="font-weight:700;font-style:italic;color:#1e293b;">${esc(brandSignText || 'Auth. Sign - DiGi HuB')}</span>
            </div>
          </div>
        </div>
      `;
    }

    function printBillsListOnA6(billItems) {
      if (!billItems || !billItems.length) {
        toast('Select at least 1 bill to print!', 'warn');
        return;
      }
      const paperSel = $('paperSizeSelect') ? $('paperSizeSelect').value : (localStorage.getItem('dh_paper_size') || 'A6');
      const container = $('a6MultiPrintArea');
      let html = '';

      if (paperSel === 'A5' || paperSel === 'A4' || paperSel === 'A3') {
        const perSheet = paperSel === 'A5' ? 4 : (paperSel === 'A4' ? 8 : 16);
        const sheetCls = paperSel === 'A5' ? 'sheet-a5' : (paperSel === 'A4' ? 'sheet-a4' : 'sheet-a3');
        applyPaperSizeRule(paperSel, true);
        for (let i = 0; i < billItems.length; i += perSheet) {
          let slotsHtml = '';
          for (let s = 0; s < perSheet; s++) {
            const item = billItems[i + s];
            slotsHtml += `<div class="multi-grid-slot">${item ? buildSingleA6SlotCardHTML(item) : ''}</div>`;
          }
          html += `<div class="multi-grid-sheet ${sheetCls}">${slotsHtml}</div>`;
        }
        document.body.classList.add('batch-grid-mode');
      } else {
        /* A6: 2 Bills per sheet (74mm + 74mm) */
        applyPaperSizeRule('A6', true);
        document.body.classList.remove('batch-grid-mode');
        for (let i = 0; i < billItems.length; i += 2) {
          const first = billItems[i];
          const second = billItems[i + 1];
          const hasTwo = Boolean(second);
          html += `
            <div class="a6-print-sheet ${hasTwo ? 'has-two' : 'has-one'}">
              <div class="a6-half-slot">${buildSingleA6SlotCardHTML(first)}</div>
              <div class="a6-half-slot">${hasTwo ? buildSingleA6SlotCardHTML(second) : ''}</div>
            </div>
          `;
        }
      }

      const perCap = paperSel === 'A5' ? 4 : (paperSel === 'A4' ? 8 : (paperSel === 'A3' ? 16 : 2));
      const totalSheets = Math.ceil(billItems.length / perCap);
      toast(`📄 ${paperSel}: ${billItems.length} bill(s) → ${totalSheets} sheet(s) (${perCap}/sheet)`);
      container.innerHTML = html;
      document.body.classList.add('a6-batch-printing');
      requestAnimationFrame(() => {
        setTimeout(() => {
          window.print();
        }, 120);
      });
    }

    function printSelectedBillsA6() {
      const chosen = filteredBills().filter(b => selectedA6BillNos.has(b.billNo));
      if (!chosen.length) {
        toast('Tick the checkboxes of 1 or 2 bills to print on A6!', 'warn');
        return;
      }
      printBillsListOnA6(chosen);
    }

    window.addEventListener('afterprint', () => {
      document.body.classList.remove('a6-batch-printing', 'batch-grid-mode');
      const container = $('a6MultiPrintArea');
      if (container) container.innerHTML = '';
    });

    function openReceiptModal(item) {
      populateReceiptDOM(item);
      $('modal').classList.remove('hidden');
      $('modal').classList.add('flex');
    }


    function closeA6SheetPreview() {
      const m = $('a6SheetPreviewModal');
      if (m) { m.classList.add('hidden'); m.classList.remove('flex'); }
    }

    function getSelectedPaperSize() {
      return ($('paperSizeSelect') && $('paperSizeSelect').value) || localStorage.getItem('dh_paper_size') || 'A6';
    }

    function switchPaperFromPreview(val) {
      if ($('paperSizeSelect')) $('paperSizeSelect').value = val;
      changePaperSize(val);
      renderVisualSheetPreviewForPaper(val);
      const lbl = $('canonBigPrintBtnLabel');
      if (lbl) lbl.textContent = `CANON PRINT (${val})`;
    }

    function renderVisualSheetPreviewForPaper(paper) {
      const box = $('a6VisualSheetBox');
      const printArea = $('printArea');
      const titleEl = $('canonPreviewTitle');
      const specEl = $('canonPreviewSpecs');
      const quickSel = $('previewPaperQuickSel');
      if (quickSel && ['A6','A5','A4','A3'].includes(paper)) quickSel.value = paper;
      if (!box || !printArea) return;

      const clone = printArea.cloneNode(true);
      clone.removeAttribute('id');
      clone.className = 'preview-compact-bill flex flex-col justify-between';

      const m = getPrintMargins();
      const mTxt = `${m.top}/${m.right}/${m.bottom}/${m.left}mm`;

      if (paper === 'A5' || paper === 'A4' || paper === 'A3') {
        const cfg = paper === 'A5'
          ? { cols: 2, rows: 2, w: '210mm', h: '148mm', slot: '100×68.7mm' }
          : (paper === 'A4'
            ? { cols: 2, rows: 4, w: '210mm', h: '297mm', slot: '100×71.6mm' }
            : { cols: 4, rows: 4, w: '420mm', h: '297mm', slot: '102.5×71.6mm' });
        if (titleEl) titleEl.textContent = `🖨️ Canon • ${paper} (${cfg.w.replace('mm','')}×${cfg.h.replace('mm','')}mm)`;
        if (specEl) specEl.textContent = `Sheet: ${cfg.w}×${cfg.h} (${cfg.cols * cfg.rows} Slots) • Bill Slot: ${cfg.slot} • Margin: ${mTxt}`;
        const svgTag = $('canonSvgPaperTag');
        if (svgTag) svgTag.textContent = `${paper} ${cfg.w.replace('mm','')}×${cfg.h.replace('mm','')}`;
        box.style.width = cfg.w;
        box.style.minWidth = cfg.w;
        box.style.height = cfg.h;
        box.style.display = 'grid';
        box.style.gridTemplateColumns = `repeat(${cfg.cols}, 1fr)`;
        box.style.gridTemplateRows = `repeat(${cfg.rows}, 1fr)`;
        box.style.border = '1px solid #0f172a';
        box.innerHTML = '';
        const total = cfg.cols * cfg.rows;
        for (let i = 0; i < total; i++) {
          const cell = document.createElement('div');
          cell.style.cssText = 'border:1px solid #334155;padding:3mm;box-sizing:border-box;display:flex;align-items:center;justify-content:center;background:#ffffff;overflow:hidden;';
          if (i === 0) cell.appendChild(clone);
          else cell.innerHTML = `<span style="color:#cbd5e1;font-size:9px;font-weight:700;margin:auto;">SLOT ${i + 1}</span>`;
          box.appendChild(cell);
        }
      } else {
        if (titleEl) titleEl.textContent = '🖨️ Canon • A6 (148×105mm)';
        if (specEl) specEl.textContent = `Sheet: 148×105mm (2 Slots) • Bill Slot: 69×94.5mm • Margin: ${mTxt}`;
        const svgTag = $('canonSvgPaperTag');
        if (svgTag) svgTag.textContent = 'A6 148×105';
        box.style.width = '148mm';
        box.style.minWidth = '148mm';
        box.style.height = '105mm';
        box.style.display = 'flex';
        box.style.flexDirection = 'row';
        box.style.gridTemplateColumns = '';
        box.style.gridTemplateRows = '';
        box.style.border = '1px solid #0f172a';
        box.innerHTML = '';
        const left = document.createElement('div');
        left.style.cssText = 'width:74mm;height:105mm;border-right:1.5px solid #000000;border-bottom:1px solid #334155;box-sizing:border-box;padding:3.5mm;display:flex;flex-direction:column;justify-content:center;';
        left.appendChild(clone);
        const right = document.createElement('div');
        right.style.cssText = 'width:74mm;height:105mm;border-bottom:1px solid #334155;background:#ffffff;display:flex;align-items:center;justify-content:center;color:#cbd5e1;font-size:10px;font-weight:700;letter-spacing:1px;';
        right.textContent = '74mm BLANK HALF';
        box.appendChild(left);
        box.appendChild(right);
      }
      requestAnimationFrame(fitA6VisualPreviewToScreen);
    }

    function triggerActualPrintFromPreview() {
      const paper = getSelectedPaperSize();
      closeA6SheetPreview();
      if ((paper === 'A5' || paper === 'A4' || paper === 'A3') && activeBill) {
        printBillsListOnA6([activeBill]);
        return;
      }
      document.body.classList.remove('a6-batch-printing', 'batch-grid-mode');
      applyPaperSizeRule(paper);
      requestAnimationFrame(() => {
        setTimeout(() => {
          try { window.print(); } catch (e) { toast('Open in browser to print!', 'warn'); }
        }, 90);
      });
    }

    function fitA6VisualPreviewToScreen() {
      const wrap = $('a6VisualScaleWrap');
      const sizer = $('a6VisualInnerSizer');
      const box = $('a6VisualSheetBox');
      if (!wrap || !box || !sizer) return;
      box.style.transform = 'none';
      const availW = Math.max(260, wrap.clientWidth - 12);
      const naturalW = box.offsetWidth || 560;
      const naturalH = box.offsetHeight || 397;
      const scale = Math.min(1.15, availW / naturalW);
      box.style.transform = `scale(${scale})`;
      sizer.style.width = `${Math.ceil(naturalW * scale)}px`;
      sizer.style.height = `${Math.ceil(naturalH * scale)}px`;
      wrap.style.height = `${Math.ceil(naturalH * scale) + 16}px`;
    }
    window.addEventListener('resize', () => {
      const pm = $('a6SheetPreviewModal');
      if (pm && !pm.classList.contains('hidden')) fitA6VisualPreviewToScreen();
    });

    function openPrinterPreviewFromModal() {
      syncMarginInputsToUI();
      const paper = getSelectedPaperSize();
      renderVisualSheetPreviewForPaper(paper);
      const lbl = $('canonBigPrintBtnLabel');
      if (lbl) lbl.textContent = `CANON PRINT (${paper})`;
      const pm = $('a6SheetPreviewModal');
      if (pm) { pm.classList.remove('hidden'); pm.classList.add('flex'); requestAnimationFrame(fitA6VisualPreviewToScreen); }
    }

    function closeReceiptModal() {
      $('modal').classList.add('hidden');
      $('modal').classList.remove('flex');
    }

    let lastRenderedDay = new Date().getDate();
    updateClock();
    setInterval(() => {
      updateClock();
      const nowDay = new Date().getDate();
      if (nowDay !== lastRenderedDay) {
        lastRenderedDay = nowDay;
        selectedA6BillNos.clear();
        updateA6SelectionCount();
        render();
      }
    }, 1000);

    setInterval(() => {
      if (url.startsWith('https://')) {
        fetchSheetData(true);
      }
    }, 30000);

    function applyPaperSizeRule(size, isBatchGrid = false) {
      let styleEl = document.getElementById('dynamicPageStyle');
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'dynamicPageStyle';
        document.head.appendChild(styleEl);
      }
      const m = getPrintMargins();
      const mStr = `${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm`;
      if (size === 'A6' || !size) {
        document.body.classList.remove('paper-a4');
        styleEl.textContent = `@media print { @page { size: 148mm 105mm; margin: ${mStr} !important; } }`;
      } else {
        document.body.classList.add('paper-a4');
        const rules = {
          A5: `@media print { @page { size: A5 landscape; margin: ${mStr} !important; } }`,
          A4: `@media print { @page { size: A4 portrait; margin: ${mStr} !important; } }`,
          A3: `@media print { @page { size: A3 landscape; margin: ${mStr} !important; } }`,
          T80: `@media print { @page { size: 80mm auto; margin: ${mStr} !important; } body.paper-a4 #printArea { width: 74mm !important; max-width: 74mm !important; } }`,
          T58: `@media print { @page { size: 58mm auto; margin: ${mStr} !important; } body.paper-a4 #printArea { width: 54mm !important; max-width: 54mm !important; font-size: 6.5pt !important; } }`,
          LETTER: `@media print { @page { size: letter portrait; margin: ${mStr} !important; } }`
        };
        styleEl.textContent = rules[size] || rules.A4;
      }
    }

    function changePaperSize(val) {
      const allowed = ['A6', 'A5', 'A4', 'A3', 'T80', 'T58', 'LETTER'];
      const size = allowed.includes(val) ? val : 'A6';
      try { localStorage.setItem('dh_paper_size', size); } catch (e) {}
      applyPaperSizeRule(size);
      const labels = {
        A6: 'A6 (1 Bill Default / 2-Up Auto)',
        A5: 'A5 (4 Bills / Sheet)',
        A4: 'A4 (8 Bills / Sheet)',
        A3: 'A3 (16 Bills / Sheet)',
        T80: '80mm Thermal Roll',
        T58: '58mm Thermal Roll',
        LETTER: 'US Letter'
      };
      toast(`Paper size set to ${labels[size] || size}`);
    }

    /* Real 3D WebGL Earth Globe (Google Earth Style) */
    let earth3DRotateActive = false;
    function init3DEarthGlobe() {
      const canvas = $('earth3DCanvas');
      if (!canvas) return;

      // Build high-detail equirectangular Earth texture locally (zero CORS issues)
      const texCanvas = document.createElement('canvas');
      texCanvas.width = 512;
      texCanvas.height = 256;
      const ctx = texCanvas.getContext('2d');

      // Deep ocean gradient
      const oceanGrad = ctx.createLinearGradient(0, 0, 0, 256);
      oceanGrad.addColorStop(0, '#0c4a6e');
      oceanGrad.addColorStop(0.25, '#0284c7');
      oceanGrad.addColorStop(0.5, '#0369a1');
      oceanGrad.addColorStop(0.75, '#0284c7');
      oceanGrad.addColorStop(1, '#0c4a6e');
      ctx.fillStyle = oceanGrad;
      ctx.fillRect(0, 0, 512, 256);

      // Polar ice caps
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(0, 0, 512, 14);
      ctx.fillRect(0, 240, 512, 16);

      function drawPoly(pts, fill) {
        ctx.beginPath();
        pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]));
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      }

      // North America
      drawPoly([[48,38],[108,28],[145,48],[132,78],[112,96],[98,118],[82,110],[64,86],[44,62]], '#22c55e');
      drawPoly([[78,52],[118,48],[125,74],[92,82]], '#4ade80');
      // Greenland
      drawPoly([[160,18],[195,16],[198,38],[172,44]], '#cbd5e1');
      // South America
      drawPoly([[116,124],[148,132],[168,158],[152,196],[136,226],[124,218],[118,175],[108,144]], '#16a34a');
      drawPoly([[124,138],[150,148],[146,178],[126,166]], '#4ade80');
      // Europe
      drawPoly([[238,42],[288,34],[306,56],[286,74],[248,78],[234,62]], '#22c55e');
      // Africa & Arabian Peninsula
      drawPoly([[234,84],[284,82],[312,106],[308,142],[288,184],[268,198],[254,174],[248,138],[226,114]], '#eab308');
      drawPoly([[244,116],[288,122],[286,166],[262,172],[250,142]], '#22c55e');
      drawPoly([[304,88],[334,92],[342,114],[318,122]], '#facc15');
      // Asia & India
      drawPoly([[292,38],[395,30],[452,48],[448,88],[416,118],[376,126],[352,142],[338,114],[302,88]], '#22c55e');
      drawPoly([[332,54],[410,56],[416,96],[344,98]], '#ca8a04');
      drawPoly([[344,104],[368,108],[358,144],[342,126]], '#16a34a');
      // Australia
      drawPoly([[406,158],[452,154],[464,186],[436,204],[404,192]], '#d97706');

      // Wispy atmospheric cloud swirls
      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      [[70,70,42,8],[160,110,55,9],[260,60,48,8],[330,130,60,10],[420,85,45,8],[210,175,58,9]].forEach(([x,y,rx,ry]) => {
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0.2, 0, Math.PI * 2);
        ctx.fill();
      });

      if (typeof THREE !== 'undefined') {
        try {
          const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
          renderer.setSize(128, 128, false);
          const scene = new THREE.Scene();
          const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
          camera.position.z = 3.15;

          const texture = new THREE.CanvasTexture(texCanvas);
          const geometry = new THREE.SphereGeometry(1, 48, 48);
          const material = new THREE.MeshPhongMaterial({
            map: texture,
            specular: new THREE.Color('#38bdf8'),
            shininess: 14
          });

          const loader = new THREE.TextureLoader();
          loader.setCrossOrigin('anonymous');
          loader.load('https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-day.jpg', function(realEarthTex) {
            material.map = realEarthTex;
            material.needsUpdate = true;
          });
          loader.load('https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-topology.png', function(bumpTex) {
            material.bumpMap = bumpTex;
            material.bumpScale = 0.075;
            material.needsUpdate = true;
          });
          const earth = new THREE.Mesh(geometry, material);
          earth.rotation.z = 0.28; // Earth axial tilt
          earth.rotation.y = 4.2;  // Start facing Europe / Africa / India
          scene.add(earth);
          const atmosGeo = new THREE.SphereGeometry(1.06, 48, 48);
          const atmosMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.22,
            side: THREE.BackSide
          });
          scene.add(new THREE.Mesh(atmosGeo, atmosMat));

          const ambient = new THREE.AmbientLight('#bae6fd', 0.45);
          scene.add(ambient);
          const sun = new THREE.DirectionalLight('#ffffff', 1.5);
          sun.position.set(3, 2, 4);
          scene.add(sun);

          function animate() {
            requestAnimationFrame(animate);
            const wrap = $('topGlobeWrap');
            if (wrap && wrap.classList.contains('is-earth-spinning')) {
              earth.rotation.y += 0.025;
            }
            renderer.render(scene, camera);
          }
          animate();
          return;
        } catch (err) {
          console.log('WebGL fallback:', err);
        }
      }

      // 2D fallback if WebGL is unavailable
      const fctx = canvas.getContext('2d');
      fctx.drawImage(texCanvas, 150, 0, 220, 256, 0, 0, 100, 100);
    }

    function initApp() {
      updateClock();
      load();
      initLogoLongPress();
      init3DEarthGlobe();
      applyBrandingToDOM();
      setActiveService(serviceList[0] ? serviceList[0].name : 'KSEB', false);
      syncBadge();
      calc();
      render();
      if (url.startsWith('https://')) fetchSheetData(true);
      if (!isRunningStandalone()) { setTimeout(() => { if (deferredInstallPrompt) showAutoInstallPromptBanner(); }, 600); }

      $('passVerifyInp').addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); verifyPasswordAndRun(); }
      });

      ['cName', 'conNum', 'srvEditNameInp', 'search', 'oldBillSearch', 'newPayCatInp', 'newPaySrcItemInp'].forEach(id => {
        const el = $(id);
        if (el) {
          el.addEventListener('input', function() {
            const start = this.selectionStart, end = this.selectionEnd;
            this.value = this.value.toUpperCase();
            if (typeof start === 'number') this.setSelectionRange(start, end);
            if (id === 'cName') {
              nameManual = this.value.trim().length > 0;
              $('autoFillBadge').classList.add('hidden');
            }
          });
        }
      });

      $('openOldBillBtn').onclick = () => {
        $('oldBillSearch').value = $('conNum').value || $('pNum').value || '';
        renderOldBillsModal();
        $('oldBillModal').classList.remove('hidden');
        $('oldBillModal').classList.add('flex');
        $('oldBillSearch').focus();
      };
      $('closeOldBillBtn').onclick = () => {
        $('oldBillModal').classList.add('hidden');
        $('oldBillModal').classList.remove('flex');
      };
      $('oldBillSearch').oninput = renderOldBillsModal;

      $('pNum').addEventListener('input', () => {
        autoFillCustomerDetails();
        lookupSavedConsumersByPhone(false);
      });
      $('conNum').addEventListener('input', autoFillCustomerDetails);

      $('bAmt').oninput = onBillAmountChange;
      $('sChg').oninput = () => { manualCharge = true; calc(); };
      $('search').oninput = render;

      $('billForm').onsubmit = async e => {
        e.preventDefault();
        if (editingBillNo) {
          const idx = bills.findIndex(b => b.billNo === editingBillNo);
          if (idx > -1) {
            const updated = {
              ...bills[idx],
              customerName: $('cName').value.trim().toUpperCase(),
              serviceType: $('sType').value.toUpperCase(),
              phoneNumber: $('pNum').value.trim(),
              consumerNumber: $('conNum').value.trim().toUpperCase(),
              billAmount: +$('bAmt').value || 0,
              serviceCharge: +$('sChg').value || 0,
              totalAmount: (+$('bAmt').value || 0) + (+$('sChg').value || 0)
            };
            bills[idx] = updated;
            saveLocal();
            render();
            resetFormMode();
            openReceiptModal(updated);
            toast(`Bill ${updated.billNo} updated!`);
            if (url.startsWith('https://')) await postSheet({ action: 'update', ...updated });
          }
          return;
        }

        const entries = collectAllFormBills();
        if (!entries.length) return;

        for (let i = entries.length - 1; i >= 0; i--) {
          bills.unshift(entries[i]);
        }
        saveLocal();
        render();

        const useQueue = $('popupQueueToggle') && $('popupQueueToggle').checked && entries.length > 1;
        resetFormMode();

        if (useQueue) {
          startShareQueue(entries);
        } else {
          openReceiptModal(entries[0]);
        }

        let allSynced = true;
        for (const entry of entries) {
          const ok = await postSheet(entry);
          if (!ok) allSynced = false;
        }

        if (allSynced && url.startsWith('https://')) {
          toast(`${entries.length > 1 ? entries.length + ' Bills' : 'Bill'} Saved (Pending in DB) & Synced with Sheet!`);
          await fetchSheetData(true);
        } else {
          toast(`${entries.length > 1 ? entries.length + ' Bills' : 'Bill'} Saved Locally (Pending in DB)!`, 'warn');
        }
      };

      $('tbody').onclick = e => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        const act = btn.dataset.act;
        if (act === 'paid') { openPaidSourceModal(btn.dataset.billno); return; }
        if (act === 'edit') { startEditBill(btn.dataset.billno); return; }
        if (act === 'del') { confirmDeleteBill(btn.dataset.billno); return; }
        const item = filteredBills()[+btn.dataset.idx];
        if (!item) return;

        if (act === 'print') openReceiptModal(item);
        else if (act === 'wa') sendWhatsApp(item);
      };

      $('csvBtn').onclick = () => {
        if (!bills.length) return toast('No bills to export', 'warn');
        const rows = ['Date,Bill No,Customer,Service,Phone,Consumer No,Bill,Charge,Total,Status,Payment Category,Payment Source', ...bills.map(b => [b.date, b.billNo || '', String(b.customerName || '').toUpperCase(), String(b.serviceType || '').toUpperCase(), b.phoneNumber, String(b.consumerNumber || '').toUpperCase(), b.billAmount, b.serviceCharge, b.totalAmount, b.status || 'Pending', b.paymentCategory || '', b.paymentSource || ''].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))];
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
        a.download = 'digihub-bills-v12.csv';
        a.click();
      };
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initApp);
    } else {
      initApp();
    }
    renderAppVersionUI();
    updateMasterLockUI();
    startAutoBackupTimer();