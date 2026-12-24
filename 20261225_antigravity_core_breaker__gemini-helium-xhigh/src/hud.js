(function (global) {
  'use strict';
  const CB = (global.CB = global.CB || {});

  function padAp(val, width = 5) {
    return String(Math.max(0, Math.round(val))).padStart(width, '0');
  }

  class HUDController {
    constructor(callbacks) {
      this.cb = callbacks;
      this.el = {
        titleScreen: document.getElementById('title-screen'),
        mechList: document.getElementById('mech-list'),
        stageList: document.getElementById('stage-list'),
        cpuList: document.getElementById('cpu-list'),
        mechTitle: document.getElementById('mech-title'),
        mechRole: document.getElementById('mech-role'),
        mechLoadout: document.getElementById('mech-loadout'),
        statAp: document.getElementById('stat-ap'),
        statSpd: document.getElementById('stat-spd'),
        statRng: document.getElementById('stat-rng'),
        statMel: document.getElementById('stat-mel'),
        sortieBtn: document.getElementById('sortie-btn'),

        hud: document.getElementById('battle-hud'),
        pApNum: document.getElementById('p-ap-num'),
        pApBar: document.getElementById('p-ap-bar'),
        pName: document.getElementById('p-name'),
        pCard: document.getElementById('p-card'),
        eApNum: document.getElementById('e-ap-num'),
        eApBar: document.getElementById('e-ap-bar'),
        eName: document.getElementById('e-name'),
        eCard: document.getElementById('e-card'),
        eLvlBadge: document.getElementById('e-lvl-badge'),
        timerNum: document.getElementById('timer-num'),

        reticle: document.getElementById('fcs-reticle'),
        retDist: document.getElementById('ret-dist'),
        retWarn: document.getElementById('ret-warn'),
        enArc: document.getElementById('en-arc-fill'),
        enNum: document.getElementById('en-num'),
        swipeHint: document.getElementById('swipe-hint'),
        announce: document.getElementById('announce-banner'),
        damageLayer: document.getElementById('damage-layer'),
        hitVignette: document.getElementById('hit-vignette'),
        whiteFlash: document.getElementById('white-flash'),

        btnMelee: document.getElementById('btn-melee'),
        btnMeleeName: document.getElementById('btn-melee-name'),
        btnMeleeSub: document.getElementById('btn-melee-sub'),
        meleeRing: document.getElementById('melee-ring'),

        btnRanged: document.getElementById('btn-ranged'),
        btnRangedName: document.getElementById('btn-ranged-name'),
        btnRangedSub: document.getElementById('btn-ranged-sub'),
        rangedRing: document.getElementById('ranged-ring'),

        pauseBtn: document.getElementById('pause-btn'),
        muteBtn: document.getElementById('mute-btn'),
        pauseOverlay: document.getElementById('pause-overlay'),
        resumeBtn: document.getElementById('resume-btn'),
        pauseHangarBtn: document.getElementById('pause-hangar-btn'),

        resultOverlay: document.getElementById('result-overlay'),
        resultBanner: document.getElementById('result-banner'),
        resultSub: document.getElementById('result-sub'),
        resTime: document.getElementById('res-time'),
        resPlayerAp: document.getElementById('res-p-ap'),
        resDodges: document.getElementById('res-dodges'),
        rematchBtn: document.getElementById('rematch-btn'),
        hangarBtn: document.getElementById('hangar-btn'),
      };

      this.dispPlayerAp = 12000;
      this.dispEnemyAp = 12000;
      this.pFlashTimer = 0;
      this.eFlashTimer = 0;
      this.popups = [];
      this.ringCirc = 2 * Math.PI * 42;
      this.enCirc = Math.PI * 92; // semi-arc around lower reticle
      if (this.el.meleeRing) {
        this.el.meleeRing.style.strokeDasharray = String(this.ringCirc);
      }
      if (this.el.rangedRing) {
        this.el.rangedRing.style.strokeDasharray = String(this.ringCirc);
      }

      this._buildSelectors();
      this._bindButtons();
      this.syncMuteIcon();
    }

    _buildSelectors() {
      this.el.mechList.innerHTML = '';
      for (const m of CB.MECHS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip-btn';
        b.dataset.id = m.id;
        b.innerHTML = `<span class="chip-swatch" style="background:${m.colors.accent}"></span><span class="chip-label">${m.shortName}</span>`;
        b.addEventListener('click', () => this.cb.onSelectMech(m.id));
        this.el.mechList.appendChild(b);
      }

      this.el.stageList.innerHTML = '';
      for (const s of CB.STAGES) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip-btn';
        b.dataset.id = s.id;
        b.innerHTML = `<span class="chip-label">${s.shortName}</span>`;
        b.addEventListener('click', () => this.cb.onSelectStage(s.id));
        this.el.stageList.appendChild(b);
      }

      this.el.cpuList.innerHTML = '';
      for (const c of CB.CPU_LEVELS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip-btn chip-cpu';
        b.dataset.lvl = String(c.id);
        b.innerHTML = `<span class="chip-label">${c.label} ${c.nameJa}</span>`;
        b.addEventListener('click', () => this.cb.onSelectCpu(c.id));
        this.el.cpuList.appendChild(b);
      }
    }

    _bindButtons() {
      this.el.sortieBtn.addEventListener('click', () => this.cb.onSortie());
      this.el.pauseBtn.addEventListener('click', () => this.cb.onTogglePause());
      this.el.muteBtn.addEventListener('click', () => {
        CB.audio.toggleMute();
        this.syncMuteIcon();
      });
      this.el.resumeBtn.addEventListener('click', () => this.cb.onTogglePause());
      this.el.pauseHangarBtn.addEventListener('click', () => this.cb.onReturnHangar());
      this.el.rematchBtn.addEventListener('click', () => this.cb.onRematch());
      this.el.hangarBtn.addEventListener('click', () => this.cb.onReturnHangar());

      // Weapon buttons support multi-touch pointer capture cleanly
      const attachWeapon = (btn, onDown, onUp) => {
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          btn.classList.add('is-pressed');
          onDown(e.pointerId);
        });
        const release = (e) => {
          btn.classList.remove('is-pressed');
          if (onUp) onUp(e.pointerId);
        };
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointercancel', release);
        btn.addEventListener('pointerleave', release);
      };

      attachWeapon(this.el.btnMelee, this.cb.onMeleeDown, null);
      attachWeapon(this.el.btnRanged, this.cb.onRangedDown, this.cb.onRangedUp);
    }

    syncMuteIcon() {
      this.el.muteBtn.dataset.muted = CB.audio.muted ? '1' : '0';
      this.el.muteBtn.setAttribute('aria-label', CB.audio.muted ? 'サウンドオン' : 'ミュート');
      this.el.muteBtn.innerHTML = CB.audio.muted
        ? '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>'
        : '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9 9 0 0 1 0 14"/></svg>';
    }

    updateHangarSelection(mechId, stageId, cpuLvl) {
      const m = CB.getMech(mechId);
      for (const btn of this.el.mechList.children) {
        btn.classList.toggle('is-active', btn.dataset.id === mechId);
      }
      for (const btn of this.el.stageList.children) {
        btn.classList.toggle('is-active', btn.dataset.id === stageId);
      }
      for (const btn of this.el.cpuList.children) {
        btn.classList.toggle('is-active', Number(btn.dataset.lvl) === cpuLvl);
      }

      this.el.mechTitle.textContent = m.name;
      this.el.mechRole.textContent = m.roleJa;
      this.el.mechLoadout.textContent = `${m.melee.labelJa} / ${m.ranged.labelJa}`;
      this.el.statAp.style.width = m.stats.ap + '%';
      this.el.statSpd.style.width = m.stats.spd + '%';
      this.el.statRng.style.width = m.stats.rng + '%';
      this.el.statMel.style.width = m.stats.mel + '%';
    }

    showScreen(mode) {
      // mode: 'title' | 'battle' | 'pause' | 'result'
      this.el.titleScreen.classList.toggle('is-hidden', mode !== 'title');
      this.el.hud.classList.toggle('is-hidden', mode === 'title');
      this.el.pauseOverlay.classList.toggle('is-hidden', mode !== 'pause');
      this.el.resultOverlay.classList.toggle('is-hidden', mode !== 'result');
      if (mode === 'title') {
        this.clearPopups();
        this.el.hitVignette.style.opacity = '0';
        this.el.whiteFlash.style.opacity = '0';
      }
    }

    setupBattle(playerSpec, enemySpec, cpuLvl) {
      this.dispPlayerAp = playerSpec.maxHp;
      this.dispEnemyAp = enemySpec.maxHp;
      this.el.pName.textContent = playerSpec.shortName;
      this.el.eName.textContent = enemySpec.shortName;
      this.el.eLvlBadge.textContent = CB.getCpuLevel(cpuLvl).label;
      this.el.btnMeleeName.textContent = playerSpec.melee.labelJa;
      this.el.btnRangedName.textContent = playerSpec.ranged.labelJa;
      this.el.pApNum.textContent = padAp(playerSpec.maxHp);
      this.el.eApNum.textContent = padAp(enemySpec.maxHp);
      this.el.pApBar.style.width = '100%';
      this.el.eApBar.style.width = '100%';
      this.el.swipeHint.classList.remove('is-faded');
      this.clearPopups();
    }

    hideSwipeHint() {
      this.el.swipeHint.classList.add('is-faded');
    }

    announce(text, subText = '', duration = 1.25, tone = 'cyan') {
      const b = this.el.announce;
      b.dataset.tone = tone;
      b.innerHTML = `<div class="ann-main">${text}</div>${subText ? `<div class="ann-sub">${subText}</div>` : ''}`;
      b.classList.add('is-visible');
      clearTimeout(this._annTimer);
      this._annTimer = setTimeout(() => b.classList.remove('is-visible'), duration * 1000);
    }

    flashDamage(isPlayer, intensity = 0.7) {
      if (isPlayer) {
        this.pFlashTimer = 0.32;
        this.el.hitVignette.style.opacity = String(Math.min(0.85, intensity));
      } else {
        this.eFlashTimer = 0.25;
      }
    }

    triggerWhiteFlash(opacity = 0.9) {
      this.el.whiteFlash.style.opacity = String(opacity);
    }

    spawnDamagePopup(screenX, screenY, amount, isCritical = false, isPlayerHurt = false) {
      const div = document.createElement('div');
      div.className = 'dmg-pop' + (isCritical ? ' is-crit' : '') + (isPlayerHurt ? ' is-self' : '');
      div.textContent = String(Math.round(amount));
      const ox = (Math.random() - 0.5) * 38;
      div.style.left = `${screenX + ox}px`;
      div.style.top = `${screenY - 12}px`;
      this.el.damageLayer.appendChild(div);
      this.popups.push({ el: div, life: 0.75, maxLife: 0.75, y: screenY - 12, x: screenX + ox });
    }

    clearPopups() {
      for (const p of this.popups) p.el.remove();
      this.popups.length = 0;
    }

    updateBattle(dt, state) {
      const { player, enemy, timeLeft, dist, retX, retY, retVisible, enemyThreat, playerHitVig } = state;

      // Smooth digital counter roll for crisp AC damage readability; snap instantly to 00000 on KO!
      if (player.hp <= 0) this.dispPlayerAp = 0;
      else this.dispPlayerAp += (player.hp - this.dispPlayerAp) * Math.min(1, dt * 14);
      if (enemy.hp <= 0) this.dispEnemyAp = 0;
      else this.dispEnemyAp += (enemy.hp - this.dispEnemyAp) * Math.min(1, dt * 14);
      if (Math.abs(this.dispPlayerAp - player.hp) < 3) this.dispPlayerAp = player.hp;
      if (Math.abs(this.dispEnemyAp - enemy.hp) < 3) this.dispEnemyAp = enemy.hp;

      const pPct = Math.max(0, Math.min(100, (player.hp / player.spec.maxHp) * 100));
      const ePct = Math.max(0, Math.min(100, (enemy.hp / enemy.spec.maxHp) * 100));
      this.el.pApNum.textContent = padAp(this.dispPlayerAp);
      this.el.eApNum.textContent = padAp(this.dispEnemyAp);
      this.el.pApBar.style.width = `${pPct}%`;
      this.el.eApBar.style.width = `${ePct}%`;
      this.el.pCard.classList.toggle('is-danger', pPct <= 25 && player.hp > 0);
      this.el.eCard.classList.toggle('is-danger', ePct <= 25 && enemy.hp > 0);
      this.el.pCard.classList.toggle('is-hit', this.pFlashTimer > 0);
      this.el.eCard.classList.toggle('is-hit', this.eFlashTimer > 0);

      if (this.pFlashTimer > 0) this.pFlashTimer = Math.max(0, this.pFlashTimer - dt);
      if (this.eFlashTimer > 0) this.eFlashTimer = Math.max(0, this.eFlashTimer - dt);

      // Fade screen flash & damage vignette
      const wf = parseFloat(this.el.whiteFlash.style.opacity || '0');
      if (wf > 0) this.el.whiteFlash.style.opacity = String(Math.max(0, wf - dt * 1.9));
      const hv = parseFloat(this.el.hitVignette.style.opacity || '0');
      const targetHv = Math.max(0, Math.max(hv - dt * 2.2, playerHitVig || 0));
      this.el.hitVignette.style.opacity = String(targetHv);

      // Timer
      const sec = Math.max(0, Math.ceil(timeLeft));
      const mm = Math.floor(sec / 60);
      const ss = sec % 60;
      this.el.timerNum.textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;

      // Projected FCS Lock-On Reticle
      if (retVisible && enemy.alive) {
        this.el.reticle.classList.remove('is-hidden');
        this.el.reticle.style.transform = `translate3d(${retX.toFixed(1)}px, ${retY.toFixed(1)}px, 0)`;
        this.el.retDist.textContent = `${Math.round(dist)}m`;
        this.el.reticle.classList.toggle('is-in-melee', dist <= player.spec.melee.range);
        this.el.retWarn.classList.toggle('is-active', !!enemyThreat);
      } else {
        this.el.reticle.classList.add('is-hidden');
      }

      // EN meter near bottom-center
      const enFrac = Math.max(0, Math.min(1, player.en / player.spec.maxEn));
      this.el.enArc.style.width = `${enFrac * 100}%`;
      this.el.enArc.parentElement.classList.toggle('is-low', enFrac < 0.24);
      this.el.enNum.textContent = String(Math.round(enFrac * 100)).padStart(3, '0');

      // Weapon Button 1: Melee
      const mReady = player.meleeCooldown <= 0 && player.en >= player.spec.melee.enCost && player.meleePhase === 'idle';
      const mFrac = player.meleeCooldown > 0 ? 1 - Math.min(1, player.meleeCooldown / player.spec.melee.cooldown) : 1;
      this.el.meleeRing.style.strokeDashoffset = String(this.ringCirc * (1 - mFrac));
      this.el.btnMelee.classList.toggle('is-ready', mReady);
      this.el.btnMelee.classList.toggle('is-lock-range', mReady && dist <= player.spec.melee.range);
      this.el.btnMeleeSub.textContent =
        player.meleeCooldown > 0 ? `${player.meleeCooldown.toFixed(1)}s` : dist <= player.spec.melee.range ? 'IN RANGE' : 'READY';

      // Weapon Button 2: Ranged
      let rFrac = 1;
      let rSub = `${player.ammo}/${player.spec.ranged.ammo}`;
      if (player.reloadTimer > 0) {
        rFrac = 1 - Math.min(1, player.reloadTimer / player.spec.ranged.reloadTime);
        rSub = `RLD ${player.reloadTimer.toFixed(1)}s`;
      } else {
        rFrac = player.ammo / player.spec.ranged.ammo;
      }
      this.el.rangedRing.style.strokeDashoffset = String(this.ringCirc * (1 - rFrac));
      this.el.btnRanged.classList.toggle('is-ready', player.reloadTimer <= 0 && player.ammo > 0);
      this.el.btnRanged.classList.toggle('is-reloading', player.reloadTimer > 0);
      this.el.btnRangedSub.textContent = rSub;

      // Update floating damage popups
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const p = this.popups[i];
        p.life -= dt;
        if (p.life <= 0) {
          p.el.remove();
          this.popups.splice(i, 1);
          continue;
        }
        const k = 1 - p.life / p.maxLife;
        p.el.style.top = `${p.y - k * 42}px`;
        p.el.style.opacity = String(k < 0.7 ? 1 : (1 - k) / 0.3);
      }
    }

    showResult(outcome, stats) {
      // outcome: 'win' | 'lose' | 'draw'
      const ov = this.el.resultOverlay;
      ov.dataset.outcome = outcome;
      if (outcome === 'win') {
        this.el.resultBanner.textContent = 'TARGET DESTROYED';
        this.el.resultSub.textContent = '敵機大破・作戦成功';
      } else if (outcome === 'lose') {
        this.el.resultBanner.textContent = 'CORE CRITICAL';
        this.el.resultSub.textContent = '自機大破・作戦失敗';
      } else {
        this.el.resultBanner.textContent = 'TIME UP / DRAW';
        this.el.resultSub.textContent = '戦闘終了';
      }
      this.el.resTime.textContent = stats.elapsedStr;
      this.el.resPlayerAp.textContent = padAp(stats.playerHp);
      this.el.resDodges.textContent = String(stats.dodges);
      this.showScreen('result');
    }
  }

  CB.HUDController = HUDController;
})(window);
