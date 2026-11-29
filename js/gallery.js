/* Project photo galleries. Any element with data-gallery="<id>" opens that project's photos. */
(function(){
  var G={
    manyatta:{
      title:'Manyatta Homecoming',
      tag:'Activation · Nairobi, Kenya',
      text:'Event design and branding for the Manyatta Homecoming in Nairobi, Kenya, from the stage walls to the entrance, lounge, bar and photo booth.',
      made:'Stage and wall artwork, entrance arch, lounge and bar branding, photo booth',
      role:'Designed and branded by Memora for Bakozi East Africa',
      photos:[
        ['manyatta_1',1200,900,'Manyatta Homecoming stage with giant bottle artwork'],
        ['manyatta_2',1200,675,'Bottle wall and branded stage'],
        ['manyatta_3',821,456,'"Choose your flavour" wall'],
        ['manyatta_4',1200,383,'Entrance arch'],
        ['manyatta_5',758,326,'Lounge seating under the tent'],
        ['manyatta_6',758,326,'Tent and garden lounge'],
        ['manyatta_7',761,506,'Photo booth corner'],
        ['manyatta_8',835,468,'Bar counter branding']
      ]
    }
  };
  window.MemoraGalleries=G;
  var d,img,cap,count,thumbs,cur,idx=0;
  function src(n){return '/img/'+n+'.webp?v=2'}
  function set(n){
    var p=cur.photos;idx=(n+p.length)%p.length;var ph=p[idx];
    img.srcset='/img/'+ph[0]+'-640.webp?v=2 640w, '+src(ph[0])+' 1200w, /img/'+ph[0]+'-2000.webp?v=2 2000w';
    img.src=src(ph[0]);img.width=ph[1];img.height=ph[2];img.alt=cur.title+': '+ph[3];
    cap.textContent=ph[3];count.textContent=(idx+1)+' / '+p.length;
    [].forEach.call(thumbs.children,function(b,i){b.setAttribute('aria-current',i===idx?'true':'false')});
  }
  function build(){
    d=document.createElement('dialog');d.className='gal';d.setAttribute('aria-labelledby','galTitle');
    d.innerHTML='<div class="gal-main"><img id="galImg" alt="" sizes="(max-width:900px) 100vw, 900px">'+
      '<button class="gal-nav gal-prev" type="button" aria-label="Previous photo">&#8249;</button>'+
      '<button class="gal-nav gal-next" type="button" aria-label="Next photo">&#8250;</button></div>'+
      '<div class="gal-side"><button class="gal-close" type="button">Close</button>'+
      '<p class="eyebrow" id="galTag"></p><h3 id="galTitle"></h3><p class="gal-text" id="galText"></p>'+
      '<dl><dt>Made</dt><dd id="galMade"></dd><dt>Role</dt><dd id="galRole"></dd></dl>'+
      '<p class="gal-cap"><span id="galCount"></span> <span id="galCap"></span></p>'+
      '<div class="gal-thumbs" id="galThumbs"></div></div>';
    document.body.appendChild(d);
    img=d.querySelector('#galImg');cap=d.querySelector('#galCap');count=d.querySelector('#galCount');thumbs=d.querySelector('#galThumbs');
    d.querySelector('.gal-prev').addEventListener('click',function(){set(idx-1)});
    d.querySelector('.gal-next').addEventListener('click',function(){set(idx+1)});
    d.querySelector('.gal-close').addEventListener('click',function(){d.close()});
    d.addEventListener('click',function(e){if(e.target===d)d.close()});
    d.addEventListener('keydown',function(e){if(e.key==='ArrowRight')set(idx+1);if(e.key==='ArrowLeft')set(idx-1)});
    var sx=null;img.addEventListener('touchstart',function(e){sx=e.touches[0].clientX},{passive:true});
    img.addEventListener('touchend',function(e){if(sx===null)return;var dx=e.changedTouches[0].clientX-sx;if(Math.abs(dx)>40)set(idx+(dx<0?1:-1));sx=null});
  }
  window.openGallery=function(id,start){
    cur=G[id];if(!cur)return;if(!d)build();
    d.querySelector('#galTag').textContent=cur.tag;d.querySelector('#galTitle').textContent=cur.title;
    d.querySelector('#galText').textContent=cur.text;d.querySelector('#galMade').textContent=cur.made;d.querySelector('#galRole').textContent=cur.role;
    thumbs.innerHTML='';
    cur.photos.forEach(function(ph,i){var b=document.createElement('button');b.type='button';b.setAttribute('aria-label','Photo '+(i+1)+': '+ph[3]);
      b.innerHTML='<img src="/img/'+ph[0]+'-640.webp?v=2" alt="" loading="lazy" width="'+ph[1]+'" height="'+ph[2]+'">';
      b.addEventListener('click',function(){set(i)});thumbs.appendChild(b)});
    set(start||0);
    if(d.showModal)d.showModal();else d.setAttribute('open','');
  };
  document.addEventListener('keydown',function(e){if((e.key==='Enter'||e.key===' ')&&e.target.matches&&e.target.matches('figure[data-gallery]')){e.preventDefault();window.openGallery(e.target.getAttribute('data-gallery'))}});
  document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('[data-gallery]');if(t){e.preventDefault();window.openGallery(t.getAttribute('data-gallery'),+(t.getAttribute('data-start')||0))}});
})();
