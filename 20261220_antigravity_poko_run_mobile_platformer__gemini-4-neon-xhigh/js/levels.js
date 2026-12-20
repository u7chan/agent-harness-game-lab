// ステージデータ定義 (タイルサイズ T=48, 全13行, groundRow=11)
(function () {
  const ROWS = 13;
  const GROUND_ROW = 11;

  function createBuilder(id, name, theme, width, timeLimit = 300) {
    const tiles = new Map(); // "x,y" -> { type, content, hitsLeft, bump, hitAt }
    const pipes = [];        // { x, y, w:2, h }
    const coins = [];        // { x, y, collected:false, phase }
    const enemies = [];      // { type, x, y }
    const lifts = [];        // { x, y, w, minX, maxX, minY, maxY, vx, vy }
    let spawn = { x: 2.5, y: GROUND_ROW };
    let goalX = width - 12;

    const key = (x, y) => `${x},${y}`;

    const setTile = (x, y, type, content = null) => {
      x = Math.round(x);
      y = Math.round(y);
      if (x < 0 || x >= width || y < 0 || y >= ROWS) return;
      tiles.set(key(x, y), {
        x, y, type, content,
        hitsLeft: content === 'coin5' ? 5 : 1,
        bump: 0,
        bumpV: 0,
      });
    };

    const api = {
      spawn(x, y = GROUND_ROW) { spawn = { x, y }; return api; },
      ground(x0, x1, topRow = GROUND_ROW) {
        for (let x = x0; x <= x1; x++) {
          setTile(x, topRow, 'ground');
          for (let y = topRow + 1; y < ROWS; y++) setTile(x, y, 'dirt');
        }
        return api;
      },
      brick(x, y, content = null) { setTile(x, y, 'brick', content); return api; },
      bricks(x0, x1, y) {
        for (let x = x0; x <= x1; x++) setTile(x, y, 'brick', null);
        return api;
      },
      q(x, y, content = 'coin') { setTile(x, y, 'question', content); return api; },
      block(x, y) { setTile(x, y, 'solid', null); return api; },
      pipe(x, h, baseRow = GROUND_ROW) {
        const y = baseRow - h;
        pipes.push({ x, y, w: 2, h });
        return api;
      },
      stairsUp(x, maxH, baseRow = GROUND_ROW) {
        for (let i = 0; i < maxH; i++) {
          for (let j = 0; j <= i; j++) {
            setTile(x + i, baseRow - 1 - j, 'solid', null);
          }
        }
        return api;
      },
      stairsDown(x, maxH, baseRow = GROUND_ROW) {
        for (let i = 0; i < maxH; i++) {
          for (let j = 0; j < maxH - i; j++) {
            setTile(x + i, baseRow - 1 - j, 'solid', null);
          }
        }
        return api;
      },
      coin(x, y) { coins.push({ x, y, collected: false, phase: x * 0.5 }); return api; },
      coinRow(x0, x1, y) {
        for (let x = x0; x <= x1; x++) api.coin(x, y);
        return api;
      },
      coinArc(x0, baseRow, count, peak = 2.0) {
        for (let i = 0; i < count; i++) {
          const t = count > 1 ? i / (count - 1) : 0.5;
          const y = baseRow - Math.sin(t * Math.PI) * peak;
          api.coin(x0 + i, y);
        }
        return api;
      },
      mushroom(x, y = GROUND_ROW) { enemies.push({ type: 'mushroom', x, y }); return api; },
      turtle(x, y = GROUND_ROW) { enemies.push({ type: 'turtle', x, y }); return api; },
      lift(x, y, wTiles, rangeX, rangeY, speed = 1.4) {
        lifts.push({ x, y, w: wTiles, rangeX, rangeY, speed, phase: 0 });
        return api;
      },
      goal(x) { goalX = x; return api; },
      build() {
        return { id, name, theme, width, rows: ROWS, groundRow: GROUND_ROW, timeLimit, spawn, goalX, tiles, pipes, coins, enemies, lifts };
      },
    };
    return api;
  }

  function buildStage1() {
    // 1-1 みどりの丘 — 王道＆超気持ちいいファーストステージ！
    const b = createBuilder('1-1', 'みどりの丘', 'day', 132, 300);
    b.spawn(2.2, 11);

    // 地面（谷は3箇所、どれも2〜3タイルで安全＆スリルあり）
    b.ground(0, 40)
      .ground(43, 62)
      .ground(65, 92)
      .ground(95, 131);

    // 導入：すぐ目の前にハテナブロック & キノコ敵 & コイン
    b.q(10, 8, 'coin')
      .coinArc(7, 9.2, 3, 0.8)
      .mushroom(14, 11)
      .brick(16, 8)
      .q(17, 8, 'mushroom')
      .brick(18, 8)
      .q(19, 8, 'coin')
      .brick(20, 8)
      .q(18, 5, 'coin');

    // 土管ステップゾーン + 敵
    b.pipe(24, 2)
      .coinArc(24, 7.2, 2, 0.6)
      .pipe(30, 3)
      .mushroom(28, 11)
      .pipe(36, 4)
      .turtle(34, 11)
      .mushroom(39, 11);

    // 谷1 (41..42)
    b.coinArc(40.5, 9.2, 3, 1.8);

    // 中盤：連続レンガ & ボーナスコイン & スター
    b.mushroom(47, 11)
      .brick(46, 8)
      .q(47, 8, 'mushroom')
      .brick(48, 8)
      .bricks(49, 54, 5)
      .coinRow(49, 54, 4)
      .mushroom(51, 5)
      .turtle(55, 11)
      .brick(57, 8, 'star')
      .q(60, 8, 'coin');

    // 谷2 (63..64)
    b.coinArc(62.5, 9.2, 3, 2.0);

    // 甲羅ストライクが超楽しい直線ゾーン
    b.turtle(68, 11)
      .mushroom(71, 11)
      .mushroom(73, 11)
      .mushroom(75, 11)
      .brick(70, 8, 'coin5')
      .q(74, 8, 'coin')
      .pipe(79, 2)
      .coinArc(82, 8.8, 4, 1.2)
      .brick(83, 5, '1up')
      .pipe(87, 3)
      .mushroom(90, 11);

    // 谷3 (93..94) + 小階段
    b.coinArc(92.5, 9.0, 3, 1.8)
      .stairsUp(97, 4)
      .stairsDown(102, 4)
      .mushroom(106, 11)
      .turtle(108, 11);

    // ゴール前の大きな階段ピラミッド
    b.stairsUp(111, 5)
      .block(116, 10).block(116, 9).block(116, 8).block(116, 7).block(116, 6);

    // ゴールフラッグ & お城 (goalX=121 -> お城 125〜129)
    b.goal(121);
    return b.build();
  }

  function buildStage2() {
    // 1-2 夕焼けの谷 — 動くリフト & 連続土管 & 甲羅コンボ！
    const b = createBuilder('1-2', '夕焼けの谷', 'sunset', 138, 300);
    b.spawn(2.2, 11);

    b.ground(0, 22)
      .ground(28, 52)
      .ground(58, 86)
      .ground(95, 137);

    // 導入
    b.q(7, 8, 'mushroom')
      .coinRow(9, 13, 8.5)
      .mushroom(12, 11)
      .turtle(16, 11)
      .pipe(19, 3);

    // 谷1 + 動く横リフト
    b.lift(23, 8.5, 2.6, 1.4, 0, 1.35)
      .coinArc(23.5, 7.2, 4, 1.4);

    // 高低レンガと土管の谷
    b.pipe(29, 2)
      .mushroom(33, 11)
      .brick(34, 8)
      .q(35, 8, 'coin')
      .brick(36, 8, 'coin5')
      .pipe(39, 4)
      .turtle(42, 11)
      .mushroom(45, 11)
      .mushroom(47, 11)
      .q(44, 5, 'star')
      .coinRow(46, 50, 7.8)
      .bricks(43, 45, 8)
      .pipe(50, 2);

    // 谷2 + 縦に揺れるリフト
    b.lift(53.5, 8, 2.6, 0, 2.0, 1.45)
      .coinArc(53.5, 5.5, 3, 1.0);

    // コイン&ブロック連続ボーナス地帯
    b.q(61, 8, 'mushroom')
      .turtle(65, 11)
      .mushroom(68, 11)
      .mushroom(70, 11)
      .brick(72, 8)
      .q(73, 8, '1up')
      .brick(74, 8)
      .stairsUp(77, 3)
      .pipe(82, 3)
      .coinArc(81, 6.2, 3, 0.8);

    // 谷3 + ダブルリフト渡り
    b.lift(88, 9, 2.4, 1.0, 0, 1.5)
      .lift(92, 6.8, 2.4, 0, 1.5, 1.4)
      .coinArc(88.5, 6.2, 5, 1.6);

    // フィニッシュラン
    b.turtle(98, 11)
      .mushroom(101, 11)
      .mushroom(103, 11)
      .q(104, 8, 'coin')
      .brick(105, 8, 'coin5')
      .stairsUp(111, 6)
      .block(117, 10).block(117, 9).block(117, 8).block(117, 7).block(117, 6).block(117, 5);

    b.goal(125);
    return b.build();
  }

  function buildStage3() {
    // 1-3 雲のハイウェイ — アスレチック＆スター無敵ダッシュ！
    const b = createBuilder('1-3', '雲のハイウェイ', 'sky', 142, 320);
    b.spawn(2.2, 11);

    b.ground(0, 16)
      .ground(22, 36)
      .ground(50, 66)
      .ground(80, 96)
      .ground(108, 141);

    // スタート直後パワーアップ
    b.q(6, 8, 'mushroom')
      .q(8, 8, 'coin')
      .mushroom(11, 11)
      .stairsUp(13, 3);

    // 浮島1
    b.coinArc(17, 6.8, 4, 1.3)
      .bricks(18, 20, 9);

    // 第2陸地
    b.turtle(25, 11)
      .pipe(28, 3)
      .q(31, 8, 'coin')
      .mushroom(33, 11)
      .bricks(34, 36, 6)
      .coinRow(34, 36, 5);

    // 空中アスレチック連地帯 (37..49)
    b.lift(38.5, 8.5, 2.5, 1.2, 0, 1.6)
      .bricks(43, 45, 8)
      .coinRow(43, 45, 6.6)
      .lift(47.2, 8.0, 2.2, 0, 1.8, 1.45);

    // スター無敵ラッシュゾーン！
    b.q(53, 8, 'star')
      .mushroom(56, 11)
      .turtle(58, 11)
      .mushroom(60, 11)
      .mushroom(62, 11)
      .turtle(64, 11)
      .coinRow(55, 65, 9.6);

    // 空中レンガ橋 (67..79)
    b.coinArc(67, 7.8, 3, 1.3)
      .bricks(69, 72, 9)
      .q(71, 6, '1up')
      .mushroom(70.5, 9)
      .lift(74.8, 7.5, 2.5, 1.5, 0, 1.55)
      .coinRow(75, 78, 5.8);

    // 第4陸地
    b.pipe(82, 2)
      .turtle(86, 11)
      .brick(87, 8, 'mushroom')
      .q(88, 8, 'coin')
      .brick(89, 8, 'coin5')
      .pipe(92, 4)
      .mushroom(94, 11);

    // ラスト前の天空ブリッジ
    b.lift(98.5, 8.5, 2.5, 1.2, 0, 1.6)
      .bricks(103, 105, 8)
      .coinArc(100, 6.0, 6, 1.5);

    // ゴールピラミッド
    b.mushroom(112, 11)
      .turtle(115, 11)
      .stairsUp(118, 6)
      .block(124, 10).block(124, 9).block(124, 8).block(124, 7).block(124, 6).block(124, 5);

    b.goal(129);
    return b.build();
  }

  window.LEVEL_BUILDERS = [buildStage1, buildStage2, buildStage3];
})();
