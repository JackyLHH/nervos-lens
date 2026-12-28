import { formatBriefingDate } from "../lib/daily-briefing-date";
import type { ShareSnapshot, ShareTarget } from "./analysis-share-model";

// Freeze the rendered cards, including their SVGs and CSS charts. Keep the
// layout in the same stylesheets as Analysis so the export follows a redesign.
function copyDashboard(target: ShareTarget) {
  const root = document.querySelector<HTMLElement>(".analysis-overview");
  const brand = document.querySelector(".brand");
  if (!root || !brand) throw new Error("Analysis unavailable");
  const source = target === "overview" ? root :
    root.querySelector(target === "snapshot" ? ".analysis-snapshot" : "#analysis-" + target);
  if (!source) throw new Error("Chart unavailable");

  const paper = document.createElement("div");
  paper.className = "newsprint analysis-sheet";
  paper.dataset.export = target;
  const copy = source.cloneNode(true) as HTMLElement;
  const dashboard = target === "overview" ? copy : root.cloneNode(false) as HTMLElement;
  if (copy !== dashboard) dashboard.append(copy);
  paper.append(dashboard);

  // Form properties aren't reliably reflected by XMLSerializer. Freeze the
  // current selection before inserting the copy into its own document.
  copy.querySelectorAll("input").forEach(input => input.toggleAttribute("checked", input.checked));
  const filter = copy.querySelector("select");
  if (filter) {
    const label = document.createElement("span");
    label.textContent = source.querySelector("select")?.selectedOptions[0]?.textContent ?? "";
    filter.replaceWith(label);
  }
  copy.querySelectorAll([
    ".analysis-help", ".chart-share", ".analysis-actions", ".report-end", ".report-link",
    ".activity-date button", ".activity-tip", ".snapshot-briefing", ".snapshot-jump",
    ".snapshot-nearby", "script", "style", "iframe", "img",
  ].join(",")).forEach(el => el.remove());
  copy.querySelectorAll(".analysis-footnote, .spot-footer").forEach(el => {
    if (!el.textContent?.trim()) el.remove();
  });
  const footer = document.createElement("footer");
  footer.className = "export-credit";
  footer.append(brand.cloneNode(true));
  if (["activity", "telegram", "price", "projects"].includes(target)) {
    const period = document.createElement("span");
    // Telegram's chart may cover a shorter period than the dashboard.
    const ticks = copy.querySelectorAll<HTMLTimeElement>(".activity-axis time[datetime]");
    let range = root.querySelector(".analysis-window time")?.textContent;
    if (target === "telegram" && ticks.length) {
      range = formatBriefingDate(ticks[0].dateTime);
      if (ticks.length > 1) range += " – " + formatBriefingDate(ticks[ticks.length - 1].dateTime);
    }
    period.textContent = range ? range + " UTC" : "UTC";
    footer.append(period);
  }
  const domain = document.createElement("strong");
  domain.textContent = "nervoslens.top";
  footer.append(domain);
  paper.append(footer);
  return paper;
}

async function load(path: string) {
  const response = await fetch(path, { cache: "force-cache", mode: "same-origin" });
  if (!response.ok) throw new Error("Asset unavailable");
  return response;
}

async function inlineAsset(path: string, type: string) {
  const response = await load(path);
  const file = new Blob([await response.arrayBuffer()], { type });
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function styles() {
  // CSSOM serialization can lose parts of a font shorthand when followed by
  // a numeric variant. Read the actual app styles in their cascade order.
  const links = Array.from(document.styleSheets, sheet => sheet.disabled ? null : sheet.href)
    .filter((href): href is string => !!href && new URL(href).origin === location.origin);
  if (!links.length) throw new Error("Analysis styles unavailable");
  const [rules, type, grain] = await Promise.all([
    Promise.all(links.map(async href => {
      const css = await (await load(href)).text();
      return css.replace(/@font-face\s*\{[^}]*\}/gi, "").replace(/url\([^)]*\)/gi, "none");
    })),
    inlineAsset("/press/newsreader.ttf", "font/ttf"),
    inlineAsset("/press/paper.svg", "image/svg+xml"),
  ]);
  rules.push('@font-face{font-family:Newsreader;font-weight:200 800;src:url("' + type + '") format("truetype")}',
    ':root{--grain:url("' + grain + '");font-size:16px} body{margin:0;overflow:hidden}');
  return rules.join("\n");
}

// Measure at a desktop viewport even on mobile. The isolated frame also keeps
// cloned radios, IDs and container queries away from the interactive page.
async function layout(paper: HTMLElement, width: number) {
  const style = document.createElement("style");
  style.textContent = await styles();
  const frame = document.createElement("iframe");
  frame.inert = true;
  frame.sandbox.add("allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;top:0;left:-20000px;border:0;height:1px;width:" + width + "px";
  // A blank frame defaults to quirks mode, which mismeasures the ranking subgrid.
  frame.srcdoc = "<!doctype html><html><head></head><body></body></html>";
  try {
    await new Promise<void>(resolve => {
      frame.onload = () => resolve();
      document.body.append(frame);
    });
    const doc = frame.contentDocument;
    if (!doc) throw new Error("Chart frame unavailable");
    doc.head.append(style);
    doc.body.append(paper);
    await doc.fonts.load("660 24px Newsreader");
    const height = Math.ceil(paper.getBoundingClientRect().height);
    if (!height) throw new Error("Could not measure Analysis");
    const serialize = new XMLSerializer();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
      '"><foreignObject width="100%" height="100%">' +
      '<div xmlns="http://www.w3.org/1999/xhtml">' + serialize.serializeToString(style) +
      serialize.serializeToString(paper) + '</div></foreignObject></svg>';
    return { height, svg };
  } finally {
    frame.remove();
  }
}

export async function shareImage({ target }: ShareSnapshot) {
  const width = target === "overview" ? 1296 : 1080;
  const { height, svg } = await layout(copyDashboard(target), width);
  const img = new Image();
  // Use a self-contained data URL so the canvas stays readable in WebKit.
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 2160;
  canvas.height = Math.round(canvas.width * height / width);
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas unavailable");
  try {
    ctx.fillStyle = "#faf6eb";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      image => image?.type === "image/jpeg" ? resolve(image) : reject(new Error("JPG unavailable")),
      "image/jpeg", .95,
    ));
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    canvas.width = canvas.height = 0;
  }
}
