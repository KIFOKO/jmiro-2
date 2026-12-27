const { lookup } = require("node:dns/promises");
const ip = require("ipaddr.js");
const { load } = require("cheerio/slim");

function webURL(value) {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("Укажите адрес HTTP или HTTPS");
  return url;
}

// Pin the resolved public address for each hop, including the preview image.
async function download(url, signal, hops = 3) {
  if (hops < 0 || url.port) throw Error("Недоступный адрес");
  const { address, family } = await lookup(
    url.hostname.replace(/^\[|\]$/g, ""),
  );
  const resolved = ip.process(address);
  // Some Linux VPNs assign synthetic Class E addresses to remote hostnames.
  const synthetic =
    family === 4 &&
    resolved.octets[0] >= 240 &&
    resolved.octets[0] < 255 &&
    url.protocol === "https:" &&
    !ip.isValid(url.hostname);
  if (resolved.range() !== "unicast" && !synthetic)
    throw Error("Локальный адрес");
  const http =
    url.protocol === "https:" ? require("node:https") : require("node:http");
  const res = await new Promise((resolve, reject) => {
    http
      .get(
        url,
        {
          agent: false,
          signal,
          family,
          lookup: (_name, _opts, cb) => cb(null, address, family),
          headers: { "user-agent": "Jmiro/2.0" },
        },
        resolve,
      )
      .on("error", reject);
  });
  if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
    res.destroy();
    return download(
      webURL(new URL(res.headers.location, url)),
      signal,
      hops - 1,
    );
  }
  if (res.statusCode !== 200) {
    res.destroy();
    throw Error("Страница недоступна");
  }
  const chunks = [];
  let size = 0;
  for await (const part of res) {
    size += part.length;
    if (size > 2500000) throw Error("Слишком большой ответ");
    chunks.push(part);
  }
  return {
    url,
    data: Buffer.concat(chunks),
    type: res.headers["content-type"]?.split(";")[0],
  };
}

async function preview(value) {
  const signal = AbortSignal.timeout(8500);
  const page = await download(webURL(value), signal);
  if (page.type !== "text/html") return {};
  const $ = load(page.data.toString());
  const meta = (name) => $('meta[property="og:' + name + '"]').attr("content");
  const result = {
    text: (meta("title") || $("title").text()).trim().slice(0, 160),
    description: (
      meta("description") ||
      $('meta[name="description"]').attr("content") ||
      ""
    )
      .trim()
      .slice(0, 320),
  };
  if (meta("image")) {
    try {
      const { data, type } = await download(
        webURL(new URL(meta("image"), page.url)),
        signal,
      );
      if (["image/png", "image/jpeg", "image/webp"].includes(type))
        result.image = new Uint8Array(data);
    } catch {}
  }
  return result;
}
module.exports = { preview, webURL };
