/* Offline artwork. All coordinates are in the viewBox, independent of screen size. */
function glacierView() {
  const ridge = (d, color) => '<path d="'+d+'" fill="'+color+'"/>';
  // Fixed positions keep the two skies stable through resizes and repaints.
  const stars=Array.from({length:69},(_,i)=>{
    const x=373+(i*347)%626, y=19+(i*229)%105;
    const radius=0.55+0.3*(i%4);
    return '<circle cx="'+x+'" cy="'+y+'" r="'+radius+'" opacity="'+(.4+i%5*.1)+'"/>';
  }).join('');
  let trees='';
  for(let i=0;i<98;i++){
    const x=510+i*5, y=230-Math.pow(i/97,2.32)*99;
    const a=(.22+.84*i/98)*(.45+Math.abs(Math.sin(i*226.2))*.74);
    trees+='<path d="M0 0l-10 1 5-10-3 2 5-12h-2l5-16 5 16H3L8-7 5-9 10 1Z" fill="'+(i%3===0?'var(--ice-17,#2c65b6)':'var(--ice-16,#2457ab)')+'" transform="translate('+x+' '+y+') scale('+a+')"/>';
  }
  return '<svg class="glacier-scene" viewBox="0 0 1000 250" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">'+
   '<defs><linearGradient id="sky" x1=".05" y1="1" x2=".85" y2="0"><stop stop-color="var(--ice-0,#edf5ff)"/><stop offset=".46" stop-color="var(--ice-1,#dceeff)"/><stop offset="1" stop-color="var(--ice-2,#99c4ff)"/></linearGradient>'+
   '<linearGradient id="water" x1="0" y1="1" x2="0" y2="0"><stop stop-color="var(--ice-3,#549df7)"/><stop offset="1" stop-color="var(--ice-4,#c9f1ff)"/></linearGradient>'+
   '<linearGradient id="haze"><stop stop-color="var(--ice-5,#e3f1ff)"/><stop offset=".25" stop-color="var(--ice-5,#e3f1ff)" stop-opacity=".95"/><stop offset=".59" stop-color="var(--ice-5,#e3f1ff)" stop-opacity="0"/></linearGradient>'+
   '<linearGradient id="aurora" x1="0" y1=".6" x2=".17" y2="1"><stop stop-color="#69e3ff" stop-opacity="0"/><stop offset=".7" stop-color="#72ffdf" stop-opacity=".47"/><stop offset="1" stop-color="#50d4df" stop-opacity="0"/></linearGradient></defs>'+
   '<path d="M0 0h1000v250H0z" fill="url(#sky)"/><circle class="glacier-day" cx="740" cy="84" r="49" fill="#fffbeb"/>'+
   '<g class="glacier-night"><g fill="#ddfbff">'+stars+'</g>'+
   '<path fill="url(#aurora)" d="M240 139C455 132 480 47 622 52S804 32 882 -54L974 -40C798 130 699 51 581 92S455 167 240 157Z"/>'+
   '<path fill="url(#aurora)" opacity=".63" d="M387 157C529 14 735 166 1014 -11L1020 34C804 172 639 79 387 157Z"/>'+
   '<circle cx="740" cy="84" r="55" fill="#9cf8fb" opacity=".12"/><circle cx="740" cy="84" r="41" fill="#defdff"/></g>'+
   '<path class="glacier-day" fill="#f4fbff" opacity=".76" d="M404 106h135q-7-8-21-8-18-16-43-1-16-9-30 5zM744 85h142l-18-5q-12-17-41-8-24-17-40 6zM860 33h109q-22-9-47-7-16-11-29 0z"/>'+
   ridge('M140 182 367 117 444 144 536 111 565 125 618 88 657 105 711 72 769 116 836 86 990 129V214H140Z','var(--ice-6,#9ec5f7)')+
   ridge('M244 178 401 149 461 160 552 94 618 151 676 115 730 151 841 30 896 89 914 77 1000 144V198H244Z','var(--ice-7,#6da3ef)')+
   ridge('M350 182 552 94 519 140 507 136 489 155Z M682 176 841 30 826 90 815 93 795 130 746 151Z M856 131 914 77 900 115 880 124Z','var(--ice-8,#f3faff)')+
   ridge('M841 30 863 76 850 65 857 93 840 79 825 105 833 68 808 94 763 120Z M552 94 577 117 563 113 562 123 547 113 536 123 520 118Z','var(--ice-9,#fff)')+
   ridge('M836 52 798 112 779 114 757 142 800 124 830 77Z M850 63 883 103 921 156 870 129Z M565 110 614 150 541 165Z','var(--ice-10,#b9d9fc)')+
   ridge('M331 172 438 163 539 135 577 152 598 133 649 159 720 126 772 151 921 107 1000 117V187H341Z','var(--ice-11,#6398dc)')+
   ridge('M370 181 534 145 566 165 627 156 708 178 739 161 807 148 925 80 1000 109V207H360Z','var(--ice-12,#4381da)')+
   ridge('M0 179 1000 179V250H0Z','url(#water)')+
   '<path fill="var(--ice-13,#cceaff)" d="M562 181h193l-66 13 35-4 30 4-104 8 49-7z"/>'+
   Array.from({length:16},(_,i)=>'<path stroke="var(--ice-14,#edfaff)" opacity=".68" stroke-width="'+(i%3+1)*.64+'" d="M'+(422+(i*141)%320)+' '+(186+i*4)+'h'+(11+(i*37)%119)+'"/>').join('')+
   ridge('M0 150 342 146 472 162 557 177 620 184 473 185 543 192 315 212H0Z','var(--ice-15,#3774c6)')+
   ridge('M545 237 650 220 724 212 780 196 867 175 935 153 1000 119V250H537Z','var(--ice-16,#2457ab)')+trees+
   ridge('M710 250 Q837 204 896 208T1000 172V250Z','var(--ice-18,#123e88)')+
   '<path d="M0 0h1000v250H0z" fill="url(#haze)"/>'+
   '<g transform="translate(548 51) rotate(-8)"><path d="M-146 36Q-72-8-63 28C-53 70-104 58-80 34Q-63 17 22 37" fill="none" stroke="var(--ice-19,#567fc6)" stroke-width="1.5" stroke-dasharray="4 5"/><path d="M0 20 85 1 36 56 32 35Z" fill="#eaffff"/><path d="M32 35 85 1 42 41 36 56Z" fill="var(--ice-20,#477be9)"/><path d="M42 41 85 1 61 53Z" fill="var(--ice-21,#f6faff)"/></g></svg>';
}
const GLACIER_SCENE=glacierView();
function quickDrawing(id) {
  const sheet = (x,y,a,fill,lines) => '<g transform="translate('+x+' '+y+') rotate('+a+' 23 26)"><rect width="43" height="55" rx="5" fill="'+fill+'" stroke="currentColor" stroke-opacity=".3"/><path d="M9 14h23M9 21h24M9 28h16" stroke="'+lines+'" stroke-width="2.5" stroke-linecap="round"/></g>';
  const item = {
    merge:sheet(18,17,-15,'currentColor','#fff')+sheet(43,21,12,'#fff','currentColor')+'<circle cx="75" cy="64" r="13" fill="currentColor"/><path d="M75 58v12m-6-6h12" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/>',
    edit:sheet(20,16,-9,'#fff','currentColor')+'<g transform="translate(65 12) rotate(28 8 23)"><rect x="1" y="4" width="15" height="49" rx="4" fill="currentColor"/><path fill="#ffcd86" d="M1 51h15L8 66Z"/><path fill="#343046" d="m5 59 3 7 4-7Z"/><path stroke="#fff" stroke-width="2" d="M2 14h13m-8 5v27"/></g>',
    sign:sheet(21,14,-7,'#fff','currentColor')+'<path d="M15 71q19-30 26-27T25 68t15-8 3 9q20-18 22-10t17-1" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M53 49 78 10l9 7-29 35-9 5z" fill="currentColor"/><path d="m71 20 8 6" stroke="#fff" stroke-width="2"/>',
    compress:sheet(27,19,0,'#fff','currentColor')+'<path d="M18 27h61M18 63h61" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M48 5v14l-6-6m6 6 6-6M48 84V70l-6 6m6-6 6 6" fill="none" stroke="currentColor" stroke-width="3.3" stroke-linejoin="round" stroke-linecap="round"/>',
    scan:sheet(27,17,5,'#fff','currentColor')+'<path d="M17 29V15h14m34 0h14v14m0 28v15H65m-34 0H17V58M9 45h77" stroke="currentColor" stroke-width="3.8" stroke-linejoin="round" stroke-linecap="round" fill="none"/>'
  };
  return '<svg viewBox="0 0 96 88" aria-hidden="true">'+item[id]+'</svg>';
}
