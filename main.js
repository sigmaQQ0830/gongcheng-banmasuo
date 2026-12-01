
"use strict";
/* ============================================================
   《攻城·绊马索》队拳制网页版
   规则依据：v3 单路三区绊马索（队拳 / 喊词 / 三区布雷 / 加倍 / 宣告 / 拉人 / 攻城）
   网页版简化点：① 每队每轮限 1 次额外动作 ② AI 先秘密布索，但布阵阶段不检测撞层（索位可重叠）
   ③ 拉人多目标时由玩家点选 ④ 无裁判，私密信息由界面分区呈现
   ============================================================ */

const CFG = {
  2:{N:42, ropes:3, rounds:30, win:null, name:"同门 1v1",     desc:"N=42 · 3 绊马索 · 30 轮 · 先抵城门胜"},
  4:{N:46, ropes:3, rounds:24, win:2,    name:"四人 2v2",     desc:"N=46 · 3 绊马索 · 24 轮 · 先得 2 分"},
  6:{N:50, ropes:3, rounds:24, win:3,    name:"六人 3v3",     desc:"N=50 · 3 绊马索 · 24 轮 · 先得 3 分"},
  8:{N:54, ropes:3, rounds:26, win:3,    name:"八人 4v4", desc:"N=54 · 3 绊马索 · 26 轮 · 先得 3 分"}
};
const HAND = {
  rock:    {cn:"石", name:"踏石行",   syll:["踏","石","行"],                 step:3, beat:"scissors", label:"石头", power:"3 格 · 可拉人"},
  scissors:{cn:"剪", name:"疾风破阵", syll:["疾","风","破","阵","六","步"], step:6, beat:"paper",    label:"剪刀", power:"6 格 · 疾行 · 可拉人"},
  paper:   {cn:"布", name:"展卷拆索", syll:["展","卷","拆","索","探","路"], step:6, beat:"rock",     label:"布",   power:"6 格 · 侦察"}
};
const BEAT_CN = {scissors:"剪刀", paper:"布", rock:"石头"};
const START_DESC = "蓝红两队<b>同从 0 格出发</b>，同向奔向城门；各暗出一记「队拳」相克决胜负，仅胜队前进。<br>每队 3 颗绊马索、分前中后三区暗布；踩到对方索<b>后退 10 格</b>，踩到自己的索<b>停在索上、不罚步、震动暴露</b>。<br>中文口令逐字喊出；每队每局可押 1 次「加倍」，赢拳翻倍、输拳送对手翻倍。<br><b style='color:#8a6820'>可选「人机对战」「真人热座」或「异地联机」：联机房主执蓝、客人执红，用 4 位房间码邀请朋友。</b>";

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const rnd = n => Math.floor(Math.random()*n);
const shuffle = a => { const b=a.slice(); for(let i=b.length-1;i>0;i--){const j=rnd(i+1);[b[i],b[j]]=[b[j],b[i]];} return b; };

let S = null;
let busy = false;
let speed = 1;
let bgmOn = true, sfxOn = true;

/* ---------------- 音频：程序化和风循环 + 音效 ---------------- */
let actx=null, master=null, bgmGain=null, sfxGain=null, schedTimer=null, nextBeat=0, beatIdx=0;
function ensureAudio(){
  if(!actx){
    actx = new (window.AudioContext||window.webkitAudioContext)();
    master = actx.createGain(); master.gain.value=.9; master.connect(actx.destination);
    bgmGain = actx.createGain(); bgmGain.gain.value = bgmOn?0.20:0; bgmGain.connect(master);
    sfxGain = actx.createGain(); sfxGain.gain.value = sfxOn?0.55:0; sfxGain.connect(master);
    nextBeat = actx.currentTime + .08;
    schedTimer = setInterval(scheduler, 25);
  }
  if(actx.state==="suspended") actx.resume();
}
function tone(freq,dur,type,vol,when,out,detune){
  if(!actx) return;
  const o=actx.createOscillator(), g=actx.createGain();
  o.type=type||"sine"; o.frequency.setValueAtTime(freq,when);
  if(detune) o.detune.setValueAtTime(detune,when);
  g.gain.setValueAtTime(0.0001,when);
  g.gain.exponentialRampToValueAtTime(Math.max(.0002,vol),when+.012);
  g.gain.exponentialRampToValueAtTime(.0001,when+dur);
  o.connect(g); g.connect(out||bgmGain); o.start(when); o.stop(when+dur+.03);
}
function noise(dur,vol,when,out,lowpass){
  if(!actx) return;
  const len=Math.floor(actx.sampleRate*dur), buf=actx.createBuffer(1,len,actx.sampleRate), d=buf.getChannelData(0);
  for(let i=0;i<len;i++) d[i]=(Math.random()*2-1)*(1-i/len);
  const src=actx.createBufferSource(); src.buffer=buf;
  const f=actx.createBiquadFilter(); f.type="lowpass"; f.frequency.value=lowpass||1800;
  const g=actx.createGain(); g.gain.value=vol;
  src.connect(f); f.connect(g); g.connect(out||bgmGain); src.start(when);
}
function drum(when,strong){
  tone(strong?78:105,.20,"sine",strong?0.42:0.18,when,bgmGain);
  noise(strong?0.14:0.07,strong?0.20:0.09,when,bgmGain,strong?600:1100);
}
const SCALE=[293.66,311.13,392.00,440.00,466.16,587.33,622.25,784.00]; // 都节音阶 D→高八度
function scheduler(){
  if(!actx) return;
  const beat=.44;
  while(nextBeat < actx.currentTime + .22){
    const i=beatIdx%16;
    drum(nextBeat, i%4===0);
    if(i%2===0){
      const f=SCALE[[0,2,3,1,4,2,5,3][ (i/2)%8 ]];
      tone(f,.55,"triangle",.075,nextBeat,bgmGain);
      tone(f*2,.30,"sine",.022,nextBeat+.01,bgmGain);
    }
    if(i===0||i===8){
      const f=SCALE[i===0?0:3];
      tone(f,1.7,"sine",.045,nextBeat,bgmGain,4);
      tone(f*1.5,1.5,"sine",.016,nextBeat+.05,bgmGain);
    }
    if(i%4===2) tone(1174.66,.12,"sine",.018,nextBeat,bgmGain);
    nextBeat+=beat; beatIdx++;
  }
}
function sfx(kind){
  if(!actx||!sfxOn) return;
  const t=actx.currentTime+.01;
  if(kind==="click"){ tone(420,.07,"square",.10,t,sfxGain); }
  if(kind==="step"){ tone(210,.06,"triangle",.055,t,sfxGain); noise(.035,.035,t,sfxGain,1500); }
  if(kind==="rope"){ tone(95,.32,"sawtooth",.22,t,sfxGain); noise(.26,.22,t,sfxGain,700); }
  if(kind==="gate"){
    [220,277,330,440].forEach((f,i)=>tone(f,1.15,"sine",.13/(1+i*.35),t,sfxGain,i*3));
    noise(.9,.13,t,sfxGain,2600);
  }
  if(kind==="win"){ [0,2,4,5,7].forEach((k,i)=>tone(SCALE[k%8]*(k>5?2:1),.42,"triangle",.12,t+i*.13,sfxGain)); }
  if(kind==="lose"){ [440,349,293].forEach((f,i)=>tone(f,.5,"sine",.11,t+i*.16,sfxGain)); }
  if(kind==="draw"){ tone(196,.35,"sine",.10,t,sfxGain); tone(185,.40,"sine",.09,t+.16,sfxGain); }
  if(kind==="reveal"){ tone(880,.16,"sine",.09,t,sfxGain); tone(1174,.18,"sine",.07,t+.08,sfxGain); }
}
function syncAudioUI(){
  $("bgmBtn").textContent = bgmOn?"♪ BGM 开":"♪ BGM 关"; $("bgmBtn").classList.toggle("off",!bgmOn);
  $("sfxBtn").textContent = sfxOn?"♫ 音效 开":"♫ 音效 关"; $("sfxBtn").classList.toggle("off",!sfxOn);
  if(bgmGain) bgmGain.gain.value = bgmOn?0.20:0;
  if(sfxGain) sfxGain.gain.value = sfxOn?0.55:0;
}

