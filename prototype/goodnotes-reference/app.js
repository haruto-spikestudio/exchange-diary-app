(() => {
'use strict';
const app = document.querySelector('#app');
const icons = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const iconButton = (name,label,action) => `<button class="icon-button" aria-label="${label}" data-action="${action}">${icons(name)}</button>`;
const reactionHintKey='reaction-hint-dismissed';
let reactionHintDismissed=false;
try{reactionHintDismissed=localStorage.getItem(reactionHintKey)==='1'}catch(_){}
function dismissReactionHint(){reactionHintDismissed=true;try{localStorage.setItem(reactionHintKey,'1')}catch(_){}}
const state = { memberships:{}, inviteExpires:0, orders:{}, orderChanged:{}, picker:false, reactionSheet:null, reactionPages:{}, screen:'library', notebook:'いつもの3人', template:null, paper:'plain', tool:'sticker', pen:'round', ink:'#2b2a33', penColors:{}, stampCategory:'word', search:'', view:'grid', filter:'all', invite:false, fields:[], strokes:[], layers:[], nextLayerId:1, paperMeta:null, sentPages:{}, readSource:'history', panelOpen:false, selected:null, penSize:3, eraserSize:24, eraserMode:'partial', photoDraft:null, pageZoom:1, textPending:false, strokeUndo:[], strokeRedo:[], stampSearch:'' };

const photoAssets=new Map();let nextPhotoId=1;let activeTextEdit=null;
function photoURL(photo){return photoAssets.get(photo.id)||''}
function cropTransform(d){return `translate(${(50-d.x)*(d.zoom-1)}%,${(50-d.y)*(d.zoom-1)}%) rotate(${d.rotation}deg) scale(${d.zoom})`}
function editSnapshot(){return structuredClone({fields:state.fields,strokes:state.strokes,layers:state.layers,nextLayerId:state.nextLayerId})}
function recordEdit(before){const after=editSnapshot();if(JSON.stringify(before)===JSON.stringify(after))return;state.strokeUndo.push(before);if(state.strokeUndo.length>100)state.strokeUndo.shift();state.strokeRedo=[]}
function restoreEdit(snapshot){state.fields=snapshot.fields;state.strokes=snapshot.strokes;state.layers=snapshot.layers;state.nextLayerId=snapshot.nextLayerId;state.selected=null;state.textPending=false}

// glitter は旧ネオン ID として残す。ラメは別 ID。
const pens=[
  {min:1,max:4,id:'fine',name:'ほそ',width:1.6,alpha:1,dash:[]},
  {min:1,max:8,id:'round',name:'まる',width:3,alpha:1,dash:[]},
  {min:3,max:15,id:'bold',name:'ふと',width:7,alpha:1,dash:[]},
  {min:2,max:20,id:'brush',name:'ふで',width:9,alpha:.95,dash:[]},
  {min:10,max:30,id:'marker',name:'マーカー',width:15,alpha:.38,dash:[]},
  {min:10,max:30,id:'hi',name:'蛍光',width:22,alpha:.28,dash:[]},
  {min:1,max:8,id:'dash',name:'ステッチ',width:3,alpha:1,dash:[7,6]},
  {min:2,max:12,id:'dots',name:'ドット',width:5,alpha:1,dash:[.1,8]},
  {min:2,max:12,id:'glitter',name:'ネオン',width:4,alpha:.95,dash:[]},
  {min:2,max:12,id:'sparkle',name:'ラメ',width:5,alpha:1,dash:[]},
  {min:1,max:8,id:'pencil',name:'えんぴつ',width:3,alpha:.8,dash:[]},
  {min:1,max:10,id:'colorpencil',name:'色えんぴつ',width:5,alpha:.72,dash:[]}
];

// インク色：画像で頻出するベージュ・茶・黒・グレー・ゴールド等を追加
const inks=[
  ['くろ','#2b2a33'],
  ['チャコール','#4b4a56'],
  ['グレー','#8a8993'],
  ['あか','#d9524a'],
  ['ピンク','#e35e94'],
  ['さくら','#f2a9bf'],
  ['オレンジ','#e68a3b'],
  ['きいろ','#eec03a'],
  ['みどり','#54a97c'],
  ['あお','#2f82a8'],
  ['ネイビー','#304d78'],
  ['むらさき','#8d71bf'],
  ['ちゃ','#88613e'],
  ['ベージュ','#c7a985']
];

// ステッカー：文字 / モチーフ / キャラ / ふきだし / ワシテープ / 枠
const stamps={
  word:[['NICE!','pop'],['GOOD DAY','ribbon'],['さいこう','pop'],['おつかれ！','bubble'],['THANK YOU','ribbon-green'],['またあそぼ','bubble'],['Today','pop'],['Diary','ribbon-pink'],['TOP3','pop'],['memo','pop']],
  shape:[['♥','heart'],['✦','sparkle'],['☺','smile'],['✿','flower'],['★','star'],['♡','outline'],['ドット','dots'],['チェック','check'],['きらきら','twinkle']],
  chara:[['🐰','chara'],['🐻','chara'],['🐶','chara'],['🐱','chara'],['🧸','chara'],['🌷','chara'],['🍰','chara'],['☕︎','chara'],['🎀','chara']],
  bubble:[['かわいい〜','balloon'],['たのしかった','balloon'],['え〜ほんと？','balloon-pink'],['また！','balloon-pink'],['music♪','balloon']],
  tape:[['ドット柄','tape-dot'],['ストライプ','tape-stripe'],['方眼','tape-grid'],['クラフト','tape-kraft'],['さくら','tape-cherry'],['ブラック','tape-black']],
  frame:[['Polaroid','polaroid'],['メモ','memo-card'],['Ticket','ticket']]
};
const stampCats=[['word','文字'],['shape','モチーフ'],['chara','キャラ'],['bubble','ふきだし'],['tape','ワシテープ'],['frame','フレーム']];

// テンプレート定義。paper は紙の種類。fields はページに置くベース要素。
const templates={
  prompt:{
    name:'今日のページ', desc:'質問の入力欄が<br>用意されたページ。', paper:'plain',
    build:()=>[
      {label:'今日あったこと',text:'友だちとカフェに行きました。',x:3,y:6,w:88},
      {label:'みんなへの質問',text:'最近のおすすめは？',x:3,y:40,w:88},
      {kind:'stamp',label:'GOOD DAY',text:'GOOD DAY',variant:'ribbon',x:4,y:73,w:29},
      {kind:'stamp',label:'キラキラ',text:'✦',variant:'sparkle',x:70,y:73,w:18}
    ]
  },
  blank:{
    name:'方眼ノート', desc:'余白の多いページに、<br>好きなことを書こう。', paper:'grid',
    build:()=>[
      {label:'きょうのきろく',text:'友だちと、たくさん話した日。',x:3,y:5,w:80},
      {kind:'stamp',label:'NICE!',text:'NICE!',variant:'pop',x:58,y:57,w:30}
    ]
  },
  schedule:{
    name:'今週のスケジュール', desc:'月〜日の予定と、<br>今週の気分をメモ。', paper:'grid',
    build:()=>[
      {label:'今週のメモ',text:'月の始まり。',x:3,y:5,w:62},
      {label:'MON',text:'',x:3,y:22,w:30},
      {label:'TUE',text:'',x:36,y:22,w:30},
      {label:'WED',text:'',x:69,y:22,w:28},
      {label:'THU',text:'',x:3,y:43,w:30},
      {label:'FRI',text:'',x:36,y:43,w:30},
      {label:'SAT / SUN',text:'',x:69,y:43,w:28},
      {kind:'stamp',label:'Today',text:'Today',variant:'ribbon',x:68,y:4,w:28},
      {kind:'stamp',label:'さくらテープ',text:'',variant:'tape-cherry',x:5,y:68,w:50}
    ]
  },
  top3:{
    name:'ハマっているもの3選', desc:'今ハマってるものを<br>3つ書き出すページ。', paper:'lined',
    build:()=>[
      {label:'タイトル',text:'今ハマってる TOP3',x:3,y:4,w:64},
      {label:'1位',text:'',x:3,y:21,w:90},
      {label:'2位',text:'',x:3,y:42,w:90},
      {label:'3位',text:'',x:3,y:63,w:90},
      {kind:'stamp',label:'TOP3',text:'TOP3',variant:'pop',x:70,y:3,w:26},
      {kind:'stamp',label:'star',text:'★',variant:'star',x:75,y:80,w:17}
    ]
  },
  wishlist:{
    name:'欲しいもの3選', desc:'いま欲しいものを<br>3つ並べる。', paper:'dot',
    build:()=>[
      {label:'タイトル',text:'欲しいもの TOP3',x:3,y:4,w:62},
      {label:'① ほしいもの',text:'',x:3,y:21,w:90},
      {label:'② ほしいもの',text:'',x:3,y:42,w:90},
      {label:'③ ほしいもの',text:'',x:3,y:63,w:90},
      {kind:'stamp',label:'wishlist',text:'Wish♡',variant:'ribbon',x:68,y:3,w:32},
      {kind:'stamp',label:'heart',text:'♥',variant:'heart',x:74,y:82,w:18}
    ]
  },
  news:{
    name:'今日のニュース', desc:'今日の出来事や<br>気持ちを交換。', paper:'plain',
    build:()=>[
      {label:'今日の担当',text:'',x:3,y:3,w:38},
      {label:'日付',text:'',x:45,y:3,w:52},
      {label:'News',text:'',x:3,y:16,w:94},
      {label:'Happy News',text:'',x:3,y:52,w:45},
      {label:'Bad News',text:'',x:3,y:72,w:45},
      {label:'みんなに質問',text:'Q.\nA.',x:50,y:52,w:47},
      {kind:'stamp',label:'🐰',text:'🐰',variant:'chara',x:84,y:38,w:12}
    ]
  },
  profile:{
    name:'プロフィール', desc:'自己紹介テンプレ。<br>一問一答に答える。', paper:'dot',
    build:()=>[
      {label:'Profile',text:'',x:3,y:3,w:62},
      {label:'なまえ',text:'',x:3,y:16,w:55},
      {label:'すんでいるところ',text:'',x:3,y:28,w:55},
      {label:'SNS',text:'@',x:3,y:40,w:55},
      {label:'ひとこと',text:'',x:3,y:52,w:94},
      {label:'血液型・星座',text:'',x:3,y:68,w:45},
      {label:'好きなもの',text:'',x:50,y:68,w:47},
      {label:'将来の夢',text:'',x:3,y:82,w:94},
      {kind:'stamp',label:'🎀',text:'🎀',variant:'chara',x:68,y:2,w:14}
    ]
  },
  trip:{
    name:'旅の記録', desc:'4日間の<br>旅の思い出を残す。', paper:'kraft',
    build:()=>[
      {label:'タイトル',text:'OKINAWA TRIP',x:3,y:3,w:65},
      {label:'DAY1',text:'',x:3,y:19,w:94},
      {label:'DAY2',text:'',x:3,y:39,w:94},
      {label:'DAY3',text:'',x:3,y:59,w:94},
      {label:'DAY4',text:'',x:3,y:79,w:94},
      {kind:'stamp',label:'Ticket',text:'Ticket',variant:'ticket',x:72,y:3,w:25}
    ]
  },
  playlist:{
    name:'プレイリスト', desc:'今月の曲と<br>お気に入りを残す。', paper:'lined',
    build:()=>[
      {label:'MONTH',text:'DEC',x:3,y:3,w:30},
      {label:'TOP TRACKS',text:'1.\n2.\n3.\n4.',x:3,y:18,w:52},
      {label:'my favourite',text:'',x:58,y:18,w:39},
      {label:'MEMO',text:'',x:3,y:62,w:94},
      {kind:'stamp',label:'playlist',text:'play\nlist',variant:'pop',x:68,y:3,w:26},
      {kind:'stamp',label:'music',text:'music♪',variant:'balloon',x:76,y:82,w:20}
    ]
  }
};

const data = [
 {name:'いつもの3人', color:'pink', cover:'OUR DIARY', subtitle:'あなたの番', members:'3人', order:['あなた','みお','はな']},
 {name:'週末のふたり', color:'blue', cover:'WEEKEND NOTES', subtitle:'新しいページ', members:'2人', current:'みお', order:['みお','あなた']},
 {name:'放課後ノート', color:'lav', cover:'AFTER SCHOOL', subtitle:'新しいページ', members:'4人', current:'みお', order:['みお','はな','ゆい','あなた']}
];
function currentOrder(book) { return getOrders(book).current.map(person=>person.name); }
function getMembership(){const key=state.notebook;return state.memberships[key]||(state.memberships[key]={memberCount:(data.find(book=>book.name===key)||data[0]).order.length,joined:false});}

const fixedReactions=[['heart','すき'],['laugh','わらった'],['moved','じーん'],['great','すごい'],['curious','きになる']];
const stampPaths={heart:'<path d="M12 20S3 15 3 9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6-9 11-9 11Z"/>',laugh:'<circle cx="12" cy="12" r="9"/><path d="m7 10 2-2m-2 0 2 2m6 0 2-2m-2 0 2 2M8 14q4 6 8 0Z"/>',moved:'<circle cx="12" cy="12" r="9"/><path d="M8 10h.1M16 10h.1M9 15q3 2 6 0M6 13v2m12-2v2"/>',great:'<path d="m12 2 2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2Z"/>',curious:'<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'};
function stamp(id){return `<svg class="reaction-stamp" viewBox="0 0 24 24" aria-hidden="true">${stampPaths[id]}</svg>`;}
function reactionBar(){const reactionPeople=getReactionPeople();const all=[...fixedReactions.map(x=>x[0]),...Object.keys(reactionPeople).filter(x=>!fixedReactions.some(r=>r[0]===x)&&reactionPeople[x].length)];return `<div class="reaction-row phase-reactions" aria-label="リアクション">${all.map((id,index)=>{const people=reactionPeople[id]||[], mine=people.includes('あなた'), label=fixedReactions.find(r=>r[0]===id)?.[1]||id;return `<button class="reaction phase-reaction ${mine?'selected':''}" data-action="reaction:${id}" data-reaction="${id}" aria-label="${label} ${people.length}人。長押しで一覧" aria-pressed="${mine}">${stampPaths[id]?stamp(id):`<span aria-hidden="true">${id}</span>`}<span>${people.length}</span>${mine?icons('check'):''}${stampPaths[id]?`<span class="reaction-label">${label}</span>`:''}</button>`}).join('')}<button class="reaction phase-reaction phase-add" data-action="picker" aria-label="絵文字を追加">${icons('plus')}</button></div>${!reactionHintDismissed?`<div class="reaction-intro"><span>長押しすると、リアクションした人を見られます。</span><button data-action="dismiss-reaction-hint" aria-label="案内を閉じる">${icons('close')}</button></div>`:''}${state.picker?`<div class="emoji-picker" role="group" aria-label="絵文字を選ぶ">${['🌷','🎉','🍀','💙'].map(x=>`<button data-action="emoji:${x}" aria-label="${x} を追加">${x}</button>`).join('')}</div>`:''}${state.reactionSheet!==null?`<div class="phase-overlay"><section class="phase-sheet" role="dialog" aria-modal="true" aria-label="リアクションした人"><h2>リアクションした人</h2><p class="phase-hint">リアクションを長押しすると、この一覧を見られます。</p><p>${(reactionPeople[state.reactionSheet]||[]).map(escapeHtml).join('、')||'まだいません'}</p><button class="secondary full" data-action="close-sheet">閉じる</button></section></div>`:''}`;}

function getReactionPeople(){const pages=state.reactionPages[state.notebook]||(state.reactionPages[state.notebook]={});return pages[state.readSource]||(pages[state.readSource]={heart:['みお'],laugh:['はな'],moved:[],great:['みお','はな'],curious:[],'🌷':['みお']});}
function getOrders(book=data.find(x=>x.name===state.notebook)||data[0]){const key=book.name;if(!state.orders[key]){const names=book.order;state.orders[key]={current:names.map((name,i)=>({name,status:i===0?'今の担当':'未担当'})),next:names.map(name=>({name})),sent:false};if(key==='放課後ノート')state.orders[key].current=names.map((name,i)=>({name,status:['済','スキップ','今の担当','未担当'][i]}));}return state.orders[key];}
function currentPerson(book){return getOrders(book).current.find(x=>x.status==='今の担当')?.name;}
function nextPerson(){const orders=getOrders();return orders.current.find(x=>x.status==='未担当')?.name||orders.next[0]?.name;}
function advanceTurn(){const orders=getOrders(),current=orders.current.find(x=>x.status==='今の担当'),next=orders.current.find(x=>x.status==='未担当');if(current)current.status='済';if(next)next.status='今の担当';else{orders.current=orders.next.map((person,i)=>({name:person.name,status:i===0?'今の担当':'未担当'}));orders.next=orders.next.map(({name})=>({name}));state.orderChanged[state.notebook]=false;}orders.sent=true;}
function moveOrder(side,from,to){const list=state.orderDraft[side];if(to<0||to>=list.length||from===to)return;if(side==='current'&&(list[from].status!=='未担当'||list[to].status!=='未担当'))return;list.splice(to,0,list.splice(from,1)[0]);render();}
function orderList(side){const list=state.orderDraft[side];return `<div class="phase-order-list">${list.map((item,i)=>{const locked=side==='current'&&item.status!=='未担当';return `<div class="phase-order-item ${locked?'locked':''}" data-side="${side}" data-index="${i}"><span class="phase-handle" ${locked?'':'data-drag-handle'} aria-hidden="true">${icons(locked?'lock':'grip')}</span><span class="phase-order-name">${escapeHtml(item.name)} ${item.isNew?'<span class="phase-badge">新しく参加</span>':''}</span>${locked?`<span>${item.status}</span>`:`<button data-action="move:${side}:${i}:-1" aria-label="${item.name}を上へ" ${i===0||(side==='current'&&list[i-1].status!=='未担当')?'disabled':''}>${icons('up')}</button><button data-action="move:${side}:${i}:1" aria-label="${item.name}を下へ" ${i===list.length-1?'disabled':''}>${icons('down')}</button>`}</div>`}).join('')}</div>`;}

function header(title,back='library',right='') { return `<header class="topbar glass">${iconButton('back','戻る',`go:${back}`)}<strong>${title}</strong>${right}</header>`; }
function toast(message) { app.classList.remove('has-stamp-error');document.querySelector('.feedback')?.remove(); const n=document.createElement('div');n.className='feedback';n.setAttribute('role','status');n.textContent=message;app.append(n);setTimeout(()=>n.remove(),message.includes('まだ自分の番')?4000:2400); }

function library() {
  const books=data.filter(b=>b.name.includes(state.search)).filter(b=>state.filter==='all'||(state.filter==='turn'&&currentPerson(b)==='あなた')||(state.filter==='new'&&b.subtitle==='新しいページ'));
  const card=b=>{
    const current=currentPerson(b), isMyTurn=current==='あなた';
    const status=isMyTurn?'あなたの番':`${current} の番${b.subtitle==='新しいページ'?'・新しいページ':''}`;
    const badge=isMyTurn?'<span class="cover-badge" aria-label="あなたの番です">あなたの番</span>':'';
    return `<button class="book-item" data-action="open:${b.name}"><div class="cover ${b.color}">${badge}<div class="cover-mark"><span>EXCHANGE DIARY</span><b>${b.cover}</b></div></div><div class="book-details"><div class="book-name">${b.name}</div><div class="book-meta">${status==='あなたの番'?'<span class="dot"></span>':''}${status} · ${b.members}<br>最終更新：サンプル日付</div></div></button>`;
  };
  const chips=[['all','すべて'],['turn','あなたの番'],['new','新着']].map(([k,v])=>`<button class="filter-chip ${state.filter===k?'selected':''}" aria-pressed="${state.filter===k}" data-action="filter:${k}">${v}</button>`).join('');
  const viewTools=[['grid','表紙表示'],['list','リスト表示']].map(([view,label])=>`<button class="view-option ${state.view===view?'active':''}" aria-label="${label}" aria-pressed="${state.view===view}" data-action="view:${view}">${icons(view)}</button>`).join('');
  return `<header class="topbar glass library-top"><strong>日記帳</strong>${iconButton('plus','日記帳を作る','unavailable:日記帳の新規作成は表示例です')}</header><main class="scroll"><div class="content library-content"><label class="search-box">${icons('search')}<input id="search" type="search" placeholder="日記帳を探す" value="${escapeHtml(state.search)}" aria-label="日記帳を検索"></label><div class="library-chip-row"><div class="filter-chips" aria-label="日記帳を絞り込み">${chips}</div><div class="library-tools" role="group" aria-label="表示切替">${viewTools}</div></div><div class="library-meta-row"><span class="filter-label">${books.length} 冊 <span class="subtle"> · あなたの番・新着 順</span></span></div><div class="grid library-grid ${state.view==='list'?'list-view':''}">${books.map(card).join('') || '<p class="empty">該当する日記帳はありません</p>'}</div></div></main>`;
}
function notebook() {
  const b=data.find(x=>x.name===state.notebook)||data[0];const current=currentPerson(b),own=current==='あなた';
  const members=getOrders().current.map(x=>x.name);
  const mark=(x,i)=>`<span class="order-member">${i?'<span class="arrow">→</span>':''}<span class="avatar ${x===current?'current ':''}${x===current&&x==='あなた'?'own-current ':''}${x==='みお'?'blue':x==='はな'?'pink':''}">${x.slice(0,1)}</span><span>${x}${x===current?'（担当中）':''}</span></span>`;
  return `${header(escapeHtml(b.name),'library',iconButton('users','友だちを招待','go:invite'))}<main class="scroll"><div class="content"><div class="notebook-hero glass-thick"><div class="mini-cover ${b.color}"></div><div><h1>${escapeHtml(b.name)}</h1><p>${b.members}の交換日記</p></div></div><div class="notice ${own?'turn':''}"><span class="tag">${own?'あなたの番です':`${current} の番です`}</span><p>${own?'今日あったことを、次の人へ。<br>気が向いたときに、ゆっくり書こう。':b.subtitle==='新しいページ'?'新しいページが届いています。':'次のページを楽しみに待ちましょう。'}</p></div><div style="margin-top:15px"><button class="primary full ${own?'':'quiet'}" data-action="${own?'go:templates':getOrders(b).sent?'go:read':'history:sample'}">${icons(own?'pen':'book')} ${own?'日記を書く':'ページを見る'}</button></div><div class="section-head"><h2>今の順番</h2><button class="text-action" data-action="go:order">くわしく見る ›</button></div><div class="order-row">${members.map(mark).join('')}</div>${state.orderChanged[b.name]?'<p class="phase-hint">次の周から順番が変わります</p>':''}${getMembership().joined?'<div class="phase-notification"><strong>プッシュ通知の見本</strong><p>交換日記：新しいメンバーが参加しました</p><button class="text-action" data-action="go:members">メンバーを見る</button></div><p class="phase-hint">あおいさんが参加しました（あなたの招待リンク）</p>':''}<div class="section-head"><h2>これまでのページ</h2><span class="subtle" style="font-size:15px">新しい順</span></div><button class="history" data-action="history:sample"><span class="page-thumb cafe" aria-hidden="true"></span><span><strong>友だちのページ</strong><small>この前行ったカフェのこと</small><small>サンプル日付</small></span>${icons('chevron')}</button><button class="history" data-action="history:happy"><span class="page-thumb happy" aria-hidden="true"></span><span><strong>前のページ</strong><small>最近の小さなうれしいこと</small><small>サンプル日付</small></span>${icons('chevron')}</button></div></main>`;
}
function order() {return `${header('順番','notebook')}<main class="scroll"><div class="content"><h2 class="phase-heading">今の周</h2><p class="phase-hint">現在の担当者と担当済みの人は固定されます。未担当の人だけ並べ替えられます。</p>${orderList('current')}<h2 class="phase-heading">次の周から</h2><p class="phase-hint">全員を並べ替えられます。</p>${orderList('next')}<button class="primary full phase-save" data-action="save-order">保存</button></div></main>`;}


// テンプレート選択。画像で見られるようなジャーナル系のテンプレート9種から選ぶ
function templatesScreen() {
  const paperIcon=p=>p==='grid'?'<div class="type-paper grid-paper"></div>':p==='dot'?'<div class="type-paper dot-paper"></div>':p==='lined'?'<div class="type-paper lined-paper"></div>':p==='kraft'?'<div class="type-paper kraft-paper"></div>':'<div class="type-paper"></div>';
  const miniPreview=(id,tpl)=>{
    const paper=`type-paper ${tpl.paper==='grid'?'grid-paper':tpl.paper==='dot'?'dot-paper':tpl.paper==='lined'?'lined-paper':tpl.paper==='kraft'?'kraft-paper':''}`;
    const mini={
      prompt:'<b>今日あったこと</b><div class="line"></div><div class="line"></div><b style="margin-top:9px;display:block">みんなへの質問</b><div class="line"></div>',
      blank:'<b>きょうのきろく</b><div style="width:52px;height:38px;background:#dce8ee;margin:12px 0"></div><div class="line"></div>',
      schedule:'<b>MON</b><div class="line"></div><b>TUE</b><div class="line"></div><b>WED</b><div class="line"></div>',
      top3:'<b>TOP3</b><div class="line"></div><b>①</b><div class="line"></div><b>②</b><div class="line"></div>',
      wishlist:'<b>Wishlist</b><div class="line"></div><b>♡</b><div class="line"></div>',
      news:'<b>News</b><div class="line"></div><div class="line"></div><b>Happy</b><div class="line"></div>',
      profile:'<b>Profile</b><div class="line"></div><b>Q.</b><div class="line"></div>',
      trip:'<b>Day1</b><div class="line"></div><b>Day2</b><div class="line"></div>',
      playlist:'<b>Top Tracks</b><div class="line"></div><div class="line"></div>'
    };
    return `<div class="type-preview"><div class="${paper}">${mini[id]||''}</div></div>`;
  };
  const items=Object.entries(templates).map(([id,tpl])=>`<button class="type-option" data-template="${id}" data-action="template:${id}">${miniPreview(id,tpl)}<h2>${tpl.name}</h2><p>${tpl.desc}</p></button>`).join('');
  return `${header('ページをつくる','notebook')}<main class="scroll"><div class="content"><h1 class="page-title">テンプレートをえらぼう</h1><p class="subtle" style="font-size:15px;line-height:1.7">どれも文字を直接入力し、スタンプを配置できます。写真も貼れます。</p><div class="type-grid">${items}</div><div class="notice" style="margin-top:28px"><span class="tag">テンプレートは仮案です</span><p>入力欄は移動でき、空欄のままでも大丈夫。</p></div></div></main>`;
}

const toolList=[['select','選択'],['pen','ペン'],['eraser','消しゴム'],['text','文字'],['image','写真'],['sticker','スタンプ']];
function toolbar() {return `<div class="zoom-controls" role="group" aria-label="紙面の拡大"><button data-action="zoom:out" aria-label="縮小">−</button><span>${Math.round(state.pageZoom*100)}%</span><button data-action="zoom:in" aria-label="拡大">＋</button></div><div class="toolbar glass" role="toolbar" aria-label="編集ツール">${toolList.map(([n,t])=>`<button class="tool ${state.tool===n?'active':''}" data-action="tool:${n}" aria-label="${t}" aria-pressed="${state.tool===n}">${icons(n)}<span>${t}</span></button>`).join('')}</div>`;}
const fonts=[['sans','ゴシック'],['serif','明朝'],['rounded','まる文字'],['hand','手書き風']];
function fontFamily(f){return ({sans:'-apple-system, BlinkMacSystemFont, sans-serif',serif:'Hiragino Mincho ProN, Yu Mincho, serif',rounded:'Hiragino Maru Gothic ProN, sans-serif',hand:'Yomogi, cursive'})[f]||'-apple-system, BlinkMacSystemFont, sans-serif';}
// Keep chosen text hues readable even on the darkest paper and its fibres.
function readableTextColor(color){
 const hex=/^#[0-9a-f]{6}$/i.test(color||'')?color:'#3a2f24',rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
 const lum=values=>values.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
 const bg=lum([185,153,112]);let scale=1;while(scale>0&&(bg+.05)/(lum(rgb.map(c=>Math.round(c*scale)))+.05)<4.5)scale-=.02;
 return '#'+rgb.map(c=>Math.max(0,Math.round(c*scale)).toString(16).padStart(2,'0')).join('');
}
function textStyle(f){return `font-family:${fontFamily(f.font)};font-size:${Math.max(12,f.size||15)}px;color:${readableTextColor(f.color)}`;}
function toolPanel(){
 const toggle=`<button class="panel-toggle" data-action="toggle-panel" aria-expanded="true">閉じる</button>`;
 if(!state.panelOpen)return '';
 if(state.tool==='pen')return `<div class="deco-panel glass">${toggle}<div id="deco-options"><div class="deco-panel-title">ペン <span><button class="undo-link" data-action="undo-stroke">元に戻す</button> <button class="undo-link" data-action="redo-stroke">やり直す</button></span></div><div class="pen-options">${pens.map(p=>`<button class="pen-choice ${state.pen===p.id?'active':''}" data-action="pen:${p.id}" aria-pressed="${state.pen===p.id}"><span class="pen-sample ${p.id}" style="--ink:${state.ink}"></span>${p.name}</button>`).join('')}</div><label class="size-control">太さ <input type="range" min="${pens.find(p=>p.id===state.pen).min}" max="${pens.find(p=>p.id===state.pen).max}" step="0.1" value="${state.penSize}" data-setting="penSize" aria-label="ペンの太さ"><output>${state.penSize}</output></label><div class="ink-row">${inks.map(([name,color])=>`<button class="ink-choice ${state.ink===color?'active':''}" style="--ink:${color}" data-action="ink:${color}" aria-label="${name}" aria-pressed="${state.ink===color}">${state.ink===color?icons('check'):''}</button>`).join('')}</div></div></div>`;
 if(state.tool==='image'){const d=state.photoDraft;return `<div class="deco-panel glass photo-controls">${toggle}<div class="deco-panel-title">写真を追加 ${d?'<button class="secondary" data-action="photo-add">紙に貼る</button>':''}</div><p>写真はこのタブの中だけで使います。再読み込みすると消えます。</p><label class="photo-file">写真を選ぶ<input type="file" accept="image/jpeg,image/png,image/webp" data-photo-file></label>${d?`${photoArt({photo:d},true)}<div class="photo-actions"><button data-action="photo-rotate">写真を90°回転</button>${[['none','枠なし'],['white','白ふち'],['instant','インスタント風']].map(([id,label])=>`<button data-action="photo-frame:${id}" aria-pressed="${d.frame===id}">${label}</button>`).join('')}</div><label>切り抜きの拡大 <input type="range" min="1" max="3" step="0.1" value="${d.zoom}" data-photo-setting="zoom"></label><label>左右 <input type="range" min="0" max="100" value="${d.x}" data-photo-setting="x"></label><label>上下 <input type="range" min="0" max="100" value="${d.y}" data-photo-setting="y"></label>`:''}</div>`;}
 if(state.tool==='sticker'){const results=stamps[state.stampCategory].map(([label,style],i)=>({label,style,i})).filter(x=>x.label.toLowerCase().includes(state.stampSearch.toLowerCase()));return `<div class="deco-panel glass stamp-panel">${toggle}<div id="deco-options"><div class="deco-panel-title">スタンプ <span>タップして追加</span></div><input class="stamp-search" type="search" placeholder="スタンプを検索" value="${escapeHtml(state.stampSearch)}" aria-label="スタンプを検索"><div class="stamp-tabs">${stampCats.map(([k,v])=>`<button class="${state.stampCategory===k?'active':''}" data-action="stamp-category:${k}" aria-pressed="${state.stampCategory===k}">${v}</button>`).join('')}</div><div class="stamp-options">${results.map(({label,style,i})=>`<button class="stamp-option sample-option" data-action="add-stamp:${i}" aria-label="${escapeHtml(label)}を追加">${stampArt({variant:style,label,text:label},true)}</button>`).join('')||'<p class="subtle">このカテゴリに該当するスタンプはありません</p>'}</div></div></div>`;}
 if(state.tool==='eraser')return `<div class="deco-panel glass eraser-controls">${toggle}<div role="group" aria-label="消し方"><button data-action="eraser-mode:partial" aria-pressed="${state.eraserMode==='partial'}">部分を消す</button><button data-action="eraser-mode:stroke" aria-pressed="${state.eraserMode==='stroke'}">線ごと消す</button></div><label>太さ <input type="range" min="8" max="60" value="${state.eraserSize}" data-setting="eraserSize" aria-label="消しゴムの太さ"></label><button data-action="undo-stroke">元に戻す</button><button data-action="redo-stroke">やり直す</button></div>`;
 const f=state.fields[state.selected];
 if(state.tool==='select')return `<div class="deco-panel glass select-controls"><div>${toggle}</div><div class="layer-actions"><button data-action="undo-stroke">元に戻す</button><button data-action="redo-stroke">やり直す</button></div><p>文字やスタンプをつかんで移動</p><div class="layer-picker" role="group" aria-label="選択する要素"><button data-action="select-layer:ink" aria-pressed="${state.selected==='ink'}">手書き</button>${state.fields.map((field,i)=>`<button data-action="select-layer:${i}" aria-pressed="${state.selected===i}">${i+1}. ${escapeHtml(field.label||field.text||'文字')}</button>`).join('')}</div>${(f||state.selected==='ink')?`<div class="layer-actions"><button data-action="layer-move:1">前へ</button><button data-action="layer-move:-1">後ろへ</button>${f?'<button data-action="duplicate-piece">複製</button>':''}</div>`:''}${f?`<label>大きさ <input type="range" min="${f.kind==='stamp'?Math.ceil((f.baseW||f.w)*stampMinScale(f)*100)/100:10}" max="${f.kind==='stamp'?Math.max(90,Math.ceil((f.baseW||f.w)*2.5)):90}" step="0.01" value="${f.w}" data-setting="pieceWidth" aria-label="選択した要素の幅"></label>`:`<button data-action="add-text">${icons('plus')} 文字を追加</button>`}</div>`;
 if(state.tool==='text')return `<div class="deco-panel glass text-controls">${toggle}<div class="deco-panel-title">文字 <button data-action="add-text">${icons('plus')} 文字を追加</button></div>${f&&f.kind!=='stamp'?`<div class="font-options" role="group" aria-label="フォント">${fonts.map(([id,label])=>`<button data-action="font:${id}" class="${(f.font||'sans')===id?'active':''}" aria-pressed="${(f.font||'sans')===id}" style="font-family:${fontFamily(id)}">${label}</button>`).join('')}</div><label class="size-control">文字の大きさ <input type="range" min="15" max="40" value="${f.size||15}" data-setting="textSize" aria-label="文字の大きさ"><output>${f.size||15}</output></label><div class="ink-row text-inks">${inks.map(([name,color])=>`<button class="ink-choice ${(f.color||'#3a2f24')===color?'active':''}" style="--ink:${color}" data-action="text-color:${color}" aria-label="文字色 ${name}" aria-pressed="${(f.color||'#3a2f24')===color}">${(f.color||'#3a2f24')===color?icons('check'):''}</button>`).join('')}</div>`:'<p class="subtle">入力欄をタップすると、文字の見た目を変えられます</p>'}</div>`;
 return '';
}
// All placement calculations use viewport rectangles, then convert the result to
// the canvas percentages used by the editor and preview.
function intersectRect(a,b){return {left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)};}
function rectArea(r){return Math.max(0,r.right-r.left)*Math.max(0,r.bottom-r.top);}
function subtractRect(region,cover){
 const c=intersectRect(region,cover);if(!rectArea(c))return [region];
 return [
  {left:region.left,top:region.top,right:region.right,bottom:c.top},
  {left:region.left,top:c.bottom,right:region.right,bottom:region.bottom},
  {left:region.left,top:c.top,right:c.left,bottom:c.bottom},
  {left:c.right,top:c.top,right:region.right,bottom:c.bottom}
 ].filter(r=>rectArea(r)>0);
}
// Pure geometry: viewport coordinates, typed obstacles, measured size variants.
function tooCloseToSameAngle(x,y,size,obstacles){return obstacles.some(o=>o.kind==='stamp'&&Math.abs(o.angle-size.angle)<.01&&Math.min(Math.hypot(o.actual.left-x,o.actual.top-y),Math.hypot(o.anchor.x-(x-size.offsetX),o.anchor.y-(y-size.offsetY)))<12)}
function findStampPosition({regions,viewport,obstacles,sizes,target,last}){
 let fallback=null;
 for(const size of sizes){
  let best=null,bestSeparated=null;
  for(const region of regions){
   const left=Math.max(region.left,viewport.left-size.control.left),top=Math.max(region.top,viewport.top-size.control.top);
   const right=Math.min(region.right-size.width,viewport.right-size.control.right),bottom=Math.min(region.bottom-size.height,viewport.bottom-size.control.bottom);
   if(right<left||bottom<top)continue;
   const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
   const xs=[left,right,clamp(target.x-size.width/2,left,right)],ys=[top,bottom,clamp(target.y-size.height/2,top,bottom)];
   for(const o of obstacles){xs.push(clamp(o.rect.left-size.width,left,right),clamp(o.rect.right,left,right));ys.push(clamp(o.rect.top-size.height,top,bottom),clamp(o.rect.bottom,top,bottom));if(o.kind==='stamp'){xs.push(clamp(o.actual.left-8,left,right),clamp(o.actual.left+8,left,right));ys.push(clamp(o.actual.top-8,top,bottom),clamp(o.actual.top+8,top,bottom));}}
   if(last){xs.push(clamp(last.left+8,left,right),clamp(last.left-8,left,right));ys.push(clamp(last.top+8,top,bottom),clamp(last.top-8,top,bottom));}
   for(let i=1;i<=obstacles.length+1;i++){xs.push(clamp(left+i*4,left,right));ys.push(clamp(top+i*4,top,bottom));if(last){xs.push(clamp(last.left+i*2,left,right),clamp(last.left-i*2,left,right));ys.push(clamp(last.top+i*2,top,bottom),clamp(last.top-i*2,top,bottom));}}
   for(const x of xs)for(const y of ys){
    const duplicate=obstacles.some(o=>o.kind==='stamp' && ((Math.abs(o.actual.left-x)<=1&&Math.abs(o.actual.top-y)<=1)||(Math.abs(o.anchor.x-(x-size.offsetX))<=1&&Math.abs(o.anchor.y-(y-size.offsetY))<=1)));
    if(duplicate||tooCloseToSameAngle(x,y,size,obstacles))continue;
    const rect={left:x,top:y,right:x+size.width,bottom:y+size.height};let textOverlap=0,otherOverlap=0;
    for(const o of obstacles){const area=rectArea(intersectRect(rect,o.rect));if(o.kind==='text')textOverlap+=area;else otherOverlap+=area;}
    const distance=(x+size.width/2-target.x)**2+(y+size.height/2-target.y)**2;
    const separation=Math.min(Infinity,...obstacles.filter(o=>o.kind==='stamp').flatMap(o=>[Math.hypot(o.actual.left-x,o.actual.top-y),Math.hypot(o.anchor.x-(x-size.offsetX),o.anchor.y-(y-size.offsetY))]));
    const c={x,y,size,textOverlap,otherOverlap,duplicate,distance,separation};
    const better=(a,b)=>!b||a.textOverlap<b.textOverlap-.01||(Math.abs(a.textOverlap-b.textOverlap)<.01&&(a.otherOverlap<b.otherOverlap-.01||(Math.abs(a.otherOverlap-b.otherOverlap)<.01&&a.distance<b.distance)));
    if(better(c,best))best=c;
    if(c.separation>=8&&better(c,bestSeparated))bestSeparated=c;
   }
  }
  // If all edge candidates collide with an existing origin, scan the allowed
  // area from the last stamp in small steps, including clamped edges.
  if(!best&&last){
   for(const region of regions){
    const left=Math.max(region.left,viewport.left-size.control.left),top=Math.max(region.top,viewport.top-size.control.top);
    const right=Math.min(region.right-size.width,viewport.right-size.control.right),bottom=Math.min(region.bottom-size.height,viewport.bottom-size.control.bottom);
    if(right<left||bottom<top)continue;
    const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
    for(let d=2;d<=Math.max(right-left,bottom-top)+4&&!best;d+=2)for(let dx=-d;dx<=d&&!best;dx+=2)for(let dy=-d;dy<=d;dy+=2){
     if(Math.abs(dx)!==d&&Math.abs(dy)!==d)continue;
     const x=clamp(last.left+dx,left,right),y=clamp(last.top+dy,top,bottom);
     if(tooCloseToSameAngle(x,y,size,obstacles))continue;
     const rect={left:x,top:y,right:x+size.width,bottom:y+size.height};let textOverlap=0,otherOverlap=0;
     for(const o of obstacles){const area=rectArea(intersectRect(rect,o.rect));if(o.kind==='text')textOverlap+=area;else otherOverlap+=area;}
     best={x,y,size,textOverlap,otherOverlap,duplicate:false,distance:dx*dx+dy*dy};break;
    }
    if(best)break;
   }
  }
  if(best&&best.textOverlap<.01&&best.otherOverlap<.01&&!best.duplicate)return {...best,overlapped:false};
  // Preserve the minimum text overlap; prefer an eight-pixel offset only
  // among candidates with the same minimum overlap.
  if(best&&bestSeparated&&bestSeparated.textOverlap<=best.textOverlap+.01)best=bestSeparated;
  if(best&&(!fallback||best.textOverlap<fallback.textOverlap-.01||(Math.abs(best.textOverlap-fallback.textOverlap)<.01&&best.otherOverlap<fallback.otherOverlap-.01)))fallback=best;
 }
 return fallback?{...fallback,overlapped:true}:null;
}
// Pure search over the paper and the real scroll interval. Coordinates remain
// in the current viewport frame; delta is the scroll change to reveal a result.
function findStampPositionAcrossScroll({paper,viewport,obstacles,sizes,target,last,minDelta,maxDelta,reference}){
 let bestFree=null,bestFallback=null;
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 for(const size of sizes){
  const left=Math.max(paper.left,viewport.left-size.control.left),right=Math.min(paper.right-size.width,viewport.right-size.control.right),top=paper.top,bottom=paper.bottom-size.height;
  if(right<left||bottom<top)continue;
  const xs=[left,right,clamp(target.x-size.width/2,left,right)],ys=[top,bottom,clamp(target.y-size.height/2,top,bottom)];
  for(const o of obstacles){for(const box of [o.rect,o.visual||o.rect]){xs.push(clamp(box.left-size.width,left,right),clamp(box.left,left,right),clamp(box.right-size.width,left,right),clamp(box.right,left,right));ys.push(clamp(box.top-size.height,top,bottom),clamp(box.top,top,bottom),clamp(box.bottom-size.height,top,bottom),clamp(box.bottom,top,bottom));}if(o.kind==='stamp'){for(const d of [-12,-8,-2,2,8,12]){xs.push(clamp(o.actual.left+d,left,right));ys.push(clamp(o.actual.top+d,top,bottom));xs.push(clamp(o.anchor.x+size.offsetX+d,left,right));ys.push(clamp(o.anchor.y+size.offsetY+d,top,bottom));}}}
  if(last)for(const d of [-12,-8,-2,2,8,12]){xs.push(clamp(last.left+d,left,right));ys.push(clamp(last.top+d,top,bottom));}
  for(const d of [minDelta,clamp(0,minDelta,maxDelta),maxDelta]){ys.push(clamp(viewport.top-size.control.top+d,top,bottom),clamp(viewport.bottom-size.control.bottom+d,top,bottom));}
  for(const x of xs)for(const y of ys){
   if(tooCloseToSameAngle(x,y,size,obstacles))continue;
   const lower=Math.max(minDelta,y+size.control.bottom-viewport.bottom+1),upper=Math.min(maxDelta,y+size.control.top-viewport.top-1);if(lower>upper)continue;
   const delta=clamp(0,lower,upper),rect={left:x,top:y,right:x+size.width,bottom:y+size.height};let textOverlap=0,otherOverlap=0,actualText=0,actualOther=0;
   for(const o of obstacles){const area=rectArea(intersectRect(rect,o.rect)),actual=rectArea(intersectRect(rect,o.visual||o.rect));if(o.kind==='text'){textOverlap+=area;actualText+=actual}else{otherOverlap+=area;actualOther+=actual}}
   const distance=(x+size.width/2-target.x)**2+(y-delta+size.height/2-target.y)**2,separated=!reference||Math.min(Math.hypot(x-reference.actual.left,y-reference.actual.top),Math.hypot(x-size.offsetX-reference.anchor.x,y-size.offsetY-reference.anchor.y))>=12,c={x,y,size,delta,textOverlap,otherOverlap,actualText,actualOther,distance,separated};
   if(textOverlap<.01&&otherOverlap<.01&&(!bestFree||Math.abs(delta)<Math.abs(bestFree.delta)-.01||(Math.abs(Math.abs(delta)-Math.abs(bestFree.delta))<.01&&(size.scale>bestFree.size.scale||(size.scale===bestFree.size.scale&&distance<bestFree.distance)))))bestFree=c;
   if(!bestFallback||actualText<bestFallback.actualText-.01||(Math.abs(actualText-bestFallback.actualText)<.01&&((reference&&separated&&!bestFallback.separated)||(separated===bestFallback.separated&&(actualOther<bestFallback.actualOther-.01||(Math.abs(actualOther-bestFallback.actualOther)<.01&&(Math.abs(delta)<Math.abs(bestFallback.delta)-.01||(Math.abs(Math.abs(delta)-Math.abs(bestFallback.delta))<.01&&distance<bestFallback.distance))))))))bestFallback=c;
  }
 }
 return bestFree?{...bestFree,kind:'scrolled'}:bestFallback?{...bestFallback,kind:'overlap'}:null;
}
// Use the same visible area, remaining paper and minimum-overlap search for copied text.
function textCopyPlacement(f,node){
 const canvas=app.querySelector('.canvas-wrap'),scroller=app.querySelector('.editor-scroll'),paper=canvas.getBoundingClientRect(),view=intersectRect(scroller.getBoundingClientRect(),{left:0,top:0,right:document.documentElement.clientWidth,bottom:document.documentElement.clientHeight}),region=intersectRect(paper,view);
 const obstacles=[...canvas.querySelectorAll('.placed-field')].map(n=>{const art=n.querySelector('.stamp-art'),r=(art||n).getBoundingClientRect();return {kind:art?'stamp':'text',angle:art?stampAngle(state.fields[Number(n.dataset.index)]):null,actual:{left:r.left,top:r.top},anchor:{x:paper.left+parseFloat(n.style.left)*paper.width/100,y:paper.top+parseFloat(n.style.top)*paper.height/100},rect:{left:r.left-.5,top:r.top-.5,right:r.right+.5,bottom:r.bottom+.5},visual:{left:r.left,top:r.top,right:r.right,bottom:r.bottom}}});
 const probe=node.cloneNode(true);probe.querySelectorAll('button').forEach(b=>b.remove());probe.classList.remove('selected-piece','moving');probe.style.left='0';probe.style.top='0';probe.style.visibility='hidden';probe.style.pointerEvents='none';canvas.append(probe);const r=probe.getBoundingClientRect(),size={angle:NaN,scale:1,width:r.width,height:r.height,offsetX:r.left-paper.left,offsetY:r.top-paper.top,control:{left:-44,top:-44,right:r.width+44,bottom:r.height+44}};probe.remove();
 const target={x:(region.left+region.right)/2,y:(region.top+region.bottom)/2},current=rectArea(region)?findStampPosition({regions:[region],viewport:view,obstacles,sizes:[size],target,last:null}):null,result=current&&current.textOverlap<.01&&current.otherOverlap<.01?{...current,delta:0,kind:'current'}:findStampPositionAcrossScroll({paper,viewport:view,obstacles,sizes:[size],target,last:null,minDelta:-scroller.scrollTop,maxDelta:scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop});if(!result)return null;return {x:(result.x-paper.left-size.offsetX)/paper.width*100,y:(result.y-paper.top-size.offsetY)/paper.height*100,scrollDelta:result.delta,kind:result.kind};
}
function stampPlacement(text,variant,initialWidth,photo=null,original=null){
 const canvas=app.querySelector('.canvas-wrap'),scroller=app.querySelector('.editor-scroll');
 const paper=canvas.getBoundingClientRect(),view=intersectRect(scroller.getBoundingClientRect(),{left:0,top:0,right:document.documentElement.clientWidth,bottom:document.documentElement.clientHeight});
 const regions=[intersectRect(paper,view)].filter(r=>rectArea(r)>0);if(!rectArea(view)||!paper.width||!paper.height)return {error:'not-visible'};
 const pieces=[...app.querySelectorAll('.placed-field')];pieces.forEach(n=>n.classList.add('moving'));
 const stampRect=n=>{const art=n.querySelector('.stamp-art');if(!art)return n.getBoundingClientRect();const animation=art.style.animation,transition=art.style.transition;art.style.animation='none';art.style.transition='none';const r=art.getBoundingClientRect();art.style.animation=animation;art.style.transition=transition;return r;};
 const obstacles=pieces.map(n=>{const r=n.classList.contains('stamp-field')?stampRect(n):n.getBoundingClientRect();return {kind:n.classList.contains('text-field')?'text':'stamp',angle:n.classList.contains('stamp-field')?stampAngle(state.fields[Number(n.dataset.index)]):null,actual:{left:r.left,top:r.top},visual:{left:r.left,top:r.top,right:r.right,bottom:r.bottom},anchor:{x:paper.left+parseFloat(n.style.left)*paper.width/100,y:paper.top+parseFloat(n.style.top)*paper.height/100},rect:{left:r.left-.5,top:r.top-.5,right:r.right+.5,bottom:r.bottom+.5}}});pieces.forEach(n=>n.classList.remove('moving'));
 const lastNode=pieces.filter(n=>n.classList.contains('stamp-field')).at(-1),last=lastNode?stampRect(lastNode):null;
 const probe=document.createElement('div');probe.className=`placed-field stamp-field moving selected-piece ${variant}`;
 probe.innerHTML=`<button class="move-handle"></button><button class="delete-piece"></button>${photo?photoArt({photo,angle:0}):`<div class="stamp-art ${variant}"><span></span></div>`}`;const textNode=probe.querySelector('span');if(textNode)textNode.textContent=text;probe.querySelector('.stamp-art').style.transition='none';probe.querySelector('.stamp-art').style.animation='none';probe.querySelector('.stamp-art').style.setProperty('--stamp-angle',stampAngle({variant,label:text,text})+'deg');
 probe.style.cssText='left:0;top:0;visibility:hidden;pointer-events:none';canvas.append(probe);
 const nominal=parseFloat(getComputedStyle(probe.querySelector('span')||probe.querySelector('.stamp-art')).fontSize)||12,minimum=original?Math.min(1,stampMinScale(original)/(original.scale||1)):variant.startsWith('tape-')||['heart','sparkle','smile','flower','star','outline','chara','polaroid','photo'].includes(variant)?.6:Math.min(1,Math.max(.6,12/nominal));
 const measureSizes=angle=>{probe.querySelector('.stamp-art').style.setProperty('--stamp-angle',angle+'deg');return [...new Set([1,.9,.8,.7,.6,minimum].filter(scale=>scale>=minimum))].sort((a,b)=>b-a).map(scale=>{
  probe.style.width=initialWidth*scale+'%';probe.style.setProperty('--stamp-scale',scale*(original?.scale||1));
  const r=probe.querySelector('.stamp-art').getBoundingClientRect(),controls=[...probe.querySelectorAll('button')].map(n=>n.getBoundingClientRect());
  return {angle,scale,width:r.width,height:r.height,offsetX:r.left-paper.left,offsetY:r.top-paper.top,control:{left:Math.min(0,...controls.map(c=>c.left-r.left)),top:Math.min(0,...controls.map(c=>c.top-r.top)),right:Math.max(r.width,...controls.map(c=>c.right-r.left)),bottom:Math.max(r.height,...controls.map(c=>c.bottom-r.top))}};
 });};
 const preferred=original?stampAngle(original):stampAngle({variant,label:text,text}),sizes=measureSizes(preferred);
 const center=regions[0]||view,target={x:(center.left+center.right)/2,y:(center.top+center.bottom)/2};
 const current=regions.length?findStampPosition({regions,viewport:view,obstacles,sizes,target,last}):null;
 let result=current&&current.textOverlap<.01&&current.otherOverlap<.01?{...current,delta:0,kind:'current'}:findStampPositionAcrossScroll({paper,viewport:view,obstacles,sizes,target,last,minDelta:-scroller.scrollTop,maxDelta:scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop});if(!result){probe.remove();return {error:'no-room'}}
 const cover=(candidate,o)=>rectArea(intersectRect({left:candidate.x,top:candidate.y,right:candidate.x+candidate.size.width,bottom:candidate.y+candidate.size.height},o.visual))/rectArea(o.visual),actual=c=>obstacles.filter(o=>o.kind==='text').reduce((n,o)=>n+rectArea(intersectRect({left:c.x,top:c.y,right:c.x+c.size.width,bottom:c.y+c.size.height},o.visual)),0);let angle;const attempted=new Set();
 for(let attempt=0;!original&&attempt<4;attempt++){
  const stamps=obstacles.filter(o=>o.kind==='stamp');if(!stamps.some(o=>cover(result,o)>=.5))break;const ref=stamps.at(-1);if(!ref)break;const currentAngle=angle===undefined?stampAngle({variant,label:text,text}):angle,gap=Math.abs(currentAngle-ref.angle),separation=Math.min(Math.hypot(result.x-ref.actual.left,result.y-ref.actual.top),Math.hypot(result.x-result.size.offsetX-ref.anchor.x,result.y-result.size.offsetY-ref.anchor.y));if(attempt&&gap>=8&&gap<=10&&separation>=12)break;
  const desired=Math.max(-6,Math.min(6,ref.angle>0?ref.angle-8:ref.angle+8)),key=obstacles.indexOf(ref)+':'+desired;if(attempted.has(key))break;attempted.add(key);const alt=findStampPositionAcrossScroll({paper,viewport:view,obstacles,sizes:measureSizes(desired),target,last,minDelta:-scroller.scrollTop,maxDelta:scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop,reference:ref});if(!alt||actual(alt)>actual(result)+.01)break;result=alt;angle=desired;
 }
 probe.remove();const covered=obstacles.some(o=>o.kind==='stamp'&&cover(result,o)>=.5);if(covered)result.kind='overlap';
 return {x:(result.x-paper.left-result.size.offsetX)/paper.width*100,y:(result.y-paper.top-result.size.offsetY)/paper.height*100,w:initialWidth*result.size.scale,baseW:original?(original.baseW||original.w):initialWidth,scale:result.size.scale*(original?.scale||1),...((original||angle!==undefined)?{angle:original?preferred:angle}:{}),scrollDelta:result.delta,kind:result.kind};
}
function tapeUnderlayFor(field){return field?.layerId?[...app.querySelectorAll('.tape-underlay')].find(node=>node.dataset.tapeFor===field.layerId):null;}
function animateStamp(className){const item=app.querySelector('.stamp-field.selected-piece');if(!item)return;const field=state.fields[Number(item.dataset.index)],underlay=tapeUnderlayFor(field);for(const node of [item,underlay])if(node){node.classList.add(className);node.querySelector('.stamp-art')?.addEventListener('animationend',()=>node.classList.remove(className),{once:true});}}
function stampErrorToast(message){toast(message);const n=app.querySelector('.feedback');n.classList.add('stamp-error');app.classList.add('has-stamp-error');setTimeout(()=>{if(!app.querySelector('.feedback.stamp-error'))app.classList.remove('has-stamp-error')},2450);}
function stampToast(message){
 toast(message);const n=app.querySelector('.feedback'),piece=app.querySelector('.selected-piece'),view=app.querySelector('.editor-scroll').getBoundingClientRect(),root=app.getBoundingClientRect();
 n.style.cssText='animation:none;white-space:normal;width:max-content;max-width:calc(100% - 20px);text-align:center;bottom:auto';
 const height=n.getBoundingClientRect().height,blocked=[piece,piece.querySelector('.stamp-art'),...piece.querySelectorAll('button')].filter(Boolean).map(x=>x.getBoundingClientRect());
 for(let y=view.top+4;y+height<=view.bottom-4;y+=4){const rect={left:root.left+(root.width-n.offsetWidth)/2,right:root.left+(root.width+n.offsetWidth)/2,top:y,bottom:y+height};if(!blocked.some(b=>rectArea(intersectRect(rect,b))>0)){n.style.top=(y-root.top)+'px';return;}}
 n.style.top=(view.top-root.top)+'px';
}
function canvasHeight(page=state){return ({prompt:380,blank:380,schedule:640,top3:650,wishlist:650,news:850,profile:900,trip:700,playlist:720})[page.template]||380;}
function paperClass(page=state){return page.paper==='grid'?'grid-paper':page.paper==='dot'?'dot-paper':page.paper==='lined'?'lined-paper':page.paper==='kraft'?'kraft-paper':'';}
function stampAngle(f){if(Number.isFinite(f.angle))return f.angle;let hash=0;for(const c of (f.variant||'')+'|'+(f.label||f.text||''))hash=(hash*31+c.codePointAt(0))>>>0;return (hash%13)-6;}
function stampMinScale(f){if(f.variant?.startsWith('tape-')||['heart','sparkle','smile','flower','star','outline','chara','polaroid','photo'].includes(f.variant))return .6;const canvas=app.querySelector('.canvas-wrap');if(!canvas)return 1;const probe=document.createElement('div');probe.className=`stamp-field ${f.variant}`;probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none';probe.innerHTML=stampArt(f);canvas.append(probe);const font=parseFloat(getComputedStyle(probe.querySelector('span')).fontSize)||12;probe.remove();return Math.min(1,Math.max(.6,12/font));}
// Bounds are relative to the stored, unrotated anchor; artwork and controls
// are measured separately because the controls must remain 44 CSS pixels.
function stampBounds(f,node,width){
 const canvas=app.querySelector('.canvas-wrap'),scroller=app.querySelector('.editor-scroll');if(!canvas||!node||!scroller)return null;
 const paper=canvas.getBoundingClientRect(),view=intersectRect(scroller.getBoundingClientRect(),{left:0,top:0,right:document.documentElement.clientWidth,bottom:document.documentElement.clientHeight}),panel=app.querySelector('.select-controls');if(panel)view.bottom=Math.min(view.bottom,panel.getBoundingClientRect().top);
 const probe=node.cloneNode(true);probe.classList.remove('stamp-arriving','stamp-settling','stamp-dragging');probe.classList.add('moving','selected-piece');probe.style.cssText=`left:0;top:0;width:${width}%;visibility:hidden;pointer-events:none;--stamp-scale:${width/(f.baseW||f.w)};`;canvas.append(probe);const art=probe.querySelector('.stamp-art');art.style.animation='none';art.style.transition='none';const r=art.getBoundingClientRect(),controls=[...probe.querySelectorAll('button')].map(x=>x.getBoundingClientRect());probe.remove();
 const minDelta=-scroller.scrollTop,maxDelta=scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop,minTop=Math.min(r.top,...controls.map(c=>c.top)),maxBottom=Math.max(r.bottom,...controls.map(c=>c.bottom));
 const x0=Math.max(paper.left-r.left,...controls.map(c=>view.left-c.left)),x1=Math.min(paper.right-r.right,...controls.map(c=>view.right-c.right));const y0=Math.max(paper.top-r.top,view.top-minTop+minDelta+1),y1=Math.min(paper.bottom-r.bottom,view.bottom-maxBottom+maxDelta-1);return {x0,x1,y0,y1,paper,view,minTop,maxBottom,minDelta,maxDelta,valid:x0<=x1&&y0<=y1&&maxBottom-minTop+2<=view.bottom-view.top};
}
function stampRange(f,node){const base=f.baseW||f.w,min=Math.ceil(base*stampMinScale(f)*100)/100;let lo=min,hi=base*2.5;if(!stampBounds(f,node,lo)?.valid)return {min,max:min,available:false};for(let i=0;i<18;i++){const mid=(lo+hi)/2;if(stampBounds(f,node,mid)?.valid)lo=mid;else hi=mid}return {min,max:Math.max(min,Math.floor(lo*100)/100),available:true};}
function applyStampSize(f,node,width){const range=stampRange(f,node);if(!range.available)return false;const value=Math.max(range.min,Math.min(range.max,width)),bounds=stampBounds(f,node,value),p=bounds.paper;f.baseW=f.baseW||f.w;f.w=value;f.scale=value/f.baseW;f.x=Math.max(bounds.x0,Math.min(bounds.x1,f.x*p.width/100))/p.width*100;const y=Math.max(bounds.y0,Math.min(bounds.y1,f.y*p.height/100));f.y=y/p.height*100;const scroller=app.querySelector('.editor-scroll'),lower=Math.max(bounds.minDelta,bounds.maxBottom+y-bounds.view.bottom+1),upper=Math.min(bounds.maxDelta,bounds.minTop+y-bounds.view.top-1),delta=Math.max(lower,Math.min(upper,0));scroller.scrollTop+=delta;node.style.left=f.x+'%';node.style.top=f.y+'%';node.style.width=f.w+'%';node.style.setProperty('--stamp-scale',f.scale);const underlay=tapeUnderlayFor(f);if(underlay){underlay.style.left=f.x+'%';underlay.style.top=f.y+'%';underlay.style.width=f.w+'%';underlay.style.setProperty('--stamp-scale',f.scale)}return range;}
function photoArt(f,preview=false){const d=f.photo;return `<div class="${preview?'photo-preview ':''}stamp-art photo photo-${escapeHtml(d.frame)}" style="--stamp-angle:${preview?0:stampAngle(f)}deg"><div class="photo-crop"><img alt="選んだ写真" src="${escapeHtml(photoURL(d))}" style="object-position:${d.x}% ${d.y}%;transform:${cropTransform(d)}"></div></div>`;}
function stampArt(f,listing=false){if(f.photo)return photoArt(f);const tape=!listing&&f.variant?.startsWith('tape-'),text=!listing&&(tape||f.variant==='polaroid')?'':f.text||'',art=`<div class="stamp-art ${escapeHtml(f.variant||'')}" style="--stamp-angle:${stampAngle(f)}deg"><span>${escapeHtml(text)}</span></div>`;return tape?`<div class="tape-clip">${art}</div>`:art;}
function tapeUnderlay(f,page=state){if(!f.variant?.startsWith('tape-'))return '';const z=layerZ(f,page);return `<div class="tape-underlay" data-tape-for="${escapeHtml(f.layerId)}" aria-hidden="true" style="left:${f.x}%;top:${f.y}%;width:${f.w}%;z-index:${z};--stamp-scale:${f.scale||1}">${stampArt(f)}</div>`;}
// Layer entries are serializable IDs; legacy fields acquire IDs on first use.
function ensureLayers(page=state){
 page.nextLayerId=page.nextLayerId||1;
 const used=new Set(page.fields.map(f=>f.layerId).filter(Boolean));
 for(const f of page.fields)if(!f.layerId){let id;do{id=`field-${page.nextLayerId++}`}while(used.has(id));f.layerId=id;used.add(id)}
 const ids=new Set(page.fields.map(f=>f.layerId));
 page.layers=(page.layers||[]).filter(layer=>layer.type==='ink'||(layer.type==='field'&&ids.has(layer.id)));
 for(const f of page.fields)if(!page.layers.some(layer=>layer.type==='field'&&layer.id===f.layerId))page.layers.push({type:'field',id:f.layerId});
 if(!page.layers.some(layer=>layer.type==='ink'))page.layers.push({type:'ink'});
}
function layerZ(field,page=state){ensureLayers(page);return 2+page.layers.findIndex(layer=>field?layer.type==='field'&&layer.id===field.layerId:layer.type==='ink');}
const weatherOptions=[['sun','晴れ','☀'],['cloud','くもり','☁'],['rain','雨','☂'],['snow','雪','❄']];
function defaultPaperMeta(){const now=new Date();return {year:now.getFullYear(),month:now.getMonth()+1,day:now.getDate(),weather:null};}
function weekday(meta){if(!meta||!meta.year||!meta.month||!meta.day)return '―';const d=new Date(meta.year,Number(meta.month)-1,Number(meta.day));return d.getFullYear()===Number(meta.year)&&d.getMonth()===Number(meta.month)-1&&d.getDate()===Number(meta.day)?'日月火水木金土'[d.getDay()]:'―';}
function paperHeader(page=state,editable=false){
 const meta=page.paperMeta||{},recipient=page===state?nextPerson():page.recipient;if(!editable&&!page.paperMeta)return `<div class="paper-meta"><div class="paper-meta-date"><span>日付</span><span class="paper-recipient">To ${recipient?`<b>${escapeHtml(recipient)}</b>`:''}</span></div><div class="paper-weather">天気</div></div>`;
 const date=editable?`<label class="date-part"><input type="number" min="1" max="12" inputmode="numeric" aria-label="月" data-paper-date="month" value="${escapeHtml(meta.month||'')}"></label><span>月</span><label class="date-part"><input type="number" min="1" max="31" inputmode="numeric" aria-label="日" data-paper-date="day" value="${escapeHtml(meta.day||'')}"></label><span>日</span>`:`<span class="date-part date-read">${escapeHtml(meta.month||'')}</span><span>月</span><span class="date-part date-read">${escapeHtml(meta.day||'')}</span><span>日</span>`;
 const weather=(!editable&&!meta.weather?[]:weatherOptions).map(([id,label,symbol])=>editable?`<button type="button" class="weather-choice ${meta.weather===id?'chosen':''}" data-action="weather:${id}" aria-label="天気：${label}" aria-pressed="${meta.weather===id}"><span aria-hidden="true">${symbol}</span></button>`:`<span class="weather-choice ${meta.weather===id?'chosen':''}" aria-label="${label}${meta.weather===id?'（選択）':''}"><span aria-hidden="true">${symbol}</span></span>`).join('');
 return `<div class="paper-meta"><div class="paper-meta-date"><span class="date-label">日付</span>${date}${editable||weekday(meta)!=='―'?`<span class="paper-weekday">（${weekday(meta)}）</span>`:''}<span class="paper-recipient">To ${recipient?`<b>${escapeHtml(recipient)}</b>`:''}</span></div><div class="paper-weather"><span>天気</span><div class="weather-choices" ${editable?'role="group" aria-label="天気"':''}>${weather}</div></div></div>`;
}
function savedPage(){return structuredClone({template:state.template,paper:state.paper,fields:state.fields,strokes:state.strokes,layers:state.layers,nextLayerId:state.nextLayerId,canvasWidth:state.canvasWidth,canvasHeight:state.canvasHeight,paperMeta:state.paperMeta,recipient:nextPerson()});}
function friendPage(source){const happy=source==='happy';return {template:null,paper:'plain',title:'ある日のきろく',fields:[...(happy?[{label:'小さなうれしいこと',text:'お気に入りの曲を見つけました。',x:3,y:5,w:90}]:[{label:'今日あったこと',text:'気になっていたカフェに行ってきました。',x:3,y:5,w:90},{label:'みんなへの質問',text:'最近のお気に入りを教えてね。',x:3,y:40,w:90}]),{kind:'stamp',label:'heart',text:'♥',variant:'heart',x:68,y:72,w:18}],strokes:[{color:'#2f82a8',width:.01,alpha:1,dash:[],points:[[.08,.77],[.19,.8],[.32,.76]]}],layers:[],nextLayerId:1,paperMeta:{year:2026,month:12,day:15,weather:'sun'},recipient:'あなた'};}
function editor() {
 const fields=state.fields.map((f,i)=>{const selected=state.tool==='select'&&state.selected===i;const handle=`<button type="button" class="move-handle" aria-label="${escapeHtml(f.label||f.text)}を移動" title="矢印キーで移動">${icons('grip')}</button>`;const knobs=selected?`<button type="button" class="resize-handle" aria-label="拡大・縮小">↘</button><button type="button" class="rotate-handle" aria-label="回転">⟳</button>${f.variant?.startsWith('tape-')?'<button type="button" class="length-handle" aria-label="テープの長さを変える">↔</button>':''}`:'';const del=selected?`<button class="delete-piece" data-action="delete-piece:${i}" aria-label="${escapeHtml(f.label||f.text)}を削除">${icons('close')}</button>`:'';if(f.kind==='stamp')return `${tapeUnderlay(f)}<div class="placed-field stamp-field ${f.variant} ${state.tool==='select'?'moving':''} ${selected?'selected-piece':''}" data-index="${i}" style="left:${f.x}%;top:${f.y}%;width:${f.w}%;z-index:${layerZ(f)};--stamp-scale:${f.scale||1}">${handle}${del}${knobs}${stampArt(f)}</div>`;return `<div class="placed-field text-field ${state.tool==='select'?'moving':''} ${selected?'selected-piece':''}" data-free="${f.free?1:0}" data-index="${i}" style="left:${f.x}%;top:${f.y}%;width:${f.w}%;z-index:${layerZ(f)};--piece-angle:${f.angle||0}deg">${handle}${del}${knobs}${f.free?'':`<label for="placed-${i}">${escapeHtml(f.label)}</label>`}<textarea aria-label="${escapeHtml(f.label||'文字')}" id="placed-${i}" data-field="${i}" rows="2" placeholder="ここに入力" style="${textStyle(f)}" ${state.tool==='select'?'readonly':''}>${escapeHtml(f.text)}</textarea></div>`;}).join('');
 return `${header('編集','templates','<button class="editor-next" data-action="go:preview">プレビューへ進む</button>')}<div class="editor-tools">${toolbar()}${toolPanel()}</div><main class="scroll editor-scroll editor-workspace"><article class="page-sheet ${paperClass()} ${state.tool==='pen'||state.tool==='eraser'?'pen-active':''} ${state.textPending?'placing-text':''}"><div class="sheet-date">サンプルのページ</div>${paperHeader(state,true)}<h1 class="sheet-title">${templates[state.template]?.name||'ページ'}</h1><div class="canvas-wrap" style="height:${canvasHeight()}px">${fields}</div><canvas class="marker-layer" style="z-index:${layerZ(null)}" aria-hidden="true"></canvas><canvas class="ink-visual" style="z-index:${layerZ(null)}" aria-hidden="true"></canvas><canvas class="draw" aria-label="手書き領域"></canvas></article><p class="tip">「選択」で文字やスタンプを指で動かせます。写真はこのタブだけで使えます。</p></main>`;
}
function paintDrawing(ctx,width,height,markerCtx=null,page=state){InkRenderer.render(ctx,width,height,page.strokes||[],markerCtx);}
function drawingImages(page=state){const width=page.canvasWidth||300,height=page.canvasHeight||canvasHeight(page);const create=()=>{const c=document.createElement('canvas');c.width=Math.max(1,Math.round(width*2));c.height=Math.max(1,Math.round(height*2));const ctx=c.getContext('2d');ctx.scale(2,2);return {c,ctx}};const ink=create(),marker=create();paintDrawing(ink.ctx,width,height,marker.ctx,page);return {ink:ink.c.toDataURL(),marker:marker.c.toDataURL()};}
function pageContent(page=state){const images=drawingImages(page),fields=page.fields.map(f=>f.kind==='stamp'?`${tapeUnderlay(f,page)}<div class="placed-preview stamp-field ${f.variant}" style="left:${f.x}%;top:${f.y}%;width:${f.w}%;z-index:${layerZ(f,page)};--stamp-scale:${f.scale||1}">${stampArt(f)}</div>`:`<div class="placed-preview text-field" data-free="${f.free?1:0}" style="left:${f.x}%;top:${f.y}%;width:${f.w}%;z-index:${layerZ(f,page)};--piece-angle:${f.angle||0}deg">${f.free?'':`<div class="placed-label">${escapeHtml(f.label)}</div>`}<p tabindex="0" aria-label="${escapeHtml(f.label)}" style="${textStyle(f)}">${escapeHtml(f.text||'')}</p></div>`).join('');return `<div class="drawing-preview" style="height:${canvasHeight(page)}px">${fields}</div><img class="marker-image" style="z-index:${layerZ(null,page)}" src="${images.marker}" alt=""><img class="drawing-image" style="z-index:${layerZ(null,page)}" src="${images.ink}" alt="手書きのプレビュー">`;}
function preview() {const next=escapeHtml(nextPerson());return `${header('プレビュー','editor')}<main class="scroll editor-scroll"><article class="page-sheet read-sheet ${paperClass()}"><div class="sheet-date">サンプルのページ</div>${paperHeader(state,false)}<h2 class="sheet-title">${templates[state.template]?.name||'ページ'}</h2>${pageContent()}</article><div class="warning">渡した後は、このページを編集できません。<br>次は <b>${next}</b> の番です。</div></main><div class="bottom-action glass"><button class="primary full" data-action="confirm-send">${next}に渡す</button></div><dialog class="confirm-dialog" aria-labelledby="confirm-title" aria-describedby="confirm-description"><h2 id="confirm-title">${next}に渡しますか？</h2><p id="confirm-description">渡した後は、このページを編集できません。<br>サンプルのため、実際の送信は行われません。</p><button class="primary full" data-action="send">渡す</button><button class="secondary full" data-action="cancel-send" autofocus>あと少し直す</button></dialog>`;}
function sent(){const current=escapeHtml(currentPerson());return `${header('渡しました','notebook')}<main class="scroll"><div class="content success"><div class="success-mark">${icons('check')}</div><h1>ページを渡しました</h1><p>次は ${current} の番です。<br>次のページが届くまで、のんびり待ちましょう。</p><button class="primary quiet full" style="margin-top:40px" data-action="go:read">ページを見る</button><button class="text-action" style="margin-top:15px" data-action="go:notebook">日記帳に戻る</button></div></main>`;}
function reading(){
 const own=state.readSource==='current',page=own?(state.sentPages[state.notebook]||savedPage()):friendPage(state.readSource),title=page.title||templates[page.template]?.name||'ページ';
 return `${header(state.notebook,'notebook',iconButton('more','メニュー','unavailable:メニューは表示例です'))}<main class="scroll"><div class="editor-scroll" style="padding-bottom:25px"><article class="page-sheet read-sheet ${paperClass(page)}"><div class="sheet-date">${own?'自分のページ（サンプル）':'友だちのページ（サンプル）'}</div>${paperHeader(page,false)}<h1 class="sheet-title">${escapeHtml(title)}</h1>${pageContent(page)}</article></div><div class="content" style="padding-top:3px"><div class="section-head"><h2>リアクション</h2></div>${reactionBar()}<div class="section-head"><h2>コメント</h2></div><button class="secondary" style="width:100%;text-align:left;font-weight:400;color:#55555e" data-action="unavailable:コメントは表示例です">ひとことを書く</button></div></main>`;
}
function inviteRemaining(){const minutes=Math.ceil(Math.max(0,state.inviteExpires-Date.now())/60000);return minutes>=60?`あと${Math.floor(minutes/60)}時間`:`あと${minutes}分`; }
function invite(){const full=getMembership().memberCount>=10;return `${header('友だちを招待','notebook')}<main class="scroll"><div class="content"><h1 class="page-title">いっしょに書こう</h1><p class="phase-hint">「${escapeHtml(state.notebook)}」に友だちを招待します。</p><div class="invite-card glass-thick"><h2>招待リンクについて</h2><ul><li>有効期限は24時間</li><li>参加できるのは１人まで</li><li>承認なしで参加できます</li><li>日記帳は最大10人。参加時に定員を確認します</li></ul></div><div class="warning"><b>リンクの取り扱いにご注意</b><br>転送先の人も参加でき、過去のページを読むことができます。</div><label class="phase-count">人数の表示例 <select data-member-count aria-label="人数の表示例"><option value="3" ${getMembership().memberCount===3?'selected':''}>3人</option><option value="9" ${getMembership().memberCount===9?'selected':''}>9人</option>${![3,9,10].includes(getMembership().memberCount)?`<option value="${getMembership().memberCount}" selected>${getMembership().memberCount}人</option>`:''}<option value="10" ${full?'selected':''}>10人</option></select></label>${getMembership().memberCount===9?'<p class="phase-hint">あと1人で上限</p>':full?'<p class="phase-hint">メンバーが10人になりました（上限）</p>':''}${state.invite&&!full?`<div class="phase-link"><div class="link-box">https://example.test/invite/sample</div><p><span id="invite-time">${inviteRemaining()}</span></p><button class="text-action" data-action="invalidate">無効化</button></div><button class="primary full" data-action="share-warning">共有</button><button class="secondary full phase-button" data-action="go:join">招待された人の画面を見る</button>`:`<button class="primary full phase-button" data-action="create-invite" ${full?'disabled':''}>招待リンクをつくる</button>`}<button class="text-action phase-button" data-action="full-preview">満員でリンクを開いた人の画面を見る（表示例）</button><dialog class="confirm-dialog" aria-labelledby="share-title"><h2 id="share-title">共有する前に</h2><p>転送された人も参加でき、これまでのページを読めます</p><button class="primary full" data-action="share">共有する</button><button class="secondary full" data-action="cancel-share">戻る</button></dialog></div></main>`;}
function members(){return `${header('メンバー','notebook')}<main class="scroll"><div class="content">${getOrders().next.map(x=>`<p class="phase-member">${escapeHtml(x.name)} ${x.isNew?'<span class="phase-badge">新しく参加</span>':''}</p>`).join('')}</div></main>`;}
function fullJoin(){return `<main class="phase-full"><h1>${escapeHtml(state.notebook)}</h1><p>満員のため参加できません</p><p>招待した人に連絡してください。</p><button class="secondary phase-full-return" data-action="go:library">試作の一覧に戻る</button></main>`;}
function inviteMembers(){const book=data.find(x=>x.name===state.notebook)||data[0];return currentOrder(book).map(name=>name==='あなた'?'りく':name);}
function join(){return `${header('招待が届きました','invite')}<main class="scroll"><div class="content"><div class="notebook-hero glass-thick join-hero"><div class="mini-cover ${(data.find(book=>book.name===state.notebook)||data[0]).color}"></div><div><h1>${escapeHtml(state.notebook)}</h1><p>メンバー：${inviteMembers().join('・')}（サンプル）</p></div></div><div class="notice"><span class="tag">参加する前に</span><p>これまでのページも読めます。参加時に10人の上限を確認します。あなたの順番は次の周の最後からです。</p></div><button class="primary full join-action" data-action="sample-join">参加する</button><p class="tip">サンプルのため、実際の参加は行われません。</p></div></main>`;}
function joined(){const current=currentPerson()==='あなた'?'りく':currentPerson();return `${header('参加しました','library')}<main class="scroll"><div class="content"><h1 class="page-title">日記帳へようこそ</h1><p class="subtle joined-description">あなたの番は次の周の最後からです。</p><div class="invite-card glass-thick"><h2>いまの周</h2>${inviteMembers().map((name,i)=>`<p>${i+1}　${name} ${name===current?'<span class="subtle">担当中</span>':''}</p>`).join('')}<hr class="joined-divider"><p class="joined-next">次の周の最後　→　あなた</p></div><button class="primary full joined-action" data-action="go:read">過去のページを読む</button></div></main>`;}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function render(){if(state.invite&&Date.now()>=state.inviteExpires)state.invite=false;const previousMain=state.screen===app.dataset.screen?app.querySelector('main.scroll')?.scrollTop||0:0;const previousScroll=state.screen==='editor'&&app.dataset.screen==='editor'?app.querySelector('.editor-scroll')?.scrollTop||0:0,previousLeft=state.screen==='editor'&&app.dataset.screen==='editor'?app.querySelector('.editor-scroll')?.scrollLeft||0:0;const views={library,notebook,order,templates:templatesScreen,editor,preview,sent,read:reading,invite,join,joined,members,fullJoin};app.innerHTML=(views[state.screen]||library)();app.dataset.screen=state.screen;layoutFields(app.querySelector('.drawing-preview'));clipTapes(); if(previousMain&&app.querySelector('main.scroll'))app.querySelector('main.scroll').scrollTop=previousMain; if(state.screen==='editor'){const scroller=app.querySelector('.editor-scroll'),sheet=scroller.querySelector('.page-sheet'),css=getComputedStyle(scroller);sheet.style.width=(scroller.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight))+'px';sheet.style.zoom=state.pageZoom;const panel=app.querySelector('.editor-tools .deco-panel');if(panel)scroller.style.paddingBottom=(110+panel.getBoundingClientRect().height)+'px';scroller.scrollTop=previousScroll;scroller.scrollLeft=previousLeft;setupCanvas();clipTapes();setupPaperGesture(scroller,sheet);if(state.tool==='select'&&state.panelOpen)revealSelected();const picker=app.querySelector('.layer-picker'),chosen=picker?.querySelector('[aria-pressed="true"]');if(picker&&chosen)picker.scrollLeft=Math.max(0,chosen.offsetLeft-picker.offsetLeft-(picker.clientWidth-chosen.offsetWidth)/2);const toggle=app.querySelector('.panel-toggle');let startY=null;toggle?.addEventListener('pointerdown',e=>{startY=e.clientY});toggle?.addEventListener('pointerup',e=>{if(startY!==null&&e.clientY-startY>35&&state.panelOpen){toggle.click()}startY=null});toggle?.addEventListener('pointercancel',()=>{startY=null});}}
function layoutFields(root){
 if(!root)return;const sheet=root.closest('.page-sheet'),zoom=state.screen==='editor'?state.pageZoom:1,items=[...root.querySelectorAll(':scope > .text-field')];
 for(const item of items){item.style.transform='rotate(var(--piece-angle,0deg))';const node=item.querySelector('textarea,p');if(!node)continue;if(item.dataset.free!=='1'&&(sheet?.classList.contains('lined-paper')||sheet?.classList.contains('grid-paper'))){const period=28*zoom,size=parseFloat(getComputedStyle(node).fontSize)*zoom,line=Math.ceil(Math.max(period,size*1.5)/period)*period;node.style.setProperty('--field-line',(line/zoom)+'px');const css=getComputedStyle(node),ctx=document.createElement('canvas').getContext('2d');ctx.font=css.font;const metrics=ctx.measureText('Agあ'),ascent=metrics.fontBoundingBoxAscent?metrics.fontBoundingBoxAscent*zoom:size*.8,descent=metrics.fontBoundingBoxDescent?metrics.fontBoundingBoxDescent*zoom:size*.2,baseline=(line-ascent-descent)/2+ascent,origin=sheet.getBoundingClientRect().top+(sheet.classList.contains('lined-paper')?27*zoom:0),r=node.getBoundingClientRect();const delta=origin+Math.round((r.top+baseline-origin)/period)*period-(r.top+baseline);item.style.transform=`translateY(${delta/zoom}px) rotate(var(--piece-angle,0deg))`}}
 for(const item of items){const node=item.querySelector('textarea,p');if(!node)continue;node.style.maxHeight='none';node.style.minHeight='0';node.style.height='auto';const a=item.getBoundingClientRect(),r=node.getBoundingClientRect(),bottom=(item.dataset.free==='1'?sheet:root).getBoundingClientRect().bottom;let limit=bottom;if(item.dataset.free!=='1')for(const other of items){if(other===item)continue;const b=other.getBoundingClientRect();if(b.top>a.top+1&&b.left<a.right&&b.right>a.left)limit=Math.min(limit,b.top)}const height=Math.max(0,Math.floor(((limit-r.top)/zoom-12)/28)*28);node.style.maxHeight=height+'px';const lineHeight=parseFloat(getComputedStyle(node).lineHeight)||28;node.style.height=Math.min(Math.max(lineHeight*2,node.scrollHeight),height)+'px';node.style.overflowY='auto';}
}
function fitTextarea(node){layoutFields(node.closest('.canvas-wrap'));}
function clipTapes(){for(const clip of app.querySelectorAll('.tape-clip')){const sheet=clip.closest('.page-sheet');if(!sheet)continue;const c=clip.getBoundingClientRect(),p=sheet.getBoundingClientRect(),zoom=state.screen==='editor'?state.pageZoom:1,left=(p.left-c.left)/zoom,right=(p.right-c.left)/zoom,top=(p.top-c.top)/zoom,bottom=(p.bottom-c.top)/zoom;clip.style.clipPath=`polygon(${left}px ${top}px,${right}px ${top}px,${right}px ${bottom}px,${left}px ${bottom}px)`}}
function revealSelected(){const item=app.querySelector('.selected-piece'),scroller=app.querySelector('.editor-scroll'),panel=app.querySelector('.select-controls');if(!item||!scroller)return;const nodes=[item,...item.querySelectorAll('button')],rects=nodes.map(n=>n.getBoundingClientRect()),view=scroller.getBoundingClientRect(),bottom=Math.min(view.bottom,panel?.getBoundingClientRect().top??view.bottom)-4,top=view.top+4,min=Math.min(...rects.map(r=>r.top)),max=Math.max(...rects.map(r=>r.bottom));if(max-min<=bottom-top){if(max>bottom)scroller.scrollTop+=max-bottom;else if(min<top)scroller.scrollTop+=min-top}}
function setupPaperGesture(scroller,sheet){
 let pinch=null,blocked=false;const canvas=sheet.querySelector('.draw');
 const centre=touches=>({x:(touches[0].clientX+touches[1].clientX)/2,y:(touches[0].clientY+touches[1].clientY)/2});
 const distance=touches=>Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY);
 scroller.addEventListener('touchstart',e=>{if(e.touches.length!==2)return;canvas.cancelGestureStroke?.();const mid=centre(e.touches),r=sheet.getBoundingClientRect(),item=e.target.closest?.('.placed-field.selected-piece');if(state.tool==='select'&&item){item.cancelMove?.();const f=state.fields[Number(item.dataset.index)];pinch={before:editSnapshot(),item,f,distance:distance(e.touches)||1,theta:Math.atan2(e.touches[1].clientY-e.touches[0].clientY,e.touches[1].clientX-e.touches[0].clientX),angle:f.kind==='stamp'?stampAngle(f):(f.angle||0),w:f.w,size:f.size||15}}else pinch={distance:distance(e.touches)||1,zoom:state.pageZoom,x:(mid.x-r.left)/state.pageZoom,y:(mid.y-r.top)/state.pageZoom};blocked=true;canvas.dataset.pinching='1';e.preventDefault()},{passive:false,capture:true});
 scroller.addEventListener('touchmove',e=>{if(!pinch||e.touches.length<2)return;e.preventDefault();if(pinch.item){const {item,f}=pinch,ratio=distance(e.touches)/pinch.distance,old=structuredClone(f),angle=pinch.angle+(Math.atan2(e.touches[1].clientY-e.touches[0].clientY,e.touches[1].clientX-e.touches[0].clientX)-pinch.theta)*180/Math.PI;f.angle=angle;if(f.kind==='stamp'){item.querySelector('.stamp-art').style.setProperty('--stamp-angle',angle+'deg');tapeUnderlayFor(f)?.querySelector('.stamp-art')?.style.setProperty('--stamp-angle',angle+'deg');applyStampSize(f,item,pinch.w*ratio)}else{f.w=Math.max(10,Math.min(100,pinch.w*ratio));f.size=Math.max(12,Math.min(80,pinch.size*ratio));item.style.width=f.w+'%';item.style.setProperty('--piece-angle',angle+'deg');item.querySelector('textarea').style.fontSize=f.size+'px'}const a=(f.kind==='stamp'?item.querySelector('.stamp-art'):item).getBoundingClientRect(),p=sheet.getBoundingClientRect();if(a.left<p.left-.5||a.right>p.right+.5||a.top<p.top-.5||a.bottom>p.bottom+.5){Object.assign(f,old);f.angle=old.angle??pinch.angle;item.style.left=f.x+'%';item.style.top=f.y+'%';item.style.width=f.w+'%';item.style.setProperty('--stamp-scale',f.scale||1);if(f.kind==='stamp'){item.querySelector('.stamp-art').style.setProperty('--stamp-angle',f.angle+'deg');const under=tapeUnderlayFor(f);if(under){under.style.left=f.x+'%';under.style.top=f.y+'%';under.style.width=f.w+'%';under.style.setProperty('--stamp-scale',f.scale||1);under.querySelector('.stamp-art').style.setProperty('--stamp-angle',f.angle+'deg')}}else{item.style.setProperty('--piece-angle',f.angle+'deg');item.querySelector('textarea').style.fontSize=(f.size||15)+'px'}}return}const mid=centre(e.touches);state.pageZoom=Math.max(1,Math.min(3,pinch.zoom*distance(e.touches)/pinch.distance));sheet.style.zoom=state.pageZoom;const r=sheet.getBoundingClientRect();scroller.scrollLeft+=r.left+pinch.x*state.pageZoom-mid.x;scroller.scrollTop+=r.top+pinch.y*state.pageZoom-mid.y;const label=app.querySelector('.zoom-controls span');if(label)label.textContent=Math.round(state.pageZoom*100)+'%'},{passive:false,capture:true});
 const finish=e=>{if(blocked&&e.touches.length<2){if(pinch?.item)recordEdit(pinch.before);pinch=null;if(e.touches.length===0){blocked=false;delete canvas.dataset.pinching;const left=scroller.scrollLeft,top=scroller.scrollTop;render();const next=app.querySelector('.editor-scroll');next.scrollLeft=left;next.scrollTop=top}}};scroller.addEventListener('touchend',finish,{capture:true});scroller.addEventListener('touchcancel',finish,{capture:true});
}
function canvasRatio(width,height){return Math.min((window.devicePixelRatio||1)*state.pageZoom,Math.sqrt(3990000/(width*height)))}
function setupCanvas(){
 layoutFields(app.querySelector('.canvas-wrap'));
 const selected=state.fields[state.selected],slider=app.querySelector('[data-setting=pieceWidth]'),piece=app.querySelector('.stamp-field.selected-piece');if(slider&&selected?.kind==='stamp'&&piece){const range=stampRange(selected,piece);slider.min=range.min;slider.max=range.max;slider.disabled=!range.available;if(range.available)slider.value=selected.w}
 const canvas=app.querySelector('canvas.draw');if(!canvas)return;const fieldRect=app.querySelector('.canvas-wrap').getBoundingClientRect();const marker=app.querySelector('canvas.marker-layer'),visual=app.querySelector('canvas.ink-visual'),rect={width:canvas.offsetWidth,height:canvas.offsetHeight},d=canvasRatio(rect.width,rect.height);state.canvasWidth=rect.width;state.canvasHeight=rect.height;for(const c of [canvas,marker,visual]){c.width=Math.round(rect.width*d);c.height=Math.round(rect.height*d);c.getContext('2d').scale(d,d)}const ctx=visual.getContext('2d'),markerCtx=marker.getContext('2d'),cache=InkRenderer.createCache(rect.width,rect.height,d);cache.rebuild(state.strokes);let current=null,pointer=null;const draw=()=>cache.paint(ctx,markerCtx,current);draw();
 const checkCanvasDimensions=()=>{if(!canvas.isConnected||state.screen!=='editor')return;const next={width:canvas.offsetWidth,height:canvas.offsetHeight};if(Math.abs(next.width-rect.width)>.1||Math.abs(next.height-rect.height)>.1||(Math.abs(canvasRatio(next.width,next.height)-d)>.001&&!canvas.dataset.pinching)){render();return}requestAnimationFrame(checkCanvasDimensions)};requestAnimationFrame(checkCanvasDimensions);
 const constrainPiece=(f,item)=>{if(f.variant?.startsWith('tape-'))return;const paper=app.querySelector('.page-sheet').getBoundingClientRect(),art=f.kind==='stamp'?item.querySelector('.stamp-art'):item,r=art.getBoundingClientRect();let dx=0,dy=0;if(r.left<paper.left)dx=paper.left-r.left;else if(r.right>paper.right)dx=paper.right-r.right;if(r.top<paper.top)dy=paper.top-r.top;else if(r.bottom>paper.bottom)dy=paper.bottom-r.bottom;f.x+=dx/fieldRect.width*100;f.y+=dy/fieldRect.height*100;item.style.left=f.x+'%';item.style.top=f.y+'%'};
 app.querySelectorAll('.placed-field').forEach(item=>{const index=Number(item.dataset.index);const handle=item.querySelector('.move-handle');let origin=null;item.cancelMove=()=>{if(origin?.before)recordEdit(origin.before);origin=null};item.addEventListener('pointerdown',e=>{if(state.tool!=='select'||e.target.closest('.delete-piece,.resize-handle,.rotate-handle,.length-handle'))return;e.preventDefault();item.classList.remove('stamp-arriving','stamp-settling');tapeUnderlayFor(state.fields[index])?.classList.remove('stamp-arriving','stamp-settling');item.setPointerCapture(e.pointerId);state.selected=index;app.querySelectorAll('.placed-field').forEach(x=>x.classList.toggle('selected-piece',x===item));origin={x:e.clientX,y:e.clientY,left:state.fields[index].x,top:state.fields[index].y,dragging:false,before:editSnapshot()};});item.addEventListener('pointermove',e=>{if(!origin)return;const f=state.fields[index];if(!origin.dragging&&Math.hypot(e.clientX-origin.x,e.clientY-origin.y)>=3){origin.dragging=true;if(f.kind==='stamp'){item.classList.add('stamp-dragging');tapeUnderlayFor(f)?.classList.add('stamp-dragging')}}const tape=f.variant?.startsWith('tape-'),paper=app.querySelector('.page-sheet').getBoundingClientRect(),minX=(paper.left-fieldRect.left)/fieldRect.width*100-f.w+5,maxX=(paper.right-fieldRect.left)/fieldRect.width*100-5,minY=(paper.top-fieldRect.top)/fieldRect.height*100-item.getBoundingClientRect().height/fieldRect.height*100+2,maxY=(paper.bottom-fieldRect.top)/fieldRect.height*100-2;f.x=Math.max(minX,Math.min(maxX,origin.left+(e.clientX-origin.x)/fieldRect.width*100));f.y=Math.max(minY,Math.min(maxY,origin.top+(e.clientY-origin.y)/fieldRect.height*100));item.style.left=f.x+'%';item.style.top=f.y+'%';constrainPiece(f,item);const underlay=tapeUnderlayFor(f);if(underlay){underlay.style.left=f.x+'%';underlay.style.top=f.y+'%'}if(tape)clipTapes()});const finishMove=()=>{if(!origin)return;const settle=origin.dragging&&state.fields[index]?.kind==='stamp';recordEdit(origin.before);origin=null;render();if(settle)animateStamp('stamp-settling');};item.addEventListener('pointerup',finishMove);item.addEventListener('pointercancel',finishMove);handle.addEventListener('keydown',e=>{if(state.tool!=='select')return;const delta={ArrowLeft:[-2,0],ArrowRight:[2,0],ArrowUp:[0,-2],ArrowDown:[0,2]}[e.key];if(!delta)return;e.preventDefault();const before=editSnapshot();state.selected=index;const f=state.fields[index];f.x+=delta[0];f.y+=delta[1];item.style.left=f.x+'%';item.style.top=f.y+'%';constrainPiece(f,item);const underlay=tapeUnderlayFor(f);if(underlay){underlay.style.left=f.x+'%';underlay.style.top=f.y+'%'}recordEdit(before)});});
 // Handles operate on the selected item without changing its layer.
 app.querySelectorAll('.placed-field.selected-piece').forEach(item=>{
  const f=state.fields[Number(item.dataset.index)],paper=app.querySelector('.page-sheet');
  const syncAngle=()=>{if(f.kind==='stamp'){item.querySelector('.stamp-art').style.setProperty('--stamp-angle',f.angle+'deg');tapeUnderlayFor(f)?.querySelector('.stamp-art')?.style.setProperty('--stamp-angle',f.angle+'deg')}else item.style.setProperty('--piece-angle',f.angle+'deg');if(f.variant?.startsWith('tape-'))clipTapes()};
  const withinPaper=()=>{const a=(f.kind==='stamp'?item.querySelector('.stamp-art'):item).getBoundingClientRect(),p=paper.getBoundingClientRect();return a.left>=p.left-.5&&a.right<=p.right+.5&&a.top>=p.top-.5&&a.bottom<=p.bottom+.5};
  for(const button of item.querySelectorAll('.resize-handle,.rotate-handle,.length-handle')){let start=null;button.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();button.setPointerCapture(e.pointerId);const art=item.querySelector('.stamp-art'),underArt=tapeUnderlayFor(f)?.querySelector('.stamp-art');if(art)art.style.transition='none';if(underArt)underArt.style.transition='none';const r=item.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;start={before:editSnapshot(),cx,cy,pointerX:e.clientX,d:Math.max(1,Math.hypot(e.clientX-cx,e.clientY-cy)),theta:Math.atan2(e.clientY-cy,e.clientX-cx),angle:f.kind==='stamp'?stampAngle(f):(f.angle||0),w:f.w,size:f.size||15};});
   button.addEventListener('pointermove',e=>{if(!start)return;e.stopPropagation();if(button.classList.contains('length-handle')){f.w=Math.max(8,Math.min(200,start.w+(e.clientX-start.pointerX)/fieldRect.width*100));item.style.width=f.w+'%';const under=tapeUnderlayFor(f);if(under)under.style.width=f.w+'%';clipTapes();return}if(button.classList.contains('rotate-handle')){const old=f.angle;f.angle=start.angle+(Math.atan2(e.clientY-start.cy,e.clientX-start.cx)-start.theta)*180/Math.PI;syncAngle();if(!withinPaper()){f.angle=old??start.angle;syncAngle()}}else{const ratio=Math.hypot(e.clientX-start.cx,e.clientY-start.cy)/start.d;if(f.kind==='stamp'){applyStampSize(f,item,start.w*ratio)}else{const oldW=f.w,oldSize=f.size;f.w=Math.max(10,Math.min(100,start.w*ratio));f.size=Math.max(12,Math.min(80,start.size*ratio));item.style.width=f.w+'%';item.querySelector('textarea').style.fontSize=f.size+'px';if(!withinPaper()){f.w=oldW;f.size=oldSize;item.style.width=f.w+'%';item.querySelector('textarea').style.fontSize=(f.size||15)+'px'}}}});
   const finish=()=>{if(!start)return;recordEdit(start.before);start=null;render()};button.addEventListener('pointerup',finish);button.addEventListener('pointercancel',finish);
  }
 });
 const appendSample=(e,isEnd=false)=>{
  if(!current||e.pointerId!==pointer)return;const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height,last=current.points.at(-1);
  if(last&&Math.abs(last[0]-x)<1e-7&&Math.abs(last[1]-y)<1e-7)return;
  const time=Number.isFinite(e.timeStamp)?e.timeStamp:0,t=last?Math.max(time,last[2]+.1):time;
  const pressure=isEnd&&last?last[3]:(e.pointerType==='mouse'||!Number.isFinite(e.pressure)||e.pressure<=0?.5:e.pressure);
  current.points.push([x,y,t,pressure]);
 };
 const samples=e=>{try{const events=e.getCoalescedEvents?.();return events?.length?events:[e]}catch(_){return [e]}};
 // History snapshots cover hand-drawn paths, including partial and whole-stroke erasures.
 const beforeStroke=()=>editSnapshot();
 let before=null,wholeErase=false,changed=false,lastErase=null;
 canvas.cancelGestureStroke=()=>{if(pointer===null)return;if(before)state.strokes=before.strokes;cache.rebuild(state.strokes);current=null;pointer=null;before=null;wholeErase=false;lastErase=null;changed=false;draw()};
 const distanceToSegment=(px,py,ax,ay,bx,by)=>{const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(px-(ax+t*dx),py-(ay+t*dy))};
 const eraseWhole=e=>{
  const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*rect.width,y=(e.clientY-r.top)/r.height*rect.height,radius=state.eraserSize/2;
  const from=lastErase||{x,y},distance=Math.hypot(x-from.x,y-from.y),steps=Math.max(1,Math.ceil(distance/Math.max(1,radius/2))),samples=[];for(let n=0;n<=steps;n++)samples.push({x:from.x+(x-from.x)*n/steps,y:from.y+(y-from.y)*n/steps});lastErase={x,y};
  const old=state.strokes.length;
  state.strokes=state.strokes.filter(path=>{if(path.erase||!path.points?.length)return true;const pts=path.points,limit=radius+path.width*rect.width/2;for(let i=0;i<pts.length;i++){const a=pts[Math.max(0,i-1)],b=pts[i];if(samples.some(point=>distanceToSegment(point.x,point.y,a[0]*rect.width,a[1]*rect.height,b[0]*rect.width,b[1]*rect.height)<=limit))return false}return true});
  if(old!==state.strokes.length){changed=true;cache.rebuild(state.strokes);draw()}
 };
 canvas.addEventListener('pointerdown',e=>{if(state.textPending){e.preventDefault();const before=editSnapshot(),sheet=canvas.getBoundingClientRect(),area=app.querySelector('.canvas-wrap').getBoundingClientRect(),width=area.width*.7,left=Math.max(sheet.left,Math.min(sheet.right-width,e.clientX)),top=Math.max(sheet.top,Math.min(sheet.bottom-104*state.pageZoom,e.clientY));state.fields.push({label:'テキスト',text:'',x:(left-area.left)/area.width*100,y:(top-area.top)/area.height*100,w:70,size:18,font:'sans',free:true});recordEdit(before);state.selected=state.fields.length-1;state.textPending=false;state.tool='text';render();app.querySelector(`[data-field="${state.selected}"]`)?.focus();return}if((state.tool!=='pen'&&state.tool!=='eraser')||current||pointer!==null)return;e.preventDefault();canvas.setPointerCapture(e.pointerId);const pen=pens.find(p=>p.id===state.pen),erase=state.tool==='eraser';pointer=e.pointerId;before=beforeStroke();changed=false;wholeErase=erase&&state.eraserMode==='stroke';if(wholeErase){eraseWhole(e);return}current={version:1,pen:pen.id,erase,color:state.ink,width:(erase?state.eraserSize:state.penSize)/rect.width,alpha:pen.alpha,dash:pen.dash.map(n=>n/rect.width),points:[]};appendSample(e);state.strokes.push(current);changed=true;draw();});
 canvas.addEventListener('pointermove',e=>{if(e.pointerId!==pointer)return;if(wholeErase){for(const sample of samples(e))eraseWhole(sample);return}if(!current)return;for(const sample of samples(e))appendSample(sample);draw()});
 const finish=e=>{if(e.pointerId!==pointer)return;if(wholeErase&&e.type==='pointerup')eraseWhole(e);if(current){if(e.type==='pointerup')appendSample(e,true);cache.commit(current)}if(changed)recordEdit(before);current=null;pointer=null;before=null;wholeErase=false;lastErase=null;draw()};
 canvas.addEventListener('pointerup',finish);canvas.addEventListener('pointercancel',finish);canvas.addEventListener('lostpointercapture',finish);

}
app.addEventListener('focusin',e=>{if(state.screen==='editor'&&state.tool==='text'&&e.target.matches('[data-field]')){const index=Number(e.target.dataset.field);if(state.selected!==index){state.selected=index;const panel=app.querySelector('.editor-tools');panel.innerHTML=toolbar()+toolPanel();}}});
const pendingEdits=new WeakMap();
app.addEventListener('click',e=>{const action=e.target.closest('[data-action]')?.dataset.action?.split(':')[0];if(['add-stamp','photo-add','delete-piece','duplicate-piece','layer-move','font','text-color'].includes(action))pendingEdits.set(e,editSnapshot())},true);
app.addEventListener('input',e=>{if(e.target.matches('[data-field]')){if(activeTextEdit!==e.target){activeTextEdit=e.target;pendingEdits.set(e,editSnapshot())}}else if(e.target.matches('[data-setting="textSize"],[data-setting="pieceWidth"]'))pendingEdits.set(e,editSnapshot())},true);
app.addEventListener('focusout',e=>{if(e.target===activeTextEdit)activeTextEdit=null},true);
app.addEventListener('input',e=>{if(e.target.dataset.photoSetting&&state.photoDraft){state.photoDraft[e.target.dataset.photoSetting]=Number(e.target.value);const img=app.querySelector('.photo-preview img');if(img){const d=state.photoDraft;img.style.objectPosition=`${d.x}% ${d.y}%`;img.style.transform=cropTransform(d)}return}if(e.target.dataset.paperDate){state.paperMeta=state.paperMeta||defaultPaperMeta();state.paperMeta[e.target.dataset.paperDate]=e.target.value;const weekdayEl=app.querySelector('.paper-weekday');if(weekdayEl)weekdayEl.textContent=`（${weekday(state.paperMeta)}）`;return}if(e.target.dataset.setting){const key=e.target.dataset.setting, value=Number(e.target.value);if(key==='penSize'||key==='eraserSize')state[key]=value;else if(state.fields[state.selected]){const f=state.fields[state.selected];if(key==='textSize'){f.size=value;const node=app.querySelector(`[data-field="${state.selected}"]`);if(node){node.style.fontSize=value+'px';fitTextarea(node)}}if(key==='pieceWidth'){const node=app.querySelector(`.placed-field[data-index="${state.selected}"]`);if(f.kind==='stamp'&&node){const range=applyStampSize(f,node,value);if(range){e.target.min=range.min;e.target.max=range.max;e.target.value=f.w}else e.target.disabled=true}else{f.w=value;f.x=Math.max(0,Math.min(100-value,f.x));if(node){node.style.width=value+'%';node.style.left=f.x+'%'}}}}const out=e.target.parentElement.querySelector('output');if(out)out.value=value;return;}if(e.target.classList.contains('stamp-search')){state.stampSearch=e.target.value;const pos=e.target.selectionStart;render();const input=app.querySelector('.stamp-search');input.focus();input.setSelectionRange(pos,pos);return;}if(e.target.id==='search'){state.search=e.target.value;const pos=e.target.selectionStart;render();const n=app.querySelector('#search');n.focus();n.setSelectionRange(pos,pos)}else if(e.target.matches('[data-field]')){state.fields[Number(e.target.dataset.field)].text=e.target.value;fitTextarea(e.target)}});
app.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(!el)return;const [kind,...rest]=el.dataset.action.split(':');const value=rest.join(':');if(kind==='go'){if(value==='order')state.orderDraft=structuredClone(getOrders());if(value==='read')state.readSource=getOrders().sent?'current':'history';if(value==='read'){state.picker=false;state.reactionSheet=null}if(value==='templates'&&currentPerson()!=='あなた'){state.screen='notebook';render();toast('まだ自分の番ではありません');return}state.screen=value;render()}else if(kind==='history'){state.readSource=value==='happy'?'happy':'history';state.picker=false;state.reactionSheet=null;state.screen='read';render()}else if(kind==='open'){if(state.notebook!==value)state.invite=false;state.notebook=value;state.screen='notebook';render()}else if(kind==='template'){const tpl=templates[value];if(!tpl){toast('そのテンプレートは準備中です');return}state.template=value;state.paper=tpl.paper;state.tool='sticker';state.panelOpen=false;state.photoDraft=null;state.pageZoom=1;state.textPending=false;state.strokes=[];state.strokeUndo=[];state.strokeRedo=[];state.layers=[];state.nextLayerId=1;state.paperMeta=defaultPaperMeta();state.selected=null;state.stampSearch='';state.fields=tpl.build();state.screen='editor';render()}else if(kind==='tool'){state.tool=value;state.textPending=false;state.panelOpen=true;render()}else if(kind==='photo-frame'){if(state.photoDraft){state.photoDraft.frame=value;render()}}else if(kind==='photo-rotate'){if(state.photoDraft){state.photoDraft.rotation=(state.photoDraft.rotation+90)%360;render()}}else if(kind==='photo-add'){if(!state.photoDraft)return;if(state.fields.filter(f=>f.photo).length>=5){toast('写真は1ページに5枚までです');return}const pos=stampPlacement('写真','photo',40,state.photoDraft);if(pos.error){stampErrorToast('写真を置ける場所がありません');return}const {scrollDelta,kind:placementKind,...placement}=pos,scroll=app.querySelector('.editor-scroll').scrollTop+scrollDelta;state.fields.push({kind:'stamp',label:'写真',text:'',variant:'photo',photo:structuredClone(state.photoDraft),...placement});state.photoDraft=null;state.selected=state.fields.length-1;state.tool='select';state.panelOpen=false;render();app.querySelector('.editor-scroll').scrollTop=scroll;stampToast(placementKind==='overlap'?'空きがないので重ねて置きました':'写真を貼りました')}else if(kind==='zoom'){const scroller=app.querySelector('.editor-scroll'),old=state.pageZoom,left=scroller.scrollLeft,top=scroller.scrollTop;state.pageZoom=Math.max(1,Math.min(3,old+(value==='in'?.25:-.25)));render();const next=app.querySelector('.editor-scroll'),ratio=state.pageZoom/old;next.scrollLeft=left*ratio+next.clientWidth*(ratio-1)/2;next.scrollTop=top*ratio+next.clientHeight*(ratio-1)/2}else if(kind==='weather'){state.paperMeta=state.paperMeta||defaultPaperMeta();state.paperMeta.weather=state.paperMeta.weather===value?null:value;render()}else if(kind==='pen'){state.penColors[state.pen]=state.ink;state.pen=value;state.ink=state.penColors[value]||({marker:'#eec03a',hi:'#eec03a',glitter:'#2f82a8'}[value]||'#2b2a33');state.penSize=pens.find(p=>p.id===value).width;render()}else if(kind==='ink'){state.ink=value;state.penColors[state.pen]=value;render()}else if(kind==='stamp-category'){state.stampCategory=value;state.stampSearch='';render()}else if(kind==='add-stamp'){const [text,variant]=stamps[state.stampCategory][Number(value)];const tapeOrFrame=variant.startsWith('tape-')||['polaroid','memo-card','ticket'].includes(variant);const wordish=state.stampCategory==='word'||state.stampCategory==='bubble'||['dots','check','twinkle'].includes(variant);const width=tapeOrFrame?48:wordish?30:18;const pos=stampPlacement(text,variant,width);if(pos.error){stampErrorToast(pos.error==='not-visible'?'紙面が見えるところまでスクロールしてから、もう一度選んでください':'見えている紙面にスタンプを置ける場所がありません。紙面を広く表示してもう一度お試しください');return}const {scrollDelta,kind:placementKind,...placement}=pos,scrollTo=app.querySelector('.editor-scroll').scrollTop+scrollDelta;state.fields.push({kind:'stamp',label:text,text,variant,...placement});state.selected=state.fields.length-1;state.tool='select';state.panelOpen=false;render();app.querySelector('.editor-scroll').scrollTop=scrollTo;animateStamp('stamp-arriving');stampToast(placementKind==='overlap'?'空きがないので重ねて置きました。つかんで動かせます':placementKind==='scrolled'?'空いている場所に置きました。つかんで動かせます':'スタンプをつかんで移動できます')}else if(kind==='select-layer'){state.selected=value==='ink'?'ink':Number(value);render();revealSelected()}else if(kind==='layer-move'){ensureLayers();const selected=state.fields[state.selected],index=state.layers.findIndex(layer=>selected?layer.type==='field'&&layer.id===selected.layerId:state.selected==='ink'&&layer.type==='ink'),next=index+Number(value);if(index>=0&&next>=0&&next<state.layers.length){[state.layers[index],state.layers[next]]=[state.layers[next],state.layers[index]];render()}else toast('これ以上移動できません')}else if(kind==='duplicate-piece'){const f=state.fields[state.selected];if(!f)return;if(f.photo&&state.fields.filter(item=>item.photo).length>=5){toast('写真は1ページに5枚までです');return}const copy=structuredClone(f);delete copy.layerId;if(f.kind==='stamp'){const pos=stampPlacement(f.label||f.text,f.variant,f.w,f.photo,f);if(pos.error){stampErrorToast('複製を置ける場所がありません');return}const {scrollDelta,kind:placementKind,...placement}=pos;Object.assign(copy,placement);copy.angle=placement.angle??stampAngle({variant:f.variant,label:f.label,text:f.text});const scroll=app.querySelector('.editor-scroll').scrollTop+scrollDelta;state.fields.push(copy);state.selected=state.fields.length-1;render();app.querySelector('.editor-scroll').scrollTop=scroll;stampToast(placementKind==='overlap'?'空きがないので重ねて置きました':'複製しました')}else{const pos=textCopyPlacement(f,app.querySelector(`.placed-field[data-index="${state.selected}"]`));if(!pos){toast('複製を置ける場所がありません');return}copy.x=pos.x;copy.y=pos.y;const scroll=app.querySelector('.editor-scroll').scrollTop+pos.scrollDelta;state.fields.push(copy);state.selected=state.fields.length-1;render();app.querySelector('.editor-scroll').scrollTop=scroll;toast(pos.kind==='overlap'?'空きがないので重ねて置きました':'複製しました')}}else if(kind==='delete-piece'){state.fields.splice(Number(value),1);state.selected=null;render()}else if(kind==='eraser-mode'){state.eraserMode=value;render()}else if(kind==='undo-stroke'){if(state.strokeUndo.length){state.strokeRedo.push(editSnapshot());restoreEdit(state.strokeUndo.pop());render();toast('ひとつ戻しました')}else toast('戻せる操作はありません')}else if(kind==='redo-stroke'){if(state.strokeRedo.length){state.strokeUndo.push(editSnapshot());restoreEdit(state.strokeRedo.pop());render();toast('やり直しました')}else toast('やり直せる操作はありません')}else if(kind==='font'){if(state.fields[state.selected])state.fields[state.selected].font=value;render()}else if(kind==='text-color'){if(state.fields[state.selected])state.fields[state.selected].color=value;render()}else if(kind==='filter'){state.filter=value;render()}else if(kind==='view'){state.view=value;render()}else if(kind==='toggle-panel'){const keyboardFocus=el.matches(':focus-visible');state.panelOpen=!state.panelOpen;const scroller=app.querySelector('.editor-scroll');const scrollTop=scroller?.scrollTop||0;render();app.querySelector('.editor-scroll').scrollTop=scrollTop;keyboardFocus&&app.querySelector(`[data-action="tool:${state.tool}"]`)?.focus()}else if(kind==='add-text'){state.tool='text';state.textPending=true;state.panelOpen=false;render();toast('文字を置きたい場所をタップしてください')}else if(kind==='focus-search'){app.querySelector('#search')?.focus()}else if(kind==='reaction'){const reactionPeople=getReactionPeople();if(suppressReaction){suppressReaction=false;return}const people=reactionPeople[value]||(reactionPeople[value]=[]);const i=people.indexOf('あなた');if(i<0)people.push('あなた');else people.splice(i,1);if(!people.length&&!stampPaths[value])delete reactionPeople[value];render()}else if(kind==='picker'){state.picker=!state.picker;render()}else if(kind==='emoji'){const reactionPeople=getReactionPeople();const people=reactionPeople[value]||(reactionPeople[value]=[]);if(!people.includes('あなた'))people.push('あなた');state.picker=false;render()}else if(kind==='dismiss-reaction-hint'){dismissReactionHint();render();app.querySelector('[data-reaction]')?.focus()}else if(kind==='close-sheet'){state.reactionSheet=null;render()}else if(kind==='move'){const [side,index,delta]=rest;moveOrder(side,Number(index),Number(index)+Number(delta))}else if(kind==='save-order'){const saved=getOrders(),currentChanged=JSON.stringify(saved.current)!==JSON.stringify(state.orderDraft.current),nextChanged=JSON.stringify(saved.next)!==JSON.stringify(state.orderDraft.next);state.orderChanged[state.notebook]=state.orderChanged[state.notebook]||nextChanged;state.orders[state.notebook]=state.orderDraft;state.screen='notebook';render();toast(currentChanged&&nextChanged?'今の周と次の周からの順番を変更しました':currentChanged?'今の周の順番を変更しました':nextChanged?'次の周から この順番になります':'順番に変更はありません')}else if(kind==='share-warning'){app.querySelector('.confirm-dialog').showModal()}else if(kind==='cancel-share'){app.querySelector('.confirm-dialog').close()}else if(kind==='share'){app.querySelector('.confirm-dialog').close();toast('共有は表示例です')}else if(kind==='full-preview'){state.screen='fullJoin';render()}else if(kind==='sample-join'){if(getMembership().memberCount>=10){state.screen='fullJoin';render();return}getMembership().joined=true;state.invite=false;getMembership().memberCount++;const orders=getOrders();if(!orders.next.some(x=>x.isNew))orders.next.push({name:'あおい',isNew:true});state.screen='joined';render()}else if(kind==='confirm-send'){app.querySelector('.confirm-dialog').showModal()}else if(kind==='cancel-send'){app.querySelector('.confirm-dialog').close();state.screen='editor';render()}else if(kind==='send'){if(currentPerson()!=='あなた'){state.screen='notebook';render();toast('まだ自分の番ではありません');return}state.sentPages[state.notebook]=savedPage();advanceTurn();state.screen='sent';render()}else if(kind==='create-invite'){if(getMembership().memberCount>=10)return;state.invite=true;state.inviteExpires=Date.now()+86400000;clearTimeout(inviteExpiryTimer);const expiry=state.inviteExpires;inviteExpiryTimer=setTimeout(()=>{if(state.invite&&state.inviteExpires===expiry){state.invite=false;if(state.screen==='invite')render()}},86400000);render()}else if(kind==='invalidate'){state.invite=false;render();toast('サンプルリンクを無効化しました')}else if(kind==='unavailable')toast(value);});
let reactionTimer=null,suppressReaction=false,dragItem=null,inviteExpiryTimer=null;
app.addEventListener('click',e=>{const before=pendingEdits.get(e);if(before)recordEdit(before)});
app.addEventListener('input',e=>{const before=pendingEdits.get(e);if(before)recordEdit(before)});
window.addEventListener('resize',()=>{if(state.screen==='editor')render()});
let dprWatch=null;
function watchDpr(){if(dprWatch)dprWatch.removeEventListener('change',dprChanged);dprWatch=matchMedia(`(resolution: ${window.devicePixelRatio||1}dppx)`);dprWatch.addEventListener('change',dprChanged)}
function dprChanged(){watchDpr();if(state.screen==='editor')render()}
watchDpr();
app.addEventListener('change',e=>{if(e.target.matches('[data-photo-file]')){const file=e.target.files?.[0];if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type)){toast('JPEG・PNG・WebPの写真を選んでください');return}(async()=>{try{const bitmap=await createImageBitmap(file),scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(bitmap,0,0,c.width,c.height);bitmap.close();const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.85));if(!blob)throw Error('encode');if(state.screen!=='editor')return;const id=`photo-${nextPhotoId++}`;photoAssets.set(id,URL.createObjectURL(blob));state.photoDraft={id,frame:'none',zoom:1,x:50,y:50,rotation:0};render()}catch(_){toast('写真を読み込めませんでした')}})();return}if(e.target.dataset.paperDate){const meta=state.paperMeta;if(!meta)return;for(const key of ['month','day'])if(meta[key]!=='')meta[key]=Math.max(1,Math.min(key==='month'?12:31,Number(meta[key])||1));if(meta.month&&meta.day){const max=new Date(meta.year,Number(meta.month),0).getDate();meta.day=Math.min(Number(meta.day),max)}for(const input of app.querySelectorAll('[data-paper-date]'))input.value=meta[input.dataset.paperDate];const label=app.querySelector('.paper-weekday');if(label)label.textContent=`（${weekday(meta)}）`;return}if(e.target.matches('[data-member-count]')){getMembership().memberCount=Number(e.target.value);if(getMembership().memberCount>=10)state.invite=false;render()}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.reactionSheet!==null){state.reactionSheet=null;render();app.querySelector('[data-reaction]')?.focus()}});
app.addEventListener('contextmenu',e=>{const button=e.target.closest('[data-reaction]');if(!button)return;e.preventDefault();clearTimeout(reactionTimer);dismissReactionHint();state.reactionSheet=button.dataset.reaction;render()});
app.addEventListener('pointerdown',e=>{const button=e.target.closest('[data-reaction]');if(button){suppressReaction=false;reactionTimer=setTimeout(()=>{suppressReaction=true;dismissReactionHint();state.reactionSheet=button.dataset.reaction;render()},550)}const handle=e.target.closest('.phase-handle[data-drag-handle]');if(handle){e.preventDefault();const row=handle.closest('[data-side]');dragItem={side:row.dataset.side,index:Number(row.dataset.index),pointer:e.pointerId};handle.setPointerCapture(e.pointerId)}});
app.addEventListener('pointermove',e=>{if(reactionTimer&&Math.abs(e.movementX)+Math.abs(e.movementY)>8){clearTimeout(reactionTimer);reactionTimer=null}});
app.addEventListener('pointerup',e=>{clearTimeout(reactionTimer);reactionTimer=null;if(dragItem&&dragItem.pointer===e.pointerId){const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-side]');if(target&&target.dataset.side===dragItem.side)moveOrder(dragItem.side,dragItem.index,Number(target.dataset.index));dragItem=null}});
app.addEventListener('pointercancel',()=>{clearTimeout(reactionTimer);reactionTimer=null;dragItem=null});
setInterval(()=>{if(state.invite&&Date.now()>=state.inviteExpires){state.invite=false;if(state.screen==='invite')render();return}const el=app.querySelector('#invite-time');if(el){el.textContent=inviteRemaining()}},60000);
render();
})();
