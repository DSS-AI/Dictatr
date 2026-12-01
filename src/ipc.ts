import { invoke } from "@tauri-apps/api/core";
import type { AboStatus, AppConfig, DeviceStart, HistoryEntry, LoginPoll } from "./types";

export const ipc = {
  getConfig: () => invoke<AppConfig>("get_config"),
  saveConfig: (cfg: AppConfig) => invoke<void>("save_config", { cfg }),
  setApiKey: (providerId: string, key: string) =>
    invoke<void>("set_api_key", { providerId, key }),
  aboStartLogin: (providerId: string) => invoke<DeviceStart>("abo_start_login", { providerId }),
  aboPollLogin: (providerId: string, deviceAuthId: string, userCode: string) =>
    invoke<LoginPoll>("abo_poll_login", { providerId, deviceAuthId, userCode }),
  aboStatus: (providerId: string) => invoke<AboStatus>("abo_status", { providerId }),
  aboLogout: (providerId: string) => invoke<void>("abo_logout", { providerId }),
  aboListModels: (providerId: string) => invoke<string[]>("abo_list_models", { providerId }),
  listInputDevices: () => invoke<string[]>("list_input_devices"),
  listHistory: (limit: number) => invoke<HistoryEntry[]>("list_history", { limit }),
  deleteHistory: (id: number) => invoke<void>("delete_history", { id }),
  testLlmProvider: (providerId: string) =>
    invoke<string>("test_llm_provider", { providerId }),
  testRemoteWhisper: (url: string, cfId: string, cfSecret: string | null) =>
    invoke<string>("test_remote_whisper", {
      url,
      cfAccessClientId: cfId || null,
      cfAccessClientSecret: cfSecret,
    }),
  setCfAccessSecret: (secret: string) =>
    invoke<void>("set_cf_access_secret", { secret }),
  hasCfAccessSecret: () => invoke<boolean>("has_cf_access_secret"),
  startMicPreview: (device: string | null) =>
    invoke<void>("start_mic_preview", { device }),
  stopMicPreview: () => invoke<void>("stop_mic_preview"),
  getAudioLevel: () => invoke<number>("get_audio_level"),
  getModelsDir: () => invoke<string>("get_models_dir"),
  listModels: () => invoke<ModelInfo[]>("list_models"),
  startModelDownload: (name: string) => invoke<void>("start_model_download", { name }),
  getDownloadProgress: () => invoke<DownloadProgress>("get_download_progress"),
  deleteModel: (name: string) => invoke<void>("delete_model", { name }),
  getVocabulary: () => invoke<string>("get_vocabulary"),
  saveVocabulary: (text: string) => invoke<void>("save_vocabulary", { text }),
  pasteTextBlock: (text: string) => invoke<void>("paste_text_block", { text }),
  hidePromptWindow: () => invoke<void>("hide_prompt_window"),
};

export interface ModelInfo {
  name: string;
  filename: string;
  size_mb: number;
  installed: boolean;
  installed_bytes: number;
}

export interface DownloadProgress {
  name: string | null;
  downloaded: number;
  total: number;
  done: boolean;
  error: string | null;
}
