; Videofly.exe özgün Electron dosyasıdır (bkz. electron-builder.yml); simge bu yüzden ayrı dosyadan verilir.
!macro videoflyLink LINK
  ${if} ${FileExists} "${LINK}"
    CreateShortCut "${LINK}" "$appExe" "" "$INSTDIR\resources\icon.ico" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "${LINK}" "${APP_ID}"
  ${endif}
!macroend

; Bildirim kimliği (src/main/shortcuts.ts, TOAST_CLSID); uygulama ilk bildirimde yeniden yazar.
!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\CLSID\{9755938B-7DDA-41D6-9F18-656C84BE6DFE}"
!macroend

!macro customInstall
  !insertmacro videoflyLink "$newStartMenuLink"
  !insertmacro videoflyLink "$newDesktopLink"
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayIcon" "$INSTDIR\resources\icon.ico"
  ; Kurucu kendi kopyasını (yaklaşık 220 MB) fark güncellemesi için saklar; Videofly bunu kullanmaz.
  !ifdef APP_INSTALLER_STORE_FILE
    Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
    RMDir "$LOCALAPPDATA\videofly-updater"
  !endif
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
