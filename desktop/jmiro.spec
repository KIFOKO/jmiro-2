Name: jmiro-2
Version: %{app_version}
Release: 1%{?dist}
Summary: Local and collaborative whiteboard
License: LicenseRef-Jmiro-2
URL: https://github.com/KIFOKO/jmiro-2
Source0: jmiro-2
Source1: app-icon.png
ExclusiveArch: x86_64
%global debug_package %{nil}

%description
Jmiro 2 for Linux with local boards and optional self-hosted collaboration.

%install
install -Dm755 %{SOURCE0} %{buildroot}%{_bindir}/jmiro-2
install -Dm644 %{SOURCE1} %{buildroot}%{_datadir}/icons/hicolor/512x512/apps/jmiro-2.png
mkdir -p %{buildroot}%{_datadir}/applications
cat > %{buildroot}%{_datadir}/applications/jmiro-2.desktop <<END
[Desktop Entry]
Type=Application
Name=Jmiro 2
Comment=Local and collaborative whiteboard
Exec=jmiro-2
Icon=jmiro-2
Terminal=false
StartupWMClass=jmiro-2
Categories=Graphics;
END

%files
%{_bindir}/jmiro-2
%{_datadir}/icons/hicolor/512x512/apps/jmiro-2.png
%{_datadir}/applications/jmiro-2.desktop
