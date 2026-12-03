
  ; Browser Based media explorer - server side


  #NoEnv
  #UseHook, On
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
  Global target					; folder path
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


  main:
    Compile()					; re-compile program
    initialize()				; sets environment then waits for mouse, key or clipboard events
    Process, Close, node.exe
    sleep 200
    FileDelete, %inca%\cache\apps\node-ready.txt		; Node writes it once it is listening
Run, "%inca%\cache\apps\node\node.exe" "%inca%\server.js", %inca%, Hide
    if AiReady()
      Run, cmd.exe /c cd /d "%inca%\cache\apps" && ai\ai-env.bat ai\inca_ai.py serve > "%inca%\cache\temp\chatterbox.log" 2>&1, , Hide
;    IfExist, %inca%\cache\apps\ai\qwen-ready
;      Run, cmd.exe /c cd /d "%inca%\cache\apps" && ai\ai-env.bat ai\inca_ai.py serve --engine qwen > "%inca%\cache\temp\qwen.log" 2>&1, , Hide
    IfExist, %inca%\cache\apps\ai\kitten-ready
      Run, cmd.exe /c cd /d "%inca%\cache\apps" && ai\ai-env.bat ai\inca_ai.py serve --engine kitten > "%inca%\cache\temp\kitten.log" 2>&1, , Hide
    sleep 94
    if WinExist("ahk_exe chrome.exe")
      WinActivate, ahk_exe chrome.exe
    else WinActivate, ahk_group Browsers
    path = %profile%\downloads\
    startPage = #Path###%path%			; default start page
    if GetBrowser()				; gets incaTab settings
      startPage = #Path###%path%
    if searchTerm
      startPage = #Search###%searchTerm%
    if playlist
      startPage = #Path###%playlist%
    Messages(startPage)				; opens browser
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
    PopUp(".",0,0,0)
    if (command == "addCue")						; update media cues skinny, rate
      addCue()
    else if (command == "Favorite")					; add media favorite to New.m3u
      Favorite()
    else if (command == "Delete")					; delete media
      Delete()
    else if (command == "Add" && address)				; add new search term
      Add()
    else if (command == "Ffmpeg")					; index folder (create thumbsheets)
      SetTimer, Ffmpeg, -10, -2						; run asynchromously
    else if (command == "Rename")					; rename media
      Rename()
    else if (command == "Notepad")					; open media cues in notepad
      Notepad()
    else if (command == "Path")
      Path()
    else if (command == "Search" || command == "SearchBox")		; Node builds the page (RenderPage)
      reload := 3
    else if (command == "newClone")
      newClone()
    else if (command == "loudNorm")
      Loudnorm()
    else if (command == "CutCopyPaste")
      {
      CutCopyPaste()
      PopUp(Chr(0x2713),400,0,0)
      }
    else if (command == "Export")
      {
      FileRecycle, %profile%\Downloads\%media%.txt
      FileAppend, %value%, %profile%\Downloads\%media%.txt, UTF-8
      PopUp(Chr(0x2713),600,0,0)
      }
    else if (command == "Settings")					; open inca source folder
      {
      Run, %inca%\
      sleep 400
      Winactivate, ahk_class CabinetWClass
      }									; open on screen keyboard
    else if (command == "Goto")						; add go to cue
      {
      FileAppend, `r`n%value%, %inca%\cache\cues\%media%.txt, UTF-8
      FileRead, updatedCues, %inca%\cache\cues\%media%.txt
      FileDelete, %inca%\cache\html\out.txt
      FileAppend, cues|%updatedCues%, %inca%\cache\html\out.txt, UTF-8
      }
    else if (command == "Move")						; move entry within playlist
      {
      MoveEntry()
      reload := 2
      index := value							; for scrollToIndex() in java
      }
    else if (command == "History")
      History()
    else if (command == "Mute")						; set default mute
      {
      config := RegExReplace(config, "Mute/[^|]*", "Mute/" . value)
      IniWrite, %config%, %inca%\ini.ini, Settings, config
      }
    else if (command == "Thumb")
      Index(src)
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
      CreateList(1)
    else if (reload == 3)
      CreateList(0)
    if reload
      RenderPage(0)
    longClick =
    if (!reload && command != "More" && command != "getVoices" && command != "createRef" && command != "addCue" && command != "Goto" && command != "Edited")	; these return data
      {
      FileDelete, %inca%\cache\html\out.txt				; the rest are commands
      FileAppend, done, %inca%\cache\html\out.txt, UTF-8		; so allow server to close
      }
    Gui PopUp:Cancel
    }


  History()
    {
    FileRead, history, %inca%\fav\History.m3u
    start := (command == "History" && value != "") ? value : "0.0"
    if (folder != "History" && !InStr(history, src) && StrLen(src) > 4)
      FileAppend, %src%|%start%`r`n, %inca%\fav\History.m3u, UTF-8
    }


  loudNorm()
    {
    Critical, Off							; allows RClick to fire
    Loop, Parse, selected, `,						; index selected files
      if getMedia(A_LoopField)
        {
        if (type == "video" || type == "audio")
          {
          GuiControl, Indexer:, GuiInd, %A_Index% - normalising volume - %media%
          if (type == "video")
            ex = mp4
          else ex = mp3
          if (type == "video")
            cmd = -af loudnorm=I=-23:TP=-3:LRA=7:linear=true -c:v copy -c:a aac -b:a 128k -ar 48000 -ac 2 -map 0:v:0 -map 0:a:0 -c:s copy -f mp4 -movflags +faststart
          else cmd = -af "loudnorm=I=-23:TP=-3:LRA=7:linear=true" -c:a libmp3lame -b:a 128k -ar 48000 -ac 2 -map 0 -f mp3
          RunWait, %inca%\cache\apps\ffmpeg.exe -y -i file:"%src%" %cmd% file:"%inca%\cache\temp\temp.%ex%",,Hide
          IfExist, %inca%\cache\temp\temp.%ex%
            {
            FileGetSize, size, %inca%\cache\temp\temp.%ex%
            if (size > 1000)
              {
              FileGetTime, oldTime, %src%, M
              FileRecycle, %src%
              FileMove, %inca%\cache\temp\temp.%ex%, %mediaPath%\%media%.%ex%, 1
              FileSetTime, %oldTime%, %mediaPath%\%media%.%ex%, M
              PopUp("normalised",900,0,0)
              }
            else FileDelete, %inca%\cache\temp\temp.%ex%
            }
          }
        }
    GuiControl, Indexer:, GuiInd
    sleep 200
    index := StrSplit(selected, ",").1
    reload := 3
    }


  newClone()
    {
    if !address
      PopUp("no name",999,0,0)
    else if (type == "video" || type == "audio")
      {
      end := Round(value + 20,1)
      popup = %address% created
      IfExist, %inca%\cache\voices\%address%.mp3
        FileRecycle, %inca%\cache\voices\%address%.mp3
      RunWait, %inca%\cache\apps\ffmpeg.exe -ss %value% -to %end% -i "%src%" -y file:"%inca%\cache\voices\%address%.mp3",,Hide
      PopUp(popup,999,0,0)
      }
    else PopUp("no media",999,0,0)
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
        cmd = %inca%\cache\apps\yt-dlp.exe --no-mtime -P "%profile%\Downloads" -f bestvideo+bestaudio "%ClipBoard%"
        if InStr(Clipboard, "https://youtu")
          Run %COMSPEC% /c %cmd%, , Hide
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


  Notepad()
    {
    if (value == "myCue")
      {
      IfExist, %inca%\cache\cues\%media%.txt
        Run, %inca%\cache\cues\%media%.txt
      else PopUp("no cues...",800,0,0)
      return
      }
    else if (type == "document" || type == "m3u")
      {
      if (address && FileExist(inca "\cache\json\" media ".json"))
        Run, %inca%\cache\json\%media%.json
      else IfExist, %src%
        Run, %src%
      }
    else IfExist, %inca%\cache\json\%media%.json
      Run, %inca%\cache\json\%media%.json
    else IfExist, %inca%\cache\srt\%media%.srt
      Run, %inca%\cache\srt\%media%.srt
    loop 50
      {
      IfWinActive, Notepad
        break
      WinActivate, Notepad
      sleep 20
      }
    }


  Rename()
    {
    if (StrLen(value) < 4)
      popup = too small
    if !getMedia(StrSplit(selected, ",").1)
      popup = no media
    if !popup
      {
      value = %value%
      if RenameFile(value)
        popup = Error . . .
      else popup := Chr(0x2713)
      }
    Popup(popup,0,0,0)
    index := StrSplit(selected, ",").1
    reload := 2
    }


  Path()								; Node navigates; here only long click (open) and moving selected media
    {
    IfNotExist, %address%
      {
      PopUp("not found",999,0,0)
      return
      }
    if (longClick && !selected)
      {
      run, "%address%"							; open source instead eg m3u
      send {LButton up}
      return
      }
    reload := 3								; show folder size
    if selected								; move/copy files
      {
      x := StrSplit(selected,",")
      index := x[x.MaxIndex()-1]					; scroll htm to end of selection
      MoveFiles()
      reload := longClick ? 1 : 3					; copy: same list, move: rebuild (Node)
      }
    }


  Join(select)
    {
    if !StrSplit(select, ",").2
      return
    Popup("Joining Media", 0, 0, 0)
    str =
    Loop, Parse, select, `,
      if getMedia(A_LoopField)
        {
        GuiControl, Indexer:, GuiInd, %media%
        fullPath := inca . "\cache\temp\" . A_Index . "." . ext
        FileCopy, %src%, %fullPath%, 1
        escaped := StrReplace(fullPath, "'", "'\'")
        escaped := StrReplace(escaped, "\", "/")
        str .= "file '" escaped "'`r`n"
        }
    FileDelete, %inca%\cache\temp\temp.txt
    FileAppend, %str%, %inca%\cache\temp\temp.txt, UTF-8-RAW
    runwait, %inca%\cache\apps\ffmpeg.exe -f concat -safe 0 -i "%inca%\cache\temp\temp.txt" -c copy -y "%mediaPath%\%media% -join.%ext%",, Hide
    if ErrorLevel
      PopUp("failed", 900, 0, 0)
    else
      {
      inp := mediaPath . "\" . media . " -join." . ext
      if (new := Transcode("myMp4", inp, 0, 0))
        Index(new, 1)
      }
    Loop, Files, %inca%\cache\temp\*.*, F
      FileDelete, %A_LoopFileFullPath%
    GuiControl, Indexer:, GuiInd
    CreateList(0)
    RenderPage(0)
    }



  Join_with_links(select)
    {
    if !StrSplit(select, ",").2						; more that one video
      return
    Popup("Joining Media",0,0,0)
    Loop, Parse, select, `,
      if getMedia(A_LoopField)
        {
        SplitPath, src,,,ext
        GuiControl, Indexer:, GuiInd, %media%
        Run, cmd /c mklink "%inca%\cache\temp\%A_Index%.lnk" "%src%",, Hide
        str = %str%file '%inca%\cache\temp\%A_Index%.lnk'`r`n
        }
    FileAppend,  %str%, %inca%\cache\temp\temp1.txt, utf-8
    x = @echo off`r`nset `"temp=(pause & pause & pause)>nul`"`r`ntype `%1|(`%temp`% & findstr `"^`")`r`n
    FileAppend, %x%, %inca%\cache\temp\temp.bat
    runwait, %inca%\cache\temp\temp.bat %inca%\cache\temp\temp1.txt > %inca%\cache\temp\temp.txt,,Hide
    runwait, %inca%\cache\apps\ffmpeg.exe -f concat -safe 0 -i "%inca%\cache\temp\temp.txt" -c copy "%mediaPath%\%media% -join.%ext%",, Hide
    if ErrorLevel
      PopUp("failed",900,0,0)
    inp = %mediaPath%\%media% -join.%ext%
    FileDelete, %inca%\cache\temp\temp.bat
    FileDelete, %inca%\cache\temp\temp.txt
    FileDelete, %inca%\cache\temp\temp1.txt
    FileDelete, %inca%\cache\temp\*.lnk
    if !ErrorLevel
      if (new := Transcode("myMp4", inp, 0, 0))
        Index(new, 1)
    GuiControl, Indexer:, GuiInd
    CreateList(0)
    RenderPage(0)
    }


  Delete()
    {
    if selected
      {
      if !playlist
        {
        Loop, Parse, selected, `,
          if getMedia(A_LoopField)
            {
            FileRecycle, %src%
            if ErrorLevel
              popup = Error %A_Index%
            else popup = Deleted %A_Index%
            popup(popup,0,0,0)
            }
        }
      else DeleteEntries()
      x := StrSplit(selected,",")
      index := x[x.MaxIndex()-1]
      reload := 2
      }
    return
    }


  Favorite()
    {
    if !getMedia(address)
      return
    FileAppend, %src%|%value%`r`n, %inca%\fav\new.m3u, UTF-8
    if (type == "audio" || type == "video")
      Runwait, %inca%\cache\apps\ffmpeg.exe -ss %value% -i "%src%" -y -vf scale=1280:1280/dar -vframes 1 "%inca%\cache\posters\%media%%A_Space%%value%.jpg",, Hide
    AllFav()								; update consolidated fav list
    index := StrSplit(selected, ",").1
    if !index
      index := 0
    }


  Add()									; add new search term
    {
    popup = Added
    StringUpper, searchTerm, address, T
    search = %search%%searchTerm%|
    StringReplace, search, search, |, `n, All
    Sort, search, u
    StringReplace, search, search, `n, |, All
    IniWrite,%search%,%inca%\ini.ini,Settings,Search
    LoadSettings()
    PopUp(popup,600,0,0)
    reload := 1
    }


  CutCopyPaste()
    {
    if (value == "myCut")
      {
      if selected
        {
        Clipboard := "#cut#" . folder . "|" . selected
        reload := 1
        selected =
        return
        }
      send, ^x
      }
    if (value == "myCopy")
      {
      if selected
        {
        Clipboard := "#copy#" . folder . "|" . selected
        reload := 1
        selected =
        return
        }
      Clipboard =
      send, ^c
      Clipwait,0.1
      if !Clipboard
        send, ^a
      sleep 100
      send, ^c
      }
    if (value == "myPaste")
      if (InStr(ClipBoard, "#copy#") || InStr(ClipBoard, "#cut#"))
        {
        if InStr(ClipBoard, "#copy#")
          longClick = LButton
        ClipBoard := StrReplace(ClipBoard, "#copy#")
        ClipBoard := StrReplace(ClipBoard, "#cut#")
        array := StrSplit(ClipBoard,"|")
        address := path
        if playlist
          address := playlist
        folder := array.1
        selected := array.2
        MoveFiles()
        folder := incaTab
        reload := 2
        }
    else
      send, ^v
    }


  addCue()
    {
    StringSplit, vals, value, `,					; Split into rate, skinny
    cue := Format("{:.2f}", address)
    if (1*vals1+1*vals2 > 4)
      return
    cueFile := inca . "\cache\cues\" . media . ".txt"
    updatedCues := ""
    FileRead, cues, %cueFile%
    Loop, Parse, cues, `n, `r
      if (A_LoopField)
        {
        StringSplit, array, A_LoopField, |
        if ((array2 = "rate" || array2 = "skinny") && array1 = cue)
          {
          i := array2 = "rate" ? 1 : array2 = "skinny" ? 2 : 3
          if (vals%i% = "undefined")
            updatedCues .= A_LoopField . "`r`n"
          }
        else updatedCues .= A_LoopField . "`r`n"
        }
    for i, type in ["rate", "skinny"]
      if 1*vals%i%
        updatedCues .= cue . "|" . type . "|" . vals%i% . "`r`n"
    updatedCues := RTrim(updatedCues, "`r`n")
    Sort, updatedCues, NZ
    if (updatedCues != cues)
      {
      FileDelete, %cueFile%
      if (updatedCues != "")
        FileAppend, % RegExReplace(updatedCues, "\r?\n$"), %cueFile%, UTF-8
      }
    FileDelete, %inca%\cache\html\out.txt
    FileAppend, cues|%updatedCues%, %inca%\cache\html\out.txt, UTF-8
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


  MoveFiles()							; or playlist .m3u entries
    {
    if (lastClick != "LButton")
      return
    fail =
    if (playlist && !InStr(address, "\inca\") && !longClick)
      popup = Use Long Click
    else Loop, Parse, selected, `,
      {
      if A_LoopField is not number
        continue
      getMedia(A_LoopField)
      if longClick
        popup = Copying %A_Index%
      else popup = Moving %A_Index%
      if (!InStr(path, "\inca\") && InStr(address, "\inca\"))
        popup = Added %A_Index%

      if (InStr(address, "inca\fav") || InStr(address, "inca\music"))
        {
        FileRead, plStr, %address%
        if (InStr(plStr, target) && longClick)			; already exists → full media clone
          {
          Loop 9999
            {
            newMedia := media " - Copy (" A_Index ")"
            IfNotExist, %mediaPath%\%newMedia%.%ext%
              break
            }
          FileCopy, %src%, %mediaPath%\%newMedia%.%ext%, 1
          if ErrorLevel
            {
            fail = failed
            popup = Failed %A_Index%
            continue
            }
          ; copy every asset (same set used for real-file conflicts)
          FileCopy, %inca%\cache\durations\%media%.txt, %inca%\cache\durations\%newMedia%.txt, 1
          FileCopy, %inca%\cache\posters\%media%.jpg, %inca%\cache\posters\%newMedia%.jpg, 1
          FileCopy, %inca%\cache\thumbs\%media%.jpg, %inca%\cache\thumbs\%newMedia%.jpg, 1
          FileCopy, %inca%\cache\json\%media%.json, %inca%\cache\json\%newMedia%.json, 1
          FileCopy, %inca%\cache\cues\%media%.txt, %inca%\cache\cues\%newMedia%.txt, 1
          FileCopy, %inca%\cache\srt\%media%.srt, %inca%\cache\srt\%newMedia%.srt, 1
          FileCopy, %inca%\cache\posters\%media% %seek%.jpg, %inca%\cache\posters\%newMedia% %seek%.jpg, 1
          FileCopyDir, %inca%\cache\speech\%media%, %inca%\cache\speech\%newMedia%, 1
          IfExist, %inca%\cache\json\%newMedia%.json
            {
            FileRead, json, %inca%\cache\json\%newMedia%.json
            json := RegExReplace(json, "i)\Q/cache/speech/" media "\E", "/cache/speech/" newMedia)
            FileDelete, %inca%\cache\json\%newMedia%.json
            FileAppend, %json%, %inca%\cache\json\%newMedia%.json, UTF-8
            }
          src := mediaPath "\" newMedia "." ext
          target := src "|" seek
          media := newMedia
          popup = Copied as %newMedia%
          }
        FileAppend, %target%`r`n, %address%, UTF-8
        if (src && !InStr(path, "\inca\"))
          Runwait, %inca%\cache\apps\ffmpeg.exe -i "%src%" -y -vf scale=1280:1280/dar -vframes 1 "%inca%\cache\posters\%media%%A_Space%0.0.jpg",, Hide
        }
      else if src						; to folder not playlist
        {
        FileGetSize, x, %address%%media%.%ext%
        FileGetSize, y, %src%
        z=
        if (x && !playlist)
          Loop 9999
            {
            z = \%media% - Copy (%A_Index%).%ext%
            FileGetSize, w, %address%%z%
            if !w
              break
            }
        if z
          {
          SplitPath, z,,,, newMedia
          FileCopy, %inca%\cache\durations\%media%.txt, %inca%\cache\durations\%newMedia%.txt, 1
          FileCopy, %inca%\cache\posters\%media%.jpg, %inca%\cache\posters\%newMedia%.jpg, 1
          FileCopy, %inca%\cache\thumbs\%media%.jpg, %inca%\cache\thumbs\%newMedia%.jpg, 1
          FileCopy, %inca%\cache\json\%media%.json, %inca%\cache\json\%newMedia%.json, 1
          FileCopy, %inca%\cache\cues\%media%.txt, %inca%\cache\cues\%newMedia%.txt, 1
          FileCopy, %inca%\cache\srt\%media%.srt, %inca%\cache\srt\%newMedia%.srt, 1
          FileCopy, %inca%\cache\posters\%media% %seek%.jpg, %inca%\cache\posters\%newMedia% %seek%.jpg, 1
          FileCopyDir, %inca%\cache\speech\%media%, %inca%\cache\speech\%newMedia%, 1
          IfExist, %inca%\cache\json\%newMedia%.json
            {
            FileRead, json, %inca%\cache\json\%newMedia%.json
            json := RegExReplace(json, "i)\Q/cache/speech/" media "\E", "/cache/speech/" newMedia)
            FileDelete, %inca%\cache\json\%newMedia%.json
            FileAppend, %json%, %inca%\cache\json\%newMedia%.json, UTF-8
            }
          }
        if (!longClick && x == y)
          {
          fail = failed
          popup = Duplicate %A_Index%
          continue
          }
        Loop, 4
          {
          if !longClick
            FileMove, %src%, %address%%z%
          else FileCopy, %src%, %address%%z%
          if !ErrorLevel
            break
          sleep 50
          }
        if ErrorLevel
          {
          fail = failed
          popup = Failed %A_Index%
          }
        }
      PopUp(popup,0,0,0)
      }
    if (popup && !longClick)
      if (InStr(address, "inca\fav") || InStr(address, "inca\music"))
        DeleteEntries()
    if fail
      PopUp("failed",900,0,0)
    else if popup
      PopUp(popup,700,0,0)
    }


  DeleteEntries()							; playlist entries
    {
    IfNotExist, %playlist%
      return
    FileRead, str, %playlist%
    FileRecycle, %playlist%
    Loop, Parse, selected, `,
      if A_LoopField
        {
        getMedia(A_LoopField)
        x = %target%`r`n
        str := StrReplace(str, x,,1,1)					; delete entry
        }
    FileAppend, %str%, %playlist%, UTF-8
    AllFav()
    }


  MoveEntry()								; within playlist
    {
    if (sort != "Playlist")
      {
      toggles =
      sort = Playlist
      PopUp("Playlist must be unSorted",900,0,0)
      return
      }
    Loop, Parse, selected, `,
      if A_LoopField is number
        {
        if (A_LoopField == value)
          continue
        getMedia(A_LoopField)
        source = %target%						; entry to move
        getMedia(value)							; new position
        FileRead, str, %playlist%
        FileDelete, %playlist%
        both = %target%`r`n%source%
        source = %source%`r`n
        StringReplace, str, str, %source%				; remove old entry
        StringReplace, str, str, %target%, %both% ; insert at new position
        FileAppend, %str%, %playlist%, UTF-8
        }
    }


  RenameFile(new_name)
    {
    IfNotExist, %src%
      return 1
    FileMove, %src%, %mediaPath%\%new_name%.%ext%			; FileMove = FileRename
    if ErrorLevel
      return 1
    new_entry := StrReplace(target, media, new_name)
    folders = %inca%\fav\*.m3u|%inca%\music\*.m3u
    Loop, Parse, folders, `|						; rename any entries within favorites
      Loop, Files, %A_LoopField%*.*, FR
        {
        FileRead, str, %A_LoopFileFullPath%				; find & replace in .m3u files
        if !InStr(str, src)
          continue
        FileDelete, %A_LoopFileFullPath%
        array := StrSplit(str,"`n")
        Loop % array.MaxIndex()
          {
          x := StrSplit(array[A_Index], "|").1
          seek := StrSplit(array[A_Index], "|").2
          seek := StrReplace(seek, "`r", "")
          new = %mediaPath%\%new_name%.%ext%|%seek%
          old = %mediaPath%\%media%.%ext%|%seek%
          if (src == x)
            {
            str := StrReplace(str, old, new)
            FileMove, %inca%\cache\posters\%media% %seek%.jpg, %inca%\cache\posters\%new_name% %seek%.jpg, 1
            }
          }
        FileAppend, %str%, %A_LoopFileFullPath%, UTF-8
        }
    FileMove, %inca%\cache\cues\%media%.txt, %inca%\cache\cues\%new_name%.txt, 1
    FileMove, %inca%\cache\durations\%media%.txt, %inca%\cache\durations\%new_name%.txt, 1
    FileMove, %inca%\cache\thumbs\%media%.jpg, %inca%\cache\thumbs\%new_name%.jpg, 1
    FileMove, %inca%\cache\posters\%media%.jpg, %inca%\cache\posters\%new_name%.jpg, 1
    FileMove, %inca%\cache\srt\%media%.srt, %inca%\cache\srt\%new_name%.srt, 1
    FileMove, %inca%\cache\json\%media%.json, %inca%\cache\json\%new_name%.json, 1
    FileMoveDir, %inca%\cache\speech\%media%, %inca%\cache\speech\%new_name%, 1
    IfExist, %inca%\cache\json\%new_name%.json
      IfExist, %inca%\cache\speech\%new_name%
        {
        oldStr = /cache/speech/%media%
        newStr = /cache/speech/%new_name%
        FileRead, json, %inca%\cache\json\%new_name%.json
        json := RegExReplace(json, "i)\Q" oldStr "\E", newStr)
        FileRecycle, %inca%\cache\json\%new_name%.json
        FileAppend, %json%, %inca%\cache\json\%new_name%.json
        }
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
    target = %src%|%seek%
    if src
      return DetectMedia(src)
    }


  PopUp(message, time, x, y)
    {
    MouseGetPos, xp, yp
    yp -= 132
    xp -= 99
    if (x || y)
      xp := A_ScreenWidth * x, yp :=  A_ScreenHeight * y
    time := Ceil(time / 20)
    Gui PopUp:Destroy
    Gui PopUp:+lastfound +AlwaysOnTop -Caption +ToolWindow
    Gui PopUp:Color, Black
    Gui PopUp:Font, s16 cRed, Segoe UI
    Gui PopUp:Add, Text,, %message%
    Gui PopUp:Show, x%xp% y%yp% NA
    WinSet, TransColor, 0 255
    loop %time%
      {
      sleep 20
      mask := 55 + (A_Index * 200/ time)
      mask2 := 255 - mask
      WinSet, TransColor, 0 %mask2%
      }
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
    FileDelete, %inca%\cache\temp\*.*
    FileRead, history, %inca%\fav\History.m3u
    FileDelete, %inca%\fav\History.m3u
    Loop, Parse, history, `n, `r					; garbage collection
      count++
    if (count > 90)
      count -= 90
    else count = 0
    Loop, Parse, history, `n, `r					; keep history below 250 entries
      if (A_Loopfield && A_Index >= count && FIleExist(StrSplit(A_Loopfield,"|").1))
        str = %str%%A_Loopfield%`r`n
    FileAppend, %str%, %inca%\fav\History.m3u, UTF-8			; clean up html cache
    str = %fol%,%fav%,%music%,%search%					; keep any recognized htm pages
    Loop, Files, %inca%\cache\html\*.htm, FD				; htm pages hold page settings in 1st comment line
      {
      StringTrimRight, x, A_LoopFileName, 4
      FileGetTime, t1, %A_LoopFileFullPath%, M
      t2 := A_Now
      t2 -= t1, days
      if (!InStr(str, x) && t2 > 30)					; only keep for 30 days for non known pages
        FileDelete, %A_LoopFileFullPath%
      }
    CoordMode, Mouse, Screen
    Gui, background:+lastfound -Caption +ToolWindow -DPIScale
    Gui, background:Color, Black
    Gui, background:Show, x0 y0 w%A_ScreenWidth% h%A_ScreenHeight% NA
    WinSet, Transparent, 0
    WinSet, ExStyle, +0x20
    gui, vol: +lastfound -Caption +ToolWindow +AlwaysOnTop -DPIScale
    gui, vol: color, ffb6c1
    Gui Status:+lastfound +AlwaysOnTop -Caption +ToolWindow
    Gui Status:Color, Black
    Gui Status:Add, Text, vGuiSta w140 h35
    Gui Status: Show, Hide
    ix := A_screenWidth * Setting("Status Bar")/100
    iy := A_ScreenHeight * 0.95
    WinMove,,,ix,iy
    Gui, Indexer:+lastfound +AlwaysOnTop -Caption +ToolWindow
    Gui, Indexer:Color, Black
    Gui, Indexer:Add, Text, vGuiInd h50 w1200
    Gui, Indexer:Font, s11 c806a5c, Segoe UI
    GuiControl, Indexer:Font, GuiInd
    iy := A_ScreenHeight * 0.966
    Gui, Indexer:Show, x500 y%iy%, NA
    WinSet, TransColor, ffffff 0
    WinSet, TransColor, 0 140
    WinSet, ExStyle, +0x20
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


  Index(src, force := 0, doThumb := 1)							; create thumbs, posters & durations cache
    {
    if InStr(src, "|")
      {
      seek := StrSplit(src, "|").2
      source := StrSplit(src, "|").1
      }
    else source := src
    SplitPath, source,,fold,ex,filen
    med := DecodeExt(ex)
    if (med != "video" && med != "audio")
      return
    FileGetSize, size, %source%, K
    if (med == "video" && size < 100)
      return

    ; duration — skip if already present
    durFile := inca "\cache\durations\" filen ".txt"
    if (!FileExist(durFile) || force)
      {
      if (med == "video")
        cmd = %inca%\cache\apps\ffprobe.exe -v quiet -print_format json -show_streams -select_streams v:0 "%source%"
      else
        cmd = %inca%\cache\apps\ffprobe.exe -v quiet -print_format json -show_streams -select_streams a:0 "%source%"
      RunWait, %ComSpec% /c %cmd% > "%inca%\cache\temp\meta.txt",, Hide
      if ErrorLevel
        return
      FileRead, MetaContent, %inca%\cache\temp\meta.txt
      if RegExMatch(MetaContent, """duration""\s*:\s*""?([\d\.]+)""?", n)
        || RegExMatch(MetaContent, """DURATION""\s*:\s*""?([^""]+)""?", n)
        {
        durRaw := n1
        if RegExMatch(durRaw, "(\d+):(\d+):(\d+\.?\d*)", t)
          dur := (t1*3600) + (t2*60) + t3
        else
          dur := durRaw + 0
        }
      dur := Round(dur,2)
      FileDelete, %durFile%
      FileAppend, %dur%, %durFile%, UTF-8
      }
    else
      FileRead, dur, %durFile%

    if (med == "audio")
      return

    ; timing values used by both poster and thumbs
    t := (dur > 61) ? 20 : 0
    dur -= t
    r := 40 / dur
    t += dur / 50

    ; poster — skip if already present
    if InStr(src, "|")
      poster := inca "\cache\posters\" filen " " seek ".jpg"
    else
      poster := inca "\cache\posters\" filen ".jpg"
    if (!FileExist(poster) || force)
      {
      PopUp("indexing", 0, 0, 0)
      FileDelete, %inca%\cache\html\out.txt
      FileAppend, working, %inca%\cache\html\out.txt, UTF-8
      if InStr(src, "|")
        Run, %inca%\cache\apps\ffmpeg.exe -ss %seek% -i "%source%" -y -vf scale=1280:1280/dar -vframes 1 "%poster%",, Hide
      else
        RunWait, %inca%\cache\apps\ffmpeg.exe -ss %t% -i "%source%" -y -vf scale=480:480/dar -vframes 1 "%poster%",, Hide
      Gui PopUp:Cancel
      }

    ; thumbs only when requested
    if (doThumb)
      {
      thumb := 0
      IfNotExist, %inca%\cache\thumbs\%filen%.jpg
        thumb := 1
      if (thumb || force)
        {
        if (dur < 300)
          cmd = %inca%\cache\apps\ffmpeg.exe -ss %t% -i "%source%" -an -filter_complex "setpts=PTS-STARTPTS,fps=%r%:round=up,scale=480:480/dar,tile=6x6" -frames:v 1 -update 1 -y "%inca%\cache\thumbs\%filen%.jpg"
        else
          {
          in := "", fc := "", cat := ""
          Loop, 36
            {
            n := A_Index - 1
            ts := t + n * dur / 40
            in .= " -ss " ts " -t 0.05 -i """ source """"
            fc .= "[" n ":v]scale=480:480/dar,trim=end_frame=1,setpts=PTS-STARTPTS[v" n "];"
            cat .= "[v" n "]"
            }
          cmd := inca "\cache\apps\ffmpeg.exe" in " -an -filter_complex """ fc cat "concat=n=36:v=1:a=0,tile=6x6"" -frames:v 1 -update 1 -y """ inca "\cache\thumbs\" filen ".jpg"""
          }
        PopUp("indexing", 0, 0, 0)
        RunWait, %cmd%,, Hide
        Gui PopUp:Cancel
        }
      }
    return 1
    }


  Transcode(id, src, start, end)
    {
    local cmd, temp, new, type, filen, foldr, ss, to, suffix, orig, index
    if start
      ss = -ss %start%
    if end
      to = -to %end%
    if start
      suffix = @%start%
    else if end
      suffix = @%end%
    else suffix =
    SplitPath, src, , foldr, type, filen
    FileGetTime, CreationTime, %src%, C
    FileGetTime, ModifiedTime, %src%, M
    if ErrorLevel
      return
    if (id == "myMp3")
      exten = mp3
    else exten = mp4
    new = %profile%\Downloads\temp_%filen% %suffix%.%exten%
    new = %new%									; trims whitespace
    if (id == "myMp3")
      RunWait, %inca%\cache\apps\ffmpeg.exe %ss% %to% -i "%src%" -y file:"%new%",,Hide
    else
      {
      if (DecodeExt(type) != "video")
        return
      cmd = %inca%\cache\apps\ffprobe.exe -v quiet -print_format json -show_streams -select_streams v:0 "%src%"
      RunWait, %ComSpec% /c %cmd% > "%inca%\cache\temp\meta.txt",, Hide		; get media meta data
      if ErrorLevel
        return
      FileRead, MetaContent, %inca%\cache\temp\meta.txt
      if (!join && !start && !end && InStr(MetaContent, "Inca"))		; already transcoded
        return
      if RegExMatch(MetaContent, """width"":\s*(\d+)", WidthMatch)
        Width := WidthMatch1 + 0
      if RegExMatch(MetaContent, """height"":\s*(\d+)", HeightMatch)
        Height := HeightMatch1 + 0
      if RegExMatch(MetaContent, """r_frame_rate"":\s*""(\d+)/(\d+)""", FrameRateMatch)
        FrameRate := (FrameRateMatch1 + 0) / (FrameRateMatch2 + 0)
      else if RegExMatch(MetaContent, """r_frame_rate"":\s*""(\d+\.?\d*)""", FrameRateMatch)
        FrameRate := FrameRateMatch1 + 0
      else FrameRate := 25
      if RegExMatch(MetaContent, """bit_rate"":\s*""(\d+)""", BitrateMatch)
        Bitrate := Ceil(BitrateMatch1 / 1000)
      else Bitrate := 0
      if (!Width || !Height || !FrameRate)
        return
      AspectRatio := Width / Height
      if (AspectRatio >= 1)
        {
        OutWidth := Width < 1280 ? Width : 1280
        OutHeight := Round(OutWidth / AspectRatio / 2) * 2
        }
      else
        {
        OutHeight := Height < 1280 ? Height : 1280
        OutWidth := Round(OutHeight * AspectRatio / 2) * 2
        }
      Resolution := OutWidth ":" OutHeight
      GOPFrames := Round(FrameRate)					; every second

      MaxBitrate := 6000
      BufSize := 12000
      LongSide := OutWidth > OutHeight ? OutWidth : OutHeight

      if (Bitrate > 0)
        {
        MaxBitrate := Round(Bitrate * 3 / 2)
        if (MaxBitrate > 6000)
          MaxBitrate := 6000
        BufSize := MaxBitrate * 2
        }
      else
        {
        if (LongSide <= 720)
          {
          MaxBitrate := 2500
          BufSize := 5000
          }
        else
          {
          MaxBitrate := 6000
          BufSize := 12000
          }
        }

      ; 1. Try the fast 5090 gpu first
      cmd = -hwaccel cuda -hwaccel_output_format cuda -y -i file:"%src%" %ss% %to% -vf scale_cuda=%Resolution% -c:v h264_nvenc -profile:v high -pix_fmt yuv420p -preset p4 -rc vbr -b:v %MaxBitrate%k -bufsize %BufSize%k -spatial_aq 1 -temporal_aq 1 -force_key_frames "expr:gte(t,n_forced*2)" -g %GOPFrames% -keyint_min %GOPFrames% -maxrate %MaxBitrate%k -c:a aac -b:a 128k -ar 48000 -ac 2 -map 0:v:0 -map 0:a? -map 0:s? -c:s copy -f mp4 -movflags +faststart+separate_moof -metadata:s:v:0 handler_name=Inca file:"%new%"

      RunWait %COMSPEC% /c %inca%\cache\apps\ffmpeg.exe %cmd%, , Hide

      ; 2. If it failed, fall back to AMF then CPU
      if ErrorLevel || !FileExist(new)
        {
        encoders := "-c:v h264_amf -rc cqp -qp_i 22 -qp_p 24 -pix_fmt yuv420p|-c:v libx264 -preset medium -crf 23 -pix_fmt yuv420p"
        Loop, Parse, encoders, |
          {
          encoder := A_LoopField
          cmd = -y -i file:"%src%" %ss% %to% %encoder% -vf scale=%Resolution%,setsar=1:1 -force_key_frames "expr:gte(t,n_forced*2)" -sc_threshold 0 -g %GOPFrames% -keyint_min %GOPFrames% -maxrate %MaxBitrate%k -bufsize %BufSize%k -c:a aac -b:a 128k -ar 48000 -ac 2 -map 0:v:0 -map 0:a? -map 0:s? -c:s copy -f mp4 -movflags +faststart+separate_moof -metadata:s:v:0 handler_name=Inca file:"%new%"
          RunWait %COMSPEC% /c %inca%\cache\apps\ffmpeg.exe %cmd%, , Hide
          if !ErrorLevel
            break
          }
        }

      if ErrorLevel
        return
      }
    if (!suffix && exten != "mp3")
      {
      FileSetTime, %ModifiedTime%, %new%, M
      FileSetTime, %CreationTime%, %new%, C
      FileRecycle, %src%
      }
    orig = %profile%\Downloads\%filen% %suffix%
    orig = %orig%							; trims whitespace ahk v1.1
    orig = %orig%.%exten%
    FileMove, %new%, %orig%, 1
    FileAppend, %orig%|0.0`r`n, %inca%\fav\History.m3u, UTF-8
    return orig
    }


  NodePost(input, fldr, long := 0, async := 0)			; POST to server.js (Node builds the page), return its reply
    {
    t0 := A_TickCount
    NodeLog("ahk-post", 0)
    Loop, 1200							; Node may still be booting: wait for its marker (no connect attempts)
      {
      IfExist, %inca%\cache\apps\node-ready.txt
        break
      sleep 25
      }
    NodeLog("node-ready", A_TickCount - t0)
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
          while (http.ReadyState != 4 && A_TickCount < limit)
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


  NodeLog(what, ms)						; timing line in cache\apps\node-trace.log (send it if startup is slow)
    {
    FileAppend, %A_YYYY%-%A_MM%-%A_DD% %A_Hour%:%A_Min%:%A_Sec%.%A_MSec%`tahk`t%what%`t%ms%ms`t""`r`n, %inca%\cache\apps\node-trace.log, UTF-8-RAW
    }


  CreateList(silent)							; Node builds the media list inside RenderPage
    {
    nodeList := silent ? 2 : 3
    }


  RenderPage(silent)							; Node builds the page (<folder>.htm); the open / refresh code below is Keith's original
    {
    if !nodeList
      nodeList := reload ? reload : 1
    nav := ((command == "Path" || command == "Search" || command == "SearchBox") && !selected)
    if nav								; new folder / search (start page, Find)
      {
      msg := "#" . command . "#" . value . "#" . selected . "#" . address
      fld := incaTab ? incaTab : "Downloads"
      if (command != "Path" && address)
        PopUp(address, 0, 0, 0)					; show the term at once, as Search() did
      }
    else								; same tab again (file ops, Join, Ffmpeg)
      {
      msg := "#Rerender#" . nodeList . "##" . index
      fld := folder ? folder : "Downloads"
      }
    nodeList :=
    reply := NodePost(msg, fld, longClick, nav && command != "Path")
    if (SubStr(reply, 1, 5) == "open|")
      folder := SubStr(reply, 6)
    else
      {
      if InStr(reply, "toast|")
        PopUp(SubStr(reply, InStr(reply, "|") + 1), 999, 0, 0)
      return
      }
    htm = %server%%inca%\cache\html\%folder%.htm
    StringReplace, htm, htm, \,/, All
    if (silent && silent != 999)
      return
    FileDelete, %inca%\cache\html\out.txt				; server polling file
    if (!incaTab || !WinExist("ahk_group Browsers") || command ==  "SearchBox")
      {
      run, %htm%							; open new tab
      sleep 200
      WinActivate, ahk_group Browsers
      }
    else IfWinActive, ahk_group Browsers
      {
      if (incaTab == folder)
        send {F5}
      else FileAppend, address|%htm%, %inca%\cache\html\out.txt, UTF-8	; trigger node server
      }
    sleep 200
    incaTab := folder
    Loop, 30								; wait until page loaded
      {
      WinGetTitle, title, A
      If InStr(title, incaTab)
        break
      Sleep, 100
      }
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


  Compile()
    {
    TmpExe := A_ScriptDir . "\ahk.exe"
    if (!FileExist(TmpExe) && A_ScriptName == "inca.exe")
      {
      runwait, %A_ScriptDir%\cache\apps\Ahk2Exe.exe /in "%A_ScriptDir%\ahk.ahk" /icon "%A_ScriptDir%\cache\icons\inca.ico"
      Run, %A_ScriptDir%\ahk.exe
      exitApp
      }
    if (A_ScriptName == "ahk.exe")
      {
      FileCopy, ahk.exe, inca.exe, 1
      Run, %A_ScriptDir%\inca.exe
      exitApp
      }
    sleep 44
    FileDelete, %TmpExe%
    }




  Ffmpeg:								; mp3, mp4, indexing - async processing
    Critical, off						; allow RClick
    PopUp(Chr(0x2713),600,0,0)
    GuiControl, Indexer:, GuiInd, processing ...
    transcoding =
    select := selected							; preserve selected
    selected =
    fldr := folder
    serverTimout := A_TickCount
    tim := Round(address, 2)
    cue := Round(StrSplit(value, "|").1, 2)
    el_id := StrSplit(value, "|").2
    skinny := StrSplit(value, "|").3
    playing := StrSplit(value, "|").4
    auxSrc := StrSplit(value, "|").5
    auxStart := StrSplit(value, "|").6
    auxSrc := StrReplace(auxSrc, server)
    auxSrc := StrReplace(auxSrc, "/", "\")
    fileList =
    FileRead, str, %inca%\cache\temp\%folder%.txt		; list of media in htm
    Loop, Parse, str, `n, `r
      fileList .= StrSplit(A_LoopField, "/").2 . "|" . Round(StrSplit(A_LoopField, "/").4,1) . "`r`n"
    if (select && !InStr(el_id, "Index"))
      Loop, Parse, select, `,						; index selected files
        transcoding .= StrSplit(fileList,"`r`n")[A_LoopField]		; media to lock
    transcoding =						; lock off
    Critical Off
    sta := 0
    end := 0
    if cue
      if (tim > cue + 0.1)
        sta := cue, end := tim
      else if (tim < cue - 0.1)
        sta := tim, end := cue
      else if (tim >= cue)
        sta := cue
      else sta := 0, end := cue

    if InStr(el_id, "Join")
      Join(select)
    else if (el_id == "myIndex" && !select)				; index whole folder / current list
      {
      if (playlist || searchTerm)
        {
        Loop, Parse, filelist, `n, `r
          {
          GuiControl, Indexer:, GuiInd, %A_Loopfield%
          Index(A_Loopfield, 0)
          }
        }
      else
        {
        Loop, Files, %path%*.*
          {
          GuiControl, Indexer:, GuiInd, %A_LoopFileFullPath%
          Index(A_LoopFileFullPath, 0)
          }
        }
      }
    else							; selected items (mp3/mp4/join/jpg/srt/index)
      {
      Loop, Parse, select, `,
        {
        if A_LoopField
          {
          entry := StrSplit(fileList, "`r`n")[A_LoopField]
          source := StrSplit(entry, "|").1
          SplitPath, source,,,ex
          if (ex == "txt")
            {
            source := auxSrc
            tim := auxStart
            }
          if (playlist && InStr(el_id, "myIndex"))
            source := entry						; use start time for poster
          SplitPath, source,,,,med
          GuiControl, Indexer:, GuiInd, %A_Index% - processing - %med%
          output = %profile%\Downloads\%med% @%tim%.jpg
          outputDir := inca . "\cache\srt"
          if InStr(el_id, "mySrt")
            ParakeetSrt(source, med)
          else if InStr(el_id, "myJpg")
            {
            if  DetectMedia(source) == "image"
              cmd = %inca%\cache\apps\ffmpeg.exe -i "%source%" -vf "scale=iw*%skinny%:ih" -y "%output%"
            else cmd = %inca%\cache\apps\ffmpeg.exe -ss %tim% -i "%source%" -vf "scale=iw*%skinny%:ih" -y "%output%"
            FileAppend, %output%|0.0`r`n, %inca%\fav\History.m3u, UTF-8
            }
          if InStr(el_id, "myIndex")
            Index(source, 1)
          if InStr(el_id, "myJpg")
            runwait, %cmd%,, Hide
          if (InStr(el_id, "myMp3") || InStr(el_id, "myMp4"))
            if (new := Transcode(el_id, source, sta, end))
              Index(new, 1)
          }
        }
      }
    if (!playing && (InStr(el_id, "mySrt") || fldr == folder))
      {
      if (!select)
        index := 1						; prevent blank page when indexing whole folder
      else
        index := StrSplit(select, ",").1
      CreateList(1)
      RenderPage(0)						; use 0 so internal F5 + title wait runs cleanly
      }
    if (!cue && InStr(el_id, "myMp4"))
      PopUp("original sent to recycle bin",999,0,0)
    GuiControl, Indexer:, GuiInd
    return


  ParakeetSrt(source, med)
    {
    if !AiReady()
      return
    global inca
    ai = %inca%\cache\apps\ai
    wav = %inca%\cache\temp\%med%.wav
    srt = %inca%\cache\srt\%med%.srt
    log = %inca%\cache\temp\parakeet.log
    RunWait, %inca%\cache\apps\ffmpeg.exe -y -i "%source%" -ac 1 -ar 16000 -vn "%wav%",, Hide
    FileDelete, %srt%
    RunWait, %ComSpec% /c ""%ai%\ai-env.bat" "%ai%\inca_ai.py" srt "%wav%" "%srt%" > "%log%" 2>&1",, Hide
    FileDelete, %wav%
    }


  AiReady()
    {
    global inca
    ai = %inca%\cache\apps\ai
    IfExist, %ai%\ready
      return 1
    IfExist, %ai%\declined
      return 0
    MsgBox, 4, Inca voice tools, Captions and voice cloning need a one-time download of about 7 GB (Python, Chatterbox and Parakeet). Everything stays inside the Inca folder.`n`nDownload now?
    IfMsgBox, No
      {
      FileAppend,, %ai%\declined
      return 0
      }
    RunWait, "%ai%\setup.bat" -Yes, %inca%\cache\apps
    return FileExist(ai "\ready") ? 1 : 0
    }


  SlowTimer:								; every half second
    Critical Off
    GuiControlGet, control, Indexer:, GuiInd
    if control								; block if ffmpeg busy
      return
    FileGetTime, ytdlp, %inca%\cache\apps, M
    FileGetTime, downloads, %profile%\Downloads, S
    FileRead, history, %inca%\fav\History.m3u
    if (A_Now - downloads > 3)						; check for voice mp3's
      Loop, Files, %profile%\Downloads\*.*
        if (!InStr(history, A_LoopFileName))				; media already added to history
          {
          SplitPath, A_LoopFileFullPath, fileWithExt, dir, ext, nameNoExt
          if (ext == "mp3")
            {
            FileAppend, %A_LoopFileFullPath%|0.0`r`n, %inca%\fav\History.m3u, UTF-8
            index(A_LoopFileFullPath,1)					; get duration
            }
          if (A_Now - downloads > 20 && A_Now - downloads < 60)		; finished downloading
            if (ext == "webm" && 1*Setting("AutoIndex"))
              {
              Index(A_LoopFileFullPath, 1)
              if Transcode("myMp4", A_LoopFileFullPath, 0, 0)
                PopUp(nameNoExt,999,0.5,0.5)
              }
          FileRead, history, %inca%\fav\History.m3u
          }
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
    if incaTab
      {
      FileRead, input, *P65001 %inca%\cache\html\in.txt		; utf codepage
      if input
        {
        FileDelete, %inca%\cache\html\in.txt
        Messages(input)
        }
      }
    Gui, background:+LastFound
    Gui, background:Color, Black
    if incaTab
      WinSet, Transparent, % Setting("Ambiance")
    else WinSet, Transparent, 0
    if (incaTab && fullscreen)
      WinSet, Top,,ahk_group Browsers
    FormatTime, time,, h:mm
    if (time != ctime)
      showTime()
    scan :=
    FileRead, scan, *P65001 %inca%\cache\html\scan.txt		; Node scan progress (every 1000 files, or 10 matches)
    if ErrorLevel
      scan :=
    if (scan != lastScan)
      {
      lastScan := scan
      if scan
        PopUp(scan, 0, 0, 0)					; same black/red popup as CreateList
      else Gui PopUp:Cancel
      }
    if (!click || gesture < 0)
      gui, vol: hide
    return






