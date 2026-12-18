// Reveals the native share button (system share sheet: Signal and other installed apps)
// on touch devices that support the Web Share API. Telegram and WhatsApp links stay visible everywhere.
(function () {
    if (!navigator.share || !window.matchMedia('(pointer: coarse)').matches) return;
    document.querySelectorAll('.share-native').forEach(function (item) {
        var button = item.querySelector('button');
        item.hidden = false;
        button.addEventListener('click', function () {
            navigator.share({ title: button.dataset.title, url: button.dataset.url }).catch(function () {});
        });
    });
})();
