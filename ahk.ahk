
  ; Browser Based media explorer - server side


  #NoEnv
  #UseHook, On
  #InstallKeybdHook				; force both hooks so helper mode can swallow XButton1 / RButton
  #InstallMouseHook
  #MaxMem, 4095
  SetWinDelay, 0
  SetKeyDelay, 10
  SetBatchLines -1
  SetTitleMatchMode, 2
  GroupAdd, Browsers, ahk_exe chrome.exe	; supported browsers
  GroupAdd, Browsers, ahk_exe brave.exe
  GroupAdd, Browsers, ahk_exe msedge.exe
  GroupAdd, Browsers, ahk_exe opera.exe
  GroupAdd, Browsers, ahk_exe firefox.exe
  GroupAdd, Browsers, ahk_exe nightly.exe

  #WinActivateForce				; stops taskbar flashing up
  #SingleInstance force				; one program instance only
  #MaxHotkeysPerInterval 999			; allow fast spinning wheel
  SetWorkingDir, %A_ScriptDir%			; consistent start directory

  Global profile				; base user folder
  Global sortList				; eg. by date, size, alpha
  Global toggles				; eg. reverse
  Global config					; program settings
  Global fol					; folder list
  Global fav					; favorite playlists
  Global music					; music playlists
  Global search					; list of search words
  Global searchFolders				; default search locations
  Global indexFolders				; default search locations
  Global searchPath				; current search paths
  Global inca					; default folder path
  Global listId					; pointer to media
  Global listSize				; qty of media
  Global selected :=""				; selected files from web page
  Global searchTerm				; eg. all files with 'japan' in name
  Global lastSearch
  Global src					; current media file incl. path
  Global media					; media filename, no path or ext
  Global mediaPath
  Global type					; eg. video
  Global subfolders
  Global folder					; current folder name, no path
  Global path					; current folder path
  Global ext					; file extension
  Global incaTab				; browser tab title/folder only when tab open and active
  Global volume
  Global sort					; eg by date, dur, shuffle, size, alpha, ext...
  Global filt := 0				; secondary search filter eg. date, duration, Alpha letter
  Global click					; mouse click type
  Global lastClick
  Global gesture
  Global timer					; click down timer
  Global listView := 0				; list or thumb view
  Global playlist				; playlist - full path
  Global xRef					; current mouse position
  Global yRef
  Global command				; java message commands to this program
  Global value					; message 1st value (selected is 2nd value)
  Global address				; message 3rd value (can be extended eg. ,,,)
  Global skinny					; edited media width
  Global seek
  Global reload := 2
  Global browser				; current browser
  Global longClick
  Global fullscreen
  Global poster					; htm thumbnail
  Global mediaList				; html of media content
  Global index = 0				; scroll to index
  Global allFav					; all favorite shortcuts consolidated
  Global showSubs
  Global defPause = 0				; default pause
  Global dur					; media duration
  Global mute					; global mute
  Global start := 0				; default start time
  Global ctime					; last current time
  Global lastIndex := 0				; continuous scrolling
  Global server := "http://localhost:3000/"
  Global nodeUrl := "http://127.0.0.1:3000/"		; inca.exe -> Node requests only (page urls keep localhost)
  Global nodeList					; list rebuild asked of Node: 2 or 3
  Global transcoding				; media is being transcoded async
  Global ahkOut					; reply to Node for the message Messages() is running (was out.txt)


  ; Phase 10: this script is only the hook helper. Node (inca.vbs -> server.js --launch)
  ; already listens and has opened the start page. `inca.exe helper` is still accepted;
  ; with no argument this is also the helper (no Compile, no Node launch, no start-page open).
  if 1 = helper
    helperArg := 1

  initialize()				; overlays, settings, clock, volume
  if WinExist("ahk_exe chrome.exe")
    WinActivate, ahk_exe chrome.exe
  else WinActivate, ahk_group Browsers
  GetBrowser()					; incaTab detection
  NodeLog("helper-info", 0, "ver=" . A_AhkVersion . " path=" . A_AhkPath . " admin=" . A_IsAdmin . " compiled=" . A_IsCompiled . " ptr=" . A_PtrSize . " unicode=" . A_IsUnicode . " script=" . A_ScriptFullPath)
  WinGetTitle, helperTitle, A
  WinGet, helperProc, ProcessName, A
  NodeLog("helper-browser", 0, "incaTab=" . incaTab . " active=" . helperProc . " title=" . helperTitle . " browsers=" . (WinActive("ahk_group Browsers") ? "yes" : "no") . " hotkeys=global #UseHook On; suppress RButton XButton1 XButton1 up; pass ~LButton ~MButton ~WheelUp ~WheelDown; quit ^Esc up")
  if !A_IsCompiled					; compiled inca.exe / ahk.exe: keep the load-time stacked RButton
    {
    Hotkey, RButton, Off, UseErrorLevel
    offErr := ErrorLevel
    Hotkey, RButton, HelperRButton, UseErrorLevel
    downErr := ErrorLevel
    Hotkey, $RButton up, HelperRButtonUp, UseErrorLevel
    NodeLog("helper-rbutton-bind", 0, "uncompiled rebound offErr=" . offErr . " downErr=" . downErr . " upErr=" . ErrorLevel)
    }
  else NodeLog("helper-rbutton-bind", 0, "compiled=" . A_ScriptName . " keeping load-time RButton")
  SetTimer, FastTimer, 49			; every 49mS - process server requests
  SetTimer, SlowTimer, 499, -2		; check on youtube downloads
  return



  ^Esc up::
    Process, Close, node.exe
    ExitApp

  RButton::
  ~LButton::					; click events
  ~MButton::					; click events
    MouseDown()
    return

  ~WheelUp::Wheel(1)
  ~WheelDown::Wheel(-1)

  XButton1::					; Back button
    Critical
    longClick =
    lastClick =
    timer := A_TickCount + 350
    SetTimer, Timer_up, -350
    return
  Timer_up:					; long back key press
    IfWinActive, ahk_group Browsers
      send, ^w					; close tab
    else send, {F4}				; or close app
    return
  XButton1 up::
    SetTimer, Timer_up, Off
    if (A_TickCount > timer)			; longClick already done ^
      return
    IfWinExist, ahk_class OSKMainClass
      WinClose, ahk_class OSKMainClass		; close onscreen keyboard
    else if WinActive("ahk_class Notepad")
      Send, {Esc}^s^{F4}
    else if incaTab
      send, {F24}				; close java media player
    else send, {XButton1}
    sleep 100
    MouseGetPos,,, cur				; get window under cursor
    WinActivate, ahk_id %cur%
    return


  MouseDown()
    {
    Critical								; pause timed events
    longClick := gesture := 0
    timer := A_TickCount + 300						; set future timout 300mS
    MouseGetPos, xRef, yRef, winId, ctrl
    WinGet, ctrlList, ControlList, ahk_id %winId%
    StringReplace, click, A_ThisHotkey, ~,, All
    if (!fullscreen && ctrlList == "MozillaCompositorWindowClass1")	; firefox bookmarks dropdown
      send, {RButton}
    else if (winId != WinExist("ahk_class Shell_TrayWnd"))
      if (incaTab && click == "RButton" && (xRef > A_ScreenWidth -400 || yRef > 400 || fullscreen))
        send, {F22}							; tell browser Rbutton down
    lastClick := click
    loop
      {
      Gesture()
      if (A_TickCount > timer)
        {
        longClick = true
        Critical off							; allow timer interrupts
        }
      if (!gesture && click == "LButton")				; longClick for osk or file search
        Find()
      if (!GetKeyState("LButton", "P") && !GetKeyState("RButton", "P"))	; click up
        {
        if (click == "RButton")
          if (incaTab && (yRef > 400 || fullscreen) && yRef < A_ScreenHeight - 100)
            send, {F23}
          else if (!gesture && !longClick)
            send, {RButton}
        break
        }
      }
    click =
    }


  ProcessMessage()							; messages from java/browser html
    {
    if (command == "Path")
      Path()
    else if (command == "Search" || command == "SearchBox")		; Node builds the page (ShowPage)
      reload := 3
    else if (command == "CutCopyPaste")
      {
      CutCopyPaste()
      }
    else if (command == "Osk")
      OskCmd()
    }


  GetBrowser()
    {
    incaTab := ""
    IfWinActive, ahk_group Browsers
      {
      WinGetTitle, title, A
      title := RegExReplace(title, "i)\s*[\-\x{2013}\x{2014}]\s*(Mozilla Firefox|Nightly
      |Firefox Developer Edition|Google Chrome|Microsoft[\x{200B}\s]*Edge|Opera|Brave).*$")
      title := RegExReplace(title, "i)\s*[\-\x{2013}\x{2014}]\s*(Profile \d+|Personal|and \d+ more pages?).*$")
      title := RegExReplace(title, "[\s\-\x{2013}\x{2014}]+$", "")
      if RegExMatch(title, "^Inca - \s*(.+)$", m)
        incaTab := Trim(m1)
      if (folder != incaTab && incaTab != "")
        {
        subfolders := ""
        folder := incaTab
        GetTabSettings(1)
        }
      }
    return incaTab
    }


  Messages(input)							; check for messages from browser
    {
    selected =
    command =
    value =
    address =
    reload =
    type =
    src =
    ptr := 1
    index := 0
    serverTimout := A_TickCount
    if incaTab								; Node rendered this tab (filt in header) - reload its settings
      {
      FileReadLine, line, %inca%\cache\html\%incaTab%.htm, 1
      if InStr(line, "|filt=")
        {
        folder := incaTab
        subfolders := ""
        GetTabSettings(1)
        }
      }
    array := StrSplit(input,"#")
; tooltip %input%, 100							; for debug
    Loop % array.MaxIndex()/4
      {
      command := array[ptr+=1]
      value := array[ptr+=1]
      StringReplace, value, value, % Chr(0x1D307), #, All		; re insert # char
      selected := array[ptr+=1]
      address := array[ptr+=1]
      if (command=="Path" || command=="Search" || InStr(sortList, command))	; get top menu panel path
        {
        x := StrSplit(address,"|").2					; ptr from html top panel entry
        y := StrSplit(address,"|").1
        if (x && y == "subs")
          address := StrSplit(subfolders,"|")[x]			; uses ptr to get folder address
        else if (x && y == "fol")
          address := StrSplit(fol,"|")[x]
        else if (x && y == "fav")
          address := StrSplit(fav,"|")[x]
        else if (x && y == "music")
          address := StrSplit(music,"|")[x]
        else if (x && y == "search")
          address := StrSplit(search,"|")[x]
        if (lastClick == "RButton")					; RClick click over panel
          return
        }
      if selected
        getMedia(StrSplit(selected, ",").1)
      if !command
        continue
      else ProcessMessage()
      }
    if (reload == 2)
      nodeList := 2
    else if (reload == 3)
      nodeList := 3
    if reload
      ShowPage()
    longClick =
    if (!reload && command != "More" && command != "getVoices" && command != "createRef" && command != "addCue" && command != "Goto" && command != "Edited" && command != "Osk")	; these return data
      {
      AhkReply("done")						; the rest are commands, so allow server to close
      }
    }


  OskCmd()								; page asks to show / hide Windows osk.exe (clone-name input)
    {
    if (value == "close")
      {
      IfWinExist, ahk_class OSKMainClass
        WinClose, ahk_class OSKMainClass
      AhkReply("osk|off")
      return
      }
    if !Setting("osk")
      {
      AhkReply("osk|off")
      return
      }
    already := 0
    IfWinExist, ahk_class OSKMainClass
      already := 1
    else run, osk.exe
    SysGet, mon, MonitorWorkArea
    x := monLeft + 40
    y := monBottom - 360
    if InStr(address, ",")
      {
      x := StrSplit(address, ",").1
      y := StrSplit(address, ",").2
      }
    if (x < monLeft)
      x := monLeft
    if (y > monBottom - 180)
      y := monBottom - 360
    Loop, 100
      {
      sleep 5
      IfWinExist, ahk_class OSKMainClass
        WinMove, ahk_class OSKMainClass, , %x%, %y%
      }
    AhkReply(already ? "osk|already" : "osk|on")
    }


  Find()
    {
    if (!longClick && A_Cursor != "IBeam")
      {
      WinGetTitle title, A
      if InStr(title, "YouTube")					; see if youtube download request
        {
        clp := ClipBoard
        ClipBoard =
        ClipWait, 0.5
        if InStr(Clipboard, "https://youtu")
          NodeAsk("yt-dlp", ClipBoard)				; Phase 9: always Node
        ClipBoard := clp
        }
      return
      }
    if (!longClick || A_Cursor != "IBeam")
      return
    clp := Clipboard
    Clipboard =
    send, ^c
    sleep 24
    address := Clipboard
    if !incaTab
      {
      send, +{Right}
      sleep 24
      send, ^c
      sleep 24
      probe := Clipboard
      send, +{Left}
      if (StrLen(address) > 2 && StrLen(probe) <= 2)
        address :=
      }
    Clipboard := clp
    send, {Lbutton up}
    if (address && WinActive("ahk_group Browsers"))
      {
      if (command == "cancelFind" || StrLen(address) < 3)
        return
      click =
      reload := 2
      cmd = #SearchBox###%address%
      Messages(cmd)							; search for files matching text
      }
    else IfWinExist, ahk_class OSKMainClass
      return
    else if Setting("osk")						; open osk
      {
      MouseGetPos, x, y
      x-=440
      if (x>440)
        x-=100
      if (y < A_ScreenHeight/5)
        y+=150
      else y-=600
      if (!incaTab || yRef < 200)
        run, osk.exe
      Loop, 100
        {
        sleep 5
        IfWinExist, ahk_class OSKMainClass
          WinMove, ahk_class OSKMainClass, , %x%, %y%
        }
      }
    }


  Path()								; Node navigates and moves selected media; here only the long click (open)
    {
    IfNotExist, %address%
      return
    if (longClick && !selected)
      {
      send {LButton up}						; Phase 9: Node PathOpen already opened it
      return
      }
    reload := 3								; show folder size
    }


  CutCopyPaste()							; text only: Node handles selected media (cut, copy, paste of files)
    {
    if (value == "myCut")
      send, ^x
    if (value == "myCopy")
      {
      Clipboard =
      send, ^c
      Clipwait,0.1
      if !Clipboard
        send, ^a
      sleep 100
      send, ^c
      }
    if (value == "myPaste")
      send, ^v
    }


  GetTabSettings(all)							; from line 1 of .htm cache file
    {
    listView  := 0
    filt      := 0
    toggles   :=
    defPause  := 0
    sort      := "Shuffle"
    if (command == "SearchBox")
      sort := "Length"
    if playlist
      sort := "Playlist"
    FileReadLine, line, %inca%\cache\html\%folder%.htm, 1
    if (line && InStr(line, "<!--"))
      {
      line := RegExReplace(line, "^<!--\s*|\s*-->$", "")
      Loop, Parse, line, |
        {
        if RegExMatch(A_LoopField, "^\s*(\w+)=(.*)$", m)
          {
          key := m1
          val := m2
          lastKey := key
          if (key = "sort")
            sort := val
          else if (key = "toggles")
            toggles := val
          else if (key = "listView")
            listView := val
          else if (key = "defPause")
            defPause := val
          else if (key = "filt")					; only Node pages have filt
            filt := val
          else if (all)
            {
            if (key = "path" || key = "playlist" || key = "searchPath" || key = "subfolders")
              val := StrReplace(val, "/", "\")
            if (key = "playlist")
              playlist := val
            else if (key = "path")
              path := val
            else if (key = "searchPath")
              searchPath := val
            else if (key = "searchTerm")
              {
              searchTerm := val
              if searchTerm
                folder := searchTerm
              }
            else if (key = "subfolders")
              subfolders := val
            }
          }
        else if (all && lastKey = "searchPath")				; path list has | in it
          searchPath .= "|" . StrReplace(A_LoopField, "/", "\")
        else if (all && lastKey = "subfolders")
          subfolders .= "|" . StrReplace(A_LoopField, "/", "\")
        }
      }
    else if RegExMatch(path, "i)music|books|audio|text|pdf")
      listView := 1
    }


  Gesture()
    {
    MouseGetPos, x, y
    x -= xRef
    y -= yRef
    value := Abs(x) + Abs(y)
    if (value < 4)
      return
    if !gesture
      if (Abs(y) > Abs(x)+4)
        gesture := -1
      else gesture := 1
    MouseGetPos, xRef, yRef					; new ref
    if (click == "RButton")
      {
      if (xRef < 6)						; gesture at screen edges
        xRef := 9
      if (xRef > A_ScreenWidth - 6)
        xRef := A_ScreenWidth - 9
      if (xRef == 9 || xRef == A_ScreenWidth - 9)		; gesture at screen edges
        edge := 1
      MouseMove, % xRef, % yRef, 0
      }
    if (click == "RButton" && (gesture > 0 || !incaTab))
      {
      if (x > 0)
        dir := 1
      else dir = -1
      if x < 100
        volume += 1.4 * x / 20
      if edge
        volume += dir
      if (volume < 0)
        volume := 0
      if (volume > 100)
        volume := 100
      yv := A_ScreenHeight - 3
      xv := A_ScreenWidth * volume/100
      Gui, vol: show, x0 y%yv% w%xv% h3 NA
      showTime()
      SetTimer, volTimer, -1
      }
    }

  volTimer:
    SoundSet, volume
    return


  srtTime(in)
    {
    seconds := in
    hours := Floor(seconds / 3600)
    seconds -= hours * 3600
    minutes := Floor(seconds / 60)
    seconds -= minutes * 60
    ms := Round((seconds - Floor(seconds)) * 1000)
    seconds := Floor(seconds)
    return Format("{:02d}:{:02d}:{:02d},{:03d}", hours, minutes, seconds, ms)
    }


  DecodeExt(ex)
    {
    StringLower ex, ex
    if InStr("jpg png jpeg webp gif heic svg", ex)
      return "image"
    if InStr("mp4 wmv avi mov webm mpg mpeg flv divx mkv asf m4v mvb rmvb vob rm ts", ex)
      return "video"
    if InStr("mp3 m4a wma mid wav", ex)
      return "audio"
    if InStr("pdf txt rtf doc epub mobi htm html js css ini ahk vtt srt bat json", ex)
      return "document"
    if (ex == "m3u")
      return "m3u"
    }


  DetectMedia(input)
    {
    type =
    SplitPath, input,,mediaPath,ext,media
    stringlower, ext, ext
    type := DecodeExt(ext)
    src := input
    IfExist, %src%
      return type
    }


  getMedia(id)
    {
    if !id
      return
    FileReadLine, str, %inca%\cache\temp\%folder%.txt, id
    src := StrSplit(str, "/").2
    seek := Round(StrSplit(str, "/").4,1)
    if src
      return DetectMedia(src)
    }


  PopUp(message, time, x, y)					; Phase 9: user messages are on the page (java.js toast / GET /popup)
    {
    }


  AllFav()
    {
    FileDelete, %inca%\fav\all fav.m3u
    Loop, Files, %inca%\fav\*.m3u, FR					; create consolidated 'All' playlist
      if !InStr(A_LoopFileFullPath, "\History.m3u")
        {
        FileRead, str, %A_LoopFileFullPath%
        FileAppend, %str%, %inca%\fav\all fav.m3u, UTF-8
        }
    FileRead, allFav, %inca%\fav\all fav.m3u
    }


  showTime()
    {
    FormatTime, time,, h:mm
    x =
    if volume
      x := Round(volume)
    ctime := time
    Gui, Status:+lastfound
    WinSet, TransColor, 0 30
    Gui, Status:Font, s20 cWhite, Segoe UI
    GuiControl, Status:Font, GuiSta
    GuiControl, Status:, GuiSta, %time%  %x%
    Gui, Status: Show, NA
    }


  LoadSettings()
    {
    Global
    inca := A_ScriptDir
    EnvGet, profile, UserProfile
    sortList = Shuffle|Alpha|Length|Date|Size|Type|Reverse|Recurse|Video|Image|Audio|Fav|Playlist
    IniRead,config,%inca%\ini.ini,Settings,config
    IniRead,searchFolders,%inca%\ini.ini,Settings,searchFolders
    IniRead,indexFolders,%inca%\ini.ini,Settings,indexFolders
    IniRead,fol,%inca%\ini.ini,Settings,Fol
    IniRead,search,%inca%\ini.ini,Settings,Search
    IniRead,fav,%inca%\ini.ini,Settings,Fav
    IniRead,music,%inca%\ini.ini,Settings,Music
    StringReplace, fav, fav, |, |%inca%\, All
    fav = %inca%\%fav%
    StringReplace, music, music, |, |%inca%\, All
    music = %inca%\%music%
    fol = %profile%\Pictures\|%profile%\Downloads\|%fol%
    }


  Setting(key)
    {
    Loop, Parse, config, `|
      if InStr(StrSplit(A_LoopField, "/").1, key)
        return StrSplit(A_LoopField, "/").2
    }

  Initialize()
    {
    Global
    if InStr(Clipboard, "#")
      Clipboard =
    LoadSettings()
    AllFav()								; create ..\fav\all fav.m3u
    CoordMode, Mouse, Screen
    Gui, background:+lastfound -Caption +ToolWindow -DPIScale
    Gui, background:Color, Black
    Gui, background:Show, x0 y0 w%A_ScreenWidth% h%A_ScreenHeight% NA
    WinSet, Transparent, 0
    WinSet, ExStyle, +0x20
    WinSet, Bottom							; keep the black mask behind the browser Node already opened
    IfWinExist, ahk_group Browsers
      WinActivate, ahk_group Browsers
    gui, vol: +lastfound -Caption +ToolWindow +AlwaysOnTop -DPIScale
    gui, vol: color, ffb6c1
    Gui Status:+lastfound +AlwaysOnTop -Caption +ToolWindow
    Gui Status:Color, Black
    Gui Status:Add, Text, vGuiSta w140 h35
    Gui Status: Show, Hide
    ix := A_screenWidth * Setting("Status Bar")/100
    iy := A_ScreenHeight * 0.95
    WinMove,,,ix,iy
    SoundGet, volume
    }


  Wheel(dir)					; browser zoom
    {
    Critical off
    IfWinActive, ahk_group Browsers
      if (!incaTab && click && !gesture)
        {
        if (dir > 0)
          send, ^0
        else send, ^{+}
        sleep 200
        }
    }


  NodePost(input, fldr, long := 0, async := 0)			; POST to server.js (Node builds the page), return its reply
    {
    t0 := A_TickCount
    NodeLog("ahk-post", 0)
    Loop, 50
      {
      try
        {
        http := ComObjCreate("WinHttp.WinHttpRequest.5.1")
        http.Open("POST", nodeUrl . "generate-html", async ? true : false)
        http.SetProxy(1)						; direct, no proxy lookup
        http.SetTimeouts(2000, 2000, 60000, 120000)
        http.SetRequestHeader("Content-Type", "text/plain; charset=utf-8")
        http.SetRequestHeader("X-Inca-Folder", UriEncode(fldr))
        http.SetRequestHeader("X-Inca-Long", long ? "1" : "0")
        http.SetRequestHeader("X-Inca-Button", "1")
        http.SetRequestHeader("X-Inca-Open", "1")
        http.Send(input)
        if async							; Find: FastTimer shows the scan count meanwhile
          {
          limit := A_TickCount + 122000
          while (!http.WaitForResponse(0) && A_TickCount < limit)	; WinHttp has no ReadyState: 0 = just check, timers keep running
            sleep 50
          }
        reply := http.ResponseText
        NodeLog("node-reply", A_TickCount - t0)
        return RegExReplace(reply, "^\x{FEFF}+")
        }
      sleep 100
      }
    NodeLog("node-failed", A_TickCount - t0)
    }


  NodeLog(what, ms, detail := "")					; timing line in cache\apps\node-trace.log (send it if startup is slow)
    {
    FileAppend, %A_YYYY%-%A_MM%-%A_DD% %A_Hour%:%A_Min%:%A_Sec%.%A_MSec%`tahk`t%what%`t%ms%ms`t"%detail%"`r`n, %inca%\cache\apps\node-trace.log, UTF-8-RAW
    }


  NodeAsk(route, body)							; Phase 7b: short POST to Node (yt-dlp, AhkLink reply), its reply or ""
    {
    try
      {
      http := ComObjCreate("WinHttp.WinHttpRequest.5.1")
      http.Open("POST", nodeUrl . route, false)
      http.SetProxy(1)
      http.SetTimeouts(2000, 2000, 5000, 5000)
      http.SetRequestHeader("Content-Type", "text/plain; charset=utf-8")
      http.SetRequestHeader("X-Inca-Local", "1")
      http.Send(body)
      return http.ResponseText
      }
    return ""
    }


  AhkLink()								; Phase 7b: long poll Node for a message, run it, post back what it wrote
    {
    static req, input, id, retry := 0
    if (input == "" && !IsObject(req))					; start the next poll (Node answers within 20s)
      {
      if (A_TickCount < retry)
        return
      try
        {
        req := ComObjCreate("WinHttp.WinHttpRequest.5.1")
        req.Open("GET", nodeUrl . "ahk/poll", true)
        req.SetProxy(1)
        req.SetTimeouts(2000, 2000, 30000, 30000)
        req.SetRequestHeader("X-Inca-Local", "1")
        req.Send()
        }
      catch
        {
        req := ""
        retry := A_TickCount + 1000
        }
      return
      }
    if IsObject(req)
      {
      done := 0
      try
        done := req.WaitForResponse(0)					; 0 = only check, never block
      catch
        done := -2
      if !done
        return
      reply := ""
      if (done != -2)
        {
        try
          reply := req.ResponseText
        }
      req := ""
      p := InStr(reply, "|")
      if (done == -2 || !p)
        {
        if (done == -2)
          retry := A_TickCount + 1000					; Node not there: try again in 1s
        return
        }
      id := SubStr(reply, 1, p - 1)
      input := SubStr(reply, p + 1)
      }
    if !incaTab								; run it once an Inca tab is active
      return
    msg := input
    input := ""
    ahkOut := ""
    Messages(msg)
    NodeAsk("ahk/reply?id=" . id, ahkOut)				; the reply travels in the POST body, no files
    ahkOut := ""
    }


  AhkReply(text)								; what Messages() answers: replaces the old FileDelete + FileAppend out.txt
    {
    ahkOut := text
    }


  ShowPage()								; POST to Node, then open or refresh the result tab (Find / AhkLink; no title-wait)
    {
    if !nodeList
      nodeList := reload ? reload : 1
    nav := ((command == "Path" || command == "Search" || command == "SearchBox") && !selected)
    if nav								; new folder / search (Find)
      {
      msg := "#" . command . "#" . value . "#" . selected . "#" . address
      fld := incaTab ? incaTab : "Downloads"
      }
    else								; same tab again (file ops, Join, Ffmpeg)
      {
      msg := "#Rerender#" . nodeList . "##" . index
      fld := folder ? folder : "Downloads"
      }
    nodeList :=
    reply := NodePost(msg, fld, longClick, nav && command != "Path")
    if (SubStr(reply, 1, 5) != "open|")
      return
    folder := SubStr(reply, 6)
    htm = %server%%inca%\cache\html\%folder%.htm
    StringReplace, htm, htm, \,/, All
    ahkOut := ""
    if (!incaTab || !WinExist("ahk_group Browsers") || command == "SearchBox")
      {
      run, %htm%
      sleep 200
      WinActivate, ahk_group Browsers
      }
    else IfWinActive, ahk_group Browsers
      {
      if (incaTab == folder)
        send {F5}
      else AhkReply("address|" . htm)
      }
    incaTab := folder
    lastClick =
    }



  UriEncode(str)							; as encodeURIComponent in java.js
    {
    VarSetCapacity(buf, StrPut(str, "UTF-8"), 0)
    StrPut(str, &buf, "UTF-8")
    out := ""
    i := 0
    while (c := NumGet(buf, i++, "UChar"))
      {
      if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c = 45 || c = 46 || c = 95 || c = 126)
        out .= Chr(c)
      else out .= "%" . Format("{:02X}", c)
      }
    return out
    }


  TaskbarTop:								; first launch only: the taskbar stays blocked until the browser is minimised/restored (Keith: F11 or minimise fixes it), so do that once
    IfWinExist, ahk_group Browsers
      {
      WinMinimize, ahk_group Browsers
      Sleep, 150
      WinRestore, ahk_group Browsers
      WinActivate, ahk_group Browsers
      }
    return


  SlowTimer:								; every half second
    Critical Off
    x := Setting("Sleep Timer") * 60000
    if (volume > 0 && A_TimeIdlePhysical > x)
      {
      volume -= 0.2
      SoundSet, volume
      }
    return


  FastTimer:								; every 49mS
    GetBrowser()
    WinGetPos,wx,wy,w,h,a
    if (w == A_ScreenWidth)
      fullscreen := 1
    else fullscreen := 0
    if (Setting("Ambiance"))
      {
      y := A_ScreenHeight+16
      z := A_ScreenWidth-600
      if (!GetKeyState("LButton", "P"))
        IfWinActive, ahk_group Browsers
          if (h <= A_ScreenHeight - 4 && h >= A_ScreenHeight - 120)
            WinMove, ahk_group Browsers,, %wx%, -2, %w%, %y%
      IfWinActive, Notepad
        if (wx != 622)
          WinMove, ahk_class Notepad,, 622, -2, %z%, %y%
      }
    AhkLink()							; Phase 9: always poll Node over http (no node-cmds.txt line)
    Gui, background:+LastFound
    Gui, background:Color, Black
    if (incaTab && !fullscreen && !WinActive("ahk_group Browsers") && !maskFixed && WinExist("ahk_group Browsers"))
      {
      maskFixed := 1
      WinActivate, ahk_group Browsers			; startup: browser opened by Node is not foreground yet
      SetTimer, TaskbarTop, -1200			; the oversized browser makes Explorer drop the taskbar from topmost: put it back
      }
    if (incaTab && !fullscreen)
      {
      Gui, background:+LastFound
      WinSet, Bottom						; mask stays behind the browser
      }
    Gui, background:+LastFound
    if incaTab
      WinSet, Transparent, % Setting("Ambiance")
    else WinSet, Transparent, 0
    if (incaTab && fullscreen)
      WinSet, Top,,ahk_group Browsers
    FormatTime, time,, h:mm
    if (time != ctime)
      showTime()
    if (!click || gesture < 0)
      gui, vol: hide
    return

  HelperRButton:						; Phase 9 helper: log context, then the same MouseDown as main
    MouseGetPos, helperRx, helperRy
    NodeLog("helper-rbutton", 0, "down hotkey=" . A_ThisHotkey . " incaTab=" . incaTab . " fullscreen=" . fullscreen . " browsers=" . (WinActive("ahk_group Browsers") ? "yes" : "no") . " x=" . helperRx . " y=" . helperRy . " region=" . ((incaTab && (helperRx > A_ScreenWidth - 400 || helperRy > 400 || fullscreen)) ? "F22" : "pass"))
    MouseDown()
    return

  HelperRButtonUp:
    NodeLog("helper-rbutton", 0, "up swallowed incaTab=" . incaTab . " fullscreen=" . fullscreen)
    return

