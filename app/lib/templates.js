// HTML templates for the Inca page. %name% is replaced by fillTemplate() in render.js (missing values become '').
// Whitespace between tags is free to change, but keep it where there is some and add none where there is none
// (inline elements such as the ribbon links would move). Text inside <textarea> is kept exactly.

// The first line is the tab's settings comment, read by Node for the page identity (server.js withPrefs strips it before the browser gets the page): it must stay first and on one line.
const HEADER = `<!-- sort=%sort%|toggles=%toggles%|listView=%listView%|playlist=%playlist%|path=%path%|searchPath=%searchPath%|searchTerm=%searchTerm%|subfolders=%subfolders%|defPause=%defPause% -->
<!doctype html>
<html>
<head>
<meta charset="UTF-8">
<title>Inca - %title%</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" href="/favicon.png">
<link rel="stylesheet" href="%server%%inca%/css.css">
%musicCss%</head>

`;

const BODY = `<body id='myBody' class='myBody%musicClass%%topClass%' data-sort="%sort%" data-toggles="%toggles%" data-lit="%lit%" onload="myBody.style.opacity=1; globals(); panelOpen('%scroll%')">

<div id="editor">
  <div id="ribbon">
    <span id="edPause" style="position:absolute;left:5px;color:red;transition:0.3s"></span>
    <div id="media-header" class="dropdown">
      <div class="header"></div>
      <div class="dropdown-content"><div>No media</div></div>
    </div>
    <div id="search-header">
      <input type="text" id="caption-search-input" placeholder="&#x1F50D;&#xFE0E;" autocomplete="off">
      <span id="search-match-count"></span>
    </div>
    <div id='myCancel' onmouseout="this.innerHTML='&#x2715;'" class="dropdown-header">&#8978;</div>
  </div>
  <div id="viewport" class="caption-viewport"></div>
</div>

<video id='myPic' class='pic' muted onwheel='wheelEvent(event)' onmouseout='thumb.pause()'></video>
<div id="myPlayerWrap" class="player-wrap">
<video id="myPlayer" class='player' type="video/mp4" muted onwheel='wheelEvent(event)'></video></div>
<div id='mySeek' class='seekbar'><span id='myDur'></span></div>
<span id='mySelected' class='selected'></span>
<div id='myContent' class='mycontent' onwheel='if (mouseDown) wheelEvent(event)'>
  <div id='myView' class='myview'>
%mediaList%</div></div>

<div id="myNav" class="context">
  <div id="myNavTitle" class="nav-title"></div>
  <div class="menu main">
    <div class="nav-grid2"><a id="myDelete">Delete</a><a id="mySelect">Select</a></div>
    <div class="nav-grid"><a id="myFavorite">fav</a><a id="myMute">mute</a><a id="myPause">pause</a><a id="myCut">cut</a><a id="myCopy">copy</a><a id="myPaste">paste</a></div>
    <div class="nav-grid"><a id="myMp4">mp4</a><a id="myMp3">mp3</a><a id="myJpg">jpg</a><a id="mySrt">srt</a><a id="myJoin">join</a><a id="myIndex">index</a></div>
    <div class="nav-grid"><a id="mySpeed"></a><a id="mySkinny"></a><a id="myPitch">Pitch</a><a id="myCue">Cue</a><a id="myCap">Caption</a><a id='myClone'>new clone</a><a id='myLoudnorm'>fix volume</a><a id="myFlip">Flip</a><a></a></div>
  </div>
  <div class="menu editor">
    <div class="nav-grid"><a data-act="myCut">cut</a><a data-act="myCopy">copy</a><a data-act="myPaste">paste</a></div>
    <div class="nav-grid2"><a id='myBookmark'>Bookmark</a><a id='myRate'>Speed</a><a id='myVol'>Volume</a><a id='myDelay'>Delay</a></div>
    <div class="nav-grid2"><a id='myChatterbox'>Chatterbox</a><a id='myKitten'>Kitten</a><a id='myQwen'>Qwen</a><a id='myZonos'>Zonos</a></div>
    <div class="nav-grid2 sub-grid">
      <div class="subcell">
        <a id="myVoiceHeader" style="color:pink">voice:</a>
        <div id="voiceSub" class="submenu"></div>
      </div>
      <div class="subcell">
        <a id='myEmotion'>Emotion</a>
        <div id='emotionSub' class='submenu'>
          <a data-tag='crying'>crying</a>
          <a data-tag='fear'>fear</a>
          <a data-tag='angry'>angry</a>
          <a data-tag='surprised'>surprised</a>
          <a data-tag='whispering'>whispering</a>
          <a data-tag='sarcastic'>sarcastic</a>
          <a data-tag='happy'>happy</a>
          <a data-tag='dramatic'>dramatic</a>
          <hr class='sub-div'>
          <a data-tag='clear throat'>clear throat</a>
          <a data-tag='sniff'>sniff</a>
          <a data-tag='groan'>groan</a>
          <a data-tag='shush'>shush</a>
          <a data-tag='gasp'>gasp</a>
          <a data-tag='cough'>cough</a>
          <a data-tag='sigh'>sigh</a>
          <a data-tag='chuckle'>chuckle</a>
          <a data-tag='laugh'>laugh</a>
        </div>
      </div>
    </div>
  </div>
</div>

<div id='myMenu'>
  <div id='z1' class='fade'></div><div id='z2' class='fade'></div>
  <div id='myPanel' class='myPanel' data-music="%pdMusic%" data-sub="%pdSub%" data-fol="%pdFol%" data-fav="%pdFav%" data-search="%pdSearch%" data-cur="%pdCur%" data-term="%pdTerm%"><div class='panel'><div class='innerPanel'></div></div>

  <div id='myRibbon1'>
    <a id='myBack' onmousedown='event.button==0 && window.history.back()'>&#129028;</a>
    <a id='myMusic' onwheel="wheelEvent(event)" onmousedown="inca('Path','','','musichome')">&#x266B;</a>
    <a id='mySub' onwheel="wheelEvent(event)" onmousedown="inca('Recurse')">%subs%</a>
    <a id='myFol' onwheel="wheelEvent(event)" onmousedown="inca('Path','','','folhome')">&#x1F4BB;&#xFE0E;</a>
    <a id='myFav' onwheel="wheelEvent(event)" onmousedown="inca('Path','','','favhome')">&#10084;</a>
    <a id='mySearch' onwheel="wheelEvent(event)" onmousedown="myInput.value.trim() && inca('SearchBox','','',myInput.value)">&#x1F50D;&#xFE0E;</a>
    <input id='myInput' class='searchbox' type='search' autocomplete='off' placeholder='%heading%' value='%st%' onmousedown="if (this.selectionEnd-this.selectionStart==this.value.length) this.setSelectionRange(0,0)" onclick="if (this.value=='%st%' && this.selectionStart==this.selectionEnd) {this.value='%lastSearch%'; this.select()}" onmouseover="overText=1; this.focus()" onmouseout='overText=0'>
    <a id='Add' onmousedown="inca('Add','','',myInput.value)">%add%</a>
    <a id='myList'>%listSize%</a>
  </div>

  <div id='myRibbon2' class='ribbon' style='width: 100%; background:#ffc0cb06' onwheel="wheelEvent(event)">
    <a id='myWidth' style='padding-left: 2em; width: 2.6em'>|&harr;|</a>
    <a id='myThumbs' style='width: 2.6em'><svg width="0.9em" height="0.9em" viewBox="0 0 24 24" fill="currentColor" style="pointer-events:none"><path d="M0 0h10v10H0zM14 0h10v10H14zM0 14h10v10H0zM14 14h10v10H14z"/></svg></a>
    <a id='myPlaylist' onmousedown="inca('Playlist')">%pl%</a>
    <a id='myDate' style='width: 3.5em' onmousedown="inca('Date', filt)">Date</a>
    <a id='myLength' style='width: 5em' onmousedown="inca('Length', filt)">Length</a>
    <a id='mySize' style='width: 3.5em' onmousedown="inca('Size', filt)">Size</a>
    <a id='myType' style='width: 3.5em' onmousedown="inca('Type', filt)">%type%</a>
    <a id='myShuffle' onmousedown="inca('Shuffle')">Shuffle</a>
    <a id='myAlpha' onmousedown="inca('Alpha', filt)">Alpha</a>
    <a style='width: 2.5em'></a>
    <a id='mySpeed2' style='width: 1em; color: red; translate:-1em 0.1em'></a>
    <a id='myPause2' style='width: 1em; color: red'></a>
    <a id='myMute2' style='width: 1em; color: red'></a>
    <a id='myPitch2' style='width: 1em; color: red'></a>
    <span style='display: flex; gap: 10px; flex-shrink: 0'><a id='myInca' style='width: auto'>&#9881;&#xFE0E;</a><a id='myHelp' style='width: auto'>?</a></span>
  </div></div></div>

  <a style='width: 1.5em'></a></div></div></div>

<div id='myMask' class="mask" onwheel="wheelEvent(event)"></div>

`;