/* ---------------- 初始化 ---------------- */
function initGame(n,mode,localTeam){
  const c=CFG[n];
  S={
    n, N:c.N, cfg:c, round:1, score:{blue:0,red:0}, phase:"setup",
    mode:mode||"ai", turn:"blue", setupTeam:"blue",
    localTeam:localTeam||null, onlineRole:null, onlineCode:null, localHandChosen:false, localHandKey:null,
    pending:{blue:null,red:null}, autoHandoff:false, handoffOn:true, publicView:false,
    pieces:[], ropes:[], intel:[], declarations:[], aiIntel:[], aiKnown:[],
    history:{blue:[],red:[]}, drawStreak:0,
    declared:{blue:false,red:false}, logs:[],
    doubleUsed:{blue:false,red:false}, doubleArmed:{blue:false,red:false}, doubleThisRound:{blue:false,red:false},
    order:{blue:[],red:[]}, busy:false, over:false
  };
  const k=n/2;
  for(let t of ["blue","red"]){
    for(let i=0;i<k;i++){
      // 两队同从 0 格出发
      const p={id:t+i, team:t, idx:i+1, pos:0, done:false, arrivedRound:1, el:null};
      S.pieces.push(p); S.order[t].push(p.id);
    }
  }
  busy=false; S.busy=false;
  $("hudMode").textContent=c.name; $("hudMax").textContent=c.rounds;
  $("overlay").classList.add("hide");
  $("handoffOverlay").classList.add("hide");
  ensureAudio();
  buildTrack(); buildPieces();
  if(S.mode==="ai") aiSetup();       // 人机：红军索由 AI 预先秘密布置
  renderAll();
  if(S.mode==="ai"){
    log("【布阵】红军已秘密完成布索。请为蓝队布置 "+c.ropes+" 颗绊马索（前/中/后各 1 颗）。","gold");
    log("双方同从 0 格出发；三区盲放，布阵阶段看不出对方把索放在哪。","dim");
  } else if(S.mode==="online"){
    log("【联机】房主执蓝、客人执红；蓝队先布索，红队随后。","gold");
    log("布索只对对方隐藏；不要在同一块屏幕上讨论索位。","dim");
  } else {
    log("【真人热座】两队轮流秘密布索：先蓝队，交接后再红队。","gold");
    log("三区各 1 颗、盲放；4/6/8 撞索自动改放，1v1 允许叠索；交接屏遮住对方索位与侦察结果。","dim");
  }
  banner("布 阵",true);
}

function buildTrack(){
  const t=$("track"); t.innerHTML="";
  for(let i=0;i<=S.N;i++){
    const d=document.createElement("div");
    d.className="cell"+(i===0?" gate":"")+(i===S.N?" finish":"");
    d.dataset.pos=i;
    d.innerHTML='<span class="num">'+i+'</span>'+
      (i===0?'<span class="gname">起</span>':'')+
      (i===S.N?'<span class="gname">城</span>':'');
    d.addEventListener("click",()=>onCellClick(i));
    t.appendChild(d);
  }
}

function buildPieces(){
  $("laneBlue").innerHTML='<span class="lane-label">藍 隊</span>';
  $("laneRed").innerHTML='<span class="lane-label">紅 隊</span>';
  for(const p of S.pieces){
    const d=document.createElement("div");
    d.className="piece "+p.team; d.innerHTML='<span>'+(p.team==="blue"?"藍":"紅")+'</span><span class="idx">'+p.idx+'</span>';
    (p.team==="blue"?$("laneBlue"):$("laneRed")).appendChild(d);
    p.el=d;
  }
}
function pct(pos){ return ((pos+.5)/(S.N+1))*100; }

/* ---------------- v3：三区布雷 ---------------- */
const ZONE_NAMES=["前段","中段","后段"];
function zoneBounds(z){
  const start=4, end=S.N-4, len=end-start+1;
  const a=start+Math.floor(z*len/3);
  const b=start+Math.floor((z+1)*len/3)-1;
  return [a,Math.max(a,b)];
}
function zoneOf(pos){
  for(let z=0;z<3;z++){ const [a,b]=zoneBounds(z); if(pos>=a&&pos<=b) return z; }
  return -1;
}
function zoneName(z){ return ZONE_NAMES[z]||"?"; }
function teamZoneHas(team,z){
  return S.ropes.some(r=>!r.removed&&r.team===team&&zoneOf(r.pos)===z);
}
function zoneCounts(team){
  return [0,1,2].map(z=>S.ropes.filter(r=>!r.removed&&r.team===team&&zoneOf(r.pos)===z).length);
}
function canPlaceAt(team,pos){
  if(S.phase!=="setup") return false;
  if(!Number.isFinite(pos)||pos<4||pos>S.N-4) return false;
  if(zoneOf(pos)<0) return false;
  if(S.ropes.some(r=>!r.removed&&r.team===team&&r.pos===pos)) return false;
  if(teamZoneHas(team,zoneOf(pos))) return false;
  return S.ropes.filter(r=>!r.removed&&r.team===team).length<S.cfg.ropes;
}

/* ---------------- 渲染 ---------------- */
function renderAll(){ renderCells(); renderPieces(); renderHUD(); renderSide(); renderBar(); renderLog(); }
function ropeVisibleTo(r,viewer){
  if(r.removed) return false;
  if(viewer==="public") return false; // 结算动画也不画任何未触发的索
  if(S.phase==="setup" && r.team!==viewer) return false;
  return r.team===viewer;
}

function renderCells(){
  const viewer=viewerOf();
  const cells=$("track").children;
  const canSetup = S.phase==="setup" && (S.mode!=="online" || S.setupTeam===S.localTeam);
  for(let i=0;i<cells.length;i++){
    const c=cells[i], pos=i;
    [...c.querySelectorAll(".rope")].forEach(x=>x.remove());
    const okay = canSetup && canPlaceAt(S.setupTeam,pos);
    c.classList.toggle("legal", okay);
    c.classList.toggle("invalid", canSetup && !okay);
    const vis=S.ropes.filter(r=>r.pos===pos && !r.removed && ropeVisibleTo(r,viewer));
    vis.forEach((r,k)=>{
      const sp=document.createElement("span");
      sp.className="rope an"+(r.team===viewer?" own-an":"");
      sp.textContent=r.team===viewer?"索":"·";
      sp.title=(r.team===viewer?"我方":"对方")+"绊马索 · 第"+pos+"层";
      if(vis.length>1) sp.style.left="calc(50% + "+((k-(vis.length-1)/2)*17)+"px)";
      c.appendChild(sp);
    });
  }
  $("boardNote").textContent = S.phase==="setup"
    ? "三区各布 1 颗（前/中/后段）· 1v1 可叠索，4/6/8 撞索自动改放 · 布阵时看不到对方布局"
    : (S.phase==="play" ? "队拳相克：石 > 剪 > 布 > 石 ｜ 仅胜队前进 ｜ 踩敌索退 10 格" : "对局结束");
}


function renderPieces(){
  for(const p of S.pieces){
    p.el.style.left=pct(p.pos)+"%";
    p.el.classList.toggle("done",p.done);
    p.el.style.zIndex = p.done?2:5;
  }
}
function renderHUD(){
  $("hudRound").textContent=S.round; $("hudBlue").textContent=S.score.blue; $("hudRed").textContent=S.score.red;
  if(S.mode==="online"){
    $("hudSide").textContent = S.localTeam==="red" ? "联机 · 你执红军" : "联机 · 你执蓝军";
    $("hudTurn").textContent = S.turn===S.localTeam ? "轮到你" : "等待对方";
    $("hudTurn").style.display = "";
  } else {
    $("hudSide").textContent = S.mode==="ai" ? "你执蓝军 · 红军 AI" : "真人热座 · 双人同屏";
    $("hudTurn").textContent = S.mode==="hotseat" ? ("当前："+teamCn(S.turn)+"队") : "人机对战";
    $("hudTurn").style.display = S.mode==="hotseat" ? "" : "none";
  }
  $("phaseTip").textContent = S.phase==="setup" ? (teamCn(S.setupTeam)+"队布索") : (S.phase==="play"?"第 "+S.round+" 轮":"终 局");
}

