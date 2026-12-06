/**
 * Host-side game bridge injected into every raw HTML game in the feed.
 *
 * Games never receive same-origin access. They can only emit the three allowed
 * signal types; the host validates message.source and message type before any
 * UI state changes, and replies with REWARD_GRANTED for ad requests.
 */

const HOST_BRIDGE = `<script>
(function () {
  var rewardCallbacks = [];

  function post(type, detail) {
    try {
      window.parent.postMessage({
        source: "forgevyn-game",
        type: type,
        detail: detail && typeof detail === "object" ? detail : {}
      }, "*");
    } catch (error) {}
  }

  window.ForgeVyn = {
    requestRevive: function () {
      post("REQUEST_AD", { kind: "revive" });
    },
    requestReward: function (type) {
      post("REQUEST_AD", {
        kind: "reward",
        rewardType: typeof type === "string" ? type.slice(0, 60) : "default"
      });
    },
    onRewardGranted: function (cb) {
      if (typeof cb === "function") rewardCallbacks.push(cb);
    },
    gameOver: function (detail) {
      post("GAME_OVER", detail || {});
    },
    playTimePing: function (seconds) {
      post("PLAY_TIME_PING", {
        seconds: Math.max(0, Math.floor(Number(seconds) || 0))
      });
    }
  };

  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || data.source !== "forgevyn-host" || data.type !== "REWARD_GRANTED") return;

    var detail = data.detail && typeof data.detail === "object" ? data.detail : {};
    rewardCallbacks.slice().forEach(function (cb) {
      try { cb(detail); } catch (error) {}
    });
  });

  // Active-time heartbeat: only counts seconds while the game tab is visible.
  var activeSeconds = 0;
  var lastTick = Date.now();
  window.setInterval(function () {
    var now = Date.now();
    if (!document.hidden) {
      activeSeconds += Math.floor((now - lastTick) / 1000);
    }
    lastTick = now;
    post("PLAY_TIME_PING", { seconds: activeSeconds });
  }, 5000);
})();
<\/script>`;

/** Put the host bridge at the top of a raw HTML game, before its own scripts. */
export function injectHostBridge(html: string): string {
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}${HOST_BRIDGE}`);
  }

  if (/<body[^>]*>/i.test(html)) {
    return html.replace(/<body[^>]*>/i, (match) => `${match}${HOST_BRIDGE}`);
  }

  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${HOST_BRIDGE}</head>`);
  }

  if (/^<!doctype[^>]*>/i.test(html)) {
    return html.replace(/^<!doctype[^>]*>/i, (match) => `${match}${HOST_BRIDGE}`);
  }

  return `${HOST_BRIDGE}${html}`;
}
