import {
  FORGEVYN_MINI_ENGINE,
  FORGEVYN_MINI_ENGINE_VERSION,
  MINI_ENGINE_API,
} from "./mini-engine";
import {
  STARTER_TEMPLATE_IDS,
  STARTER_TEMPLATE_METADATA,
  isStarterTemplateId,
  type StarterTemplateId,
  type StarterTemplateSummary,
} from "./starter-template-meta";

export type StarterTemplate = StarterTemplateSummary & {
  html: string;
};

const SHELL_HEAD = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>__TITLE__ · ForgeVyn Starter</title>
  <style>
    :root { color-scheme: dark; }
    html, body {
      margin: 0; width: 100%; height: 100%; overflow: hidden;
      background: #060913; overscroll-behavior: none;
    }
    body {
      display: flex; align-items: center; justify-content: center;
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    }
    #game {
      position: relative;
      width: min(100vw, 56.25vh);
      height: min(100vh, 177.7778vw);
      aspect-ratio: 9 / 16;
      overflow: hidden;
      background: #060913;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    canvas { display: block; width: 100%; height: 100%; }
    .hint {
      position: absolute; left: 0; right: 0; bottom: 10px;
      text-align: center; color: rgba(226, 232, 240, .55);
      font-size: 11px; letter-spacing: .02em; pointer-events: none;
    }
  </style>
</head>
<body>
  <main id="game" data-forgevyn-ratio="9:16">
    <canvas id="stage" aria-label="__TITLE__ game"></canvas>
    <div class="hint">__HINT__</div>
  </main>
  <script>
__FORGEVYN_ENGINE__
__GAME_CODE__
  </script>
