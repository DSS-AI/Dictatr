use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderType {
    Openai,
    OpenaiCompatible,
    OpenRouter,
    Anthropic,
    Ollama,
    ChatgptAbo,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LlmProviderConfig {
    pub id: Uuid,
    pub name: String,
    pub r#type: ProviderType,
    pub base_url: String,
    pub default_model: String,
    /// Modellliste (derzeit nur für ChatGPT-Abo, vom Server abgerufen).
    #[serde(default)]
    pub models: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "11111111-1111-1111-1111-111111111111";

    #[test]
    fn chatgpt_abo_type_roundtrips() {
        let json = format!(
            r#"{{"id":"{ID}","name":"Abo","type":"chatgpt_abo","base_url":"","default_model":"gpt-6.1-sol","models":["gpt-6.1-sol"]}}"#
        );
        let cfg: LlmProviderConfig = serde_json::from_str(&json).unwrap();
        assert_eq!(cfg.r#type, ProviderType::ChatgptAbo);
        assert_eq!(cfg.models, vec!["gpt-6.1-sol".to_string()]);
        let out = serde_json::to_string(&cfg).unwrap();
        assert!(out.contains(r#""type":"chatgpt_abo""#));
    }

    #[test]
    fn provider_without_models_loads() {
        let json = format!(
            r#"{{"id":"{ID}","name":"X","type":"openai","base_url":"https://api.openai.com/v1","default_model":"gpt-4o"}}"#
        );
        let cfg: LlmProviderConfig = serde_json::from_str(&json).unwrap();
        assert!(cfg.models.is_empty());
    }
}
