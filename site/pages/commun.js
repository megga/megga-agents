/* Le script commun des pages Entreprises : celui de la maquette (défilement lissé, menu, en-tête, entrées, questions). */
(function(){
'use strict';
var root=document.documentElement, RM=root.classList.contains('rm');
var $=function(s,c){return (c||document).querySelector(s)};
var $$=function(s,c){return Array.prototype.slice.call((c||document).querySelectorAll(s))};
function largeur(){ root.style.setProperty('--lw',root.clientWidth+'px'); }
largeur();

var lenis=null;
if(!RM&&window.Lenis){ lenis=new Lenis({autoRaf:false,lerp:0.1,smoothWheel:true,anchors:true}); window.__lenis=lenis; }

var menu=$('#menu'), menuBtn=$('#menu-btn'), entete=$('#entete');
function ouvrirMenu(o){
  menu.classList.toggle('ouvert',o); menuBtn.setAttribute('aria-expanded',String(o));
  menuBtn.innerHTML=o?'<i class="fa-solid fa-xmark"></i>':'<i class="fa-solid fa-bars"></i>';
  if(o) entete.classList.remove('cache');
}
menuBtn.addEventListener('click',function(){ ouvrirMenu(!menu.classList.contains('ouvert')); });

var yPrec=0, M={navH:71,piedTop:1e9};
function majEntete(y){
  entete.classList.toggle('plein',y>4);
  if(menu.classList.contains('ouvert')||y<=M.navH) entete.classList.remove('cache');
  else if(y>yPrec+1) entete.classList.add('cache');
  else if(y<yPrec-1) entete.classList.remove('cache');
  yPrec=y;
  entete.classList.toggle('sombre',y+M.navH/2>=M.piedTop);
}

var entrees=$$('[data-entree]');
if(RM) entrees.forEach(function(el){ el.classList.add('vu'); });
else requestAnimationFrame(function(){ requestAnimationFrame(function(){ entrees.forEach(function(el){ el.classList.add('vu'); }); }); });

$$('.px-item').forEach(function(el,i){ el.style.setProperty('--dl',(0.08*(i%2)).toFixed(2)+'s'); });
var SEUILS={item:.45,persp:.45,pied:.2};
$$('[data-io]').forEach(function(el){
  if(RM){ el.classList.add('vu'); return; }
  var io=new IntersectionObserver(function(es){ es.forEach(function(e){ if(e.isIntersecting){ el.classList.add('vu'); io.disconnect(); } }); },{threshold:SEUILS[el.getAttribute('data-io')]||.3});
  io.observe(el);
});

function mesurer(){ largeur(); M.navH=entete.offsetHeight; M.piedTop=$('#pied').getBoundingClientRect().top+window.scrollY; majEntete(window.scrollY); }

function poserQ(q,o){
  var r=$('.q-rep',q); q.classList.toggle('ouverte',o); $('.q-btn',q).setAttribute('aria-expanded',String(o));
  r.style.height=o?r.scrollHeight+'px':'0px';
}
$$('.q-btn').forEach(function(b){
  b.addEventListener('click',function(){
    var q=b.parentNode, o=!q.classList.contains('ouverte');
    $$('.q.ouverte',q.parentNode).forEach(function(x){ if(x!==q) poserQ(x,false); });
    poserQ(q,o);
    setTimeout(function(){ if(lenis) lenis.resize(); mesurer(); },560);
  });
});

var dernierY=-1;
function boucle(t){
  if(lenis) lenis.raf(t);
  var y=window.scrollY;
  if(y!==dernierY){ dernierY=y; majEntete(y); }
  requestAnimationFrame(boucle);
}
requestAnimationFrame(boucle);
addEventListener('resize',function(){ mesurer(); if(lenis) lenis.resize(); });
addEventListener('load',mesurer);
if(document.fonts&&document.fonts.ready) document.fonts.ready.then(mesurer);
mesurer();
})();
