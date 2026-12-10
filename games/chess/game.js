import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const ChessCtor = Chess;
  let chess = new ChessCtor();
  let selected = null;
  let orientation = "white";
  let localMode = true;
  let party = { isParty: false, playerIndex: -1, state: null, members: [] };
  let promotionMove = null;
  let toastTimer = null;
  const glyph = {wK:"♔",wQ:"♕",wR:"♖",wB:"♗",wN:"♘",wP:"♙",bK:"♚",bQ:"♛",bR:"♜",bB:"♝",bN:"♞",bP:"♟"};
  const names = {w:"White",b:"Black"};
  const files = "abcdefgh";
  const pieceUrl = (piece) => "https://lichess1.org/assets/piece/cburnett/" + piece.color + piece.type.toUpperCase() + ".svg";
  const isMyTurn = () => !party.isParty || (party.status === "playing" && party.playerIndex >= 0 && party.playerIndex === (chess.turn() === "w" ? 0 : 1));
  const notify = (message) => { const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2200); };
  function loadState(state) {
    if (!state || !state.fen) return;
    try {
      const restored = new ChessCtor();
      if (Array.isArray(state.history) && state.history.length) state.history.forEach((san) => restored.move(san));
      else restored.load(state.fen);
      if (restored.fen() !== state.fen) restored.load(state.fen);
      chess=restored;selected=null;hidePromotion();render();
    } catch (e) { console.warn("Ignored invalid shared chess position",e); }
  }
  function publish() {
    if (!party.isParty || !window.DocsParty) return;
    const state={fen:chess.fen(),history:chess.history(),lastMove:chess.history({verbose:true}).slice(-1)[0] ? {from:chess.history({verbose:true}).slice(-1)[0].from,to:chess.history({verbose:true}).slice(-1)[0].to} : null,updatedAt:Date.now()};
    window.DocsParty.sendState(state,{white:0,black:0});
  }
  function squares() {
    const order=[];
    for(let r=0;r<8;r++)for(let f=0;f<8;f++){
      const file=orientation==="white"?f:7-f,rank=orientation==="white"?8-r:r+1;
      order.push(files[file]+rank);
    }
    return order;
  }
  function render() {
    const board=$("board");board.innerHTML="";
    const verbose=chess.history({verbose:true});const last=verbose[verbose.length-1];
    const checked=chess.isCheck()?chess.turn()+"K":null;
    const legal=selected?chess.moves({square:selected,verbose:true}):[];
    const targets=new Set(legal.map(m=>m.to));
    squares().forEach((square,index)=>{
      const file=square.charCodeAt(0)-97,rank=Number(square[1]);
      const el=document.createElement("button");el.type="button";el.className="square "+(((file+rank)%2===0)?"light":"dark");el.setAttribute("role","gridcell");el.setAttribute("aria-label",square);
      if(square===selected)el.classList.add("selected");
      if(last&&(square===last.from||square===last.to))el.classList.add("last-move");
      const p=chess.get(square);
      if(checked && p && p.color+p.type.toUpperCase()===checked)el.classList.add("check");
      if(p){const img=document.createElement("img");img.className="piece";img.alt="";img.draggable=false;img.src=pieceUrl(p);img.onerror=()=>{img.remove();const fallback=document.createElement("span");fallback.className="piece-fallback "+(p.color==="b"?"black":"white");fallback.textContent=glyph[p.color+p.type.toUpperCase()];el.appendChild(fallback);};el.appendChild(img);}
      if(targets.has(square)){const marker=document.createElement("span");marker.className=p?"legal-capture":"legal-dot";el.appendChild(marker);}
      if(file=== (orientation==="white"?0:7)){const coord=document.createElement("span");coord.className="coord rank";coord.textContent=rank;el.appendChild(coord);}
      if(rank===(orientation==="white"?1:8)){const coord=document.createElement("span");coord.className="coord file";coord.textContent=files[file];el.appendChild(coord);}
      el.addEventListener("click",()=>clickSquare(square));board.appendChild(el);
    });
    updateInfo();
  }
  function updateInfo(){
    const turn=chess.turn(),over=chess.isGameOver();
    let status=over?(chess.isCheckmate()?names[turn==="w"?"b":"w"]+" wins by checkmate":chess.isStalemate()?"Draw by stalemate":chess.isThreefoldRepetition()?"Draw by repetition":chess.isInsufficientMaterial()?"Draw — insufficient material":"Draw — 50-move rule"):names[turn]+" to move";
    if(!over&&chess.isCheck())status+=" · Check";
    $("status").textContent=status;
    $("statusDetail").textContent=over?"Game finished":party.isParty&&party.status!=="playing"?"Waiting for the host to start":!isMyTurn()?"Waiting for your opponent":"Select a piece to move";
    $("turnDot").style.background=turn==="w"?"#eee":"#777";
    const topColor=orientation==="white"?"b":"w",bottomColor=topColor==="b"?"w":"b";
    const topMember=party.members.find(m=>Number(m.playerIndex)===(topColor==="w"?0:1));
    const bottomMember=party.members.find(m=>Number(m.playerIndex)===(bottomColor==="w"?0:1));
    $("topName").textContent=party.isParty?(topMember?.name||names[topColor]):names[topColor];
    $("bottomName").textContent=party.isParty?(bottomMember?.name||names[bottomColor])+" (you)":names[bottomColor];
    $("topSub").textContent=topColor===turn?"To move":"Playing";
    $("bottomSub").textContent=bottomColor===turn?"To move":"Playing";
    $("topClock").textContent=topColor===turn?"●":"—";$("bottomClock").textContent=bottomColor===turn?"●":"—";
    $("topClock").classList.toggle("active",topColor===turn);$("bottomClock").classList.toggle("active",bottomColor===turn);
    const history=chess.history();$("moveCount").textContent=history.length+" moves";
    const list=$("moveList");list.innerHTML="";
    if(!history.length){list.innerHTML='<div class="empty-moves">Your moves will appear here.</div>';return;}
    for(let i=0;i<history.length;i+=2){const row=document.createElement("div");row.className="move-pair";const num=document.createElement("span");num.className="move-number";num.textContent=(i/2+1)+".";const white=document.createElement("span");white.className="move-san";white.textContent=history[i]||"";const black=document.createElement("span");black.className="move-san";black.textContent=history[i+1]||"";row.append(num,white,black);list.appendChild(row);}
    list.scrollTop=list.scrollHeight;
  }
  function clickSquare(square){
    if(chess.isGameOver())return;
    if(party.isParty&&party.status!=="playing"){notify("The host will start the game when everyone has joined.");return;}
    if(!isMyTurn()){notify("It's your opponent's turn.");return;}
    const piece=chess.get(square);
    if(selected){
      const moves=chess.moves({square:selected,verbose:true}).filter(m=>m.to===square);
      if(moves.length){const needsPromotion=moves.some(m=>m.promotion);if(needsPromotion){showPromotion(selected,square);return;}makeMove(selected,square);return;}
    }
    if(piece&&piece.color===chess.turn()){selected=square;render();return;}
    selected=null;render();
  }
  function showPromotion(from,to){promotionMove={from,to};const color=chess.turn();const wrap=$("promotionChoices");wrap.innerHTML="";["q","r","b","n"].forEach(type=>{const button=document.createElement("button");const img=document.createElement("img");img.src=pieceUrl({color,type});img.alt=type;button.appendChild(img);button.addEventListener("click",()=>{hidePromotion();makeMove(from,to,type);});wrap.appendChild(button);});$("promotionBackdrop").hidden=false;}
  function hidePromotion(){promotionMove=null;$("promotionBackdrop").hidden=true;}
  function makeMove(from,to,promotion){
    try{const move=chess.move({from,to,promotion:promotion||"q"});if(!move)return;selected=null;render();publish();if(chess.isCheckmate())notify("Checkmate!");else if(chess.isDraw())notify("The game is a draw.");}
    catch(e){selected=null;render();}
  }
  function reset(){chess=new ChessCtor();selected=null;hidePromotion();render();publish();}
  $("flipBoard").addEventListener("click",()=>{orientation=orientation==="white"?"black":"white";render();});
  $("newGame").addEventListener("click",()=>{if(party.isParty&&!party.isHost){notify("Only the party host can start a new game.");return;}reset();});
  $("resetGame").addEventListener("click",()=>{if(party.isParty&&!party.isHost){notify("Only the party host can start a new game.");return;}reset();});
  $("undoMove").addEventListener("click",()=>{if(party.isParty){notify("Takebacks are disabled in party games.");return;}if(chess.undo()){selected=null;render();}});
  $("localMode").addEventListener("click",()=>{localMode=true;party.isParty=false;$("localMode").classList.add("active");$("partyMode").classList.remove("active");$("modeNote").textContent="Pass the device between players. White moves first.";$("connection").innerHTML="<i></i> Local game";$("syncLabel").textContent="Moves saved locally";render();});
  $("partyMode").addEventListener("click",()=>{if(!party.isParty){notify("Open Chess through a party to use online play.");return;}localMode=false;$("localMode").classList.remove("active");$("partyMode").classList.add("active");$("modeNote").textContent="White is player 1. Black is player 2. Moves sync automatically.";});
  if(window.DocsParty){window.DocsParty.init({onChange:(next)=>{
    party={...party,...next};
    if(next.isParty){localMode=false;$("localMode").classList.remove("active");$("partyMode").classList.add("active");$("partyMode").disabled=false;$("modeNote").textContent="Online party · White plays first, then Black. Moves sync automatically.";$("connection").innerHTML="<i></i> Party connected";$("syncLabel").textContent="Live party sync";if(next.state)loadState(next.state);else if(next.playerIndex===0)publish();}
    else{$("connection").innerHTML="<i></i> Local game";}
    if(next.reason==="state"&&next.state)loadState(next.state);render();
  }});}
  render();
})();
