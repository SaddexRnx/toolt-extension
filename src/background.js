const t = (k) => chrome.i18n.getMessage(k);

const PICTURE = [
  ["jpg", "m_jpg"], ["png", "m_png"], ["webp", "m_webp"], ["pdf", "m_pdf"], null,
  ["bg", "m_bg"], ["small", "m_small"], ["size", "m_size"],
];
const PDF = [["pdfsmall", "m_small"], ["pictures", "m_pictures"], ["pages", "m_pages"], ["text", "m_text"]];
const PDF_URLS = ["pdf", "PDF"].flatMap((e) => [`*://*/*.${e}`, `*://*/*.${e}?*`, `*://*/*.${e}#*`]);

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    const group = (id, contexts, items, extra = {}) => {
      chrome.contextMenus.create({ id, title: "To_olT", contexts, ...extra });
      items.forEach((it, i) =>
        chrome.contextMenus.create(
          it
            ? { id: `${id}:${it[0]}`, parentId: id, title: t(it[1]), contexts }
            : { id: `${id}:line${i}`, parentId: id, type: "separator", contexts },
        ),
      );
    };
    group("image", ["image"], PICTURE);
    group("link", ["link"], PDF, { targetUrlPatterns: PDF_URLS });
  });
});

// The side panel may only be opened directly from the click, so nothing here waits first.
function send(job, tab) {
  chrome.storage.session.set({ job: { ...job, tabId: tab?.id, at: Date.now() } });
  if (tab?.windowId >= 0) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const [from, action] = String(info.menuItemId).split(":");
  const url = from === "image" ? info.srcUrl : info.linkUrl;
  send({ kind: from === "image" ? "image" : "pdf", action, url }, tab);
});

// Chrome's PDF viewer shows no extension menus, so the toolbar button opens the PDF in the current tab.
chrome.action.onClicked.addListener((tab) => {
  const isPdf = /\.pdf($|[?#])/i.test(tab.url || "");
  send(isPdf ? { kind: "pdf", action: "pdfsmall", url: tab.url } : { kind: "none" }, tab);
});
