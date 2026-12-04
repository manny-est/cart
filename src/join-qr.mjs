import qrcode from "qrcode-generator";

// Use the canonical public origin or the browser's own address, never a backend bind address.
export function joinDestination(origin) {
  try {
    const url = new URL(origin);
    const host = url.hostname
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .replace(/\.$/, "");
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !host ||
      host.length > 253 ||
      url.port === "0" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "::1" ||
      host === "::" ||
      /^::ffff:7f[0-9a-f]{2}:/i.test(host) ||
      /^127\./.test(host) ||
      /^0\./.test(host)
    )
      throw Error();
    return { url: url.origin + "/join", warning: "" };
  } catch {
    return {
      url: "",
      warning:
        "Set PUBLIC_ORIGIN to a LAN-reachable HTTP(S) address. Loopback and wildcard addresses cannot join from another device.",
    };
  }
}
export function renderJoinPanel(root, info) {
  if (!root) return;
  const target = joinDestination(info.publicOrigin ?? location.origin);
  const signature = JSON.stringify([
    info.enabled,
    info.count,
    info.capacity,
    target,
  ]);
  if (root.dataset.joinSignature === signature) return target;
  root.dataset.joinSignature = signature;
  root.hidden = !info.enabled;
  root.querySelector("[data-join-count]").textContent =
    `${info.count} / ${info.capacity} players joined`;
  const image = root.querySelector("[data-join-qr]"),
    link = root.querySelector("[data-join-link]");
  link.textContent = target.url || "Configure a reachable join address";
  if (target.url) link.href = target.url;
  else link.removeAttribute("href");
  const warning = root.querySelector("[data-join-warning]");
  warning.textContent = target.warning;
  warning.hidden = !target.warning;
  image.hidden = !target.url;
  if (target.url && image.dataset.url !== target.url) {
    const qr = qrcode(0, "M");
    qr.addData(target.url);
    qr.make();
    image.src = qr.createDataURL(8, 32); // Four-module quiet zone on all sides.
    image.dataset.url = target.url;
  }
  return target;
}
