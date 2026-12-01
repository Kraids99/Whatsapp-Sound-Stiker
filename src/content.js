(() => {
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "wass-toggle-visibility") {
      document.dispatchEvent(new Event("wass-toggle-visibility"));
    }
  });

  const script = document.createElement("script");
  script.type = "module";
  script.src = chrome.runtime.getURL("src/main.js");
  (document.head || document.documentElement).appendChild(script);
})();
