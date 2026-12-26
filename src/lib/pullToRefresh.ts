// @ts-nocheck
// 모바일에서 화면 맨 위에서 아래로 당겼다 놓으면 새로고침
(function(){
  if(!('ontouchstart' in window))return;
  var TH=60,MAX=120,startY=0,startX=0,dy=0,on=false,busy=false,hold=0;
  var css=document.createElement('style');
  css.textContent='html,body{overscroll-behavior-y:contain}'+
    '#ptr{position:fixed;left:50%;top:env(safe-area-inset-top,0);z-index:9999;width:38px;height:38px;margin-left:-19px;border-radius:50%;background:var(--surface,#fff);color:var(--primary,#2563eb);box-shadow:0 2px 10px rgba(0,0,0,.2);display:grid;place-items:center;font-size:18px;line-height:1;opacity:0;pointer-events:none;transform:translateY(-50px);will-change:transform}'+
    '#ptr.go{transition:transform .2s,opacity .2s}#ptr svg{transition:transform .15s}'+
    '#ptr.spin svg{animation:ptrspin .8s linear infinite}@keyframes ptrspin{to{transform:rotate(360deg)}}';
  document.head.appendChild(css);
  var el=document.createElement('div');el.id='ptr';el.setAttribute('aria-hidden','true');
  el.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/></svg>';
  document.body.appendChild(el);
  function scrolledInside(t){
    for(var n=t;n&&n!==document.body&&n!==document.documentElement;n=n.parentElement){
      if(n.nodeType!==1)continue;
      var oy=getComputedStyle(n).overflowY;
      if((oy==='auto'||oy==='scroll')&&n.scrollHeight>n.clientHeight&&n.scrollTop>0)return true;
    }
    return false;
  }
  function place(y,anim){el.classList.toggle('go',!!anim);el.style.opacity=Math.min(1,y/TH);el.style.transform='translateY('+(y-50)+'px)'}
  document.addEventListener('touchstart',function(e){
    on=false;dy=0;
    if(busy||e.touches.length!==1)return;
    if((window.scrollY||document.documentElement.scrollTop)>0)return;
    var t=e.target;
    if(t.closest&&t.closest('input,textarea,select,[contenteditable],dialog,[role=dialog],[aria-modal=true],[class*=modal],[data-no-ptr]'))return;
    if(scrolledInside(t))return;
    startY=e.touches[0].clientY;startX=e.touches[0].clientX;on=true;
    // 카드를 꾹 눌러 끌기(300ms)가 시작되면 새로고침은 포기, 빠르게 당기면 카드 위에서도 새로고침
    clearTimeout(hold);hold=setTimeout(function(){if(dy<8){on=false}},280);
  },{passive:true});
  document.addEventListener('touchmove',function(e){
    if(!on)return;
    var y=e.touches[0].clientY-startY,x=e.touches[0].clientX-startX;
    if(y>8||Math.abs(x)>8)clearTimeout(hold);
    if(y<-10){on=false;if(dy){place(0,true)}dy=0;return}
    if(y<=0||Math.abs(x)>Math.abs(y)){if(dy){place(0,true)}dy=0;return}
    if((window.scrollY||document.documentElement.scrollTop)>0){on=false;place(0,true);return}
    dy=Math.min(MAX,y*0.5);place(dy,false);
    el.firstChild.style.transform='rotate('+(dy/TH*270)+'deg)';
  },{passive:true});
  function end(){
    clearTimeout(hold);
    if(!on)return;on=false;
    el.firstChild.style.transform='';
    if(dy>=TH){busy=true;el.classList.add('spin');place(TH*0.7,true);setTimeout(function(){location.reload()},250)}
    else place(0,true);
    dy=0;
  }
  document.addEventListener('touchend',end,{passive:true});
  document.addEventListener('touchcancel',end,{passive:true});
})();
