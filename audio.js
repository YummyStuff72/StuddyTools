// =======================================================================
    // 3. TOAST & SOUND ENGINE
    // =======================================================================
    let toastTimeout = null;
    function showToast(message, type = 'info') {
      const wrap = document.getElementById('toastContainer');
      const msgEl = document.getElementById('toastMessage');
      const dotEl = document.getElementById('toastDot');
      if (!wrap || !msgEl || !dotEl) return;

      msgEl.textContent = message;
      dotEl.className = 'w-2.5 h-2.5 rounded-full shrink-0 ' + (
        type === 'success' ? 'bg-emerald-400' :
        type === 'warn' ? 'bg-amber-400' :
        type === 'error' ? 'bg-rose-500' : 'bg-sky-400'
      );

      wrap.classList.remove('opacity-0', '-translate-y-2');
      wrap.classList.add('opacity-100', 'translate-y-0');

      if (toastTimeout) clearTimeout(toastTimeout);
      toastTimeout = setTimeout(() => {
        wrap.classList.remove('opacity-100', 'translate-y-0');
        wrap.classList.add('opacity-0', '-translate-y-2');
      }, 3000);
    }

    function setAuthFeedback(message, kind = 'info') {
      const box = document.getElementById('authFeedbackBox');
      if (!box) return;
      if (!message) {
        box.textContent = '';
        box.className = 'hidden rounded-xl px-3 py-2 text-xs font-mono-code';
        return;
      }
      box.textContent = message;
      box.className = 'rounded-xl px-3 py-2 text-xs font-mono-code border ' + (
        kind === 'error'
          ? 'bg-rose-950/70 border-rose-500/50 text-rose-200'
          : kind === 'success'
            ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
            : 'bg-sky-950/70 border-sky-500/40 text-sky-200'
      );
    }

    class TacticalAudio {
      constructor() {
        this.ctx = null;
        this.enabled = localStorage.getItem('ys_sfx_v1') !== 'false';
      }

      toggle() {
        this.enabled = !this.enabled;
        localStorage.setItem('ys_sfx_v1', String(this.enabled));
        const btn = document.getElementById('btnToggleSfx');
        if (btn) btn.textContent = this.enabled ? 'ON' : 'OFF';
        if (this.enabled) this.tone(580, 0.08, 'triangle');
      }

      ensure() {
        if (!this.enabled) return null;
        try {
          if (!this.ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) this.ctx = new AC();
          }
          if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
          }
          return this.ctx;
        } catch (_e) {
          return null;
        }
      }

      tone(freq = 440, dur = 0.09, type = 'triangle', vol = 0.07) {
        const ctx = this.ensure();
        if (!ctx) return;
        try {
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, now);
          osc.frequency.exponentialRampToValueAtTime(Math.max(55, freq * 0.35), now + dur);
          gain.gain.setValueAtTime(vol, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + dur + 0.01);
        } catch (_e) {}
      }

      shoot(weaponKey) {
        if (weaponKey === 'pump_shotgun' || weaponKey === 'sniper') this.tone(160, 0.18, 'sawtooth', 0.13);
        else if (weaponKey === 'revolver') this.tone(290, 0.12, 'triangle', 0.11);
        else if (weaponKey === 'minigun' || weaponKey === 'p90_smg') this.tone(660, 0.06, 'square', 0.055);
        else if (weaponKey === 'heatgun') this.tone(510, 0.09, 'sine', 0.08);
        else this.tone(420, 0.09, 'sawtooth', 0.075);
      }

      explosion() {
        const ctx = this.ensure();
        if (!ctx) return;
        try {
          const now = ctx.currentTime;
          const len = Math.floor(ctx.sampleRate * 0.28);
          const buf = ctx.createBuffer(1, len, ctx.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < len; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.6);
          }
          const src = ctx.createBufferSource();
          src.buffer = buf;
          const filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(620, now);
          filter.frequency.exponentialRampToValueAtTime(70, now + 0.28);
          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.18, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
          src.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          src.start(now);
          src.stop(now + 0.29);
        } catch (_e) {}
      }
    }
