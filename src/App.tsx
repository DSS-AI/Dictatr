import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, NavLink, Navigate } from "react-router-dom";
import type { Update } from "@tauri-apps/plugin-updater";
import Profiles from "./pages/Profiles";
import Providers from "./pages/Providers";
import Vocabulary from "./pages/Vocabulary";
import TextBlocks from "./pages/TextBlocks";
import Audio from "./pages/Audio";
import SpeechRecognition from "./pages/SpeechRecognition";
import General from "./pages/General";
import History from "./pages/History";
import UpdateBanner from "./components/UpdateBanner";
import { ipc } from "./ipc";
import { checkForUpdate } from "./lib/updater";

export default function App() {
  const [update, setUpdate] = useState<Update | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await ipc.getConfig();
        if (cfg.general.check_updates === false) return;
        const found = await checkForUpdate();
        if (!cancelled) setUpdate(found);
      } catch (e) {
        console.warn("update check failed", e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <BrowserRouter>
      <div className="app">
        <nav className="sidebar">
          <div className="sidebar-brand">Dictatr</div>
          <div className="nav-group-title">Diktieren</div>
          <NavLink to="/profile">Profile</NavLink>
          <NavLink to="/woerterbuch">Wörterbuch</NavLink>
          <NavLink to="/prompt-manager">Prompt-Manager</NavLink>
          <div className="nav-group-title">Dienste</div>
          <NavLink to="/spracherkennung">Spracherkennung</NavLink>
          <NavLink to="/ki-anbieter">KI-Anbieter</NavLink>
          <div className="nav-group-title">Gerät &amp; App</div>
          <NavLink to="/mikrofon">Mikrofon</NavLink>
          <NavLink to="/allgemein">Allgemein</NavLink>
          <div className="nav-bottom">
            <NavLink to="/verlauf">Verlauf</NavLink>
          </div>
        </nav>
        <main className="content">
          {update && <UpdateBanner update={update} onDismiss={() => setUpdate(null)} />}
          <Routes>
            <Route path="/" element={<Navigate to="/profile" replace />} />
            <Route path="/profile" element={<Profiles />} />
            <Route path="/woerterbuch" element={<Vocabulary />} />
            <Route path="/prompt-manager" element={<TextBlocks />} />
            <Route path="/spracherkennung" element={<SpeechRecognition />} />
            <Route path="/ki-anbieter" element={<Providers />} />
            <Route path="/mikrofon" element={<Audio />} />
            <Route path="/allgemein" element={<General />} />
            <Route path="/verlauf" element={<History />} />
            {/* Alte Routen leiten auf die neuen Seiten um. */}
            <Route path="/profiles" element={<Navigate to="/profile" replace />} />
            <Route path="/providers" element={<Navigate to="/ki-anbieter" replace />} />
            <Route path="/vocabulary" element={<Navigate to="/woerterbuch" replace />} />
            <Route path="/textbloecke" element={<Navigate to="/prompt-manager" replace />} />
            <Route path="/audio" element={<Navigate to="/mikrofon" replace />} />
            <Route path="/models" element={<Navigate to="/spracherkennung" replace />} />
            <Route path="/general" element={<Navigate to="/allgemein" replace />} />
            <Route path="/history" element={<Navigate to="/verlauf" replace />} />
            <Route path="*" element={<Navigate to="/profile" replace />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
