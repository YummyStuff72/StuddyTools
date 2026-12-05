// =======================================================================
    // 6. MAIN GAME ENGINE
    // =======================================================================
    class SiegeGameEngine {
      constructor(accountMgr, audioMgr) {
        this.account = accountMgr;
        this.audio = audioMgr;
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');

        this.mode = null;
        this.running = false;
        this.lastFrameTime = 0;
        this.elapsed = 0;

        this.viewW = window.innerWidth;
        this.viewH = window.innerHeight;
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);

        this.camera = { x: 670, y: 570, shake: 0, floorView: 0, manualFloorOverride: null };
        this.keys = new Set();
        this.mouse = { sx: this.viewW / 2, sy: this.viewH / 2, wx: 670, wy: 570, down: false };
        this.semiShotConsumed = false;

        this.openings = [];
        this.barriers = [];
        this.tripwires = [];
        this.bpCameras = [];
        this.drones = [];
        this.controlledDroneId = null;
        this.grenades = [];
        this.smokes = [];
        this.bullets = [];
        this.markers = [];
        this.particles = [];
        this.rangeTargets = [];

        this.matchId = null;
        this.govScore = 0;
        this.insScore = 0;
        this.roundNum = 1;
        this.phase = 'COMBAT';
        this.phaseTimer = 180;
        this.diffuser = {
          planted: false,
          plantingProgress: 0,
          defusingProgress: 0,
          x: BOMB_SITES.A.x,
          y: BOMB_SITES.A.y,
          floor: 0,
          detonationTimer: 45
        };

        this.combatants = [];
        this.player = null;
        this.spectateIndex = 0;
        this.floorCooldown = 0;

        this.bindEvents();
        this.resize();
      }

      getFactionRole(faction, roundNumber = this.roundNum) {
        const swapped = Math.floor((Math.max(1, roundNumber) - 1) / 2) % 2 === 1;
        if (faction === 'GOV') return swapped ? 'DEF' : 'ATK';
        return swapped ? 'ATK' : 'DEF';
      }

      getAttackingFaction(roundNumber = this.roundNum) {
        return this.getFactionRole('GOV', roundNumber) === 'ATK' ? 'GOV' : 'INS';
      }

      getDefendingFaction(roundNumber = this.roundNum) {
        return this.getFactionRole('GOV', roundNumber) === 'DEF' ? 'GOV' : 'INS';
      }

      resolveOperatorForRole(requestedOpKey, role, fallbackPool = ['echo', 'gorilla', 'doc']) {
        const op = OPERATORS[requestedOpKey];
        if (role === 'DEF') {
          if (op && op.roleType === 'defense') return op.key;
          for (const candidate of fallbackPool) {
            if (OPERATORS[candidate]?.roleType === 'defense') return candidate;
          }
          return 'echo';
        }
        return op ? op.key : 'scout';
      }

      bindEvents() {
        window.addEventListener('resize', () => this.resize());

        window.addEventListener('keydown', (e) => {
          if (!this.running || !this.player) return;
          if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
            if (document.activeElement?.tagName !== 'INPUT') e.preventDefault();
          }
          this.keys.add(e.code);

          const kb = { ...DEFAULT_KEYBINDS, ...(this.account.state.settings.keybinds || {}) };
          const reloadCode = kb.reload || this.account.state.settings.reloadKey || 'KeyR';
          if (e.code === reloadCode) {
            this.startReload(this.player);
          } else if (e.code === (kb.primary || 'Digit1')) {
            this.switchWeapon(this.player, 'primary');
          } else if (e.code === (kb.secondary || 'Digit2')) {
            this.switchWeapon(this.player, 'secondary');
          } else if (e.code === (kb.grenade1 || 'Digit3')) {
            this.useOrThrowGadget(this.player, 1);
          } else if (e.code === (kb.grenade2 || 'Digit6')) {
            this.useOrThrowGadget(this.player, 2);
          } else if (e.code === (kb.pingTeam || 'Digit4')) {
            this.placeMarker(this.player, 'team');
          } else if (e.code === (kb.pingDanger || 'Digit5')) {
            this.placeMarker(this.player, 'danger');
          } else if (e.code === (kb.ability || 'Space')) {
            this.activateOperatorAbility(this.player);
          } else if (e.code === (kb.vaultOrStairs || 'KeyV')) {
            this.handleTraversalAction(this.player);
          } else if (e.code === (kb.droneControl || 'KeyC') && this.player.opKey === 'scout') {
            const drone = this.drones.find((d) => d.id === this.controlledDroneId && d.hp > 0);
            this.controlledDroneId = drone ? null : (this.drones.find((d) => d.ownerId === this.player.id && d.hp > 0)?.id || null);
            showToast(this.controlledDroneId ? 'Drone control active — WASD to drive, mouse to steer. Press C to return.' : 'Operator control restored.', 'info');
          } else if (e.code === (kb.melee || 'KeyQ') || e.code === 'KeyE') {
            this.performMelee(this.player);
          } else if (e.code === (kb.barrier || 'KeyB') && this.getFactionRole(this.player.faction) === 'DEF' && this.mode !== 'gun_range') {
            this.placeDefenderBarrier(this.player);
          }
        });

        window.addEventListener('keyup', (e) => {
          this.keys.delete(e.code);
        });

        this.canvas.addEventListener('mousemove', (e) => {
          const rect = this.canvas.getBoundingClientRect();
          this.mouse.sx = e.clientX - rect.left;
          this.mouse.sy = e.clientY - rect.top;
          this.updateMouseWorld();
        });

        this.canvas.addEventListener('mousedown', (e) => {
          this.audio.ensure();
          if (e.button === 0) {
            this.mouse.down = true;
            this.semiShotConsumed = false;
          }
        });

        window.addEventListener('mouseup', (e) => {
          if (e.button === 0) {
            this.mouse.down = false;
            this.semiShotConsumed = false;
          }
        });
      }

      resize() {
        this.viewW = window.innerWidth;
        this.viewH = window.innerHeight;
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.width = Math.floor(this.viewW * this.dpr);
        this.canvas.height = Math.floor(this.viewH * this.dpr);
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.updateMouseWorld();
      }

      updateMouseWorld() {
        this.mouse.wx = this.mouse.sx + (this.camera.x - this.viewW / 2);
        this.mouse.wy = this.mouse.sy + (this.camera.y - this.viewH / 2);
      }

      startSession(mode, presetRoster = null) {
        this.mode = mode;
        this.running = true;
        this.matchId = 'match_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
        this.govScore = 0;
        this.insScore = 0;
        this.roundNum = 1;
        this.camera.manualFloorOverride = null;

        this.setupRound(1, presetRoster);

        document.getElementById('mainMenuScreen').classList.add('hidden');
        document.getElementById('gameSelectModal').classList.add('hidden');
        document.getElementById('matchmakingModal').classList.add('hidden');
        document.getElementById('matchEndModal').classList.add('hidden');
        document.getElementById('inGameHud').classList.remove('hidden');

        this.resize();
        showToast(
          mode === 'gun_range' ? 'Gun Range active — Test Revolver (1 shot/hold), Disposable Gun, Heatgun (wall-pierce) & Echo' :
          mode === 'bot_match' ? 'Bot Match started — Defense enforces a Defense operator; bots defuse/defend planted bomb' :
          '5v5 Public Match started — Gov Forces vs Insurgents!',
          'success'
        );
      }

      stopSession() {
        this.running = false;
        this.mouse.down = false;
        this.semiShotConsumed = false;
        document.getElementById('inGameHud').classList.add('hidden');
        document.getElementById('mainMenuScreen').classList.remove('hidden');
        refreshLobbyUI();
      }

      setupRound(roundNumber, presetRoster = null) {
        this.roundNum = roundNumber;
        this.openings = createInitialOpenings();
        this.barriers = [];
        this.tripwires = [];
        this.bpCameras = [];
        this.drones = [];
        this.controlledDroneId = null;
        this.grenades = [];
        this.smokes = [];
        this.bullets = [];
        this.markers = [];
        this.particles = [];
        this.rangeTargets = [];
        this.diffuser = {
          planted: false,
          plantingProgress: 0,
          defusingProgress: 0,
          x: BOMB_SITES.A.x,
          y: BOMB_SITES.A.y,
          floor: 0,
          detonationTimer: 45
        };

        if (this.mode === 'gun_range') {
          this.phase = 'COMBAT';
          this.phaseTimer = 9999;
          this.rangeTargets = [
            { x: 340, y: 220, floor: 0, r: 18, hp: 60, maxHp: 60, respawn: 0 },
            { x: 420, y: 310, floor: 0, r: 18, hp: 60, maxHp: 60, respawn: 0 },
            { x: 640, y: 540, floor: 0, r: 20, hp: 80, maxHp: 80, respawn: 0 },
            { x: 820, y: 260, floor: 1, r: 18, hp: 60, maxHp: 60, respawn: 0 }
          ];
        } else {
          this.phase = 'PREP';
          this.phaseTimer = 45;
          this.rangeTargets = [];
        }

        const playerFaction = 'GOV';
        const playerRole = this.getFactionRole(playerFaction, roundNumber);

        const previousPlayer = this.player;
        const carriedStats = (previousPlayer && roundNumber > 1)
          ? {
              kills: Math.min(20, previousPlayer.kills || 0),
              deaths: Math.min(10, previousPlayer.deaths || 0),
              abilityUses: Math.min(40, previousPlayer.abilityUses || 0)
            }
          : { kills: 0, deaths: 0, abilityUses: 0 };

        this.combatants = [];
        const lo = this.account.state.loadout;
        const rawPlayerOpKey = playerRole === 'ATK' ? (lo.attackOperator || lo.govOperator || 'scout') : (lo.defenseOperator || lo.insOperator || 'echo');
        const playerOpKey = this.resolveOperatorForRole(rawPlayerOpKey, playerRole);
        if (playerRole === 'DEF' && rawPlayerOpKey !== playerOpKey) {
          showToast(`Defense role requires a Defense operator — switched to ${OPERATORS[playerOpKey].name}`, 'info');
        }
        const playerGadgetKey = playerFaction === 'GOV' ? (lo.grenade1 || lo.govGadget) : (lo.defenseGadget || lo.insGadget || lo.grenade1);

        const pEntity = this.createCombatant({
          id: 'player_1',
          name: this.account.state.username || 'Rookie_Siege',
          faction: playerFaction,
          role: playerRole,
          isPlayer: true,
          isBot: false,
          opKey: playerOpKey,
          primaryKey: lo.primaryWeapon,
          secondaryKey: lo.secondaryWeapon,
          gadgetKey: playerGadgetKey,
          outfitKey: lo.outfitKey,
          kills: carriedStats.kills,
          deaths: carriedStats.deaths,
          abilityUses: carriedStats.abilityUses
        });
        this.player = pEntity;
        this.combatants.push(pEntity);

        if (this.mode === 'bot_match' || this.mode === 'public_5v5') {
          const totalPerFaction = 5;
          const defPool = ['echo', 'gorilla', 'doc'];
          const atkPool = ['scout', 'medic', 'breacher'];
          const wpnPool = ['scar_ar', 'p90_smg', 'revolver', 'sniper', 'disposable_gun', 'minigun', 'heatgun'];

          for (const faction of ['GOV', 'INS']) {
            const role = this.getFactionRole(faction, roundNumber);
            const pool = role === 'DEF' ? defPool : atkPool;
            const usedOps = new Set(faction === playerFaction ? [playerOpKey] : []);
            const needed = faction === playerFaction ? totalPerFaction - 1 : totalPerFaction;

            for (let i = 0; i < needed; i++) {
              const candidate = pool.find((k) => !usedOps.has(k)) || pool[(i + roundNumber) % pool.length];
              const chosenOp = this.resolveOperatorForRole(candidate, role, defPool);
              usedOps.add(chosenOp);
              const bot = this.createCombatant({
                id: `${faction}_bot_${i}`,
                name: `${faction}_Bot_${i + 1}`,
                faction,
                role,
                isPlayer: false,
                isBot: true,
                opKey: chosenOp,
                primaryKey: wpnPool[(i + roundNumber) % wpnPool.length],
                secondaryKey: 'revolver',
                gadgetKey: role === 'ATK' ? 'frag' : (chosenOp === 'gorilla' ? 'tripwire' : 'smoke'),
                outfitKey: 'gold_vanguard'
              });
              this.combatants.push(bot);
            }
          }
        }

        this.camera.floorView = this.player.floor;
        this.camera.x = this.player.x;
        this.camera.y = this.player.y;
      }

      createCombatant({ id, name, faction, role, isPlayer, isBot, opKey, primaryKey, secondaryKey, gadgetKey, outfitKey, kills = 0, deaths = 0, abilityUses = 0 }) {
        const safeOpKey = this.resolveOperatorForRole(opKey, role);
        const op = OPERATORS[safeOpKey] || OPERATORS.scout;
        const hc = HEALTH_CLASSES[op.healthClass] || HEALTH_CLASSES.medium;
        const pri = WEAPONS[primaryKey] || WEAPONS.scar_ar;
        const sec = WEAPONS[secondaryKey] || WEAPONS.revolver;

        const spawnX = role === 'ATK'
          ? 735 + (Math.random() - 0.5) * 90
          : (Math.random() < 0.5 ? BOMB_SITES.A.x + 55 : BOMB_SITES.B.x - 55);
        const spawnY = role === 'ATK'
          ? 1060 + (Math.random() - 0.5) * 10
          : (Math.random() < 0.5 ? BOMB_SITES.A.y + 45 : BOMB_SITES.B.y + 45);

        const grenadesCount = typeof op.grenades === 'number'
          ? op.grenades
          : (gadgetKey === 'tripwire' ? 5 : 2);

        return {
          id,
          name,
          faction,
          role,
          isPlayer,
          isBot,
          opKey: op.key,
          outfitKey: outfitKey || 'gold_vanguard',
          hp: hc.hp,
          maxHp: hc.hp,
          speed: typeof op.customSpeed === 'number' ? op.customSpeed : hc.speed,
          radius: 14,
          x: spawnX,
          y: spawnY,
          vx: 0,
          vy: 0,
          aim: role === 'ATK' ? -Math.PI / 2 : Math.PI / 2,
          floor: 0,
          alive: true,
          activeSlot: 'primary',
          primaryKey: pri.key,
          secondaryKey: sec.key,
          gadgetKey: gadgetKey || (role === 'ATK' ? 'flash' : 'tripwire'),
          magPrimary: pri.magSize,
          magSecondary: sec.magSize,
          depletedPrimary: false,
          depletedSecondary: false,
          fireCooldown: 0,
          reloading: false,
          reloadTimer: 0,
          abilityCharges: op.key === 'medic' ? 3 : op.key === 'gorilla' ? 5 : 2,
          gadgetCharges: grenadesCount,
          echoPulseTimer: 0,
          markedTimer: 0,
          flashTimer: 0,
          slowTimer: 0,
          kills,
          deaths,
          abilityUses,
          aiTimer: 0.25 + Math.random() * 0.4,
          aiTargetX: BOMB_SITES.A.x,
          aiTargetY: BOMB_SITES.A.y,
          aiPath: [],
          aiPathTargetKey: ''
        };
      }

      getActiveWeapon(c) {
        if (c.activeSlot === 'secondary') return WEAPONS[c.secondaryKey] || WEAPONS.revolver;
        return WEAPONS[c.primaryKey] || WEAPONS.scar_ar;
      }

      getCurrentMag(c) {
        return c.activeSlot === 'secondary' ? c.magSecondary : c.magPrimary;
      }

      setCurrentMag(c, val) {
        if (c.activeSlot === 'secondary') c.magSecondary = val;
        else c.magPrimary = val;
      }

      isSlotDepleted(c, slot = c.activeSlot) {
        if (slot === 'secondary') return Boolean(c.depletedSecondary);
        if (slot === 'primary') return Boolean(c.depletedPrimary);
        return false;
      }

      markSlotDepleted(c) {
        if (c.activeSlot === 'secondary') c.depletedSecondary = true;
        else c.depletedPrimary = true;
      }

      switchWeapon(c, slot) {
        if (!c || !c.alive) return;
        if (c.reloading) {
          c.reloading = false;
          c.reloadTimer = 0;
          if (c.isPlayer) showToast('Reload interrupted', 'info');
        }
        c.activeSlot = slot;
        if (c.isPlayer) this.audio.tone(520, 0.05, 'triangle', 0.05);
      }

      startReload(c) {
        if (!c || !c.alive || c.reloading) return;
        if (c.activeSlot === 'gadget') {
          this.switchWeapon(c, 'primary');
          return;
        }
        const wpn = this.getActiveWeapon(c);
        if (wpn.singleUse || this.isSlotDepleted(c)) {
          if (c.isPlayer) showToast(`${wpn.name} is single-use and cannot be reloaded`, 'warn');
          return;
        }
        const curMag = this.getCurrentMag(c);
        if (curMag >= wpn.magSize) return;
        c.reloading = true;
        c.reloadTimer = wpn.reloadTime;
        if (c.isPlayer) showToast(`Reloading ${wpn.name}...`, 'info');
      }

      handleTraversalAction(c) {
        if (!c || !c.alive) return;

        for (const op of this.openings) {
          if (op.floor === c.floor && op.kind === 'window') {
            const cx = op.x + op.w / 2;
            const cy = op.y + op.h / 2;
            if (Math.hypot(c.x - cx, c.y - cy) < 52) {
              const vaultAng = Math.atan2(cy - c.y, cx - c.x);
              this.moveWithCollision(c, Math.cos(vaultAng) * 52 * 16, Math.sin(vaultAng) * 52 * 16, 0.06);
              this.spawnParticles(c.floor, c.x, c.y, '#facc15', 10);
              if (c.isPlayer) showToast('Vaulted through window!', 'success');
              return;
            }
          }
        }

        const st = c.floor === 0 ? STAIR_CONNECTOR.f0Zone : STAIR_CONNECTOR.f1Zone;
        if (Math.hypot(c.x - st.x, c.y - st.y) < st.radius + 18 && this.floorCooldown <= 0) {
          c.floor = c.floor === 0 ? 1 : 0;
          const dest = c.floor === 1 ? STAIR_CONNECTOR.f1Zone : STAIR_CONNECTOR.f0Zone;
          c.x = dest.x;
          c.y = dest.y;
          c.aiPath = [];
          this.floorCooldown = 0.45;
          if (c.isPlayer) {
            this.camera.manualFloorOverride = null;
            this.camera.floorView = c.floor;
            showToast(`Moved to ${c.floor === 1 ? 'Second Floor' : 'Ground Floor'}`, 'info');
          }
        }
      }

      triggerEchoMarkerPulse(echoUnit) {
        const op = OPERATORS.echo;
        const duration = op.markerDuration || 4.5;
        let markedCount = 0;
        for (const target of this.combatants) {
          if (target.alive && target.faction !== echoUnit.faction) {
            target.markedTimer = Math.max(target.markedTimer || 0, duration);
            this.markers.push({
              floor: target.floor,
              x: target.x,
              y: target.y,
              kind: 'danger',
              life: duration
            });
            markedCount += 1;
          }
        }
        if (markedCount > 0) {
          this.audio.tone(820, 0.12, 'sine', 0.06);
          if (echoUnit.isPlayer) {
            showToast(`Echo Pulse placed red markers on ${markedCount} enemies!`, 'warn');
          }
        }
      }

      activateOperatorAbility(c) {
        if (!c || !c.alive) return;

        if (c.opKey === 'echo') {
          this.triggerEchoMarkerPulse(c);
          c.abilityUses += 1;
          return;
        }

        if (c.opKey === 'scout') {
          const existing = this.drones.find((d) => d.ownerId === c.id && d.hp > 0);
          if (!existing) {
            const drone = {
              id: 'drone_' + c.id + '_' + Date.now(),
              floor: c.floor,
              x: c.x + Math.cos(c.aim) * 24,
              y: c.y + Math.sin(c.aim) * 24,
              vx: 0,
              vy: 0,
              aim: c.aim,
              hp: 1,
              radius: 8,
              ownerId: c.id,
              faction: c.faction
            };
            this.drones.push(drone);
            if (c.isPlayer) this.controlledDroneId = drone.id;
            c.abilityUses += 1;
            this.audio.tone(740, 0.1, 'sine', 0.06);
            if (c.isPlayer) showToast('Scouting Drone deployed (1 HP)', 'success');
          } else {
            this.placeMarker(c, 'team');
            if (c.isPlayer) showToast('Drone pinged sector', 'info');
          }
        } else if (c.opKey === 'medic') {
          if (c.abilityCharges <= 0) {
            if (c.isPlayer) showToast('No Medic self-heals remaining (max 3)', 'warn');
            return;
          }
          if (c.hp >= c.maxHp) {
            if (c.isPlayer) showToast('Hull already at max HP', 'info');
            return;
          }
          c.abilityCharges -= 1;
          c.abilityUses += 1;
          c.hp = Math.min(c.maxHp, c.hp + 15);
          this.spawnParticles(c.floor, c.x, c.y, '#34d399', 14);
          this.audio.tone(520, 0.14, 'triangle', 0.08);
          if (c.isPlayer) showToast(`Medic Injector: +15 HP (${c.abilityCharges} left)`, 'success');
        } else if (c.opKey === 'breacher') {
          c.abilityUses += 1;
          this.moveWithCollision(c, Math.cos(c.aim) * 320, Math.sin(c.aim) * 320, 0.14);
          this.audio.tone(240, 0.12, 'square', 0.07);
          if (c.isPlayer) showToast('Breacher Blast Plating active (-50% blast dmg)', 'info');
        } else if (c.opKey === 'gorilla') {
          const placedTrip = this.tryPlaceTripwire(c);
          if (!placedTrip) {
            this.bpCameras.push({
              id: 'cam_' + Date.now(),
              floor: c.floor,
              x: c.x + Math.cos(c.aim) * 22,
              y: c.y + Math.sin(c.aim) * 22,
              ownerFaction: c.faction,
              active: true
            });
            c.abilityUses += 1;
            if (c.isPlayer) showToast('Bulletproof Camera deployed (bullet-immune)', 'success');
          }
        } else if (c.opKey === 'doc') {
          const fallen = this.combatants.find((m) => m.faction === c.faction && m.id !== c.id && !m.alive);
          if (fallen) {
            fallen.alive = true;
            fallen.hp = 60;
            fallen.floor = c.floor;
            fallen.x = c.x + 22;
            fallen.y = c.y + 14;
            c.abilityUses += 1;
            this.spawnParticles(c.floor, fallen.x, fallen.y, '#38bdf8', 16);
            this.audio.tone(660, 0.16, 'triangle', 0.08);
            if (c.isPlayer) showToast(`Doc revived ${fallen.name}!`, 'success');
          } else if (c.isPlayer) {
            showToast('No fallen teammate to revive', 'info');
          }
        }
      }

      tryPlaceTripwire(c) {
        if (c.abilityCharges <= 0) return false;
        for (const op of this.openings) {
          if (op.floor === c.floor) {
            const cx = op.x + op.w / 2;
            const cy = op.y + op.h / 2;
            if (Math.hypot(c.x - cx, c.y - cy) < 65) {
              const isHoriz = op.w > op.h;
              this.tripwires.push({
                id: 'trip_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
                floor: c.floor,
                x1: isHoriz ? op.x : cx,
                y1: isHoriz ? cy : op.y,
                x2: isHoriz ? op.x + op.w : cx,
                y2: isHoriz ? cy : op.y + op.h,
                ownerFaction: c.faction,
                armed: true
              });
              c.abilityCharges -= 1;
              c.abilityUses += 1;
              this.audio.tone(880, 0.07, 'sine', 0.06);
              if (c.isPlayer) showToast(`Tripwire armed (${c.abilityCharges} left)`, 'success');
              return true;
            }
          }
        }
        return false;
      }

      placeDefenderBarrier(c) {
        if (!c || !c.alive || c.role !== 'DEF') return;
        for (const op of this.openings) {
          if (op.floor === c.floor) {
            const cx = op.x + op.w / 2;
            const cy = op.y + op.h / 2;
            if (Math.hypot(c.x - cx, c.y - cy) < 68) {
              const exists = this.barriers.some((b) => b.openingId === op.id && b.hp > 0);
              if (!exists) {
                this.barriers.push({
                  id: 'bar_' + op.id,
                  openingId: op.id,
                  floor: op.floor,
                  x: op.x,
                  y: op.y,
                  w: op.w,
                  h: op.h,
                  hp: 100
                });
                c.abilityUses += 1;
                this.audio.tone(300, 0.1, 'triangle', 0.07);
                if (c.isPlayer) showToast('Barrier placed (blocks move & vision; melee/grenade breaks)', 'success');
                return;
              }
            }
          }
        }
        if (c.isPlayer) showToast('Move closer to an open door or window to place barrier', 'warn');
      }

      performMelee(c) {
        if (!c || !c.alive) return;
        if (c.reloading) {
          c.reloading = false;
          c.reloadTimer = 0;
        }
        const mx = c.x + Math.cos(c.aim) * 32;
        const my = c.y + Math.sin(c.aim) * 32;
        this.spawnParticles(c.floor, mx, my, '#facc15', 8);
        this.audio.tone(210, 0.08, 'square', 0.07);

        for (let i = this.barriers.length - 1; i >= 0; i--) {
          const b = this.barriers[i];
          if (b.floor === c.floor && rectCircleCollides(b, mx, my, 24)) {
            this.barriers.splice(i, 1);
            this.spawnParticles(c.floor, b.x + b.w / 2, b.y + b.h / 2, '#f59e0b', 14);
            if (c.isPlayer) showToast('Barrier smashed with melee!', 'success');
          }
        }

        for (const other of this.combatants) {
          if (other.alive && other.floor === c.floor && other.faction !== c.faction) {
            if (Math.hypot(other.x - mx, other.y - my) < 34) {
              this.damageCombatant(other, 45, c, false);
            }
          }
        }
      }

      useOrThrowGadget(c, slotNum = 1) {
        if (!c || !c.alive) return;
        const lo = this.account.state.loadout || {};
        const selectedGrenade = slotNum === 2
          ? (lo.grenade2 || 'frag')
          : (lo.grenade1 || c.gadgetKey || 'flash');
        const gKey = c.role === 'DEF' && slotNum === 1 && !lo.grenade1
          ? (c.gadgetKey || selectedGrenade)
          : selectedGrenade;

        if (gKey === 'bp_cam') {
          this.bpCameras.push({
            id: 'cam_' + Date.now(),
            floor: c.floor,
            x: c.x + Math.cos(c.aim) * 22,
            y: c.y + Math.sin(c.aim) * 22,
            ownerFaction: c.faction,
            active: true
          });
          c.abilityUses += 1;
          if (c.isPlayer) showToast('Bulletproof Camera deployed', 'success');
          return;
        }

        if (gKey === 'tripwire') {
          this.tryPlaceTripwire(c);
          return;
        }

        if (c.gadgetCharges <= 0) {
          if (c.isPlayer) showToast('No grenades available for this operator', 'warn');
          return;
        }
        c.gadgetCharges -= 1;
        c.abilityUses += 1;

        this.grenades.push({
          kind: gKey,
          floor: c.floor,
          x: c.x + Math.cos(c.aim) * 20,
          y: c.y + Math.sin(c.aim) * 20,
          vx: Math.cos(c.aim) * 390,
          vy: Math.sin(c.aim) * 390,
          fuse: 1.25,
          ownerId: c.id,
          faction: c.faction,
          radius: 7
        });
        if (c.isPlayer) {
          showToast(`Threw ${GRENADE_OPTIONS[gKey]?.name || gKey} (${c.gadgetCharges} left)`, 'info');
        }
      }

      placeMarker(c, kind) {
        if (!c || !c.alive) return;
        this.markers.push({
          floor: c.floor,
          x: c.isPlayer ? this.mouse.wx : c.x + Math.cos(c.aim) * 90,
          y: c.isPlayer ? this.mouse.wy : c.y + Math.sin(c.aim) * 90,
          kind,
          life: 6.0
        });
        if (c.isPlayer) {
          showToast(kind === 'danger' ? 'Red danger marker placed' : 'Team marker placed', kind === 'danger' ? 'warn' : 'info');
        }
      }

      interactDiffuser(c, dt = 0, isPlayerInput = false) {
        if (!c || !c.alive || this.mode === 'gun_range' || this.phase !== 'COMBAT') return;

        if (c.role === 'ATK' && !this.diffuser.planted && c.floor === 0) {
          const nearA = Math.hypot(c.x - BOMB_SITES.A.x, c.y - BOMB_SITES.A.y) <= BOMB_SITES.A.radius + 25;
          const nearB = Math.hypot(c.x - BOMB_SITES.B.x, c.y - BOMB_SITES.B.y) <= BOMB_SITES.B.radius + 25;
          if (nearA || nearB) {
            this.diffuser.x = nearA ? BOMB_SITES.A.x : BOMB_SITES.B.x;
            this.diffuser.y = nearA ? BOMB_SITES.A.y : BOMB_SITES.B.y;
            this.diffuser.plantingProgress += dt;
            if (this.diffuser.plantingProgress >= 7.0) {
              this.diffuser.planted = true;
              this.diffuser.detonationTimer = 45;
              showToast(`DIFFUSER PLANTED at ${nearA ? 'Site A' : 'Site B'}! 45s to detonation!`, 'warn');
            } else if (isPlayerInput) {
              showToast(`Planting diffuser... ${this.diffuser.plantingProgress.toFixed(1)}s / 7.0s`, 'info');
            }
          }
        }

        if (c.role === 'DEF' && this.diffuser.planted && c.floor === this.diffuser.floor) {
          if (Math.hypot(c.x - this.diffuser.x, c.y - this.diffuser.y) <= 55) {
            this.diffuser.defusingProgress += dt;
            if (this.diffuser.defusingProgress >= 5.0) {
              this.finishRound('DEF', 'Diffuser disabled by Defenders');
            } else if (isPlayerInput) {
              showToast(`Disabling diffuser... ${this.diffuser.defusingProgress.toFixed(1)}s`, 'info');
            }
          }
        }
      }

      fireWeapon(c) {
        if (!c || !c.alive || c.reloading || c.fireCooldown > 0) return;
        const wpn = this.getActiveWeapon(c);
        const mag = this.getCurrentMag(c);

        if (c.isPlayer && wpn.fireMode === 'semi') {
          if (this.semiShotConsumed) return;
          this.semiShotConsumed = true;
        }

        if (mag <= 0) {
          if (wpn.singleUse || this.isSlotDepleted(c)) {
            this.markSlotDepleted(c);
            if (c.isPlayer) showToast(`${wpn.name} is empty and cannot be reloaded`, 'warn');
          } else {
            this.startReload(c);
          }
          return;
        }

        const nextMag = mag - 1;
        this.setCurrentMag(c, nextMag);
        c.fireCooldown = wpn.fireInterval;

        if (nextMag <= 0 && wpn.singleUse) {
          this.markSlotDepleted(c);
          if (c.isPlayer) showToast(`${wpn.name} spent — single-use weapon cannot reload`, 'warn');
        }

        for (let p = 0; p < wpn.pellets; p++) {
          const jitter = (Math.random() - 0.5) * wpn.spread;
          const ang = c.aim + jitter;
          this.bullets.push({
            floor: c.floor,
            x: c.x + Math.cos(ang) * (c.radius + 8),
            y: c.y + Math.sin(ang) * (c.radius + 8),
            vx: Math.cos(ang) * wpn.bulletSpeed,
            vy: Math.sin(ang) * wpn.bulletSpeed,
            damage: wpn.damage,
            piercesWalls: Boolean(wpn.piercesWalls),
            hitWallsSet: new Set(),
            life: 0.9,
            ownerId: c.id,
            faction: c.faction
          });
        }

        c.aim += (Math.random() - 0.5) * wpn.recoilKick;

        if (c.isPlayer) {
          this.audio.shoot(wpn.key);
          this.camera.shake = Math.max(this.camera.shake, (wpn.key === 'pump_shotgun' || wpn.key === 'sniper') ? 9 : 3);
        }
      }

      damageCombatant(target, rawDmg, attacker, isBlastOrTrap = false) {
        if (!target || !target.alive) return;
        let dmg = rawDmg;
        if (target.opKey === 'breacher' && isBlastOrTrap) {
          dmg = dmg * 0.5;
        }

        target.hp -= dmg;
        this.spawnParticles(target.floor, target.x, target.y, '#ef4444', 6);

        if (target.hp <= 0) {
          target.hp = 0;
          target.alive = false;
          target.deaths += 1;
          if (attacker && attacker.id !== target.id) {
            attacker.kills += 1;
            if (attacker.isPlayer) {
              showToast(`Eliminated ${target.name}`, 'success');
            }
          }
          this.spawnParticles(target.floor, target.x, target.y, '#facc15', 18);
          this.checkRoundElimination();
        }
      }

      checkRoundElimination() {
        if (this.mode === 'gun_range' || this.phase !== 'COMBAT') return;
        const atkAlive = this.combatants.filter((c) => c.role === 'ATK' && c.alive).length;
        const defAlive = this.combatants.filter((c) => c.role === 'DEF' && c.alive).length;

        if (defAlive === 0) {
          this.finishRound('ATK', 'All Defenders eliminated');
        } else if (atkAlive === 0 && !this.diffuser.planted) {
          this.finishRound('DEF', 'All Attackers eliminated');
        }
      }

      finishRound(winningRole, reason) {
        if (this.phase === 'POST_ROUND') return;
        this.phase = 'POST_ROUND';

        const winningFaction = winningRole === 'ATK'
          ? this.getAttackingFaction(this.roundNum)
          : this.getDefendingFaction(this.roundNum);

        if (winningFaction === 'GOV') this.govScore += 1;
        else this.insScore += 1;

        const factionLabel = winningFaction === 'GOV' ? 'Gov Forces' : 'Insurgents';
        const nextRound = this.roundNum + 1;
        const willSwapNext = nextRound <= 5 && (this.getFactionRole('GOV', nextRound) !== this.getFactionRole('GOV', this.roundNum));

        showToast(
          `Round ${this.roundNum} won by ${factionLabel} (${winningRole}) — ${reason}${willSwapNext ? ' • Roles swap next round!' : ''}`,
          'warn'
        );

        if (this.govScore >= 3 || this.insScore >= 3) {
          const matchWinnerFaction = this.govScore >= 3 ? 'GOV' : 'INS';
          setTimeout(() => this.concludeMatch(matchWinnerFaction, reason), 900);
        } else {
          setTimeout(() => {
            if (this.running) this.setupRound(nextRound);
          }, 1600);
        }
      }

      async concludeMatch(winnerFaction, reason) {
        this.running = false;
        this.mouse.down = false;
        this.semiShotConsumed = false;
        document.getElementById('inGameHud').classList.add('hidden');

        let mvp = this.combatants[0] || this.player;
        let bestRatio = -1;
        for (const c of this.combatants) {
          const ratio = (c.kills + 0.5) / Math.max(1, c.deaths);
          if (ratio > bestRatio) {
            bestRatio = ratio;
            mvp = c;
          }
        }

        const p = this.player || { kills: 0, deaths: 0, abilityUses: 0, faction: 'GOV' };
        const won = p.faction === winnerFaction;
        const isMvp = mvp && mvp.id === p.id;

        const rewardRes = await this.account.applyMatchRewardsServerFirst({
          matchId: this.matchId,
          won,
          kills: p.kills,
          deaths: p.deaths,
          abilityUses: p.abilityUses,
          isMvp
        });

        const winnerName = winnerFaction === 'GOV' ? 'Gov Forces' : 'Insurgents';
        document.getElementById('endResultBanner').textContent = won ? 'VICTORY!' : 'DEFEAT';
        document.getElementById('endReasonSub').textContent = `${winnerName} won ${this.govScore}:${this.insScore} (${reason})`;
        document.getElementById('endMvpName').textContent = mvp ? `${mvp.name} (${mvp.kills}K / ${mvp.deaths}D)` : 'N/A';
        document.getElementById('endKdText').textContent = `${p.kills} / ${p.deaths}`;
        document.getElementById('endCoinsEarned').textContent = `+${rewardRes.coinsEarned}`;
        document.getElementById('endXpEarned').textContent = `+${rewardRes.xpEarned}`;
        document.getElementById('matchEndModal').classList.remove('hidden');
      }

      hasLineOfSight(floor, x1, y1, x2, y2) {
        const walls = WALLS_BY_FLOOR[floor] || [];
        for (const w of walls) {
          if (segmentIntersectsRect(x1, y1, x2, y2, w)) return false;
        }
        for (const b of this.barriers) {
          if (b.floor === floor && b.hp > 0 && segmentIntersectsRect(x1, y1, x2, y2, b)) {
            return false;
          }
        }
        for (const s of this.smokes) {
          if (s.floor === floor && s.life > 0) {
            const distToCenter = this.pointToSegmentDist(s.x, s.y, x1, y1, x2, y2);
            if (distToCenter < s.radius) return false;
          }
        }
        return true;
      }

      drawFogOfWar(ctx, floor) {
        const drone = this.drones.find(d => d.id === this.controlledDroneId && d.hp > 0);
        const src = drone && drone.floor === floor ? { x: drone.x, y: drone.y, radius: 390 } :
          (this.player && this.player.alive && this.player.floor === floor ? { x: this.player.x, y: this.player.y, radius: 470 } : null);
        if (!src) {
          ctx.save(); ctx.fillStyle = 'rgba(5, 8, 13, 0.72)'; ctx.fillRect(80, 80, 1440, 940); ctx.restore();
          return;
        }
        const blockers = [...(WALLS_BY_FLOOR[floor] || []), ...this.barriers.filter(b => b.floor === floor && b.hp > 0)];
        const points = [];
        const steps = 160;
        for (let i = 0; i < steps; i++) {
          const a = i / steps * Math.PI * 2;
          const ex = src.x + Math.cos(a) * src.radius;
          const ey = src.y + Math.sin(a) * src.radius;
          let best = 1;
          for (const wall of blockers) {
            for (let t = 0.03; t <= best; t += 0.03) {
              const px = src.x + (ex - src.x) * t;
              const py = src.y + (ey - src.y) * t;
              if (px >= wall.x && px <= wall.x + wall.w && py >= wall.y && py <= wall.y + wall.h) {
                best = Math.max(0.015, t - 0.03);
                break;
              }
            }
          }
          points.push({ x: src.x + (ex - src.x) * best, y: src.y + (ey - src.y) * best });
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(80, 80, 1440, 940);
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = points.length - 1; i >= 0; i--) ctx.lineTo(points[i].x, points[i].y);
        ctx.closePath();
        ctx.clip('evenodd');
        ctx.fillStyle = 'rgba(5, 8, 13, 0.72)';
        ctx.fillRect(80, 80, 1440, 940);
        ctx.restore();
      }

      drawMinimap() {
        const canvas = document.getElementById('minimapCanvas');
        if (!canvas || !this.running) return;
        const c = canvas.getContext('2d');
        const floor = this.camera.floorView;
        c.clearRect(0, 0, canvas.width, canvas.height);
        c.fillStyle = '#101722'; c.fillRect(0, 0, canvas.width, canvas.height);
        const sx = canvas.width / MAP_W, sy = canvas.height / MAP_H;
        c.save(); c.scale(sx, sy);
        for (const r of (ROOMS_BY_FLOOR[floor] || [])) { c.fillStyle = r.site ? '#5c4a1b' : '#263342'; c.fillRect(r.x, r.y, r.w, r.h); }
        c.fillStyle = '#778596';
        for (const w of (WALLS_BY_FLOOR[floor] || [])) c.fillRect(w.x, w.y, w.w, w.h);
        this.drawFogOfWar(c, floor);
        for (const unit of this.combatants) {
          if (!unit.alive || unit.floor !== floor) continue;
          const isFriendly = unit.faction === this.player?.faction;
          const activeDrone = this.drones.find(d => d.id === this.controlledDroneId && d.hp > 0);
          const visionSource = activeDrone && activeDrone.floor === floor ? activeDrone : this.player;
          const seen = isFriendly || (unit.markedTimer > 0) || (visionSource && visionSource.floor === floor && Math.hypot(unit.x-visionSource.x,unit.y-visionSource.y)<(activeDrone?390:470) && this.hasLineOfSight(floor,visionSource.x,visionSource.y,unit.x,unit.y));
          if (!seen) continue;
          c.fillStyle = isFriendly ? (unit.isPlayer ? '#facc15' : '#38bdf8') : '#ef4444';
          c.beginPath(); c.arc(unit.x,unit.y,unit.isPlayer?27:20,0,Math.PI*2); c.fill();
        }
        for (const d of this.drones) if (d.hp>0 && d.floor===floor && d.faction===this.player?.faction) { c.fillStyle='#67e8f9'; c.beginPath(); c.arc(d.x,d.y,22,0,Math.PI*2); c.fill(); }
        c.restore();
        document.getElementById('minimapFloor').textContent = floor === 0 ? '1F' : '2F';
      }

      pointToSegmentDist(px, py, x1, y1, x2, y2) {
        const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
        if (l2 === 0) return Math.hypot(px - x1, py - y1);
        const t = Math.max(0, Math.min(1, ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2));
        return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
      }

      moveWithCollision(entity, dx, dy, dt) {
        const walls = WALLS_BY_FLOOR[entity.floor] || [];
        const activeBarriers = this.barriers.filter((b) => b.floor === entity.floor && b.hp > 0);
        const r = entity.radius || 14;

        const totalDist = Math.hypot(dx * dt, dy * dt);
        const steps = Math.max(1, Math.min(8, Math.ceil(totalDist / 6)));
        const stepDt = dt / steps;

        for (let s = 0; s < steps; s++) {
          let nx = Math.max(82 + r, Math.min(MAP_W - 82 - r, entity.x + dx * stepDt));
          let blockedX = false;
          for (const w of walls) {
            if (rectCircleCollides(w, nx, entity.y, r)) {
              blockedX = true;
              break;
            }
          }
          if (!blockedX) {
            for (const b of activeBarriers) {
              if (rectCircleCollides(b, nx, entity.y, r)) {
                blockedX = true;
                break;
              }
            }
          }
          if (!blockedX) entity.x = nx;

          let ny = Math.max(82 + r, Math.min(MAP_H - 18 - r, entity.y + dy * stepDt));
          let blockedY = false;
          for (const w of walls) {
            if (rectCircleCollides(w, entity.x, ny, r)) {
              blockedY = true;
              break;
            }
          }
          if (!blockedY) {
            for (const b of activeBarriers) {
              if (rectCircleCollides(b, entity.x, ny, r)) {
                blockedY = true;
                break;
              }
            }
          }
          if (!blockedY) entity.y = ny;
        }
      }

      findPathGrid(floor, startX, startY, goalX, goalY, agentRadius = 14) {
        const cell = 40;
        const cols = Math.floor(MAP_W / cell);
        const rows = Math.floor(MAP_H / cell);
        const walls = WALLS_BY_FLOOR[floor] || [];
        const activeBarriers = this.barriers.filter((b) => b.floor === floor && b.hp > 0);
        const pad = agentRadius + 4;

        const isBlocked = (gx, gy) => {
          if (gx < 2 || gy < 2 || gx >= cols - 2 || gy >= rows - 2) return true;
          const cx = gx * cell + cell / 2;
          const cy = gy * cell + cell / 2;
          for (const w of walls) {
            if (rectCircleCollides(w, cx, cy, pad)) return true;
          }
          for (const b of activeBarriers) {
            if (rectCircleCollides(b, cx, cy, pad)) return true;
          }
          return false;
        };

        const toGrid = (wx, wy) => ({
          gx: Math.max(2, Math.min(cols - 3, Math.floor(wx / cell))),
          gy: Math.max(2, Math.min(rows - 3, Math.floor(wy / cell)))
        });

        const start = toGrid(startX, startY);
        let goal = toGrid(goalX, goalY);

        if (isBlocked(goal.gx, goal.gy)) {
          let found = null;
          for (let rad = 1; rad <= 4 && !found; rad++) {
            for (let oy = -rad; oy <= rad && !found; oy++) {
              for (let ox = -rad; ox <= rad && !found; ox++) {
                const nx = goal.gx + ox;
                const ny = goal.gy + oy;
                if (!isBlocked(nx, ny)) found = { gx: nx, gy: ny };
              }
            }
          }
          if (!found) return [{ x: goalX, y: goalY }];
          goal = found;
        }

        const keyOf = (gx, gy) => `${gx},${gy}`;
        const startKey = keyOf(start.gx, start.gy);
        const goalKey = keyOf(goal.gx, goal.gy);
        if (startKey === goalKey) return [{ x: goalX, y: goalY }];

        const open = [{ gx: start.gx, gy: start.gy, g: 0, f: Math.hypot(goal.gx - start.gx, goal.gy - start.gy) }];
        const cameFrom = new Map();
        const gScore = new Map([[startKey, 0]]);
        const closed = new Set();

        const dirs = [
          [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
          [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]
        ];

        let iterations = 0;
        while (open.length > 0 && iterations++ < 900) {
          open.sort((a, b) => a.f - b.f);
          const cur = open.shift();
          const curKey = keyOf(cur.gx, cur.gy);
          if (curKey === goalKey) {
            const pts = [];
            let trace = curKey;
            while (trace && trace !== startKey) {
              const [px, py] = trace.split(',').map(Number);
              pts.push({ x: px * cell + cell / 2, y: py * cell + cell / 2 });
              trace = cameFrom.get(trace);
            }
            pts.reverse();
            pts.push({ x: goalX, y: goalY });
            return pts;
          }

          closed.add(curKey);

          for (const [dx, dy, cost] of dirs) {
            const nx = cur.gx + dx;
            const ny = cur.gy + dy;
            const nKey = keyOf(nx, ny);
            if (closed.has(nKey) || isBlocked(nx, ny)) continue;
            if (dx !== 0 && dy !== 0 && (isBlocked(cur.gx + dx, cur.gy) || isBlocked(cur.gx, cur.gy + dy))) {
              continue;
            }
            const tentativeG = cur.g + cost;
            if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
              cameFrom.set(nKey, curKey);
              gScore.set(nKey, tentativeG);
              const h = Math.hypot(goal.gx - nx, goal.gy - ny);
              open.push({ gx: nx, gy: ny, g: tentativeG, f: tentativeG + h });
            }
          }
        }

        return [{ x: goalX, y: goalY }];
      }

      step(rawDt) {
        const dt = Math.min(Math.max(rawDt, 0.001), 0.033);
        this.elapsed += dt;
        this.floorCooldown = Math.max(0, this.floorCooldown - dt);

        if (!this.running) return;

        if (this.mode !== 'gun_range' && this.phase !== 'POST_ROUND') {
          if (this.diffuser.planted) {
            this.diffuser.detonationTimer -= dt;
            if (this.diffuser.detonationTimer <= 0) {
              this.finishRound('ATK', 'Diffuser detonated!');
              return;
            }
          } else {
            this.phaseTimer -= dt;
            if (this.phaseTimer <= 0) {
              if (this.phase === 'PREP') {
                this.phase = 'COMBAT';
                this.phaseTimer = 180;
                showToast('Combat Phase started! 180s to breach & plant', 'warn');
              } else if (this.phase === 'COMBAT') {
                this.finishRound('DEF', 'Combat timer expired');
                return;
              }
            }
          }
        }

        if (this.player && this.player.alive) {
          this.updateHumanPlayer(this.player, dt);
          if (this.keys.has('KeyF')) this.interactDiffuser(this.player, dt, true);
          else if (this.player.role === 'ATK' && !this.diffuser.planted) this.diffuser.plantingProgress = 0;
          else if (this.player.role === 'DEF' && this.diffuser.planted) this.diffuser.defusingProgress = 0;
        }

        for (const c of this.combatants) {
          if (c.alive && c.opKey === 'echo') {
            const pulseInterval = OPERATORS.echo.pulseInterval || 25;
            c.echoPulseTimer = (c.echoPulseTimer || 0) + dt;
            if (c.echoPulseTimer >= pulseInterval) {
              c.echoPulseTimer -= pulseInterval;
              this.triggerEchoMarkerPulse(c);
            }
          }

          if (c.isBot && c.alive) {
            this.updateBot(c, dt);
          }
          if (c.alive) {
            c.fireCooldown = Math.max(0, c.fireCooldown - dt);
            c.flashTimer = Math.max(0, c.flashTimer - dt);
            c.slowTimer = Math.max(0, c.slowTimer - dt);
            c.markedTimer = Math.max(0, (c.markedTimer || 0) - dt);
            if (c.reloading) {
              c.reloadTimer -= dt;
              if (c.reloadTimer <= 0) {
                const wpn = this.getActiveWeapon(c);
                this.setCurrentMag(c, wpn.magSize);
                c.reloading = false;
              }
            }
          }
        }

        for (let i = this.drones.length - 1; i >= 0; i--) {
          const d = this.drones[i];
          if (d.hp <= 0) {
            this.spawnParticles(d.floor, d.x, d.y, '#38bdf8', 12);
            this.drones.splice(i, 1);
            continue;
          }
          if (d.ownerId === this.player?.id && this.player.alive && d.id === this.controlledDroneId) {
            d.aim = Math.atan2(this.mouse.wy - d.y, this.mouse.wx - d.x);
          }
        }

        this.updateGrenades(dt);

        for (let i = this.smokes.length - 1; i >= 0; i--) {
          this.smokes[i].life -= dt;
          if (this.smokes[i].life <= 0) this.smokes.splice(i, 1);
        }

        this.updateTripwires(dt);
        this.updateBullets(dt);

        for (let i = this.markers.length - 1; i >= 0; i--) {
          this.markers[i].life -= dt;
          if (this.markers[i].life <= 0) this.markers.splice(i, 1);
        }
        for (let i = this.particles.length - 1; i >= 0; i--) {
          const pt = this.particles[i];
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.life -= dt;
          if (pt.life <= 0) this.particles.splice(i, 1);
        }

        let focus = this.drones.find((d) => d.id === this.controlledDroneId && d.hp > 0) || (this.player && this.player.alive ? this.player : null);
        if (!focus) {
          const mates = this.combatants.filter((m) => m.alive);
          if (mates.length > 0) {
            focus = mates[this.spectateIndex % mates.length];
          }
        }
        if (focus) {
          const camLerp = Math.min(1, dt * 16);
          this.camera.x += (focus.x - this.camera.x) * camLerp;
          this.camera.y += (focus.y - this.camera.y) * camLerp;
          if (this.camera.manualFloorOverride === null) {
            this.camera.floorView = focus.floor;
          }
        }

        if (this.camera.shake > 0) {
          this.camera.shake = Math.max(0, this.camera.shake - dt * 26);
        }

        this.updateMouseWorld();
        this.syncGameHud();
      }

      updateHumanPlayer(p, dt) {
        const kb = { ...DEFAULT_KEYBINDS, ...(this.account.state.settings.keybinds || {}) };
        const controlledDrone = this.drones.find((d) => d.id === this.controlledDroneId && d.hp > 0);
        let mx = 0;
        let my = 0;
        if (this.keys.has(kb.moveUp || 'KeyW') || this.keys.has('ArrowUp')) my -= 1;
        if (this.keys.has(kb.moveDown || 'KeyS') || this.keys.has('ArrowDown')) my += 1;
        if (this.keys.has(kb.moveLeft || 'KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
        if (this.keys.has(kb.moveRight || 'KeyD') || this.keys.has('ArrowRight')) mx += 1;

        const mag = Math.hypot(mx, my);
        const speedMult = p.slowTimer > 0 ? 0.52 : 1.0;
        const spd = controlledDrone ? 230 : p.speed * speedMult;

        if (this.phase === 'PREP' && p.role === 'ATK' && this.mode !== 'gun_range' && !controlledDrone) {
          mx = 0;
          my = 0;
        }

        if (mag > 0.05 && controlledDrone) {
          this.moveWithCollision(controlledDrone, (mx / mag) * spd, (my / mag) * spd, dt);
        } else if (mag > 0.05) {
          this.moveWithCollision(p, (mx / mag) * spd, (my / mag) * spd, dt);
        }

        p.aim = Math.atan2(this.mouse.wy - p.y, this.mouse.wx - p.x);
        if (controlledDrone) controlledDrone.aim = Math.atan2(this.mouse.wy - controlledDrone.y, this.mouse.wx - controlledDrone.x);

        if (this.mouse.down && p.activeSlot !== 'gadget') {
          this.fireWeapon(p);
        }
      }

      updateBot(bot, dt) {
        if (this.phase === 'PREP' && bot.role === 'ATK' && this.mode !== 'gun_range') return;
        bot.aiTimer -= dt;
        const enemies = this.combatants.filter((e) => e.alive && e.faction !== bot.faction);

        let visibleEnemy = null;
        for (const e of enemies) {
          if (e.floor === bot.floor && Math.hypot(e.x - bot.x, e.y - bot.y) < 520) {
            if (this.hasLineOfSight(bot.floor, bot.x, bot.y, e.x, e.y)) {
              visibleEnemy = e;
              break;
            }
          }
        }

        if (visibleEnemy) {
          const desiredAim = Math.atan2(visibleEnemy.y - bot.y, visibleEnemy.x - bot.x);
          const aimJitter = Math.sin(this.elapsed * 2.2 + (bot.x * 0.03)) * 0.24 + (Math.random() - 0.5) * 0.16;
          const targetAim = desiredAim + aimJitter;
          let diff = targetAim - bot.aim;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          bot.aim += diff * Math.min(1, dt * 3.8);

          if (this.getCurrentMag(bot) <= 0) {
            this.startReload(bot);
          } else if (Math.abs(diff) < 0.28 && Math.random() < 0.58) {
            this.fireWeapon(bot);
          }
          const perpAng = desiredAim + (Math.sin(this.elapsed * 2.5 + bot.x) > 0 ? Math.PI / 2 : -Math.PI / 2);
          this.moveWithCollision(bot, Math.cos(perpAng) * bot.speed * 0.42, Math.sin(perpAng) * bot.speed * 0.42, dt);
          return;
        }

        const visibleDrone = this.drones.find(d => d.hp > 0 && d.faction !== bot.faction && d.floor === bot.floor &&
          Math.hypot(d.x - bot.x, d.y - bot.y) < 420 && this.hasLineOfSight(bot.floor, bot.x, bot.y, d.x, d.y));
        if (visibleDrone) {
          bot.aim = Math.atan2(visibleDrone.y - bot.y, visibleDrone.x - bot.x);
          if (this.getCurrentMag(bot) <= 0) this.startReload(bot);
          else this.fireWeapon(bot);
          return;
        }

        if (this.diffuser.planted) {
          if (bot.role === 'DEF') {
            if (bot.floor !== this.diffuser.floor) {
              const st = bot.floor === 0 ? STAIR_CONNECTOR.f0Zone : STAIR_CONNECTOR.f1Zone;
              if (Math.hypot(bot.x - st.x, bot.y - st.y) < st.radius + 12 && this.floorCooldown <= 0) {
                this.handleTraversalAction(bot);
              } else if (bot.aiTimer <= 0 || !bot.aiPath.length) {
                bot.aiTimer = 0.6;
                bot.aiPath = this.findPathGrid(bot.floor, bot.x, bot.y, st.x, st.y, bot.radius);
              }
            } else {
              const distToBomb = Math.hypot(bot.x - this.diffuser.x, bot.y - this.diffuser.y);
              if (distToBomb <= 48) {
                this.interactDiffuser(bot, dt, false);
                return;
              }
              if (bot.aiTimer <= 0 || bot.aiPathTargetKey !== 'DEFUSE_BOMB' || !bot.aiPath.length) {
                bot.aiTimer = 0.65;
                bot.aiPathTargetKey = 'DEFUSE_BOMB';
                bot.aiPath = this.findPathGrid(bot.floor, bot.x, bot.y, this.diffuser.x, this.diffuser.y, bot.radius);
              }
            }
          } else if (bot.role === 'ATK') {
            const distToBomb = Math.hypot(bot.x - this.diffuser.x, bot.y - this.diffuser.y);
            if (bot.aiTimer <= 0 || bot.aiPathTargetKey !== 'DEFEND_BOMB' || !bot.aiPath.length) {
              bot.aiTimer = 1.0;
              bot.aiPathTargetKey = 'DEFEND_BOMB';
              const guardAngle = (parseInt(bot.id.split('_').pop() || '0', 10) + 1) * 1.4;
              const gx = this.diffuser.x + Math.cos(guardAngle) * 78;
              const gy = this.diffuser.y + Math.sin(guardAngle) * 78;
              bot.aiPath = this.findPathGrid(bot.floor, bot.x, bot.y, gx, gy, bot.radius);
            }
            if (distToBomb <= 95) {
              bot.aim = Math.atan2(this.diffuser.y - bot.y, this.diffuser.x - bot.x);
              return;
            }
          }
        } else if (bot.aiTimer <= 0 || !bot.aiPath || bot.aiPath.length === 0) {
          bot.aiTimer = 1.4 + Math.random() * 1.1;
          const siteGoal = bot.role === 'ATK' ? BOMB_SITES.A : BOMB_SITES.B;
          bot.aiPathTargetKey = 'SITE';
          bot.aiTargetX = siteGoal.x + (Math.random() - 0.5) * 140;
          bot.aiTargetY = siteGoal.y + (Math.random() - 0.5) * 140;
          bot.aiPath = this.findPathGrid(bot.floor, bot.x, bot.y, bot.aiTargetX, bot.aiTargetY, bot.radius);
        }

        const waypoint = bot.aiPath[0];
        if (waypoint) {
          const dx = waypoint.x - bot.x;
          const dy = waypoint.y - bot.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 16) {
            bot.aiPath.shift();
          } else {
            bot.aim = Math.atan2(dy, dx);
            this.moveWithCollision(bot, (dx / dist) * bot.speed * 0.85, (dy / dist) * bot.speed * 0.85, dt);
          }
        }

        this.interactDiffuser(bot, dt, false);
      }

      updateGrenades(dt) {
        for (let i = this.grenades.length - 1; i >= 0; i--) {
          const g = this.grenades[i];
          g.fuse -= dt;
          this.moveWithCollision(g, g.vx, g.vy, dt);
          g.vx *= Math.pow(0.05, dt);
          g.vy *= Math.pow(0.05, dt);

          if (g.fuse <= 0) {
            this.detonateGrenade(g);
            this.grenades.splice(i, 1);
          }
        }
      }

      detonateGrenade(g) {
        const attacker = this.combatants.find((c) => c.id === g.ownerId) || null;
        if (g.kind === 'smoke') {
          this.smokes.push({ floor: g.floor, x: g.x, y: g.y, radius: 115, life: 11.0 });
          this.spawnParticles(g.floor, g.x, g.y, '#cbd5e1', 20);
          this.audio.tone(140, 0.25, 'sine', 0.08);
          return;
        }

        this.audio.explosion();
        this.spawnParticles(g.floor, g.x, g.y, g.kind === 'flash' ? '#fef08a' : '#fb923c', 26);

        if (g.kind === 'flash') {
          const blastRoom = getRoomAt(g.floor, g.x, g.y);
          for (const c of this.combatants) {
            if (c.alive && c.floor === g.floor) {
              const cRoom = getRoomAt(c.floor, c.x, c.y);
              if (cRoom === blastRoom || Math.hypot(c.x - g.x, c.y - g.y) < 130) {
                c.flashTimer = 3.0;
                if (c.isPlayer) showToast('FLASHED! Blinded for 3.0s', 'warn');
              }
            }
          }
          return;
        }

        const blastRadius = 135;
        for (let bIdx = this.barriers.length - 1; bIdx >= 0; bIdx--) {
          const b = this.barriers[bIdx];
          if (b.floor === g.floor && Math.hypot(b.x + b.w / 2 - g.x, b.y + b.h / 2 - g.y) <= blastRadius) {
            this.barriers.splice(bIdx, 1);
          }
        }

        for (const c of this.combatants) {
          if (c.alive && c.floor === g.floor) {
            const d = Math.hypot(c.x - g.x, c.y - g.y);
            if (d <= blastRadius) {
              const falloff = 1 - d / (blastRadius + 10);
              this.damageCombatant(c, 68 * falloff, attacker, true);
            }
          }
        }
      }

      updateTripwires() {
        for (let i = this.tripwires.length - 1; i >= 0; i--) {
          const tw = this.tripwires[i];
          if (!tw.armed) continue;
          const midX = (tw.x1 + tw.x2) / 2;
          const midY = (tw.y1 + tw.y2) / 2;

          for (const c of this.combatants) {
            if (c.alive && c.floor === tw.floor && c.faction !== tw.ownerFaction) {
              if (Math.hypot(c.x - midX, c.y - midY) < 28) {
                tw.armed = false;
                this.tripwires.splice(i, 1);
                c.slowTimer = 3.0;
                this.damageCombatant(c, 25, null, true);
                this.spawnParticles(tw.floor, midX, midY, '#f43f5e', 16);
                this.audio.explosion();
                if (c.isPlayer) showToast('Triggered Defender Tripwire! (-25 HP & slowed)', 'error');
                break;
              }
            }
          }
        }
      }

      updateBullets(dt) {
        const attackerById = new Map(this.combatants.map((c) => [c.id, c]));

        for (let i = this.bullets.length - 1; i >= 0; i--) {
          const b = this.bullets[i];
          const prevX = b.x;
          const prevY = b.y;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.life -= dt;

          if (b.life <= 0 || b.x < 60 || b.x > MAP_W - 60 || b.y < 60 || b.y > MAP_H - 60) {
            this.bullets.splice(i, 1);
            continue;
          }

          const walls = WALLS_BY_FLOOR[b.floor] || [];
          let hitWall = false;
          for (let wIdx = 0; wIdx < walls.length; wIdx++) {
            const w = walls[wIdx];
            if (segmentIntersectsRect(prevX, prevY, b.x, b.y, w)) {
              if (b.piercesWalls) {
                if (!b.hitWallsSet.has(wIdx)) {
                  b.hitWallsSet.add(wIdx);
                  this.spawnParticles(b.floor, b.x, b.y, '#fb923c', 4);
                }
              } else {
                hitWall = true;
                break;
              }
            }
          }
          if (hitWall) {
            this.spawnParticles(b.floor, b.x, b.y, '#94a3b8', 4);
            this.bullets.splice(i, 1);
            continue;
          }

          let hitDrone = false;
          for (const d of this.drones) {
            if (d.floor === b.floor && d.faction !== b.faction && Math.hypot(b.x - d.x, b.y - d.y) <= 14) {
              d.hp = 0;
              hitDrone = true;
              break;
            }
          }
          if (hitDrone) {
            this.bullets.splice(i, 1);
            continue;
          }

          if (this.mode === 'gun_range') {
            let hitTarget = false;
            for (const rt of this.rangeTargets) {
              if (rt.floor === b.floor && rt.hp > 0 && Math.hypot(b.x - rt.x, b.y - rt.y) <= rt.r + 4) {
                rt.hp -= b.damage;
                hitTarget = true;
                this.spawnParticles(b.floor, b.x, b.y, '#facc15', 6);
                if (rt.hp <= 0) {
                  rt.hp = rt.maxHp;
                  this.audio.tone(880, 0.1, 'sine', 0.08);
                  showToast('Target down — reset & ready!', 'success');
                }
                break;
              }
            }
            if (hitTarget) {
              this.bullets.splice(i, 1);
              continue;
            }
          }

          let hitUnit = false;
          for (const c of this.combatants) {
            if (c.alive && c.floor === b.floor && c.faction !== b.faction) {
              if (Math.hypot(b.x - c.x, b.y - c.y) <= c.radius + 4) {
                this.damageCombatant(c, b.damage, attackerById.get(b.ownerId) || null, false);
                hitUnit = true;
                break;
              }
            }
          }
          if (hitUnit) {
            this.bullets.splice(i, 1);
          }
        }
      }

      spawnParticles(floor, x, y, color, count) {
        for (let i = 0; i < count; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 40 + Math.random() * 190;
          this.particles.push({
            floor,
            x,
            y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            color,
            life: 0.25 + Math.random() * 0.25
          });
        }
      }

      renderRosterBoxes(containerId, faction, sideColorClass) {
        const el = document.getElementById(containerId);
        if (!el) return;
        const list = this.combatants.filter((c) => c.faction === faction);
        let html = '';
        for (let i = 0; i < 5; i++) {
          const unit = list[i];
          const label = unit ? unit.name : `SLOT ${i + 1}`;
          const isDead = unit ? !unit.alive : false;
          html += `<div class="roster-box ${sideColorClass}" title="${label}">
            <span class="roster-box-name">${label}</span>
            ${isDead ? '<span class="roster-dead-x">X</span>' : ''}
          </div>`;
        }
        el.innerHTML = html;
      }

      syncGameHud() {
        const p = this.player;
        if (!p) return;
        const op = OPERATORS[p.opKey] || OPERATORS.scout;
        const wpn = this.getActiveWeapon(p);
        const curMag = this.getCurrentMag(p);

        this.renderRosterBoxes('hudGovRoster', 'GOV', 'bg-red-700/80 border border-red-300/60 text-white');
        this.renderRosterBoxes('hudInsRoster', 'INS', 'bg-blue-700/80 border border-blue-300/60 text-white');

        document.getElementById('hudAtkScore').textContent = String(this.govScore);
        document.getElementById('hudDefScore').textContent = String(this.insScore);
        const phaseName = this.diffuser.planted ? 'BOMB LIVE' : this.phase;
        document.getElementById('hudPhaseLabel').textContent = `${phaseName} • R${this.roundNum}`;

        const secDisplay = this.diffuser.planted
          ? Math.max(0, Math.ceil(this.diffuser.detonationTimer))
          : Math.max(0, Math.ceil(this.phaseTimer));
        const mins = Math.floor(secDisplay / 60);
        const secs = secDisplay % 60;
        document.getElementById('hudClockText').textContent = `${mins}:${String(secs).padStart(2, '0')}`;
        document.getElementById('hudFloorLabel').textContent = this.camera.floorView === 1 ? '2F UPPER' : '1F GROUND';

        const bombEl = document.getElementById('hudBombStatus');
        if (bombEl) {
          bombEl.textContent = this.diffuser.planted
            ? `DIFFUSER PLANTED • ${Math.max(0, Math.ceil(this.diffuser.detonationTimer))}S`
            : `GOV: ${this.getFactionRole('GOV')} • INS: ${this.getFactionRole('INS')} • SITES A & B`;
        }

        document.getElementById('hudOpTitle').textContent = `${op.name.toUpperCase()} (${p.faction} • ${p.role})`;
        document.getElementById('hudHpVal').textContent = String(Math.ceil(p.hp));
        document.getElementById('hudAbilityStatus').textContent = `${op.abilityName} (${p.abilityCharges})`;
        document.getElementById('hudWeaponName').textContent = wpn.name;

        if (p.reloading) {
          document.getElementById('hudAmmoText').textContent = 'RELOADING...';
        } else if (wpn.singleUse && this.isSlotDepleted(p)) {
          document.getElementById('hudAmmoText').textContent = 'SPENT (NO RELOAD)';
        } else {
          document.getElementById('hudAmmoText').textContent = `${curMag} / ${wpn.magSize}`;
        }

        document.getElementById('slot1Badge').className = 'px-2 py-0.5 rounded font-bold ' + (p.activeSlot === 'primary' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300');
        document.getElementById('slot2Badge').className = 'px-2 py-0.5 rounded font-bold ' + (p.activeSlot === 'secondary' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300');
        document.getElementById('slot3Badge').className = 'px-2 py-0.5 rounded font-bold ' + (p.activeSlot === 'gadget' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300');

        const promptEl = document.getElementById('hudCenterPrompt');
        const st = p.floor === 0 ? STAIR_CONNECTOR.f0Zone : STAIR_CONNECTOR.f1Zone;
        const nearStairs = Math.hypot(p.x - st.x, p.y - st.y) < st.radius + 18;
        const nearSite = p.role === 'ATK' && p.floor === 0 && !this.diffuser.planted && (
          Math.hypot(p.x - BOMB_SITES.A.x, p.y - BOMB_SITES.A.y) <= BOMB_SITES.A.radius + 25 ||
          Math.hypot(p.x - BOMB_SITES.B.x, p.y - BOMB_SITES.B.y) <= BOMB_SITES.B.radius + 25
        );
        const nearDefuse = p.role === 'DEF' && this.diffuser.planted && p.floor === this.diffuser.floor &&
          Math.hypot(p.x - this.diffuser.x, p.y - this.diffuser.y) <= 55;

        if (nearDefuse) {
          promptEl.textContent = 'Hold [F] to Disable Diffuser';
          promptEl.classList.remove('hidden');
        } else if (nearSite) {
          promptEl.textContent = 'Hold [F] to Plant Diffuser (7s)';
          promptEl.classList.remove('hidden');
        } else if (nearStairs) {
          promptEl.textContent = `Press [V] to use Stairs (${p.floor === 0 ? '2F' : '1F'})`;
          promptEl.classList.remove('hidden');
        } else {
          promptEl.classList.add('hidden');
        }
      }

      render() {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.viewW, this.viewH);
        ctx.fillStyle = '#07090e';
        ctx.fillRect(0, 0, this.viewW, this.viewH);

        if (!this.running) return;

        const floor = this.camera.floorView;
        const shakeX = this.camera.shake > 0 ? (Math.random() * 2 - 1) * this.camera.shake : 0;
        const shakeY = this.camera.shake > 0 ? (Math.random() * 2 - 1) * this.camera.shake : 0;
        const left = Math.round(this.camera.x - this.viewW / 2 + shakeX);
        const top = Math.round(this.camera.y - this.viewH / 2 + shakeY);

        ctx.save();
        ctx.translate(-left, -top);

        const rooms = ROOMS_BY_FLOOR[floor] || [];
        for (const r of rooms) {
          ctx.fillStyle = r.site ? 'rgba(234, 179, 8, 0.08)' : r.isStairs ? 'rgba(56, 189, 248, 0.08)' : 'rgba(21, 27, 38, 0.72)';
          ctx.fillRect(r.x, r.y, r.w, r.h);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
          ctx.lineWidth = 1;
          ctx.strokeRect(r.x, r.y, r.w, r.h);

          ctx.fillStyle = r.site ? 'rgba(250, 204, 21, 0.65)' : 'rgba(148, 163, 184, 0.42)';
          ctx.font = '600 12px "Chakra Petch", sans-serif';
          ctx.fillText(r.name.toUpperCase(), r.x + 12, r.y + 20);
        }

        if (floor === 0) {
          for (const key of ['A', 'B']) {
            const site = BOMB_SITES[key];
            ctx.save();
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 2;
            ctx.setLineDash([7, 5]);
            ctx.beginPath();
            ctx.arc(site.x, site.y, site.radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }

        const st = floor === 0 ? STAIR_CONNECTOR.f0Zone : STAIR_CONNECTOR.f1Zone;
        ctx.save();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#bae6fd';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(floor === 0 ? 'STAIRS 2F' : 'STAIRS 1F', st.x, st.y + 3);
        ctx.restore();

        const walls = WALLS_BY_FLOOR[floor] || [];
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.5;
        for (const w of walls) {
          ctx.fillRect(w.x, w.y, w.w, w.h);
          ctx.strokeRect(w.x, w.y, w.w, w.h);
        }

        for (const op of this.openings) {
          if (op.floor === floor) {
            ctx.strokeStyle = op.kind === 'window' ? 'rgba(56, 189, 248, 0.55)' : 'rgba(234, 179, 8, 0.45)';
            ctx.lineWidth = 2;
            ctx.strokeRect(op.x, op.y, op.w, op.h);
          }
        }

        this.drawFogOfWar(ctx, floor);

        for (const b of this.barriers) {
          if (b.floor === floor && b.hp > 0) {
            ctx.fillStyle = 'rgba(217, 119, 6, 0.72)';
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 2;
            ctx.fillRect(b.x, b.y, b.w, b.h);
            ctx.strokeRect(b.x, b.y, b.w, b.h);
          }
        }

        for (const tw of this.tripwires) {
          if (tw.floor === floor && tw.armed) {
            ctx.strokeStyle = '#f43f5e';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(tw.x1, tw.y1);
            ctx.lineTo(tw.x2, tw.y2);
            ctx.stroke();
          }
        }

        for (const cam of this.bpCameras) {
          if (cam.floor === floor && cam.active) {
            ctx.fillStyle = '#0ea5e9';
            ctx.beginPath();
            ctx.arc(cam.x, cam.y, 7, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        for (const rt of this.rangeTargets) {
          if (rt.floor === floor && rt.hp > 0) {
            ctx.fillStyle = '#eab308';
            ctx.beginPath();
            ctx.arc(rt.x, rt.y, rt.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#090b0f';
            ctx.beginPath();
            ctx.arc(rt.x, rt.y, rt.r * 0.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        if (this.diffuser.planted && this.diffuser.floor === floor) {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(this.diffuser.x - 10, this.diffuser.y - 10, 20, 20);
          ctx.strokeStyle = '#fecaca';
          ctx.lineWidth = 2;
          ctx.strokeRect(this.diffuser.x - 10, this.diffuser.y - 10, 20, 20);
        }

        for (const c of this.combatants) {
          if (!c.alive || c.floor !== floor) continue;
          const activeDrone = this.drones.find(d => d.id === this.controlledDroneId && d.hp > 0);
          const visionSource = activeDrone && activeDrone.floor === floor ? activeDrone : this.player;
          const visionRange = activeDrone ? 390 : 470;
          const isMarked = (c.markedTimer || 0) > 0 && c.faction !== this.player?.faction;
          const canSee = c.isPlayer || c.faction === this.player?.faction || isMarked || (
            visionSource && visionSource.floor === floor && Math.hypot(visionSource.x-c.x, visionSource.y-c.y) <= visionRange &&
            this.hasLineOfSight(floor, visionSource.x, visionSource.y, c.x, c.y)
          );
          if (!canSee) continue;

          const uniform = c.faction === 'GOV' ? { primary: '#92400e', trim: '#fbbf24' } : { primary: '#1e3a8a', trim: '#7dd3fc' };
          ctx.save();
          ctx.translate(c.x, c.y);
          ctx.rotate(c.aim);
          ctx.fillStyle = uniform.primary;
          ctx.strokeStyle = c.faction === 'GOV' ? '#facc15' : '#38bdf8';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(0, 0, c.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = uniform.trim;
          ctx.fillRect(c.radius - 2, -3, 12, 6);
          ctx.restore();

          if (isMarked) {
            ctx.save();
            ctx.strokeStyle = '#ef4444';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(c.x, c.y, c.radius + 7 + Math.sin(this.elapsed * 9) * 2, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = '#ef4444';
            ctx.font = '800 10px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText('ECHO MARK', c.x, c.y - c.radius - 19);
            ctx.restore();
          }

          ctx.fillStyle = '#f8fafc';
          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`${c.name} [${Math.ceil(c.hp)}]`, c.x, c.y - c.radius - 7);
        }

        for (const d of this.drones) {
          if (d.floor === floor) {
            ctx.fillStyle = '#22d3ee';
            ctx.beginPath();
            ctx.arc(d.x, d.y, 9, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        for (const g of this.grenades) {
          if (g.floor === floor) {
            ctx.fillStyle = g.kind === 'flash' ? '#fef08a' : g.kind === 'smoke' ? '#cbd5e1' : '#fb923c';
            ctx.beginPath();
            ctx.arc(g.x, g.y, 6, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.fillStyle = '#fde047';
        for (const b of this.bullets) {
          if (b.floor === floor) {
            ctx.beginPath();
            ctx.arc(b.x, b.y, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        for (const s of this.smokes) {
          if (s.floor === floor && s.life > 0) {
            ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        for (const m of this.markers) {
          if (m.floor === floor) {
            ctx.strokeStyle = m.kind === 'danger' ? '#ef4444' : '#22d3ee';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(m.x, m.y, 12 + Math.sin(this.elapsed * 8) * 3, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        for (const pt of this.particles) {
          if (pt.floor === floor) {
            ctx.fillStyle = pt.color;
            ctx.fillRect(pt.x - 2.5, pt.y - 2.5, 5, 5);
          }
        }

        ctx.restore();
        this.drawMinimap();

        if (this.player && this.player.flashTimer > 0) {
          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.95, this.player.flashTimer / 1.5)})`;
          ctx.fillRect(0, 0, this.viewW, this.viewH);
        }
      }

      startLoop() {
        const tick = (now) => {
          if (!this.lastFrameTime) this.lastFrameTime = now;
          const dt = (now - this.lastFrameTime) / 1000;
          this.lastFrameTime = now;
          this.step(dt);
          this.render();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    }
