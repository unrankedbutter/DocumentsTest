/*
 * Small bridge between a game and the Docs document shell.
 *
 * Party-enabled games call DocsParty.init({ onChange }) and only allow local
 * interaction when DocsParty.canPlay(playerIndex) is true. State is exchanged
 * as plain JSON; the parent document saves the latest state in the shared room.
 */
(() => {
  "use strict";

  const listeners = new Set();
  const bridge = {
    context: null,
    state: null,
    scores: null,
    partyId: "",
    playerIndex: -1,
    isHost: false,
    status: "",
    members: []
  };

  function snapshot() {
    return {
      isParty: Boolean(bridge.context),
      playerIndex: bridge.playerIndex,
      isHost: bridge.isHost,
      status: bridge.status,
      members: bridge.members.slice(),
      state: bridge.state,
      scores: bridge.scores,
      partyId: bridge.partyId
    };
  }

  function emit(reason) {
    const detail = snapshot();
    detail.reason = reason;
    listeners.forEach((listener) => {
      try {
        listener(detail);
      } catch (error) {
        console.error("Party listener failed", error);
      }
    });
  }

  function send(message) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(message, "*");
      }
    } catch (error) {
      // Ignore a closed parent.
    }
  }

  function applyContext(payload) {
    const context = payload || {};
    bridge.context = context;
    bridge.playerIndex = Number.isFinite(Number(context.playerIndex)) ? Number(context.playerIndex) : -1;
    bridge.isHost = Boolean(context.isHost);
    bridge.status = String(context.status || "");
    bridge.partyId = String(context.partyId || "");
    bridge.members = Array.isArray(context.members) ? context.members.slice() : [];
    if (context.scores && typeof context.scores === "object") bridge.scores = context.scores;
    if (context.state && typeof context.state === "object") bridge.state = context.state;
    emit("context");
  }

  function applyState(payload) {
    const message = payload || {};
    if (message.state && typeof message.state === "object") bridge.state = message.state;
    if (message.scores && typeof message.scores === "object") bridge.scores = message.scores;
    if (Array.isArray(message.members)) bridge.members = message.members.slice();
    if (Number.isFinite(Number(message.playerIndex))) bridge.playerIndex = Number(message.playerIndex);
    emit("state");
  }

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "paperdocs:party-context") applyContext(data.payload);
    else if (data.type === "paperdocs:party-state") applyState(data.payload);
    else if (data.type === "paperdocs:party-end") {
      bridge.context = null;
      bridge.state = null;
      bridge.scores = null;
      bridge.playerIndex = -1;
      bridge.isHost = false;
      bridge.status = "";
      bridge.members = [];
      emit("end");
    }
  });

  function on(listener) {
    if (typeof listener !== "function") return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function init(options = {}) {
    if (typeof options.onChange === "function") on(options.onChange);
    send({ type: "paperdocs:ready" });
    // The parent may have loaded us before the context was ready.
    setTimeout(() => send({ type: "paperdocs:request-context" }), 30);
    return bridge;
  }

  function sendState(state, scores) {
    if (!bridge.context) return false;
    bridge.state = state;
    if (scores && typeof scores === "object") bridge.scores = scores;
    send({
      type: "paperdocs:state",
      payload: {
        state,
        scores: scores || bridge.scores || {}
      }
    });
    return true;
  }

  window.DocsParty = {
    init,
    on,
    sendState,
    get isParty() { return Boolean(bridge.context); },
    get playerIndex() { return bridge.playerIndex; },
    get isHost() { return bridge.isHost; },
    get members() { return bridge.members.slice(); },
    get state() { return bridge.state; },
    get scores() { return bridge.scores; },
    playerName(index) {
      const member = bridge.members.find((item) => Number(item.playerIndex) === Number(index));
      return member ? member.name : "Player " + (Number(index) + 1);
    },
    playerColor(index) {
      const member = bridge.members.find((item) => Number(item.playerIndex) === Number(index));
      return member && member.color ? member.color : (index === 0 ? "#0b57d0" : "#d93025");
    },
    canPlay(index) {
      return !bridge.context || bridge.playerIndex === Number(index);
    }
  };
})();
