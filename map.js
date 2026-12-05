// =======================================================================
    // 5. TWO-STORY HOUSE MAP GEOMETRY, COLLISION & A* PATHFINDING ENGINE
    // =======================================================================
    const MAP_W = 1600;
    const MAP_H = 1100;

    const ROOMS_BY_FLOOR = {
      0: [
        { name: 'Kitchen (Site A)', x: 80, y: 80, w: 420, h: 340, site: 'A' },
        { name: 'Dining Room', x: 500, y: 80, w: 420, h: 340 },
        { name: 'Garage', x: 920, y: 80, w: 600, h: 420 },
        { name: 'Living Room', x: 80, y: 420, w: 460, h: 600 },
        { name: 'U-Stairs', x: 540, y: 420, w: 260, h: 300, isStairs: true },
        { name: 'Front Foyer', x: 540, y: 720, w: 420, h: 300 },
        { name: 'Home Office (Site B)', x: 960, y: 500, w: 560, h: 520, site: 'B' }
      ],
      1: [
        { name: 'Master Bedroom', x: 80, y: 80, w: 520, h: 460 },
        { name: 'Bedroom 2', x: 600, y: 80, w: 480, h: 400 },
        { name: 'Bedroom 3', x: 1080, y: 80, w: 440, h: 460 },
        { name: 'Upstairs Hallway', x: 540, y: 480, w: 540, h: 280 },
        { name: 'Staircase', x: 540, y: 480, w: 260, h: 280, isStairs: true },
        { name: 'Bathroom', x: 540, y: 760, w: 540, h: 260 }
      ]
    };

    function createInitialOpenings() {
      return [
        { id: 'f0_d1', floor: 0, kind: 'door', x: 500, y: 230, w: 16, h: 72 },
        { id: 'f0_d2', floor: 0, kind: 'door', x: 310, y: 420, w: 72, h: 16 },
        { id: 'f0_d3', floor: 0, kind: 'door', x: 710, y: 420, w: 72, h: 16 },
        { id: 'f0_d4', floor: 0, kind: 'door', x: 690, y: 720, w: 72, h: 16 },
        { id: 'f0_d5', floor: 0, kind: 'door', x: 960, y: 820, w: 16, h: 72 },
        { id: 'f0_front', floor: 0, kind: 'door', x: 690, y: 1004, w: 90, h: 16 },
        { id: 'f0_w1', floor: 0, kind: 'window', x: 80, y: 240, w: 18, h: 76 },
        { id: 'f0_w2', floor: 0, kind: 'window', x: 80, y: 720, w: 18, h: 80 },
        { id: 'f0_w3', floor: 0, kind: 'window', x: 1520, y: 280, w: 18, h: 80 },
        { id: 'f0_w4', floor: 0, kind: 'window', x: 1520, y: 740, w: 18, h: 80 },
        { id: 'f1_d1', floor: 1, kind: 'door', x: 600, y: 270, w: 16, h: 72 },
        { id: 'f1_d2', floor: 1, kind: 'door', x: 1080, y: 270, w: 16, h: 72 },
        { id: 'f1_d3', floor: 1, kind: 'door', x: 820, y: 480, w: 72, h: 16 },
        { id: 'f1_d4', floor: 1, kind: 'door', x: 820, y: 760, w: 72, h: 16 },
        { id: 'f1_w1', floor: 1, kind: 'window', x: 80, y: 310, w: 18, h: 80 },
        { id: 'f1_w2', floor: 1, kind: 'window', x: 1520, y: 310, w: 18, h: 80 }
      ];
    }

    const WALLS_BY_FLOOR = {
      0: [
        { x: 80, y: 80, w: 1440, h: 16 },
        { x: 80, y: 1004, w: 610, h: 16 },
        { x: 780, y: 1004, w: 740, h: 16 },
        { x: 80, y: 80, w: 16, h: 160 },
        { x: 80, y: 316, w: 16, h: 404 },
        { x: 80, y: 800, w: 16, h: 220 },
        { x: 1504, y: 80, w: 16, h: 200 },
        { x: 1504, y: 360, w: 16, h: 380 },
        { x: 1504, y: 820, w: 16, h: 200 },
        { x: 500, y: 80, w: 16, h: 150 },
        { x: 500, y: 302, w: 16, h: 126 },
        { x: 920, y: 80, w: 16, h: 420 },
        { x: 80, y: 420, w: 230, h: 16 },
        { x: 382, y: 420, w: 328, h: 16 },
        { x: 782, y: 420, w: 154, h: 16 },
        { x: 540, y: 420, w: 16, h: 600 },
        { x: 540, y: 720, w: 150, h: 16 },
        { x: 762, y: 720, w: 198, h: 16 },
        { x: 960, y: 500, w: 16, h: 320 },
        { x: 960, y: 892, w: 16, h: 128 },
        { x: 920, y: 500, w: 600, h: 16 },
        { x: 240, y: 210, w: 110, h: 46, cover: true },
        { x: 220, y: 640, w: 120, h: 44, cover: true },
        { x: 1160, y: 720, w: 130, h: 48, cover: true }
      ],
      1: [
        { x: 80, y: 80, w: 1440, h: 16 },
        { x: 80, y: 1004, w: 1440, h: 16 },
        { x: 80, y: 80, w: 16, h: 230 },
        { x: 80, y: 390, w: 16, h: 630 },
        { x: 1504, y: 80, w: 16, h: 230 },
        { x: 1504, y: 390, w: 16, h: 630 },
        { x: 600, y: 80, w: 16, h: 190 },
        { x: 600, y: 342, w: 16, h: 154 },
        { x: 1080, y: 80, w: 16, h: 190 },
        { x: 1080, y: 342, w: 16, h: 434 },
        { x: 540, y: 480, w: 280, h: 16 },
        { x: 892, y: 480, w: 204, h: 16 },
        { x: 540, y: 480, w: 16, h: 540 },
        { x: 540, y: 760, w: 280, h: 16 },
        { x: 892, y: 760, w: 204, h: 16 },
        { x: 260, y: 260, w: 110, h: 44, cover: true },
        { x: 1240, y: 260, w: 110, h: 44, cover: true }
      ]
    };

    const BOMB_SITES = {
      A: { id: 'A', label: 'Bomb Site A (Kitchen)', floor: 0, x: 295, y: 150, radius: 58 },
      B: { id: 'B', label: 'Bomb Site B (Home Office)', floor: 0, x: 1250, y: 620, radius: 58 }
    };

    const STAIR_CONNECTOR = {
      f0Zone: { x: 670, y: 570, radius: 52 },
      f1Zone: { x: 670, y: 610, radius: 52 }
    };

    function rectCircleCollides(rect, cx, cy, cr) {
      const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
      const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
      const dx = cx - closestX;
      const dy = cy - closestY;
      return (dx * dx + dy * dy) < (cr * cr);
    }

    function segmentIntersectsRect(x1, y1, x2, y2, rect) {
      let t0 = 0;
      let t1 = 1;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const checks = [
        [-dx, x1 - rect.x],
        [dx, rect.x + rect.w - x1],
        [-dy, y1 - rect.y],
        [dy, rect.y + rect.h - y1]
      ];
      for (const [p, q] of checks) {
        if (Math.abs(p) < 1e-8) {
          if (q < 0) return false;
        } else {
          const r = q / p;
          if (p < 0) {
            if (r > t1) return false;
            if (r > t0) t0 = r;
          } else {
            if (r < t0) return false;
            if (r < t1) t1 = r;
          }
        }
      }
      return t0 <= t1;
    }

    function getRoomAt(floor, x, y) {
      const list = ROOMS_BY_FLOOR[floor] || [];
      for (const r of list) {
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
          return r.name;
        }
      }
      return 'House Sector';
    }
