# Сборка и обновление

Для интерфейса нужны Node.js 24 и pnpm. Настольные клиенты используют Rust и Tauri 2. В корне проекта выполните `pnpm install --frozen-lockfile`. Версии компонентов меняются вместе, см. [правила выпуска](../AGENTS.md).

## Linux

На Fedora 45 нужны GCC, pkg-config, gtk3-devel, webkit2gtk4.1-devel, openssl-devel и libappindicator-gtk3-devel. Скрипт `tools/cargo.sh` также распознаёт SDK в `~/.local/share/jmiro-2-sdk`. Для тестов нужны Chromium для playwright-core, WebKitWebDriver, Python с requests, графический сеанс, LibreOffice Writer и Impress, мультимедийные кодеки.

```bash
pnpm test
pnpm install:local
```

Первая команда проверяет интерфейс, сервер и нативное приложение. Вторая пересобирает клиент без автоматизации и устанавливает его в `~/.local/opt/jmiro-2-tauri`. Для запуска без установки есть `pnpm start`, для выпуска RPM и tar.gz — `bash desktop/package.sh` с установленным rpmbuild.

### Обновление с 0.2.0

Закройте старое приложение. До первого запуска новой версии выполните `pnpm build:local` и `bash tools/migrate-v2.sh`. Нужна прежняя установка в `~/.local/opt/jmiro-2`. Скрипт работает с копией профиля и сохраняет экспорт в `~/.local/share/jmiro-backups/`. Существующие данные не заменяются. На Linux локальные доски находятся в `~/.local/share/io.github.kifoko.jmiro2/boards` при стандартном XDG_DATA_HOME.

## Windows

Установите инструменты MSVC, Windows SDK, Rust MSVC и WebView2 Runtime. Выполните `pnpm build`, затем `cargo build --manifest-path src-tauri/Cargo.toml --release --locked`. Полученный `src-tauri/target/release/jmiro-2.exe` содержит интерфейс. Для импорта офисных документов используется LibreOffice в стандартном каталоге Program Files.

## Android

Установите JDK 21, Android SDK Platform 36, Build Tools 36.0.0 и zip. Задайте ANDROID_HOME и переменные JMIRO_KEYSTORE (файл хранилища с одним ключом) и JMIRO_STORE_PASS (пароль хранилища и ключа). Выполните `pnpm build` и `bash android/build.sh`. Скрипт проверяет подпись APK и сохраняет его в `.tmp/`. Для обновления уже установленного приложения требуется прежний ключ подписи. Храните его отдельно от репозитория.

На Android локальные доски хранятся внутри профиля приложения. Очистка данных удаляет и доски, и ключи подключений.