function renderSide(){
  if(S.publicView){
    $("ropeTag").textContent="结算中";
    $("myRopes").innerHTML='<span style="font-size:12px;color:#8a7755">— 结算中 · 索位保密 —</span>';
    $("intelList").innerHTML='<span style="font-size:12px;color:#8a7755">— 结算中 · 侦察结果保密 —</span>';
    $("declList").innerHTML=S.declarations.length
      ? S.declarations.slice(-8).map(d=>"第"+d.round+"轮 · "+teamCn(d.team)+"队宣称第 "+d.layer+" 层有索").join("<br>") : "—";
    $("orderTitle").style.display="none";
    $("orderChips").innerHTML='<span style="font-size:11px;color:#8a7755">结算中</span>';
    return;
  }
  const viewer=viewerOf();
  const mine=S.ropes.filter(r=>r.team===viewer&&!r.removed);
  $("ropeTag").textContent=teamCn(viewer)+"队 · "+mine.length+" 索";
  $("myRopes").innerHTML = mine.length?mine.map(r=>'<span class="rope-chip an">'+zoneName(zoneOf(r.pos))+" · "+r.pos+"</span>").join(""):'<span style="font-size:12px;color:#8a7755">已全部触发</span>';
  const intel=S.intel.filter(x=>x.team===viewer);
  $("intelList").innerHTML = intel.length?intel.map(x=>'<span class="rope-chip intel">'+x.layer+" 层："+(x.has?"有索":"无索")+"</span>").join(""):'<span style="font-size:12px;color:#8a7755">尚未侦察</span>';
  $("declList").innerHTML = S.declarations.length?S.declarations.slice(-8).map(d=>"第"+d.round+"轮 · "+teamCn(d.team)+"队宣称第 "+d.layer+" 层有索").join("<br>"):"—";
  const oc=$("orderChips"); oc.innerHTML="";
  const k=S.n/2;
  if(k>1 && S.phase==="play"){
    $("orderTitle").style.display="";
    $("orderTitle").textContent=teamCn(viewer)+"队行军顺序（点击置顶）";
    for(const id of S.order[viewer]){
      const p=getPiece(id);
      const b=document.createElement("button"); b.className="order-chip"; b.textContent=teamCn(viewer)+p.idx+(p.done?" ✓":"");
      b.title="点击置为行军首位"; b.onclick=()=>{ if(busy||p.done)return; S.order[viewer]=[id,...S.order[viewer].filter(x=>x!==id)]; sfx("click"); renderSide(); };
      oc.appendChild(b);
    }
  } else { $("orderTitle").style.display="none"; oc.innerHTML='<span style="font-size:11px;color:#8a7755">1v1 无需排序</span>'; }
}

function renderBar(){
  const setup=S.phase==="setup";
  const online=S.mode==="online";
  const myTurn = !online || S.turn===S.localTeam;
  const mySetup = !online || S.setupTeam===S.localTeam;
  $("setupBar").classList.toggle("hide",!setup);
  $("handRow").classList.toggle("hide",setup || S.phase==="over");
  if(setup){
    const team=S.setupTeam;
    const used=S.ropes.filter(r=>r.team===team).length;
    const zc=zoneCounts(team);
    $("setupInfo").innerHTML=teamCn(team)+"队剩余 <b>"+(S.cfg.ropes-used)+"</b> 颗 · 前/中/后 <b>"+zc.join("/")+"</b>";
    $("barTitle").textContent = online && !mySetup ? "联机 · 等待"+teamCn(team)+"队布索" : "布阵 · "+teamCn(team)+"队秘密布置绊马索";
    $("barHint").textContent = online
      ? (mySetup ? "你执"+teamCn(S.localTeam)+"队；三区各 1 颗，布索只对对方隐藏" : "等待对方布索；对方布完会自动轮到你")
      : (S.mode==="hotseat" ? "三区各 1 颗，盲放；交接屏遮住对方索位" : "红军索位由 AI 秘密布置；三区各 1 颗，对方索位不可见");
    $("finishSetup").disabled = used<S.cfg.ropes || (online && !mySetup);
    $("finishSetup").textContent = online ? (mySetup ? (S.localTeam==="blue"&&team==="blue"?"布阵完毕，交给红队":"布阵完毕") : "等待对方") : ((S.mode==="hotseat"&&team==="blue") ? "交给红队布索" : "布阵完毕");
    const rb=$("randomSetup"); if(rb) rb.disabled = online && !mySetup;
    const rt=$("ropeType"); if(rt) rt.style.display="none";
  } else {
    buildHandCards();
    $("barTitle").textContent = S.phase==="over" ? "对局结束"
      : (online ? (myTurn?"联机 · 轮到你出拳":"联机 · 等待对方出拳") : (S.mode==="hotseat" ? "第 "+S.round+" 轮 · 请"+teamCn(S.turn)+"队出拳" : "第 "+S.round+" 轮 · 选择蓝军队拳"));
    $("barHint").textContent = online ? "你执"+teamCn(S.localTeam)+"队；双方暗出，亮拳后仅胜队前进" : "胜队前进；同手势平局双方不动；每队每局可押 1 次加倍";
  }
  renderDoubleBtn();
}
function doubleTeam(){
  if(!S) return "blue";
  if(S.mode==="online") return S.localTeam||"blue";
  if(S.mode==="ai") return "blue";
  return S.turn;
}
function canDouble(){
  if(!S||S.phase!=="play"||S.over||busy) return false;
  const team=doubleTeam();
  if(S.doubleUsed[team]) return false;
  if(S.mode==="online" && (S.turn!==team||S.localHandChosen)) return false;
  if(S.mode==="hotseat" && S.turn!==team) return false;
  return true;
}
function renderDoubleBtn(){
  const b=$("doubleBtn"); if(!b) return;
  const team=doubleTeam();
  const used=!!(S&&S.doubleUsed&&S.doubleUsed[team]);
  const armed=!!(S&&S.doubleArmed&&S.doubleArmed[team]);
  b.disabled=!canDouble();
  b.classList.toggle("off",used);
  b.classList.toggle("sel",armed&&!used);
  b.textContent=used?"加倍 · 已用":(armed?"加倍 · 已就绪":"加倍 · 1/局");
}
function toggleDouble(){
  if(!canDouble()) return;
  const team=doubleTeam();
  S.doubleArmed[team]=!S.doubleArmed[team];
  sfx("click"); renderDoubleBtn();
}
function commitDouble(team){
  if(!S.doubleArmed[team]||S.doubleUsed[team]) return false;
  S.doubleUsed[team]=true; S.doubleThisRound[team]=true; S.doubleArmed[team]=false;
  return true;
}

function buildHandCards(){
  const row=$("handRow");
  const locked = ()=> busy || S.phase!=="play" || (S.mode==="online" && (S.turn!==S.localTeam || S.localHandChosen));
  if(row.dataset.built==="1" && row.children.length===3){ [...row.children].forEach(c=>c.disabled=locked()); return; }
  row.innerHTML=""; row.dataset.built="1";
  for(const key of ["rock","scissors","paper"]){
    const h=HAND[key];
    const b=document.createElement("button");
    b.className="hand-card"+(key==="rock"?" blue-theme":"");
    b.innerHTML='<div class="glyph">'+h.cn+'</div><div class="txt"><div class="t1">'+h.label+' · '+h.step+' 格</div><div class="t2">'+h.power+'</div><div class="t3">克 '+BEAT_CN[h.beat]+' ｜ 怕 '+(key==="rock"?"布":key==="scissors"?"石头":"剪刀")+'</div></div>';
    b.onclick=()=>chooseHand(S.turn, key);
    b.disabled=locked();
    row.appendChild(b);
  }
}

/* ---------------- 战报 / 提示 ---------------- */
function log(msg,kind,privateTo){
  S.logs.push({msg,kind:kind||"",privateTo:privateTo||null});
  if(S.logs.length>90) S.logs.shift();
  renderLog();
}
function renderLog(){
  const d=$("log"); if(!d) return;
  const viewer=viewerOf();
  const lines=S.logs.filter(x=>!x.privateTo||x.privateTo===viewer);
  d.innerHTML=lines.map(x=>'<div class="line l-'+(x.kind||"dim")+'">'+x.msg+"</div>").join("");
  d.scrollTop=d.scrollHeight;
}
async function banner(text,small){
  const b=$("banner"); b.textContent=text; b.classList.toggle("small",!!small); b.classList.add("show");
  await sleep(small?900:1150); b.classList.remove("show");
}
function setChant(hand,active,cut){
  const h=HAND[hand]; const box=$("chantSyl");
  if(!h){box.innerHTML="";$("chantCn").textContent="";return;}
  box.innerHTML=h.syll.map((s,i)=>'<span class="syl'+(i<active?" on":"")+(cut===i?" cut":"")+'">'+s+"</span>").join("");
  $("chantCn").textContent=h.name+" · "+h.step+" 格";
}

