!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\Soma.Lesson\DefaultIcon" "" '$"$INSTDIR\study-icons\lesson-document.ico$",0'
  WriteRegStr SHCTX "Software\Classes\Soma.Quiz\DefaultIcon" "" '$"$INSTDIR\study-icons\quiz-document.ico$",0'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
