// L'inglese delle domande di Survivor in `lib/faq.ts`: stesse domande, nello stesso ordine (le confronta scripts/test-languages.ts).
import { COMPETITIONS, type Competition } from "./competition";
import { FREE_REBUY_UNTIL, LAST_REBUY_TURN, PAID_SLOTS, REFERRAL_SLOTS } from "./rules";

export function gameFaqEnglish(competition: Competition) {
  const { league } = COMPETITIONS[competition];
  const paid = PAID_SLOTS.length;
  const gifts = REFERRAL_SLOTS.length;
  return `## What happens if it ends in a tie?

If the last players left all go out in the same round and nobody gets back in, the **prize pool is shared** in equal parts, one per entry. If you had two entries you get two parts.

## Can I have more than one entry?

Yes. Each team you have in play is an **entry**, in other words a life. You can have up to **${paid} paid entries**, plus up to **${gifts} free ones** by inviting friends. You can only add them before the start.

## Can I see what the others picked?

Yes, but only **after picks close**, which is at the kick-off of the first match of the round. Until then they stay secret. You can always find the picks from past rounds in “Rounds”.

## Until when can I change my team?

Until the kick-off of the first match of the round.

## What happens if I forget to pick?

You aren't knocked out: when picks close we automatically assign you the first team in alphabetical order among those the entry can still use and that play in the round. It counts as your own pick: you go through if it wins, you're out if it draws or loses.

## What if my team draws?

You're out: only a win takes you through.

## Can I pick the same team again?

Not within the same entry, until you've used all 20. In different entries you can, even in the same round.

## What happens if the match is postponed?

If it's already postponed, you can't pick that team. If you had already picked it and it's postponed before picks close, you need to change it: otherwise you get one automatically. If it's postponed or suspended after picks close, **you go through** and the team counts as used.

## If I go out, can I get back in?

- Out in rounds 1 to ${FREE_REBUY_UNTIL}: as many times as you like.
- Out in rounds ${FREE_REBUY_UNTIL + 1} to ${LAST_REBUY_TURN}: only once per entry.
- From round ${LAST_REBUY_TURN + 1}: no.

Getting back in has a fee: tap “Get back in” and “I've paid”, then pick your team, **before picks close for the next round**.

## Can I join once the tournament has started?

No. You must join and tap “I've paid” before the kick-off of the first round. You can still follow who is left in.

## How do I get a free entry?

Send your invitation to a friend who is new, with the “Invite a friend” button: the link already carries your code. If they join with your code and tap “I've paid” before the start, you get a free entry (up to ${gifts} in total).

You can share the code with as many people as you like: we keep count of everyone you bring, even after the free entries. Only people who are new to the tournament count, once each, when their payment is confirmed.

## How do I pay?

With PayPal or by bank transfer: you'll find the link and the bank details after tapping “Join the competition”. On PayPal always choose **“Friends and family”**. Write your username in the message or payment reference, so the organiser knows the payment is yours.

Then come back to the app and tap “I've paid”. The organiser sets the entry fee and the prize pool; the app doesn't collect or hold any money.

## What is the “Bonus game”?

An extra game on the Home screen: the organiser chooses a match, from Serie A or the Premier League, and what to guess (1 X 2, whether both teams score, or over/under goals). **Only people who have joined the tournament and tapped “I've paid”** can play it: it costs nothing extra and changes nothing in the tournament. If you go out of the tournament you can carry on with the bonus game. You can answer, and change your answer, **until the same deadline as your team pick**, even if the match is played later. If the match starts before that deadline, its kick-off is the limit. If you save your team and haven't answered yet, we'll remind you.

You join by answering on the first match: if you arrive once the game has started, you wait for the next one. If you guess right you move on to the next match; **if you're wrong or don't answer in time you're out of the bonus game**. A postponed match doesn't count. The bonus game is separate from the tournament: you can be out of one and still in the other. When the organiser starts a new bonus game, everyone is back in.

## When do I find out if I'm through?

When the result is official: not always right at the final whistle. In the meantime you can follow the ${league} matches.

## When does the game end?

When only one player is left and nobody else can get back in. If the league season ends with several players still in, they are joint winners and the prize pool is shared.
`;
}
