export type HotkeyMode = "push_to_talk" | "toggle";
export type Language = "de" | "en" | "auto";
export type TranscriptionBackendId = "remote_whisper" | "local_whisper" | "llm_transcription";

export interface LlmTranscription {
  llm_provider_id: string | null;
  model: string | null;
}
export type ProviderType = "openai" | "openai_compatible" | "open_router" | "anthropic" | "ollama" | "chatgpt_abo";

export interface PostProcessing {
  enabled: boolean;
  llm_provider_id: string | null;
  model: string | null;
  system_prompt: string | null;
}

export interface Profile {
  id: string;
  name: string;
  hotkey: string;
  hotkey_mode: HotkeyMode;
  transcription_backend: TranscriptionBackendId;
  language: Language;
  post_processing: PostProcessing;
  llm_transcription: LlmTranscription;
  clipboard_only: boolean;
  keep_on_clipboard: boolean;
}

export interface LlmProviderConfig {
  id: string;
  name: string;
  type: ProviderType;
  base_url: string;
  default_model: string;
  models?: string[];
}

export interface DeviceStart {
  device_auth_id: string;
  user_code: string;
  verification_url: string;
  interval_secs: number;
}

export type LoginPoll = { state: "pending" } | { state: "done"; email: string | null };

export interface AboStatus {
  logged_in: boolean;
  email: string | null;
}

export interface General {
  autostart: boolean;
  sounds: boolean;
  overlay: boolean;
  max_recording_seconds: number;
  history_limit: number;
  mic_device: string | null;
  remote_whisper_url: string;
  cf_access_client_id: string;
  show_tooltips: boolean;
  check_updates: boolean;
  prompt_manager_hotkey: string;
}

export interface TextBlock {
  id: string;
  category: string;
  title: string;
  content: string;
}

export interface AppConfig {
  profiles: Profile[];
  providers: LlmProviderConfig[];
  general: General;
  text_blocks: TextBlock[];
}

export interface HistoryEntry {
  id: number;
  timestamp: string;
  profile_id: string;
  profile_name: string;
  backend_id: string;
  duration_ms: number;
  text: string;
}
