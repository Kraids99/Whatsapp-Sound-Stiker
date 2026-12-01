chrome.action.onClicked.addListener((tab) => {
    if (tab.id === undefined) return;

    // Tab di luar WhatsApp Web tidak memiliki penerima pesan ini.
    chrome.tabs.sendMessage(tab.id, { type: "wass-toggle-visibility" }).catch(() => { });
});