/* ---------------- 布索 ---------------- */
function aiSetup(){
  for(let z=0;z<3;z++){
    const [a,b]=zoneBounds(z);
    let pos=null;
    for(let tries=0;tries<40;tries++){
      const cand=a+rnd(b-a+1);
      if(!S.ropes.some(r=>!r.removed&&r.team==="red"&&r.pos===cand)){ pos=cand; break; }
    }
    if(pos!==null) S.ropes.push({pos,team:"red",type:"an",removed:false});
  }
}
function onCellClick(pos){
  if(S.phase==="setup" && !busy){
    if(S.mode==="online"){
      if(S.setupTeam!==S.localTeam) return;
      if(S.onlineRole==="guest"){ Online.sendAction("place",{pos}); return; }
    }
    placeRope(S.setupTeam,pos);
    return;
  }
  const inp=$("declareLayer"); if(inp) inp.value=pos;
  const li=$("layerInput"); if(li) li.value=pos;
}
function placeRope(team,pos){
  if(S.phase!=="setup") return false;
  if(!canPlaceAt(team,pos)){
    if(pos<4||pos>S.N-4) log("第 "+pos+" 层不可布索（限 4 ~ "+(S.N-4)+"）","dim",team);
    else if(teamZoneHas(team,zoneOf(pos))) log(zoneName(zoneOf(pos))+"已有本队绊马索，请换一个区","dim",team);
    else if(S.ropes.some(r=>!r.removed&&r.team===team&&r.pos===pos)) log("第 "+pos+" 层已有本队绊马索","dim",team);
    else log("本队 3 颗绊马索已布完","dim",team);
    sfx("draw"); return false;
  }
  S.ropes.push({pos,team,type:"an",removed:false});
  log(teamCn(team)+"队在第 "+pos+" 层布下绊马索","gold",team);
  sfx("click"); renderAll(); if(S.mode==="online"&&S.onlineRole==="host") onlinePush(); return true;
}


function randomSetup(force){
  if(S.phase!=="setup"||busy) return;
  if(S.mode==="online" && !force){
    if(S.setupTeam!==S.localTeam) return;
    if(S.onlineRole==="guest"){ Online.sendAction("randomSetup"); return; }
  }
  const team=S.setupTeam;
  S.ropes=S.ropes.filter(r=>r.team!==team);
  // 三区各随机 1 颗；不查询对方索位，撞索交给开局前的盲处理
  for(let z=0;z<3;z++){
    const [a,b]=zoneBounds(z);
    let pos=null;
    for(let tries=0;tries<60;tries++){
      const cand=a+rnd(b-a+1);
      if(!S.ropes.some(r=>!r.removed&&r.team===team&&r.pos===cand)){ pos=cand; break; }
    }
    if(pos!==null) S.ropes.push({pos,team,type:"an",removed:false});
  }
  log(teamCn(team)+"队随机完成布阵","gold",team); sfx("click"); renderAll();
  if(S.mode==="online"&&S.onlineRole==="host") onlinePush();
}

function freeCellInZone(z){
  const [a,b]=zoneBounds(z), cands=[];
  for(let pos=a;pos<=b;pos++){
    if(!S.ropes.some(r=>!r.removed&&r.pos===pos)) cands.push(pos);
  }
  return cands.length?cands[rnd(cands.length)]:null;
}
function resolveSetupCollisions(){
  if(S.n<=2) return;
  const collisions=new Map();
  for(const r of S.ropes){
    if(r.removed) continue;
    if(!collisions.has(r.pos)) collisions.set(r.pos,new Set());
    collisions.get(r.pos).add(r.team);
  }
  let n=0;
  for(const [pos,teams] of collisions){
    if(teams.size<2) continue;
    const rs=S.ropes.filter(r=>!r.removed&&r.pos===pos);
    const affected=[...new Set(rs.map(r=>r.team))];
    rs.forEach(r=>r.removed=true);
    for(const team of affected){
      const rep=freeCellInZone(zoneOf(pos));
      if(rep!==null) S.ropes.push({pos:rep,team,type:"an",removed:false});
    }
    n++;
    log("第 "+pos+" 层双方撞索，两索作废；各队在本区随机改放 1 颗","gold");
  }
  if(n) log("撞索处理完毕：共 "+n+" 处，双方都不因撞索获得对方布阵信息。","dim");
}
function beginPlay(){
  if(S.n>2) resolveSetupCollisions();
  S.phase="play"; S.turn="blue"; sfx("reveal");
  log("【开局】布阵完毕。每队 3 颗、三区各 1 颗绊马索已就位；踩到对方索后退 10 格，踩到自己的索停在索上、不罚步、震动暴露。","gold");
  log("提示：宣告真假不限；每队每局可押 1 次「加倍」，赢拳翻倍、输拳送对手翻倍。","dim");
  renderAll();
}
async function finishSetup(){
  if(S.phase!=="setup"||busy) return;
  const team=S.setupTeam;
  if(S.ropes.filter(r=>r.team===team).length<S.cfg.ropes) return;
  if(S.mode==="online"){
    if(team!==S.localTeam) return;
    if(S.onlineRole==="guest"){ Online.sendAction("finishSetup"); return; }
    busy=true; S.busy=true;
    S.setupTeam="red";
    busy=false; S.busy=false; renderAll();
    log("—— 蓝队布索完成，等待红队布索 ——","gold");
    if(S.onlineRole==="host") onlinePush();
    return;
  }
  busy=true; S.busy=true;
  if(S.mode==="hotseat" && team==="blue"){
    S.setupTeam="red";
    await handoff("red","红队秘密布索",true);
    busy=false; S.busy=false; renderAll();
    log("—— 交接完成：请红队秘密布索（蓝队索位已隐藏）——","gold");
    return;
  }
  beginPlay();
  if(S.mode==="hotseat") await handoff("blue","第 1 轮 · 蓝队出拳",true);
  busy=false; S.busy=false;
  banner("第 1 轮",true);
}


/* ---------------- 队拳 AI ---------------- */
function knownRopesFor(team){
  return S.ropes.filter(r=>!r.removed && (r.team===team || (team==="red"&&S.aiKnown.includes(r.pos))));
}
function simulateAdvance(team,hand){
  const dir=1, gate=S.N, step=HAND[hand].step;
  const known=knownRopesFor(team);
  let total=0;
  for(const p of S.pieces.filter(p=>p.team===team&&!p.done)){
    let pos=p.pos, stepped=0;
    for(let i=0;i<step;i++){
      const nx=pos+dir;
      if(nx>=gate){ stepped+=Math.abs(gate-pos); pos=gate; break; }
      // v3 粗略：知道有索就保守停步（AI 只做启发式估值）
      if(known.find(r=>r.pos===nx)) break;
      pos=nx; stepped++;
    }
    total+=stepped + (pos>=gate?4:0);
  }
  return total;
}

function aiChooseHand(){
  const hist=S.history.blue.slice(-6);
  const f={rock:1,scissors:1,paper:1};
  hist.forEach(h=>f[h]++);
  // 出 hand 赢的概率 = 对手出「被 hand 克的手」的频率
  const winP={rock:f.scissors, scissors:f.paper, paper:f.rock};
  let best="rock",bestV=-1;
  const total=f.rock+f.scissors+f.paper;
  for(const h of ["rock","scissors","paper"]){
    const gain=simulateAdvance("red",h);
    // 读心：押「克制玩家高频手」的手；同时惩罚与玩家高频手撞平
    const v=winP[h]/total*gain - f[h]/total*1.6 + Math.random()*2.2 + (h==="scissors"?0.4:0);
    if(v>bestV){bestV=v;best=h;}
  }
  return best;
}

/* ---------------- 主流程 ---------------- */
function getPiece(id){ return S.pieces.find(p=>p.id===id); }
function teamCn(t){ return t==="blue"?"蓝":"红"; }
// 双方同从 0 格出发、同向奔向 N 格城门
function dirOf(t){ return 1; }
function gateOf(t){ return S.N; }
function crossed(t,pos){ return pos>=S.N; }
function retreatPos(p){ return Math.max(0,p.pos-3); }
function viewerOf(){
  if(S.publicView) return "public";
  if(S.mode==="online") return S.localTeam || "blue";
  return S.phase==="setup" ? S.setupTeam : (S.mode==="hotseat"?S.turn:"blue");
}
function isHuman(t){ if(S.mode==="online") return true; return S.mode==="hotseat" || t==="blue"; }

