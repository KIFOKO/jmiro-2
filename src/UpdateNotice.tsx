import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ExternalLink } from "lucide-react";
import { desktop } from "./platform";
import { version } from "../package.json";
import { t } from "./i18n";

const releases = "https://github.com/KIFOKO/jmiro-2/releases/tag/v";
export function UpdateNotice() {
  const [latest, setLatest] = useState("");
  useEffect(() => {
    function check(location: string | null) {
      if (!location?.startsWith(releases)) return;
      const next = location.slice(releases.length);
      if (!/^\d{1,5}\.\d\.\d{1,6}$/.test(next)) return;
      const current = version.split(".").map(Number);
      for (const [index, n] of next.split(".").map(Number).entries()) {
        if (n === current[index]) continue;
        if (n > current[index]) setLatest(next);
        return;
      }
    }
    if (desktop)
      void invoke<string | null>("latest_release")
        .then(check)
        .catch(() => {});
    else if (window.JmiroAndroid?.latestRelease) {
      window.jmiroRelease = check;
      window.JmiroAndroid.latestRelease();
      return () => {
        delete window.jmiroRelease;
      };
    }
  }, []);
  if (!latest) return null;
  return (
    <aside className="panel updateNotice" role="status">
      <strong>
        {t("Доступна новая версия")} · v{latest}
      </strong>
      <small>{t("Скачайте и установите обновление вручную.")}</small>
      <button onClick={() => setLatest("")}>{t("Позже")}</button>
      <button
        className="primary"
        onClick={() => {
          const url = releases + latest;
          if (desktop) void desktop.open(url);
          else window.JmiroAndroid?.open(url);
          setLatest("");
        }}
      >
        {t("Открыть выпуск")}
        <ExternalLink />
      </button>
    </aside>
  );
}