// incaPage: the page state and prefs java.js's globals() reads (JSON, not run; filled in by render.js, '<' escaped).
const SCRIPTS = `<script id='incaPage' type='application/json'>%pageData%</script>
<script src="%server%%inca%/cache/apps/pitch.js"></script>
<script src="%server%%inca%/cache/apps/osk.js"></script>
<script src="%server%%inca%/java.js"></script>
%musicScript%`;

// One media entry in list view. The text after <textarea> (a newline, which the browser drops, then a space) is kept as it was.
const ROW = `<div id='entry%j%' class='entry-row' data-params='%type%,%start%,%dur%,%size%' onmouseenter='if (gesture) sel(%j%)' onmouseover='Param(%j%); thumb%j%.style.opacity=1'
 onmouseout="thumb%j%.style.opacity=0"><div class="thumb-wrap"><video id='thumb%j%' class='thumb2' onwheel='if (zoom > 1) wheelEvent(event)'
 %poster% preload=%preload% muted loop disableRemotePlayback type="video/mp4"></video><video id="vid%j%" style='display: none'
 src=%src% preload='none' type='video/mp4'></video>
 </div><div>%j%</div><div>%size%</div><div>%ext%</div><div>%date%</div><div>%durT%</div><div id='myFavicon%j%' class='favicon %favj%' style='position: relative; text-align: right; translate:1.6em 0.4em'>%favicon%</div><div class='title-cell'><textarea id="title%j%" class='title' style='top:0.1em' autocomplete='off' onmouseenter='Param(%j%)'>%media_s%</textarea></div>%fo%</div>
 %caption%<span id='cues%j%' style='display: none'>%cues%</span>

`;