/* 交接屏：把设备交给另一队，避免索位 / 暗拳 / 侦察结果被对手看到 */
function handoff(team,label,strict){
  if(S.mode==="online") return Promise.resolve();
  S.turn=team;
  renderAll(); // 先按接手方视角重绘，旧战报/旧侧栏在遮罩弹出前就隐藏
  if(S.autoHandoff || (!S.handoffOn && !strict)){ return Promise.resolve(); }
  return new Promise(resolve=>{
    const ov=$("handoffOverlay");
    $("handoffTeam").textContent=team==="blue"?"蓝 队":"红 队";
    $("handoffLabel").textContent=label;
    $("handoffNote").textContent="对方请勿查看屏幕 · 本队索位与侦察结果仅此时可见";
    ov.classList.remove("hide");
    $("handoffGo").onclick=()=>{ sfx("click"); ov.classList.add("hide"); renderAll(); resolve(); };
  });
}
async function askTeamChoice(team,title,desc,opts){
  if(S.mode==="online" && team!==S.localTeam) return Online.askRemoteChoice(team,title,desc,opts);
  await handoff(team,title,false);
  return askChoice("【"+teamCn(team)+"队】"+title,desc,opts);
}

async function chooseHand(team,key){
  if(busy||S.phase!=="play"||S.over) return;
  if(S.mode==="online"){
    if(team!==S.localTeam || S.turn!==team || S.localHandChosen) return;
    if(S.onlineRole==="guest"){
      const dbl=!!(S.doubleArmed.red&&!S.doubleUsed.red);
      if(dbl){ S.doubleUsed.red=true; S.doubleArmed.red=false; }
      S.localHandChosen=true; S.localHandKey=key; renderBar();
      Online.sendAction("hand",{hand:key,double:dbl}); return;
    }
    commitDouble("blue");
    S.pending.blue=key; S.localHandChosen=true; S.localHandKey=key; S.turn="red"; renderBar(); onlinePush(); return;
  }
  if(S.mode==="hotseat" && team!==S.turn) return;
  sfx("click");
  if(S.mode==="ai"){
    commitDouble("blue");
    // AI 也会在 15% 的局里押加倍（不读玩家本轮手牌）
    if(!S.doubleUsed.red && Math.random()<0.15){ S.doubleUsed.red=true; S.doubleThisRound.red=true; }
    return resolveRound(key, aiChooseHand()); // 先定 AI 手势，避免读到本轮玩家出拳
  }
  commitDouble(team);
  S.pending[team]=key;
  if(team==="blue"){
    busy=true; S.busy=true; renderBar();
    await handoff("red","第 "+S.round+" 轮 · 红队出拳",false);
    busy=false; S.busy=false; renderBar();
    return;
  }
  return resolveRound(S.pending.blue, S.pending.red);
}

async function resolveRound(blueHand,redHand){
  busy=true; S.busy=true; S.publicView=true; renderBar();
  S.history.blue.push(blueHand); S.history.red.push(redHand);
  log("第 "+S.round+" 轮亮拳：蓝【"+HAND[blueHand].label+"】 vs 红【"+HAND[redHand].label+"】","big");
  await banner("蓝 "+HAND[blueHand].cn+"  ·  红 "+HAND[redHand].cn,true);

  if(blueHand===redHand){
    S.drawStreak++;
    log("同手势 → 平局，双方不动、无败队行动。（连续平局 "+S.drawStreak+"/5）","gold");
    sfx("draw"); await banner("平 局",true); setChant(null);
    await endRound(); return;
  }
  S.drawStreak=0;
  const blueWin = HAND[blueHand].beat===redHand;
  const winTeam=blueWin?"blue":"red", winHand=blueWin?blueHand:redHand, loseTeam=blueWin?"red":"blue";
  log("相克判定："+teamCn(winTeam)+"队【"+HAND[winHand].label+"】胜，仅胜队前进","gold");

  let mult=1;
  const bd=!!S.doubleThisRound.blue, rd=!!S.doubleThisRound.red;
  if(bd&&rd){ log("双方都押了加倍 → 互相抵消，本轮正常移动","gold"); }
  else if(bd||rd){
    mult=2;
    const presser=bd?"blue":"red";
    if(presser===winTeam) log("⚡ "+teamCn(presser)+"队押中加倍：本轮移动翻倍","gold");
    else log("⚡ "+teamCn(presser)+"队加倍失败："+teamCn(winTeam)+"队本轮移动翻倍","gold");
  }
  await banner(teamCn(winTeam)+"队 · "+HAND[winHand].label+" 胜"+(mult>1?" · 加倍":""),true);

  const movers=await moveTeam(winTeam,winHand,mult);
  const reached = S.cfg.win===null ? S.score[winTeam]>0 : S.score[winTeam]>=S.cfg.win;
  if(!reached){
    await extraAction(winTeam,winHand,movers,loseTeam);
    if(S.n>2 && !S.over) await loserAction(loseTeam);
  } else {
    log("已达成胜利条件，跳过额外动作与败队行动","dim");
  }
  await endRound();
}


/* 胜队逐格推进；返回正常完成移动的棋子与其路径 */
async function moveTeam(team,hand,mult){
  const h=HAND[hand], dir=dirOf(team), order=S.order[team];
  const result=[], totalSteps=h.step*(mult||1);
  setChant(hand,0);
  if(mult>1) log("⚡ "+teamCn(team)+"队加倍生效：本轮移动 "+h.step+" → "+totalSteps+" 格","gold");
  for(const id of order){
    const p=getPiece(id);
    if(p.done) continue;
    p.el.classList.add("moving");
    const start=p.pos, path=[], cells=[];
    let blocked=false, scored=false;
    for(let i=0;i<totalSteps;i++){
      const nx=p.pos+dir;
      // 攻城：越过或到达城门
      if(crossed(team,nx)){
        p.pos=gateOf(team); p.done=true; scored=true; renderPieces();
        setChant(hand,Math.min(i+1,h.step)); await sleep(190/speed);
        log("⚔ "+teamCn(team)+"军 "+p.idx+" 号抵达城门！"+teamCn(team)+"队 +1 分","gold");
        S.score[team]++;
        const gc=$("track").children[S.N];
        if(gc){ gc.classList.add("gate-flash"); setTimeout(()=>gc.classList.remove("gate-flash"),1000); }
        sfx("gate"); await banner("破 门",true);
        break;
      }
      // v3：只有最后一步落在索格才触发；路过不触发
      p.pos=nx; path.push(nx); cells.push(nx);
      p.arrivedRound=S.round;
      renderPieces(); setChant(hand,Math.min(i+1,h.step)); sfx("step");
      await sleep(190/speed);

      // 只有本次移动的“最后一步”落点才判定；中途经过的索格不触发
      if(i!==totalSteps-1) continue;
      const here=S.ropes.filter(r=>r.pos===nx&&!r.removed);
      if(!here.length) continue;
      const enemy=here.find(r=>r.team!==team);
      const own=here.find(r=>r.team===team);
      const hitCell=$("track").children[nx];
      if(hitCell){ hitCell.classList.add("hit"); setTimeout(()=>hitCell.classList.remove("hit"),600); }

      if(enemy){
        removeRope(enemy,"触发");
        log("✕ "+teamCn(team)+"军 "+p.idx+" 号在第 "+nx+" 层踩到对方绊马索，触发后退 10 格","red");
        p.pos=Math.max(0,nx-10);
        if(own) log("第 "+nx+" 层同时有我方绊马索：震动、保留；本次不再追罚","dim",team);
        renderPieces(); renderCells();
        sfx("rope"); await banner("绊 马 索",true);
        // 连锁：退 10 后的落点若还有敌方索，继续退
        for(let chain=0;chain<10;chain++){
          const at=S.ropes.filter(r=>r.pos===p.pos&&!r.removed);
          const ce=at.find(r=>r.team!==team);
          const co=at.find(r=>r.team===team);
          if(ce){
            removeRope(ce,"连锁");
            log("↩ 连锁：第 "+p.pos+" 层又踩到对方绊马索，再退 10 格","red");
            p.pos=Math.max(0,p.pos-10);
            renderPieces(); renderCells(); sfx("rope"); await sleep(260/speed);
            continue;
          }
          if(co){
            log("第 "+p.pos+" 层落在我方绊马索上：震动、保留，不追罚","dim",team);
          }
          break;
        }
        blocked=true; setChant(hand,Math.min(i,h.step),Math.min(i,h.step));
        await banner("退 10 格",true);
        break;
      }
      if(own){
        log("◎ "+teamCn(team)+"军 "+p.idx+" 号在第 "+nx+" 层踩到己方绊马索：停在索格、不罚步、震动（雷保留）","gold");
        renderPieces(); renderCells(); sfx("reveal");
        await banner("己方绊马索",true);
        blocked=true; setChant(hand,Math.min(i+1,h.step),Math.min(i+1,h.step));
        break;
      }
    }
    p.el.classList.remove("moving");
    if(scored){ renderSide(); continue; }
    if(!blocked) result.push({piece:p,path,cells,start});
    log(teamCn(team)+"军 "+p.idx+" 号："+start+" → "+p.pos+(blocked?"（截停）":""),team);
    renderAll();
  }
  setChant(null);
  return result;
}
function removeRope(r,how){
  r.removed=true;
  log("第 "+r.pos+" 层"+teamCn(r.team)+"队绊马索【"+how+"】公开并移除","gold");
  sfx("reveal"); renderCells();
}

