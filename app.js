(() => {
  const SERVER = "https://checkmate-g1fb.onrender.com";
  const $ = id => document.getElementById(id);
  const socket = io(SERVER, { transports: ["websocket", "polling"], reconnection: true });

  const GLYPHS = {
    wk:"♔", wq:"♕", wr:"♖", wb:"♗", wn:"♘", wp:"♙",
    bk:"♚", bq:"♛", br:"♜", bb:"♝", bn:"♞", bp:"♟"
  };

  const state = {
    mode:"login",
    user:null,
    token:localStorage.getItem("checkmate_session")||"",
    rating:1000,
    room:"",
    seat:"",
    roomToken:"",
    board:null,
    selected:null,
    legal:[],
    pendingPromotion:null,
    currentState:null,
    queue:false,
    opponentRating:null,
    friends:[],
    incoming:[],
    outgoing:[]
  };

  let toastTimer;

  function toast(msg) {
    $("toast").textContent=msg;
    $("toast").classList.add("show");
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>$("toast").classList.remove("show"),2600);
  }

  function message(el,msg,bad=true) {
    el.textContent=msg;
    el.style.color=bad?"#a34c43":"#4b805b";
  }

  function emit(event,data={}) {
    return new Promise((resolve,reject)=>{
      if(!socket.connected)
        return reject(new Error("Not connected to the chess server."));

      socket.timeout(12000).emit(event,{
        ...data,
        session_token:state.token
      },(err,res)=>{
        if(err)return reject(new Error("The server took too long to respond."));
        if(!res)return reject(new Error("No response from server."));
        if(res.ok===false)return reject(new Error(res.error||"Something went wrong."));
        resolve(res);
      });
    });
  }

  function show(view) {
    ["authView","appView","gameView"].forEach(id=>{
      $(id).classList.toggle("hidden",id!==view);
    });
    window.scrollTo({top:0,behavior:"smooth"});
  }

  function authMode(mode) {
    state.mode=mode;

    document.querySelectorAll(".auth-tabs button").forEach(b=>{
      b.classList.toggle("active",b.dataset.auth===mode);
    });

    $("authTitle").textContent=mode==="login"?"Welcome back":"Join the game";
    $("authSubtitle").textContent=mode==="login"
      ?"Log in to continue your game."
      :"Create an account and make your first move.";

    $("identity").parentElement.classList.toggle("hidden",mode!=="login");
    $("emailLabel").classList.toggle("hidden",mode!=="register");
    $("usernameLabel").classList.toggle("hidden",mode!=="register");

    $("identity").required=mode==="login";
    $("email").required=mode==="register";
    $("username").required=mode==="register";

    $("password").autocomplete=mode==="login"
      ?"current-password":"new-password";

    $("authSubmit").innerHTML=mode==="login"
      ?'Log in <span>→</span>'
      :'Create account <span>→</span>';

    message($("authMessage"),"");
  }

  function updateUser(user,rating) {
    state.user=user;
    state.rating=rating||1000;

    $("welcomeName").textContent=user.username;
    $("profileName").textContent=user.username;
    $("myName").textContent=user.username;
    $("ratingValue").textContent=state.rating;
    $("profileRating").textContent=state.rating;
    $("headerAuth").textContent=user.username;

    show("appView");
    loadHistory();
    loadFriends();
  }

  async function refreshProfile() {
    try {
      const p=await emit("get_profile");

      state.rating=p.rating;
      $("ratingValue").textContent=p.rating;
      $("profileRating").textContent=p.rating;
      $("welcomeName").textContent=p.username;
      $("profileName").textContent=p.username;

    } catch(e) {
      toast(e.message);
    }
  }

  async function loadHistory() {
    try {
      const r=await emit("get_match_history");
      const host=$("historyList");

      host.innerHTML="";

      if(!r.games.length) {
        host.innerHTML='<div class="empty-state">No completed games yet. Your first result will show up here.</div>';
        return;
      }

      r.games.slice(0,8).forEach(g=>{
        const won=
          (g.result==="1-0"&&g.my_color==="white")||
          (g.result==="0-1"&&g.my_color==="black");

        const draw=g.result==="1/2-1/2";
        const result=draw?"DRAW":won?"WIN":"LOSS";
        const delta=Number(g.my_change||0);

        const item=document.createElement("div");
        item.className="history-item";

        item.innerHTML=`
          <div>
            <b>vs. ${escapeHtml(g.opponent)}</b>
            <small>${new Date(g.played_at).toLocaleDateString()} · ${g.reason||"Game"}</small>
          </div>
          <span class="${draw?"result-draw":won?"result-win":"result-loss"}">${result}</span>
          <span class="history-change">${delta>0?"+":""}${delta}</span>
        `;

        host.appendChild(item);
      });

    } catch(e) {
      $("historyList").innerHTML='<div class="empty-state">Could not load match history.</div>';
    }
  }

  // FRIENDS FEATURE

  function initFriendsUI() {
    if($("friendsPanel"))return;

    const panel=document.createElement("section");
    panel.id="friendsPanel";
    panel.className="panel friends-panel";

    panel.innerHTML=`
      <div class="panel-heading">
        <div>
          <div class="eyebrow">PLAY TOGETHER</div>
          <h2>Friends</h2>
        </div>
        <button id="refreshFriends" class="text-btn">Refresh ↻</button>
      </div>

      <form id="addFriendForm" class="add-friend-form">
        <input
          id="friendUsername"
          maxlength="20"
          autocomplete="off"
          placeholder="Enter a username"
          aria-label="Friend username"
          required
        >
        <button class="btn btn-primary" type="submit">＋ Add friend</button>
      </form>

      <div id="friendFeedback" class="friend-feedback" aria-live="polite"></div>

      <div class="friends-subheading">
        Friend requests <span id="requestCount">0</span>
      </div>

      <div id="friendRequests" class="friend-list">
        <div class="empty-state">No pending requests.</div>
      </div>

      <div class="friends-subheading">
        Your friends <span id="friendCount">0</span>
      </div>

      <div id="friendsList" class="friend-list">
        <div class="empty-state">Your friends will appear here.</div>
      </div>

      <div id="outgoingRequests" class="outgoing-requests"></div>
    `;

    $("appView").querySelector(".dashboard-grid").appendChild(panel);

    $("addFriendForm").addEventListener("submit",async e=>{
      e.preventDefault();

      const input=$("friendUsername");
      const username=input.value.trim();

      if(!username)return;

      const button=$("addFriendForm").querySelector("button");
      button.disabled=true;

      try {
        const r=await emit("add_friend",{username});

        message($("friendFeedback"),r.message,false);
        input.value="";

        await loadFriends();

      } catch(err) {
        message($("friendFeedback"),err.message,true);

      } finally {
        button.disabled=false;
      }
    });

    $("refreshFriends").onclick=loadFriends;

    $("friendRequests").addEventListener("click",async e=>{
      const button=e.target.closest("button[data-request]");
      if(!button)return;

      const id=Number(button.dataset.request);
      const accept=button.dataset.accept==="true";

      button.disabled=true;

      try {
        const r=await emit("respond_friend_request",{
          request_id:id,
          accept
        });

        toast(r.message);
        await loadFriends();

      } catch(err) {
        toast(err.message);
        button.disabled=false;
      }
    });

    $("friendsList").addEventListener("click",async e=>{
      const button=e.target.closest("button[data-invite]");
      if(!button)return;

      const friendId=Number(button.dataset.invite);

      button.disabled=true;
      button.textContent="Sending…";

      try {
        const r=await emit("invite_friend",{
          friend_id:friendId
        });

        const joined=await emit("reconnect_room",{
          room:r.room,
          token:r.token
        });

        enterRoom({
          room:r.room,
          seat:joined.seat,
          token:r.token,
          state:joined.state
        });

        toast(r.message||"Invitation sent.");

      } catch(err) {
        toast(err.message);
        button.disabled=false;
        button.textContent="Invite to play";
      }
    });
  }

  async function loadFriends() {
    if(!state.user||!socket.connected)return;

    initFriendsUI();

    try {
      const r=await emit("get_friends");

      state.friends=r.friends||[];
      state.incoming=r.incoming||[];
      state.outgoing=r.outgoing||[];

      renderFriends();

    } catch(err) {
      if($("friendsList")) {
        $("friendsList").innerHTML=
          `<div class="empty-state">${escapeHtml(err.message)}</div>`;
      }
    }
  }

  function renderFriends() {
    if(!$("friendsPanel"))return;

    $("requestCount").textContent=state.incoming.length;
    $("friendCount").textContent=state.friends.length;

    const requests=$("friendRequests");
    requests.innerHTML="";

    if(!state.incoming.length) {
      requests.innerHTML='<div class="empty-state">No pending requests.</div>';
    }

    state.incoming.forEach(req=>{
      const row=document.createElement("div");
      row.className="friend-row request-row";

      row.innerHTML=`
        <div class="friend-avatar">♟</div>

        <div class="friend-details">
          <b>${escapeHtml(req.username)}</b>
          <small>Wants to be your friend</small>
        </div>

        <div class="friend-actions">
          <button class="btn btn-primary"
            data-request="${Number(req.id)}"
            data-accept="true">Accept</button>

          <button class="btn btn-light"
            data-request="${Number(req.id)}"
            data-accept="false">Decline</button>
        </div>
      `;

      requests.appendChild(row);
    });

    const list=$("friendsList");
    list.innerHTML="";

    if(!state.friends.length) {
      list.innerHTML='<div class="empty-state">No friends yet. Add someone by their username.</div>';
    }

    state.friends.forEach(friend=>{
      const row=document.createElement("div");
      row.className="friend-row";

      row.innerHTML=`
        <div class="friend-avatar">♞</div>

        <div class="friend-details">
          <b>${escapeHtml(friend.username)}</b>
          <small>♟ ${Number(friend.rating)||1000} ELO</small>
        </div>

        <span class="friend-presence ${friend.online?"is-online":"is-offline"}">
          <i></i>${friend.online?"Online":"Offline"}
        </span>

        <button class="btn btn-light invite-friend-btn"
          data-invite="${Number(friend.id)}"
          ${friend.online?"":"disabled"}>
          Invite to play
        </button>
      `;

      list.appendChild(row);
    });

    const outgoing=$("outgoingRequests");

    outgoing.textContent=state.outgoing.length
      ?"Requests sent: "+state.outgoing.join(", ")
      :"";
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g,c=>({
      "&":"&amp;",
      "<":"&lt;",
      ">":"&gt;",
      '"':"&quot;",
      "'":"&#39;"
    }[c]));
  }

  // AUTHENTICATION

  $("authForm").addEventListener("submit",async e=>{
    e.preventDefault();

    const submit=$("authSubmit");
    submit.disabled=true;

    message($("authMessage"),"Connecting…",false);

    try {
      let res;

      if(state.mode==="login") {
        res=await emit("login",{
          identity:$("identity").value.trim(),
          password:$("password").value
        });

      } else {
        res=await emit("register",{
          username:$("username").value.trim(),
          email:$("email").value.trim(),
          password:$("password").value
        });
      }

      state.token=res.session_token;

      localStorage.setItem("checkmate_session",state.token);

      updateUser(res.user,res.rating);

      toast("Welcome to Checkmate, "+res.user.username+"!");

    } catch(err) {
      message($("authMessage"),err.message);

    } finally {
      submit.disabled=false;
    }
  });

  document.querySelectorAll(".auth-tabs button").forEach(b=>{
    b.addEventListener("click",()=>authMode(b.dataset.auth));
  });

  $("headerAuth").onclick=()=>{
    state.user?show("appView"):show("authView");
  };

  $("brandHome").onclick=e=>{
    e.preventDefault();
    state.user?show("appView"):show("authView");
  };

  $("navPlay").onclick=e=>{
    e.preventDefault();
    state.user?show("appView"):show("authView");
  };

  $("navRanks").onclick=e=>{
    e.preventDefault();

    state.user
      ?toast("A public leaderboard endpoint is not yet available on this server.")
      :show("authView");
  };

  $("refreshProfile").onclick=refreshProfile;

  $("logout").onclick=async()=>{
    try {
      await emit("logout");
    } catch(_) {}

    state.token="";
    state.user=null;

    localStorage.removeItem("checkmate_session");

    state.room="";
    state.roomToken="";

    show("authView");
    authMode("login");

    toast("You have logged out.");
  };

  // PRIVATE ROOMS

  async function createRoom() {
    try {
      const r=await emit("create_room");
      enterRoom(r);
    } catch(e) {
      toast(e.message);
    }
  }

  async function joinRoom() {
    const code=$("roomCode").value.trim().toUpperCase();

    if(code.length!==6) {
      toast("Enter a six-character room code.");
      return;
    }

    try {
      const r=await emit("join_room",{room:code});
      enterRoom(r);
    } catch(e) {
      toast(e.message);
    }
  }

  $("createRoom").onclick=createRoom;
  $("joinRoom").onclick=joinRoom;

  $("roomCode").addEventListener("keydown",e=>{
    if(e.key==="Enter")joinRoom();
  });

  // RATED MATCHMAKING

  $("findMatch").onclick=async()=>{
    if(state.queue)return;

    try {
      const r=await emit("find_match");

      if(r.matched) {
        toast("Opponent found!");
        return;
      }

      state.queue=true;

      $("queueStatus").classList.remove("hidden");
      $("findMatch").disabled=true;

    } catch(e) {
      toast(e.message);
    }
  };

  $("cancelMatch").onclick=async()=>{
    try {
      await emit("cancel_match");
    } catch(_) {}

    state.queue=false;

    $("queueStatus").classList.add("hidden");
    $("findMatch").disabled=false;
  };

  socket.on("match_found",data=>{
    state.queue=false;

    $("queueStatus").classList.add("hidden");
    $("findMatch").disabled=false;

    state.opponentRating=data.opponent_rating;

    enterRoom({
      room:data.room,
      seat:data.seat,
      token:data.token,
      state:data.state
    });

    toast("Match found! Good luck.");
  });

  // GAME EVENTS

  socket.on("game_state",data=>{
    if(data.room!==state.room)return;
    applyState(data);
  });

  socket.on("room_closed",data=>{
    toast(data.message||"The room was closed.");
    endRoomUI();
  });

  socket.on("invite_declined",data=>{
    toast(data.message||"Invitation declined.");
  });

  // FRIEND EVENTS

  socket.on("friend_request",data=>{
    toast("New friend request from "+(data.from||"a player"));
    loadFriends();
  });

  socket.on("presence_update",data=>{
    const friend=state.friends.find(
      f=>Number(f.id)===Number(data.user_id)
    );

    if(friend) {
      friend.online=!!data.online;
      renderFriends();
    }
  });

  socket.on("game_invite",data=>{
    if(confirm(`${data.from} invited you to a chess game. Join room ${data.room}?`)) {
      $("roomCode").value=data.room;
      joinRoom();
    } else {
      socket.emit("decline_game_invite",{});
    }
  });

  // CONNECTION AND RECONNECTION

  socket.on("connect",async()=>{
    $("connection").classList.add("online");
    $("connection").innerHTML="<i></i> Connected";

    if(state.token) {
      try {
        const p=await emit("get_profile");

        if(!state.user) {
          updateUser({username:p.username},p.rating);

        } else {
          state.rating=p.rating;
          $("ratingValue").textContent=p.rating;
          $("profileRating").textContent=p.rating;

          loadFriends();
        }

        if(state.room&&state.roomToken) {
          const r=await emit("reconnect_room",{
            room:state.room,
            token:state.roomToken
          });

          state.seat=r.seat;
          applyState(r.state);
        }

      } catch(e) {
        if(state.token) {
          state.token="";
          localStorage.removeItem("checkmate_session");

          state.user=null;

          show("authView");
          authMode("login");

          toast("Please log in again.");
        }
      }
    }
  });

  socket.on("disconnect",()=>{
    $("connection").classList.remove("online");
    $("connection").innerHTML="<i></i> Reconnecting";
  });

  // GAME INTERFACE

  function enterRoom(r) {
    state.room=r.room;
    state.seat=r.seat;
    state.roomToken=r.token||state.roomToken;

    state.board=new Chess();
    state.selected=null;
    state.legal=[];
    state.pendingPromotion=null;

    $("gameRoomCode").textContent=r.room;

    $("myColor").textContent=
      r.seat==="white"?"White":"Black";

    $("myName").textContent=state.user.username;

    show("gameView");

    applyState(r.state);

    if(r.state&&r.state.black_name==="Black") {
      toast("Room created. Share code "+r.room+" with your opponent.");
    }
  }

  function applyState(s) {
    state.currentState=s;

    try {
      state.board=new Chess(s.fen);
    } catch(_) {
      return;
    }

    state.selected=null;
    state.legal=[];

    $("gameRoomCode").textContent=s.room;

    $("opponentName").textContent=
      state.seat==="white"?s.black_name:s.white_name;

    $("opponentStatus").textContent=
      (state.seat==="white"?s.black_connected:s.white_connected)
        ?"Online":"Waiting";

    $("myName").textContent=
      state.user?state.user.username:"You";

    const over=
      !!s.agreed_draw||
      !!s.resigned_by||
      state.board.game_over();

    let status;

    if(s.agreed_draw) {
      status="Draw agreed";

    } else if(s.resigned_by) {
      status=(s.resigned_by===state.seat
        ?"You resigned":"Opponent resigned");

    } else if(state.board.in_checkmate()) {
      status=(state.board.turn()==="w"?"Black":"White")+" wins by checkmate";

    } else if(state.board.in_draw()) {
      status="Game drawn";

    } else {
      status=(state.board.turn()==="w"?"White":"Black")+"'s turn"+
        (state.board.in_check()?" · Check":"");
    }

    $("gameStatus").textContent=status;

    $("offerDraw").disabled=over;
    $("resign").disabled=over;

    $("drawActions").classList.toggle(
      "hidden",
      !s.draw_offer_by||s.draw_offer_by===state.seat
    );

    if(s.draw_offer_by&&s.draw_offer_by!==state.seat) {
      $("drawActions").classList.remove("hidden");
    }

    renderBoard();
    renderMoves();

    if(over) {
      $("gameMessage").textContent=s.rating_result
        ?`Rating updated: ${s.rating_result.white_change>=0?"+":""}${s.rating_result.white_change} White · ${s.rating_result.black_change>=0?"+":""}${s.rating_result.black_change} Black`
        :"Game finished";

      refreshProfile();
      loadHistory();
    }
  }

  function squareName(file,rank) {
    return "abcdefgh"[file]+(8-rank);
  }

  function renderBoard() {
    const board=$("chessboard");
    board.innerHTML="";

    const black=state.seat==="black";

    for(let r=0;r<8;r++) {
      for(let c=0;c<8;c++) {
        const file=black?7-c:c;
        const rank=black?7-r:r;

        const sq=squareName(file,rank);
        const piece=state.board.get(sq);

        const btn=document.createElement("button");
        btn.type="button";

        btn.className="square "+
          ((r+c)%2===0?"light":"dark");

        if(state.selected===sq) {
          btn.classList.add("selected");
        }

        if(state.currentState&&state.currentState.moves&&state.currentState.moves.length) {
          const last=state.currentState.moves.at(-1);

          if(last.slice(0,2)===sq||last.slice(2,4)===sq) {
            btn.classList.add("last");
          }
        }

        if(state.legal.some(m=>m.to===sq)) {
          btn.classList.add(piece?"capture":"legal");
        }

        if(piece) {
          btn.textContent=GLYPHS[piece.color+piece.type];

          btn.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        if(c===0) {
          const coord=document.createElement("span");
          coord.className="coord";
          coord.textContent=8-r;
          btn.appendChild(coord);
        }

        btn.addEventListener("click",()=>boardClick(sq));

        board.appendChild(btn);
      }
    }
  }

  function boardClick(sq) {
    const s=state.currentState;

    if(!s||s.agreed_draw||s.resigned_by||state.board.game_over())return;

    const myTurn=
      (state.seat==="white"&&state.board.turn()==="w")||
      (state.seat==="black"&&state.board.turn()==="b");

    if(!myTurn)return;

    const piece=state.board.get(sq);

    if(state.selected&&state.legal.some(m=>m.to===sq)) {
      const m=state.legal.find(m=>m.to===sq);

      if(m.flags.includes("p")) {
        state.pendingPromotion={
          from:state.selected,
          to:sq
        };

        $("promotionModal").classList.remove("hidden");
        return;
      }

      sendMove(state.selected,sq);
      return;
    }

    if(piece&&piece.color===(state.seat==="white"?"w":"b")) {
      state.selected=sq;
      state.legal=state.board.moves({
        square:sq,
        verbose:true
      });

      renderBoard();

    } else {
      state.selected=null;
      state.legal=[];
      renderBoard();
    }
  }

  async function sendMove(from,to,promotion) {
    const uci=from+to+(promotion||"");

    try {
      await emit("make_move",{
        room:state.room,
        move:uci
      });

      state.selected=null;
      state.legal=[];

    } catch(e) {
      toast(e.message);
    }
  }

  document.querySelectorAll(".promotion-options button").forEach(b=>{
    b.onclick=()=>{
      if(state.pendingPromotion) {
        sendMove(
          state.pendingPromotion.from,
          state.pendingPromotion.to,
          b.dataset.piece
        );
      }

      state.pendingPromotion=null;
      $("promotionModal").classList.add("hidden");
    };
  });

  $("promotionModal").onclick=e=>{
    if(e.target===$("promotionModal")) {
      $("promotionModal").classList.add("hidden");
      state.pendingPromotion=null;
    }
  };

  function renderMoves() {
    const san=[];
    const temp=new Chess();

    (state.currentState.moves||[]).forEach((uci,i)=>{
      const move=temp.move({
        from:uci.slice(0,2),
        to:uci.slice(2,4),
        promotion:uci[4]||"q"
      });

      if(move)san.push(move.san);
    });

    $("moveCount").textContent=san.length+" moves";

    const host=$("moveHistory");
    host.innerHTML="";

    if(!san.length) {
      host.innerHTML='<span class="muted">Moves will appear here.</span>';
      return;
    }

    for(let i=0;i<san.length;i+=2) {
      const line=document.createElement("div");
      line.className="move-pair";

      line.innerHTML=`
        <span>${i/2+1}.</span>
        <b>${escapeHtml(san[i])}</b>
        ${san[i+1]?`<b>${escapeHtml(san[i+1])}</b>`:""}
      `;

      host.appendChild(line);
    }

    host.scrollTop=host.scrollHeight;
  }

  // DRAW AND RESIGN

  $("offerDraw").onclick=async()=>{
    try {
      await emit("offer_draw",{room:state.room});
      toast("Draw offer sent.");
    } catch(e) {
      toast(e.message);
    }
  };

  $("acceptDraw").onclick=async()=>{
    try {
      await emit("respond_draw",{
        room:state.room,
        accept:true
      });
    } catch(e) {
      toast(e.message);
    }
  };

  $("declineDraw").onclick=async()=>{
    try {
      await emit("respond_draw",{
        room:state.room,
        accept:false
      });
    } catch(e) {
      toast(e.message);
    }
  };

  $("resign").onclick=async()=>{
    if(!confirm("Are you sure you want to resign?"))return;

    try {
      await emit("resign",{room:state.room});
    } catch(e) {
      toast(e.message);
    }
  };

  // LEAVING A GAME

  async function leaveGame() {
    try {
      await emit("leave_room",{room:state.room});
    } catch(e) {
      toast(e.message);
    }

    endRoomUI();
  }

  function endRoomUI() {
    state.room="";
    state.roomToken="";
    state.currentState=null;
    state.board=null;
    state.seat="";

    show("appView");

    refreshProfile();
    loadHistory();
    loadFriends();
  }

  $("leaveRoom").onclick=leaveGame;

  $("backDashboard").onclick=()=>{
    if(state.room)leaveGame();
    else show("appView");
  };

  $("copyRoom").onclick=async()=>{
    try {
      await navigator.clipboard.writeText(state.room);
      toast("Room code copied.");
    } catch(_) {
      toast("Room code: "+state.room);
    }
  };

  // INITIALIZATION

  authMode("login");

  if(state.token) {
    $("authSubtitle").textContent="Reconnecting to your account…";
    socket.on("connect",()=>{});
  }

})();
