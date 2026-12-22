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
// Clipboard APIs require HTTPS in most browsers. Keep a selectable URL and a
// synchronous copy fallback for the HTTP LAN installations this game supports.
async function copyJoinLink(link, status) {
  const value = link.getAttribute("href");
  if (!value) return;
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      copied = true;
    }
  } catch { /* Fall through to the LAN-compatible copy path. */ }
  if (!copied) {
    const selection = window.getSelection(), range = document.createRange();
    range.selectNodeContents(link);
    selection.removeAllRanges();
    selection.addRange(range);
    try { copied = document.execCommand("copy"); } catch { /* Leave selected. */ }
    if (copied) selection.removeAllRanges();
  }
  status.textContent = copied ? "Join link copied." : "Select and copy the join link above.";
}
export function renderJoinPanel(root, info) {
  if (!root) return;
  const target = joinDestination(info.publicOrigin ?? location.origin);
  const mode = info.joinMode === "link" ? "link" : "qr";
  const signature = JSON.stringify([info.enabled, info.count, info.capacity, mode, target]);
  if (root.dataset.joinSignature === signature) return target;
  root.dataset.joinSignature = signature;
  root.dataset.joinMode = mode;
  root.hidden = !info.enabled;
  root.querySelector("[data-join-count]").textContent =
    `${info.count} / ${info.capacity} players joined`;
  const link = root.querySelector("[data-join-link]");
  link.textContent = target.url || "Configure a reachable join address";
  if (target.url) link.href = target.url;
  else link.removeAttribute("href");
  const hint = root.querySelector("[data-join-hint]");
  if (hint) hint.textContent = mode === "link" ? "Open or share this link. No app needed." : "Scan to join. No app needed.";
  const warning = root.querySelector("[data-join-warning]");
  warning.textContent = target.warning;
  warning.hidden = !target.warning;
  let image = root.querySelector("[data-join-qr]");
  if (mode === "link" || !target.url) {
    // Remove rather than CSS-hide: link mode never generates or retains QR data.
    image?.remove();
  } else {
    if (!image) {
      image = document.createElement("img");
      image.setAttribute("data-join-qr", "");
      image.alt = "Scan to join Cart on your phone";
      image.width = image.height = 240;
      (root.querySelector("[data-join-hint]") ?? root.querySelector("[data-join-count]")).before(image);
    }
    if (image.dataset.url !== target.url) {
      const qr = qrcode(0, "M");
      qr.addData(target.url);
      qr.make();
      image.src = qr.createDataURL(8, 32);
      image.dataset.url = target.url;
    }
  }
  let copy = root.querySelector("[data-join-copy]");
  if (!copy) {
    copy = document.createElement("button");
    copy.type = "button";
    copy.setAttribute("data-join-copy", "");
    copy.textContent = "Copy join link";
    const status = document.createElement("p");
    status.setAttribute("data-join-copy-status", "");
    status.setAttribute("role", "status");
    copy.onclick = () => copyJoinLink(link, status);
    link.after(copy, status);
  }
  copy.disabled = !target.url;
  root.querySelector("[data-join-copy-status]").textContent = "";
  return target;
}
