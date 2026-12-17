@echo off
chcp 65001 >nul
title Dong Goi APK va AAB (CH Play) - Lich Nhac Viec Thong Minh
cd /d "%~dp0"

echo ====================================================================
echo   CONG CU DONG GOI CAPACITOR ANDROID (.APK / .AAB CHO CH PLAY)
echo ====================================================================

where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [!] May tinh chua cai Node.js.
    echo     Ban co the cai nhanh bang lenh:  winget install OpenJS.NodeJS.LTS
    echo     Hoac day thu muc nay len GitHub de GitHub Actions tu dong xuat file .APK va .AAB tren dam may!
    pause
    exit /b 1
)

echo [1/3] Dang cai dat thu vien Capacitor...
call npm install

if not exist "android" (
    echo [2/3] Dang khoi tao du an Android goc...
    call npx cap add android
)

if not exist "assets" mkdir assets
copy /Y "www\assets\icon-1024.png" "assets\icon.png" >nul
copy /Y "www\assets\icon-1024.png" "assets\splash.png" >nul
call npx capacitor-assets generate --android --iconBackgroundColor "#053527" --splashBackgroundColor "#053527"

echo [3/3] Dang dong bo ma nguon www/ sang Android...
call npx cap sync android

echo.
echo Hoan tat! Dang mo Android Studio de xuat file .APK hoac Signed .AAB (CH Play)...
call npx cap open android
pause