/* 额外动作：每队每轮限 1 次（网页版简化） */
async function extraAction(team,hand,movers,loseTeam){
  if(!movers.length||S.over) return;
  const enemies=S.pieces.filter(p=>p.team===loseTeam&&!p.done);
  const candidates=[];
  for(const m of movers) for(const e of enemies) if(m.cells.includes(e.pos)&&!candidates.includes(e)) candidates.push(e);
  if(hand==="rock"||hand==="scissors"){
    if(candidates.length){
      let target=candidates[0];
      if(isHuman(team) && candidates.length>1){
        const v=await askTeamChoice(team,"拉人 · 选择目标",
          "你的前进路径经过 "+candidates.length+" 枚敌方棋子，拉退其中 1 枚 3 格。",
          candidates.map(e=>({label:teamCn(e.team)+"军 "+e.idx+" 号",desc:"当前第 "+e.pos+" 格 → 退至第 "+retreatPos(e)+" 格",value:e.id})));
        target=getPiece(v);
      } else if(!isHuman(team)){
        target=candidates.slice().sort((a,b)=>b.pos-a.pos)[0];
      }
      const np=retreatPos(target);
      log("↩ "+teamCn(team)+"队拉退"+teamCn(target.team)+"军 "+target.idx+" 号：第 "+target.pos+" → "+np+" 格（不触发索）",team);
      target.pos=np; target.arrivedRound=S.round; sfx("rope"); renderPieces();
      await banner("拉 人",true);
    } else log("本轮无路径内的敌方棋子，拉人未触发","dim");
    return;
  }
  // 布：只保留侦察；v3 不再有明索可拆
  if(!isHuman(team)){ await aiScout(); return; }
  await playerScout(team);
}

async function aiScout(){
  const cands=Array.from({length:S.N-7},(_,i)=>i+4).filter(p=>!S.aiKnown.includes(p));
  if(!cands.length) return;
  const pos=shuffle(cands)[0];
  const has=S.ropes.some(r=>r.pos===pos&&!r.removed&&r.team==="blue");
  if(has) S.aiKnown.push(pos);
  log("红队侦察了第 "+pos+" 层（结果保密）","dim","red");
}
async function playerScout(team){
  const other=team==="blue"?"red":"blue";
  let pos;
  if(S.mode==="online" && team!==S.localTeam){
    pos=await Online.askRemoteLayer(team,"【"+teamCn(team)+"队】侦察 · 裁判密报","输入要侦察的层数（4 ~ "+(S.N-4)+"）",4,S.N-4);
  } else {
    pos=await askLayer("【"+teamCn(team)+"队】侦察 · 裁判密报","输入要侦察的层数（4 ~ "+(S.N-4)+"，可点击赛道格子填入）",4,S.N-4);
  }
  if(pos===null) return;
  const has=S.ropes.some(r=>r.pos===pos&&!r.removed&&r.team===other);
  S.intel.push({layer:pos,has,team});
  log(teamCn(team)+"队侦察了第 "+pos+" 层（结果仅本队可见）","dim",team);
  if(S.mode==="online" && team!==S.localTeam){
    Online.sendScoutResult(team,pos,has);
  } else {
    await showInfo("裁判密报 · "+teamCn(team)+"队","第 "+pos+" 层："+(has?"有对方的索":"无对方的索")+"。<br><span style='font-size:12px;color:#7a6747'>是否对外宣布，由本队自行决定。</span>",[{label:"记下了",value:"ok"}]);
  }
  sfx("reveal"); renderSide();
  if(S.mode==="online" && S.onlineRole==="host") onlinePush();
}


/* 败队行动（4 人以上） */
async function loserAction(team){
  if(!isHuman(team)){
    const laggards=S.pieces.filter(p=>p.team===team&&!p.done);
    if(laggards.length && Math.random()<.6){
      const p=laggards.slice().sort((a,b)=>a.pos-b.pos)[0];
      const np=Math.min(S.N-1,p.pos+3); p.pos=np; p.arrivedRound=S.round;
      log("红队败队行动：回援红军 "+p.idx+" 号 → 第 "+np+" 格","red"); renderPieces();
    } else await aiScout();
    return;
  }
  const opts=[
    {label:"侦察 1 个索层",desc:"秘密获知该层是否有对方的索，用于识破宣告",value:"scout"},
    {label:"回援 1 枚己方棋子",desc:"向城门方向助推 3 格，不触发索、不直接得分",value:"boost"}
  ];
  const v=await askTeamChoice(team,"败队行动","败而不僵：每轮 1 次行动，二选一。",opts);
  if(v==="scout"){ await playerScout(team); return; }
  const mine=S.pieces.filter(p=>p.team===team&&!p.done);
  if(!mine.length){ log("无可用棋子","dim"); return; }
  let p=mine[0];
  if(mine.length>1){
    const id=await askTeamChoice(team,"回援目标","选择 1 枚己方棋子，向城门助推 3 格。",mine.map(x=>({label:teamCn(team)+"军 "+x.idx+" 号",desc:"当前第 "+x.pos+" 格",value:x.id})));
    p=getPiece(id);
  }
  const np=Math.min(S.N-1,p.pos+3); p.pos=np; p.arrivedRound=S.round;
  log(teamCn(team)+"队败队行动：回援"+teamCn(team)+"军 "+p.idx+" 号 → 第 "+np+" 格（不触发索）",team);
  sfx("step"); renderPieces(); renderSide();
}


/* ---------------- 回合结束与胜负 ---------------- */
async function endRound(){
  S.publicView=false;
  const c=S.cfg;
  S.declared={blue:false,red:false};
  S.pending={blue:null,red:null};
  S.localHandChosen=false; S.localHandKey=null;
  S.doubleThisRound={blue:false,red:false};
  S.doubleArmed={blue:false,red:false};
  if(c.win===null){
    if(S.score.blue>0||S.score.red>0){ return finish(S.score.blue>0?"蓝队先抵城门，立即胜利！":"红队先抵城门，立即胜利！",S.score.blue>0?"blue":"red"); }
  } else if(S.score.blue>=c.win||S.score.red>=c.win){
    return finish((S.score.blue>=c.win?"蓝":"红")+"队先得 "+c.win+" 分，立即胜利！",S.score.blue>=c.win?"blue":"red");
  }
  if(S.drawStreak>=5) return finish("连续 5 轮同手势平局 → 判平局","draw");
  if(S.round>=c.rounds) return judgeByDistance();
  S.round++;
  log("—— 第 "+S.round+" 轮 ——","dim");
  if(S.mode==="hotseat") await handoff("blue","第 "+S.round+" 轮 · 蓝队出拳",false);
  else S.turn="blue";
  renderAll();
  busy=false; S.busy=false; renderBar();
  if(S.mode==="online" && S.onlineRole==="host") onlinePush();
}

function nearest(t){
  const ps=S.pieces.filter(p=>p.team===t&&!p.done);
  if(!ps.length) return null;
  return ps.map(p=>({d:S.N-p.pos, round:p.arrivedRound, p})).sort((a,b)=>a.d-b.d||a.round-b.round)[0];
}

