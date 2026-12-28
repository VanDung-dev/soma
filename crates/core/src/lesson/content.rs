use super::fields::{read, unique};
use dom_query::Document;
use serde::{Deserialize, Deserializer, de::Error};
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Deserialize)]
pub(super) struct Localized<'a> {
    vi: &'a str,
    en: &'a str,
    #[serde(borrow, default, deserialize_with = "locales")]
    pub(super) html: Option<Vec<&'a str>>,
}

fn locales<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Vec<&'de str>>, D::Error> {
    let locales = unique(d)?;
    if locales
        .iter()
        .flatten()
        .any(|locale| !matches!(*locale, "vi" | "en"))
    {
        return Err(D::Error::custom("unknown locale"));
    }
    Ok(locales)
}

impl Localized<'_> {
    fn has_content(&self, locale: &str) -> bool {
        let text = if locale == "vi" { self.vi } else { self.en };
        if self
            .html
            .as_ref()
            .is_some_and(|html| html.contains(&locale))
        {
            html_content(text).has_content()
        } else {
            has_text(text)
        }
    }

    pub(super) fn is_filled(&self) -> bool {
        self.has_content("vi") || self.has_content("en")
    }
}

pub(super) fn filled(value: &Value) -> bool {
    read::<Localized>(value).is_some_and(|text| text.is_filled())
}

pub(super) fn localized_content(value: &Value, locale: &str) -> bool {
    read::<Localized>(value).is_some_and(|text| text.has_content(locale))
}

fn has_text(text: &str) -> bool {
    text.chars()
        .any(|c| !c.is_whitespace() && !matches!(c, '\u{200b}' | '\u{feff}'))
}

pub fn image_path(path: &str) -> bool {
    path.strip_prefix("images/")
        .and_then(|name| name.split_once('.'))
        .is_some_and(|(hash, ext)| {
            hash.len() == 64
                && hash
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
                && matches!(ext, "png" | "jpg" | "webp")
        })
}

pub(super) struct HtmlContent {
    text: String,
    images: BTreeSet<String>,
    has_media: bool,
}

impl HtmlContent {
    fn has_content(&self) -> bool {
        has_text(&self.text) || !self.images.is_empty() || self.has_media
    }

    pub(super) fn into_images(self) -> BTreeSet<String> {
        self.images
    }
}

fn media_url(source: &str, iframe: bool) -> bool {
    let Ok(url) = url::Url::parse(source) else {
        return false;
    };
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    if !iframe {
        return true;
    }
    if url.port().is_some() {
        return false;
    }
    let valid_token = |value: &str| {
        !value.is_empty()
            && value
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
    };
    match url.host_str() {
        Some("www.youtube.com" | "www.youtube-nocookie.com") => {
            url.path().strip_prefix("/embed/").is_some_and(valid_token)
        }
        Some("player.vimeo.com") => url.path().strip_prefix("/video/").is_some_and(|path| {
            let mut parts = path.split('/');
            let id = parts.next().unwrap_or_default();
            !id.is_empty()
                && id.bytes().all(|byte| byte.is_ascii_digit())
                && parts.next().is_none_or(valid_token)
                && parts.next().is_none()
        }),
        _ => false,
    }
}

pub(super) fn html_content(html: &str) -> HtmlContent {
    let doc = Document::fragment(html);
    doc.select("annotation-xml, desc, foreignObject, head, math, mi, mn, mo, ms, mtext, noembed, noframes, noscript, plaintext, script, selectedcontent, style, svg, template, title, xmp").remove();
    for element in doc.select("iframe, source, video, audio").nodes() {
        let valid_src = element
            .attr("src")
            .is_some_and(|src| media_url(&src, element.has_name("iframe")));
        if element.has_name("iframe") {
            if !valid_src {
                element.remove_from_parent();
            }
        } else if !valid_src {
            element.remove_attr("src");
        }
    }
    for source in doc.select("source").nodes() {
        if source.attr("src").is_none()
            || !source
                .parent()
                .is_some_and(|parent| parent.has_name("video") || parent.has_name("audio"))
        {
            source.remove_from_parent();
        }
    }
    for media in doc.select("video, audio").nodes() {
        if media.attr("src").is_none()
            && !media
                .children()
                .iter()
                .any(|child| child.has_name("source") && child.attr("src").is_some())
        {
            media.remove_from_parent();
        }
    }
    let images = doc
        .select("img")
        .nodes()
        .iter()
        .filter_map(|image| {
            image
                .attr("src")
                .filter(|path| image_path(path))
                .map(|path| path.to_string())
        })
        .collect();
    HtmlContent {
        text: doc.text().to_string(),
        images,
        has_media: !doc.select("iframe, video, audio").is_empty(),
    }
}
