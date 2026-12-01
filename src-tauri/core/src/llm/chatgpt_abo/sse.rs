//! Auswertung des SSE-Stroms der Responses-API.

use crate::error::{AppError, Result};
use serde_json::Value;

/// Sammelt die Textfragmente (`response.output_text.delta`) aus einem vollständig
/// gelesenen SSE-Body. Ein `response.failed`-, `response.incomplete`- oder `error`-Ereignis ist ein Fehler,
/// ebenso ein Strom ohne Text oder ohne `response.completed`: nie ein leerer String als "korrigierter" Text.
pub fn text_from_sse(body: &str) -> Result<String> {
    let mut text = String::new();
    let mut completed = false;
    for line in body.lines() {
        let Some(data) = line.strip_prefix("data:") else { continue };
        let Ok(event) = serde_json::from_str::<Value>(data.trim()) else { continue };
        match event.get("type").and_then(Value::as_str) {
            Some("response.output_text.delta") => {
                if let Some(d) = event.get("delta").and_then(Value::as_str) {
                    text.push_str(d);
                }
            }
            Some("response.completed") => completed = true,
            Some("response.incomplete") => {
                let reason = event.pointer("/response/incomplete_details/reason").and_then(Value::as_str);
                return Err(AppError::Llm(format!("Antwort unvollständig: {}", reason.unwrap_or("unbekannter Grund"))));
            }
            Some("response.failed") => {
                let msg = event.pointer("/response/error/message").and_then(Value::as_str);
                return Err(AppError::Llm(format!("Modellaufruf fehlgeschlagen: {}", msg.unwrap_or("unbekannter Fehler"))));
            }
            Some("error") => {
                let msg = event
                    .get("message")
                    .or_else(|| event.pointer("/error/message"))
                    .and_then(Value::as_str);
                return Err(AppError::Llm(format!("Modellfehler: {}", msg.unwrap_or("unbekannter Fehler"))));
            }
            _ => {}
        }
    }
    let text = text.trim();
    if text.is_empty() {
        return Err(AppError::Llm("leere Antwort".into()));
    }
    // Ein abgeschnittener Strom darf nie als fertiger Text durchgehen.
    if !completed {
        return Err(AppError::Llm("Antwort unvollständig: Strom ohne Abschluss".into()));
    }
    Ok(text.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ev(v: serde_json::Value) -> String {
        format!("data: {v}\n\n")
    }

    #[test]
    fn sse_concatenates_deltas() {
        let body = [
            ev(serde_json::json!({"type":"response.created"})),
            ev(serde_json::json!({"type":"response.output_text.delta","delta":"Hallo "})),
            ev(serde_json::json!({"type":"response.output_text.delta","delta":"Welt."})),
            ev(serde_json::json!({"type":"response.completed"})),
            "data: [DONE]\n\n".to_string(),
        ]
        .concat();
        assert_eq!(text_from_sse(&body).unwrap(), "Hallo Welt.");
    }

    #[test]
    fn sse_without_completed_is_error() {
        let body = ev(serde_json::json!({"type":"response.output_text.delta","delta":"abgeschnit"}));
        assert!(matches!(text_from_sse(&body), Err(AppError::Llm(m)) if m.contains("unvollständig")));
    }

    #[test]
    fn sse_incomplete_is_error() {
        let body = [
            ev(serde_json::json!({"type":"response.output_text.delta","delta":"halb"})),
            ev(serde_json::json!({"type":"response.incomplete","response":{"incomplete_details":{"reason":"max_output_tokens"}}})),
        ]
        .concat();
        assert!(matches!(text_from_sse(&body), Err(AppError::Llm(m)) if m.contains("max_output_tokens")));
    }

    #[test]
    fn sse_accepts_event_lines_crlf_and_trims() {
        let body = "event: response.output_text.delta\r\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"  Hi \\n\"}\r\n\r\ndata: {\"type\":\"response.completed\"}\r\n\r\n";
        assert_eq!(text_from_sse(body).unwrap(), "Hi");
    }

    #[test]
    fn sse_failed_event_is_error() {
        let body = [
            ev(serde_json::json!({"type":"response.output_text.delta","delta":"halb"})),
            ev(serde_json::json!({"type":"response.failed","response":{"error":{"message":"Kontingent erschöpft"}}})),
        ]
        .concat();
        match text_from_sse(&body) {
            Err(AppError::Llm(m)) => assert!(m.contains("Kontingent erschöpft"), "{m}"),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn sse_error_event_is_error() {
        let body = ev(serde_json::json!({"type":"error","message":"kaputt"}));
        match text_from_sse(&body) {
            Err(AppError::Llm(m)) => assert!(m.contains("kaputt"), "{m}"),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn sse_without_text_is_error() {
        let body = [
            ev(serde_json::json!({"type":"response.created"})),
            ev(serde_json::json!({"type":"response.completed"})),
        ]
        .concat();
        assert!(matches!(text_from_sse(&body), Err(AppError::Llm(m)) if m == "leere Antwort"));
        assert!(matches!(text_from_sse(""), Err(AppError::Llm(_))));
        // Nur Leerraum zählt auch als leer.
        let ws = [
            ev(serde_json::json!({"type":"response.output_text.delta","delta":" \n"})),
            ev(serde_json::json!({"type":"response.completed"})),
        ]
        .concat();
        assert!(matches!(text_from_sse(&ws), Err(AppError::Llm(_))));
    }
}