async function judgeByDistance(){
  log("轮数用尽，进入判定：比分 " + S.score.blue+" : "+S.score.red,"gold");
  if(S.score.blue!==S.score.red) return finish(S.score.blue>S.score.red?"蓝队攻城分更高，获胜":"红队攻城分更高，获胜",S.score.blue>S.score.red?"blue":"red");
  const a=nearest("blue"),b=nearest("red");
  if(!a&&!b) return finish("双方均无未攻城者 → 平局","draw");
  if(!a) return finish("蓝队全员已攻城，蓝队获胜","blue");
  if(!b) return finish("红队全员已攻城，红队获胜","red");
  if(a.d!==b.d) return finish("同分比最近：蓝军距城门 "+a.d+" 格，红军距城门 "+b.d+" 格 → "+(a.d<b.d?"蓝":"红")+"队胜",a.d<b.d?"blue":"red");
  if(a.round!==b.round) return finish("同距离比先到：第 "+Math.min(a.round,b.round)+" 轮到达者更近 → "+(a.round<b.round?"蓝":"红")+"队胜",a.round<b.round?"blue":"red");
  return finish("比分、距离、到达轮次全同 → 平局","draw");
}
async function finish(reason,winner){
  S.over=true; S.phase="over"; busy=true;
  S.overReason=reason; S.winner=winner;
  log("【终局】"+reason,"big");
  sfx(winner==="blue"?"win":winner==="draw"?"draw":"lose");
  await banner(winner==="blue"?"蓝 队 胜":winner==="red"?"红 队 胜":"平 局");
  renderAll();
  await showInfo("终 局", "<div style='font-size:16px;line-height:2'>"+reason+"<br>最终比分　蓝 <b style='color:#1c3d6e'>"+S.score.blue+"</b> : <b style='color:#a3332a'>"+S.score.red+"</b> 红<br><span style='font-size:12px;color:#7a6747'>共进行 "+S.round+" 轮</span></div>",
    [{label:"再战一局",value:"again"}]);
  $("overlay").classList.remove("hide");
  $("startScreen").querySelector(".desc").innerHTML="上一局：" + reason + "<br>" + START_DESC;
  if(S.mode==="online" && S.onlineRole==="host") Online.sendGameOver(reason,winner,S.score,S.round);
}

/* ---------------- 宣告 ---------------- */
function declare(teamArg,layerArg,remote){
  if(busy||S.phase!=="play") return;
  const team=teamArg||S.turn;
  let layer=layerArg;
  if(layer===undefined){
    layer=parseInt($("declareLayer").value,10);
    if(!Number.isFinite(layer)||layer<1||layer>S.N){ log("请输入 1 ~ "+S.N+" 的层数","dim"); return; }
  }
  if(S.mode==="online" && !remote){
    if(team!==S.localTeam) return;
    if(S.onlineRole==="guest"){ Online.sendAction("declare",{layer}); return; }
  }
  if(S.declared[team]){ log(teamCn(team)+"队本轮已宣告过","dim"); return; }
  S.declared[team]=true;
  S.declarations.push({round:S.round,team,layer});
  log("📢 "+teamCn(team)+"队宣称：「第 "+layer+" 层有我方的索」（真假不限）",team);
  sfx("click"); renderSide();
  if(S.mode==="ai" && !remote && team==="blue" && Math.random()<.45){
    const l=4+rnd(S.N-7);
    S.declarations.push({round:S.round,team:"red",layer:l});
    log("📢 红队宣称：「第 "+l+" 层有我方的索」","red");
    renderSide();
  }
  if(S.mode==="online" && S.onlineRole==="host") onlinePush();
}


/* ---------------- 弹窗 ---------------- */
function openModal(){ $("overlay2").classList.remove("hide"); }
function closeModal(){ $("overlay2").classList.add("hide"); }
function askChoice(title,desc,opts){
  return new Promise(resolve=>{
    openModal();
    const m=$("modal");
    m.innerHTML="<h2>"+title+"</h2><p>"+desc+"</p><div class='opts'>"+
      opts.map((o,i)=>"<button class='opt' data-v='"+o.value+"'><span class='n'>"+(i+1)+"</span><span><span class='o1'>"+o.label+"</span><br><span class='o2'>"+(o.desc||"")+"</span></span></button>").join("")+"</div>";
    m.querySelectorAll(".opt").forEach(b=>b.onclick=()=>{ sfx("click"); closeModal(); resolve(b.dataset.v); });
  });
}
function askLayer(title,desc,min,max){
  return new Promise(resolve=>{
    openModal();
    const m=$("modal");
    m.innerHTML="<h2>"+title+"</h2><p>"+desc+"</p><div class='layer-row'><span>层数</span><input id='layerInput' type='number' min='"+min+"' max='"+max+"' value='"+min+"'><span style='font-size:12px;color:#7a6747'>4 ~ "+(S.N-4)+"</span></div><div class='foot'><button class='ghost-btn' id='cancelLayer'>取消</button><button class='gold-btn' id='okLayer'>确认</button></div>";
    $("cancelLayer").onclick=()=>{closeModal();resolve(null);};
    $("okLayer").onclick=()=>{ const v=parseInt($("layerInput").value,10); if(!Number.isFinite(v)||v<min||v>max){ $("layerInput").style.borderColor="#a3332a"; return; } sfx("click"); closeModal(); resolve(v); };
    $("layerInput").onkeydown=e=>{ if(e.key==="Enter") $("okLayer").click(); };
  });
}
function showInfo(title,html,btns){
  return new Promise(resolve=>{
    openModal();
    const m=$("modal");
    m.innerHTML="<h2>"+title+"</h2><p>"+html+"</p><div class='foot'>"+btns.map((b,i)=>"<button class='"+(i===0?"gold-btn":"ghost-btn")+"' data-v='"+b.value+"'>"+b.label+"</button>").join("")+"</div>";
    m.querySelectorAll("[data-v]").forEach(b=>b.onclick=()=>{sfx("click");closeModal();resolve(b.dataset.v);});
  });
}
function showRules(){
  const N=S?S.N:42;
  openModal();
  $("modal").innerHTML="<h2>规则速查</h2><div id='ruleBox'>"+
   "<div class='sec'><b>同门竞速</b>：蓝红两队<b>同从 0 格出发</b>，同向奔向 "+N+" 格城门。先抵城门 / 先得够分数者胜。</div>"+
   "<div class='sec'><b>对战方式</b>：<b>人机对战</b>＝你执蓝军、红军由电脑 AI 代劳；<b>真人热座</b>＝两位真人同屏轮流操作，布索与出拳前有交接屏；<b>异地联机</b>＝房主执蓝、客人执红，各用一台设备。</div>"+
   "<div class='sec'><b>队拳</b>：两队各暗出 1 手，石 > 剪 > 布 > 石。<b>仅胜队移动</b>，全员按胜队手势齐步；同手势平局，双方不动。</div>"+
   "<div class='sec'><b>三手与中文口令</b>：石 3 格「踏·石·行」，可拉人；剪 6 格「疾·风·破·阵·六·步」，可拉人；布 6 格「展·卷·拆·索·探·路」，可侦察、不可拉人。<b>逐字前进</b>。</div>"+
   "<div class='sec'><b>三区绊马索</b>：合法层 4 ~ "+(N-4)+"，均分前/中/后三段；<b>每队 3 颗，每段 1 颗，盲放</b>。1v1 允许同格叠索；4/6/8 人全桌每格最多 1 颗，同格两队撞索则两索作废、各在本区随机改放，不泄露是谁的。</div>"+
   "<div class='sec'><b>踩索判定</b>：<b>只有本次移动的最后一步落点</b>才算踩索；中途路过不触发、不震动。踩到<b>己方/队友</b>索：停在索格、雷保留、不罚步、震动公开。踩到<b>对方</b>索：停在索格触发、<b>后退 10 格</b>、雷移除；退 10 后的落点若还有对方索，继续连锁后退；落到己方索只震动、不追罚。</div>"+
   "<div class='sec'><b>拉人 / 额外 / 败队</b>：胜队石/剪路径经过敌子可拉退 3 格；胜队布改为侦察 1 层。4 人以上败队每轮 1 次：侦察 / 回援 +3（不触发索、不直接得分）；2 人版无败队行动。</div>"+
   "<div class='sec'><b>加倍</b>：每队每局 1 次，出拳前暗扣。双方都扣→互相抵消；只有一方扣：扣方赢则胜队移动翻倍，扣方输则对方移动翻倍。</div>"+
   "<div class='sec'><b>宣告</b>：亮拳前可宣称某层有索，真假不限、不校验、靠信誉约束；不产生规则收益，是纯心理战。</div>"+
   "<div class='sec'><b>胜负</b>：2 人先抵城门；4/6/8 人先得 2/3/3 分。轮数用尽→比攻城分→同分比最近未攻城者距城门距离→同距离比先到达轮次→平局；连续 5 轮同手势判平局。</div>"+
   "<div class='sec' style='color:#8a7755;font-size:12px'>网页版简化：每队每轮限 1 次额外动作；真人模式每队由 1 位玩家统管全队棋子；行军顺序可点击编号置顶。<br>名词保留「绊马索」；「雷」只是讨论原作时的借词。<br>1v1 叠索不提示、不换位（提示重复会泄露对方索位）；4/6/8 才做撞索重放。</div>"+
   "</div><div class='foot'><button class='gold-btn' id='ruleClose'>明白了</button></div>";
  $("ruleClose").onclick=()=>{sfx("click");closeModal();};
}


