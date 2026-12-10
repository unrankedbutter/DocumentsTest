import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";

(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const ChessCtor = Chess;

  // Lichess cburnett pieces (open assets, widely used)
  const PIECE_BASE = "https://lichess1.org/assets/piece/cburnett/";
  const pieceSrc = (color, type) => PIECE_BASE + color + type.toUpperCase() + ".svg";

  const FILES = "abcdefgh";
  const PROMO_TYPES = ["q", "r", "b", "n"];

  let chess = new ChessCtor();
  let selected = null;
  let orientation = "white";
  let localMode = true;
  let party = { isParty: false, playerIndex: -1, state: null, members: [], status: "", isHost: false };
  let promotionMove = null;
  let toastTimer = null;
  let animating = false;
  let pieceEls = new Map(); // square -> HTMLElement
  let muted = false;
  let audioCtx = null;
  let lastMoveHighlight = null;
  let gameOver = false;
  let drawOffer = null; // { from: playerIndex, at: timestamp }

  // ---- Sound system (synthesized, no external assets needed) ----
  function ensureAudio() {
    if (!audioCtx) {
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      } catch (e) {
        return null;
      }
    }
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function tone(freq, duration, type = "sine", gain = 0.08, delay = 0) {
    const ctx = ensureAudio();
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function playSound(kind) {
    if (muted) return;
    ensureAudio();
    switch (kind) {
      case "move":
        tone(420, 0.07, "triangle", 0.06);
        break;
      case "capture":
        tone(180, 0.05, "square", 0.05);
        tone(120, 0.12, "sawtooth", 0.04, 0.04);
        break;
      case "check":
        tone(520, 0.08, "square", 0.05);
        tone(680, 0.1, "triangle", 0.05, 0.07);
        break;
      case "castle":
        tone(360, 0.06, "triangle", 0.05);
        tone(300, 0.08, "triangle", 0.04, 0.05);
        break;
      case "promote":
        tone(440, 0.08, "sine", 0.05);
        tone(550, 0.1, "sine", 0.05, 0.07);
        tone(660, 0.12, "sine", 0.05, 0.14);
        break;
      case "checkmate":
        tone(300, 0.15, "square", 0.06);
        tone(240, 0.2, "square", 0.05, 0.12);
        tone(180, 0.3, "sawtooth", 0.04, 0.25);
        break;
      case "gameend":
        tone(400, 0.1, "sine", 0.05);
        tone(320, 0.18, "sine", 0.04, 0.1);
        break;
      default:
        tone(400, 0.06, "triangle", 0.05);
    }
  }

  // ---- Helpers ----
  const isMyTurn = () => {
    if (gameOver) return false;
    if (!party.isParty) return true;
    return party.status === "playing" && party.playerIndex >= 0 &&
      party.playerIndex === (chess.turn() === "w" ? 0 : 1);
  };

  const notify = (message) => {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
  };

  function squareToPos(square) {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    let col = orientation === "white" ? file : 7 - file;
    let row = orientation === "white" ? 7 - rank : rank;
    return { left: col * 12.5, top: row * 12.5 };
  }

  function boardSquaresOrder() {
    const order = [];
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const file = orientation === "white" ? f : 7 - f;
        const rank = orientation === "white" ? 8 - r : r + 1;
        order.push(FILES[file] + rank);
      }
    }
    return order;
  }

  // ---- Board rendering (static squares once) ----
  function buildSquares() {
    const container = $("squares");
    container.innerHTML = "";
    boardSquaresOrder().forEach((sq, index) => {
      const file = sq.charCodeAt(0) - 97;
      const rank = Number(sq[1]);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "square " + ((file + rank) % 2 === 0 ? "dark" : "light");
      btn.dataset.square = sq;
      btn.setAttribute("aria-label", sq);
      btn.addEventListener("click", () => onSquareClick(sq));
      container.appendChild(btn);
    });
  }

  function clearHighlights() {
    $("highlights").innerHTML = "";
  }

  function addHighlight(square, className) {
    const pos = squareToPos(square);
    const el = document.createElement("div");
    el.className = "hl " + className;
    el.style.left = pos.left + "%";
    el.style.top = pos.top + "%";
    $("highlights").appendChild(el);
  }

  function renderHighlights() {
    clearHighlights();
    if (lastMoveHighlight) {
      addHighlight(lastMoveHighlight.from, "last-move");
      addHighlight(lastMoveHighlight.to, "last-move");
    }
    if (chess.isCheck()) {
      const board = chess.board();
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const p = board[r][f];
          if (p && p.type === "k" && p.color === chess.turn()) {
            addHighlight(FILES[f] + (8 - r), "check");
          }
        }
      }
    }
    if (selected) {
      addHighlight(selected, "selected");
      const legal = chess.moves({ square: selected, verbose: true });
      legal.forEach((m) => {
        addHighlight(m.to, m.captured ? "legal-capture" : "legal-dot");
      });
    }
  }

  function createPieceEl(color, type, square) {
    const el = document.createElement("div");
    el.className = "piece";
    el.dataset.square = square;
    el.dataset.color = color;
    el.dataset.type = type;
    const img = document.createElement("img");
    img.src = pieceSrc(color, type);
    img.alt = color + type;
    img.draggable = false;
    el.appendChild(img);
    const pos = squareToPos(square);
    el.style.left = pos.left + "%";
    el.style.top = pos.top + "%";
    // No entrance animation — avoid pop on select/re-render
    $("piecesLayer").appendChild(el);
    return el;
  }

  function syncPiecesFromBoard(animateMove) {
    const board = chess.board();
    const current = new Map(); // square -> {color, type}

    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r][f];
        if (p) {
          const sq = FILES[f] + (8 - r);
          current.set(sq, { color: p.color, type: p.type });
        }
      }
    }

    // Remove pieces that are gone (except during capture animation handled separately)
    for (const [sq, el] of pieceEls) {
      if (!current.has(sq)) {
        if (!el.classList.contains("capturing") && !el.classList.contains("captured-out")) {
          el.remove();
          pieceEls.delete(sq);
        }
      }
    }

    // Add / update pieces
    for (const [sq, info] of current) {
      let el = pieceEls.get(sq);
      if (el && (el.dataset.color !== info.color || el.dataset.type !== info.type)) {
        // promotion or replacement
        el.remove();
        pieceEls.delete(sq);
        el = null;
      }
      if (!el) {
        el = createPieceEl(info.color, info.type, sq);
        pieceEls.set(sq, el);
      } else {
        const pos = squareToPos(sq);
        el.style.left = pos.left + "%";
        el.style.top = pos.top + "%";
        el.dataset.square = sq;
      }
    }
  }

  function movePieceVisual(from, to, options = {}) {
    return new Promise((resolve) => {
      const el = pieceEls.get(from);
      if (!el) {
        resolve();
        return;
      }

      // Handle captured piece
      const capturedEl = pieceEls.get(to);
      if (capturedEl && capturedEl !== el) {
        capturedEl.classList.add("capturing", "captured-out");
        setTimeout(() => {
          capturedEl.remove();
          if (pieceEls.get(to) === capturedEl) pieceEls.delete(to);
        }, 180);
      }

      // Animate move
      pieceEls.delete(from);
      pieceEls.set(to, el);
      el.dataset.square = to;
      const pos = squareToPos(to);
      // Force reflow so transition applies
      void el.offsetWidth;
      el.style.left = pos.left + "%";
      el.style.top = pos.top + "%";
      el.style.zIndex = "5";

      // Castling: also move rook
      if (options.castleRook) {
        const { from: rf, to: rt } = options.castleRook;
        const rook = pieceEls.get(rf);
        if (rook) {
          pieceEls.delete(rf);
          pieceEls.set(rt, rook);
          rook.dataset.square = rt;
          const rp = squareToPos(rt);
          void rook.offsetWidth;
          rook.style.left = rp.left + "%";
          rook.style.top = rp.top + "%";
        }
      }

      // En passant capture visual
      if (options.epSquare) {
        const epEl = pieceEls.get(options.epSquare);
        if (epEl) {
          epEl.classList.add("capturing", "captured-out");
          setTimeout(() => {
            epEl.remove();
            if (pieceEls.get(options.epSquare) === epEl) pieceEls.delete(options.epSquare);
          }, 180);
        }
      }

      setTimeout(() => {
        el.style.zIndex = "";
        resolve();
      }, 230);
    });
  }

  function rebuildAllPieces() {
    $("piecesLayer").innerHTML = "";
    pieceEls.clear();
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r][f];
        if (p) {
          const sq = FILES[f] + (8 - r);
          const el = createPieceEl(p.color, p.type, sq);
          pieceEls.set(sq, el);
        }
      }
    }
  }

  // ---- UI updates ----
  function materialCaptured() {
    const start = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 0 };
    const whiteLeft = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
    const blackLeft = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
    chess.board().forEach((row) => {
      row.forEach((p) => {
        if (!p) return;
        if (p.color === "w") whiteLeft[p.type]++;
        else blackLeft[p.type]++;
      });
    });
    const order = ["q", "r", "b", "n", "p"];
    const whiteCaptured = []; // pieces white captured (black pieces)
    const blackCaptured = [];
    order.forEach((t) => {
      for (let i = 0; i < start[t] - blackLeft[t]; i++) whiteCaptured.push({ color: "b", type: t });
      for (let i = 0; i < start[t] - whiteLeft[t]; i++) blackCaptured.push({ color: "w", type: t });
    });
    return { whiteCaptured, blackCaptured };
  }

  function renderCaptured() {
    const { whiteCaptured, blackCaptured } = materialCaptured();
    // bottom is white perspective by default
    const bottomIsWhite = orientation === "white";
    const bottomCaps = bottomIsWhite ? whiteCaptured : blackCaptured;
    const topCaps = bottomIsWhite ? blackCaptured : whiteCaptured;
    const fill = (el, list) => {
      el.innerHTML = list.map((p) =>
        `<img src="${pieceSrc(p.color, p.type)}" alt="">`
      ).join("");
    };
    fill($("bottomCaptured"), bottomCaps);
    fill($("topCaptured"), topCaps);
  }

  function renderMoveList() {
    const history = chess.history({ verbose: true });
    const list = $("moveList");
    $("moveCount").textContent = history.length + (history.length === 1 ? " move" : " moves");
    if (!history.length) {
      list.innerHTML = '<div class="empty-moves">Your moves will appear here.</div>';
      return;
    }
    let html = "";
    for (let i = 0; i < history.length; i += 2) {
      const num = Math.floor(i / 2) + 1;
      const w = history[i];
      const b = history[i + 1];
      const wLatest = i === history.length - 1;
      const bLatest = i + 1 === history.length - 1;
      html += `<div class="move-row"><span class="move-num">${num}.</span>` +
        `<span class="move-san${wLatest ? " latest" : ""}">${w.san}</span>` +
        `<span class="move-san${bLatest ? " latest" : ""}">${b ? b.san : ""}</span></div>`;
    }
    list.innerHTML = html;
    list.scrollTop = list.scrollHeight;
  }

  function updateStatus() {
    const status = $("status");
    const detail = $("statusDetail");
    const turnDot = $("turnDot");
    const turn = chess.turn();
    const name = turn === "w" ? "White" : "Black";

    if (chess.isCheckmate()) {
      const winner = turn === "w" ? "Black" : "White";
      status.textContent = "Checkmate";
      detail.textContent = winner + " wins";
      turnDot.className = "turn-dot ended";
      gameOver = true;
    } else if (chess.isDraw()) {
      status.textContent = "Draw";
      if (chess.isStalemate()) detail.textContent = "Stalemate";
      else if (chess.isThreefoldRepetition()) detail.textContent = "Threefold repetition";
      else if (chess.isInsufficientMaterial()) detail.textContent = "Insufficient material";
      else detail.textContent = "Game drawn";
      turnDot.className = "turn-dot ended";
      gameOver = true;
    } else {
      gameOver = false;
      status.textContent = name + " to move";
      detail.textContent = chess.isCheck() ? "Check!" : (isMyTurn() ? "Make your move" : "Waiting…");
      turnDot.className = "turn-dot" + (turn === "b" ? " black" : "");
    }

    // Player labels
    const bottomIsWhite = orientation === "white";
    $("bottomName").textContent = bottomIsWhite ? "White" : "Black";
    $("topName").textContent = bottomIsWhite ? "Black" : "White";

    if (party.isParty && party.members && party.members.length) {
      const whiteMember = party.members.find((m) => Number(m.playerIndex) === 0);
      const blackMember = party.members.find((m) => Number(m.playerIndex) === 1);
      if (whiteMember) {
        const el = bottomIsWhite ? $("bottomName") : $("topName");
        el.textContent = whiteMember.name || "White";
      }
      if (blackMember) {
        const el = bottomIsWhite ? $("topName") : $("bottomName");
        el.textContent = blackMember.name || "Black";
      }
    }

    const myColor = party.isParty
      ? (party.playerIndex === 0 ? "w" : party.playerIndex === 1 ? "b" : null)
      : null;

    if (bottomIsWhite) {
      $("bottomSub").textContent = gameOver ? "Game over" : (turn === "w" ? "Your turn" : "Waiting");
      $("topSub").textContent = gameOver ? "Game over" : (turn === "b" ? "Their turn" : "Waiting");
      if (party.isParty) {
        $("bottomSub").textContent = myColor === "w"
          ? (turn === "w" ? "Your turn" : "Opponent's turn")
          : (turn === "w" ? "Opponent's turn" : "Your turn");
        $("topSub").textContent = myColor === "b"
          ? (turn === "b" ? "Your turn" : "Opponent's turn")
          : (turn === "b" ? "Opponent's turn" : "Your turn");
      }
    } else {
      $("bottomSub").textContent = gameOver ? "Game over" : (turn === "b" ? "Your turn" : "Waiting");
      $("topSub").textContent = gameOver ? "Game over" : (turn === "w" ? "Their turn" : "Waiting");
    }

    $("bottomClock").classList.toggle("active", !gameOver && ((bottomIsWhite && turn === "w") || (!bottomIsWhite && turn === "b")));
    $("topClock").classList.toggle("active", !gameOver && ((bottomIsWhite && turn === "b") || (!bottomIsWhite && turn === "w")));
  }

  function render(opts = {}) {
    if (!opts.skipPieces) {
      // On orientation change or full reset, rebuild
      if (opts.rebuild) rebuildAllPieces();
      else syncPiecesFromBoard();
    }
    renderHighlights();
    renderMoveList();
    renderCaptured();
    updateStatus();
  }

  // ---- Move handling ----
  function onSquareClick(square) {
    if (animating || gameOver) return;
    if (!isMyTurn()) {
      if (party.isParty) notify("It's not your turn.");
      return;
    }

    const piece = chess.get(square);

    if (selected) {
      if (selected === square) {
        selected = null;
        renderHighlights();
        return;
      }

      const legal = chess.moves({ square: selected, verbose: true });
      const match = legal.find((m) => m.to === square);
      if (match) {
        if (match.flags.includes("p")) {
          // promotion
          promotionMove = { from: selected, to: square };
          showPromotion(match.color);
          selected = null;
          renderHighlights();
          return;
        }
        doMove(selected, square);
        return;
      }

      // Select another own piece
      if (piece && piece.color === chess.turn()) {
        selected = square;
        renderHighlights();
        return;
      }

      selected = null;
      renderHighlights();
      return;
    }

    if (piece && piece.color === chess.turn()) {
      selected = square;
      renderHighlights();
    }
  }

  async function doMove(from, to, promotion) {
    if (animating) return;
    let move;
    try {
      move = chess.move({ from, to, promotion: promotion || undefined });
    } catch (e) {
      selected = null;
      renderHighlights();
      return;
    }
    if (!move) {
      selected = null;
      renderHighlights();
      return;
    }

    selected = null;
    animating = true;
    lastMoveHighlight = { from: move.from, to: move.to };

    const opts = {};
    if (move.flags.includes("k") || move.flags.includes("q")) {
      // castling rook
      if (move.flags.includes("k")) {
        opts.castleRook = move.color === "w"
          ? { from: "h1", to: "f1" }
          : { from: "h8", to: "f8" };
      } else {
        opts.castleRook = move.color === "w"
          ? { from: "a1", to: "d1" }
          : { from: "a8", to: "d8" };
      }
    }
    if (move.flags.includes("e")) {
      // en passant
      opts.epSquare = move.to[0] + move.from[1];
    }

    await movePieceVisual(move.from, move.to, opts);

    // If promotion, update the piece type visually
    if (move.promotion) {
      const el = pieceEls.get(move.to);
      if (el) {
        el.dataset.type = move.promotion;
        const img = el.querySelector("img");
        if (img) img.src = pieceSrc(move.color, move.promotion);
      }
    }

    // Sounds
    if (chess.isCheckmate()) playSound("checkmate");
    else if (chess.isCheck()) playSound("check");
    else if (move.flags.includes("p")) playSound("promote");
    else if (move.flags.includes("k") || move.flags.includes("q")) playSound("castle");
    else if (move.captured) playSound("capture");
    else playSound("move");

    if (chess.isCheckmate()) notify("Checkmate!");
    else if (chess.isDraw()) {
      playSound("gameend");
      notify("The game is a draw.");
    } else if (chess.isCheck()) notify("Check!");

    animating = false;
    render({ skipPieces: true });
    // Ensure piece map matches board after special moves
    syncPiecesFromBoard();
    publish();
  }

  function showPromotion(color) {
    const wrap = $("promotionChoices");
    wrap.innerHTML = "";
    PROMO_TYPES.forEach((type) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.innerHTML = `<img src="${pieceSrc(color, type)}" alt="${type}">`;
      btn.addEventListener("click", () => {
        hidePromotion();
        if (promotionMove) {
          doMove(promotionMove.from, promotionMove.to, type);
          promotionMove = null;
        }
      });
      wrap.appendChild(btn);
    });
    $("promotionBackdrop").hidden = false;
  }

  function hidePromotion() {
    promotionMove = null;
    $("promotionBackdrop").hidden = true;
  }

  // ---- Party / state ----
  function loadState(state) {
    if (!state || !state.fen) return;
    try {
      const restored = new ChessCtor();
      if (Array.isArray(state.history) && state.history.length) {
        state.history.forEach((san) => {
          try { restored.move(san); } catch (e) { /* skip bad */ }
        });
      } else {
        restored.load(state.fen);
      }
      if (restored.fen() !== state.fen) restored.load(state.fen);
      chess = restored;
      selected = null;
      hidePromotion();
      gameOver = chess.isGameOver();
      if (state.lastMove) lastMoveHighlight = state.lastMove;
      else {
        const verbose = chess.history({ verbose: true });
        const last = verbose[verbose.length - 1];
        lastMoveHighlight = last ? { from: last.from, to: last.to } : null;
      }
      if (state.drawOffer) drawOffer = state.drawOffer;
      else drawOffer = null;
      if (state.gameOver) {
        gameOver = true;
        if (state.result) {
          $("status").textContent = state.result;
          $("statusDetail").textContent = "Game over";
          $("turnDot").className = "turn-dot ended";
        }
      }
      rebuildAllPieces();
      render({ skipPieces: true });
      updatePartyControls();
      updateDrawBanner();
    } catch (e) {
      console.warn("Ignored invalid shared chess position", e);
    }
  }

  function publish() {
    if (!party.isParty || !window.DocsParty) return;
    const verbose = chess.history({ verbose: true });
    const last = verbose[verbose.length - 1];
    const state = {
      fen: chess.fen(),
      history: chess.history(),
      lastMove: last ? { from: last.from, to: last.to } : null,
      drawOffer: drawOffer,
      gameOver: gameOver,
      result: gameOver ? ($("status").textContent || "") : null,
      updatedAt: Date.now()
    };
    window.DocsParty.sendState(state, { white: 0, black: 0 });
  }

  function reset() {
    chess = new ChessCtor();
    selected = null;
    hidePromotion();
    lastMoveHighlight = null;
    gameOver = false;
    drawOffer = null;
    rebuildAllPieces();
    render({ skipPieces: true });
    updatePartyControls();
    updateDrawBanner();
    publish();
  }


  function updatePartyControls() {
    const inParty = Boolean(party.isParty);
    const undo = $("undoMove");
    const offer = $("offerDrawBtn");
    if (undo) undo.hidden = inParty;
    if (offer) offer.hidden = !inParty || gameOver || party.playerIndex < 0;
  }

  function updateDrawBanner() {
    const banner = $("drawOfferBanner");
    if (!banner) return;
    if (!party.isParty || !drawOffer || gameOver) {
      banner.hidden = true;
      return;
    }
    const myIndex = party.playerIndex;
    // Show accept/decline only to the opponent
    if (myIndex >= 0 && Number(drawOffer.from) !== Number(myIndex)) {
      banner.hidden = false;
      $("drawOfferText").textContent = "Your opponent offered a draw";
    } else if (myIndex >= 0 && Number(drawOffer.from) === Number(myIndex)) {
      banner.hidden = false;
      $("drawOfferText").textContent = "Draw offer sent — waiting for response";
      // Hide accept for the offerer
      $("acceptDrawBtn").hidden = true;
      $("declineDrawBtn").textContent = "Cancel offer";
    } else {
      banner.hidden = true;
    }
    if (myIndex >= 0 && Number(drawOffer.from) !== Number(myIndex)) {
      $("acceptDrawBtn").hidden = false;
      $("declineDrawBtn").textContent = "Decline";
    }
  }

  function offerDraw() {
    if (!party.isParty || gameOver) return;
    if (party.playerIndex < 0) {
      notify("You are not a player in this game.");
      return;
    }
    if (drawOffer && Number(drawOffer.from) === Number(party.playerIndex)) {
      notify("You already offered a draw.");
      return;
    }
    drawOffer = { from: party.playerIndex, at: Date.now() };
    updateDrawBanner();
    publish();
    notify("Draw offered");
  }

  function acceptDraw() {
    if (!party.isParty || !drawOffer || gameOver) return;
    if (Number(drawOffer.from) === Number(party.playerIndex)) return;
    gameOver = true;
    drawOffer = null;
    $("status").textContent = "Draw";
    $("statusDetail").textContent = "Agreed by both players";
    $("turnDot").className = "turn-dot ended";
    playSound("gameend");
    updateDrawBanner();
    updatePartyControls();
    publish();
    notify("Draw agreed");
  }

  function declineDraw() {
    if (!drawOffer) return;
    // Offerer's cancel or opponent's decline
    drawOffer = null;
    updateDrawBanner();
    publish();
    notify("Draw offer declined");
  }

  // ---- Event bindings ----
  $("flipBoard").addEventListener("click", () => {
    orientation = orientation === "white" ? "black" : "white";
    buildSquares();
    rebuildAllPieces();
    render({ skipPieces: true });
  });

  $("newGame").addEventListener("click", () => {
    if (party.isParty && !party.isHost) {
      notify("Only the party host can start a new game.");
      return;
    }
    reset();
  });

  $("resetGame").addEventListener("click", () => {
    if (party.isParty && !party.isHost) {
      notify("Only the party host can start a new game.");
      return;
    }
    reset();
  });

  $("undoMove").addEventListener("click", () => {
    if (party.isParty) {
      notify("Takebacks are disabled in party games.");
      return;
    }
    if (chess.undo()) {
      selected = null;
      const verbose = chess.history({ verbose: true });
      const last = verbose[verbose.length - 1];
      lastMoveHighlight = last ? { from: last.from, to: last.to } : null;
      gameOver = false;
      rebuildAllPieces();
      render({ skipPieces: true });
    }
  });

  $("resignBtn").addEventListener("click", () => {
    if (gameOver) return;
    if (party.isParty && party.playerIndex < 0) {
      notify("You are not a player in this game.");
      return;
    }
    const loserColor = party.isParty
      ? (party.playerIndex === 0 ? "White" : "Black")
      : (chess.turn() === "w" ? "White" : "Black");
    gameOver = true;
    drawOffer = null;
    $("status").textContent = "Resigned";
    $("statusDetail").textContent = (loserColor === "White" ? "Black" : "White") + " wins";
    $("turnDot").className = "turn-dot ended";
    playSound("gameend");
    updateDrawBanner();
    updatePartyControls();
    notify(loserColor + " resigned");
    publish();
  });

  if ($("offerDrawBtn")) $("offerDrawBtn").addEventListener("click", offerDraw);
  if ($("acceptDrawBtn")) $("acceptDrawBtn").addEventListener("click", acceptDraw);
  if ($("declineDrawBtn")) $("declineDrawBtn").addEventListener("click", declineDraw);

  $("localMode").addEventListener("click", () => {
    localMode = true;
    party.isParty = false;
    $("localMode").classList.add("active");
    $("partyMode").classList.remove("active");
    $("modeNote").textContent = "Pass the device between players. White moves first.";
    $("connection").innerHTML = "<i></i> Local game";
    $("syncLabel").textContent = "Moves saved locally";
    render();
  });

  $("partyMode").addEventListener("click", () => {
    if (!party.isParty) {
      notify("Open Chess through a party to use online play.");
      return;
    }
    localMode = false;
    $("localMode").classList.remove("active");
    $("partyMode").classList.add("active");
    $("modeNote").textContent = "White is player 1. Black is player 2. Moves sync automatically.";
  });

  $("muteBtn").addEventListener("click", () => {
    muted = !muted;
    $("muteBtn").textContent = muted ? "🔇" : "🔊";
    $("muteBtn").setAttribute("aria-pressed", muted ? "true" : "false");
    $("muteBtn").title = muted ? "Unmute sounds" : "Mute sounds";
    if (!muted) playSound("move");
  });

  // Unlock audio on first interaction
  document.addEventListener("pointerdown", () => ensureAudio(), { once: true });

  if (window.DocsParty) {
    window.DocsParty.init({
      onChange: (next) => {
        party = { ...party, ...next };
        if (next.isParty) {
          localMode = false;
          $("localMode").classList.remove("active");
          $("partyMode").classList.add("active");
          $("partyMode").disabled = false;
          $("modeNote").textContent = "Online party · White plays first, then Black. Moves sync automatically.";
          $("connection").innerHTML = "<i></i> Party connected";
          $("syncLabel").textContent = "Live party sync";
          if (next.state) loadState(next.state);
          else if (next.playerIndex === 0) publish();
        } else {
          $("connection").innerHTML = "<i></i> Local game";
        }
        if (next.reason === "state" && next.state) loadState(next.state);
        updateStatus();
        renderHighlights();
        updatePartyControls();
        updateDrawBanner();
      }
    });
  }

  // Init
  buildSquares();
  rebuildAllPieces();
  render({ skipPieces: true });
  updatePartyControls();
  updateDrawBanner();
})();