</body>
</html>`;

const SHELL_FOOT = "";

function shell(metadata: StarterTemplateSummary, hint: string): string {
  return `${SHELL_HEAD}${SHELL_FOOT}`
    .replace("__TITLE__", () => metadata.name)
    .replace("__TITLE__", () => metadata.name)
    .replace("__HINT__", () => hint)
    .replace("__FORGEVYN_ENGINE__", () => FORGEVYN_MINI_ENGINE)
    .replace("__GAME_CODE__", () => GAME_CODE[metadata.id]);
}

const LANE_RUNNER_GAME = String.raw`    var canvas = document.getElementById('stage');
    var game = ForgeVynMini.create({ canvas: canvas, highScoreKey: 'lane-runner' });
    var ctx = game.ctx;
    var W = game.width;
    var H = game.height;
    var LANES = [W * 0.22, W * 0.5, W * 0.78];
    var lane = 1;
    var targetX = LANES[lane];
    var player = { x: targetX, y: H - 92, w: 44, h: 62 };
    var hazards = [];
    var gems = [];
    var elapsed = 0;
    var speed = 430;
    var hazardTimer = 0.7;
    var gemTimer = 1.2;
    var hint = document.querySelector('.hint');
    if (hint) hint.textContent = 'Tap to switch lanes · Arrow keys also work';

    function reset() {
      lane = 1;
      targetX = LANES[lane];
      player.x = targetX;
      player.y = H - 92;
      hazards = [];
      gems = [];
      elapsed = 0;
      speed = 430;
      hazardTimer = 0.7;
      gemTimer = 1.2;
    }

    game.onRestart(reset);
    reset();

    function switchLane(direction) {
      if (game.isOver()) return;
      lane = ForgeVynMini.clamp(lane + direction, 0, 2);
      targetX = LANES[lane];
      game.sound.play('jump');
    }

    game.input.on('down', function () {
      if (game.isOver()) return;
      lane = (lane + 1) % 3;
      targetX = LANES[lane];
      game.sound.play('jump');
    });

    game.input.on('keydown', function (event) {
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        switchLane(-1);
      } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
        switchLane(1);
      } else if ((event.key === 'r' || event.key === 'R') && game.isOver()) {
        game.requestRevive();
      }
    });

    game.onRewardGranted(function (reward) {
      if (reward.granted && (reward.kind === 'revive' || reward.kind === 'reward')) {
        game.restart();
      }
    });

    function spawnHazard() {
      var hazardLane = Math.floor(Math.random() * 3);
      hazards.push({ x: LANES[hazardLane], y: -60, w: 48, h: 58 });
    }

    function spawnGem() {
      var gemLane = Math.floor(Math.random() * 3);
      gems.push({ x: LANES[gemLane], y: -40, r: 12 });
    }

    function drawBackground() {
      game.clear('#060913');
      ctx.strokeStyle = 'rgba(34, 197, 94, .10)';
      ctx.lineWidth = 2;
      for (var index = 0; index < LANES.length; index += 1) {
        ctx.beginPath();
        ctx.moveTo(LANES[index], 0);
        ctx.lineTo(LANES[index], H);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255, 255, 255, .05)';
      for (var y = (elapsed * speed * 0.6) % 80; y < H; y += 80) {
        ctx.fillRect(0, y, W, 1);
      }
    }

    function drawPlayer() {
      ctx.save();
      ctx.translate(player.x, player.y);
      ctx.fillStyle = '#22c55e';
      ForgeVynMini.roundedRect(ctx, -player.w / 2, -player.h / 2, player.w, player.h, 12);
      ctx.fill();
      ctx.fillStyle = '#04120a';
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(12, 4);
      ctx.lineTo(-12, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function drawHazards() {
      for (var index = 0; index < hazards.length; index += 1) {
        var hazard = hazards[index];
        ctx.fillStyle = '#ef4444';
        ForgeVynMini.roundedRect(
          ctx,
          hazard.x - hazard.w / 2,
          hazard.y - hazard.h / 2,
          hazard.w,
          hazard.h,
          9
        );
        ctx.fill();
      }
    }

    function drawGems() {
      for (var index = 0; index < gems.length; index += 1) {
        var gem = gems[index];
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(gem.x, gem.y - gem.r);
        ctx.lineTo(gem.x + gem.r, gem.y);
        ctx.lineTo(gem.x, gem.y + gem.r);
        ctx.lineTo(gem.x - gem.r, gem.y);
        ctx.closePath();
        ctx.fill();
      }
    }

    function drawHud() {
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('SCORE ' + Math.floor(game.score.get()), 22, 42);
      ctx.fillStyle = 'rgba(226, 232, 240, .6)';
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillText('BEST ' + Math.floor(game.score.high()), 22, 66);
    }

    function drawOverlay() {
      ctx.fillStyle = 'rgba(6, 9, 19, .78)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.fillText('RUN OVER', W / 2, H * 0.38);
      ctx.fillStyle = '#22c55e';
      ctx.font = '700 26px system-ui, sans-serif';
      ctx.fillText('SCORE ' + Math.floor(game.score.get()), W / 2, H * 0.38 + 48);
      ctx.fillStyle = 'rgba(226, 232, 240, .65)';
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.fillText('BEST ' + Math.floor(game.score.high()), W / 2, H * 0.38 + 78);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.fillText('Tap to retry instantly', W / 2, H * 0.63);
      ctx.fillStyle = 'rgba(226, 232, 240, .55)';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText('Press R for a host revive', W / 2, H * 0.63 + 28);
    }

    function loop(dt) {
      drawBackground();

      if (game.isOver()) {
        drawHazards();
        drawGems();
        drawPlayer();
        drawHud();
        drawOverlay();
        return;
      }

      elapsed += dt;
      speed = Math.min(980, 430 + elapsed * 28);
      player.x = ForgeVynMini.lerp(player.x, targetX, Math.min(1, dt * 14));
      game.score.add(dt * 12);

      hazardTimer -= dt;
      if (hazardTimer <= 0) {
        spawnHazard();
        hazardTimer = Math.max(0.34, 0.82 - elapsed * 0.008);
      }

      gemTimer -= dt;
      if (gemTimer <= 0) {
        spawnGem();
        gemTimer = Math.max(0.72, 1.45 - elapsed * 0.005);
      }

      for (var hazardIndex = hazards.length - 1; hazardIndex >= 0; hazardIndex -= 1) {
        var hazard = hazards[hazardIndex];
        hazard.y += speed * dt;
        if (hazard.y - hazard.h / 2 > H + 30) {
          hazards.splice(hazardIndex, 1);
          continue;
        }
        var playerRect = {
          x: player.x - player.w / 2,
          y: player.y - player.h / 2,
          w: player.w,
          h: player.h
        };
        var hazardRect = {
          x: hazard.x - hazard.w / 2,
          y: hazard.y - hazard.h / 2,
          w: hazard.w,
          h: hazard.h
        };
        if (ForgeVynMini.rectsOverlap(playerRect, hazardRect)) {
          game.sound.play('hit');
          game.gameOver({ cause: 'hazard' });
          return;
        }
      }

      for (var gemIndex = gems.length - 1; gemIndex >= 0; gemIndex -= 1) {
        var gem = gems[gemIndex];
        gem.y += speed * 0.86 * dt;
        if (gem.y - gem.r > H + 20) {
          gems.splice(gemIndex, 1);
          continue;
        }
        if (ForgeVynMini.circlesOverlap(gem.x, gem.y, gem.r, player.x, player.y, 24)) {
          gems.splice(gemIndex, 1);
          game.score.add(25);
          game.sound.play('score');
        }
      }

      drawHazards();
      drawGems();
      drawPlayer();
      drawHud();
    }

    game.start(loop);`;

const TAP_ARCADE_GAME = String.raw`    var canvas = document.getElementById('stage');
    var game = ForgeVynMini.create({ canvas: canvas, highScoreKey: 'tap-arcade' });
    var ctx = game.ctx;
    var W = game.width;
    var H = game.height;
    var bird = { x: W * 0.32, y: H * 0.46, r: 18, vy: 0 };
    var pipes = [];
    var elapsed = 0;
    var spawnTimer = 0;
    var speed = 175;
    var hint = document.querySelector('.hint');
    if (hint) hint.textContent = 'Tap, click or press Space to flap';

    function reset() {
      bird.x = W * 0.32;
      bird.y = H * 0.46;
      bird.vy = 0;
      pipes = [];
      elapsed = 0;
      spawnTimer = 0.45;
      speed = 175;
    }

    game.onRestart(reset);
    reset();

    function flap() {
      if (game.isOver()) return;
      bird.vy = -350;
      game.sound.play('jump');
    }

    game.input.on('down', flap);
    game.input.on('keydown', function (event) {
      if (event.key === ' ' || event.key === 'Spacebar' || event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') {
        flap();
      } else if ((event.key === 'r' || event.key === 'R') && game.isOver()) {
        game.requestRevive();
      }
    });

    game.onRewardGranted(function (reward) {
      if (reward.granted && (reward.kind === 'revive' || reward.kind === 'reward')) {
        game.restart();
      }
    });

    function spawnPipe() {
      var gap = 190;
      var margin = 90;
      var top = margin + Math.random() * (H - margin * 2 - gap);
      pipes.push({ x: W + 55, top: top, gap: gap, w: 70, scored: false });
    }

    function drawBackground() {
      game.clear('#060913');
      ctx.fillStyle = 'rgba(34, 197, 94, .08)';
      for (var index = 0; index < 14; index += 1) {
        var x = (index * 97 + elapsed * 18) % (W + 60) - 30;
        var y = (index * 151) % H;
        ctx.beginPath();
        ctx.arc(x, y, 1.5 + (index % 2), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function drawBird() {
      ctx.save();
      ctx.translate(bird.x, bird.y);
      ctx.rotate(Math.max(-0.6, Math.min(0.9, bird.vy / 420)));
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(0, 0, bird.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#04120a';
      ctx.beginPath();
      ctx.arc(6, -5, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(28, 7);
      ctx.lineTo(14, 12);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function drawPipes() {
      ctx.fillStyle = '#22c55e';
      for (var index = 0; index < pipes.length; index += 1) {
        var pipe = pipes[index];
        ForgeVynMini.roundedRect(ctx, pipe.x, 0, pipe.w, pipe.top, 8);
        ctx.fill();
        ForgeVynMini.roundedRect(ctx, pipe.x, pipe.top + pipe.gap, pipe.w, H - pipe.top - pipe.gap, 8);
        ctx.fill();
      }
    }

    function drawHud() {
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.fillText('SCORE ' + Math.floor(game.score.get()), 22, 42);
      ctx.fillStyle = 'rgba(226, 232, 240, .6)';
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillText('BEST ' + Math.floor(game.score.high()), 22, 66);
    }

    function drawOverlay() {
      ctx.fillStyle = 'rgba(6, 9, 19, .78)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 32px system-ui, sans-serif';
      ctx.fillText('FLIGHT OVER', W / 2, H * 0.38);
      ctx.fillStyle = '#22c55e';
      ctx.font = '700 26px system-ui, sans-serif';
      ctx.fillText('SCORE ' + Math.floor(game.score.get()), W / 2, H * 0.38 + 48);
      ctx.fillStyle = 'rgba(226, 232, 240, .65)';
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.fillText('BEST ' + Math.floor(game.score.high()), W / 2, H * 0.38 + 78);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.fillText('Tap to retry instantly', W / 2, H * 0.63);
      ctx.fillStyle = 'rgba(226, 232, 240, .55)';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText('Press R for a host revive', W / 2, H * 0.63 + 28);
    }

    function loop(dt) {
      drawBackground();
      drawPipes();
      drawBird();

      if (game.isOver()) {
        drawHud();
        drawOverlay();
        return;
      }

      elapsed += dt;
      speed = Math.min(360, 175 + elapsed * 7);
      bird.vy += 1120 * dt;
      bird.y += bird.vy * dt;

      if (bird.y - bird.r < 0 || bird.y + bird.r > H) {
        game.sound.play('hit');
        game.gameOver({ cause: 'wall' });
        return;
      }

      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnPipe();
        spawnTimer = Math.max(0.92, 1.45 - elapsed * 0.01);
      }

      var birdRect = {
        x: bird.x - bird.r,
        y: bird.y - bird.r,
        w: bird.r * 2,
        h: bird.r * 2
      };

      for (var index = pipes.length - 1; index >= 0; index -= 1) {
        var pipe = pipes[index];
        pipe.x -= speed * dt;

        if (pipe.x + pipe.w < -20) {
          pipes.splice(index, 1);
          continue;
        }

        if (!pipe.scored && pipe.x + pipe.w < bird.x) {
          pipe.scored = true;
          game.score.add(1);
          game.sound.play('score');
        }

        var topRect = { x: pipe.x, y: 0, w: pipe.w, h: pipe.top };
        var bottomRect = {
          x: pipe.x,
          y: pipe.top + pipe.gap,
          w: pipe.w,
          h: H - pipe.top - pipe.gap
        };

        if (
          ForgeVynMini.rectsOverlap(birdRect, topRect) ||
          ForgeVynMini.rectsOverlap(birdRect, bottomRect)
        ) {
          game.sound.play('hit');
          game.gameOver({ cause: 'pipe' });
          return;
        }
      }

      drawHud();
    }

    game.start(loop);`;

const SHOOTER_CATCHER_GAME = String.raw`    var canvas = document.getElementById('stage');
    var game = ForgeVynMini.create({ canvas: canvas, highScoreKey: 'shooter-catcher' });
    var ctx = game.ctx;
    var W = game.width;
    var H = game.height;
    var player = { x: W / 2, y: H - 76, w: 56, h: 24 };
    var bullets = [];
    var enemies = [];
    var gems = [];
    var fireTimer = 0;
    var enemyTimer = 0.6;
    var gemTimer = 1.4;
    var elapsed = 0;
    var lives = 3;
    var flash = 0;
    var hint = document.querySelector('.hint');
    if (hint) hint.textContent = 'Move to aim · auto-fire is on';

    function reset() {
      player.x = W / 2;
      bullets = [];
      enemies = [];
      gems = [];
      fireTimer = 0;
      enemyTimer = 0.6;
      gemTimer = 1.4;
      elapsed = 0;
      lives = 3;
      flash = 0;
    }

    game.onRestart(reset);
    reset();

    function aim(x) {
      if (game.isOver()) return;
      player.x = ForgeVynMini.clamp(x, 34, W - 34);
    }

    game.input.on('move', function (event) {
      aim(event.x);
    });

    game.input.on('down', function (event) {
      aim(event.x);
    });

    game.input.on('keydown', function (event) {
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        aim(player.x - 52);
      } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
        aim(player.x + 52);
      } else if ((event.key === 'r' || event.key === 'R') && game.isOver()) {
        game.requestRevive();
      }
    });

    game.onRewardGranted(function (reward) {
      if (reward.granted && (reward.kind === 'revive' || reward.kind === 'reward')) {
        game.restart();
      }
    });

    function drawBackground() {
      game.clear('#060913');
      var glow = ctx.createRadialGradient(W / 2, H, 20, W / 2, H, H);
      glow.addColorStop(0, 'rgba(34, 197, 94, .14)');
      glow.addColorStop(1, 'rgba(6, 9, 19, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = 'rgba(255, 255, 255, .06)';
      for (var index = 0; index < 22; index += 1) {
        var x = (index * 83 + elapsed * 12) % W;
        var y = (index * 127) % H;
        ctx.fillRect(x, y, 1, 1);
      }
    }

    function drawPlayer() {
      ctx.save();
      ctx.translate(player.x, player.y);
      ctx.fillStyle = flash > 0 ? '#ef4444' : '#22c55e';
      ctx.beginPath();
      ctx.moveTo(0, -player.h);
      ctx.lineTo(player.w / 2, player.h / 2);
      ctx.lineTo(0, player.h / 4);
      ctx.lineTo(-player.w / 2, player.h / 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#04120a';
      ctx.fillRect(-4, -8, 8, 12);
      ctx.restore();
    }

    function drawBullets() {
      ctx.fillStyle = '#f8fafc';
      for (var index = 0; index < bullets.length; index += 1) {
        var bullet = bullets[index];
        ctx.fillRect(bullet.x - 2, bullet.y, 4, 16);
      }
    }

    function drawEnemies() {
      for (var index = 0; index < enemies.length; index += 1) {
        var enemy = enemies[index];
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.moveTo(enemy.x, enemy.y + enemy.r);
        ctx.lineTo(enemy.x + enemy.r, enemy.y - enemy.r * 0.4);
        ctx.lineTo(enemy.x + enemy.r * 0.35, enemy.y - enemy.r);
        ctx.lineTo(enemy.x - enemy.r * 0.35, enemy.y - enemy.r);
        ctx.lineTo(enemy.x - enemy.r, enemy.y - enemy.r * 0.4);
        ctx.closePath();
        ctx.fill();
      }
    }

    function drawGems() {
      ctx.fillStyle = '#facc15';
      for (var index = 0; index < gems.length; index += 1) {
        var gem = gems[index];
        ctx.beginPath();
        ctx.moveTo(gem.x, gem.y - 12);
        ctx.lineTo(gem.x + 12, gem.y);
        ctx.lineTo(gem.x, gem.y + 12);
        ctx.lineTo(gem.x - 12, gem.y);
        ctx.closePath();
        ctx.fill();
      }
    }

    function drawHud() {
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.fillText('SCORE ' + Math.floor(game.score.get()), 22, 42);
      ctx.fillStyle = '#22c55e';
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.fillText('LIVES ' + lives, 22, 70);
      ctx.fillStyle = 'rgba(226, 232, 240, .6)';
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('BEST ' + Math.floor(game.score.high()), W - 22, 42);
    }

    function drawOverlay() {
      ctx.fillStyle = 'rgba(6, 9, 19, .8)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 31px system-ui, sans-serif';
      ctx.fillText('SHIP DOWN', W / 2, H * 0.38);
      ctx.fillStyle = '#22c55e';
      ctx.font = '700 26px system-ui, sans-serif';
      ctx.fillText('SCORE ' + Math.floor(game.score.get()), W / 2, H * 0.38 + 48);
      ctx.fillStyle = 'rgba(226, 232, 240, .65)';
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.fillText('BEST ' + Math.floor(game.score.high()), W / 2, H * 0.38 + 78);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.fillText('Tap to retry instantly', W / 2, H * 0.63);
      ctx.fillStyle = 'rgba(226, 232, 240, .55)';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText('Press R for a host revive', W / 2, H * 0.63 + 28);
    }

    function loop(dt) {
      drawBackground();

      if (game.isOver()) {
        drawBullets();
        drawEnemies();
        drawGems();
        drawPlayer();
        drawHud();
        drawOverlay();
        return;
      }

      elapsed += dt;
      flash = Math.max(0, flash - dt);
      player.x = ForgeVynMini.clamp(
        player.x +
          ((game.input.isKeyDown('ArrowRight') || game.input.isKeyDown('d') ? 1 : 0) -
            (game.input.isKeyDown('ArrowLeft') || game.input.isKeyDown('a') ? 1 : 0)) *
            420 *
            dt,
        34,
        W - 34
      );

      fireTimer -= dt;
      if (fireTimer <= 0) {
        bullets.push({ x: player.x, y: player.y - 18 });
        fireTimer = 0.2;
      }

      enemyTimer -= dt;
      if (enemyTimer <= 0) {
        enemies.push({
          x: 34 + Math.random() * (W - 68),
          y: -30,
          r: 14 + Math.random() * 10,
          vy: 72 + Math.random() * 40 + elapsed * 3
        });
        enemyTimer = Math.max(0.3, 0.7 - elapsed * 0.008);
      }

      gemTimer -= dt;
      if (gemTimer <= 0) {
        gems.push({
          x: 30 + Math.random() * (W - 60),
          y: -24,
          vy: 90 + Math.random() * 40
        });
        gemTimer = Math.max(0.9, 1.8 - elapsed * 0.006);
      }

      for (var bulletIndex = bullets.length - 1; bulletIndex >= 0; bulletIndex -= 1) {
        var bullet = bullets[bulletIndex];
        bullet.y -= 620 * dt;
        if (bullet.y < -20) bullets.splice(bulletIndex, 1);
      }

      for (var enemyIndex = enemies.length - 1; enemyIndex >= 0; enemyIndex -= 1) {
        var enemy = enemies[enemyIndex];
        enemy.y += enemy.vy * dt;

        var hit = false;
        for (var bulletIndex2 = bullets.length - 1; bulletIndex2 >= 0; bulletIndex2 -= 1) {
          var bullet2 = bullets[bulletIndex2];
          if (ForgeVynMini.circlesOverlap(bullet2.x, bullet2.y, 7, enemy.x, enemy.y, enemy.r)) {
            bullets.splice(bulletIndex2, 1);
            hit = true;
            break;
          }
        }

        if (hit) {
          enemies.splice(enemyIndex, 1);
          game.score.add(10);
          game.sound.play('score');
          continue;
        }

        if (enemy.y - enemy.r > H) {
          enemies.splice(enemyIndex, 1);
          lives -= 1;
          flash = 0.25;
          game.sound.play('hit');
          if (lives <= 0) {
            game.gameOver({ cause: 'enemy' });
            return;
          }
        }
      }

      for (var gemIndex = gems.length - 1; gemIndex >= 0; gemIndex -= 1) {
        var gem = gems[gemIndex];
        gem.y += gem.vy * dt;
        if (gem.y - 12 > H) {
          gems.splice(gemIndex, 1);
          continue;
        }
        if (Math.abs(gem.x - player.x) < 42 && gem.y > player.y - 30) {
          gems.splice(gemIndex, 1);
          game.score.add(25);
          game.sound.play('score');
        }
      }

      drawBullets();
      drawEnemies();
      drawGems();
      drawPlayer();
      drawHud();
    }

    game.start(loop);`;

const QUICK_PUZZLE_GAME = String.raw`    var canvas = document.getElementById('stage');
    var game = ForgeVynMini.create({ canvas: canvas, highScoreKey: 'quick-puzzle' });
    var ctx = game.ctx;
    var W = game.width;
    var H = game.height;
    var board = { x: W * 0.09, y: H * 0.28, size: W * 0.82, gap: 12 };
    var target = 0;
    var timeLeft = 1.4;
    var hits = 0;
    var misses = 0;
    var won = false;
    var elapsed = 0;
    var hint = document.querySelector('.hint');
    if (hint) hint.textContent = 'Tap the glowing tile fast';

    function cellSize() {
      return (board.size - board.gap * 2) / 3;
    }

    function nextTarget() {
      var next = Math.floor(Math.random() * 9);
      if (next === target) next = (next + 1) % 9;
      target = next;
      timeLeft = Math.max(0.62, 1.4 - hits * 0.045);
    }

    function reset() {
      target = 0;
      hits = 0;
      misses = 0;
      won = false;
      elapsed = 0;
      nextTarget();
    }

    game.onRestart(reset);
    reset();

    function tileRect(index) {
      var size = cellSize();
      var col = index % 3;
      var row = Math.floor(index / 3);
      return {
        x: board.x + col * (size + board.gap),
        y: board.y + row * (size + board.gap),
        w: size,
        h: size
      };
    }

    function hitTile(index) {
      if (game.isOver()) return;

      if (index === target) {
        hits += 1;
        game.score.add(100);
        game.sound.play('score');
        if (hits >= 12) {
          won = true;
          game.score.commitHigh();
          game.gameOver({ won: true });
        } else {
          nextTarget();
        }
      } else {
        misses += 1;
        game.sound.play('hit');
        if (misses >= 3) {
          won = false;
          game.gameOver({ won: false });
        }
      }
    }

    game.input.on('down', function (event) {
      for (var index = 0; index < 9; index += 1) {
        var rect = tileRect(index);
        if (
          event.x >= rect.x &&
          event.x <= rect.x + rect.w &&
          event.y >= rect.y &&
          event.y <= rect.y + rect.h
        ) {
          hitTile(index);
          return;
        }
      }
    });

    game.input.on('keydown', function (event) {
      if ((event.key === 'r' || event.key === 'R') && game.isOver()) {
        game.requestRevive();
      }
      var number = Number(event.key);
      if (number >= 1 && number <= 9) {
        hitTile(number - 1);
      }
    });

    game.onRewardGranted(function (reward) {
      if (reward.granted && (reward.kind === 'revive' || reward.kind === 'reward')) {
        game.restart();
      }
    });

    function drawBackground() {
      game.clear('#060913');
      ctx.fillStyle = 'rgba(34, 197, 94, .08)';
      ctx.beginPath();
      ctx.arc(W / 2, H * 0.18, 160, 0, Math.PI * 2);
      ctx.fill();
    }

    function drawBoard() {
      for (var index = 0; index < 9; index += 1) {
        var rect = tileRect(index);
        var isTarget = index === target;
        ctx.fillStyle = isTarget ? '#22c55e' : 'rgba(255, 255, 255, .06)';
        ForgeVynMini.roundedRect(ctx, rect.x, rect.y, rect.w, rect.h, 16);
        ctx.fill();
        if (isTarget) {
          ctx.fillStyle = '#04120a';
          ctx.font = '800 30px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('TAP', rect.x + rect.w / 2, rect.y + rect.h / 2);
          ctx.textBaseline = 'alphabetic';
        }
      }
    }

    function drawHud() {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.fillText('SCORE ' + Math.floor(game.score.get()), 22, 42);
      ctx.fillStyle = '#22c55e';
      ctx.font = '700 16px system-ui, sans-serif';
      ctx.fillText('HITS ' + hits + '/12', 22, 70);
      ctx.fillStyle = '#fb7185';
      ctx.textAlign = 'right';
      ctx.fillText('MISSES ' + misses + '/3', W - 22, 42);
      ctx.fillStyle = 'rgba(226, 232, 240, .6)';
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillText('BEST ' + Math.floor(game.score.high()), W - 22, 70);

      var barWidth = W * 0.82;
      var barHeight = 8;
      var barX = (W - barWidth) / 2;
      var barY = board.y - 28;
      ctx.fillStyle = 'rgba(255, 255, 255, .08)';
      ForgeVynMini.roundedRect(ctx, barX, barY, barWidth, barHeight, 4);
      ctx.fill();
      ctx.fillStyle = timeLeft < 0.35 ? '#fb7185' : '#22c55e';
      ForgeVynMini.roundedRect(
        ctx,
        barX,
        barY,
        Math.max(0, barWidth * (timeLeft / 1.4)),
        barHeight,
        4
      );
      ctx.fill();
    }

    function drawOverlay() {
      ctx.fillStyle = 'rgba(6, 9, 19, .82)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = won ? '#22c55e' : '#fb7185';
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.fillText(won ? 'YOU WIN' : 'TIME OUT', W / 2, H * 0.38);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.fillText('SCORE ' + Math.floor(game.score.get()), W / 2, H * 0.38 + 48);
      ctx.fillStyle = 'rgba(226, 232, 240, .65)';
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.fillText('BEST ' + Math.floor(game.score.high()), W / 2, H * 0.38 + 78);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.fillText('Tap to retry instantly', W / 2, H * 0.63);
      ctx.fillStyle = 'rgba(226, 232, 240, .55)';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText('Press R for a host revive', W / 2, H * 0.63 + 28);
    }

    function loop(dt) {
      drawBackground();
      drawBoard();

      if (game.isOver()) {
        drawHud();
        drawOverlay();
        return;
      }

      elapsed += dt;
      timeLeft -= dt;

      if (timeLeft <= 0) {
        misses += 1;
        game.sound.play('hit');
        if (misses >= 3) {
          won = false;
          game.gameOver({ won: false });
          return;
        }
        nextTarget();
      }

      drawHud();
    }

    game.start(loop);`;

const GAME_CODE: Record<StarterTemplateId, string> = {
  "lane-runner": LANE_RUNNER_GAME,
  "tap-arcade": TAP_ARCADE_GAME,
  "shooter-catcher": SHOOTER_CATCHER_GAME,
  "quick-puzzle": QUICK_PUZZLE_GAME,
};

export const STARTER_TEMPLATES: readonly StarterTemplate[] =
  STARTER_TEMPLATE_METADATA.map((metadata) => ({
    ...metadata,
    html: shell(metadata, metadata.controls),
  }));

export { STARTER_TEMPLATE_IDS, isStarterTemplateId };
export type { StarterTemplateId, StarterTemplateSummary };

export function getStarterTemplate(slug: string): StarterTemplate | null {
  const normalized = slug.trim().toLowerCase();
  return (
    STARTER_TEMPLATES.find((template) => template.id === normalized) ?? null
  );
}

export function getTemplatePayload(slug: string) {
  const template = getStarterTemplate(slug);

  if (!template) {
    return {
      error: `Unknown template. Available: ${STARTER_TEMPLATE_IDS.join(", ")}.`,
    };
  }

  return {
    id: template.id,
    name: template.name,
    description: template.description,
    genre: template.genre,
    controls: template.controls,
    tags: template.tags,
    route: template.route,
    engine: {
      name: "ForgeVynMini",
      version: FORGEVYN_MINI_ENGINE_VERSION,
      inlined: true,
      api: MINI_ENGINE_API,
    },
    instructions:
      "Use this complete HTML as a starting point. Keep it self-contained, preserve the 9:16 container, and do not load external scripts or ad code. Publish through deploy_game, then publish the draft in Studio → Game Library.",
    code: template.html,
  };
}

export { FORGEVYN_MINI_ENGINE_VERSION, MINI_ENGINE_API };
