// =======================================================================
    // 7. MENU TURNTABLE PREVIEW, MATCHMAKING QUEUE & UI CONTROLLERS
    // =======================================================================
    const audioMgr = new TacticalAudio();
    const accountMgr = new SiegeAccountManager();
    const gameEngine = new SiegeGameEngine(accountMgr, audioMgr);

    let previewAngle = 0.4;
    let previewShowIns = false;

    function renderOperatorTurntable() {
      const c = document.getElementById('operatorPreviewCanvas');
      if (!c) return;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, c.width, c.height);

      const lo = accountMgr.state.loadout;
      const opKey = previewShowIns ? (lo.insOperator || lo.defenseOperator) : (lo.govOperator || lo.attackOperator);
      const op = OPERATORS[opKey] || OPERATORS.scout;
      const hc = HEALTH_CLASSES[op.healthClass];
      const uniform = previewShowIns ? { primary: '#1e3a8a', trim: '#7dd3fc', visor: '#bae6fd' } : { primary: '#92400e', trim: '#fbbf24', visor: '#fde68a' };

      document.getElementById('previewTeamTag').textContent = previewShowIns ? 'INSURGENTS' : 'GOV FORCES';
      document.getElementById('previewTeamTag').className = 'px-2 py-0.5 rounded font-bold ' + (
        previewShowIns
          ? 'bg-sky-500/15 border border-sky-400/30 text-sky-300'
          : 'bg-amber-500/15 border border-amber-400/30 text-amber-300'
      );
      document.getElementById('previewOpClass').textContent = `${op.name.toUpperCase()} • ${hc.hp} HP`;

      ctx.save();
      ctx.translate(c.width / 2, 166);
      ctx.strokeStyle = 'rgba(234, 179, 8, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 68, 22, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(c.width / 2, 110);
      const sway = Math.sin(previewAngle) * 10;

      ctx.fillStyle = uniform.primary;
      ctx.strokeStyle = uniform.trim;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-24 + sway * 0.4, -14, 48, 52, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = uniform.primary;
      ctx.beginPath();
      ctx.arc(sway * 0.6, -30, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = uniform.visor;
      ctx.fillRect(-10 + sway * 0.8, -34, 22, 7);
      ctx.restore();
    }

    function refreshLobbyUI() {
      const st = accountMgr.state;
      const xpForNext = st.level * 250;
      const xpPct = Math.max(5, Math.min(100, ((st.xp % 250) / 250) * 100));

      document.getElementById('menuUsername').textContent = st.username;
      document.getElementById('menuLevel').textContent = String(st.level);
      document.getElementById('menuXpText').textContent = `${st.xp} / ${xpForNext} XP`;
      document.getElementById('menuXpBar').style.width = `${xpPct}%`;
      document.getElementById('menuCoins').textContent = Number(st.siegeCoins).toLocaleString();
      document.getElementById('shopCoinBalance').textContent = Number(st.siegeCoins).toLocaleString();

      const govOp = OPERATORS[st.loadout.govOperator || st.loadout.attackOperator]?.name || 'Scout';
      const insOp = OPERATORS[st.loadout.insOperator || st.loadout.defenseOperator]?.name || 'Echo';
      const priWpn = WEAPONS[st.loadout.primaryWeapon]?.name || 'SCAR AR';
      const secWpn = WEAPONS[st.loadout.secondaryWeapon]?.name || 'Revolver';
      const govGad = GADGETS[st.loadout.grenade1 || st.loadout.govGadget]?.name || 'Flash';
      const insGad = GADGETS[st.loadout.grenade2 || st.loadout.insGadget]?.name || 'Tripwire';

      document.getElementById('footerAtkSummary').textContent = `${govOp} / ${priWpn} / ${govGad}`;
      document.getElementById('footerDefSummary').textContent = `${insOp} / ${secWpn} / ${insGad}`;

      const badge = document.getElementById('friendBadgeCount');
      if (st.incomingRequests.length > 0) {
        badge.textContent = String(st.incomingRequests.length);
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }

      accountMgr.syncHeaderBadge();
      renderOperatorTurntable();
    }

    const mmQueue = {
      active: false,
      secondsLeft: 60,
      interval: null,
      votedExtend: new Set(),
      humanPlayers: [],
      botPlayers: []
    };

    function openMatchmakingQueue() {
      if (!accountMgr.state.signedIn) {
        setAuthFeedback('Create an account (Register) or Sign In to join Public 5v5.', 'info');
        document.getElementById('btnTabRegister').click();
        document.getElementById('authModal').classList.remove('hidden');
        showToast('Sign in or register an account first to enter Public 5v5', 'warn');
        return;
      }

      mmQueue.active = true;
      mmQueue.secondsLeft = 60;
      mmQueue.votedExtend.clear();
      mmQueue.humanPlayers = [
        { id: accountMgr.state.userId || 'me', name: accountMgr.state.username, level: accountMgr.state.level, faction: 'GOV' }
      ];
      mmQueue.botPlayers = [];

      document.getElementById('gameSelectModal').classList.add('hidden');
      document.getElementById('matchmakingModal').classList.remove('hidden');
      renderMatchmakingLobby();

      if (mmQueue.interval) clearInterval(mmQueue.interval);
      mmQueue.interval = setInterval(() => {
        if (!mmQueue.active) return;
        mmQueue.secondsLeft -= 1;
        if (mmQueue.secondsLeft <= 0) {
          start5v5FromQueue();
        } else {
          renderMatchmakingLobby();
        }
      }, 1000);
    }

    function leaveMatchmakingQueue() {
      mmQueue.active = false;
      if (mmQueue.interval) {
        clearInterval(mmQueue.interval);
        mmQueue.interval = null;
      }
      document.getElementById('matchmakingModal').classList.add('hidden');
    }

    function voteExtendQueue() {
      if (mmQueue.secondsLeft > 30) {
        showToast('Vote-to-extend unlocks at 30s or less', 'info');
        return;
      }
      const voterId = accountMgr.state.userId || accountMgr.state.username;
      if (mmQueue.votedExtend.has(voterId)) {
        showToast('You already voted to extend', 'warn');
        return;
      }
      mmQueue.votedExtend.add(voterId);
      const totalPop = Math.max(1, mmQueue.humanPlayers.length + mmQueue.botPlayers.length);
      if (mmQueue.votedExtend.size / totalPop >= 0.5) {
        mmQueue.secondsLeft += 60;
        mmQueue.votedExtend.clear();
        showToast('Lobby voted +60s extension!', 'success');
      }
      renderMatchmakingLobby();
    }

    function start5v5FromQueue() {
      const humans = [...mmQueue.humanPlayers];
      const levels = humans.map((h) => h.level || 1).sort((a, b) => a - b);
      const medianLvl = levels[Math.floor(levels.length / 2)] || 1;

      leaveMatchmakingQueue();
      gameEngine.startSession('public_5v5', { medianLevel: medianLvl, humans });
    }

    function renderMatchmakingLobby() {
      const govEl = document.getElementById('mmAtkSlots');
      const insEl = document.getElementById('mmDefSlots');
      document.getElementById('mmTimerDisplay').textContent = `${mmQueue.secondsLeft}s`;

      const govHumans = mmQueue.humanPlayers.filter((p) => p.faction === 'GOV');
      const insHumans = mmQueue.humanPlayers.filter((p) => p.faction === 'INS');

      let govHtml = '';
      for (let i = 0; i < 5; i++) {
        const h = govHumans[i];
        govHtml += `<div class="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between">
          <span class="${h ? 'text-amber-300 font-bold' : 'text-sky-300'}">${h ? h.name : `GOV_Bot_${i + 1}`}</span>
          <span class="text-[10px] text-slate-400">${h ? `LVL ${h.level} • HUMAN` : 'BOT FILL'}</span>
        </div>`;
      }
      govEl.innerHTML = govHtml;

      let insHtml = '';
      for (let i = 0; i < 5; i++) {
        const h = insHumans[i];
        insHtml += `<div class="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between">
          <span class="${h ? 'text-amber-300 font-bold' : 'text-sky-300'}">${h ? h.name : `INS_Bot_${i + 1}`}</span>
          <span class="text-[10px] text-slate-400">${h ? `LVL ${h.level} • HUMAN` : 'BOT FILL'}</span>
        </div>`;
      }
      insEl.innerHTML = insHtml;

      const levels = mmQueue.humanPlayers.map((h) => h.level || 1).sort((a, b) => a - b);
      const medianLvl = levels[Math.floor(levels.length / 2)] || 1;
      document.getElementById('mmPopText').textContent = `${mmQueue.humanPlayers.length} HUMAN / 10 TOTAL`;
      document.getElementById('mmMedianLvl').textContent = String(medianLvl);

      const canExtend = mmQueue.secondsLeft <= 30;
      const voteBtn = document.getElementById('btnMmVoteExtend');
      voteBtn.disabled = !canExtend;
      document.getElementById('mmVoteCount').textContent = `${mmQueue.votedExtend.size}/${Math.max(1, mmQueue.humanPlayers.length)}`;
      document.getElementById('mmExtendHint').textContent = canExtend ? 'Vote active (≥50% adds +60s)' : 'Vote unlocks at ≤30s';

      const feed = document.getElementById('mmChatFeed');
      feed.innerHTML = accountMgr.state.chatMessages.slice(-20).map((m) =>
        `<div><strong class="text-amber-300">${m.sender}:</strong> <span class="text-slate-200">${m.text}</span></div>`
      ).join('');
    }

    let activeLockerTab = 'ATK';
    function renderLockerModal() {
      const container = document.getElementById('lockerContent');
      const st = accountMgr.state;
      const lo = st.loadout;
      const isAtkTab = activeLockerTab === 'ATK';

      document.getElementById('btnLockerTabAtk').className = isAtkTab
        ? 'tactical-btn bg-amber-500 text-slate-950 font-extrabold rounded-xl px-4 py-2 text-xs sm:text-sm'
        : 'tactical-btn bg-slate-800 text-amber-300 border border-amber-400/40 font-bold rounded-xl px-4 py-2 text-xs sm:text-sm';
      document.getElementById('btnLockerTabDef').className = !isAtkTab
        ? 'tactical-btn bg-sky-400 text-slate-950 font-extrabold rounded-xl px-4 py-2 text-xs sm:text-sm'
        : 'tactical-btn bg-slate-800 text-sky-300 border border-sky-400/40 font-bold rounded-xl px-4 py-2 text-xs sm:text-sm';

      const opsForTab = Object.values(OPERATORS).filter((op) =>
        isAtkTab ? op.roleType === 'attack' : op.roleType === 'defense'
      );
      const selectedOp = isAtkTab
        ? (lo.attackOperator || lo.govOperator || 'scout')
        : (lo.defenseOperator || lo.insOperator || 'echo');

      const opCards = opsForTab.map((op) => {
        const owned = st.ownedOperators.includes(op.key);
        const active = selectedOp === op.key;
        const hc = HEALTH_CLASSES[op.healthClass];
        const spd = typeof op.customSpeed === 'number' ? op.customSpeed : hc.speed;
        const gCount = typeof op.grenades === 'number' ? op.grenades : 2;
        return `<button type="button" data-pick-op="${op.key}" class="w-full text-left p-2.5 rounded-xl border transition ${
          active ? 'bg-amber-500/20 border-amber-400 text-white' : 'bg-slate-900/80 border-slate-800 text-slate-300 hover:border-slate-600'
        }">
          <div class="flex items-center justify-between font-mono-code text-xs font-bold">
            <span>${op.name} (${hc.hp} HP • SPD ${spd} • ${gCount} GREN)</span>
            <span>${active ? 'EQUIPPED' : owned ? 'SELECT' : 'LOCKED'}</span>
          </div>
          <div class="text-[11px] font-semibold text-amber-300 mt-0.5">${op.abilityName}</div>
          <div class="text-[11px] text-slate-400 mt-0.5">${op.desc}</div>
        </button>`;
      }).join('');

      const wpnCards = Object.values(WEAPONS).map((w) => {
        const owned = st.ownedWeapons.includes(w.key);
        const isPri = lo.primaryWeapon === w.key;
        const isSec = lo.secondaryWeapon === w.key;
        const modeTag = w.singleUse ? '1-USE' : w.piercesWalls ? 'WALL-PIERCE' : w.fireMode === 'semi' ? 'SEMI' : 'AUTO';
        return `<div class="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2">
          <div>
            <div class="font-mono-code text-xs font-bold text-white">${w.name}</div>
            <div class="text-[11px] font-mono-code text-slate-400">DMG ${w.damage}${w.pellets > 1 ? `x${w.pellets}` : ''} • MAG ${w.magSize} • ${modeTag}</div>
          </div>
          <div class="flex gap-1.5">
            <button type="button" data-pick-pri="${w.key}" class="tactical-btn px-2.5 py-1 rounded-lg text-[11px] font-mono-code font-bold ${
              isPri ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-200'
            }">${owned ? 'PRI' : 'PRI'}</button>
            <button type="button" data-pick-sec="${w.key}" class="tactical-btn px-2.5 py-1 rounded-lg text-[11px] font-mono-code font-bold ${
              isSec ? 'bg-sky-400 text-slate-950' : 'bg-slate-800 text-slate-200'
            }">${owned ? 'SEC' : 'SEC'}</button>
          </div>
        </div>`;
      }).join('');

      const g1Buttons = Object.values(GRENADE_OPTIONS).map((g) => {
        const active = (lo.grenade1 || lo.govGadget) === g.key;
        return `<button type="button" data-pick-g1="${g.key}" class="tactical-btn px-2.5 py-1.5 rounded-xl border text-left ${
          active ? 'bg-amber-500/20 border-amber-400 text-amber-200' : 'bg-slate-900 border-slate-800 text-slate-300'
        }">
          <div class="font-mono-code text-xs font-bold">${g.name}</div>
          <div class="text-[10px] text-slate-400">${g.desc}</div>
        </button>`;
      }).join('');

      const g2Buttons = Object.values(GRENADE_OPTIONS).map((g) => {
        const active = (lo.grenade2 || 'frag') === g.key;
        return `<button type="button" data-pick-g2="${g.key}" class="tactical-btn px-2.5 py-1.5 rounded-xl border text-left ${
          active ? 'bg-sky-500/20 border-sky-400 text-sky-200' : 'bg-slate-900 border-slate-800 text-slate-300'
        }">
          <div class="font-mono-code text-xs font-bold">${g.name}</div>
          <div class="text-[10px] text-slate-400">${g.desc}</div>
        </button>`;
      }).join('');

      container.innerHTML = `
        <div class="bg-[#0b0e14]/90 border border-slate-800 rounded-2xl p-4 space-y-2.5">
          <div class="font-mono-code text-xs font-bold text-amber-400">${isAtkTab ? 'ATTACK OPERATORS (GOV / ATK)' : 'DEFENSE OPERATORS (DEFENSE ONLY)'}</div>
          <div class="space-y-2">${opCards}</div>
          <div class="font-mono-code text-xs font-bold text-amber-400 pt-2">GRENADE SLOT 1 [3]</div>
          <div class="grid grid-cols-1 gap-1.5">${g1Buttons}</div>
          <div class="font-mono-code text-xs font-bold text-sky-300 pt-1">GRENADE SLOT 2 [6]</div>
          <div class="grid grid-cols-1 gap-1.5">${g2Buttons}</div>
        </div>
        <div class="bg-[#0b0e14]/90 border border-slate-800 rounded-2xl p-4 space-y-2">
          <div class="font-mono-code text-xs font-bold text-amber-400">WEAPONS (PRIMARY &amp; SECONDARY)</div>
          <div class="space-y-2 max-h-[430px] overflow-y-auto custom-scroll pr-1">${wpnCards}</div>
        </div>
      `;

      container.querySelectorAll('[data-pick-op]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.getAttribute('data-pick-op');
          if (isAtkTab) {
            lo.attackOperator = k;
            lo.govOperator = k;
          } else {
            lo.defenseOperator = k;
            lo.insOperator = k;
          }
          accountMgr.saveState();
          accountMgr.syncLoadoutToSupabase();
          renderLockerModal();
          refreshLobbyUI();
        });
      });

      container.querySelectorAll('[data-pick-pri]').forEach((btn) => {
        btn.addEventListener('click', () => {
          lo.primaryWeapon = btn.getAttribute('data-pick-pri');
          accountMgr.saveState();
          accountMgr.syncLoadoutToSupabase();
          renderLockerModal();
          refreshLobbyUI();
        });
      });

      container.querySelectorAll('[data-pick-sec]').forEach((btn) => {
        btn.addEventListener('click', () => {
          lo.secondaryWeapon = btn.getAttribute('data-pick-sec');
          accountMgr.saveState();
          accountMgr.syncLoadoutToSupabase();
          renderLockerModal();
          refreshLobbyUI();
        });
      });

      container.querySelectorAll('[data-pick-g1]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const g = btn.getAttribute('data-pick-g1');
          lo.grenade1 = g;
          lo.govGadget = g;
          accountMgr.saveState();
          accountMgr.syncLoadoutToSupabase();
          renderLockerModal();
          refreshLobbyUI();
        });
      });

      container.querySelectorAll('[data-pick-g2]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const g = btn.getAttribute('data-pick-g2');
          lo.grenade2 = g;
          accountMgr.saveState();
          accountMgr.syncLoadoutToSupabase();
          renderLockerModal();
          refreshLobbyUI();
        });
      });
    }

    function renderShopModal() {
      const grid = document.getElementById('shopItemsGrid');
      const st = accountMgr.state;
      if (!SHOP_CATALOG.length) {
        grid.innerHTML = `<div class="col-span-full bg-[#0b0e14]/90 border border-slate-800 rounded-2xl p-6 text-center space-y-1.5">
          <div class="font-tactical text-lg font-bold text-amber-300">ALL CURRENT OPERATORS &amp; WEAPONS UNLOCKED</div>
          <p class="text-xs text-slate-400">All 6 operators and 8 weapons are already available in your Locker. Future shop items will appear here.</p>
        </div>`;
        return;
      }

      grid.innerHTML = SHOP_CATALOG.map((item) => {
        const owned =
          (item.type === 'operator' && st.ownedOperators.includes(item.unlockKey)) ||
          (item.type === 'weapon' && st.ownedWeapons.includes(item.unlockKey)) ||
          (item.type === 'outfit' && st.ownedOutfits.includes(item.unlockKey));

        return `<div class="bg-[#0b0e14]/90 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between">
          <div>
            <div class="text-[10px] font-mono-code uppercase text-amber-400 font-bold">${item.type}</div>
            <div class="font-tactical text-lg font-bold text-white mt-0.5">${item.name}</div>
            <p class="text-xs text-slate-400 mt-1">${item.desc}</p>
          </div>
          <div class="mt-4 flex items-center justify-between">
            <span class="font-mono-code text-sm font-bold text-amber-300">${item.price} SC</span>
            <button type="button" data-buy-id="${item.id}" ${owned ? 'disabled' : ''} class="tactical-btn px-3.5 py-1.5 rounded-xl text-xs font-extrabold ${
              owned ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40' : 'bg-amber-500 text-slate-950'
            }">${owned ? 'OWNED' : 'Buy'}</button>
          </div>
        </div>`;
      }).join('');

      grid.querySelectorAll('[data-buy-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-buy-id');
          const item = SHOP_CATALOG.find((x) => x.id === id);
          const res = await accountMgr.purchaseShopItem(item);
          showToast(res.message, res.ok ? 'success' : 'warn');
          renderShopModal();
          refreshLobbyUI();
        });
      });
    }

    function renderChatFeeds() {
      const msgs = accountMgr.state.chatMessages.slice(-30);
      const html = msgs.map((m) =>
        `<div><span class="text-[10px] font-mono-code text-slate-500">[${m.scope}]</span> <strong class="text-amber-300">${m.sender}:</strong> <span class="text-slate-200">${m.text}</span></div>`
      ).join('');

      const sFeed = document.getElementById('socialChatFeed');
      if (sFeed) sFeed.innerHTML = html;
      const mFeed = document.getElementById('mmChatFeed');
      if (mFeed) mFeed.innerHTML = html;
    }

    function renderSocialModal() {
      const st = accountMgr.state;
      const reqEl = document.getElementById('friendRequestsList');
      const friendsEl = document.getElementById('friendsRosterList');
      const squadEl = document.getElementById('squadPanelList');
      const selEl = document.getElementById('dmTargetSelect');

      if (!st.incomingRequests.length) {
        reqEl.innerHTML = '<div class="text-slate-500">No pending friend requests</div>';
      } else {
        reqEl.innerHTML = st.incomingRequests.map((r, idx) => {
          const uname = typeof r === 'string' ? r : r.username;
          return `<div class="flex items-center justify-between py-1">
            <span class="text-white font-mono-code">${uname}</span>
            <button type="button" data-accept-req="${idx}" class="tactical-btn bg-emerald-500 text-slate-950 font-bold rounded px-2.5 py-0.5 text-[11px]">Accept</button>
          </div>`;
        }).join('');
      }

      reqEl.querySelectorAll('[data-accept-req]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = Number(btn.getAttribute('data-accept-req'));
          const reqItem = st.incomingRequests[idx];
          await accountMgr.acceptFriendRequest(reqItem);
          showToast(`Accepted friend request from ${reqItem?.username || 'Player'}`, 'success');
          renderSocialModal();
          refreshLobbyUI();
        });
      });

      const squad = st.squad || { code: null, leader: null, members: [], invites: [] };
      const inviteHtml = (squad.invites || []).map((inv, idx) =>
        `<div class="flex items-center justify-between py-1 border-b border-slate-800/70">
          <span class="text-amber-300 font-mono-code">Squad Invite (${String(inv.squad_id || '').slice(0, 6)})</span>
          <button type="button" data-accept-squad="${idx}" class="tactical-btn bg-amber-500 text-slate-950 font-bold rounded px-2 py-0.5 text-[10px]">Join</button>
        </div>`
      ).join('');
      const membersList = squad.code
        ? `<div class="text-emerald-300 font-mono-code">Squad Code: <strong>${squad.code}</strong> • Members: ${(squad.members || [st.username]).join(', ')}</div>`
        : '<div class="text-slate-500">No active squad. Click "New Squad" to group up for 5v5.</div>';
      squadEl.innerHTML = inviteHtml + membersList;

      squadEl.querySelectorAll('[data-accept-squad]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-accept-squad'));
          const inv = squad.invites[idx];
          if (inv) {
            squad.code = String(inv.squad_id || 'SQD').slice(0, 8).toUpperCase();
            squad.members = Array.from(new Set([...(squad.members || []), st.username]));
            squad.invites.splice(idx, 1);
            accountMgr.saveState();
            showToast(`Joined squad ${squad.code}`, 'success');
            renderSocialModal();
          }
        });
      });

      friendsEl.innerHTML = st.friends.map((f) =>
        `<div class="flex items-center justify-between py-1">
          <span class="font-mono-code text-slate-200">${f.username}</span>
          <span class="flex items-center gap-2">
            <button type="button" data-invite-friend="${f.username}" class="tactical-btn bg-slate-800 border border-amber-400/30 text-amber-300 rounded px-2 py-0.5 text-[10px] font-mono-code">Invite Squad</button>
            <span class="text-[11px] font-mono-code ${f.online ? 'text-emerald-400' : 'text-slate-500'}">${f.online ? 'ONLINE' : 'OFFLINE'}</span>
          </span>
        </div>`
      ).join('');

      friendsEl.querySelectorAll('[data-invite-friend]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const fname = btn.getAttribute('data-invite-friend');
          if (!squad.code) {
            squad.code = 'YS' + Math.floor(1000 + Math.random() * 8999);
            squad.leader = st.username;
            squad.members = [st.username];
          }
          accountMgr.saveState();
          showToast(`Squad invite sent to ${fname} (Code: ${squad.code})`, 'success');
          renderSocialModal();
        });
      });

      selEl.innerHTML = '<option value="GLOBAL">Global / Squad Channel</option>' +
        st.friends.map((f) => `<option value="DM:${f.username}">DM: ${f.username}</option>`).join('');

      renderChatFeeds();
    }

    function syncMusicUI() {
      const mBtn = document.getElementById('btnToggleMusic');
      const lbl = document.getElementById('musicTrackLabel');
      if (mBtn && typeof musicPlayer !== 'undefined') {
        mBtn.textContent = musicPlayer.enabled ? 'ON' : 'OFF';
        mBtn.className = musicPlayer.enabled
          ? 'tactical-btn bg-amber-500 text-slate-950 font-mono-code font-bold rounded-lg px-3 py-1 text-xs'
          : 'tactical-btn bg-slate-800 text-slate-300 font-mono-code font-bold rounded-lg px-3 py-1 text-xs';
      }
      if (lbl && typeof musicPlayer !== 'undefined') {
        const tr = MUSIC_TRACKS[musicPlayer.trackIndex] || MUSIC_TRACKS[0];
        lbl.textContent = `Track ${musicPlayer.trackIndex + 1}/${MUSIC_TRACKS.length}: ${tr.title}`;
      }
    }

    let listeningBindAction = null;
    let draftKeybinds = { ...DEFAULT_KEYBINDS };

    function renderKeybindsList() {
      const wrap = document.getElementById('allKeybindsList');
      if (!wrap) return;
      wrap.innerHTML = Object.keys(DEFAULT_KEYBINDS).map((actionKey) => {
        const code = draftKeybinds[actionKey] || DEFAULT_KEYBINDS[actionKey];
        const isListening = listeningBindAction === actionKey;
        return `<div class="flex items-center justify-between bg-slate-900/90 border border-slate-800 rounded-lg px-2.5 py-1.5">
          <span class="text-slate-300 text-[11px]">${KEYBIND_LABELS[actionKey] || actionKey}</span>
          <button type="button" data-bind-action="${actionKey}" class="tactical-btn px-2 py-0.5 rounded text-[11px] font-bold ${
            isListening ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-amber-300 border border-amber-400/30'
          }">${isListening ? 'Press Key...' : code}</button>
        </div>`;
      }).join('');

      wrap.querySelectorAll('[data-bind-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          listeningBindAction = btn.getAttribute('data-bind-action');
          renderKeybindsList();
        });
      });
    }

    window.addEventListener('keydown', (e) => {
      if (!listeningBindAction) return;
      e.preventDefault();
      e.stopPropagation();
      draftKeybinds[listeningBindAction] = e.code;
      listeningBindAction = null;
      renderKeybindsList();
    }, true);

    function wireAllUI() {
      let authMode = 'login';

      const prevCanvas = document.getElementById('operatorPreviewCanvas');
      let dragging = false;
      let dragMoved = false;
      let lastX = 0;
      prevCanvas.addEventListener('mousedown', (e) => {
        dragging = true;
        dragMoved = false;
        lastX = e.clientX;
      });
      window.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - lastX;
        if (Math.abs(dx) > 2) dragMoved = true;
        lastX = e.clientX;
        previewAngle += dx * 0.025;
        renderOperatorTurntable();
      });
      window.addEventListener('mouseup', () => {
        dragging = false;
      });
      prevCanvas.addEventListener('click', () => {
        if (!dragMoved) {
          previewShowIns = !previewShowIns;
          renderOperatorTurntable();
        }
      });

      document.getElementById('btnMenuGame').addEventListener('click', () => {
        document.getElementById('gameSelectModal').classList.remove('hidden');
      });
      document.getElementById('btnCloseGameSelect').addEventListener('click', () => {
        document.getElementById('gameSelectModal').classList.add('hidden');
      });

      document.getElementById('btnStartPublicQueue').addEventListener('click', openMatchmakingQueue);
      document.getElementById('btnStartGunRange').addEventListener('click', () => gameEngine.startSession('gun_range'));
      document.getElementById('btnStartBotMatch').addEventListener('click', () => gameEngine.startSession('bot_match'));

      document.getElementById('btnMmLeaveQueue').addEventListener('click', leaveMatchmakingQueue);
      document.getElementById('btnMmVoteExtend').addEventListener('click', voteExtendQueue);
      document.getElementById('btnMmLaunchNow').addEventListener('click', start5v5FromQueue);
      document.getElementById('mmChatForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const inp = document.getElementById('mmChatInput');
        if (!inp.value.trim()) return;
        await accountMgr.sendChatMessage(inp.value, 'LOBBY');
        inp.value = '';
        renderMatchmakingLobby();
      });

      document.getElementById('btnMenuLocker').addEventListener('click', () => {
        renderLockerModal();
        document.getElementById('lockerModal').classList.remove('hidden');
      });
      document.getElementById('btnLockerTabAtk').addEventListener('click', () => {
        activeLockerTab = 'ATK';
        renderLockerModal();
      });
      document.getElementById('btnLockerTabDef').addEventListener('click', () => {
        activeLockerTab = 'DEF';
        renderLockerModal();
      });
      document.getElementById('btnCloseLocker').addEventListener('click', () => {
        document.getElementById('lockerModal').classList.add('hidden');
      });

      document.getElementById('btnMenuShop').addEventListener('click', () => {
        renderShopModal();
        document.getElementById('shopModal').classList.remove('hidden');
      });
      document.getElementById('btnCloseShop').addEventListener('click', () => {
        document.getElementById('shopModal').classList.add('hidden');
      });

      const openAuthModal = () => {
        setAuthFeedback('');
        const st = accountMgr.state;
        if (st.signedIn) {
          document.getElementById('authLoggedInPanel').classList.remove('hidden');
          document.getElementById('authFormsPanel').classList.add('hidden');
          document.getElementById('profCallsign').textContent = st.username;
          document.getElementById('profEmail').textContent = st.email || 'Local Account';
          document.getElementById('profLevelXp').textContent = `LVL ${st.level} (${st.xp} XP)`;
          document.getElementById('profCoins').textContent = `${st.siegeCoins} Siege Coins`;
          document.getElementById('profStats').textContent = `${st.wins}W - ${st.losses}L • ${st.kills}K / ${st.deaths}D`;
        } else {
          document.getElementById('authLoggedInPanel').classList.add('hidden');
          document.getElementById('authFormsPanel').classList.remove('hidden');
        }
        document.getElementById('authModal').classList.remove('hidden');
      };

      document.getElementById('btnTopProfile').addEventListener('click', openAuthModal);
      document.getElementById('btnCloseAuth').addEventListener('click', () => {
        document.getElementById('authModal').classList.add('hidden');
      });

      document.getElementById('btnTabLogin').addEventListener('click', () => {
        authMode = 'login';
        setAuthFeedback('');
        document.getElementById('btnTabLogin').className = 'tactical-btn flex-1 bg-amber-500 text-slate-950 font-bold rounded-xl py-2 text-xs';
        document.getElementById('btnTabRegister').className = 'tactical-btn flex-1 bg-slate-800 text-slate-200 font-bold rounded-xl py-2 text-xs';
        document.getElementById('registerUsernameGroup').classList.add('hidden');
        document.getElementById('btnSubmitAuth').textContent = 'Sign In';
      });

      document.getElementById('btnTabRegister').addEventListener('click', () => {
        authMode = 'register';
        setAuthFeedback('');
        document.getElementById('btnTabRegister').className = 'tactical-btn flex-1 bg-amber-500 text-slate-950 font-bold rounded-xl py-2 text-xs';
        document.getElementById('btnTabLogin').className = 'tactical-btn flex-1 bg-slate-800 text-slate-200 font-bold rounded-xl py-2 text-xs';
        document.getElementById('registerUsernameGroup').classList.remove('hidden');
        document.getElementById('btnSubmitAuth').textContent = 'Create Account';
      });

      document.getElementById('authForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const submitBtn = document.getElementById('btnSubmitAuth');
        submitBtn.disabled = true;
        setAuthFeedback('Authenticating...', 'info');
        try {
          const email = document.getElementById('authEmailInput').value;
          const pw = document.getElementById('authPasswordInput').value;
          const uname = document.getElementById('authUsernameInput').value;
          const res = await accountMgr.signInOrRegister(authMode, email, pw, uname);
          showToast(res.message, res.ok ? 'success' : 'error');
          if (res.ok) {
            setAuthFeedback(res.message, 'success');
            document.getElementById('authModal').classList.add('hidden');
            refreshLobbyUI();
          } else {
            setAuthFeedback(res.message, 'error');
          }
        } finally {
          submitBtn.disabled = false;
        }
      });

      document.getElementById('btnLogoutAccount').addEventListener('click', async () => {
        await accountMgr.signOut();
        showToast('Signed out', 'info');
        document.getElementById('authModal').classList.add('hidden');
        refreshLobbyUI();
      });

      const openSocialModal = async () => {
        await accountMgr.syncFriendsAndSquadFromSupabase();
        renderSocialModal();
        refreshLobbyUI();
        document.getElementById('socialModal').classList.remove('hidden');
      };

      document.getElementById('btnTopFriends').addEventListener('click', openSocialModal);
      document.getElementById('btnTopChat').addEventListener('click', openSocialModal);
      document.getElementById('btnCloseSocial').addEventListener('click', () => {
        document.getElementById('socialModal').classList.add('hidden');
      });

      document.getElementById('btnCreateOrLeaveSquad').addEventListener('click', () => {
        const st = accountMgr.state;
        st.squad = st.squad || { code: null, leader: null, members: [], invites: [] };
        if (st.squad.code) {
          st.squad.code = null;
          st.squad.leader = null;
          st.squad.members = [];
          showToast('Left active squad', 'info');
        } else {
          st.squad.code = 'YS' + Math.floor(1000 + Math.random() * 8999);
          st.squad.leader = st.username;
          st.squad.members = [st.username];
          showToast(`Created Squad ${st.squad.code}`, 'success');
        }
        accountMgr.saveState();
        renderSocialModal();
      });

      document.getElementById('friendSearchForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const inp = document.getElementById('friendSearchInput');
        const res = await accountMgr.addOrRequestFriend(inp.value);
        showToast(res.message, res.ok ? 'success' : 'warn');
        if (res.ok) inp.value = '';
        renderSocialModal();
        refreshLobbyUI();
      });

      document.getElementById('socialChatForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const inp = document.getElementById('socialChatInput');
        const scope = document.getElementById('dmTargetSelect').value || 'GLOBAL';
        if (!inp.value.trim()) return;
        await accountMgr.sendChatMessage(inp.value, scope);
        inp.value = '';
      });

      document.getElementById('btnTopSettings').addEventListener('click', () => {
        document.getElementById('btnToggleSfx').textContent = audioMgr.enabled ? 'ON' : 'OFF';
        draftKeybinds = { ...DEFAULT_KEYBINDS, ...(accountMgr.state.settings.keybinds || {}) };
        listeningBindAction = null;
        syncMusicUI();
        renderKeybindsList();
        document.getElementById('settingsModal').classList.remove('hidden');
      });
      document.getElementById('btnCloseSettings').addEventListener('click', () => {
        listeningBindAction = null;
        document.getElementById('settingsModal').classList.add('hidden');
      });
      document.getElementById('btnToggleSfx').addEventListener('click', () => audioMgr.toggle());
      document.getElementById('btnToggleMusic').addEventListener('click', () => musicPlayer.toggle());
      document.getElementById('btnNextMusicTrack').addEventListener('click', () => musicPlayer.nextTrack());
      document.getElementById('btnResetKeybinds').addEventListener('click', () => {
        draftKeybinds = { ...DEFAULT_KEYBINDS };
        listeningBindAction = null;
        renderKeybindsList();
        showToast('Keybinds reset to defaults', 'info');
      });
      document.getElementById('btnSaveSettings').addEventListener('click', () => {
        listeningBindAction = null;
        accountMgr.state.settings.keybinds = { ...draftKeybinds };
        accountMgr.state.settings.reloadKey = draftKeybinds.reload || 'KeyR';
        accountMgr.saveState();
        document.getElementById('settingsModal').classList.add('hidden');
        showToast('Settings & keybinds saved', 'success');
      });

      document.getElementById('btnTopBackend').addEventListener('click', () => {
        document.getElementById('cfgSupaUrl').value = accountMgr.supaUrl;
        document.getElementById('cfgSupaKey').value = accountMgr.supaKey;
        document.getElementById('sqlPreviewBlock').textContent = SUPABASE_SQL_SCHEMA;
        document.getElementById('edgeFnPreviewBlock').textContent = SUPABASE_EDGE_FUNCTION;
        document.getElementById('backendModal').classList.remove('hidden');
      });
      document.getElementById('btnCloseBackend').addEventListener('click', () => {
        document.getElementById('backendModal').classList.add('hidden');
      });
      document.getElementById('btnSaveBackendCfg').addEventListener('click', () => {
        const u = document.getElementById('cfgSupaUrl').value;
        const k = document.getElementById('cfgSupaKey').value;
        accountMgr.setBackendConfig(u, k);
        refreshLobbyUI();
        showToast(accountMgr.client ? 'Supabase connected!' : 'Saved backend config', 'success');
      });
      document.getElementById('btnClearBackendCfg').addEventListener('click', () => {
        localStorage.removeItem('ys_supa_url');
        localStorage.removeItem('ys_supa_key');
        accountMgr.supaUrl = DEFAULT_SUPABASE_URL;
        accountMgr.supaKey = DEFAULT_SUPABASE_KEY;
        document.getElementById('cfgSupaUrl').value = DEFAULT_SUPABASE_URL;
        document.getElementById('cfgSupaKey').value = DEFAULT_SUPABASE_KEY;
        accountMgr.initSupabase();
        refreshLobbyUI();
        showToast('Restored default Supabase connection', 'info');
      });
      document.getElementById('btnCopySqlScript').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(SUPABASE_SQL_SCHEMA);
          showToast('Copied supabase.sql schema to clipboard!', 'success');
        } catch (_e) {
          showToast('Select and copy SQL from the preview box below', 'info');
        }
      });
      document.getElementById('btnCopyEdgeFn').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(SUPABASE_EDGE_FUNCTION);
          showToast('Copied match-complete Edge Function to clipboard!', 'success');
        } catch (_e) {
          showToast('Select and copy Edge Function from the preview box below', 'info');
        }
      });

      document.getElementById('btnToggleFloorView').addEventListener('click', () => {
        gameEngine.camera.floorView = gameEngine.camera.floorView === 1 ? 0 : 1;
        gameEngine.camera.manualFloorOverride = gameEngine.camera.floorView;
        gameEngine.syncGameHud();
      });
      document.getElementById('btnExitMatch').addEventListener('click', () => {
        gameEngine.stopSession();
        showToast('Returned to Main Menu', 'info');
      });
      document.getElementById('btnReturnMenuFromEnd').addEventListener('click', () => {
        document.getElementById('matchEndModal').classList.add('hidden');
        gameEngine.stopSession();
        refreshLobbyUI();
      });
    }

    const musicPlayer = new SiegeMusicPlayer(audioMgr);
    wireAllUI();
    refreshLobbyUI();
    gameEngine.startLoop();
