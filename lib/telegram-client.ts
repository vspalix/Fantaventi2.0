/** Il tocco su «Entra»: si salva sull'account mentre Telegram si apre. Se non riesce, il tasto ricompare. */
export function markTelegramJoined(done: () => void) {
  void fetch("/api/telegram/joined", { method: "POST", keepalive: true })
    .then((response) => {
      if (response.ok) done();
    })
    .catch(() => undefined);
}
