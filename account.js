// =======================================================================
    // 4. ACCOUNT, INVENTORY, LOADOUT & SUPABASE CLIENT MANAGER
    // =======================================================================
    const DEFAULT_STATE = {
      signedIn: false,
      userId: null,
      email: '',
      username: 'Rookie_Siege',
      level: 1,
      xp: 0,
      siegeCoins: 500,
      wins: 0,
      losses: 0,
      kills: 0,
      deaths: 0,
      ownedOperators: ['scout', 'medic', 'breacher', 'gorilla', 'doc', 'echo'],
      ownedWeapons: ['scar_ar', 'p90_smg', 'pump_shotgun', 'revolver', 'sniper', 'disposable_gun', 'minigun', 'heatgun'],
      ownedOutfits: ['gold_vanguard'],
      loadout: {
        attackOperator: 'scout',
        defenseOperator: 'echo',
        govOperator: 'scout',
        insOperator: 'echo',
        primaryWeapon: 'scar_ar',
        secondaryWeapon: 'revolver',
        grenade1: 'flash',
        grenade2: 'frag',
        govGadget: 'flash',
        insGadget: 'tripwire',
        defenseGadget: 'tripwire',
        outfitKey: 'gold_vanguard'
      },
      squad: {
        code: null,
        leader: null,
        members: [],
        invites: []
      },
      lastChatDayKey: new Date().toISOString().slice(0, 10),
      friends: [
        { username: 'ViperZero', online: true },
        { username: 'BunkerCat', online: true },
        { username: 'NightOwl99', online: false }
      ],
      incomingRequests: [
        { username: 'GoldEagle' }
      ],
      chatMessages: [
        { sender: 'System', text: 'Welcome to YummyStuff's Siege. Attack and Defense are identical for Gov Forces and Insurgents; Defense enforces a Defense operator.', scope: 'GLOBAL' },
        { sender: 'ViperZero', text: 'Site A Kitchen has clean sightlines from Dining Room.', scope: 'GLOBAL' }
      ],
      settings: {
        keybinds: { ...DEFAULT_KEYBINDS }
      }
    };

    class SiegeAccountManager {
      constructor() {
        const storedUrl = localStorage.getItem('ys_supa_url');
        const storedKey = localStorage.getItem('ys_supa_key');
        this.supaUrl = (storedUrl !== null ? storedUrl : DEFAULT_SUPABASE_URL).trim();
        this.supaKey = (storedKey !== null ? storedKey : DEFAULT_SUPABASE_KEY).trim();
        this.client = null;
        this.realtimeChannel = null;
        this.state = this.loadState();
        this.initSupabase();
      }

      loadState() {
        try {
          const raw = localStorage.getItem('ys_siege_state_v1');
          if (!raw) return structuredClone(DEFAULT_STATE);
          const parsed = JSON.parse(raw);
          const mergedLoadout = { ...structuredClone(DEFAULT_STATE.loadout), ...(parsed.loadout || {}) };
          if (parsed.loadout?.atkOperator && !parsed.loadout?.govOperator) mergedLoadout.govOperator = parsed.loadout.atkOperator;
          if (parsed.loadout?.defOperator && !parsed.loadout?.insOperator) mergedLoadout.insOperator = parsed.loadout.defOperator;
          return {
            ...structuredClone(DEFAULT_STATE),
            ...parsed,
            loadout: mergedLoadout,
            settings: { ...structuredClone(DEFAULT_STATE.settings), ...(parsed.settings || {}) }
          };
        } catch (_e) {
          return structuredClone(DEFAULT_STATE);
        }
      }

      saveState() {
        try {
          localStorage.setItem('ys_siege_state_v1', JSON.stringify(this.state));
        } catch (_e) {}
      }

      initSupabase() {
        this.client = null;
        if (this.supaUrl && this.supaKey && window.supabase?.createClient) {
          try {
            this.client = window.supabase.createClient(this.supaUrl, this.supaKey, {
              auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true
              }
            });
            this.subscribeRealtime();
            this.bindAuthStateListener();
            this.restoreSession();
          } catch (err) {
            console.warn('Supabase init error:', err);
            this.client = null;
          }
        }
        this.syncHeaderBadge();
      }

      bindAuthStateListener() {
        if (!this.client?.auth?.onAuthStateChange) return;
        try {
          this.client.auth.onAuthStateChange(async (event, session) => {
            if (session?.user) {
              this.state.signedIn = true;
              this.state.userId = session.user.id;
              this.state.email = session.user.email || this.state.email;
              if (session.user.user_metadata?.username) {
                this.state.username = session.user.user_metadata.username;
              }
              await this.loadProfileFromSupabase(session.user.id, true);
              this.saveState();
              this.syncHeaderBadge();
              refreshLobbyUI();
            } else if (event === 'SIGNED_OUT') {
              this.state.signedIn = false;
              this.state.userId = null;
              this.saveState();
              this.syncHeaderBadge();
              refreshLobbyUI();
            }
          });
        } catch (err) {
          console.warn('Auth listener error:', err);
        }
      }

      async loadProfileFromSupabase(uid, createIfMissing = false) {
        if (!this.client || !uid) return;
        try {
          const { data: prof, error } = await this.client
            .from('profiles')
            .select('*')
            .eq('id', uid)
            .maybeSingle();

          if (error) {
            console.warn('Profile read notice:', error.message);
          }

          if (prof) {
            this.state.username = prof.username || this.state.username;
            this.state.level = prof.level || 1;
            this.state.xp = prof.xp || 0;
            this.state.siegeCoins = prof.siege_coins ?? this.state.siegeCoins;
            this.state.wins = prof.wins ?? 0;
            this.state.losses = prof.losses ?? 0;
            this.state.kills = prof.kills ?? 0;
            this.state.deaths = prof.deaths ?? 0;
            await this.loadLoadoutFromSupabase(uid);
          } else if (createIfMissing) {
            const profRes = await this.upsertProfileSafely(uid, this.state.username);
            this.state.username = profRes.username;
          }
        } catch (err) {
          console.warn('loadProfileFromSupabase notice:', err);
        }
      }

      async restoreSession() {
        if (!this.client) return;
        try {
          const { data, error } = await this.client.auth.getSession();
          if (error) {
            console.warn('Session restore error:', error.message);
            return;
          }
          const sessionUser = data?.session?.user;
          if (sessionUser) {
            this.state.signedIn = true;
            this.state.userId = sessionUser.id;
            this.state.email = sessionUser.email || this.state.email;
            if (sessionUser.user_metadata?.username) {
              this.state.username = sessionUser.user_metadata.username;
            }
            await this.loadProfileFromSupabase(sessionUser.id, true);
            this.saveState();
            this.syncHeaderBadge();
            refreshLobbyUI();
          }
        } catch (err) {
          console.warn('restoreSession error:', err);
        }
      }

      setBackendConfig(url, key) {
        this.supaUrl = (url || '').trim();
        this.supaKey = (key || '').trim();
        localStorage.setItem('ys_supa_url', this.supaUrl);
        localStorage.setItem('ys_supa_key', this.supaKey);
        this.initSupabase();
      }

      subscribeRealtime() {
        if (!this.client) return;
        try {
          if (this.realtimeChannel) {
            this.client.removeChannel(this.realtimeChannel);
          }
          const ch = this.client.channel('yummystuff-siege-global', {
            config: { broadcast: { self: false } }
          });
          ch.on('broadcast', { event: 'chat_msg' }, ({ payload }) => {
            if (!payload || !payload.text) return;
            this.state.chatMessages.push({
              sender: payload.sender || 'Pilot',
              text: payload.text,
              scope: payload.scope || 'GLOBAL'
            });
            this.saveState();
            renderChatFeeds();
          });
          ch.subscribe();
          this.realtimeChannel = ch;
        } catch (_e) {}
      }

      syncHeaderBadge() {
        const dot = document.getElementById('backendBadgeDot');
        const txt = document.getElementById('backendBadgeText');
        const authBtnLabel = document.getElementById('topAuthLabel');

        if (this.client) {
          dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
          txt.textContent = 'SUPABASE CONNECTED (AUTO-WIRED)';
        } else {
          dot.className = 'w-2 h-2 rounded-full bg-amber-400';
          txt.textContent = 'LOCAL SIEGE MODE (OFFLINE/BOT READY)';
        }

        authBtnLabel.textContent = this.state.signedIn
          ? `${this.state.username} (Profile)`
          : 'Sign In / Account';
      }

      async ensureUniqueUsername(desired, uid) {
        const base = (desired || '').trim().replace(/[^a-zA-Z0-9_-]/g, '') || ('Pilot_' + Math.floor(100 + Math.random() * 899));
        const trimmedBase = base.slice(0, 15);
        if (!this.client) return trimmedBase;

        try {
          const { data: existing } = await this.client
            .from('profiles')
            .select('id, username')
            .ilike('username', trimmedBase)
            .maybeSingle();
          if (!existing || existing.id === uid) return trimmedBase;

          for (let attempt = 0; attempt < 5; attempt++) {
            const candidate = `${trimmedBase.slice(0, 12)}_${Math.floor(10 + Math.random() * 89)}`;
            const { data: taken } = await this.client
              .from('profiles')
              .select('id')
              .ilike('username', candidate)
              .maybeSingle();
            if (!taken) return candidate;
          }
          return `${trimmedBase.slice(0, 10)}_${Date.now().toString().slice(-4)}`;
        } catch (_e) {
          return trimmedBase;
        }
      }

      async upsertProfileSafely(uid, username) {
        if (!this.client || !uid) return { ok: true, username };
        const finalUsername = await this.ensureUniqueUsername(username, uid);
        const payload = {
          id: uid,
          username: finalUsername,
          level: this.state.level || 1,
          xp: this.state.xp || 0,
          siege_coins: this.state.siegeCoins ?? 500,
          wins: this.state.wins || 0,
          losses: this.state.losses || 0,
          kills: this.state.kills || 0,
          deaths: this.state.deaths || 0,
          online: true,
          updated_at: new Date().toISOString()
        };
        try {
          const { error } = await this.client.from('profiles').upsert(payload, { onConflict: 'id' });
          if (error) {
            console.warn('Profile upsert notice:', error.message);
            return { ok: true, username: finalUsername, warning: error.message };
          }
          return { ok: true, username: finalUsername };
        } catch (err) {
          return { ok: true, username: finalUsername, warning: err?.message || 'Profile sync deferred' };
        }
      }

      async signInOrRegister(mode, email, password, username) {
        const cleanEmail = (email || '').trim().toLowerCase();
        const rawUser = (username || '').trim();

        if (!cleanEmail || !cleanEmail.includes('@')) {
          return { ok: false, message: 'Enter a valid email address.' };
        }
        if (!password || password.length < 6) {
          return { ok: false, message: 'Password must be at least 6 characters.' };
        }

        if (this.client) {
          try {
            if (mode === 'register') {
              const safeUsername = await this.ensureUniqueUsername(rawUser, null);
              const { data, error } = await this.client.auth.signUp({
                email: cleanEmail,
                password,
                options: { data: { username: safeUsername } }
              });

              if (error) {
                const lower = error.message.toLowerCase();
                if (lower.includes('already registered') || lower.includes('already exists')) {
                  return { ok: false, message: 'That email is already registered. Switch to Login or use another email.' };
                }
                return { ok: false, message: error.message };
              }

              const uid = data.user?.id || null;
              const hasActiveSession = Boolean(data.session);
              let finalUser = safeUsername;
              if (uid && hasActiveSession) {
                const profRes = await this.upsertProfileSafely(uid, safeUsername);
                finalUser = profRes.username;
              }

              this.state.signedIn = true;
              this.state.userId = uid || ('auth_' + btoa(cleanEmail).slice(0, 12));
              this.state.email = cleanEmail;
              this.state.username = finalUser;
              this.saveState();
              this.syncHeaderBadge();

              if (!hasActiveSession) {
                return {
                  ok: true,
                  message: `Account created for ${finalUser}! Check ${cleanEmail} if email confirmation is enabled — queued for Public 5v5.`
                };
              }
              return { ok: true, message: `Account created for ${finalUser}! Ready for Public 5v5.` };
            } else {
              const { data, error } = await this.client.auth.signInWithPassword({
                email: cleanEmail,
                password
              });
              if (error) {
                return { ok: false, message: `${error.message} (If new here, try Register tab.)` };
              }
              const uid = data.user?.id || null;
              this.state.signedIn = true;
              this.state.userId = uid;
              this.state.email = cleanEmail;
              if (data.user?.user_metadata?.username) {
                this.state.username = data.user.user_metadata.username;
              }

              if (uid) {
                await this.loadProfileFromSupabase(uid, true);
              }

              this.saveState();
              this.syncHeaderBadge();
              return { ok: true, message: `Signed in as ${this.state.username}` };
            }
          } catch (err) {
            return { ok: false, message: err?.message || 'Auth request failed' };
          }
        }

        const localName = await this.ensureUniqueUsername(rawUser, null);
        this.state.signedIn = true;
        this.state.userId = 'local_' + btoa(cleanEmail).slice(0, 10);
        this.state.email = cleanEmail;
        if (mode === 'register' || !this.state.username || this.state.username === 'Rookie_Siege') {
          this.state.username = localName;
        }
        this.saveState();
        this.syncHeaderBadge();
        return { ok: true, message: `Signed in (Local Siege Account): ${this.state.username}` };
      }

      async signOut() {
        if (this.client) {
          try {
            await this.client.auth.signOut();
          } catch (_e) {}
        }
        this.state.signedIn = false;
        this.state.userId = null;
        this.saveState();
        this.syncHeaderBadge();
      }

      async purchaseShopItem(shopItem) {
        if (!shopItem) return { ok: false, message: 'Invalid item' };
        if (this.state.siegeCoins < shopItem.price) {
          return { ok: false, message: 'Not enough Siege Coins!' };
        }

        if (shopItem.type === 'operator' && !this.state.ownedOperators.includes(shopItem.unlockKey)) {
          this.state.ownedOperators.push(shopItem.unlockKey);
        } else if (shopItem.type === 'weapon' && !this.state.ownedWeapons.includes(shopItem.unlockKey)) {
          this.state.ownedWeapons.push(shopItem.unlockKey);
        } else if (shopItem.type === 'outfit' && !this.state.ownedOutfits.includes(shopItem.unlockKey)) {
          this.state.ownedOutfits.push(shopItem.unlockKey);
        } else {
          return { ok: false, message: 'Item already owned' };
        }

        this.state.siegeCoins -= shopItem.price;
        this.saveState();
        await this.pushProfileToSupabase();
        return { ok: true, message: `Unlocked ${shopItem.name}!` };
      }

      async syncLoadoutToSupabase() {
        if (!this.client || !this.state.signedIn || !this.state.userId) return;
        if (String(this.state.userId).startsWith('local_') || String(this.state.userId).startsWith('auth_')) return;

        const lo = this.state.loadout;
        const { error } = await this.client.from('loadouts').upsert(
          {
            profile_id: this.state.userId,
            attack_operator: lo.attackOperator || lo.govOperator || 'scout',
            defense_operator: lo.defenseOperator || lo.insOperator || 'echo',
            primary_weapon: lo.primaryWeapon,
            secondary_weapon: lo.secondaryWeapon,
            grenade_1: lo.grenade1 || lo.govGadget || 'flash',
            grenade_2: lo.grenade2 || 'frag',
            defense_gadget: lo.defenseGadget || lo.insGadget || 'tripwire',
            outfit_key: lo.outfitKey,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'profile_id' }
        );
        if (error) console.warn('Loadout sync notice:', error.message);
      }

      async loadLoadoutFromSupabase(uid) {
        if (!this.client || !uid) return;
        const { data, error } = await this.client
          .from('loadouts')
          .select('*')
          .eq('profile_id', uid)
          .maybeSingle();
        if (error || !data) return;

        this.state.loadout = {
          ...this.state.loadout,
          attackOperator: data.attack_operator || data.gov_operator || this.state.loadout.attackOperator,
          defenseOperator: data.defense_operator || data.ins_operator || this.state.loadout.defenseOperator,
          govOperator: data.attack_operator || data.gov_operator || this.state.loadout.govOperator,
          insOperator: data.defense_operator || data.ins_operator || this.state.loadout.insOperator,
          primaryWeapon: data.primary_weapon || this.state.loadout.primaryWeapon,
          secondaryWeapon: data.secondary_weapon || this.state.loadout.secondaryWeapon,
          grenade1: data.grenade_1 || data.gov_gadget || this.state.loadout.grenade1,
          grenade2: data.grenade_2 || this.state.loadout.grenade2,
          defenseGadget: data.defense_gadget || data.ins_gadget || this.state.loadout.defenseGadget,
          insGadget: data.defense_gadget || data.ins_gadget || this.state.loadout.insGadget,
          outfitKey: data.outfit_key || this.state.loadout.outfitKey
        };
        this.saveState();
      }

      async applyMatchRewardsServerFirst({ matchId, won, kills, deaths, abilityUses, isMvp }) {
        const claimKey = `ys_reward_claimed_${matchId}`;
        if (matchId && localStorage.getItem(claimKey) === '1') {
          return { coinsEarned: 0, xpEarned: 0, duplicateBlocked: true };
        }

        const hasRemoteAuth =
          Boolean(this.client) &&
          Boolean(this.state.signedIn) &&
          Boolean(this.state.userId) &&
          !String(this.state.userId).startsWith('local_') &&
          !String(this.state.userId).startsWith('auth_');

        if (hasRemoteAuth) {
          try {
            const { data, error } = await this.client.functions.invoke('match-complete', {
              body: { matchId, won, kills, deaths, abilityUses, isMvp }
            });
            if (!error && data?.ok) {
              if (matchId) localStorage.setItem(claimKey, '1');
              if (data.profile) {
                this.state.siegeCoins = data.profile.siege_coins;
                this.state.xp = data.profile.xp;
                this.state.level = data.profile.level;
              }
              this.saveState();
              return {
                coinsEarned: Number(data.coinsAwarded) || 0,
                xpEarned: Number(data.xpAwarded) || 0,
                duplicateBlocked: false
              };
            }
          } catch (err) {
            console.warn('Edge function fallback to local/profile sync:', err);
          }
        }

        return this.applyMatchRewards({ matchId, won, kills, deaths, abilityUses, isMvp });
      }

      async applyMatchRewards({ matchId, won, kills, deaths, abilityUses, isMvp }) {
        const claimKey = `ys_reward_claimed_${matchId}`;
        if (matchId && localStorage.getItem(claimKey) === '1') {
          return { coinsEarned: 0, xpEarned: 0, duplicateBlocked: true };
        }
        if (matchId) localStorage.setItem(claimKey, '1');

        const safeKills = Math.max(0, Number(kills) || 0);
        const safeDeaths = Math.max(0, Number(deaths) || 0);
        const safeAbilities = Math.max(0, Number(abilityUses) || 0);
        const streakBonusCount = Math.floor(safeKills / 3);

        const coinsEarned =
          (won ? 100 : 25) +
          safeKills * 25 +
          safeAbilities * 5 +
          (isMvp ? 100 : 0) +
          streakBonusCount * 25;

        const xpEarned = (won ? 120 : 50) + safeKills * 20 + (isMvp ? 60 : 0);

        this.state.siegeCoins += coinsEarned;
        this.state.xp += xpEarned;
        this.state.level = Math.max(1, Math.floor(this.state.xp / 250) + 1);
        if (won) this.state.wins += 1;
        else this.state.losses += 1;
        this.state.kills += safeKills;
        this.state.deaths += safeDeaths;

        this.saveState();
        await this.pushProfileToSupabase();

        return { coinsEarned, xpEarned, duplicateBlocked: false };
      }

      async pushProfileToSupabase() {
        if (!this.client || !this.state.signedIn || !this.state.userId || String(this.state.userId).startsWith('local_') || String(this.state.userId).startsWith('auth_')) {
          return;
        }
        await this.upsertProfileSafely(this.state.userId, this.state.username);
      }

      getTodayUtcKey() {
        return new Date().toISOString().slice(0, 10);
      }

      async checkAndRunDailyChatReset() {
        const todayKey = this.getTodayUtcKey();
        if (this.state.lastChatDayKey !== todayKey) {
          this.state.chatMessages = [
            { sender: 'System', text: `Daily chat reset (${todayKey} UTC). Fresh comms channel active.`, scope: 'GLOBAL' }
          ];
          this.state.lastChatDayKey = todayKey;
          this.saveState();
        }
        if (this.client && this.state.signedIn && this.state.userId && !String(this.state.userId).startsWith('local_') && !String(this.state.userId).startsWith('auth_')) {
          try {
            await this.client.rpc('reset_chat_if_new_day');
            const startOfDayIso = `${todayKey}T00:00:00.000Z`;
            const { data: rows } = await this.client
              .from('messages')
              .select('sender_username, body, scope, created_at')
              .gte('created_at', startOfDayIso)
              .order('created_at', { ascending: true })
              .limit(40);
            if (Array.isArray(rows) && rows.length > 0) {
              this.state.chatMessages = rows.map((r) => ({
                sender: r.sender_username || 'Pilot',
                text: r.body,
                scope: r.scope || 'GLOBAL'
              }));
              this.saveState();
            }
          } catch (_e) {}
        }
      }

      async syncFriendsAndSquadFromSupabase() {
        await this.checkAndRunDailyChatReset();
        if (!this.client || !this.state.signedIn || !this.state.userId || String(this.state.userId).startsWith('local_') || String(this.state.userId).startsWith('auth_')) {
          return;
        }
        try {
          const uid = this.state.userId;
          const { data: friendRows } = await this.client
            .from('friends')
            .select('friend_id')
            .eq('profile_id', uid);
          const friendIds = (friendRows || []).map((r) => r.friend_id);
          if (friendIds.length > 0) {
            const { data: profiles } = await this.client
              .from('profiles')
              .select('id, username, online')
              .in('id', friendIds);
            this.state.friends = (profiles || []).map((p) => ({
              id: p.id,
              username: p.username,
              online: Boolean(p.online)
            }));
          }

          const { data: reqRows } = await this.client
            .from('friend_request')
            .select('id, sender_id, status')
            .eq('receiver_id', uid)
            .eq('status', 'pending');
          const senderIds = (reqRows || []).map((r) => r.sender_id);
          if (senderIds.length > 0) {
            const { data: senders } = await this.client
              .from('profiles')
              .select('id, username')
              .in('id', senderIds);
            const nameMap = new Map((senders || []).map((s) => [s.id, s.username]));
            this.state.incomingRequests = (reqRows || []).map((r) => ({
              id: r.id,
              senderId: r.sender_id,
              username: nameMap.get(r.sender_id) || 'Pilot'
            }));
          } else {
            this.state.incomingRequests = [];
          }

          const { data: invRows } = await this.client
            .from('squad_invites')
            .select('id, squad_id, inviter_id, status')
            .eq('invitee_id', uid)
            .eq('status', 'pending');
          this.state.squad = this.state.squad || { code: null, leader: null, members: [], invites: [] };
          this.state.squad.invites = invRows || [];
          this.saveState();
        } catch (_e) {}
      }

      async addOrRequestFriend(targetUsername) {
        const clean = (targetUsername || '').trim();
        if (!clean) return { ok: false, message: 'Enter a callsign first.' };
        if (clean.toLowerCase() === String(this.state.username || '').toLowerCase()) {
          return { ok: false, message: 'You cannot add yourself.' };
        }

        if (this.client && this.state.signedIn && this.state.userId && !String(this.state.userId).startsWith('local_') && !String(this.state.userId).startsWith('auth_')) {
          try {
            const { data: targetProf } = await this.client
              .from('profiles')
              .select('id, username, online')
              .ilike('username', clean)
              .maybeSingle();
            if (!targetProf) {
              return { ok: false, message: `No player named "${clean}" found in Supabase.` };
            }
            const { error } = await this.client
              .from('friend_request')
              .upsert({
                sender_id: this.state.userId,
                receiver_id: targetProf.id,
                status: 'pending'
              }, { onConflict: 'sender_id,receiver_id' });
            if (error) return { ok: false, message: error.message };
            return { ok: true, message: `Friend request sent to ${targetProf.username}!` };
          } catch (err) {
            return { ok: false, message: err?.message || 'Friend request failed.' };
          }
        }

        if (!this.state.friends.some((f) => f.username.toLowerCase() === clean.toLowerCase())) {
          this.state.friends.push({ username: clean, online: true });
          this.saveState();
          return { ok: true, message: `Added ${clean} to friends list.` };
        }
        return { ok: false, message: `${clean} is already a friend.` };
      }

      async acceptFriendRequest(reqItem) {
        if (!reqItem) return;
        const uname = typeof reqItem === 'string' ? reqItem : reqItem.username;
        if (this.client && reqItem.id && reqItem.senderId && this.state.userId) {
          try {
            await this.client
              .from('friend_request')
              .update({ status: 'accepted', responded_at: new Date().toISOString() })
              .eq('id', reqItem.id);
            await this.client.from('friends').upsert([
              { profile_id: this.state.userId, friend_id: reqItem.senderId },
              { profile_id: reqItem.senderId, friend_id: this.state.userId }
            ]);
            await this.syncFriendsAndSquadFromSupabase();
            return;
          } catch (_e) {}
        }
        this.state.incomingRequests = this.state.incomingRequests.filter((x) => (x.username || x) !== uname);
        if (!this.state.friends.some((f) => f.username === uname)) {
          this.state.friends.push({ username: uname, online: true });
        }
        this.saveState();
      }

      async sendChatMessage(text, scope = 'GLOBAL') {
        await this.checkAndRunDailyChatReset();
        const clean = (text || '').trim().slice(0, 160);
        if (!clean) return;
        const entry = { sender: this.state.username || 'Pilot', text: clean, scope };
        this.state.chatMessages.push(entry);
        if (this.state.chatMessages.length > 80) this.state.chatMessages.shift();
        this.saveState();

        if (this.client && this.state.signedIn && this.state.userId && !String(this.state.userId).startsWith('local_') && !String(this.state.userId).startsWith('auth_')) {
          try {
            await this.client.from('messages').insert({
              sender_id: this.state.userId,
              sender_username: entry.sender,
              scope: scope,
              body: clean
            });
          } catch (_e) {}
        }

        if (this.realtimeChannel) {
          try {
            this.realtimeChannel.send({
              type: 'broadcast',
              event: 'chat_msg',
              payload: entry
            });
          } catch (_e) {}
        }
        renderChatFeeds();
      }
    }