// One media entry in grid (thumbnail) view.
const GRID = `<div id="entry%j%" class='entry' data-params='%type%,%start%,%dur%,%size%'>
 <span id='myFavicon%j%' onmouseenter='Param(%j%)' class='favicon %favj%'>%favicon%</span>
 <textarea id='title%j%' class='title' style='opacity:0.7' type='text'
 onmouseenter='Param(%j%)'>%media_s%</textarea>
 <div class="thumb-wrap">
 <video id="thumb%j%" class='thumb' onwheel='if (zoom > 1) wheelEvent(event)' onmouseenter="Param(%j%); if (gesture && !playing) sel(%j%)"
 onmouseout="thumb.pause()"
 %poster%
 preload=%preload% loop muted disableRemotePlayback type='video/mp4'></video></div>
 <video id="vid%j%" style='display: none' src=%src% preload='none' type='video/mp4'></video>%noIndex%
 <span id='cues%j%' style='display: none'>%cues%</span></div>
 %caption%
`;

// One track in the music view (music.js). Only the number, title, folder and length show; the hidden part keeps the
// ids java.js's Param() reads (thumb, vid, title, favicon, cues), so the context menu still knows the hovered track.
const MUSIC_ROW = `<div id='entry%j%' class='music-row' data-params='%type%,%start%,%dur%,%size%' data-m3u-start='%m3uStart%' data-src=%src%>
 <img class='mr-thumb' %posterSrc% alt="" draggable="false"><span class='mr-hide'><video id='thumb%j%' preload='none' muted></video><video id='vid%j%' preload='none'></video><textarea id='title%j%' tabindex='-1'>%media_s%</textarea><span id='myFavicon%j%' class='favicon %favj%'>%favicon%</span><span id='cues%j%'>%cues%</span></span>
 <span class='mr-num'>%j%</span><span class='mr-title'>%media_t%</span><span class='mr-fold'>%fold_t%</span><span class='mr-dur'>%durM%</span><span class='mr-cue'>%cueM%</span><span class='mr-pos'></span><span class='mr-eq'></span></div>
`;

module.exports = { HEADER, BODY, SCRIPTS, ROW, GRID, MUSIC_ROW };
