
  ; Inca OSK helper - runs elevated (scheduled task "Inca OSK", see osk-setup.cmd) so it can start, move and close
  ; the Windows on-screen keyboard, which a normal (non-admin) inca.exe cannot. Compiled by compile.cmd to inca-osk.exe.
  ; It only talks to Node (GET /osk/poll, POST /osk/ack); inca.exe asks Node, Node hands it the request.
  ;   open|x|y|run   run osk.exe when run=1, then place it at x,y     close     toggle|x|y|run

  #NoEnv
  #NoTrayIcon
  #SingleInstance force
  SetBatchLines -1
  SetTitleMatchMode, 2
  SetWinDelay, 0
  SetWorkingDir, %A_ScriptDir%

  Global nodeUrl := "http://127.0.0.1:3000/"

  SetTimer, OskTimer, 50
  return


  OskTimer:								; every 50mS
    OskLink()
    return


  OskLink()								; long poll Node; run what it hands us; post the answer back
    {
    static req, msg, id, retry := 0
    if (msg == "" && !IsObject(req))					; start the next poll (Node answers within 20s)
      {
      if (A_TickCount < retry)
        return
      try
        {
        req := ComObjCreate("WinHttp.WinHttpRequest.5.1")
        req.Open("GET", nodeUrl . "osk/poll", true)
        req.SetProxy(1)
        req.SetTimeouts(2000, 2000, 30000, 30000)
        req.SetRequestHeader("X-Inca-Local", "1")
        req.Send()
        }
      catch
        {
        req := ""
        retry := A_TickCount + 2000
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
        retry := A_TickCount + (done == -2 ? 2000 : 0)			; Node not there: try again in 2s; empty (204): re-poll at once
        return
        }
      id := SubStr(reply, 1, p - 1)
      msg := SubStr(reply, p + 1)
      }
    if (msg == "")
      return
    line := msg
    msg := ""
    ok := Osk(line)
    OskAck(id, ok ? "ok" : "fail")
    }


  Osk(line)								; "open|x|y|run", "close", "toggle|x|y|run" -> 1 when done
    {
    a := StrSplit(line, "|")
    cmd := a[1]
    x := a[2] + 0
    y := a[3] + 0
    doRun := a[4]
    if (cmd == "toggle")
      cmd := WinExist("ahk_class OSKMainClass") ? "close" : "open"
    if (cmd == "close")
      {
      WinClose, ahk_class OSKMainClass
      return 1
      }
    if (cmd != "open")
      return 0
    if (doRun && !WinExist("ahk_class OSKMainClass"))
      Run, osk.exe, , UseErrorLevel
    Loop, 100								; osk puts itself back while it starts: keep placing it
      {
      Sleep 5
      if WinExist("ahk_class OSKMainClass")
        WinMove, ahk_class OSKMainClass, , %x%, %y%
      }
    return WinExist("ahk_class OSKMainClass") ? 1 : 0
    }


  OskAck(id, text)							; short POST to Node
    {
    try
      {
      http := ComObjCreate("WinHttp.WinHttpRequest.5.1")
      http.Open("POST", nodeUrl . "osk/ack?id=" . id, false)
      http.SetProxy(1)
      http.SetTimeouts(2000, 2000, 5000, 5000)
      http.SetRequestHeader("Content-Type", "text/plain; charset=utf-8")
      http.SetRequestHeader("X-Inca-Local", "1")
      http.Send(text)
      }
    }
