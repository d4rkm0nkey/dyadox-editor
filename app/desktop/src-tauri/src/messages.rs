//! Texts of the menu and of native dialogs. They stand in the catalog of the interface (desktop/i18n/messages.ts);
//! `npm run desktop:messages` writes the ones needed here into messages.json.
use serde_json::Value;
use std::sync::{LazyLock, RwLock};

static ALL: LazyLock<Value> = LazyLock::new(|| serde_json::from_str(include_str!("../messages.json")).expect("messages.json is generated"));
static LANGUAGE: RwLock<&str> = RwLock::new("en");

/// Language of the interface: the setting `ui.language`, otherwise the one of the system (as resolveLocale in core/i18n).
pub fn set_language(setting: Option<&str>) {
    let tag = setting.filter(|s| *s != "auto").map(str::to_string).or_else(sys_locale::get_locale).unwrap_or_default();
    *LANGUAGE.write().unwrap() = if tag.to_ascii_lowercase().starts_with("de") { "de" } else { "en" };
}

pub fn language() -> &'static str {
    *LANGUAGE.read().unwrap()
}

pub fn text(key: &str) -> String {
    let of = |lang: &str| ALL[lang][key].as_str().map(str::to_string);
    of(language()).or_else(|| of("en")).unwrap_or_else(|| key.to_string())
}

pub fn text_with(key: &str, params: &[(&str, &str)]) -> String {
    params.iter().fold(text(key), |t, (k, v)| t.replace(&format!("{{{k}}}"), v))
}
