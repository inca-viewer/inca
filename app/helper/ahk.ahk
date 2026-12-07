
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
  #SingleInstance Off				; a second inca.exe is handled below (mutex): it only opens the browser, never a second Node
  #MaxHotkeysPerInterval 999			; allow fast spinning wheel
  inca := IncaRoot()				; inca.exe lives in the inca root (next to settings.ini); app\helper\ahk.ahk run uncompiled also works
  SetWorkingDir, %inca%

  Global config					; program settings
  Global inca					; inca root folder
  Global incaData				; inca\data (user data, logs)
  Global incaTab				; browser tab title/folder only when tab open and active
  Global volume
  Global volEp					; cached IAudioEndpointVolume (0 = use SoundSet)
  Global volUseSound				; 1 = Core Audio did not stick: SoundSet for the rest of this run
  Global volLogN				; VolSet log count (first 30, plus failures)
  Global click					; mouse click type
  Global lastClick
  Global gesture
  Global timer					; click down timer
  Global xRef					; current mouse position
  Global yRef
  Global command				; java message commands to this program
  Global value					; message 1st value (selected is 2nd value)
  Global address				; message 3rd value (can be extended eg. ,,,)
  Global longClick
  Global fullscreen
  Global ctime					; last current time
  Global server := "http://localhost:3000/"
  Global nodeUrl := "http://127.0.0.1:3000/"		; inca.exe -> Node requests only (page urls keep localhost)
  Global ahkOut					; reply to Node for the message Messages() is running (was out.txt)
  Global nodePid := 0				; the Node this inca.exe started (0 = it was already running)


  ; inca.exe is the one launcher. Double-click it: it starts Node hidden (when nothing answers on port 3000), Node opens the
  ; browser, and this program is the input helper (mouse hooks, gestures, wheel, tray). A second inca.exe only opens the browser.
  ; `inca.exe helper` (old Node --launch path) is still accepted: it never starts Node.
  if 1 = helper
    helperArg := 1
  DllCall("CreateMutex", "Ptr", 0, "Int", 0, "Str", "Local\IncaLauncher", "Ptr")
  if (!helperArg && A_LastError = 183)		; ERROR_ALREADY_EXISTS: Inca is already running
    {
    OpenInca()
    ExitApp
    }
  if !helperArg
    {
    if NodeUp()
      OpenInca()				; Node already running (not ours): just show Inca
    else StartNode()
    }
  TrayMenu()

  initialize()				; overlays, settings, clock, volume
  if WinExist("ahk_exe chrome.exe")
    WinActivate, ahk_exe chrome.exe	; leftover Firefox must not come to the front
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
  return



  ^Esc up::
    Gosub, ExitInca
    return

  TrayOpen:
    OpenInca()
    return

  TraySettings:
    Run, %server%setup
    return

  ExitInca:					; Ctrl+Esc and the tray Exit: stop Node, then this program
    VolAwake(0)
    VolRelease()
    if nodePid
      Process, Close, %nodePid%			; the Node this program started
    else Process, Close, node.exe		; started elsewhere (old inca.vbs / --launch): as Ctrl+Esc always did
    ExitApp
    return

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
      {
      if Setting("NotepadBack")
        Send, {Esc}^s^{F4}
      else send, {XButton1}
      }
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
      }
    return incaTab
    }


  Messages(input)							; AhkLink from Node: "#command#value#selected#address" - only CutCopyPaste (text) and Osk are left here
    {
    array := StrSplit(input, "#")
    command := array[2]
    value := array[3]
    address := array[5]
    if (command == "CutCopyPaste")
      CutCopyPaste()
    else if (command == "Osk")
      OskCmd()
    if (command != "Osk")
      AhkReply("done")						; OskCmd answers for itself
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
          {
          yt := NodeAsk("yt-dlp", ClipBoard)				; Phase 9: always Node
          if InStr(yt, "toast|")
            PopUp(SubStr(yt, InStr(yt, "|") + 1), 1500, 0, 0)		; downloading / failed (over any tab)
          }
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
      PopUp(address, 1500, 0, 0)					; show the term at once (works over any tab; page toast cannot)
      SearchNode(address)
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


  PopUp(message, time, x, y)					; helper-only: search term / yt-dlp over any tab (page toasts stay in java.js)
    {
    MouseGetPos, xp, yp
    yp -= 132
    xp -= 99
    if (x || y)
      xp := A_ScreenWidth * x, yp :=  A_ScreenHeight * y
    Gui PopUp:Destroy
    Gui PopUp:+lastfound +AlwaysOnTop -Caption +ToolWindow
    Gui PopUp:Color, Black
    Gui PopUp:Font, s16 cRed, Segoe UI
    Gui PopUp:Add, Text,, %message%
    Gui PopUp:Show, x%xp% y%yp% NA
    WinSet, TransColor, 0 255
    if (time <= 0)
      time := 1500
    SetTimer, PopUpHide, % -time
    }

  PopUpHide:
    Gui PopUp:Cancel
    return


  SearchNode(term)							; highlight-search: same POST as the page's search box (#SearchBox), then open the result tab
    {
    reply := NodePost("#SearchBox###" . term, incaTab ? incaTab : "Downloads", 1, 1)
    if (SubStr(reply, 1, 5) != "open|")
      return
    tab := SubStr(reply, 6)
    htm = %server%%inca%\cache\html\%tab%.htm
    StringReplace, htm, htm, \,/, All
    run, %htm%
    sleep 200
    WinActivate, ahk_exe chrome.exe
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
    VolSet(volume)
    return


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


  IncaRoot()								; inca.exe in the root, or ahk.ahk in inca\app\helper
    {
    if FileExist(A_ScriptDir . "\app\server.js")
      return A_ScriptDir
    SplitPath, A_ScriptDir,, appDir
    SplitPath, appDir,, root
    return root
    }


  NodeUp()								; does anything answer on port 3000? (any http reply, an unknown path is fine)
    {
    try
      {
      http := ComObjCreate("WinHttp.WinHttpRequest.5.1")
      http.Open("GET", nodeUrl . "ping", false)
      http.SetProxy(1)
      http.SetTimeouts(500, 500, 1000, 2000)
      http.Send()
      return true
      }
    return false
    }


  StartNode()								; same as inca.vbs: app\tools\node\node.exe, else node from PATH; hidden, from the inca root
    {
    Global
    node = %inca%\app\tools\node\node.exe
    if FileExist(node)
      cmd = "%node%" "%inca%\app\server.js" --launch --no-helper
    else cmd = node "%inca%\app\server.js" --launch --no-helper	; --no-helper: this program is the helper
    Run, %cmd%, %inca%, Hide UseErrorLevel, nodePid
    if ErrorLevel
      {
      nodePid := 0
      MsgBox, 16, Inca, Could not start Node.`n`nPut node.exe in app\tools\node or install Node.js, then start inca.exe again.
      ExitApp
      }
    }


  OpenInca()								; show an open Inca tab in Chrome, else open the start page
    {
    Global
    SetTitleMatchMode, 2
    if WinExist("Inca - ahk_exe chrome.exe")
      WinActivate
    else Run, %server%
    }


  TrayMenu()
    {
    Menu, Tray, NoStandard
    Menu, Tray, Add, Open Inca, TrayOpen
    Menu, Tray, Add, Settings, TraySettings
    Menu, Tray, Add
    Menu, Tray, Add, Exit, ExitInca
    Menu, Tray, Default, Open Inca
    Menu, Tray, Tip, Inca
    icon := IncaRoot() . "\data\icons\inca.ico"
    if FileExist(icon)
      Menu, Tray, Icon, %icon%
    }


  LoadSettings()
    {
    Global
    inca := IncaRoot()
    incaData := inca . "\data"						; logs
    iniFile = %inca%\settings.ini
    IfNotExist, %iniFile%
      iniFile = %inca%\ini.ini
    IniRead,config,%iniFile%,Settings,config
    }


  Setting(key)
    {
    Loop, Parse, config, `|
      if InStr(StrSplit(A_LoopField, "/").1, key)
        return StrSplit(A_LoopField, "/").2
    }


  DwmPad(hwnd)							; invisible left/right DWM border, so WinMove width stays stable
    {
    WinGetPos, x,, w,, ahk_id %hwnd%
    VarSetCapacity(rect, 16, 0)
    if DllCall("dwmapi\DwmGetWindowAttribute", "Ptr", hwnd, "UInt", 9, "Ptr", &rect, "UInt", 16)
      return Round(7 * A_ScreenDPI / 96)			; DWMWA_EXTENDED_FRAME_BOUNDS unavailable: 7px at 96 DPI
    padL := NumGet(rect, 0, "Int") - x
    padR := x + w - NumGet(rect, 8, "Int")
    pad := padL > padR ? padL : padR
    return pad < 0 ? 0 : pad
    }

  VolHx(n)							; HRESULT / pointer as hex for volume.log
    {
    return Format("0x{:08X}", n)
    }


  VolLog(msg)						; data\volume.log (rewritten at the first line of each run)
    {
    Global incaData
    static file := ""
    if (file = "")
      {
      file := (incaData ? incaData : A_ScriptDir) . "\volume.log"
      FileDelete, %file%
      }
    FormatTime, now,, yyyy-MM-dd HH:mm:ss
    FileAppend, %now%  %msg%`r`n, %file%, UTF-8-RAW
    }


  VolInit()							; cache IAudioEndpointVolume for the default render device
    {
    Global volEp
    VolRelease()
    enum := 0
    try
      enum := ComObjCreate("{BCDE0395-E52F-467C-8E3D-C4579291692E}", "{A95664D2-9614-4F35-A746-DE8DB63617E6}")
    catch
      {
      VolLog("init ComObjCreate threw")
      return
      }
    if !enum
      {
      VolLog("init ComObjCreate returned 0")
      return
      }
    device := 0
    hr := DllCall(NumGet(NumGet(enum+0, "Ptr"), 4*A_PtrSize, "Ptr"), "Ptr", enum, "UInt", 0, "UInt", 0, "Ptr*", device, "UInt")	; eRender, eConsole (not eMultimedia: that can be a different device than the Windows flyout)
    if (hr != 0 || !device)
      {
      VolLog("init GetDefaultAudioEndpoint(eConsole) hr=" . VolHx(hr) . " device=" . VolHx(device) . " enum=" . VolHx(enum))
      ObjRelease(enum)
      return
      }
    VarSetCapacity(iid, 16, 0)
    hrIid := DllCall("ole32\CLSIDFromString", "WStr", "{5CDF2C82-841E-4546-9722-0CF74078229A}", "Ptr", &iid, "UInt")
    ep := 0
    hr := DllCall(NumGet(NumGet(device+0, "Ptr"), 3*A_PtrSize, "Ptr"), "Ptr", device, "Ptr", &iid, "UInt", 23, "Ptr", 0, "Ptr*", ep, "UInt")
    ObjRelease(device)
    ObjRelease(enum)
    if (hr != 0 || !ep)
      {
      VolLog("init Activate hr=" . VolHx(hr) . " CLSIDFromString=" . VolHx(hrIid) . " ep=" . VolHx(ep))
      return
      }
    volEp := ep
    level := -1
    hrG := DllCall(NumGet(NumGet(volEp+0, "Ptr"), 9*A_PtrSize, "Ptr"), "Ptr", volEp, "Float*", level, "UInt")
    VolLog("init ok eConsole enum/device/ep non-zero Activate=" . VolHx(hr) . " ep=" . VolHx(volEp) . " getHr=" . VolHx(hrG) . " level=" . (level * 100) . " ptr=" . A_PtrSize . " unicode=" . A_IsUnicode . " ver=" . A_AhkVersion)
    }


  VolRelease()
    {
    Global volEp
    if volEp
      ObjRelease(volEp)
    volEp := 0
    }


  VolSet(pct)						; 0-100, Core Audio, else SoundSet
    {
    Global volEp, volUseSound, volLogN
    if (pct < 0)
      pct := 0
    if (pct > 100)
      pct := 100
    if volUseSound
      {
      SoundSet, %pct%
      return
      }
    Loop, 2
      {
      if volEp
        {
        level := pct / 100
        hr := DllCall(NumGet(NumGet(volEp+0, "Ptr"), 7*A_PtrSize, "Ptr"), "Ptr", volEp, "Float", level, "Ptr", 0, "UInt")
        got := -1
        hrG := -1
        if (hr == 0)
          hrG := DllCall(NumGet(NumGet(volEp+0, "Ptr"), 9*A_PtrSize, "Ptr"), "Ptr", volEp, "Float*", got, "UInt")
        gotPct := got * 100
        if (hr == 0 && hrG == 0 && Abs(gotPct - pct) <= 1)
          {
          volLogN += 1
          if (volLogN <= 30)
            VolLog("set ok n=" . volLogN . " pct=" . pct . " hr=" . VolHx(hr) . " read=" . gotPct)
          return
          }
        if (hr == 0 && hrG == 0)
          {
          volUseSound := 1
          VolLog("set readback mismatch pct=" . pct . " hr=" . VolHx(hr) . " read=" . gotPct . "  - SoundSet for the rest of this run")
          SoundSet, %pct%
          return
          }
        VolLog("set fail pct=" . pct . " hr=" . VolHx(hr) . " getHr=" . VolHx(hrG) . " read=" . gotPct . " ep=" . VolHx(volEp) . " try=" . A_Index)
        }
      if (A_Index = 1)
        VolInit()
      }
    VolLog("set fallback SoundSet pct=" . pct)
    SoundSet, %pct%
    }


  VolGet()
    {
    Global volEp
    Loop, 2
      {
      if volEp
        {
        level := 0
        hr := DllCall(NumGet(NumGet(volEp+0, "Ptr"), 9*A_PtrSize, "Ptr"), "Ptr", volEp, "Float*", level, "UInt")
        if (hr == 0)
          return level * 100
        VolLog("get fail hr=" . VolHx(hr) . " ep=" . VolHx(volEp) . " try=" . A_Index)
        }
      if (A_Index = 1)
        VolInit()
      }
    SoundGet, pct
    VolLog("get fallback SoundGet pct=" . pct)
    return pct
    }

  VolAwake(on := "")						; optional silent loop so the endpoint does not idle
    {
    Global inca
    DllCall("winmm\mciSendString", "Str", "close incaSilent", "Ptr", 0, "UInt", 0, "Ptr", 0)
    if (on = "")
      {
      on := Setting("AudioAwake")
      if (on = "")
        on := 1					; no saved token: default on
      }
    if !on
      return
    wav := inca . "\app\helper\silent.wav"
    if !FileExist(wav)
      return
    DllCall("winmm\mciSendString", "Str", "open """ . wav . """ type mpegvideo alias incaSilent", "Ptr", 0, "UInt", 0, "Ptr", 0)
    DllCall("winmm\mciSendString", "Str", "play incaSilent repeat", "Ptr", 0, "UInt", 0, "Ptr", 0)
    }

  Initialize()
    {
    Global
    if InStr(Clipboard, "#")
      Clipboard =
    LoadSettings()
    CoordMode, Mouse, Screen
    Gui, background:+lastfound -Caption +ToolWindow -DPIScale
    Gui, background:Color, Black
    h := A_ScreenHeight - 1						; not exactly screen-sized: Windows treats an exact full-screen window as a fullscreen app and locks the taskbar on first launch
    Gui, background:Show, x0 y0 w%A_ScreenWidth% h%h% NA
    WinSet, Transparent, 0
    WinSet, ExStyle, +0x20
    WinSet, Bottom							; keep the black mask behind the browser; Node may not have opened Chrome yet
    IfWinExist, ahk_exe chrome.exe
      WinActivate, ahk_exe chrome.exe
    gui, vol: +lastfound -Caption +ToolWindow +AlwaysOnTop -DPIScale
    gui, vol: color, ffb6c1
    Gui Status:+lastfound +AlwaysOnTop -Caption +ToolWindow
    Gui Status:Color, Black
    Gui Status:Add, Text, vGuiSta w140 h35
    Gui Status: Show, Hide
    ix := A_screenWidth * Setting("Status Bar")/100
    iy := A_ScreenHeight * 0.95
    WinMove,,,ix,iy
    VolInit()
    volume := VolGet()
    VolAwake()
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


  NodeLog(what, ms, detail := "")					; timing line in data\logs\node-trace.log (send it if startup is slow)
    {
    FileAppend, %A_YYYY%-%A_MM%-%A_DD% %A_Hour%:%A_Min%:%A_Sec%.%A_MSec%`tahk`t%what%`t%ms%ms`t"%detail%"`r`n, %incaData%\logs\node-trace.log, UTF-8-RAW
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




  FastTimer:								; every 49mS
    GetBrowser()
    WinGetPos,wx,wy,w,h,a
    if (w == A_ScreenWidth)
      fullscreen := 1
    else fullscreen := 0
    if (Setting("EdgeAlign"))
      {
      y := A_ScreenHeight+16
      z := A_ScreenWidth-600
      if (!GetKeyState("LButton", "P"))
        IfWinActive, ahk_group Browsers
          {
          WinGet, hwnd, ID, A
          pad := DwmPad(hwnd)
          tx := -pad
          tw := A_ScreenWidth + 2 * pad
          if ((h <= A_ScreenHeight - 4 && h >= A_ScreenHeight - 120) || (wy == -2 && h == y))
            if (wx != tx || wy != -2 || w != tw || h != y)
              WinMove, ahk_id %hwnd%,, %tx%, -2, %tw%, %y%
          }
      IfWinActive, Notepad
        if (wx != 622 || wy != -2 || w != z || h != y)
          WinMove, ahk_class Notepad,, 622, -2, %z%, %y%
      }
    AhkLink()							; Phase 9: always poll Node over http (no node-cmds.txt line)
    Gui, background:+LastFound
    Gui, background:Color, Black
    if (incaTab && !fullscreen && !WinActive("ahk_exe chrome.exe") && !maskFixed && WinExist("ahk_exe chrome.exe"))
      {
      maskFixed := 1
      WinActivate, ahk_exe chrome.exe			; startup: Chrome opened by Node is not foreground yet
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