/* ---------------- 联机：快照 / 远程动作 ---------------- */
function onlineSnapshotFor(team){
  return {
    n:S.n, N:S.N, round:S.round, score:{...S.score}, phase:S.phase, turn:S.turn,
    setupTeam:S.setupTeam, drawStreak:S.drawStreak, declared:{...S.declared},
    pieces:S.pieces.map(p=>({id:p.id,team:p.team,idx:p.idx,pos:p.pos,done:p.done,arrivedRound:p.arrivedRound})),
    ropes:S.ropes.filter(r=>r.team===team).map(r=>({pos:r.pos,team:r.team,type:r.type,removed:r.removed})),
    intel:S.intel.filter(x=>x.team===team),
    declarations:S.declarations.slice(-20),
    logs:S.logs.filter(x=>!x.privateTo||x.privateTo===team).slice(-90),
    order:{blue:S.order.blue.slice(),red:S.order.red.slice()},
    history:{blue:S.history.blue.slice(),red:S.history.red.slice()},
    // 只告诉客人自己的加倍是否已用，不泄露房主是否押了加倍
    doubleUsed:{blue:false,red:!!S.doubleUsed.red},
    over:S.over, overReason:S.overReason||"", winner:S.winner||null,
    busy:!!busy, publicView:S.publicView
  };
}
function onlineApplySnapshot(snap){
  if(!S||!snap) return;
  const prevRound=S.round, prevPhase=S.phase;
  const els=new Map(S.pieces.map(p=>[p.id,p.el]));
  Object.assign(S,{
    n:snap.n, N:snap.N, cfg:CFG[snap.n], round:snap.round, score:snap.score,
    phase:snap.phase, turn:snap.turn, setupTeam:snap.setupTeam, drawStreak:snap.drawStreak,
    declared:snap.declared||{blue:false,red:false},
    pieces:snap.pieces.map(p=>({...p,el:els.get(p.id)})),
    ropes:snap.ropes||[], intel:snap.intel||[], declarations:snap.declarations||[],
    logs:snap.logs||[], order:snap.order||{blue:[],red:[]}, history:snap.history||{blue:[],red:[]},
    doubleUsed:{blue:false,red:!!(snap.doubleUsed&&snap.doubleUsed.red)},
    doubleArmed:{blue:false,red:!!(S.doubleArmed&&S.doubleArmed.red)},
    doubleThisRound:{blue:false,red:false},
    over:!!snap.over, overReason:snap.overReason||"", winner:snap.winner||null,
    publicView:!!snap.publicView
  });
  if(snap.round!==prevRound||snap.phase!==prevPhase){ S.localHandChosen=false; S.localHandKey=null; }
  busy=!!snap.busy; S.busy=!!snap.busy;
  renderAll();
}
function onlinePush(){
  if(S&&S.mode==="online"&&S.onlineRole==="host"&&typeof Online!=="undefined") Online.sendSnapshot(onlineSnapshotFor("red"));
}
function onlineStartPlay(){
  beginPlay(); onlinePush(); banner("第 1 轮",true);
}
function onlineFinishSetup(team){
  if(!S||S.mode!=="online"||S.onlineRole!=="host") return;
  if(S.phase!=="setup"||S.setupTeam!==team) return;
  if(S.ropes.filter(r=>r.team===team).length<S.cfg.ropes) return;
  if(team==="blue"){ S.setupTeam="red"; renderAll(); onlinePush(); return; }
  onlineStartPlay();
}
function onlineGuestHand(hand,double){
  if(!S||S.mode!=="online"||S.onlineRole!=="host") return;
  if(S.phase!=="play"||S.turn!=="red"||!S.pending.blue||!HAND[hand]) return;
  if(double && !S.doubleUsed.red){ S.doubleUsed.red=true; S.doubleThisRound.red=true; }
  S.pending.red=hand;
  resolveRound(S.pending.blue,S.pending.red);
}
function onlineHandleAction(action,payload){
  if(!S||S.mode!=="online"||S.onlineRole!=="host") return;
  const p=payload||{};
  if(S.phase==="setup"){
    if(S.setupTeam!=="red") return;
    if(action==="place"){
      const pos=Number(p.pos); if(!Number.isFinite(pos)) return;
      placeRope("red",pos); return;
    }
    if(action==="randomSetup"){ randomSetup(true); return; }
    if(action==="finishSetup"){ onlineFinishSetup("red"); return; }
    return;
  }
  if(action==="declare"){
    const layer=Number(p.layer); if(!Number.isFinite(layer)||layer<1||layer>S.N) return;
    declare("red",layer,true); return;
  }
  if(action==="hand"){ if(!HAND[p.hand]) return; onlineGuestHand(p.hand,!!p.double); return; }
}

/* ---------------- 启动与事件 ---------------- */
function buildModes(){
  const br=$("battleRow"); br.innerHTML="";
  let selMode="ai";
  const defs=[
    {v:"ai", t:"人机对战", d:"你执蓝军 · 红军 AI"},
    {v:"hotseat", t:"真人热座", d:"两人同屏 · 秘密交接"},
    {v:"online", t:"异地联机", d:"房间码 · 1v1 远程"}
  ];
  for(const o of defs){
    const b=document.createElement("button");
    b.className="mode-btn"+(o.v==="ai"?" sel":"");
    b.innerHTML=o.t+'<span class="m2">'+o.d+"</span>";
    b.onclick=()=>{ selMode=o.v; [...br.children].forEach(x=>x.classList.remove("sel")); b.classList.add("sel"); sfx("click"); };
    br.appendChild(b);
  }
  const row=$("modeRow"); row.innerHTML="";
  for(const n of [2,4,6,8]){
    const c=CFG[n];
    const b=document.createElement("button");
    b.className="mode-btn"+(n===2?" sel":"");
    b.innerHTML=c.name+'<span class="m2">'+c.desc+"</span>";
    b.onclick=()=>{ [...row.children].forEach(x=>x.classList.remove("sel")); b.classList.add("sel"); sfx("click"); };
    b.dataset.n=n; row.appendChild(b);
  }
  $("startBtn").onclick=()=>{
    sfx("click");
    const n=+[...row.children].find(x=>x.classList.contains("sel")).dataset.n;
    if(selMode==="online"){
      if(n!==2){ showInfo("异地联机", "目前只支持 <b>2 人 1v1</b>；4/6/8 人联机还在开发。", [{label:"知道了",value:"ok"}]); return; }
      Online.start(n); return;
    }
    initGame(n,selMode);
  };
}

$("bgmBtn").onclick=()=>{ bgmOn=!bgmOn; ensureAudio(); syncAudioUI(); };
$("sfxBtn").onclick=()=>{ sfxOn=!sfxOn; ensureAudio(); syncAudioUI(); sfx("click"); };
$("ruleBtn").onclick=()=>showRules();
$("startRuleBtn").onclick=()=>showRules();
$("handoffBtn").onclick=()=>{ if(!S) return; S.handoffOn=!S.handoffOn; $("handoffBtn").textContent=S.handoffOn?"🔒 交接屏 开":"🔓 交接屏 关"; $("handoffBtn").classList.toggle("off",!S.handoffOn); sfx("click"); };
$("restartBtn").onclick=async ()=>{
  if(busy && !(S&&S.over)) return;
  const v=await askChoice("重新开始","确定放弃当前对局、返回选人界面吗？",[
    {label:"取消",value:"no",desc:"继续当前对局"},
    {label:"确定重开",value:"yes",desc:"回到人数选择界面"}
  ]);
  if(v!=="yes") return;
  $("overlay").classList.remove("hide");
  $("startScreen").querySelector(".desc").innerHTML=START_DESC;
  S=null;
};
$("doubleBtn").onclick=toggleDouble;
$("randomSetup").onclick=randomSetup;
$("finishSetup").onclick=finishSetup;
$("declareBtn").onclick=declare;
$("speedBtn").onclick=()=>{ speed=speed===1?2:1; $("speedBtn").textContent="节奏："+speed+"×"; sfx("click"); };
document.addEventListener("keydown",e=>{
  // 数字键 1 / 2 / 3 快速出拳
  if(S&&S.phase==="play"&&!busy&&["1","2","3"].includes(e.key)){
    const map={"1":"rock","2":"scissors","3":"paper"};
    if($("overlay2").classList.contains("hide")) chooseHand(S.turn, map[e.key]);
  }
});
buildModes(); syncAudioUI();
