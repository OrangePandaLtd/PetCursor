# PetCursor для Windows

Запусти `./windows/build.ps1` в Developer PowerShell Visual Studio для целевой архитектуры. Скрипт подготовит SDK WebView2 и соберёт EXE в `dist/windows`.

Для сборки x64 и ARM64 через LLVM-MinGW укажи пути к инструментам и распакованному SDK WebView2.

```sh
export PETCURSOR_LLVM_MINGW="/путь/к/llvm-mingw"
export PETCURSOR_WEBVIEW2_SDK="/путь/к/webview2"
./windows/build-cross.sh
```

Через `PETCURSOR_WINDOWS_OUTPUT` можно указать другой каталог сборки. `PETCURSOR_WINDOWS_SIGNER` позволяет передать путь к локальной утилите подписи.

Если переходишь с CatCursor, закрой его перед запуском PetCursor. PetCursor переносит настройки и журнал в новые места хранения. Адрес манифеста переносится при первом открытии окна проверки обновлений. Чтобы перенести включённый автозапуск на PetCursor, выключи и снова включи эту опцию в настройках приложения.

Для живой отрисовки нужен Microsoft Edge WebView2 Runtime. При проблемах с ним приложение автоматически использует запасную отрисовку из PNG. Для отдельной проверки этого режима запусти EXE с параметром `--sprite`.

Когда PetCursor или CatCursor работает, ручное восстановление курсора завершается с кодом 2. Для проверки обоих вариантов закрой питомца и запусти `./windows/lease-test.ps1 -Executable ./dist/windows/PetCursor-x64.exe`.
