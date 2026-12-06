' Inca launcher: start Node hidden (no console window) with --launch, then exit.
' Node keeps writing data\logs\node-trace.log. Close the session with Ctrl+Esc in the helper.
' Double-click this file, or a shortcut to wscript.exe "...\inca.vbs" (pinnable).
Option Explicit
Dim sh, fso, here, node, script, cmd, i
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = here
node = here & "\app\tools\node\node.exe"
script = here & "\app\server.js"
If fso.FileExists(node) Then
  cmd = """" & node & """ """ & script & """ --launch"
Else
  cmd = "node """ & script & """ --launch"
End If
For i = 0 To WScript.Arguments.Count - 1
  cmd = cmd & " " & Quote(WScript.Arguments(i))
Next
' Window style 0 = hidden; False = do not wait. Node stays running after this script exits;
' closing any window will not kill it. The AutoHotkey helper still quits it with Ctrl+Esc.
sh.Run cmd, 0, False

Function Quote(s)
  Quote = """" & Replace(s, """", """""") & """"
End Function
