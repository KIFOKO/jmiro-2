use base64::{Engine, prelude::BASE64_STANDARD};
use reqwest::{Client, header, redirect};
use scraper::{Html, Selector};
use serde::Serialize;
use std::{net::IpAddr, time::Duration};
use url::{Host, Url};

pub fn web_url(raw: &str) -> Result<Url, String> {
    Url::parse(raw)
        .ok()
        .filter(|u| {
            matches!(u.scheme(), "http" | "https")
                && u.username().is_empty()
                && u.password().is_none()
                && u.host().is_some()
        })
        .ok_or_else(|| "Укажите адрес HTTP или HTTPS".into())
}

fn public(ip: IpAddr, url: &Url) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(v) => {
            let [a, b, c, _] = v.octets();
            // The local VPN synthesizes Class E addresses for HTTPS hostnames.
            if (240..255).contains(&a)
                && matches!(url.host(), Some(Host::Domain(_)))
                && url.scheme() == "https"
            {
                return true;
            }
            !(v.is_private()
                || v.is_loopback()
                || v.is_link_local()
                || v.is_documentation()
                || a == 0
                || a >= 224
                || matches!(
                    (a, b, c),
                    (100, 64..=127, _) | (192, 0, 0) | (192, 88, 99) | (198, 18..=19, _)
                ))
        }
        IpAddr::V6(v) => {
            let [a, b, ..] = v.segments();
            (0x2000..=0x3fff).contains(&a)
                && !matches!(
                    (a, b),
                    (0x2001, 0..=0x1ff | 0xdb8) | (0x2002, _) | (0x3fff, 0..=0xfff)
                )
        }
    }
}

struct Download {
    url: Url,
    mime: String,
    bytes: Vec<u8>,
}
async fn download(mut url: Url) -> Option<Download> {
    for _ in 0..=3 {
        if url.port().is_some() {
            return None;
        }
        let host = url.host_str()?.trim_matches(&['[', ']'][..]);
        let addr = tokio::net::lookup_host((host, url.port_or_known_default()?))
            .await
            .ok()?
            .next()?;
        if !public(addr.ip(), &url) {
            return None;
        }
        // Pin the checked endpoint and repeat validation for every redirect and image.
        let client = Client::builder()
            .no_proxy()
            .redirect(redirect::Policy::none())
            .resolve(host, addr)
            .user_agent("Jmiro/2")
            .build()
            .ok()?;
        let mut res = client.get(url.clone()).send().await.ok()?;
        if res.status().is_redirection() {
            url = web_url(
                url.join(res.headers().get(header::LOCATION)?.to_str().ok()?)
                    .ok()?
                    .as_str(),
            )
            .ok()?;
            continue;
        }
        if res.status() != 200 {
            return None;
        }
        let mime = res
            .headers()
            .get(header::CONTENT_TYPE)?
            .to_str()
            .ok()?
            .split(';')
            .next()?
            .trim()
            .to_ascii_lowercase();
        let mut bytes = Vec::new();
        while let Some(chunk) = res.chunk().await.ok()? {
            if bytes.len() + chunk.len() > 2_500_000 {
                return None;
            }
            bytes.extend_from_slice(&chunk);
        }
        return Some(Download { url, mime, bytes });
    }
    None
}

#[derive(Default, Serialize)]
pub struct Card {
    text: String,
    description: String,
    image: Option<String>,
}
fn parse(bytes: &[u8]) -> (Card, Option<String>) {
    let html = Html::parse_document(&String::from_utf8_lossy(bytes));
    let meta = |name: &str| -> Option<String> {
        let sel =
            Selector::parse(&format!("meta[property='og:{name}'],meta[name='{name}']")).ok()?;
        Some(html.select(&sel).next()?.attr("content")?.to_owned())
    };
    let title = meta("title").unwrap_or_else(|| {
        html.select(&Selector::parse("title").unwrap())
            .flat_map(|n| n.text())
            .collect()
    });
    (
        Card {
            text: title.trim().chars().take(160).collect(),
            description: meta("description")
                .unwrap_or_default()
                .trim()
                .chars()
                .take(320)
                .collect(),
            image: None,
        },
        meta("image"),
    )
}

#[tauri::command]
pub async fn preview(url: String) -> Result<Card, String> {
    let url = web_url(&url)?;
    let result = tokio::time::timeout(Duration::from_millis(8500), async {
        let page = download(url).await?;
        if page.mime != "text/html" {
            return None;
        }
        let (mut card, image) = parse(&page.bytes);
        if let Some(url) = image
            .and_then(|s| page.url.join(&s).ok())
            .and_then(|u| web_url(u.as_str()).ok())
            && let Some(data) = download(url).await
            && matches!(
                data.mime.as_str(),
                "image/png" | "image/jpeg" | "image/webp"
            )
        {
            card.image = Some(BASE64_STANDARD.encode(data.bytes));
        }
        Some(card)
    })
    .await;
    Ok(result.ok().flatten().unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn address_filters() {
        for value in [
            "file:///etc",
            "javascript:alert(0)",
            "https://user:pass@example.org",
        ] {
            assert!(web_url(value).is_err())
        }
        let url = web_url("https://example.org").unwrap();
        for ip in [
            "127.0.0.1",
            "169.254.1.1",
            "100.65.0.1",
            "192.168.1.1",
            "::1",
            "fc00::1",
            "::ffff:10.0.0.1",
        ] {
            assert!(!public(ip.parse().unwrap(), &url))
        }
        assert!(public("1.1.1.1".parse().unwrap(), &url));
        assert!(!public(
            "240.1.2.3".parse().unwrap(),
            &web_url("https://240.1.2.3").unwrap()
        ));
    }
    #[test]
    fn metadata() {
        let (card,pic)=parse(br#"<title>fallback</title><meta property="og:title" content=" Hello &amp; world "><meta property="og:image" content="/x.png">"#);
        assert_eq!(card.text, "Hello & world");
        assert_eq!(pic.as_deref(), Some("/x.png"));
        assert!(parse(b"<html>").0.text.is_empty());
    }
}
